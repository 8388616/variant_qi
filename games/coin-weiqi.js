'use strict';

const { QiTwoPlayerRoomBase, qiProtocol, qiMatchTimeControl, qiBoardSeatOverlay } = require('../common');

// 硬币围棋规则。服务端与房间插件各内嵌一份，使用相同的坐标精度和判定。
const COORD_SCALE = 1_000_000_000;
const PIECE_RADIUS = 0.5;
const EPS = 1e-7;
const TAU = 2 * Math.PI;

function fromCoord(value, length) {
    return value * length / COORD_SCALE;
}

function toCoord(value, length) {
    return Math.round(value * COORD_SCALE / length);
}

function validCoord(value) {
    return Number.isInteger(value) && value >= 0 && value <= COORD_SCALE;
}

function coinPoints(stones, length) {
    return stones.map(stone => ({ ...stone, x: fromCoord(stone.ix, length), y: fromCoord(stone.iy, length) }));
}

function fitsCoin(x, y, points, length) {
    return Number.isFinite(x) && Number.isFinite(y)
        && x >= -EPS && y >= -EPS && x <= length + EPS && y <= length + EPS
        && points.every(point => Math.hypot(x - point.x, y - point.y) >= 1 - EPS);
}

function coinNeighbors(points) {
    const adjacent = points.map(() => []);
    for (let i = 0; i < points.length; i++) {
        for (let j = 0; j < i; j++) {
            const distance = Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
            if (Math.abs(distance - 1) <= EPS) {
                adjacent[i].push(j);
                adjacent[j].push(i);
            }
        }
    }
    return adjacent;
}

// 空位状态只可能在接触圆与挡子的单位圆、或与棋盘边相交时改变。
function coinVacancies(point, points, length, firstOnly = false) {
    const { x, y } = point;
    const blockers = [];
    const events = [0, TAU];
    const mark = angle => events.push((angle + TAU) % TAU);
    for (const other of points) {
        if (other === point) continue;
        const dx = other.x - x;
        const dy = other.y - y;
        const distance = Math.hypot(dx, dy);
        if (distance >= 2) continue;
        blockers.push(other);
        const angle = Math.atan2(dy, dx);
        const gap = Math.acos(distance / 2);
        mark(angle - gap);
        mark(angle + gap);
    }
    for (const offset of [-x, length - x]) {
        if (Math.abs(offset) > 1) continue;
        const angle = Math.acos(offset);
        mark(angle);
        mark(-angle);
    }
    for (const offset of [-y, length - y]) {
        if (Math.abs(offset) > 1) continue;
        const angle = Math.asin(offset);
        mark(angle);
        mark(Math.PI - angle);
    }
    events.sort((a, b) => a - b);
    const allowed = angle => fitsCoin(x + Math.cos(angle), y + Math.sin(angle), blockers, length);
    const arcs = [];
    let previousArc = false;
    for (let i = 0; i < events.length - 1; i++) {
        const start = events[i];
        const end = events[i + 1];
        const openArc = end - start > 1e-10 && allowed((start + end) / 2);
        if (openArc) {
            if (firstOnly) return true;
            arcs.push([start, end]);
        } else if (!previousArc && allowed(start)) {
            // 开弧的缝隙即使只有一个点，也有一口气。
            if (firstOnly) return true;
            arcs.push([start, start]);
        }
        previousArc = openArc;
    }
    return firstOnly ? false : arcs;
}

function coinComponents(adjacent, colors, sameColor = false) {
    const seen = new Set();
    const components = [];
    for (let i = 0; i < colors.length; i++) {
        if (seen.has(i)) continue;
        const component = [i];
        seen.add(i);
        for (const vertex of component) {
            for (const neighbor of adjacent[vertex]) {
                if (seen.has(neighbor) || (sameColor && colors[neighbor] !== colors[vertex])) continue;
                seen.add(neighbor);
                component.push(neighbor);
            }
        }
        components.push(component);
    }
    return components;
}

function coinContactGraph(points, adjacent = coinNeighbors(points)) {
    const colors = points.map(point => point.color);
    const components = coinComponents(adjacent, colors).map(vertices => {
        const indices = new Map(vertices.map((vertex, index) => [vertex, index]));
        const edges = vertices.map(vertex => adjacent[vertex].map(neighbor => indices.get(neighbor)));
        const labels = vertices.map(vertex => colors[vertex] + ':' + adjacent[vertex].map(neighbor => colors[neighbor]).sort().join(''));
        return { edges, labels, key: labels.slice().sort().join(',') };
    });
    components.sort((left, right) => left.key < right.key ? -1 : Number(left.key > right.key));
    return { components, key: components.map(component => component.key).join('|') };
}

