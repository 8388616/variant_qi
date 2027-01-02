'use strict';

const { QiTwoPlayerRoomBase, qiProtocol, qiMatchTimeControl, qiBoardSeatOverlay,
    encodeOpeningPositionCompact, applyInitialPositionCompact } = require('../common');

const DEFAULT_SIZE = 9;
const validSize = n => Number.isInteger(n) && n >= 7 && n <= 19;

// 每条射线最多走一周，遇到棋子立即停止。同一目标可从两个方向到达。
const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function targets(board, pawn) {
    const n = board.length;
    const points = new Set();
    for (const [dr, dc] of directions) {
        for (let i = 1; i < n; i++) {
            const r = (pawn.row + dr * i + n) % n;
            const c = (pawn.col + dc * i + n) % n;
            if (board[r][c]) break;
            points.add(r * n + c);
        }
    }
    return points;
}

function center(n) {
    // 行号自下而上，偶数路取中心四点中的右上点。
    const mid = Math.floor(n / 2);
    return { row: mid, col: mid };
}

function localCounts(board, pawn) {
    const n = board.length;
    const counts = [0, 0, 0];
    counts[board[pawn.row][pawn.col]]++;
    for (const [dr, dc] of directions) {
        counts[board[(pawn.row + dr + n) % n][(pawn.col + dc + n) % n]]++;
    }
    return counts;
}

function parseMove(entry) {
    if (typeof entry === 'string') {
        const match = /^([BW])(\d+),(\d+)$/.exec(entry);
        return match && { player: match[1] === 'B' ? 'player1' : 'player2', row: +match[2], col: +match[3] };
    }
    return entry && (!entry.type || entry.type === 'move') ? entry : null;
}

class TorusTrikeRoom extends QiTwoPlayerRoomBase {
    constructor(room) {
        super(room);
        this.BOARD_SIZE = DEFAULT_SIZE;
        this.resetToEmpty();
    }

