/**
 * 随机色五子棋（random-colour-wuziqi）：在普通五子棋基础上，每颗棋子落子前随机生成一个
 * Lab 颜色（L 固定 50，a、b 各在 -128~127 内随机），双方都能在 score-box 里看到颜色预览。
 *
 * 胜负与「连五方」无关，只看五连棋子的颜色（与棋子归属黑/白无关）：
 *   · 任意一条横/竖/斜线上连续五颗棋子，sum(a) − sum(b) > 512 → 黑方获胜；
 *   · 任意一条横/竖/斜线上连续五颗棋子，sum(b) − sum(a) > 512 → 白方获胜；
 *   · 棋盘下满仍没有上述情况 → 和棋。
 * 黑先白后、认输/限时/悔棋/棋谱导入导出等房间功能与五子棋一致。
 */
const { QiTwoPlayerRoomBase, qiProtocol, qiMatchTimeControl, qiBoardSeatOverlay } = require('../common');

const WIN_MARGIN = 512;
const COLOUR_MIN = -128;
const COLOUR_MAX = 127;
const WIN_DIRECTIONS = [[0, 1], [1, 0], [1, 1], [1, -1]];

/** -128~127 的随机整数（Lab 的 a / b 分量） */
function randomChannel() {
    return COLOUR_MIN + Math.floor(Math.random() * (COLOUR_MAX - COLOUR_MIN + 1));
}

/** 生成一颗棋子的 Lab 颜色（L 固定 50，站点只需要存 a/b） */
function randomColour() {
    return { a: randomChannel(), b: randomChannel() };
}

function cloneColour(colour) {
    return colour ? { a: colour.a, b: colour.b } : null;
}

/** 棋谱/前端传回来的颜色：容错并夹取到 -128~127 */
function normaliseColour(colour) {
    if (!colour || typeof colour !== 'object') return null;
    const a = Number(colour.a);
    const b = Number(colour.b);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return {
        a: Math.min(COLOUR_MAX, Math.max(COLOUR_MIN, Math.round(a))),
        b: Math.min(COLOUR_MAX, Math.max(COLOUR_MIN, Math.round(b)))
    };
}

/** 旧棋谱/外来棋谱没有颜色时用确定性颜色补齐（同一份棋谱每次导入颜色一致） */
function fallbackColour(index) {
    const i = Math.max(0, Number(index) | 0);
    const span = COLOUR_MAX - COLOUR_MIN + 1;
    return { a: COLOUR_MIN + ((i * 37 + 11) % span), b: COLOUR_MIN + ((i * 53 + 29) % span) };
}

function emptyColourGrid(size) {
    return Array.from({ length: size }, () => Array(size).fill(null));
}

class RandomColourWuziqiRoom extends QiTwoPlayerRoomBase {
    constructor(room) {
        super(room);
        this.BOARD_SIZE = 13;
        this.board = Array(this.BOARD_SIZE).fill().map(() => Array(this.BOARD_SIZE).fill(0));
        if (this.openingBoard === undefined) this.openingBoard = (typeof this.copyBoard === 'function' ? this.copyBoard(this.board) : (Array.isArray(this.board[0]) ? this.board.map(r => r.slice()) : this.board.slice()));
        this.stoneColours = emptyColourGrid(this.BOARD_SIZE);
        this.pendingColor = randomColour();
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.lastMoveMarkers = [];
        this.moveHistory = [];
        this.gameOver = false;
        this.winner = null;
        this.recordResultText = null;
        this.pendingNewGame = null;
        this.pendingUndo = null;
        this.pendingDraw = null;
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
        this.broadcast({ type: 'clockUpdate', clock: qiMatchTimeControl.snapshotForClient(this.tcClock) });
    }

