const { WeiqiSuperkoHistory,
    qiApplyRecordKomi, qiEffectiveKomi, qiBoardSeatOverlay, QiTwoPlayerRoomBase, qiProtocol, qiMatchTimeControl,
    gridGraphWeiqiScoringOps, applyInitialPositionCompact, encodeOpeningPositionCompact
} = require('../common');

// Keep these rules in sync with the room plugin.
const DIRECTIONS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

function createTopology(size, directedEdges, scoringOps, brokenEdges = []) {
    const pointCount = size * size;
    const points = Array.from({ length: pointCount }, (_, i) => [Math.floor(i / size), i % size]);
    const valid = (r, c) => Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < size && c >= 0 && c < size;
    const point = (r, c) => r * size + c;
    const key = (from, to) => from * pointCount + to;
    const arrows = new Set();
    const cuts = new Set();
    const occupiedEdges = new Set();
    function parseEdges(list, label, add) {
        if (!Array.isArray(list)) throw new Error(`棋谱中的${label}必须是数组。`);
        return list.map(edge => {
            if (!Array.isArray(edge) || edge.length !== 4) throw new Error(`棋谱中的${label}坐标无效。`);
            const [r1, c1, r2, c2] = edge;
            if (!valid(r1, c1) || !valid(r2, c2) || Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1)
                throw new Error(`${label}必须连接棋盘上上下左右相邻的两个点。`);
            const from = point(r1, c1), to = point(r2, c2);
            const edgeKey = key(Math.min(from, to), Math.max(from, to));
            if (occupiedEdges.has(edgeKey)) throw new Error('同一条边不能重复设置。');
            occupiedEdges.add(edgeKey);
            add(from, to);
            return edge.slice();
        });
    }
    const edges = parseEdges(directedEdges, '单向线', (from, to) => arrows.add(key(from, to)));
    const cutEdges = parseEdges(brokenEdges, '断线', (from, to) => {
        cuts.add(key(from, to));
        cuts.add(key(to, from));
    });
    const isCut = (r1, c1, r2, c2) => cuts.has(key(point(r1, c1), point(r2, c2)));

    const adjacent = points.map(([r, c]) => DIRECTIONS
        .map(([dr, dc]) => [r + dr, c + dc])
        .filter(([nr, nc]) => valid(nr, nc) && !isCut(r, c, nr, nc))
        .map(([nr, nc]) => point(nr, nc)));
    const supplies = (from, to) => !arrows.has(key(to, from));
    const incoming = adjacent.map((neighbors, to) => neighbors.filter(from => supplies(from, to)));
    const outgoing = adjacent.map((neighbors, from) => neighbors.filter(to => supplies(from, to)));
    const ordinary = adjacent.map((neighbors, from) =>
        neighbors.filter(to => supplies(from, to) && supplies(to, from)));
    // 棋盘箭头指向供气端，所以沿可见箭头走，要用气流的反向邻接。
    const arrowNeighbors = incoming.map(neighbors => neighbors.map(i => points[i]));
    const ops = scoringOps(size, size, (r, c) => arrowNeighbors[point(r, c)], valid);

    // 逆着气的传递方向走，找出直接和间接供应这颗棋子的空点。
    function liberties(stones, start, limit = Infinity) {
        const color = stones[start];
        const open = new Set();
        if (!color) return open;
        const seen = new Uint8Array(pointCount);
        const queue = [start];
        seen[start] = 1;
        for (let i = 0; i < queue.length; i++) {
            for (const from of incoming[queue[i]]) {
                if (stones[from] === 0) {
                    open.add(from);
                    if (open.size === limit) return open;
                } else if (stones[from] === color && !seen[from]) {
                    seen[from] = 1;
                    queue.push(from);
                }
            }
        }
        return open;
    }

    // 和大小圆围棋一样，先找受影响的同色棋子，再由有气的棋子沿箭头向外传气。
    function removeWithoutLiberties(stones, seeds, color) {
        const group = [];
        const seen = new Uint8Array(pointCount);
        for (const seed of seeds) {
            if (stones[seed] !== color || seen[seed]) continue;
            seen[seed] = 1;
            group.push(seed);
        }
        for (let i = 0; i < group.length; i++) {
            for (const next of adjacent[group[i]]) {
                if (stones[next] !== color || seen[next]) continue;
                seen[next] = 1;
                group.push(next);
            }
        }
        const alive = new Uint8Array(pointCount);
        const queue = group.filter(i => incoming[i].some(from => stones[from] === 0));
        for (const i of queue) alive[i] = 1;
        for (let i = 0; i < queue.length; i++) {
            for (const to of outgoing[queue[i]]) {
                if (stones[to] !== color || alive[to]) continue;
                alive[to] = 1;
                queue.push(to);
            }
        }
        for (const i of group) {
            if (!alive[i]) stones[i] = 0;
        }
    }

    const rows = stones => Array.from({ length: size }, (_, r) => stones.slice(r * size, (r + 1) * size));

    function tryPlaceStone(board, row, col, color) {
        if (!valid(row, col) || board[row][col] !== 0) return null;
        const stones = board.flat();
        const at = point(row, col);
        stones[at] = color;
        removeWithoutLiberties(stones, adjacent[at], 3 - color);
        removeWithoutLiberties(stones, [at], color);
        return rows(stones);
    }

    // Benson uses reciprocal stone chains and the boundaries of the full empty regions.
    // An eye only supports a chain if every point in it can give that chain a liberty.
    function benson(board) {
        if (!edges.length) return ops.bensonAlive(board);
        const stones = board.flat();
        function component(start, neighbors, membership, group) {
            const color = stones[start];
            const reached = [start];
            membership[start] = group;
            for (let i = 0; i < reached.length; i++) {
                for (const next of neighbors[reached[i]]) {
                    if (membership[next] !== -1 || stones[next] !== color) continue;
                    membership[next] = group;
                    reached.push(next);
                }
            }
            return reached;
        }

        const chainOf = new Int32Array(pointCount).fill(-1);
        const chains = [];
        for (let i = 0; i < pointCount; i++) {
            const color = stones[i];
            if ((color !== 1 && color !== 2) || chainOf[i] !== -1) continue;
            chains.push({ color, stones: component(i, ordinary, chainOf, chains.length), eyes: [] });
        }

        const regionOf = new Int32Array(pointCount).fill(-1);
        const regions = [];
        for (let i = 0; i < pointCount; i++) {
            if (stones[i] || regionOf[i] !== -1) continue;
            const points = component(i, adjacent, regionOf, regions.length);
            const boundary = new Set();
            const supplied = new Map();
            for (const point of points) {
                const suppliedHere = new Set();
                for (const neighbor of adjacent[point]) {
                    const chain = chainOf[neighbor];
                    if (chain === -1) continue;
                    boundary.add(chain);
                    if (supplies(point, neighbor)) suppliedHere.add(chain);
                }
                for (const chain of suppliedHere) supplied.set(chain, (supplied.get(chain) || 0) + 1);
            }
            const region = { points, boundary: Array.from(boundary) };
            for (const [chain, count] of supplied) {
                if (count === points.length) chains[chain].eyes.push(region);
            }
            regions.push(region);
        }

        const aliveChains = chains.map(() => true);
        const supports = (region, color) => region.boundary.every(chain => aliveChains[chain] && chains[chain].color === color);
        let changed;
        do {
            changed = false;
            chains.forEach(({ color, eyes }, chain) => {
                if (aliveChains[chain] && eyes.filter(eye => supports(eye, color)).length < 2) {
                    aliveChains[chain] = false;
                    changed = true;
                }
            });
        } while (changed);

        const alive = Array(pointCount).fill(false);
        for (const [chain, group] of chains.entries()) {
            if (aliveChains[chain]) for (const stone of group.stones) alive[stone] = true;
        }
        const territory = Array(pointCount).fill(0);
        for (const region of regions) {
            if (region.boundary.length === 0) continue;
            const color = chains[region.boundary[0]].color;
            if (supports(region, color)) for (const point of region.points) territory[point] = color;
        }
        return { alive: rows(alive), territory: rows(territory) };
    }

    function removeDeadAndDying(board) {
        const protectedStones = benson(board).alive.flat();
        const live = board.flat();
        const dead = [];
        for (let i = 0; i < pointCount; i++) {
            const color = live[i];
            if (!color || protectedStones[i]) continue;
            const open = liberties(live, i, 3);
            if (open.size < 3 && [...open].every(lib => outgoing[lib].some(to => live[to] === 3 - color)))
                dead.push(i);
        }
        for (const i of dead) live[i] = 0;
        return rows(live);
    }

    function assignTerritoryWithRange(liveBoard) {
        const territory = ops.assignTerritoryWithRange(liveBoard);
        const secure = benson(liveBoard).territory;
        for (const [r, c] of points) {
            if (!liveBoard[r][c] && secure[r][c]) territory[r][c] = secure[r][c];
        }
        return territory;
    }

    return {
        edges,
        cutEdges,
        graph: { size, adjacent, outgoing, removeWithoutLiberties },
        tryPlaceStone,
        countLiberties: (board, r, c) => liberties(board.flat(), point(r, c)).size,
        removeDeadAndDying,
        assignTerritoryWithRange,
        computeScore: ops.computeScore
    };
}

