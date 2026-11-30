window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins["sync-wuziqi"] = {
    shell: {
        "title": "同步五子棋",
        "rulesHtml": "双方每回合各自秘密选择一个空点，也可以虚着。双方提交后同时公开。<br /><br />如果选中同一空点，该点变成不能落子的洞。如果选点不同，两颗棋子同时落下。<br /><br />横、竖或斜线连成五子或以上即获胜。双方同一回合连五、棋盘无空点或双方同回合虚着，均为和棋。",
        "rulesHtml": "基本规则同五子棋。<br /><br />每回合双方同时落子，同时亮出。<br />• 若落子位置不同，则同时生效。<br />• 若双方落在同一空点，该点变为洞，不可落子。<br />• 若双方落子后局面与历史中某一成功局面全同，则本回合两手均无效，双方所选点均变为洞。<br /><br />双方连续虚着时对局结束。<br /><br />",
        "defaultKomiText": "无禁手",
        "boardSizeMin": 7,
        "boardSizeMax": 15,
        "defaultBoardSize": 13,
        "minLib": 1,
        "recordDownloadPrefix": "同步五子棋",
        "standardWeiqiMatchTime": true,
        "features": {
            "woodTexture": true,
            "editBoard": true
        },
        "editTools": [
            { "value": "empty", "label": "空" },
            { "value": "black", "label": "黑子" },
            { "value": "white", "label": "白子" },
            { "value": "hole", "label": "洞", "cellValue": -1 }
        ]
    },
    mount: function (roomContext) {
        const { gameType, roomId, roomPassword = null, config = {} } = roomContext;
        const recordDownloadPrefix = config.recordDownloadPrefix ?? '同步五子棋';
        const standardWeiqiMatchTime = config.standardWeiqiMatchTime ?? true;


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

        const runtime = QiWeiqiSquarePageRuntime;
        const painter = QiSquareWeiqiCanvas;
        const copy = painter.deepCopyBoard;
        let pending = null;
        let localPending = null;
        let submitting = false;
        let submittedPreview = null;
        let tryBlack = null;
        let replayCache = null;

        // 盘面只重放已公开的整个回合。洞在回放中也始终占据该点。
        function applyRound(board, { black, white }) {
            if (!black.pass && !white.pass && black.row === white.row && black.col === white.col) {
                board[black.row][black.col] = -1;
                return [];
            }
            const markers = [];
            for (const [side, color] of [[black, 1], [white, 2]]) {
                if (side.pass) continue;
                board[side.row][side.col] = color;
                markers.push({ row: side.row, col: side.col, color });
            }
            return markers;
        }

        function appendRounds(boards, markers, rounds) {
            for (let i = boards.length - 1; i < rounds.length; i++) {
                const board = copy(boards.at(-1));
                markers.push(applyRound(board, rounds[i]));
                boards.push(board);
            }
        }

        function rebuildLiveReplayFromMoveCoords(rounds, openingBoard) {
            const opening = openingBoard || ps.liveOpeningBoard || page.initBoardArray(ps.BOARD_SIZE);
            const base = JSON.stringify(opening);
            const keys = rounds.map(round => JSON.stringify(round));
            if (replayCache?.boards !== ps.liveReplayBoards || replayCache.base !== base
                || !replayCache.keys.every((key, index) => keys[index] === key)) {
                ps.liveReplayBoards = [copy(opening)];
                ps.liveReplayMarkers = [[]];
            }
            appendRounds(ps.liveReplayBoards, ps.liveReplayMarkers, rounds);
            ps.liveReplayStepPlayers = ps.liveReplayBoards.map(() => 0);
            replayCache = { boards: ps.liveReplayBoards, base, keys };
        }

        function pendingPreview() {
            if (ps.tryPlayMode) return tryBlack && { ...tryBlack, color: 1 };
            if (!ps.mySlot || ps.gameOver || ps.replayMode || ps.liveViewStep < ps.liveReplayBoards.length - 1) return null;
            if (ps.localPlay && localPending && !localPending.pass) return { ...localPending, color: 1 };
            const point = (pending?.slot === ps.mySlot ? pending : submittedPreview)
                || (ps.isMyTurn && ps.isHoverValid && mobileTwoStepPlacing()
                    ? { row: ps.hoverRow, col: ps.hoverCol } : null);
            return point && { ...point, color: ps.mySlot === 'player1' ? 1 : 2 };
        }

        function drawSyncBoard() {
            const { BOARD_SIZE: size, PADDING: padding, CELL_SIZE: cell } = ps;
            const draw = painter.draw;
            const radius = cell * 0.44;
            draw.clear(ctx, painter.DEFAULT_CANVAS_SIZE);
            painter.drawSquareBoardBase(ctx, size, padding, cell, painter.DEFAULT_CANVAS_SIZE);
            for (let row = 0; row < size; row++) {
                for (let col = 0; col < size; col++) {
                    if (ps.board[row][col] === -1) runtime.drawRedBlockHole(row, col, ctx, padding, cell, size);
                }
            }
            if (ps.showMoveNumbers) draw.lastMoveMarkersLower(ctx, ps.lastMoveMarkers, padding, cell, radius, size);
            draw.stonesBlackWhite(ctx, ps.board, size, padding, cell, radius, ps.showMoveNumbers);
            if (!ps.showMoveNumbers) draw.lastMoveMarkersUpper(ctx, ps.lastMoveMarkers, padding, cell, cell * 0.352, size);
            const preview = pendingPreview();
            draw.userBoardMarks(ctx, ps.userBoardMarks, size, padding, cell,
                (row, col) => ps.board[row][col] === 0 && !(row === preview?.row && col === preview.col),
                { board: ps.board, stoneMarks: ps.userStoneMarks, live: painter.boardMarksLiveLatest(ps) });

            if (ps.showMoveNumbers) {
                const nums = page.initBoardArray(size);
                const marks = ps.tryPlayMode ? ps.tryPlayMarkers : ps.replayMode ? ps.replayMarkers : ps.liveReplayMarkers;
                const step = ps.tryPlayMode ? ps.tryPlayStep : ps.replayMode ? ps.replayStep : ps.liveViewStep;
                for (let i = 1; i <= step; i++) {
                    for (const { row, col } of marks[i] || []) nums[row][col] = i;
                }
                draw.moveNumbersOnStones(ctx, nums, ps.board, size, padding, cell);
            }

            draw.hoverPreviewStone(ctx, ps.hoverRow, ps.hoverCol, ps.board, padding, cell, {
                tryPlayMode: ps.tryPlayMode,
                tryPlayCurrentPlayer: ps.tryPlayCurrentPlayer,
                gameOver: ps.gameOver,
                isMyTurn: ps.isMyTurn,
                mySlot: ps.mySlot,
                isHoverValid: ps.isHoverValid,
                editModeEnabled: ps.editModeEnabled,
                editTool: ps.editTool,
                boardSize: size
            });
            if (preview) draw.syncPendingMoveRing(ctx, ps.board, preview, preview.color, padding, cell, size);
        }

        function updateTurn() {
            const browsing = ps.liveViewStep < ps.liveReplayBoards.length - 1;
            const alreadySubmitted = pending?.slot === ps.mySlot;
            ps.isMyTurn = !!(ps.mySlot && ps.matchStarted && !ps.gameOver && !ps.replayMode
                && !browsing && !alreadySubmitted && !submitting);
            if (ps.tryPlayMode) {
                page.updateTryPlayDisplay();
            } else if (ps.replayMode) {
                if (ps.gameOver) scoreTitle.textContent = runtime.gameResultTitleText(ps);
            } else {
                if (ps.gameOver) scoreTitle.textContent = runtime.gameResultTitleText(ps);
                if (browsing) turnDisplay.textContent = ps.liveViewStep ? `第${ps.liveViewStep}回合` : '初始局面';
                else if (ps.gameOver) turnDisplay.textContent = '对局结束';
                else if (!ps.matchStarted) turnDisplay.textContent = runtime.waitingSeatTurnText(ps.slots, ps.mySlot);
                else if (alreadySubmitted || submitting) turnDisplay.textContent = '已提交，等待对方';
                else {
                    const side = ps.localPlay && ps.mySlot ? (ps.mySlot === 'player1' ? ' · 黑方落子' : ' · 白方落子') : '';
                    turnDisplay.textContent = `第${ps.numberOfHands}回合${side}`;
                }
            }
            updateReplayUI();
            page.drawBoard();
        }

        function syncState(state) {
            if (state.submitted && !state.submitted[ps.mySlot]) pending = null;
            if (state.submitted && !state.submitted.player1) localPending = null;
            if (Object.hasOwn(state, 'mySyncPending')) {
                pending = state.mySyncPending && ps.mySlot ? { ...state.mySyncPending, slot: ps.mySlot } : null;
            }
            if (Object.hasOwn(state, 'localSyncPending')) localPending = state.localSyncPending;
            submitting = false;
            submittedPreview = null;
            page.syncState(state);
            updateTurn();
        }

        function submit(type, point) {
            if (!ps.isMyTurn || ps.ws?.readyState !== WebSocket.OPEN) return false;
            submitting = true;
            submittedPreview = point || null;
            page.clearMobileMovePreview();
            ps.ws.send(JSON.stringify({ type, ...point, round: ps.numberOfHands }));
            updateTurn();
            return true;
        }

        function tryChoice(choice) {
            if (!ps.tryPlayMode) return false;
            if (!tryBlack) {
                tryBlack = choice;
                ps.tryPlayCurrentPlayer = 2;
            } else {
                const board = copy(ps.board);
                const marks = applyRound(board, { black: tryBlack, white: choice });
                const next = ps.tryPlayStep + 1;
                ps.tryPlayBoards.splice(next, Infinity, board);
                ps.tryPlayMarkers.splice(next, Infinity, marks);
                ps.tryPlayTotalSteps = next;
                setTryPlayStep(next);
            }
            page.updateTryPlayDisplay();
            page.drawBoard();
            return true;
        }

        function setTryPlayStep(step) {
            tryBlack = null;
            page.setTryPlayStep(step);
            ps.tryPlayCurrentPlayer = 1;
            page.updateTryPlayDisplay();
            page.drawBoard();
        }

        const page = runtime.create(ps, domPage, {
            enableEditBoard: true,
            editTools: config.editTools,
            editToolValues: { hole: -1 },
            recordDownloadPrefix,
            komiInfoText: '无禁手',
            gameType,
            roomId,
            roomPassword,
            isMouseDevice,
            replayGameButtonIds: ['passBtn', 'undoBtn', 'resignBtn', 'drawBtn'],
            drawBoard: drawSyncBoard,
            rebuildLiveReplayFromMoveCoords,
            resolveTryPlayStartPlayer: () => 1,
            onEnterTryPlay: () => { tryBlack = null; page.drawBoard(); },
            updateTryPlayDisplay() {
                if (!ps.tryPlayMode) return;
                const slider = document.getElementById('replaySlider');
                slider.max = ps.tryPlayTotalSteps;
                slider.value = ps.tryPlayStep;
                document.getElementById('replayStepDisplay').textContent = `试下 ${ps.tryPlayStep} / ${ps.tryPlayTotalSteps}`;
                turnDisplay.textContent = tryBlack ? '⚪ 试下' : '⚫ 试下';
            },
            tryPlayMove(row, col) {
                return ps.board[row]?.[col] === 0 && tryChoice({ row, col });
            },
            enterReplayMode(data) {
                const boards = [copy(data.initialBoard || page.initBoardArray(ps.BOARD_SIZE))];
                const markers = [[]];
                appendRounds(boards, markers, data.moves || []);
                ps.replayBoards = boards;
                ps.replayMarkers = markers;
                ps.replayStepPlayers = boards.map(() => 0);
                ps.replayTotalSteps = boards.length - 1;
                ps.replayMode = true;
                document.getElementById('replaySlider').max = ps.replayTotalSteps;
                page.setReplayStep(ps.replayTotalSteps);
                updateTurn();
            }
        });

        function updateReplayUI() {
            runtime.syncGameActionButtons({
                    mySlot: ps.gameOver ? null : ps.mySlot, matchStarted: ps.matchStarted,
                matchTime: ps.matchTime, replayMode: ps.replayMode, tryPlayMode: ps.tryPlayMode
            }, { gameButtonIds: ['passBtn', 'undoBtn', 'resignBtn', 'drawBtn'] });
        }

        function setLiveViewStep(step) {
            page.setLiveViewStep(step);
            updateTurn();
        }

        function commitMove(row, col) {
            return ps.board[row]?.[col] === 0 && submit('move', { row, col });
        }

        function createVariationEditor() {
            const blackUi = { passLabel: '黑方虚着', color: '#222' };
            const whiteUi = { passLabel: '白方虚着', color: '#fff' };
            let editKey = null;
            let black = null;
            return {
                update(key) {
                    if (key !== editKey) black = null;
                    editKey = key;
                    return key == null ? null : black ? whiteUi : blackUi;
                },
                select(input) {
                    const { row, col } = input;
                    const choice = input.type === 'pass' ? { pass: true }
                        : ps.board[row]?.[col] === 0 ? { row, col } : null;
                    if (!choice) return null;
                    if (black) return { type: 'move', black, white: choice };
                    black = choice;
                    return null;
                }
            };
        }

        const {
            mobileTwoStepPlacing, clearMobileMovePreview, drawBoard, downloadRecord,
            enterReplayMode, exitReplayMode, setReplayStep, enterTryPlay, exitTryPlay, tryPlayMove,
            connectWebSocket, initBoardArray, updateBoardGeometry, getClosestIntersection,
            canvasCoordsFromClient, applyUserBoardMark
        } = page;

        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
            onNewGameStarted() {
                pending = null;
                localPending = null;
                submitting = false;
                submittedPreview = null;
                page.clearEditModeUi();
            },
            standardWeiqiMatchTime,
            boardSeatOverlay: true,
            roomId,
            gameType,
            pageState: ps,
            recordVariationEditor: createVariationEditor(),
            recordMovePoint(move) {
                if (typeof move === 'string') {
                    const match = /[BW](\d+),(\d+)/.exec(move);
                    return match ? { row: Number(match[1]), col: Number(match[2]) } : null;
                }
                const point = move?.black?.pass ? move.white : move?.black || move;
                return Number.isInteger(point?.row) && Number.isInteger(point?.col) ? point : null;
            },
            drawBoard,
            exitTryPlay,
            enterTryPlay,
            setTryPlayStep,
            tryPlayPass: () => tryChoice({ pass: true }),
            tryPlayUndo() {
                if (!tryBlack && ps.tryPlayStep === 0) return false;
                setTryPlayStep(tryBlack ? ps.tryPlayStep : ps.tryPlayStep - 1);
                return true;
            },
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
        function handleMessage(msg) {
            if (msg.type === 'error' || msg.type === 'joined' || msg.type === 'colorAssigned') {
                submitting = false;
                submittedPreview = null;
            }
            _weiqiBindings.handleMessage(msg);
            if (msg.type !== 'clockUpdate') updateTurn();
        }
        document.getElementById('passBtn').onclick = () => submit('pass');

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
            if (ps.gameOver || ps.editModeEnabled) return;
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
    }
};