    _startClockTicker() {
        this._stopClockTicker();
        if (!this.tcClock || !this.tcClock.timed) return;
        this._clockInterval = setInterval(() => {
            if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
            const { lostSlot, winnerSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
            if (lostSlot) {
                this._stopClockTicker();
                this.gameOver = true;
                this.winner = winnerSlot;
                this.pendingColor = null;
                this.recordResultText = lostSlot === 'player1' ? '黑方超时，白胜' : '白方超时，黑胜';
                this.broadcast({ type: 'broadcast', action: 'timeLoss', player: lostSlot, winner: winnerSlot, ...this.getState() });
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
    afterColorAssigned(ws, slot) {
        this.slotJoinedAt[slot] = Date.now();
        this._maybeBeginTimeNegotiation();
    }
    _timeAllowsPlay(slot) {
        if (this.gameOver || !this.matchStarted || this.tcNego || this.tcSettings === null) return false;
        const expect = this.currentPlayer === 1 ? 'player1' : 'player2';
        return slot === expect;
    }

    _drainClockBeforeMove(slot) {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return true;
        const expect = this.currentPlayer === 1 ? 'player1' : 'player2';
        if (slot !== expect) return true;
        const { lostSlot, winnerSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
        if (lostSlot) {
            this._stopClockTicker();
            this.gameOver = true;
            this.winner = winnerSlot;
            this.pendingColor = null;
            this.recordResultText = lostSlot === 'player1' ? '黑方超时，白胜' : '白方超时，黑胜';
            this.broadcast({ type: 'broadcast', action: 'timeLoss', player: lostSlot, winner: winnerSlot, ...this.getState() });
            return false;
        }
        return true;
    }

    _syncClockAfterTurnChange() {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
        qiMatchTimeControl.setActiveSlot(this.tcClock, this.currentPlayer === 1 ? 'player1' : 'player2', Date.now());
        this._broadcastClock();
    }

    isBoardFull() {
        for (let r = 0; r < this.BOARD_SIZE; r++) {
            const row = this.board[r];
            for (let c = 0; c < this.BOARD_SIZE; c++) {
                if (!row || row[c] === 0) return false;
            }
        }
        return true;
    }

    /** 当前盘面上所有「连续五颗」的颜色和差值，取两侧最有利的一条 */
    _evaluateColourWin() {
        let bestBlack = -Infinity;   // max(sum(a) - sum(b))
        let bestWhite = -Infinity;   // max(sum(b) - sum(a))
        for (let r = 0; r < this.BOARD_SIZE; r++) {
            for (let c = 0; c < this.BOARD_SIZE; c++) {
                if (this.board[r][c] !== 1 && this.board[r][c] !== 2) continue;
                for (const [dr, dc] of WIN_DIRECTIONS) {
                    let sumA = 0;
                    let sumB = 0;
                    let complete = true;
                    for (let k = 0; k < 5; k++) {
                        const rr = r + dr * k;
                        const cc = c + dc * k;
                        if (rr < 0 || rr >= this.BOARD_SIZE || cc < 0 || cc >= this.BOARD_SIZE) { complete = false; break; }
                        const colour = this.stoneColours[rr] && this.stoneColours[rr][cc];
                        if (this.board[rr][cc] === 0 || !colour) { complete = false; break; }
                        sumA += colour.a;
                        sumB += colour.b;
                    }
                    if (!complete) continue;
                    const diff = sumA - sumB;
                    if (diff > bestBlack) bestBlack = diff;
                    if (-diff > bestWhite) bestWhite = -diff;
                }
            }
        }
        const blackWins = bestBlack > WIN_MARGIN;
        const whiteWins = bestWhite > WIN_MARGIN;
        if (blackWins && whiteWins) {
            // 两侧同时满足（极罕见）：谁的优势更大谁赢；完全相等时按规则顺序判黑胜
            return bestBlack >= bestWhite ? 'player1' : 'player2';
        }
        if (blackWins) return 'player1';
        if (whiteWins) return 'player2';
        return null;
    }

    _emptyColourGrid() {
        return emptyColourGrid(this.BOARD_SIZE);
    }

    /** 从 moveHistory 重建每格颜色（悔棋/导入后调用） */
    _rebuildColoursFromMoves() {
        const grid = this._emptyColourGrid();
        for (let i = 0; i < this.moveHistory.length; i++) {
            const m = this.moveHistory[i];
            if (!m || m.type === 'pass') continue;
            if (m.row < 0 || m.row >= this.BOARD_SIZE || m.col < 0 || m.col >= this.BOARD_SIZE) continue;
            grid[m.row][m.col] = normaliseColour(m.color) || fallbackColour(i);
        }
        this.stoneColours = grid;
    }

    /** 编辑盘面（公共 applyOpeningBoard 钩子）：给所有子重新随机颜色 */
    afterEditBoard() {
        const grid = this._emptyColourGrid();
        for (let r = 0; r < this.BOARD_SIZE; r++) {
            for (let c = 0; c < this.BOARD_SIZE; c++) {
                if (this.board[r][c] === 1 || this.board[r][c] === 2) grid[r][c] = randomColour();
            }
        }
        this.stoneColours = grid;
        this.pendingColor = randomColour();
    }

    /**
     * 落一手棋子：颜色用当前 pendingColor（双方已看到的预览色），随后立即掷下一手的颜色。
     * @returns {boolean} true = 本局已结束
     */
    _applyStoneMove(row, col, slot) {
        if (this.gameOver) return false;
        const playerVal = this.currentPlayer === 1 ? 1 : 2;
        const colour = cloneColour(this.pendingColor) || randomColour();
        // historyBoards 存**落子前**的盘面：悔棋 pop n 次即回到 n 手之前（颜色再按剩余着法重建）
        this.historyBoards.push(this.copyBoard(this.board));
        this.board[row][col] = playerVal;
        this.stoneColours[row][col] = colour;
        this.lastMoveMarkers = [{ row, col, color: playerVal }];
        this.moveHistory.push({ player: slot, row, col, color: cloneColour(colour) });

        const colourWinner = this._evaluateColourWin();
        if (colourWinner) {
            this.gameOver = true;
            this.winner = colourWinner;
            this.pendingColor = null;
            this.recordResultText = colourWinner === 'player1' ? '黑胜' : '白胜';
            this._stopClockTicker();
            return true;
        }

        this.currentPlayer = this.currentPlayer === 1 ? 2 : 1;
        this._syncClockAfterTurnChange();

        if (this.isBoardFull()) {
            this.gameOver = true;
            this.winner = 'draw';
            this.pendingColor = null;
            this.recordResultText = '和棋';
            this._stopClockTicker();
            return true;
        }

        this.pendingColor = randomColour();
        return false;
    }

    /** 悔棋：与五子棋同一套 historyBoards 约定，额外把每格颜色按剩余着法重建 */
    performUndoSteps(steps) {
        const n = Math.max(0, steps | 0);
        for (let i = 0; i < n; i++) {
            if (!this.historyBoards.length) break;
            this.board = this.copyBoard(this.historyBoards.pop());
            this.moveHistory.pop();
        }
        this._rebuildColoursFromMoves();
        let newPlayer = this.currentPlayer;
        for (let i = 0; i < n; i++) newPlayer = newPlayer === 1 ? 2 : 1;
        this.currentPlayer = newPlayer;
        this.lastMoveMarkers = [];
        this.pendingColor = randomColour();
        this._syncClockAfterTurnChange();
        this.broadcast({ type: 'broadcast', action: 'undoAccept', ...this.getState() });
    }

    _trailingPassCount() {
        let n = 0;
        for (let i = this.moveHistory.length - 1; i >= 0; i--) {
            if (this.moveHistory[i].type === 'pass') n++;
            else break;
        }
        return n;
    }

    wireMoveCoords() {
        return this.moveHistory.map(m => {
            if (m.type === 'pass') return { type: 'pass', player: m.player };
            return { type: 'move', player: m.player, row: m.row, col: m.col, color: cloneColour(m.color) };
        });
    }

    /** 着法表：由 moveHistory 派生（棋谱/回放/导入导出共用），不要单独维护 */
    get moveCoords() { return this.wireMoveCoords(); }
    set moveCoords(_v) { /* 派生属性，忽略赋值 */ }

    getState() {
        return {
            board: this.board,
            boardSize: this.BOARD_SIZE,
            stoneColors: this.stoneColours.map(row => row.map(cloneColour)),
            pendingColor: cloneColour(this.pendingColor),
            currentPlayer: this.currentPlayer,
            numberOfHands: this.moveHistory.length + 1,
            lastMoveMarkers: this.lastMoveMarkers,
            gameOver: this.gameOver,
            winner: this.winner,
            recordResultText: this.recordResultText,
            moveCoords: this.wireMoveCoords(),
            matchTime: {
                negotiation: this.tcNego,
                settings: this.tcSettings,
                clock: this.tcClock && this.tcClock.timed ? qiMatchTimeControl.snapshotForClient(this.tcClock) : null
            },
            matchStarted: this.matchStarted,
            slots: {
                player1: !!this.room.getPlayerBySlot('player1'),
                player2: !!this.room.getPlayerBySlot('player2')
            }
        };
    }

    getMoveCount() {
        return this.moveHistory.length;
    }

    exportRecord() {
        return {
            format: 'muzei',
            version: 2,
            gameType: '随机色五子棋',
            gameId: 'random-colour-wuziqi',
            boardSize: this.BOARD_SIZE,
            moves: this.moveHistory.map(m => {
                const p = (m.player === 'player1' ? 'B' : 'W');
                return m.type === 'pass' ? `${p}p` : `${p}${m.row},${m.col}`;
            }),
            // 与 moves 一一对应：虚着为 null；落子为 {a,b}（L 固定 50）
            moveColors: this.moveHistory.map(m => (m.type === 'pass' ? null : cloneColour(m.color))),
            result: this.gameOver ? this.winner : null,
            timeControl: this.tcSettings ? {
                enabled: this.tcSettings.timed === true,
                mainMinutes: this.tcSettings.timed ? this.tcSettings.mainMinutes : 0,
                byoyomiSeconds: this.tcSettings.timed ? this.tcSettings.byoyomiSeconds : 0,
                maxTimeouts: this.tcSettings.timed ? this.tcSettings.maxTimeouts : 0
            } : null,
            resultText: this.recordResultText
        };
    }

    resetToEmpty() {
        this.board = Array(this.BOARD_SIZE).fill().map(() => Array(this.BOARD_SIZE).fill(0));
        this.stoneColours = emptyColourGrid(this.BOARD_SIZE);
        this.pendingColor = randomColour();
        // 开局盘面跟着一起重置：换棋盘大小后若还留着旧尺寸的 openingBoard，
        // 棋谱/房间分享的分支会按错误尺寸重建盘面。
        this.openingBoard = this.copyBoard(this.board);
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.lastMoveMarkers = [];
        this.moveHistory = [];
        this.gameOver = false;
        this.importReplayNoJudge = false;
        this.winner = null;
        this.recordResultText = null;
        this.pendingNewGame = null;
        this.pendingUndo = null;
        this.pendingDraw = null;
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this.matchStarted = false;
        this._stopClockTicker();
    }

    setBoardSize(newSize, requesterWs) {
        if (!Number.isInteger(newSize) || newSize < 7 || newSize > 15) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋盘大小无效。' }));
            return false;
        }
        if (!qiProtocol.canChangeRoomSettings(this)) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '已有多人落座，不能修改棋盘大小' }));
            return false;
        }
        qiProtocol.prepareRoomSettingsChange(this);
        this.BOARD_SIZE = newSize;
        this.resetToEmpty();
        this.broadcast({ type: 'boardSizeChanged', boardSize: this.BOARD_SIZE });
        this.broadcast({ type: 'gameState', ...this.getState() });
        return true;
    }

    importRecord(data, requesterWs) {
        if (!data || data.gameId !== 'random-colour-wuziqi') {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱格式不匹配（需要随机色五子棋棋谱）。' }));
            return;
        }
        const newSize = data.boardSize || 13;
        if (!Number.isInteger(newSize) || newSize < 7 || newSize > 15) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱中棋盘大小无效。' }));
            return;
        }

        this.BOARD_SIZE = newSize;
        this.resetToEmpty();

        const rawMoves = data.moves || [];
        const rawColours = Array.isArray(data.moveColors) ? data.moveColors : [];
        this.importReplayNoJudge = true;   // 回放期间不判终局（结果只按棋谱记录）
        for (let i = 0; i < rawMoves.length; i++) {
            let entry = rawMoves[i];
            if (typeof entry === 'string') {
                const player = entry[0] === 'B' ? 'player1' : 'player2';
                if (entry.length >= 2 && entry[1] === 'p') {
                    entry = { type: 'pass', player };
                } else {
                    const coords = entry.substring(1).split(',').map(Number);
                    entry = { player, row: coords[0], col: coords[1] };
                }
            }
            const slot = entry.player;
            const expect = this.currentPlayer === 1 ? 'player1' : 'player2';
            if (slot !== expect) {
                this.resetToEmpty();
                requesterWs.send(JSON.stringify({ type: 'error', message: `棋谱回放失败：第${i + 1}手行棋方与局面不符。` }));
                this.broadcast({ type: 'roomReset', ...this.getState() });
                return;
            }
            if (entry.type === 'pass') {
                this.lastMoveMarkers = [];
                this.moveHistory.push({ type: 'pass', player: slot });
                this.historyBoards.push(this.copyBoard(this.board));
                this.currentPlayer = this.currentPlayer === 1 ? 2 : 1;
                if (!this.importReplayNoJudge && this._trailingPassCount() >= 2) {
                    this.gameOver = true;
                    this.winner = 'draw';
                    this.pendingColor = null;
                    this.recordResultText = '和棋';
                    break;
                }
                continue;
            }
            const { row, col } = entry;
            if (row < 0 || row >= this.BOARD_SIZE || col < 0 || col >= this.BOARD_SIZE) {
                this.resetToEmpty();
                requesterWs.send(JSON.stringify({ type: 'error', message: `棋谱回放失败：第${i + 1}手坐标越界。` }));
                this.broadcast({ type: 'roomReset', ...this.getState() });
                return;
            }
            if (this.board[row][col] !== 0) {
                this.resetToEmpty();
                requesterWs.send(JSON.stringify({ type: 'error', message: `棋谱回放失败：第${i + 1}手无法落子。` }));
                this.broadcast({ type: 'roomReset', ...this.getState() });
                return;
            }
            const playerVal = slot === 'player1' ? 1 : 2;
            const colour = normaliseColour(rawColours[i]) || fallbackColour(i);
            this.historyBoards.push(this.copyBoard(this.board));
            this.board[row][col] = playerVal;
            this.stoneColours[row][col] = colour;
            this.lastMoveMarkers = [{ row, col, color: playerVal }];
            this.moveHistory.push({ player: slot, row, col, color: cloneColour(colour) });
            this.currentPlayer = this.currentPlayer === 1 ? 2 : 1;
        }

        this.importReplayNoJudge = false;
        // 导入不做任何判定：结果只按棋谱记录显示（局面与记录不一致时也以记录为准）。
        if (data.result === 'player1' || data.result === 'player2' || data.result === 'draw') {
            this.gameOver = true;
            this.winner = data.result;
            this.recordResultText = data.resultText ? String(data.resultText) : '';
        }
        this.pendingColor = this.gameOver ? null : randomColour();
        if (!this.matchStarted && this.moveHistory.length > 0) {
            this.matchStarted = true;
            this.tcSettings = this.tcSettings || { timed: false };
        }

        this.broadcast({
            type: 'importSuccess',
            ...this.getState(),
            boardSize: this.BOARD_SIZE,
            replayData: {
                boardSize: this.BOARD_SIZE,
                moves: this.moveHistory.map(m => {
                    const p = (m.player === 'player1' ? 'B' : 'W');
                    return m.type === 'pass' ? `${p}p` : `${p}${m.row},${m.col}`;
                }),
                moveColors: this.moveHistory.map(m => (m.type === 'pass' ? null : cloneColour(m.color)))
            }
        });
    }

