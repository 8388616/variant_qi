'use strict';

const { qiProtocol, qiBoardSeatOverlay, gridGraphWeiqiScoringOps } = require('../common');
const { DirectedWeiqiRoom, createTopology, randomTopology } = require('./directed-weiqi');
const GAME_ID = 'ggzqq-weiqi';
const KOMI = 3;
qiProtocol.registerCurrentBoardNewGame(GAME_ID);

// 同步维护 games/ggzqq-weiqi.js 与 public/room-plugins/ggzqq-weiqi-room.js。
const RULES = new Map([
    ['weiqi', { name: '普通围棋', minLib: 1 }],
    ['biliberty-weiqi', { name: '二气围棋', minLib: 2 }],
    ['directed-weiqi', { name: '有向围棋', directed: true }],
    ['greedy-weiqi', { name: '贪吃围棋', minLib: 1, greedy: true }],
    ['reversi-weiqi', { name: '翻转围棋', minLib: 1, flip: true }],
    ['capture-weiqi', { name: '吃子围棋', minLib: 1, loseOnCapture: true }]
]);
const DEFAULT_RULES = { blackRule: 'biliberty-weiqi', whiteRule: 'directed-weiqi' };
const usesArrows = pair => RULES.get(pair.blackRule).directed || RULES.get(pair.whiteRule).directed;

function mixedRules(topology, pair) {
    const { size, adjacent, outgoing, removeWithoutLiberties } = topology.graph;
    const rules = [null, RULES.get(pair.blackRule), RULES.get(pair.whiteRule)];

    function groupAt(stones, start, visited) {
        const group = [start], liberties = new Set();
        visited[start] = 1;
        for (const p of group) {
            for (const q of adjacent[p]) {
                if (!stones[q]) liberties.add(q);
                else if (!visited[q] && stones[q] === stones[start]) {
                    visited[q] = 1;
                    group.push(q);
                }
            }
        }
        return { group, liberties };
    }

    function remove(stones, seeds, color) {
        const rule = rules[color];
        if (rule.directed) return removeWithoutLiberties(stones, seeds, color);
        const visited = new Uint8Array(stones.length);
        for (const p of seeds) {
            if (stones[p] !== color || visited[p]) continue;
            const { group, liberties } = groupAt(stones, p, visited);
            if (liberties.size < rule.minLib) for (const q of group) stones[q] = 0;
        }
    }

    function rows(values) {
        return Array.from({ length: size }, (_, r) => values.slice(r * size, (r + 1) * size));
    }

    // 先按被提方的气判定，再应用落子方的翻转，最后检查己方自杀。
    function play(before, at, color) {
        const stones = before.slice(), enemy = 3 - color;
        stones[at] = color;
        remove(stones, adjacent[at], enemy);
        let captured = 0;
        for (let i = 0; i < stones.length; i++) {
            if (before[i] === enemy && !stones[i]) {
                captured++;
                if (rules[color].flip) stones[i] = color;
            }
        }
        remove(stones, [at], color);
        if (!stones[at] && rules[enemy].flip) return null;
        return { stones, captured };
    }

    function tryPlaceStone(board, row, col, color) {
        if (board[row]?.[col] !== 0 || !rules[color]) return null;
        const result = play(board.flat(), row * size + col, color);
        return result ? rows(result.stones) : null;
    }

    function candidates(board, color, repeats) {
        if (!rules[color]?.greedy) return [];
        const before = board.flat(), points = [];
        let max = 0;
        for (let at = 0; at < before.length; at++) {
            if (before[at] || !adjacent[at].some(p => before[p] === 3 - color)) continue;
            const result = play(before, at, color);
            if (!result?.captured || result.captured < max || repeats(rows(result.stones))) continue;
            if (result.captured > max) {
                max = result.captured;
                points.length = 0;
            }
            points.push({ row: Math.floor(at / size), col: at % size });
        }
        return points;
    }

    // 从每种颜色的所有棋子反向扩散。outgoing 是供气方向，和画出的箭头相反。
    function distances(stones, color) {
        const neighbors = rules[color].directed ? outgoing : adjacent;
        const distance = new Int32Array(stones.length).fill(stones.length);
        const queue = [];
        for (let i = 0; i < stones.length; i++) {
            if (stones[i] !== color) continue;
            distance[i] = 0;
            queue.push(i);
        }
        for (const p of queue) {
            for (const q of neighbors[p]) {
                if (distance[q] !== stones.length) continue;
                distance[q] = distance[p] + 1;
                queue.push(q);
            }
        }
        return distance;
    }

    function assignTerritoryWithRange(board) {
        const stones = board.flat(), black = distances(stones, 1), white = distances(stones, 2);
        return rows(stones.map((stone, i) => stone ? 0 :
            black[i] < white[i] ? 1 : white[i] < black[i] ? 2 : 3));
    }

    function countLiberties(board, r, c) {
        const stones = board.flat(), at = r * size + c;
        if (rules[stones[at]]?.directed) return topology.countLiberties(board, r, c);
        return stones[at] ? groupAt(stones, at, new Uint8Array(stones.length)).liberties.size : 0;
    }

    return { tryPlaceStone, candidates, assignTerritoryWithRange, countLiberties };
}

