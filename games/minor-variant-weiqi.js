'use strict';

const { WeiqiRoom } = require('./weiqi');
const { qiBoardSeatOverlay, qiProtocol } = require('../common');

const GAME_ID = 'minor-variant-weiqi';
const SIMULTANEOUS = 'simultaneous-capture-weiqi';
const DELAYED = 'delayed-refill-weiqi';
const NAMES = new Map([[SIMULTANEOUS, '同提围棋'], [DELAYED, '缓填围棋']]);

// 必须先找齐所有无气棋块，再统一清除。扫描全盘也能处理编辑开局已有的无气棋块。
function simultaneousCapture(before, row, col, color) {
    if (before[row]?.[col] !== 0) return null;
    const board = before.map(line => line.slice());
    board[row][col] = color;
    const n = board.length;
    const seen = new Uint8Array(n * n);
    const dead = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        const stone = board[r][c];
        const start = r * n + c;
        if (!stone || seen[start]) continue;
        const group = [start];
        seen[start] = 1;
        let alive = false;
        function visit(y, x) {
            const value = board[y]?.[x];
            if (value === 0) alive = true;
            const i = y * n + x;
            if (value !== stone || seen[i]) return;
            seen[i] = 1;
            group.push(i);
        }
        for (let i = 0; i < group.length; i++) {
            const y = Math.floor(group[i] / n), x = group[i] % n;
            visit(y - 1, x);
            visit(y + 1, x);
            visit(y, x - 1);
            visit(y, x + 1);
        }
        if (!alive) dead.push(...group);
    }
    for (const i of dead) board[Math.floor(i / n)][i % n] = 0;
    return board;
}

// 只禁上一手刚被提空的点。自杀时还要计入刚落下又被提的那颗子。
function removedAt(previous, current, last, row, col) {
    return current[row]?.[col] === 0 && (!!previous?.[row]?.[col] ||
        (last?.row === row && last.col === col));
}

function validMove(m) {
    if (typeof m === 'string') return /^[BW](?:p|\d+,\d+)$/.test(m);
    if (m?.player !== 'player1' && m?.player !== 'player2') return false;
    return m.type === 'pass' || (m.type === 'move' && Number.isInteger(m.row) && Number.isInteger(m.col));
}

class MinorVariantWeiqiRoom extends WeiqiRoom {
    constructor(room) {
        super(room);
        this.subGameId = SIMULTANEOUS;
    }

    getState() {
        return { ...super.getState(), subGameId: this.subGameId };
    }

    handleMessage(ws, msg) {
        if (msg.type === 'setSubGame') {
            if (!NAMES.has(msg.subGameId)) {
                ws.send(JSON.stringify({ type: 'error', message: '子棋类无效' }));
                return;
            }
            if (msg.subGameId === this.subGameId || !qiProtocol.canChangeRoomSettings(this))
                return this.sendState(ws);
            qiProtocol.prepareRoomSettingsChange(this);
            this.subGameId = msg.subGameId;
            this.openingBoard = this.copyBoard(this.board);
            this.broadcast({ type: 'subGameChanged', ...this.getState() });
            return;
        }
        return super.handleMessage(ws, msg);
    }

    isValidMoveCoord(row, col) {
        return Number.isInteger(row) && Number.isInteger(col) &&
            row >= 0 && row < this.boardSize && col >= 0 && col < this.boardSize;
    }

    tryPlaceStone(board, row, col, color) {
        if (!this.isValidMoveCoord(row, col) || board[row][col] !== 0) return null;
        if (this.subGameId === SIMULTANEOUS) return simultaneousCapture(board, row, col, color);
        // 直接使用历史盘面，悔棋、读谱、恢复房间后无需维护另一份禁点列表。
        const last = this.moveCoords.at(-1);
        if (last?.type === 'move' &&
            removedAt(this.historyBoards.at(-2) || this.openingBoard, board, last, row, col)) return null;
        return super.tryPlaceStone(board, row, col, color);
    }

    exportRecord() {
        return { ...super.exportRecord(), gameId: GAME_ID, gameType: NAMES.get(this.subGameId),
            subGameId: this.subGameId };
    }

    importRecord(data, ws) {
        const id = data?.subGameId ?? this.subGameId;
        const size = data?.boardSize ?? 19;
        if (data?.gameId !== GAME_ID || !NAMES.has(id) || !Number.isInteger(size) || size < 7 || size > 21
            || !Array.isArray(data.moves ?? []) || !(data.moves ?? []).every(validMove)
            || !Array.isArray(data.initialPosition ?? []) || !(data.initialPosition ?? []).every(s =>
                typeof s === 'string' && /^[BW]\d+,\d+$/.test(s))) {
            ws.send(JSON.stringify({ type: 'error', message: '小改动围棋棋谱格式或子棋类无效。' }));
            return;
        }
        this.subGameId = id;
        // 普通围棋的导入器逐手调用当前实例的 tryPlaceStone，并执行情景禁全同。
        return super.importRecord({ ...data, gameId: 'weiqi' }, ws);
    }
}

module.exports = {
    MinorVariantWeiqiRoom,
    initRoom(room) {
        const game = room.gameLogic = new MinorVariantWeiqiRoom(room);
        room.maxPlayers = 2;
        qiBoardSeatOverlay.install(game);
        qiProtocol.installStandardEditBoard(game);
    }
};
