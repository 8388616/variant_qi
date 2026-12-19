'use strict';

const { QiTwoPlayerRoomBase, qiProtocol, qiMatchTimeControl, qiBoardSeatOverlay,
    applyInitialPositionCompact, encodeOpeningPositionCompact } = require('../common');

// 用稀疏的 7×7 坐标保存 21 个交叉点，行从下向上。相邻关系只由棋盘线决定。
const DEFAULT_SIZE = 7;
const BLACK_VAL = 1;
const WHITE_VAL = 2;
const center = [3, 3];
const outer = [], middle = [], inner = [];
function turn(dr, dc, i) {
    for (let j = 0; j < i; j++) [dr, dc] = [dc, -dr];
    return [3 + dr, 3 + dc];
}
for (let i = 0; i < 4; i++) {
    outer.push(turn(-3, 0, i), turn(-2, 1, i), turn(-1, 2, i));
    middle.push(turn(-2, 0, i));
    inner.push(turn(-1, 0, i));
}
const vertices = [center, ...outer, ...middle, ...inner];
const neighbors = Array.from({ length: DEFAULT_SIZE }, () => []);
for (const [r, c] of vertices) neighbors[r][c] = [];
function connect(a, b) {
    neighbors[a[0]][a[1]].push(b);
    neighbors[b[0]][b[1]].push(a);
}
for (const ring of [outer, inner]) {
    ring.forEach((point, i) => connect(point, ring[(i + 1) % ring.length]));
}
middle.forEach((mid, i) => {
    connect(center, inner[i]);
    connect(inner[i], mid);
    connect(mid, outer[3 * i]);
    connect(mid, outer[(3 * i + 11) % 12]);
    connect(mid, outer[3 * i + 1]);
});

function createBoard() {
    return Array.from({ length: DEFAULT_SIZE }, () => Array(DEFAULT_SIZE).fill(0));
}
function copyBoard(board) {
    return board.map(row => row.slice());
}
function initialBoard() {
    const board = createBoard();
    for (const [r, c] of [...outer, ...middle]) {
        if (r !== 3) board[r][c] = r < 3 ? WHITE_VAL : BLACK_VAL;
    }
    return board;
}
function countPieces(board, color) {
    return vertices.filter(([r, c]) => board[r][c] === color).length;
}
function movesOf(board, row, col) {
    if (!Number.isInteger(row) || !Number.isInteger(col) || !board[row]?.[col]) return [];
    return (neighbors[row]?.[col] || []).filter(([r, c]) => board[r][c] === 0)
        .map(([toRow, toCol]) => ({ toRow, toCol }));
}

// 先试走，按单子检查包围。多子可吃时等玩家选定后才提交整手棋。
function simulate(board, fromRow, fromCol, toRow, toCol, choice) {
    if (!movesOf(board, fromRow, fromCol).some(m => m.toRow === toRow && m.toCol === toCol)) return null;
    const mine = board[fromRow][fromCol];
    const next = copyBoard(board);
    next[fromRow][fromCol] = 0;
    next[toRow][toCol] = mine;
    const choices = vertices.filter(([r, c]) => next[r][c] === 3 - mine
        && neighbors[r][c].every(([nr, nc]) => next[nr][nc] === mine));
    let capture = null;
    if (choice != null) {
        if (!Array.isArray(choice) || choice.length !== 2) return null;
        capture = choices.find(([r, c]) => r === choice[0] && c === choice[1]);
        if (!capture) return null;
    } else if (choices.length === 1) capture = choices[0];
    if (capture) next[capture[0]][capture[1]] = 0;
    return { board: next, choices, capture, needsChoice: choices.length > 1 && !capture };
}

class WatermelonRoom extends QiTwoPlayerRoomBase {
    constructor(room) {
        super(room);
        this.boardSize = DEFAULT_SIZE;
        this.resetToInitial();
    }

    _stopClockTicker() {
        if (this._clockInterval) {
            clearInterval(this._clockInterval);
            this._clockInterval = null;
        }
    }

    _broadcastClock() {
        if (!this.tcClock || !this.tcClock.timed) return;
        this.broadcast({ type: 'clockUpdate', clock: qiMatchTimeControl.snapshotForClient(this.tcClock) });
    }

