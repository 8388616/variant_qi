window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins['neutral-stone-weiqi'] = {
    shell: {
        "title": "中立子围棋",
        "rulesHtml": "基本规则同围棋。<br /><br />开局时在棋盘上随机放置中立子（数量约为棋盘总点数的8.3%）。中立子不能落子、不提供气，但可以被提。<br /><br />落子后，依次提掉无气的中立子、对方棋子、己方棋子。每一步提子后重新判断气。<br />",
        "defaultKomiText": "黑贴白4.75点",
        "boardSizeMin": 7,
        "boardSizeMax": 21,
        "defaultBoardSize": 19,
        "minLib": 1,
        "recordDownloadPrefix": "中立子围棋",
        "useBenson": true,
        "standardWeiqiMatchTime": true,
        "features": {
            "handicap": true,
            "showEstimate": true,
            "woodTexture": true,
            "editBoard": true,
            "compoundPalette": false,
            "zoomScroll": false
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
                "value": "neutral",
                "label": "中立子"
            }
        ]
    },
    mount: function (ctx) {
        var gameType = ctx.gameType;
        var roomId = ctx.roomId;
        var roomPassword = ctx.roomPassword || null;
        var config = ctx.config || {};
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "中立子围棋";
        var minLib = config.minLib != null ? config.minLib : 1;
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;

        (function () {
        const NEUTRAL = 10000;
        const SHARED_ID = 'shared-stone-weiqi';
        const SUB_GAME_NAMES = new Map([[gameType, '中立子围棋'], [SHARED_ID, '公共子围棋']]);
        const SHARED_RULES = '基本规则同围棋。<br /><br />开局时在棋盘上随机放置公共子（数量约为棋盘总点数的8.3%）。'
            + '公共子不能落子、不提供气，但可以被提。<br /><br />落子后，依次提掉无气的对方棋子、公共子、己方棋子。每一步提子后重新判断气。<br />';

        const ps = {
            subGameId: gameType,
            BOARD_SIZE: 19,
            KOMI: 4.75,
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
            initialNeutralStones: [],
            liveOpeningBoard: null,
            gameStarted: false,
            editModeEnabled: false,
            editTool: 'empty'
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

        const komiInfo = document.getElementById('komiInfo');
        const canvas = document.getElementById('goBoard');
        const ctx = canvas.getContext('2d');
        const drawSharedStone = QiSquareWeiqiCanvas.createCachedPieceDrawer(
            ctx, QiSquareWeiqiCanvas.DEFAULT_CANVAS_SIZE, QiSquareWeiqiCanvas.paintSharedStone);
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
        const R = () => QiWeiqiSquarePageRuntime;

        function hasLibertyNeutral(board, row, col, size) {
            const color = board[row][col];
            if (color === 0) 
                return false;
            return R().hasLiberty(board, row, col, size);
        }

        function neutralTryPlaceStone(boardBefore, row, col, playerVal)
        {
            if (boardBefore[row]?.[col] !== 0) return null;
            const newBoard = QiSquareWeiqiCanvas.deepCopyBoard(boardBefore);
            newBoard[row][col] = playerVal;
            const opponent = 3 - playerVal;
            const order = ps.subGameId === SHARED_ID ? [opponent, NEUTRAL] : [NEUTRAL, opponent];
            const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
            for (const color of order) {
                for (const [dr, dc] of dirs) {
                    const nr = row + dr, nc = col + dc;
                    if (newBoard[nr]?.[nc] === color && !hasLibertyNeutral(newBoard, nr, nc, ps.BOARD_SIZE))
                        R().removeGroup(newBoard, nr, nc, color, ps.BOARD_SIZE);
                }
            }
            if (!hasLibertyNeutral(newBoard, row, col, ps.BOARD_SIZE))
                R().removeGroup(newBoard, row, col, playerVal, ps.BOARD_SIZE);
            return newBoard;
        }


        function neutralDrawBoard() {
            const d = QiSquareWeiqiCanvas.draw;
            const cs = QiSquareWeiqiCanvas.DEFAULT_CANVAS_SIZE;
            const cellSize = ps.CELL_SIZE;
            d.clear(ctx, cs);
            d.grid(ctx, ps.BOARD_SIZE, ps.PADDING, cellSize, cs);
            d.starPoints(ctx, ps.BOARD_SIZE, ps.PADDING, cellSize);
            d.coordLabels(ctx, ps.BOARD_SIZE, ps.PADDING, cellSize);
            const stoneRadius = cellSize * 0.44;
            const markLenDefault = cellSize * 0.352;
            const lowerLastMoveMarker = ps.showMoveNumbers || ps.showEstimateActive;
            if (lowerLastMoveMarker) {
                d.lastMoveMarkersLower(ctx, ps.lastMoveMarkers, ps.PADDING, cellSize, stoneRadius, ps.BOARD_SIZE);
            }
            for (let r = 0; r < ps.BOARD_SIZE; r++)
             {
                for (let c = 0; c < ps.BOARD_SIZE; c++)
                {
                    if (ps.board[r][c] !== NEUTRAL)
                        continue;
                    if (ps.subGameId === SHARED_ID) {
                        drawSharedStone(ps.PADDING + c * cellSize, ps.PADDING + (ps.BOARD_SIZE - 1 - r) * cellSize, stoneRadius);
                    } else {
                        R().drawNeutralStone(r, c, ctx, ps.PADDING, cellSize, ps.BOARD_SIZE);
                    }
                }
            }
            d.stonesBlackWhite(ctx, ps.board, ps.BOARD_SIZE, ps.PADDING, cellSize, stoneRadius, ps.showMoveNumbers);
            if (!lowerLastMoveMarker) {
                for (const { row, col, color } of ps.lastMoveMarkers) {
                    if (ps.board[row][col] === NEUTRAL) continue;
                    const x = ps.PADDING + col * cellSize;
                    const y = ps.PADDING + (ps.BOARD_SIZE - 1 - row) * cellSize;
                    if (color === 1 || color === 2) {
                        d.lastMoveMarkerUpper(ctx, x, y, stoneRadius, markLenDefault, color);
                        continue;
                    }
                    ctx.beginPath();
                    ctx.moveTo(x, y);
                    ctx.lineTo(x + markLenDefault, y);
                    ctx.lineTo(x, y + markLenDefault);
                    ctx.closePath();
                    ctx.fillStyle = '#222';
                    ctx.fill();
                }
            }
            function isUserBoardMarkVisibleAt(br, bc) {
                if (ps.showEstimateActive) return false;
                if (br < 0 || br >= ps.BOARD_SIZE || bc < 0 || bc >= ps.BOARD_SIZE) return false;
                // 点层：棋子盖住时不画；中立子等附加物可见
                return !QiSquareWeiqiCanvas.isStoneCellValue(ps.board[br][bc]);
            }
            d.userBoardMarks(ctx, ps.userBoardMarks, ps.BOARD_SIZE, ps.PADDING, cellSize, isUserBoardMarkVisibleAt,
                { board: ps.board, stoneMarks: QiSquareWeiqiCanvas.stoneMarksForView(ps), live: true });
            if (ps.showMoveNumbers) {
                const nums = QiSquareWeiqiCanvas.moveNumbersForView(ps);
                d.moveNumbersOnStones(ctx, nums, ps.board, ps.BOARD_SIZE, ps.PADDING, cellSize);
            }
            d.hoverPreviewStone(ctx, ps.hoverRow, ps.hoverCol, ps.board, ps.PADDING, cellSize, {
                tryPlayMode: ps.tryPlayMode,
                tryPlayCurrentPlayer: ps.tryPlayCurrentPlayer,
                gameOver: ps.gameOver,
                isMyTurn: ps.isMyTurn,
                mySlot: ps.mySlot,
                isHoverValid: ps.isHoverValid,
                hoverCapture: !!ps.hoverCapture,
                pageState: ps,
                editModeEnabled: !!ps.editModeEnabled,
                drawSharedStone: ps.subGameId === SHARED_ID ? drawSharedStone : null,
                editTool: ps.editTool
            });
            if (ps.showEstimateActive && ps.cachedLiveBoard && ps.cachedTerritory) {
                d.estimateOverlay(ctx, ps.board, ps.BOARD_SIZE, ps.PADDING, cellSize, ps.cachedLiveBoard, ps.cachedTerritory);
            }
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

        const pageHolder = {};
        // 中立子围棋：Benson 档 + 中立子改造（Benson 里中立子视同洞；最近归属不可穿越中立子）
        const scoringHooks = QiWeiqiSquarePageRuntime.weiqiScoringHooks(config.useBenson !== false, {
            boardSize: () => ps.BOARD_SIZE,
            maxWeakLiberties: 2,
            isPassable: (v) => v !== NEUTRAL,
            bensonAlive: (bd, bs) => QiWeiqiSquarePageRuntime.bensonAliveWithHoles(bd, bs, (r, c) => bd[r][c] === NEUTRAL)
        });
        const page = QiWeiqiSquarePageRuntime.create(ps, domPage, {
            enableEditBoard: true,
            editTools: config.editTools,
            recordDownloadPrefix,
            minLib,
            maxWeakLiberties: 2,
            ...scoringHooks,
            gameType,
            roomId,
            roomPassword,
            isMouseDevice,
            // 中立子围棋不适用「黑贴白xxx点(黑yyy点和棋)」双段格式，保持单段
            komiInfoText: (p) => `黑贴白${p.KOMI}点`,
            tryPlaceStone: neutralTryPlaceStone,
            drawBoard: neutralDrawBoard,
            rebuildLiveReplayFromMoveCoords(moveCoords) {
                const syncedLen = ps.liveReplayBoards.length - 1;
                const mcs = moveCoords || [];
                if (syncedLen >= 0 && mcs.length > syncedLen) {
                    const inc = R().applyLiveReplayIncrementalBoards(
                        ps.liveReplayBoards, ps.liveReplayMarkers, ps.liveReplayStepPlayers,
                        mcs, neutralTryPlaceStone, QiSquareWeiqiCanvas.deepCopyBoard);
                    if (inc.ok) return;
                }
                const ob = ps.liveOpeningBoard;
                const o = R().rebuildLiveReplayFromMoveCoords(
                    moveCoords,
                    neutralTryPlaceStone,
                    QiSquareWeiqiCanvas.deepCopyBoard,
                    () => ob ? QiSquareWeiqiCanvas.deepCopyBoard(ob) : QiSquareWeiqiCanvas.initBoardArray(ps.BOARD_SIZE)
                );
                ps.liveReplayBoards = o.liveReplayBoards;
                ps.liveReplayMarkers = o.liveReplayMarkers;
                ps.liveReplayStepPlayers = o.liveReplayStepPlayers;
            },
            enterReplayMode(data) {
                function createEmptyBoard() {
                    return QiSquareWeiqiCanvas.initBoardArray(ps.BOARD_SIZE);
                }
                const built = R().buildReplayFromImportData(
                    { initialPosition: data.initialPosition, moves: data.moves || [] },
                    neutralTryPlaceStone,
                    QiSquareWeiqiCanvas.deepCopyBoard,
                    createEmptyBoard
                );
                ps.replayBoards = built.replayBoards;
                ps.replayMarkers = built.replayMarkers;
                ps.replayStepPlayers = built.replayStepPlayers;
                ps.replayTotalSteps = built.replayTotalSteps;
                ps.replayMode = true;
                const slider = document.getElementById('replaySlider');
                slider.max = ps.replayTotalSteps;
                const p = pageHolder.page;
                if (p) {
                    p.setReplayStep(ps.replayTotalSteps);
                    p.updateReplayUI();
                }
            }
        });
        pageHolder.page = page;

        const {
            mobileTwoStepPlacing,
            clearMobileMovePreview,
            drawBoard,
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
            applyLiveViewBoard,
            updateLiveReplayPanelUI,
            setLiveViewStep,
            connectWebSocket,
            initBoardArray,
            updateBoardGeometry,
            syncState: syncStateBase,
            commitMove,
            getClosestIntersection,
            canvasCoordsFromClient,
            applyUserBoardMark,
            updateEditModeUI,
            clearEditModeUi
        } = page;

        function syncState(state) {
            ps.initialNeutralStones = state.initialNeutralStones || [];
            ps.gameStarted = (state.numberOfHands || 1) > 1;
            syncStateBase(state);
            updateEditModeUI();
        }

        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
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
            getBoard: () => ps.board.map(row => row.map(c => (c === NEUTRAL ? 0 : c))),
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
            onNewGameStarted() {
                clearEditModeUi();
            },
            onBoardSizeChanged(msg) {
                syncState(msg);
            }
        });
        const subGameSelect = document.getElementById('subGameSelect');
        function syncSubGameControls() {
            if (subGameSelect) {
                subGameSelect.value = ps.subGameId;
                window.QiRoomGameSwitcher?.syncSettingsSelect(subGameSelect);
            }
            const tool = config.editTools?.find(t => t.value === 'neutral');
            if (tool) {
                tool.shared = ps.subGameId === SHARED_ID;
                tool.label = tool.shared ? '公共子' : '中立子';
                const select = document.getElementById('editToolSelect');
                const option = select?.querySelector('option[value="neutral"]');
                if (option) option.textContent = tool.label;
                if (select?.value === tool.value) select.dispatchEvent(new Event('change'));
            }
            const title = document.getElementById('rulesTitle');
            const body = document.getElementById('rulesBody');
            if (title) title.textContent = SUB_GAME_NAMES.get(ps.subGameId);
            if (body) body.innerHTML = ps.subGameId === SHARED_ID
                ? SHARED_RULES : config.rulesHtml || window.RoomPlugins[gameType].shell.rulesHtml;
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

            if (ps.tryPlayMode && ps.replayMode) {
                if (row < 0 || col < 0) {
                    if (mobileTwoStepPlacing()) clearMobileMovePreview();
                    drawBoard();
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
                        drawBoard();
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
                drawBoard();
                return;
            }
            if (ps.board[row][col] !== 0) return;

            if (mobileTwoStepPlacing()) {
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

        if (isMouseDevice)
        {
            canvas.addEventListener('mousemove', (e) => {
                if (ps.waitingScoreConfirm) {
                    if (ps.isHoverValid) { ps.isHoverValid = false; ps.hoverRow = -1; ps.hoverCol = -1; drawBoard(); }
                    return;
                }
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
                if (!ps.waitingScoreConfirm) {
                    ps.isHoverValid = false;
                    ps.hoverRow = -1; ps.hoverCol = -1;
                    drawBoard();
                }
            });
        }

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