    /** 认输：resignSlot 是**认输方**（公共层契约），player1 执黑 */
    onResignResolved(resignSlot) {
        this.pendingColor = null;
        this.recordResultText = resignSlot === 'player1' ? '白中盘胜' : '黑中盘胜';
    }

    handleMessage(ws, msg) {
        const slot = this.room.getSlotByWs(ws);

        switch (msg.type) {
            case 'selectColor':
                qiProtocol.selectColor(this, ws, msg);
                break;
            case 'timeControlSubmit':
                this._handleTimeControlSubmit(ws, msg);
                break;
            case 'timeControlAccept':
                this._handleTimeControlAccept(ws);
                break;

            case 'setBoardSize':
                qiProtocol.setBoardSizeObserverOnly(this, ws, msg, slot);
                break;

            case 'exportRecord':
                qiProtocol.exportRecord(this, ws);
                break;

            case 'importRecord':
                qiProtocol.importRecord(this, ws, msg);
                break;

            case 'resetRoom':
                qiProtocol.resetRoomToEmpty(this, ws);
                break;

            case 'move': {
                if (this.gameOver) return;
                if (!this._timeAllowsPlay(slot)) return;
                if (!this._drainClockBeforeMove(slot)) return;
                const { row, col } = msg;
                if (!Number.isInteger(row) || !Number.isInteger(col)) return;
                if (row < 0 || row >= this.BOARD_SIZE || col < 0 || col >= this.BOARD_SIZE) return;
                if (this.board[row][col] !== 0) return;
                this._applyStoneMove(row, col, slot);
                this.broadcast({ type: 'broadcast', action: 'move', ...this.getState() });
                break;
            }

            case 'pass':
                if (this.gameOver) return;
                if (!this._timeAllowsPlay(slot)) return;
                if (!this._drainClockBeforeMove(slot)) return;
                this.lastMoveMarkers = [];
                this.moveHistory.push({ type: 'pass', player: slot });
                this.historyBoards.push(this.copyBoard(this.board));
                this.currentPlayer = this.currentPlayer === 1 ? 2 : 1;
                if (this._trailingPassCount() >= 2) {
                    this.gameOver = true;
                    this.winner = 'draw';
                    this.pendingColor = null;
                    this.recordResultText = '和棋';
                    this._stopClockTicker();
                    this.broadcast({ type: 'broadcast', action: 'pass', ...this.getState() });
                    return;
                }
                this.pendingColor = randomColour();
                this._syncClockAfterTurnChange();
                this.broadcast({ type: 'broadcast', action: 'pass', ...this.getState() });
                break;

            case 'requestUndo':
                qiProtocol.undoWuziqiHistory(this, ws, msg, slot);
                break;

            case 'undoResponse':
                qiProtocol.undoResponseWuziqiHistory(this, ws, msg);
                break;

            case 'resign':
                qiProtocol.resign(this, ws, slot);
                this._stopClockTicker();
                break;

            case 'requestNewGame':
                qiProtocol.requestNewGame(this, ws, slot);
                break;

            case 'newGameResponse':
                qiProtocol.newGameResponse(this, ws, msg);
                break;

            case 'requestDraw':
                qiProtocol.requestDraw(this, ws, slot);
                break;

            case 'drawResponse':
                qiProtocol.drawResponse(this, ws, msg, {
                    onDrawResolved: () => {
                        this.pendingColor = null;
                        this.recordResultText = '和棋';
                        this._stopClockTicker();
                    }
                });
                break;

            default:
                break;
        }
    }

