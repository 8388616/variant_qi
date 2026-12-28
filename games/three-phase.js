'use strict';

const { QiTwoPlayerRoomBase, qiProtocol, qiMatchTimeControl, qiBoardSeatOverlay,
    encodeOpeningPositionCompact, applyInitialPositionCompact, WeiqiSuperkoHistory } = require('../common');

const DEFAULT_SIZE = 10;
const validSize = n => Number.isInteger(n) && n >= 8 && n <= 14 && n % 2 === 0;

// 黑、白、空都按正交相连分块。每一阶段读取上一阶段同化后的局面。
function assimilate(board, row, col, color) {
    if (!Number.isInteger(row) || !Number.isInteger(col) || board[row]?.[col] !== 0) return null;
    const next = board.map(line => line.slice());
    next[row][col] = color;
    const n = board.length;
    const origin = row * n + col;
    const seen = new Uint8Array(n * n);
    const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];

    function resolve(start, phase, mark) {
        if (seen[start] === mark) return;
        const group = [start];
        seen[start] = mark;
        let boundary = -1;
        for (const point of group) {
            const r = Math.floor(point / n), c = point % n;
            for (const [dr, dc] of directions) {
                const y = r + dr, x = c + dc;
                const value = next[y]?.[x];
                if (value === undefined) continue;
                if (value !== phase) {
                    if (boundary === -1) boundary = value;
                    else if (boundary !== value) boundary = 3;
                    continue;
                }
                const id = y * n + x;
                if (seen[id] !== mark) {
                    seen[id] = mark;
                    group.push(id);
                }
            }
        }
        // 无邻块或同时接触另两相，都保持原样。
        if (boundary === -1 || boundary === 3) return;
        for (const point of group) next[Math.floor(point / n)][point % n] = boundary;
    }

    // 邻接落子的对方块和空块只能同化为己方，最后一起检查落子所在的块。
    for (const phase of [3 - color, 0]) {
        for (const [dr, dc] of directions) {
            const r = row + dr, c = col + dc;
            if (next[r]?.[c] === phase) resolve(r * n + c, phase, phase + 1);
        }
    }
    resolve(origin, color, color + 1);
    return next;
}

function countStones(board) {
    const counts = [0, 0, 0];
    for (const row of board) for (const cell of row) counts[cell]++;
    return counts;
}

function isFinished([empty, black, white]) {
    return !empty || (black === 0) !== (white === 0);
}

function parseMove(entry) {
    if (typeof entry === 'string') {
        if (entry === 'Bp' || entry === 'Wp') return { type: 'pass', player: entry === 'Bp' ? 'player1' : 'player2' };
        const match = /^([BW])(\d+),(\d+)$/.exec(entry);
        return match && { player: match[1] === 'B' ? 'player1' : 'player2', row: +match[2], col: +match[3] };
    }
    return entry && (!entry.type || entry.type === 'move' || entry.type === 'pass') ? entry : null;
}

