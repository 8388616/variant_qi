window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins["random-colour-wuziqi"] = {
    shell: {
        "title": "随机色五子棋",
        "rulesHtml": "基本规则同五子棋，但每颗棋子的颜色是随机的（Lab 色彩模式：L 固定 50，a、b 各在 -128~127 内随机），落子前双方都能在右侧看到下一手颜色。<br /><br />"
            + "任意一条横/竖/斜线上连续五颗棋子，<b>sum(a) − sum(b) &gt; 512</b> 时<b>黑方</b>获胜；<b>sum(b) − sum(a) &gt; 512</b> 时<b>白方</b>获胜（与棋子归属哪一方无关）。<br /><br />"
            + "棋盘下满仍没有出现上述情况则和棋。<br /><br />",
        "defaultKomiText": "无禁手",
        "boardSizeMin": 7,
        "boardSizeMax": 15,
        "defaultBoardSize": 13,
        "minLib": 1,
        "recordDownloadPrefix": "随机色五子棋",
        "standardWeiqiMatchTime": true,
        "features": {
            "woodTexture": true,
            "editBoard": true
        },
        "editTools": [
            { "value": "empty", "label": "空" },
            { "value": "black", "label": "黑子" },
            { "value": "white", "label": "白子" }
        ]
    },
    mount: function (ctx) {
        var gameType = ctx.gameType;
        var roomId = ctx.roomId;
        var roomPassword = ctx.roomPassword || null;
        var config = ctx.config || {};
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "随机色五子棋";
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;

        var RCW_MARGIN = 512;           // sum(a)-sum(b) 差值门槛（黑胜方向；白胜为反向）
        var RCW_DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];

        (function () {
const ps = {
            BOARD_SIZE: 13,
            KOMI: 0,
            PADDING: 0,
            CELL_SIZE: 0,
            numberOfHands: 1,
            currentPlayer: 1,
            mySlot: null,
            gameOver: false,
            winner: null,
            lastMoveMarkers: [],
            stoneColours: null,          // 每格棋子的 Lab 颜色 { a, b }；空点/未上色为 null
            pendingColor: null,          // 下一手棋子的颜色（服务端已生成并广播）
            liveStoneColours: null,      // 进入试下前的颜色快照（退出时恢复）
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
            isHoverValid: false
        };
        (function initSquareGeometry() {
            const g = QiSquareWeiqiCanvas.computePaddingAndCell(ps.BOARD_SIZE);
            ps.PADDING = g.padding;
            ps.CELL_SIZE = g.cellSize;
            ps.board = Array(ps.BOARD_SIZE).fill().map(() => Array(ps.BOARD_SIZE).fill(0));
            ps.stoneColours = emptyColourGrid(ps.BOARD_SIZE);
        })();

        /* ---------- 随机色相关的小工具（与 games/random-colour-wuziqi.js 同口径） ---------- */

        function emptyColourGrid(n) {
            return Array.from({ length: n }, () => Array(n).fill(null));
        }

        function cloneColour(c) {
            return c && typeof c === 'object' && Number.isFinite(Number(c.a)) && Number.isFinite(Number(c.b))
                ? { a: Number(c.a), b: Number(c.b) }
                : null;
        }

        function cloneColourGrid(grid, n) {
            const out = emptyColourGrid(n);
            if (!Array.isArray(grid)) return out;
            for (let r = 0; r < n; r++) {
                const srcRow = Array.isArray(grid[r]) ? grid[r] : [];
                for (let c = 0; c < n; c++) out[r][c] = cloneColour(srcRow[c]);
            }
            return out;
        }

        function randomChannel() {
            return -128 + Math.floor(Math.random() * 256);   // -128~127
        }

        function randomColour() {
            return { a: randomChannel(), b: randomChannel() };
        }

        /* ---------- Lab（L 固定 50）→ sRGB：棋种自带，不依赖 room.js 是否更新到新版 ---------- */

        function labToRgb(colour) {
            if (!colour || typeof colour !== 'object') return null;
            const labA = Number(colour.a);
            const labB = Number(colour.b);
            if (!Number.isFinite(labA) || !Number.isFinite(labB)) return null;
            const fy = (50 + 16) / 116;
            const fx = fy + labA / 500;
            const fz = fy - labB / 200;
            const finv = (t) => {
                const t3 = t * t * t;
                return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787;
            };
            const X = 0.95047 * finv(fx);
            const Y = 1.00000 * finv(fy);
            const Z = 1.08883 * finv(fz);
            const linR = X * 3.2406 + Y * -1.5372 + Z * -0.4986;
            const linG = X * -0.9689 + Y * 1.8758 + Z * 0.0415;
            const linB = X * 0.0557 + Y * -0.2040 + Z * 1.0570;
            const gamma = (v) => (v > 0.0031308 ? 1.055 * Math.pow(v, 1 / 2.4) - 0.055 : 12.92 * v);
            const toByte = (v) => Math.max(0, Math.min(255, Math.round(gamma(v) * 255)));
            return { r: toByte(linR), g: toByte(linG), b: toByte(linB) };
        }

        function rgbCss(rgb) {
            return rgb ? `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})` : '#888';
        }

        function mixRgb(rgb, target, t) {
            if (!rgb) return null;
            const k = Math.max(0, Math.min(1, Number(t) || 0));
            return {
                r: Math.round(rgb.r + (target.r - rgb.r) * k),
                g: Math.round(rgb.g + (target.g - rgb.g) * k),
                b: Math.round(rgb.b + (target.b - rgb.b) * k)
            };
        }

        /** 与服务器同一套判胜：任意横/竖/斜连续五子 sum(a)-sum(b) 或反向超过 512 */
        function checkColourWin(board, colours, n) {
            let bestBlack = -Infinity;
            let bestWhite = -Infinity;
            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    if (board[r][c] !== 1 && board[r][c] !== 2) continue;
                    for (const [dr, dc] of RCW_DIRS) {
                        let sumA = 0;
                        let sumB = 0;
                        let complete = true;
                        for (let k = 0; k < 5; k++) {
                            const rr = r + dr * k;
                            const cc = c + dc * k;
                            if (rr < 0 || rr >= n || cc < 0 || cc >= n) { complete = false; break; }
                            const colour = colours[rr] && colours[rr][cc];
                            if (board[rr][cc] === 0 || !colour) { complete = false; break; }
                            sumA += colour.a;
                            sumB += colour.b;
                        }
                        if (!complete) continue;
                        const diff = sumA - sumB;
                        if (diff > bestBlack) bestBlack = diff;
                        if (-diff > bestWhite) bestWhite = -diff;
                    }
                }
            }
            const blackWins = bestBlack > RCW_MARGIN;
            const whiteWins = bestWhite > RCW_MARGIN;
            if (blackWins && whiteWins) return bestBlack >= bestWhite ? 'player1' : 'player2';
            if (blackWins) return 'player1';
            if (whiteWins) return 'player2';
            return null;
        }

const BOARD_MARK_CHAR_LIST = (() => {
            const a = [];
            a.push('?', '!');
            for (let i = 0; i < 26; i++) a.push(String.fromCharCode(65 + i));
            a.push('△', '▽', '♡', '○', '◇', '□', '☆', '×', '🚩');
            return a;
        })();

        const komiInfo = document.getElementById('komiInfo');
        const canvas = document.getElementById('goBoard');
        const ctx = canvas.getContext('2d');
        const turnDisplay = document.getElementById('turnDisplay');
        const colorStatus = document.getElementById('colorStatus');
const scoreTitle = document.getElementById('scoreTitle');
        const scoreBoard = document.getElementById('scoreBoard');
        const leadInfo = document.getElementById('leadInfo');
        const boardMarkSelect = document.getElementById('boardMarkSelect');

        QiSquareWeiqiCanvas.initBoardMarkSelectDom(boardMarkSelect, BOARD_MARK_CHAR_LIST);
        QiSquareWeiqiCanvas.initBoardMarkFoldDom(
            document.getElementById('boardMarkPanel'),
            document.getElementById('boardMarkFoldBtn'),
            document.getElementById('boardMarkExpandBtn')
        );

        const isMouseDevice = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

        const domPage = {
            turnDisplay,
            scoreTitle,
            scoreBoard,
            leadInfo,
            scoreConfirmPanel: null,
            scoreConfirmText: null,
            komiInfo,
            canvas,
            ctx,
            boardMarkSelect,
            colorStatus
        };

        /* ---------- 自绘棋盘：彩色棋子 ----------
         * 不依赖公共 room.js 是否更新到「支持 stoneColourAt」的新版本：走一直存在的 opts.drawBoard
         * 自绘入口，棋种自己画棋盘、棋子、标记、悬停与回放，保证旧/新部署都能显示随机色棋子。 */

        function getBoardViewTransform() {
            const cs = QiSquareWeiqiCanvas.DEFAULT_CANVAS_SIZE;
            const zRaw = ps.viewZoom;
            const z = typeof zRaw === 'number' && zRaw >= 1 ? Math.min(10, zRaw) : 1;
            const vcx = typeof ps.viewCenterX === 'number' ? ps.viewCenterX : cs / 2;
            const vcy = typeof ps.viewCenterY === 'number' ? ps.viewCenterY : cs / 2;
            return { z, vcx, vcy, cs };
        }

        function isUserBoardMarkVisibleAt(r, c) {
            if (ps.showEstimateActive) return false;
            if (r < 0 || r >= ps.BOARD_SIZE || c < 0 || c >= ps.BOARD_SIZE) return false;
            if (QiSquareWeiqiCanvas.isStoneCellValue(ps.board[r][c])) return false;
            return true;
        }

        /** 与公共运行时同口径的「显示手数」：回放/试下用各自步数，直播用 moveLog */
        function computeStoneNumbers() {
            const nums = Array(ps.BOARD_SIZE).fill().map(() => Array(ps.BOARD_SIZE).fill(0));
            const markAt = (markers, i) => {
                if (!markers || markers.length === 0) return;
                const m = markers[0];
                if (m.row < ps.BOARD_SIZE && m.col < ps.BOARD_SIZE && ps.board[m.row][m.col] !== 0)
                    nums[m.row][m.col] = i;
            };
            if (ps.replayMode && ps.tryPlayMode) {
                for (let i = 1; i <= ps.tryPlayStep; i++) markAt(ps.tryPlayMarkers[i], i);
            } else if (ps.replayMode) {
                for (let i = 1; i <= ps.replayStep; i++) markAt(ps.replayMarkers[i], i);
            } else if (ps.liveReplayBoards.length && ps.liveViewStep < ps.liveReplayBoards.length - 1) {
                for (let i = 1; i <= ps.liveViewStep; i++) markAt(ps.liveReplayMarkers[i], i);
            } else {
                for (let i = 0; i < ps.moveLog.length; i++) {
                    const m = ps.moveLog[i];
                    if (m && m.capture) continue;
                    if (m && m.row != null && m.col != null
                        && m.row < ps.BOARD_SIZE && m.col < ps.BOARD_SIZE && ps.board[m.row][m.col] !== 0)
                        nums[m.row][m.col] = i + 1;
                }
            }
            return nums;
        }

        /** 一颗棋子：有颜色时按「双人四色围棋红/蓝子」的三段明暗关系做平滑渐变（5 个停靠点，
         *  高光更柔、外圈更接近棋子自身的暗部色），阴影也取棋子暗部色而不是纯黑，让亮部→暗部→阴影过渡自然；
         *  没有颜色时回退成原本的黑/白子（含原本的高光点）。 */
        function drawOneStone(context, x, y, radius, val, colour, showMoveNumbers, shInv) {
            const glossOffset = QiSquareWeiqiCanvas.stoneHighlightOffset(radius, 3 * shInv, val);
            const rgb = labToRgb(colour);
            const shade = rgb ? mixRgb(rgb, { r: 0, g: 0, b: 0 }, 0.45) : null;
            const strength = QiSquareWeiqiCanvas.stoneShadeStrength();
            context.save();
            context.shadowBlur = (rgb ? 7 : 6) * shInv;
            context.shadowColor = shade ? `rgba(${shade.r},${shade.g},${shade.b},${0.45 * strength})` : QiSquareWeiqiCanvas.stoneShadowColor();
            context.shadowOffsetY = 2 * shInv;
            const grad = context.createRadialGradient(x - glossOffset, y - glossOffset, radius * 0.2, x, y, rgb ? radius * 1.15 : radius * 1.2);
            if (rgb) {
                // 与红/蓝子同一明暗比例（左上提亮、外圈压暗），中间插入两个过渡停靠点，避免亮部与暗部/阴影之间出现硬边
                grad.addColorStop(0, rgbCss(mixRgb(rgb, { r: 255, g: 255, b: 255 }, 0.12)));
                grad.addColorStop(0.3, rgbCss(mixRgb(rgb, { r: 255, g: 255, b: 255 }, 0.04)));
                grad.addColorStop(0.58, rgbCss(rgb));
                grad.addColorStop(0.82, rgbCss(mixRgb(rgb, { r: 0, g: 0, b: 0 }, 0.12 * strength)));
                grad.addColorStop(1, rgbCss(mixRgb(rgb, { r: 0, g: 0, b: 0 }, 0.30 * strength)));
            } else if (val === 1) {
                grad.addColorStop(0, '#444');
                grad.addColorStop(0.6, '#222');
                grad.addColorStop(1, QiSquareWeiqiCanvas.stoneRimColor('#111', '#222'));
            } else {
                grad.addColorStop(0, '#fff');
                grad.addColorStop(0.5, '#eee');
                grad.addColorStop(1, QiSquareWeiqiCanvas.stoneRimColor('#aaa', '#eee'));
            }
            context.beginPath();
            QiSquareWeiqiCanvas.traceStoneOutline(context, x, y, radius, undefined, val);
            context.fillStyle = grad;
            context.fill();
            context.restore();
            // 彩色棋子不画高光点（四色棋红/蓝同款做法）；黑白回退子保留原本的小高光
            if (!rgb && !showMoveNumbers) {
                context.beginPath();
                context.arc(x - glossOffset, y - glossOffset, radius * 0.15, 0, 2 * Math.PI);
                context.fillStyle = val === 1 ? '#444' : '#fff';
                context.fill();
            }
        }

        function drawBoardImpl() {
            const C = QiSquareWeiqiCanvas;
            const d = C.draw;
            const cs = C.DEFAULT_CANVAS_SIZE;
            const cellSize = ps.CELL_SIZE;
            const { z, vcx, vcy } = getBoardViewTransform();
            d.clear(ctx, cs);
            C.drawSquareBoardBase(ctx, ps.BOARD_SIZE, ps.PADDING, cellSize, cs, z, vcx, vcy);
            const useView = z > 1;
            const invZ = useView ? 1 / z : 1;
            if (useView) {
                ctx.save();
                ctx.translate(cs / 2, cs / 2);
                ctx.scale(z, z);
                ctx.translate(-vcx, -vcy);
            }
            const stoneRadius = cellSize * 0.44;
            const markLenDefault = cellSize * 0.352;
            const lowerLastMoveMarker = ps.showMoveNumbers || ps.showEstimateActive;
            if (lowerLastMoveMarker) {
                d.lastMoveMarkersLower(ctx, ps.lastMoveMarkers, ps.PADDING, cellSize, stoneRadius, ps.BOARD_SIZE);
            }
            for (let r = 0; r < ps.BOARD_SIZE; r++) {
                const row = ps.board[r];
                if (!row) continue;
                for (let c = 0; c < ps.BOARD_SIZE; c++) {
                    const val = row[c];
                    if (val !== 1 && val !== 2) continue;
                    const x = ps.PADDING + c * cellSize;
                    const y = ps.PADDING + (ps.BOARD_SIZE - 1 - r) * cellSize;
                    const colour = ps.stoneColours && ps.stoneColours[r] && ps.stoneColours[r][c];
                    drawOneStone(ctx, x, y, stoneRadius, val, colour, ps.showMoveNumbers, invZ);
                }
            }
            if (!lowerLastMoveMarker) {
                d.lastMoveMarkersUpper(ctx, ps.lastMoveMarkers, ps.PADDING, cellSize, markLenDefault, ps.BOARD_SIZE);
            }
            d.userBoardMarks(ctx, ps.userBoardMarks, ps.BOARD_SIZE, ps.PADDING, cellSize, isUserBoardMarkVisibleAt,
                { board: ps.board, stoneMarks: ps.userStoneMarks, live: C.boardMarksLiveLatest(ps) });
            if (ps.showMoveNumbers) {
                d.moveNumbersOnStones(ctx, computeStoneNumbers(), ps.board, ps.BOARD_SIZE, ps.PADDING, cellSize);
            }
            if (ps.editModeEnabled) {
                d.hoverPreviewStone(ctx, ps.hoverRow, ps.hoverCol, ps.board, ps.PADDING, cellSize, {
                    tryPlayMode: ps.tryPlayMode,
                    tryPlayCurrentPlayer: ps.tryPlayCurrentPlayer,
                    gameOver: ps.gameOver,
                    isMyTurn: ps.isMyTurn,
                    mySlot: ps.mySlot,
                    isHoverValid: ps.isHoverValid,
                    hoverCapture: !!ps.hoverCapture,
                    pageState: ps,
                    editModeEnabled: true,
                    editTool: ps.editTool,
                    holeDisplayStyle: ps.holeDisplayStyle,
                    boardSize: ps.BOARD_SIZE
                });
            } else {
                const canHover = ps.tryPlayMode || (!ps.gameOver && ps.isMyTurn);
                const hoverRow = ps.hoverRow;
                const hoverCol = ps.hoverCol;
                const hoverable = canHover && hoverRow >= 0 && hoverCol >= 0 && ps.isHoverValid && !ps.hoverCapture
                    && ps.board[hoverRow] && ps.board[hoverRow][hoverCol] === 0;
                if (hoverable) {
                    const x = ps.PADDING + hoverCol * cellSize;
                    const y = ps.PADDING + (ps.BOARD_SIZE - 1 - hoverRow) * cellSize;
                    const rgb = ps.tryPlayMode ? null : labToRgb(ps.pendingColor);
                    ctx.save();
                    ctx.globalAlpha = 0.45;
                    ctx.beginPath();
                    QiSquareWeiqiCanvas.traceStoneOutline(ctx, x, y, stoneRadius, undefined, ps.tryPlayMode ? ps.tryPlayCurrentPlayer : (ps.mySlot === 'player1' ? 1 : 2));
                    ctx.fillStyle = rgb ? rgbCss(rgb) : (ps.tryPlayCurrentPlayer === 1 ? '#222' : '#fff');
                    ctx.fill();
                    ctx.restore();
                }
            }
            if (ps.hoverCapture) {
                d.hoverCaptureRing(ctx, ps.hoverRow, ps.hoverCol, ps.PADDING, cellSize, stoneRadius, {
                    tryPlayMode: ps.tryPlayMode,
                    gameOver: ps.gameOver,
                    isMyTurn: ps.isMyTurn || !!ps.editModeEnabled,
                    isHoverValid: ps.isHoverValid,
                    hoverCapture: !!ps.hoverCapture,
                    strokeInvScale: invZ,
                    boardSize: ps.BOARD_SIZE
                });
            }
            if (ps.showEstimateActive && ps.cachedLiveBoard && ps.cachedTerritory) {
                d.estimateOverlay(ctx, ps.board, ps.BOARD_SIZE, ps.PADDING, cellSize, ps.cachedLiveBoard, ps.cachedTerritory);
            }
            if (useView) ctx.restore();
            C.syncBoardWoodView(canvas, z, vcx, vcy, cs);
        }

        /** 与棋盘棋子同样的渐变/光影观感的小棋子（leadInfo 里只显示这一颗棋子） */
        function makeStoneIcon(colour, sizePx) {
            const rgb = labToRgb(colour);
            if (!rgb) return null;
            // 与 drawOneStone 的彩色棋子完全同一套渐变（5 个停靠点、阴影取棋子暗部色）
            const light = mixRgb(rgb, { r: 255, g: 255, b: 255 }, 0.12);
            const light2 = mixRgb(rgb, { r: 255, g: 255, b: 255 }, 0.04);
            const dark1 = mixRgb(rgb, { r: 0, g: 0, b: 0 }, 0.12);
            const dark2 = mixRgb(rgb, { r: 0, g: 0, b: 0 }, 0.30);
            const shade = mixRgb(rgb, { r: 0, g: 0, b: 0 }, 0.45);
            const span = document.createElement('span');
            span.className = 'rcw-stone';
            span.style.cssText = 'display:inline-block;width:' + sizePx + 'px;height:' + sizePx + 'px;'
                + 'border-radius:50%;vertical-align:-5px;'
                + 'background:radial-gradient(circle at 35% 30%,' + rgbCss(light) + ' 0%,'
                + rgbCss(light2) + ' 30%,' + rgbCss(rgb) + ' 58%,'
                + rgbCss(dark1) + ' 82%,' + rgbCss(dark2) + ' 100%);'
                + 'box-shadow:0 2px 5px rgba(' + shade.r + ',' + shade.g + ',' + shade.b + ',.45);';
            return span;
        }

        function updateColourInfo() {
            if (ps.gameOver) {
                scoreBoard.textContent = '';
                leadInfo.textContent = '对局结束';
                return;
            }
            const colour = ps.pendingColor;
            if (!colour) {
                scoreTitle.textContent = '随机色五子棋';
                scoreBoard.textContent = '';
                leadInfo.textContent = '等待开局';
                return;
            }
            scoreTitle.textContent = '下一手颜色';
            // 不显示 L/a/b 数值：只留 leadInfo 里的那颗棋子
            scoreBoard.textContent = '';
            leadInfo.textContent = '';
            const icon = makeStoneIcon(colour, 24);
            if (icon) leadInfo.appendChild(icon);
        }
        updateColourInfo();

        let page;
        page = QiWeiqiSquarePageRuntime.create(ps, domPage, {
            enableEditBoard: true,
            recordDownloadPrefix,
            komiInfoText: '无禁手',
            gameType,
            roomId,
            roomPassword,
            isMouseDevice,
            replayGameButtonIds: ['passBtn', 'undoBtn', 'resignBtn', 'drawBtn'],
            // 棋种自绘（彩色棋子 + 随机色悬停预览），不依赖 room.js 的彩色棋子钩子版本
            drawBoard: drawBoardImpl,
            tryPlaceStone: (b, r, c, pv) => QiWeiqiSquarePageRuntime.tryPlaceStoneWuziqi(
                b, r, c, pv, ps.BOARD_SIZE, QiSquareWeiqiCanvas.deepCopyBoard
            ),
            enterReplayMode(data) {
                const bs = data.boardSize != null ? Number(data.boardSize) : ps.BOARD_SIZE;
                const snaps = QiWeiqiSquarePageRuntime.buildWuziqiReplaySnapshotsFromMoves(
                    data.moves, bs, false, () => page.initBoardArray(bs), QiSquareWeiqiCanvas.deepCopyBoard
                );
                if (!snaps || snaps.length === 0) return;
                if (bs !== ps.BOARD_SIZE) {
                    ps.BOARD_SIZE = bs;
                    ps.board = page.initBoardArray(bs);
                    page.updateBoardGeometry();
                    const bsEl = document.getElementById('boardSizeSelect');
                    if (bsEl) bsEl.value = String(bs);
                }
                ps.replayBoards = snaps.map(s => QiSquareWeiqiCanvas.deepCopyBoard(s.board));
                ps.replayMarkers = snaps.map(s => (s.lastMoveMarkers || []).map(m => ({ ...m })));
                ps.replayStepPlayers = snaps.map((s, i) => {
                    if (i === 0) return 0;
                    const moves = data.moves || [];
                    const raw = moves[i - 1];
                    const parsed = QiWeiqiSquarePageRuntime.parseWuziqiRecordMoveEntry(raw);
                    if (parsed) return parsed.player === 'player1' ? 1 : 2;
                    return i % 2 === 1 ? 1 : 2;
                });
                ps.replayTotalSteps = ps.replayBoards.length - 1;
                ps.replayMode = true;
                const slider = document.getElementById('replaySlider');
                slider.max = ps.replayTotalSteps;
                page.setReplayStep(ps.replayTotalSteps);
                page.updateReplayUI();
            },
            onEnterTryPlay() {
                ps.liveStoneColours = cloneColourGrid(ps.stoneColours, ps.BOARD_SIZE);
            },
            onExitTryPlay() {
                if (ps.liveStoneColours) ps.stoneColours = ps.liveStoneColours;
                ps.liveStoneColours = null;
                if (typeof drawBoard === 'function') drawBoard();
            },
            tryPlayMove(row, col) {
                if (ps.board[row][col] !== 0) return false;
                const playerVal = ps.tryPlayCurrentPlayer;
                const newBoard = QiWeiqiSquarePageRuntime.tryPlaceStoneWuziqi(
                    ps.board, row, col, playerVal, ps.BOARD_SIZE, QiSquareWeiqiCanvas.deepCopyBoard
                );
                if (!newBoard) return false;
                // 试下也按规则随机颜色（本地演示，不写回服务器）
                if (!ps.stoneColours) ps.stoneColours = emptyColourGrid(ps.BOARD_SIZE);
                if (ps.stoneColours[row]) ps.stoneColours[row][col] = randomColour();
                if (ps.tryPlayStep < ps.tryPlayTotalSteps) {
                    ps.tryPlayBoards.length = ps.tryPlayStep + 1;
                    ps.tryPlayMarkers.length = ps.tryPlayStep + 1;
                }
                ps.tryPlayBoards.push(QiSquareWeiqiCanvas.deepCopyBoard(newBoard));
                ps.tryPlayMarkers.push([{ row, col, color: playerVal }]);
                ps.tryPlayTotalSteps = ps.tryPlayBoards.length - 1;
                ps.tryPlayStep = ps.tryPlayTotalSteps;
                ps.tryPlayCurrentPlayer = 3 - ps.tryPlayCurrentPlayer;
                ps.board = QiSquareWeiqiCanvas.deepCopyBoard(newBoard);
                ps.lastMoveMarkers = [{ row, col, color: playerVal }];
                ps.gameOver = false;
                ps.winner = null;
                const winner = checkColourWin(ps.board, ps.stoneColours, ps.BOARD_SIZE);
                if (winner) {
                    ps.gameOver = true;
                    ps.winner = winner;
                }
                const slider = document.getElementById('replaySlider');
                slider.max = ps.tryPlayTotalSteps;
                slider.value = ps.tryPlayStep;
                page.updateTryPlayDisplay();
                page.drawBoard();
                return true;
            }
        });

        const _sync0 = page.syncState;
        page.syncState = function (state) {
            if (!state.moveCoords && state.moveHistory) {
                state.moveCoords = state.moveHistory.map(m =>
                    (m.type === 'pass')
                        ? { type: 'pass', player: m.player }
                        : { type: 'move', player: m.player, row: m.row, col: m.col }
                );
            }
            // 先更新颜色再交给公共同步（公共同步会立刻 drawBoard）
            const size = Number(state.boardSize) || ps.BOARD_SIZE;
            if (Array.isArray(state.stoneColors)) ps.stoneColours = cloneColourGrid(state.stoneColors, size);
            if (Object.prototype.hasOwnProperty.call(state, 'pendingColor')) {
                ps.pendingColor = state.pendingColor ? cloneColour(state.pendingColor) : null;
            }
            _sync0(state);
            updateColourInfo();
        };

        const {
            mobileTwoStepPlacing,
            clearMobileMovePreview,
            drawBoard,
            updateTurn,
            downloadRecord,
            enterReplayMode,
            exitReplayMode,
            setReplayStep,
            updateReplayUI,
            enterTryPlay,
            exitTryPlay,
            tryPlayMove,
            setTryPlayStep,
            updateTryPlayDisplay,
            setLiveViewStep,
            connectWebSocket,
            initBoardArray,
            updateBoardGeometry,
            syncState,
            commitMove,
            getClosestIntersection,
            canvasCoordsFromClient,
            applyUserBoardMark
        } = page;

        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
            onNewGameStarted() {
                if (page && page.clearEditModeUi) page.clearEditModeUi();
                updateColourInfo();
            },
            standardWeiqiMatchTime,
            boardSeatOverlay: true,
            roomId,
            gameType,
            pageState: ps,
            drawBoard,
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
syncState: page.syncState,
            updateBoardGeometry,
            initBoardArray,
            exitReplayMode,
            clearEstimate: () => {},
            hideScoreConfirm: () => {},
            showEstimate: () => {},
            clearMobileMovePreview,
            downloadRecord,
            enterReplayMode,
            updateTurn,
            updateReplayUI,
            showScoreConfirm: () => {},
            isMouseDevice
        });
        const handleMessage = _weiqiBindings.handleMessage;
        const updateRecordButtons = _weiqiBindings.updateRecordButtons;
        const updateRadioStyles = _weiqiBindings.updateRadioStyles;

        let suppressCanvasClickAfterLongMark = false;

        canvas.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            const { x, y } = canvasCoordsFromClient(e.clientX, e.clientY);
            const { row, col } = getClosestIntersection(x, y);
            applyUserBoardMark(row, col);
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
                const { x, y } = canvasCoordsFromClient(longMarkStart.clientX, longMarkStart.clientY);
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
            if (suppressCanvasClickAfterLongMark) {
                e.preventDefault();
                return;
            }
            const rect = canvas.getBoundingClientRect();
            const scale = 600 / rect.width;
            const x = (e.clientX - rect.left) * scale;
            const y = (e.clientY - rect.top) * scale;
            const { row, col } = getClosestIntersection(x, y);
            const m2 = mobileTwoStepPlacing();
            if (ps.tryPlayMode && ps.replayMode) {
                if (row < 0 || col < 0) {
                    if (m2) { clearMobileMovePreview(); drawBoard(); }
                    return;
                }
                if (ps.board[row][col] !== 0) return;
                if (m2) {
                    if (ps.hoverRow === row && ps.hoverCol === col && ps.isHoverValid) {
                        clearMobileMovePreview();
                        tryPlayMove(row, col);
                    } else {
                        ps.hoverRow = row;
                        ps.hoverCol = col;
                        ps.isHoverValid = true;
                        drawBoard();
                    }
                    return;
                }
                tryPlayMove(row, col);
                return;
            }
            const ltLive = ps.liveReplayBoards.length > 0 ? ps.liveReplayBoards.length - 1 : 0;
            if (!ps.replayMode && ps.liveReplayBoards.length && ps.liveViewStep < ltLive) return;
            if (ps.gameOver) return;
            if (!ps.isMyTurn) return;
            if (row < 0 || col < 0) {
                if (m2) { clearMobileMovePreview(); drawBoard(); }
                return;
            }
            if (ps.board[row][col] !== 0) return;
            if (m2) {
                if (ps.hoverRow === row && ps.hoverCol === col && ps.isHoverValid) {
                    clearMobileMovePreview();
                    commitMove(row, col);
                    drawBoard();
                } else {
                    ps.hoverRow = row;
                    ps.hoverCol = col;
                    ps.isHoverValid = true;
                    drawBoard();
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
                ps.hoverRow = row; ps.hoverCol = col;
                ps.isHoverValid = (row >= 0 && col >= 0 && ps.board[row][col] === 0);
                drawBoard();
            });
            canvas.addEventListener('mouseleave', () => {
                ps.isHoverValid = false;
                ps.hoverRow = -1; ps.hoverCol = -1;
                drawBoard();
            });
        }
        connectWebSocket(handleMessage);
        })();
    }
};
