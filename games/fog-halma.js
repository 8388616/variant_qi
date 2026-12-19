'use strict';

const { qiBoardSeatOverlay } = require('../common');
const { HalmaRoom, rules: R } = require('./halma');

// 位 1 是白方视野，位 2 是黑方视野，观战方要求两位同时为 1。
function viewOf(board, slot, move) {
    const n = board.length;
    const sight = R.emptyBoard(n);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        if (!board[r][c]) continue;
        const bit = R.pieceSide(board[r][c], n) === 'white' ? 1 : 2;
        for (let y = Math.max(0, r - 1); y <= Math.min(n - 1, r + 1); y++)
            for (let x = Math.max(0, c - 1); x <= Math.min(n - 1, c + 1); x++) sight[y][x] |= bit;
    }
    const need = slot === 'player1' ? 1 : slot === 'player2' ? 2 : 3;
    const fogMask = sight.map(row => row.map(v => (v & need) !== need));
    const masked = board.map((row, r) => row.map((v, c) => fogMask[r][c] ? 0 : v));
    let lastMove = null;
    if (move && !move.pass) {
        // 隐藏的起点、终点和中间跳点都不能借最近一手的路线传出去。
        const points = [{ row: move.fromRow, col: move.fromCol }, ...move.path]
            .filter(p => !fogMask[p.row][p.col]);
        if (points.length) {
            const first = points[0], last = points[points.length - 1];
            lastMove = { player: move.player, fromRow: first.row, fromCol: first.col,
                toRow: last.row, toCol: last.col, path: points.slice(1) };
        }
    }
    return { board: masked, fogMask, lastMove };
}

function visited(move, row, col) {
    return move && ((row === move.from.row && col === move.from.col) ||
        move.path.some(p => p.row === row && p.col === col));
}

// 每次仅校验相邻一步或一跳，永不搜索、提示雾后的完整路线。
function segment(board, side, row, col, y, x, previous) {
    const n = board.length;
    if (![row, col, y, x].every(Number.isInteger) || !R.inBounds(n, row, col) ||
        !R.inBounds(n, y, x) || R.pieceSide(board[row][col], n) !== side || visited(previous, y, x)) return null;
    const dy = y - row, dx = x - col;
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    const jump = distance === 2 && dx % 2 === 0 && dy % 2 === 0;
    if (!jump && (previous || distance !== 1)) return null;
    if (jump && !board[row + dy / 2][col + dx / 2]) return null;
    const occupied = R.pieceSide(board[y][x], n);
    const swap = !!occupied && !previous && side !== occupied && R.isTargetCell(n, side, y, x);
    if (occupied && !swap) return jump ? { blocked: true } : null;
    const to = { row: y, col: x };
    return { from: { row, col }, to, jump, swap, path: [to] };
}

class FogHalmaRoom extends HalmaRoom {
    static gameId = 'fog-halma';
    static title = '迷雾跳达棋';

    resetToEmpty() {
        super.resetToEmpty();
        this.chain = null;
    }

    // 只把当前跳的临时盘发给行动方。完成整手前，计时、重复局面和悔棋历史均不换手。
    view(slot, full) {
        const chain = this.chain && this.chain.player === slot ? this.chain : null;
        const current = viewOf(chain ? chain.board : this.board, slot, this.lastMove);
        if (chain) {
            const { from, path, to } = chain.move;
            current.chain = { from, path, to };
            current.lastMove = { player: slot, fromRow: from.row, fromCol: from.col, toRow: to.row, toCol: to.col, path };
        }
        if (full) {
            current.fogHistory = this.historyBoards.map((board, i) => viewOf(board, slot, this.historyLastMoves[i]));
            current.fogHistory.push(viewOf(this.board, slot, this.lastMove));
        }
        return current;
    }

    getStateForSlot(slot, full = true) {
        const state = super.getState();
        if (this.gameOver) return { ...state, fogCleared: true };
        // 公共层会自动补空的 initialBoard，所以显式传入该视角下的开局。
        const view = this.view(slot, full);
        return { ...state, ...view, initialBoard: view.fogHistory?.[0].board || viewOf(this.openingBoard, slot).board,
            lastFrom: null, lastTo: null, moveHistory: [], fogCleared: false };
    }

    getState() { return this.getStateForSlot(null, false); }
    getStateForClient(ws) { return this.getStateForSlot(this.room.getSlotByWs(ws)); }
    sendState(ws) { ws.send(JSON.stringify({ type: 'gameState', ...this.getStateForClient(ws) })); }