    _startClockTicker() {
        this._stopClockTicker();
        if (!this.tcClock || !this.tcClock.timed) return;
        this._clockInterval = setInterval(() => {
            if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
            const { lostSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
            if (lostSlot) {
                this._stopClockTicker();
                this.gameOver = true;
                this.winner = lostSlot === 'player1' ? 'player2' : 'player1';
                this.recordResultText = lostSlot === 'player2' ? '黑方超时，白胜' : '白方超时，黑胜';
                this.broadcast({ type: 'broadcast', action: 'timeLoss', player: lostSlot, winner: this.winner, ...this.getState() });
                return;
            }
            this._broadcastClock();
        }, 1000);
    }

    expectedSlot() {
        return this.currentPlayer === 1 ? 'player1' : 'player2';
    }

    _timeAllowsPlay(slot) {
        if (this.gameOver || !this.matchStarted || this.tcNego || this.tcSettings === null) return false;
        return slot === this.expectedSlot();
    }

    _drainClockBeforeMove(slot) {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return true;
        if (slot !== this.expectedSlot()) return true;
        const { lostSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
        if (lostSlot) {
            this._stopClockTicker();
            this.gameOver = true;
            this.winner = lostSlot === 'player1' ? 'player2' : 'player1';
            this.recordResultText = lostSlot === 'player2' ? '黑方超时，白胜' : '白方超时，黑胜';
            this.broadcast({ type: 'broadcast', action: 'timeLoss', player: lostSlot, winner: this.winner, ...this.getState() });
            return false;
        }
        return true;
    }

    _syncClockAfterTurnChange() {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
        qiMatchTimeControl.setActiveSlot(this.tcClock, this.expectedSlot(), Date.now());
        this._broadcastClock();
    }

    applyMove(slot, fromRow, fromCol, toRow, toCol, capture) {
        // currentPlayer 表示座位序号。先手 player1 执白，棋盘仍使用 1 黑、2 白。
        const mine = this.currentPlayer === 1 ? WHITE_VAL : BLACK_VAL;
        if (this.gameOver || slot !== this.expectedSlot() || this.board[fromRow]?.[fromCol] !== mine) return false;
        const result = simulate(this.board, fromRow, fromCol, toRow, toCol, capture);
        if (!result || result.needsChoice) return false;

        this.historySnapshots.push(this.snapshot());
        this.board = result.board;
        this.moveHistory.push(slot);
        this.moveCoords.push({ type: 'move', player: slot, fromRow, fromCol, toRow, toCol, capture: result.capture });
        this.lastMoveMarkers = [
            { row: fromRow, col: fromCol, color: mine },
            { row: toRow, col: toCol, color: mine }
        ];
        this.currentPlayer = 3 - this.currentPlayer;
        if (!this.importReplayNoJudge && countPieces(this.board, 3 - mine) <= 2) {
            this.gameOver = true;
            this.winner = slot;
            this.recordResultText = mine === BLACK_VAL ? '白方仅剩两子，黑胜' : '黑方仅剩两子，白胜';
        }
        return true;
    }

    prepareEditedTopology({ board }) {
        if (!Array.isArray(board) || board.length !== DEFAULT_SIZE || board.some((row, r) =>
            !Array.isArray(row) || row.length !== DEFAULT_SIZE || row.some((v, c) =>
                v !== 0 && (!neighbors[r][c] || (v !== BLACK_VAL && v !== WHITE_VAL))))) {
            throw new Error('西瓜棋只能在棋盘的 21 个交叉点上摆放黑白棋子。');
        }
    }

    snapshot() {
        return {
            board: copyBoard(this.board),
            currentPlayer: this.currentPlayer,
            lastMoveMarkers: this.lastMoveMarkers.map((m) => ({ ...m })),
            gameOver: this.gameOver,
            winner: this.winner,
            recordResultText: this.recordResultText,
            moveCoordsLen: this.moveCoords.length,
            moveHistoryLen: this.moveHistory.length
        };
    }

    restoreSnapshot(s) {
        this.board = copyBoard(s.board);
        if (this.openingBoard === undefined) this.openingBoard = copyBoard(this.board);
        this.currentPlayer = s.currentPlayer;
        this.lastMoveMarkers = s.lastMoveMarkers.map((m) => ({ ...m }));
        this.gameOver = s.gameOver;
        this.winner = s.winner;
        this.recordResultText = s.recordResultText != null ? s.recordResultText : null;
        this.moveCoords.length = s.moveCoordsLen;
        this.moveHistory.length = s.moveHistoryLen;
    }

    getChatSideLabel(slot) {
        return slot === 'player1' ? '白方' : (slot === 'player2' ? '黑方' : String(slot));
    }

    getState() {
        return {
            boardSize: this.boardSize,
            board: this.board,
            // 开局局面（棋谱回放/试下需要它作为起点，本棋种开局即有子）
            openingBoard: this.openingBoard || initialBoard(this.boardSize),
            numberOfHands: this.moveCoords.length + 1,
            currentPlayer: this.currentPlayer,
            lastMoveMarkers: this.lastMoveMarkers,
            pieceCounts: {
                player1: countPieces(this.board, WHITE_VAL),
                player2: countPieces(this.board, BLACK_VAL)
            },
            moveCoords: this.moveCoords,
            gameOver: this.gameOver,
            winner: this.winner,
            recordResultText: this.gameOver ? this.recordResultText : null,
            matchTime: {
                negotiation: this.tcNego,
                settings: this.tcSettings,
                clock: this.tcClock && this.tcClock.timed
                    ? qiMatchTimeControl.snapshotForClient(this.tcClock)
                    : (this.tcSettings && this.tcSettings.timed === false
                        ? { timed: false, ruleLine: '本局不限时' }
                        : null)
            },
            matchStarted: this.matchStarted,
            slots: {
                player1: !!this.room.getPlayerBySlot('player1'),
                player2: !!this.room.getPlayerBySlot('player2')
            }
        };
    }

    resetToInitial() {
        this.importReplayNoJudge = false;
        this.board = initialBoard(this.boardSize);
        this.openingBoard = copyBoard(this.board);
        this.currentPlayer = 1;
        this.recordResultText = null;
        this.lastMoveMarkers = [];
        this.moveCoords = [];
        this.moveHistory = [];
        this.historySnapshots = [];
        this.pendingUndo = null;
        this.pendingNewGame = null;
        this.pendingDraw = null;
        this.gameOver = false;
        this.winner = null;
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this.matchStarted = false;
        this._stopClockTicker();
    }

    afterEditBoard() {
        this.currentPlayer = 1;
        this.lastMoveMarkers = [];
    }

    onMatchStarted() {
        const blackOut = countPieces(this.board, BLACK_VAL) <= 2;
        const whiteOut = countPieces(this.board, WHITE_VAL) <= 2;
        if (!blackOut && !whiteOut) return;
        this.gameOver = true;
        this.winner = blackOut && whiteOut ? 'draw' : blackOut ? 'player1' : 'player2';
        this.recordResultText = blackOut && whiteOut ? '双方都不足三子，和棋' : blackOut ? '黑方不足三子，白胜' : '白方不足三子，黑胜';
    }

    resetGame() {
        this.resetToInitial();
        for (const [client, slot] of this.room.players.entries()) {
            this.room.slotOccupancy.delete(slot);
            this.room.players.delete(client);
            this.room.observers.add(client);
            client.send(JSON.stringify({ type: 'slotReleased', slot }));
        }
        this.broadcast({ type: 'newGameStarted', ...this.getState(), slots: { player1: false, player2: false } });
    }

    // 旧版黑先棋谱的 player1 代表黑方，导入和再导出时都按原先手换算胜方。
    recordWinnerSlot(slot) {
        if (this.moveHistory[0] !== 'player2' || !slot || slot === 'draw') return slot;
        return slot === 'player1' ? 'player2' : 'player1';
    }

    exportRecord() {
        return {
            format: 'muzei',
            version: 1,
            gameType: '西瓜棋',
            gameId: 'watermelon',
            boardSize: this.boardSize,
            // 开局局面（编辑过的局面也在里面）：导入时按它摆盘，否则用标准开局
            initialPosition: encodeOpeningPositionCompact(this),
            moves: this.moveCoords.map((m) => `${m.player === 'player1' ? 'W' : 'B'}`
                + `${m.fromRow},${m.fromCol}-${m.toRow},${m.toCol}` + (m.capture ? `x${m.capture.join(',')}` : '')),
            result: this.gameOver ? this.recordWinnerSlot(this.winner) : null,
            resultText: this.recordResultText
        };
    }

    importRecord(data, requesterWs) {
        if (!data || data.gameId !== 'watermelon') {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱格式不匹配（需要西瓜棋棋谱）。' }));
            return;
        }
        this.resetToInitial();
        // 棋谱里带了开局局面（编辑过的局面）就按它摆盘
        if (Array.isArray(data.initialPosition)) {
            this.board = createBoard();
            applyInitialPositionCompact(this.board, DEFAULT_SIZE,
                data.initialPosition.filter(s => typeof s === 'string' && /^[BW]/.test(s)),
                { isValid: (r, c) => !!neighbors[r]?.[c] });
            this.openingBoard = copyBoard(this.board);
        }
        // 回放期间不做任何终局判定：只把棋谱里的着法摆上去，结果按记录显示
        this.importReplayNoJudge = true;
        const rawMoves = data.moves || [];
        for (let i = 0; i < rawMoves.length; i++) {
            const entry = rawMoves[i];
            let player; let fromRow; let fromCol; let toRow; let toCol; let capture;
            if (typeof entry === 'string') {
                const m = entry.match(/^([WB])(\d+),(\d+)-(\d+),(\d+)(?:x(\d+),(\d+))?$/i);
                if (!m) {
                    this.resetToInitial();
                    requesterWs.send(JSON.stringify({ type: 'error', message: `棋谱回放失败：第${i + 1}手格式错误。` }));
                    this.broadcast({ type: 'roomReset', ...this.getState() });
                    return;
                }
                player = m[1].toUpperCase() === 'B' ? 'player2' : 'player1';
                fromRow = +m[2]; fromCol = +m[3]; toRow = +m[4]; toCol = +m[5];
                if (m[6] !== undefined) capture = [+m[6], +m[7]];
            } else {
                player = entry?.player;
                capture = entry?.capture;
                fromRow = entry?.fromRow; fromCol = entry?.fromCol;
                toRow = entry?.toRow; toCol = entry?.toCol;
            }
            // 旧棋谱保存了黑方在下的开局及黑先着法，按谱回放，不影响新局白先。
            if (i === 0 && player === 'player2' && Array.isArray(data.initialPosition)
                && this.board[fromRow]?.[fromCol] === BLACK_VAL) this.currentPlayer = 2;
            const expect = this.expectedSlot();
            if (player !== expect) {
                this.resetToInitial();
                requesterWs.send(JSON.stringify({ type: 'error', message: `棋谱回放失败：第${i + 1}手行棋方不符。` }));
                this.broadcast({ type: 'roomReset', ...this.getState() });
                return;
            }
            if (!this.applyMove(player, fromRow, fromCol, toRow, toCol, capture)) {
                this.resetToInitial();
                requesterWs.send(JSON.stringify({ type: 'error', message: `棋谱回放失败：第${i + 1}手非法。` }));
                this.broadcast({ type: 'roomReset', ...this.getState() });
                return;
            }
            if (this.gameOver) break;
        }

        this.importReplayNoJudge = false;
        // 导入不做任何判定：结果只按棋谱记录显示（局面与记录不一致时也以记录为准）。
        if (data.result === 'player2' || data.result === 'player1' || data.result === 'draw') {
            this.gameOver = true;
            this.winner = this.recordWinnerSlot(data.result);
            this.recordResultText = data.resultText ? String(data.resultText) : '';
        }
        if (!this.matchStarted && this.moveHistory.length > 0) {
            this.matchStarted = true;
            this.tcSettings = this.tcSettings || { timed: false };
        }
        this.broadcast({
            type: 'importSuccess',
            ...this.getState(),
            replayData: { initialPosition: data.initialPosition || [], moves: this.moveCoords.map((m) => ({ ...m })) }
        });
    }

    performUndo(steps) {
        if (!Number.isInteger(steps) || steps <= 0) return;
        if (this.historySnapshots.length < steps) return;
        for (let i = 0; i < steps; i++) {
            const snap = this.historySnapshots.pop();
            this.restoreSnapshot(snap);
        }
        this._syncClockAfterTurnChange();
        this.broadcast({ type: 'broadcast', action: 'undoAccept', ...this.getState() });
    }

    handleMessage(ws, msg) {
        const slot = this.room.getSlotByWs(ws);
        const room = this.room;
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
            case 'move': {
                if (!slot || this.gameOver) return;
                if (!this._timeAllowsPlay(slot)) {
                    qiProtocol.notifyTimeControlRequired(this, ws, slot);
                    return;
                }
                if (!this._drainClockBeforeMove(slot)) return;
                if (!this.applyMove(slot, msg.fromRow, msg.fromCol, msg.toRow, msg.toCol, msg.capture)) return;
                this.broadcast({ type: 'broadcast', action: 'move', ...this.getState() });
                if (this.gameOver) this._stopClockTicker();
                else this._syncClockAfterTurnChange();
                break;
            }
            case 'requestUndo': {
                if (!slot || this.gameOver) return;
                let steps = 0;
                for (let i = this.moveHistory.length - 1; i >= 0; i--) {
                    steps++;
                    if (this.moveHistory[i] === slot) break;
                }
                if (steps <= 0 || steps > this.historySnapshots.length) {
                    ws.send(JSON.stringify({ type: 'error', message: '无法悔棋。' }));
                    return;
                }
                const oppSlot = slot === 'player1' ? 'player2' : 'player1';
                const opp = room.getPlayerBySlot(oppSlot);
                if (!opp) this.performUndo(steps);
                else {
                    this.pendingUndo = { requester: ws, steps };
                    opp.send(JSON.stringify({ type: 'undoRequest' }));
                }
                break;
            }
            case 'undoResponse':
                if (this.pendingUndo) {
                    if (msg.accept) this.performUndo(this.pendingUndo.steps);
                    else this.pendingUndo.requester.send(JSON.stringify({ type: 'error', message: '对方拒绝悔棋。' }));
                }
                this.pendingUndo = null;
                break;
            case 'resign':
                qiProtocol.resign(this, ws, slot);
                if (this.gameOver) this._stopClockTicker();
                break;
            case 'requestNewGame':
                qiProtocol.requestNewGame(this, ws, slot);
                break;
            case 'newGameResponse':
                qiProtocol.newGameResponse(this, ws, msg, { newGameDeniedMsg: '对方拒绝开始新局。' });
                break;
            case 'requestDraw':
                qiProtocol.requestDraw(this, ws, slot);
                break;
            case 'drawResponse':
                qiProtocol.drawResponse(this, ws, msg);
                if (this.gameOver) this._stopClockTicker();
                break;
            case 'exportRecord':
                qiProtocol.exportRecord(this, ws);
                break;
            case 'importRecord':
                qiProtocol.importRecord(this, ws, msg, { importBlockedMsg: '已有玩家入座，无法导入棋谱' });
                break;
            case 'resetRoom':
                if (this.room.getPlayerBySlot('player1') || this.room.getPlayerBySlot('player2')) return;
                this.resetToInitial();
                this.broadcast({ type: 'roomReset', ...this.getState() });
                break;
            default:
                break;
        }
    }

    onResignResolved(resignSlot) {
        this.recordResultText = resignSlot === 'player2' ? '白胜' : '黑胜';
    }

    onDrawResolved() {
        this.recordResultText = '双方同意作和';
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
        if (this.tcNego) {
            this.tcNego = null;
            this.room.broadcast({ type: 'timeControlReset', reason: 'playerLeft' });
        }
        if (slot) this.slotJoinedAt[slot] = null;
    }

    afterColorAssigned(_ws, slot) {
        this.slotJoinedAt[slot] = Date.now();
        this._maybeBeginTimeNegotiation();
    }
}

module.exports = {
    WatermelonRoom,
    initRoom(room) {
        room.gameLogic = new WatermelonRoom(room);
        if (typeof qiBoardSeatOverlay !== 'undefined' && qiBoardSeatOverlay) qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
    },
    WatermelonEngine: {
        DEFAULT_SIZE, vertices, neighbors, initialBoard, movesOf, simulate, countPieces
    }
};