function sameCoinComponent(left, right) {
    const size = left.labels.length;
    let labels = [left.labels, right.labels];
    const edges = [left.edges, right.edges];
    // 联合细化颜色类别，再对未能区分的点做精确同构匹配。
    let classCount = new Set(labels.flat()).size;
    while (true) {
        const classes = new Map();
        const next = labels.map((graph, g) => graph.map((label, i) => {
            const signature = label + '/' + edges[g][i].map(j => graph[j]).sort().join(',');
            if (!classes.has(signature)) classes.set(signature, classes.size);
            return classes.get(signature);
        }));
        const balance = new Int32Array(classes.size);
        for (const label of next[0]) balance[label]++;
        for (const label of next[1]) balance[label]--;
        if (balance.some(count => count !== 0)) return false;
        labels = next;
        if (classes.size === classCount) break;
        classCount = classes.size;
    }

    const choices = Array.from({ length: classCount }, () => []);
    labels[1].forEach((label, i) => choices[label].push(i));
    const rightNeighbors = right.edges.map(neighbors => new Set(neighbors));
    const mapping = new Int32Array(size).fill(-1);
    const used = new Uint8Array(size);
    // 已映射的邻点越多，下一步的候选就越少。
    function match(depth) {
        if (depth === size) return true;
        let vertex = -1;
        let candidates = null;
        for (let i = 0; i < size; i++) {
            if (mapping[i] !== -1) continue;
            const linked = left.edges[i].map(j => mapping[j]).filter(j => j !== -1);
            const options = choices[labels[0][i]].filter(j => !used[j]
                && linked.every(k => rightNeighbors[j].has(k))
                && right.edges[j].filter(k => used[k]).length === linked.length);
            if (!options.length) return false;
            if (!candidates || options.length < candidates.length) {
                vertex = i;
                candidates = options;
                if (options.length === 1) break;
            }
        }
        for (const candidate of candidates) {
            mapping[vertex] = candidate;
            used[candidate] = 1;
            if (match(depth + 1)) return true;
            mapping[vertex] = -1;
            used[candidate] = 0;
        }
        return false;
    }
    return match(0);
}

function sameCoinGraph(left, right) {
    if (left.key !== right.key) return false;
    const remaining = right.components.slice();
    for (const component of left.components) {
        const index = remaining.findIndex(other => other.key === component.key && sameCoinComponent(component, other));
        if (index < 0) return false;
        remaining.splice(index, 1);
    }
    return true;
}

function placeCoin(stones, length, color, ix, iy, history) {
    if (!validCoord(ix) || !validCoord(iy)) return { why: 'bounds' };
    const points = coinPoints(stones, length);
    const next = { ix, iy, color, x: fromCoord(ix, length), y: fromCoord(iy, length) };
    if (!fitsCoin(next.x, next.y, points, length)) return { why: 'distance' };
    points.push(next);
    const adjacent = coinNeighbors(points);
    const groups = coinComponents(adjacent, points.map(point => point.color), true);
    const captured = new Set();
    for (const group of groups) {
        if (points[group[0]].color === color) continue;
        if (!group.some(i => coinVacancies(points[i], points, length, true))) {
            for (const i of group) captured.add(i);
        }
    }
    const survivors = captured.size ? points.filter((_, i) => !captured.has(i)) : points;
    for (const group of groups) {
        if (points[group[0]].color !== color) continue;
        if (!group.some(i => coinVacancies(points[i], survivors, length, true))) return { why: 'suicide' };
    }
    const graph = history && coinContactGraph(survivors, captured.size ? undefined : adjacent);
    if (history?.get(graph.key)?.some(previous => sameCoinGraph(previous, graph))) return { why: 'ko' };
    return { stones: survivors.map(({ ix, iy, color }) => ({ ix, iy, color })), graph };
}

function rememberCoinGraph(history, graph) {
    const positions = history.get(graph.key);
    if (positions) positions.push(graph);
    else history.set(graph.key, [graph]);
}

