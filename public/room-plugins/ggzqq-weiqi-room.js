window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins['ggzqq-weiqi'] = (() => {
'use strict';

// 同步维护 games/ggzqq-weiqi.js 与 public/room-plugins/ggzqq-weiqi-room.js。
const RULES = new Map([
    ['weiqi', { name: '围棋', minLib: 1 }],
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

const base = () => window.RoomPlugins['directed-weiqi'];
const title = '关公战秦琼围棋';
const shell = {
    title, recordDownloadPrefix: title, defaultKomiText: '黑贴白3点',
    scripts: ['/qi/room-plugins/directed-weiqi-room.js'],
    rulesHtml: '双方用不同的规则对战。<br /><br />',
    boardSizeMin: 7, boardSizeMax: 21, defaultBoardSize: 19, minLib: 1,
    standardWeiqiMatchTime: true, useBenson: false,
    features: { handicap: true, showEstimate: true, woodTexture: true, zoomScroll: true, editBoard: true },
    get editTools() { return base().shell.editTools.filter(tool => tool.value !== 'breakEdge'); },
    drawEditToolIcon(...args) { return base().shell.drawEditToolIcon(...args); }
};

function createVariant(ps) {
    const pair = { ...DEFAULT_RULES };
    const syncStoneShape = () => window.QiRoomPreferences?.setStoneShapeSource?.(
        usesArrows(pair) ? 'directed-weiqi' : null);
    syncStoneShape();
    const fields = ['blackRule', 'whiteRule'];
    const controls = [];
    let waiting = false;
    let locked = false;
    let randomRules = {};
    let live = [], analysisCache, autoTimer, lastAutoKey, page;

    // 正式对局使用服务端筛过禁全同的候选点。回放和试下只看当前分支的历史。
    function drawCandidates(ctx, cellSize, topology) {
        if (ps.showEstimateActive || ps.editModeEnabled || ps.waitingScoreConfirm) return;
        let color = ps.currentPlayer, points = live;
        if (ps.tryPlayMode || ps.replayMode) {
            const step = ps.tryPlayMode ? ps.tryPlayStep : ps.replayStep;
            color = ps.tryPlayMode ? ps.tryPlayCurrentPlayer : (ps.replayStepPlayers[step + 1]
                || (step ? 3 - ps.replayStepPlayers[step] : 1));
            if (!RULES.get(color === 1 ? pair.blackRule : pair.whiteRule).greedy) return;
            if (analysisCache?.board !== ps.board || analysisCache.topology !== topology
                || analysisCache.color !== color || analysisCache.step !== step) {
                const repeats = ps.tryPlayMode
                    ? next => QiWeiqiSquarePageRuntime.tryPlayRepeatsSituation(ps, next)
                    : next => ps.replayBoards.some((b, i) => i <= step && (step + 1 - i) % 2 === 0
                        && b.every((line, r) => line.every((v, c) => v === next[r][c])));
                analysisCache = { board: ps.board, topology, color, step,
                    points: mixedRules(topology, pair).candidates(ps.board, color, repeats) };
            }
            points = analysisCache.points;
        } else {
            if (ps.gameOver || !ps.liveFollowLatest || !ps.matchStarted) return;
            scheduleAutoMove();
        }
        if (!points.length) return;
        const half = cellSize * 0.18;
        ctx.save();
        ctx.globalAlpha = 0.7;
        ctx.fillStyle = color === 1 ? '#222' : '#fff';
        for (const {row, col} of points) {
            const x = ps.PADDING + col * cellSize;
            const y = ps.PADDING + (ps.BOARD_SIZE - 1 - row) * cellSize;
            ctx.fillRect(x - half, y - half, half * 2, half * 2);
        }
        ctx.restore();
    }

    function autoMoveKey() {
        if (!page || live.length !== 1 || !window.QiRoomPreferences?.getGreedyAutoSingleCapture?.()
            || !ps.matchStarted || ps.gameOver || !ps.isMyTurn || ps.mySlot !== 'player' + ps.currentPlayer
            || ps.tryPlayMode || ps.replayMode || !ps.liveFollowLatest || ps.editModeEnabled
            || ps.waitingScoreConfirm || ps.matchTime?.negotiation || ps.ws?.readyState !== 1) return;
        const { row, col } = live[0];
        if (ps.board[row]?.[col] === 0) return [ps.mySlot, ps.numberOfHands, row, col].join(':');
    }

    function scheduleAutoMove() {
        const key = autoMoveKey();
        if (!key || key === lastAutoKey || autoTimer) return;
        autoTimer = setTimeout(() => {
            autoTimer = null;
            if (key !== autoMoveKey()) return scheduleAutoMove();
            const { row, col } = live[0];
            if (page.commitMove(row, col)) {
                lastAutoKey = key;
                ps.isMyTurn = false;
                page.clearMobileMovePreview();
            }
        }, 0);
    }
    window.addEventListener('qiGreedyAutoSingleCaptureChanged', scheduleAutoMove);
    document.getElementById('passBtn')?.addEventListener('click', event => {
        if (!live.length || !ps.isMyTurn || ps.tryPlayMode || ps.replayMode || ps.gameOver) return;
        event.stopImmediatePropagation();
        event.preventDefault();
        window.qiAlert?.('必须选择提子最多的落点。');
    }, true);

    function createSelect(field, dialog) {
        const black = field === 'blackRule';
        const slot = black ? 'player1' : 'player2';
        const label = document.createElement('label');
        const caption = document.createElement('span');
        label.className = dialog ? 'qi-time-control-radio' : 'qi-side-rule';
        const select = document.createElement('select');
        select.id = (dialog ? 'qiTc' : 'qi') + (black ? 'BlackRule' : 'WhiteRule');
        select.className = dialog ? 'qi-time-control-select' : 'board-size-select';
        for (const [id, rule] of RULES) select.add(new Option(rule.name, id));
        if (dialog) select.add(new Option('随机', 'random'));
        select.addEventListener('change', () => {
            if (ps.ws?.readyState !== 1 || select.disabled) {
                refresh();
                return;
            }
            ps.ws.send(JSON.stringify({ type: 'setPlayerRule', slot, rule: select.value }));
        });
        controls.push({ field, slot, caption, select, dialog, side: black ? '黑方' : '白方' });
        label.append(caption, select);
        return label;
    }

    function refresh() {
        const occupied = ps.slots?.player1 || ps.slots?.player2;
        for (const { field, slot, caption, select, dialog, side } of controls) {
            const mine = ps.mySlot === slot;
            caption.textContent = dialog && !ps.localPlay ? (mine ? '我方' : '对方') : side;
            select.value = dialog && randomRules[field] ? 'random' : pair[field];
            select.disabled = locked || ps.gameOver || (!dialog && ps.editModeEnabled) ||
                (!ps.localPlay && (waiting || ((occupied || ps.mySlot) && !mine)));
        }
        scheduleAutoMove();
    }
    const komi = document.getElementById('komiInfo');
    komi.after(...fields.map(field => createSelect(field, false)));
    document.getElementById('editModeCheckbox')?.addEventListener('change', () => queueMicrotask(refresh));
    refresh();

    return {
        title, friendlyOnly: true,
        mountTimeSettings(wrap) {
            const row = document.createElement('div');
            row.className = 'qi-time-control-row qi-rule-row';
            row.append(...fields.map(field => createSelect(field, true)));
            wrap.querySelector('#qiTcColorRow').after(row);
            refresh();
        },
        rules: topology => mixedRules(topology, pair),
        bindPage(runtime) { page = runtime; },
        drawCandidates,
        canPlay: (row, col) => ps.tryPlayMode || ps.editModeEnabled || !live.length
            || live.some(p => p.row === row && p.col === col),
        edgesEnabled: () => usesArrows(pair),
        beforeMessage(msg, state) {
            if (Array.isArray(state.candidates)) live = state.candidates;
            if (msg.action === 'undoAccept' || ['newGameStarted', 'roomReset', 'importSuccess', 'timeControlReset'].includes(msg.type))
                lastAutoKey = null;
            if (msg.type === 'timeControlReset') randomRules = {};
            if (state.randomRules) randomRules = state.randomRules;
            if (msg.type === 'timeControlWaitPeer') waiting = true;
            if (['timeControlNegotiation', 'timeControlReset', 'newGameStarted', 'roomReset', 'seatLeft'].includes(msg.type))
                waiting = false;
            if (msg.type === 'timeControlAgreed') locked = true;
            if (state.matchStarted !== undefined)
                locked = !!(state.matchStarted || state.gameOver || state.moveCoords?.length);
            if (!RULES.has(state.blackRule) || !RULES.has(state.whiteRule)) return;
            analysisCache = null;
            pair.blackRule = state.blackRule;
            pair.whiteRule = state.whiteRule;
            syncStoneShape();
            const enabled = usesArrows(pair);
            const tool = document.getElementById('editToolSelect');
            if (tool) {
                for (const option of tool.options)
                    if (!['empty','black','white'].includes(option.value)) option.hidden = !enabled;
                if (!enabled && tool.selectedOptions[0]?.hidden) {
                    tool.value = 'empty';
                    tool.dispatchEvent(new Event('change', { bubbles: true }));
                }
            }
        },
        refresh
    };
}

return { shell, mount(ctx) { base().mount({ ...ctx, createVariant }); } };
})();