const GAME_ID = 'directed-weiqi';
const FULLY_DIRECTED_ID = 'fully-directed-weiqi';
const SUB_GAME_NAMES = new Map([[GAME_ID, '有向围棋'], [FULLY_DIRECTED_ID, '完全有向围棋']]);
const ARROW_EDGE_RATIO = 0.2;

/** 沿用断线围棋的选线条件：每点至少两条普通线，且只走普通线也能到达全盘。 */
function selectArrowEdges(size, rand = Math.random) {
    const pointCount = size * size;
    const edges = [];
    const incident = Array.from({ length: pointCount }, () => []);
    function addEdge(a, b) {
        const edge = { index: edges.length, a, b };
        incident[a].push(edge);
        incident[b].push(edge);
        edges.push(edge);
    }
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            const a = r * size + c;
            if (c + 1 < size) addEdge(a, a + 1);
            if (r + 1 < size) addEdge(a, a + size);
        }
    }

    const target = Math.floor(ARROW_EDGE_RATIO * edges.length);
    const removed = new Uint8Array(edges.length);
    const seen = new Uint8Array(pointCount);
    const queue = new Int32Array(pointCount);
    function staysConnected() {
        seen.fill(0);
        queue[0] = 0;
        seen[0] = 1;
        let count = 1;
        for (let head = 0; head < count; head++) {
            const point = queue[head];
            for (const edge of incident[point]) {
                if (removed[edge.index]) continue;
                const next = edge.a === point ? edge.b : edge.a;
                if (seen[next]) continue;
                seen[next] = 1;
                queue[count++] = next;
            }
        }
        return count === pointCount;
    }

    let selected = [];
    for (let attempt = 0; attempt < 5; attempt++) {
        removed.fill(0);
        const degrees = incident.map(neighbors => neighbors.length);
        selected = [];
        for (let i = edges.length - 1; i > 0; i--) {
            const j = Math.floor(rand() * (i + 1));
            [edges[i], edges[j]] = [edges[j], edges[i]];
        }
        for (const { index, a, b } of edges) {
            if (selected.length >= target) break;
            if (degrees[a] <= 2 || degrees[b] <= 2) continue;
            removed[index] = 1;
            if (!staysConnected()) {
                removed[index] = 0;
                continue;
            }
            degrees[a]--;
            degrees[b]--;
            selected.push([Math.floor(a / size), a % size, Math.floor(b / size), b % size]);
        }
        if (selected.length === target) break;
    }
    return selected;
}

