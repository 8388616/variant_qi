'use strict';

const { computeBensonWeiqiLead, squareWeiqiScoringOps, WeiqiSuperkoHistory, qiApplyRecordKomi, qiEffectiveKomi, QiTwoPlayerRoomBase, qiProtocol, qiMatchTimeControl, squareWeiqiRules, gridGraphWeiqiRules, encodeInitialPositionCompact, applyInitialPositionCompact, qiBoardSeatOverlay } = require('../common');

const { attachmentGames } = require('../public/game-catalog');
const SERIES = 'attachment-weiqi';
const names = new Map(attachmentGames.map(g => [g.id, g.name]));
qiProtocol.registerCurrentBoardNewGame(SERIES);

const mirrorRules = (() => {
    'use strict';
    const MIRROR = -4;
    const DIRECTIONS = ['UL', 'DL', 'UR', 'DR'];
    const vectors = { U: [1, 0], D: [-1, 0], L: [0, -1], R: [0, 1] };
    const opposite = { U: 'D', D: 'U', L: 'R', R: 'L' };
    const isStone = (v) => v === 1 || v === 2;
    const canPlace = (v) => v === 0 || v === MIRROR;
    const copy = (board) => board.map(row => row.slice());

    function reflect(direction, travel) {
        if (!DIRECTIONS.includes(direction)) return null;
        const incoming = opposite[travel];
        if (!direction.includes(incoming)) return null;
        return direction[0] === incoming ? direction[1] : direction[0];
    }

    // Each ray searches for its first usable mirror, then travels that same
    // distance again. Later reflections turn the ray without resetting its budget.
    function destinations(board, directions, row, col, paths, family = false) {
        const size = board.length;
        const inside = (r, c) => r >= 0 && r < size && c >= 0 && c < size;
        const points = new Map([[`${row},${col}`, { row, col }]]);
        for (const initial of Object.keys(vectors)) {
            const path = paths ? [[row, col]] : null;
            let r = row, c = col, travel = initial, distance = 0, remaining = null;
            while (true) {
                const [dr, dc] = vectors[travel];
                r += dr;
                c += dc;
                if (!inside(r, c) || isStone(board[r][c])) break;
                const cell = board[r][c];
                if (family && (cell === -1 || cell === 10000 || cell === 10001)) break;
                if (remaining !== null) {
                    remaining--;
                    // A mirror at the endpoint is covered, rather than turning
                    // a ray that has no distance left to travel.
                    if (remaining === 0) {
                        if (canPlace(cell) || (family && (cell === -3 || DIRECTIONS[-40 - cell]))) {
                            points.set(`${r},${c}`, { row: r, col: c });
                            // 不同路径可能落在同一点，落子去重但保留每条有效路径。
                            if (path) {
                                path.push([r, c]);
                                paths.push(path);
                            }
                        }
                        break;
                    }
                } else distance++;
                const dir = family ? DIRECTIONS[-40 - cell] : (cell === MIRROR && directions[r]?.[c]);
                const next = reflect(dir, travel);
                if (!next) continue;
                if (remaining === null) remaining = distance;
                path?.push([r, c]);
                travel = next;
            }
        }
        return [...points.values()];
    }

    function removeDead(board, color) {
        const size = board.length, visited = new Set(), dead = [];
        for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
            if (board[r][c] !== color || visited.has(`${r},${c}`)) continue;
            const group = [[r, c]];
            visited.add(`${r},${c}`);
            let liberty = false;
            for (let i = 0; i < group.length; i++) {
                const [gr, gc] = group[i];
                for (const [dr, dc] of Object.values(vectors)) {
                    const nr = gr + dr, nc = gc + dc;
                    if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
                    const v = board[nr][nc], key = `${nr},${nc}`;
                    if (canPlace(v)) liberty = true;
                    else if (v === color && !visited.has(key)) {
                        visited.add(key);
                        group.push([nr, nc]);
                    }
                }
            }
            if (!liberty) dead.push(...group);
        }
        for (const [r, c] of dead) board[r][c] = 0;
    }

    function tryPlaceStone(board, directions, row, col, color) {
        if (!Number.isInteger(row) || !Number.isInteger(col) || !board[row]
            || !canPlace(board[row][col]) || !isStone(color)) return null;
        const points = destinations(board, directions, row, col);
        const next = copy(board);
        for (const p of points) next[p.row][p.col] = color;
        removeDead(next, 3 - color);
        removeDead(next, color);
        Object.defineProperty(next, 'moveMarkers', {
            value: points.map(p => ({ ...p, color }))
        });
        return next;
    }

    function parseInitial(initialPosition, size) {
        const directions = Array.from({ length: size }, () => Array(size).fill(null));
        for (const entry of initialPosition || []) {
            if (typeof entry !== 'string' || entry[0] !== 'J') continue;
            const match = /^J(\d+),(\d+),(UL|DL|UR|DR)$/.exec(entry);
            if (!match || +match[1] >= size || +match[2] >= size)
                throw new Error('镜子初始位置须为 J行,列,方向（UL/DL/UR/DR）');
            directions[+match[1]][+match[2]] = match[3];
        }
        return directions;
    }

    function encodeInitial(board, directions) {
        const out = [];
        for (let r = 0; r < board.length; r++) for (let c = 0; c < board.length; c++) {
            const v = board[r][c];
            if (v === 1 || v === 2) out.push(`${v === 1 ? 'B' : 'W'}${r},${c}`);
            else if (v === MIRROR) out.push(`J${r},${c},${directions[r][c]}`);
        }
        return out;
    }

    return { MIRROR, DIRECTIONS, canPlace, reflect, destinations, tryPlaceStone, parseInitial, encodeInitial };
})();

