window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins["three-phase"] = {
    shell: {
        "title": "三相棋",
        rulesHtml: (() => {
            // 左上角局部，1、2 标出同化先后，* 标出本手落点。
            function corner(rows, label) {
                const points = rows.join('').split('').map(ch => {
                    const color = ch === 'W' ? 'white' : 'B12'.includes(ch) ? 'black' : '';
                    const digit = ch === '1' || ch === '2' ? ch : '';
                    return `<span class="${color || (ch === '*' ? 'target' : '')}">${digit}</span>`;
                });
                return `<figure><div class="rules-grid" aria-hidden="true">${points.join('')}</div>
                    <figcaption>${label}</figcaption></figure>`;
            }
            return `<article class="rules-guide">
                <p class="rules-lead">黑子、白子和空点都能互相同化。终局时，盘上棋子多的一方获胜。</p>
                <h4>开局与落子</h4>
                <p>开局时，黑白双方各有两子，交错摆在中央四点。黑先白后，轮流在空的交叉点上落子。</p>
                <h4>同化</h4>
                <p>黑子、白子和空点称为三相。同一相的点上下左右相连，形成一组棋子。若一组棋子的所有邻点<strong>只有一种相</strong>，则这组棋子的所有棋都需要变成为这一相。若有两种相或没有邻点，则不变。</p>
                <p>例如，一组黑子的所有邻点都是白子，则这组黑子全部变成白子；如果所以邻点都是空点，则这组黑子全部变成空点。白棋和空点也遵守同样的规则。</p>
                <h4>同化顺序</h4>
                <p>每一手落子后，先同化需要同化的对方棋子，然后同化需要同化的空点，最后同化需要同化的己方棋子。</p>
                <div class="rules-pair">
                    ${corner(['.BW.', '*WBW', 'BB..', 'W...'], '黑下在蓝圈处')}
                    <span aria-hidden="true">→</span>
                    ${corner(['2BW.', 'B1BW', 'BB..', 'W...'], '同化后')}
                </div>
                <p>黑在蓝圈处落子，右边的白子被黑子围住，先变黑（①）。左上角的空点也只挨着黑子，随后变黑（②）。连成的黑块既挨着白子，又挨着空点，留在盘上。</p>
                <h4>禁全同</h4>
                <p>落子并同化后，若<strong>盘面和下一手行棋方</strong>在本局之前曾经出现过，则这一手被禁止。</p>
                <h4>终局与胜负</h4>
                <p>两虚、双方欠行或棋盘上只剩一种颜色的棋子时终局。棋盘上子多的一方获胜，子数相同则和棋。</p><br /> 
				<p>该棋类规则由<strong>@糖豆</strong>提供。</p>
            </article>`;
        })(),
        "defaultKomiText": "",
        "boardSizeMin": 8,
        "boardSizeMax": 14,
        "boardSizeStep": 2,
        "defaultBoardSize": 10,
        "recordDownloadPrefix": "三相棋",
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
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "三相棋";
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;


        (function () {
        const ps = {
            BOARD_SIZE: config.defaultBoardSize || 10,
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

        for (const id of ['estimateBtn', 'endReqBtn']) document.getElementById(id)?.remove();
        scoreBoard.style.whiteSpace = 'pre-line';

        // 黑、白、空都按正交相连分块。每一阶段读取上一阶段同化后的局面。
        function assimilate(board, row, col, color) {
            if (!Number.isInteger(row) || !Number.isInteger(col) || board[row]?.[col] !== 0) return null;
            const next = board.map(line => line.slice());
            next[row][col] = color;
            const n = board.length;
            const origin = row * n + col;
            const seen = new Uint8Array(n * n);
            const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];

            function resolve(start, phase, mark) {
                if (seen[start] === mark) return;
                const group = [start];
                seen[start] = mark;
                let boundary = -1;
                for (const point of group) {
                    const r = Math.floor(point / n), c = point % n;
                    for (const [dr, dc] of directions) {
                        const y = r + dr, x = c + dc;
                        const value = next[y]?.[x];
                        if (value === undefined) continue;
                        if (value !== phase) {
                            if (boundary === -1) boundary = value;
                            else if (boundary !== value) boundary = 3;
                            continue;
                        }
                        const id = y * n + x;
                        if (seen[id] !== mark) {
                            seen[id] = mark;
                            group.push(id);
                        }
                    }
                }
                // 无邻块或同时接触另两相，都保持原样。
                if (boundary === -1 || boundary === 3) return;
                for (const point of group) next[Math.floor(point / n)][point % n] = boundary;
            }

            // 邻接落子的对方块和空块只能同化为己方，最后一起检查落子所在的块。
            for (const phase of [3 - color, 0]) {
                for (const [dr, dc] of directions) {
                    const r = row + dr, c = col + dc;
                    if (next[r]?.[c] === phase) resolve(r * n + c, phase, phase + 1);
                }
            }
            resolve(origin, color, color + 1);
            return next;
        }

        function countStones(board) {
            const counts = [0, 0, 0];
            for (const row of board) for (const cell of row) counts[cell]++;
            return counts;
        }

        function isFinished([empty, black, white]) {
            return !empty || (black === 0) !== (white === 0);
        }

        function drawScore() {
            const [, black, white] = countStones(ps.board);
            const value = '黑：' + black + ' 子\n白：' + white + ' 子';
            if (scoreBoard.textContent !== value) scoreBoard.textContent = value;
            const title = ps.gameOver && !ps.tryPlayMode ? QiWeiqiSquarePageRuntime.gameResultTitleText(ps) : '棋子数';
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
            replayGameButtonIds: ['passBtn', 'undoBtn', 'resignBtn', 'drawBtn'],
            tryPlaceStone: assimilate,
            enforceTryPlaySuperko: true,
            canPlaceAt: (r, c) => ps.board[r]?.[c] === 0 && !isFinished(countStones(ps.board)),
            afterDrawBoard: drawScore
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
            syncState,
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
            const { x, y } = canvasCoordsFromClient(e.clientX, e.clientY);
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
                const { x, y } = canvasCoordsFromClient(e.clientX, e.clientY);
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
