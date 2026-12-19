const { WeiqiSuperkoHistory, qiApplyRecordKomi, qiEffectiveKomi, QiTwoPlayerRoomBase, applyInitialPositionCompact, encodeInitialPositionCompact, qiBoardSeatOverlay, qiMatchTimeControl, qiProtocol, squareWeiqiRules , computeNearestWeiqiLead, squareWeiqiScoringOps } = require('../common');

const GAME_ID = 'radar-weiqi';
const COUNTING_ID = 'counting-radar-weiqi';
const SUB_GAME_NAMES = new Map([[GAME_ID, '雷达围棋'], [COUNTING_ID, '测数雷达围棋']]);

class InvisibleStone2WeiqiRoom extends QiTwoPlayerRoomBase {
    constructor(room, initialSize = 9) {
        super(room);
        this.subGameId = GAME_ID;
        this.boardSize = initialSize;
        this.board = this.emptyBoard();
        this.openingBoard = this.copyBoard(this.board);
        this.invisible = this.emptyInvisible();
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.historyInvisible = [];
        this.historyBoardSet = new WeiqiSuperkoHistory(this);
        this.moveHistory = [];
        this.historyMarkers = [];
        this.lastMoveMarkers = [];
        this.gameOver = false;
        this.winner = null;
        this.passCounter = 0;
        this.pendingNewGame = null;
        this.pendingUndo = null;
        this.pendingDraw = null;
        this.pendingEnd = null;
        this.pendingScore = null;
        this.scoreProposalData = null;
        this.moveCoords = [];
        this.plainWeiqiStartHand = null;
        this.recordResultText = null;
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this._clockInterval = null;
        this.matchStarted = false;
    }

    _stopClockTicker() {
        if (this._clockInterval) {
            clearInterval(this._clockInterval);
            this._clockInterval = null;
        }
    }

    _broadcastClock() {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
        this.broadcastFlat({ type: 'clockUpdate', clock: qiMatchTimeControl.snapshotForClient(this.tcClock) });
    }

