'use strict';

const { QiTwoPlayerRoomBase, qiProtocol, qiMatchTimeControl, squareWuziqiRules,
    qiBoardSeatOverlay, encodeOpeningPositionCompact, applyInitialPositionCompact } = require('../common');

const HOLE = -1;
const DEFAULT_SIZE = 13;
const GAME_ID = 'sync-wuziqi';

function openPoint(board, point) {
    return !!point && Number.isInteger(point.row) && Number.isInteger(point.col) && board[point.row]?.[point.col] === 0;
}

function encodeRound({ black, white }) {
    return (black.pass ? 'Bp' : `B${black.row},${black.col}`)
        + (white.pass ? 'Wp' : `W${white.row},${white.col}`);
}

function parseSide(entry) {
    if (entry === 'p' || entry?.pass === true) return { pass: true };
    if (typeof entry === 'string') {
        if (!/^\d+,\d+$/.test(entry)) return null;
        const [row, col] = entry.split(',').map(Number);
        return { row, col };
    }
    return entry && { row: entry.row, col: entry.col };
}

function applyRound(board, { black, white }) {
    const markers = [];
    if (!black.pass && !white.pass && black.row === white.row && black.col === white.col) {
        board[black.row][black.col] = HOLE;
        return markers;
    }
    for (const [side, color] of [[black, 1], [white, 2]]) {
        if (side.pass) continue;
        board[side.row][side.col] = color;
        markers.push({ row: side.row, col: side.col, color });
    }
    return markers;
}

class SyncWuziqiRoom extends QiTwoPlayerRoomBase {
    constructor(room) {
        super(room);
        this.BOARD_SIZE = DEFAULT_SIZE;
        this.editBoardAllowedValues = [0, 1, 2, HOLE];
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
        this._clockInterval = setInterval(() => {
            if (this.gameOver || !this.tcClock) return this._stopClockTicker();
            const result = qiMatchTimeControl.drainSyncClock(this.tcClock, Date.now());
            if (!this.resolveTimeLoss(result)) this._broadcastClock();
        }, 1000);
    }

    resolveTimeLoss({ lostSlot, winnerSlot }) {
        if (!lostSlot) return false;
        this.finish(winnerSlot);
        this.recordResultText = lostSlot === 'player1' ? '黑方超时，白胜' : '白方超时，黑胜';
        this.broadcast({ type: 'broadcast', action: 'timeLoss', player: lostSlot, ...this.getState() });
        return true;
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

    _finalizeTimeControl(valid) {
        const { timed, mainMinutes, byoyomiSeconds, maxTimeouts } = valid;
        this.tcSettings = timed ? { timed, mainMinutes, byoyomiSeconds, maxTimeouts } : { timed: false };
        this.tcNego = null;
        this.matchStarted = true;
        if (timed) {
            this.tcClock = qiMatchTimeControl.createSyncClock(this.tcSettings, Date.now());
            this._startClockTicker();
        }
        const state = this.getState();
        this.broadcast({ type: 'timeControlAgreed', ...state, settings: this.tcSettings, clock: state.matchTime.clock });
    }

    get boardSize() { return this.BOARD_SIZE; }

    checkWin(row, col, colorVal) {
        return squareWuziqiRules.checkFiveInRow(this.board, row, col, colorVal, this.BOARD_SIZE);
    }

    clearPending() {
        this.pendingMoves = { player1: null, player2: null };
        this.currentPlayer = 1;
    }

    finish(winner) {
        this.gameOver = true;
        this.winner = winner;
        this.recordResultText = winner === 'draw' ? '和棋' : winner === 'player1' ? '黑胜' : '白胜';
        this.clearPending();
        qiMatchTimeControl.setPaused(this.tcClock, true);
        this._stopClockTicker();
    }

    submit(ws, slot, choice, round) {
        if (!slot) return;
        if (this.gameOver || this.pendingMoves[slot] || (round != null && round !== this.moveHistory.length + 1)) {
            this.sendState(ws);
            return;
        }
        if (!this.matchStarted || this.tcNego || !this.tcSettings) {
            ws.send(JSON.stringify({ type: 'error', message: '请先确认对局设置。' }));
            return;
        }
        if (!choice.pass && !openPoint(this.board, choice)) {
            ws.send(JSON.stringify({ type: 'error', message: '请在空点落子。' }));
            return;
        }
        if (this.resolveTimeLoss(qiMatchTimeControl.commitSyncSide(this.tcClock, slot, Date.now()))) return;
        this.pendingMoves[slot] = choice;
        const { player1: black, player2: white } = this.pendingMoves;
        if (black && white) {
            this.resolveRound({ black, white });
            return;
        }
        // 本地对战的两个座位由同一页面操作，提交后交给共用座位层切换执方。
        if (this.room.localPlay) this.currentPlayer = black ? 2 : 1;
        this.sendState(ws);
        this._broadcastClock();
    }

    resolveRound(round) {
        this.historyBoards.push(this.copyBoard(this.board));
        this.moveHistory.push(round);
        this.lastMoveMarkers = applyRound(this.board, round);
        this.clearPending();
        const wins = this.lastMoveMarkers.filter(({ row, col, color }) => this.checkWin(row, col, color));
        if (wins.length === 2) this.finish('draw');
        else if (wins.length === 1) this.finish(wins[0].color === 1 ? 'player1' : 'player2');
        else if ((round.black.pass && round.white.pass) || squareWuziqiRules.isBoardFull(this.board, this.BOARD_SIZE)) this.finish('draw');
        else qiMatchTimeControl.openSyncMoveWindow(this.tcClock, Date.now());
        this.broadcast({ type: 'broadcast', action: 'move', ...this.getState() });
    }

    undoRound() {
        if (this.gameOver) return;
        if (this.historyBoards.length) {
            this.board = this.historyBoards.pop();
            this.moveHistory.pop();
            const previous = this.moveHistory.at(-1);
            this.lastMoveMarkers = previous ? applyRound(this.copyBoard(this.board), previous) : [];
        }
        this.clearPending();
        qiMatchTimeControl.openSyncMoveWindow(this.tcClock, Date.now());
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
            submitted: { player1: !!this.pendingMoves.player1, player2: !!this.pendingMoves.player2 },
            matchTime: {
                negotiation: this.tcNego,
                settings: this.tcSettings,
                clock: this.tcClock ? qiMatchTimeControl.snapshotForClient(this.tcClock) : null
            },
            matchStarted: this.matchStarted,
            slots: {
                player1: !!this.room.getPlayerBySlot('player1'),
                player2: !!this.room.getPlayerBySlot('player2')
            }
        };
    }

