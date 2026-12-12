window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins['reversi-weiqi'] = {
    shell: {
        "title": "翻转围棋",
        "rulesHtml": "基本规则同围棋。<br /><br />"
            + "提子时，被提的棋子翻转为己方棋子。不允许自杀。<br /><br />",
        "defaultKomiText": "黑贴白9.75点",
        "boardSizeMin": 7,
        "boardSizeMax": 21,
        "defaultBoardSize": 19,
        "minLib": 1,
        "recordDownloadPrefix": "翻转围棋",
        "useBenson": false,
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
            }
        ]
    },
    mount: function (ctx) {
        var gameType = ctx.gameType;
        var roomId = ctx.roomId;
        var roomPassword = ctx.roomPassword || null;
        var config = ctx.config || {};
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "翻转围棋";
        var minLib = config.minLib != null ? config.minLib : 1;
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;

        (function () {
        const PAPER_ID = 'paper-and-pencil-weiqi';
        const SUB_GAME_NAMES = new Map([[gameType, '翻转围棋'], [PAPER_ID, '纸笔围棋']]);
        const FORBIDDEN = -5;
        const PAPER_RULES = '基本规则同围棋。<br /><br />'
            + '提子时，被提的棋子变成禁入点。禁入点提供气。<br /><br />不允许自杀。<br /><br />';
// ======================== 配置 ========================
        const ps = {
            subGameId: gameType,
            BOARD_SIZE: 19,
            KOMI: 9.75,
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
        // 与服务端一致，禁入点只在算气和最近归属时视为空点。
        const copyForRules = board => ps.subGameId === PAPER_ID
            ? board.map(line => line.map(v => v === FORBIDDEN ? 0 : v))
            : board.map(line => line.slice());

        /** 将整条棋链改为 toVal。 */
        function flipGroup(board, row, col, fromVal, toVal) {
            const size = ps.BOARD_SIZE;
            const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
            const stack = [[row, col]];
            const seen = new Set([row + ',' + col]);
            while (stack.length) {
                const [r, c] = stack.pop();
                board[r][c] = toVal;
                for (const [dr, dc] of dirs) {
                    const nr = r + dr;
                    const nc = c + dc;
                    if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
                    if (board[nr][nc] !== fromVal) continue;
                    const key = nr + ',' + nc;
                    if (seen.has(key)) continue;
                    seen.add(key);
                    stack.push([nr, nc]);
                }
            }
        }

        /** 试下和回放与服务端共用相同的提子顺序。 */
        function tryPlaceStoneFlip(boardBefore, row, col, playerVal) {
            const RT = window.QiWeiqiSquarePageRuntime;
            const size = ps.BOARD_SIZE;
            if (row < 0 || row >= size || col < 0 || col >= size) return null;
            if (boardBefore[row][col] !== 0) return null;
            const enemy = 3 - playerVal;
            const paper = ps.subGameId === PAPER_ID;
            const newBoard = copyForRules(boardBefore);
            newBoard[row][col] = playerVal;
            const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
            const checked = new Set();
            for (const [dr, dc] of dirs) {
                const nr = row + dr;
                const nc = col + dc;
                if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
                if (newBoard[nr][nc] !== enemy) continue;
                const key = nr + ',' + nc;
                if (checked.has(key)) continue;
                checked.add(key);
                if (RT.countGroupLiberties(newBoard, nr, nc, size) < 1) {
                    flipGroup(newBoard, nr, nc, enemy, paper ? 0 : playerVal);
                }
            }
            if (RT.countGroupLiberties(newBoard, row, col, size) < 1) return null;   // 禁止自杀
            if (paper) {
                for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
                    if (boardBefore[r][c] !== 0 && newBoard[r][c] === 0) newBoard[r][c] = FORBIDDEN;
                }
            }
            return newBoard;
        }

        // B 版刻印：方端朱红叉，槽内上沿较暗，下沿露出木色高光。
        let forbiddenStamp;
        function createForbiddenStamp() {
            const stamp = document.createElement('canvas');
            // 原稿中棋子直径为 160，刻槽外宽 110，槽内两笔各宽约 19。
            stamp.width = stamp.height = 256;
            const brush = stamp.getContext('2d');
            brush.setTransform(2, 0, 0, 2, 128, 128);
            brush.lineJoin = 'round';
            function traceCross() {
                brush.moveTo(-52, -39);
                for (let i = 0; i < 4; i++) {
                    brush.lineTo(-39, -52);
                    brush.lineTo(0, -13);
                    brush.lineTo(39, -52);
                    brush.rotate(Math.PI / 2);
                }
                brush.closePath();
            }
            // 先画木质切边，朝上的切边暗，朝下的切边接光。
            brush.beginPath();
            traceCross();
            brush.lineWidth = 5;
            brush.strokeStyle = '#ffdfa7';
            brush.stroke();
            brush.translate(0, -2);
            brush.beginPath();
            traceCross();
            brush.lineWidth = 3;
            brush.strokeStyle = '#b97336';
            brush.stroke();
            brush.translate(0, 2);
            brush.beginPath();
            traceCross();
            const red = brush.createRadialGradient(0, 0, 4, 0, 0, 66);
            red.addColorStop(0, '#ba3c25');
            red.addColorStop(.8, '#b43c23');
            red.addColorStop(1, '#a3331b');
            brush.fillStyle = red;
            brush.fill();
            // 用槽外区域投影到槽内，沿每一段斜边和端面产生内阴影。
            brush.clip();
            brush.beginPath();
            brush.rect(-80, -80, 160, 160);
            traceCross();
            brush.shadowColor = 'rgba(55, 8, 0, .85)';
            brush.shadowOffsetY = 5;
            brush.shadowBlur = 10;
            brush.fill('evenodd');
            return stamp;
        }

        // F3：沿红叉的四臂裁出朝向数字的圆头，按位数给原手数留空。
        function drawNumberedCross(x, y, cell, num) {
            const d = QiSquareWeiqiCanvas.draw;
            d.boardMarkGap(ctx, x, y, cell);
            const start = num < 10 ? .195 : num < 100 ? .253 : .259;
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(cell, cell);
            ctx.beginPath();
            for (let i = 0; i < 4; i++) {
                ctx.save();
                ctx.rotate(Math.PI / 4 + i * Math.PI / 2);
                ctx.roundRect(start, -.062, .36, .124, [.062, 0, 0, .062]);
                ctx.restore();
            }
            ctx.clip();
            ctx.drawImage(forbiddenStamp, -.4175, -.4175, .835, .835);
            ctx.restore();
            d.moveNumberAt(ctx, num, x, y, cell, '#000');
        }

        function drawForbiddenPoints(nums) {
            const cell = ps.CELL_SIZE;
            ctx.save();
            if (ps.viewZoom > 1) {
                ctx.translate(BOARD_VIEW_CS / 2, BOARD_VIEW_CS / 2);
                ctx.scale(ps.viewZoom, ps.viewZoom);
                ctx.translate(-ps.viewCenterX, -ps.viewCenterY);
            }
            ctx.translate(ps.PADDING, ps.PADDING);
            for (let r = 0; r < ps.BOARD_SIZE; r++) for (let c = 0; c < ps.BOARD_SIZE; c++) {
                if (ps.board[r][c] !== FORBIDDEN) continue;
                const x = c * cell, y = (ps.BOARD_SIZE - 1 - r) * cell;
                forbiddenStamp ??= createForbiddenStamp();
                if (nums?.[r]?.[c] && !ps.showEstimateActive && !ps.userBoardMarks?.[r + ',' + c]) {
                    drawNumberedCross(x, y, cell, nums[r][c]);
                    continue;
                }
                ctx.drawImage(forbiddenStamp, x - cell * .352, y - cell * .352, cell * .704, cell * .704);
                const owner = ps.showEstimateActive && ps.cachedTerritory?.[r]?.[c];
                if (owner === 1 || owner === 2) {
                    ctx.fillStyle = owner === 1 ? '#222' : '#f0f0f0';
                    ctx.fillRect(x - cell * .11, y - cell * .11, cell * .22, cell * .22);
                }
            }
            ctx.restore();
        }

        // 变体：形势判断/数点只用最近归属档（公共钩子；档位见 shell.useBenson）
        const scoringHooks = QiWeiqiSquarePageRuntime.weiqiScoringHooks(config.useBenson !== false, {
            boardSize: () => ps.BOARD_SIZE,
            copyBoard: copyForRules,
            maxWeakLiberties: 2
        });

        const page = QiWeiqiSquarePageRuntime.create(ps, domPage, {
            enableEditBoard: true,
            recordDownloadPrefix,
            minLib,
            tryPlaceStone: tryPlaceStoneFlip,
            ...scoringHooks,
            gameType,
            roomId,
            roomPassword,
            isMouseDevice,
            afterDrawBoard(nums) {
                if (ps.subGameId === PAPER_ID) drawForbiddenPoints(nums);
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
            downloadRecord: data => QiSquareWeiqiCanvas.downloadWeiqiJsonRecord(data, SUB_GAME_NAMES.get(ps.subGameId)),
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
            ps.viewCenterY = ps.PADDING + m.row * ps.CELL_SIZE;
            clampBoardView();
            drawBoardCore();
        }

        const subGameSelect = document.getElementById('subGameSelect');
        function syncSubGameControls() {
            if (subGameSelect) {
                subGameSelect.value = ps.subGameId;
                window.QiRoomGameSwitcher?.syncSettingsSelect(subGameSelect);
            }
            const title = document.getElementById('rulesTitle');
            const body = document.getElementById('rulesBody');
            if (title) title.textContent = SUB_GAME_NAMES.get(ps.subGameId);
            if (body) body.innerHTML = ps.subGameId === PAPER_ID
                ? PAPER_RULES : config.rulesHtml || window.RoomPlugins[gameType].shell.rulesHtml;
        }

        function handleMessage(msg) {
            const next = (msg.state || msg).subGameId;
            if (SUB_GAME_NAMES.has(next) && next !== ps.subGameId) {
                if (ps.tryPlayMode) exitTryPlay();
                if (ps.replayMode) exitReplayMode();
                page.clearEditModeUi();
                ps.liveReplayBoards = [];
                ps.userBoardMarks = Object.create(null);
                ps.userStoneMarks = Object.create(null);
                clearMobileMovePreview();
                ps.subGameId = next;
                syncSubGameControls();
            }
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
        syncSubGameControls();
        connectWebSocket(handleMessage);
        })();
    }
};