function randomTopology(size, rand = Math.random) {
    const edges = selectArrowEdges(size, rand).map(([r1, c1, r2, c2]) =>
        rand() < 0.5 ? [r1, c1, r2, c2] : [r2, c2, r1, c1]);
    return createTopology(size, edges, gridGraphWeiqiScoringOps);
}

function randomFullyDirectedTopology(size, rand = Math.random) {
    const arrows = [], cuts = [];
    function addEdge(r1, c1, r2, c2) {
        const roll = rand();
        if (roll < 0.7) return;
        if (roll < 0.8) arrows.push([r1, c1, r2, c2]);
        else if (roll < 0.9) arrows.push([r2, c2, r1, c1]);
        else cuts.push([r1, c1, r2, c2]);
    }
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            if (c + 1 < size) addEdge(r, c, r, c + 1);
            if (r + 1 < size) addEdge(r, c, r + 1, c);
        }
    }
    return createTopology(size, arrows, gridGraphWeiqiScoringOps, cuts);
}

function isBoardSize(size) {
    return Number.isInteger(size) && size >= 7 && size <= 21;
}

class DirectedWeiqiRoom extends QiTwoPlayerRoomBase
{
    createOpeningTopology() {
        return this.subGameId === FULLY_DIRECTED_ID
            ? randomFullyDirectedTopology(this.boardSize) : randomTopology(this.boardSize);
    }

