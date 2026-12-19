window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins["dots-and-boxes"] = {
    shell: {
        "title": "点格棋",
        "rulesHtml": "黑先白后轮流在空点上落子，不得虚着。<br /><br />"
            + "每个棋格的四个顶点都有棋子时，该棋格被最后落下的棋子所属的一方占领。若落子后占领了至少一格，则必须继续落子，直至某一手未占领任何棋格。<br /><br />"
            + "所有点都落子后终局，占领格数多的一方获胜，相同则和棋。<br /><br />",
        "defaultKomiText": "",
        "boardSizeMin": 3,
        "boardSizeMax": 19,
        "defaultBoardSize": 9,
        "recordDownloadPrefix": "点格棋",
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
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "点格棋";
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;


        (function () {
const ps = {
            BOARD_SIZE: 9,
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

        // 试下也不允许虚着，避免公共试下样式将虚着按钮重新显示。
        for (const id of ['passBtn', 'estimateBtn', 'endReqBtn']) document.getElementById(id)?.remove();
        scoreBoard.style.whiteSpace = 'pre-line';

        // 只检查落子点周围的四个小格。每格以左下角的行、列编号。
        function completedBoxes(board, row, col) {
            const boxes = [];
            for (let r = row - 1; r <= row; r++) {
                for (let c = col - 1; c <= col; c++) {
                    if (board[r]?.[c] && board[r][c + 1] && board[r + 1]?.[c] && board[r + 1][c + 1])
                        boxes.push([r, c]);
                }
            }
            return boxes;
        }

        function nextPlayer(marker, fallback) {
            if (!marker) return fallback;
            const { row, col, color } = marker;
            return completedBoxes(ps.board, row, col).length ? color : 3 - color;
        }

        // 从当前局面逆序取走每一手。取走时破坏的小格恰好是该手占领的格。
        // 试下只回溯到试下起点，再接上原棋谱；开局预摆好的格子没有归属。
        let cachedBoard, cachedBoxes;
        function boxesForView() {
            if (ps.editModeEnabled) return [];
            if (cachedBoard === ps.board) return cachedBoxes;
            const board = QiSquareWeiqiCanvas.deepCopyBoard(ps.board);
            const boxes = [];
            function rewind(markers, step) {
                for (let i = step; i > 0; i--) {
                    const move = markers[i]?.[0];
                    if (!move || !board[move.row]?.[move.col]) continue;
                    for (const [r, c] of completedBoxes(board, move.row, move.col)) {
                        boxes.push({ r, c, color: move.color });
                    }
                    board[move.row][move.col] = 0;
                }
            }
            if (ps.tryPlayMode) {
                rewind(ps.tryPlayMarkers, ps.tryPlayStep);
                if (ps.tryPlayFromLive) rewind(ps.liveReplayMarkers, ps.tryPlayFromLiveStep);
                else rewind(ps.replayMarkers, ps.tryPlayBaseStep);
            } else if (ps.replayMode) rewind(ps.replayMarkers, ps.replayStep);
            else rewind(ps.liveReplayMarkers, ps.liveViewStep);
            cachedBoard = ps.board;
            cachedBoxes = boxes;
            return boxes;
        }

        // 以格心为原点，按千分之一格定义四段对称的内凹弧，所有占格共用路径。
        const boxMarker = new Path2D(
            'M0 -404 Q50 -404 67 -340 121 -121 340 -67 404 -50 404 0 '
            + 'Q404 50 340 67 121 121 67 340 50 404 0 404 '
            + 'Q-50 404 -67 340 -121 121 -340 67 -404 50 -404 0 '
            + 'Q-404 -50 -340 -67 -121 -121 -67 -340 -50 -404 0 -404 Z'
        );

        function drawBoxesAndScore() {
            const boxes = boxesForView();
            const size = ps.CELL_SIZE;
            const shape = ps.stoneShape ?? QiSquareWeiqiCanvas.getStoneShape();
            const scale = size * 0.5 / 1000;
            // 三角形上排棋子的底边占用更多空间，标记略下移。
            const offsetY = shape === 'triangle' ? 0.082 * size : 0;
            let black = 0;
            ctx.save();
            ctx.globalCompositeOperation = 'destination-over';
            for (const { r, c, color } of boxes) {
                if (color === 1) black++;
                ctx.save();
                ctx.translate(ps.PADDING + (c + 0.5) * size, ps.PADDING + (ps.BOARD_SIZE - 1.5 - r) * size + offsetY);
                ctx.scale(scale, scale);
                ctx.fillStyle = color === 1 ? '#423e3d' : '#fffefa';
                ctx.fill(boxMarker);
                ctx.restore();
            }
            ctx.restore();
            const value = '黑：' + black + ' 格\n白：' + (boxes.length - black) + ' 格';
            if (scoreBoard.textContent !== value) scoreBoard.textContent = value;
            const title = ps.gameOver && !ps.tryPlayMode ? QiWeiqiSquarePageRuntime.gameResultTitleText(ps) : '占格数';
            if (scoreTitle.textContent !== title) scoreTitle.textContent = title;
        }

        let page;
        page = QiWeiqiSquarePageRuntime.create(ps, domPage, {
            enableEditBoard: true,
            recordDownloadPrefix,
            komiInfoText: '',
            gameType,
            roomId,
            roomPassword,
            isMouseDevice,
            replayGameButtonIds: ['undoBtn', 'resignBtn', 'drawBtn'],
            tryPlaceStone: (b, r, c, pv) => QiWeiqiSquarePageRuntime.tryPlaceStoneWuziqi(
                b, r, c, pv, ps.BOARD_SIZE, QiSquareWeiqiCanvas.deepCopyBoard
            ),
            afterDrawBoard: drawBoxesAndScore,
            resolveTryPlayStartPlayer() {
                return nextPlayer(ps.lastMoveMarkers[0], 1);
            },
            updateTryPlayDisplay() {
                if (!ps.tryPlayMode) return;
                ps.tryPlayCurrentPlayer = nextPlayer(ps.tryPlayMarkers[ps.tryPlayStep]?.[0], ps.tryPlayBasePlayer);
                document.getElementById('replayStepDisplay').textContent = '试下 ' + ps.tryPlayStep + ' / ' + ps.tryPlayTotalSteps;
                turnDisplay.textContent = (ps.tryPlayCurrentPlayer === 1 ? '⚫' : '⚪') + ' 试下';
            }
        });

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
            recordVariationEditor: {
                update(key) {
                    return key ? { color: nextPlayer(ps.lastMoveMarkers[0], 1) === 1 ? '#222' : '#fff' } : null;
                },
                select(move) { return move; }
            },
            onNewGameStarted() {
                if (page && page.clearEditModeUi) page.clearEditModeUi();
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
            if (ps.replayMode) return;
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