    getStateForClient(ws) {
        const slot = this.room.getSlotByWs(ws);
        const local = !!this.room.localPlay && ws?.localPlay === this.room.localPlay;
        return { ...this.getState(), mySyncPending: this.pendingMoves[slot] ?? null,
            localSyncPending: local ? this.pendingMoves.player1 : null };
    }

    sendState(ws) {
        ws.send(JSON.stringify({ type: 'gameState', ...this.getStateForClient(ws) }));
    }

    getMoveCount() {
        return this.moveHistory.length;
    }

    exportRecord() {
        return {
            format: 'muzei',
            version: 2,
            gameType: '同步五子棋',
            gameId: GAME_ID,
            boardSize: this.BOARD_SIZE,
            initialPosition: encodeOpeningPositionCompact(this),
            moves: this.moveHistory.map(encodeRound),
            result: this.gameOver ? this.winner : null,
            resultText: this.recordResultText
        };
    }

    static parseTurnEntry(entry) {
        if (typeof entry === 'string') {
            const match = /^B(p|\d+,\d+)W(p|\d+,\d+)$/.exec(entry);
            if (!match) return null;
            return { black: parseSide(match[1]), white: parseSide(match[2]) };
        }
        return entry && { black: parseSide(entry.black), white: parseSide(entry.white) };
    }

    importRecord(data, requesterWs) {
        const reject = message => requesterWs.send(JSON.stringify({ type: 'error', message }));
        if (data?.gameId !== GAME_ID) return reject('棋谱格式不匹配（需要同步五子棋棋谱）。');
        const size = data.boardSize ?? DEFAULT_SIZE;
        if (!Number.isInteger(size) || size < 7 || size > 15) return reject('棋谱中棋盘大小无效。');
        const opening = Array.from({ length: size }, () => Array(size).fill(0));
        applyInitialPositionCompact(opening, size, data.initialPosition);
        if (opening.some(row => row.some(value => !this.editBoardAllowedValues.includes(value)))) {
            return reject('棋谱初始局面包含非法棋子。');
        }
        if (!Array.isArray(data.moves ?? [])) return reject('棋谱着法格式无效。');
        const board = this.copyBoard(opening);
        const turns = [];
        const snapshots = [];
        let lastMoveMarkers = [];
        for (const [index, entry] of (data.moves ?? []).entries()) {
            const turn = SyncWuziqiRoom.parseTurnEntry(entry);
            if (!turn || ![turn.black, turn.white].every(choice => choice?.pass || openPoint(board, choice))) {
                return reject(`棋谱回放失败：第${index + 1}回合着法无效。`);
            }
            snapshots.push(this.copyBoard(board));
            lastMoveMarkers = applyRound(board, turn);
            turns.push(turn);
        }
        this.BOARD_SIZE = size;
        this.resetToEmpty();
        this.openingBoard = opening;
        this.board = board;
        this._qiOpeningEdited = opening.some(row => row.some(value => value !== 0));
        this.historyBoards = snapshots;
        this.moveHistory = turns;
        this.lastMoveMarkers = lastMoveMarkers;
        if (turns.length > 0) {
            this.matchStarted = true;
            this.tcSettings = { timed: false };
        }
        if (data.timeControl?.enabled) {
            const { mainMinutes, byoyomiSeconds, maxTimeouts } = data.timeControl;
            this.tcSettings = { timed: true, mainMinutes, byoyomiSeconds, maxTimeouts };
        }
        if (data.result || data.resultText) {
            this.gameOver = true;
            this.winner = data.result || null;
            this.recordResultText = data.resultText || null;
        }
        this.broadcast({ type: 'importSuccess', ...this.getState(), replayData: {
            boardSize: size, initialBoard: opening, moves: turns
        } });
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
        if (newSize === this.BOARD_SIZE) return true;
        qiProtocol.prepareRoomSettingsChange(this);
        this.BOARD_SIZE = newSize;
        this.resetToEmpty();
        this.broadcast({ type: 'boardSizeChanged', boardSize: this.BOARD_SIZE });
        this.broadcast({ type: 'gameState', ...this.getState() });
        return true;
    }