    prepareEditedTopology({ directedEdges, brokenEdges, topologyEdits }) {
        const n = this.boardSize;
        let nextArrows = directedEdges === undefined ? this.topology.edges : directedEdges;
        let nextCuts = brokenEdges === undefined ? this.topology.cutEdges : brokenEdges;
        if (topologyEdits !== undefined) {
            if (!Array.isArray(topologyEdits) || topologyEdits.length > 2 * n * (n - 1)) {
                throw new Error('无效的格线数据。');
            }
            nextArrows = [];
            nextCuts = [];
            for (const edge of topologyEdits) {
                if (!Array.isArray(edge)) throw new Error('无效的格线数据。');
                if (edge.length === 5 && edge[4] === 'cut') nextCuts.push(edge.slice(0, 4));
                else nextArrows.push(edge);
            }
        } else if (directedEdges === undefined && brokenEdges === undefined) {
            return;
        }
        if (!Array.isArray(nextArrows) || !Array.isArray(nextCuts)
            || nextArrows.length + nextCuts.length > 2 * n * (n - 1)) {
            throw new Error('无效的格线数据。');
        }
        if (nextCuts.length && this.subGameId !== FULLY_DIRECTED_ID) {
            throw new Error('只有完全有向围棋可以设置断线。');
        }
        const topology = createTopology(n, nextArrows, gridGraphWeiqiScoringOps, nextCuts);
        return () => { this.topology = topology; };
    }

    constructor(room, initialSize = 19) {
        super(room);
        this.boardSize = initialSize;
        this.subGameId = GAME_ID;
        this.topology = this.createOpeningTopology();
        this.board = Array(this.boardSize).fill().map(() => Array(this.boardSize).fill(0));
        this.openingBoard = this.copyBoard(this.board);
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.historyBoardSet = new WeiqiSuperkoHistory(this, this.boardToString(this.board));
        this.moveHistory = [];
        this.historyMarkers = [];
        this.lastMoveMarkers = [];
        this.gameOver = false;
        this.winner = null;
        this.passCounter = 0;
        this.pendingNewGame = null;
        this.pendingUndo = null;
        this.pendingDraw = null;
        this.pendingEnd = null;
        this.pendingScore = null;
        this.scoreProposalData = null;
        this.moveCoords = [];
        this.recordResultText = null;
        /** @type {{ black: number|null, white: number|null }} */
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = null;
        /** @type {{ timed: boolean, mainMinutes?: number, byoyomiSeconds?: number, maxTimeouts?: number }|null} */
        this.tcSettings = null;
        this.tcClock = null;
        this._clockInterval = null;
        this.matchStarted = false;
        /** 先落座者为房主（WebSocket） */
        this.hostWs = null;
        /** 是否启用棋盘落座蒙版协议（执子由房主在限时对话框选择） */
        this.boardSeatOverlay = true;
    }

    _stopClockTicker() {
        if (this._clockInterval) {
            clearInterval(this._clockInterval);
            this._clockInterval = null;
        }
    }

    _broadcastClock() {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
        const snap = qiMatchTimeControl.snapshotForClient(this.tcClock);
        this.broadcast({ type: 'clockUpdate', clock: snap });
    }

    _startClockTicker() {
        this._stopClockTicker();
        if (!this.tcClock || !this.tcClock.timed) return;
        this._clockInterval = setInterval(() => {
            if (!this.tcClock || !this.tcClock.timed || this.gameOver) {
                this._stopClockTicker();
                return;
            }
            if (this.pendingScore) return;
            const now = Date.now();
            const { lostSlot, winnerSlot } = qiMatchTimeControl.drain(this.tcClock, now);
            if (lostSlot) {
                this._stopClockTicker();
                this.gameOver = true;
                this.winner = winnerSlot;
                this.setTimeLossResultText(lostSlot);
                this.broadcast({
                    type: 'broadcast',
                    action: 'timeLoss',
                    player: lostSlot,
                    winner: winnerSlot,
                    ...this.getState()
                });
                return;
            }
            this._broadcastClock();
        }, 1000);
    }

    /** 按「选择者己方执子」交换座位：colorChoice 为 black|white|random */

    /** 把当前协商界面重新推给某客户端，避免提交被忽略后卡死 */

