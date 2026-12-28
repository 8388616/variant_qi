window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins['directed-weiqi'] = (() => {
    const GAME_ID = 'directed-weiqi';
    const FULLY_DIRECTED_ID = 'fully-directed-weiqi';
    const SUB_GAME_NAMES = new Map([[GAME_ID, '有向围棋'], [FULLY_DIRECTED_ID, '完全有向围棋']]);
    const FULL_RULES = "基本规则同围棋。<br /><br />棋盘上随机出现断线和带箭头的单向线，气不能从逆箭头方向取得。<br /><br />该棋类规则由<strong>@east</strong>提供。<br /><br />";
    const edgeEditTools = [
        { value: 'cycleEdge', label: '切换方向', icon: false },
        { value: 'clearArrow', label: '无箭头', icon: false },
        { value: 'arrowLeft', label: '左箭头', direction: [0, -1] },
        { value: 'arrowRight', label: '右箭头', direction: [0, 1] },
        { value: 'arrowUp', label: '上箭头', direction: [1, 0] },
        { value: 'arrowDown', label: '下箭头', direction: [-1, 0] },
        { value: 'breakEdge', label: '断线', icon: false }
    ];
    const arrowArmLength = Math.hypot(0.058 + 0.05, 0.13) * 1.2;
    const arrowBack = arrowArmLength * Math.cos(Math.PI / 4);
    const arrowSide = arrowArmLength * Math.sin(Math.PI / 4);

    function arrowTip(from, to) {
        // 两翼各自的中点连线以格线中点为中心。
        const fraction = (1 + arrowBack) / 2;
        return { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
    }

    function traceArrowBetween(path, from, to) {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const tip = arrowTip(from, to);
        const baseX = tip.x - dx * arrowBack, baseY = tip.y - dy * arrowBack;
        path.moveTo(baseX - dy * arrowSide, baseY + dx * arrowSide);
        path.lineTo(tip.x, tip.y);
        path.lineTo(baseX + dy * arrowSide, baseY - dx * arrowSide);
    }

return {
    shell: {
        "title": "有向围棋",
        "rulesHtml": "基本规则同围棋。<br /><br />棋盘上随机出现带箭头的单向线，气不能从逆箭头方向取得。<br /><br /><strong>设计者：@east</strong>。<br /><br />",
        "defaultKomiText": "黑贴白4点",
        "boardSizeMin": 7,
        "boardSizeMax": 21,
        "defaultBoardSize": 19,
        "minLib": 1,
        "recordDownloadPrefix": "有向围棋",
        "useBenson": true,
        "standardWeiqiMatchTime": true,
        "features": {
            "handicap": true,
            "showEstimate": true,
            "woodTexture": true,
            "zoomScroll": true,
            "editBoard": true,
            "compoundPalette": false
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
            },
            ...edgeEditTools
        ],
        drawEditToolIcon(ctx, tool, x, y, cellSize) {
            if (!tool.direction) return false;
            const [dr, dc] = tool.direction;
            const dx = dc * cellSize * 0.7, dy = -dr * cellSize * 0.7;
            const path = new Path2D();
            traceArrowBetween(path, { x: x - dx, y: y - dy }, { x: x + dx, y: y + dy });
            ctx.lineWidth = 1.4;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.strokeStyle = QiSquareWeiqiCanvas.GRID_LINE_COLOR;
            ctx.stroke(path);
            return true;
        }
    },
    mount: function (ctx) {
        const createVariant = ctx.createVariant;
        var gameType = ctx.gameType;
        var roomId = ctx.roomId;
        var roomPassword = ctx.roomPassword || null;
        var config = ctx.config || {};
        var minLib = config.minLib != null ? config.minLib : 1;
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;

        (function () {
        // Keep these rules in sync with games/directed-weiqi.js.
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
                // 单向线只接触箭尾，恰好对应反向供气邻接表。
                visibleNeighbors: (r, c) => arrowNeighbors[point(r, c)],
                isCut,
                gridEdgeDirection(r1, c1, r2, c2) {
                    const a = point(r1, c1), b = point(r2, c2);
                    // 格线上显示的箭头与存储的供气方向相反。
                    return Number(arrows.has(key(b, a))) - Number(arrows.has(key(a, b)));
                },
                tryPlaceStone,
                countLiberties: (board, r, c) => liberties(board.flat(), point(r, c)).size,
                removeDeadAndDying,
                assignTerritoryWithRange,
                computeScore: ops.computeScore
            };
        }

// ======================== 配置 ========================
        const ps = {
            subGameId: gameType,
            BOARD_SIZE: 19,
            KOMI: 3,
            PADDING: 0,
            CELL_SIZE: 0,
            numberOfHands: 1,
            currentPlayer: 1,
            mySlot: null,
            gameOver: false,
            winner: null,
            lastMoveMarkers: [],
            showEstimateActive: false,
            cachedLiveBoard: null,
            cachedTerritory: null,
            waitingScoreConfirm: false,
            iRejected: false,
            ws: null,
            isMyTurn: false,
            slots: { player1: false, player2: false },
            reconnectTimer: null,
            replayMode: false,
            replayBoards: [],
            replayMarkers: [],
            replayStepPlayers: [],
            replayStep: 0,
            replayTotalSteps: 0,
            showMoveNumbers: false,
            moveLog: [],
            tryPlayMode: false,
            tryPlayBaseStep: 0,
            tryPlayBoards: [],
            tryPlayMarkers: [],
            tryPlayCurrentPlayer: 1,
            tryPlayStep: 0,
            tryPlayTotalSteps: 0,
            liveReplayBoards: [],
            liveReplayMarkers: [],
            liveReplayStepPlayers: [],
            liveViewStep: 0,
            liveFollowLatest: true,
            userBoardMarks: Object.create(null),
            hoverRow: -1,
            hoverCol: -1,
            isHoverValid: false,
            /** 棋盘局部缩放（与 qi.js QiWeiqiSquarePageRuntime 视口变换配合） */
            viewZoom: 1,
            viewCenterX: 300,
            viewCenterY: 300
        };
        (function initSquareGeometry() {
            const g = QiSquareWeiqiCanvas.computePaddingAndCell(ps.BOARD_SIZE);
            ps.PADDING = g.padding;
            ps.CELL_SIZE = g.cellSize;
            ps.board = Array(ps.BOARD_SIZE).fill().map(() => Array(ps.BOARD_SIZE).fill(0));
        })();

const BOARD_MARK_CHAR_LIST = (() => {
            const a = [];
            a.push('?', '!');
            for (let i = 0; i < 26; i++) a.push(String.fromCharCode(65 + i));
            a.push('△', '▽', '♡', '○', '◇', '□', '☆', '×', '🚩');
            return a;
        })();

        // DOM
        const komiInfo = document.getElementById('komiInfo');
        const canvas = document.getElementById('goBoard');
        const ctx = canvas.getContext('2d');
        const turnDisplay = document.getElementById('turnDisplay');
        const colorStatus = document.getElementById('colorStatus');
        const scoreTitle = document.getElementById('scoreTitle');
        const scoreBoard = document.getElementById('scoreBoard');
        const leadInfo = document.getElementById('leadInfo');
        const scoreConfirmPanel = document.getElementById('scoreConfirmPanel');
        const scoreConfirmText = document.getElementById('scoreConfirmText');
        const scoreConfirmYes = document.getElementById('scoreConfirmYes');
        const scoreConfirmNo = document.getElementById('scoreConfirmNo');
        const boardMarkSelect = document.getElementById('boardMarkSelect');

        QiSquareWeiqiCanvas.initBoardMarkSelectDom(boardMarkSelect, BOARD_MARK_CHAR_LIST);
        QiSquareWeiqiCanvas.initBoardMarkFoldDom(
            document.getElementById('boardMarkPanel'),
            document.getElementById('boardMarkFoldBtn'),
            document.getElementById('boardMarkExpandBtn')
        );

        const isMouseDevice = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

        const BOARD_VIEW_CS = QiSquareWeiqiCanvas.DEFAULT_CANVAS_SIZE;
        let boardScrollbarProgrammatic = false;

        function viewCenterBoundsForScrollbars() {
            const z = Math.max(1, Math.min(10, ps.viewZoom || 1));
            const half = (BOARD_VIEW_CS / 2) / z;
            return {
                minX: half,
                maxX: BOARD_VIEW_CS - half,
                minY: half,
                maxY: BOARD_VIEW_CS - half
            };
        }

        function clampBoardView() {
            let z = ps.viewZoom;
            if (!Number.isFinite(z)) z = 1;
            z = Math.max(1, Math.min(10, z));
            ps.viewZoom = z;
            if (z <= 1) {
                ps.viewCenterX = BOARD_VIEW_CS / 2;
                ps.viewCenterY = BOARD_VIEW_CS / 2;
                return;
            }
            const half = (BOARD_VIEW_CS / 2) / z;
            ps.viewCenterX = Math.min(BOARD_VIEW_CS - half, Math.max(half, ps.viewCenterX));
            ps.viewCenterY = Math.min(BOARD_VIEW_CS - half, Math.max(half, ps.viewCenterY));
        }

        /** 落座蒙版显示时不允许缩放（含对局中途再入座） */
        function boardViewZoomAllowed() {
            const o = document.querySelector('.board-container > .qi-seat-overlay');
            return !(o && !o.hidden);
        }

        function resetBoardViewZoom() {
            ps.viewZoom = 1;
            ps.viewCenterX = BOARD_VIEW_CS / 2;
            ps.viewCenterY = BOARD_VIEW_CS / 2;
            syncScrollbarsFromView();
            boardUpdateGrabCursor();
        }

        function applyZoomKeepingScreenPoint(ssx, ssy, zNew) {
            const z0 = ps.viewZoom;
            const cs = BOARD_VIEW_CS;
            const Lx = (ssx - cs / 2) / z0 + ps.viewCenterX;
            const Ly = (ssy - cs / 2) / z0 + ps.viewCenterY;
            ps.viewZoom = zNew;
            ps.viewCenterX = Lx - (ssx - cs / 2) / zNew;
            ps.viewCenterY = Ly - (ssy - cs / 2) / zNew;
            clampBoardView();
        }

        function syncScrollbarsFromView() {
            const sx = document.getElementById('boardScrollX');
            const sy = document.getElementById('boardScrollY');
            if (!sx || !sy) return;
            if (ps.viewZoom <= 1) {
                sx.style.display = 'none';
                sy.style.display = 'none';
                return;
            }
            sx.style.display = 'block';
            sy.style.display = 'block';
            const b = viewCenterBoundsForScrollbars();
            const spanX = b.maxX - b.minX;
            const spanY = b.maxY - b.minY;
            boardScrollbarProgrammatic = true;
            sx.value = spanX > 1e-6 ? String(Math.round((ps.viewCenterX - b.minX) / spanX * 1000)) : '500';
            sy.value = spanY > 1e-6 ? String(Math.round((b.maxY - ps.viewCenterY) / spanY * 1000)) : '500';
            boardScrollbarProgrammatic = false;
        }

        const domPage = {
            turnDisplay,
            scoreTitle,
            scoreBoard,
            leadInfo,
            scoreConfirmPanel,
            scoreConfirmText,
            komiInfo,
            canvas,
            ctx,
            boardMarkSelect,
            colorStatus
        };
        const variant = createVariant?.(ps);
        const rules = () => variant ? variant.rules(topology) : topology;
        const scoringOps = QiWeiqiSquarePageRuntime.gridGraphWeiqiScoringOps;
        let topology = createTopology(ps.BOARD_SIZE, [], scoringOps);
        let topologyKey = '';
        let pointHints = [];
        function edgeIndex(edges, [r1, c1, r2, c2]) {
            return edges.findIndex(([a, b, c, d]) => (a === r1 && b === c1 && c === r2 && d === c2)
                || (a === r2 && b === c2 && c === r1 && d === c1));
        }

        function packEdges(arrows, cuts) {
            return [...arrows, ...cuts.map(edge => [...edge, 'cut'])];
        }

        function syncTopology(size, arrows, cuts) {
            const key = size + ':' + JSON.stringify([arrows, cuts]);
            if (key === topologyKey) return;
            topology = createTopology(size, arrows, scoringOps, cuts);
            pointHints = QiSquareWeiqiCanvas.getGridHintPoints(size, topology.visibleNeighbors);
            topologyKey = key;
        }

        // undefined 表示无需改动，null 表示恢复普通线。
        function targetEdge(tool, edge, current) {
            if (variant && !variant.edgesEnabled()) return;
            const cut = current?.[4] === 'cut';
            if (tool === 'breakEdge') {
                if (ps.subGameId !== FULLY_DIRECTED_ID || cut) return;
                return [...edge, 'cut'];
            }
            const [r1, c1, r2, c2] = edge;
            // 边命中结果按行/列升序，棋盘箭头显示方向与记录的供气方向相反。
            if (tool === 'cycleEdge') {
                if (!current || cut) return [r2, c2, r1, c1];
                return current[0] === r1 && current[1] === c1 ? null : edge;
            }
            if (tool === 'clearArrow') return current ? null : undefined;
            const direction = edgeEditTools.find(item => item.value === tool)?.direction;
            if (!direction) return;
            const [dr, dc] = direction;
            if (dr ? r1 === r2 : c1 === c2) return;
            const arrow = dr > 0 || dc > 0 ? [r2, c2, r1, c1] : edge;
            if (!cut && current?.[0] === arrow[0] && current[1] === arrow[1]) return;
            return arrow;
        }

        function editPreview() {
            const edge = ps.editModeEnabled ? ps.hoverEditEdge : null;
            if (!edge) return null;
            const existing = topology.edges[edgeIndex(topology.edges, edge)];
            const current = topology.isCut(...edge) ? [...edge, 'cut'] : existing;
            const target = targetEdge(ps.editTool, edge, current);
            return target === undefined ? null : { edge, existing, current, target };
        }

        function traceGridEdge(path, edge, direction) {
            const [r1, c1, r2, c2] = edge;
            const { BOARD_SIZE: size, PADDING: padding, CELL_SIZE: cell } = ps;
            const point = (r, c) => ({ x: padding + c * cell, y: padding + (size - 1 - r) * cell });
            const a = point(r1, c1), b = point(r2, c2);
            const from = direction < 0 ? b : a;
            const to = direction < 0 ? a : b;
            const end = direction ? arrowTip(from, to) : to;
            path.moveTo(from.x, from.y);
            path.lineTo(end.x, end.y);
        }

        function traceDirectedGrid(path, hiddenEdge) {
            const size = ps.BOARD_SIZE;
            function traceEdge(r1, c1, r2, c2) {
                if (topology.isCut(r1, c1, r2, c2)
                    || (hiddenEdge?.[0] === r1 && hiddenEdge[1] === c1
                        && hiddenEdge[2] === r2 && hiddenEdge[3] === c2)) return;
                traceGridEdge(path, [r1, c1, r2, c2], topology.gridEdgeDirection(r1, c1, r2, c2));
            }
            for (let r = 0; r < size; r++) {
                for (let c = 0; c < size; c++) {
                    if (r + 1 < size) traceEdge(r, c, r + 1, c);
                    if (c + 1 < size) traceEdge(r, c, r, c + 1);
                }
            }
        }

        function traceArrow(path, [r1, c1, r2, c2]) {
            // 棋谱仍记录供气方向，棋盘箭头则指向供气的点。
            const from = ps.recordPointToCanvas(r2, c2);
            const to = ps.recordPointToCanvas(r1, c1);
            traceArrowBetween(path, from, to);
        }

        function getBoardGrid() {
            const preview = editPreview();
            const hiddenEdge = preview?.target?.[4] === 'cut' ? preview.edge : null;
            if (!topology.edges.length && !topology.cutEdges.length && !hiddenEdge) return;
            return {
                key: 'directed:' + topologyKey + ':' + (hiddenEdge?.join(',') || ''),
                pointHints,
                trace: path => traceDirectedGrid(path, hiddenEdge)
            };
        }

        function drawArrows() {
            const preview = editPreview();
            if (!topology.edges.length && !preview) return;
            const arrows = new Path2D();
            for (const edge of topology.edges) {
                if (edge !== preview?.existing) traceArrow(arrows, edge);
            }
            ctx.save();
            ctx.lineWidth = 1.5;
            ctx.lineJoin = 'round';
            ctx.strokeStyle = QiSquareWeiqiCanvas.GRID_LINE_COLOR;
            ctx.stroke(arrows);
            if (preview) {
                const { edge, existing, current, target } = preview;
                const path = new Path2D();
                const cutting = target?.[4] === 'cut';
                const reconnecting = current?.[4] === 'cut';
                const arrow = cutting || target === null ? existing : target;
                if (cutting || reconnecting) {
                    const direction = cutting ? topology.gridEdgeDirection(...edge)
                        : arrow ? (arrow[0] === edge[0] && arrow[1] === edge[1] ? -1 : 1) : 0;
                    traceGridEdge(path, edge, direction);
                }
                if (arrow) traceArrow(path, arrow);
                ctx.globalAlpha = 0.45;
                ctx.stroke(path);
            }
            ctx.restore();
        }

        const page = QiWeiqiSquarePageRuntime.create(ps, domPage, {
            enableEditBoard: true,
            enforceTryPlaySuperko: true,
            editEdges: {
                field: 'topologyEdits',
                tools: edgeEditTools.map(tool => tool.value),
                read: () => packEdges(topology.edges, topology.cutEdges),
                readState: state => Array.isArray(state.directedEdges)
                    ? packEdges(state.directedEdges, state.brokenEdges || []) : undefined,
                write(edges) {
                    const arrows = [], cuts = [];
                    for (const edge of edges) {
                        if (edge[4] === 'cut') cuts.push(edge.slice(0, 4));
                        else arrows.push(edge);
                    }
                    syncTopology(ps.BOARD_SIZE, arrows, cuts);
                },
                change(tool, edge, edges) {
                    const index = edgeIndex(edges, edge);
                    const target = targetEdge(tool, edge, edges[index]);
                    if (target === undefined) return null;
                    if (index < 0) return [...edges, target];
                    if (target) return edges.map((existing, i) => i === index ? target : existing);
                    return edges.filter((_, i) => i !== index);
                }
            },
            minLib,
            maxWeakLiberties: 2,
            tryPlaceStone: (...args) => rules().tryPlaceStone(...args),
            removeDeadAndDying: board => variant ? board.map(row => row.slice()) : topology.removeDeadAndDying(board),
            assignTerritoryWithRange: board => rules().assignTerritoryWithRange(board),
            computeScore: (board, territory) => topology.computeScore(board, territory),
            gameType,
            roomId,
            roomPassword,
            isMouseDevice,
            getBoardGrid,
            drawCandidates: variant && ((ctx, cell) => variant.drawCandidates(ctx, cell, topology)),
            afterDrawBoard() {
                drawArrows();
                syncScrollbarsFromView();
            }
        });
        const {
            mobileTwoStepPlacing,
            clearMobileMovePreview,
            drawBoard: drawBoardCore,
            updateTurn,
            showEstimate,
            clearEstimate,
            showScoreConfirm,
            hideScoreConfirm,
            enterReplayMode,
            exitReplayMode,
            setReplayStep,
            updateReplayUI,
            enterTryPlay,
            exitTryPlay,
            tryPlayMove,
            setTryPlayStep,
            updateTryPlayDisplay,
            rebuildLiveReplayFromMoveCoords,
            applyLiveViewBoard,
            updateLiveReplayPanelUI,
            setLiveViewStep,
            connectWebSocket,
            initBoardArray,
            updateBoardGeometry,
            syncState,
            commitMove,
            getClosestIntersection,
            canvasCoordsFromClient,
            boardScreenPointFromClient,
            applyUserBoardMark
        } = page;

        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
            friendlyOnly: variant?.friendlyOnly,
            mountTimeSettings: variant?.mountTimeSettings,
            onNewGameStarted() {
                if (page && page.clearEditModeUi) page.clearEditModeUi();
            },
            roomId,
            gameType,
            pageState: ps,
            drawBoard: drawBoardCore,
            exitTryPlay,
            enterTryPlay,
            setTryPlayStep,
            setReplayStep,
            setLiveViewStep,
            getWs: () => ps.ws,
            getBoardSize: () => ps.BOARD_SIZE,
            setBoardSize: (n) => { ps.BOARD_SIZE = n; },
            getKomi: () => ps.KOMI,
            setKomi: (n) => { ps.KOMI = n; },
            getBoard: () => ps.board,
            setBoard: (b) => { ps.board = b; },
            getSlots: () => ps.slots,
            setSlots: (s) => { ps.slots = s; },
            getMySlot: () => ps.mySlot,
            setMySlot: (s) => { ps.mySlot = s; },
            getGameOver: () => ps.gameOver,
            setGameOver: (v) => { ps.gameOver = v; },
            getWinner: () => ps.winner,
            setWinner: (w) => { ps.winner = w; },
            getReplayMode: () => ps.replayMode,
            getShowEstimateActive: () => ps.showEstimateActive,
            setShowEstimateActive: (v) => { ps.showEstimateActive = v; },
            getWaitingScoreConfirm: () => ps.waitingScoreConfirm,
            setWaitingScoreConfirm: (v) => { ps.waitingScoreConfirm = v; },
            getIRejected: () => ps.iRejected,
            setIRejected: (v) => { ps.iRejected = v; },
            colorStatus,
            scoreTitle,
            turnDisplay,
            syncState,
            updateBoardGeometry,
            initBoardArray,
            exitReplayMode,
            clearEstimate,
            hideScoreConfirm,
            showEstimate,
            clearMobileMovePreview,
            downloadRecord: data => QiSquareWeiqiCanvas.downloadWeiqiJsonRecord(data, variant?.title || SUB_GAME_NAMES.get(ps.subGameId)),
            enterReplayMode,
            updateTurn,
            updateReplayUI,
            showScoreConfirm,
            isMouseDevice,
            standardWeiqiMatchTime,
            boardSeatOverlay: true,
            onSeatOverlayUpdated({ visible }) {
                if (visible && ps.viewZoom > 1) resetBoardViewZoom();
            }
        });
        const weiqiHandleMessageInner = _weiqiBindings.handleMessage;
        const updateRecordButtons = _weiqiBindings.updateRecordButtons;
        const updateRadioStyles = _weiqiBindings.updateRadioStyles;

        function lastMoveMarkerKey() {
            const m = ps.lastMoveMarkers && ps.lastMoveMarkers[0];
            if (!m || m.row < 0 || m.col < 0) return '';
            return `${m.row},${m.col},${m.color}`;
        }

        function maybeCenterViewOnOpponentMove(msg, keyBefore) {
            if (ps.viewZoom <= 1 || !ps.mySlot || ps.replayMode || ps.tryPlayMode) return;
            if (msg.type !== 'broadcast' && msg.type !== 'gameState') return;
            if (msg.type === 'broadcast' && msg.action !== 'move') return;
            const m = ps.lastMoveMarkers && ps.lastMoveMarkers[0];
            if (!m || m.row < 0 || m.col < 0) return;
            if (lastMoveMarkerKey() === keyBefore) return;
            const oppColor = ps.mySlot === 'player1' ? 2 : 1;
            if (m.color !== oppColor) return;
            ps.viewCenterX = ps.PADDING + m.col * ps.CELL_SIZE;
            ps.viewCenterY = ps.PADDING + (ps.BOARD_SIZE - 1 - m.row) * ps.CELL_SIZE;
            clampBoardView();
            drawBoardCore();
        }

        const subGameSelect = variant ? null : document.getElementById('subGameSelect');

        function syncSubGameControls() {
            if (subGameSelect) {
                subGameSelect.value = ps.subGameId;
                window.QiRoomGameSwitcher?.syncSettingsSelect(subGameSelect);
            }
            const fullyDirected = ps.subGameId === FULLY_DIRECTED_ID;
            const rulesTitle = document.getElementById('rulesTitle');
            const rulesBody = document.getElementById('rulesBody');
            if (rulesTitle) rulesTitle.textContent = SUB_GAME_NAMES.get(ps.subGameId);
            if (rulesBody) rulesBody.innerHTML = fullyDirected
                ? FULL_RULES : config.rulesHtml || window.RoomPlugins[GAME_ID].shell.rulesHtml;
            const toolSelect = document.getElementById('editToolSelect');
            const cutOption = toolSelect && Array.from(toolSelect.options).find(option => option.value === 'breakEdge');
            if (cutOption) {
                cutOption.hidden = !fullyDirected;
                if (!fullyDirected && toolSelect.value === 'breakEdge') {
                    toolSelect.value = 'empty';
                    toolSelect.dispatchEvent(new Event('change', { bubbles: true }));
                }
            }
        }

        function handleMessage(msg) {
            const state = msg.state || msg;
            variant?.beforeMessage(msg, state);
            const nextSubGame = state.subGameId;
            if (SUB_GAME_NAMES.has(nextSubGame) && nextSubGame !== ps.subGameId) {
                if (ps.tryPlayMode) exitTryPlay();
                if (ps.replayMode) exitReplayMode();
                page.clearEditModeUi();
                ps.liveReplayBoards = [];
                ps.userBoardMarks = Object.create(null);
                ps.userStoneMarks = Object.create(null);
                clearMobileMovePreview();
                ps.subGameId = nextSubGame;
                syncSubGameControls();
            }
            if (Array.isArray(state.directedEdges)) {
                syncTopology(state.boardSize ?? ps.BOARD_SIZE, state.directedEdges, state.brokenEdges || []);
            }
            if (variant && msg.action === 'sideRulesChanged') {
                variant.refresh();
                if (ps.showEstimateActive) showEstimate();
                else drawBoardCore();
                return;
            }
            const mkBefore = lastMoveMarkerKey();
            weiqiHandleMessageInner(msg);
            if (variant && msg.type !== 'clockUpdate') variant.refresh();
            maybeCenterViewOnOpponentMove(msg, mkBefore);
        }

        let suppressCanvasClickAfterLongMark = false;
        let suppressCanvasClickAfterPan = false;

        const LONG_MARK_MS = 500;
        const LONG_MARK_MOVE_CANCEL = 14;
        let longMarkTimer = null;
        let longMarkStart = null;

        function clearLongMarkTouch() {
            if (longMarkTimer) {
                clearTimeout(longMarkTimer);
                longMarkTimer = null;
            }
            longMarkStart = null;
        }

        (function initWeiqiBoardScrollbars() {
            const sx = document.getElementById('boardScrollX');
            const sy = document.getElementById('boardScrollY');
            if (!sx || !sy) return;
            function applyFromSliders() {
                if (boardScrollbarProgrammatic) return;
                if (ps.viewZoom <= 1) return;
                const b = viewCenterBoundsForScrollbars();
                const tx = Number(sx.value) / 1000;
                const ty = 1 - Number(sy.value) / 1000;
                ps.viewCenterX = b.minX + tx * (b.maxX - b.minX);
                ps.viewCenterY = b.minY + ty * (b.maxY - b.minY);
                clampBoardView();
                drawBoardCore();
            }
            sx.addEventListener('input', applyFromSliders);
            sy.addEventListener('input', applyFromSliders);
        })();

        canvas.addEventListener('wheel', (e) => {
            if (!boardViewZoomAllowed()) return;
            const z0 = ps.viewZoom;
            const z1 = Math.max(1, Math.min(10, z0 * Math.exp(-e.deltaY * 0.002)));
            if (Math.abs(z1 - z0) < 1e-8) return;
            e.preventDefault();
            const ss = boardScreenPointFromClient(e.clientX, e.clientY);
            applyZoomKeepingScreenPoint(ss.x, ss.y, z1);
            drawBoardCore();
        }, { passive: false });

        let boardMousePanning = false;

        function boardUpdateGrabCursor() {
            if (boardMousePanning) {
                canvas.style.cursor = 'grabbing';
            } else {
                canvas.style.cursor = ps.viewZoom > 1 ? 'grab' : 'default';
            }
        }

        QiSquareWeiqiCanvas.bindBoardMousePan({
            canvas,
            getZoom: () => ps.viewZoom,
            screenPointFromClient: boardScreenPointFromClient,
            panBy(dx, dy) {
                ps.viewCenterX -= dx / ps.viewZoom;
                ps.viewCenterY -= dy / ps.viewZoom;
                clampBoardView();
                drawBoardCore();
            },
            onActiveChanged(active) {
                boardMousePanning = active;
                boardUpdateGrabCursor();
            }
        });

        let pinchGesture = false;
        let pinchStartDist = 1;
        let pinchStartZoom = 1;
        let touchPanLastScreen = null;
        let touchDidPan = false;

        function touchDistanceScreen(touches) {
            const a = boardScreenPointFromClient(touches[0].clientX, touches[0].clientY);
            const b = boardScreenPointFromClient(touches[1].clientX, touches[1].clientY);
            return Math.hypot(b.x - a.x, b.y - a.y);
        }

        function touchMidpointScreen(touches) {
            const a = boardScreenPointFromClient(touches[0].clientX, touches[0].clientY);
            const b = boardScreenPointFromClient(touches[1].clientX, touches[1].clientY);
            return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        }

        canvas.addEventListener('touchstart', (e) => {
            if (e.touches.length >= 2) {
                if (!boardViewZoomAllowed()) return;
                clearLongMarkTouch();
                pinchGesture = true;
                pinchStartDist = Math.max(1e-6, touchDistanceScreen(e.touches));
                pinchStartZoom = ps.viewZoom;
                touchPanLastScreen = null;
            } else if (e.touches.length === 1 && ps.viewZoom > 1) {
                touchPanLastScreen = boardScreenPointFromClient(e.touches[0].clientX, e.touches[0].clientY);
            }
        }, { capture: true, passive: true });

        canvas.addEventListener('touchmove', (e) => {
            if (pinchGesture && e.touches.length >= 2) {
                if (!boardViewZoomAllowed()) {
                    pinchGesture = false;
                    return;
                }
                e.preventDefault();
                const d = touchDistanceScreen(e.touches);
                const z1 = Math.max(1, Math.min(10, pinchStartZoom * (d / pinchStartDist)));
                const mid = touchMidpointScreen(e.touches);
                applyZoomKeepingScreenPoint(mid.x, mid.y, z1);
                drawBoardCore();
                return;
            }
            if (!pinchGesture && e.touches.length === 1 && ps.viewZoom > 1 && touchPanLastScreen) {
                const cur = boardScreenPointFromClient(e.touches[0].clientX, e.touches[0].clientY);
                const dx = cur.x - touchPanLastScreen.x;
                const dy = cur.y - touchPanLastScreen.y;
                if (dx * dx + dy * dy > 9) {
                    touchDidPan = true;
                    e.preventDefault();
                    ps.viewCenterX -= dx / ps.viewZoom;
                    ps.viewCenterY -= dy / ps.viewZoom;
                    touchPanLastScreen = cur;
                    clampBoardView();
                    drawBoardCore();
                }
            }
        }, { passive: false });

        canvas.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            // 只有页面已接管的长按才跳过系统菜单事件，保留浏览器直接送达的右键。
            const fromTouch = e.pointerType === 'touch' || (!e.pointerType && e.sourceCapabilities?.firesTouchEvents);
            if (fromTouch && (longMarkTimer !== null || suppressCanvasClickAfterLongMark)) return;
            const { x, y } = canvasCoordsFromClient(e.clientX, e.clientY);
            const { row, col } = getClosestIntersection(x, y);
            applyUserBoardMark(row, col);
        });

        canvas.addEventListener('touchstart', (e) => {
            if (e.touches.length !== 1) return;
            const t = e.touches[0];
            longMarkStart = { x: t.clientX, y: t.clientY };
            longMarkTimer = setTimeout(() => {
                longMarkTimer = null;
                if (!longMarkStart) return;
                const { x, y } = canvasCoordsFromClient(longMarkStart.x, longMarkStart.y);
                const { row, col } = getClosestIntersection(x, y);
                applyUserBoardMark(row, col);
                suppressCanvasClickAfterLongMark = true;
                setTimeout(() => { suppressCanvasClickAfterLongMark = false; }, 450);
                longMarkStart = null;
            }, LONG_MARK_MS);
        }, { passive: true });

        canvas.addEventListener('touchmove', (e) => {
            if (!longMarkTimer || !longMarkStart || e.touches.length !== 1) return;
            const t = e.touches[0];
            const dx = t.clientX - longMarkStart.x;
            const dy = t.clientY - longMarkStart.y;
            if (dx * dx + dy * dy > LONG_MARK_MOVE_CANCEL * LONG_MARK_MOVE_CANCEL) {
                clearTimeout(longMarkTimer);
                longMarkTimer = null;
            }
        }, { passive: true });

        function onCanvasTouchEnd(e) {
            clearLongMarkTouch();
            if (e.touches.length < 2) pinchGesture = false;
            if (e.touches.length === 0) {
                if (touchDidPan) {
                    suppressCanvasClickAfterPan = true;
                    setTimeout(() => { suppressCanvasClickAfterPan = false; }, 450);
                }
                touchDidPan = false;
                touchPanLastScreen = null;
            } else if (e.touches.length === 1 && ps.viewZoom > 1) {
                touchPanLastScreen = boardScreenPointFromClient(e.touches[0].clientX, e.touches[0].clientY);
            }
        }
        canvas.addEventListener('touchend', onCanvasTouchEnd);
        canvas.addEventListener('touchcancel', () => {
            clearLongMarkTouch();
            pinchGesture = false;
            touchPanLastScreen = null;
            touchDidPan = false;
        });

        canvas.addEventListener('click', (e) => {
            if (suppressCanvasClickAfterLongMark || suppressCanvasClickAfterPan) {
                e.preventDefault();
                return;
            }
            const { x, y } = canvasCoordsFromClient(e.clientX, e.clientY);
            const { row, col } = getClosestIntersection(x, y);

            if (ps.tryPlayMode && ps.replayMode) {
                if (row < 0 || col < 0) {
                    if (mobileTwoStepPlacing()) clearMobileMovePreview();
                    drawBoardCore();
                    return;
                }
                if (ps.board[row][col] !== 0) return;
                if (mobileTwoStepPlacing()) {
                    if (ps.hoverRow === row && ps.hoverCol === col && ps.isHoverValid) {
                        clearMobileMovePreview();
                        tryPlayMove(row, col);
                    } else {
                        ps.hoverRow = row;
                        ps.hoverCol = col;
                        ps.isHoverValid = true;
                        drawBoardCore();
                    }
                    return;
                }
                tryPlayMove(row, col);
                return;
            }
            if (ps.gameOver) return;
            if (!ps.isMyTurn) return;
            if (ps.waitingScoreConfirm) return;

            if (row < 0 || col < 0) {
                if (mobileTwoStepPlacing()) clearMobileMovePreview();
                drawBoardCore();
                return;
            }
            if (ps.board[row][col] !== 0) return;
            if (variant && !variant.canPlay(row, col)) {
                window.qiAlert?.('必须选择提子最多的落点。');
                return;
            }

            if (mobileTwoStepPlacing()) {
                if (ps.hoverRow === row && ps.hoverCol === col && ps.isHoverValid) {
                    clearMobileMovePreview();
                    commitMove(row, col);
                    drawBoardCore();
                } else {
                    ps.hoverRow = row;
                    ps.hoverCol = col;
                    ps.isHoverValid = true;
                    drawBoardCore();
                }
                return;
            }
            commitMove(row, col);
        });

        if (isMouseDevice)
        {
            canvas.addEventListener('mousemove', (e) => {
                if (boardMousePanning || (ps.editModeEnabled && ps.editEdgeTool)) return;
                if (ps.waitingScoreConfirm) {
                    if (ps.isHoverValid) { ps.isHoverValid = false; ps.hoverRow = -1; ps.hoverCol = -1; drawBoardCore(); }
                    return;
                }
                const { x, y } = canvasCoordsFromClient(e.clientX, e.clientY);
                const { row, col } = getClosestIntersection(x, y);
                ps.hoverRow = row; ps.hoverCol = col;
                ps.isHoverValid = row >= 0 && col >= 0 && ps.board[row][col] === 0
                    && (!variant || variant.canPlay(row, col));
                boardUpdateGrabCursor();
                drawBoardCore();
            });
            canvas.addEventListener('mouseleave', () => {
                if (!ps.waitingScoreConfirm) {
                    ps.isHoverValid = false;
                    ps.hoverRow = -1; ps.hoverCol = -1;
                    if (!boardMousePanning) boardUpdateGrabCursor();
                    drawBoardCore();
                }
            });
        }

        // 数点确认按钮事件
        if (scoreConfirmYes)
        {
            scoreConfirmYes.onclick = () => {
                ps.ws.send(JSON.stringify({ type: 'scoreResponse', accept: true }));
                hideScoreConfirm();
            };
            scoreConfirmNo.onclick = () => {
                ps.iRejected = true;
                ps.ws.send(JSON.stringify({ type: 'scoreResponse', accept: false }));
                hideScoreConfirm();
                if (ps.showEstimateActive) {
                    ps.showEstimateActive = false;
                    clearEstimate();
                }
                ps.waitingScoreConfirm = false;
            };
        }
        if (subGameSelect) {
            subGameSelect.replaceChildren(...Array.from(SUB_GAME_NAMES, ([id, name]) => new Option(name, id)));
            subGameSelect.style.display = 'inline-block';
            subGameSelect.addEventListener('change', () => {
                const next = subGameSelect.value;
                subGameSelect.value = ps.subGameId;
                if (next !== ps.subGameId && SUB_GAME_NAMES.has(next) && ps.ws?.readyState === 1) {
                    ps.ws.send(JSON.stringify({ type: 'setSubGame', subGameId: next }));
                }
            });
        }
        if (variant) variant.bindPage(page);
        else syncSubGameControls();
        connectWebSocket(handleMessage);
        })();
    }
};
})();
