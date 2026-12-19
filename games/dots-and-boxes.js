'use strict';

const { QiTwoPlayerRoomBase, qiProtocol, qiMatchTimeControl, qiBoardSeatOverlay,
    encodeOpeningPositionCompact, applyInitialPositionCompact } = require('../common');

const DEFAULT_SIZE = 9;
const validSize = n => Number.isInteger(n) && n >= 3 && n <= 19;

// 只检查落子点周围的四个小格。每格以左下角的行、列编号。
function completedBoxes(board, row, col) {
    const boxes = [];
    for (let r = row - 1; r <= row; r++) {
        for (let c = col - 1; c <= col; c++) {
            if (board[r]?.[c] && board[r][c + 1] && board[r + 1]?.[c] && board[r + 1][c + 1])
                boxes.push([r, c]);
        }
    }
    return boxes;
}

function parseMove(entry) {
    if (typeof entry === 'string') {
        const match = /^([BW])(\d+),(\d+)$/.exec(entry);
        return match && { player: match[1] === 'B' ? 'player1' : 'player2', row: +match[2], col: +match[3] };
    }
    return entry && (!entry.type || entry.type === 'move') ? entry : null;
}

class DotsAndBoxesRoom extends QiTwoPlayerRoomBase {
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
        // 编辑摆入的棋子没有手序，已经围满的格子不属于任何一方。
        this.boxCounts = { player1: 0, player2: 0 };
        this.currentPlayer = 1;
    }

    onMatchStarted() {
        if (this.board.every(row => row.every(Boolean))) this.finishByScore();
    }

    finishByScore() {
        const diff = this.boxCounts.player1 - this.boxCounts.player2;
        this.gameOver = true;
        this.winner = diff > 0 ? 'player1' : diff < 0 ? 'player2' : 'draw';
        this.recordResultText = diff === 0 ? '和棋' : (diff > 0 ? '黑胜' : '白胜') + Math.abs(diff) + '格';
        this._stopClockTicker();
    }

    place(slot, row, col) {
        if (this.gameOver || slot !== this.expectedSlot() || !Number.isInteger(row)
            || !Number.isInteger(col) || this.board[row]?.[col] !== 0) return false;
        const color = this.currentPlayer;
        this.historyBoards.push(this.copyBoard(this.board));
        this.board[row][col] = color;
        const gained = completedBoxes(this.board, row, col).length;
        this.moveHistory.push({ type: 'move', player: slot, row, col, gained });
        this.lastMoveMarkers = [{ row, col, color }];
        this.boxCounts[slot] += gained;
        if (!gained) this.currentPlayer = 3 - color;
        if (this.board.every(line => line.every(Boolean))) this.finishByScore();
        return true;
    }

    undoStepsFor(slot) {
        if (this.room.localPlay) return 1;
        // 返回申请方上一次落子之前，期间对方可能连续走了多手。
        for (let i = this.moveHistory.length - 1; i >= 0; i--) {
            if (this.moveHistory[i].player === slot) return this.moveHistory.length - i;
        }
        return this.moveHistory.length + 1;
    }

    performUndoSteps(steps) {
        while (steps-- > 0) {
            const move = this.moveHistory.pop();
            this.board = this.historyBoards.pop();
            this.boxCounts[move.player] -= move.gained;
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
            boxCounts: { ...this.boxCounts },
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
            gameType: '点格棋',
            gameId: 'dots-and-boxes',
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
        this.openingBoard = this.copyBoard(this.board);
        this.afterEditBoard();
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
        if (!data || data.gameId !== 'dots-and-boxes') {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱格式不匹配（需要点格棋棋谱）。' }));
            return;
        }
        const newSize = data.boardSize ?? DEFAULT_SIZE;
        if (!validSize(newSize) || !Array.isArray(data.moves ?? [])) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋盘大小或着法格式无效。' }));
            return;
        }
        // 在临时棋盘上逐手验证，包括得分后必须继续行动的规则。
        const replay = new DotsAndBoxesRoom(this.room);
        replay.BOARD_SIZE = newSize;
        replay.resetToEmpty();
        const initial = data.initialPosition ?? [];
        if (!Array.isArray(initial) || initial.some(s => typeof s !== 'string' || !/^[BW]\d+,\d+$/.test(s)
            || s.slice(1).split(',').some(v => +v >= newSize))) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱的初始局面无效。' }));
            return;
        }
        applyInitialPositionCompact(replay.board, newSize, initial);
        replay.openingBoard = replay.copyBoard(replay.board);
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
            'lastMoveMarkers', 'boxCounts', 'gameOver', 'winner', 'recordResultText']) this[key] = replay[key];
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
                initialPosition: initial,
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
        room.gameLogic = new DotsAndBoxesRoom(room);
        if (typeof qiBoardSeatOverlay !== 'undefined' && qiBoardSeatOverlay) qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
    }
};