class GgzqqWeiqiRoom extends DirectedWeiqiRoom {
    constructor(room, size) {
        super(room, size);
        this.subGameId = GAME_ID;
        this.friendlyOnly = true;
        this.friendlyMatch = true;
        this.pair = { ...DEFAULT_RULES };
    }

    createOpeningTopology() {
        return usesArrows(this.pair || DEFAULT_RULES) ? randomTopology(this.boardSize)
            : createTopology(this.boardSize, [], gridGraphWeiqiScoringOps);
    }

    prepareEditedTopology(msg) {
        if (!usesArrows(this.pair) && (msg.topologyEdits?.length || msg.directedEdges?.length))
            throw new Error('只有选择有向围棋后才能编辑箭头。');
        return super.prepareEditedTopology(msg);
    }

    tryPlaceStone(board, row, col, color) {
        return mixedRules(this.topology, this.pair).tryPlaceStone(board, row, col, color);
    }

    countGroupLiberties(board, row, col) {
        return mixedRules(this.topology, this.pair).countLiberties(board, row, col);
    }

    computeLead() {
        const territory = mixedRules(this.topology, this.pair).assignTerritoryWithRange(this.board);
        const { blackTotal, whiteTotal } = this.topology.computeScore(this.board, territory);
        return blackTotal - whiteTotal - 2 * KOMI;
    }

    captureCandidates() {
        const color = this.currentPlayer;
        if (!this.matchStarted || this.gameOver ||
            !RULES.get(color === 1 ? this.pair.blackRule : this.pair.whiteRule).greedy) return [];
        return mixedRules(this.topology, this.pair).candidates(this.board, color,
            next => this.historyBoardSet.has(this.boardToString(next)));
    }

    getState() {
        return { ...super.getState(), ...this.pair, randomRules: this.tcNego?.randomRules || {}, komi: KOMI, candidates: this.captureCandidates() };
    }

    // 随机意向只随本次协商存在。正式开局时先抽取双方的实际规则，再随座位交换执色。
    drawRandomRules() {
        const random = this.tcNego?.randomRules;
        if (!random) return;
        const previous = usesArrows(this.pair);
        const draw = except => {
            const ids = [...RULES.keys()].filter(id => id !== except);
            return ids[Math.floor(Math.random() * ids.length)];
        };
        if (random.blackRule) this.pair.blackRule = draw(random.whiteRule ? null : this.pair.whiteRule);
        if (random.whiteRule) this.pair.whiteRule = draw(this.pair.blackRule);
        delete this.tcNego.randomRules;
        if (previous !== usesArrows(this.pair)) this.topology = this.createOpeningTopology();
    }

    onMatchStarted() {
        this.sendRules();
    }

    sendRules() {
        this.broadcast({ type: 'broadcast', action: 'sideRulesChanged', ...this.pair, randomRules: this.tcNego?.randomRules || {},
            directedEdges: this.topology.edges,
            boardSize: this.boardSize, candidates: this.captureCandidates() });
    }

    // 本地设置窗口会即时预览规则和箭头，取消时连同原来的随机布局一起恢复。
    snapshotLocalSetup() {
        const pair = { ...this.pair };
        const topology = this.topology;
        return () => {
            this.pair = pair;
            this.topology = topology;
        };
    }

    onSeatsSwapped() {
        // 协商执白或猜先时，规则随玩家一起交换。
        this.pair = { blackRule: this.pair.whiteRule, whiteRule: this.pair.blackRule };
        this.sendRules();
    }

    setPlayerRule(ws, { slot, rule }) {
        const room = this.room;
        const mine = room.getSlotByWs(ws);
        const occupied = room.getPlayerBySlot('player1') || room.getPlayerBySlot('player2');
        const local = room.localPlay && mine;
        const random = rule === 'random' && this.tcNego && mine;
        if ((!RULES.has(rule) && !random) || (slot !== 'player1' && slot !== 'player2') ||
            this.matchStarted || this.gameOver || this.moveCoords.length || this.tcSettings ||
            (occupied && !local && mine !== slot) ||
            (this.tcNego && !local && this.tcNego.waitingSlot !== mine)) {
            ws.send(JSON.stringify({ type: 'error', message: '当前不能修改该方的规则。' }));
            this.sendState(ws);
            return;
        }
        const field = slot === 'player1' ? 'blackRule' : 'whiteRule';
        if (random) {
            this.tcNego.randomRules = { ...this.tcNego.randomRules, [field]: true };
            this.sendRules();
            return;
        }
        if (this.tcNego?.randomRules) delete this.tcNego.randomRules[field];
        const previous = usesArrows(this.pair);
        this.pair[field] = rule;
        // 已有箭头时沿用当前棋盘，避免双方通过改规则反复刷新棋盘。
        if (previous !== usesArrows(this.pair)) this.topology = this.createOpeningTopology();
        this.sendRules();
    }

