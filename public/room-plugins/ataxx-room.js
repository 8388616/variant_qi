window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins["ataxx"] = {
    shell: {
        "title": "同化棋",
        "rulesHtml": "白先黑后轮流行动，不得虚着。初始时双方各有两子交叉摆放在四角。<br /><br />"
            + "每手选一枚己子，在相邻八格中的空格<strong>增生</strong>一子，或将选中的棋子<strong>跳至</strong>外围十六格中的空格。跳跃不受中间棋子阻挡。<br /><br />"
            + "落点周围八格内的所有对方棋子同时变为己子。欠行时由对方继续，双方欠行时终局。子多的一方获胜，双方子数相同则和棋。<br /><br />",
        "defaultKomiText": "",
        "boardSizeMin": 7,
        "boardSizeMax": 19,
        "defaultBoardSize": 7,
        "recordDownloadPrefix": "同化棋",
        "standardWeiqiMatchTime": true,
        "features": {
            "woodTexture": true,
            "editBoard": false,
            "xiangqi": true,
            "chess": true
        }
    },
    mount: function (ctx) {
        var gameType = ctx.gameType;
        var roomId = ctx.roomId;
        var roomPassword = ctx.roomPassword || null;
        var config = ctx.config || {};
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "同化棋";
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;

        const R = (function () {
            const DEFAULT_N = 7;
            const isValidSize = n => Number.isInteger(n) && n >= 7 && n <= 19;
            const copyBoard = board => board.map(row => row.slice());
            const sideFromSlot = slot => slot === 'player1' ? 'white' : 'black';
            const slotFromSide = side => side === 'white' ? 'player1' : 'player2';
            const oppositeSide = side => side === 'white' ? 'black' : 'white';
            const pieceSide = v => v === 2 ? 'white' : v === 1 ? 'black' : null;

            function createInitialBoard(n) {
                const board = Array.from({ length: n }, () => Array(n).fill(0));
                board[0][n - 1] = board[n - 1][0] = 2;
                board[0][0] = board[n - 1][n - 1] = 1;
                return board;
            }

            // 外圈十六格都可以跳到，包括横二纵一等位置，中间是否有子不影响跳跃。
            function movesFrom(board, row, col) {
                const moves = [];
                for (let r = row - 2; r <= row + 2; r++) {
                    for (let c = col - 2; c <= col + 2; c++) {
                        if (board[r]?.[c] === 0) moves.push({ row: r, col: c });
                    }
                }
                return moves;
            }

            function canMove(board, side) {
                for (let r = 0; r < board.length; r++) {
                    for (let c = 0; c < board.length; c++) {
                        if (pieceSide(board[r][c]) === side && movesFrom(board, r, c).length) return true;
                    }
                }
                return false;
            }

            function counts(board) {
                let white = 0, black = 0;
                for (const row of board) for (const v of row) {
                    if (v === 2) white++;
                    if (v === 1) black++;
                }
                return { white, black };
            }

            function play(board, side, move) {
                const { fromRow, fromCol, toRow, toCol } = move;
                if (![fromRow, fromCol, toRow, toCol].every(Number.isInteger)) return null;
                const piece = board[fromRow]?.[fromCol];
                if (pieceSide(piece) !== side || board[toRow]?.[toCol] !== 0) return null;
                const distance = Math.max(Math.abs(toRow - fromRow), Math.abs(toCol - fromCol));
                if (distance > 2) return null;

                const next = copyBoard(board);
                if (distance === 2) next[fromRow][fromCol] = 0;
                next[toRow][toCol] = piece;
                for (let r = toRow - 1; r <= toRow + 1; r++) {
                    for (let c = toCol - 1; c <= toCol + 1; c++) {
                        if (next[r]?.[c] === 3 - piece) next[r][c] = piece;
                    }
                }
                // 无棋可走时自动让手，不额外写入一手虚着。
                const other = oppositeSide(side);
                const nextSide = canMove(next, other) ? other : side;
                return { board: next, nextSide, ended: nextSide === side && !canMove(next, side) };
            }

            function parseMove(entry) {
                if (typeof entry !== 'string') return entry;
                const match = /^([WB])(\d+),(\d+)>(\d+),(\d+)$/i.exec(entry.trim());
                if (!match) return null;
                return {
                    player: match[1].toUpperCase() === 'W' ? 'player1' : 'player2',
                    fromRow: +match[2], fromCol: +match[3], toRow: +match[4], toCol: +match[5]
                };
            }

            return { DEFAULT_N, isValidSize, copyBoard, sideFromSlot, slotFromSide, oppositeSide,
                pieceSide, createInitialBoard, movesFrom, counts, play, parseMove };
        })();

        const SLOT_UI = {
            player2: { name: '黑方', emoji: '⚫', continueText: '继续执黑', choiceText: '执黑', youText: '您执黑', absentText: '黑方已退出', statusText: '黑方' },
            player1: { name: '白方', emoji: '⚪', continueText: '继续执白', choiceText: '执白', youText: '您执白', absentText: '白方已退出', statusText: '白方' }
        };

        const canvas = document.getElementById('goBoard');
        const ctx2d = canvas.getContext('2d');
        const PAD = 0.6;
        const LOGICAL_SIZE = 560;
        function applyHiDpiCanvas(redraw) {
            if (typeof QiWeiqiSquarePageRuntime === 'undefined' || !QiWeiqiSquarePageRuntime.setupHiDpiCanvas) return;
            QiWeiqiSquarePageRuntime.setupHiDpiCanvas(canvas, LOGICAL_SIZE);
            if (redraw) drawBoard();
        }
        applyHiDpiCanvas(false);
        if (typeof window !== 'undefined' && window.requestAnimationFrame) {
            window.requestAnimationFrame(() => applyHiDpiCanvas(true));
        }
        window.addEventListener('resize', () => applyHiDpiCanvas(true));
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
            tryPlaySide: 'white',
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
            cellSize = Math.min(LOGICAL_SIZE / units, LOGICAL_SIZE / units);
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

            // 与跳达棋一致，淡黄色标出上一手的起点和落点。
            const lm = ps.lastMove;
            if (lm) {
                ctx2d.fillStyle = 'rgba(255,255,120,0.38)';
                for (const d of [toDisplayCoord(lm.fromRow, lm.fromCol), toDisplayCoord(lm.toRow, lm.toCol)]) {
                    ctx2d.fillRect(offsetX + d.col * cellSize, offsetY + d.row * cellSize, cellSize, cellSize);
                }
            }

            const side = ps.tryPlayMode ? ps.tryPlaySide : ps.sideToMove;
            if (ps.legalTargets.length) {
                const half = cellSize * 0.12;
                ctx2d.fillStyle = side === 'white' ? '#ffffff' : '#111111';
                for (const t of ps.legalTargets) {
                    const d = toDisplayCoord(t.row, t.col);
                    const { x, y } = squareCenter(d.row, d.col);
                    ctx2d.fillRect(x - half, y - half, half * 2, half * 2);
                }
            }

            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    const piece = ps.board[r][c];
                    if (!piece) continue;
                    const d = toDisplayCoord(r, c);
                    const { x, y } = squareCenter(d.row, d.col);
                    QiSquareWeiqiCanvas.draw.stone(ctx2d, x, y, cellSize * 0.42, piece);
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

        function turnLabel(side) {
            return side === 'white' ? '⚪ 白方行棋' : '⚫ 黑方行棋';
        }

        function updateTurn() {
            const { white, black } = R.counts(ps.board);
            scoreBoard.innerText = '白：' + white + ' 子\n黑：' + black + ' 子';
            scoreTitle.innerText = '棋子数';
            syncSizeSelect();
            if (ps.gameOver && !ps.tryPlayMode) {
                let text = '';
                if (ps.winner === 'draw') text = '和棋';
                else if (ps.winner === 'player2') text = '⚫ 黑方胜';
                else if (ps.winner === 'player1') text = '⚪ 白方胜';
                if (ps.recordResultText) text = ps.recordResultText;
                turnDisplay.innerText = '对局结束';
                scoreTitle.innerText = text || '　';   // 结果放这里（与围棋一致）
                leadInfo.innerText = '　';
                return;
            }
            const matchStarted = !!(ps.matchStarted || (ps.matchTime && ps.matchTime.settings));
            if (!matchStarted && !ps.tryPlayMode && !ps.replayMode) {
                turnDisplay.innerText = QiWeiqiSquarePageRuntime.waitingSeatTurnText(ps.slots, ps.mySlot);
                return;
            }
            const side = ps.tryPlayMode ? ps.tryPlaySide : ps.sideToMove;
            if (!ps.tryPlayMode && !ps.replayMode) {
                const moverLabel = side === 'white' ? '⚪' : '⚫';
                turnDisplay.innerText = QiWeiqiSquarePageRuntime.roundTurnText(ps.moveHistory.length, moverLabel);
            } else {
                turnDisplay.innerText = (ps.tryPlayMode ? '试下 · ' : '') + turnLabel(side);
            }
        }

        /** 观战者改路数：仅无人入座、未开局、无着法时可见 */
        function syncSizeSelect() {
            const sel = document.getElementById('boardSizeSelect');
            if (!sel) return;
            const canChange = !ps.gameOver && !ps.mySlot && !ps.replayMode && !ps.tryPlayMode
                && !(ps.slots && (ps.slots.player2 || ps.slots.player1))
                && !ps.moveHistory.length;
            sel.style.display = canChange ? 'inline-block' : 'none';
        }

        function applyBoardSize(n) {
            if (!Number.isInteger(n) || n === ps.boardSize) return;
            ps.boardSize = n;
            ps.initialBoard = null;
            ps.board = R.createInitialBoard(n);
            clearSelection();
            rebuildLiveSnapshots();
            syncSizeSelect();
            drawBoard();
        }

        function syncState(state) {
            if (!state) return;
            if (state.boardSize && state.boardSize !== ps.boardSize) {
                ps.boardSize = state.boardSize;
                if (state.board) ps.board = R.copyBoard(state.board);
                clearSelection();
            } else if (state.board) {
                ps.board = R.copyBoard(state.board);
            }
            ps.initialBoard = state.initialBoard && state.initialBoard.length === ps.boardSize
                ? state.initialBoard.map((row) => row.slice())
                : null;
            if (state.sideToMove) {
                ps.sideToMove = state.sideToMove;
                ps.currentPlayer = state.sideToMove === 'white' ? 1 : 2;
            } else if (state.currentPlayer) {
                ps.currentPlayer = state.currentPlayer;
                ps.sideToMove = state.currentPlayer === 1 ? 'white' : 'black';
            }
            ps.gameOver = !!state.gameOver;
            ps.winner = state.winner != null ? state.winner : null;
            ps.lastMove = state.lastMove ? state.lastMove : null;
            if (state.slots) ps.slots = state.slots;
            if (state.matchStarted != null) ps.matchStarted = !!state.matchStarted;
            if (state.matchTime !== undefined) ps.matchTime = state.matchTime;
            if (state.moveHistory) ps.moveHistory = state.moveHistory.slice();
            else if (state.moveCoords) ps.moveHistory = state.moveCoords.slice();
            ps.recordResultText = state.recordResultText || null;
            rebuildLiveSnapshots();
            if (!ps.replayMode && !ps.tryPlayMode && ps.liveFollowLatest) {
                ps.liveViewStep = Math.max(0, ps.liveSnapshots.length - 1);
            }
            clearSelection();
            updateIsMyTurn();
            updateTurn();
            drawBoard();
            updateReplayUI();
        }

        function updateIsMyTurn() {
            const matchStarted = !!(ps.matchStarted || (ps.matchTime && ps.matchTime.settings));
            if (ps.gameOver || ps.replayMode || ps.tryPlayMode || !matchStarted || !ps.mySlot) {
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

        function snapshotFrom(board, sideToMove, lastMove) {
            return { board, sideToMove, lastMove };
        }

        function openingBoard() {
            return ps.initialBoard && ps.initialBoard.length === ps.boardSize
                ? R.copyBoard(ps.initialBoard)
                : R.createInitialBoard(ps.boardSize);
        }

        function buildSnapshots(startBoard, rawMoves) {
            let board = startBoard, side = 'white';
            const snaps = [snapshotFrom(board, side, null)];
            for (const raw of rawMoves) {
                const move = R.parseMove(raw);
                if (!move) break;
                const result = R.play(board, side, move);
                if (!result) break;
                board = result.board;
                side = result.nextSide;
                snaps.push(snapshotFrom(board, side, move));
                if (result.ended) break;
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
            clearSelection();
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
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `${recordDownloadPrefix}_${Date.now()}.json`;
            a.click();
            URL.revokeObjectURL(a.href);
        }

        function enterReplayMode(data) {
            const n = (data && data.boardSize) || ps.boardSize;
            ps.boardSize = n;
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
            if (!ps.replayMode) {
                rebuildLiveSnapshots();
                ps.tryPlayBaseStep = ps.liveViewStep;
                const base = ps.liveSnapshots[ps.liveViewStep];
                ps.tryPlaySnapshots = [snapshotFrom(base.board, base.sideToMove, base.lastMove)];
            } else {
                ps.tryPlayBaseStep = ps.replayStep;
                const base = ps.replaySnapshots[ps.replayStep];
                ps.tryPlaySnapshots = [snapshotFrom(base.board, base.sideToMove, base.lastMove)];
            }
            ps.tryPlayMode = true;
            ps.tryPlayStep = 0;
            ps.tryPlayTotalSteps = 0;
            ps.tryPlaySide = ps.tryPlaySnapshots[0].sideToMove;
            applySnapshot(ps.tryPlaySnapshots[0]);
            document.getElementById('tryPlayBtn').textContent = '退出试下';
            updateReplayUI();
        }

        function exitTryPlay() {
            ps.tryPlayMode = false;
            clearSelection();
            document.getElementById('tryPlayBtn').textContent = '试下';
            if (ps.replayMode) setReplayStep(ps.tryPlayBaseStep);
            else setLiveViewStep(ps.tryPlayBaseStep);
        }

        function setTryPlayStep(step) {
            step = Math.max(0, Math.min(ps.tryPlayTotalSteps, step));
            ps.tryPlayStep = step;
            const s = ps.tryPlaySnapshots[step];
            ps.tryPlaySide = s.sideToMove;
            applySnapshot(s);
            updateReplayUI();
        }

        function tryPlayMove(fromRow, fromCol, toRow, toCol) {
            const side = ps.tryPlaySide;
            const move = { player: slotOfSide(side), fromRow, fromCol, toRow, toCol };
            const result = R.play(ps.board, side, move);
            if (!result) return false;
            ps.tryPlaySnapshots.length = ps.tryPlayStep + 1;
            ps.tryPlaySnapshots.push(snapshotFrom(result.board, result.nextSide, move));
            ps.tryPlayTotalSteps = ps.tryPlaySnapshots.length - 1;
            setTryPlayStep(ps.tryPlayTotalSteps);
            return true;
        }

        function commitMove(fromRow, fromCol, toRow, toCol) {
            const msg = { type: 'move', fromRow, fromCol, toRow, toCol };
            if (!ps.ws || ps.ws.readyState !== 1) {
                ps.pendingMoveMsg = JSON.stringify(msg);
                return;
            }
            const next = R.play(ps.board, ps.sideToMove, msg);
            QiBoardRoomClient.sendPreviewMove(ps, drawBoard, msg, next && { board: next.board, lastMove: msg });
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

        function handleBoardClick(clientX, clientY) {
            const viewingPast = !ps.replayMode && !ps.tryPlayMode && ps.liveSnapshots.length && ps.liveViewStep < ps.liveSnapshots.length - 1;
            if (viewingPast) return;
            if (ps.gameOver && !ps.tryPlayMode) return;

            const { row, col } = getRowColFromClient(clientX, clientY);
            if (row < 0) return;

            const interactive = ps.tryPlayMode || ps.isMyTurn;
            if (!interactive) return;

            const side = ps.tryPlayMode ? ps.tryPlaySide : ps.sideToMove;

            if (ps.selectedRow < 0) {
                if (R.pieceSide(ps.board[row][col]) === side) {
                    ps.selectedRow = row;
                    ps.selectedCol = col;
                    refreshLegalTargets();
                    drawBoard();
                }
                return;
            }

            if (row === ps.selectedRow && col === ps.selectedCol) {
                clearSelection();
                drawBoard();
                return;
            }
            if (ps.legalTargets.some(t => t.row === row && t.col === col)) {
                const { selectedRow, selectedCol } = ps;
                clearSelection();
                if (ps.tryPlayMode) tryPlayMove(selectedRow, selectedCol, row, col);
                else commitMove(selectedRow, selectedCol, row, col);
                drawBoard();
                return;
            }

            const p = ps.board[row][col];
            if (R.pieceSide(p) === side) {
                ps.selectedRow = row;
                ps.selectedCol = col;
                refreshLegalTargets();
                drawBoard();
            }
        }

        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
            pieceBoardMarks: { drawBoard, pieceColor: value => value },
            standardWeiqiMatchTime,
            boardSeatOverlay: true,
            slotUi: SLOT_UI,
            roomId,
            gameType,
            pageState: ps,
            recordMoveKind: 'travel',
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
            syncState: (state) => {
                if (state) {
                    ps.gameStarted = (state.numberOfHands || 1) > 1 || !!state.matchStarted;
                }
                syncState(state);
            },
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

        window.addEventListener('qiStoneAppearanceChanged', drawBoard);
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
        document.getElementById('backToLobbyBtn').onclick = () => { location.href = '/qi'; };

        updateTurn();
        drawBoard();
        updateMatchControlButtons();
    }
};