function scoreCoins(stones, length, komi) {
    const points = coinPoints(stones, length);
    const lo = -PIECE_RADIUS;
    const hi = length + PIECE_RADIUS;
    let black = 0;
    let white = 0;
    // 半径相等且圆盘不重叠，按盘心距离裁剪即为按圆盘距离划分。
    const cells = points.map(point => {
        let polygon = [[lo, lo], [hi, lo], [hi, hi], [lo, hi]];
        for (const other of points) {
            if (other === point || !polygon.length) continue;
            const dx = other.x - point.x;
            const dy = other.y - point.y;
            const mx = (point.x + other.x) / 2;
            const my = (point.y + other.y) / 2;
            const side = ([x, y]) => dx * (x - mx) + dy * (y - my);
            const clipped = [];
            let a = polygon[polygon.length - 1];
            let da = side(a);
            for (const b of polygon) {
                const db = side(b);
                if ((da <= 0) !== (db <= 0)) {
                    const t = da / (da - db);
                    clipped.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
                }
                if (db <= 0) clipped.push(b);
                a = b;
                da = db;
            }
            polygon = clipped;
        }
        let twiceArea = 0;
        for (let i = 0; i < polygon.length; i++) {
            const [x, y] = polygon[i];
            const [nx, ny] = polygon[(i + 1) % polygon.length];
            twiceArea += x * ny - y * nx;
        }
        if (point.color === 1) black += twiceArea / 2;
        else white += twiceArea / 2;
        return { color: point.color, polygon };
    });
    const lead = black - white - komi;
    return { black, white, lead: Math.abs(lead) < EPS ? 0 : lead, cells };
}

const DEFAULT_BOARD_SIZE = 19;
const MOVE_ERRORS = {
    bounds: '落点在盘外。',
    distance: '棋子不能重叠。',
    suicide: '禁着：己方有棋块没有空位。',
    ko: '禁着：与本局先前的接触图同构。'
};

class CoinBoard {
    constructor(length, stones) {
        this.boardLength = length;
        this.stones = stones;
        this.history = new Map();
        rememberCoinGraph(this.history, coinContactGraph(coinPoints(stones, length)));
    }

    toStones() { return this.stones; }

    tryPlace(color, ix, iy) {
        const result = placeCoin(this.stones, this.boardLength, color, ix, iy, this.history);
        if (result.why) return MOVE_ERRORS[result.why];
        this.stones = result.stones;
        rememberCoinGraph(this.history, result.graph);
        return null;
    }
}

function validBoardSize(size) {
    return Number.isInteger(size) && size >= 5 && size <= 41;
}

function validOpening(stones, length) {
    if (!Array.isArray(stones) || stones.length > (length + 1) ** 2 / (Math.PI * PIECE_RADIUS ** 2)) return false;
    const points = [];
    for (const stone of stones) {
        if (!stone || !validCoord(stone.ix) || !validCoord(stone.iy) || (stone.color !== 1 && stone.color !== 2)) return false;
        const x = fromCoord(stone.ix, length);
        const y = fromCoord(stone.iy, length);
        if (!fitsCoin(x, y, points, length)) return false;
        points.push({ x, y });
    }
    return true;
}

function parseCoinMove(entry) {
    if (typeof entry === 'string') {
        const match = /^([BW])(?:p|(\d+),(\d+))$/.exec(entry);
        if (!match) return null;
        const player = match[1] === 'B' ? 'player1' : 'player2';
        entry = match[2] === undefined ? { type: 'pass', player }
            : { type: 'move', player, ix: Number(match[2]), iy: Number(match[3]) };
    }
    if (!entry || (entry.player !== 'player1' && entry.player !== 'player2')) return null;
    const { type, player, ix, iy } = entry;
    if (type === 'pass') return { type, player };
    return type === 'move' && validCoord(ix) && validCoord(iy) ? { type, player, ix, iy } : null;
}

function compactCoinMove(move) {
    const prefix = move.player === 'player1' ? 'B' : 'W';
    return prefix + (move.type === 'pass' ? 'p' : move.ix + ',' + move.iy);
}

class CoinWeiqiRoom extends QiTwoPlayerRoomBase {
    constructor(room) {
        super(room);
        this.useCustomEditBoard = true;
        this.boardSize = DEFAULT_BOARD_SIZE;
        this.resetToEmpty();
    }

    get boardLength() { return this.boardSize - 1; }

    initPosition(stones) {
        this.board = new CoinBoard(this.boardLength, stones);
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
        if (this.gameOver || !this.matchStarted) return false;
        if (this.tcNego || this.tcSettings === null) return false;
        if (!this.tcClock || !this.tcClock.timed) return true;
        return slot === (this.currentPlayer === 1 ? 'player1' : 'player2');
    }

