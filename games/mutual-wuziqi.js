const { QiTwoPlayerRoomBase, qiProtocol, qiMatchTimeControl, squareWuziqiRules, qiBoardSeatOverlay, encodeOpeningPositionCompact, applyInitialPositionCompact } = require('../common');

class MutualWuziqiRoom extends QiTwoPlayerRoomBase {
    constructor(room, size = 13) {
        super(room);
        this.BOARD_SIZE = size;
        this.resetToEmpty();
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

    get boardSize() { return this.BOARD_SIZE; }

    markers(move) {
        if (!move || move.type === 'pass') return [];
        const color = move.player === 'player1' ? 1 : 2;
        const marks = [{ row: move.row, col: move.col, color }];
        if (move.second) marks.push({ ...move.second, color: 3 - color });
        return marks;
    }

    hasSecond(board, row, col) {
        for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
                if (Math.abs(dr) + Math.abs(dc) <= 2 && board[row + dr]?.[col + dc] === 0) return true;
            }
        }
        return false;
    }

    // 两子共用一条记录、一个悔棋快照、一次计时交接。先在副本上校验。
    playHand(msg, player) {
        const color = this.currentPlayer;
        if (this.gameOver || player !== 'player' + color) return false;
        const first = this.pendingFirst;
        if (first && (msg.type !== 'move' || msg.row !== first.row || msg.col !== first.col || !msg.second))
            return false;
        const move = { type: msg.type, player };
        const board = this.copyBoard(this.board);
        let winner = null;
        if (msg.type === 'pass') {
            if (msg.row != null || msg.col != null || msg.second != null) return false;
            if (this.moveHistory.at(-1)?.type === 'pass') winner = 'draw';
        } else if (msg.type === 'move') {
            const { row, col, second } = msg;
            const empty = (r, c) => Number.isInteger(r) && Number.isInteger(c) && board[r]?.[c] === 0;
            if (!empty(row, col)) return false;
            board[row][col] = color;
            move.row = row;
            move.col = col;
            if (squareWuziqiRules.checkFiveInRow(board, row, col, color, this.BOARD_SIZE)) {
                winner = player;
            } else if (second != null) {
                const { row: r, col: c } = second;
                if (!empty(r, c) || Math.abs(row - r) + Math.abs(col - c) > 2) return false;
                board[r][c] = 3 - color;
                move.second = { row: r, col: c };
                if (squareWuziqiRules.checkFiveInRow(board, r, c, 3 - color, this.BOARD_SIZE))
                    winner = 'player' + (3 - color);
            } else if (this.hasSecond(board, row, col)) {
                // 锁定首子，待第二点合法后再写入整手。此时不换方、不刷新读秒。
                if (!msg.firstOnly) return false;
                this.pendingFirst = { row, col };
                return true;
            }
            if (!winner && squareWuziqiRules.isBoardFull(board, this.BOARD_SIZE)) winner = 'draw';
        } else return false;

        this.pendingFirst = null;
        this.historyBoards.push(this.board);
        this.board = board;
        this.moveHistory.push(move);
        this.lastMoveMarkers = this.markers(move);
        this.currentPlayer = 3 - color;
        if (winner) {
            this.gameOver = true;
            this.winner = winner;
            this.recordResultText = { player1: '黑胜', player2: '白胜', draw: '和棋' }[winner];
        }
        return true;
    }

    performUndoSteps(steps) {
        const keep = this.moveHistory.length - steps;
        this.currentPlayer = this.moveHistory[keep].player === 'player1' ? 1 : 2;
        this.board = this.historyBoards[keep];
        this.moveHistory.length = this.historyBoards.length = keep;
        this.lastMoveMarkers = this.markers(this.moveHistory.at(-1));
        this._syncClockAfterTurnChange();
        this.broadcast({ type: 'broadcast', action: 'undoAccept', ...this.getState() });
    }

    getState() {
        return {
            board: this.board,
            boardSize: this.BOARD_SIZE,
            currentPlayer: this.currentPlayer,
            numberOfHands: this.moveHistory.length + 1,
            pendingFirst: this.gameOver ? null : this.pendingFirst,
            lastMoveMarkers: this.lastMoveMarkers,
            gameOver: this.gameOver,
            winner: this.winner,
            recordResultText: this.recordResultText,
            moveCoords: this.moveHistory.slice(),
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
            gameType: '互助五子棋',
            gameId: 'mutual-wuziqi',
            initialPosition: encodeOpeningPositionCompact(this),
            boardSize: this.BOARD_SIZE,
            moves: this.moveHistory.map(m => {
                const p = (m.player === 'player1' ? 'B' : 'W');
                return m.type === 'pass' ? `${p}p` : p + m.row + ',' + m.col
                    + (m.second ? ';' + m.second.row + ',' + m.second.col : '');
            }),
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
        this.pendingFirst = null;
        this.board = Array(this.BOARD_SIZE).fill().map(() => Array(this.BOARD_SIZE).fill(0));
        this.openingBoard = this.copyBoard(this.board);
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
        this.matchStarted = false;
        this._stopClockTicker();
    }

    setBoardSize(newSize, requesterWs) {
        if (!Number.isInteger(newSize) || newSize < 7 || newSize > 21) {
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
        const fail = message => requesterWs.send(JSON.stringify({ type: 'error', message }));
        if (data?.gameId !== 'mutual-wuziqi' || !Array.isArray(data.moves))
            return fail('需要互助五子棋棋谱。');
        const n = data.boardSize;
        if (!Number.isInteger(n) || n < 7 || n > 21) return fail('棋谱中棋盘大小无效。');
        const replay = new MutualWuziqiRoom(this.room, n);
        const opening = data.initialPosition ?? [];
        if (!Array.isArray(opening) || opening.some(s => {
            const m = /^([BW])(\d+),(\d+)$/.exec(s);
            return !m || +m[2] >= n || +m[3] >= n;
        })) return fail('棋谱的初始局面无效。');
        applyInitialPositionCompact(replay.board, n, opening);
        replay.openingBoard = replay.copyBoard(replay.board);
        for (const [i, raw] of data.moves.entries()) {
            const m = /^([BW])(?:p|(\d+),(\d+)(?:;(\d+),(\d+))?)$/.exec(raw);
            const invalid = () => fail('棋谱第' + (i + 1) + '手不合法。');
            if (!m) return invalid();
            const move = m[2] == null ? { type: 'pass' } : { type: 'move', row: +m[2], col: +m[3] };
            if (m[4] != null) move.second = { row: +m[4], col: +m[5] };
            if (!replay.playHand(move, m[1] === 'B' ? 'player1' : 'player2')) return invalid();
        }
        if (['player1', 'player2', 'draw'].includes(data.result)) {
            replay.gameOver = true;
            replay.winner = data.result;
            replay.recordResultText = data.resultText || replay.recordResultText;
        }
        replay.matchStarted = !!(data.moves.length || replay.gameOver);
        if (replay.matchStarted) {
            const tc = data.timeControl;
            replay.tcSettings = tc?.enabled ? { timed: true, mainMinutes: tc.mainMinutes,
                byoyomiSeconds: tc.byoyomiSeconds, maxTimeouts: tc.maxTimeouts } : { timed: false };
        }
        this._stopClockTicker();
        Object.assign(this, replay);
        this.broadcast({
            type: 'importSuccess', ...this.getState(),
            replayData: { boardSize: n, initialBoard: this.openingBoard, moves: this.moveHistory.slice() }
        });
    }

    /** 认输：resignSlot 是**认输方**（公共层契约），player1 执黑 */
    onResignResolved(resignSlot) {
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

            case 'move':
            case 'pass':
                if (!this._timeAllowsPlay(slot) || !this._drainClockBeforeMove(slot)) return;
                if (msg.hand != null && msg.hand !== this.moveHistory.length + 1) return;
                if (!this.playHand(msg, slot)) {
                    ws.send(JSON.stringify({ type: 'gameState', ...this.getState() }));
                    ws.send(JSON.stringify({ type: 'error', message: this.pendingFirst
                        ? '己方棋子已落下，请在候选点替对方落子。' : '落子无效，请重新选择。' }));
                    return;
                }
                if (this.pendingFirst) {
                    this.broadcast({ type: 'gameState', ...this.getState() });
                    return;
                }
                if (this.gameOver) this._stopClockTicker();
                else this._syncClockAfterTurnChange();
                this.broadcast({ type: 'broadcast', action: msg.type, ...this.getState() });
                break;

            case 'requestUndo':
            case 'undoResponse':
                if (this.pendingFirst) {
                    if (msg.type === 'undoResponse') this.pendingUndo = null;
                    ws.send(JSON.stringify({ type: 'error', message: '请在本手完成后再悔棋。' }));
                    return;
                }
                qiProtocol.handleHistoryUndo(this, ws, msg, slot);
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
        this.resetToEmpty();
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
        room.gameLogic = new MutualWuziqiRoom(room);
        if (typeof qiBoardSeatOverlay !== 'undefined' && qiBoardSeatOverlay) qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
    }
};
