window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins['torus-weiqi'] = {
    shell: {
        "title": "环面围棋",
        "rulesHtml": "基本规则同围棋。<br /><br />棋盘上下相连、左右相连。<br /><br />",
        "defaultKomiText": "黑贴白2.5点",
        "boardSizeMin": 7,
        "boardSizeMax": 21,
        "defaultBoardSize": 9,
        "minLib": 1,
        "recordDownloadPrefix": "环面围棋",
        "standardWeiqiMatchTime": true,
        "features": {
            "handicap": true,
            "showEstimate": true,
            "woodTexture": false,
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
            }
        ]
    },
    mount: function (ctx) {
        var gameType = ctx.gameType;
        var roomId = ctx.roomId;
        var roomPassword = ctx.roomPassword || null;
        var config = ctx.config || {};
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "环面围棋";
        var minLib = config.minLib != null ? config.minLib : 1;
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

// ======================== 客户端环面规则（与 games/torus-weiqi.js 一致） ========================
        const torusRules = {
            neighbors(row, col, n) {
                return [
                    [(row - 1 + n) % n, col],
                    [(row + 1) % n, col],
                    [row, (col - 1 + n) % n],
                    [row, (col + 1) % n]
                ];
            },
            countGroupLiberties(board, row, col, n) {
                const color = board[row][col];
                if (color === 0) return 0;
                const visited = Array(n).fill().map(() => Array(n).fill(false));
                const queue = [[row, col]];
                visited[row][col] = true;
                const liberties = new Set();
                while (queue.length) {
                    const [r, c] = queue.shift();
                    for (const [nr, nc] of this.neighbors(r, c, n)) {
                        if (board[nr][nc] === 0) {
                            liberties.add(nr + ',' + nc);
                        } else if (board[nr][nc] === color && !visited[nr][nc]) {
                            visited[nr][nc] = true;
                            queue.push([nr, nc]);
                        }
                    }
                }
                return liberties.size;
            },
            removeGroup(board, row, col, color, n) {
                const queue = [[row, col]];
                board[row][col] = 0;
                while (queue.length) {
                    const [r, c] = queue.shift();
                    for (const [nr, nc] of this.neighbors(r, c, n)) {
                        if (board[nr][nc] === color) {
                            board[nr][nc] = 0;
                            queue.push([nr, nc]);
                        }
                    }
                }
            },
            tryPlaceStone(boardBefore, row, col, playerVal, n) {
                if (boardBefore[row][col] !== 0) return null;
                const newBoard = boardBefore.map(rowArr => rowArr.slice());
                newBoard[row][col] = playerVal;
                const checkedEnemy = new Set();
                for (const [nr, nc] of this.neighbors(row, col, n)) {
                    if (newBoard[nr][nc] === 3 - playerVal) {
                        const key = `${nr},${nc}`;
                        if (!checkedEnemy.has(key)) {
                            checkedEnemy.add(key);
                            if (this.countGroupLiberties(newBoard, nr, nc, n) < 1)
                                this.removeGroup(newBoard, nr, nc, 3 - playerVal, n);
                        }
                    }
                }
                if (this.countGroupLiberties(newBoard, row, col, n) < 1) {
                    this.removeGroup(newBoard, row, col, playerVal, n);
                }
                return newBoard;
            },
            isLibertySurroundedByOpponent(board, libertyRow, libertyCol, opponentColor, n) {
                for (const [nr, nc] of this.neighbors(libertyRow, libertyCol, n)) {
                    if (board[nr][nc] === opponentColor) return true;
                }
                return false;
            },
            removeDeadAndDying(srcBoard, n, maxWeakLiberties) {
                let boardCopy = srcBoard.map(row => row.slice());
                let changed = true;
                while (changed) {
                    changed = false;
                    const visited = Array(n).fill().map(() => Array(n).fill(false));
                    for (let r = 0; r < n; r++) {
                        for (let c = 0; c < n; c++) {
                            const val = boardCopy[r][c];
                            if ((val === 1 || val === 2) && !visited[r][c]) {
                                const color = val;
                                const queue = [[r, c]];
                                visited[r][c] = true;
                                const stones = [[r, c]];
                                const liberties = new Set();
                                let idx = 0;
                                while (idx < queue.length) {
                                    const [rr, cc] = queue[idx++];
                                    for (const [nr, nc] of this.neighbors(rr, cc, n)) {
                                        if (boardCopy[nr][nc] === 0) liberties.add(nr + ',' + nc);
                                        else if (boardCopy[nr][nc] === color && !visited[nr][nc]) {
                                            visited[nr][nc] = true;
                                            queue.push([nr, nc]);
                                            stones.push([nr, nc]);
                                        }
                                    }
                                }
                                if (liberties.size === 0) {
                                    for (const [rr, cc] of stones) boardCopy[rr][cc] = 0;
                                    changed = true;
                                    continue;
                                }
                                if (liberties.size <= maxWeakLiberties) {
                                    let allControlled = true;
                                    for (const lib of liberties) {
                                        const [lr, lc] = lib.split(',').map(Number);
                                        if (!this.isLibertySurroundedByOpponent(boardCopy, lr, lc, 3 - color, n)) {
                                            allControlled = false;
                                            break;
                                        }
                                    }
                                    if (allControlled) {
                                        for (const [rr, cc] of stones) boardCopy[rr][cc] = 0;
                                        changed = true;
                                    }
                                }
                            }
                        }
                    }
                }
                return boardCopy;
            },
            assignTerritoryWithRange(liveBoard, n) {
                return QiWeiqiSquarePageRuntime.assignTerritoryWithRangeGrid(liveBoard, n, n,
                    (r, c) => this.neighbors(r, c, n), () => true);
            }
        };

// ======================== 配置 ========================
        const SUB_NAMES = { 'torus-weiqi': '环面围棋', 'cylinder-weiqi': '柱面围棋' };
        const cylinderRules = {
            ...torusRules,
            neighbors(row, col, n) {
                const out = [[(row - 1 + n) % n, col], [(row + 1) % n, col]];
                if (col > 0) out.push([row, col - 1]);
                if (col + 1 < n) out.push([row, col + 1]);
                return out;
            }
        };
        const isCylinder = () => ps.subGameId === 'cylinder-weiqi';
        const boardRules = () => isCylinder() ? cylinderRules : torusRules;
        const ps = {
            subGameId: 'torus-weiqi',
            BOARD_SIZE: 9,
            KOMI: 2.5,
            PADDING: 0,
            CELL_SIZE: 0,
            TORUS: null,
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
            hoverCapture: false,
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
            ps.board = Array(ps.BOARD_SIZE).fill().map(() => Array(ps.BOARD_SIZE).fill(0));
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

        // 柱面以正面中央为原点，纵向单位为一路（向下为正）。上下各重复四路。
        // 将弧面投影、切平面和逆变换放在一起，拖动和缩放期间也用同一组参数。
        function cylinderGeometry(g) {
            if (g.curved) return g.curved;
            const n = g.boardSize, mid = (g.lines + 1) / 2, center = (n - 1) / 2;
            const extent = g.lines / 2, lip = extent + 0.28;
            const width = (n + 1) / 2, half = BOARD_VIEW_CS / 2, radius = half * 0.95;
            const q = 0.328, step = (Math.acos(q) - 0.016) / extent;
            const bow = 0.635 - (n - 9) * 0.015;
            const rise = Math.max(0, 0.93 * extent / (width * 0.85) - 1 - bow);
            const pitch = radius * 0.85 / extent, cell = radius / width;
            const centerPitch = pitch * (1 + bow + rise);
            function screenY(row) {
                const z = Math.PI * row / extent;
                const bend = bow * Math.sin(z) + rise * (Math.sin(2*z)/4 + Math.sin(3*z)/6);
                return half + 5 + pitch * (row + extent * bend / Math.PI);
            }
            function spacing(row) {
                return cell * (1 - q) / (1 - q * Math.cos(row * step));
            }
            function rowAt(y) {
                let lo = -lip, hi = lip;
                for (let i = 0; i < 18; i++) {
                    const r = (lo + hi) / 2;
                    if (screenY(r) < y) lo = r;
                    else hi = r;
                }
                return (lo + hi) / 2;
            }
            function point(row, col) {
                return { x: half + (col - center) * spacing(row), y: screenY(row) };
            }
            // 每行的水平间距、纵向压缩和透视斜率。棋子的平底和格线共用这两个切向量。
            function tangent(row) {
                const z = Math.PI * row / extent, dx = spacing(row);
                const dy = pitch * (1 + bow * Math.cos(z) + rise * (Math.cos(2*z) + Math.cos(3*z)) / 2);
                const skew = -dx * q * step * Math.sin(row * step) / (1 - q * Math.cos(row * step));
                const angle = Math.sign(row) * Math.acos(Math.min(1, dy * cell / (dx * centerPitch)));
                return { dx, dy, skew, angle };
            }
            function pick(x, y) {
                if (y < screenY(-extent) || y > screenY(extent)) return null;
                const r = rowAt(y);
                const col = Math.floor(center + 0.5 + (x - half) / spacing(r));
                if (col < 0 || col >= n) return null;
                return { row: displayLineToTorus(mid - r, n, g.side, ps.torusOffsetRow), col };
            }
            g.curved = { mid, center, extent, lip, width, half, step, cell, centerPitch,
                screenY, spacing, point, rowAt, tangent, pick };
            return g.curved;
        }

        // 木纹只在路数改变时投影一次。格线与坐标单独绘制，放大时仍然清晰。
        function cylinderSurface(geo) {
            if (geo.surface) return geo.surface;
            const { screenY, width, lip, rowAt, step, center } = geo;
            const surface = document.createElement('canvas');
            const size = BOARD_VIEW_CS, scale = 2;
            surface.width = surface.height = size * scale;
            const paint = surface.getContext('2d');
            const wood = document.createElement('canvas');
            wood.width = wood.height = size;
            const src = wood.getContext('2d');
            src.fillStyle = QiSquareWeiqiCanvas.getWoodFill(src, canvas, size);
            src.fillRect(0, 0, size, size);
            const pixels = src.getImageData(0, 0, size, size).data;
            const image = paint.createImageData(surface.width, surface.height);
            const dst = image.data;
            for (let j = Math.round(screenY(-lip)*scale); j < screenY(lip)*scale; j++) {
                const row = rowAt((j + 0.5) / scale), angle = row * step;
                const sin = Math.sin(angle), cos = Math.cos(angle);
                const light = Math.max(0, 0.932 * cos - 0.36 * sin);
                const diffuse = 0.63 + 0.35*cos - 0.105*sin + 0.076*light**18 - 0.22*((1-cos)/0.672)**3;
                const tone = diffuse * (Math.abs(row) > center + 0.5 ? 0.87 : 1);
                const sy = Math.floor((sin + 1) * (size - 1) / 2) * size;
                const hw = geo.spacing(row) * width * scale;
                for (let i = Math.floor(size - hw); i < size + hw; i++) {
                    const offset = i + 0.5 - size, x = offset / hw;
                    const sx = Math.max(0, Math.floor((x + 1) * (size - 1) / 2));
                    const edge = Math.max(0, 1 - (1 - Math.abs(x)) * width * 10);
                    const shade = tone + edge * (x < 0 ? 0.075 : -0.14);
                    const k = (j * surface.width + i) * 4, source = (sy + sx) * 4;
                    for (let ch = 0; ch < 3; ch++) dst[k+ch] = pixels[source+ch] * shade;
                    dst[k+3] = 255 * (hw - Math.abs(offset) + 0.5);
                }
            }
            paint.putImageData(image, 0, 0);
            geo.surface = surface;
            return surface;
        }

        function drawCylinderBase(geo, n, side, rowPhase, invZ) {
            const { extent, lip, mid, center, width, cell, screenY, point, step } = geo;
            const scale = cell * 0.672;
            ctx.save();
            ctx.shadowColor = '#48291345';
            ctx.shadowBlur = 12;
            ctx.shadowOffsetY = 9;
            ctx.drawImage(cylinderSurface(geo), 0, 0, BOARD_VIEW_CS, BOARD_VIEW_CS);
            ctx.restore();
            ctx.save();
            ctx.lineWidth = Math.max(1.1, scale * 0.038) * invZ;
            ctx.strokeStyle = '#412718';
            ctx.fillStyle = '#533a28';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = 'bold ' + Math.min(13, scale * 0.43) + 'px Arial';
            for (let col = 0; col < n; col++) {
                ctx.beginPath();
                for (let i = 0; i <= 108; i++) {
                    const p = point((i / 54 - 1) * lip, col);
                    ctx.lineTo(p.x, p.y);
                }
                ctx.stroke();
                ctx.fillText(String.fromCharCode(65 + col), point(-extent, col).x, screenY(-extent) - 18);
            }
            ctx.strokeStyle = '#5f391c9d';
            ctx.lineWidth = 0.7 * invZ;
            for (const r of [-n/2, n/2]) {
                const a = point(r, -0.9), b = point(r, n-0.1);
                ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
            }
            ctx.strokeStyle = '#3c2719';
            for (let d = 1; d <= 2*extent; d++) {
                const r = mid - d - rowPhase;
                const a = point(r, 0), b = point(r, n-1);
                const front = (Math.cos(r*step) - Math.cos(extent*step)) / (1 - Math.cos(extent*step));
                ctx.lineWidth = Math.max(0.65, scale * 0.038 * Math.sqrt(Math.max(0, front))) * invZ;
                ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
                const label = displayLineToTorus(d + rowPhase, n, side, ps.torusOffsetRow) + 1;
                const gap = screenY(r + 0.48) - screenY(r - 0.48);
                ctx.font = 'bold ' + Math.min(14, scale * 0.43, Math.max(7, gap * 0.95)) + 'px Arial';
                ctx.fillStyle = Math.abs(r) > n/2 ? '#412714' : '#50301b';
                for (const sign of [-1, 1]) ctx.fillText(String(label), point(r, center + sign*(width-0.49)).x, a.y);
            }
            ctx.restore();
        }

        // 正面沿用本站圆子。倾斜时以平底半椭球计算轮廓、光照，按颜色和角度缓存。
        const cylinderTiles = new Map(), cylinderSources = new Map();
        window.addEventListener('qiStoneAppearanceChanged', () => {
            cylinderTiles.clear();
            cylinderSources.clear();
        });
        function cylinderStone(angle, color) {
            const index = Math.round(angle * 40), key = index * 3 + color;
            if (cylinderTiles.has(key)) return cylinderTiles.get(key);
            const size = 144, radius = size * 0.44;
            const tile = document.createElement('canvas');
            tile.width = tile.height = size;
            const paint = tile.getContext('2d');
            if (!cylinderSources.has(color)) {
                paint.imageSmoothingQuality = 'high';
                QiSquareWeiqiCanvas.draw.stone(paint, size/2, size/2, size * 46/104, color, 'round', 0);
                cylinderSources.set(color, paint.getImageData(0, 0, size, size).data);
            }
            const source = cylinderSources.get(color);
            const image = paint.createImageData(size, size), pixels = image.data;
            const up = index < 0 ? -1 : 1, sine = Math.abs(Math.sin(index/40)), face = Math.cos(index/40);
            const height = 0.295, rim = 0.0285*sine, rise = height*sine, depth = Math.hypot(face, rise);
            const mix = Math.min(1, sine*sine*1.13);
            for (let i = 0; i < size; i++) {
                const x = (i + 0.5 - size/2) / radius;
                if (Math.abs(x) >= 1) continue;
                const q = Math.sqrt(1 - x*x), back = -q*face, top = q*depth + rim;
                for (let j = 0; j < size; j++) {
                    const screen = up * (j + 0.5 - size/2) / radius;
                    const alpha = Math.min(screen - back, top - screen) * radius + 0.5;
                    if (alpha <= 0) continue;
                    const v = Math.max(back, Math.min(top - rim, screen - rim));
                    const leg = Math.sqrt(Math.max(0, depth*depth*q*q - v*v));
                    const radial = (face*v - rise*leg) / (depth*depth);
                    const crown = Math.max(0, (rise*v + face*leg) / (depth*depth)) / height;
                    const norm = Math.hypot(x, radial, crown) || 1;
                    const nx = x/norm, ny = up*(radial*face + crown*sine)/norm, nz = (crown*face - radial*sine)/norm;
                    const light = Math.max(0, -0.46*nx - 0.56*ny + 0.69*nz);
                    const glow = Math.max(0, -0.32*nx - 0.36*ny + 0.876*nz) ** 22;
                    const foot = 1 - 0.35*Math.exp(-Math.max(0, screen - back)*16);
                    const tone = foot * (color === 2 ? 167 + 66*light + 25*glow + 25*nz : 15 + 30*light + 40*glow + 15*nz);
                    const yy = up * ((screen - back) / (top - back)*2 - 1) * q;
                    const src = 4*(Math.floor(size/2 + radius*yy*0.975)*size + Math.floor(size/2 + radius*x*0.975));
                    const dst = 4*(j*size + i);
                    for (let c = 0; c < 3; c++) pixels[dst+c] = source[src+c]*(1-mix) + tone*mix;
                    pixels[dst+3] = 255*alpha;
                }
            }
            paint.putImageData(image, 0, 0);
            if (cylinderTiles.size >= 128) cylinderTiles.delete(cylinderTiles.keys().next().value);
            cylinderTiles.set(key, tile);
            return tile;
        }

        function drawCylinderStone(cell, color, angle) {
            ctx.beginPath();
            ctx.ellipse(0.014*cell, 0.023*cell, 0.429*cell, 0.414*cell, 0, 0, 2*Math.PI);
            ctx.fillStyle = '#381d0d65';
            ctx.shadowColor = '#240e0399';
            ctx.shadowBlur = cell * 0.672 * 0.065 * canvas.width / BOARD_VIEW_CS;
            ctx.fill();
            ctx.shadowColor = 'transparent';
            // 贴图自身已按视角压缩，消去切平面中重复的压缩，保留底面所在的格点。
            ctx.scale(1, 1 / Math.cos(angle));
            ctx.drawImage(cylinderStone(angle, color), -cell/2, -cell/2, cell, cell);
        }

        function primaryPoint(row, col, g) {
            const rr = primaryTorusLine(row, g.boardSize, g.side, ps.torusOffsetRow);
            if (isCylinder()) {
                const geo = cylinderGeometry(g), r = geo.mid - rr;
                return { ...geo.point(r, col), cell: geo.spacing(r) };
            }
            return { x: lineX(primaryTorusLine(col, g.boardSize, g.side, ps.torusOffsetCol), g),
                y: lineY(rr, g), cell: g.cellSize };
        }

        // 手数序号计算（create 后从运行时取得）
        let computeStoneNumbers = () => [];

        function drawTorusBase(g, invZ, rowPhase) {
            const { boardSize: n, side: s, lines: D, padding: pad, cellSize: cell, half } = g;
            const cs = BOARD_VIEW_CS, minX = pad - half, maxX = cs - minX;
            const colPhase = ps.torusOffsetCol - Math.floor(ps.torusOffsetCol + 0.5);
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

            return { clipGrid, mainMinX, mainMaxX, mainMinY, mainMaxY };
        }

        function drawBoard() {
            const g = ensureTorusGeometry();
            const n = ps.BOARD_SIZE;
            const s = g.side;
            const D = g.lines;
            const cs = BOARD_VIEW_CS;
            const d = QiSquareWeiqiCanvas.draw;
            d.clear(ctx, cs);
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
            const curved = isCylinder() ? cylinderGeometry(g) : null;
            const cell = curved ? curved.cell : g.cellSize;
            const rowPhase = ps.torusOffsetRow - Math.floor(ps.torusOffsetRow + 0.5);
            const flat = curved ? null : drawTorusBase(g, invZ, rowPhase);
            if (curved) drawCylinderBase(curved, n, s, rowPhase, invZ);
            ctx.save();
            if (flat) flat.clipGrid();
            const view = curved && ctx.getTransform();
            const round = curved && QiSquareWeiqiCanvas.getStoneShape() === 'round';

            // 同一个逻辑格点可能有多个可见副本。所有图层都在各自的局部坐标系内绘制。
            function eachPoint(row, col, paint) {
                for (const rr of torusImages(row, n, s, D, ps.torusOffsetRow)) {
                    if (!curved) {
                        for (const cc of torusImages(col, n, s, D, ps.torusOffsetCol))
                            paint(lineX(cc, g), lineY(rr, g));
                        continue;
                    }
                    const r = curved.mid - rr;
                    if (Math.abs(r) > curved.extent) continue;
                    const { x, y } = curved.point(r, col);
                    const { dx, dy, skew, angle } = curved.tangent(r);
                    ctx.save();
                    ctx.transform(dx / cell, 0, (col - curved.center) * skew / cell, dy / cell, x, y);
                    paint(0, 0, angle);
                    ctx.restore();
                }
            }

            function clearGlyphGrid(x, y) {
                ctx.save();
                ctx.beginPath();
                ctx.arc(x, y, cell * 0.3, 0, 2 * Math.PI);
                ctx.clip();
                if (curved) {
                    ctx.setTransform(view);
                    ctx.drawImage(curved.surface, 0, 0, cs, cs);
                } else {
                    const { mainMinX, mainMaxX, mainMinY, mainMaxY } = flat;
                    ctx.fillStyle = TORUS_OUTER_BG;
                    ctx.fillRect(x - cell, y - cell, cell * 2, cell * 2);
                    ctx.fillStyle = mainBoardBg();
                    ctx.fillRect(mainMinX - 0.5, mainMinY - 0.5,
                        mainMaxX - mainMinX + 1, mainMaxY - mainMinY + 1);
                }
                ctx.restore();
            }

            // ---- 星位（等价位置同时画出） ----
            const stars = QiSquareWeiqiCanvas.getStarPoints(n);
            ctx.fillStyle = '#3a281c';
            for (const [r, c] of stars) {
                eachPoint(r, c, (x, y) => {
                    ctx.beginPath();
                    ctx.arc(x, y, cell * (curved ? 0.085 : 0.12), 0, 2 * Math.PI);
                    ctx.fill();
                });
            }

            const stoneRadius = cell * 0.44;
            const markLen = cell * 0.352;
            const lowerMarker = ps.showMoveNumbers || ps.showEstimateActive;
            const shInv = invZ > 0 ? invZ : 1;

            // ---- 最后落子标记（棋子之下：显示序号或形势判断时） ----
            if (lowerMarker) {
                for (const m of ps.lastMoveMarkers || []) {
                    if (m.row == null || m.col == null || m.row < 0 || m.row >= n || m.col < 0 || m.col >= n) continue;
                    eachPoint(m.row, m.col, (x, y) => {
                        ctx.beginPath();
                        ctx.moveTo(x + stoneRadius, y + stoneRadius);
                        ctx.lineTo(x, y + stoneRadius);
                        ctx.lineTo(x + stoneRadius, y);
                        ctx.closePath();
                        ctx.fillStyle = m.color === 2 ? '#222' : '#fff';
                        ctx.fill();
                    });
                }
            }

            // ---- 棋子（等价位置同时画出） ----
            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    const val = ps.board[r][c];
                    if (val !== 1 && val !== 2) continue;
                    eachPoint(r, c, (x, y, angle) => {
                        if (round) return drawCylinderStone(cell, val, angle);
                        QiSquareWeiqiCanvas.draw.stone(ctx, x, y, stoneRadius, val, undefined, shInv,
                            false, undefined, r * n + c);
                    });
                }
            }

            // ---- 最后落子标记（棋子之上） ----
            if (!lowerMarker) {
                for (const m of ps.lastMoveMarkers || []) {
                    if (m.row == null || m.col == null || m.row < 0 || m.row >= n || m.col < 0 || m.col >= n) continue;
                    eachPoint(m.row, m.col, (x, y) => {
                        QiSquareWeiqiCanvas.draw.lastMoveMarkerUpper(ctx, x, y, stoneRadius, markLen, m.color);
                    });
                }
            }

            // ---- 用户标记（等价位置同时画出；点层：空点/附加物，子层：棋子上的标记只在直播最新盘面） ----
            const marksVisible = !ps.showEstimateActive;
            const stoneMarks = QiSquareWeiqiCanvas.stoneMarksForView(ps);
            const drawTorusGlyph = (mr, mc, ch, style) => {
                eachPoint(mr, mc, (x, y) => {
                    if (style === 'point') clearGlyphGrid(x, y);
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
                });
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
                        if (nums[r][c] > 0) {
                            const numStr = String(nums[r][c]);
                            const fontSize = Math.max(9, Math.floor(cell * (numStr.length >= 3 ? 0.34 : 0.44)));
                            ctx.font = `bold ${fontSize}px Arial`;
                            ctx.fillStyle = ps.board[r][c] === 1 ? '#fff' : '#000';
                            eachPoint(r, c, (x, y) => {
                                if (!ps.board[r][c]) {
                                    if (curved) clearGlyphGrid(x, y);
                                    else d.boardMarkGap(ctx, x, y, cell);
                                }
                                ctx.fillText(numStr, x, y + 1);
                            });
                        }
                    }
                }
            }

            // ---- 悬停预览（等价位置同时画出） ----
            const editCb = document.getElementById('editModeCheckbox');
            const editSel = document.getElementById('editToolSelect');
            const editModeOn = !!(ps.editModeEnabled || (editCb && editCb.checked));
            const canHover = editModeOn || ps.tryPlayMode || (!ps.gameOver && ps.isMyTurn);
            const hr = ps.hoverRow;
            const hc = ps.hoverCol;
            if (canHover && hr >= 0 && hc >= 0 && hr < n && hc < n && ps.isHoverValid) {
                let hoverColor = null;
                if (editModeOn) {
                    const tool = (ps.editTool != null ? ps.editTool : (editSel && editSel.value)) || 'empty';
                    if (tool === 'white') hoverColor = '#fff';
                    else if (tool === 'black') hoverColor = '#222';
                    else if (tool !== 'empty') hoverColor = '#666';
                } else if (ps.board[hr][hc] === 0 && !ps.hoverCapture) {
                    hoverColor = ps.tryPlayMode
                        ? (ps.tryPlayCurrentPlayer === 1 ? '#222' : '#fff')
                        : (ps.mySlot === 'player1' ? '#222' : '#fff');
                }
                if (hoverColor) {
                    ctx.globalAlpha = 0.45;
                    eachPoint(hr, hc, (x, y, angle) => {
                        if (round) return drawCylinderStone(cell, hoverColor === '#fff' ? 2 : 1, angle);
                        ctx.beginPath();
                        QiSquareWeiqiCanvas.traceStoneOutline(ctx, x, y, stoneRadius,
                            undefined, hoverColor === '#fff' ? 2 : 1, false, undefined, hr * n + hc);
                        ctx.fillStyle = hoverColor;
                        ctx.fill();
                    });
                    ctx.globalAlpha = 1.0;
                }
            }

            // ---- 提子悬停红圈 ----
            if (ps.hoverCapture && ps.isHoverValid && hr >= 0 && hc >= 0 && hr < n && hc < n
                && (ps.tryPlayMode || (!ps.gameOver && ps.isMyTurn))) {
                ctx.save();
                ctx.strokeStyle = '#d62828';
                ctx.lineWidth = cell * 0.055 * invZ;
                eachPoint(hr, hc, (x, y) => {
                    ctx.beginPath();
                    ctx.arc(x, y, stoneRadius + 1, 0, 2 * Math.PI);
                    ctx.stroke();
                });
                ctx.restore();
            }

            // ---- 形势判断叠加层（死子/归属小方块，等价位置同时画出） ----
            if (ps.showEstimateActive && ps.cachedLiveBoard && ps.cachedTerritory) {
                const dotRadius = cell * 0.18;
                for (let r = 0; r < n; r++) {
                    for (let c = 0; c < n; c++) {
                        let style = null;
                        if ((ps.board[r][c] === 1 || ps.board[r][c] === 2) && ps.cachedLiveBoard[r][c] === 0)
                            style = ps.board[r][c] === 1 ? '#fff' : '#222';
                        else if (ps.board[r][c] === 0 && ps.cachedTerritory[r][c] === 1)
                            style = '#222';
                        else if (ps.board[r][c] === 0 && ps.cachedTerritory[r][c] === 2)
                            style = '#f0f0f0';
                        if (!style) continue;
                        ctx.fillStyle = style;
                        eachPoint(r, c, (x, y) => {
                            ctx.fillRect(
                                x - dotRadius, y - dotRadius,
                                dotRadius * 2, dotRadius * 2
                            );
                        });
                    }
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
        // 形势判断：Benson 加成（环面邻接）
        function bensonTorusInfo(bd) {
            const RT = window.QiWeiqiSquarePageRuntime;
            const size = ps.BOARD_SIZE;
            return RT.bensonAliveGrid({
                width: size, height: size,
                getNeighbors: (r, c) => boardRules().neighbors(r, c, size),
                isValid: () => true,
                get: (r, c) => bd[r][c]
            });
        }
        function bensonTorusLive(srcBoard) {
            const size = ps.BOARD_SIZE;
            const benson = bensonTorusInfo(srcBoard);
            let live = srcBoard.map((row) => row.slice());
            let changed = true;
            while (changed) {
                changed = false;
                const cleaned = boardRules().removeDeadAndDying(live, size, 2);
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
        function bensonTorusTerritory(liveBoard) {
            const size = ps.BOARD_SIZE;
            const territory = boardRules().assignTerritoryWithRange(liveBoard, size);
            const secure = bensonTorusInfo(liveBoard);
            for (let r = 0; r < size; r++) {
                for (let c = 0; c < size; c++) {
                    if (liveBoard[r][c] === 0 && secure.territory[r][c]) territory[r][c] = secure.territory[r][c];
                }
            }
            return territory;
        }
        
        const page = QiWeiqiSquarePageRuntime.create(ps, domPage, {
            enableEditBoard: false,
            recordDownloadPrefix,
            minLib,
            maxWeakLiberties: 2,
            gameType,
            roomId,
            roomPassword,
            isMouseDevice,
            tryPlaceStone: (b, r, c, v) => boardRules().tryPlaceStone(b, r, c, v, ps.BOARD_SIZE),
            removeDeadAndDying: bensonTorusLive,
            assignTerritoryWithRange: bensonTorusTerritory,
            drawBoard,
            getClosestIntersection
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
            const { x, y, cell } = primaryPoint(row, col, ensureTorusGeometry());
            const z = ps.viewZoom || 1, cs = BOARD_VIEW_CS;
            return { x: z > 1 ? (x - ps.viewCenterX) * z + cs / 2 : x,
                y: z > 1 ? (y - ps.viewCenterY) * z + cs / 2 : y,
                cell: cell * z, size: cs };
        };

        // ---- 环面取点：显示线 → 主棋盘坐标（只记录主棋盘坐标） ----
        function getClosestIntersection(x, y) {
            const g = ensureTorusGeometry();
            const n = ps.BOARD_SIZE;
            const s = g.side;
            const D = g.lines;
            if (isCylinder()) return cylinderGeometry(g).pick(x, y) || { row: -1, col: -1 };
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
            if (komiInfo) QiWeiqiSquarePageRuntime.writeKomiInfoText(komiInfo, ps.KOMI, ps.BOARD_SIZE * ps.BOARD_SIZE);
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
                emptyBoard: () => QiSquareWeiqiCanvas.initBoardArray(ps.BOARD_SIZE),
                pickAtClient(clientX, clientY) {
                    const p = canvasCoordsFromClient(clientX, clientY);
                    return getClosestIntersection(p.x, p.y);
                },
                syncLiveOpening: true
            });
        }

        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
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
                    ps.board = QiSquareWeiqiCanvas.initBoardArray(ps.BOARD_SIZE);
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
            const pos = primaryPoint(m.row, m.col, g);
            ps.viewCenterX = pos.x;
            ps.viewCenterY = pos.y;
            clampBoardView();
            drawBoardCore();
        }

        function handleMessage(msg) {
            const mkBefore = lastMoveMarkerKey();
            const incoming = msg.subGameId || (msg.state && msg.state.subGameId);
            if (Object.prototype.hasOwnProperty.call(SUB_NAMES, incoming) && incoming !== ps.subGameId) {
                if (ps.tryPlayMode) exitTryPlay();
                if (ps.replayMode) exitReplayMode();
                if (editApi) editApi.clearEditModeUi();
                ps.liveOpeningBoard = null;
                ps.liveReplayBoards = [];
                ps._editCommitSnapshot = ps._editLocalBoard = ps._editPreState = null;
                ps.userBoardMarks = Object.create(null);
                ps.userStoneMarks = Object.create(null);
                clearMobileMovePreview();
                ps.subGameId = incoming;
                document.body.classList.toggle('qi-room-transparent-canvas', isCylinder());
                ps.torusOffsetRow = ps.torusOffsetCol = 0;
                resetBoardViewZoom();
            }
            weiqiHandleMessageInner(msg);
            syncSubGameChrome();
            maybeCenterViewOnOpponentMove(msg, mkBefore);
        }

        function downloadRecord(data) {
            QiSquareWeiqiCanvas.downloadWeiqiJsonRecord(data, SUB_NAMES[ps.subGameId]);
        }

        function syncSubGameChrome() {
            const sel = document.getElementById('subGameSelect');
            if (sel) {
                sel.value = ps.subGameId;
                window.QiRoomGameSwitcher.syncSettingsSelect(sel);
            }
            const title = document.getElementById('rulesTitle');
            if (title) title.textContent = SUB_NAMES[ps.subGameId];
            const body = document.getElementById('rulesBody');
            if (body) body.innerHTML = isCylinder()
                ? '基本规则同围棋。<br /><br />棋盘上下相连，左右不相连；仅上下显示辅助区。<br />未放大时可上下拖动，循环平移棋盘内容。'
                : config.rulesHtml || window.RoomPlugins['torus-weiqi'].shell.rulesHtml;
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

        function rotateCylinder(dy) {
            const g = ensureTorusGeometry();
            ps.torusOffsetRow = wrapTorusCoordinate(ps.torusOffsetRow - dy / cylinderGeometry(g).centerPitch, g.boardSize);
        }

        function snapCylinder() {
            if (ps.viewZoom > 1 || !isCylinder() || Number.isInteger(ps.torusOffsetRow)) return;
            ps.torusOffsetRow = wrapTorusCoordinate(Math.round(ps.torusOffsetRow), ps.BOARD_SIZE);
            drawBoardCore();
        }

        function canRotateCylinder() {
            return isCylinder() && !ps.editModeEnabled && boardViewZoomAllowed();
        }

        QiSquareWeiqiCanvas.bindBoardMousePan({
            canvas,
            getZoom: () => ps.viewZoom,
            canPan: () => boardViewZoomAllowed() && (!ps.editModeEnabled || !isCylinder()),
            screenPointFromClient: boardScreenPointFromClient,
            panBy(dx, dy) {
                if (ps.viewZoom > 1) {
                    ps.viewCenterX -= dx / ps.viewZoom;
                    ps.viewCenterY -= dy / ps.viewZoom;
                    clampBoardView();
                } else if (isCylinder()) {
                    rotateCylinder(dy);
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
                else snapCylinder();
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
                if (touchDidPan) snapCylinder();
                pinchGesture = true;
                pinchStartDist = Math.max(1e-6, touchDistanceScreen(e.touches));
                pinchStartZoom = ps.viewZoom;
                touchPanLastScreen = null;
            } else if (e.touches.length === 1 && (ps.viewZoom > 1 || canRotateCylinder())) {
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
            if (!pinchGesture && e.touches.length === 1 && touchPanLastScreen && (ps.viewZoom > 1 || canRotateCylinder())) {
                const cur = boardScreenPointFromClient(e.touches[0].clientX, e.touches[0].clientY);
                const dx = cur.x - touchPanLastScreen.x;
                const dy = cur.y - touchPanLastScreen.y;
                if (dx * dx + dy * dy > 9) {
                    touchDidPan = true;
                    e.preventDefault();
                    clearLongMarkTouch();
                    if (ps.viewZoom > 1) {
                        ps.viewCenterX -= dx / ps.viewZoom;
                        ps.viewCenterY -= dy / ps.viewZoom;
                    } else rotateCylinder(dy);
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
                    snapCylinder();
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
            if (touchDidPan) snapCylinder();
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
                if (boardMousePanning) return;
                if (ps.waitingScoreConfirm) {
                    if (ps.isHoverValid) { ps.isHoverValid = false; ps.hoverRow = -1; ps.hoverCol = -1; drawBoardCore(); }
                    return;
                }
                const { x, y } = canvasCoordsFromClient(e.clientX, e.clientY);
                const { row, col } = getClosestIntersection(x, y);
                ps.hoverRow = row; ps.hoverCol = col;
                ps.isHoverValid = (row >= 0 && col >= 0 && ps.board[row][col] === 0);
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
        const subGameSelect = document.getElementById('subGameSelect');
        if (subGameSelect) {
            subGameSelect.innerHTML = '';
            for (const [id, name] of Object.entries(SUB_NAMES)) {
                const option = document.createElement('option');
                option.value = id;
                option.textContent = name;
                subGameSelect.appendChild(option);
            }
            subGameSelect.addEventListener('change', () => {
                const next = subGameSelect.value;
                subGameSelect.value = ps.subGameId;
                if (next !== ps.subGameId && Object.prototype.hasOwnProperty.call(SUB_NAMES, next)
                    && ps.ws && ps.ws.readyState === 1)
                    ps.ws.send(JSON.stringify({ type: 'setSubGame', subGameId: next }));
            });
        }
        syncSubGameChrome();
        connectWebSocket(handleMessage);
        })();
    }
};
