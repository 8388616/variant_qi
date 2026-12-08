window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins['white-cell-weiqi'] = {
    shell: {
        "title": "白格围棋",
        "rulesHtml": "基本规则同围棋，棋子下在格内。<br /><br />所有格随机分三组，每次有一组是黑格，其余两组是白格，每手棋轮换。<br /><br />棋子只能下在白格内。<br /><br />",
        "defaultKomiText": "黑贴白3.25点",
        "boardSizeMin": 7,
        "boardSizeMax": 21,
        "defaultBoardSize": 19,
        "minLib": 1,
        "recordDownloadPrefix": "白格围棋",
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
            }
        ]
    },
    mount: function (ctx) {
        var gameType = ctx.gameType;
        var roomId = ctx.roomId;
        var roomPassword = ctx.roomPassword || null;
        var config = ctx.config || {};
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "白格围棋";
        var minLib = config.minLib != null ? config.minLib : 1;
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;

        (function () {
// ======================== 配置 ========================
        // 棋盘分组在开局确定，回放和试下按所看的手数决定当前黑格。
        let cellGroups = null;
        let legacyOpening = false;
        let openingKey = '';
        const ps = {
            BOARD_SIZE: 19,
            KOMI: 3.25,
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
        function syncCellGeometry() {
            const size = ps.BOARD_SIZE;
            const margin = 63 - 2 * size;
            ps.CELL_SIZE = (QiSquareWeiqiCanvas.DEFAULT_CANVAS_SIZE - 2 * margin) / size;
            ps.PADDING = margin + ps.CELL_SIZE / 2;
        }
        syncCellGeometry();
        ps.board = QiSquareWeiqiCanvas.initBoardArray(ps.BOARD_SIZE);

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
        const boardLayer = document.createElement('canvas');
        let boardLayerKey;
        // 标记按 1×1 格子定义，绘制时缩放到实际格子大小。
        const dots = new Path2D();
        for (const x of [0.60, 0.72, 0.84]) {
            dots.moveTo(x + 0.028, 0.87);
            dots.arc(x, 0.87, 0.028, 0, 2 * Math.PI);
        }
        const nextBlackMarkers = {
            hatch: {
                path: new Path2D('M.52 .9 L.9 .52 M.69 .9 L.9 .69 M.86 .9 L.9 .86'),
                color: '#94663c', width: 0.035
            },
            corners: {
                path: new Path2D('M.13 .29 V.13 H.29 M.87 .71 V.87 H.71'),
                color: '#76502e', width: 0.039
            },
            dots: { path: dots, color: '#764631' }
        };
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

        function updateOpeningPattern(state) {
            const groups = state?.cellGroups;
            const legacyCells = state?.initialBlackCells;
            const legacy = !Array.isArray(groups);
            const layout = legacy ? legacyCells : groups;
            if (!Array.isArray(layout)) return;
            const size = state.boardSize ?? ps.BOARD_SIZE;
            const key = [size, legacy, layout.join(',')].join('|');
            if (key === openingKey) return;
            openingKey = key;
            legacyOpening = legacy;
            if (legacy) {
                cellGroups = new Array(size * size).fill(1);
                for (const index of legacyCells) cellGroups[index] = 0;
            } else {
                cellGroups = groups;
            }
        }

        function viewedPly() {
            if (ps.tryPlayMode) {
                const base = ps.tryPlayFromLive ? ps.tryPlayFromLiveStep : ps.tryPlayBaseStep;
                return base + ps.tryPlayStep;
            }
            return ps.replayMode ? ps.replayStep : ps.liveViewStep;
        }

        function currentBlackGroup() {
            const ply = viewedPly();
            if (legacyOpening) {
                const interval = Math.ceil(3 * ps.BOARD_SIZE * ps.BOARD_SIZE / 100) | 1;
                return Math.floor(ply / interval) % 2;
            }
            return ply % 3;
        }

        function canPlaceAt(row, col) {
            return ps.board[row]?.[col] === 0 && cellGroups !== null
                && cellGroups[row * ps.BOARD_SIZE + col] !== currentBlackGroup();
        }

        function drawCellBoardBase(zoom, centerX, centerY) {
            const { BOARD_SIZE: size, CELL_SIZE: cell, PADDING: padding } = ps;
            const C = QiSquareWeiqiCanvas;
            const margin = padding - cell / 2;
            const edge = margin + size * cell;
            const blackGroup = currentBlackGroup();
            const nextBlackGroup = (blackGroup + 1) % 3;
            const markerStyle = window.QiRoomPreferences?.getWhiteCellNextBlackMarker?.() ?? 'hatch';
            const marker = nextBlackMarkers[markerStyle];
            const transform = ctx.getTransform();
            const key = [size, openingKey, blackGroup, markerStyle, canvas.width, canvas.height, zoom, centerX, centerY,
                transform.a, transform.b, transform.c, transform.d, transform.e, transform.f].join('|');
            if (key !== boardLayerKey) {
                if (boardLayer.width !== canvas.width) boardLayer.width = canvas.width;
                if (boardLayer.height !== canvas.height) boardLayer.height = canvas.height;
                const base = boardLayer.getContext('2d');
                base.resetTransform();
                base.clearRect(0, 0, boardLayer.width, boardLayer.height);
                base.setTransform(transform);
                applyCellView(base, zoom, centerX, centerY);
                C.draw.grid(base, size, margin, cell, BOARD_VIEW_CS, 1 / zoom, path => {
                    if (cellGroups) {
                        const darkCells = new Path2D();
                        const upcomingMarks = new Path2D();
                        const markerTransform = new DOMMatrix([cell, 0, 0, cell, 0, 0]);
                        for (let row = 0; row < size; row++) {
                            const y = margin + (size - 1 - row) * cell;
                            for (let col = 0; col < size; col++) {
                                const x = margin + col * cell;
                                const group = cellGroups[row * size + col];
                                if (group === blackGroup) {
                                    darkCells.rect(x, y, cell, cell);
                                } else if (!legacyOpening && group === nextBlackGroup) {
                                    markerTransform.e = x;
                                    markerTransform.f = y;
                                    upcomingMarks.addPath(marker.path, markerTransform);
                                }
                            }
                        }
                        path.fillStyle = 'rgba(64, 43, 29, 0.45)';
                        path.fill(darkCells);
                        path.save();
                        if (marker.width) {
                            path.strokeStyle = marker.color;
                            path.lineWidth = marker.width * cell;
                            path.lineCap = path.lineJoin = 'round';
                            path.stroke(upcomingMarks);
                        } else {
                            path.fillStyle = marker.color;
                            path.fill(upcomingMarks);
                        }
                        path.restore();
                    }
                    for (let lane = 0; lane <= size; lane++) {
                        const pos = margin + lane * cell;
                        path.moveTo(pos, margin);
                        path.lineTo(pos, edge);
                        path.moveTo(margin, pos);
                        path.lineTo(edge, pos);
                    }
                });
                base.font = 'bold ' + (250 / size) + 'px Arial';
                base.fillStyle = C.GRID_LINE_COLOR;
                base.textAlign = 'center';
                base.textBaseline = 'middle';
                for (let i = 0; i < size; i++) {
                    const point = padding + i * cell;
                    base.fillText(String.fromCharCode(65 + i), point, 0.6 * margin);
                    base.fillText(String(size - i), margin / 2, point);
                }
                boardLayerKey = key;
            }
            ctx.save();
            ctx.resetTransform();
            ctx.drawImage(boardLayer, 0, 0);
            ctx.restore();
        }

        function applyCellView(context, zoom, centerX, centerY) {
            if (zoom <= 1) return;
            context.translate(BOARD_VIEW_CS / 2, BOARD_VIEW_CS / 2);
            context.scale(zoom, zoom);
            context.translate(-centerX, -centerY);
        }

        let page;
        function drawWhiteCellBoard() {
            syncCellGeometry();
            const C = QiSquareWeiqiCanvas;
            const d = C.draw;
            const { BOARD_SIZE: size, CELL_SIZE: cell, PADDING: pad, board, lastMoveMarkers } = ps;
            const zoom = Math.max(1, Math.min(10, ps.viewZoom || 1));
            const lowerMarker = ps.showMoveNumbers || ps.showEstimateActive;
            const stoneRadius = cell * 0.44;
            const scale = 1 / zoom;
            d.clear(ctx, BOARD_VIEW_CS);
            drawCellBoardBase(zoom, ps.viewCenterX, ps.viewCenterY);
            ctx.save();
            applyCellView(ctx, zoom, ps.viewCenterX, ps.viewCenterY);
            if (lowerMarker) d.lastMoveMarkersLower(ctx, lastMoveMarkers, pad, cell, stoneRadius, size);
            d.stonesBlackWhite(ctx, board, size, pad, cell, stoneRadius, ps.showMoveNumbers, scale, ps.stoneShape);
            if (!lowerMarker) d.lastMoveMarkersUpper(ctx, lastMoveMarkers, pad, cell, cell * 0.352, size, ps.stoneShape);

            d.userBoardMarks(ctx, ps.userBoardMarks, size, pad, cell, page?.isUserBoardMarkVisibleAt, { board });
            const stoneMarks = C.stoneMarksForView(ps);
            if (ps.showMoveNumbers && page)
                d.moveNumbersOnStones(ctx, page.computeStoneNumbers(), board, size, pad, cell, stoneMarks);
            d.hoverPreviewStone(ctx, ps.hoverRow, ps.hoverCol, board, pad, cell, {
                tryPlayMode: ps.tryPlayMode,
                tryPlayCurrentPlayer: ps.tryPlayCurrentPlayer,
                gameOver: ps.gameOver,
                isMyTurn: ps.isMyTurn,
                mySlot: ps.mySlot,
                isHoverValid: ps.isHoverValid,
                hoverCapture: !!ps.hoverCapture,
                canPlaceAt,
                pageState: ps,
                editModeEnabled: !!ps.editModeEnabled,
                editTool: ps.editTool
            });
            if (ps.hoverCapture) {
                d.hoverCaptureRing(ctx, ps.hoverRow, ps.hoverCol, pad, cell, stoneRadius, {
                    tryPlayMode: ps.tryPlayMode,
                    gameOver: ps.gameOver,
                    isMyTurn: ps.isMyTurn || !!ps.editModeEnabled,
                    isHoverValid: ps.isHoverValid,
                    hoverCapture: true,
                    strokeInvScale: scale,
                    boardSize: size
                });
            }
            if (ps.showEstimateActive && ps.cachedLiveBoard && ps.cachedTerritory)
                d.estimateOverlay(ctx, board, size, pad, cell, ps.cachedLiveBoard, ps.cachedTerritory);
            if (stoneMarks)
                d.userBoardMarks(ctx, null, size, pad, cell, null, { board, stoneMarks, live: true });
            ctx.restore();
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
        // 标准围棋：形势判断/数点用 Benson 档（公共钩子；档位见 shell.useBenson）
        const scoringHooks = QiWeiqiSquarePageRuntime.weiqiScoringHooks(config.useBenson !== false, {
            boardSize: () => ps.BOARD_SIZE,
            maxWeakLiberties: 2
        });

        page = QiWeiqiSquarePageRuntime.create(ps, domPage, {
            enableEditBoard: true,
            recordDownloadPrefix,
            minLib,
            maxWeakLiberties: 2,
            ...scoringHooks,
            gameType,
            roomId,
            roomPassword,
            isMouseDevice,
            canPlaceAt,
            drawBoard: drawWhiteCellBoard,
            enforceTryPlaySuperko: true
        });
        const {
            mobileTwoStepPlacing,
            clearMobileMovePreview,
            drawBoard: drawBoardCore,
            updateTurn,
            showEstimate,
            clearEstimate,
            downloadRecord,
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
            downloadRecord,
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

        function handleMessage(msg) {
            if (msg.type === 'importSuccess') {
                exitTryPlay();
                if (ps.replayMode) exitReplayMode();
                ps.liveOpeningBoard = null;
                ps.liveFollowLatest = true;
            }
            updateOpeningPattern(msg.state || msg);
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
                if (!canPlaceAt(row, col)) return;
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
            if (!canPlaceAt(row, col)) return;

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
                ps.isHoverValid = row >= 0 && col >= 0 && (ps.editModeEnabled || canPlaceAt(row, col));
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
        window.addEventListener('qiWhiteCellNextBlackMarkerChanged', drawBoardCore);
        connectWebSocket(handleMessage);
        })();
    }
};