class ThreePhaseRoom extends QiTwoPlayerRoomBase {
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
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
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
        this.currentPlayer = 1;
        this.historyBoardSet = new WeiqiSuperkoHistory(this, this.boardToString(this.board));
    }

    onMatchStarted() {
        this.checkEnd();
    }

    hasLegalMove(color) {
        const ply = this.moveHistory.length + (color === this.currentPlayer ? 1 : 0);
        for (let r = 0; r < this.boardSize; r++) {
            for (let c = 0; c < this.boardSize; c++) {
                if (this.board[r][c] !== 0) continue;
                const next = assimilate(this.board, r, c, color);
                if (!this.historyBoardSet.has(this.boardToString(next), ply)) return true;
            }
        }
        return false;
    }

    pass(slot, forced = false) {
        if (this.gameOver || slot !== this.expectedSlot()) return false;
        // 虚着不受禁全同限制，但换手后的情景要计入后续落子的历史。
        this.historyBoards.push(this.board);
        const move = { type: 'pass', player: slot };
        if (forced) move.forced = true;
        this.moveHistory.push(move);
        this.historyBoardSet.append(this.boardToString(this.board));
        this.lastMoveMarkers = [];
        this.currentPlayer = 3 - this.currentPlayer;
        this.checkEnd();
        return true;
    }

    checkEnd() {
        const counts = countStones(this.board);
        const twoPasses = this.moveHistory.at(-1)?.type === 'pass' && this.moveHistory.at(-2)?.type === 'pass';
        if (!twoPasses && !isFinished(counts)) {
            if (this.hasLegalMove(this.currentPlayer)) return;
            if (this.hasLegalMove(3 - this.currentPlayer)) {
                this.pass(this.expectedSlot(), true);
                return;
            }
        }
        const diff = counts[1] - counts[2];
        this.gameOver = true;
        this.winner = diff > 0 ? 'player1' : diff < 0 ? 'player2' : 'draw';
        this.recordResultText = diff === 0 ? '和棋' : (diff > 0 ? '黑胜' : '白胜') + Math.abs(diff) + '子';
        this._stopClockTicker();
    }

    place(slot, row, col, ws) {
        if (this.gameOver || slot !== this.expectedSlot()) return false;
        const color = this.currentPlayer;
        const next = assimilate(this.board, row, col, color);
        if (!next) return false;
        // 原地消失也算一手，只在盘面和下一行动方均重复时拒绝。
        const key = this.boardToString(next);
        const ply = this.moveHistory.length + 1;
        if (this.historyBoardSet.has(key, ply)) {
            ws?.send(JSON.stringify({ type: 'error', message: '此处落子违反禁全同规则。' }));
            return false;
        }
        this.historyBoardSet.add(key, ply);
        this.historyBoards.push(this.board);
        this.board = next;
        this.moveHistory.push({ type: 'move', player: slot, row, col });
        this.lastMoveMarkers = [{ row, col, color }];
        this.currentPlayer = 3 - color;
        this.checkEnd();
        return true;
    }

    undoStepsFor(slot) {
        for (let i = this.moveHistory.length - 1; i >= 0; i--) {
            const move = this.moveHistory[i];
            if (!move.forced && (this.room.localPlay || move.player === slot)) return this.moveHistory.length - i;
        }
        return this.moveHistory.length + 1;
    }

    performUndoSteps(steps) {
        while (steps-- > 0) {
            const move = this.moveHistory.pop();
            this.board = this.historyBoards.pop();
            this.currentPlayer = move.player === 'player1' ? 1 : 2;
        }
        this.historyBoardSet.rewind(this.moveHistory.length);
        const last = this.moveHistory.at(-1);
        this.lastMoveMarkers = last?.type === 'move' ? [{ row: last.row, col: last.col, color: last.player === 'player1' ? 1 : 2 }] : [];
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
            gameType: '三相棋',
            gameId: 'three-phase',
            boardSize: this.BOARD_SIZE,
            initialPosition: encodeOpeningPositionCompact(this),
            moves: this.moveHistory.map(m => (m.player === 'player1' ? 'B' : 'W') + (m.type === 'pass' ? 'p' : m.row + ',' + m.col)),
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
        const mid = this.boardSize / 2;
        this.board[mid - 1][mid - 1] = this.board[mid][mid] = 1;
        this.board[mid - 1][mid] = this.board[mid][mid - 1] = 2;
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
        if (!data || data.gameId !== 'three-phase') {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱格式不匹配（需要三相棋棋谱）。' }));
            return;
        }
        const newSize = data.boardSize ?? DEFAULT_SIZE;
        if (!validSize(newSize) || !Array.isArray(data.moves ?? [])) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋盘大小或着法格式无效。' }));
            return;
        }
        // 在临时棋盘上逐手验证，包括同化结果和禁全同。
        const replay = new ThreePhaseRoom(this.room);
        replay.BOARD_SIZE = newSize;
        replay.resetToEmpty();
        const initial = data.initialPosition ?? encodeOpeningPositionCompact(replay);
        if (!Array.isArray(initial) || initial.some(s => typeof s !== 'string' || !/^[BW]\d+,\d+$/.test(s)
            || s.slice(1).split(',').some(v => +v >= newSize))) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱的初始局面无效。' }));
            return;
        }
        for (const row of replay.board) row.fill(0);
        applyInitialPositionCompact(replay.board, newSize, initial);
        replay.afterEditBoard();
        replay.checkEnd();
        replay.openingBoard = replay.copyBoard(replay.board);
        for (const [i, entry] of (data.moves ?? []).entries()) {
            const move = parseMove(entry);
            // 上一手可能已自动生成欠行记录，不能重复执行。
            const forced = replay.moveHistory[i];
            const valid = move && (forced
                ? forced.forced && move.type === 'pass' && move.player === forced.player
                : move.type === 'pass' ? replay.pass(move.player) : replay.place(move.player, move.row, move.col));
            if (!valid) {
                requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱第' + (i + 1) + '手不合法。' }));
                return;
            }
        }
        this.BOARD_SIZE = newSize;
        this.resetToEmpty();
        for (const key of ['board', 'openingBoard', 'currentPlayer', 'historyBoards', 'moveHistory',
            'lastMoveMarkers', 'gameOver', 'winner', 'recordResultText']) this[key] = replay[key];
        this.historyBoardSet = new WeiqiSuperkoHistory(this);
        for (const position of replay.historyBoardSet.positions) this.historyBoardSet.append(position);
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

            case 'pass':
            case 'move': {
                if (!this._timeAllowsPlay(slot)) return;
                if (!this._drainClockBeforeMove(slot)) return;
                const played = msg.type === 'pass' ? this.pass(slot) : this.place(slot, msg.row, msg.col, ws);
                if (!played) return;
                this.pendingUndo = null;
                this._syncClockAfterTurnChange();
                this.broadcast({ type: 'broadcast', action: msg.type, ...this.getState() });
                break;
            }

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
        room.gameLogic = new ThreePhaseRoom(room);
        if (typeof qiBoardSeatOverlay !== 'undefined' && qiBoardSeatOverlay) qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
    }
};
