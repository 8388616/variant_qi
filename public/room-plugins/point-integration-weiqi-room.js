window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins['point-integration-weiqi'] = {
    shell: {
        "title": "点数积分围棋",
        "rulesHtml": "基本规则同围棋。<br /><br />"
            + "每手棋落子后进行数点，双方各自累计点数；下满「路数²内最大的偶数」手时终局，按累计点数判定胜负。<br /><br />"
            + "两虚提前终局时，剩馀的手数按照最终局面累计点数。<br /><br />",
        "noCaptureRulesHtml": "双方可以任意落子，无提子规则。<br /><br />"
            + "每手棋落子后进行数点，双方各自累计点数；下满「路数²内最大的偶数」手时终局，按累计点数判定胜负。<br /><br />"
            + "两虚提前终局时，剩馀的手数按照最终局面累计点数。<br /><br />",
        "defaultKomiText": "黑贴白1.5点",
        "boardSizeMin": 7,
        "boardSizeMax": 21,
        "defaultBoardSize": 19,
        "minLib": 1,
        "recordDownloadPrefix": "点数积分围棋",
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
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "点数积分围棋";
        var minLib = config.minLib != null ? config.minLib : 1;
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;

        (function () {
// ======================== 配置 ========================
        const NO_CAPTURE_ID = 'no-capture-point-integration-weiqi';
        const SUB_GAME_NAMES = new Map([[gameType, '点数积分围棋'], [NO_CAPTURE_ID, '无提子点数积分围棋']]);
        const initialBoardSize = config.defaultBoardSize ?? 19;
        const initialKomi = 1.5;
        const initialMoveCap = 2 * Math.floor(initialBoardSize ** 2 / 2);
        const initialPoints = initialKomi * initialMoveCap;
        const ps = {
            subGameId: gameType,
            BOARD_SIZE: initialBoardSize,
            KOMI: initialKomi,
            /** 首次同步后以服务器下发的累计点数为准。 */
            pointTotals: { player1: -initialPoints, player2: initialPoints },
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

        // 累计点数分两行显示：保留换行（默认 white-space 会把 \n 折成空格）；
        // 面板定高在第一次重绘时按实际行高算（见 fixScoreAreaHeight）
        if (scoreBoard) scoreBoard.style.whiteSpace = 'pre-line';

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

		// 形势判断：整盘严格最近归属、不判死子（与每手累计同一口径），且**无距离上限**
        const scoringHooks = QiWeiqiSquarePageRuntime.weiqiScoringHooks(config.useBenson !== false, {
            boardSize: () => ps.BOARD_SIZE,
            maxWeakLiberties: 2
        });

        const page = QiWeiqiSquarePageRuntime.create(ps, domPage, {
            enableEditBoard: true,
            recordDownloadPrefix,
            minLib,
            maxWeakLiberties: 2,
            ...scoringHooks,
            tryPlaceStone(board, row, col, color) {
                const runtime = QiWeiqiSquarePageRuntime;
                const copy = QiSquareWeiqiCanvas.deepCopyBoard;
                // 复用五子棋的纯落子函数，只检查边界和空点，不做胜负判定。
                if (ps.subGameId === NO_CAPTURE_ID)
                    return runtime.tryPlaceStoneWuziqi(board, row, col, color, ps.BOARD_SIZE, copy);
                return runtime.tryPlaceStoneNLiberty(board, row, col, color, ps.BOARD_SIZE, copy, minLib);
            },
            estimateKomi: 0, // 形势判断只显示当前局面点数，贴点已经计入累计积分。
            assignTerritoryWithRange: (liveBoard) => assignTerritoryNearestUnlimited(liveBoard, ps.BOARD_SIZE),
            gameType,
            roomId,
            roomPassword,
            isMouseDevice,
            afterDrawBoard: () => { syncScrollbarsFromView(); updatePointBoard(); }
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
        let legacyRoom = false;
        function syncSubGameControls() {
            if (subGameSelect) {
                subGameSelect.value = ps.subGameId;
                window.QiRoomGameSwitcher?.syncSettingsSelect(subGameSelect);
            }
            const title = document.getElementById('rulesTitle');
            const body = document.getElementById('rulesBody');
            if (title) title.textContent = SUB_GAME_NAMES.get(ps.subGameId);
            const shell = window.RoomPlugins[gameType].shell;
            if (body) body.innerHTML = ps.subGameId === NO_CAPTURE_ID ? shell.noCaptureRulesHtml : shell.rulesHtml;
        }

        function handleMessage(msg) {
            // 累计点数随状态下发（服务端 pointTotals）。两种载荷都要认：
            //   ① 平铺：每一手的广播（move/pass/endAgreed…）；
            //   ② 嵌套：进房/入座那条 `{ type:'joined', state:{…} }` —— 中途进房的观众就靠它，
            //      公共 syncState 只认已知字段，不会把 pointTotals 带进 ps。
            // 先收下来，公共层随后的重绘就会把点数写进 scoreBoard（见 updatePointBoard）。
            const st = (msg && msg.state && typeof msg.state === 'object') ? msg.state : msg;
            // 已创建的房间可能仍运行更新前的规则，刷新页面不会替换服务端实例。
            if (msg?.type === 'joined') legacyRoom = st?.subGameId == null;
            if (SUB_GAME_NAMES.has(st?.subGameId) && st.subGameId !== ps.subGameId) {
                if (ps.tryPlayMode) exitTryPlay();
                if (ps.replayMode) exitReplayMode();
                page.clearEditModeUi();
                ps.liveOpeningBoard = null;
                ps.liveReplayBoards = [];
                ps.userBoardMarks = Object.create(null);
                ps.userStoneMarks = Object.create(null);
                clearMobileMovePreview();
                ps.subGameId = st.subGameId;
                syncSubGameControls();
            }
            if (st && st.pointTotals) ps.pointTotals = st.pointTotals;
            const mkBefore = lastMoveMarkerKey();
            weiqiHandleMessageInner(msg);
            maybeCenterViewOnOpponentMove(msg, mkBefore);
        }

        /** 点数文案：整数不带小数点，同距平分产生的 .5 保留一位 */
        function formatPointValue(v) {
            return String(Number(Number(v).toFixed(2)));
        }

        /**
         * 计分板区域定高：容下「两行点数 + leadInfo 的 margin-top」，
         * 这样在「两行累计点数」与「一行形势判断 + 一行领先点数」之间切换时面板高度不跳。
         */
        function fixScoreAreaHeight() {
            const box = scoreBoard && scoreBoard.parentElement;      // .score-content
            if (!box || box.dataset.qiPointFixed === '1') return;
            const cs = window.getComputedStyle(scoreBoard);
            const fs = parseFloat(cs.fontSize) || 16;
            const lh = parseFloat(cs.lineHeight);
            const lineH = Number.isFinite(lh) ? lh : fs * 1.4;
            box.style.height = (lineH * 2 + 8) + 'px';
            box.dataset.qiPointFixed = '1';
        }

        /**
         * 本棋种口径的「最近归属」：空点归给曼哈顿距离最近的棋子一方；同距 → 3
         * （公共 computeScore 会把 3 给两边各记 0.5）。多源 BFS，盘上无子 → 全 0。
         * 服务端 games/point-integration-weiqi.js 里有同一份（对拍测试 _t_pi_client.js 保证一致）。
         */
        function assignTerritoryNearestUnlimited(liveBoard, boardSize) {
            const isPassable = (v) => v !== -1;
            const distTo = (color) => {
                const dist = Array(boardSize).fill().map(() => Array(boardSize).fill(-1));
                const queue = [];
                for (let r = 0; r < boardSize; r++) {
                    for (let c = 0; c < boardSize; c++) {
                        if (liveBoard[r][c] === color) { dist[r][c] = 0; queue.push([r, c]); }
                    }
                }
                for (let front = 0; front < queue.length; front++) {
                    const [cr, cc] = queue[front];
                    const d = dist[cr][cc];
                    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
                        const nr = cr + dr;
                        const nc = cc + dc;
                        if (nr < 0 || nr >= boardSize || nc < 0 || nc >= boardSize) continue;
                        if (dist[nr][nc] !== -1) continue;
                        if (!isPassable(liveBoard[nr][nc])) continue;
                        dist[nr][nc] = d + 1;
                        queue.push([nr, nc]);
                    }
                }
                return dist;
            };
            const distBlack = distTo(1);
            const distWhite = distTo(2);
            const territory = Array(boardSize).fill().map(() => Array(boardSize).fill(0));
            for (let r = 0; r < boardSize; r++) {
                for (let c = 0; c < boardSize; c++) {
                    if (liveBoard[r][c] !== 0) continue;
                    const b = distBlack[r][c];
                    const w = distWhite[r][c];
                    if (b < 0 && w < 0) territory[r][c] = 0;
                    else if (w < 0) territory[r][c] = 1;
                    else if (b < 0) territory[r][c] = 2;
                    else if (b < w) territory[r][c] = 1;
                    else if (w < b) territory[r][c] = 2;
                    else territory[r][c] = 3;
                }
            }
            return territory;
        }

        /**
         * scoreBoard 的**默认内容**＝双方累计点数，**分两行**（一行放不下）：
         *     黑：X点
         *     白：Y点
         * 形势判断 / 数点确认开着时让位（那时是「黑: x　白: y」一行 + leadInfo 一行，其它棋种照旧）。
         * 两行点数占用原本 leadInfo 的那一行：把 leadInfo 藏起来（配合 fixScoreAreaHeight 的定高，
         * 面板高度不跳）。终局时给标题补上分差（公共层只写「黑胜/白胜/和棋」）。
         */
        function updatePointBoard() {
            if (!scoreBoard) return;
            fixScoreAreaHeight();
            const estimating = !!(ps.showEstimateActive || ps.waitingScoreConfirm);
            if (leadInfo) leadInfo.style.display = estimating ? '' : 'none';
            if (estimating) return;
            const totals = ps.pointTotals || { player1: 0, player2: 0 };
            const black = Number(totals.player1) || 0;
            const white = Number(totals.player2) || 0;
            const text = `黑：${formatPointValue(black)}点\n白：${formatPointValue(white)}点`;
            if (scoreBoard.innerText !== text) scoreBoard.innerText = text;
            if (ps.gameOver && scoreTitle) {
                const diff = black - white;
                const title = diff > 0 ? `黑胜${formatPointValue(diff)}点`
                    : (diff < 0 ? `白胜${formatPointValue(-diff)}点` : '和棋');
                if (scoreTitle.innerText !== title) scoreTitle.innerText = title;
            }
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
                if (next === ps.subGameId || !SUB_GAME_NAMES.has(next)) return;
                if (legacyRoom) {
                    window.qiAlert('当前房间仍使用旧版规则，请从大厅新建点数积分围棋房间后再切换。');
                    return;
                }
                if (ps.ws?.readyState !== 1) {
                    window.qiAlert('连接已断开，请在重新连接后再切换。');
                    return;
                }
                ps.ws.send(JSON.stringify({ type: 'setSubGame', subGameId: next }));
            });
        }
        syncSubGameControls();
        connectWebSocket(handleMessage);
        })();
    }
};
