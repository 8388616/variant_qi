window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins["neutron"] = {
    shell: {
        title: "中子棋",
        rulesHtml: "白先黑后轮流行动，不得虚着。第一手只移动一枚己方棋子。此后每手先移动公共子，再移动一枚己方棋子。<br /><br />"
            + "公共子和己方棋子均须沿横、竖或斜线移动至最远的空格，不能越子或中途停下。<br /><br />"
            + "公共子到达任一方底线时该方获胜。欠行负。<br /><br />",
        bobailRulesHtml: "白先黑后轮流行动，不得虚着。第一手只移动一枚己方棋子。此后每手先移动公共子，再移动一枚己方棋子。<br /><br />"
            + "公共子和己方棋子只能移至相邻八格中的一个空格。己方棋子须沿横、竖或斜线移动至最远的空格，不能越子或中途停下。<br /><br />"
            + "公共子到达任一方底线时该方获胜。欠行负。<br /><br />",
        defaultKomiText: "",
        boardSizeMin: 5, boardSizeMax: 15, boardSizeStep: 2, defaultBoardSize: 5,
        recordDownloadPrefix: "中子棋",
        standardWeiqiMatchTime: true,
        features: { woodTexture: true, editBoard: true, xiangqi: true, chess: true },
        editTools: [{ value: 'empty', label: '空' }, { value: 'black', label: '黑子' }, { value: 'white', label: '白子' }]
    },
    mount: function (ctx) {
        const { gameType, roomId, roomPassword } = ctx;
        const standardWeiqiMatchTime = true;
        const shell = window.RoomPlugins[gameType].shell;

        const R = (function () {
            const DEFAULT_N = 5;
            const NAMES = new Map([['neutron', '中子棋'], ['bobail', '单步中子棋']]);
            const isValidSize = n => Number.isInteger(n) && n >= 5 && n <= 15 && n % 2 === 1;
            const copyBoard = board => board.map(row => row.slice());
            const slotFromSide = side => side === 'white' ? 'player1' : 'player2';
            const oppositeSide = side => side === 'white' ? 'black' : 'white';
            const pieceSide = v => v === 2 ? 'white' : v === 1 ? 'black' : null;
            const NEUTRON = 3;

            function createInitialBoard(n) {
                const board = Array.from({ length: n }, () => Array(n).fill(0));
                board[0].fill(2);
                board[n - 1].fill(1);
                board[n >> 1][n >> 1] = NEUTRON;
                return board;
            }

            function validOpening(board, n) {
                return Array.isArray(board) && board.length === n && board.every((row, i) =>
                    Array.isArray(row) && row.length === n && row.every((v, j) =>
                        i === (n >> 1) && j === (n >> 1) ? v === NEUTRON : [0, 1, 2].includes(v)));
            }

            function canMove(board, side) {
                return board.some((row, r) => row.some((v, c) =>
                    pieceSide(v) === side && movesFrom(board, r, c).length > 0));
            }

            function movesFrom(board, row, col, variant) {
                const piece = board[row]?.[col];
                if (!piece) return [];
                const oneStep = piece === NEUTRON && variant === 'bobail';
                const targets = [];
                for (let dr = -1; dr <= 1; dr++) {
                    for (let dc = -1; dc <= 1; dc++) {
                        if (!dr && !dc) continue;
                        let r = row + dr, c = col + dc;
                        if (board[r]?.[c] !== 0) continue;
                        while (!oneStep && board[r + dr]?.[c + dc] === 0) {
                            r += dr;
                            c += dc;
                        }
                        targets.push({ row: r, col: c });
                    }
                }
                return targets;
            }

            // 首手只移白子。此后中子和己子共用一个手数，只有中子坐标时仍轮到原玩家。
            const unfinished = move => !!move?.neutron && move.fromRow === undefined;
            const needsNeutron = pos => !!pos.lastMove && !unfinished(pos.lastMove);
            function neutronAt(board) {
                for (let row = 0; row < board.length; row++) {
                    const col = board[row].indexOf(NEUTRON);
                    if (col >= 0) return { row, col };
                }
            }

            function play(pos, move, variant) {
                if (!move || pos.winner) return null;
                const { fromRow, fromCol, toRow, toCol } = move;
                if (![fromRow, fromCol, toRow, toCol].every(Number.isInteger)) return null;
                const { board, sideToMove: side } = pos;
                const neutral = needsNeutron(pos);
                const piece = board[fromRow]?.[fromCol];
                if (neutral ? piece !== NEUTRON : pieceSide(piece) !== side) return null;
                if (!movesFrom(board, fromRow, fromCol, variant).some(p => p.row === toRow && p.col === toCol)) return null;

                const next = copyBoard(board);
                next[fromRow][fromCol] = 0;
                next[toRow][toCol] = piece;
                const leg = { fromRow, fromCol, toRow, toCol };
                const lastMove = { type: 'move', player: slotFromSide(side) };
                let winner = null;
                if (neutral) {
                    lastMove.neutron = leg;
                    if (toRow === 0) winner = 'player1';
                    if (toRow === board.length - 1) winner = 'player2';
                    if (!winner && !canMove(next, side)) winner = slotFromSide(oppositeSide(side));
                } else {
                    if (pos.lastMove) lastMove.neutron = pos.lastMove.neutron;
                    Object.assign(lastMove, leg);
                    const p = neutronAt(next);
                    if (!movesFrom(next, p.row, p.col, variant).length) winner = lastMove.player;
                }
                return { board: next, sideToMove: neutral ? side : oppositeSide(side), lastMove, winner };
            }

            // 按顺序重放整手，不能跳过中子、在触底后继续移动或插入额外的半手。
            function replayTurn(pos, move, variant, allowPartial) {
                if (!move || move.type !== 'move' || move.player !== slotFromSide(pos.sideToMove)
                    || needsNeutron(pos) !== !!move.neutron) return null;
                if (move.neutron) {
                    pos = play(pos, move.neutron, variant);
                    if (!pos) return null;
                    const noPiece = ['fromRow','fromCol','toRow','toCol'].every(k => move[k] === undefined);
                    if (pos.winner || noPiece) return noPiece && (pos.winner || allowPartial) ? pos : null;
                }
                return play(pos, move, variant);
            }

            return { DEFAULT_N, NAMES, NEUTRON, isValidSize, copyBoard, slotFromSide, pieceSide,
                oppositeSide, createInitialBoard, validOpening, canMove, movesFrom, needsNeutron, unfinished, neutronAt, play, replayTurn };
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
            subGameId: gameType,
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
            ps.legalTargets = R.movesFrom(ps.board, ps.selectedRow, ps.selectedCol, ps.subGameId);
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

        const drawNeutron = QiSquareWeiqiCanvas.createCachedPieceDrawer(ctx2d, LOGICAL_SIZE, QiSquareWeiqiCanvas.paintSharedStone);

        function drawBoard() {
            paintBoard(QiBoardRoomClient.moveView(ps));
        }

        function paintBoard(ps) {
            calcGeometry();
            const n = boardSize();
            ctx2d.clearRect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE);
            ctx2d.drawImage(boardLayerCanvas(), 0, 0, LOGICAL_SIZE, LOGICAL_SIZE);

            // 只标当前一手。己子可以进入中子的起点，重叠的黄格只画一次。
            const lm = ps.lastMove;
            if (lm && !ps.editModeEnabled) {
                const marked = new Set();
                for (const leg of [lm.neutron, lm]) {
                    if (leg?.fromRow == null) continue;
                    marked.add(leg.fromRow * n + leg.fromCol);
                    marked.add(leg.toRow * n + leg.toCol);
                }
                ctx2d.fillStyle = 'rgba(255,255,120,0.38)';
                for (const k of marked) {
                    const d = toDisplayCoord(Math.floor(k / n), k % n);
                    ctx2d.fillRect(offsetX + d.col * cellSize, offsetY + d.row * cellSize, cellSize, cellSize);
                }
            }

            const side = ps.sideToMove;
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
                    const hover = ps.editModeEnabled && ps.isHoverValid && ps.hoverRow === r && ps.hoverCol === c;
                    const piece = hover ? editApi.toolValueMap[ps.editTool] : ps.board[r][c];
                    if (!piece) continue;
                    const d = toDisplayCoord(r, c);
                    const { x, y } = squareCenter(d.row, d.col);
                    if (hover) ctx2d.globalAlpha = 0.55;
                    if (piece === R.NEUTRON) drawNeutron(x, y, cellSize * 0.42);
                    else QiSquareWeiqiCanvas.draw.stone(ctx2d, x, y, cellSize * 0.42, piece);
                    if (hover) ctx2d.globalAlpha = 1;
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
        const subSelect = document.getElementById('subGameSelect');
        subSelect.replaceChildren(...Array.from(R.NAMES, ([id, name]) => new Option(name, id)));
        subSelect.addEventListener('change', () => {
            const id = subSelect.value;
            subSelect.value = ps.subGameId;
            if (ps.ws?.readyState === 1 && id !== ps.subGameId)
                ps.ws.send(JSON.stringify({ type: 'setSubGame', subGameId: id }));
        });

        function syncSizeSelect() {
            sizeSelect.value = ps.boardSize;
            subSelect.value = ps.subGameId;
            window.QiRoomGameSwitcher?.syncSettingsSelect(sizeSelect);
            window.QiRoomGameSwitcher?.syncSettingsSelect(subSelect);
            document.getElementById('rulesTitle').textContent = R.NAMES.get(ps.subGameId);
            document.getElementById('rulesBody').innerHTML = ps.subGameId === 'bobail' ? shell.bobailRulesHtml : shell.rulesHtml;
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
                const counted = hand > 0 && !branchBase && R.unfinished(ps.lastMove);
                turnDisplay.textContent = prefix + '第' + (counted ? hand : hand + 1) + '手';
                scoreTitle.textContent = side;
                scoreBoard.textContent = R.needsNeutron(ps) ? '移动中子' : '移动己子';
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
            if ((state.boardSize && state.boardSize !== ps.boardSize) || state.type === 'boardSizeChanged'
                || state.type === 'subGameChanged') {
                ps.replayMode = ps.tryPlayMode = false;
                ps.liveFollowLatest = true;
                ps.boardSize = state.boardSize;
            }
            if (R.NAMES.has(state.subGameId)) ps.subGameId = state.subGameId;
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
                // 棋子标记按实际移动跟随，回放和棋谱按整手计数。
                ps.moveLog = ps.moveHistory.flatMap(m => R.unfinished(m) ? [m.neutron] : m.neutron ? [m.neutron, m] : [m]);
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
                pos = R.replayTurn(pos, move, ps.subGameId, true);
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
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `${R.NAMES.get(ps.subGameId)}_${Date.now()}.json`;
            a.click();
            URL.revokeObjectURL(a.href);
        }

        function enterReplayMode(data) {
            const n = (data && data.boardSize) || ps.boardSize;
            ps.boardSize = n;
            if (R.NAMES.has(data?.subGameId)) ps.subGameId = data.subGameId;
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
            const next = R.play(currentPosition(), move, ps.subGameId);
            if (!next) return;
            const replace = ps.tryPlayStep > 0 && R.unfinished(ps.lastMove);
            ps.tryPlaySnapshots.length = ps.tryPlayStep + (replace ? 0 : 1);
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
            const next = R.play(currentPosition(), msg, ps.subGameId);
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
            if (selecting && (R.needsNeutron(ps) ? piece === R.NEUTRON : R.pieceSide(piece) === ps.sideToMove)) {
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

        // 分支编辑时在本地暂存第一段，等整手完成后才添加一个节点。
        let editKey = null, branchBase = null;
        const recordVariationEditor = {
            update(key) {
                if (key !== editKey) {
                    editKey = key;
                    clearSelection();
                    if (branchBase) {
                        const saved = branchBase;
                        branchBase = null;
                        if (ps.replayMode && saved === ps.replaySnapshots[ps.replayStep]) applySnapshot(saved);
                    }
                    drawBoard();
                }
                return key ? {} : null;
            },
            select(point) {
                const leg = selectMove(point.row, point.col);
                if (!leg) return null;
                const next = R.play(currentPosition(), leg, ps.subGameId);
                if (!next) return null;
                if (!next.winner && R.unfinished(next.lastMove)) {
                    branchBase = ps.replaySnapshots[ps.replayStep];
                    applySnapshot(next);
                    return null;
                }
                return next.lastMove;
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
                if (ps.selectedRow >= 0 || branchBase) return null;
                return window.QiRecordTree.movePoint(R.unfinished(move) ? move.neutron : move);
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
            setBoard: board => { ps.board = board; },
            isEditableCell: (r, c) => ps.board[r]?.[c] !== R.NEUTRON,
            emptyBoard() {
                const n = ps.boardSize;
                const b = Array.from({ length: n }, () => Array(n).fill(0));
                b[n >> 1][n >> 1] = R.NEUTRON;
                return b;
            }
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
