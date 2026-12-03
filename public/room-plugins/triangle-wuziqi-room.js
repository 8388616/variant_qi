window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins["triangle-wuziqi"] = {
    shell: {
        "title": "三角五子棋",
        "rulesHtml": "基本规则同标准五子棋。<br /><br />采用三角棋盘。<br /><br />",
        "defaultKomiText": "无禁手",
        "boardSizeMin": 9,
        "boardSizeMax": 31,
        "defaultBoardSize": 19,
        "minLib": 1,
        "recordDownloadPrefix": "三角五子棋",
        "standardWeiqiMatchTime": true,
        "features": {
            "woodTexture": true,
            "editBoard": true,
            "transparentCanvas": true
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
        ]
    },
    mount: function (ctx) {
        var gameType = ctx.gameType;
        var roomId = ctx.roomId;
        var roomPassword = ctx.roomPassword || null;
        var config = ctx.config || {};
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "三角五子棋";
        var minLib = config.minLib != null ? config.minLib : 1;
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;


        (function () {
let ROWS = 19;
        const BASE_WIDTH = 500;
        const CENTER_X_REF = 300;
        const ROWS_REF = 27;
        let DX, DY, TOP_Y, CENTER_X, PADDING;

        function gridCornersFromParams(rows, dx, dy, topY, centerX) {
            const rMax = rows - 1;
            const A = { x: centerX, y: topY };
            const leftX = centerX - (rMax * dx) / 2;
            const B = { x: leftX, y: topY + rMax * dy };
            const C = { x: leftX + rMax * dx, y: topY + rMax * dy };
            return { A, B, C };
        }
        function outwardExpandTriangle(A, B, C, margin) {
            const cx = (A.x + B.x + C.x) / 3;
            const cy = (A.y + B.y + C.y) / 3;
            const expand = (P) => {
                const vx = P.x - cx, vy = P.y - cy;
                const len = Math.hypot(vx, vy);
                return { x: P.x + (vx / len) * margin, y: P.y + (vy / len) * margin };
            };
            return { outerA: expand(A), outerB: expand(B), outerC: expand(C) };
        }
        const dxRef = BASE_WIDTH / (ROWS_REF - 1);
        const dyRef = (Math.sqrt(3) / 2) * dxRef;
        const totalHRef = dyRef * (ROWS_REF - 1);
        const topYRef = (600 - totalHRef) / 2;
        const { A: refGridA, B: refGridB, C: refGridC } = gridCornersFromParams(ROWS_REF, dxRef, dyRef, topYRef, CENTER_X_REF);
        const { outerA: FIXED_OUTER_A, outerB: FIXED_OUTER_B, outerC: FIXED_OUTER_C } = outwardExpandTriangle(refGridA, refGridB, refGridC, 45);
        const TRI_CENTROID = {
            x: (FIXED_OUTER_A.x + FIXED_OUTER_B.x + FIXED_OUTER_C.x) / 3,
            y: (FIXED_OUTER_A.y + FIXED_OUTER_B.y + FIXED_OUTER_C.y) / 3
        };
        const k27 = Math.hypot(refGridA.x - TRI_CENTROID.x, refGridA.y - TRI_CENTROID.y)
            / Math.hypot(FIXED_OUTER_A.x - TRI_CENTROID.x, FIXED_OUTER_A.y - TRI_CENTROID.y);

        function updateBoardGeometry() {
            PADDING = 50.4 - 0.2 * ROWS;
            let factor = k27 * (45 / PADDING);
            if (factor > 1) factor = 1;
            const G = TRI_CENTROID;
            const innerFromOuter = (O) => ({ x: G.x + factor * (O.x - G.x), y: G.y + factor * (O.y - G.y) });
            const innerA = innerFromOuter(FIXED_OUTER_A);
            const innerB = innerFromOuter(FIXED_OUTER_B);
            const innerC = innerFromOuter(FIXED_OUTER_C);
            DX = (innerC.x - innerB.x) / (ROWS - 1);
            DY = (innerB.y - innerA.y) / (ROWS - 1);
            TOP_Y = innerA.y;
            CENTER_X = innerA.x;
        }
        updateBoardGeometry();

        function initBoardArray(rows) {
            return Array(rows).fill().map((_, r) => Array(r + 1).fill(0));
        }
        function isValidCoord(r, c) {
            return r >= 0 && r < ROWS && c >= 0 && c <= r;
        }
        function triCoordToPixel(r, c) {
            // 对称三角：r=0 为顶点（上），r=ROWS-1 为底边（下），与三角围棋一致
            const y = TOP_Y + r * DY;
            const leftX = CENTER_X - (r * DX) / 2;
            const x = leftX + c * DX;
            return { x, y };
        }
        /** 点在多边形内判定（ray casting，顶点按 {x,y} 数组） */
        function pointInPolygon(px, py, verts) {
            let inside = false;
            for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
                const xi = verts[i].x, yi = verts[i].y;
                const xj = verts[j].x, yj = verts[j].y;
                if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) {
                    inside = !inside;
                }
            }
            return inside;
        }

        function getClosestIntersection(px, py) {
            // 点在三角棋盘区域之外时返回无效（-1）：避免正方形画布内的外部点击吸附到邻近格点
            if (!pointInPolygon(px, py, [FIXED_OUTER_A, FIXED_OUTER_B, FIXED_OUTER_C])) {
                return { row: -1, col: -1 };
            }
            let minDist = Infinity;
            let bestR = -1;
            let bestC = -1;
            for (let r = 0; r < ROWS; r++) {
                for (let c = 0; c <= r; c++) {
                    const p = triCoordToPixel(r, c);
                    const dist = Math.hypot(px - p.x, py - p.y);
                    if (dist < minDist) {
                        minDist = dist;
                        bestR = r;
                        bestC = c;
                    }
                }
            }
            return { row: bestR, col: bestC };
        }
        function checkFiveInRow(board, row, col, colorVal) {
            if (!isValidCoord(row, col) || board[row][col] !== colorVal) return false;
            const axes = [[0, 1], [1, 0], [1, 1]];
            for (const [dr, dc] of axes) {
                let count = 1;
                for (let step = 1; step < 5; step++) {
                    const nr = row + dr * step;
                    const nc = col + dc * step;
                    if (!isValidCoord(nr, nc) || board[nr][nc] !== colorVal) break;
                    count++;
                }
                for (let step = 1; step < 5; step++) {
                    const nr = row - dr * step;
                    const nc = col - dc * step;
                    if (!isValidCoord(nr, nc) || board[nr][nc] !== colorVal) break;
                    count++;
                }
                if (count >= 5) return true;
            }
            return false;
        }
        function isBoardFull(board) {
            for (let r = 0; r < ROWS; r++) for (let c = 0; c <= r; c++) if (board[r][c] === 0) return false;
            return true;
        }

let board = initBoardArray(ROWS);
        let numberOfHands = 1;
        let currentPlayer = 1;
        let mySlot = null;
        let gameOver = false;
        let winner = null;
        let recordResultText = null;     // 终局结果原文（棋谱记录；导入棋谱以记录为准）
        let lastMoveMarkers = [];
        let ws;
        let isMyTurn = false;
        let slots = { player1: false, player2: false };
        let matchTime = null;
        let reconnectTimer = null;
        let showMoveNumbers = false;
        let moveLog = [];
        let matchStarted = false;

        let replayMode = false;
        let replayBoards = [];
        let replayMarkers = [];
        let replayStepPlayers = [];
        let replayStep = 0;
        let replayTotalSteps = 0;
        let tryPlayMode = false;
        let tryPlayBaseStep = 0;
        let tryPlayBasePlayer = 1;
        let tryPlayBoards = [];
        let tryPlayMarkers = [];
        let tryPlayCurrentPlayer = 1;
        let tryPlayStep = 0;
        let tryPlayTotalSteps = 0;
        let tryPlayFromLive = false;
        let tryPlayFromLiveStep = null;
        let liveReplayBoards = [];
        let liveReplayMarkers = [];
        let liveReplayStepPlayers = [];
        let liveViewStep = 0;
        let liveFollowLatest = true;
        let userBoardMarks = Object.create(null);
        let userStoneMarks = Object.create(null);   // 子层：棋子上的标记
        if (typeof QiWeiqiSquarePageRuntime !== 'undefined' && QiWeiqiSquarePageRuntime.bindActiveUserBoardMarks) QiWeiqiSquarePageRuntime.bindActiveUserBoardMarks(userBoardMarks, userStoneMarks);
        let hoverR = -1, hoverC = -1, isHoverValid = false;

        const canvas = document.getElementById('goBoard');
        const dpr = window.devicePixelRatio || 1;
        canvas.width = 600 * dpr;
        canvas.height = 600 * dpr;
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const turnDisplay = document.getElementById('turnDisplay');
        const colorStatus = document.getElementById('colorStatus');
const scoreTitle = document.getElementById('scoreTitle');
        const scoreBoard = document.getElementById('scoreBoard');
        const leadInfo = document.getElementById('leadInfo');
        const boardMarkSelect = document.getElementById('boardMarkSelect');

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

        const isMouseDevice = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
        function mobileTwoStepPlacing() { return !isMouseDevice && ROWS > 9; }
        function clearMobileMovePreview() { hoverR = -1; hoverC = -1; isHoverValid = false; }
        function deepCopyBoard(src) { return src.map(row => row.slice()); }

        function computeStoneNumbers() {
            const nums = Array(ROWS).fill().map((_, r) => Array(r + 1).fill(0));
            if (replayMode && tryPlayMode) {
                for (let i = 1; i <= tryPlayStep; i++) {
                    const m = tryPlayMarkers[i] && tryPlayMarkers[i][0];
                    if (m && isValidCoord(m.row, m.col) && board[m.row][m.col] !== 0) nums[m.row][m.col] = i;
                }
            } else if (replayMode) {
                for (let i = 1; i <= replayStep; i++) {
                    const m = replayMarkers[i] && replayMarkers[i][0];
                    if (m && isValidCoord(m.row, m.col) && board[m.row][m.col] !== 0) nums[m.row][m.col] = i;
                }
            } else if (liveReplayBoards.length && liveViewStep < liveReplayBoards.length - 1) {
                for (let i = 1; i <= liveViewStep; i++) {
                    const m = liveReplayMarkers[i] && liveReplayMarkers[i][0];
                    if (m && isValidCoord(m.row, m.col) && board[m.row][m.col] !== 0) nums[m.row][m.col] = i;
                }
            } else {
                for (let i = 0; i < moveLog.length; i++) {
                    const m = moveLog[i];
                    if (m && isValidCoord(m.row, m.col) && board[m.row][m.col] !== 0) nums[m.row][m.col] = i + 1;
                }
            }
            return nums;
        }
        function rightEdgeLabel(r) { return r < 26 ? String.fromCharCode(65 + r) : String(r + 1); }

        function drawBoard() {
            ctx.clearRect(0, 0, 600, 600);
            ctx.save();
            // 木质外框与 weiqi 统一：无阴影、背景 #fdcc90、边线 #3a281c 0.5px
            ctx.shadowBlur = 0;
            ctx.shadowOffsetY = 0;
            ctx.fillStyle = QiSquareWeiqiCanvas.getWoodFill(ctx, canvas) || '#fdcc90';
            ctx.strokeStyle = '#3a281c';
            ctx.lineWidth = 0.5;
            const cornerRadius = 3;
            (function drawRoundedTriangle(vertices, radius, skipStroke) {
                const startPoints = [], endPoints = [];
                for (let i = 0; i < 3; i++) {
                    const curr = vertices[i];
                    const prev = vertices[(i - 1 + 3) % 3];
                    const next = vertices[(i + 1) % 3];
                    const v1 = { x: prev.x - curr.x, y: prev.y - curr.y };
                    const v2 = { x: next.x - curr.x, y: next.y - curr.y };
                    const len1 = Math.hypot(v1.x, v1.y);
                    const len2 = Math.hypot(v2.x, v2.y);
                    startPoints.push({ x: curr.x + (v1.x / len1) * radius, y: curr.y + (v1.y / len1) * radius });
                    endPoints.push({ x: curr.x + (v2.x / len2) * radius, y: curr.y + (v2.y / len2) * radius });
                }
                ctx.beginPath();
                ctx.moveTo(endPoints[2].x, endPoints[2].y);
                for (let i = 0; i < 3; i++) ctx.arcTo(vertices[i].x, vertices[i].y, endPoints[i].x, endPoints[i].y, radius);
                ctx.closePath();
                ctx.fill();
                if (!skipStroke) ctx.stroke();
            })([FIXED_OUTER_A, FIXED_OUTER_B, FIXED_OUTER_C], cornerRadius, false);
            ctx.restore();

            ctx.lineWidth = 1.2;
            ctx.strokeStyle = '#3a281c';
            for (let r = 0; r < ROWS; r++) {
                const a = triCoordToPixel(r, 0), b = triCoordToPixel(r, r);
                ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
            }
            for (let c = 0; c < ROWS; c++) {
                const a = triCoordToPixel(c, c), b = triCoordToPixel(ROWS - 1, c);
                ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
            }
            for (let s = 0; s < ROWS; s++) {
                const a = triCoordToPixel(s, 0), b = triCoordToPixel(ROWS - 1, ROWS - 1 - s);
                ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
            }

            ctx.font = `bold ${16.4 - 0.2 * ROWS}px Arial`;
            ctx.fillStyle = '#3a281c';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            for (let r = 0; r < ROWS; r++) {
                // 左坐标自下而上递增（r=0 为顶点、行号取 ROWS-r），与三角围棋一致
                const p = triCoordToPixel(r, 0);
                ctx.fillText((ROWS - r).toString(), p.x - (17.4 - 0.2 * ROWS), p.y);
            }
            for (let r = 0; r < ROWS; r++) {
                const p = triCoordToPixel(r, r);
                ctx.fillText(rightEdgeLabel(r), p.x + (17.4 - 0.2 * ROWS), p.y);
            }

            const stoneRadius = DX * 0.42;
            for (let r = 0; r < ROWS; r++) for (let c = 0; c <= r; c++) {
                const val = board[r][c];
                if (!val) continue;
                const p = triCoordToPixel(r, c);
                ctx.save();
                ctx.shadowBlur = 6;
                ctx.shadowColor = QiSquareWeiqiCanvas.stoneShadowColor();
                ctx.shadowOffsetY = 2;
                const grad = ctx.createRadialGradient(p.x - 3, p.y - 3, stoneRadius * 0.2, p.x, p.y, stoneRadius * 1.2);
                if (val === 1) {
                    grad.addColorStop(0, '#444'); grad.addColorStop(0.6, '#222'); grad.addColorStop(1, QiSquareWeiqiCanvas.stoneRimColor('#111', '#222'));
                } else {
                    grad.addColorStop(0, '#fff'); grad.addColorStop(0.5, '#eee'); grad.addColorStop(1, QiSquareWeiqiCanvas.stoneRimColor('#aaa', '#eee'));
                }
                ctx.beginPath(); QiSquareWeiqiCanvas.traceStoneOutline(ctx, p.x, p.y, stoneRadius, undefined, val);
                ctx.fillStyle = grad; ctx.fill(); ctx.restore();
            }

            if (showMoveNumbers) {
                const nums = computeStoneNumbers();
                for (let r = 0; r < ROWS; r++) for (let c = 0; c <= r; c++) {
                    if (!(nums[r][c] > 0) || board[r][c] === 0) continue;
                    const p = triCoordToPixel(r, c);
                    const numStr = String(nums[r][c]);
                    const fontSize = Math.max(8, Math.floor(DX * (numStr.length >= 3 ? 0.28 : 0.36)));
                    ctx.font = `bold ${fontSize}px Arial`;
                    ctx.fillStyle = board[r][c] === 1 ? '#fff' : '#000';
                    ctx.fillText(numStr, p.x, p.y + 1);
                }
            }

            for (const m of lastMoveMarkers) {
                if (!isValidCoord(m.row, m.col)) continue;
                const p = triCoordToPixel(m.row, m.col);
                const l = DX * 0.34;
                QiSquareWeiqiCanvas.draw.lastMoveMarkerUpper(ctx, p.x, p.y, stoneRadius, l, m.color);
            }

            for (const key of Object.keys(userBoardMarks)) {
                const [r, c] = key.split(',').map(Number);
                if (!isValidCoord(r, c)) continue;
                if (QiSquareWeiqiCanvas.isStoneCellValue(board[r][c])) continue;   // 被棋子盖住：保留不画
                const ch = userBoardMarks[key];
                const p = triCoordToPixel(r, c);
                QiSquareWeiqiCanvas.draw.boardMarkGap(ctx, p.x, p.y, DX);   // 留白：擦出圆洞/重铺木纹（替代实心圆底）
                const fontPx = DX * (ch === '🚩' ? 0.47 : 0.52);
                ctx.font = `bold ${fontPx}px "Segoe UI", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
                ctx.fillStyle = '#3a281c';
                ctx.fillText(ch, p.x, p.y + 1);
            }
            {
                const stoneMarks = visibleStoneMarks();
                for (const key of Object.keys(stoneMarks || {})) {
                    const [r, c] = key.split(',').map(Number);
                    if (!isValidCoord(r, c)) continue;
                    const v = board[r][c];
                    if (!QiSquareWeiqiCanvas.isStoneCellValue(v)) continue;
                    const p = triCoordToPixel(r, c);
                    QiSquareWeiqiCanvas.draw.boardMarkGlyph(ctx, p.x, p.y, DX, stoneMarks[key], v === 2 ? 'dark' : 'light');
                }
            }

            const editCb = document.getElementById('editModeCheckbox');
            const editSel = document.getElementById('editToolSelect');
            const editing = !!(editCb && editCb.checked);
            const canHover = editing || tryPlayMode || (!gameOver && isMyTurn);
            if ((isMouseDevice || mobileTwoStepPlacing()) && canHover && isHoverValid && hoverR >= 0 && hoverC >= 0 && (editing || board[hoverR][hoverC] === 0)) {
                let hoverColor = null;
                if (editing) {
                    const t = (editSel && editSel.value) || 'empty';
                    if (t === 'white') hoverColor = '#fff';
                    else if (t === 'black') hoverColor = '#222';
                    else if (t !== 'empty') hoverColor = '#666';
                } else if (tryPlayMode) hoverColor = tryPlayCurrentPlayer === 1 ? '#222' : '#fff';
                else hoverColor = mySlot === 'player1' ? '#222' : '#fff';
                if (hoverColor) {
                    const p = triCoordToPixel(hoverR, hoverC);
                    ctx.globalAlpha = 0.45;
                    ctx.beginPath();
                    // 悬停预览与棋子同径（与三角围棋一致）
                    QiSquareWeiqiCanvas.traceStoneOutline(ctx, p.x, p.y, stoneRadius, undefined, hoverColor === '#fff' ? 2 : 1);
                    ctx.fillStyle = hoverColor;
                    ctx.fill();
                    ctx.globalAlpha = 1.0;
                }
            }
        }

        function updateTurn() {
            scoreTitle.innerText = gameOver ? QiWeiqiSquarePageRuntime.gameResultTitleText({ recordResultText, winner }) : '　';
            scoreBoard.innerText = '　';
            leadInfo.innerText = '　';
            if (replayMode) {
                isMyTurn = false;
                if (replayStep === 0) turnDisplay.innerText = '初始局面';
                else turnDisplay.innerText = `${replayStepPlayers[replayStep] === 1 ? '⚫' : '⚪'} 第${replayStep}手`;
                drawBoard();
                return;
            }
            const liveTotal = liveReplayBoards.length > 0 ? liveReplayBoards.length - 1 : 0;
            if (liveReplayBoards.length > 0 && liveViewStep < liveTotal) {
                isMyTurn = false;
                turnDisplay.innerText = liveViewStep === 0 ? '初始局面' : `${liveReplayStepPlayers[liveViewStep] === 1 ? '⚫' : '⚪'} 第${liveViewStep}手`;
                drawBoard();
                return;
            }
            if (gameOver) {
                isMyTurn = false;
                turnDisplay.innerText = '对局结束';
                drawBoard();
                return;
            }
            if (!matchStarted) {
                isMyTurn = false;
                turnDisplay.innerText = QiWeiqiSquarePageRuntime.waitingSeatTurnText(slots, mySlot);
                drawBoard();
                return;
            }
            const lastHand = Math.max(0, numberOfHands - 1);
            if (lastHand === 0) {
                turnDisplay.innerText = '初始局面';
            } else {
                const lastPlayer = currentPlayer === 1 ? 2 : 1;
                turnDisplay.innerText = `${lastPlayer === 1 ? '⚫' : '⚪'} 第${lastHand}手`;
            }
            isMyTurn = (mySlot === 'player1' && currentPlayer === 1) || (mySlot === 'player2' && currentPlayer === 2);
            drawBoard();
        }

        function setReplayStep(step) {
            clearMobileMovePreview();
            step = Math.max(0, Math.min(step, replayTotalSteps));
            replayStep = step;
            board = deepCopyBoard(replayBoards[step]);
            lastMoveMarkers = replayMarkers[step].map(m => ({ ...m }));
            document.getElementById('replaySlider').value = step;
            document.getElementById('replayStepDisplay').innerText = `${step} / ${replayTotalSteps}`;
            updateTurn();
        }
        function enterReplayMode(data) {
            const bs = data.boardSize != null ? Number(data.boardSize) : ROWS;
            const moves = (data.moves || []).map(raw => {
                if (typeof raw === 'string') {
                    const player = raw[0] === 'B' ? 'player1' : 'player2';
                    if (raw.length >= 2 && raw[1] === 'p') return { type: 'pass', player };
                    const coords = raw.substring(1).split(',').map(Number);
                    return { type: 'move', player, row: coords[0], col: coords[1] };
                }
                return raw;
            });
            if (bs !== ROWS) {
                ROWS = bs;
                updateBoardGeometry();
                document.getElementById('boardSizeSelect').value = String(bs);
            }
            let cur = initBoardArray(ROWS);
            replayBoards = [deepCopyBoard(cur)];
            replayMarkers = [[]];
            replayStepPlayers = [0];
            let trailingPass = 0;
            for (const m of moves) {
                if (!m) continue;
                const pv = m.player === 'player1' ? 1 : 2;
                if (m.type === 'pass') {
                    trailingPass++;
                    replayBoards.push(deepCopyBoard(cur));
                    replayMarkers.push([]);
                    replayStepPlayers.push(pv);
                    if (trailingPass >= 2) break;
                    continue;
                }
                trailingPass = 0;
                if (!isValidCoord(m.row, m.col) || cur[m.row][m.col] !== 0) continue;
                cur[m.row][m.col] = pv;
                replayBoards.push(deepCopyBoard(cur));
                replayMarkers.push([{ row: m.row, col: m.col, color: pv }]);
                replayStepPlayers.push(pv);
            }
            replayTotalSteps = replayBoards.length - 1;
            replayMode = true;
            document.getElementById('replaySlider').max = replayTotalSteps;
            setReplayStep(replayTotalSteps);
            updateReplayUI();
        }
        function exitReplayMode() {
            replayMode = false;
            tryPlayMode = false;
            replayBoards = []; replayMarkers = []; replayStepPlayers = [];
            replayStep = 0; replayTotalSteps = 0;
            tryPlayBoards = []; tryPlayMarkers = [];
            tryPlayStep = 0; tryPlayTotalSteps = 0;
            updateReplayUI();
        }
        function enterTryPlay() {
            tryPlayMode = true;
            tryPlayBaseStep = replayStep;
            tryPlayBoards = [deepCopyBoard(board)];
            tryPlayMarkers = [lastMoveMarkers.map(m => ({ ...m }))];
            const _fromLive = !replayMode;
            const _RT = typeof QiWeiqiSquarePageRuntime !== 'undefined' ? QiWeiqiSquarePageRuntime : null;
            const _startPlayer = _RT && _RT.resolveTryPlaySideToMove
                ? _RT.resolveTryPlaySideToMove({
                    fromLive: _fromLive,
                    replayStep,
                    replayStepPlayers,
                    liveViewStep,
                    liveReplayStepPlayers,
                    liveReplayBoardsLength: (liveReplayBoards && liveReplayBoards.length) || 0,
                    currentPlayer
                })
                : (replayStep > 0 ? (3 - replayStepPlayers[replayStep]) : ((currentPlayer === 1 || currentPlayer === 2) ? currentPlayer : 1));
            tryPlayBasePlayer = _startPlayer;
            tryPlayCurrentPlayer = _startPlayer;
            // 与公共 enterTryPlay 一致：从直播局面进入试下时挂 replayMode 脚手架。
            // 点击/绘制均以 replayMode && tryPlayMode 判断，缺了它试下点击无反应
            if (_fromLive) {
                tryPlayFromLive = true;
                tryPlayFromLiveStep = liveViewStep || 0;
                replayMode = true;
                replayBoards = [deepCopyBoard(board)];
                replayMarkers = [(lastMoveMarkers || []).map(m => ({ ...m }))];
                replayStepPlayers = [tryPlayCurrentPlayer === 1 ? 2 : 1];
                replayStep = 0;
                replayTotalSteps = 0;
            } else {
                tryPlayFromLive = false;
            }
            tryPlayStep = 0;
            tryPlayTotalSteps = 0;
            const slider = document.getElementById('replaySlider');
            slider.min = 0; slider.max = 0; slider.value = 0;
            updateTryPlayDisplay();
            updateReplayUI();
        }
        function exitTryPlay() {
            // 与公共 exitTryPlay 一致：从直播进入试下的要退回直播局面，而不是走打谱 setReplayStep
            const fromLive = !!tryPlayFromLive;
            const savedLiveStep = tryPlayFromLiveStep != null ? tryPlayFromLiveStep : liveViewStep;
            const snapBoard = fromLive && tryPlayBoards.length > 0 ? deepCopyBoard(tryPlayBoards[0]) : null;
            const snapMarkers = fromLive && tryPlayMarkers.length > 0 && tryPlayMarkers[0]
                ? tryPlayMarkers[0].map(m => ({ ...m }))
                : [];
            tryPlayMode = false;
            tryPlayFromLive = false;
            tryPlayFromLiveStep = null;
            tryPlayBoards = []; tryPlayMarkers = [];
            tryPlayStep = 0; tryPlayTotalSteps = 0;
            const slider = document.getElementById('replaySlider');
            slider.min = 0;
            if (fromLive) {
                replayMode = false;
                replayBoards = [];
                replayMarkers = [];
                replayStepPlayers = [];
                replayStep = 0;
                replayTotalSteps = 0;
                if (snapBoard) {
                    board = snapBoard;
                    lastMoveMarkers = snapMarkers;
                    if (liveReplayBoards.length > 0) {
                        const step = Math.min(Math.max(0, savedLiveStep), liveReplayBoards.length - 1);
                        liveReplayBoards[step] = deepCopyBoard(snapBoard);
                        if (!liveReplayMarkers[step]) liveReplayMarkers[step] = [];
                        liveReplayMarkers[step] = snapMarkers.map(m => ({ ...m }));
                        liveViewStep = step;
                    } else {
                        liveReplayBoards = [deepCopyBoard(snapBoard)];
                        liveReplayMarkers = [snapMarkers.map(m => ({ ...m }))];
                        liveReplayStepPlayers = [0];
                        liveViewStep = 0;
                    }
                } else {
                    applyLiveViewBoard();
                }
                updateLiveReplayPanelUI();
                updateTurn();
            } else {
                slider.max = replayTotalSteps;
                setReplayStep(tryPlayBaseStep);
            }
            updateReplayUI();
        }
        function tryPlayMove(row, col) {
            if (board[row][col] !== 0) return false;
            const pv = tryPlayCurrentPlayer;
            const nb = deepCopyBoard(board);
            nb[row][col] = pv;
            if (tryPlayStep < tryPlayTotalSteps) {
                tryPlayBoards.length = tryPlayStep + 1;
                tryPlayMarkers.length = tryPlayStep + 1;
            }
            tryPlayBoards.push(deepCopyBoard(nb));
            tryPlayMarkers.push([{ row, col, color: pv }]);
            tryPlayTotalSteps = tryPlayBoards.length - 1;
            tryPlayStep = tryPlayTotalSteps;
            tryPlayCurrentPlayer = 3 - tryPlayCurrentPlayer;
            board = deepCopyBoard(nb);
            lastMoveMarkers = [{ row, col, color: pv }];
            if (checkFiveInRow(board, row, col, pv)) {
                gameOver = true;
                winner = pv === 1 ? 'player1' : 'player2';
            } else if (isBoardFull(board)) {
                gameOver = true;
                winner = 'draw';
            } else {
                gameOver = false;
                winner = null;
            }
            const slider = document.getElementById('replaySlider');
            slider.max = tryPlayTotalSteps;
            slider.value = tryPlayStep;
            updateTryPlayDisplay();
            drawBoard();
            return true;
        }
        /** 试下：虚着一手（棋盘不变、本步无落子标记），供公共的「虚着」按钮调用 */
        function tryPlayPass() {
            if (!tryPlayMode) return false;
            if (tryPlayStep < tryPlayTotalSteps) {
                tryPlayBoards.length = tryPlayStep + 1;
                tryPlayMarkers.length = tryPlayStep + 1;
            }
            tryPlayBoards.push(deepCopyBoard(board));
            tryPlayMarkers.push([]);
            tryPlayTotalSteps = tryPlayBoards.length - 1;
            tryPlayStep = tryPlayTotalSteps;
            tryPlayCurrentPlayer = 3 - tryPlayCurrentPlayer;
            // 本步无落子：与 setTryPlayStep 落到该步时的效果一致
            lastMoveMarkers = [];
            const slider = document.getElementById('replaySlider');
            slider.max = tryPlayTotalSteps;
            slider.value = tryPlayStep;
            updateTryPlayDisplay();
            drawBoard();
            return true;
        }
        function setTryPlayStep(step) {
            step = Math.max(0, Math.min(step, tryPlayTotalSteps));
            tryPlayStep = step;
            board = deepCopyBoard(tryPlayBoards[step]);
            lastMoveMarkers = tryPlayMarkers[step].map(m => ({ ...m }));
            const basePlayer = (tryPlayBasePlayer === 1 || tryPlayBasePlayer === 2)
                ? tryPlayBasePlayer
                : (tryPlayBaseStep === 0 ? 1 : (3 - replayStepPlayers[tryPlayBaseStep]));
            tryPlayCurrentPlayer = step % 2 === 0 ? basePlayer : (3 - basePlayer);
            document.getElementById('replaySlider').value = step;
            updateTryPlayDisplay();
            drawBoard();
        }
        function updateTryPlayDisplay() {
            if (!tryPlayMode) return;
            document.getElementById('replayStepDisplay').innerText = `试下 ${tryPlayStep} / ${tryPlayTotalSteps}`;
            turnDisplay.innerText = `${tryPlayCurrentPlayer === 1 ? '⚫' : '⚪'} 试下`;
        }
        function updateReplayUI() {
            const gameButtonIds = ['passBtn', 'undoBtn', 'resignBtn', 'drawBtn'];
            const replayPanel = document.getElementById('replayPanel');
            const tryPlayBtn = document.getElementById('tryPlayBtn');
            const isPlayer = !!mySlot;
            const started = !!(matchStarted || (matchTime && matchTime.settings));
            const showMatchButtons = isPlayer && started && !replayMode;
            for (const id of gameButtonIds) document.getElementById(id).style.display = showMatchButtons ? '' : 'none';
            replayPanel.style.display = '';
            tryPlayBtn.style.display = showMatchButtons ? 'none' : '';
            tryPlayBtn.innerText = tryPlayMode ? '试下结束' : '试下';
            updateRecordButtons();
        }
        function rebuildLiveReplayFromMoveCoords(moveCoords, openingBoard) {
            liveReplayBoards = [];
            liveReplayMarkers = [];
            liveReplayStepPlayers = [0];
            let cur = initBoardArray(ROWS);
            if (openingBoard && Array.isArray(openingBoard) && Array.isArray(openingBoard[0])
                && openingBoard.length === cur.length && openingBoard[0].length === cur[0].length)
                cur = deepCopyBoard(openingBoard);
            liveReplayBoards.push(deepCopyBoard(cur));
            liveReplayMarkers.push([]);
            for (const m of (moveCoords || [])) {
                const pv = m.player === 'player1' ? 1 : 2;
                liveReplayStepPlayers.push(pv);
                if (m.type !== 'move' || !isValidCoord(m.row, m.col) || cur[m.row][m.col] !== 0) {
                    liveReplayBoards.push(deepCopyBoard(cur));
                    liveReplayMarkers.push([]);
                    continue;
                }
                cur[m.row][m.col] = pv;
                liveReplayBoards.push(deepCopyBoard(cur));
                liveReplayMarkers.push([{ row: m.row, col: m.col, color: pv }]);
            }
        }
        function applyLiveReplayIncremental(moveCoords) {
            const startLen = liveReplayBoards.length - 1;
            const mcs = moveCoords || [];
            if (mcs.length <= startLen) return true;
            let cur = deepCopyBoard(liveReplayBoards[liveReplayBoards.length - 1]);
            for (let i = startLen; i < mcs.length; i++) {
                const m = mcs[i];
                const pv = m.player === 'player1' ? 1 : 2;
                liveReplayStepPlayers.push(pv);
                if (m.type !== 'move' || !isValidCoord(m.row, m.col) || cur[m.row][m.col] !== 0) {
                    liveReplayBoards.push(deepCopyBoard(cur));
                    liveReplayMarkers.push([]);
                    continue;
                }
                cur[m.row][m.col] = pv;
                liveReplayBoards.push(deepCopyBoard(cur));
                liveReplayMarkers.push([{ row: m.row, col: m.col, color: pv }]);
            }
            return true;
        }

        function syncLiveReplayFromState(state) {
            const mcs = state.moveCoords || [];
            const syncedLen = liveReplayBoards.length - 1;
            if (syncedLen >= 0 && mcs.length > syncedLen) {
                if (applyLiveReplayIncremental(mcs)) return;
            }
            rebuildLiveReplayFromMoveCoords(mcs, state.initialBoard);
        }
        function applyLiveViewBoard() {
            if (!liveReplayBoards.length) { board = initBoardArray(ROWS); lastMoveMarkers = []; return; }
            liveViewStep = Math.max(0, Math.min(liveViewStep, liveReplayBoards.length - 1));
            board = deepCopyBoard(liveReplayBoards[liveViewStep]);
            lastMoveMarkers = liveReplayMarkers[liveViewStep].map(m => ({ ...m }));
        }
        function updateLiveReplayPanelUI() {
            if (replayMode) return;
            const total = Math.max(0, liveReplayBoards.length - 1);
            const slider = document.getElementById('replaySlider');
            slider.min = 0; slider.max = total; slider.value = liveViewStep;
            document.getElementById('replayStepDisplay').innerText = `${liveViewStep} / ${total}`;
        }
        function setLiveViewStep(step) {
            if (replayMode) return;
            const total = Math.max(0, liveReplayBoards.length - 1);
            liveViewStep = Math.max(0, Math.min(step, total));
            liveFollowLatest = liveViewStep >= total;
            applyLiveViewBoard();
            updateLiveReplayPanelUI();
            updateTurn();
        }
        function commitMove(row, col) {
            if (gameOver || !isMyTurn) return false;
            if (!isValidCoord(row, col) || board[row][col] !== 0) return false;
            ws.send(JSON.stringify({ type: 'move', row, col }));
            return true;
        }

        function syncState(state) {
            clearMobileMovePreview();
            if (state.boardSize && state.boardSize !== ROWS) {
                ROWS = state.boardSize;
                board = initBoardArray(ROWS);
                updateBoardGeometry();
                document.getElementById('boardSizeSelect').value = String(ROWS);
            }
            numberOfHands = state.numberOfHands || 1;
            currentPlayer = state.currentPlayer;
            gameOver = state.gameOver || false;
            winner = state.winner || null;
            if (state.recordResultText !== undefined) recordResultText = state.recordResultText || null;
            else if (state.gameOver === false) recordResultText = null;
            matchStarted = !!state.matchStarted;
            matchTime = state.matchTime || null;
            if (state.moveCoords) moveLog = state.moveCoords.map(m => m.type === 'move' ? { row: m.row, col: m.col } : null);
            if (state.slots) slots = state.slots;

            if (!replayMode) {
                const prevTotal = Math.max(0, liveReplayBoards.length - 1);
                const wasAtEnd = liveFollowLatest || liveViewStep >= prevTotal;
                syncLiveReplayFromState(state);
                const newTotal = Math.max(0, liveReplayBoards.length - 1);
                if (newTotal === 0) { liveViewStep = 0; liveFollowLatest = true; }
                else if (wasAtEnd) { liveViewStep = newTotal; liveFollowLatest = true; }
                else liveViewStep = Math.min(liveViewStep, newTotal);
                if (!tryPlayMode) {
                    applyLiveViewBoard();
                    updateLiveReplayPanelUI();
                }
            } else if (!tryPlayMode) {
                board = state.board;
                lastMoveMarkers = state.lastMoveMarkers || [];
            }

            const hasAnyStone = board.some(row => row.some(v => v !== 0));
            const hasPlayer = slots.player1 || slots.player2;
            const sizeSelect = document.getElementById('boardSizeSelect');
            window.QiRoomGameSwitcher.syncSettingsSelect(sizeSelect);
            updateTurn();
            updateReplayUI();
        }

        let updateRecordButtons = () => {};
        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
            roomId, gameType,
            pageState: {
                get mySlot() { return mySlot; }, set mySlot(v) { mySlot = v; },
                get slots() { return slots; }, set slots(v) { slots = v; },
                get isMyTurn() { return isMyTurn; }, set isMyTurn(v) { isMyTurn = v; },
                get gameOver() { return gameOver; }, set gameOver(v) { gameOver = v; },
                get waitingScoreConfirm() { return false; }, set waitingScoreConfirm(_) {},
                get showEstimateActive() { return false; }, set showEstimateActive(_) {},
                get replayMode() { return replayMode; }, set replayMode(v) { replayMode = v; },
                get tryPlayMode() { return tryPlayMode; }, set tryPlayMode(v) { tryPlayMode = v; },
                get tryPlayStep() { return tryPlayStep; }, set tryPlayStep(v) { tryPlayStep = v; },
                get replayStep() { return replayStep; }, set replayStep(v) { replayStep = v; },
                get liveViewStep() { return liveViewStep; }, set liveViewStep(v) { liveViewStep = v; },
                get ws() { return ws; }, set ws(v) { ws = v; },
                get showMoveNumbers() { return showMoveNumbers; }, set showMoveNumbers(v) { showMoveNumbers = v; },
                get matchTime() { return matchTime; }, set matchTime(v) { matchTime = v || null; },
                get matchStarted() { return matchStarted; }, set matchStarted(v) { matchStarted = !!v; }
            },
            drawBoard,
            exitTryPlay,
            enterTryPlay,
            setTryPlayStep,
            tryPlayPass,
            setReplayStep,
            setLiveViewStep,
            getWs: () => ws,
            recordPointToCanvas: (row, col) => ({ ...triCoordToPixel(row, col), cell: DX, size: 600 }),
            getBoardSize: () => ROWS,
            setBoardSize: (n) => { ROWS = n; },
            getKomi: () => 0,
            setKomi: () => {},
            getBoard: () => board,
            setBoard: (b) => { board = b; },
            getSlots: () => slots,
            setSlots: (s) => { slots = s; },
            getMySlot: () => mySlot,
            setMySlot: (s) => { mySlot = s; },
            getGameOver: () => gameOver,
            setGameOver: (v) => { gameOver = v; },
            getWinner: () => winner,
            setWinner: (w) => { winner = w; },
            getReplayMode: () => replayMode,
            getShowEstimateActive: () => false,
            setShowEstimateActive: () => {},
            getWaitingScoreConfirm: () => false,
            setWaitingScoreConfirm: () => {},
            getIRejected: () => false,
            setIRejected: () => {},
            colorStatus, scoreTitle, turnDisplay, syncState, updateBoardGeometry, initBoardArray, exitReplayMode,
            clearEstimate: () => {}, hideScoreConfirm: () => {}, showEstimate: () => {},
            clearMobileMovePreview,
            downloadRecord: (data) => QiSquareWeiqiCanvas.downloadWeiqiJsonRecord(data, recordDownloadPrefix),
            enterReplayMode,
            updateTurn,
            updateReplayUI,   // 传给公共 bindings：座位/限时变化时回调它同步按钮显隐
            showScoreConfirm: () => {},
            standardWeiqiMatchTime,
            boardSeatOverlay: true,
            seatOverlayShape: 'triangle'
        });
        const handleMessage = _weiqiBindings.handleMessage;
        updateRecordButtons = _weiqiBindings.updateRecordButtons;

        function canvasCoordsFromClient(clientX, clientY) {
            const rect = canvas.getBoundingClientRect();
            const scale = 600 / rect.width;
            return { x: (clientX - rect.left) * scale, y: (clientY - rect.top) * scale };
        }
        function visibleStoneMarks(create = false) {
            const snapshot = tryPlayMode ? tryPlayBoards[tryPlayStep]
                : replayMode ? replayBoards[replayStep]
                : liveViewStep < liveReplayBoards.length - 1 ? liveReplayBoards[liveViewStep] : null;
            return QiSquareWeiqiCanvas.stoneMarksForSnapshot(userStoneMarks, snapshot, create);
        }

        function applyUserBoardMark(row, col) {
            if (!isValidCoord(row, col)) return;
            const layer = QiSquareWeiqiCanvas.boardMarkCellKind(board[row][col]) === 'stone' ? 'stone' : 'point';
            const v = boardMarkSelect ? boardMarkSelect.value : '?';
            const clear = v === '';
            const key = `${row},${col}`;
            if (QiSquareWeiqiCanvas.toggleUserBoardMark(userBoardMarks, visibleStoneMarks(true), key, layer, clear ? '' : v, clear, false))
                QiSquareWeiqiCanvas.redrawBoardMark(drawBoard);
        }

        let suppressCanvasClickAfterLongMark = false;
        canvas.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            const p = canvasCoordsFromClient(e.clientX, e.clientY);
            const t = getClosestIntersection(p.x, p.y);
            applyUserBoardMark(t.row, t.col);
        });
        const LONG_MARK_MS = 500;
        const LONG_MARK_MOVE_CANCEL = 14;
        let longMarkTimer = null;
        let longMarkStart = null;
        canvas.addEventListener('touchstart', (e) => {
            if (e.touches.length !== 1) return;
            const t = e.touches[0];
            longMarkStart = { x: t.clientX, y: t.clientY };
            longMarkTimer = setTimeout(() => {
                longMarkTimer = null;
                if (!longMarkStart) return;
                const p = canvasCoordsFromClient(longMarkStart.x, longMarkStart.y);
                const ti = getClosestIntersection(p.x, p.y);
                applyUserBoardMark(ti.row, ti.col);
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
        function clearLongMarkTouch() {
            if (longMarkTimer) {
                clearTimeout(longMarkTimer);
                longMarkTimer = null;
            }
            longMarkStart = null;
        }
        canvas.addEventListener('touchend', clearLongMarkTouch);
        canvas.addEventListener('touchcancel', clearLongMarkTouch);

        canvas.addEventListener('click', (e) => {
            if (suppressCanvasClickAfterLongMark) { e.preventDefault(); return; }
            const rect = canvas.getBoundingClientRect();
            const scale = 600 / rect.width;
            const x = (e.clientX - rect.left) * scale;
            const y = (e.clientY - rect.top) * scale;
            const { row, col } = getClosestIntersection(x, y);
            if (tryPlayMode && replayMode) {
                if (row < 0 || col < 0 || !isValidCoord(row, col)) {
                    if (mobileTwoStepPlacing()) clearMobileMovePreview();
                    drawBoard();
                    return;
                }
                if (board[row][col] !== 0) return;
                if (mobileTwoStepPlacing()) {
                    if (hoverR === row && hoverC === col && isHoverValid) {
                        clearMobileMovePreview();
                        tryPlayMove(row, col);
                    } else {
                        hoverR = row; hoverC = col; isHoverValid = true; drawBoard();
                    }
                    return;
                }
                tryPlayMove(row, col);
                return;
            }
            if (gameOver || !isMyTurn) return;
            if (row < 0 || col < 0 || !isValidCoord(row, col)) {
                if (mobileTwoStepPlacing()) clearMobileMovePreview();
                drawBoard();
                return;
            }
            if (board[row][col] !== 0) return;
            if (mobileTwoStepPlacing()) {
                if (hoverR === row && hoverC === col && isHoverValid) {
                    clearMobileMovePreview();
                    commitMove(row, col);
                    drawBoard();
                } else {
                    hoverR = row; hoverC = col; isHoverValid = true; drawBoard();
                }
                return;
            }
            commitMove(row, col);
        });

        if (isMouseDevice) {
            canvas.addEventListener('mousemove', (e) => {
                const rect = canvas.getBoundingClientRect();
                const scale = 600 / rect.width;
                const x = (e.clientX - rect.left) * scale;
                const y = (e.clientY - rect.top) * scale;
                const { row, col } = getClosestIntersection(x, y);
                hoverR = row; hoverC = col;
                const editing = !!(document.getElementById('editModeCheckbox') || {}).checked;
                isHoverValid = row >= 0 && col >= 0 && isValidCoord(row, col) && (editing || board[row][col] === 0);
                drawBoard();
            });
            canvas.addEventListener('mouseleave', () => {
                isHoverValid = false; hoverR = -1; hoverC = -1; drawBoard();
            });
        }

        function connectWebSocket() {
            ws = QiSquareWeiqiCanvas.connectWeiqiRoomWebSocket({
                gameType,
                roomId,
                roomPassword,
                onMessage: handleMessage,
                colorStatus,
                connectWebSocket,
                clearReconnectTimer: () => {
                    if (reconnectTimer) {
                        clearTimeout(reconnectTimer);
                        reconnectTimer = null;
                    }
                },
                getReconnectTimer: () => reconnectTimer,
                setReconnectTimer: (id) => { reconnectTimer = id; }
            });
        }

        /* board edit UI */
        if (typeof QiWeiqiSquarePageRuntime !== 'undefined' && QiWeiqiSquarePageRuntime.installBoardEditUI) {
            const _editPs = {
                get board() { return board; },
                set board(v) { board = v; },
                get gameOver() { return typeof gameOver !== 'undefined' ? gameOver : false; },
                get mySlot() { return typeof mySlot !== 'undefined' ? mySlot : null; },
                get gameStarted() {
                    if (typeof gameStarted !== 'undefined') return !!gameStarted;
                    return (typeof numberOfHands !== 'undefined' ? numberOfHands : 1) > 1;
                },
                set gameStarted(v) { if (typeof gameStarted !== 'undefined') gameStarted = !!v; },
                editModeEnabled: false,
                editTool: 'empty',
                get hoverRow() { return hoverR; },
                set hoverRow(v) { hoverR = v == null ? -1 : v; },
                get hoverCol() { return hoverC; },
                set hoverCol(v) { hoverC = v == null ? -1 : v; },
                get isHoverValid() { return isHoverValid; },
                set isHoverValid(v) { isHoverValid = !!v; },
                get ws() { return typeof ws !== 'undefined' ? ws : null; }
            };
            const _editApi = QiWeiqiSquarePageRuntime.installBoardEditUI({
                ps: _editPs,
                canvas: document.getElementById('goBoard'),
                mode: 'grid2d',
                pickAtClient(clientX, clientY) {
                    if (typeof canvasCoordsFromClient === 'function' && typeof getClosestIntersection === 'function') {
                        const p = canvasCoordsFromClient(clientX, clientY);
                        return getClosestIntersection(p.x, p.y);
                    }
                    if (typeof pickIntersectionAtCanvas === 'function') {
                        const canvasEl = document.getElementById('goBoard');
                        const rect = canvasEl.getBoundingClientRect();
                        const scale = canvasEl.width / rect.width;
                        return pickIntersectionAtCanvas((clientX - rect.left) * scale, (clientY - rect.top) * scale);
                    }
                    return null;
                },
                drawBoard: typeof drawBoard === 'function' ? drawBoard : function () {},
                getBoard() { return board; },
                setBoard(b) { board = b; },
                emptyBoard() { return initBoardArray(ROWS); }
            });
            if (typeof syncState === 'function') {
                const _sync0 = syncState;
                syncState = function (state) {
                    if (state) _editPs.gameStarted = (state.numberOfHands || 1) > 1;
                    _sync0(state);
                    _editApi.updateEditModeUI();
                };
            }
        }

        window.addEventListener('qiStoneAppearanceChanged', drawBoard);
        connectWebSocket();
        })();
    }
};