    resetGame() {
        this.board = Array(this.BOARD_SIZE).fill().map(() => Array(this.BOARD_SIZE).fill(0));
        this.stoneColours = emptyColourGrid(this.BOARD_SIZE);
        this.pendingColor = randomColour();
        // 同 resetToEmpty：开局盘面必须跟着重置
        this.openingBoard = this.copyBoard(this.board);
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.lastMoveMarkers = [];
        this.moveHistory = [];
        this.gameOver = false;
        this.importReplayNoJudge = false;
        this.winner = null;
        this.recordResultText = null;
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this.matchStarted = false;
        this._stopClockTicker();
        qiProtocol.releaseAllSeats(this);
        this.broadcast({ type: 'newGameStarted', ...this.getState(), slots: { player1: false, player2: false } });
    }

    onPlayerLeave(ws) {
        const slot = this.room.getSlotByWs(ws);
        if (slot) this.room.broadcast({ type: 'playerLeft', slot });
        if (slot) this.slotJoinedAt[slot] = null;
        if (this.tcNego) {
            this.tcNego = null;
            this.room.broadcast({ type: 'timeControlReset', reason: 'playerLeft' });
        }
    }
}

module.exports = {
    initRoom(room) {
        room.gameLogic = new RandomColourWuziqiRoom(room);
        if (typeof qiBoardSeatOverlay !== 'undefined' && qiBoardSeatOverlay) qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
    }
};