const HOLE = -1;
const BRIDGE = -2;
const SEAL = -7;
const FORBIDDEN = -5;
const FLYOVER = -6;
const SHARED = 10001;
const extraPrefixes = { [SEAL]: 'K', [FLYOVER]: 'F', [FORBIDDEN]: 'X', [SHARED]: 'S' };
const extraValues = { K: SEAL, F: FLYOVER, X: FORBIDDEN, S: SHARED };
const MINE = -3;
const NEUTRAL = 10000;

// 全家福直接在盘面存朝向，镜子围棋按原棋谱单独存朝向。
const MIRRORS = { '-40': 'UL', '-41': 'DL', '-42': 'UR', '-43': 'DR' };
const mirrorValues = Object.keys(MIRRORS).map(Number);
const canLand = v => v === 0 || !!MIRRORS[v];
const vectors = { U: [1, 0], D: [-1, 0], L: [0, -1], R: [0, 1] };

const initialCells = {
    'hole-weiqi': HOLE, 'bridge-weiqi': BRIDGE, 'flyover-weiqi': BRIDGE,
    'neutral-stone-weiqi': NEUTRAL, 'shared-stone-weiqi': NEUTRAL,
    'mirror-weiqi': mirrorRules.MIRROR, 'seal-weiqi': SEAL
};
function allowedCells(id) {
    if (id === 'family-weiqi') return [0, 1, 2, SEAL, HOLE, BRIDGE, FLYOVER, FORBIDDEN, MINE, NEUTRAL, SHARED, ...mirrorValues];
    if (id === 'mirror-weiqi') return [0, 1, 2, mirrorRules.MIRROR, ...mirrorValues];
    return [0, 1, 2, initialCells[id]];
}

for (const v of mirrorValues) extraPrefixes[v] = 'J';

function encodeFamilyOpening(board) {
    return encodeInitialPositionCompact(board, board.length, { extraPrefixes }).map(entry => {
        if (entry[0] !== 'J') return entry;
        const [r, c] = entry.slice(1).split(',');
        return entry + ',' + MIRRORS[board[r][c]];
    });
}

class AttachmentWeiqiRoom extends QiTwoPlayerRoomBase {
    constructor(room, subGameId = 'hole-weiqi') {
        super(room);
        this.boardSize = 19;
        this.useVariant(subGameId);
        this.board = this.generateBoard();
        this.openingBoard = this.copyBoard(this.board);
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.historyBoardSet = new WeiqiSuperkoHistory(this);
        this.historyBoardSet.seed(this.boardToString(this.board));
        this.moveHistory = [];
        this.historyMarkers = [];
        this.lastMoveMarkers = [];
        this.gameOver = false;
        this.winner = null;
        this.recordResultText = null;
        this.moveCoords = [];
        this.passCounter = 0;
        this.pendingNewGame = null;
        this.pendingUndo = null;
        this.pendingDraw = null;
        this.pendingEnd = null;
        this.pendingScore = null;
        this.scoreProposalData = null;
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this._clockInterval = null;
        this.matchStarted = false;
    }