    _drainClockBeforeMove(slot) {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return true;
        const expect = this.currentPlayer === 1 ? 'player1' : 'player2';
        if (slot !== expect) return true;
        const { lostSlot, winnerSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
        if (!lostSlot) return true;
        this._stopClockTicker();
        this.gameOver = true;
        this.winner = winnerSlot;
        this.setTimeLossResultText(lostSlot);
        this.broadcast({ type: 'broadcast', action: 'timeLoss', player: lostSlot, winner: winnerSlot, ...this.getState() });
        return false;
    }

    _syncClockAfterTurnChange() {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
        qiMatchTimeControl.setActiveSlot(this.tcClock, this.currentPlayer === 1 ? 'player1' : 'player2', Date.now());
        this._broadcastClock();
    }

    onResignResolved(resignSlot) {
        this.recordResultText = resignSlot === 'player1' ? '白中盘胜' : '黑中盘胜';
    }

    onDrawResolved() {
        this.recordResultText = '和棋';
    }

    setScoreResultTextByLead(lead) {
        if (lead > 0) this.recordResultText = `黑胜${Math.abs(lead).toFixed(2).replace(/\.00$/, '')}点`;
        else if (lead < 0) this.recordResultText = `白胜${Math.abs(lead).toFixed(2).replace(/\.00$/, '')}点`;
        else this.recordResultText = '和棋';
    }

    setTimeLossResultText(lostSlot) {
        if (lostSlot === 'player1') this.recordResultText = '黑方超时，白胜';
        else if (lostSlot === 'player2') this.recordResultText = '白方超时，黑胜';
    }

    getState() {
        return {
            boardSize: this.boardSize,
            boardLength: this.boardLength,
            komi: this.komi,
            stones: this.board.toStones(),
            openingStones: this.openingStones,
            numberOfHands: this.moveCoords.length + 1,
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
            matchTime: {
                negotiation: this.tcNego,
                settings: this.tcSettings,
                clock: this.tcClock?.timed
                    ? qiMatchTimeControl.snapshotForClient(this.tcClock)
                    : (this.tcSettings?.timed === false ? { timed: false, ruleLine: '本局不限时' } : null)
            },
            matchStarted: this.matchStarted
        };
    }

    startScoreCounting() {
        if (this.gameOver || !this.matchStarted) return;
        this.finishByScore();
        this.broadcast({ type: 'broadcast', action: 'endAgreed', ...this.getState() });
    }

    finishByScore() {
        if (this.tcClock?.timed) qiMatchTimeControl.setPaused(this.tcClock, true);
        this._stopClockTicker();
        const lead = scoreCoins(this.board.stones, this.boardLength, this.komi).lead;
        this.gameOver = true;
        this.winner = lead > 0 ? 'player1' : lead < 0 ? 'player2' : 'draw';
        this.setScoreResultTextByLead(lead);
    }

    performUndo(steps) {
        if (steps <= 0 || steps > this.moveCoords.length) return;
        const nextIndex = this.moveCoords.length - steps;
        const nextPlayer = this.moveCoords[nextIndex].player;
        const remaining = this.moveCoords.slice(0, nextIndex);
        this.initPosition(this.openingStones);
        this.historyBoards = [];
        this.moveHistory = [];
        this.moveCoords = [];
        this.passCounter = 0;
        this.lastMoveMarkers = [];
        this.currentPlayer = nextPlayer === 'player1' ? 1 : 2;
        for (const move of remaining) {
            if (move.type === 'move') this.board.tryPlace(move.player === 'player1' ? 1 : 2, move.ix, move.iy);
            this.recordTurn(move);
        }
        this.broadcast({ type: 'broadcast', action: 'undoAccept', ...this.getState() });
        this._syncClockAfterTurnChange();
    }

    resetGame() {
        this.resetToEmpty();
        qiProtocol.releaseAllSeats(this);
        this.broadcast({ type: 'newGameStarted', ...this.getState() });
    }

    resetToEmpty() {
        this._stopClockTicker();
        this.komi = 0;
        this.openingStones = [];
        this.initPosition(this.openingStones);
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.moveHistory = [];
        this.moveCoords = [];
        this.lastMoveMarkers = [];
        this.gameOver = false;
        this.winner = null;
        this.recordResultText = null;
        this.passCounter = 0;
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this.matchStarted = false;
        this.pendingNewGame = null;
        this.pendingUndo = null;
        this.pendingDraw = null;
        this.pendingEnd = null;
    }

    exportRecord() {
        return {
            format: 'muzei',
            version: 2,
            gameType: 'coin-weiqi',
            gameId: 'coin-weiqi',
            boardSize: this.boardSize,
            boardLength: this.boardLength,
            komi: this.komi,
            coordScale: COORD_SCALE,
            players: { player1: '', player2: '' },
            initialPosition: this.openingStones.map(stone => compactCoinMove({
                ...stone, type: 'move', player: stone.color === 1 ? 'player1' : 'player2'
            })),
            moves: this.moveCoords.map(compactCoinMove),
            result: this.gameOver ? this.recordResultText || this.winner : null
        };
    }

    static parseRecordedMove(entry) {
        return parseCoinMove(entry);
    }

    importRecord(data, requester) {
        const fail = message => requester.send(JSON.stringify({ type: 'error', message }));
        if ((data?.gameId || data?.gameType) !== 'coin-weiqi' || (data.coordScale != null && data.coordScale !== COORD_SCALE))
            return fail('棋谱格式不匹配，需要硬币围棋 JSON 棋谱。');
        const size = data.boardSize ?? (data.boardLength == null ? DEFAULT_BOARD_SIZE : data.boardLength + 1);
        if (!validBoardSize(size) || (data.boardLength != null && data.boardLength !== size - 1))
            return fail('棋谱的棋盘尺寸无效。');
        const length = size - 1;
        const initial = data.initialPosition ?? [];
        const source = data.moves ?? [];
        if (!Array.isArray(initial) || !Array.isArray(source)) return fail('无效的棋谱数据。');
        const opening = initial.map(entry => {
            if (entry && typeof entry === 'object' && 'color' in entry) return entry;
            const move = parseCoinMove(entry);
            return move?.type === 'move' ? { ix: move.ix, iy: move.iy, color: move.player === 'player1' ? 1 : 2 } : null;
        });
        if (!validOpening(opening, length)) return fail('初始局面无效，棋子不能重叠或出界。');
        const board = new CoinBoard(length, opening);
        const moves = [];
        for (const [index, entry] of source.entries()) {
            const move = parseCoinMove(entry);
            if (!move) return fail(`棋谱回放失败：第${index + 1}手的格式无效。`);
            if (move.type === 'move') {
                const error = board.tryPlace(move.player === 'player1' ? 1 : 2, move.ix, move.iy);
                if (error) return fail(`棋谱回放失败：第${index + 1}手，${error}`);
            }
            moves.push(move);
        }

        this.resetToEmpty();
        this.boardSize = size;
        this.openingStones = opening.map(({ ix, iy, color }) => ({ ix, iy, color }));
        this.board = board;
        this._qiOpeningEdited = !!opening.length;
        if (Number.isFinite(data.komi)) this.komi = data.komi;
        for (const move of moves) this.recordTurn(move);
        if (data.timeControl?.enabled === true) {
            const { mainMinutes, byoyomiSeconds, maxTimeouts } = data.timeControl;
            this.tcSettings = { timed: true, mainMinutes, byoyomiSeconds, maxTimeouts };
            this.matchStarted = true;
        }
        if (data.result || data.resultText) {
            this.gameOver = true;
            this.winner = ['player1', 'player2', 'draw'].includes(data.result) ? data.result : null;
            this.recordResultText = data.resultText || null;
        }
        this.broadcast({ type: 'importSuccess', ...this.getState(),
            replayData: { openingStones: this.openingStones, moves: this.moveCoords } });
    }

    getMoveCount() {
        return this.moveCoords.length;
    }

    // 通用悔棋协议用 historyBoards 的长度确认可以回退多少手。
    recordTurn(move) {
        this.moveCoords.push(move);
        this.moveHistory.push(move.player);
        this.historyBoards.push(null);
        const color = move.player === 'player1' ? 1 : 2;
        this.currentPlayer = 3 - color;
        this.passCounter = move.type === 'pass' ? this.passCounter + 1 : 0;
        this.lastMoveMarkers = move.type === 'move' ? [{ ix: move.ix, iy: move.iy, color }] : [];
    }

    handleTurn(ws, msg, slot) {
        if (!slot || this.gameOver) return;
        const color = slot === 'player1' ? 1 : 2;
        const fail = message => ws.send(JSON.stringify({ type: 'error', message }));
        if (color !== this.currentPlayer) return fail('还没轮到你。');
        if (!this._timeAllowsPlay(slot)) return fail('请先确认对局设置。');
        if (!this._drainClockBeforeMove(slot)) return;
        const move = { type: msg.type, player: slot };
        if (move.type === 'move') {
            const error = this.board.tryPlace(color, msg.ix, msg.iy);
            if (error) return fail(error);
            move.ix = msg.ix;
            move.iy = msg.iy;
        }
        this.recordTurn(move);
        if (this.passCounter >= 2) this.finishByScore();
        this.broadcast({ type: 'broadcast', action: move.type, ...this.getState() });
        this._syncClockAfterTurnChange();
    }

    handleMessage(ws, msg) {
        const slot = this.room.getSlotByWs(ws);
        switch (msg.type) {
            case 'selectColor':
                qiProtocol.selectColor(this, ws, msg, { afterColorAssigned: (logic, client, s) => logic.afterColorAssigned(client, s) });
                break;
            case 'timeControlSubmit':
                this._handleTimeControlSubmit(ws, msg);
                break;
            case 'timeControlAccept':
                this._handleTimeControlAccept(ws);
                break;
            case 'move':
            case 'pass':
                this.handleTurn(ws, msg, slot);
                break;
            case 'requestUndo':
                qiProtocol.weiqiRequestUndo(this, ws, slot);
                break;
            case 'undoResponse':
                if (slot && this.pendingUndo?.requester !== ws) qiProtocol.weiqiUndoResponse(this, ws, msg);
                break;
            case 'resign':
                qiProtocol.resign(this, ws, slot, { onResignResolved: (logic, s) => logic.onResignResolved(s) });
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
                if (slot && this.pendingDraw !== ws) qiProtocol.drawResponse(this, ws, msg);
                break;
            case 'requestEnd':
                if (this.matchStarted && !this.gameOver && slot) {
                    const peer = this.room.getPlayerBySlot(slot === 'player1' ? 'player2' : 'player1');
                    if (peer) qiProtocol.requestEnd(this, ws, slot);
                    else ws.send(JSON.stringify({ type: 'error', message: '对手未落座，无法申请终局。' }));
                }
                break;
            case 'endResponse':
                if (this.pendingEnd?.opponent === ws) qiProtocol.endResponse(this, ws, msg);
                break;
            case 'importRecord':
                qiProtocol.importRecord(this, ws, msg);
                break;
            case 'exportRecord':
                qiProtocol.exportRecord(this, ws);
                break;
            case 'resetRoom':
                qiProtocol.resetRoomToEmpty(this, ws);
                break;
            case 'editBoard':
                this.applyEditBoard(ws, msg);
                break;
            case 'setBoardSize': {
                if (!qiProtocol.canChangeRoomSettings(this)) break;
                const size = Number(msg.size);
                if (!validBoardSize(size)) {
                    ws.send(JSON.stringify({ type: 'error', message: '棋盘尺寸须在 5～41 之间。' }));
                    break;
                }
                if (size === this.boardSize) break;
                qiProtocol.prepareRoomSettingsChange(this);
                this.boardSize = size;
                this.initPosition(this.openingStones);
                this.broadcast({ type: 'boardSizeChanged', ...this.getState() });
                break;
            }
        }
    }

    applyEditBoard(ws, msg) {
        if (qiProtocol.isBoardEditLocked(this)) {
            ws.send(JSON.stringify({ type: 'error', message: '对局已开始，不能编辑棋盘。' }));
            return;
        }
        if (!validOpening(msg.stones, this.boardLength)) {
            ws.send(JSON.stringify({ type: 'error', message: '棋子不能重叠或出界。' }));
            return;
        }
        this.openingStones = msg.stones.map(({ ix, iy, color }) => ({ ix, iy, color }));
        this.initPosition(this.openingStones);
        this._qiOpeningEdited = !!this.openingStones.length;
        this.broadcast({ type: 'editBoardAccepted', ...this.getState() });
    }

    onPlayerLeave(ws) {
        const slot = this.room.getSlotByWs(ws);
        if (!slot) return;
        this.room.broadcast({ type: 'playerLeft', slot });
        this.pendingUndo = null;
        this.pendingNewGame = null;
        this.pendingDraw = null;
        this.pendingEnd = null;
        if (this.tcNego) {
            this.tcNego = null;
            this.room.broadcast({ type: 'timeControlReset', reason: 'playerLeft' });
        }
        this.slotJoinedAt[slot] = null;
    }
}

module.exports = {
    initRoom(room) {
        room.gameLogic = new CoinWeiqiRoom(room);
        qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
    }
};