    get boardSize() { return this.BOARD_SIZE; }
    expectedSlot() { return this.currentPlayer === 1 ? 'player1' : 'player2'; }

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
        const expect = this.expectedSlot();
        return slot === expect;
    }

    _drainClockBeforeMove(slot) {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return true;
        const expect = this.expectedSlot();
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
        qiMatchTimeControl.setActiveSlot(this.tcClock, this.expectedSlot(), Date.now());
        this._broadcastClock();
    }

    afterEditBoard() {
        const mid = center(this.BOARD_SIZE);
        this.board[mid.row][mid.col] = 1;
        this.currentPlayer = 2;
        this.lastMoveMarkers = [];
    }

    get pawn() {
        return this.moveHistory.at(-1) || center(this.BOARD_SIZE);
    }

    onMatchStarted() {
        this.checkTrapped();
    }

    checkTrapped() {
        // 上下左右均被占据，公共子才无路可走。连同脚下的棋子必有一方过半。
        const [empty, black, white] = localCounts(this.board, this.pawn);
        if (empty) return;
        this.gameOver = true;
        this.winner = black > white ? 'player1' : 'player2';
        this.recordResultText = '黑 ' + black + '∶' + white + ' 白，' + (black > white ? '黑胜' : '白胜');
        this._stopClockTicker();
    }

    place(slot, row, col) {
        if (this.gameOver || slot !== this.expectedSlot() || !Number.isInteger(row)
            || !Number.isInteger(col) || this.board[row]?.[col] !== 0
            || !targets(this.board, this.pawn).has(row * this.BOARD_SIZE + col)) return false;
        const color = this.currentPlayer;
        this.historyBoards.push(this.copyBoard(this.board));
        this.board[row][col] = color;
        this.moveHistory.push({ type: 'move', player: slot, row, col });
        this.lastMoveMarkers = [{ row, col, color }];
        this.currentPlayer = 3 - color;
        this.checkTrapped();
        return true;
    }

    undoStepsFor(slot) {
        return qiProtocol.undoStepsToLastMove(this.moveHistory, slot);
    }

    performUndoSteps(steps) {
        while (steps-- > 0) {
            const move = this.moveHistory.pop();
            this.board = this.historyBoards.pop();
            this.currentPlayer = move.player === 'player1' ? 1 : 2;
        }
        const last = this.moveHistory.at(-1);
        this.lastMoveMarkers = last ? [{ row: last.row, col: last.col, color: last.player === 'player1' ? 1 : 2 }] : [];
        this._syncClockAfterTurnChange();
        this.broadcast({ type: 'broadcast', action: 'undoAccept', ...this.getState() });
    }

    getState() {
        return {
            board: this.board,
            boardSize: this.BOARD_SIZE,
            currentPlayer: this.currentPlayer,
            numberOfHands: this.moveHistory.length + 1,
            lastMoveMarkers: this.lastMoveMarkers,
            gameOver: this.gameOver,
            winner: this.winner,
            recordResultText: this.recordResultText,
            moveCoords: this.moveHistory,
            initialBoard: this.openingBoard,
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
            gameType: '环面围猎棋',
            gameId: 'torus-trike',
            boardSize: this.BOARD_SIZE,
            initialPosition: encodeOpeningPositionCompact(this),
            moves: this.moveHistory.map(m => (m.player === 'player1' ? 'B' : 'W') + m.row + ',' + m.col),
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
        this.afterEditBoard();
        this.openingBoard = this.copyBoard(this.board);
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
        if (!validSize(newSize)) {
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
        if (!data || data.gameId !== 'torus-trike') {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱格式不匹配（需要环面围猎棋棋谱）。' }));
            return;
        }
        const newSize = data.boardSize ?? DEFAULT_SIZE;
        if (!validSize(newSize) || !Array.isArray(data.moves ?? [])) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋盘大小或着法格式无效。' }));
            return;
        }
        // 在临时棋盘上逐手验证，只提交合法棋谱。
        const replay = new TorusTrikeRoom(this.room);
        replay.BOARD_SIZE = newSize;
        replay.resetToEmpty();
        const initial = data.initialPosition ?? [];
        if (!Array.isArray(initial) || initial.some(s => typeof s !== 'string' || !/^[BW]\d+,\d+$/.test(s)
            || s.slice(1).split(',').some(v => +v >= newSize))) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱的初始局面无效。' }));
            return;
        }
        applyInitialPositionCompact(replay.board, newSize, initial);
        const mid = center(newSize);
        if (replay.board[mid.row][mid.col] !== 1) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '公共子初始位置必须是黑子。' }));
            return;
        }
        replay.openingBoard = replay.copyBoard(replay.board);
        replay.checkTrapped();
        for (const [i, entry] of (data.moves ?? []).entries()) {
            const move = parseMove(entry);
            if (!move || !replay.place(move.player, move.row, move.col)) {
                requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱第' + (i + 1) + '手不合法。' }));
                return;
            }
        }
        this.BOARD_SIZE = newSize;
        this.resetToEmpty();
        for (const key of ['board', 'openingBoard', 'currentPlayer', 'historyBoards', 'moveHistory',
            'lastMoveMarkers', 'gameOver', 'winner', 'recordResultText']) this[key] = replay[key];
        if (!this.gameOver && ['player1', 'player2', 'draw'].includes(data.result)) {
            this.gameOver = true;
            this.winner = data.result;
            this.recordResultText = data.resultText ? String(data.resultText) : '';
        }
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
                initialPosition: encodeOpeningPositionCompact(this),
                moves: this.moveHistory
            }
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
                if (this.gameOver) return;
                if (!this._timeAllowsPlay(slot)) return;
                if (!this._drainClockBeforeMove(slot)) return;
                if (!this.place(slot, msg.row, msg.col)) return;
                this.pendingUndo = null;
                this._syncClockAfterTurnChange();
                this.broadcast({ type: 'broadcast', action: 'move', ...this.getState() });
                break;

            case 'requestUndo':
                qiProtocol.undoWuziqiHistory(this, ws, msg, slot);
                break;

            case 'undoResponse':
                if (!slot || !this.pendingUndo || this.pendingUndo.requester === ws) return;
                qiProtocol.undoResponseWuziqiHistory(this, ws, msg);
                break;

            case 'resign':
                if (!slot || this.gameOver) return;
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
    TorusTrikeRoom,
    initRoom(room) {
        room.gameLogic = new TorusTrikeRoom(room);
        if (typeof qiBoardSeatOverlay !== 'undefined' && qiBoardSeatOverlay) qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
    }
};