    broadcast(message, exclude) {
        if (message.type === 'timeControlAgreed') {
            super.broadcast(message, exclude);
            // 协商时可能互换执方，按最终座位重新发视野。
            for (const client of this.room.players.keys()) if (client.readyState === 1) this.sendState(client);
            return;
        }
        if (message.type === 'importSuccess' && !this.gameOver) {
            return super.broadcast({ ...message, ...this.view(null, true) }, exclude);
        }
        if (message.type !== 'broadcast' || this.gameOver || !message.board) {
            return super.broadcast(message, exclude);
        }
        const payloads = new Map();
        for (const client of [...this.room.players.keys(), ...this.room.observers]) {
            if (client === exclude || client.readyState !== 1) continue;
            const slot = this.room.getSlotByWs(client);
            if (!payloads.has(slot)) {
                const view = this.view(slot, message.action === 'undoAccept');
                payloads.set(slot, JSON.stringify({ ...message, ...view, initialBoard: viewOf(this.openingBoard, slot).board }));
            }
            client.send(payloads.get(slot));
        }
    }

    // 棋谱要走实际选择的路线，同一个终点可能有多条不同路径。
    _applyMoveCore(fromRow, fromCol, toRow, toCol, slot, path) {
        let board = this.board, move = null;
        if (!path?.length || path.length > this.boardSize ** 2) return { ok: false };
        for (const p of path) {
            if (!p || (move && (!move.jump || move.swap))) return { ok: false };
            const step = segment(board, this.sideToMove, fromRow, fromCol, p.row, p.col, move);
            if (!step || step.blocked) return { ok: false };
            board = R.applyMoveOnBoard(board, this.boardSize, step);
            if (move) { move.path.push(step.to); move.to = step.to; }
            else move = step;
            fromRow = p.row;
            fromCol = p.col;
        }
        if (fromRow !== toRow || fromCol !== toCol) return { ok: false };
        return this._commitMove(move, slot);
    }

    finishTurn(slot, move) {
        this.chain = null;
        if (move) this._commitMove(move, slot);
        else this._passCore(slot);
        this._resolveAfterMove();
        if (!this.gameOver) this._syncClockAfterTurnChange();
        this.broadcast({ type: 'broadcast', action: move ? 'move' : 'pass', ...this.getState() });
    }

    handleMessage(ws, msg) {
        if (msg.type === 'exportRecord' && !this.gameOver && this.matchStarted)
            return ws.send(JSON.stringify({ type: 'error', message: '迷雾对局结束后才能导出完整棋谱。' }));
        if (this.chain && (msg.type === 'requestUndo' || msg.type === 'undoResponse'))
            return ws.send(JSON.stringify({ type: 'error', message: '请先结束连跳再悔棋。' }));
        if (msg.type !== 'move' && msg.type !== 'pass') return super.handleMessage(ws, msg);
        const slot = this.room.getSlotByWs(ws);
        if (!this._timeAllowsPlay(slot) || !this._drainClockBeforeMove(slot)) return;
        const previous = this.chain?.move;
        if (msg.type === 'pass') return this.finishTurn(slot, previous);
        const { fromRow, fromCol, toRow, toCol } = msg;
        if (previous && (previous.to.row !== fromRow || previous.to.col !== fromCol)) return;
        const board = this.chain?.board || this.board;
        const step = segment(board, this.sideToMove, fromRow, fromCol, toRow, toCol, previous);
        if (!step) return;
        if (step.blocked) {
            // 已知被占的目标不属于试跳，不能藉此提交非法连跳。
            if (!viewOf(board, slot).fogMask[toRow][toCol]) return;
            ws.send(JSON.stringify({ type: 'error', message: previous ? '试跳失败，停在上一个落点。' : '试跳失败，本手视为虚着。' }));
            return this.finishTurn(slot, previous);
        }
        if (!step.jump || step.swap) return this.finishTurn(slot, step);

        const next = R.applyMoveOnBoard(board, this.boardSize, step);
        const move = previous ? { ...previous, path: [...previous.path, step.to], to: step.to } : step;
        // 只按新视野判断能否继续，不能因雾外终点实际被占而自动结束，泄露信息。
        const visible = viewOf(next, slot).board;
        for (let dr = -2; dr <= 2; dr += 2) for (let dc = -2; dc <= 2; dc += 2) {
            const candidate = segment(visible, this.sideToMove, toRow, toCol, toRow + dr, toCol + dc, move);
            if (candidate && !candidate.blocked) {
                this.chain = { player: slot, board: next, move };
                const state = this.getState();
                ws.send(JSON.stringify({ type: 'gameState', action: 'jump', ...state, ...this.view(slot, false),
                    initialBoard: viewOf(this.openingBoard, slot).board }));
                return;
            }
        }
        this.finishTurn(slot, move);
    }
}

module.exports = {
    initRoom(room) {
        room.gameLogic = new FogHalmaRoom(room);
        qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
        // 复盘分支是明盘，按普通跳达棋的起点和终点一次提交整条路线。
        room.applyRecordMove = (scratch, _ws, move) => {
            const game = scratch.gameLogic;
            const slot = R.slotFromSide(game.sideToMove);
            if (move.type === 'pass') return game._passCore(slot);
            if (move.type === 'move') return HalmaRoom.prototype._applyMoveCore.call(game,
                move.fromRow, move.fromCol, move.toRow, move.toCol, slot);
        };
    }
};