    resetToEmpty() {
        this._stopClockTicker();
        this.board = Array.from({ length: this.BOARD_SIZE }, () => Array(this.BOARD_SIZE).fill(0));
        this.openingBoard = this.copyBoard(this.board);
        this.historyBoards = [];
        this.lastMoveMarkers = [];
        this.moveHistory = [];
        this.gameOver = false;
        this.winner = null;
        this.recordResultText = null;
        this.clearPending();
        this.pendingNewGame = null;
        this.pendingUndo = null;
        this.pendingDraw = null;
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this.matchStarted = false;
    }

    resetGame() {
        this.resetToEmpty();
        qiProtocol.releaseAllSeats(this);
        this.broadcast({ type: 'newGameStarted', ...this.getState() });
    }

    onResignResolved(resignSlot) {
        this.finish(resignSlot === 'player1' ? 'player2' : 'player1');
        this.recordResultText = resignSlot === 'player1' ? '白中盘胜' : '黑中盘胜';
    }

    onDrawResolved() {
        this.finish('draw');
    }

    handleMessage(ws, msg) {
        const slot = this.room.getSlotByWs(ws);
        switch (msg.type) {
            case 'selectColor':
                qiProtocol.selectColor(this, ws, msg);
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
                this.submit(ws, slot, { row: msg.row, col: msg.col }, msg.round);
                break;
            case 'pass':
                this.submit(ws, slot, { pass: true }, msg.round);
                break;
            case 'requestUndo': {
                if (!slot || this.gameOver || (!this.moveHistory.length && !Object.values(this.pendingMoves).some(Boolean))) break;
                const opponent = this.room.getPlayerBySlot(slot === 'player1' ? 'player2' : 'player1');
                if (!opponent) this.undoRound();
                else {
                    this.pendingUndo = { requester: ws, opponent, round: this.moveHistory.length };
                    opponent.send(JSON.stringify({ type: 'undoRequest' }));
                }
                break;
            }
            case 'undoResponse': {
                if (this.pendingUndo?.opponent !== ws) break;
                const { requester, round } = this.pendingUndo;
                this.pendingUndo = null;
                if (msg.accept && round === this.moveHistory.length) this.undoRound();
                else requester.send(JSON.stringify({ type: 'error', message: msg.accept ? '对局已进入下一回合，请重新申请悔棋。' : '对方拒绝悔棋。' }));
                break;
            }
            case 'resign':
                if (!this.gameOver) qiProtocol.resign(this, ws, slot);
                break;
            case 'requestNewGame':
                qiProtocol.requestNewGame(this, ws, slot);
                break;
            case 'newGameResponse':
                if (slot && this.pendingNewGame !== ws) qiProtocol.newGameResponse(this, ws, msg);
                break;
            case 'requestDraw':
                if (!this.gameOver) qiProtocol.requestDraw(this, ws, slot);
                break;
            case 'drawResponse':
                if (!this.gameOver && slot && this.pendingDraw !== ws) qiProtocol.drawResponse(this, ws, msg);
                break;
        }
    }

    onPlayerLeave(ws) {
        const slot = this.room.getSlotByWs(ws);
        if (!slot) return;
        this.room.broadcast({ type: 'playerLeft', slot });
        this.slotJoinedAt[slot] = null;
        if (this.pendingUndo?.requester === ws || this.pendingUndo?.opponent === ws) this.pendingUndo = null;
        this.pendingNewGame = null;
        this.pendingDraw = null;
        if (this.tcNego) {
            this.tcNego = null;
            this.room.broadcast({ type: 'timeControlReset', reason: 'playerLeft' });
        }
    }
}

module.exports = {
    initRoom(room) {
        room.gameLogic = new SyncWuziqiRoom(room);
        qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
        room.applyRecordMove = (scratch, _slot, move) => {
            const game = scratch.gameLogic;
            const round = SyncWuziqiRoom.parseTurnEntry(move);
            if (!round || ![round.black, round.white].every(choice => choice?.pass || openPoint(game.board, choice))) return;
            game.resolveRound(round);
        };
    }
};