    _stopClockTicker() { if (this._clockInterval) { clearInterval(this._clockInterval); this._clockInterval = null; } }
    _broadcastClock() { if (this.tcClock && this.tcClock.timed && !this.gameOver) this.broadcast({ type: 'clockUpdate', clock: qiMatchTimeControl.snapshotForClient(this.tcClock) }); }
    _startClockTicker() {
        this._stopClockTicker();
        if (!this.tcClock || !this.tcClock.timed) return;
        this._clockInterval = setInterval(() => {
            if (!this.tcClock || !this.tcClock.timed || this.gameOver) return this._stopClockTicker();
            const { lostSlot, winnerSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
            if (lostSlot) {
                this._stopClockTicker();
                this.gameOver = true;
                this.winner = winnerSlot;
                this.setTimeLossResultText(lostSlot);
                this.broadcast({ type: 'broadcast', action: 'timeLoss', player: lostSlot, winner: winnerSlot, ...this.getState() });
                return;
            }
            this._broadcastClock();
        }, 1000);
    }
    _firstPickerSlot() { const tb = this.slotJoinedAt.player1, tw = this.slotJoinedAt.player2; if (tb == null || tw == null) return 'player1'; return tb <= tw ? 'player1' : 'player2'; }
    afterColorAssigned(ws, slot) { this.slotJoinedAt[slot] = Date.now(); this._maybeBeginTimeNegotiation(); }
    _timeAllowsPlay(slot) { if (this.gameOver || !this.matchStarted || this.tcNego || this.tcSettings === null) return false; if (!this.tcClock || !this.tcClock.timed) return true; return slot === (this.currentPlayer === 1 ? 'player1' : 'player2'); }
    _drainClockBeforeMove(slot) {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return true;
        if (slot !== (this.currentPlayer === 1 ? 'player1' : 'player2')) return true;
        const { lostSlot, winnerSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
        if (!lostSlot) return true;
        this._stopClockTicker(); this.gameOver = true; this.winner = winnerSlot; this.setTimeLossResultText(lostSlot);
        this.broadcast({ type: 'broadcast', action: 'timeLoss', player: lostSlot, winner: winnerSlot, ...this.getState() });
        return false;
    }
    _syncClockAfterTurnChange() { if (this.tcClock && this.tcClock.timed && !this.gameOver) { qiMatchTimeControl.setActiveSlot(this.tcClock, this.currentPlayer === 1 ? 'player1' : 'player2', Date.now()); this._broadcastClock(); } }
    onResignResolved(resignSlot) { this.recordResultText = resignSlot === 'player1' ? '白中盘胜' : '黑中盘胜'; }
    onDrawResolved() { this.recordResultText = '和棋'; }
    setScoreResultTextByLead(lead) { if (lead > 0) this.recordResultText = `黑胜${Math.abs(lead).toFixed(2).replace(/\.00$/, '')}点`; else if (lead < 0) this.recordResultText = `白胜${Math.abs(lead).toFixed(2).replace(/\.00$/, '')}点`; else this.recordResultText = '和棋'; }
    setTimeLossResultText(lostSlot) { if (lostSlot === 'player1') this.recordResultText = '黑方超时，白胜'; else if (lostSlot === 'player2') this.recordResultText = '白方超时，黑胜'; }
    inBounds(r, c) {
        return r >= 0 && r < this.boardSize && c >= 0 && c < this.boardSize;
    }

    useVariant(id) {
        if (!names.has(id)) throw new Error('未知附加物围棋规则');
        this.subGameId = id;
        this.editBoardAllowedValues = allowedCells(id);
        this.mirrorDirections = [];
    }

    get defaultKomi() {
        switch (this.subGameId) {
            case 'hole-weiqi': case 'bridge-weiqi': case 'flyover-weiqi': return 4.5;
            case 'mirror-weiqi': return this.boardSize === 7 ? 4.75 : 4.5;
            case 'seal-weiqi': return this.boardSize <= 8 ? 4.5 : 3.5;
            default: return 4.75;
        }
    }

    afterEditBoard() {
        if (this.subGameId !== 'mirror-weiqi') return;
        const old = this.mirrorDirections;
        this.mirrorDirections = this.board.map((row, r) => row.map((v, c) => {
            if (MIRRORS[v]) {
                row[c] = mirrorRules.MIRROR;
                return MIRRORS[v];
            }
            return v === mirrorRules.MIRROR ? (old[r]?.[c] || 'UL') : null;
        }));
    }

    isBoardConnected(board, blocked) {
        const n = board.length;
        const first = board.flat().findIndex(v => v !== blocked);
        if (first < 0) return true;
        const stack = [[Math.floor(first / n), first % n]];
        const seen = new Set();
        while (stack.length) {
            const [r, c] = stack.pop();
            const k = r * n + c;
            if (seen.has(k) || board[r][c] === blocked) continue;
            seen.add(k);
            stack.push(...this.getBridgeNeighbors(board, r, c));
        }
        return board.every((row, r) => row.every((v, c) => v === blocked || seen.has(r * n + c)));
    }

    generateBoard() {
        if (this.subGameId === 'family-weiqi') return this.generateFamilyBoard();
        const n = this.boardSize, center = Math.floor(n / 2);
        const cell = initialCells[this.subGameId];
        const points = Array.from({ length: n * n }, (_, i) => {
            const r = Math.floor(i / n), c = i % n;
            const d = Math.max(Math.abs(r - center), Math.abs(c - center));
            return { r, c, weight: cell === SEAL ? 1 : 1 + d * 0.5 };
        });
        const count = Math.floor(0.083 * n * n);
        let board;
        for (let attempt = 0; attempt < 101; attempt++) {
            board = Array.from({ length: n }, () => Array(n).fill(0));
            const pool = points.slice();
            if (cell === mirrorRules.MIRROR) this.mirrorDirections = board.map(row => row.map(() => null));
            for (let i = 0; i < count; i++) {
                let pick = Math.random() * pool.reduce((sum, p) => sum + p.weight, 0);
                let j = 0;
                while (j < pool.length - 1 && (pick -= pool[j].weight) > 0) j++;
                const [{ r, c }] = pool.splice(j, 1);
                board[r][c] = cell;
                if (cell === mirrorRules.MIRROR)
                    this.mirrorDirections[r][c] = mirrorRules.DIRECTIONS[Math.floor(Math.random() * 4)];
            }
            if ((cell !== HOLE && cell !== BRIDGE) || this.isBoardConnected(board, cell)) break;
        }
        return board;
    }

    generateFamilyBoard() {
        const n = this.boardSize;
        const board = Array.from({ length: n }, () => Array(n).fill(0));
        // 每份占 1/40。雷占两份，镜子选中后再等概率确定朝向。
        const pool = [HOLE, NEUTRAL, SHARED, BRIDGE, FLYOVER, SEAL, MINE, MINE, 'mirror'];
        for (const row of board) {
            for (let c = 0; c < n; c++) {
                const pick = pool[Math.floor(Math.random() * 40)];
                row[c] = pick === 'mirror' ? mirrorValues[Math.floor(Math.random() * 4)] : (pick ?? 0);
            }
        }
        return board;
    }

    getBridgeNeighbors(board, row, col) {
        return gridGraphWeiqiRules.bridgeNeighbors(board, row, col, this.subGameId === 'flyover-weiqi');
    }

    collectGroup(board, row, col, color) {
        const group = [];
        const visited = new Set();
        const stack = [[row, col]];
        while (stack.length) {
            const [r, c] = stack.pop();
            const key = `${r},${c}`;
            if (visited.has(key)) continue;
            visited.add(key);
            if (!this.inBounds(r, c) || board[r][c] !== color) continue;
            group.push([r, c]);
            for (const [nr, nc] of this.getBridgeNeighbors(board, r, c)) {
                if (board[nr][nc] === color) stack.push([nr, nc]);
            }
        }
        return group;
    }

    hasLiberty(board, row, col) {
        const v = board[row][col];
        if (v !== 1 && v !== 2 && v !== NEUTRAL && v !== SHARED)
            return false;
        for (const [r, c] of this.collectGroup(board, row, col, v)) {
            for (const [nr, nc] of this.getBridgeNeighbors(board, r, c)) {
                const nv = board[nr][nc];
                if (canLand(nv) || nv === MINE || nv === FORBIDDEN || nv === SEAL) return true;
            }
        }
        return false;
    }

    removeGroup(board, row, col, color) {
        const group = this.collectGroup(board, row, col, color);
        for (const [r, c] of group) board[r][c] = 0;
    }

    canPlaceAt(row, col) {
        const v = this.board[row]?.[col];
        return this.subGameId === 'mirror-weiqi' ? mirrorRules.canPlace(v) : canLand(v);
    }

    tryPlaceStone(boardBefore, row, col, playerVal) {
        if (this.subGameId === 'mirror-weiqi')
            return mirrorRules.tryPlaceStone(boardBefore, this.mirrorDirections, row, col, playerVal);
        if (!Number.isInteger(row) || !Number.isInteger(col) || !canLand(boardBefore[row]?.[col]))
            return null;
        const board = this.copyBoard(boardBefore);
        const stones = [];
        const points = this.subGameId === 'family-weiqi'
            ? mirrorRules.destinations(boardBefore, null, row, col, null, true) : [{ row, col }];
        for (const point of points) {
            const { row: r, col: c } = point;
            if (boardBefore[r][c] === MINE) board[r][c] = 0;
            else {
                board[r][c] = playerVal;
                stones.push({ row: r, col: c, color: playerVal });
            }
        }
        // 只有实际落下的棋子能解封，包括镜子反射产生的棋子。桥不延长解封距离。
        for (const stone of stones) {
            for (const [dr, dc] of Object.values(vectors)) {
                const r = stone.row + dr, c = stone.col + dc;
                if (board[r]?.[c] === SEAL) board[r][c] = 0;
            }
        }
        // 本手所有棋子同时落下，再按全家福的顺序逐类提子。
        const neighbors = stones.flatMap(p => this.getBridgeNeighbors(board, p.row, p.col));
        const order = this.subGameId === 'shared-stone-weiqi'
            ? [3 - playerVal, NEUTRAL] : [NEUTRAL, 3 - playerVal, SHARED];
        for (const color of order) {
            for (const [nr, nc] of neighbors) {
                if (board[nr][nc] === color && !this.hasLiberty(board, nr, nc))
                    this.removeGroup(board, nr, nc, color);
            }
        }
        for (const { row: r, col: c } of stones) {
            if (board[r][c] === playerVal && !this.hasLiberty(board, r, c))
                this.removeGroup(board, r, c, playerVal);
        }
        Object.defineProperty(board, 'moveMarkers', { value: stones });
        return board;
    }

    removeDeadAndDyingForFamily(boardSrc) {
        const board = this.copyBoard(boardSrc);
        let changed = true;
        while (changed) {
            changed = false;
            for (let r = 0; r < this.boardSize; r++) {
                for (let c = 0; c < this.boardSize; c++) {
                    const v = board[r][c];
                    if ((v === 1 || v === 2 || v === NEUTRAL || v === SHARED) && !this.hasLiberty(board, r, c)) {
                        this.removeGroup(board, r, c, v);
                        changed = true;
                    }
                }
            }
        }
        // 封印、禁入点和未覆盖的镜子在数点时按空点处理。
        for (const row of board) for (let c = 0; c < row.length; c++) {
            if (row[c] === SEAL || row[c] === FORBIDDEN || MIRRORS[row[c]]) row[c] = 0;
        }
        return board;
    }

    placeMirrorMove(ws, msg, slot) {
        if (this.gameOver || !slot || slot !== (this.currentPlayer === 1 ? 'player1' : 'player2')) return;
        const { row, col } = msg;
        if (!this.canPlaceAt(row, col)) return;
        // Keep the mirror until every ray has been evaluated on the original board.
        // The shared ordinary-Go move entry may still have an empty-only guard cached.
        const newBoard = this.tryPlaceStone(this.board, row, col, this.currentPlayer);
        if (!newBoard) return;
        const key = this.boardToString(newBoard);
        if (this.historyBoardSet.has(key)) {
            ws.send(JSON.stringify({ type: 'error', message: '禁全同。' }));
            return;
        }
        if (!this._drainClockBeforeMove(slot)) return;
        this.historyBoards.push(this.copyBoard(newBoard));
        this.historyBoardSet.add(key);
        this.historyMarkers.push(this.copyMarkers(this.lastMoveMarkers));
        this.moveHistory.push(slot);
        this.moveCoords.push({ type: 'move', player: slot, row, col });
        this.board = newBoard;
        this.lastMoveMarkers = newBoard.moveMarkers;
        this.passCounter = 0;
        this.currentPlayer = 3 - this.currentPlayer;
        this.broadcast({ type: 'broadcast', action: 'move', ...this.getState() });
    }

    computeLead() {
        const KOMI = qiEffectiveKomi(this, this.defaultKomi);
        if (this.subGameId !== 'family-weiqi') {
            const n = this.boardSize;
            const cell = initialCells[this.subGameId];
            const board = this.board.map(row => row.map(v => v === SEAL || v === mirrorRules.MIRROR ? 0 : v));
            const ops = squareWeiqiScoringOps(n, { isPassable: v => v !== HOLE && v !== NEUTRAL });
            if (cell === HOLE || cell === NEUTRAL) {
                ops.bensonAlive = b => squareWeiqiRules.bensonAliveWithHoles(b, n, (r, c) => b[r][c] === cell);
            } else if (cell === BRIDGE) {
                const graph = fn => b => fn(b, n, n,
                    (r, c) => this.getBridgeNeighbors(b, r, c), (r, c) => b[r][c] !== BRIDGE);
                ops.bensonAlive = graph(gridGraphWeiqiRules.bensonAlive);
                ops.removeDeadAndDying = b => this.removeDeadAndDyingForFamily(b);
                ops.assignTerritoryWithRange = graph(gridGraphWeiqiRules.assignTerritoryWithRange);
            }
            return computeBensonWeiqiLead(board, KOMI, ops).lead;
        }
        const liveBoard = this.removeDeadAndDyingForFamily(this.board);
        const territory = gridGraphWeiqiRules.assignTerritoryWithRange(liveBoard, this.boardSize, this.boardSize,
            (r, c) => this.getBridgeNeighbors(liveBoard, r, c), (r, c) => liveBoard[r][c] !== BRIDGE && liveBoard[r][c] !== FLYOVER,
            { passCell: (v) => v !== HOLE && v !== MINE && v !== NEUTRAL && v !== SHARED });
        const { blackTotal, whiteTotal } = squareWeiqiRules.computeScore(liveBoard, territory, this.boardSize);
        return blackTotal - whiteTotal - 2 * KOMI;
    }

    getState() {
        const initialBoard = this.openingBoard ? this.copyBoard(this.openingBoard) : this.copyBoard(this.board);
        return {
            subGameId: this.subGameId,
            mirrorDirections: this.subGameId === 'mirror-weiqi' ? this.mirrorDirections : undefined,
            board: this.board,
            initialBoard,
            komi: qiEffectiveKomi(this, this.defaultKomi),
            numberOfHands: 1 + this.historyBoards.length,
            currentPlayer: this.currentPlayer,
            lastMoveMarkers: this.lastMoveMarkers,
            gameOver: this.gameOver,
            winner: this.winner,
            recordResultText: this.recordResultText,
            moveCoords: this.moveCoords,
            boardSize: this.boardSize,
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

    getInitialState() {
        const initialBoard = this.openingBoard ? this.copyBoard(this.openingBoard) : this.copyBoard(this.board);
        return {
            subGameId: this.subGameId,
            mirrorDirections: this.subGameId === 'mirror-weiqi' ? this.mirrorDirections : undefined,
            board: this.board,
            initialBoard,
            komi: qiEffectiveKomi(this, this.defaultKomi),
            currentPlayer: this.currentPlayer,
            numberOfHands: 1,
            lastMoveMarkers: this.lastMoveMarkers,
            gameOver: this.gameOver,
            winner: this.winner,
            recordResultText: this.recordResultText,
            moveCoords: [],
            boardSize: this.boardSize,
            slots: {
                player1: !!this.room.getPlayerBySlot('player1'),
                player2: !!this.room.getPlayerBySlot('player2')
            }
        };
    }

    startScoreCounting(requester, opponent) {
        if (this.tcClock && this.tcClock.timed) qiMatchTimeControl.setPaused(this.tcClock, true, Date.now());
        const lead = this.computeLead();
        this.scoreProposalData = { lead, requester, opponent };
        const proposalMsg = { type: 'scoreProposal', lead };
        requester.send(JSON.stringify(proposalMsg));
        opponent.send(JSON.stringify(proposalMsg));
        this.pendingScore = { requester, opponent, agreed: new Set() };
    }

    handleMessage(ws, msg) {
        const slot = this.room.getSlotByWs(ws);
        const room = this.room;
        switch (msg.type) {
            case 'setSubGame':
                if (msg.subGameId === this.subGameId) break;
                if (!names.has(msg.subGameId) ||
                    !this.setBoardSize(this.boardSize, ws, msg.subGameId)) this.sendState(ws);
                break;
            case 'selectColor': qiProtocol.selectColor(this, ws, msg, { afterColorAssigned: (logic, _ws, s) => logic.afterColorAssigned(_ws, s) }); break;
            case 'timeControlSubmit': this._handleTimeControlSubmit(ws, msg); break;
            case 'timeControlAccept': this._handleTimeControlAccept(ws); break;
            case 'move':
                if (!this._timeAllowsPlay(slot)) {
                    qiProtocol.notifyTimeControlRequired(this, ws, slot);
                    return;
                }
                if (this.subGameId === 'mirror-weiqi') {
                    this.placeMirrorMove(ws, msg, slot);
                    this._syncClockAfterTurnChange();
                    break;
                }
                if (!this._drainClockBeforeMove(slot)) return;
                if (this.gameOver) return;
                if (!slot || slot !== (this.currentPlayer === 1 ? 'player1' : 'player2')) return;
                const { row, col } = msg;
                if (!Number.isInteger(row) || !Number.isInteger(col) || !this.inBounds(row, col)) return;
                if (this.board[row][col] === MINE) {
                    const playerVal = this.currentPlayer === 1 ? 1 : 2;
                    this.board[row][col] = 0;
                    this.historyBoards.push(this.copyBoard(this.board));
                    this.historyMarkers.push(this.copyMarkers(this.lastMoveMarkers));
                    this.moveHistory.push(slot);
                    this.historyBoardSet.add(this.boardToString(this.board));
                    this.moveCoords.push({ type: 'mineHit', player: slot, row, col });
                    this.currentPlayer = 3 - this.currentPlayer;
                    this.passCounter = 0;
                    this.lastMoveMarkers = [{ row, col, color: playerVal }];
                    this.broadcast({ type: 'broadcast', action: 'mineHit', player: slot, row, col, ...this.getState() });
                    this._syncClockAfterTurnChange();
                    return;
                }
                qiProtocol.weiqiMove(this, ws, msg, slot, { afterCommit: () => this._syncClockAfterTurnChange() });
                break;
            case 'pass':
                if (!this._timeAllowsPlay(slot)) {
                    qiProtocol.notifyTimeControlRequired(this, ws, slot);
                    return;
                }
                qiProtocol.weiqiPass(this, ws, slot, { beforeCommit: () => this._drainClockBeforeMove(slot) });
                this._syncClockAfterTurnChange();
                break;
            case 'requestUndo': qiProtocol.weiqiRequestUndo(this, ws, slot); break;
            case 'undoResponse': qiProtocol.weiqiUndoResponse(this, ws, msg); break;
            case 'resign': qiProtocol.resign(this, ws, slot, { onResignResolved: (logic, s) => logic.onResignResolved(s) }); break;
            case 'requestNewGame': qiProtocol.requestNewGame(this, ws, slot, msg); break;
            case 'newGameResponse': qiProtocol.newGameResponse(this, ws, msg, { newGameDeniedMsg: '对方拒绝开始新局。' }); break;
            case 'requestDraw': qiProtocol.requestDraw(this, ws, slot); break;
            case 'drawResponse': qiProtocol.drawResponse(this, ws, msg, { onDrawResolved: (logic) => logic.onDrawResolved() }); break;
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
                if (this.pendingEnd && msg.accept) this.startScoreCounting(this.pendingEnd.requester, this.pendingEnd.opponent);
                else if (this.pendingEnd && !msg.accept) this.pendingEnd.requester.send(JSON.stringify({ type: 'error', message: '对方拒绝终局。' }));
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
                            this._stopClockTicker();
                            this.broadcast({ type: 'scoreAgreed', winner: this.winner, lead });
                            this.pendingScore = null;
                            this.scoreProposalData = null;
                        }
                    } else {
                        if (this.tcClock && this.tcClock.timed) qiMatchTimeControl.setPaused(this.tcClock, false, Date.now());
                        this.broadcast({ type: 'scoreRejected' });
                        this.pendingScore = null;
                        this.scoreProposalData = null;
                    }
                }
                break;
            case 'exportRecord': qiProtocol.exportRecord(this, ws); break;
            case 'importRecord': qiProtocol.importRecord(this, ws, msg, { importBlockedMsg: '已有玩家入座，无法导入棋谱' }); break;
            case 'resetRoom': qiProtocol.resetRoomToEmpty(this, ws); break;
            case 'setBoardSize':
                qiProtocol.setBoardSizeWeiqiObserver(this, ws, msg, slot);
                break;
            default: break;
        }
    }

    performUndo(steps) {
        if (steps === 0 || steps > this.historyBoards.length) return;
        for (let i = 0; i < steps; i++) {
            if (this.historyBoards.length > 0) this.historyBoards.pop();
            if (this.historyMarkers.length > 0) this.lastMoveMarkers = this.historyMarkers.pop() || [];
            else this.lastMoveMarkers = [];
            if (this.moveHistory.length > 0) this.moveHistory.pop();
            if (this.moveCoords.length > 0) this.moveCoords.pop();
            this.historyBoardSet.rewind(this.moveCoords.length);
            this.currentPlayer = 3 - this.currentPlayer;
        }
        if (this.historyBoards.length === 0) this.board = this.copyBoard(this.openingBoard);
        else this.board = this.copyBoard(this.historyBoards.at(-1));
        this.broadcast({ type: 'broadcast', action: 'undoAccept', undoSteps: steps, ...this.getState() });
        this._syncClockAfterTurnChange();
    }

    copyMarkers(markers) {
        return markers.map(m => ({ row: m.row, col: m.col, color: m.color }));
    }

    resetGame({ reuseOpening = false } = {}) {
        this._stopClockTicker();
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this.matchStarted = false;
        this.board = reuseOpening ? qiProtocol.copyRandomOpening(this) : this.generateBoard();
        this.openingBoard = this.copyBoard(this.board);
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.historyBoardSet.clear();
        this.historyBoardSet.seed(this.boardToString(this.board));
        this.moveHistory = [];
        this.historyMarkers = [];
        this.moveCoords = [];
        this.lastMoveMarkers = [];
        this.gameOver = false;
        this.winner = null;
        this.recordResultText = null;
        this.importedKomi = undefined;
        this.passCounter = 0;
        qiProtocol.releaseAllSeats(this);
        this.broadcast({ type: 'newGameStarted', ...this.getInitialState(), slots: { player1: false, player2: false } });
    }

    exportRecord() {
        const initialBoard = this.openingBoard || this.board;
        const moves = this.moveCoords.map(m => {
            const p = m.player === 'player1' ? 'B' : 'W';
            if (m.type === 'pass') return p + 'p';
            if (m.type === 'mineHit') return p + 'm' + m.row + ',' + m.col;
            return p + m.row + ',' + m.col;
        });

        let resultText = null;
        if (this.gameOver) {
            if (this.recordResultText) resultText = this.recordResultText;
            else if (this.winner === 'draw') resultText = '和棋';
            else if (this.winner === 'player1') resultText = '黑胜';
            else if (this.winner === 'player2') resultText = '白胜';
        }
        return {
            format: 'muzei',
            game: names.get(this.subGameId),
            gameId: SERIES,
            subGameId: this.subGameId,
            boardSize: this.boardSize,
            komi: qiEffectiveKomi(this, this.defaultKomi),
            players: { player1: '', player2: '' },
            initialPosition: this.subGameId === 'mirror-weiqi'
                ? mirrorRules.encodeInitial(initialBoard, this.mirrorDirections) : encodeFamilyOpening(initialBoard),
            moves: moves,
            timeControl: (this.tcSettings && this.tcSettings.timed) ? `S${this.tcSettings.mainMinutes || 0},${this.tcSettings.byoyomiSeconds || 0},${this.tcSettings.maxTimeouts || 0}` : null,
            result: resultText
        };
    }

    resetToEmpty() {
        this._stopClockTicker();
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this.matchStarted = false;
        this.board = Array(this.boardSize).fill().map(() => Array(this.boardSize).fill(0));
        this.openingBoard = this.copyBoard(this.board);
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.historyBoardSet.clear();
        this.historyBoardSet.seed(this.boardToString(this.board));
        this.moveHistory = [];
        this.moveCoords = [];
        this.historyMarkers = [];
        this.lastMoveMarkers = [];
        this.gameOver = false;
        this.winner = null;
        this.recordResultText = null;
        this.importedKomi = undefined;
        this.passCounter = 0;
        this.pendingNewGame = null;
        this.pendingUndo = null;
        this.pendingDraw = null;
        this.pendingEnd = null;
        this.pendingScore = null;
        this.scoreProposalData = null;
    }

    static parseMove(entry) {
        if (typeof entry === 'string') {
            const player = entry[0] === 'B' ? 'player1' : 'player2';
            if (entry[1] === 'p') return { type: 'pass', player };
            if (entry[1] === 'm') {
                const coords = entry.substring(2).split(',').map(Number);
                return { type: 'mineHit', player, row: coords[0], col: coords[1] };
            }
            const coords = entry.substring(1).split(',').map(Number);
            return { type: 'move', player, row: coords[0], col: coords[1] };
        }
        return entry;
    }

    importRecord(data, requesterWs) {
        const id = data?.subGameId || (names.has(data?.gameId) ? data.gameId : this.subGameId);
        if (!data || !names.has(id) || (data.gameId && data.gameId !== SERIES && !names.has(data.gameId))) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱格式不匹配（需要附加物围棋棋谱）。' }));
            return;
        }
        const size = Number(data.boardSize);
        const n = Number.isInteger(size) && size >= 7 && size <= 21 ? size : this.boardSize;
        const opening = Array.from({ length: n }, () => Array(n).fill(0));
        applyInitialPositionCompact(opening, n, data.initialPosition, { extraValues });
        let directions;
        try {
            const dirs = mirrorRules.parseInitial(data.initialPosition, n);
            if (id === 'mirror-weiqi') directions = dirs;
            dirs.forEach((row, r) => row.forEach((d, c) => {
                if (d) opening[r][c] = directions ? mirrorRules.MIRROR : mirrorValues.find(v => MIRRORS[v] === d);
            }));
            const allowed = allowedCells(id);
            if (opening.some(row => row.some(v => !allowed.includes(v))) ||
                (id !== 'family-weiqi' && data.moves?.some(m => AttachmentWeiqiRoom.parseMove(m).type === 'mineHit')))
                throw new Error('棋谱中含有当前规则不支持的附加物。');
        } catch (err) {
            requesterWs.send(JSON.stringify({ type: 'error', message: err.message }));
            return;
        }
        this.boardSize = n;
        this.resetToEmpty();
        this.useVariant(id);
        if (directions) this.mirrorDirections = directions;
        this.board = opening;
        this.openingBoard = this.copyBoard(this.board);
        this.historyBoards = [];
        this.historyBoardSet.clear();
        this.historyBoardSet.seed(this.boardToString(this.board));
        const moves = (data.moves || []).map(m => AttachmentWeiqiRoom.parseMove(m));
        for (let i = 0; i < moves.length; i++) {
            const move = moves[i];
            const playerVal = move.player === 'player1' ? 1 : 2;
            if (move.type === 'move') {
                const { row, col } = move;
                if (!this.inBounds(row, col)) {
                    this.resetToEmpty();
                    requesterWs.send(JSON.stringify({ type: 'error', message: `棋谱回放失败：第${i + 1}手坐标越界` }));
                    this.broadcast({ type: 'roomReset', ...this.getState() });
                    return;
                }
                const newBoard = this.tryPlaceStone(this.board, row, col, playerVal);
                if (!newBoard) {
                    this.resetToEmpty();
                    requesterWs.send(JSON.stringify({ type: 'error', message: `棋谱回放失败：第${i + 1}手无法落子` }));
                    this.broadcast({ type: 'roomReset', ...this.getState() });
                    return;
                }
                const newBoardStr = this.boardToString(newBoard);
                if (this.historyBoardSet.has(newBoardStr)) {
                    this.resetToEmpty();
                    requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱回放失败：着法违反禁全同。' }));
                    return;
                }
                this.historyBoards.push(this.copyBoard(newBoard));
                this.historyBoardSet.add(newBoardStr);
                this.historyMarkers.push(this.copyMarkers(this.lastMoveMarkers));
                this.moveHistory.push(move.player);
                this.moveCoords.push({ type: 'move', player: move.player, row, col });
                this.board = newBoard;
                this.lastMoveMarkers = newBoard.moveMarkers;
                this.currentPlayer = 3 - this.currentPlayer;
                this.passCounter = 0;
            } else if (move.type === 'mineHit') {
                const { row, col } = move;
                if (!this.inBounds(row, col)) {
                    this.resetToEmpty();
                    requesterWs.send(JSON.stringify({ type: 'error', message: `棋谱回放失败：第${i + 1}手坐标越界` }));
                    this.broadcast({ type: 'roomReset', ...this.getState() });
                    return;
                }
                if (this.board[row][col] === MINE) this.board[row][col] = 0;
                this.historyBoards.push(this.copyBoard(this.board));
                this.historyMarkers.push(this.copyMarkers(this.lastMoveMarkers));
                this.moveHistory.push(move.player);
                this.historyBoardSet.add(this.boardToString(this.board));
                this.moveCoords.push({ type: 'mineHit', player: move.player, row, col });
                this.currentPlayer = 3 - this.currentPlayer;
                this.passCounter = 0;
                this.lastMoveMarkers = [{ row, col, color: playerVal }];
            } else if (move.type === 'pass') {
                this.historyBoards.push(this.copyBoard(this.board));
                this.historyMarkers.push(this.copyMarkers(this.lastMoveMarkers));
                this.moveHistory.push(move.player);
                this.moveCoords.push({ type: 'pass', player: move.player });
                this.currentPlayer = 3 - this.currentPlayer;
                this.passCounter++;
                this.lastMoveMarkers = [];
            }
        }

        if (data.timeControl && typeof data.timeControl === 'object') {
            const tc = data.timeControl;
            if (tc.enabled === true) {
                this.tcSettings = {
                    timed: true,
                    mainMinutes: parseInt(String(tc.mainMinutes ?? 0), 10) || 0,
                    byoyomiSeconds: parseInt(String(tc.byoyomiSeconds ?? 0), 10) || 0,
                    maxTimeouts: parseInt(String(tc.maxTimeouts ?? 0), 10) || 0
                };
            } else if (tc.enabled === false) {
                this.tcSettings = { timed: false };
            }
            this.matchStarted = true;
        }

        if ((data.result || data.resultText) && !this.gameOver) {
            // 导入不做任何判定：结果只按棋谱记录显示（公共层已按本棋种执方名把文案折成座位）
            this.gameOver = true;
            this.recordResultText = data.resultText ? String(data.resultText) : '';
            if (data.result === 'player1' || data.result === 'player2' || data.result === 'draw')
                this.winner = data.result;
        }
        qiApplyRecordKomi(this, data);   // 导入棋谱采纳记录贴目（新局/重置时清掉）
        this.broadcast({
            type: 'importSuccess',
            ...this.getState(),
            replayData: {
                initialPosition: data.initialPosition || [],
                moves: this.moveCoords.map(m => ({ ...m }))
            }
        });
    }