    resolveCapture(before, row, col, color) {
        const enemy = 3 - color;
        const rule = side => RULES.get(side === 1 ? this.pair.blackRule : this.pair.whiteRule);
        // 翻转也算被提。双方都是吃子时，先结算对手被提。
        const taken = rule(enemy).loseOnCapture &&
            before.some((line, r) => line.some((v, c) => v === enemy && this.board[r][c] !== enemy));
        if (!taken && !(rule(color).loseOnCapture && !this.board[row][col])) return false;
        const winner = taken ? color : enemy;
        this.gameOver = true;
        this.winner = 'player' + winner;
        this.recordResultText = winner === 1 ? '黑胜' : '白胜';
        this._stopClockTicker();
        return true;
    }

    handleMessage(ws, msg) {
        if (msg.type === 'setPlayerRule') return this.setPlayerRule(ws, msg);
        if (msg.type === 'setSubGame') return;
        if (msg.type === 'move' || msg.type === 'pass') {
            const slot = this.room.getSlotByWs(ws);
            const color = this.currentPlayer;
            if (!this._timeAllowsPlay(slot) || slot !== 'player' + color) return super.handleMessage(ws, msg);
            const { row, col } = msg;
            const points = this.captureCandidates();
            if (points.length && (msg.type === 'pass' || !points.some(p => p.row === row && p.col === col))) {
                ws.send(JSON.stringify({ type: 'error', message: '必须选择提子最多的落点。' }));
                return;
            }
            if (msg.type === 'move') {
                if (!Number.isInteger(row) || !Number.isInteger(col) || this.board[row]?.[col] !== 0) return;
                const before = this.board;
                const enemyRule = RULES.get(color === 1 ? this.pair.whiteRule : this.pair.blackRule);
                if (enemyRule.flip && !this.tryPlaceStone(before, row, col, color)) {
                    ws.send(JSON.stringify({ type: 'error', message: '对方使用翻转围棋，不能自杀。' }));
                    return;
                }
                qiProtocol.weiqiMove(this, ws, msg, slot, {
                    beforeCommit: () => this._drainClockBeforeMove(slot),
                    afterPlace: () => this.resolveCapture(before, row, col, color)
                });
                this._syncClockAfterTurnChange();
                return;
            }
        }
        return super.handleMessage(ws, msg);
    }

    exportRecord() {
        return { ...super.exportRecord(), gameType: '关公战秦琼围棋', gameId: GAME_ID,
            ...this.pair, komi: KOMI };
    }

    importRecord(data, ws) {
        const reject = message => ws.send(JSON.stringify({ type: 'error', message }));
        if (data?.gameId !== GAME_ID || !RULES.has(data.blackRule) || !RULES.has(data.whiteRule))
            return reject('请导入包含双方规则的关公战秦琼围棋 JSON 棋谱。');
        const size = data.boardSize;
        if (!Number.isInteger(size) || size < 7 || size > 21) return reject('棋盘大小无效。');
        if (!Array.isArray(data.directedEdges) || (!usesArrows(data) && data.directedEdges.length) || data.brokenEdges?.length)
            return reject('棋谱中的格线与双方规则不符。');
        let topology;
        try {
            topology = createTopology(size, data.directedEdges, gridGraphWeiqiScoringOps);
        } catch (error) {
            return reject(error.message);
        }
        this.pair = { blackRule: data.blackRule, whiteRule: data.whiteRule };
        this.replayRecord({ ...data, komi: KOMI }, ws, size, topology);
    }
}

module.exports = {
    initRoom(room, boardSize) {
        const size = Number.isInteger(boardSize) && boardSize >= 7 && boardSize <= 21 ? boardSize : 19;
        room.gameLogic = new GgzqqWeiqiRoom(room, size);
        room.maxPlayers = 2;
        const game = room.gameLogic;
        qiBoardSeatOverlay.install(game);
        const finalize = game._finalizeTimeControl;
        game._finalizeTimeControl = function (settings) {
            this.drawRandomRules();
            return finalize.call(this, settings);
        };
    }
};
