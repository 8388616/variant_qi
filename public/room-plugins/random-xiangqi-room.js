window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins['random-xiangqi'] = {
    shell: {
        title: '随机象棋', rulesHtml: '', defaultKomiText: '红先', recordDownloadPrefix: '随机象棋',
        standardWeiqiMatchTime: true, boardSizeMin: 9, boardSizeMax: 15, defaultBoardSize: 9,
        scripts: ['/qi/assets/board/random-xiangqi.js'],
        features: { woodTexture: true, editBoard: true, xiangqi: true, hideBoardSize: true },
        // 编辑器创建时还没有收到开局数据，按棋种编号预留选项，收到棋局后更新名称及可见性。
        editTools: [{ value: 'empty', label: '空', cellValue: '' },
            ...Array.from({ length: 41 }, (_, id) => ['r','b'].flatMap(color =>
                ['', '+'].map(suffix => {
                    const value = color + id + suffix;
                    return { value, cellValue: value, label: '', icon: false };
                }))).flat()]
    },
    mount: function (ctx) {
        const { gameType, roomId, config } = ctx;
        const roomPassword = ctx.roomPassword || null;
        const { standardWeiqiMatchTime } = config;
        const R = window.QiRandomXiangqi;
        let cols = 9, rows = 10, pieceRules = [];
        const emptyBoard = () => Array.from({length:rows}, () => Array(cols).fill(''));
        let initialBoard = emptyBoard();

        const SLOT_UI = {
            player1: { name: '红方', emoji: '🔴', continueText: '继续执红', choiceText: '执红', youText: '您执红', absentText: '红方已退出', statusText: '红方' },
            player2: { name: '黑方', emoji: '⚫', continueText: '继续执黑', choiceText: '执黑', youText: '您执黑', absentText: '黑方已退出', statusText: '黑方' }
        };

        const canvas = document.getElementById('goBoard');
        const ctx2d = canvas.getContext('2d');
        // 房间壳默认 600×600；象棋须用与格口边距一致的像素比，否则左右空隙过大
        const XQ_PAD_X = 0.62;
        const XQ_PAD_TOP = 0.82;
        const XQ_PAD_BOT = 0.9;
        let xqUnitsW = cols-1+2*XQ_PAD_X, xqUnitsH = rows-1+XQ_PAD_TOP+XQ_PAD_BOT;
        const BOARD_WIDTH = 600;
        let BOARD_HEIGHT = Math.round(BOARD_WIDTH*xqUnitsH/xqUnitsW);
        const turnDisplay = document.getElementById('turnDisplay');
        const colorStatus = document.getElementById('colorStatus');
        const scoreTitle = document.getElementById('scoreTitle');
        const scoreBoard = document.getElementById('scoreBoard');
        const leadInfo = document.getElementById('leadInfo');
        const isMouseDevice = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

        const ps = {
            board: emptyBoard(),
            sideToMove: 'red',
            currentPlayer: 1,
            mySlot: null,
            gameOver: false,
            gameStarted: false,
            winner: null,
            lastFrom: null,
            lastTo: null,
            ws: null,
            isMyTurn: false,
            slots: { player1: false, player2: false },
            reconnectTimer: null,
            replayMode: false,
            tryPlayMode: false,
            matchStarted: false,
            matchTime: null,
            selectedRow: -1,
            selectedCol: -1,
            legalTargets: [],
            pendingLeg: null,
            lastVia: null,
            hoverRow: -1,
            hoverCol: -1,
            inCheck: false,
            halfmoveClock: 0,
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
            tryPlaySide: 'red',
            recordResultText: null,
            waitingScoreConfirm: false,
            iRejected: false,
            showEstimateActive: false,
            checkBannerUntil: 0
        };

        let cellSize = 0, offsetX = 0, offsetY = 0;
        let checkBannerTimer = null;

        function triggerCheckBanner() {
            ps.checkBannerUntil = Date.now() + 2000;
            if (checkBannerTimer) clearTimeout(checkBannerTimer);
            checkBannerTimer = setTimeout(() => {
                checkBannerTimer = null;
                ps.checkBannerUntil = 0;
                drawBoard();
            }, 2000);
            drawBoard();
        }

        function drawCheckBanner() {
            if (!ps.checkBannerUntil || Date.now() >= ps.checkBannerUntil) return;
            const cx = offsetX + ((cols - 1) * cellSize) / 2;
            const cy = offsetY + ((rows - 1) * cellSize) / 2;
            const fontSize = Math.max(48, cellSize * 2.0);
            const fontSpec = `${fontSize}px "LXGW WenKai GB"`;
            ctx2d.save();
            ctx2d.font = fontSpec;
            ctx2d.textAlign = 'center';
            ctx2d.textBaseline = 'middle';
            ctx2d.lineJoin = 'round';
            ctx2d.lineWidth = Math.max(4, fontSize * 0.12);
            ctx2d.strokeStyle = '#ffffff';
            ctx2d.fillStyle = '#c62828';
            ctx2d.strokeText('将军！', cx, cy);
            ctx2d.fillText('将军！', cx, cy);
            ctx2d.restore();
        }


        function slotOfSide(side) { return R.slotFromSide(side); }

        function boardFlipped() {
            return !ps.localPlay && ps.mySlot === 'player2';
        }

        function toDisplayCoord(row, col) {
            // 红方在 row 小的一侧且显示在下：先做视角 180° 旋转，再整体 y 镜像
            let r = row, c = col;
            if (boardFlipped()) { r = rows - 1 - r; c = cols - 1 - c; }
            return { row: rows - 1 - r, col: c };
        }

        function toOriginalCoord(dispRow, dispCol) {
            let r = rows - 1 - dispRow, c = dispCol;
            if (boardFlipped()) { r = rows - 1 - r; c = cols - 1 - c; }
            return { row: r, col: c };
        }

        function calcGeometry() {
            const w = BOARD_WIDTH, h = BOARD_HEIGHT;
            cellSize = Math.min(w / xqUnitsW, h / xqUnitsH);
            // 按设计边距落位（宽高比匹配时左右即为 padX，不再被正方形画布撑开）
            offsetX = (w - (cols - 1) * cellSize) / 2;
            offsetY = (h - (rows - 1) * cellSize) / 2;
        }

        function moveText(move) {
            const { a, b, limit, path } = move;
            const shape = b === 0 ? '横或竖走' + a + '格' : a === b ? '沿对角线走' + a + '格' :
                (a === 2 ? '走日字' : '走' + a + '×' + b + '的拐角') + '（横' + a + '竖' + b + '或横' + b + '竖' + a + '）';
            const text = limit === 1 ? shape + '，只走一步' :
                '每步' + shape + (limit === 2 ? '，可走一至两步' : '，步数不限') +
                '，' + ({ clear: '途中不可有子', one: '途中必须恰有一子',
                    enemy: '途中可越过对方棋子，不可越过己方棋子',
                    ally: '途中可越过己方棋子，不可越过对方棋子', any: '途中可越过任意棋子' })[path];
            return text + '。';
        }

        function renderRules(container, type, upgraded = false) {
            const moves = upgraded ? type.moves.concat(type.promotion.move) : type.moves;
            let text = moves.length === 1 ? moveText(moves[0]) :
                '以下走法任选其一。\n' + moves.map((m, i) => '①②③④'[i] + ' ' + moveText(m)).join('\n');
            if (!upgraded && type.promotion) {
                const zone = ['','底线','最后两行','最后三行'][type.promotion.rows];
                text += '\n\n走到对方' + zone + '时自动升变为升' + type.name +
                    '，升变后增加走法：' + moveText(type.promotion.move);
            }
            container.textContent = text;
            function special(name, description) {
                const line = document.createElement('div');
                const label = document.createElement('strong');
                label.textContent = name;
                line.append(label, '：' + description);
                if (!container.firstElementChild) line.style.marginTop = '.5em';
                container.appendChild(line);
            }
            const { home, friendly } = type.moves[0];
            if (home) special('防守', '只能在己方半盘内移动' + (rows % 2 ? '，可走到中线' : '') + '。');
            if (!type.role && friendly) special('锄奸', '可以吃掉己方除王以外的棋子。');
            if (type.swap) special('易位', '可与走法所及的己方棋子交换位置。被交换的棋子须能进入原点所在区域。');
            if (type.role === 'assassin') special('刺客', '只能吃对方的王，也只有王能吃掉它。');
            if (type.role === 'saint') special('圣母', '不能吃子，也不能被吃。');
            if (type.role === 'greedy') special('贪吃', '若此子能合法吃子，走它时就必须吃子，可任选一处。也可改走其他棋子。');
            if (type.role === 'forward' && !upgraded) special('向前', '按本身走法移动或吃子时，落点必须比起点更靠近对方底线。升变后解除限制。');
            if (type.role === 'guard') special('护驾', '可从任意位置直接移到己方王上、下、左、右相邻的空点。');
            if (type.doubleMove) special('再行', '同一枚棋子可移动两次，每次可另选走法和方向，但不能回到本手起点。');
        }

        function updateGuide() {
            const body = document.getElementById('rulesBody');
            body.replaceChildren();
            function append(tag, text) {
                const el = document.createElement(tag);
                el.textContent = text;
                body.appendChild(el);
                return el;
            }
            append('p', '红先黑后，轮流走一子。本局棋盘为' + cols + '列、' + rows + '行，无河界、九宫。双方同名棋子的走法相同。');
            append('h4', '行棋与胜负');
            append('p', '每次移动任选一种走法，可向任意对称方向走。一次移动内连走多步时，方向和跨度必须相同。途中只计算各步的落点，不计最终落点，也不计一步内跨过的格点。');
            append('p', '除特殊能力另有规定外，落在对方棋子上即吃掉该子。王也按本局走法行动，两王可以照面。不得让己方王处于被攻击状态，被将死或无合法着法的一方负。');
            append('p', '相同局面（含升变状态与行棋方）不得第四次出现。连续100回合（200手）没有吃子或升变，判和。');
            if (pieceRules.some(t => t.promotion)) append('p', '升变保留原走法，棋子以双圈标示。每枚棋子只能升变一次。');
            if (pieceRules.some(t => t.doubleMove)) {
                append('p', '再行的两次移动合为一手，每次均按该子的吃子规则处理。第一次移动后若升变，第二次即可使用新增走法。只在整手结束时检查王的安全和局面重复。');
                append('p', '第一段移动后，若可继续，棋子将半透明显示，候选点随之更新。点选新的目标点可再行，不能返回本手起点。允许停步时，再点该子即可停步。只能停步时，本手自动结束。');
            }
            append('h4', '本局棋子');
            for (const type of pieceRules) {
                const block = append('div','');
                block.style.cssText = 'display:grid;grid-template-columns:2em 1fr;gap:.6em;padding:.7em 0;border-top:1px solid var(--qi-room-line)';
                const label = document.createElement('strong');
                label.style.cssText = 'font-size:1.15em;text-align:center;line-height:1.8;border:1px solid;border-radius:50%;height:1.8em;width:1.8em';
                label.textContent = type.name;
                const desc = document.createElement('div');
                desc.style.whiteSpace = 'pre-line';
                renderRules(desc, type);
                block.append(label, desc);
            }
            body.scrollTop = 0;
        }

        function syncSetup(state) {
            if (!state.pieceRules) return;
            initialBoard = state.initialBoard;
            if (cols === state.boardCols && rows === state.boardRows &&
                JSON.stringify(pieceRules) === JSON.stringify(state.pieceRules)) return;
            pieceRules = state.pieceRules;
            cols = state.boardCols;
            rows = state.boardRows;
            xqUnitsW = cols - 1 + 2*XQ_PAD_X;
            xqUnitsH = rows - 1 + XQ_PAD_TOP + XQ_PAD_BOT;
            BOARD_HEIGHT = Math.round(BOARD_WIDTH * xqUnitsH / xqUnitsW);
            document.body.style.setProperty('--qi-board-ar', String(BOARD_WIDTH / BOARD_HEIGHT));
            canvas.style.setProperty('aspect-ratio', BOARD_WIDTH + '/' + BOARD_HEIGHT, 'important');
            const select = document.getElementById('editToolSelect');
            config.editTools.forEach((tool, i) => {
                if (!i) return;
                const type = pieceRules[R.indexOfPiece(tool.value)];
                const up = R.promoted(tool.value);
                const visible = !!type && (!up || !!type.promotion);
                tool.icon = visible;
                tool.label = visible ? (up ? '升' : '') + type.name : '';
                const option = select.options[i];
                if (option) {
                    option.hidden = !visible;
                    option.text = tool.label;
                }
            });
            select.value = 'empty';
            select.dispatchEvent(new Event('change'));
            const panel = document.querySelector('.qi-edit-tool-panel');
            if (panel) {
                panel.style.maxHeight = 'min(65vh, calc(100dvh - 150px))';
                panel.style.overflowY = 'auto';
            }
            updateGuide();
            document.fonts?.load('500 30px "LXGW WenKai GB"', pieceRules.map(t => t.name).join('')).then(drawBoard).catch(() => {});
        }


        function drawCoordinates() {
            const chinese = ['','一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四','十五'];
            const top = Array.from({length: cols}, (_, i) => boardFlipped() ? chinese[i+1] : String(i+1));
            const bottom = Array.from({length: cols}, (_, i) => boardFlipped() ? String(cols-i) : chinese[cols-i]);
            ctx2d.fillStyle = '#5a3a1e';
            ctx2d.textAlign = 'center';
            ctx2d.textBaseline = 'middle';
            ctx2d.font = `${cellSize * 0.24}px "LXGW WenKai GB"`;
            const topY = offsetY - cellSize * 0.55;
            const botY = offsetY + (rows - 1) * cellSize + cellSize * 0.65;
            for (let c = 0; c < cols; c++) {
                const x = offsetX + c * cellSize;
                ctx2d.fillText(top[c], x, topY);
                ctx2d.fillText(bottom[c], x, botY);
            }
        }

        function positionHistory() {
            const snaps = ps.replayMode ? ps.replaySnapshots : ps.liveSnapshots;
            let positions = snaps;
            if (ps.tryPlayMode) {
                positions = snaps.slice(0, ps.tryPlayBaseStep).concat(ps.tryPlaySnapshots.slice(0, ps.tryPlayStep+1));
            } else if (ps.replayMode) positions = snaps.slice(0, ps.replayStep+1);
            return positions.map(p => R.positionKey(p.board, p.sideToMove));
        }

        function clearSelection() {
            ps.selectedRow = ps.selectedCol = -1;
            ps.pendingLeg = null;
            ps.legalTargets = [];
            hidePieceTip();
        }

        // 同一落点可能既可停步又可再行，也可能仅在继续走时才合法。
        function refreshLegalTargets() {
            const points = new Map();
            for (const move of R.legalTargets(ps.board, ps.sideToMove, pieceRules,
                positionHistory(), ps.selectedRow, ps.selectedCol)) {
                const { row, col } = move.via || move;
                const key = row * cols + col;
                if (!points.has(key)) points.set(key, { row, col, continuations: [] });
                const point = points.get(key);
                if (move.via) point.continuations.push({ row:move.row, col:move.col, move });
                else point.move = move;
            }
            ps.legalTargets = [...points.values()];
        }

        function displayedBoard() {
            return ps.pendingLeg?.board || QiBoardRoomClient.moveView(ps).board;
        }

        function drawBoard() {
            paintBoard(QiBoardRoomClient.moveView(ps));
        }

        function paintBoard(ps) {
            QiSquareWeiqiCanvas.setupHiDpiCanvas(canvas, BOARD_WIDTH, BOARD_HEIGHT);
            calcGeometry();
            ctx2d.clearRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);
            ctx2d.lineWidth = 1.8;
            ctx2d.strokeStyle = '#3a281c';

            for (let i = 0; i < rows; i++) {
                const y = offsetY + i * cellSize;
                ctx2d.beginPath();
                ctx2d.moveTo(offsetX, y);
                ctx2d.lineTo(offsetX + (cols - 1) * cellSize, y);
                ctx2d.stroke();
            }
            for (let dispCol = 0; dispCol < cols; dispCol++) {
                const x = offsetX + dispCol * cellSize;
                ctx2d.beginPath();
                ctx2d.moveTo(x, offsetY);
                ctx2d.lineTo(x, offsetY + (rows-1)*cellSize);
                ctx2d.stroke();
            }
            drawCoordinates();

            const board = ps.pendingLeg?.board || ps.board;
            if (ps.lastFrom && ps.lastTo && !ps.pendingLeg) {
                [ps.lastFrom, ps.lastVia, ps.lastTo].filter(Boolean).forEach((p) => {
                    const d = toDisplayCoord(p.row, p.col);
                    ctx2d.beginPath();
                    ctx2d.arc(offsetX + d.col * cellSize, offsetY + d.row * cellSize, cellSize * 0.45, 0, Math.PI * 2);
                    ctx2d.strokeStyle = 'rgba(255,255,255,0.75)';
                    ctx2d.lineWidth = 2;
                    ctx2d.stroke();
                });
            }

            const drawPieceAt = (piece, r, c) => {
                const d = toDisplayCoord(r, c);
                const x = offsetX + d.col * cellSize;
                const y = offsetY + d.row * cellSize;
                const provisional = ps.pendingLeg?.row === r && ps.pendingLeg.col === c;
                if (provisional) {
                    ctx2d.save();
                    ctx2d.globalAlpha *= .55;
                }
                drawToken(ctx2d, piece, x, y, cellSize);
                if (provisional) ctx2d.restore();
            };
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    const piece = board[r][c];
                    if (piece) drawPieceAt(piece, r, c);
                }
            }
            QiWeiqiSquarePageRuntime.drawEditPiecePreview(ctx2d, ps, drawPieceAt);

            for (const t of ps.legalTargets) {
                if (t.row === ps.pendingLeg?.row && t.col === ps.pendingLeg.col) continue;
                const d = toDisplayCoord(t.row, t.col);
                const x = offsetX + d.col*cellSize, y = offsetY + d.row*cellSize;
                ctx2d.fillStyle = ctx2d.strokeStyle = 'rgba(163,92,39,0.95)';
                if (board[t.row][t.col]) {
                    ctx2d.beginPath();
                    ctx2d.arc(x, y, cellSize*.47, 0, Math.PI*2);
                    ctx2d.lineWidth = 2.5;
                    ctx2d.stroke();
                } else {
                    const half = cellSize*.1;
                    ctx2d.fillRect(x-half, y-half, half*2, half*2);
                }
            }

            if (ps.selectedRow >= 0) {
                const d = toDisplayCoord(ps.pendingLeg?.row ?? ps.selectedRow, ps.pendingLeg?.col ?? ps.selectedCol);
                ctx2d.beginPath();
                ctx2d.arc(offsetX + d.col * cellSize, offsetY + d.row * cellSize, cellSize * 0.46, 0, Math.PI * 2);
                ctx2d.strokeStyle = 'rgba(163,92,39,0.9)';
                ctx2d.lineWidth = 2;
                ctx2d.stroke();
            }

            drawCheckBanner();
        }

        function drawToken(ctx2d, piece, x, y, cellSize) {
            const name = pieceRules[R.indexOfPiece(piece)].name;
            QiSquareWeiqiCanvas.drawXiangqiPiece(ctx2d, x, y, cellSize, name, piece[0] === 'r' ? 'red' : 'black',
                { wenkai: true, promoted: R.promoted(piece) });
        }
        window.RoomPlugins[gameType].shell.drawEditToolIcon = (ctx, tool, x, y, step) => {
            drawToken(ctx, tool.value, x, y, step*1.3);
            return true;
        };

        function updateTurn() {
            if (ps.pendingLeg) {
                scoreTitle.innerText = '再行';
                scoreBoard.innerText = !ps.pendingLeg.canStop ? '须再走一次才能结束本手' :
                    '点选下一目标点，或再点该子停步';
                leadInfo.innerText = '点选非候选空点可取消';
                return;
            }
            if (ps.gameOver && !ps.tryPlayMode && !ps.replayMode) {
                let text = '';
                if (ps.winner === 'draw') text = '和棋';
                else if (ps.winner === 'player1') text = '🔴 红方胜';
                else if (ps.winner === 'player2') text = '⚫ 黑方胜';
                if (ps.recordResultText) text = ps.recordResultText;
                turnDisplay.innerText = '对局结束';
                scoreTitle.innerText = text || '　';   // 结果放这里（与围棋一致）
                scoreBoard.innerText = '　';
                leadInfo.innerText = '　';
                return;
            }
            const matchStarted = !!(ps.matchStarted || (ps.matchTime && ps.matchTime.settings));
            if (!matchStarted && !ps.tryPlayMode && !ps.replayMode) {
                turnDisplay.innerText = QiWeiqiSquarePageRuntime.waitingSeatTurnText(ps.slots, ps.mySlot);
                scoreTitle.innerText = '　';
                scoreBoard.innerText = '　';
                leadInfo.innerText = '　';
                return;
            }
            const side = ps.tryPlayMode ? ps.tryPlaySide : ps.sideToMove;
            if (!ps.tryPlayMode && !ps.replayMode) {
                // turnDisplay 显示「刚下完这手棋」的一方与回合数（不再写 scoreBoard）
                const moverLabel = side === 'red' ? '黑方' : '红方';
                turnDisplay.innerText = QiWeiqiSquarePageRuntime.roundTurnText(ps.moveHistory.length, moverLabel);
            } else {
                const label = side === 'red' ? '🔴 红方行棋' : '⚫ 黑方行棋';
                turnDisplay.innerText = (ps.tryPlayMode ? '试下 · ' : '') + label;
            }
            scoreTitle.innerText = '　';
            scoreBoard.innerText = '　';
            leadInfo.innerText = ps.halfmoveClock > 100 ? `无吃子或升变 ${ps.halfmoveClock}/200` : '　';
        }

        function syncState(state) {
            if (!state) return;
            if (['roomReset','newGameStarted','importSuccess','editBoardAccepted'].includes(state.type)) {
                ps.tryPlayMode = ps.replayMode = false;
                ps.liveFollowLatest = true;
                ps.checkBannerUntil = 0;
            }
            clearSelection();
            if (state.board) ps.board = R.copyBoard(state.board);
            syncSetup(state);
            if (state.sideToMove) {
                ps.sideToMove = state.sideToMove;
                ps.currentPlayer = state.sideToMove === 'red' ? 1 : 2;
            } else if (state.currentPlayer) {
                ps.currentPlayer = state.currentPlayer;
                ps.sideToMove = state.currentPlayer === 1 ? 'red' : 'black';
            }
            ps.gameOver = !!state.gameOver;
            ps.winner = state.winner != null ? state.winner : null;
            ps.lastFrom = state.lastFrom || null;
            ps.lastTo = state.lastTo || null;
            ps.lastVia = state.lastVia || null;
            ps.inCheck = !!state.inCheck;
            ps.halfmoveClock = state.halfmoveClock || 0;
            if (state.slots) ps.slots = state.slots;
            if (state.matchStarted != null) ps.matchStarted = !!state.matchStarted;
            if (state.matchTime !== undefined) ps.matchTime = state.matchTime;
            if (state.moveHistory) ps.moveHistory = state.moveHistory.slice();
            else if (state.moveCoords) {
                ps.moveHistory = state.moveCoords.filter((m) => m.type === 'move').map((m) => ({
                    player: m.player, fromRow: m.fromRow, fromCol: m.fromCol,
                    toRow: m.toRow, toCol: m.toCol, via: m.via, piece: m.piece, captured: m.captured
                }));
            }
            ps.recordResultText = state.recordResultText || null;
            if (state.showCheck) triggerCheckBanner();
            ps.liveSnapshots = buildSnapshots(ps.moveHistory);
            if (!ps.replayMode && !ps.tryPlayMode && ps.liveFollowLatest) {
                ps.liveViewStep = Math.max(0, ps.liveSnapshots.length - 1);
            }
            if (ps.tryPlayMode) applySnapshot(ps.tryPlaySnapshots[ps.tryPlayStep]);
            else if (ps.replayMode && ps.replaySnapshots[ps.replayStep]) applySnapshot(ps.replaySnapshots[ps.replayStep]);
            else if (!ps.liveFollowLatest && ps.liveSnapshots.length) {
                ps.liveViewStep = Math.min(ps.liveViewStep, ps.liveSnapshots.length-1);
                applySnapshot(ps.liveSnapshots[ps.liveViewStep]);
            }
            updateIsMyTurn();
            updateTurn();
            drawBoard();
            updateReplayUI();
        }

        function updateIsMyTurn() {
            const matchStarted = !!(ps.matchStarted || (ps.matchTime && ps.matchTime.settings));
            if (ps.gameOver || ps.replayMode || ps.tryPlayMode || !ps.liveFollowLatest || !matchStarted || !ps.mySlot) {
                ps.isMyTurn = false;
            } else {
                ps.isMyTurn = ps.localPlay || ps.mySlot === slotOfSide(ps.sideToMove);
            }
            updateMatchControlButtons();
        }

        function updateMatchControlButtons() {
            const isPlayer = !!ps.mySlot;
            const matchStarted = !!(ps.matchStarted || (ps.matchTime && ps.matchTime.settings));
            const showMatch = isPlayer && matchStarted && !ps.gameOver && !ps.replayMode;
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

        function snapshotFromBoard(board, side, lastFrom, lastTo, extra) {
            return {
                board: R.copyBoard(board),
                sideToMove: side,
                lastFrom: lastFrom ? { ...lastFrom } : null,
                lastTo: lastTo ? { ...lastTo } : null,
                ...(extra || {})
            };
        }

        function buildSnapshots(moves) {
            let board = initialBoard, side = 'red';
            const snaps = [snapshotFromBoard(board, side, null, null)];
            for (const m of moves) {
                board = R.applyMoveOnBoard(board, m.fromRow, m.fromCol, m.toRow, m.toCol, pieceRules, m.via);
                side = R.oppositeSide(side);
                snaps.push({ board, sideToMove: side, lastFrom: { row: m.fromRow, col: m.fromCol },
                    lastTo: { row: m.toRow, col: m.toCol }, lastVia:m.via });
            }
            return snaps;
        }

        function applySnapshot(s) {
            hidePieceTip();
            ps.board = R.copyBoard(s.board);
            ps.sideToMove = s.sideToMove;
            ps.currentPlayer = s.sideToMove === 'red' ? 1 : 2;
            ps.lastFrom = s.lastFrom;
            ps.lastTo = s.lastTo;
            ps.lastVia = s.lastVia || null;
            ps.inCheck = R.isInCheck(ps.board, ps.sideToMove, pieceRules);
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
            if (!ps.replayMode && !ps.tryPlayMode) {
                applySnapshot(ps.liveSnapshots[step]);
                updateIsMyTurn();
            }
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
            a.download = `随机象棋_${Date.now()}.json`;
            a.click();
            URL.revokeObjectURL(a.href);
        }

        function enterReplayMode(data) {
            const snaps = buildSnapshots(data.moves);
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
            document.getElementById('tryPlayBtn').textContent = '试下';
            if (ps.liveSnapshots.length) setLiveViewStep(ps.liveSnapshots.length - 1);
            else {
                ps.board = R.copyBoard(initialBoard);
                ps.sideToMove = 'red';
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
                ps.liveSnapshots = buildSnapshots(ps.moveHistory);
                ps.tryPlayBaseStep = ps.liveViewStep;
                const base = ps.liveSnapshots[ps.liveViewStep] || snapshotFromBoard(ps.board, ps.sideToMove, ps.lastFrom, ps.lastTo);
                ps.tryPlaySnapshots = [snapshotFromBoard(base.board, base.sideToMove, base.lastFrom, base.lastTo, { lastVia:base.lastVia })];
            } else {
                ps.tryPlayBaseStep = ps.replayStep;
                const base = ps.replaySnapshots[ps.replayStep];
                ps.tryPlaySnapshots = [snapshotFromBoard(base.board, base.sideToMove, base.lastFrom, base.lastTo, { lastVia:base.lastVia })];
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

        function tryPlayMove({ fromRow, fromCol, toRow, toCol, via }, next) {
            const side = R.oppositeSide(ps.tryPlaySide);
            if (ps.tryPlayStep < ps.tryPlayTotalSteps) {
                ps.tryPlaySnapshots.length = ps.tryPlayStep + 1;
            }
            ps.tryPlaySnapshots.push(snapshotFromBoard(next, side, { row: fromRow, col: fromCol }, { row: toRow, col: toCol }, { lastVia:via }));
            ps.tryPlayTotalSteps = ps.tryPlaySnapshots.length - 1;
            ps.tryPlayStep = ps.tryPlayTotalSteps;
            ps.tryPlaySide = side;
            applySnapshot(ps.tryPlaySnapshots[ps.tryPlayStep]);
            updateReplayUI();
        }

        function getRowColFromClient(clientX, clientY) {
            const rect = canvas.getBoundingClientRect();
            const scaleX = BOARD_WIDTH / rect.width;
            const scaleY = BOARD_HEIGHT / rect.height;
            const canvasX = (clientX - rect.left) * scaleX;
            const canvasY = (clientY - rect.top) * scaleY;
            let best = null, bestD = Infinity;
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    const x = offsetX + c * cellSize;
                    const y = offsetY + r * cellSize;
                    const d = Math.hypot(canvasX - x, canvasY - y);
                    if (d < bestD && d < cellSize * 0.48) {
                        bestD = d;
                        best = { row: r, col: c };
                    }
                }
            }
            if (!best) return { row: -1, col: -1 };
            return toOriginalCoord(best.row, best.col);
        }

        function handleBoardClick(clientX, clientY) {
            const viewingPast = !ps.replayMode && !ps.tryPlayMode && ps.liveSnapshots.length && ps.liveViewStep < ps.liveSnapshots.length - 1;
            if (viewingPast || ps.editModeEnabled || !pieceRules.length) return;
            if ((ps.replayMode || ps.gameOver) && !ps.tryPlayMode) return;

            const { row, col } = getRowColFromClient(clientX, clientY);
            if (row < 0) return;

            const interactive = ps.tryPlayMode || ps.isMyTurn;
            if (!interactive) return;

            const hit = selectPoint(row, col);
            if (!hit) return;
            if (ps.tryPlayMode) tryPlayMove(hit.move, hit.next);
            else QiBoardRoomClient.sendPreviewMove(ps, drawBoard, hit.move, {
                board:hit.next, lastVia:hit.move.via || null
            });
        }

        // 实战、试下和分支编辑只在整手完成后提交，途中不改正式局面。
        function selectPoint(row, col) {
            const fr = ps.selectedRow, fc = ps.selectedCol;
            const hit = ps.legalTargets.find(t => t.row === row && t.col === col);
            if (hit?.continuations?.length) {
                hidePieceTip();
                ps.pendingLeg = { row, col, canStop: !!hit.move,
                    board:R.applyMoveOnBoard(ps.board, fr, fc, row, col, pieceRules) };
                // 仅保留途经选中点的合法第二段，原点、刚吃掉的棋子和升变均已结算。
                ps.legalTargets = hit.continuations;
                if (hit.move) ps.legalTargets.push({ row, col, move:hit.move });
            } else if (hit) {
                const { row:toRow, col:toCol, via, next } = hit.move;
                clearSelection();
                updateTurn();
                return { move:{ type:'move', fromRow:fr, fromCol:fc, toRow, toCol, via }, next };
            } else {
                if (ps.pendingLeg && row === ps.pendingLeg.row && col === ps.pendingLeg.col) return;
                const select = !ps.pendingLeg && (row !== fr || col !== fc)
                    && ps.board[row]?.[col]?.[0] === ps.sideToMove[0];
                clearSelection();
                if (select) {
                    ps.selectedRow = row;
                    ps.selectedCol = col;
                    refreshLegalTargets();
                }
            }
            updateTurn();
            drawBoard();
        }

        window.addEventListener('keydown', event => {
            if (event.key === 'Escape' && ps.pendingLeg) {
                clearSelection();
                updateTurn();
                drawBoard();
            }
        });

        const pieceTip = document.createElement('div');
        pieceTip.setAttribute('role', 'tooltip');
        pieceTip.style.cssText = [
            'position:fixed', 'z-index:1000', 'pointer-events:none', 'max-width:min(310px, calc(100vw - 16px))',
            'box-sizing:border-box', 'padding:6px 10px', 'border-radius:8px', 'font-size:15px',
            'line-height:1.45', 'font-family:var(--qi-room-font)', 'color:var(--qi-room-ink)',
            'background:var(--qi-room-paper)', 'border:1px solid var(--qi-room-line)',
            'box-shadow:0 3px 12px rgba(0,0,0,.16)'
        ].join(';');
        const tipTitle = document.createElement('div');
        const tipRules = document.createElement('div');
        tipTitle.style.fontWeight = 'bold';
        tipRules.style.cssText = 'white-space:pre-line;font-size:14px;margin-top:3px';
        pieceTip.append(tipTitle, tipRules);
        let tipTimer;
        function hidePieceTip() {
            clearTimeout(tipTimer);
            tipTimer = null;
            pieceTip.remove();
        }

        function showPieceTip(row, col) {
            hidePieceTip();
            const p = displayedBoard()[row]?.[col];
            if (!p || !canvas.isConnected) return;
            const type = pieceRules[R.indexOfPiece(p)];
            tipTitle.textContent = (p[0] === 'r' ? '红方' : '黑方') + ' · ' + (R.promoted(p) ? '升' : '') + type.name;
            renderRules(tipRules, type, R.promoted(p));
            document.body.appendChild(pieceTip);
            const box = canvas.getBoundingClientRect(), display = toDisplayCoord(row, col);
            const x = box.left + box.width * (offsetX + display.col*cellSize)/BOARD_WIDTH;
            const y = box.top + box.height * (offsetY + display.row*cellSize)/BOARD_HEIGHT;
            const gap = box.height * cellSize/BOARD_HEIGHT/2 + 7;
            const { width, height } = pieceTip.getBoundingClientRect();
            const top = y-gap-height >= 8 ? y-gap-height : y+gap;
            pieceTip.style.left = Math.max(8, Math.min(x-width/2, innerWidth-width-8)) + 'px';
            pieceTip.style.top = Math.max(8, Math.min(top, innerHeight-height-8)) + 'px';
            if (!isMouseDevice) tipTimer = setTimeout(hidePieceTip, 4500);
        }

        window.addEventListener('scroll', hidePieceTip, { passive:true });
        window.addEventListener('resize', hidePieceTip);
        window.addEventListener('blur', hidePieceTip);
        canvas.addEventListener('pointerdown', hidePieceTip);
        canvas.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') hidePieceTip(); });
        canvas.addEventListener('pointermove', e => {
            if (e.pointerType === 'touch' || ps.editModeEnabled) return;
            const { row, col } = getRowColFromClient(e.clientX, e.clientY);
            if (row === ps.hoverRow && col === ps.hoverCol && (tipTimer || pieceTip.isConnected)) return;
            ps.hoverRow = row;
            ps.hoverCol = col;
            hidePieceTip();
            if (displayedBoard()[row]?.[col]) tipTimer = setTimeout(() => showPieceTip(row, col), 180);
        });
        canvas.addEventListener('pointerup', e => {
            if (e.pointerType !== 'touch' || ps.editModeEnabled) return;
            const { row, col } = getRowColFromClient(e.clientX, e.clientY);
            if (displayedBoard()[row]?.[col]) showPieceTip(row, col);
        });

        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
            standardWeiqiMatchTime,
            boardSeatOverlay: true,
            slotUi: SLOT_UI,
            timeControlDefaults: { mainMinutes: 5, byoyomiSeconds: 30, maxTimeouts: 3 },
            roomId,
            gameType,
            pageState: ps,
            recordVariationEditor: {
                key:null,
                update(key) {
                    if (key !== this.key) {
                        this.key = key;
                        clearSelection();
                        updateTurn();
                        drawBoard();
                    }
                    return key == null ? null : { color:'#a35c27' };
                },
                select({row, col}) { return selectPoint(row, col)?.move; }
            },
            recordPointToCanvas: (row, col) => {
                const p = toDisplayCoord(row, col);
                return { x: offsetX + p.col * cellSize, y: (offsetY + p.row * cellSize)*BOARD_WIDTH/BOARD_HEIGHT,
                    cell: cellSize, size: 600 };
            },
            // 试下虚着：快照型棋种要由棋种自己给出「另一方」的取值，才能生成跳过一手的快照
            tryPlayOppositeSide: (side) => R.oppositeSide(side),
            drawBoard,
            exitTryPlay,
            enterTryPlay,
            setTryPlayStep,
            setReplayStep,
            setLiveViewStep,
            getWs: () => ps.ws,
            getBoardSize: () => cols,
            setBoardSize: () => {},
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
                // 开局状态随同步更新，刷新编辑区可用性
                if (state) ps.gameStarted = (state.numberOfHands || 1) > 1 || !!state.matchStarted;
                syncState(state);
                if (editApi) editApi.updateEditModeUI();
            },
            updateBoardGeometry: () => {},
            initBoardArray: () => R.copyBoard(initialBoard),
            exitReplayMode,
            clearEstimate: () => {},
            hideScoreConfirm: () => {},
            showEstimate: () => {},
            clearMobileMovePreview: () => {},
            downloadRecord,
            enterReplayMode,
            updateTurn,
            updateReplayUI,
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

        connectWebSocket();
        if (window.ResizeObserver) new ResizeObserver(drawBoard).observe(canvas);
        window.addEventListener('resize', drawBoard);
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

        // 编辑模式：安装公共编辑 UI（点击放置棋子，关闭编辑时提交服务器）
        let editApi = null;
        if (typeof QiWeiqiSquarePageRuntime !== 'undefined' && QiWeiqiSquarePageRuntime.installBoardEditUI) {
            editApi = QiWeiqiSquarePageRuntime.installBoardEditUI({
                ps,
                canvas,
                mode: 'grid2d',
                editTools: config.editTools,
                pickAtClient(clientX, clientY) {
                    return getRowColFromClient(clientX, clientY);
                },
                drawBoard,
                getBoard: () => ps.board,
                setBoard: (b) => { ps.board = b; },
                emptyBoard: () => emptyBoard()
            });
        }

        // 导入/导出、新局/悔棋/认输/和棋由 createWeiqiMessageBindings 绑定
        updateTurn();
        drawBoard();
        updateMatchControlButtons();
    }
};