    getMoveCount() {
        return this.moveHistory.length;
    }

    setBoardSize(newSize, requesterWs, id = this.subGameId) {
        if (!Number.isInteger(newSize) || newSize < 7 || newSize > 21) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋盘大小无效' }));
            return false;
        }
        if (!qiProtocol.canChangeRoomSettings(this)) return false;
        qiProtocol.prepareRoomSettingsChange(this);
        const changed = id !== this.subGameId;
        this.useVariant(id);
        this.boardSize = newSize;
        this.board = this.generateBoard();
        this.openingBoard = this.copyBoard(this.board);
        this.historyBoards = [];
        this.historyBoardSet.clear();
        this.historyBoardSet.seed(this.boardToString(this.board));
        this.moveHistory = [];
        this.moveCoords = [];
        this.historyMarkers = [];
        this.lastMoveMarkers = [];
        this.currentPlayer = 1;
        this.passCounter = 0;
        this.gameOver = false;
        this.winner = null;
        this.broadcast({ type: changed ? 'subGameChanged' : 'boardSizeChanged', ...this.getInitialState() });
        return true;
    }

    onPlayerLeave(ws) {
        const slot = this.room.getSlotByWs(ws);
        if (slot) this.room.broadcast({ type: 'playerLeft', slot });
        if (this.pendingUndo && this.pendingUndo.requester === ws) this.pendingUndo = null;
        if (this.pendingNewGame === ws) this.pendingNewGame = null;
        if (this.pendingDraw === ws) this.pendingDraw = null;
        if (this.pendingEnd && (this.pendingEnd.requester === ws || this.pendingEnd.opponent === ws)) this.pendingEnd = null;
        if (this.pendingScore && (this.pendingScore.requester === ws || this.pendingScore.opponent === ws)) {
            this.pendingScore = null;
            this.scoreProposalData = null;
        }
        if (this.tcNego) {
            this.tcNego = null;
            this.room.broadcast({ type: 'timeControlReset', reason: 'playerLeft' });
        }
        if (slot) this.slotJoinedAt[slot] = null;
    }
}

module.exports = {
    initRoom(room, subGameId) {
        room.gameLogic = new AttachmentWeiqiRoom(room, subGameId);
        qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
    }
};
