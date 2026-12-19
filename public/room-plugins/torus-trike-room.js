window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins['torus-trike'] = {
    shell: {
        "title": "环面围猎棋",
        "rulesHtml": "使用环面棋盘，白先黑后轮流行动。初始时棋盘中心有一枚黑色公共子。<br /><br />"
            + "行动时，可以将公共子沿横线或竖线移动一格或多格至空点上，不得越过棋子。移动到目标点后将棋子变为行动方的颜色<br /><br />"
            + "公共子无路可走时终局。统计公共子及上下左右的棋子的归属，棋子多的一方获胜。<br /><br />",
        "defaultKomiText": "",
        "boardSizeMin": 7,
        "boardSizeMax": 19,
        "defaultBoardSize": 9,
        "recordDownloadPrefix": "环面围猎棋",
        "standardWeiqiMatchTime": true,
        "features": {
            "woodTexture": true,
            "zoomScroll": true,
            "editBoard": true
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
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "环面围猎棋";
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;

        (function () {
// ======================== 环面外观 ========================
        /**
         * 主棋盘区域（含向外半格）之外的深色底色。
         * 主棋盘区域用棋盘原木色（读取 canvas 的 CSS 底色，默认 #fdcc90）。
         * 想微调外围深浅，改这个常量即可。
         */
        const TORUS_OUTER_BG = '#b69368';

        /** 主棋盘区域底色：取 canvas 的 CSS 背景色（--qi-room-board），读取失败退回 #fdcc90 */
        function mainBoardBg() {
            try {
                const el = document.getElementById('goBoard');
                if (el) {
                    const c = getComputedStyle(el).backgroundColor;
                    if (c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)') return c;
                }
            } catch (e) { /* ignore */ }
            return '#fdcc90';
        }

// ======================== 环面几何 ========================
        /**
         * 每方向总网格 n+2s+2 条线（编号 0..n+2s+1），实际画 1..D（D = n+2s），
         * 最外两条不画；主棋盘 = 线 s+1..s+n；每侧细线固定 s = 4 条。
         * 显示线 ℓ 与主棋盘坐标 t 等价 ⟺ ℓ ≡ t+s+1 (mod n)。
         */
        function computeTorusGeometry(n) {
            const s = 4; // 外围每侧固定 4 条线
            const D = n + 2 * s;
            // 额外留出坐标标签间距（参照原围棋：格线与外框之间留白）
            const padding = 475 / D + 20;
            const cellSize = (600 - 2 * padding) / (D - 1);
            return { boardSize: n, side: s, lines: D, padding, cellSize, half: cellSize / 2 };
        }

        /** 循环平移仅改变本地显示原点，不改动实际棋盘坐标。 */
        function wrapTorusCoordinate(value, n) { return ((value % n) + n) % n; }

        function primaryTorusLine(t, n, s, offset) {
            return wrapTorusCoordinate(t + offset + 0.5, n) - 0.5 + s + 1;
        }

        function torusImages(t, n, s, D, offset = 0) {
            const m = primaryTorusLine(t, n, s, offset);
            const out = [];
            // 包含固定外边界处露出一部分的棋子，连续平移时不突然消失。
            for (let k = Math.ceil(-m / n); k <= Math.floor((D + 1 - m) / n); k++)
                out.push(m + k * n);
            return out;
        }

        /** 显示线 ℓ → 环面坐标 */
        function displayLineToTorus(ell, n, s, offset = 0) {
            return wrapTorusCoordinate(Math.round(ell - (s + 1) - offset), n);
        }

        // 每条射线最多走一周，遇到棋子立即停止。同一目标可从两个方向到达。
        const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        function targets(board, pawn) {
            const n = board.length;
            const points = new Set();
            for (const [dr, dc] of directions) {
                for (let i = 1; i < n; i++) {
                    const r = (pawn.row + dr * i + n) % n;
                    const c = (pawn.col + dc * i + n) % n;
                    if (board[r][c]) break;
                    points.add(r * n + c);
                }
            }
            return points;
        }

        function center(n) {
            // 行号自下而上，偶数路取中心四点中的右上点。
            const mid = Math.floor(n / 2);
            return { row: mid, col: mid };
        }

        function localCounts(board, pawn) {
            const n = board.length;
            const counts = [0, 0, 0];
            counts[board[pawn.row][pawn.col]]++;
            for (const [dr, dc] of directions) {
                counts[board[(pawn.row + dr + n) % n][(pawn.col + dc + n) % n]]++;
            }
            return counts;
        }

        function columnImages(t, n, s, D) {
            return torusImages(t, n, s, D, ps.torusOffsetCol);
        }
        const ps = {
            BOARD_SIZE: 9,
            KOMI: 0,
            PADDING: 0,
            CELL_SIZE: 0,
            TORUS: null,
            numberOfHands: 1,
            currentPlayer: 2,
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
            viewCenterY: 300,
            torusOffsetRow: 0,
            torusOffsetCol: 0
        };
        (function initTorusGeometry() {
            ps.TORUS = computeTorusGeometry(ps.BOARD_SIZE);
            ps.PADDING = ps.TORUS.padding;
            ps.CELL_SIZE = ps.TORUS.cellSize;
            ps.board = initialBoard(ps.BOARD_SIZE);
            ps.liveOpeningBoard = null;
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
            return !ps.editModeEnabled && !(o && !o.hidden);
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

        function ensureTorusGeometry() {
            if (!ps.TORUS || ps.TORUS.boardSize !== ps.BOARD_SIZE) {
                ps.TORUS = computeTorusGeometry(ps.BOARD_SIZE);
                ps.torusOffsetRow = 0;
                ps.torusOffsetCol = 0;
            }
            return ps.TORUS;
        }

        /** 显示线 d（1 在底部、D 在顶部）的像素坐标 */
        function lineX(d, g) { return g.padding + (d - 1) * g.cellSize; }
        function lineY(d, g) { return g.padding + (g.lines - d) * g.cellSize; }

        // 手数序号计算（create 后从运行时取得）
        function initialBoard(n) {
            const board = QiSquareWeiqiCanvas.initBoardArray(n);
            const p = center(n);
            board[p.row][p.col] = 1;
            return board;
        }

        function pawnAtView() {
            return ps.lastMoveMarkers[0] || center(ps.BOARD_SIZE);
        }

        function nextColor() {
            return 3 - (ps.lastMoveMarkers[0]?.color || 1);
        }

        // 回放、试下和实战都以当前显示的手数为准。试下第 0 步仍显示原局的起点。
        function previousPawn() {
            if (ps.tryPlayMode && ps.tryPlayStep > 0)
                return ps.tryPlayMarkers[ps.tryPlayStep - 1]?.[0] || center(ps.BOARD_SIZE);
            const live = ps.tryPlayMode ? ps.tryPlayFromLive : !ps.replayMode;
            const step = ps.tryPlayMode ? (live ? ps.tryPlayFromLiveStep : ps.tryPlayBaseStep)
                : (live ? ps.liveViewStep : ps.replayStep);
            const history = live ? ps.liveReplayMarkers : ps.replayMarkers;
            return history[step - 1]?.[0] || center(ps.BOARD_SIZE);
        }

        function canPlaceAt(row, col) {
            return ps.board[row]?.[col] === 0 &&
                targets(ps.board, pawnAtView()).has(row * ps.BOARD_SIZE + col);
        }

        // 公共子直接使用所在点的黑白棋子，只额外绘制中立子的两道斜槽。
        function drawPawnGrooves(x, y, radius, color) {
            const shape = QiSquareWeiqiCanvas.getStoneShape();
            const ring = shape === 'petal-ring' && color === 2;
            const short = shape === 'triangle' || ring;
            const length = radius * (short ? 0.66 : shape === 'four-lobed' || shape === 'petal-ring' ? 0.89 : 1.02);
            const width = radius * 0.106;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(-Math.PI / 4);
            // 白环的中心为空，斜槽移至左上方的环面。
            if (ring) ctx.translate(0, -radius * 0.72);
            for (const offset of [-0.142, 0.142]) {
                const top = radius * offset - width / 2;
                const groove = ctx.createLinearGradient(0, top, 0, top + width);
                groove.addColorStop(0, color === 1 ? '#090909' : '#898989');
                groove.addColorStop(1, color === 1 ? '#555' : '#ccc');
                ctx.beginPath();
                ctx.roundRect(-length / 2, top, length, width, width / 2);
                ctx.fillStyle = groove;
                ctx.fill();
                ctx.strokeStyle = 'rgba(255,255,255,0.5)';
                ctx.lineWidth = width * 0.2;
                ctx.stroke();
            }
            ctx.restore();
        }

        let computeStoneNumbers = () => [];

        function drawBoard() {
            const g = ensureTorusGeometry();
            ps.CELL_SIZE = g.cellSize;
            ps.PADDING = g.padding;
            const n = ps.BOARD_SIZE;
            const s = g.side;
            const D = g.lines;
            const cs = BOARD_VIEW_CS;
            const d = QiSquareWeiqiCanvas.draw;
            d.clear(ctx, cs);
            // 改路数时公共层会先通知新尺寸，随后才同步开局盘。
            const pawn = pawnAtView();
            if (ps.board.length !== n || pawn.row >= n || pawn.col >= n) return;
            const zRaw = ps.viewZoom;
            const z = typeof zRaw === 'number' && zRaw >= 1 ? Math.min(10, zRaw) : 1;
            const vcx = typeof ps.viewCenterX === 'number' ? ps.viewCenterX : cs / 2;
            const vcy = typeof ps.viewCenterY === 'number' ? ps.viewCenterY : cs / 2;
            const useView = z > 1;
            if (useView) {
                ctx.save();
                ctx.translate(cs / 2, cs / 2);
                ctx.scale(z, z);
                ctx.translate(-vcx, -vcy);
            }
            const invZ = useView ? 1 / z : 1;
            const pad = g.padding;
            const cell = g.cellSize;
            const half = g.half;
            const minX = pad - half;
            const maxX = cs - pad + half;
            const colPhase = ps.torusOffsetCol - Math.floor(ps.torusOffsetCol + 0.5);
            const rowPhase = ps.torusOffsetRow - Math.floor(ps.torusOffsetRow + 0.5);
            const clipGrid = () => {
                ctx.beginPath();
                ctx.rect(minX, pad - half, maxX - minX, cs - 2 * pad + cell);
                ctx.clip();
            };

            // ---- 底色：整盘先铺深色，再在主棋盘区域（含向外半格）盖回原木色 ----
            // 主棋盘区域 = 线 s+1..s+n 向外各半格（9路即 -0.5 路 ~ 9.5 路）。
            // 整盘单次铺深色可避免分块填充在拼缝处出现细线（HiDPI 反锯齿留缝）。
            const mainMinX = lineX(s + 1, g) - half;
            const mainMaxX = lineX(s + n, g) + half;
            const mainMinY = lineY(s + n, g) - half;
            const mainMaxY = lineY(s + 1, g) + half;
            ctx.fillStyle = TORUS_OUTER_BG;
            ctx.fillRect(0, 0, cs, cs);
            // 主棋盘区域盖回原木色；向外扩展 0.5px 覆盖反锯齿缝
            ctx.fillStyle = mainBoardBg();
            ctx.fillRect(
                mainMinX - 0.5, mainMinY - 0.5,
                (mainMaxX - mainMinX) + 1, (mainMaxY - mainMinY) + 1
            );

            // ---- 网格：全部画线向四周多伸半格（最外侧为开口半格），无粗细之分 ----
            const thinLW = Math.max(0.5, 28 / D * invZ);
            ctx.strokeStyle = '#3a281c';
            ctx.lineWidth = thinLW;
            ctx.save();
            clipGrid();
            for (let c = 0; c <= D + 1; c++) {
                ctx.beginPath();
                ctx.moveTo(lineX(c + colPhase, g), pad - half);
                ctx.lineTo(lineX(c + colPhase, g), cs - pad + half);
                ctx.stroke();
            }
            for (let r = 0; r <= D + 1; r++) {
                ctx.beginPath();
                ctx.moveTo(minX, lineY(r + rowPhase, g));
                ctx.lineTo(maxX, lineY(r + rowPhase, g));
                ctx.stroke();
            }
            ctx.restore();

            // ---- 坐标：上方字母、左侧数字（参照原围棋；主棋盘外线标等价线号） ----
            const margin = pad - half;
            ctx.font = `bold ${250 / D}px Arial`;
            ctx.fillStyle = '#3a281c';
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'center';
            for (let c = 1; c <= D; c++) {
                const t = displayLineToTorus(c + colPhase, n, s, ps.torusOffsetCol);
                const letter = t < 26
                    ? String.fromCharCode(65 + t)
                    : String.fromCharCode(64 + Math.floor(t / 26)) + String.fromCharCode(65 + t % 26);
                ctx.fillText(letter, lineX(c + colPhase, g), margin * 0.6);
            }
            for (let r = 1; r <= D; r++) {
                const t = displayLineToTorus(r + rowPhase, n, s, ps.torusOffsetRow);
                ctx.fillText(String(t + 1), margin * 0.5, lineY(r + rowPhase, g));
            }

            // ---- 星位（等价位置同时画出） ----
            ctx.save();
            clipGrid();
            const stars = QiSquareWeiqiCanvas.getStarPoints(n);
            ctx.fillStyle = '#3a281c';
            for (const [r, c] of stars) {
                for (const rr of torusImages(r, n, s, D, ps.torusOffsetRow)) {
                    for (const cc of columnImages(c, n, s, D)) {
                        ctx.beginPath();
                        ctx.arc(lineX(cc, g), lineY(rr, g), cell * 0.12, 0, 2 * Math.PI);
                        ctx.fill();
                    }
                }
            }

            const stoneRadius = cell * 0.44;
            const markLen = cell * 0.352;
            function eachImage({ row, col }, draw) {
                for (const rr of torusImages(row, n, s, D, ps.torusOffsetRow))
                    for (const cc of columnImages(col, n, s, D))
                        draw(lineX(cc, g), lineY(rr, g));
            }

            // 公共子停在本手终点，最近落子标识画在起点，颜色按起点的棋子取反。
            const origin = ps.lastMoveMarkers[0] && !ps.editModeEnabled ? previousPawn() : null;
            const originColor = origin && ps.board[origin.row]?.[origin.col];
            if (originColor && ps.showMoveNumbers) {
                eachImage(origin, (x, y) => {
                    ctx.save();
                    ctx.translate(x, y);
                    d.lastMoveMarkersLower(ctx, [{ row: 0, col: 0, color: originColor }], 0, cell, stoneRadius, 1);
                    ctx.restore();
                });
            }
            for (let row = 0; row < n; row++) {
                for (let col = 0; col < n; col++) {
                    const color = ps.board[row][col];
                    if (!color) continue;
                    eachImage({ row, col }, (x, y) => {
                        d.stone(ctx, x, y, stoneRadius, color, undefined, invZ, false, undefined, row * n + col);
                        if (row === pawn.row && col === pawn.col)
                            drawPawnGrooves(x, y, stoneRadius, color);
                    });
                }
            }

            const mover = nextColor();
            const moves = targets(ps.board, pawn);
            const browsing = ps.replayMode || ps.liveViewStep < ps.liveReplayBoards.length - 1;
            const showTargets = !ps.editModeEnabled && (browsing || (ps.matchStarted && !ps.gameOver));
            if (originColor && !ps.showMoveNumbers) {
                eachImage(origin, (x, y) => d.lastMoveMarkerUpper(ctx, x, y, stoneRadius, markLen, originColor));
            }
            if (showTargets) {
                ctx.save();
                ctx.globalAlpha = 0.7;
                ctx.fillStyle = mover === 1 ? '#222' : '#fff';
                const sh = cell * 0.18;
                for (const point of moves) {
                    eachImage({ row: Math.floor(point / n), col: point % n },
                        (x, y) => ctx.fillRect(x - sh, y - sh, sh * 2, sh * 2));
                }
                ctx.restore();
            }
            const [, black, white] = localCounts(ps.board, pawn);
            const title = ps.gameOver && !ps.tryPlayMode
                ? QiWeiqiSquarePageRuntime.gameResultTitleText(ps) : '围猎点数';
            const score = '黑 ' + black + '　白 ' + white;
            if (scoreTitle.textContent !== title) scoreTitle.textContent = title;
            if (scoreBoard.textContent !== score) scoreBoard.textContent = score;
            const result = !moves.size && (ps.tryPlayMode || !ps.gameOver) && !ps.editModeEnabled
                ? (black > white ? '黑胜' : '白胜') : '';
            if (leadInfo.textContent !== result) leadInfo.textContent = result;

            // ---- 用户标记（等价位置同时画出；点层：空点/附加物，子层：棋子上的标记只在直播最新盘面） ----
            const marksVisible = !ps.showEstimateActive;
            const stoneMarks = QiSquareWeiqiCanvas.stoneMarksForView(ps);
            const drawTorusGlyph = (mr, mc, ch, style) => {
                for (const rr of torusImages(mr, n, s, D, ps.torusOffsetRow)) {
                    for (const cc of columnImages(mc, n, s, D)) {
                        const x = lineX(cc, g);
                        const y = lineY(rr, g);
                        if (style === 'point') {
                            ctx.beginPath();
                            ctx.arc(x, y, cell * 0.3, 0, 2 * Math.PI);
                            // 标记跨越主区边缘时，遮住格线的底色仍保留固定的区域边界。
                            ctx.save();
                            ctx.clip();
                            ctx.fillStyle = TORUS_OUTER_BG;
                            ctx.fillRect(x - cell, y - cell, cell * 2, cell * 2);
                            ctx.fillStyle = mainBoardBg();
                            ctx.fillRect(mainMinX - 0.5, mainMinY - 0.5,
                                mainMaxX - mainMinX + 1, mainMaxY - mainMinY + 1);
                            ctx.restore();
                        }
                        const fontPx = cell * (ch === '🚩' ? 0.6 : 0.66);
                        ctx.font = `bold ${fontPx}px "Segoe UI", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        if (style === 'light') {
                            ctx.lineJoin = 'round';
                            ctx.lineWidth = Math.max(1.5, cell * 0.07);
                            ctx.strokeStyle = 'rgba(24,16,8,0.85)';
                            ctx.strokeText(ch, x, y + 1);
                            ctx.fillStyle = '#fff';
                        } else if (style === 'dark') {
                            ctx.fillStyle = '#1a1a1a';
                        } else {
                            ctx.fillStyle = '#3a281c';
                        }
                        ctx.fillText(ch, x, y + 1);
                    }
                }
            };
            for (const key of Object.keys(ps.userBoardMarks || {})) {
                const [r, c] = key.split(',').map(Number);
                if (r < 0 || r >= n || c < 0 || c >= n) continue;
                if (!marksVisible) continue;
                if (QiSquareWeiqiCanvas.isStoneCellValue(ps.board[r][c])) continue;   // 被棋子盖住：保留不画
                drawTorusGlyph(r, c, ps.userBoardMarks[key], 'point');
            }
            if (stoneMarks) {
                for (const key of Object.keys(stoneMarks)) {
                    const [r, c] = key.split(',').map(Number);
                    if (r < 0 || r >= n || c < 0 || c >= n) continue;
                    const v = ps.board[r][c];
                    if (!QiSquareWeiqiCanvas.isStoneCellValue(v)) continue;
                    drawTorusGlyph(r, c, stoneMarks[key], v === 2 ? 'dark' : 'light');
                }
            }

            // ---- 手数序号 ----
            if (ps.showMoveNumbers) {
                const nums = computeStoneNumbers();
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                for (let r = 0; r < n; r++) {
                    for (let c = 0; c < n; c++) {
                        if (nums[r]?.[c] > 0) {
                            const numStr = String(nums[r][c]);
                            const fontSize = Math.max(9, Math.floor(cell * (numStr.length >= 3 ? 0.34 : 0.44)));
                            ctx.font = `bold ${fontSize}px Arial`;
                            ctx.fillStyle = ps.board[r][c] === 1 ? '#fff' : '#000';
                            for (const rr of torusImages(r, n, s, D, ps.torusOffsetRow)) {
                                for (const cc of columnImages(c, n, s, D)) {
                                    if (!ps.board[r][c]) QiSquareWeiqiCanvas.draw.boardMarkGap(ctx, lineX(cc, g), lineY(rr, g), cell);
                                    ctx.fillText(numStr, lineX(cc, g), lineY(rr, g) + 1);
                                }
                            }
                        }
                    }
                }
            }
            const { hoverRow: hr, hoverCol: hc } = ps;
            if (ps.isHoverValid && hr >= 0 && hr < n && hc >= 0 && hc < n) {
                let color = 0;
                if (ps.editModeEnabled) {
                    color = ps.editTool === 'white' ? 2 : ps.editTool === 'black' ? 1 : 0;
                } else if ((ps.tryPlayMode || (!browsing && ps.isMyTurn && !ps.gameOver))
                    && moves.has(hr * n + hc)) color = mover;
                if (color) {
                    ctx.save();
                    ctx.globalAlpha = 0.45;
                    ctx.fillStyle = color === 1 ? '#222' : '#fff';
                    eachImage({ row: hr, col: hc }, (x, y) => {
                        ctx.beginPath();
                        QiSquareWeiqiCanvas.traceStoneOutline(ctx, x, y, stoneRadius, undefined, color,
                            false, undefined, hr * n + hc);
                        ctx.fill();
                    });
                    ctx.restore();
                }
            }
            ctx.restore();
            if (useView) ctx.restore();
            syncScrollbarsFromView();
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
        for (const id of ['passBtn', 'estimateBtn', 'endReqBtn']) document.getElementById(id)?.remove();
        const page = QiWeiqiSquarePageRuntime.create(ps, domPage, {
            enableEditBoard: false, // 在下面按环面坐标接入公共编辑器，固定开局公共子
            recordDownloadPrefix,
            komiInfoText: '',
            gameType, roomId, roomPassword, isMouseDevice,
            replayGameButtonIds: ['undoBtn', 'resignBtn', 'drawBtn'],
            canPlaceAt,
            resolveTryPlayStartPlayer: nextColor,
            tryPlaceStone: (board, row, col, color) => QiWeiqiSquarePageRuntime.tryPlaceStoneWuziqi(
                board, row, col, color, board.length, QiSquareWeiqiCanvas.deepCopyBoard
            ),
            drawBoard,
            getClosestIntersection
        });
        const {
            downloadRecord,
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
            setLiveViewStep,
            connectWebSocket,
            initBoardArray,
            syncState: runtimeSyncState,
            commitMove,
            canvasCoordsFromClient,
            boardScreenPointFromClient,
            applyUserBoardMark
        } = page;
        computeStoneNumbers = page.computeStoneNumbers;
        ps.recordPointFromClient = (clientX, clientY) => {
            const p = canvasCoordsFromClient(clientX, clientY);
            const point = getClosestIntersection(p.x, p.y);
            return point.row >= 0 ? point : null;
        };
        ps.recordPointToCanvas = (row, col) => {
            const g = ensureTorusGeometry(), n = ps.BOARD_SIZE;
            const x = lineX(primaryTorusLine(col, n, g.side, ps.torusOffsetCol), g);
            const y = lineY(primaryTorusLine(row, n, g.side, ps.torusOffsetRow), g);
            const z = ps.viewZoom || 1, cs = BOARD_VIEW_CS;
            return { x: z > 1 ? (x - ps.viewCenterX) * z + cs / 2 : x,
                y: z > 1 ? (y - ps.viewCenterY) * z + cs / 2 : y,
                cell: g.cellSize * z, size: cs };
        };

        // ---- 环面取点：显示线 → 主棋盘坐标（只记录主棋盘坐标） ----
        function getClosestIntersection(x, y) {
            const g = ensureTorusGeometry();
            const n = ps.BOARD_SIZE;
            const s = g.side;
            const D = g.lines;
            const edge = g.padding - g.half;
            if (x < edge || x > BOARD_VIEW_CS - edge || y < edge || y > BOARD_VIEW_CS - edge)
                return { row: -1, col: -1 };
            const colD = (x - g.padding) / g.cellSize + 1;
            const rowD = D - (y - g.padding) / g.cellSize;
            const col = displayLineToTorus(colD, n, s, ps.torusOffsetCol);
            if (col < 0 || col >= n) return { row: -1, col: -1 };
            return {
                row: displayLineToTorus(rowD, n, s, ps.torusOffsetRow),
                col
            };
        }

        // ---- 棋盘尺寸变化：重算环面几何 ----
        function updateBoardGeometry() {
            ensureTorusGeometry();
            ps.PADDING = ps.TORUS.padding;
            ps.CELL_SIZE = ps.TORUS.cellSize;
            if (typeof ps.viewZoom === 'number' && ps.viewZoom > 1) {
                ps.viewZoom = 1;
                ps.viewCenterX = BOARD_VIEW_CS / 2;
                ps.viewCenterY = BOARD_VIEW_CS / 2;
            }
            drawBoard();
        }

        // ---- 棋盘编辑 UI（环面取点；编辑棋盘同样只含主棋盘坐标） ----
        let editApi = null;
        if (QiWeiqiSquarePageRuntime.installBoardEditUI) {
            editApi = QiWeiqiSquarePageRuntime.installBoardEditUI({
                ps,
                canvas,
                mode: 'grid2d',
                editTools: [
                    { value: 'empty', label: '空' },
                    { value: 'black', label: '黑子' },
                    { value: 'white', label: '白子' }
                ],
                deepCopyBoard: (b) => b.map(row => row.slice()),
                drawBoard,
                emptyBoard: () => initialBoard(ps.BOARD_SIZE),
                pickAtClient(clientX, clientY) {
                    const p = canvasCoordsFromClient(clientX, clientY);
                    const hit = getClosestIntersection(p.x, p.y);
                    const mid = center(ps.BOARD_SIZE);
                    return hit.row === mid.row && hit.col === mid.col ? null : hit;
                },
                onEditModeChange() {
                    clearMobileMovePreview();
                    _weiqiBindings.updateSeatOverlay();
                    drawBoardCore();
                },
                syncLiveOpening: true
            });
        }

        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
            hideSeatOverlay: () => !!ps.editModeEnabled,
            recordVariationEditor: {
                update(key) {
                    return key ? { color: nextColor() === 1 ? '#222' : '#fff' } : null;
                },
                select(move) { return canPlaceAt(move.row, move.col) ? move : null; }
            },
            onNewGameStarted() {
                if (page && page.clearEditModeUi) page.clearEditModeUi();
                if (editApi && editApi.clearEditModeUi) editApi.clearEditModeUi();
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
            syncState(state) {
                if (state.initialBoard && !ps.editModeEnabled) ps.liveOpeningBoard = state.initialBoard;
                runtimeSyncState(state);
                if (editApi) {
                    if (editApi.updateEditModeUI) editApi.updateEditModeUI();
                    if (editApi.restoreLocalEditAfterSync) editApi.restoreLocalEditAfterSync();
                    if (state && state.type === 'editBoardAccepted' && editApi.noteEditBoardAccepted)
                        editApi.noteEditBoardAccepted(state);
                }
            },
            updateBoardGeometry,
            initBoardArray,
            exitReplayMode,
            clearEstimate,
            hideScoreConfirm,
            showEstimate,
            clearMobileMovePreview,
            downloadRecord,
            enterReplayMode,
            updateTurn,
            updateReplayUI,
            showScoreConfirm,
            isMouseDevice,
            standardWeiqiMatchTime,
            boardSeatOverlay: true,
            onBoardSizeChanged(msg) {
                if (!msg.boardSize) return;
                if (msg.boardSize !== ps.BOARD_SIZE) {
                    ps.BOARD_SIZE = msg.boardSize;
                    ps.board = initialBoard(ps.BOARD_SIZE);
                }
                updateBoardGeometry();
                const sel = document.getElementById('boardSizeSelect');
                if (sel) sel.value = String(msg.boardSize);
            },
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
            const g = ensureTorusGeometry();
            // 以主棋盘位置为中心（等价位置在主棋盘 ±n 处）
            ps.viewCenterX = lineX(primaryTorusLine(m.col, ps.BOARD_SIZE, g.side, ps.torusOffsetCol), g);
            ps.viewCenterY = lineY(primaryTorusLine(m.row, ps.BOARD_SIZE, g.side, ps.torusOffsetRow), g);
            clampBoardView();
            drawBoardCore();
        }

        function handleMessage(msg) {
            const mkBefore = lastMoveMarkerKey();
            weiqiHandleMessageInner(msg);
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
                canvas.style.cursor = 'default';
            }
        }

        QiSquareWeiqiCanvas.bindBoardMousePan({
            canvas,
            getZoom: () => ps.viewZoom,
            canPan: boardViewZoomAllowed,
            screenPointFromClient: boardScreenPointFromClient,
            panBy(dx, dy) {
                if (ps.viewZoom > 1) {
                    ps.viewCenterX -= dx / ps.viewZoom;
                    ps.viewCenterY -= dy / ps.viewZoom;
                    clampBoardView();
                } else {
                    const g = ensureTorusGeometry(), n = ps.BOARD_SIZE;
                    ps.torusOffsetCol = wrapTorusCoordinate(ps.torusOffsetCol + dx / g.cellSize, n);
                    ps.torusOffsetRow = wrapTorusCoordinate(ps.torusOffsetRow - dy / g.cellSize, n);
                }
                drawBoardCore();
            },
            onActiveChanged(active) {
                boardMousePanning = active;
                if (active) clearMobileMovePreview();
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
            if (ps.editModeEnabled || !canPlaceAt(row, col)) return;
            if (ps.tryPlayMode) tryPlayMove(row, col);
            else if (!ps.replayMode && ps.liveViewStep >= ps.liveReplayBoards.length - 1)
                commitMove(row, col);
        });

        if (isMouseDevice)
        {
            canvas.addEventListener('mousemove', (e) => {
                if (boardMousePanning || ps.editModeEnabled) return;
                if (ps.waitingScoreConfirm) {
                    if (ps.isHoverValid) { ps.isHoverValid = false; ps.hoverRow = -1; ps.hoverCol = -1; drawBoardCore(); }
                    return;
                }
                const { x, y } = canvasCoordsFromClient(e.clientX, e.clientY);
                const { row, col } = getClosestIntersection(x, y);
                ps.hoverRow = row; ps.hoverCol = col;
                ps.isHoverValid = canPlaceAt(row, col);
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

        connectWebSocket(handleMessage);
        })();
    }
};
