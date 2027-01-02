window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins["watermelon"] = {
    shell: {
        "title": "西瓜棋",
        "rulesHtml": "白先黑后轮流行动，不得虚着。每手沿直线或弧线将己方一子移到相邻的空点，不能跳过交叉点。<br /><br />"
            + "移动后，如果一枚对方棋子的所有相邻点都被己方棋子占据，就必须吃掉它。若同时围住多枚，只吃一枚，点击带有己方颜色小方块的对方棋子进行选择。<br /><br />"
            + "将对方吃到只剩两枚或更少时获胜。<br /><br />",
        "defaultKomiText": "",
        "boardSizeMin": 7,
        "boardSizeMax": 7,
        "defaultBoardSize": 7,
        "minLib": 1,
        "recordDownloadPrefix": "西瓜棋",
        "standardWeiqiMatchTime": true,
        "features": {
            "editBoard": true,
            "transparentCanvas": true,
            "customTimeControl": true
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
        ],
        "boardSizeValues": [7]
    },
    mount: function (ctx) {
        var gameType = ctx.gameType;
        var roomId = ctx.roomId;
        var roomPassword = ctx.roomPassword || null;
        const standardWeiqiMatchTime = true;

        (function () {
            const BLACK_VAL = 1;
            const WHITE_VAL = 2;
            const slotForStone = color => color === WHITE_VAL ? 'player1' : 'player2';
            const ps = {
                BOARD_SIZE: 7,
                PADDING: 45,
                CELL_SIZE: 56,
                board: [],
                selectedRow: -1,
                selectedCol: -1,
                legalTargets: [],
                openingBoard: null,
                numberOfHands: 1,
                currentPlayer: WHITE_VAL,
                mySlot: null,
                gameOver: false,
                winner: null,
                lastMoveMarkers: [],
                slots: { player1: false, player2: false },
                ws: null,
                reconnectTimer: null,
                moveLog: [],
                showMoveNumbers: false,
                replayMode: false,
                replayBoards: [],
                replayMarkers: [],
                replayStepPlayers: [],
                replayScores: [],
                replayCurrentPlayers: [],
                replayGameOvers: [],
                replayWinners: [],
                replayStep: 0,
                replayTotalSteps: 0,
                tryPlayMode: false,
                tryPlayFromLive: false,
                tryPlayBaseStep: 0,
                tryPlayBoards: [],
                tryPlayMarkers: [],
                tryPlayStepPlayers: [],
                tryPlayScores: [],
                tryPlayCurrentPlayers: [],
                tryPlayGameOvers: [],
                tryPlayWinners: [],
                tryPlayStep: 0,
                tryPlayTotalSteps: 0,
                tryPlayBranchMoves: [],
                hoverRow: -1,
                hoverCol: -1,

                matchStarted: false,
                matchTime: null,
                matchStartedOnce: false
            };

            const canvas = document.getElementById('goBoard');
            const ctx = canvas.getContext('2d');
            const turnDisplay = document.getElementById('turnDisplay');
            const scoreBoard = document.getElementById('scoreBoard');
            const leadInfo = document.getElementById('leadInfo');
            const scoreTitle = document.getElementById('scoreTitle');
            const colorStatus = document.getElementById('colorStatus');
            const komiInfo = document.getElementById('komiInfo');
            if (komiInfo) {
                komiInfo.hidden = true;
                komiInfo.style.display = 'none';
            }
            const boardSizeSelect = document.getElementById('boardSizeSelect');
            const showNumbersCheck = document.getElementById('showNumbersCheck');

            const isMouseDevice = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

            boardSizeSelect.hidden = true;
            boardSizeSelect.style.display = 'none';

            // 走子和试下规则与 games/watermelon.js 一致。
            // 用稀疏的 7×7 坐标保存 21 个交叉点，行从下向上。相邻关系只由棋盘线决定。
            const DEFAULT_SIZE = 7;
            const center = [3, 3];
            const outer = [], middle = [], inner = [];
            function turn(dr, dc, i) {
                for (let j = 0; j < i; j++) [dr, dc] = [dc, -dr];
                return [3 + dr, 3 + dc];
            }
            for (let i = 0; i < 4; i++) {
                outer.push(turn(-3, 0, i), turn(-2, 1, i), turn(-1, 2, i));
                middle.push(turn(-2, 0, i));
                inner.push(turn(-1, 0, i));
            }
            const vertices = [center, ...outer, ...middle, ...inner];
            const neighbors = Array.from({ length: DEFAULT_SIZE }, () => []);
            for (const [r, c] of vertices) neighbors[r][c] = [];
            function connect(a, b) {
                neighbors[a[0]][a[1]].push(b);
                neighbors[b[0]][b[1]].push(a);
            }
            for (const ring of [outer, inner]) {
                ring.forEach((point, i) => connect(point, ring[(i + 1) % ring.length]));
            }
            middle.forEach((mid, i) => {
                connect(center, inner[i]);
                connect(inner[i], mid);
                connect(mid, outer[3 * i]);
                connect(mid, outer[(3 * i + 11) % 12]);
                connect(mid, outer[3 * i + 1]);
            });

            function createBoard() {
                return Array.from({ length: DEFAULT_SIZE }, () => Array(DEFAULT_SIZE).fill(0));
            }
            function copyBoard(board) {
                return board.map(row => row.slice());
            }
            function initialBoard() {
                const board = createBoard();
                for (const [r, c] of [...outer, ...middle]) {
                    if (r !== 3) board[r][c] = r < 3 ? WHITE_VAL : BLACK_VAL;
                }
                return board;
            }
            function countPieces(board, color) {
                return vertices.filter(([r, c]) => board[r][c] === color).length;
            }
            function movesOf(board, row, col) {
                if (!Number.isInteger(row) || !Number.isInteger(col) || !board[row]?.[col]) return [];
                return (neighbors[row]?.[col] || []).filter(([r, c]) => board[r][c] === 0)
                    .map(([toRow, toCol]) => ({ toRow, toCol }));
            }

            // 先试走，按单子检查包围。多子可吃时等玩家选定后才提交整手棋。
            function simulate(board, fromRow, fromCol, toRow, toCol, choice) {
                if (!movesOf(board, fromRow, fromCol).some(m => m.toRow === toRow && m.toCol === toCol)) return null;
                const mine = board[fromRow][fromCol];
                const next = copyBoard(board);
                next[fromRow][fromCol] = 0;
                next[toRow][toCol] = mine;
                const choices = vertices.filter(([r, c]) => next[r][c] === 3 - mine
                    && neighbors[r][c].every(([nr, nc]) => next[nr][nc] === mine));
                let capture = null;
                if (choice != null) {
                    if (!Array.isArray(choice) || choice.length !== 2) return null;
                    capture = choices.find(([r, c]) => r === choice[0] && c === choice[1]);
                    if (!capture) return null;
                } else if (choices.length === 1) capture = choices[0];
                if (capture) next[capture[0]][capture[1]] = 0;
                return { board: next, choices, capture, needsChoice: choices.length > 1 && !capture };
            }

            const frameRadius = 296;
            const radius = 246;
            // 公共落座蒙版使用多边形，沿圆形木框取点。
            const overlayVertices = Array.from({ length: 96 }, (_, i) => {
                const angle = i * Math.PI * 2 / 96;
                return { x: 300 + frameRadius * Math.cos(angle), y: 300 + frameRadius * Math.sin(angle) };
            });
            const stoneRadius = 30;
            const positions = new Map();
            function placeRing(points, distance) {
                points.forEach(([r, c], i) => {
                    const angle = 2 * Math.PI * i / points.length;
                    positions.set(r * DEFAULT_SIZE + c, {
                        x: 300 + distance * Math.sin(angle),
                        y: 300 + distance * Math.cos(angle)
                    });
                });
            }
            placeRing([center], 0);
            placeRing(inner, radius * 0.286);
            placeRing(middle, radius * 0.564);
            placeRing(outer, radius);

            function boardCenterOfCell(row, col) {
                const point = positions.get(row * DEFAULT_SIZE + col);
                if (!point) return null;
                // 白方、观战与本地对战共用默认视角，仅黑方旋转半周。
                return ps.mySlot === 'player2' && !ps.localPlay
                    ? { x: 600 - point.x, y: 600 - point.y } : point;
            }

            function pickAtClient(clientX, clientY) {
                const rect = canvas.getBoundingClientRect();
                const x = (clientX - rect.left) * 600 / rect.width;
                const y = (clientY - rect.top) * 600 / rect.height;
                let best = 35, point = null;
                for (const [row, col] of vertices) {
                    const p = boardCenterOfCell(row, col);
                    const distance = Math.hypot(p.x - x, p.y - y);
                    if (distance < best) {
                        best = distance;
                        point = { row, col };
                    }
                }
                return point;
            }

            ps.board = initialBoard();
            let pendingCapture = null;

            /** 现在能否操作棋盘（我的回合 / 试下局面） */
            function boardInteractive() {
                if (ps.gameOver) return false;
                if (ps.tryPlayMode) return true;
                if (ps.replayMode) return false;
                return isMyTurn();
            }

            function isLegalTarget(row, col) {
                return ps.legalTargets.some((t) => t.row === row && t.col === col);
            }

            /** 按当前选中棋子刷新落点列表 */
            function refreshLegalTargets() {
                ps.legalTargets = [];
                if (ps.selectedRow < 0) return;
                const moves = movesOf(ps.board, ps.selectedRow, ps.selectedCol);
                ps.legalTargets = moves.map(m => ({ row: m.toRow, col: m.toCol }));
            }

            function clearSelection() {
                pendingCapture = null;
                ps.selectedRow = -1;
                ps.selectedCol = -1;
                ps.legalTargets = [];
            }

            function circle(x, y, r) {
                ctx.beginPath();
                ctx.arc(x, y, r, 0, Math.PI * 2);
                ctx.stroke();
            }

            function drawBoard() {
                paintBoard(QiBoardRoomClient.moveView(ps));
            }

            function paintBoard(ps) {
                ctx.clearRect(0, 0, 600, 600);
                ctx.save();
                // 与六角围棋一样，只在棋盘外框内铺木纹。
                ctx.beginPath();
                ctx.arc(300, 300, frameRadius, 0, Math.PI * 2);
                ctx.fillStyle = QiSquareWeiqiCanvas.getWoodFill(ctx, canvas) || '#fdcc90';
                ctx.fill();
                ctx.lineWidth = 0.5;
                ctx.strokeStyle = '#3a281c';
                ctx.stroke();

                ctx.lineWidth = 2.6;
                ctx.strokeStyle = '#56351d';
                circle(300, 300, radius);
                circle(300, 300, radius * 0.286);
                ctx.beginPath();
                ctx.moveTo(300 - radius, 300);
                ctx.lineTo(300 + radius, 300);
                ctx.moveTo(300, 300 - radius);
                ctx.lineTo(300, 300 + radius);
                // 每段弧线的中点恰好经过轴上的交叉点。
                middle.forEach((mid, i) => {
                    const a = boardCenterOfCell(...outer[(3 * i + 11) % 12]);
                    const b = boardCenterOfCell(...outer[3 * i + 1]);
                    const m = boardCenterOfCell(...mid);
                    ctx.moveTo(a.x, a.y);
                    ctx.quadraticCurveTo(2 * m.x - (a.x + b.x) / 2, 2 * m.y - (a.y + b.y) / 2, b.x, b.y);
                });
                ctx.stroke();

                // 选吃时先标出试走的起点，提交后与实战、回放和试下共用上一手标记。
                const origin = pendingCapture
                    ? { row: pendingCapture.move.fromRow, col: pendingCapture.move.fromCol }
                    : ps.lastMoveMarkers.length === 2 ? ps.lastMoveMarkers[0] : null;
                if (origin && !ps.editModeEnabled) {
                    const { x, y } = boardCenterOfCell(origin.row, origin.col);
                    ctx.beginPath();
                    ctx.arc(x, y, stoneRadius, 0, Math.PI * 2);
                    ctx.fillStyle = 'rgba(255,255,120,0.70)';
                    ctx.fill();
                }

                const board = pendingCapture?.board || ps.board;
                for (const [r, c] of vertices) {
                    const { x, y } = boardCenterOfCell(r, c);
                    const v = board[r][c];
                    if (v) QiSquareWeiqiCanvas.draw.stone(ctx, x, y, stoneRadius, v);
                    if (ps.selectedRow === r && ps.selectedCol === c) {
                        ctx.strokeStyle = 'rgba(163,92,39,0.9)';
                        ctx.lineWidth = 3;
                        circle(x, y, stoneRadius + 3);
                    }
                }

                // 西瓜棋没有固定格距，按围棋的棋子半径反推标记尺寸。
                const markerCellSize = stoneRadius / 0.44;
                const last = ps.lastMoveMarkers.at(-1);
                if (last && !pendingCapture && !ps.editModeEnabled) {
                    const { x, y } = boardCenterOfCell(last.row, last.col);
                    QiSquareWeiqiCanvas.draw.lastMoveMarkerUpper(ctx, x, y, stoneRadius,
                        markerCellSize * 0.352, last.color);
                }

                // 走子和选吃都使用行棋方颜色，选吃时方块叠在对方棋子上。
                if (pendingCapture?.needsChoice || ps.legalTargets.length) {
                    const half = markerCellSize * 0.18;
                    ctx.save();
                    ctx.globalAlpha = 0.7;
                    ctx.fillStyle = ps.currentPlayer === BLACK_VAL ? '#222' : '#fff';
                    const targets = pendingCapture ? pendingCapture.choices : ps.legalTargets.map(t => [t.row, t.col]);
                    for (const [row, col] of targets) {
                        const { x, y } = boardCenterOfCell(row, col);
                        ctx.fillRect(x - half, y - half, half * 2, half * 2);
                    }
                    ctx.restore();
                }
                if (!pendingCapture && ps.hoverRow >= 0) {
                    const hover = ps.editModeEnabled
                        ? ({ black: 1, white: 2 })[ps.editTool]
                        : isLegalTarget(ps.hoverRow, ps.hoverCol) ? ps.currentPlayer : 0;
                    if (hover) {
                        const p = boardCenterOfCell(ps.hoverRow, ps.hoverCol);
                        ctx.globalAlpha = 0.45;
                        QiSquareWeiqiCanvas.draw.stone(ctx, p.x, p.y, stoneRadius, hover);
                    }
                }
                ctx.restore();
                ps.drawPieceBoardMarks?.(ctx);
            }

            function updateScoreBoard() {
                scoreTitle.textContent = '剩余棋子';
                scoreBoard.textContent = '白 ' + countPieces(ps.board, WHITE_VAL) + '　黑 ' + countPieces(ps.board, BLACK_VAL);
                leadInfo.textContent = pendingCapture?.needsChoice ? '请选择要吃的棋子' : ps.gameOver
                    ? QiWeiqiSquarePageRuntime.gameResultTitleText(ps, w => w === 'player2' ? '黑胜' : '白胜') : '　';
            }

            function updateTurn() {
                updateActionButtons();
                if (ps.tryPlayMode) {
                    const stepDisplay = document.getElementById('replayStepDisplay');
                    stepDisplay.textContent = `试下 ${ps.tryPlayStep} / ${ps.tryPlayTotalSteps}`;
                    const emoji = ps.currentPlayer === 1 ? '⚫' : '⚪';
                    turnDisplay.textContent = `${emoji} 试下`;
                    return;
                }
                if (ps.replayMode) {
                    if (ps.replayStep <= 0) {
                        turnDisplay.textContent = '初始局面';
                    } else {
                        const playerVal = ps.replayStepPlayers[ps.replayStep] || 0;
                        const emoji = playerVal === 1 ? '⚫' : '⚪';
                        turnDisplay.textContent = '打谱·' + QiWeiqiSquarePageRuntime.roundTurnText(ps.replayStep, emoji);
                    }
                    return;
                }
                if (ps.gameOver) {
                    turnDisplay.textContent = '对局结束';
                    return;
                }
                const hasStarted = !!(ps.matchStarted || ps.matchStartedOnce);
                if (!hasStarted) {
                    turnDisplay.textContent = QiWeiqiSquarePageRuntime.waitingSeatTurnText(ps.slots, ps.mySlot);
                    if (_seatOverlay.matchTimeCtl) _seatOverlay.matchTimeCtl.updateTimerPanel();
                    return;
                }
                const n = ps.moveLog.length;
                if (n === 0) {
                    turnDisplay.textContent = '初始局面';
                } else {
                    const m = ps.moveLog[n - 1];
                    const moverLabel = (m && m.player === 'player1') ? '⚪' : '⚫';
                    turnDisplay.textContent = QiWeiqiSquarePageRuntime.roundTurnText(n, moverLabel);
                }
                if (_seatOverlay.matchTimeCtl) _seatOverlay.matchTimeCtl.updateTimerPanel();
            }

            function updateActionButtons() {
                const showMatchButtons = !!ps.mySlot
                    && !!(ps.matchStarted || ps.matchStartedOnce || (ps.matchTime && ps.matchTime.settings))
                    && !ps.replayMode && !ps.gameOver;
                ['undoBtn', 'resignBtn', 'drawBtn'].forEach((id) => {
                    const el = document.getElementById(id);
                    if (el) el.style.display = showMatchButtons ? '' : 'none';
                });
                const tryPlayBtn = document.getElementById('tryPlayBtn');
                if (tryPlayBtn) {
                    tryPlayBtn.style.display = showMatchButtons ? 'none' : '';
                    tryPlayBtn.textContent = ps.tryPlayMode ? '试下结束' : '试下';
                }
            }

            function updateReplayUI() {
                if (ps.tryPlayMode) return;
                const n = ps.BOARD_SIZE;
                // 本棋种开局即有子：回放起点必须是开局局面，不能是空盘
                const baseBoard = (ps.openingBoard && ps.openingBoard.length === n)
                    ? ps.openingBoard.map((row) => row.slice())
                    : initialBoard();
                const replayBoards = [baseBoard];
                const replayMarkers = [[]];
                const replayStepPlayers = [0];
                const replayScores = [{}];
                let curPlayer = ps.moveLog[0]?.player === 'player2' ? BLACK_VAL : WHITE_VAL;
                const replayCurrentPlayers = [curPlayer];
                const replayGameOvers = [false];
                const replayWinners = [null];

                let curBoard = baseBoard;
                for (const m of ps.moveLog) {
                    if (!m || m.type !== 'move') continue;
                    const fromRow = m.fromRow;
                    const fromCol = m.fromCol;
                    const toRow = m.toRow;
                    const toCol = m.toCol;
                    const applied = simulate(curBoard, fromRow, fromCol, toRow, toCol, m.capture);
                    if (!applied || applied.needsChoice) break;
                    curBoard = applied.board;
                    const movedVal = curPlayer;
                    curPlayer = 3 - movedVal;
                    replayBoards.push(curBoard);
                    replayMarkers.push([
                        { row: fromRow, col: fromCol, color: movedVal },
                        { row: toRow, col: toCol, color: movedVal }
                    ]);
                    replayStepPlayers.push(movedVal);
                    replayScores.push({});
                    replayCurrentPlayers.push(curPlayer);
                    replayGameOvers.push(false);
                    replayWinners.push(null);
                }
                const last = replayBoards.length - 1;
                replayGameOvers[last] = ps.gameOver;
                replayWinners[last] = ps.winner;
                ps.replayMode = false;

                ps.replayBoards = replayBoards;
                ps.replayMarkers = replayMarkers;
                ps.replayStepPlayers = replayStepPlayers;
                ps.replayScores = replayScores;
                ps.replayCurrentPlayers = replayCurrentPlayers;
                ps.replayGameOvers = replayGameOvers;
                ps.replayWinners = replayWinners;
                const total = replayBoards.length - 1;
                ps.replayTotalSteps = total;
                ps.replayStep = total;
                const slider = document.getElementById('replaySlider');
                slider.max = total;
                slider.value = total;
                document.getElementById('replayStepDisplay').textContent = `${total} / ${total}`;

                ps.board = copyBoard(replayBoards[total]);
                ps.lastMoveMarkers = (replayMarkers[total] || []).map((m) => ({ ...m }));
                ps.currentPlayer = replayCurrentPlayers[total];
                ps.gameOver = replayGameOvers[total];
                ps.winner = replayWinners[total];
                clearSelection();
            }

            function setReplayStep(step) {
                if (ps.tryPlayMode) return;
                if (step < 0) step = 0;
                if (step > ps.replayTotalSteps) step = ps.replayTotalSteps;
                ps.replayStep = step;
                ps.replayMode = step < ps.replayTotalSteps;
                if (!ps.replayBoards.length) return;

                const board = ps.replayBoards[step];
                ps.board = copyBoard(board);
                const mk = ps.replayMarkers[step] || [];
                ps.lastMoveMarkers = mk.map((m) => ({ ...m }));

                ps.currentPlayer = ps.replayCurrentPlayers[step] || WHITE_VAL;
                ps.gameOver = !!ps.replayGameOvers[step];
                ps.winner = ps.replayWinners[step] || null;
                clearSelection();

                document.getElementById('replaySlider').value = String(step);
                document.getElementById('replayStepDisplay').textContent = `${step} / ${ps.replayTotalSteps}`;
                updateTurn();
                updateScoreBoard();
                drawBoard();
            }

            function setTryPlayStep(step) {
                if (!ps.tryPlayMode) return;
                if (step < 0) step = 0;
                if (step > ps.tryPlayTotalSteps) step = ps.tryPlayTotalSteps;
                ps.tryPlayStep = step;
                ps.board = ps.tryPlayBoards[step].map((r) => r.slice());
                ps.lastMoveMarkers = (ps.tryPlayMarkers[step] || []).map((m) => ({ ...m }));
                ps.currentPlayer = ps.tryPlayCurrentPlayers[step];
                ps.gameOver = !!ps.tryPlayGameOvers[step];
                ps.winner = ps.tryPlayWinners[step];
                clearSelection();
                const slider = document.getElementById('replaySlider');
                slider.value = String(step);
                slider.max = ps.tryPlayTotalSteps;
                document.getElementById('replayStepDisplay').textContent = `${step} / ${ps.tryPlayTotalSteps}`;
                updateTurn();
                updateScoreBoard();
                drawBoard();
            }

            function tryPlayTryMove({fromRow, fromCol, toRow, toCol, capture}) {
                if (!ps.tryPlayMode || ps.gameOver) return false;
                const t = ps.tryPlayStep;
                const playerVal = ps.tryPlayCurrentPlayers[t];
                if (!(playerVal === 1 || playerVal === 2)) return false;
                const curBoard = ps.tryPlayBoards[t].map((r) => r.slice());
                if (curBoard[fromRow] === undefined || curBoard[fromRow][fromCol] !== playerVal) return false;
                const applied = simulate(curBoard, fromRow, fromCol, toRow, toCol, capture);
                if (!applied || applied.needsChoice) return false;

                if (ps.tryPlayStep < ps.tryPlayTotalSteps) {
                    ps.tryPlayBoards.length = t + 1;
                    ps.tryPlayMarkers.length = t + 1;
                    ps.tryPlayStepPlayers.length = t + 1;
                    ps.tryPlayScores.length = t + 1;
                    ps.tryPlayCurrentPlayers.length = t + 1;
                    ps.tryPlayGameOvers.length = t + 1;
                    ps.tryPlayWinners.length = t + 1;
                    ps.tryPlayBranchMoves.length = t;
                }
                const nextBoard = applied.board;
                const oppVal = playerVal === 1 ? 2 : 1;
                const slot = slotForStone(playerVal);
                const curPlayer = oppVal;
                const curOver = countPieces(nextBoard, oppVal) <= 2;
                const curWinner = curOver ? slot : null;
                ps.tryPlayBranchMoves.push({ type: 'move', fromRow, fromCol, toRow, toCol, capture: applied.capture, player: slot });
                ps.tryPlayBoards.push(nextBoard.map((r) => r.slice()));
                ps.tryPlayMarkers.push([
                    { row: fromRow, col: fromCol, color: playerVal },
                    { row: toRow, col: toCol, color: playerVal }
                ]);
                ps.tryPlayStepPlayers.push(playerVal);
                ps.tryPlayScores.push({});
                ps.tryPlayCurrentPlayers.push(curPlayer);
                ps.tryPlayGameOvers.push(curOver);
                ps.tryPlayWinners.push(curWinner);
                ps.tryPlayTotalSteps = ps.tryPlayBoards.length - 1;
                ps.tryPlayStep = ps.tryPlayTotalSteps;
                setTryPlayStep(ps.tryPlayStep);
                return true;
            }

            function enterTryPlay() {
                const wasReplay = ps.replayMode;
                const base = wasReplay ? ps.replayStep : ps.replayTotalSteps;
                ps.tryPlayFromLive = !wasReplay;
                ps.tryPlayMode = true;
                ps.tryPlayBaseStep = base;
                if (!wasReplay) ps.replayMode = true;
                ps.tryPlayBoards = [ps.replayBoards[base].map((r) => r.slice())];
                ps.tryPlayMarkers = [(ps.replayMarkers[base] || []).map((m) => ({ ...m }))];
                ps.tryPlayStepPlayers = [ps.replayStepPlayers[base]];
                ps.tryPlayScores = [{ ...ps.replayScores[base] }];
                ps.tryPlayCurrentPlayers = [ps.replayCurrentPlayers[base]];
                ps.tryPlayGameOvers = [false];
                ps.tryPlayWinners = [null];
                ps.tryPlayBranchMoves = [];
                ps.tryPlayStep = 0;
                ps.tryPlayTotalSteps = 0;
                setTryPlayStep(0);
                const slider = document.getElementById('replaySlider');
                slider.min = 0;
                slider.max = 0;
                slider.value = 0;
                updateActionButtons();
            }

            function exitTryPlay() {
                const base = ps.tryPlayBaseStep;
                ps.tryPlayMode = false;
                ps.tryPlayFromLive = false;
                ps.tryPlayBoards = [];
                ps.tryPlayMarkers = [];
                ps.tryPlayStepPlayers = [];
                ps.tryPlayScores = [];
                ps.tryPlayCurrentPlayers = [];
                ps.tryPlayGameOvers = [];
                ps.tryPlayWinners = [];
                ps.tryPlayBranchMoves = [];
                ps.tryPlayStep = 0;
                ps.tryPlayTotalSteps = 0;
                document.getElementById('replaySlider').max = ps.replayTotalSteps;
                setReplayStep(base);
            }

            function isMyTurn() {
                if (!ps.mySlot || ps.gameOver || !ps.matchStarted) return false;
                return ps.localPlay || ps.mySlot === slotForStone(ps.currentPlayer);
            }

            function updateRecordButtons() {
                const canImport = !ps.slots.player1 && !ps.slots.player2 && !ps.moveLog.length;
                document.getElementById('importBtn').style.display = canImport ? '' : 'none';
                document.getElementById('exportBtn').style.display = '';
            }

            // 实战、试下和棋谱分支使用同一套选子、走子、选吃子操作。
            function selectMove(row, col) {
                let move = null;
                if (pendingCapture) {
                    if (!pendingCapture.needsChoice) return null;
                    const capture = pendingCapture.choices.find(([r, c]) => row === r && col === c);
                    if (capture) {
                        // 只更新试走副本，直到正式局面到达，避免重绘移动前的棋盘。
                        pendingCapture.board[row][col] = 0;
                        pendingCapture.needsChoice = false;
                        move = { ...pendingCapture.move, capture };
                    } else clearSelection();
                } else if (isLegalTarget(row, col)) {
                    const fromRow = ps.selectedRow, fromCol = ps.selectedCol;
                    const result = simulate(ps.board, fromRow, fromCol, row, col);
                    clearSelection();
                    if (result) {
                        move = { type: 'move', fromRow, fromCol, toRow: row, toCol: col };
                        if (result.needsChoice) {
                            pendingCapture = { ...result, move };
                            move = null;
                        } else move.capture = result.capture;
                    }
                } else if ((row !== ps.selectedRow || col !== ps.selectedCol)
                    && ps.board[row]?.[col] === ps.currentPlayer) {
                    ps.selectedRow = row;
                    ps.selectedCol = col;
                    refreshLegalTargets();
                } else clearSelection();
                updateScoreBoard();
                drawBoard();
                return move;
            }

            let variationKey = null;
            const recordVariationEditor = {
                update(key) {
                    if (key !== variationKey) {
                        variationKey = key;
                        // 分支提交期间公共编辑器会暂时置空 key。
                        if (key === null && pendingCapture && !pendingCapture.needsChoice) return null;
                        clearSelection();
                        updateScoreBoard();
                        drawBoard();
                    }
                    return key ? {} : null;
                },
                select(point) { return selectMove(point.row, point.col); }
            };

            const SLOT_UI = {
                player2: { name: '黑方', emoji: '⚫', continueText: '继续执黑', choiceText: '执黑', youText: '您执黑', absentText: '黑方已退出', statusText: '黑方' },
                player1: { name: '白方', emoji: '⚪', continueText: '继续执白', choiceText: '执白', youText: '您执白', absentText: '白方已退出', statusText: '白方' }
            };

            const _seatOverlay = QiBoardRoomClient.createWeiqiMessageBindings({
                pieceBoardMarks: { drawBoard },
                pageState: ps,
                boardSeatOverlay: true,
                seatOverlayCornerRadius: 0,
                getSeatOverlayVertices: () => overlayVertices,
                seatOverlayOnly: true,
                getGameOver: () => ps.gameOver,
                getReplayMode: () => ps.replayMode,
                getBoard: () => ps.board,
                enterReplayMode: (data) => { syncState(data.recordState); ps.replayMode = true; },
                setReplayStep: (step) => { setReplayStep(step); ps.replayMode = true; },
                exitTryPlay,
                recordPointFromClient: pickAtClient,
                recordPointToCanvas(row, col) {
                    const point = boardCenterOfCell(row, col);
                    return point && { ...point, cell: ps.CELL_SIZE, size: 600 };
                },
                recordMovePoint(move) {
                    // 选中起点后让出棋盘，允许同一落点选择不同的吃子。
                    if (ps.selectedRow >= 0 || pendingCapture) return null;
                    if (typeof move !== 'string') return window.QiRecordTree.movePoint(move);
                    const match = move.match(/x(\d+),(\d+)/);
                    return match ? { row: +match[1], col: +match[2] } : window.QiRecordTree.movePoint(move);
                },
                recordVariationEditor,
                slotUi: SLOT_UI,
                standardWeiqiMatchTime,
                getWs: () => ps.ws,
                getBoardSize: () => ps.BOARD_SIZE,
                // 本棋种默认限时固定：10 分 + 20 秒×3 次
                timeControlDefaults: { mainMinutes: 10, byoyomiSeconds: 20, maxTimeouts: 3 },
                getSlots: () => ps.slots,
                setSlots: (s) => { ps.slots = s; },
                getMySlot: () => ps.mySlot,
                setMySlot: (s) => { ps.mySlot = s; },
                updateTurn,
                updateReplayUI: () => { if (typeof updateReplayUI === 'function') updateReplayUI(); },

                setTryPlayStep,
                colorStatus});


            function updateRadioStyles() {
                _seatOverlay.updateRadioStyles();
            }

            function syncState(state) {
                if (ps.tryPlayMode) exitTryPlay();
                if (state.localPlay !== undefined) ps.localPlay = !!state.localPlay;
                if (state.board) ps.board = state.board.map((row) => row.slice());
                if (Array.isArray(state.openingBoard)) ps.openingBoard = state.openingBoard.map((row) => row.slice());
                ps.numberOfHands = state.numberOfHands || 1;
                ps.gameStarted = ps.numberOfHands > 1;
                ps.currentPlayer = state.currentPlayer === 2 ? BLACK_VAL : WHITE_VAL;
                clearSelection();
                ps.lastMoveMarkers = (state.lastMoveMarkers || []).map((m) => ({ ...m }));
                ps.moveLog = (state.moveCoords || []).map((m) => ({ ...m }));
                ps.gameOver = !!state.gameOver;
                ps.winner = state.winner || null;
                if (state.recordResultText !== undefined) ps.recordResultText = state.recordResultText || null;
                else if (state.gameOver === false) ps.recordResultText = null;
                ps.matchStarted = !!state.matchStarted;
                ps.matchTime = state.matchTime || null;
                ps.matchStartedOnce = !!(ps.matchStarted || ps.moveLog.length || ps.matchTime?.settings);
                if (state.slots) ps.slots = { player1: !!state.slots.player1, player2: !!state.slots.player2 };
                if (_seatOverlay.matchTimeCtl && state.matchTime !== undefined)
                    _seatOverlay.matchTimeCtl.applyMatchTimeFromState(state);
                updateTurn();
                updateScoreBoard();
                updateReplayUI();
                updateRecordButtons();
                updateRadioStyles();
                editApi.updateEditModeUI();
                drawBoard();
            }

            function handleMessage(msg) {
                _seatOverlay.handleSeatOverlayMessage(msg);
                switch (msg.type) {
                    case 'joined':
                        sessionStorage.removeItem(`roomPassword_${roomId}`);
                        if (msg.role === 'player') {
                            ps.mySlot = msg.slot;
                        } else {
                            ps.mySlot = null;
                        }
                        if (msg.state) syncState(msg.state);
                        _seatOverlay.refreshColorStatus();
                        updateRadioStyles();
                        break;
                    case 'colorAssigned':
                        ps.mySlot = msg.color;
                        if (msg.localPlay !== undefined) ps.localPlay = !!msg.localPlay;
                        drawBoard();
                        if (msg.color === 'player1') ps.slots.player1 = true;
                        if (msg.color === 'player2') ps.slots.player2 = true;
                        _seatOverlay.refreshColorStatus();
                        updateRadioStyles();
                        updateTurn();
                        break;
                    case 'slotOccupied':
                        if (msg.slot === 'player1') ps.slots.player1 = true;
                        if (msg.slot === 'player2') ps.slots.player2 = true;
                        updateRadioStyles();
                        updateRecordButtons();
                        updateTurn();
                        break;
                    case 'slotReleased':
                        if (msg.slot === 'player1') ps.slots.player1 = false;
                        if (msg.slot === 'player2') ps.slots.player2 = false;
                        if (ps.mySlot === msg.slot) {
                            ps.mySlot = null;
                            colorStatus.textContent = '观战';
                            clearSelection();
                            drawBoard();
                        }
                        updateRadioStyles();
                        updateRecordButtons();
                        updateTurn();
                        break;
                    case 'playerLeft':
                        if (msg.slot === 'player1') ps.slots.player1 = false;
                        if (msg.slot === 'player2') ps.slots.player2 = false;
                        if (ps.mySlot === msg.slot) {
                            ps.mySlot = null;
                            colorStatus.textContent = '观战';
                            clearSelection();
                            drawBoard();
                        }
                        if (msg.matchStarted || ps.matchStarted)
                            ps.seatOverlayLocalHide = false;
                        updateRadioStyles();
                        updateRecordButtons();
                        updateTurn();
                        break;
                    case 'colorsFinalized':
                        if (msg.slots) ps.slots = { player1: !!msg.slots.player1, player2: !!msg.slots.player2 };
                        updateRadioStyles();
                        updateTurn();
                        break;
                    case 'gameState':
                        syncState(msg);
                        break;
                    case 'timeControlNegotiation':
                    case 'timeControlWaitPeer':
                    case 'timeControlAgreed':
                    case 'timeControlReset':
                    case 'clockUpdate':
                        if (_seatOverlay.matchTimeCtl) _seatOverlay.matchTimeCtl.handleMessage(msg);
                        if (msg.type === 'timeControlAgreed') {
                            if (msg.slots) ps.slots = { player1: !!msg.slots.player1, player2: !!msg.slots.player2 };
                            updateRadioStyles();
                        }
                        break;
                    case 'broadcast':
                        if (msg.action === 'move' || msg.action === 'undoAccept' || msg.action === 'resign' || msg.action === 'drawAgreed' || msg.action === 'timeLoss' || msg.action === 'matchStartOver') {
                            const wasOver = ps.gameOver;
                            syncState(msg);
                            if (!wasOver && msg.gameOver) {
                                if (msg.recordResultText) qiAlert(msg.recordResultText);
                                else if (msg.winner === 'player2') qiAlert('黑胜');
                                else if (msg.winner === 'player1') qiAlert('白胜');
                                else qiAlert('和棋');
                            }
                        }
                        break;
                    case 'newGameStarted':
                        ps.mySlot = null;
                        colorStatus.textContent = '观战';
                        ps.slots = { player1: false, player2: false };
                        ps.matchStarted = false;
                        ps.matchTime = null;
                        ps.matchStartedOnce = false;
                        if (_seatOverlay.matchTimeCtl) _seatOverlay.matchTimeCtl.stop();
                        syncState(msg);
                        break;
                    case 'importSuccess':
                    case 'roomReset':
                        syncState(msg);
                        break;
                    case 'gameRecord':
                        if (msg.data) QiSquareWeiqiCanvas.downloadWeiqiJsonRecord(msg.data, '西瓜棋');
                        break;
                    case 'newGameRequest':
                        qiConfirm('对方请求开始新的一局，是否同意？').then(ok => { ps.ws.send(JSON.stringify({ type: 'newGameResponse', accept: !!ok })); });
                        break;
                    case 'undoRequest':
                        qiConfirm('对方请求悔棋，是否同意？').then(ok => { ps.ws.send(JSON.stringify({ type: 'undoResponse', accept: !!ok })); });
                        break;
                    case 'drawRequest':
                        qiConfirm('对方申请和棋，是否同意？').then(ok => { ps.ws.send(JSON.stringify({ type: 'drawResponse', accept: !!ok })); });
                        break;
                    case 'recordVariationIgnored':
                    case 'error':
                        if (pendingCapture && !pendingCapture.needsChoice) {
                            clearSelection();
                            updateScoreBoard();
                            drawBoard();
                        }
                        if (msg.type === 'error' && msg.message) qiAlert(msg.message);
                        break;
                    default:
                        break;
                }
            }

        function connectWebSocket() {
                if (ps.reconnectTimer) {
                    clearTimeout(ps.reconnectTimer);
                    ps.reconnectTimer = null;
                }
                ps.ws = QiSquareWeiqiCanvas.connectWeiqiRoomWebSocket({
                    gameType,
                    roomId,
                    roomPassword,
                    onMessage: handleMessage,
                    colorStatus,
                    connectWebSocket,
                    clearReconnectTimer: () => {
                        if (ps.reconnectTimer) {
                            clearTimeout(ps.reconnectTimer);
                            ps.reconnectTimer = null;
                        }
                    },
                    getReconnectTimer: () => ps.reconnectTimer,
                    setReconnectTimer: (t) => { ps.reconnectTimer = t; }
                });
            }

            canvas.addEventListener('click', e => {
                if (ps.editModeEnabled || !boardInteractive() || (!ps.tryPlayMode && ps.ws?.readyState !== 1)) return;
                const point = pickAtClient(e.clientX, e.clientY);
                if (!point) return;
                const move = selectMove(point.row, point.col);
                if (!move) return;
                if (ps.tryPlayMode) tryPlayTryMove(move);
                else {
                    const { fromRow, fromCol, toRow, toCol, capture } = move;
                    const result = pendingCapture || simulate(ps.board, fromRow, fromCol, toRow, toCol, capture);
                    pendingCapture = null;
                    QiBoardRoomClient.sendPreviewMove(ps, drawBoard, move, result && {
                        board: result.board, lastMoveMarkers: [
                            { row: fromRow, col: fromCol, color: ps.currentPlayer },
                            { row: toRow, col: toCol, color: ps.currentPlayer }
                        ]
                    });
                }
            });

            if (isMouseDevice) {
                canvas.addEventListener('mousemove', e => {
                    const hit = pickAtClient(e.clientX, e.clientY);
                    const row = hit?.row ?? -1, col = hit?.col ?? -1;
                    if (row === ps.hoverRow && col === ps.hoverCol) return;
                    ps.hoverRow = row;
                    ps.hoverCol = col;
                    drawBoard();
                });
                canvas.addEventListener('mouseleave', () => {
                    ps.hoverRow = -1;
                    ps.hoverCol = -1;

                    drawBoard();
                });
            }

            // 西瓜棋棋子会移动，不显示序号：隐藏该勾选
            if (showNumbersCheck && showNumbersCheck.parentElement) {
                showNumbersCheck.parentElement.style.display = 'none';
            }

            // 新局/悔棋/认输/和棋：走公共按钮绑定（带确认对话框，与房间页公共 bindings 同一套口径）
            QiBoardRoomClient.bindPanelButtons({
                getWs: () => ps.ws,
                getMySlot: () => ps.mySlot,
                getSlots: () => ps.slots,
                getComputerSlot: () => ps.computerSlot
            });
            document.getElementById('exportBtn').onclick = () => {
                if (ps.ws && ps.ws.readyState === 1) ps.ws.send(JSON.stringify({ type: 'exportRecord' }));
            };
            document.getElementById('importBtn').onclick = () => document.getElementById('importFileInput').click();
            document.getElementById('importFileInput').onchange = (e) => {
                const f = e.target.files && e.target.files[0];
                if (!f) return;
                const reader = new FileReader();
                reader.onload = () => {
                    try {
                        const data = JSON.parse(reader.result);
                        if (ps.ws && ps.ws.readyState === 1) ps.ws.send(JSON.stringify({ type: 'importRecord', data }));
                    } catch (err) {
                        qiAlert('文件解析失败');
                    }
                    e.target.value = '';
                };
                reader.readAsText(f);
            };
            document.getElementById('helpBtn').onclick = () => { document.getElementById('rulesModal').style.display = 'flex'; };
            document.getElementById('closeRulesBtn').onclick = () => { document.getElementById('rulesModal').style.display = 'none'; };
            document.getElementById('backToLobbyBtn').onclick = () => { window.location.href = '/qi'; };

            document.getElementById('replayBackBtn').onclick = () => {
                if (ps.tryPlayMode) setTryPlayStep(ps.tryPlayStep - 1);
                else setReplayStep(ps.replayStep - 1);
            };
            document.getElementById('replayForwardBtn').onclick = () => {
                if (ps.tryPlayMode) setTryPlayStep(ps.tryPlayStep + 1);
                else setReplayStep(ps.replayStep + 1);
            };
            document.getElementById('replaySlider').addEventListener('input', (e) => {
                const step = Number(e.target.value) || 0;
                if (ps.tryPlayMode) setTryPlayStep(step);
                else setReplayStep(step);
            });
            {
                const tpBtn = document.getElementById('tryPlayBtn');
                if (tpBtn) {
                    tpBtn.onclick = () => {
                        if (ps.tryPlayMode) exitTryPlay();
                        else enterTryPlay();
                    };
                }
            }

            updateTurn();
            updateScoreBoard();
            updateReplayUI();
            drawBoard();

            const editApi = QiWeiqiSquarePageRuntime.installBoardEditUI({
                ps, canvas, mode: 'grid2d', pickAtClient,
                drawBoard() { updateScoreBoard(); drawBoard(); },
                getBoard() { return ps.board; },
                setBoard(board) { ps.board = board; },
                emptyBoard: createBoard
            });

            window.addEventListener('qiStoneAppearanceChanged', drawBoard);
            connectWebSocket();
        })();
    }
};
