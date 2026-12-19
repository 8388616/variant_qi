window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins['family-weiqi'] = (() => {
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

return {
    shell: {
        "title": "全家福围棋",
        "rulesHtml": "基本规则同围棋。<br /><br />开局时各点独立随机生成，洞、雷和镜子各占5%，中立子、公共子、普通桥和立交桥各占2.5%。<br />落子后，依次提掉无气的中立子、对方棋子、公共子、己方棋子。每一步提子后重新判断气。<br /><strong>洞：</strong> 不可落子、不可被提、不提供气。<br /><strong>中立子、公共子：</strong> 不可落子、可被提、不提供气。<br /><strong>桥：</strong> 不可落子、不可被提，左右与上下各自连通。<br /><strong>立交桥：</strong> 不可落子、不可被提，上下左右任意两个方向相通。<br /><strong>雷：</strong> 占据交叉点本身提供一气。第一次选择在雷上「落子」无效（等同于虚着），但会消除雷；该手仍有最后落子标记。之后该点可正常落子。<br /><strong>镜子：</strong> 四种朝向等概率。镜子提供气，可直接落子覆盖。落子后向上下左右发出光线，遇正面镜子转向，背面穿过。首次反射后再走与来程相同的距离，途中可继续反射。光线能穿过雷、禁入点、桥和立交桥，遇棋子（含中立子、公共子）或洞即止。反射终点为空点或镜子时同时落子并清除该处镜子，为雷时只清雷，其余情况不落子。所有落子完成后统一提子。<br /><strong>禁入点（仅编辑）：</strong> 红叉处不可落子，但提供气，数点时视为空点。<br />",
        "defaultKomiText": "黑贴白4.75点",
        "boardSizeMin": 7,
        "boardSizeMax": 21,
        "defaultBoardSize": 19,
        "minLib": 1,
        "recordDownloadPrefix": "全家福围棋",
        "standardWeiqiMatchTime": true,
        "features": {
            "showEstimate": true,
            "woodTexture": true,
            "editBoard": true,
            "compoundPalette": false,
            "zoomScroll": false
        },
        drawEditToolIcon(ctx, tool, x, y, cellSize) {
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
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "全家福围棋";
        var minLib = config.minLib != null ? config.minLib : 1;
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;

        (function () {
const ps = {
            BOARD_SIZE: 19, KOMI: 4.75, PADDING: 0, CELL_SIZE: 0, numberOfHands: 1, currentPlayer: 1,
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

        const HOLE = -1, BRIDGE = -2, MINE = -3, FORBIDDEN = -5, FLYOVER = -6, NEUTRAL = 10000, SHARED = 10001;
        // 镜子方向直接保存在盘面中，与镜子围棋的编辑值、棋谱方向一致。
        const MIRRORS = { '-40': 'UL', '-41': 'DL', '-42': 'UR', '-43': 'DR' };
        const mirrorValues = Object.keys(MIRRORS).map(Number);
        const canLand = v => v === 0 || !!MIRRORS[v];
        const vectors = { U: [1, 0], D: [-1, 0], L: [0, -1], R: [0, 1] };
        const opposite = { U: 'D', D: 'U', L: 'R', R: 'L' };

        // 四条光路均读取落子前的盘面。首面正向镜决定剩余距离，后续镜子只转向。
        function familyDestinations(board, row, col, paths) {
            const size = board.length;
            const points = new Map([[row * size + col, { row, col }]]);
            for (const initial of Object.keys(vectors)) {
                const path = paths ? [[row, col]] : null;
                let r = row, c = col, travel = initial, distance = 0, remaining = null;
                while (true) {
                    const [dr, dc] = vectors[travel];
                    r += dr;
                    c += dc;
                    const v = board[r]?.[c];
                    if (v == null || v === HOLE || v === NEUTRAL || v === SHARED || v === 1 || v === 2) break;
                    if (remaining === null) distance++;
                    else if (--remaining === 0) {
                        // 即使终点本身是正向镜也不再转向。雷只清除，不落子。
                        if (canLand(v) || v === MINE) {
                            points.set(r * size + c, { row: r, col: c });
                            if (path) {
                                path.push([r, c]);
                                paths.push(path);
                            }
                        }
                        break;
                    }
                    const direction = MIRRORS[v], incoming = opposite[travel];
                    if (!direction?.includes(incoming)) continue;
                    if (remaining === null) remaining = distance;
                    path?.push([r, c]);
                    travel = direction[0] === incoming ? direction[1] : direction[0];
                }
            }
            return [...points.values()];
        }

        function applyMirrors(board, initialPosition) {
            for (const entry of initialPosition || []) {
                if (typeof entry !== 'string' || entry[0] !== 'J') continue;
                const match = /^J(\d+),(\d+),(UL|DL|UR|DR)$/.exec(entry);
                if (!match || +match[1] >= board.length || +match[2] >= board.length)
                    throw new Error('镜子初始位置须为 J行,列,方向（UL/DL/UR/DR）');
                board[+match[1]][+match[2]] = mirrorValues.find(v => MIRRORS[v] === match[3]);
            }
        }
        const canClick = v => canLand(v) || v === MINE;
        const drawSharedStone = QiSquareWeiqiCanvas.createCachedPieceDrawer(
            ctx, QiSquareWeiqiCanvas.DEFAULT_CANVAS_SIZE, QiSquareWeiqiCanvas.paintSharedStone);
        const isMouseDevice = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
        const R = () => QiWeiqiSquarePageRuntime;
        const inBounds = (r, c) => r >= 0 && r < ps.BOARD_SIZE && c >= 0 && c < ps.BOARD_SIZE;

        function getBridgeNeighbors(board, row, col) {
            return R().bridgeNeighbors(board, row, col);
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
                    if (canLand(nv) || nv === MINE || nv === FORBIDDEN) return true;
                }
            }
            return false;
        }
        function removeFamilyGroup(board, row, col, color) {
            const g = collectGroup(board, row, col, color);
            for (const [r, c] of g) board[r][c] = 0;
        }
        function familyTryPlaceStone(boardBefore, row, col, playerVal) {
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
            // 本手所有棋子同时落下，再按全家福的顺序逐类提子。
            const neighbors = stones.flatMap(p => getBridgeNeighbors(board, p.row, p.col));
            for (const color of [NEUTRAL, 3 - playerVal, SHARED]) {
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
                if (row[c] === FORBIDDEN || MIRRORS[row[c]]) row[c] = 0;
            }
            return b;
        }

        function familyRebuildLiveReplayFromMoveCoords(moveCoords) {
            const syncedLen = ps.liveReplayBoards.length - 1;
            const mcs = moveCoords || [];
            if (syncedLen >= 0 && mcs.length > syncedLen) {
                if (applyLiveReplayIncremental(mcs)) return;
            }
            const ob = ps.liveOpeningBoard;
            const dc = QiSquareWeiqiCanvas.deepCopyBoard;
            let curBoard = ob ? dc(ob) : QiSquareWeiqiCanvas.initBoardArray(ps.BOARD_SIZE);
            const liveReplayBoards = [dc(curBoard)];
            const liveReplayMarkers = [[]];
            const liveReplayStepPlayers = [0];
            for (const move of moveCoords || []) {
                const playerVal = move.player === 'player1' ? 1 : 2;
                liveReplayStepPlayers.push(playerVal);
                if (move.type === 'move') {
                    const newBoard = familyTryPlaceStone(curBoard, move.row, move.col, playerVal);
                    if (newBoard) curBoard = newBoard;
                    liveReplayBoards.push(dc(curBoard));
                    liveReplayMarkers.push(newBoard?.moveMarkers || []);
                } else if (move.type === 'pass') {
                    liveReplayBoards.push(dc(curBoard));
                    liveReplayMarkers.push([]);
                } else if (move.type === 'mineHit') {
                    curBoard = dc(curBoard);
                    if (curBoard[move.row][move.col] === MINE) curBoard[move.row][move.col] = 0;
                    liveReplayBoards.push(dc(curBoard));
                    liveReplayMarkers.push([{ row: move.row, col: move.col, color: playerVal }]);
                }
            }
            ps.liveReplayBoards = liveReplayBoards;
            ps.liveReplayMarkers = liveReplayMarkers;
            ps.liveReplayStepPlayers = liveReplayStepPlayers;
        }

        function applyLiveReplayIncremental(moveCoords) {
            const startLen = ps.liveReplayBoards.length - 1;
            const mcs = moveCoords || [];
            if (mcs.length <= startLen) return true;
            const dc = QiSquareWeiqiCanvas.deepCopyBoard;
            let curBoard = dc(ps.liveReplayBoards[ps.liveReplayBoards.length - 1]);
            for (let i = startLen; i < mcs.length; i++) {
                const move = mcs[i];
                const playerVal = move.player === 'player1' ? 1 : 2;
                ps.liveReplayStepPlayers.push(playerVal);
                if (move.type === 'move') {
                    const newBoard = familyTryPlaceStone(curBoard, move.row, move.col, playerVal);
                    if (newBoard) curBoard = newBoard;
                    ps.liveReplayBoards.push(dc(curBoard));
                    ps.liveReplayMarkers.push(newBoard?.moveMarkers || []);
                } else if (move.type === 'pass') {
                    ps.liveReplayBoards.push(dc(curBoard));
                    ps.liveReplayMarkers.push([]);
                } else if (move.type === 'mineHit') {
                    curBoard = dc(curBoard);
                    if (curBoard[move.row][move.col] === MINE) curBoard[move.row][move.col] = 0;
                    ps.liveReplayBoards.push(dc(curBoard));
                    ps.liveReplayMarkers.push([{ row: move.row, col: move.col, color: playerVal }]);
                } else { return false; }
            }
            return true;
        }

        function familyBuildReplayFromImportData(data) {
            const dc = QiSquareWeiqiCanvas.deepCopyBoard;
            let curBoard = QiSquareWeiqiCanvas.initBoardArray(ps.BOARD_SIZE);
            const boardSize = curBoard.length;
            if (data.initialPosition && Array.isArray(data.initialPosition)) {
                R().applyInitialPositionCompact(curBoard, boardSize, data.initialPosition, { extraValues: { F: FLYOVER, X: FORBIDDEN, S: SHARED } });
                applyMirrors(curBoard, data.initialPosition);
            }
            const replayBoards = [dc(curBoard)];
            const replayMarkers = [[]];
            const replayStepPlayers = [0];
            for (const move of (data.moves || [])) {
                const playerVal = move.player === 'player1' ? 1 : 2;
                replayStepPlayers.push(playerVal);
                if (move.type === 'move') {
                    const newBoard = familyTryPlaceStone(curBoard, move.row, move.col, playerVal);
                    if (newBoard) curBoard = newBoard;
                    replayBoards.push(dc(curBoard));
                    replayMarkers.push(newBoard?.moveMarkers || []);
                } else if (move.type === 'pass') {
                    replayBoards.push(dc(curBoard));
                    replayMarkers.push([]);
                } else if (move.type === 'mineHit') {
                    curBoard = dc(curBoard);
                    if (curBoard[move.row][move.col] === MINE) curBoard[move.row][move.col] = 0;
                    replayBoards.push(dc(curBoard));
                    replayMarkers.push([{ row: move.row, col: move.col, color: playerVal }]);
                }
            }
            return {
                replayBoards,
                replayMarkers,
                replayStepPlayers,
                replayTotalSteps: replayBoards.length - 1
            };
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
                    if (ps.board[r][c] === BRIDGE)
                        R().drawBridge(r, c, ctx, ps.PADDING, ps.CELL_SIZE, ps.BOARD_SIZE);
                    else if (ps.board[r][c] === FLYOVER)
                        R().drawFlyover(r, c, ctx, ps.PADDING, ps.CELL_SIZE, ps.BOARD_SIZE);
                    else if (ps.board[r][c] === FORBIDDEN)
                        R().drawForbiddenPoint(r, c, ctx, ps.PADDING, ps.CELL_SIZE, ps.BOARD_SIZE);
                    else if (ps.board[r][c] === NEUTRAL)
                        R().drawNeutralStone(r, c, ctx, ps.PADDING, ps.CELL_SIZE, ps.BOARD_SIZE);
                    else if (ps.board[r][c] === SHARED)
                        drawSharedStone(ps.PADDING + c * ps.CELL_SIZE, ps.PADDING + (ps.BOARD_SIZE - 1 - r) * ps.CELL_SIZE, ps.CELL_SIZE * 0.44);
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
                if (ps.isHoverValid && ps.editTool.startsWith('mirror'))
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
                const scoringBoard = ps.board.map(row => row.map(v => MIRRORS[v] ? 0 : v));
                d.estimateOverlay(ctx, scoringBoard, ps.BOARD_SIZE, ps.PADDING, ps.CELL_SIZE, ps.cachedLiveBoard, ps.cachedTerritory);
            }
        }

        const domPage = { turnDisplay, scoreTitle, scoreBoard, leadInfo, scoreConfirmPanel, scoreConfirmText, komiInfo: document.getElementById('komiInfo'), canvas, ctx, boardMarkSelect, colorStatus };
        const pageHolder = {};
        const page = QiWeiqiSquarePageRuntime.create(ps, domPage, {
            enableEditBoard: true,
            supportsHoleStyle: true,
            editTools: config.editTools,
            recordDownloadPrefix, minLib, maxWeakLiberties: 2, gameType, roomId, roomPassword, isMouseDevice,
            // 全家福围棋不适用「黑贴白xxx点(黑yyy点和棋)」双段格式（洞/桥/中立子/雷为随机生成），保持单段
            komiInfoText: (p) => `黑贴白${p.KOMI}点`,
            canPlaceAt: (r, c) => canLand(ps.board[r][c]),
            tryPlaceStone: familyTryPlaceStone, drawBoard: familyDrawBoard,
            removeDeadAndDying: (src) => familyRemoveDeadAndDying(src),
            assignTerritoryWithRange: (live) => assignTerritoryWithBridgeGraph(live, ps.BOARD_SIZE, { isPassable: (v) => v !== HOLE && v !== BRIDGE && v !== MINE && v !== NEUTRAL && v !== SHARED }),
            rebuildLiveReplayFromMoveCoords: familyRebuildLiveReplayFromMoveCoords,
            enterReplayMode(data) {
                const built = familyBuildReplayFromImportData(data);
                ps.replayBoards = built.replayBoards; ps.replayMarkers = built.replayMarkers; ps.replayStepPlayers = built.replayStepPlayers;
                ps.replayTotalSteps = built.replayTotalSteps; ps.replayMode = true;
                const slider = document.getElementById('replaySlider'); slider.max = ps.replayTotalSteps;
                const p = pageHolder.page; if (p) { p.setReplayStep(ps.replayTotalSteps); p.updateReplayUI(); }
            }
        });
        pageHolder.page = page;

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

        const { mobileTwoStepPlacing, clearMobileMovePreview, drawBoard, updateTurn, showEstimate, clearEstimate, downloadRecord,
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
            initBoardArray, exitReplayMode, clearEstimate, hideScoreConfirm, showEstimate, clearMobileMovePreview, downloadRecord,
            enterReplayMode, updateTurn, updateReplayUI, showScoreConfirm, isMouseDevice, standardWeiqiMatchTime,
            boardSeatOverlay: true,
            onNewGameStarted() {
                clearEditModeUi();
            },
            onBoardSizeChanged(msg) { syncState(msg); }
        });
        function handleMessage(msg) {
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