    _timeAllowsPlay(slot) {
        if (this.gameOver) return false;
        if (!this.matchStarted) return false;
        if (this.tcNego || this.tcSettings === null) return false;
        if (!this.tcClock || !this.tcClock.timed) return true;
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
            this.setTimeLossResultText(lostSlot);
            this.broadcast({
                type: 'broadcast',
                action: 'timeLoss',
                player: lostSlot,
                winner: winnerSlot,
                ...this.getState()
            });
            return false;
        }
        return true;
    }

    _syncClockAfterTurnChange() {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
        const slot = this.currentPlayer === 1 ? 'player1' : 'player2';
        qiMatchTimeControl.setActiveSlot(this.tcClock, slot, Date.now());
        this._broadcastClock();
    }

    countGroupLiberties(board, row, col) {
        return this.topology.countLiberties(board, row, col);
    }

    tryPlaceStone(boardBefore, row, col, playerVal) {
        return this.topology.tryPlaceStone(boardBefore, row, col, playerVal);
    }

    computeLead() {
        const komi = qiEffectiveKomi(this, this.boardSize <= 8 ? 4.5 : 4.0);
        const liveBoard = this.topology.removeDeadAndDying(this.board);
        const territory = this.topology.assignTerritoryWithRange(liveBoard);
        const { blackTotal, whiteTotal } = this.topology.computeScore(liveBoard, territory);
        return blackTotal - whiteTotal - 2 * komi;
    }

    onResignResolved(resignSlot) {
        this.recordResultText = resignSlot === 'player1' ? '白中盘胜' : '黑中盘胜';
    }

    onDrawResolved() {
        this.recordResultText = '和棋';
    }

    setScoreResultTextByLead(lead) {
        if (!Number.isFinite(lead) || lead === 0) {
            this.recordResultText = '和棋';
            return;
        }
        const winnerSide = lead > 0 ? '黑' : '白';
        this.recordResultText = `${winnerSide}胜${Math.abs(lead).toFixed(2)}点`;
    }

    setTimeLossResultText(lostSlot) {
        if (lostSlot === 'player1') this.recordResultText = '黑方超时，白胜';
        else if (lostSlot === 'player2') this.recordResultText = '白方超时，黑胜';
    }

    getState()
    {
        const initialBoard = this.openingBoard
            ? this.copyBoard(this.openingBoard)
            : this.copyBoard(this.board);
        return {
            boardSize: this.boardSize,
            subGameId: this.subGameId,
            directedEdges: this.topology.edges,
            brokenEdges: this.topology.cutEdges,
            komi: qiEffectiveKomi(this, this.boardSize <= 8 ? 4 : 3),
            board: this.board,
            initialBoard,
            numberOfHands: 1 + this.historyBoards.length,
            currentPlayer: this.currentPlayer,
            lastMoveMarkers: this.lastMoveMarkers,
            gameOver: this.gameOver,
            winner: this.winner,
            recordResultText: this.recordResultText,
            moveCoords: this.moveCoords,
            slots: {
                player1: !!this.room.getPlayerBySlot('player1'),
                player2: !!this.room.getPlayerBySlot('player2')
            },
            hostSlot: this.hostWs ? this.room.getSlotByWs(this.hostWs) : null,
            boardSeatOverlay: !!this.boardSeatOverlay,
            matchTime: {
                negotiation: this.tcNego,
                settings: this.tcSettings,
                clock: this.tcClock && this.tcClock.timed
                    ? qiMatchTimeControl.snapshotForClient(this.tcClock)
                    : (this.tcSettings && this.tcSettings.timed === false
                        ? { timed: false, ruleLine: '本局不限时' }
                        : null)
            },
            matchStarted: this.matchStarted
        };
    }

    getInitialState() {
        return this.getState();
    }

    getStateForClient() {
        return this.getState();
    }

    startScoreCounting(requester, opponent) {
        if (this.tcClock && this.tcClock.timed) qiMatchTimeControl.setPaused(this.tcClock, true);
        const lead = this.computeLead();
        this.scoreProposalData = { lead, requester, opponent };
        const proposalMsg = { type: 'scoreProposal', lead };
        requester.send(JSON.stringify(proposalMsg));
        opponent.send(JSON.stringify(proposalMsg));
        this.pendingScore = { requester, opponent, agreed: new Set() };
    }

    handleMessage(ws, msg)
    {
        const slot = this.room.getSlotByWs(ws);
        const room = this.room;

        switch (msg.type)
        {
            case 'setSubGame':
                this.setSubGame(msg.subGameId, ws);
                break;

            case 'setBoardSize':
                qiProtocol.setBoardSizeWeiqiObserver(this, ws, msg, slot);
                break;

            case 'move': {
                const moveSlot = slot;
                if (!this._timeAllowsPlay(moveSlot)) {
                    qiProtocol.notifyTimeControlRequired(this, ws, moveSlot);
                    return;
                }
                const before = () => this._drainClockBeforeMove(moveSlot);
                qiProtocol.weiqiMove(this, ws, msg, moveSlot, { beforeCommit: before });
                this._syncClockAfterTurnChange();
                break;
            }

            case 'pass': {
                const passSlot = slot;
                if (!this._timeAllowsPlay(passSlot)) {
                    qiProtocol.notifyTimeControlRequired(this, ws, passSlot);
                    return;
                }
                const beforeP = () => this._drainClockBeforeMove(passSlot);
                qiProtocol.weiqiPass(this, ws, passSlot, { beforeCommit: beforeP });
                this._syncClockAfterTurnChange();
                break;
            }

            case 'requestUndo':
                qiProtocol.weiqiRequestUndo(this, ws, slot);
                break;

            case 'undoResponse':
                qiProtocol.weiqiUndoResponse(this, ws, msg);
                break;

            case 'resign':
                qiProtocol.resign(this, ws, slot);
                break;

            case 'requestNewGame':
                qiProtocol.requestNewGame(this, ws, slot, msg);
                break;

            case 'newGameResponse':
                qiProtocol.newGameResponse(this, ws, msg, { newGameDeniedMsg: '对方拒绝开始新局' });
                break;

            case 'requestDraw':
                qiProtocol.requestDraw(this, ws, slot);
                break;

            case 'drawResponse':
                qiProtocol.drawResponse(this, ws, msg);
                break;

            case 'requestEnd':
                if (!slot) return;
                const endOpponent = room.getPlayerBySlot(slot === 'player1' ? 'player2' : 'player1');
                if (!endOpponent) {
                    this.startScoreCounting(ws, ws);
                } else {
                    this.pendingEnd = { requester: ws, opponent: endOpponent };
                    endOpponent.send(JSON.stringify({ type: 'requestEnd' }));
                }
                break;

            case 'endResponse':
                if (this.pendingEnd && msg.accept) {
                    this.startScoreCounting(this.pendingEnd.requester, this.pendingEnd.opponent);
                } else if (this.pendingEnd && !msg.accept) {
                    this.pendingEnd.requester.send(JSON.stringify({ type: 'error', message: '对方拒绝终局。' }));
                }
                this.pendingEnd = null;
                break;

            case 'scoreResponse':
                if (this.pendingScore && (ws === this.pendingScore.requester || ws === this.pendingScore.opponent))
                {
                    if (msg.accept) {
                        this.pendingScore.agreed.add(ws);
                        if (this.pendingScore.agreed.size === 2) {
                            const lead = this.scoreProposalData.lead;
                            this.gameOver = true;
                            this.winner = lead > 0 ? 'player1' : (lead < 0 ? 'player2' : 'draw');
                            this.setScoreResultTextByLead(lead);
                            this.broadcast({ type: 'scoreAgreed', winner: this.winner, lead });
                            this.pendingScore = null;
                            this.scoreProposalData = null;
                            this._stopClockTicker();
                        }
                    } else {
                        if (this.tcClock && this.tcClock.timed) qiMatchTimeControl.setPaused(this.tcClock, false);
                        this.broadcast({ type: 'scoreRejected' });
                        this.pendingScore = null;
                        this.scoreProposalData = null;
                    }
                }
                break;

            case 'exportRecord':
                qiProtocol.exportRecord(this, ws);
                break;

            case 'importRecord':
                qiProtocol.importRecord(this, ws, msg, { importBlockedMsg: '已有玩家入座，无法导入棋谱' });
                break;

            case 'resetRoom':
                qiProtocol.resetRoomToEmpty(this, ws);
                break;

            default:
                break;
        }
    }

    performUndo(steps, requesterWs)
    {
        if (steps === 0 || steps > this.historyBoards.length)
            return;

        for (let i = 0; i < steps; i++)
        {
            if (this.historyBoards.length > 0) this.historyBoards.pop();
            if (this.historyMarkers.length > 0)
                this.lastMoveMarkers = this.historyMarkers.pop() || [];
            else
                this.lastMoveMarkers = [];
            if (this.moveHistory.length > 0)
                this.moveHistory.pop();
            if (this.moveCoords.length > 0)
                this.moveCoords.pop();
            this.historyBoardSet.rewind(this.moveCoords.length);

            this.currentPlayer = 3 - this.currentPlayer;
        }
        if (this.historyBoards.length == 0)
            this.board = this.copyBoard(this.openingBoard);
        else
            this.board = this.copyBoard(this.historyBoards.at(-1));
        this.passCounter = 0;
        for (let i = this.moveCoords.length - 1; i >= 0 && this.moveCoords[i].type === 'pass'; i--)
            this.passCounter++;
        this.broadcast({ type: 'broadcast', action: 'undoAccept', ...this.getState() });
        this._syncClockAfterTurnChange();
    }

    copyMarkers(markers)
    {
        return markers.map(m => ({ row: m.row, col: m.col, color: m.color }));
    }

    resetGame({ reuseOpening = false } = {})
    {
        this.resetToEmpty(reuseOpening ? this.topology : undefined);
        qiProtocol.releaseAllSeats(this);
        this.broadcast({ type: 'newGameStarted', ...this.getState(), slots: { player1: false, player2: false } });
    }

    setBoardSize(newSize, requesterWs)
    {
        if (!isBoardSize(newSize)) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋盘大小无效' }));
            return false;
        }
        if (!qiProtocol.canChangeRoomSettings(this)) {

            return false;
        }
        qiProtocol.prepareRoomSettingsChange(this);
        this.boardSize = newSize;
        this.resetGame();
        this.broadcast({ type: 'boardSizeChanged', boardSize: this.boardSize });
        return true;
    }

    setSubGame(subGameId, requesterWs) {
        if (!SUB_GAME_NAMES.has(subGameId)) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '子棋类无效' }));
            return false;
        }
        if (!qiProtocol.canChangeRoomSettings(this)) {
            this.sendState(requesterWs);
            return false;
        }
        if (this.subGameId === subGameId) return false;
        this.subGameId = subGameId;
        qiProtocol.prepareRoomSettingsChange(this);
        this.openingBoard = this.copyBoard(this.board);
        this.broadcast({ type: 'subGameChanged', ...this.getState() });
        return true;
    }

    exportRecord()
    {
        let resultText = null;
        if (this.gameOver) {
            if (this.recordResultText) resultText = this.recordResultText;
            else if (this.winner === 'draw') resultText = '和棋';
            else if (this.winner === 'player1') resultText = '黑胜';
            else if (this.winner === 'player2') resultText = '白胜';
        }
        return {
            format: 'muzei',
            version: 1,
            gameType: SUB_GAME_NAMES.get(this.subGameId),
            gameId: GAME_ID,
            subGameId: this.subGameId,
            boardSize: this.boardSize,
            directedEdges: this.topology.edges,
            ...(this.subGameId === FULLY_DIRECTED_ID ? { brokenEdges: this.topology.cutEdges } : {}),
            komi: qiEffectiveKomi(this, this.boardSize <= 8 ? 4 : 3),
            players: { player1: null, player2: null },
            initialPosition: encodeOpeningPositionCompact(this),
            moves: this.moveCoords.map(m => {
                const p = m.player === 'player1' ? 'B' : 'W';
                return m.type === 'pass' ? p + 'p' : p + m.row + ',' + m.col;
            }),
            timeControl: (this.tcSettings && this.tcSettings.timed) ? `S${this.tcSettings.mainMinutes || 0},${this.tcSettings.byoyomiSeconds || 0},${this.tcSettings.maxTimeouts || 0}` : null,
            result: resultText
        };
    }

    resetToEmpty(topology = this.createOpeningTopology()) {
        this.topology = topology;
        this._stopClockTicker();
        this.slotJoinedAt = { player1: null, player2: null };
        this.hostWs = null;
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this.recordResultText = null;
        this.importedKomi = undefined;
        this.matchStarted = false;
        this.board = Array(this.boardSize).fill().map(() => Array(this.boardSize).fill(0));
        this.openingBoard = this.copyBoard(this.board);
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.historyBoardSet = new WeiqiSuperkoHistory(this, this.boardToString(this.board));
        this.moveHistory = [];
        this.moveCoords = [];
        this.historyMarkers = [];
        this.lastMoveMarkers = [];
        this.gameOver = false;
        this.winner = null;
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
            const coords = entry.substring(1).split(',').map(Number);
            return { type: 'move', player, row: coords[0], col: coords[1] };
        }
        return entry;
    }

    importRecord(data, requesterWs) {
        if (!data || data.gameId !== GAME_ID) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱格式不匹配（需要有向围棋棋谱）。' }));
            return;
        }
        if (data.directedEdges === undefined) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱缺少单向线的位置和方向，请导入 JSON 棋谱。' }));
            return;
        }
        const newSize = data.boardSize ?? 19;
        if (!isBoardSize(newSize)) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱中棋盘大小无效' }));
            return;
        }

        const subGameId = data.subGameId ?? GAME_ID;
        if (!SUB_GAME_NAMES.has(subGameId)) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋谱中的子棋类无效。' }));
            return;
        }
        let topology;
        try {
            topology = createTopology(newSize, data.directedEdges, gridGraphWeiqiScoringOps, data.brokenEdges);
            if (topology.cutEdges.length && subGameId !== FULLY_DIRECTED_ID) {
                throw new Error('有向围棋棋谱不能含有断线。');
            }
        } catch (error) {
            requesterWs.send(JSON.stringify({ type: 'error', message: error.message }));
            return;
        }
        this.subGameId = subGameId;
        this.replayRecord(data, requesterWs, newSize, topology);
    }

    replayRecord(data, requesterWs, newSize, topology) {
        this.boardSize = newSize;
        this.resetToEmpty(topology);

        applyInitialPositionCompact(this.board, this.boardSize, data.initialPosition);
        this.openingBoard = this.copyBoard(this.board);
        this.historyBoardSet = new WeiqiSuperkoHistory(this, this.boardToString(this.board));

        const rawMoves = data.moves || [];
        const moves = rawMoves.map(DirectedWeiqiRoom.parseMove);
        for (let i = 0; i < moves.length; i++) {
            const move = moves[i];
            const slot = move.player;
            const playerVal = slot === 'player1' ? 1 : 2;
            if (move.type === 'move') {
                const { row, col } = move;
                if (row < 0 || row >= this.boardSize || col < 0 || col >= this.boardSize) {
                    this.resetToEmpty(topology);
                    requesterWs.send(JSON.stringify({ type: 'error', message: `棋谱回放失败：第${i + 1}手坐标越界` }));
                    this.broadcast({ type: 'roomReset', ...this.getState() });
                    return;
                }
                const newBoard = this.tryPlaceStone(this.board, row, col, playerVal);
                if (!newBoard) {
                    this.resetToEmpty(topology);
                    requesterWs.send(JSON.stringify({ type: 'error', message: `棋谱回放失败：第${i + 1}手无法落子` }));
                    this.broadcast({ type: 'roomReset', ...this.getState() });
                    return;
                }
                const newBoardStr = this.boardToString(newBoard);
                this.historyBoards.push(this.copyBoard(newBoard));
                this.historyBoardSet.add(newBoardStr);
                this.historyMarkers.push(this.copyMarkers(this.lastMoveMarkers));
                this.moveHistory.push(slot);
                this.moveCoords.push({ type: 'move', player: slot, row, col });
                this.board = newBoard;
                this.lastMoveMarkers = [{ row, col, color: playerVal }];
                this.currentPlayer = 3 - this.currentPlayer;
                this.passCounter = 0;
            } else if (move.type === 'pass') {
                this.historyBoards.push(this.copyBoard(this.board));
                this.historyMarkers.push(this.copyMarkers(this.lastMoveMarkers));
                this.moveHistory.push(slot);
                this.moveCoords.push({ type: 'pass', player: slot });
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

        if (data.result || data.resultText) {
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

    onPlayerLeave(ws)
    {
        const slot = this.room.getSlotByWs(ws);
        if (slot) this.room.broadcast({ type: 'playerLeft', slot, matchStarted: !!this.matchStarted });

        if (this.hostWs === ws) {
            const other = slot === 'player1'
                ? this.room.getPlayerBySlot('player2')
                : this.room.getPlayerBySlot('player1');
            this.hostWs = other || null;
        }

        if (this.pendingUndo && this.pendingUndo.requester === ws) this.pendingUndo = null;
        if (this.pendingNewGame === ws) this.pendingNewGame = null;
        if (this.pendingDraw === ws) this.pendingDraw = null;
        if (this.pendingEnd && (this.pendingEnd.requester === ws || this.pendingEnd.opponent === ws)) this.pendingEnd = null;
        if (this.pendingScore && (this.pendingScore.requester === ws || this.pendingScore.opponent === ws)) {
            if (this.tcClock && this.tcClock.timed) qiMatchTimeControl.setPaused(this.tcClock, false);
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
    DirectedWeiqiRoom,
    createTopology,
    randomTopology,
    randomFullyDirectedTopology,
    initRoom(room, boardSize) {
        room.gameLogic = new DirectedWeiqiRoom(room, isBoardSize(boardSize) ? boardSize : 19);
        room.maxPlayers = 2;
        if (typeof qiBoardSeatOverlay !== 'undefined' && qiBoardSeatOverlay) qiBoardSeatOverlay.install(room.gameLogic);
        if (typeof qiProtocol.installStandardEditBoard === 'function') {
            qiProtocol.installStandardEditBoard(room.gameLogic);
        }
    }
};
