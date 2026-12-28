window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins['attachment-weiqi'] = (() => {
    const sealImage = typeof Image !== 'undefined' && new Image();
    if (sealImage) sealImage.src = '/qi/assets/board/ruyi-seal.webp';
    function drawSeal(ctx, x, y, size, preview = false) {
        if (!sealImage.naturalWidth) return;
        ctx.save();
        if (preview) ctx.globalAlpha *= 0.6;
        ctx.shadowColor = 'rgba(55, 25, 10, 0.38)';
        ctx.shadowBlur = size * 0.07;
        ctx.shadowOffsetY = size * 0.045;
        ctx.drawImage(sealImage, x - size / 2, y - size / 2, size, size);
        ctx.restore();
    }

    const mirrorFrame = ['#f6f9fc', '#bbc5cc', '#8d9da9', '#586773'];
    const mirrorGlass = ['#f0f8fe', '#dbe7ef', '#b4c7d5', '#91a8b9'];

    function drawMirrorPiece(ctx, x, y, cellSize, direction, preview) {
        const radius = cellSize * 0.38;
        // 直角与朝向相反，反射用的斜边朝向原来的方向。
        const sx = direction.includes('L') ? 1 : -1;
        const sy = direction.includes('U') ? 1 : -1;
        const C = window.QiSquareWeiqiCanvas;
        const corners = [
            { x: x + sx * radius, y: y + sy * radius },
            { x: x + sx * radius, y: y - sy * radius },
            { x: x - sx * radius, y: y + sy * radius }
        ];
        ctx.save();
        if (preview) ctx.globalAlpha *= 0.60;
        if (C.drawSatinSprite(ctx, 4, 3, x, y, cellSize, preview ? 0 : 1, sx < 0, sy < 0)) {
            ctx.restore();
            return;
        }
        C.traceRoundedPolygon(ctx, corners, cellSize * 0.084);
        C.paintSatinPath(ctx, x, y, radius, mirrorFrame, preview ? 0 : 1);

        const offset = radius * (Math.SQRT2 - 1);
        const center = { x: x + sx * offset, y: y + sy * offset };
        const face = corners.map(p => ({
            x: center.x + (p.x - center.x) * 0.84,
            y: center.y + (p.y - center.y) * 0.84
        }));
        C.traceRoundedPolygon(ctx, face, cellSize * 0.060);
        C.paintSatinPath(ctx, x, y, radius, mirrorGlass, 0);
        ctx.lineWidth = cellSize * 0.018;
        ctx.strokeStyle = 'rgba(247,252,255,0.58)';
        ctx.stroke();
        ctx.restore();
    }

    function sealRules() {
        function diagram(rows, caption) {
            const cells = rows.join('').split('').map(ch => {
                if (ch === 'K') return '<span><img src="/qi/assets/board/ruyi-seal.webp" width="100%" alt="封印"></span>';
                if (ch === 'B') return '<span class="black"><svg width="100%" viewBox="0 0 10 10">'
                    + '<path fill="currentColor" d="M5 5h4l-4 4Z"/></svg></span>';
                return ch === '*' ? '<span class="target"></span>' : '<span></span>';
            });
            return '<figure><div class="rules-grid" aria-hidden="true">' + cells.join('') +
                '</div><figcaption>' + caption + '</figcaption></figure>';
        }
        return `<article class="rules-guide">
            <p class="rules-lead">封印提供气，但不能落子。在封印的邻点落子可以解除封印。</p>
			<p>基本规则同围棋。</p>
            <h4>开局与落子</h4>
            <p>开局时，棋盘上在随机约<strong>8.3%</strong>的点上布置封印。封印提供气，但不能落子。</p>
            <h4>解封</h4>
            <p>在封印的邻点落子可以解除封印。</p>
            <div class="rules-pair">
                ${diagram(['.K..', '.*K.', '..K.', '....'], '黑在蓝圈处落子')}
                <span aria-hidden="true">→</span>
                ${diagram(['....', '.B..', '..K.', '....'], '上方和右方同时解封')}
            </div><br />
			<p>该规则由<strong>@OucZhq</strong>提供。</p><br />
        </article>`;
    }


    const games = window.QiGameCatalog.attachmentGames;
    const names = new Map(games.map(g => [g.id, g.name]));
    const descriptions = {
        'hole-weiqi': "基本规则同围棋。<br /><br />开局时在棋盘上随机洞（数量约为棋盘总点数的8.3%），洞内不能落子且不提供气。<br /><br /><br /><br /><i>老家的旧棋盘破了几个窟窿！</i><br /><br />",
        'bridge-weiqi': "基本规则同围棋。<br /><br />开局时棋盘随机生成若干桥（数量约为总点数的8.3%）。桥上不能落子，也不会被提。<br /><br />桥会把左右和上下两侧分别连接。<br />",
        'flyover-weiqi': '基本规则同围棋。<br /><br />开局时随机生成立交桥，数量约为总点数的8.3%。立交桥上不能落子，也不会被提。<br /><br />立交桥上下左右任意两个方向相通，棋子可以跨桥相连、共用气。例如左、上是白子，右、下是黑子，则两颗白子相连，两颗黑子也相连。',
        'neutral-stone-weiqi': "基本规则同围棋。<br /><br />开局时在棋盘上随机放置中立子（数量约为棋盘总点数的8.3%）。中立子不能落子、不提供气，但可以被提。<br /><br />落子后，依次提掉无气的中立子、对方棋子、己方棋子。每一步提子后重新判断气。<br />",
        'shared-stone-weiqi': '基本规则同围棋。<br /><br />开局时在棋盘上随机放置公共子（数量约为棋盘总点数的8.3%）。'
            + '公共子不能落子、不提供气，但可以被提。<br /><br />落子后，依次提掉无气的对方棋子、公共子、己方棋子。每一步提子后重新判断气。<br />',
        'mirror-weiqi': "基本规则同围棋。<br /><br />开局随机布置镜子，数量约为棋盘总点数的8.3%。镜子提供气，也可以落子；被棋子覆盖后永久消失。<br /><br />镜子的斜边是镜子的方向。落子时，会经过上下左右四个方向面向落子的点的镜子反射，在反射点同时落子；如果在反射途中又遇到其它镜子，则继续反射。若遇到背对的镜子，则穿过。<br /><br />若反射点已经有棋子，则不再落子；若反射点有镜子，则落子同时清除镜子。<br /><br />",
        'seal-weiqi': sealRules(),
        'family-weiqi': "基本规则同围棋。<br /><br />开局时各点独立随机生成，洞、桥、立交桥、中立子、公共子、镜子和封印各占2.5%，雷占5%。<br />落子后，依次提掉无气的中立子、对方棋子、公共子、己方棋子。每一步提子后重新判断气。<br /><strong>洞：</strong> 不可落子、不可被提、不提供气。<br /><strong>中立子、公共子：</strong> 不可落子、可被提、不提供气。<br /><strong>桥：</strong> 不可落子、不可被提，左右与上下各自连通。<br /><strong>立交桥：</strong> 不可落子、不可被提，上下左右任意两个方向相通。<br /><strong>雷：</strong> 占据交叉点本身提供一气。第一次选择在雷上「落子」无效（等同于虚着），但会消除雷；该手仍有最后落子标记。之后该点可正常落子。<br /><strong>镜子：</strong> 四种朝向等概率。镜子提供气，可直接落子覆盖。落子后向上下左右发出光线，遇正面镜子转向，背面穿过。首次反射后再走与来程相同的距离，途中可继续反射。光线能穿过雷、封印、禁入点、桥和立交桥，遇棋子（含中立子、公共子）或洞即止。反射终点为空点或镜子时同时落子并清除该处镜子，为雷时只清雷，其余情况不落子。所有落子完成后统一提子。<br /><strong>封印：</strong> 不可落子，但提供气。上下左右任一点有新子落下时解除，反射落子也能解封。数点时视为空点。<br /><strong>禁入点（仅编辑）：</strong> 红叉处不可落子，但提供气，数点时视为空点。<br />"
    };

    return {
    shell: {
        "title": "附加物围棋",
        "rulesHtml": descriptions[games[0].id],
        "defaultKomiText": "黑贴白4.5点",
        "boardSizeMin": 7,
        "boardSizeMax": 21,
        "defaultBoardSize": 19,
        "minLib": 1,
        "recordDownloadPrefix": "附加物围棋",
        "standardWeiqiMatchTime": true,
        "features": {
            "showEstimate": true,
            "woodTexture": true,
            "editBoard": true,
            "compoundPalette": false,
            "zoomScroll": false
        },
        drawEditToolIcon(ctx, tool, x, y, cellSize) {
            if (tool.value === 'seal') {
                drawSeal(ctx, x, y, cellSize);
                return true;
            }
            if (!tool.value.startsWith('mirror')) return false;
            drawMirrorPiece(ctx, x, y, cellSize, tool.value.slice(-2));
            return true;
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
            {
                "value": "hole",
                "label": "洞"
            },
            {
                "value": "neutral",
                "label": "中立子"
            },
            { "value": "shared", "label": "公共子" },
            {
                "value": "bridge",
                "label": "桥"
            },
            { "value": "flyover", "label": "立交桥" },
            { "value": "seal", "label": "封印", "cellValue": -7 },
            { "value": "forbidden", "label": "禁入点" },
            {
                "value": "mine",
                "label": "雷"
            },
            { "value": "mirrorUL", "label": "镜子 ↖", "cellValue": -40 },
            { "value": "mirrorDL", "label": "镜子 ↙", "cellValue": -41 },
            { "value": "mirrorUR", "label": "镜子 ↗", "cellValue": -42 },
            { "value": "mirrorDR", "label": "镜子 ↘", "cellValue": -43 }
        ]
    },
    mount: function (ctx) {
        var gameType = ctx.gameType;
        var roomId = ctx.roomId;
        var roomPassword = ctx.roomPassword || null;
        var config = ctx.config || {};
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "附加物围棋";
        var minLib = config.minLib != null ? config.minLib : 1;
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;

        (function () {
        const ps = {
            subGameId: games[0].id, mirrorDirections: [],
            BOARD_SIZE: 19, KOMI: 4.5, PADDING: 0, CELL_SIZE: 0, numberOfHands: 1, currentPlayer: 1,
            mySlot: null, gameOver: false, winner: null, lastMoveMarkers: [], showEstimateActive: false,
            cachedLiveBoard: null, cachedTerritory: null, waitingScoreConfirm: false, iRejected: false,
            ws: null, isMyTurn: false, slots: { player1: false, player2: false }, reconnectTimer: null,
            replayMode: false, replayBoards: [], replayMarkers: [], replayStepPlayers: [], replayStep: 0, replayTotalSteps: 0,
            showMoveNumbers: false, moveLog: [], tryPlayMode: false, tryPlayBaseStep: 0, tryPlayBoards: [], tryPlayMarkers: [],
            tryPlayCurrentPlayer: 1, tryPlayStep: 0, tryPlayTotalSteps: 0, liveReplayBoards: [], liveReplayMarkers: [],
            liveReplayStepPlayers: [], liveViewStep: 0, liveFollowLatest: true, userBoardMarks: Object.create(null),
            hoverRow: -1, hoverCol: -1, isHoverValid: false, liveOpeningBoard: null, gameStarted: false,
            editModeEnabled: false, editTool: 'empty'
        };
        (function initSquareGeometry() {
            const g = QiSquareWeiqiCanvas.computePaddingAndCell(ps.BOARD_SIZE);
            ps.PADDING = g.padding; ps.CELL_SIZE = g.cellSize;
            ps.board = Array(ps.BOARD_SIZE).fill().map(() => Array(ps.BOARD_SIZE).fill(0));
        })();

        const BOARD_MARK_CHAR_LIST = (() => {
            const a = []; a.push('?', '!');
            for (let i = 0; i < 26; i++) a.push(String.fromCharCode(65 + i));
            a.push('△', '▽', '♡', '○', '◇', '□', '☆', '×', '🚩');
            return a;
        })();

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
        QiSquareWeiqiCanvas.initBoardMarkFoldDom(document.getElementById('boardMarkPanel'), document.getElementById('boardMarkFoldBtn'), document.getElementById('boardMarkExpandBtn'));

        const HOLE = -1, SEAL = -7, BRIDGE = -2, MINE = -3, FORBIDDEN = -5, FLYOVER = -6, NEUTRAL = 10000, SHARED = 10001;
        // 全家福直接在盘面存朝向，镜子围棋按原棋谱单独存朝向。
        const MIRRORS = { '-40': 'UL', '-41': 'DL', '-42': 'UR', '-43': 'DR' };
        const mirrorValues = Object.keys(MIRRORS).map(Number);
        const canLand = v => v === 0 || v === mirrorRules.MIRROR || !!MIRRORS[v];
        const vectors = { U: [1, 0], D: [-1, 0], L: [0, -1], R: [0, 1] };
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

        function familyDestinations(board, row, col, paths) {
            if (ps.subGameId === 'mirror-weiqi')
                return mirrorRules.destinations(board, ps.mirrorDirections, row, col, paths);
            if (ps.subGameId === 'family-weiqi')
                return mirrorRules.destinations(board, null, row, col, paths, true);
            return [{ row, col }];
        }

        function applyMirrors(board, initialPosition) {
            const dirs = mirrorRules.parseInitial(initialPosition, board.length);
            const single = ps.subGameId === 'mirror-weiqi';
            if (single) ps.mirrorDirections = dirs;
            dirs.forEach((row, r) => row.forEach((d, c) => {
                if (d) board[r][c] = single ? mirrorRules.MIRROR : mirrorValues.find(v => MIRRORS[v] === d);
            }));
        }

        const canClick = v => canLand(v) || v === MINE;
        const drawSharedStone = QiSquareWeiqiCanvas.createCachedPieceDrawer(
            ctx, QiSquareWeiqiCanvas.DEFAULT_CANVAS_SIZE, QiSquareWeiqiCanvas.paintSharedStone);
        const isMouseDevice = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
        const R = () => QiWeiqiSquarePageRuntime;
        const inBounds = (r, c) => r >= 0 && r < ps.BOARD_SIZE && c >= 0 && c < ps.BOARD_SIZE;

        function getBridgeNeighbors(board, row, col) {
            return R().bridgeNeighbors(board, row, col, ps.subGameId === 'flyover-weiqi');
        }
        function assignTerritoryWithBridgeGraph(liveBoard, boardSize, options = {}) {
            return QiWeiqiSquarePageRuntime.assignTerritoryWithRangeGrid(liveBoard, boardSize, boardSize,
                (r, c) => getBridgeNeighbors(liveBoard, r, c), (r, c) => liveBoard[r][c] !== BRIDGE && liveBoard[r][c] !== FLYOVER,
                { passCell: options.isPassable });
        }
        function collectGroup(board, row, col, color) {
            const st = [[row, col]], seen = new Set(), group = [];
            while (st.length) {
                const [r, c] = st.pop(), key = r + ',' + c;
                if (seen.has(key)) continue;
                seen.add(key);
                if (!inBounds(r, c) || board[r][c] !== color) continue;
                group.push([r, c]);
                for (const [nr, nc] of getBridgeNeighbors(board, r, c)) if (board[nr][nc] === color) st.push([nr, nc]);
            }
            return group;
        }
        function hasFamilyLiberty(board, row, col) {
            const v = board[row][col];
            if (v !== 1 && v !== 2 && v !== NEUTRAL && v !== SHARED) return false;
            for (const [r, c] of collectGroup(board, row, col, v)) {
                for (const [nr, nc] of getBridgeNeighbors(board, r, c)) {
                    const nv = board[nr][nc];
                    if (canLand(nv) || nv === MINE || nv === FORBIDDEN || nv === SEAL) return true;
                }
            }
            return false;
        }
        function removeFamilyGroup(board, row, col, color) {
            const g = collectGroup(board, row, col, color);
            for (const [r, c] of g) board[r][c] = 0;
        }
        function familyTryPlaceStone(boardBefore, row, col, playerVal) {
            if (ps.subGameId === 'mirror-weiqi')
                return mirrorRules.tryPlaceStone(boardBefore, ps.mirrorDirections, row, col, playerVal);
            if (!Number.isInteger(row) || !Number.isInteger(col) || !canLand(boardBefore[row]?.[col]))
                return null;
            const board = QiSquareWeiqiCanvas.deepCopyBoard(boardBefore);
            const stones = [];
            for (const point of familyDestinations(boardBefore, row, col)) {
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
            const neighbors = stones.flatMap(p => getBridgeNeighbors(board, p.row, p.col));
            const order = ps.subGameId === 'shared-stone-weiqi'
                ? [3 - playerVal, NEUTRAL] : [NEUTRAL, 3 - playerVal, SHARED];
            for (const color of order) {
                for (const [nr, nc] of neighbors) {
                    if (board[nr][nc] === color && !hasFamilyLiberty(board, nr, nc))
                        removeFamilyGroup(board, nr, nc, color);
                }
            }
            for (const { row: r, col: c } of stones) {
                if (board[r][c] === playerVal && !hasFamilyLiberty(board, r, c))
                    removeFamilyGroup(board, r, c, playerVal);
            }
            Object.defineProperty(board, 'moveMarkers', { value: stones });
            return board;
        }
        function familyRemoveDeadAndDying(srcBoard) {
            const b = QiSquareWeiqiCanvas.deepCopyBoard(srcBoard);
            let changed = true;
            while (changed) {
                changed = false;
                for (let r = 0; r < ps.BOARD_SIZE; r++) {
                    for (let c = 0; c < ps.BOARD_SIZE; c++) {
                        const v = b[r][c];
                        if ((v === 1 || v === 2 || v === NEUTRAL || v === SHARED) && !hasFamilyLiberty(b, r, c)) {
                            removeFamilyGroup(b, r, c, v);
                            changed = true;
                        }
                    }
                }
            }
            for (const row of b) for (let c = 0; c < row.length; c++) {
                if (row[c] === SEAL || row[c] === FORBIDDEN || MIRRORS[row[c]]) row[c] = 0;
            }
            return b;
        }

        // 实时回看、增量同步和棋谱回放使用同一套落子与标记逻辑。
        function appendMoves(boards, markers, players, moves) {
            const copy = QiSquareWeiqiCanvas.deepCopyBoard;
            for (let i = boards.length - 1; i < moves.length; i++) {
                const move = moves[i], color = move.player === 'player1' ? 1 : 2;
                const previous = boards[boards.length - 1];
                let next, marks = [];
                if (move.type === 'move') {
                    next = familyTryPlaceStone(previous, move.row, move.col, color);
                    marks = next?.moveMarkers || [];
                } else if (move.type === 'mineHit') {
                    next = copy(previous);
                    next[move.row][move.col] = 0;
                    marks = [{ row: move.row, col: move.col, color }];
                }
                boards.push(next || copy(previous));
                markers.push(marks);
                players.push(color);
            }
        }

        function familyRebuildLiveReplayFromMoveCoords(moveCoords = []) {
            const synced = ps.liveReplayBoards.length - 1;
            if (synced < 0 || moveCoords.length <= synced) {
                const opening = ps.liveOpeningBoard || QiSquareWeiqiCanvas.initBoardArray(ps.BOARD_SIZE);
                ps.liveReplayBoards = [QiSquareWeiqiCanvas.deepCopyBoard(opening)];
                ps.liveReplayMarkers = [[]];
                ps.liveReplayStepPlayers = [0];
            }
            appendMoves(ps.liveReplayBoards, ps.liveReplayMarkers, ps.liveReplayStepPlayers, moveCoords);
        }

        function familyBuildReplayFromImportData(data) {
            const opening = QiSquareWeiqiCanvas.initBoardArray(ps.BOARD_SIZE);
            if (Array.isArray(data.initialPosition)) {
                R().applyInitialPositionCompact(opening, ps.BOARD_SIZE, data.initialPosition,
                    { extraValues: { K: SEAL, F: FLYOVER, X: FORBIDDEN, S: SHARED } });
                applyMirrors(opening, data.initialPosition);
            }
            const replayBoards = [opening], replayMarkers = [[]], replayStepPlayers = [0];
            appendMoves(replayBoards, replayMarkers, replayStepPlayers, data.moves || []);
            return { replayBoards, replayMarkers, replayStepPlayers, replayTotalSteps: replayBoards.length - 1 };
        }

        function drawMirror(row, col, direction, preview) {
            const x = ps.PADDING + col * ps.CELL_SIZE;
            const y = ps.PADDING + (ps.BOARD_SIZE - 1 - row) * ps.CELL_SIZE;
            drawMirrorPiece(ctx, x, y, ps.CELL_SIZE, direction, preview);
        }

        function drawReflectionPaths(paths, stoneRadius) {
            const black = ps.tryPlayMode ? ps.tryPlayCurrentPlayer === 1 : ps.mySlot === 'player1';
            const x = col => ps.PADDING + col * ps.CELL_SIZE;
            const y = row => ps.PADDING + (ps.BOARD_SIZE - 1 - row) * ps.CELL_SIZE;
            ctx.save();
            ctx.strokeStyle = black ? '#000' : '#fff';
            ctx.lineWidth = ps.CELL_SIZE * 0.075;
            ctx.lineJoin = 'round';
            ctx.beginPath();
            for (const path of paths) {
                // 两端只画到预览标记的边缘，中途在镜子中心转向。
                const [r, c] = path[0], [fr, fc] = path[1];
                ctx.moveTo(x(c) + Math.sign(fc - c) * stoneRadius, y(r) + Math.sign(r - fr) * stoneRadius);
                const last = path.length - 1;
                for (let i = 1; i < last; i++) ctx.lineTo(x(path[i][1]), y(path[i][0]));
                const [er, ec] = path[last], [pr, pc] = path[last - 1];
                ctx.lineTo(x(ec) + Math.sign(pc - ec) * stoneRadius, y(er) + Math.sign(er - pr) * stoneRadius);
            }
            ctx.stroke();
            ctx.restore();
        }

        function familyDrawBoard() {
            const d = QiSquareWeiqiCanvas.draw, cs = QiSquareWeiqiCanvas.DEFAULT_CANVAS_SIZE;
            d.clear(ctx, cs);
            R().drawSquareHoleBoard(ctx, ps.board, ps.BOARD_SIZE, ps.PADDING, ps.CELL_SIZE, cs, { pageState: ps });
            for (let r = 0; r < ps.BOARD_SIZE; r++) {
                for (let c = 0; c < ps.BOARD_SIZE; c++) {
                    if (ps.board[r][c] === BRIDGE && ps.subGameId !== 'flyover-weiqi')
                        R().drawBridge(r, c, ctx, ps.PADDING, ps.CELL_SIZE, ps.BOARD_SIZE);
                    else if (ps.board[r][c] === FLYOVER || ps.board[r][c] === BRIDGE)
                        R().drawFlyover(r, c, ctx, ps.PADDING, ps.CELL_SIZE, ps.BOARD_SIZE);
                    else if (ps.board[r][c] === SEAL)
                        drawSeal(ctx, ps.PADDING + c * ps.CELL_SIZE, ps.PADDING + (ps.BOARD_SIZE - 1 - r) * ps.CELL_SIZE, ps.CELL_SIZE);
                    else if (ps.board[r][c] === FORBIDDEN)
                        R().drawForbiddenPoint(r, c, ctx, ps.PADDING, ps.CELL_SIZE, ps.BOARD_SIZE);
                    else if (ps.board[r][c] === NEUTRAL && ps.subGameId !== 'shared-stone-weiqi')
                        R().drawNeutralStone(r, c, ctx, ps.PADDING, ps.CELL_SIZE, ps.BOARD_SIZE);
                    else if (ps.board[r][c] === SHARED || ps.board[r][c] === NEUTRAL)
                        drawSharedStone(ps.PADDING + c * ps.CELL_SIZE, ps.PADDING + (ps.BOARD_SIZE - 1 - r) * ps.CELL_SIZE, ps.CELL_SIZE * 0.44);
                    else if (ps.board[r][c] === mirrorRules.MIRROR)
                        drawMirror(r, c, ps.mirrorDirections[r]?.[c] || 'UL');
                    else if (MIRRORS[ps.board[r][c]])
                        drawMirror(r, c, MIRRORS[ps.board[r][c]]);
                    else if (ps.board[r][c] === MINE)
                        R().drawMine(r, c, ctx, ps.PADDING, ps.CELL_SIZE, ps.BOARD_SIZE);
                }
            }
            const stoneRadius = ps.CELL_SIZE * 0.44, markLenDefault = ps.CELL_SIZE * 0.352;
            const lowerLastMoveMarker = ps.showMoveNumbers || ps.showEstimateActive;
            if (lowerLastMoveMarker)
                d.lastMoveMarkersLower(ctx, ps.lastMoveMarkers, ps.PADDING, ps.CELL_SIZE, stoneRadius, ps.BOARD_SIZE);
            d.stonesBlackWhite(ctx, ps.board, ps.BOARD_SIZE, ps.PADDING, ps.CELL_SIZE, stoneRadius, ps.showMoveNumbers);
            if (!lowerLastMoveMarker)
                d.lastMoveMarkersUpper(ctx, ps.lastMoveMarkers, ps.PADDING, ps.CELL_SIZE, markLenDefault, ps.BOARD_SIZE);
            function isUserBoardMarkVisibleAt(br, bc) {
                if (ps.showEstimateActive) return false;
                if (!inBounds(br, bc)) return false;
                // 点层：棋子盖住时不画；中立子/雷等附加物可见
                return !QiSquareWeiqiCanvas.isStoneCellValue(ps.board[br][bc]);
            }
            d.userBoardMarks(ctx, ps.userBoardMarks, ps.BOARD_SIZE, ps.PADDING, ps.CELL_SIZE, isUserBoardMarkVisibleAt,
                { board: ps.board, stoneMarks: QiSquareWeiqiCanvas.stoneMarksForView(ps), live: true });
            if (ps.showMoveNumbers) d.moveNumbersOnStones(ctx, QiSquareWeiqiCanvas.moveNumbersForView(ps, true), ps.board, ps.BOARD_SIZE, ps.PADDING, ps.CELL_SIZE);
            const hr = ps.hoverRow, hc = ps.hoverCol;
            const hoverOptions = {
                tryPlayMode: ps.tryPlayMode, tryPlayCurrentPlayer: ps.tryPlayCurrentPlayer, gameOver: ps.gameOver,
                isMyTurn: ps.isMyTurn, mySlot: ps.mySlot, isHoverValid: ps.isHoverValid, hoverCapture: !!ps.hoverCapture,
                pageState: ps, editModeEnabled: !!ps.editModeEnabled, editTool: ps.editTool,
                drawSharedStone: ps.editTool === 'shared' ? drawSharedStone : null,
                canPlaceAt: (r, c) => canLand(ps.board[r][c])
            };
            if (ps.editModeEnabled) {
                if (ps.isHoverValid && ps.editTool === 'seal')
                    drawSeal(ctx, ps.PADDING + hc * ps.CELL_SIZE, ps.PADDING + (ps.BOARD_SIZE - 1 - hr) * ps.CELL_SIZE, ps.CELL_SIZE, true);
                else if (ps.isHoverValid && ps.editTool.startsWith('mirror'))
                    drawMirror(hr, hc, ps.editTool.slice(-2), true);
                else d.hoverPreviewStone(ctx, hr, hc, ps.board, ps.PADDING, ps.CELL_SIZE, hoverOptions);
            } else if (ps.isHoverValid && !ps.waitingScoreConfirm && !ps.hoverCapture
                && (ps.tryPlayMode || (!ps.gameOver && ps.isMyTurn)) && canClick(ps.board[hr]?.[hc])) {
                const paths = [];
                const points = ps.board[hr][hc] === MINE ? [{ row: hr, col: hc }]
                    : familyDestinations(ps.board, hr, hc, paths);
                if (paths.length) drawReflectionPaths(paths, stoneRadius);
                for (const { row, col } of points) {
                    if (ps.board[row][col] === MINE) {
                        const cx = ps.PADDING + col * ps.CELL_SIZE;
                        const cy = ps.PADDING + (ps.BOARD_SIZE - 1 - row) * ps.CELL_SIZE;
                        R().stoneDanger.drawRing(ctx, cx, cy, stoneRadius, '#d62828', ps.CELL_SIZE * 0.055);
                    } else d.hoverPreviewStone(ctx, row, col, ps.board, ps.PADDING, ps.CELL_SIZE, hoverOptions);
                }
            }
            if (ps.showEstimateActive && ps.cachedLiveBoard && ps.cachedTerritory) {
                const scoringBoard = ps.board.map(row => row.map(v => (v === SEAL || v === mirrorRules.MIRROR || MIRRORS[v]) ? 0 : v));
                d.estimateOverlay(ctx, scoringBoard, ps.BOARD_SIZE, ps.PADDING, ps.CELL_SIZE, ps.cachedLiveBoard, ps.cachedTerritory);
            }
        }

        function bridgeBensonInfo(bd) {
            const RT = window.QiWeiqiSquarePageRuntime;
            const size = ps.BOARD_SIZE;
            return RT.bensonAliveGrid({
                width: size,
                height: size,
                getNeighbors: (r, c) => getBridgeNeighbors(bd, r, c),
                isValid: (r, c) => bd[r][c] !== BRIDGE,
                get: (r, c) => bd[r][c]
            });
        }
        function bridgeBensonRemoveDead(srcBoard) {
            const size = ps.BOARD_SIZE;
            const copy = (b) => QiSquareWeiqiCanvas.deepCopyBoard(b);
            const benson = bridgeBensonInfo(srcBoard);
            let live = copy(srcBoard);
            let changed = true;
            while (changed) {
                changed = false;
                const cleaned = familyRemoveDeadAndDying(live);
                for (let r = 0; r < size; r++) {
                    for (let c = 0; c < size; c++) {
                        const v = srcBoard[r][c];
                        if (benson.alive[r][c] && (v === 1 || v === 2) && cleaned[r][c] !== v) {
                            cleaned[r][c] = v;
                            changed = true;
                        }
                    }
                }
                live = cleaned;
            }
            return live;
        }
        function bridgeBensonTerritory(liveBoard) {
            const size = ps.BOARD_SIZE;
            const territory = assignTerritoryWithBridgeGraph(liveBoard, size);
            const secure = bridgeBensonInfo(liveBoard);
            for (let r = 0; r < size; r++) {
                for (let c = 0; c < size; c++) {
                    if (liveBoard[r][c] === 0 && secure.territory[r][c]) territory[r][c] = secure.territory[r][c];
                }
            }
            return territory;
        }

        const domPage = { turnDisplay, scoreTitle, scoreBoard, leadInfo, scoreConfirmPanel, scoreConfirmText, komiInfo: document.getElementById('komiInfo'), canvas, ctx, boardMarkSelect, colorStatus };
        const standard = R().weiqiScoringHooks(true, { boardSize: () => ps.BOARD_SIZE });
        const blocked = R().weiqiScoringHooks(true, {
            boardSize: () => ps.BOARD_SIZE,
            isPassable: v => v !== HOLE && v !== NEUTRAL,
            bensonAlive: (b, n) => R().bensonAliveWithHoles(b, n, (r,c) => b[r][c] === HOLE || b[r][c] === NEUTRAL)
        });
        const bridgeScore = { removeDeadAndDying: bridgeBensonRemoveDead, assignTerritoryWithRange: bridgeBensonTerritory };
        const familyScore = {
            removeDeadAndDying: familyRemoveDeadAndDying,
            assignTerritoryWithRange: live => assignTerritoryWithBridgeGraph(live, ps.BOARD_SIZE, {
                isPassable: v => v !== HOLE && v !== BRIDGE && v !== MINE && v !== NEUTRAL && v !== SHARED
            })
        };
        function scoringHooks() {
            switch (ps.subGameId) {
                case 'bridge-weiqi': case 'flyover-weiqi': return bridgeScore;
                case 'hole-weiqi': case 'neutral-stone-weiqi': case 'shared-stone-weiqi': return blocked;
                case 'family-weiqi': return familyScore;
                default: return standard;
            }
        }
        const page = QiWeiqiSquarePageRuntime.create(ps, domPage, {
            enableEditBoard: true,
            supportsHoleStyle: true,
            editTools: config.editTools,
            recordDownloadPrefix, minLib, maxWeakLiberties: 2, gameType, roomId, roomPassword, isMouseDevice,
            // 全家福围棋不适用「黑贴白xxx点(黑yyy点和棋)」双段格式（洞/桥/中立子/雷为随机生成），保持单段
            komiInfoText: (p) => `黑贴白${p.KOMI}点`,
            canPlaceAt: (r, c) => canLand(ps.board[r][c]),
            tryPlaceStone: familyTryPlaceStone, drawBoard: familyDrawBoard,
            removeDeadAndDying: src => scoringHooks().removeDeadAndDying(
                src.map(row => row.map(v => v === SEAL || v === mirrorRules.MIRROR ? 0 : v))),
            assignTerritoryWithRange: live => scoringHooks().assignTerritoryWithRange(live),
            rebuildLiveReplayFromMoveCoords: familyRebuildLiveReplayFromMoveCoords,
            enterReplayMode(data) {
                const built = familyBuildReplayFromImportData(data);
                ps.replayBoards = built.replayBoards; ps.replayMarkers = built.replayMarkers; ps.replayStepPlayers = built.replayStepPlayers;
                ps.replayTotalSteps = built.replayTotalSteps; ps.replayMode = true;
                const slider = document.getElementById('replaySlider'); slider.max = ps.replayTotalSteps;
                page.setReplayStep(ps.replayTotalSteps);
                page.updateReplayUI();
            }
        });

        const tryPlayMoveInner = page.tryPlayMove.bind(page);
        function familyTryPlayMove(row, col) {
            if (ps.board[row][col] === MINE) {
                const playerVal = ps.tryPlayCurrentPlayer;
                const nb = QiSquareWeiqiCanvas.deepCopyBoard(ps.board);
                nb[row][col] = 0;
                if (ps.tryPlayStep < ps.tryPlayTotalSteps) {
                    ps.tryPlayBoards.length = ps.tryPlayStep + 1;
                    ps.tryPlayMarkers.length = ps.tryPlayStep + 1;
                }
                ps.tryPlayBoards.push(QiSquareWeiqiCanvas.deepCopyBoard(nb));
                ps.tryPlayMarkers.push([{ row, col, color: playerVal }]);
                ps.tryPlayTotalSteps = ps.tryPlayBoards.length - 1;
                ps.tryPlayStep = ps.tryPlayTotalSteps;
                ps.tryPlayCurrentPlayer = 3 - ps.tryPlayCurrentPlayer;
                ps.board = nb;
                ps.lastMoveMarkers = [{ row, col, color: playerVal }];
                const slider = document.getElementById('replaySlider');
                slider.max = ps.tryPlayTotalSteps;
                slider.value = ps.tryPlayStep;
                page.updateTryPlayDisplay();
                if (ps.showEstimateActive) page.showEstimate();
                else drawBoard();
                return true;
            }
            return tryPlayMoveInner(row, col);
        }
        function familyCommitMove(row, col) {
            if (ps.gameOver || !ps.isMyTurn) return false;
            const v = ps.board[row][col];
            if (!canClick(v)) return false;
            ps.ws.send(JSON.stringify({ type: 'move', row, col }));
            return true;
        }

        const { mobileTwoStepPlacing, clearMobileMovePreview, drawBoard, updateTurn, showEstimate, clearEstimate,
            showScoreConfirm, hideScoreConfirm, enterReplayMode, exitReplayMode, setReplayStep, updateReplayUI, enterTryPlay, exitTryPlay,
            setTryPlayStep, updateTryPlayDisplay, applyLiveViewBoard, updateLiveReplayPanelUI, setLiveViewStep, connectWebSocket, initBoardArray,
            updateBoardGeometry, syncState: syncStateBase, getClosestIntersection, canvasCoordsFromClient,
            applyUserBoardMark, updateEditModeUI, clearEditModeUi } = page;

        function syncState(state) {
            ps.gameStarted = (state.numberOfHands || 1) > 1;
            syncStateBase(state);
            updateEditModeUI();
        }

        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
            roomId, gameType, pageState: ps, drawBoard, exitTryPlay, enterTryPlay, setTryPlayStep, setReplayStep, setLiveViewStep,
            getWs: () => ps.ws, getBoardSize: () => ps.BOARD_SIZE, setBoardSize: (n) => { ps.BOARD_SIZE = n; },
            getKomi: () => ps.KOMI, setKomi: (n) => { ps.KOMI = n; },
            // 可落子点数 = N² − 洞数 − 两类桥数 − 禁入点数（全家福为逐格随机生成，按当前盘实计；限时默认值等用）
            getTotalPoints: () => {
                const n = ps.BOARD_SIZE;
                if (['hole-weiqi', 'bridge-weiqi', 'flyover-weiqi'].includes(ps.subGameId))
                    return n * n - Math.floor(0.083 * n * n);
                if (ps.subGameId !== 'family-weiqi') return n * n;
                let specials = 0;
                const bd = ps.board;
                if (Array.isArray(bd)) {
                    for (const row of bd) {
                        if (!Array.isArray(row)) continue;
                        for (const v of row) if (v === HOLE || v === BRIDGE || v === FLYOVER || v === FORBIDDEN) specials++;
                    }
                }
                return ps.BOARD_SIZE * ps.BOARD_SIZE - specials;
            },
            getBoard: () => ps.board.map(row => row.map(c => (c === 1 || c === 2 ? c : 0))), setBoard: (b) => { ps.board = b; },
            getSlots: () => ps.slots, setSlots: (s) => { ps.slots = s; }, getMySlot: () => ps.mySlot, setMySlot: (s) => { ps.mySlot = s; },
            getGameOver: () => ps.gameOver, setGameOver: (v) => { ps.gameOver = v; }, getWinner: () => ps.winner, setWinner: (w) => { ps.winner = w; },
            getReplayMode: () => ps.replayMode, getShowEstimateActive: () => ps.showEstimateActive, setShowEstimateActive: (v) => { ps.showEstimateActive = v; },
            getWaitingScoreConfirm: () => ps.waitingScoreConfirm, setWaitingScoreConfirm: (v) => { ps.waitingScoreConfirm = v; },
            getIRejected: () => ps.iRejected, setIRejected: (v) => { ps.iRejected = v; },
            colorStatus, scoreTitle, turnDisplay, syncState, updateBoardGeometry,
            initBoardArray, exitReplayMode, clearEstimate, hideScoreConfirm, showEstimate, clearMobileMovePreview,
            downloadRecord: data => QiSquareWeiqiCanvas.downloadWeiqiJsonRecord(data, names.get(ps.subGameId)),
            enterReplayMode, updateTurn, updateReplayUI, showScoreConfirm, isMouseDevice, standardWeiqiMatchTime,
            boardSeatOverlay: true,
            onNewGameStarted() {
                clearEditModeUi();
            },
            onBoardSizeChanged(msg) { syncState(msg); }
        });
        const subGameSelect = document.getElementById('subGameSelect');
        const toolsById = {
            'hole-weiqi': ['hole'], 'bridge-weiqi': ['bridge'], 'flyover-weiqi': ['flyover'],
            'neutral-stone-weiqi': ['neutral'], 'shared-stone-weiqi': ['shared'],
            'mirror-weiqi': ['mirrorUL', 'mirrorDL', 'mirrorUR', 'mirrorDR'], 'seal-weiqi': ['seal']
        };
        function syncSubGameControls() {
            const id = ps.subGameId;
            if (subGameSelect) {
                subGameSelect.value = id;
                window.QiRoomGameSwitcher?.syncSettingsSelect(subGameSelect);
            }
            const title = document.getElementById('rulesTitle');
            const body = document.getElementById('rulesBody');
            if (title) title.textContent = names.get(id);
            if (body) body.innerHTML = descriptions[id];
            // 单独的立交桥和公共子沿用桥、中立子的盘面编码，全家福需要同时区分两类。
            ps.editToolValueMap.flyover = id === 'flyover-weiqi' ? BRIDGE : FLYOVER;
            ps.editToolValueMap.shared = id === 'shared-stone-weiqi' ? NEUTRAL : SHARED;
            const edit = document.getElementById('editToolSelect');
            if (edit) {
                const allowed = ['empty', 'black', 'white', ...(toolsById[id] || [])];
                for (const o of edit.options) o.hidden = id !== 'family-weiqi' && !allowed.includes(o.value);
                if (edit.selectedOptions[0]?.hidden) edit.value = 'empty';
                edit.dispatchEvent(new Event('change'));
            }
        }
        if (subGameSelect) {
            subGameSelect.replaceChildren(...games.map(g => new Option(g.name, g.id)));
            subGameSelect.hidden = false;
            subGameSelect.style.display = 'inline-block';
            subGameSelect.addEventListener('change', () => {
                const next = subGameSelect.value;
                subGameSelect.value = ps.subGameId;
                if (names.has(next) && next !== ps.subGameId && ps.ws?.readyState === 1)
                    ps.ws.send(JSON.stringify({ type: 'setSubGame', subGameId: next }));
            });
        }
        syncSubGameControls();
        if (sealImage && !sealImage.complete) sealImage.addEventListener('load', () => {
            if (ps.board) drawBoard();
        }, { once: true });
        function handleMessage(msg) {
            const state = msg.state || msg;
            const next = state.subGameId || msg.data?.subGameId;
            if (names.has(next) && next !== ps.subGameId) {
                if (ps.tryPlayMode) exitTryPlay();
                if (ps.replayMode) exitReplayMode();
                clearEditModeUi();
                clearMobileMovePreview();
                ps.liveReplayBoards = [];
                ps.userBoardMarks = Object.create(null);
                ps.userStoneMarks = Object.create(null);
                ps.subGameId = next;
                syncSubGameControls();
            }
            if (state.mirrorDirections) ps.mirrorDirections = state.mirrorDirections;
            _weiqiBindings.handleMessage(msg);
            if (msg.type === 'boardSizeChanged') _weiqiBindings.updateRadioStyles();
        }
        const updateRadioStyles = _weiqiBindings.updateRadioStyles;

        let suppressCanvasClickAfterLongMark = false;
        canvas.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            const { x, y } = canvasCoordsFromClient(e.clientX, e.clientY);
            const { row, col } = getClosestIntersection(x, y);
            applyUserBoardMark(row, col);
        });
        const LONG_MARK_MS = 500, LONG_MARK_MOVE_CANCEL = 14;
        let longMarkTimer = null, longMarkStart = null;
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
            const t = e.touches[0], dx = t.clientX - longMarkStart.x, dy = t.clientY - longMarkStart.y;
            if (dx * dx + dy * dy > LONG_MARK_MOVE_CANCEL * LONG_MARK_MOVE_CANCEL) { clearTimeout(longMarkTimer); longMarkTimer = null; }
        }, { passive: true });
        function clearLongMarkTouch() { if (longMarkTimer) { clearTimeout(longMarkTimer); longMarkTimer = null; } longMarkStart = null; }
        canvas.addEventListener('touchend', clearLongMarkTouch);
        canvas.addEventListener('touchcancel', clearLongMarkTouch);

        canvas.addEventListener('click', (e) => {
            if (suppressCanvasClickAfterLongMark) { e.preventDefault(); return; }
            const rect = canvas.getBoundingClientRect(), scale = 600 / rect.width;
            const x = (e.clientX - rect.left) * scale, y = (e.clientY - rect.top) * scale;
            const { row, col } = getClosestIntersection(x, y);
            if (ps.tryPlayMode && ps.replayMode) {
                if (row < 0 || col < 0) { if (mobileTwoStepPlacing()) clearMobileMovePreview(); drawBoard(); return; }
                if (!canClick(ps.board[row][col])) return;
                if (mobileTwoStepPlacing()) {
                    if (ps.hoverRow === row && ps.hoverCol === col && ps.isHoverValid) { clearMobileMovePreview(); familyTryPlayMove(row, col); }
                    else { ps.hoverRow = row; ps.hoverCol = col; ps.isHoverValid = true; drawBoard(); }
                    return;
                }
                familyTryPlayMove(row, col); return;
            }
            if (ps.gameOver || !ps.isMyTurn || ps.waitingScoreConfirm) return;
            if (row < 0 || col < 0) { if (mobileTwoStepPlacing()) clearMobileMovePreview(); drawBoard(); return; }
            if (!canClick(ps.board[row][col])) return;
            if (mobileTwoStepPlacing()) {
                if (ps.hoverRow === row && ps.hoverCol === col && ps.isHoverValid) { clearMobileMovePreview(); familyCommitMove(row, col); drawBoard(); }
                else { ps.hoverRow = row; ps.hoverCol = col; ps.isHoverValid = true; drawBoard(); }
                return;
            }
            familyCommitMove(row, col);
        });

        if (isMouseDevice) {
            canvas.addEventListener('mousemove', (e) => {
                if (ps.editModeEnabled) return; // 编辑悬停由公共逻辑处理
                if (ps.waitingScoreConfirm) {
                    if (ps.isHoverValid) { ps.isHoverValid = false; ps.hoverRow = -1; ps.hoverCol = -1; drawBoard(); }
                    return;
                }
                const rect = canvas.getBoundingClientRect(), scale = 600 / rect.width;
                const x = (e.clientX - rect.left) * scale, y = (e.clientY - rect.top) * scale;
                const { row, col } = getClosestIntersection(x, y);
                ps.hoverRow = row; ps.hoverCol = col;
                ps.isHoverValid = canClick(ps.board[row]?.[col]);
                drawBoard();
            });
            canvas.addEventListener('mouseleave', () => {
                if (!ps.waitingScoreConfirm) { ps.isHoverValid = false; ps.hoverRow = -1; ps.hoverCol = -1; drawBoard(); }
            });
        }

        if (scoreConfirmYes) {
            scoreConfirmYes.onclick = () => { ps.ws.send(JSON.stringify({ type: 'scoreResponse', accept: true })); hideScoreConfirm(); };
            scoreConfirmNo.onclick = () => {
                ps.iRejected = true;
                ps.ws.send(JSON.stringify({ type: 'scoreResponse', accept: false }));
                hideScoreConfirm();
                if (ps.showEstimateActive) { ps.showEstimateActive = false; clearEstimate(); }
                ps.waitingScoreConfirm = false;
            };
        }
        connectWebSocket(handleMessage);
        })();
    }
};
})();