    _startClockTicker() {
        this._stopClockTicker();
        if (!this.tcClock || !this.tcClock.timed) return;
        this._clockInterval = setInterval(() => {
            if (!this.tcClock || !this.tcClock.timed || this.gameOver) {
                this._stopClockTicker();
                return;
            }
            if (this.pendingScore) return;
            const { lostSlot, winnerSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
            if (lostSlot) {
                this._stopClockTicker();
                this.gameOver = true;
                this.winner = winnerSlot;
                this.setTimeLossResultText(lostSlot);
                this.broadcastState('timeLoss', { player: lostSlot, winner: winnerSlot });
                return;
            }
            this._broadcastClock();
        }, 1000);
    }

    _firstPickerSlot() {
        const tb = this.slotJoinedAt.player1;
        const tw = this.slotJoinedAt.player2;
        if (tb == null || tw == null) return 'player1';
        return tb <= tw ? 'player1' : 'player2';
    }
    afterColorAssigned(slot) {
        this.slotJoinedAt[slot] = Date.now();
        this._maybeBeginTimeNegotiation();
    }
    _finalizeTimeControl(valid) {
        this.tcSettings = valid.timed
            ? { timed: true, mainMinutes: valid.mainMinutes, byoyomiSeconds: valid.byoyomiSeconds, maxTimeouts: valid.maxTimeouts }
            : { timed: false };
        this.tcNego = null;
        this.matchStarted = true;
        const now = Date.now();
        this.tcClock = qiMatchTimeControl.createClock(this.tcSettings, now);
        if (this.tcClock.timed) {
            qiMatchTimeControl.setActiveSlot(this.tcClock, this.currentPlayer === 1 ? 'player1' : 'player2', now);
            this._startClockTicker();
            this._broadcastClock();
        } else {
            this.tcClock = null;
        }
        this.broadcastFlat({ type: 'timeControlAgreed', settings: this.tcSettings, clock: this.tcClock ? qiMatchTimeControl.snapshotForClient(this.tcClock) : null });
    }
    _timeAllowsPlay(slot) {
        if (this.gameOver) return false;
        if (!this.matchStarted) return false;
        if (this.tcNego || this.tcSettings === null) return false;
        if (!this.tcClock || !this.tcClock.timed) return true;
        return slot === (this.currentPlayer === 1 ? 'player1' : 'player2');
    }

    _drainClockBeforeMove(slot) {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return true;
        if (slot !== (this.currentPlayer === 1 ? 'player1' : 'player2')) return true;
        const { lostSlot, winnerSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
        if (!lostSlot) return true;
        this._stopClockTicker();
        this.gameOver = true;
        this.winner = winnerSlot;
        this.setTimeLossResultText(lostSlot);
        this.broadcastState('timeLoss', { player: lostSlot, winner: winnerSlot });
        return false;
    }

    _syncClockAfterTurnChange() {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
        qiMatchTimeControl.setActiveSlot(this.tcClock, this.currentPlayer === 1 ? 'player1' : 'player2', Date.now());
        this._broadcastClock();
    }

    emptyBoard() {
        return Array(this.boardSize).fill().map(() => Array(this.boardSize).fill(0));
    }

    emptyInvisible() {
        return Array(this.boardSize).fill().map(() => Array(this.boardSize).fill(false));
    }
    copyInvisible(src) { return src.map(row => row.slice()); }

    /**
     * 隐身分布的紧凑串（禁全同 key 用）：'1' = 对对手不可见，'0' = 可见。行序与盘面一致，只用于判等。
     */
    invisibleKey(invisible) {
        if (!Array.isArray(invisible)) return '';
        const rows = [];
        for (let r = 0; r < this.boardSize; r++) {
            const row = invisible[r] || [];
            let line = '';
            for (let c = 0; c < this.boardSize; c++) line += row[c] ? '1' : '0';
            rows.push(line);
        }
        return rows.join('/');
    }

    /**
     * 禁全同 key = 局面 + 隐身分布。隐身不是纯显示状态：它决定「点对方隐身子显形」这一手还存不存在，
     * 也决定双方看得到哪些子（同盘面、不同隐身 = 不同局面）。只比盘面会把后者误判成重复 → 错杀。
     */
    superKoKey(board, invisible) {
        return this.boardToString(board) + '|' + this.invisibleKey(invisible);
    }

    /** 编辑棋盘后种「这一手局面」用的 key（同一套定义，别退回纯盘面串） */
    superKoOpeningKey() { return this.superKoKey(this.openingBoard, this.emptyInvisible()); }

    superKoSeedKey() { return this.superKoKey(this.board, this.invisible); }

    diffRemovedStones(oldBoard, newBoard) {
        const out = [];
        for (let r = 0; r < this.boardSize; r++) {
            for (let c = 0; c < this.boardSize; c++) {
                const o = oldBoard[r][c];
                const n = newBoard[r][c];
                if (o !== 0 && n === 0) out.push({ row: r, col: c, color: o });
            }
        }
        return out;
    }

    /**
     * 本手落子点落子前为空；若落子后该点被提（整块被提），diffRemovedStones 不会包含该点，
     * 但参与「提子邻格显形」时必须把该点当作被提子之一。
     */
    dedupeRemovedStones(removed) {
        const seen = new Set();
        const out = [];
        for (const x of removed) {
            const k = `${x.row},${x.col}`;
            if (seen.has(k)) continue;
            seen.add(k);
            out.push(x);
        }
        return out;
    }

    removedStonesForCapture(oldBoard, newBoard, moveRow, moveCol, playerVal) {
        let removed = this.diffRemovedStones(oldBoard, newBoard);
        if (oldBoard[moveRow][moveCol] === 0 && newBoard[moveRow][moveCol] === 0)
            removed = removed.concat([{ row: moveRow, col: moveCol, color: playerVal }]);
        return this.dedupeRemovedStones(removed);
    }

    revealMoveAt(row, col, playerSlot) {
        for (const m of this.moveCoords) {
            if (m.type !== 'move') continue;
            if (m.player !== playerSlot) continue;
            if (m.row === row && m.col === col) {
                m.invisible = false;
                m.concealedFromOpponent = false;
            }
        }
    }

    /**
     * 与任一方被提子四邻、仍留在盘上的隐身子均显形（含：提对方子时邻格我方隐子、自提时邻格对方隐子）。
     */
    revealParticipatingInvisibleForCapture(removed) {
        if (!removed || removed.length === 0) return;
        const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
        const seen = new Set();
        for (const { row: rr, col: cc } of removed) {
            for (const [dr, dc] of dirs) {
                const nr = rr + dr;
                const nc = cc + dc;
                if (nr < 0 || nr >= this.boardSize || nc < 0 || nc >= this.boardSize) continue;
                const v = this.board[nr][nc];
                if (v !== 1 && v !== 2) continue;
                if (!this.invisible[nr][nc]) continue;
                const key = `${nr},${nc}`;
                if (seen.has(key)) continue;
                seen.add(key);
                this.invisible[nr][nc] = false;
                const ps = v === 1 ? 'black' : 'white';
                this.revealMoveAt(nr, nc, ps);
            }
        }
    }

    revealAllInvisible() {
        for (let r = 0; r < this.boardSize; r++) {
            for (let c = 0; c < this.boardSize; c++) {
                if (!this.invisible[r][c]) continue;
                this.invisible[r][c] = false;
                const v = this.board[r][c];
                if (v === 0) continue;
                const ps = v === 1 ? 'black' : 'white';
                this.revealMoveAt(r, c, ps);
            }
        }
    }

    countGroupLiberties(board, row, col) {
        return squareWeiqiRules.countGroupLiberties(board, row, col, this.boardSize);
    }

    removeGroup(board, row, col, color) {
        squareWeiqiRules.removeGroup(board, row, col, color, this.boardSize);
    }

    tryPlaceStone(boardBefore, row, col, playerVal) {
        return squareWeiqiRules.tryPlaceStoneNLiberty(
            boardBefore, row, col, playerVal, this.boardSize, (b) => this.copyBoard(b), 1
        );
    }

    isLibertySurroundedByOpponent(board, libertyRow, libertyCol, opponentColor) {
        return squareWeiqiRules.isLibertySurroundedByOpponent(
            board, libertyRow, libertyCol, opponentColor, this.boardSize
        );
    }

    removeDeadAndDying(srcBoard) {
        return squareWeiqiRules.removeDeadAndDying(srcBoard, this.boardSize, (b) => this.copyBoard(b));
    }

    assignTerritoryWithRange(liveBoard) {
        return squareWeiqiRules.assignTerritoryWithRange(liveBoard, this.boardSize);
    }

    computeScore(liveBoard, territory) {
        return squareWeiqiRules.computeScore(liveBoard, territory, this.boardSize);
    }

    /** 形势判断 / 数点：只用最近归属档（公共口径）；不判死子、不叠 Benson */
    computeLead() {
        const { lead } = computeNearestWeiqiLead(this.board, qiEffectiveKomi(this, 4.5), squareWeiqiScoringOps(this.boardSize, {
            copyBoard: (b) => this.copyBoard(b)
        }));
        return lead;
    }

    onResignResolved(resignSlot) {
        this.recordResultText = resignSlot === 'player1' ? '白中盘胜' : '黑中盘胜';
    }

    onDrawResolved() {
        this.recordResultText = '和棋';
    }

    setScoreResultTextByLead(lead) {
        if (!Number.isFinite(lead) || lead === 0) {
            this.recordResultText = '和棋';
            return;
        }
        this.recordResultText = `${lead > 0 ? '黑' : '白'}胜${Math.abs(lead).toFixed(2)}点`;
    }

    setTimeLossResultText(lostSlot) {
        if (lostSlot === 'player1') this.recordResultText = '黑方超时，白胜';
        else if (lostSlot === 'player2') this.recordResultText = '白方超时，黑胜';
    }

    /**
     * @param {boolean} gameOver 终局后全员可见完整盘面，不再遮蔽隐身子
     */
    buildViewBoardFromState(board, inv, slot, gameOver) {
        if (gameOver)
            return this.copyBoard(board);
        const isSpectator = slot !== 'player1' && slot !== 'player2';
        const out = this.emptyBoard();
        for (let r = 0; r < this.boardSize; r++) {
            for (let c = 0; c < this.boardSize; c++) {
                const v = board[r][c];
                if (v === 0) continue;
                if (inv[r][c]) {
                    if (isSpectator) {
                        continue;
                    } else if (slot === 'player1') {
                        if (v === 1) out[r][c] = v;
                    } else {
                        if (v === 2) out[r][c] = v;
                    }
                } else {
                    out[r][c] = v;
                }
            }
        }
        return out;
    }

    buildViewBoard(slot) {
        return this.buildViewBoardFromState(this.board, this.invisible, slot, this.gameOver);
    }

    buildInvisibleTintFromState(board, inv, slot, gameOver) {
        const list = [];
        if (gameOver) return list;
        if (slot !== 'player1' && slot !== 'player2') return list;
        for (let r = 0; r < this.boardSize; r++) {
            for (let c = 0; c < this.boardSize; c++) {
                if (board[r][c] === 0) continue;
                if (!inv[r][c]) continue;
                if (slot === 'player1' && board[r][c] === 1) {
                    list.push({ row: r, col: c });
                } else if (slot === 'player2' && board[r][c] === 2) {
                    list.push({ row: r, col: c });
                }
            }
        }
        return list;
    }

    buildInvisibleTint(slot) {
        return this.buildInvisibleTintFromState(this.board, this.invisible, slot, this.gameOver);
    }

    /** 与客户端 liveReplay 逐步 tint 一致：每步为 "row,col" 字符串数组 */
    buildInvisibleTintKeyStringsFromState(board, inv, slot, gameOver) {
        if (gameOver) return [];
        if (slot !== 'player1' && slot !== 'player2') return [];
        const list = [];
        for (let r = 0; r < this.boardSize; r++) {
            for (let c = 0; c < this.boardSize; c++) {
                if (board[r][c] === 0) continue;
                if (!inv[r][c]) continue;
                if (slot === 'player1' && board[r][c] === 1)
                    list.push(`${r},${c}`);
                else if (slot === 'player2' && board[r][c] === 2)
                    list.push(`${r},${c}`);
            }
        }
        return list;
    }

    /** 逐步「本座位可见」盘面，供前端打谱条与中途进房使用（不依赖向对手下发完整手顺）。 */
    buildReplayViewBoardsForSlot(slot) {
        const gameOver = this.gameOver;
        const out = [];
        let board = this.copyBoard(this.openingBoard);
        let inv = this.emptyInvisible();
        out.push(this.buildViewBoardFromState(board, inv, slot, gameOver));
        for (let i = 0; i < this.historyBoards.length; i++) {
            board = this.copyBoard(this.historyBoards[i]);
            inv = this.copyInvisible(this.historyInvisible[i]);
            out.push(this.buildViewBoardFromState(board, inv, slot, gameOver));
        }
        return out;
    }

    buildReplayInvisibleTintKeyStringsForSlot(slot) {
        const gameOver = this.gameOver;
        const out = [];
        let board = this.copyBoard(this.openingBoard);
        let inv = this.emptyInvisible();
        out.push(this.buildInvisibleTintKeyStringsFromState(board, inv, slot, gameOver));
        for (let i = 0; i < this.historyBoards.length; i++) {
            board = this.copyBoard(this.historyBoards[i]);
            inv = this.copyInvisible(this.historyInvisible[i]);
            out.push(this.buildInvisibleTintKeyStringsFromState(board, inv, slot, gameOver));
        }
        return out;
    }

    /**
     * 用完整局面计算可见棋子的雷达读数（最近距离或周围八格的敌子数）。
     * 两种读数沿用同一网格，不下发对方隐身子坐标。
     */
    buildOpponentDistanceGridFromState(board, inv, slot, gameOver) {
        const viewBoard = this.buildViewBoardFromState(board, inv, slot, gameOver);
        const out = Array(this.boardSize).fill().map(() => Array(this.boardSize).fill(null));
        for (let r = 0; r < this.boardSize; r++) {
            for (let c = 0; c < this.boardSize; c++) {
                if (viewBoard[r][c] === 0) continue;
                const my = viewBoard[r][c];
                const opp = 3 - my;
                if (this.subGameId === COUNTING_ID) {
                    let count = 0;
                    for (let dr = -1; dr <= 1; dr++) {
                        for (let dc = -1; dc <= 1; dc++) {
                            if ((dr || dc) && board[r + dr]?.[c + dc] === opp) count++;
                        }
                    }
                    out[r][c] = count || null;
                    continue;
                }
                let best = Infinity;
                for (let r2 = 0; r2 < this.boardSize; r2++) {
                    for (let c2 = 0; c2 < this.boardSize; c2++) {
                        if (board[r2][c2] !== opp) continue;
                        const d = Math.abs(r - r2) + Math.abs(c - c2);
                        if (d < best) best = d;
                    }
                }
                out[r][c] = best === Infinity ? null : best;
            }
        }
        return out;
    }

    buildOpponentDistanceGridForSlot(slot) {
        return this.buildOpponentDistanceGridFromState(this.board, this.invisible, slot, this.gameOver);
    }

    buildReplayOpponentDistanceGridsForSlot(slot) {
        const gameOver = this.gameOver;
        const out = [];
        let board = this.copyBoard(this.openingBoard);
        let inv = this.emptyInvisible();
        out.push(this.buildOpponentDistanceGridFromState(board, inv, slot, gameOver));
        for (let i = 0; i < this.historyBoards.length; i++) {
            board = this.copyBoard(this.historyBoards[i]);
            inv = this.copyInvisible(this.historyInvisible[i]);
            out.push(this.buildOpponentDistanceGridFromState(board, inv, slot, gameOver));
        }
        return out;
    }

    /** 盘上仍为隐身状态（未显形）的隐身子枚数，双方各计（与视角无关）。 */
    countInvisibleOn(board, inv) {
        let black = 0;
        let white = 0;
        for (let r = 0; r < this.boardSize; r++) {
            for (let c = 0; c < this.boardSize; c++) {
                if (!inv[r][c]) continue;
                const v = board[r][c];
                if (v === 1) black++;
                else if (v === 2) white++;
            }
        }
        return { black, white };
    }

    getInvisibleStoneCounts() {
        return this.countInvisibleOn(this.board, this.invisible);
    }

    /**
     * 与 numberOfHands 对齐：第 0 项为开局（含让子初始局面），第 k 项为第 k 手结束后。
     * 供客户端打谱式前进后退与进度条使用（不依赖被遮蔽的 moveCoords）。
     */
    buildInvisibleStoneCountsTimeline() {
        const out = [];
        let board = this.copyBoard(this.openingBoard);
        let inv = this.emptyInvisible();
        out.push(this.countInvisibleOn(board, inv));
        for (let i = 0; i < this.historyBoards.length; i++) {
            board = this.copyBoard(this.historyBoards[i]);
            inv = this.copyInvisible(this.historyInvisible[i]);
            out.push(this.countInvisibleOn(board, inv));
        }
        return out;
    }

    filterMoveCoordsForSlot(slot) {
        if (this.gameOver)
            return this.moveCoords.map(m => ({ ...m }));
        return this.moveCoords.map(m => {
            if (m.type === 'pass' && m.reason === 'hitInvisible') {
                if (slot === m.player)
                    return { ...m };
                return { type: 'pass', player: m.player, reason: 'hitInvisible' };
            }
            if (m.type !== 'move') return { ...m };
            if (slot === m.player)
                return { ...m };
            if (m.concealedFromOpponent)
                return { type: 'move', player: m.player, concealed: true };
            return { type: 'move', player: m.player, row: m.row, col: m.col, invisible: m.invisible };
        });
    }

    /** 对方与观战者不显示落在隐身子上的最后一手标记 */
    filterLastMoveMarkers(slot) {
        if (this.gameOver)
            return this.lastMoveMarkers.map(m => ({ row: m.row, col: m.col, color: m.color }));
        const isSpectator = slot !== 'player1' && slot !== 'player2';
        if (!this.lastMoveMarkers.length) return [];
        return this.lastMoveMarkers.filter(m => {
            const { row, col, color } = m;
            if (row < 0 || row >= this.boardSize || col < 0 || col >= this.boardSize) return true;
            if (!this.invisible[row][col]) return true;
            if (isSpectator) return false;
            const blackStone = color === 1;
            if (blackStone && slot === 'player2') return false;
            if (!blackStone && slot === 'player1') return false;
            return true;
        }).map(m => ({ row: m.row, col: m.col, color: m.color }));
    }

    /**
     * 基类的 getStateForClient 包装只透传 ws（多余参数会被丢掉），所以每手广播直接调 getStateForSlot。
     * full=true（入房 / 客户端主动要）：连逐手视图历史一起下发；full=false（每手广播）：只带当前这一步的
     * 视图 —— 逐手视图历史是整盘级数组，每手全量重发会让广播随对局线性膨胀
     * （实测 +770 B/手，1Mbps 下 150 手就 1 秒/手）。客户端翻看历史时再要一次全量（requestLiveViewHistory）。
     */
    getStateForClient(ws, opts = {}) {
        return this.getStateForSlot(this.room.getSlotByWs(ws), opts);
    }

    getStateForSlot(slot, opts = {}) {
        const full = opts.full !== false;
        return {
            subGameId: this.subGameId,
            boardSize: this.boardSize,
            board: this.buildViewBoard(slot),
            invisibleTint: this.buildInvisibleTint(slot),
            useServerBoard: true,
            numberOfHands: 1 + this.historyBoards.length,
            currentPlayer: this.currentPlayer,
            lastMoveMarkers: this.filterLastMoveMarkers(slot),
            gameOver: this.gameOver,
            winner: this.winner,
            recordResultText: this.recordResultText,
            moveCoords: this.filterMoveCoordsForSlot(slot),
            plainWeiqiStartHand: this.plainWeiqiStartHand,
            invisibleStoneCounts: this.getInvisibleStoneCounts(),
            invisibleStoneCountsTimeline: full ? this.buildInvisibleStoneCountsTimeline() : null,
            replayViewBoards: full ? this.buildReplayViewBoardsForSlot(slot) : null,
            replayViewInvisibleTints: full ? this.buildReplayInvisibleTintKeyStringsForSlot(slot) : null,
            opponentDistanceGrid: this.buildOpponentDistanceGridForSlot(slot),
            replayOpponentDistanceGrids: full ? this.buildReplayOpponentDistanceGridsForSlot(slot) : null,
            /** 全量标记：true=逐手视图历史都在这一份里；false=只带当前这一步（翻看历史时再要全量） */
            stateFull: full,
            /** 完整手顺；对局中向对方/观战者不下发隐身子坐标（与 filterMoveCoordsForSlot 一致）。终局后全员下发完整手顺。 */
            replaySync: full ? {
                initialPosition: encodeInitialPositionCompact(this.openingBoard, this.boardSize),
                plainWeiqiStartHand: this.plainWeiqiStartHand,
                moves: (this.gameOver ? this.moveCoords : this.filterMoveCoordsForSlot(slot)).map(m => ({ ...m }))
            } : null,
            komi: qiEffectiveKomi(this, 4.5),
            slots: {
                player1: !!this.room.getPlayerBySlot('player1'),
                player2: !!this.room.getPlayerBySlot('player2')
            },
            matchTime: {
                negotiation: this.tcNego,
                settings: this.tcSettings,
                clock: this.tcClock && this.tcClock.timed
                    ? qiMatchTimeControl.snapshotForClient(this.tcClock)
                    : (this.tcSettings && this.tcSettings.timed === false ? { timed: false, ruleLine: '本局不限时' } : null)
            },
            matchStarted: this.matchStarted
        };
    }

    /** 基类 sendState 依赖 getState()；本玩法按连接返回不同棋盘，故覆盖为 getStateForClient。 */
    sendState(ws) {
        ws.send(JSON.stringify({ type: 'gameState', ...this.getStateForClient(ws) }));
    }

    broadcastState(action, extra = {}) {
        const allClients = [...this.room.players.keys(), ...this.room.observers];
        for (const client of allClients) {
            if (client.readyState !== 1) continue;
            // 直接调 getStateForSlot：基类包装过的 getStateForClient 只透传 ws，多余参数会被丢掉
            const state = this.getStateForSlot(this.room.getSlotByWs(client), { full: false });
            client.send(JSON.stringify({ type: 'broadcast', action, ...state, ...extra }));
        }
    }

    broadcastFlat(payload, exclude = null) {
        const allClients = [...this.room.players.keys(), ...this.room.observers];
        for (const client of allClients) {
            if (client !== exclude && client.readyState === 1)
                client.send(JSON.stringify(payload));
        }
    }

    startScoreCounting(requester, opponent) {
        if (this.tcClock && this.tcClock.timed) qiMatchTimeControl.setPaused(this.tcClock, true);
        this.revealAllInvisible();
        this.plainWeiqiStartHand = this.moveHistory.length + 1;
        if (this.historyInvisible.length > 0)
            this.historyInvisible[this.historyInvisible.length - 1] = this.copyInvisible(this.invisible);
        const lead = this.computeLead();
        this.scoreProposalData = { lead, requester, opponent };
        const proposalMsg = { type: 'scoreProposal', lead };
        this.broadcastState('scoreCountingStarted');
        requester.send(JSON.stringify(proposalMsg));
        opponent.send(JSON.stringify(proposalMsg));
        this.pendingScore = { requester, opponent, agreed: new Set() };
    }

    handleMessage(ws, msg) {
        const slot = this.room.getSlotByWs(ws);
        const room = this.room;

        switch (msg.type) {
            case 'requestLiveViewHistory':
                // 逐手视图历史不在每手广播里，翻看时按需补一份全量
                this.sendState(ws);
                break;

            case 'selectColor':
                if (slot) return;
                const newSlot = this.assignSlot(ws, msg.color);
                if (newSlot) {
                    room.setPlayerSlot(ws, newSlot);
                    this.afterColorAssigned(newSlot);
                    ws.send(JSON.stringify({ type: 'colorAssigned', color: newSlot }));
                    this.sendState(ws);
                    room.broadcast({ type: 'slotOccupied', slot: newSlot }, ws);
                }
                break;

            case 'timeControlSubmit':
                this._handleTimeControlSubmit(ws, msg);
                break;

            case 'timeControlAccept':
                this._handleTimeControlAccept(ws, msg);
                break;

            case 'setSubGame':
                this.setSubGame(msg.subGameId, ws);
                break;

            case 'setBoardSize':
                if (qiProtocol.canChangeRoomSettings(this))
                    this.setBoardSize(msg.size, ws);
                break;

            case 'move': {
                if (!this._timeAllowsPlay(slot)) return;
                if (!this._drainClockBeforeMove(slot)) return;
                const row = msg.row, col = msg.col;
                if (row < 0 || row >= this.boardSize || col < 0 || col >= this.boardSize) return;

                const playerVal = this.currentPlayer === 1 ? 1 : 2;
                const enemyVal = 3 - playerVal;

                if (this.board[row][col] !== 0) {
                    if (this.board[row][col] === enemyVal && this.invisible[row][col]) {
                        this.invisible[row][col] = false;
                        const enemySlot = enemyVal === 1 ? 'black' : 'white';
                        this.revealMoveAt(row, col, enemySlot);
                        this.historyBoardSet.add(this.superKoSeedKey());
                        this.historyBoards.push(this.copyBoard(this.board));
                        this.historyInvisible.push(this.copyInvisible(this.invisible));
                        this.historyMarkers.push(this.copyMarkers(this.lastMoveMarkers));
                        this.moveHistory.push(slot);
                        this.moveCoords.push({
                            type: 'pass',
                            player: slot,
                            reason: 'hitInvisible',
                            revealRow: row,
                            revealCol: col
                        });
                        this.lastMoveMarkers = [];
                        this.currentPlayer = 3 - this.currentPlayer;
                        this.passCounter = 0;
                        this._syncClockAfterTurnChange();
                        this.broadcastState('invisibleReveal', { reason: 'hitPass', row, col });
                    }
                    return;
                }

                const oldBoard = this.copyBoard(this.board);
                const newBoard = this.tryPlaceStone(this.board, row, col, playerVal);
                if (!newBoard) return;
                // 禁全同要连隐身分布一起比，而隐身是「这一手之后」才更新（提子显形、新子隐身、参与提子的隐身子显形），
                // 所以判定挪到下面隐身更新之后再做；先存一份现场，被判禁全同时回滚（那些改动都在判定之前做了）。
                const invBefore = this.copyInvisible(this.invisible);
                const recordFlagsBefore = this.moveCoords.map((m) => [m.invisible, m.concealedFromOpponent]);

                const nextHand = this.moveHistory.length + 1;
                const isInvisibleStone =
                    (this.plainWeiqiStartHand == null || nextHand < this.plainWeiqiStartHand);

                this.board = this.copyBoard(newBoard);
                const removed = this.removedStonesForCapture(oldBoard, this.board, row, col, playerVal);
                for (const { row: rr, col: cc } of removed)
                    this.invisible[rr][cc] = false;

                for (const { row: rr, col: cc, color } of removed) {
                    const ps = color === 1 ? 'black' : 'white';
                    this.revealMoveAt(rr, cc, ps);
                }

                // 须先于 revealParticipatingInvisibleForCapture 标记本手隐身子，否则邻格显形遍历时该点仍为 false，参与提子的新落隐身子不会被显形。
                if (isInvisibleStone && this.board[row][col] === playerVal) {
                    this.invisible[row][col] = true;
                }

                this.revealParticipatingInvisibleForCapture(removed);

                const newBoardStr = this.superKoKey(this.board, this.invisible);
                if (this.historyBoardSet.has(newBoardStr)) {
                    // 这一手判禁全同：盘面、隐身分布、历史着法上的隐身标记全部回滚（都在判定之前改过了）
                    this.board = oldBoard;
                    this.invisible = invBefore;
                    this.moveCoords.forEach((m, i) => {
                        const f = recordFlagsBefore[i];
                        if (f) { m.invisible = f[0]; m.concealedFromOpponent = f[1]; }
                    });
                    ws.send(JSON.stringify({ type: 'error', message: '禁全同。' }));
                    return;
                }

                this.historyBoards.push(this.copyBoard(this.board));
                this.historyInvisible.push(this.copyInvisible(this.invisible));
                this.historyBoardSet.add(newBoardStr);
                this.historyMarkers.push(this.copyMarkers(this.lastMoveMarkers));
                this.moveHistory.push(slot);
                this.moveCoords.push({
                    type: 'move',
                    player: slot,
                    row,
                    col,
                    invisible: !!this.invisible[row][col],
                    concealedFromOpponent: !!(this.invisible[row][col])
                });
                this.lastMoveMarkers = [{ row, col, color: playerVal }];
                this.currentPlayer = 3 - this.currentPlayer;
                this.passCounter = 0;
                this.broadcastState('move');
                this._syncClockAfterTurnChange();
                break;
            }

            case 'pass':
                if (!this._timeAllowsPlay(slot)) return;
                if (!this._drainClockBeforeMove(slot)) return;
                this.historyBoards.push(this.copyBoard(this.board));
                this.historyInvisible.push(this.copyInvisible(this.invisible));
                this.historyMarkers.push(this.copyMarkers(this.lastMoveMarkers));
                this.moveHistory.push(slot);
                this.moveCoords.push({ type: 'pass', player: slot });
                this.currentPlayer = this.currentPlayer === 1 ? 2 : 1;
                this.passCounter++;
                this.lastMoveMarkers = [];
                this.broadcastState('pass');
                this._syncClockAfterTurnChange();
                if (this.passCounter >= 2) {
                    this.passCounter = 0;
                    const blackPlayer = room.getPlayerBySlot('player1');
                    const whitePlayer = room.getPlayerBySlot('player2');
                    if (blackPlayer && whitePlayer) {
                        this.startScoreCounting(blackPlayer, whitePlayer);
                    } else {
                        this.gameOver = true;
                        this.broadcastState('endAgreed');
                    }
                }
                break;

            case 'requestUndo':
                if (!slot || this.gameOver) return;
                let steps = 0;
                for (let i = this.moveHistory.length - 1; i >= 0; i--) {
                    steps++;
                    if (this.moveHistory[i] === slot) break;
                }
                if (steps === 0 || steps > this.historyBoards.length) {
                    ws.send(JSON.stringify({ type: 'error', message: '无法悔棋。' }));
                    return;
                }
                const opponentSlot = slot === 'player1' ? 'player2' : 'player1';
                const opponent = room.getPlayerBySlot(opponentSlot);
                if (!opponent) this.performUndo(steps, ws);
                else {
                    this.pendingUndo = { requester: ws, steps };
                    opponent.send(JSON.stringify({ type: 'undoRequest' }));
                }
                break;

            case 'undoResponse':
                if (this.pendingUndo) {
                    if (msg.accept) this.performUndo(this.pendingUndo.steps, this.pendingUndo.requester);
                    else this.pendingUndo.requester.send(JSON.stringify({ type: 'error', message: '对方拒绝悔棋。' }));
                }
                this.pendingUndo = null;
                break;

            case 'resign':
                if (!slot || this.gameOver) return;
                this.gameOver = true;
                this.winner = slot === 'player1' ? 'player2' : 'player1';
                this.onResignResolved(slot);
                this.broadcastState('resign', { player: slot, winner: this.winner });
                break;

            case 'requestNewGame':
                qiProtocol.requestNewGame(this, ws, slot);
                break;

            case 'newGameResponse':
                qiProtocol.newGameResponse(this, ws, msg, { newGameDeniedMsg: '对方拒绝开始新局' });
                break;

            case 'requestDraw':
                if (!slot || this.gameOver) return;
                const drawOpponent = room.getPlayerBySlot(slot === 'player1' ? 'player2' : 'player1');
                if (!drawOpponent) {
                    this.gameOver = true;
                    this.winner = 'draw';
                    this.onDrawResolved();
                    this.broadcastState('drawAgreed');
                } else {
                    this.pendingDraw = ws;
                    drawOpponent.send(JSON.stringify({ type: 'drawRequest' }));
                }
                break;

            case 'drawResponse':
                if (this.pendingDraw && msg.accept) {
                    this.gameOver = true;
                    this.winner = 'draw';
                    this.onDrawResolved();
                    this.broadcastState('drawAgreed');
                } else if (this.pendingDraw && !msg.accept) {
                    this.pendingDraw.send(JSON.stringify({ type: 'error', message: '对方拒绝和棋。' }));
                }
                this.pendingDraw = null;
                break;

            case 'requestEnd':
                if (!slot) return;
                const endOpponent = room.getPlayerBySlot(slot === 'player1' ? 'player2' : 'player1');
                if (!endOpponent) this.startScoreCounting(ws, ws);
                else {
                    this.pendingEnd = { requester: ws, opponent: endOpponent };
                    endOpponent.send(JSON.stringify({ type: 'requestEnd' }));
                }
                break;

            case 'endResponse':
                if (this.pendingEnd && msg.accept)
                    this.startScoreCounting(this.pendingEnd.requester, this.pendingEnd.opponent);
                else if (this.pendingEnd && !msg.accept)
                    this.pendingEnd.requester.send(JSON.stringify({ type: 'error', message: '对方拒绝终局。' }));
                this.pendingEnd = null;
                break;

            case 'scoreResponse':
                if (this.pendingScore && (ws === this.pendingScore.requester || ws === this.pendingScore.opponent)) {
                    if (msg.accept) {
                        this.pendingScore.agreed.add(ws);
                        if (this.pendingScore.agreed.size === 2) {
                            const lead = this.scoreProposalData.lead;
                            this.gameOver = true;
                            this.winner = lead > 0 ? 'player1' : (lead < 0 ? 'player2' : 'draw');
                            this.setScoreResultTextByLead(lead);
                            this.broadcast({ type: 'scoreAgreed', winner: this.winner, lead });
                            this.pendingScore = null;
                            this.scoreProposalData = null;
                        }
                    } else {
                        if (this.tcClock && this.tcClock.timed) qiMatchTimeControl.setPaused(this.tcClock, false);
                        this.broadcast({ type: 'scoreRejected' });
                        this.pendingScore = null;
                        this.scoreProposalData = null;
                    }
                }
                break;

            case 'exportRecord':
                ws.send(JSON.stringify({ type: 'gameRecord', data: this.exportRecord(ws) }));
                break;

            case 'importRecord':
                if (this.room.getPlayerBySlot('player1') || this.room.getPlayerBySlot('player2')) {
                    ws.send(JSON.stringify({ type: 'error', message: '已有玩家入座，无法导入棋谱' }));
                    return;
                }
                this.importRecord(msg.data, ws);
                break;

            case 'resetRoom':
                if (this.room.getPlayerBySlot('player1') || this.room.getPlayerBySlot('player2')) return;
                this.resetToEmpty();
                this.broadcastPerClientReset();
                break;

            default:
                break;
        }
    }

    broadcastPerClientReset(type = 'roomReset') {
        const allClients = [...this.room.players.keys(), ...this.room.observers];
        for (const client of allClients) {
            if (client.readyState !== 1) continue;
            client.send(JSON.stringify({ type, ...this.getStateForClient(client) }));
        }
    }

    performUndo(steps, requesterWs) {
        if (steps === 0 || steps > this.historyBoards.length) return;

        for (let i = 0; i < steps; i++) {
            if (this.historyBoards.length > 0) {
                this.historyBoards.pop();
                this.historyInvisible.pop();
            }
            if (this.historyMarkers.length > 0)
                this.lastMoveMarkers = this.historyMarkers.pop() || [];
            else
                this.lastMoveMarkers = [];
            if (this.moveHistory.length > 0) this.moveHistory.pop();
            if (this.moveCoords.length > 0) this.moveCoords.pop();
            this.historyBoardSet.rewind(this.moveCoords.length);

            this.currentPlayer = 3 - this.currentPlayer;
        }
        if (this.historyBoards.length === 0) {
            this.board = this.emptyBoard();
            this.invisible = this.emptyInvisible();
        } else {
            this.board = this.copyBoard(this.historyBoards.at(-1));
            this.invisible = this.copyInvisible(this.historyInvisible.at(-1));
        }
        if (this.moveHistory.length === 0)
            this.plainWeiqiStartHand = null;
        else if (this.plainWeiqiStartHand != null && this.moveHistory.length < this.plainWeiqiStartHand - 1)
            this.plainWeiqiStartHand = null;
        this.broadcastState('undoAccept');
    }

    copyMarkers(markers) {
        return markers.map(m => ({ row: m.row, col: m.col, color: m.color }));
    }

    resetGame() {
        this.board = this.emptyBoard();
        this.openingBoard = this.copyBoard(this.board);
        this.invisible = this.emptyInvisible();
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.historyInvisible = [];
        this.historyBoardSet.clear();
        this.moveHistory = [];
        this.historyMarkers = [];
        this.lastMoveMarkers = [];
        this.gameOver = false;
        this.winner = null;
        this.passCounter = 0;
        this.moveCoords = [];
        this.plainWeiqiStartHand = null;
        this.recordResultText = null;
        this.importedKomi = undefined;
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this.matchStarted = false;
        this._stopClockTicker();
        qiProtocol.releaseAllSeats(this);
        const allClients = [...this.room.players.keys(), ...this.room.observers];
        for (const client of allClients) {
            if (client.readyState !== 1) continue;
            client.send(JSON.stringify({ type: 'newGameStarted', ...this.getStateForClient(client), slots: { player1: false, player2: false } }));
        }
        this.broadcastFlat({ type: 'timeControlReset', reason: 'resetRoom' });
    }

    setSubGame(subGameId, requesterWs) {
        if (!SUB_GAME_NAMES.has(subGameId)) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '子棋类无效' }));
            return false;
        }
        if (!qiProtocol.canChangeRoomSettings(this)) {
            this.sendState(requesterWs);
            return false;
        }
        if (this.subGameId === subGameId) return false;
        qiProtocol.prepareRoomSettingsChange(this);
        this.subGameId = subGameId;
        this.openingBoard = this.copyBoard(this.board);
        this.broadcastPerClientReset('subGameChanged');
        return true;
    }

    setBoardSize(newSize, requesterWs) {
        if (!Number.isInteger(newSize) || newSize < 7 || newSize > 21) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋盘大小无效' }));
            return false;
        }
        if (!qiProtocol.canChangeRoomSettings(this)) return false;
        qiProtocol.prepareRoomSettingsChange(this);
        this.boardSize = newSize;
        this.resetGame();
        this.broadcast({ type: 'boardSizeChanged', boardSize: this.boardSize });
        return true;
    }

    serializeMoveForExport(m) {
        const p = m.player === 'player1' ? 'B' : 'W';
        if (m.type === 'pass') {
            if (m.reason === 'hitInvisible') {
                if (typeof m.revealRow === 'number' && typeof m.revealCol === 'number')
                    return `${p}ph${m.revealRow},${m.revealCol}`;
                return `${p}ph`;
            }
            return p + 'p';
        }
        if (m.type === 'move' && m.concealed)
            return p + 'i';
        const inv = m.invisible ? 'i' : '';
        return p + m.row + ',' + m.col + inv;
    }

    /** 对局未结束时按座位过滤手顺，避免向对方/观战者导出隐身子坐标 */
    exportRecord(ws) {
        const slot = this.room.getSlotByWs(ws);
        const movesSrc = this.gameOver ? this.moveCoords : this.filterMoveCoordsForSlot(slot);
        return {
            format: 'muzei',
            version: 1,
            gameType: SUB_GAME_NAMES.get(this.subGameId),
            gameId: GAME_ID,
            subGameId: this.subGameId,
            boardSize: this.boardSize,
            komi: qiEffectiveKomi(this, 4.5),
            players: { player1: null, player2: null },
            initialPosition: encodeInitialPositionCompact(this.openingBoard, this.boardSize),
            plainWeiqiStartHand: this.plainWeiqiStartHand,
            moves: movesSrc.map(m => this.serializeMoveForExport(m)),
            timeControl: (this.tcSettings && this.tcSettings.timed)
                ? `S${this.tcSettings.mainMinutes || 0},${this.tcSettings.byoyomiSeconds || 0},${this.tcSettings.maxTimeouts || 0}`
                : null,
            result: this.gameOver ? (this.recordResultText || this.winner || null) : null
        };
    }

    resetToEmpty() {
        this.board = this.emptyBoard();
        this.openingBoard = this.copyBoard(this.board);
        this.invisible = this.emptyInvisible();
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.historyInvisible = [];
        this.historyBoardSet.clear();
        this.moveHistory = [];
        this.moveCoords = [];
        this.historyMarkers = [];
        this.lastMoveMarkers = [];
        this.gameOver = false;
        this.winner = null;
        this.passCounter = 0;
        this.pendingNewGame = null;
        this.pendingUndo = null;
        this.pendingDraw = null;
        this.pendingEnd = null;
        this.pendingScore = null;
        this.scoreProposalData = null;
        this.plainWeiqiStartHand = null;
        this.recordResultText = null;
        this.importedKomi = undefined;
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this.matchStarted = false;
        this._stopClockTicker();
    }

    static parseMove(entry) {
        if (typeof entry === 'string') {
            const player = entry[0] === 'B' ? 'player1' : 'player2';
            if (entry[1] === 'p') {
                if (entry[2] === 'h') {
                    const rest = entry.substring(3);
                    if (!rest)
                        return { type: 'pass', player, reason: 'hitInvisible' };
                    const coords = rest.split(',').map(Number);
                    if (!Number.isFinite(coords[0]) || !Number.isFinite(coords[1]))
                        return { type: 'pass', player, reason: 'hitInvisible' };
                    return {
                        type: 'pass',
                        player,
                        reason: 'hitInvisible',
                        revealRow: coords[0],
                        revealCol: coords[1]
                    };
                }
                return { type: 'pass', player };
            }
            /** Bi/Wi/Bx/Wx：棋谱占位，导入时视为虚着 */
            if (entry.length === 2 && (entry[1] === 'i' || entry[1] === 'x'))
                return { type: 'pass', player };
            let s = entry;
            let invisible = false;
            if (s.endsWith('i')) {
                invisible = true;
                s = s.slice(0, -1);
            }
            const coords = s.substring(1).split(',').map(Number);
            return { type: 'move', player, row: coords[0], col: coords[1], invisible };
        }
        return entry;
    }

    importRecord(data, requesterWs) {
        const subGameId = data?.subGameId ?? GAME_ID;
        if (data?.gameId !== GAME_ID || !SUB_GAME_NAMES.has(subGameId)) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱格式不匹配（需要雷达围棋棋谱）。' }));
            return;
        }
        const newSize = data.boardSize || 9;
        if (!Number.isInteger(newSize) || newSize < 7 || newSize > 21) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱中棋盘大小无效' }));
            return;
        }

        this.subGameId = subGameId;
        this.boardSize = newSize;
        this.resetToEmpty();
        this.plainWeiqiStartHand = data.plainWeiqiStartHand != null ? data.plainWeiqiStartHand : null;

        applyInitialPositionCompact(this.board, this.boardSize, data.initialPosition);
        this.openingBoard = this.copyBoard(this.board);

        const rawMoves = data.moves || [];
        const moves = rawMoves.map(InvisibleStone2WeiqiRoom.parseMove);
        const pwsh = data.plainWeiqiStartHand != null ? data.plainWeiqiStartHand : null;
        let importHand = 0;
        for (let i = 0; i < moves.length; i++) {
            const move = moves[i];
            const slot = move.player;
            const playerVal = slot === 'player1' ? 1 : 2;
            if (move.type === 'move') {
                importHand++;
                const { row, col } = move;
                if (row < 0 || row >= this.boardSize || col < 0 || col >= this.boardSize) {
                    this.resetToEmpty();
                    requesterWs.send(JSON.stringify({ type: 'error', message: `棋谱回放失败：第${i + 1}手坐标越界` }));
                    this.broadcastPerClientReset();
                    return;
                }
                const oldBoard = this.copyBoard(this.board);
                const newBoard = this.tryPlaceStone(this.board, row, col, playerVal);
                if (!newBoard) {
                    this.resetToEmpty();
                    requesterWs.send(JSON.stringify({ type: 'error', message: `棋谱回放失败：第${i + 1}手无法落子` }));
                    this.broadcastPerClientReset();
                    return;
                }
                this.board = this.copyBoard(newBoard);
                const removed = this.removedStonesForCapture(oldBoard, this.board, row, col, playerVal);
                for (const { row: rr, col: cc } of removed)
                    this.invisible[rr][cc] = false;
                for (const { row: rr, col: cc, color } of removed) {
                    const ps = color === 1 ? 'black' : 'white';
                    this.revealMoveAt(rr, cc, ps);
                }
                const wantInv = (pwsh == null || importHand < pwsh);
                if (wantInv && this.board[row][col] === playerVal)
                    this.invisible[row][col] = true;
                this.revealParticipatingInvisibleForCapture(removed);

                const newBoardStr = this.superKoKey(this.board, this.invisible);
                this.historyBoards.push(this.copyBoard(this.board));
                this.historyInvisible.push(this.copyInvisible(this.invisible));
                this.historyBoardSet.add(newBoardStr);
                this.historyMarkers.push(this.copyMarkers(this.lastMoveMarkers));
                this.moveHistory.push(slot);
                const concealed = !!(this.invisible[row][col]);
                this.moveCoords.push({
                    type: 'move',
                    player: slot,
                    row,
                    col,
                    invisible: concealed,
                    concealedFromOpponent: concealed
                });
                this.lastMoveMarkers = [{ row, col, color: playerVal }];
                this.currentPlayer = 3 - this.currentPlayer;
                this.passCounter = 0;
            } else if (move.type === 'pass') {
                importHand++;
                if (move.reason === 'hitInvisible') {
                    if (typeof move.revealRow !== 'number' || typeof move.revealCol !== 'number') {
                        this.resetToEmpty();
                        requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱缺少试入隐子坐标，无法完整导入' }));
                        this.broadcastPerClientReset();
                        return;
                    }
                    this.invisible[move.revealRow][move.revealCol] = false;
                    const v = this.board[move.revealRow][move.revealCol];
                    const ps = v === 1 ? 'black' : 'white';
                    this.revealMoveAt(move.revealRow, move.revealCol, ps);
                    this.historyBoardSet.add(this.superKoSeedKey());
                }
                this.historyBoards.push(this.copyBoard(this.board));
                this.historyInvisible.push(this.copyInvisible(this.invisible));
                this.historyMarkers.push(this.copyMarkers(this.lastMoveMarkers));
                this.moveHistory.push(slot);
                this.moveCoords.push(
                    move.reason === 'hitInvisible'
                        ? {
                            type: 'pass',
                            player: slot,
                            reason: 'hitInvisible',
                            revealRow: move.revealRow,
                            revealCol: move.revealCol
                        }
                        : { type: 'pass', player: slot }
                );
                this.currentPlayer = 3 - this.currentPlayer;
                this.passCounter = move.reason === 'hitInvisible' ? 0 : this.passCounter + 1;
                this.lastMoveMarkers = [];
            }
        }

        if (data.timeControl === null) {
            this.tcSettings = { timed: false };
            this.matchStarted = true;
        } else if (typeof data.timeControl === 'string') {
            const m = /^S(\d+),(\d+),(\d+)$/.exec(data.timeControl.trim());
            if (m) {
                this.tcSettings = {
                    timed: true,
                    mainMinutes: parseInt(m[1], 10) || 0,
                    byoyomiSeconds: parseInt(m[2], 10) || 0,
                    maxTimeouts: parseInt(m[3], 10) || 0
                };
                this.matchStarted = true;
            }
        }

        if (data.result || data.resultText) {
            // 导入不做任何判定：结果只按棋谱记录显示（公共层已按本棋种执方名把文案折成座位）
            this.gameOver = true;
            this.recordResultText = data.resultText ? String(data.resultText) : '';
            if (data.result === 'player1' || data.result === 'player2' || data.result === 'draw')
                this.winner = data.result;
        }

        qiApplyRecordKomi(this, data);   // 导入棋谱采纳记录贴目（新局/重置时清掉）
        const allClients = [...this.room.players.keys(), ...this.room.observers];
        for (const client of allClients) {
            if (client.readyState !== 1) continue;
            client.send(JSON.stringify({
                type: 'importSuccess',
                ...this.getStateForClient(client),
                replayData: {
                    initialPosition: data.initialPosition || [],
                    plainWeiqiStartHand: this.plainWeiqiStartHand,
                    moves: this.moveCoords.map(m => ({ ...m }))
                }
            }));
        }
    }

    getMoveCount() {
        return this.moveHistory.length;
    }

    onPlayerLeave(ws) {
        const slot = this.room.getSlotByWs(ws);
        if (slot) this.room.broadcast({ type: 'playerLeft', slot });

        if (this.pendingUndo && this.pendingUndo.requester === ws) this.pendingUndo = null;
        if (this.pendingNewGame === ws) this.pendingNewGame = null;
        if (this.pendingDraw === ws) this.pendingDraw = null;
        if (this.pendingEnd && (this.pendingEnd.requester === ws || this.pendingEnd.opponent === ws)) this.pendingEnd = null;
        if (this.pendingScore && (this.pendingScore.requester === ws || this.pendingScore.opponent === ws)) {
            if (this.tcClock && this.tcClock.timed) qiMatchTimeControl.setPaused(this.tcClock, false);
            this.pendingScore = null;
            this.scoreProposalData = null;
        }
        if (this.tcNego) {
            this.tcNego = null;
            this.broadcastFlat({ type: 'timeControlReset', reason: 'playerLeft' });
        }
        if (slot) this.slotJoinedAt[slot] = null;
    }
}

module.exports = {
    initRoom(room) {
        room.gameLogic = new InvisibleStone2WeiqiRoom(room);
        qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
    }
};
