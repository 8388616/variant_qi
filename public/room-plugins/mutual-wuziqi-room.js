window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins["mutual-wuziqi"] = {
    shell: {
        "title": "互助五子棋",
        "rulesHtml": "基本规则同五子棋。<br /><br />每手先落一枚己子，再替对方落一枚棋子，两落子点的曼哈顿距离不得超过2。己子落定后不可改选或虚着。<br /><br />",
        "defaultKomiText": "无禁手",
        "boardSizeMin": 7,
        "boardSizeMax": 21,
        "defaultBoardSize": 13,
        "minLib": 1,
        "recordDownloadPrefix": "互助五子棋",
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
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "互助五子棋";
        var minLib = config.minLib != null ? config.minLib : 1;
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;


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

        const copy = QiSquareWeiqiCanvas.deepCopyBoard;
        const five = QiWeiqiSquarePageRuntime.checkWuziqiFiveInRow;
        const passButton = document.getElementById('passBtn');
        const undoButton = document.getElementById('undoBtn');
        let liveFirst = null;
        let pending = null;
        let variationKey = null;
        let page;

        function contextKey() {
            if (ps.tryPlayMode) return 'try/' + ps.tryPlayStep;
            if (variationKey) return 'branch/' + variationKey;
            if (ps.replayMode || ps.gameOver || !ps.isMyTurn || ps.editModeEnabled ||
                ps.liveViewStep < ps.liveReplayBoards.length - 1) return null;
            return 'live/' + ps.numberOfHands + '/' + ps.currentPlayer;
        }

        function firstStone() {
            // 实战的首子独立于试下和分支，浏览旧手数不解除锁定。
            if (!ps.tryPlayMode && !variationKey) {
                pending = null;
                if (ps.replayMode || ps.gameOver || ps.editModeEnabled ||
                    ps.liveViewStep < ps.liveReplayBoards.length - 1) return null;
                return liveFirst;
            }
            if (pending && (pending.key !== contextKey() || ps.board[pending.row]?.[pending.col] !== 0))
                pending = null;
            return pending;
        }

        function isCandidate(first, row, col) {
            return first.targets.some(t => t.row === row && t.col === col);
        }

        function secondTargets(board, row, col) {
            const targets = [];
            for (let r = row - 2; r <= row + 2; r++) {
                for (let c = col - 2; c <= col + 2; c++) {
                    const distance = Math.abs(r - row) + Math.abs(c - col);
                    if (distance > 0 && distance <= 2 && board[r]?.[c] === 0)
                        targets.push({ row: r, col: c });
                }
            }
            return targets;
        }

        function choose(row, col, color) {
            const key = contextKey();
            if (!key || ps.board[row]?.[col] !== 0) return null;
            ps.isHoverValid = false;
            const first = firstStone();
            if (first) {
                if (!isCandidate(first, row, col)) return null;
                if (first === pending) pending = null;
                return { type: 'move', row: first.row, col: first.col, second: { row, col } };
            }
            const board = copy(ps.board);
            board[row][col] = color;
            const targets = secondTargets(board, row, col);
            if (!targets.length || five(board, row, col, color, ps.BOARD_SIZE))
                return { type: 'move', row, col };

            if (key.startsWith('live/')) {
                liveFirst = { row, col, color, targets };
                page.drawBoard();
                return { type: 'move', row, col, firstOnly: true };
            }
            pending = { row, col, color, targets, key };
            page.drawBoard();
            return null;
        }

        function applyHand(board, move, color) {
            if (move.type === 'pass') return [];
            const marks = [{ row: move.row, col: move.col, color }];
            if (move.second) marks.push({ ...move.second, color: 3 - color });
            for (const m of marks) board[m.row][m.col] = m.color;
            return marks;
        }

        function snapshots(moves, opening) {
            const n = ps.BOARD_SIZE;
            const board = opening?.length === n ? copy(opening) : page.initBoardArray(n);
            const boards = [copy(board)], markers = [[]], players = [0];
            for (const move of moves) {
                const color = move.player === 'player1' ? 1 : 2;
                markers.push(applyHand(board, move, color));
                boards.push(copy(board));
                players.push(color);
            }
            return { boards, markers, players };
        }

        page = QiWeiqiSquarePageRuntime.create(ps, domPage, {
            enableEditBoard: true,
            recordDownloadPrefix,
            komiInfoText: '无禁手',
            gameType,
            roomId,
            roomPassword,
            isMouseDevice,
            replayGameButtonIds: ['passBtn', 'undoBtn', 'resignBtn', 'drawBtn'],
            tryPlaceStone: (b, r, c, pv) => QiWeiqiSquarePageRuntime.tryPlaceStoneWuziqi(
                b, r, c, pv, ps.BOARD_SIZE, QiSquareWeiqiCanvas.deepCopyBoard
            ),
            drawCandidates(ctx, cell) {
                const first = firstStone();
                const locked = !!(first && !variationKey);
                passButton.disabled = locked;
                undoButton.disabled = locked;
                if (!first) return;
                const x = col => ps.PADDING + col * cell;
                const y = row => ps.PADDING + (ps.BOARD_SIZE - 1 - row) * cell;
                ctx.save();
                QiSquareWeiqiCanvas.draw.stone(ctx, x(first.col), y(first.row), cell * 0.44, first.color, ps.stoneShape);
                if (first === liveFirst && !ps.isMyTurn) {
                    ctx.restore();
                    return;
                }
                ctx.globalAlpha = 0.7;
                ctx.fillStyle = first.color === 1 ? '#fff' : '#222';
                const half = cell * 0.18;
                for (const t of first.targets)
                    ctx.fillRect(x(t.col) - half, y(t.row) - half, half * 2, half * 2);
                ctx.restore();
            },
            getPreviewStoneColor() {
                const first = firstStone();
                return first ? 3 - first.color : undefined;
            },
            rebuildLiveReplayFromMoveCoords(moves, opening) {
                const s = snapshots(moves, opening || ps.liveOpeningBoard);
                ps.liveReplayBoards = s.boards;
                ps.liveReplayMarkers = s.markers;
                ps.liveReplayStepPlayers = s.players;
                ps.moveLog = s.markers.slice(1);
            },
            enterReplayMode(data) {
                pending = null;
                const bs = Number(data.boardSize) || ps.BOARD_SIZE;
                if (bs !== ps.BOARD_SIZE) {
                    ps.BOARD_SIZE = bs;
                    ps.board = page.initBoardArray(bs);
                    page.updateBoardGeometry();
                    document.getElementById('boardSizeSelect').value = String(bs);
                }
                const s = snapshots(data.moves, data.initialBoard || data.recordState?.initialBoard);
                ps.replayBoards = s.boards;
                ps.replayMarkers = s.markers;
                ps.replayStepPlayers = s.players;
                ps.replayTotalSteps = ps.replayBoards.length - 1;
                ps.replayMode = true;
                const slider = document.getElementById('replaySlider');
                slider.max = ps.replayTotalSteps;
                page.setReplayStep(ps.replayTotalSteps);
                page.updateReplayUI();
            },
            tryPlayMove(row, col) {
                const color = ps.tryPlayCurrentPlayer;
                const move = choose(row, col, color);
                if (!move) return false;
                const board = copy(ps.board);
                const marks = applyHand(board, move, color);
                QiSquareWeiqiCanvas.carryTryPlayStoneMarks(ps, board, move);
                ps.tryPlayBoards.length = ps.tryPlayMarkers.length = ps.tryPlayStep + 1;
                ps.tryPlayBoards.push(board);
                ps.tryPlayMarkers.push(marks);
                ps.tryPlayStep = ps.tryPlayTotalSteps = ps.tryPlayBoards.length - 1;
                ps.tryPlayCurrentPlayer = 3 - color;
                ps.board = copy(board);
                ps.lastMoveMarkers = marks;
                const win = marks.find(m => five(board, m.row, m.col, m.color, ps.BOARD_SIZE));
                ps.gameOver = !!win;
                ps.winner = win ? 'player' + win.color : null;
                const slider = document.getElementById('replaySlider');
                slider.max = ps.tryPlayTotalSteps;
                slider.value = ps.tryPlayStep;
                page.updateTryPlayDisplay();
                page.drawBoard();
                return true;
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
            getClosestIntersection,
            canvasCoordsFromClient,
            applyUserBoardMark
        } = page;

        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
            recordVariationEditor: {
                update(key) {
                    if (key !== variationKey) {
                        variationKey = key;
                        if (pending?.key.startsWith('branch/')) {
                            pending = null;
                            page.drawBoard();
                        }
                    }
                    if (!key) return null;
                    const color = pending ? 3 - pending.color : ps.replayStep % 2 + 1;
                    return { passLabel: pending ? null : '分支虚着', color: color === 1 ? '#222' : '#fff' };
                },
                select(move) {
                    if (move.type === 'pass') return pending ? null : move;
                    return choose(move.row, move.col, ps.replayStep % 2 + 1);
                }
            },
            onNewGameStarted() {
                liveFirst = pending = null;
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
            syncState(state) {
                if (state.board) {
                    const first = state.pendingFirst;
                    liveFirst = first ? { ...first, color: state.currentPlayer,
                        targets: secondTargets(state.board, first.row, first.col) } : null;
                }
                syncState(state);
            },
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
            if (!contextKey() || variationKey) return;
            const { x, y } = canvasCoordsFromClient(e.clientX, e.clientY);
            const { row, col } = getClosestIntersection(x, y);
            const first = firstStone();
            if (ps.board[row]?.[col] !== 0 || (first && !isCandidate(first, row, col))) {
                clearMobileMovePreview();
                drawBoard();
                return;
            }
            if (mobileTwoStepPlacing()) {
                if (ps.hoverRow !== row || ps.hoverCol !== col || !ps.isHoverValid) {
                    ps.hoverRow = row;
                    ps.hoverCol = col;
                    ps.isHoverValid = true;
                    drawBoard();
                    return;
                }
                clearMobileMovePreview();
            }
            if (ps.tryPlayMode) return tryPlayMove(row, col);
            const move = choose(row, col, ps.currentPlayer);
            if (move) ps.ws.send(JSON.stringify({ ...move, hand: ps.numberOfHands }));
        });

        if (isMouseDevice) {
            canvas.addEventListener('mousemove', (e) => {
                const { x, y } = canvasCoordsFromClient(e.clientX, e.clientY);
                const { row, col } = getClosestIntersection(x, y);
                const first = firstStone();
                ps.hoverRow = row; ps.hoverCol = col;
                ps.isHoverValid = ps.board[row]?.[col] === 0 && (!first || isCandidate(first, row, col));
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
