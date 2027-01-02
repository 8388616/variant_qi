window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins["pairing"] = {
    shell: {
        title: "成双棋",
        rulesHtml: "白先黑后轮流行动，不得虚着。<br /><br />"
            + "每手棋将一枚己子横向或纵向移动一格。若目标格有对方棋子，则将其吃掉。不能斜走、跳子或移至己子所在格。<br /><br />"
            + "将所有己子分成彼此独立的对子，即为<strong>成双</strong>。每枚己子须恰有一枚横竖相邻的己子。斜邻不计，四子连成一组或己方无子都不算成双。<br /><br />"
            + "全部成双或吃光对方棋子即胜。若吃子后使对方全部成双，对方立即获胜（无论己方是否成双）。欠行负。<br /><br />",
        defaultKomiText: "",
        boardSizeMin: 5, boardSizeMax: 15, boardSizeStep: 2, defaultBoardSize: 5,
        recordDownloadPrefix: "成双棋",
        standardWeiqiMatchTime: true,
        features: { woodTexture: true, editBoard: true, xiangqi: true, chess: true },
        editTools: [{ value: 'empty', label: '空' }, { value: 'black', label: '黑子' }, { value: 'white', label: '白子' }]
    },
    mount: function (ctx) {
        const { gameType, roomId, roomPassword } = ctx;
        const standardWeiqiMatchTime = true;

        const R = (function () {
            const DEFAULT_N = 5;
            const isValidSize = n => Number.isInteger(n) && n >= 5 && n <= 15 && n % 2 === 1;
            const copyBoard = board => board.map(row => row.slice());
            const slotFromSide = side => side === 'white' ? 'player1' : 'player2';
            const oppositeSide = side => side === 'white' ? 'black' : 'white';
            const pieceSide = v => v === 2 ? 'white' : v === 1 ? 'black' : null;
            const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];

            function createInitialBoard(n) {
                const board = Array.from({ length: n }, () => Array(n).fill(0));
                board[0].fill(2);
                board[n - 1].fill(1);
                for (let r = 1; r < (n >> 1); r++) {
                    board[r][0] = board[r][n - 1] = 2;
                    board[n - 1 - r][0] = board[n - 1 - r][n - 1] = 1;
                }
                return board;
            }

            function validOpening(board, n) {
                return Array.isArray(board) && board.length === n && board.every(line =>
                    Array.isArray(line) && line.length === n && line.every(v => v === 0 || v === 1 || v === 2));
            }

            function movesFrom(board, row, col) {
                const own = board[row]?.[col];
                const targets = [];
                if (!own) return targets;
                for (const [dr, dc] of directions) {
                    const r = row + dr, c = col + dc;
                    const cell = board[r]?.[c];
                    if (cell === 0 || cell === 3 - own) targets.push({ row: r, col: c });
                }
                return targets;
            }

            function canMove(board, side) {
                return board.some((line, r) => line.some((v, c) =>
                    pieceSide(v) === side && movesFrom(board, r, c).length > 0));
            }

            // 每枚棋子恰有一个正交相邻的同色伙伴，才会组成彼此独立的对子。
            function allPaired(board, piece) {
                let found = false;
                for (let r = 0; r < board.length; r++) {
                    for (let c = 0; c < board.length; c++) {
                        if (board[r][c] !== piece) continue;
                        found = true;
                        let neighbors = 0;
                        for (const [dr, dc] of directions) {
                            if (board[r + dr]?.[c + dc] === piece) neighbors++;
                        }
                        if (neighbors !== 1) return false;
                    }
                }
                return found;
            }

            function play(pos, move) {
                if (!move || pos.winner || (move.type != null && move.type !== 'move')) return null;
                const { board, sideToMove } = pos;
                const { fromRow, fromCol, toRow, toCol } = move;
                if (![fromRow, fromCol, toRow, toCol].every(Number.isInteger)) return null;
                const piece = board[fromRow]?.[fromCol];
                if (pieceSide(piece) !== sideToMove ||
                    !movesFrom(board, fromRow, fromCol).some(t => t.row === toRow && t.col === toCol)) return null;
                const next = copyBoard(board);
                next[fromRow][fromCol] = 0;
                next[toRow][toCol] = piece;
                const other = oppositeSide(sideToMove);
                const player = slotFromSide(sideToMove);
                const lastMove = { type: 'move', player, fromRow, fromCol, toRow, toCol };
                let winner = null, reason = '';
                if (board[toRow][toCol] && allPaired(next, 3 - piece)) {
                    winner = slotFromSide(other);
                    reason = '成双';
                } else if (!next.some(line => line.includes(3 - piece))) {
                    winner = player;
                    reason = '全歼';
                } else if (allPaired(next, piece)) {
                    winner = player;
                    reason = '成双';
                } else if (!canMove(next, other)) {
                    winner = player;
                    reason = '对方无棋可走';
                }
                const recordResultText = winner ? (winner === 'player1' ? '白胜' : '黑胜') + '（' + reason + '）' : null;
                return { board: next, sideToMove: other, lastMove, winner, recordResultText };
            }

            function replayTurn(pos, move) {
                return move?.player === slotFromSide(pos.sideToMove) ? play(pos, move) : null;
            }

            return { DEFAULT_N, isValidSize, copyBoard, slotFromSide, pieceSide, oppositeSide,
                createInitialBoard, validOpening, canMove, movesFrom, play, replayTurn };
        })();

        const SLOT_UI = {
            player2: { name: '黑方', emoji: '⚫', continueText: '继续执黑', choiceText: '执黑', youText: '您执黑', absentText: '黑方已退出', statusText: '黑方' },
            player1: { name: '白方', emoji: '⚪', continueText: '继续执白', choiceText: '执白', youText: '您执白', absentText: '白方已退出', statusText: '白方' }
        };

        const canvas = document.getElementById('goBoard');
        const ctx2d = canvas.getContext('2d');
        const PAD = 0.6;
        const LOGICAL_SIZE = 560;
        QiSquareWeiqiCanvas.bindHiDpiCanvas(canvas, drawBoard, LOGICAL_SIZE);
        const turnDisplay = document.getElementById('turnDisplay');
        const colorStatus = document.getElementById('colorStatus');
        const scoreTitle = document.getElementById('scoreTitle');
        const scoreBoard = document.getElementById('scoreBoard');
        const leadInfo = document.getElementById('leadInfo');
        const isMouseDevice = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

        const START_SIZE = R.DEFAULT_N;
        const ps = {
            board: R.createInitialBoard(START_SIZE),
            boardSize: START_SIZE,
            initialBoard: null,
            sideToMove: 'white',
            currentPlayer: 1,
            mySlot: null,
            gameOver: false,
            gameStarted: false,
            winner: null,
            lastMove: null,
            ws: null,
            isMyTurn: false,
            slots: { player2: false, player1: false },
            reconnectTimer: null,
            replayMode: false,
            tryPlayMode: false,
            matchStarted: false,
            matchTime: null,
            selectedRow: -1,
            selectedCol: -1,
            legalTargets: [],
            moveHistory: [],
            liveViewStep: 0,
            liveFollowLatest: true,
            liveSnapshots: [],
            replaySnapshots: [],
            replayStep: 0,
            replayTotalSteps: 0,
            tryPlayBaseStep: 0,
            tryPlaySnapshots: [],
            tryPlayStep: 0,
            tryPlayTotalSteps: 0,
            viewWinner: null,
            recordResultText: null,
            waitingScoreConfirm: false,
            iRejected: false,
            pendingMoveMsg: null
        };

        let cellSize = 0, offsetX = 0, offsetY = 0;

        function slotOfSide(side) { return R.slotFromSide(side); }
        function boardSize() { return ps.boardSize || R.DEFAULT_N; }

        function boardFlipped() {
            return !ps.localPlay && ps.mySlot === 'player2';
        }

        function toDisplayCoord(row, col) {
            const n = boardSize();
            let r = row, c = col;
            if (boardFlipped()) { r = n - 1 - r; c = n - 1 - c; }
            return { row: n - 1 - r, col: c };
        }

        function toOriginalCoord(dispRow, dispCol) {
            const n = boardSize();
            let r = n - 1 - dispRow, c = dispCol;
            if (boardFlipped()) { r = n - 1 - r; c = n - 1 - c; }
            return { row: r, col: c };
        }

        function calcGeometry() {
            const n = boardSize();
            const units = n + 2 * PAD;
            cellSize = LOGICAL_SIZE / units;
            offsetX = (LOGICAL_SIZE - n * cellSize) / 2;
            offsetY = (LOGICAL_SIZE - n * cellSize) / 2;
        }

        function squareCenter(dispRow, dispCol) {
            return {
                x: offsetX + (dispCol + 0.5) * cellSize,
                y: offsetY + (dispRow + 0.5) * cellSize
            };
        }

        function drawCoordinatesOn(g) {
            const n = boardSize();
            const files = [];
            for (let i = 0; i < n; i++) files.push(String.fromCharCode(65 + i));
            if (boardFlipped()) files.reverse();
            const ranks = [];
            for (let i = 0; i < n; i++) ranks.push(String(n - i));
            if (boardFlipped()) ranks.reverse();
            g.fillStyle = '#5a3a1e';
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.font = `bold ${cellSize * 0.375}px Arial`;
            for (let c = 0; c < n; c++) {
                const x = offsetX + (c + 0.5) * cellSize;
                g.fillText(files[c], x, 0.6 * offsetY);
                g.fillText(files[c], x, offsetY + n * cellSize + 0.6 * offsetY);
            }
            for (let r = 0; r < n; r++) {
                const y = offsetY + (r + 0.5) * cellSize;
                g.fillText(ranks[r], 0.5 * offsetX, y);
            }
            for (let r = 0; r < n; r++) {
                const y = offsetY + (r + 0.5) * cellSize;
                g.fillText(ranks[r], offsetX + n * cellSize + 0.5 * offsetX, y);
            }
        }

        function refreshLegalTargets() {
            ps.legalTargets = R.movesFrom(ps.board, ps.selectedRow, ps.selectedCol);
        }

        function clearSelection() {
            ps.selectedRow = -1;
            ps.selectedCol = -1;
            ps.legalTargets = [];
        }

        let boardLayer = null;

        function canvasScale() {
            return (canvas.width / LOGICAL_SIZE) || 1;
        }

        function boardLayerCanvas() {
            const n = boardSize();
            const scale = canvasScale();
            const key = n + '|' + (boardFlipped() ? 1 : 0) + '|' + scale.toFixed(3);
            if (boardLayer && boardLayer.key === key) return boardLayer.canvas;
            const cv = document.createElement('canvas');
            cv.width = Math.max(1, canvas.width);
            cv.height = Math.max(1, canvas.height);
            const g = cv.getContext('2d');
            g.scale(scale, scale);
            // 格线（同结子棋：纯色格子 + 格线）
            g.strokeStyle = '#3a281c';
            g.lineWidth = 1.5;
            for (let i = 0; i <= n; i++) {
                const x = offsetX + i * cellSize;
                const y = offsetY + i * cellSize;
                g.beginPath();
                g.moveTo(x, offsetY);
                g.lineTo(x, offsetY + n * cellSize);
                g.stroke();
                g.beginPath();
                g.moveTo(offsetX, y);
                g.lineTo(offsetX + n * cellSize, y);
                g.stroke();
            }
            g.lineWidth = 2;
            g.strokeRect(offsetX, offsetY, n * cellSize, n * cellSize);
            drawCoordinatesOn(g);
            boardLayer = { key, canvas: cv };
            return cv;
        }

        function drawBoard() {
            paintBoard(QiBoardRoomClient.moveView(ps));
        }

        function paintBoard(ps) {
            calcGeometry();
            const n = boardSize();
            ctx2d.clearRect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE);
            ctx2d.drawImage(boardLayerCanvas(), 0, 0, LOGICAL_SIZE, LOGICAL_SIZE);

            const lm = ps.lastMove;
            if (lm && !ps.editModeEnabled) {
                ctx2d.fillStyle = 'rgba(255,255,120,0.38)';
                for (const d of [toDisplayCoord(lm.fromRow, lm.fromCol), toDisplayCoord(lm.toRow, lm.toCol)]) {
                    ctx2d.fillRect(offsetX + d.col * cellSize, offsetY + d.row * cellSize, cellSize, cellSize);
                }
            }

            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    const hover = ps.editModeEnabled && ps.isHoverValid && ps.hoverRow === r && ps.hoverCol === c;
                    const piece = hover ? editApi.toolValueMap[ps.editTool] : ps.board[r][c];
                    if (!piece) continue;
                    const d = toDisplayCoord(r, c);
                    const { x, y } = squareCenter(d.row, d.col);
                    if (hover) ctx2d.globalAlpha = 0.55;
                    QiSquareWeiqiCanvas.draw.stone(ctx2d, x, y, cellSize * 0.42, piece);
                    if (hover) ctx2d.globalAlpha = 1;
                }
            }

            // 可吃的目标也要显示候选方块，画在对方棋子上层。
            if (ps.legalTargets.length) {
                const half = cellSize * 0.12;
                ctx2d.fillStyle = ps.sideToMove === 'white' ? '#fff' : '#111';
                for (const t of ps.legalTargets) {
                    const d = toDisplayCoord(t.row, t.col);
                    const { x, y } = squareCenter(d.row, d.col);
                    ctx2d.fillRect(x - half, y - half, half * 2, half * 2);
                }
            }

            if (ps.selectedRow >= 0) {
                const d = toDisplayCoord(ps.selectedRow, ps.selectedCol);
                ctx2d.strokeStyle = 'rgba(163,92,39,0.9)';
                ctx2d.lineWidth = 2;
                ctx2d.strokeRect(
                    offsetX + d.col * cellSize + 2,
                    offsetY + d.row * cellSize + 2,
                    cellSize - 4,
                    cellSize - 4
                );
            }
            ps.drawPieceBoardMarks?.(ctx2d);
        }

        const sizeSelect = document.getElementById('boardSizeSelect');

        function syncSizeSelect() {
            sizeSelect.value = ps.boardSize;
            window.QiRoomGameSwitcher?.syncSettingsSelect(sizeSelect);
        }

        function updateTurn() {
            editApi?.updateEditModeUI();
            const browsing = ps.replayMode || ps.tryPlayMode || !ps.liveFollowLatest;
            const ended = ps.viewWinner || (!browsing && ps.gameOver);
            const side = ps.sideToMove === 'white' ? '⚪ 白方' : '⚫ 黑方';
            const prefix = ps.tryPlayMode ? '试下 · ' : browsing ? '打谱 · ' : '';
            leadInfo.textContent = '　';
            if (ended) {
                turnDisplay.textContent = prefix + '对局结束';
                const winner = ps.viewWinner || ps.winner;
                scoreTitle.textContent = (!browsing && ps.recordResultText)
                    || (winner === 'draw' ? '和棋' : winner === 'player1' ? '白胜' : '黑胜');
                scoreBoard.textContent = '';
            } else if (!browsing && !ps.matchStarted && !ps.matchTime?.settings) {
                turnDisplay.textContent = QiWeiqiSquarePageRuntime.waitingSeatTurnText(ps.slots, ps.mySlot);
                scoreTitle.textContent = '　';
                scoreBoard.textContent = '　';
            } else {
                const hand = ps.tryPlayMode ? ps.tryPlayStep : ps.replayMode ? ps.replayStep : ps.liveViewStep;
                turnDisplay.textContent = prefix + '第' + (hand + 1) + '手';
                scoreTitle.textContent = side;
                const pieces = ps.board.flat();
                scoreBoard.textContent = '白：' + pieces.filter(v => v === 2).length + ' 子\n黑：' + pieces.filter(v => v === 1).length + ' 子';
            }
        }

        function applyBoardSize(n) {
            if (!Number.isInteger(n) || n === ps.boardSize) return;
            ps.boardSize = n;
            ps.initialBoard = null;
            ps.moveLog = [];
            ps.moveHistory = [];
            ps.liveViewStep = 0;
            ps.lastMove = null;
            ps.board = R.createInitialBoard(n);
            clearSelection();
            rebuildLiveSnapshots();
            syncSizeSelect();
            drawBoard();
        }

        function syncState(state) {
            if (!state) return;
            ps.gameStarted = (state.numberOfHands || 1) > 1 || !!state.matchStarted;
            if ((state.boardSize && state.boardSize !== ps.boardSize) || state.type === 'boardSizeChanged') {
                ps.replayMode = ps.tryPlayMode = false;
                ps.liveFollowLatest = true;
                ps.boardSize = state.boardSize;
            }
            syncSizeSelect();
            if (state.slots) ps.slots = state.slots;
            if (state.matchStarted != null) ps.matchStarted = state.matchStarted;
            if (state.matchTime !== undefined) ps.matchTime = state.matchTime;
            ps.gameOver = !!state.gameOver;
            ps.winner = state.winner || null;
            ps.recordResultText = state.recordResultText || null;
            if (state.board) {
                ps.initialBoard = state.initialBoard;
                ps.moveHistory = state.moveHistory || [];
                ps.moveLog = ps.moveHistory;
                rebuildLiveSnapshots();
                const end = ps.liveSnapshots.length - 1;
                if (state.type === 'importSuccess' || !end) ps.liveFollowLatest = true;
                ps.liveViewStep = ps.liveFollowLatest ? end : Math.min(ps.liveViewStep, end);
                if (!ps.tryPlayMode && !ps.replayMode) {
                    const snap = ps.liveSnapshots[ps.liveViewStep];
                    applySnapshot(ps.liveFollowLatest ? { ...snap, board: state.board } : snap);
                    updateReplayUI();
                    return;
                }
            }
            updateIsMyTurn();
            updateTurn();
            drawBoard();
            updateReplayUI();
        }

        function updateIsMyTurn() {
            const matchStarted = !!(ps.matchStarted || (ps.matchTime && ps.matchTime.settings));
            if (ps.gameOver || !ps.liveFollowLatest || ps.replayMode || ps.tryPlayMode || !matchStarted || !ps.mySlot) {
                ps.isMyTurn = false;
            } else {
                ps.isMyTurn = ps.mySlot === slotOfSide(ps.sideToMove);
            }
            updateMatchControlButtons();
        }

        function updateMatchControlButtons() {
            const isPlayer = !!ps.mySlot;
            const matchStarted = !!(ps.matchStarted || (ps.matchTime && ps.matchTime.settings));
            const showMatch = isPlayer && matchStarted && !ps.replayMode && !ps.gameOver && !ps.tryPlayMode;
            ['undoBtn', 'resignBtn', 'drawBtn'].forEach((id) => {
                const el = document.getElementById(id);
                if (el) el.style.display = showMatch ? '' : 'none';
            });
            const tryPlayBtn = document.getElementById('tryPlayBtn');
            if (tryPlayBtn) {
                tryPlayBtn.style.display = showMatch ? 'none' : '';
                tryPlayBtn.textContent = ps.tryPlayMode ? '试下结束' : '试下';
            }
            updateRecordButtons();
        }

        function openingBoard() {
            return ps.initialBoard && ps.initialBoard.length === ps.boardSize
                ? R.copyBoard(ps.initialBoard)
                : R.createInitialBoard(ps.boardSize);
        }

        function buildSnapshots(board, moves) {
            let pos = { board, sideToMove: 'white', lastMove: null };
            const snaps = [pos];
            for (const move of moves) {
                pos = R.replayTurn(pos, move);
                if (!pos) break;
                snaps.push(pos);
            }
            return snaps;
        }

        function rebuildLiveSnapshots() {
            ps.liveSnapshots = buildSnapshots(openingBoard(), ps.moveHistory);
        }

        function applySnapshot(s) {
            ps.board = R.copyBoard(s.board);
            ps.sideToMove = s.sideToMove;
            ps.currentPlayer = s.sideToMove === 'white' ? 1 : 2;
            ps.lastMove = s.lastMove;
            ps.viewWinner = s.winner || null;
            clearSelection();
            updateIsMyTurn();
            updateTurn();
            drawBoard();
        }

        function setLiveViewStep(step) {
            if (!ps.liveSnapshots.length) return;
            const max = ps.liveSnapshots.length - 1;
            step = Math.max(0, Math.min(max, step));
            ps.liveViewStep = step;
            ps.liveFollowLatest = step >= max;
            if (!ps.replayMode && !ps.tryPlayMode) applySnapshot(ps.liveSnapshots[step]);
            updateReplayUI();
        }

        function updateReplayUI() {
            const slider = document.getElementById('replaySlider');
            const stepDisp = document.getElementById('replayStepDisplay');
            let total = 0, cur = 0;
            if (ps.tryPlayMode) {
                total = ps.tryPlayTotalSteps;
                cur = ps.tryPlayStep;
            } else if (ps.replayMode) {
                total = ps.replayTotalSteps;
                cur = ps.replayStep;
            } else {
                total = Math.max(0, ps.liveSnapshots.length - 1);
                cur = ps.liveViewStep;
            }
            if (slider) { slider.max = total; slider.value = cur; }
            if (stepDisp) stepDisp.textContent = `${cur} / ${total}`;
            updateMatchControlButtons();
        }

        function downloadRecord(data) {
            QiSquareWeiqiCanvas.downloadWeiqiJsonRecord(data, '成双棋');
        }

        function enterReplayMode(data) {
            const n = (data && data.boardSize) || ps.boardSize;
            ps.boardSize = n;
            syncSizeSelect();
            const rawMoves = (data && data.moves) || [];
            const startBoard = (data && data.initialBoard && data.initialBoard.length === n)
                ? data.initialBoard.map((row) => row.slice())
                : R.createInitialBoard(n);
            const snaps = buildSnapshots(startBoard, rawMoves);
            ps.replaySnapshots = snaps;
            ps.replayTotalSteps = snaps.length - 1;
            ps.replayMode = true;
            ps.tryPlayMode = false;
            setReplayStep(ps.replayTotalSteps);
            document.getElementById('tryPlayBtn').textContent = '试下';
            ['undoBtn', 'resignBtn', 'drawBtn'].forEach((id) => {
                const el = document.getElementById(id);
                if (el) el.style.display = 'none';
            });
        }

        function exitReplayMode() {
            ps.replayMode = false;
            ps.tryPlayMode = false;
            clearSelection();
            document.getElementById('tryPlayBtn').textContent = '试下';
            if (ps.liveSnapshots.length) setLiveViewStep(ps.liveSnapshots.length - 1);
            else {
                ps.board = openingBoard();
                ps.sideToMove = 'white';
                ps.lastMove = null;
                updateTurn();
                drawBoard();
            }
        }

        function setReplayStep(step) {
            step = Math.max(0, Math.min(ps.replayTotalSteps, step));
            ps.replayStep = step;
            applySnapshot(ps.replaySnapshots[step]);
            updateReplayUI();
        }

        function enterTryPlay() {
            const base = ps.replayMode ? ps.replaySnapshots[ps.replayStep] : ps.liveSnapshots[ps.liveViewStep];
            if (!base) return;
            ps.tryPlayBaseStep = ps.replayMode ? ps.replayStep : ps.liveViewStep;
            ps.tryPlaySnapshots = [base];
            ps.tryPlayMode = true;
            ps.tryPlayTotalSteps = 0;
            setTryPlayStep(0);
        }

        function exitTryPlay() {
            ps.tryPlayMode = false;
            if (ps.replayMode) setReplayStep(ps.tryPlayBaseStep);
            else setLiveViewStep(ps.tryPlayBaseStep);
        }

        function setTryPlayStep(step) {
            ps.tryPlayStep = Math.max(0, Math.min(ps.tryPlayTotalSteps, step));
            applySnapshot(ps.tryPlaySnapshots[ps.tryPlayStep]);
            updateReplayUI();
        }

        function currentPosition() {
            return { board: ps.board, sideToMove: ps.sideToMove, lastMove: ps.lastMove, winner: ps.viewWinner };
        }

        function tryPlayMove(move) {
            const next = R.play(currentPosition(), move);
            if (!next) return;
            ps.tryPlaySnapshots.length = ps.tryPlayStep + 1;
            ps.tryPlaySnapshots.push(next);
            ps.tryPlayTotalSteps = ps.tryPlaySnapshots.length - 1;
            setTryPlayStep(ps.tryPlayTotalSteps);
        }

        function commitMove(fromRow, fromCol, toRow, toCol) {
            const msg = { type: 'move', fromRow, fromCol, toRow, toCol };
            if (!ps.ws || ps.ws.readyState !== 1) {
                ps.pendingMoveMsg = JSON.stringify(msg);
                return;
            }
            const next = R.play(currentPosition(), msg);
            QiBoardRoomClient.sendPreviewMove(ps, drawBoard, msg, next && { board: next.board, lastMove: next.lastMove });
        }

        function getRowColFromClient(clientX, clientY) {
            const rect = canvas.getBoundingClientRect();
            const scaleX = LOGICAL_SIZE / rect.width;
            const scaleY = LOGICAL_SIZE / rect.height;
            const canvasX = (clientX - rect.left) * scaleX;
            const canvasY = (clientY - rect.top) * scaleY;
            const dispCol = Math.floor((canvasX - offsetX) / cellSize);
            const dispRow = Math.floor((canvasY - offsetY) / cellSize);
            if (dispRow < 0 || dispRow >= boardSize() || dispCol < 0 || dispCol >= boardSize()) {
                return { row: -1, col: -1 };
            }
            return toOriginalCoord(dispRow, dispCol);
        }

        function pickAtClient(x, y) {
            const p = getRowColFromClient(x, y);
            return p.row < 0 ? null : p;
        }

        function selectMove(row, col) {
            if (ps.viewWinner) return null;
            const piece = ps.board[row]?.[col];
            if (ps.legalTargets.some(t => t.row === row && t.col === col)) {
                const move = { fromRow: ps.selectedRow, fromCol: ps.selectedCol, toRow: row, toCol: col };
                clearSelection();
                return move;
            }
            const selecting = row !== ps.selectedRow || col !== ps.selectedCol;
            clearSelection();
            if (selecting && R.pieceSide(piece) === ps.sideToMove) {
                ps.selectedRow = row;
                ps.selectedCol = col;
                refreshLegalTargets();
            }
            drawBoard();
            return null;
        }

        function handleBoardClick(x, y) {
            if (ps.editModeEnabled || !ps.tryPlayMode && !ps.isMyTurn) return;
            const p = pickAtClient(x, y);
            if (!p) return;
            const move = selectMove(p.row, p.col);
            if (!move) return;
            if (ps.tryPlayMode) tryPlayMove(move);
            else commitMove(move.fromRow, move.fromCol, move.toRow, move.toCol);
        }

        let editKey = null;
        const recordVariationEditor = {
            update(key) {
                if (key !== editKey) {
                    editKey = key;
                    clearSelection();
                    drawBoard();
                }
                return key ? {} : null;
            },
            select(point) {
                const move = selectMove(point.row, point.col);
                return move ? R.play(currentPosition(), move)?.lastMove : null;
            }
        };

        let editApi;
        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
            pieceBoardMarks: { drawBoard, pieceColor: value => value },
            standardWeiqiMatchTime,
            boardSeatOverlay: true,
            slotUi: SLOT_UI,
            roomId,
            gameType,
            pageState: ps,
            recordPointFromClient: pickAtClient,
            recordVariationEditor,
            recordMovePoint(move) {
                if (ps.selectedRow >= 0) return null;
                return window.QiRecordTree.movePoint(move);
            },
            recordPointToCanvas: (row, col) => {
                const p = toDisplayCoord(row, col);
                const xy = squareCenter(p.row, p.col);
                return { ...xy, cell: cellSize, size: LOGICAL_SIZE };
            },
            tryPlayOppositeSide: (side) => R.oppositeSide(side),
            drawBoard,
            exitTryPlay,
            enterTryPlay,
            setTryPlayStep,
            setReplayStep,
            setLiveViewStep,
            getWs: () => ps.ws,
            getBoardSize: () => ps.boardSize,
            getTotalPoints: () => ps.boardSize * ps.boardSize,
            timeControlMainCoef: 0.05,
            setBoardSize: (n) => applyBoardSize(n),
            getKomi: () => 0,
            setKomi: () => {},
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
            getShowEstimateActive: () => false,
            setShowEstimateActive: () => {},
            getWaitingScoreConfirm: () => false,
            setWaitingScoreConfirm: () => {},
            getIRejected: () => false,
            setIRejected: () => {},
            colorStatus,
            scoreTitle,
            turnDisplay,
            syncState,
            updateBoardGeometry: () => {},
            onBoardSizeChanged: (msg) => syncState(msg),
            initBoardArray: () => R.createInitialBoard(ps.boardSize),
            exitReplayMode,
            clearEstimate: () => {},
            hideScoreConfirm: () => {},
            showEstimate: () => {},
            clearMobileMovePreview: () => {},
            downloadRecord,
            enterReplayMode,
            updateTurn,
            updateReplayUI,
            updateTryPlayDisplay: () => updateReplayUI(),
            showScoreConfirm: () => {},
            isMouseDevice,
            onSeatOverlayUpdated() { drawBoard(); }
        });

        const handleMessage = _weiqiBindings.handleMessage;
        const updateRecordButtons = _weiqiBindings.updateRecordButtons;

        function connectWebSocket() {
            const proto = location.protocol === 'https:' ? 'wss' : 'ws';
            const url = `${proto}://${location.host}/qi/ws?game=${encodeURIComponent(gameType)}&room=${encodeURIComponent(roomId)}`;
            const ws = new WebSocket(url);
            ps.ws = ws;
            ws.onopen = () => {
                ws.send(JSON.stringify({ type: 'join', password: roomPassword || '' }));
                if (ps.pendingMoveMsg) {
                    const m = ps.pendingMoveMsg;
                    ps.pendingMoveMsg = null;
                    ws.send(m);
                }
            };
            ws.onmessage = (ev) => {
                let msg;
                try { msg = JSON.parse(ev.data); } catch (e) { return; }
                handleMessage(msg);
                if (msg.type === 'timeControlAgreed' || msg.type === 'colorAssigned' || msg.type === 'colorsFinalized'
                    || msg.type === 'gameState' || msg.type === 'broadcast' || msg.type === 'joined'
                    || msg.type === 'newGameStarted' || msg.type === 'roomReset') {
                    updateIsMyTurn();
                    drawBoard();
                    updateTurn();
                    updateReplayUI();
                }
            };
            ws.onclose = () => {
                if (typeof window !== 'undefined' && window.__qiRoomLeaving) return;
                if (ps.reconnectTimer) return;
                ps.reconnectTimer = setTimeout(() => {
                    ps.reconnectTimer = null;
                    connectWebSocket();
                }, 1200);
            };
        }

        editApi = QiWeiqiSquarePageRuntime.installBoardEditUI({
            ps, canvas, mode: 'grid2d', pickAtClient, drawBoard,
            getBoard: () => ps.board,
            setBoard: board => { ps.board = board; }
        });
        window.addEventListener('qiStoneAppearanceChanged', drawBoard);
        syncSizeSelect();
        rebuildLiveSnapshots();
        for (const id of ['passBtn', 'estimateBtn', 'endReqBtn']) document.getElementById(id)?.remove();
        connectWebSocket();

        canvas.addEventListener('click', (e) => handleBoardClick(e.clientX, e.clientY));

        document.getElementById('tryPlayBtn').onclick = () => {
            if (ps.tryPlayMode) exitTryPlay();
            else enterTryPlay();
            updateMatchControlButtons();
        };
        document.getElementById('replayBackBtn').onclick = () => {
            if (ps.tryPlayMode) setTryPlayStep(ps.tryPlayStep - 1);
            else if (ps.replayMode) setReplayStep(ps.replayStep - 1);
            else setLiveViewStep(ps.liveViewStep - 1);
        };
        document.getElementById('replayForwardBtn').onclick = () => {
            if (ps.tryPlayMode) setTryPlayStep(ps.tryPlayStep + 1);
            else if (ps.replayMode) setReplayStep(ps.replayStep + 1);
            else setLiveViewStep(ps.liveViewStep + 1);
        };
        document.getElementById('replaySlider').addEventListener('input', (e) => {
            const v = parseInt(e.target.value, 10);
            if (ps.tryPlayMode) setTryPlayStep(v);
            else if (ps.replayMode) setReplayStep(v);
            else setLiveViewStep(v);
        });

        document.getElementById('helpBtn').onclick = () => { document.getElementById('rulesModal').style.display = 'flex'; };
        document.getElementById('closeRulesBtn').onclick = () => { document.getElementById('rulesModal').style.display = 'none'; };

        updateTurn();
        drawBoard();
        updateMatchControlButtons();
    }
};
