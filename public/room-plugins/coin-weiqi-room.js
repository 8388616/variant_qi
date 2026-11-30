(function () {
    'use strict';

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

    function mountCoinRoom(roomContext) {
        const { gameType, roomId } = roomContext;
        const roomPassword = roomContext.roomPassword || null;
        const standardWeiqiMatchTime = true;

        const BOARD_SIZE_PX = 600;
        let KOMI = 0;
        let boardLength = 18;
        let scale = BOARD_SIZE_PX / (boardLength + 1);
        let piecePx = scale;

        function ixToX(ix) { return fromCoord(ix, boardLength); }
        function iyToY(iy) { return fromCoord(iy, boardLength); }
        function toIx(x) { return toCoord(x, boardLength); }
        function toIy(y) { return toCoord(y, boardLength); }
        function pxToGame(px, py) { return [px / scale - PIECE_RADIUS, py / scale - PIECE_RADIUS]; }
        function gameToPx(x, y) { return [(x + PIECE_RADIUS) * scale, (y + PIECE_RADIUS) * scale]; }
        function deepCopyStones(source) { return source.map(stone => ({ ...stone })); }
        function stonesEqual(a, b) { return a.ix === b.ix && a.iy === b.iy && a.color === b.color; }

        let stones = [];
        let openingStones = [];
        let currentPlayer = 1;
        let mySlot = null;
        let slots = { player1: false, player2: false };
        let numberOfHands = 1;
        let gameOver = false;
        let winner = null;
        let recordResultText = null;     // 终局结果原文（棋谱记录；导入棋谱以记录为准）
        let moveCoords = [];
        let lastMoveMarkers = [];
        let showEstimateActive = false;
        let territoryCanvas;
        let scorePreview;
        let territoryKey = null;
        let vacancyView = null;
        let hoverGx = -1, hoverGy = -1;
        let isHoverValid = false;
        let showMoveNumbers = false;
        let showLiberty = false;
        let showGrid = true;
        let userBoardMarks = Object.create(null);
        let userStoneMarks = Object.create(null);   // 子层：棋子上的标记
        if (typeof QiWeiqiSquarePageRuntime !== 'undefined' && QiWeiqiSquarePageRuntime.bindActiveUserBoardMarks) QiWeiqiSquarePageRuntime.bindActiveUserBoardMarks(userBoardMarks, userStoneMarks);
        let replayMode = false;
        let replayStonesSeq = [];
        let replayMarkersSeq = [];
        let replayMoves = [];
        let replayStep = 0;
        let replayTotalSteps = 0;
        let tryPlayMode = false;
        let tryPlaySeq = [];
        let tryPlayMarkersSeq = [];
        let tryPlayStep = 0;
        let tryPlayTotalSteps = 0;
        let tryPlayPlayer = 1;
        let tryPlayBasePlayer = 1;
        let tryPlayHistoryBase = [];
        const tryPlayGraphs = new WeakMap();
        let _tryPlayBackup = null;
        let liveReplayStonesSeq = [];
        let liveReplayCache = null;
        let liveReplayMarkers = [];
        let liveViewStep = 0;
        let liveFollowLatest = true;
        let waitingScoreConfirm = false;
        let iRejected = false;
        let reconnectTimer = null;
        let matchTime = null;
        let matchStarted = false;
        let matchStartedOnce = false;
        let gameStarted = false;
        let editModeEnabled = false;
        let editTool = 'empty';
        let ws;

        // 本棋种专属选项原在 room.html，已移入棋种代码按需创建（显示序号 label 之后插入）
        (function ensureExtrasLabels() {
            const anchor = document.querySelector('.show-numbers-label');
            if (!anchor || !anchor.parentNode) return;
            const parent = anchor.parentNode;
            const mk = (labelId, html) => {
                if (document.getElementById(labelId)) return;
                const el = document.createElement('label');
                el.className = 'chk-inline';
                el.id = labelId;
                el.innerHTML = html;
                parent.insertBefore(el, anchor.nextSibling);
            };
            mk('showLibertyLabel', '<input type="checkbox" id="showLibertyCheck"> 显示空位');
            mk('showGridLabel', '<input type="checkbox" id="showGridCheck" checked> 参考刻度');
        })();

        const canvas = document.getElementById('goBoard');
        const ctx = canvas.getContext('2d');
        const turnDisplay = document.getElementById('turnDisplay');
        const colorStatus = document.getElementById('colorStatus');
        const scoreTitle = document.getElementById('scoreTitle');
        const scoreBoard = document.getElementById('scoreBoard');
        const leadInfo = document.getElementById('leadInfo');
        const boardSizeSelect = document.getElementById('boardSizeSelect');
        const showNumbersCheck = document.getElementById('showNumbersCheck');
        const showLibertyCheck = document.getElementById('showLibertyCheck');
        const showGridCheck = document.getElementById('showGridCheck');
        const boardMarkSelect = document.getElementById('boardMarkSelect');
        const editModeCheckbox = document.getElementById('editModeCheckbox');
        const editToolSelect = document.getElementById('editToolSelect');
        const clearBoardBtn = document.getElementById('clearBoardBtn');

        const BOARD_MARK_CHAR_LIST = (() => {
            const a = ['?', '!'];
            for (let i = 0; i < 26; i++) a.push(String.fromCharCode(65 + i));
            a.push('△', '▽', '♡', '○', '◇', '□', '☆', '×', '🚩');
            return a;
        })();
        QiSquareWeiqiCanvas.initBoardMarkSelectDom(boardMarkSelect, BOARD_MARK_CHAR_LIST);
        QiSquareWeiqiCanvas.initBoardMarkFoldDom(
            document.getElementById('boardMarkPanel'),
            document.getElementById('boardMarkFoldBtn'),
            document.getElementById('boardMarkExpandBtn')
        );

        function formatScore(n) {
            return String(Number(n.toFixed(2)));
        }

        function updateGeometry() {
            scale = BOARD_SIZE_PX / (boardLength + 1);
            piecePx = scale;
        }

        function displayedStones() {
            return replayMode && !tryPlayMode ? replayStonesSeq[replayStep] || [] : stones;
        }

        // 指向相交的区域时，选最近的合法相切点，包括同时贴住两子的交点。
        function snapCoin(gx, gy, view = displayedStones()) {
            const clamp = value => Math.max(0, Math.min(boardLength, value));
            const x = clamp(gx);
            const y = clamp(gy);
            const points = coinPoints(view, boardLength);
            const round = (px, py) => [ixToX(toIx(clamp(px))), iyToY(toIy(clamp(py)))];
            const target = round(x, y);
            if (fitsCoin(...target, points, boardLength)) return target;
            const near = points.filter(point => Math.hypot(x - point.x, y - point.y) < 2);
            let best = null;
            let bestDistance = 1 + EPS;
            function consider(px, py) {
                if (px < -EPS || py < -EPS || px > boardLength + EPS || py > boardLength + EPS) return;
                const candidate = round(px, py);
                const distance = Math.hypot(candidate[0] - x, candidate[1] - y);
                if (distance >= bestDistance || !fitsCoin(...candidate, points, boardLength)) return;
                best = candidate;
                bestDistance = distance;
            }
            for (let i = 0; i < near.length; i++) {
                const p = near[i];
                const d = Math.hypot(x - p.x, y - p.y);
                if (d > EPS) consider(p.x + (x - p.x) / d, p.y + (y - p.y) / d);
                for (const edge of [0, boardLength]) {
                    const dy = Math.sqrt(1 - (edge - p.x) ** 2);
                    const dx = Math.sqrt(1 - (edge - p.y) ** 2);
                    if (Number.isFinite(dy)) {
                        consider(edge, p.y + dy);
                        consider(edge, p.y - dy);
                    }
                    if (Number.isFinite(dx)) {
                        consider(p.x + dx, edge);
                        consider(p.x - dx, edge);
                    }
                }
                for (let j = 0; j < i; j++) {
                    const q = near[j];
                    const dx = q.x - p.x;
                    const dy = q.y - p.y;
                    const distance = Math.hypot(dx, dy);
                    if (distance > 2 || distance < EPS) continue;
                    const offset = Math.sqrt(1 - distance ** 2 / 4) / distance;
                    const mx = (p.x + q.x) / 2;
                    const my = (p.y + q.y) / 2;
                    consider(mx - dy * offset, my + dx * offset);
                    consider(mx + dy * offset, my - dx * offset);
                }
            }
            return best;
        }

        function getScorePreview() {
            const view = displayedStones();
            if (!scorePreview || scorePreview.view !== view || scorePreview.length !== boardLength || scorePreview.komi !== KOMI) {
                scorePreview = { view, length: boardLength, komi: KOMI, ...scoreCoins(view, boardLength, KOMI) };
            }
            return scorePreview;
        }

        function renderTerritoryCanvas(score) {
            const off = document.createElement('canvas');
            off.width = BOARD_SIZE_PX;
            off.height = BOARD_SIZE_PX;
            const painter = off.getContext('2d');
            for (const { color, polygon } of score.cells) {
                if (!polygon.length) continue;
                painter.beginPath();
                painter.moveTo(...gameToPx(...polygon[0]));
                for (const point of polygon.slice(1)) painter.lineTo(...gameToPx(...point));
                painter.closePath();
                painter.fillStyle = color === 1 ? 'rgba(25,18,10,.38)' : 'rgba(255,248,220,.59)';
                painter.fill();
            }
            return off;
        }

        function drawVacancies(view) {
            if (!vacancyView || vacancyView.view !== view || vacancyView.length !== boardLength) {
                const points = coinPoints(view, boardLength);
                vacancyView = { view, length: boardLength,
                    stones: points.map(point => ({ point, arcs: coinVacancies(point, points, boardLength) })) };
            }
            ctx.save();
            ctx.strokeStyle = '#34734f';
            ctx.lineWidth = 2.5;
            ctx.lineCap = 'round';
            for (const { point, arcs } of vacancyView.stones) {
                const [x, y] = gameToPx(point.x, point.y);
                const radius = scale * 0.61;
                for (const [start, end] of arcs) {
                    ctx.beginPath();
                    ctx.arc(x, y, radius, start, Math.max(end, start + 0.015));
                    ctx.stroke();
                }
            }
            ctx.restore();
        }

        function drawBoard() {
            const viewStones = displayedStones();
            ctx.clearRect(0, 0, BOARD_SIZE_PX, BOARD_SIZE_PX);
            if (showGrid) {
                ctx.fillStyle = '#b08e60';
                for (let i = 0; i <= boardLength; i++) {
                    for (let j = 0; j <= boardLength; j++) {
                        const [px, py] = gameToPx(i, j);
                        ctx.beginPath();
                        ctx.arc(px, py, 1, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
            }
            if (showEstimateActive) {
                const score = getScorePreview();
                if (territoryKey !== score) {
                    territoryCanvas = renderTerritoryCanvas(score);
                    territoryKey = score;
                }
                ctx.drawImage(territoryCanvas, 0, 0);
            }
            const radius = scale * PIECE_RADIUS;
            const markers = replayMode && !tryPlayMode ? replayMarkersSeq[replayStep] : lastMoveMarkers;
            // 共用标记绘制以左下角为原点，行列可使用连续坐标。
            const boardMarkers = (markers || []).map(({ ix, iy, color }) => ({
                row: boardLength - iyToY(iy), col: ixToX(ix), color
            }));
            const draw = QiSquareWeiqiCanvas.draw;
            const markerUnderStone = showMoveNumbers || showEstimateActive;
            if (markerUnderStone) {
                draw.lastMoveMarkersLower(ctx, boardMarkers, radius, scale, radius, boardLength + 1);
            }
            for (const stone of viewStones) {
                const [x, y] = gameToPx(ixToX(stone.ix), iyToY(stone.iy));
                const shade = ctx.createRadialGradient(x - radius * .26, y - radius * .32, radius * .15, x, y, radius);
                const colors = stone.color === 1 ? ['#575757', '#242424', '#101010'] : ['#fff', '#f0efeb', '#bfbcb4'];
                shade.addColorStop(0, colors[0]);
                shade.addColorStop(.6, colors[1]);
                shade.addColorStop(1, colors[2]);
                ctx.save();
                ctx.shadowBlur = 2;
                ctx.shadowColor = 'rgba(0,0,0,.42)';
                ctx.shadowOffsetY = 1;
                ctx.beginPath();
                ctx.arc(x, y, radius, 0, TAU);
                ctx.fillStyle = shade;
                ctx.fill();
                ctx.restore();
            }
            if (!markerUnderStone) {
                draw.lastMoveMarkersUpper(ctx, boardMarkers, radius, scale, radius * 0.8, boardLength + 1);
            }
            if (showLiberty) drawVacancies(viewStones);
            if (showMoveNumbers) {
                const numMap = new Map();
                let n = 0;
                const end = replayMode && !tryPlayMode ? replayStep : liveViewStep;
                const moves = replayMode && !tryPlayMode ? replayMoves : moveCoords;
                for (const m of moves.slice(0, end)) {
                    if (m.type !== 'move') continue;
                    n++;
                    numMap.set(`${m.ix},${m.iy}`, n);
                }
                ctx.font = `bold ${Math.max(9, Math.floor(radius * 0.7))}px sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                for (const s of viewStones) {
                    const num = numMap.get(`${s.ix},${s.iy}`);
                    if (!num) continue;
                    const [px, py] = gameToPx(ixToX(s.ix), iyToY(s.iy));
                    ctx.fillStyle = s.color === 1 ? '#fff' : '#111';
                    ctx.fillText(String(num), px, py);
                }
            }
            if ((tryPlayMode || (!replayMode && !editModeEnabled && isMyTurn())) && isHoverValid && hoverGx >= 0) {
                const [px, py] = gameToPx(hoverGx, hoverGy);
                ctx.globalAlpha = 0.45;
                ctx.fillStyle = (tryPlayMode ? tryPlayPlayer : currentPlayer) === 1 ? '#1a1a1a' : '#f4f1ea';
                ctx.beginPath();
                ctx.arc(px, py, radius, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 1;
            }
            if (editModeEnabled && isHoverValid && hoverGx >= 0 && (editTool === 'black' || editTool === 'white')) {
                const [px, py] = gameToPx(ixToX(toIx(hoverGx)), iyToY(toIy(hoverGy)));
                ctx.globalAlpha = 0.45;
                ctx.fillStyle = editTool === 'black' ? '#1a1a1a' : '#f4f1ea';
                ctx.beginPath();
                ctx.arc(px, py, radius, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 1;
            }
            for (const key of Object.keys(userBoardMarks)) {
                if (showEstimateActive) continue;
                const [ixs, iys] = key.split(',').map(Number);
                if (stoneAtPoint(ixs, iys)) continue;   // 被棋子盖住：保留不画
                const [px, py] = gameToPx(ixToX(ixs), iyToY(iys));
                const ch = userBoardMarks[key];
                ctx.font = `bold ${Math.max(10, radius)}px sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = '#3a281c';
                ctx.fillText(ch, px, py);
            }
            for (const key of Object.keys(userStoneMarks)) {
                const [ixs, iys] = key.split(',').map(Number);
                const st = stoneAtPoint(ixs, iys);
                if (!st) { delete userStoneMarks[key]; continue; }   // 子没了（被提/悔棋）：标记随之消失
                if (showEstimateActive || replayMode || tryPlayMode) continue;
                const [px, py] = gameToPx(ixToX(ixs), iyToY(iys));
                QiSquareWeiqiCanvas.draw.boardMarkGlyph(ctx, px, py, radius * 2.2, userStoneMarks[key], st.color === 2 ? 'dark' : 'light');
            }
        }

        function isMyTurn() {
            if (!matchStarted || !mySlot || gameOver || liveViewStep < liveReplayStonesSeq.length - 1) return false;
            return (mySlot === 'player1' && currentPlayer === 1) || (mySlot === 'player2' && currentPlayer === 2);
        }

        function updateEstimate() {
            if (!showEstimateActive) {
                // 终局结果优先留在比分区（导入棋谱以记录为准）；没结束才清空
                scoreTitle.innerText = gameOver
                    ? QiWeiqiSquarePageRuntime.gameResultTitleText({ recordResultText, winner })
                    : '　';
                scoreBoard.innerText = '　';
                leadInfo.innerText = '　';
                return;
            }
            const { black, white, lead } = getScorePreview();
            scoreTitle.innerText = '🏆 形势';
            scoreBoard.innerText = `黑: ${formatScore(black)}　|　白: ${formatScore(white)}${KOMI ? ` (${KOMI > 0 ? "+" : ""}${KOMI})` : ""}`;
            leadInfo.innerText = lead > 0 ? `黑+${formatScore(lead)}` : lead < 0 ? `白+${formatScore(-lead)}` : '和棋';
        }

        function updateTurn() {
            if (matchStarted) matchStartedOnce = true;
            if (!replayMode && !tryPlayMode && liveViewStep < liveReplayStonesSeq.length - 1) {
                const previous = moveCoords[liveViewStep - 1];
                turnDisplay.innerText = previous
                    ? `${previous.player === 'player1' ? '⚫' : '⚪'} 第${liveViewStep}手` : '初始局面';
            } else if (gameOver) {
                // 终局结果（导入棋谱以记录为准）：与其它围棋路数的比分框显示一致
                turnDisplay.innerText = '对局结束';
                scoreTitle.innerText = QiWeiqiSquarePageRuntime.gameResultTitleText({ recordResultText, winner });
            }
            else if (!matchStarted) turnDisplay.innerText = QiWeiqiSquarePageRuntime.waitingSeatTurnText(slots, mySlot);
            else if (numberOfHands <= 1) turnDisplay.innerText = '初始局面';
            else {
                const lastPlayer = currentPlayer === 1 ? 2 : 1;
                turnDisplay.innerText = `${lastPlayer === 1 ? '⚫' : '⚪'} 第${numberOfHands - 1}手`;
            }
            window.QiRoomGameSwitcher?.syncSettingsSelect(boardSizeSelect);
            updateEditModeUI();
            updateReplayUI();
            drawBoard();
            updateEstimate();
        }

        /** 对局按钮（虚着/悔棋/认输/申请终局）与「试下」按钮的显隐：统一走公共函数（含试下中的文字/显隐） */
        function updateReplayUI() {
            QiWeiqiSquarePageRuntime.syncGameActionButtons({
                mySlot: gameOver ? null : mySlot, matchStarted, matchTime, replayMode, tryPlayMode
            });
        }

        function updateEditModeUI() {
            const canEdit = !gameOver && !gameStarted && !(typeof matchStarted !== "undefined" && matchStarted)
                && !(matchTime && matchTime.settings);
            const editControls = document.getElementById('editControls');
            if (editControls && editControls.dataset.qiEditFeature === '1') {
                editControls.hidden = !canEdit;
            }
            if (editModeCheckbox) editModeCheckbox.disabled = !canEdit;
            if (!canEdit && editModeEnabled) {
                editModeEnabled = false;
                if (editModeCheckbox) editModeCheckbox.checked = false;
                if (editToolSelect) editToolSelect.classList.add('hidden');
                if (clearBoardBtn) clearBoardBtn.classList.add('hidden');
            }
        }

        function sendEditBoard(newStones) {
            if (!ws || ws.readyState !== WebSocket.OPEN) return;
            if (gameOver || gameStarted || matchStarted || (matchTime && matchTime.settings)) return;
            ws.send(JSON.stringify({ type: 'editBoard', stones: newStones }));
        }

        function applyEditChange(newStones) {
            stones = deepCopyStones(newStones);
            openingStones = deepCopyStones(newStones);
            liveReplayStonesSeq = [deepCopyStones(stones)];
            liveReplayMarkers = [[]];
            liveViewStep = 0;
            territoryKey = null;
            drawBoard();
            sendEditBoard(stones);
        }

        function appendReplay(coords, positions, markers) {
            for (let i = positions.length - 1; i < coords.length; i++) {
                const move = coords[i];
                const current = positions[positions.length - 1];
                const color = move.player === 'player1' ? 1 : 2;
                const next = move.type === 'move' ? placeCoin(current, boardLength, color, move.ix, move.iy) : null;
                positions.push(next?.stones || current);
                markers.push(move.type === 'move' ? [{ ix: move.ix, iy: move.iy, color }] : []);
            }
        }

        function syncLiveReplayFromState() {
            const base = JSON.stringify([boardLength, openingStones]);
            const keys = moveCoords.map(move => JSON.stringify(move));
            if (liveReplayCache?.base !== base || liveReplayCache.seq !== liveReplayStonesSeq
                || !liveReplayCache.keys.every((key, i) => key === keys[i])) {
                liveReplayStonesSeq = [openingStones];
                liveReplayMarkers = [[]];
            }
            appendReplay(moveCoords, liveReplayStonesSeq, liveReplayMarkers);
            liveReplayCache = { base, keys, seq: liveReplayStonesSeq };
        }

        function setLiveViewStep(step) {
            if (tryPlayMode) return setTryPlayStep(step);
            const total = Math.max(0, liveReplayStonesSeq.length - 1);
            liveViewStep = Math.max(0, Math.min(step, total));
            liveFollowLatest = liveViewStep === total;
            stones = liveReplayStonesSeq[liveViewStep] || [];
            lastMoveMarkers = liveReplayMarkers[liveViewStep] || [];
            isHoverValid = false;
            updateTimeline(liveViewStep, total);
            updateTurn();
        }

        function setReplayStep(step) {
            replayStep = Math.max(0, Math.min(step, replayTotalSteps));
            isHoverValid = false;
            updateTimeline(replayStep, replayTotalSteps);
            drawBoard();
            updateEstimate();
        }

        function updateTimeline(step, total) {
            const slider = document.getElementById('replaySlider');
            slider.max = total;
            slider.value = step;
            document.getElementById('replayStepDisplay').textContent = `${step} / ${total}`;
        }

        function exitReplayMode() {
            replayMode = false;
            replayStonesSeq = [];
            replayMarkersSeq = [];
            replayMoves = [];
            replayStep = 0;
            replayTotalSteps = 0;
            const slider = document.getElementById('replaySlider');
            if (slider) { slider.max = 0; slider.value = 0; }
            syncStateFromServer();
        }

        function syncStateFromServer() {
            setLiveViewStep(liveFollowLatest ? liveReplayStonesSeq.length - 1 : liveViewStep);
        }

        function enterTryPlay() {
            if (tryPlayMode) return;
            _tryPlayBackup = {
                stones: deepCopyStones(stones),
                lastMoveMarkers: lastMoveMarkers.map(m => ({ ...m })),
                currentPlayer
            };
            const sequence = replayMode ? replayStonesSeq : liveReplayStonesSeq;
            const moves = replayMode ? replayMoves : moveCoords;
            const step = replayMode ? replayStep : liveViewStep;
            const previous = moves[step - 1];
            tryPlayBasePlayer = previous ? (previous.player === 'player1' ? 2 : 1)
                : (moves[0]?.player === 'player2' ? 2 : (moves.length ? 1 : currentPlayer));
            tryPlayHistoryBase = sequence.slice(0, step);
            if (replayMode) stones = sequence[step] || [];
            tryPlayMode = true;
            tryPlaySeq = [stones];
            tryPlayMarkersSeq = [[]];
            tryPlayStep = 0;
            tryPlayTotalSteps = 0;
            tryPlayPlayer = tryPlayBasePlayer;
            stones = deepCopyStones(tryPlaySeq[0]);
            lastMoveMarkers = [];
            const tryPlayBtn = document.getElementById('tryPlayBtn');
            if (tryPlayBtn) tryPlayBtn.innerText = '试下结束';
            isHoverValid = false;
            updateTryPlayDisplay();
            drawBoard();
        }

        function tryPlayMove(gx, gy) {
            if (!tryPlayMode) return false;
            const history = new Map();
            for (const position of new Set(tryPlayHistoryBase.concat(tryPlaySeq.slice(0, tryPlayStep + 1)))) {
                let graph = tryPlayGraphs.get(position);
                if (!graph) {
                    graph = coinContactGraph(coinPoints(position, boardLength));
                    tryPlayGraphs.set(position, graph);
                }
                rememberCoinGraph(history, graph);
            }
            const mvPlayer = tryPlayPlayer;
            const result = placeCoin(stones, boardLength, mvPlayer, toIx(gx), toIy(gy), history);
            if (result.why) return false;
            const newStones = result.stones;
            if (tryPlayStep < tryPlayTotalSteps) {
                tryPlaySeq.length = tryPlayStep + 1;
                tryPlayMarkersSeq.length = tryPlayStep + 1;
            }
            tryPlaySeq.push(newStones);
            tryPlayMarkersSeq.push([{ ix: toIx(gx), iy: toIy(gy), color: mvPlayer }]);
            tryPlayTotalSteps = tryPlaySeq.length - 1;
            tryPlayStep = tryPlayTotalSteps;
            tryPlayPlayer = 3 - mvPlayer;
            stones = deepCopyStones(newStones);
            lastMoveMarkers = [{ ix: toIx(gx), iy: toIy(gy), color: mvPlayer }];
            updateTryPlayDisplay();
            drawBoard();
            if (showEstimateActive) updateEstimate();
            return true;
        }

        /** 试下：虚着一手（棋盘不变、本步无落子标记），供公共的「虚着」按钮调用 */
        function tryPlayPass() {
            if (!tryPlayMode) return false;
            if (tryPlayStep < tryPlayTotalSteps) {
                tryPlaySeq.length = tryPlayStep + 1;
                tryPlayMarkersSeq.length = tryPlayStep + 1;
            }
            tryPlaySeq.push(stones);
            tryPlayMarkersSeq.push([]);
            tryPlayTotalSteps = tryPlaySeq.length - 1;
            tryPlayStep = tryPlayTotalSteps;
            tryPlayPlayer = 3 - tryPlayPlayer;

            // 本步无落子：与 setTryPlayStep 落到该步时的效果一致
            lastMoveMarkers = [];

            updateTryPlayDisplay();
            drawBoard();
            return true;
        }

        function setTryPlayStep(step) {
            if (!tryPlayMode) return;
            if (step < 0) step = 0;
            if (step > tryPlayTotalSteps) step = tryPlayTotalSteps;
            tryPlayStep = step;
            stones = deepCopyStones(tryPlaySeq[step] || []);
            lastMoveMarkers = (tryPlayMarkersSeq[step] || []).map(m => ({ ...m }));
            tryPlayPlayer = (tryPlayBasePlayer === 1 || tryPlayBasePlayer === 2)
                ? (step % 2 === 0 ? tryPlayBasePlayer : 3 - tryPlayBasePlayer)
                : (step % 2 === 0 ? 1 : 2);
            const slider = document.getElementById('replaySlider');
            if (slider) slider.value = step;
            updateTryPlayDisplay();
            drawBoard();
            if (showEstimateActive) updateEstimate();
        }

        function exitTryPlay() {
            if (!tryPlayMode) return;
            tryPlayMode = false;
            if (_tryPlayBackup) {
                stones = _tryPlayBackup.stones;
                lastMoveMarkers = _tryPlayBackup.lastMoveMarkers;
                currentPlayer = _tryPlayBackup.currentPlayer;
                _tryPlayBackup = null;
            }
            tryPlaySeq = [];
            tryPlayHistoryBase = [];
            tryPlayMarkersSeq = [];
            tryPlayStep = 0;
            tryPlayTotalSteps = 0;
            const tryPlayBtn = document.getElementById('tryPlayBtn');
            if (tryPlayBtn) tryPlayBtn.innerText = '试下';
            if (replayMode) setReplayStep(replayStep);
            else syncStateFromServer();
        }

        function updateTryPlayDisplay() {
            const stepDisplay = document.getElementById('replayStepDisplay');
            if (tryPlayMode && stepDisplay) {
                stepDisplay.innerText = `试下 ${tryPlayStep} / ${tryPlayTotalSteps}`;
            }
            const slider = document.getElementById('replaySlider');
            if (slider && tryPlayMode) {
                slider.max = tryPlayTotalSteps;
                slider.value = tryPlayStep;
            }
        }

        function syncState(state) {
            if (state.boardLength != null) {
                boardLength = state.boardLength;
                boardSizeSelect.value = String(boardLength + 1);
                updateGeometry();
            }
            if (Number.isFinite(state.komi)) {
                KOMI = state.komi;
                const label = document.getElementById('komiInfo');
                if (label) label.textContent = KOMI === 0 ? '不贴目'
                    : (KOMI > 0 ? '黑贴白' : '白贴黑') + formatScore(Math.abs(KOMI)) + '点';
            }
            slots = state.slots || slots;
            if (tryPlayMode) return;
            const wasLatest = liveViewStep >= liveReplayStonesSeq.length - 1;
            openingStones = state.openingStones || [];
            currentPlayer = state.currentPlayer || 1;
            numberOfHands = state.numberOfHands || 1;
            gameOver = !!state.gameOver;
            winner = state.winner || null;
            recordResultText = state.recordResultText || null;
            moveCoords = state.moveCoords || [];
            lastMoveMarkers = state.lastMoveMarkers || [];
            gameStarted = numberOfHands > 1;
            const importing = state.type === 'importSuccess' && state.replayData?.moves?.length;
            syncLiveReplayFromState();
            liveFollowLatest = wasLatest || !moveCoords.length;
            liveViewStep = Math.min(liveViewStep, moveCoords.length);
            isHoverValid = false;
            if (!replayMode && !importing) syncStateFromServer();
            updateEditModeUI();
        }

        function enterReplayMode(data) {
            replayMoves = data.moves || [];
            const base = JSON.stringify([boardLength, data.openingStones || openingStones]);
            if (liveReplayCache?.base === base && replayMoves.length === liveReplayCache.keys.length
                && replayMoves.every((move, i) => JSON.stringify(move) === liveReplayCache.keys[i])) {
                replayStonesSeq = liveReplayStonesSeq;
                replayMarkersSeq = liveReplayMarkers;
            } else {
                replayStonesSeq = [data.openingStones || openingStones];
                replayMarkersSeq = [[]];
                appendReplay(replayMoves, replayStonesSeq, replayMarkersSeq);
            }
            replayTotalSteps = replayMoves.length;
            replayMode = true;
            setReplayStep(replayTotalSteps);
            updateReplayUI();
        }

        function clearEstimate() {
            showEstimateActive = false;
            territoryCanvas = null;
            territoryKey = null;
            scoreTitle.innerText = '　';
            scoreBoard.innerText = '　';
            leadInfo.innerText = '　';
            drawBoard();
        }
        function showEstimate() {
            showEstimateActive = true;
            territoryKey = null;
            drawBoard();
            updateEstimate();
        }
        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
            roomId, gameType,
            pageState: {
                get matchTime() { return matchTime; }, set matchTime(v) { matchTime = v; },
                get matchStarted() { return matchStarted; }, set matchStarted(v) { matchStarted = !!v; },
                get matchStartedOnce() { return matchStartedOnce; }, set matchStartedOnce(v) { matchStartedOnce = !!v; },
                get numberOfHands() { return numberOfHands; }, set numberOfHands(v) { numberOfHands = v; },
                get currentPlayer() { return currentPlayer; }, set currentPlayer(v) { currentPlayer = v; },
                get isMyTurn() { return isMyTurn(); },
                get mySlot() { return mySlot; }, set mySlot(v) { mySlot = v; },
                get gameOver() { return gameOver; }, set gameOver(v) { gameOver = !!v; },
                get winner() { return winner; }, set winner(v) { winner = v; },
                get lastMoveMarkers() { return lastMoveMarkers; }, set lastMoveMarkers(v) { lastMoveMarkers = v || []; },
                get showEstimateActive() { return showEstimateActive; }, set showEstimateActive(v) { showEstimateActive = !!v; },
                get waitingScoreConfirm() { return waitingScoreConfirm; }, set waitingScoreConfirm(v) { waitingScoreConfirm = !!v; },
                get iRejected() { return iRejected; }, set iRejected(v) { iRejected = !!v; },
                get slots() { return slots; }, set slots(v) { slots = v || { player1: false, player2: false }; },
                get ws() { return ws; }, set ws(v) { ws = v; },
                get replayMode() { return replayMode; }, set replayMode(v) { replayMode = !!v; },
                get replayStep() { return replayStep; },
                get liveViewStep() { return tryPlayMode ? tryPlayStep : liveViewStep; },
                get tryPlayMode() { return tryPlayMode; }, set tryPlayMode(v) { tryPlayMode = !!v; },
                get tryPlayStep() { return tryPlayStep; }, set tryPlayStep(v) { tryPlayStep = v; },
                get tryPlayTotalSteps() { return tryPlayTotalSteps; }, set tryPlayTotalSteps(v) { tryPlayTotalSteps = v; }
            },
            drawBoard, exitTryPlay, enterTryPlay, tryPlayPass, setTryPlayStep, updateTryPlayDisplay,
            setReplayStep, setLiveViewStep,
            getWs: () => ws,
            getBoardSize: () => boardLength + 1,
            recordPointToCanvas: (ix, iy) => {
                const [x, y] = gameToPx(ixToX(ix), iyToY(iy));
                return { x, y, cell: piecePx, size: BOARD_SIZE_PX };
            },
            recordPointFromClient: (clientX, clientY) => {
                const p = canvasCoordsFromClient(clientX, clientY);
                const point = snapCoin(...pxToGame(p.x, p.y));
                return point ? { ix: toIx(point[0]), iy: toIy(point[1]) } : null;
            },
            getTotalPoints: () => (boardLength + 1) ** 2,
            setBoardSize: (size) => { boardLength = size - 1; boardSizeSelect.value = String(size); updateGeometry(); },
            getKomi: () => KOMI, setKomi: (value) => { KOMI = value; },
            getBoard: displayedStones, setBoard: (value) => { stones = value; },
            getSlots: () => slots, setSlots: (s) => { slots = s; },
            getMySlot: () => mySlot, setMySlot: (s) => { mySlot = s; },
            getGameOver: () => gameOver, setGameOver: (v) => { gameOver = !!v; },
            getWinner: () => winner, setWinner: (w) => { winner = w; },
            getReplayMode: () => replayMode,
            getShowEstimateActive: () => showEstimateActive, setShowEstimateActive: (v) => { showEstimateActive = !!v; },
            getWaitingScoreConfirm: () => waitingScoreConfirm, setWaitingScoreConfirm: (v) => { waitingScoreConfirm = !!v; },
            getIRejected: () => iRejected, setIRejected: (v) => { iRejected = !!v; },
            colorStatus, scoreTitle, turnDisplay, syncState, updateBoardGeometry: updateGeometry, initBoardArray: () => [],
            exitReplayMode, clearEstimate, hideScoreConfirm: () => {}, showEstimate,
            downloadRecord: data => QiSquareWeiqiCanvas.downloadWeiqiJsonRecord(data, '硬币围棋'),
            clearMobileMovePreview: () => { isHoverValid = false; },
            enterReplayMode, updateTurn, updateReplayUI, showScoreConfirm: () => {},
            onBoardSizeChanged(msg) {
                if (tryPlayMode) exitTryPlay();
                if (replayMode) exitReplayMode();
                matchTime = msg.matchTime;
                matchStarted = !!msg.matchStarted;
                syncState(msg);
            },
            isMouseDevice: window.matchMedia('(hover: hover) and (pointer: fine)').matches,
            standardWeiqiMatchTime,
            boardSeatOverlay: true,
            onNewGameStarted() {
                editModeEnabled = false;
                gameStarted = false;
                if (editModeCheckbox) {
                    editModeCheckbox.checked = false;
                    editModeCheckbox.disabled = false;
                }
                if (editToolSelect) editToolSelect.classList.add('hidden');
                if (clearBoardBtn) clearBoardBtn.classList.add('hidden');
                updateEditModeUI();
            },
            updateEditModeUI
        });
        function connectWebSocket() {
            if (reconnectTimer) clearTimeout(reconnectTimer);
            const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
            ws = new WebSocket(`${protocol}//${location.host}/qi/ws?game=${gameType}&room=${roomId}`);
            ws.onopen = () => ws.send(JSON.stringify({ type: 'join', password: roomPassword, requestedSlot: null }));
            ws.onmessage = event => _weiqiBindings.handleMessage(JSON.parse(event.data));
            ws.onclose = (ev) => {
                if (ev.code === 1008 && String(ev.reason || '').includes('房间')) {
                    qiAlert('房间不存在');
                    window.location.href = '/qi';
                    return;
                }
                colorStatus.innerText = '连接断开，重连中...';
                reconnectTimer = setTimeout(connectWebSocket, 2000);
            };
        }

        function canvasCoordsFromClient(cx, cy) {
            const rect = canvas.getBoundingClientRect();
            const s = BOARD_SIZE_PX / rect.width;
            return { x: (cx - rect.left) * s, y: (cy - rect.top) * s };
        }

        function findNearestStone(gx, gy, maxDist) {
            let best = null, bestD = maxDist;
            for (const s of stones) {
                const d = Math.hypot(gx - ixToX(s.ix), gy - iyToY(s.iy));
                if (d < bestD) { bestD = d; best = s; }
            }
            return best;
        }

        function commitMoveFromCanvas(px, py) {
            if (!tryPlayMode && (replayMode || !isMyTurn() || !ws || ws.readyState !== WebSocket.OPEN)) return;
            const point = snapCoin(...pxToGame(px, py));
            if (!point) return;
            const [gx, gy] = point;
            if (tryPlayMode) tryPlayMove(gx, gy);
            else ws.send(JSON.stringify({ type: 'move', ix: toIx(gx), iy: toIy(gy) }));
        }

        function stoneAtPoint(ix, iy) {
            for (const s of stones) {
                if (s.ix === ix && s.iy === iy) return s;
            }
            return null;
        }

        function applyUserBoardMarkAt(ix, iy) {
            const layer = stoneAtPoint(ix, iy) ? 'stone' : 'point';
            const key = `${ix},${iy}`;
            const v = boardMarkSelect ? boardMarkSelect.value : '?';
            const clear = !v;
            if (QiSquareWeiqiCanvas.toggleUserBoardMark(userBoardMarks, userStoneMarks, key, layer, clear ? '' : v, clear, false))
                drawBoard();
        }

        if (editModeCheckbox) {
            editModeCheckbox.addEventListener('change', () => {
                editModeEnabled = editModeCheckbox.checked;
                if (editToolSelect) editToolSelect.classList.toggle('hidden', !editModeEnabled);
                if (clearBoardBtn) clearBoardBtn.classList.toggle('hidden', !editModeEnabled);
            });
        }
        if (editToolSelect) editToolSelect.addEventListener('change', () => { editTool = editToolSelect.value; });
        if (clearBoardBtn) clearBoardBtn.addEventListener('click', () => applyEditChange([]));

        if (boardSizeSelect) {
            boardSizeSelect.addEventListener('change', () => {
                const size = Number(boardSizeSelect.value);
                if (!ws || ws.readyState !== WebSocket.OPEN) return;
                ws.send(JSON.stringify({ type: 'setBoardSize', size }));
            });
        }
        if (showNumbersCheck) showNumbersCheck.addEventListener('change', () => { showMoveNumbers = showNumbersCheck.checked; drawBoard(); });
        if (showLibertyCheck) showLibertyCheck.addEventListener('change', () => { showLiberty = showLibertyCheck.checked; drawBoard(); });
        if (showGridCheck) showGridCheck.addEventListener('change', () => { showGrid = showGridCheck.checked; drawBoard(); });

        canvas.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            const { x, y } = canvasCoordsFromClient(e.clientX, e.clientY);
            const [gx, gy] = pxToGame(x, y);
            if (editModeEnabled) {
                const near = findNearestStone(gx, gy, 0.6);
                if (near) applyEditChange(stones.filter(s => !stonesEqual(s, near)));
                return;
            }
            const nearest = findNearestStone(gx, gy, PIECE_RADIUS);
            const ix = toIx(gx), iy = toIy(gy);
            if (nearest) applyUserBoardMarkAt(nearest.ix, nearest.iy);
            else if (validCoord(ix) && validCoord(iy)) applyUserBoardMarkAt(ix, iy);
        });

        function editPlacement(gx, gy) {
            const near = findNearestStone(gx, gy, PIECE_RADIUS);
            const position = near ? stones.filter(stone => !stonesEqual(stone, near)) : stones;
            const point = near ? [ixToX(near.ix), iyToY(near.iy)] : snapCoin(gx, gy, position);
            return { position, point, near };
        }

        canvas.addEventListener('mousemove', (event) => {
            const { x, y } = canvasCoordsFromClient(event.clientX, event.clientY);
            const [gx, gy] = pxToGame(x, y);
            const point = editModeEnabled ? (editTool === 'empty' ? null : editPlacement(gx, gy).point)
                : ((tryPlayMode || (!replayMode && isMyTurn())) ? snapCoin(gx, gy) : null);
            const valid = !!point;
            if (valid === isHoverValid && (!valid || (point[0] === hoverGx && point[1] === hoverGy))) return;
            isHoverValid = valid;
            if (point) [hoverGx, hoverGy] = point;
            drawBoard();
        });
        canvas.addEventListener('mouseleave', () => {
            if (!isHoverValid) return;
            isHoverValid = false;
            drawBoard();
        });

        canvas.addEventListener('click', (event) => {
            if (waitingScoreConfirm) return;
            const { x, y } = canvasCoordsFromClient(event.clientX, event.clientY);
            if (!editModeEnabled) {
                commitMoveFromCanvas(x, y);
                return;
            }
            const [gx, gy] = pxToGame(x, y);
            const { position, point, near } = editPlacement(gx, gy);
            if (editTool === 'empty') {
                if (near) applyEditChange(position);
            } else if (point) {
                const [cx, cy] = point;
                applyEditChange([...position, { ix: toIx(cx), iy: toIy(cy), color: editTool === 'black' ? 1 : 2 }]);
            }
        });

        document.getElementById('helpBtn').onclick = () => { document.getElementById('rulesModal').style.display = 'flex'; };
        document.getElementById('closeRulesBtn').onclick = () => { document.getElementById('rulesModal').style.display = 'none'; };
        document.getElementById('backToLobbyBtn').onclick = () => { window.location.href = '/qi'; };

        connectWebSocket();
        updateTurn();
    }

    window.RoomPlugins = window.RoomPlugins || {};
    window.RoomPlugins["coin-weiqi"] = {
        shell: {
            "title": "硬币围棋",
            "rulesHtml": "黑先，双方轮流在棋盘任意位置落子或虚着。棋子可以相切，不能重叠。<br /><br /><strong>接触和空位：</strong>只有恰好相切的棋子才算接触。同色棋子相切连成一块。能再放一颗棋子贴住棋块、且不重叠的位置叫空位。<br /><br /><strong>提子：</strong>先提掉没有空位的对方棋块。若此时任一己方棋块没有空位，或新局面与先前任一局面的带色接触图同构，则禁止此手。<br /><br /><strong>终局与计分：</strong>连续两次虚着即终局，按最终盘面计分。棋盘上的面积归离它最近的棋子，黑白等距的部分为公共区。默认不贴目。<br /><br /><strong>设计者：MO</strong>。<br /><br />",
            "defaultKomiText": "不贴目",
            "recordDownloadPrefix": "硬币围棋",
            "boardSizeMin": 5,
            "boardSizeMax": 41,
            "defaultBoardSize": 19,
            "standardWeiqiMatchTime": true,
            "features": {
                "showEstimate": true,
                "woodTexture": true,
                "editBoard": true,
                "continuousExtras": true
            },
            "editTools": [
                {
                    "value": "empty",
                    "label": "空"
                },
                {
                    "value": "black",
                    "label": "黑子"
                },
                {
                    "value": "white",
                    "label": "白子"
                }
            ],
            "sizeLabel": "路"
        },
        mount: mountCoinRoom
    };
})();
