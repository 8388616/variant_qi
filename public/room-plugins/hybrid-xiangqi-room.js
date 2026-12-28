window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins["hybrid-xiangqi"] = {
    shell: {
        "title": "融合象棋",
        "rulesHtml": "吃掉对方的旗/將/帥/王即获胜。<br /><br />"
			+ "可以将驹台的棋子打入到棋盘上的空格，或打入到棋子上以融合；也可以将己方的棋子走到另一枚棋子上融合。<br /><br />"
			+ "每3回合驹台随机增加一枚士、卒或包。吃掉对方的棋子可以将其分解后放入驹台。<br /><br />"
			
			+ "<strong>旗</strong>：基础棋子，不可移动。<br />"
			+ "<strong>士</strong>：基础棋子，斜向移动一格。<br />"
			+ "<strong>卒</strong>：基础棋子，直向移动一格。<br />"
			+ "<strong>包</strong>：基础棋子，不可单独出现在棋盘上，只能融合。<br /><br />"

			+ "<strong>帥</strong>：旗+士，移动方式同士。<br />"
			+ "<strong>將</strong>：旗+卒，移动方式同卒。<br />"
			+ "<strong>象</strong>：士+士，斜向移动两格，路径上不能有其它棋子。<br />"
			+ "<strong>馬</strong>：士+卒，先直向移动一格，再斜着沿远离的方向移动一格，路径上不能有其它棋子。<br />"
			+ "<strong>兵</strong>：卒+卒，直向移动两格，路径上不能有其它棋子。<br />"
			+ "<strong>砲</strong>：包+士，斜向移动任意格，路径上不能有其它棋子；吃子时需隔一子吃。<br />"
			+ "<strong>軳</strong>：包+卒，直向移动任意格，路径上不能有其它棋子；吃子时需隔一子吃。<br /><br />"

			+ "<strong>王</strong>：旗+士+卒，直向或斜向移动一格。<br />"
			+ "<strong>撫</strong>：3士，斜向移动任意格，路径上不能有其它棋子。<br />"
			+ "<strong>衛</strong>：2士+卒，按士或馬的方式移动。<br />"
			+ "<strong>騎</strong>：士+2卒，移动到横纵坐标分别差1和2的格内。<br />"
			+ "<strong>車</strong>：3卒，直向移动任意格，路径上不能有其它棋子。<br />"
			+ "<strong>驍</strong>：士+卒+包，沿馬的方向走任意步，路径上不能有其它棋子，但是吃子时需隔一子吃。<br /><br />"

			+ "<strong>驡</strong>：3士+卒，斜向移动任意格或直向移动一格，路径上不能有其它棋子。<br />"
			+ "<strong>驥</strong>：2士+2卒，沿馬的方向走任意步，路径上不能有其它棋子。<br />"
			+ "<strong>龍</strong>：士+3卒，直向移动任意格或斜向移动一格，路径上不能有其它棋子。<br />"
			+ "<strong>炮</strong>：士+卒+2包，按砲或軳的方式移动。<br /><br />"
			
			+ "<strong>督</strong>：4士+2卒，按騎或撫的方式移动。<br />"
			+ "<strong>相</strong>：3士+3卒，按騎或車的方式移动。<br />"
			+ "<strong>后</strong>：士+5卒，按撫或車的方式移动。<br /><br />",
        "defaultKomiText": "白先",
        "boardSizeMin": 9,
        "boardSizeMax": 9,
        "defaultBoardSize": 9,
        "minLib": 1,
        "recordDownloadPrefix": "融合象棋",
        "standardWeiqiMatchTime": true,
        "features": {
            "xiangqi": true,
            "chess": true,
            "hideBoardSize": true,
            "dyeingBags": true,
            "shogiBags": true
        },
        "editTools": []
    },
    mount: function (ctx) {
        var gameType = ctx.gameType;
        var roomId = ctx.roomId;
        var roomPassword = ctx.roomPassword || null;
        var config = ctx.config || {};
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "融合象棋";

        (function () {
            /* ================= 规则（与 games/hybrid-xiangqi.js 的服务端副本一致） ================= */
            const BOARD_W = 9, BOARD_H = 9;
            const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
            const ALL8 = ORTH.concat(DIAG);
            const KNIGHT_OFFSETS = [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];

            /* move 名一律以 Move 结尾，与 kind 分属两套名字（见 games/hybrid-xiangqi.js 的棋子表注释） */
            const PIECES = {
                S: { name: '士', comp: { S: 1 }, move: 'stepMove', dirs: DIAG, kind: 'scholar' },
                Z: { name: '卒', comp: { Z: 1 }, move: 'stepMove', dirs: ORTH, kind: 'pawn' },
                BA: { name: '包', comp: { BA: 1 }, move: 'noneMove', kind: 'bundle' },
                Q: { name: '旗', comp: { Q: 1 }, move: 'noneMove', royal: true, kind: 'flag' },
                X: { name: '象', comp: { S: 2 }, move: 'leap2Move', dirs: DIAG, kind: 'elephant' },
                M: { name: '馬', comp: { S: 1, Z: 1 }, move: 'knightMove', leg: true, kind: 'horse' },
                XI: { name: '驍', comp: { S: 1, Z: 1, BA: 1 }, move: 'cannonKnightMove', kind: 'xiao' },
                P: { name: '兵', comp: { Z: 2 }, move: 'leap2Move', dirs: ORTH, kind: 'soldier' },
                WE: { name: '衛', comp: { S: 2, Z: 1 }, move: 'stepKnightMove', dirs: DIAG, leg: true, kind: 'guard' },
                DZ: { name: '督', comp: { S: 4, Z: 2 }, move: 'slideKnightMove', dirs: DIAG, kind: 'archbishop' },
                ZJ: { name: '撫', comp: { S: 3 }, move: 'slideMove', dirs: DIAG, kind: 'bishop' },
                JI: { name: '驥', comp: { S: 2, Z: 2 }, move: 'knightRunMove', kind: 'steed' },
                QS: { name: '騎', comp: { S: 1, Z: 2 }, move: 'knightMove', kind: 'knight' },
                C: { name: '車', comp: { Z: 3 }, move: 'slideMove', dirs: ORTH, kind: 'rook' },
                LM: { name: '驡', comp: { S: 3, Z: 1 }, move: 'slideStepMove', dirs: DIAG, stepDirs: ORTH, kind: 'loongma' },
                LW: { name: '龍', comp: { S: 1, Z: 3 }, move: 'slideStepMove', dirs: ORTH, stepDirs: DIAG, kind: 'loong' },
                H: { name: '后', comp: { S: 3, Z: 3 }, move: 'slideMove', dirs: ALL8, kind: 'queen' },
                SX: { name: '相', comp: { S: 1, Z: 5 }, move: 'slideKnightMove', dirs: DIAG, kind: 'chancellor' },
                PX: { name: '砲', comp: { BA: 1, S: 1 }, move: 'cannonMove', dirs: DIAG, kind: 'trebuchet' },
                PZ: { name: '軳', comp: { BA: 1, Z: 1 }, move: 'cannonMove', dirs: ORTH, kind: 'artillery' },
                DP: { name: '炮', comp: { BA: 2, S: 1, Z: 1 }, move: 'cannonMove', dirs: ALL8, kind: 'cannon' },
                J: { name: '將', comp: { Q: 1, Z: 1 }, move: 'stepMove', dirs: ORTH, royal: true, kind: 'general' },
                SH: { name: '帥', comp: { Q: 1, S: 1 }, move: 'stepMove', dirs: DIAG, royal: true, kind: 'marshal' },
                WA: { name: '王', comp: { Q: 1, S: 1, Z: 1 }, move: 'stepMove', dirs: ALL8, royal: true, kind: 'king' }
            };
            const COMP_ORDER = ['Q', 'S', 'Z', 'BA'];
            function compKey(comp) { return COMP_ORDER.map((k) => comp[k] || 0).join(''); }
            const FUSION = Object.create(null);
            for (const t of Object.keys(PIECES)) FUSION[compKey(PIECES[t].comp)] = t;
            function fuseType(comp, material) {
                const c = Object.assign({}, comp);
                c[material] = (c[material] || 0) + 1;
                return FUSION[compKey(c)] || null;
            }
            /** 两枚棋子组成相加 → 棋子类型（走上去合并） */
            function fuseComps(a, b) {
                const c = {};
                for (const k of COMP_ORDER) c[k] = (a[k] || 0) + (b[k] || 0);
                return FUSION[compKey(c)] || null;
            }
            function materialList(comp) {
                const out = [];
                for (const k of ['S', 'Z', 'BA']) for (let i = 0; i < (comp[k] || 0); i++) out.push(k);
                return out;
            }
            /** 初始局面（与服务端一致）：底线偶数格士、正中旗；倒数第二行 1/3/7/9 卒、正中士 */
            function createInitialBoard() {
                const b = emptyBoard();
                const back = [0, BOARD_H - 1];
                const front = [1, BOARD_H - 2];
                const chars = ['w', 'b'];
                for (let i = 0; i < 2; i++) {
                    for (const c of [1, 3, 5, 7]) b[back[i]][c] = chars[i] + 'S';
                    b[back[i]][4] = chars[i] + 'Q';
                    for (const c of [0, 2, 6, 8]) b[front[i]][c] = chars[i] + 'Z';
                    b[front[i]][4] = chars[i] + 'S';
                }
                return b;
            }
            function createInitialHand() { return { S: 0, Z: 0, BA: 0 }; }
            const inBounds = (r, c) => r >= 0 && r < BOARD_H && c >= 0 && c < BOARD_W;
            const sideOfCode = (code) => (code ? (code[0] === 'w' ? 'white' : 'black') : null);
            const typeOf = (code) => (code ? code.slice(1) : null);
            const isRoyal = (code) => { const t = typeOf(code); return !!(t && PIECES[t] && PIECES[t].royal); };
            const sideOfSlot = (slot) => (slot === 'player1' ? 'white' : 'black');
            const slotOfSide = (side) => (side === 'white' ? 'player1' : 'player2');
            const oppositeSide = (side) => (side === 'white' ? 'black' : 'white');
            const copyBoard = (b) => b.map((r) => r.slice());
            const emptyBoard = () => Array.from({ length: BOARD_H }, () => new Array(BOARD_W).fill(''));

            function genPieceMoves(board, row, col) {
                const code = board[row] && board[row][col];
                if (!code) return [];
                const def = PIECES[typeOf(code)];
                if (!def || def.move === 'noneMove') return [];
                const side = sideOfCode(code);
                const out = [];
                const at = (r, c) => (inBounds(r, c) ? board[r][c] : undefined);
                const push = (r, c) => {
                    const v = at(r, c);
                    if (v === undefined) return false;
                    if (!v) { out.push({ row: r, col: c, capture: false }); return true; }
                    if (sideOfCode(v) !== side) { out.push({ row: r, col: c, capture: true }); return false; }
                    const merged = fuseComps(def.comp, PIECES[typeOf(v)].comp);
                    if (merged) out.push({ row: r, col: c, capture: false, merge: merged });
                    return false;
                };
                const slide = (dirs) => {
                    for (const [dr, dc] of dirs) { let r = row + dr, c = col + dc; while (push(r, c)) { r += dr; c += dc; } }
                };
                const step = (dirs) => { for (const [dr, dc] of dirs) push(row + dr, col + dc); };
                const leap2 = (dirs) => {
                    for (const [dr, dc] of dirs) {
                        if (!inBounds(row + dr, col + dc) || board[row + dr][col + dc]) continue;
                        push(row + 2 * dr, col + 2 * dc);
                    }
                };
                const knight = () => {
                    for (const [dr, dc] of KNIGHT_OFFSETS) {
                        if (def.leg) {
                            const lr = row + (Math.abs(dr) === 2 ? dr / 2 : 0);
                            const lc = col + (Math.abs(dc) === 2 ? dc / 2 : 0);
                            if (!inBounds(lr, lc) || board[lr][lc]) continue;
                        }
                        push(row + dr, col + dc);
                    }
                };
                /** 驥：沿馬步方向连走任意步；腿位与中途落点必须为空，最后一步可吃子或走上去合并 */
                const knightRun = () => {
                    for (const [dr, dc] of KNIGHT_OFFSETS) {
                        let r = row, c = col;
                        for (;;) {
                            const legR = r + (Math.abs(dr) === 2 ? dr / 2 : 0);
                            const legC = c + (Math.abs(dc) === 2 ? dc / 2 : 0);
                            if (!inBounds(legR, legC) || board[legR][legC]) break;
                            const nr = r + dr, nc = c + dc;
                            if (!inBounds(nr, nc)) break;
                            const v = board[nr][nc];
                            if (!v) { out.push({ row: nr, col: nc, capture: false }); }
                            else {
                                if (sideOfCode(v) !== side) out.push({ row: nr, col: nc, capture: true });
                                else {
                                    const merged = fuseComps(def.comp, PIECES[typeOf(v)].comp);
                                    if (merged) out.push({ row: nr, col: nc, capture: false, merge: merged });
                                }
                                break;
                            }
                            r = nr; c = nc;
                        }
                    }
                };

				const cannonKnight = () => {
                    for (const [dr, dc] of KNIGHT_OFFSETS) {
                        let r = row, c = col, screens = 0;
                        for (;;) {
                            const legR = r + (Math.abs(dr) === 2 ? dr / 2 : 0);
                            const legC = c + (Math.abs(dc) === 2 ? dc / 2 : 0);
                            if (!inBounds(legR, legC)) break;
                            if (board[legR][legC] && ++screens > 1) break;                 // 腿位上的第二枚：到此为止
                            const nr = r + dr, nc = c + dc;
                            if (!inBounds(nr, nc)) break;
                            const v = board[nr][nc];
                            if (!v) {
                                if (screens === 0) out.push({ row: nr, col: nc, capture: false });      // 移动：路径须全空
                            } else {
                                const enemy = sideOfCode(v) !== side;
                                if (enemy) {
                                    if (screens === 1) out.push({ row: nr, col: nc, capture: true });    // 终点吃子：前段恰隔一子
                                } else if (screens === 0) {
                                    const merged = fuseComps(def.comp, PIECES[typeOf(v)].comp);
                                    if (merged) out.push({ row: nr, col: nc, capture: false, merge: merged });
                                }
                                if (++screens > 1) break;                                   // 终点上的棋子也算路径上的一子（可被跳过）
                            }
                            r = nr; c = nc;
                        }
                    }
                };
                const cannon = (dirs) => {
                    for (const [dr, dc] of dirs) {
                        let r = row + dr, c = col + dc, screen = false;
                        while (inBounds(r, c)) {
                            const v = board[r][c];
                            if (!screen) {
                                if (!v) out.push({ row: r, col: c, capture: false });
                                else {
                                    // 炮架前的第一枚棋子：己方且有配方 → 按正常走法走上去融合（吃子仍须隔炮架）
                                    if (sideOfCode(v) === side) {
                                        const merged = fuseComps(def.comp, PIECES[typeOf(v)].comp);
                                        if (merged) out.push({ row: r, col: c, capture: false, merge: merged });
                                    }
                                    screen = true;
                                }
                            }
                            else if (v) { if (sideOfCode(v) !== side) out.push({ row: r, col: c, capture: true }); break; }
                            r += dr; c += dc;
                        }
                    }
                };
                switch (def.move) {
                    case 'stepMove': step(def.dirs); break;
                    case 'leap2Move': leap2(def.dirs); break;
                    case 'slideMove': slide(def.dirs); break;
                    case 'knightMove': knight(); break;
                    case 'cannonKnightMove': cannonKnight(); break;
                    case 'knightRunMove': knightRun(); break;
                    case 'slideStepMove': slide(def.dirs); step(def.stepDirs); break;
                    case 'slideKnightMove': slide(def.dirs); knight(); break;
                    case 'cannonMove': cannon(def.dirs); break;
                    case 'stepKnightMove': step(def.dirs); knight(); break;
                    default: break;
                }
                return out;
            }
            function findMove(board, fromRow, fromCol, toRow, toCol) {
                if (!inBounds(fromRow, fromCol) || !inBounds(toRow, toCol)) return null;
                for (const m of genPieceMoves(board, fromRow, fromCol)) {
                    if (m.row === toRow && m.col === toCol) return m;
                }
                return null;
            }
            function codeOf(side, t) { return (side === 'white' ? 'w' : 'b') + t; }

            /** 在棋盘副本上执行一步（含走上去合并）——送将预判用 */
            function applyMoveToBoard(board, fromRow, fromCol, toRow, toCol, mv) {
                const next = copyBoard(board);
                const code = next[fromRow] && next[fromRow][fromCol];
                if (!code) return next;
                const side = sideOfCode(code);
                const target = next[toRow][toCol];
                next[fromRow][fromCol] = '';
                if (target && sideOfCode(target) === side && mv && mv.merge) next[toRow][toCol] = codeOf(side, mv.merge);
                else next[toRow][toCol] = code;
                return next;
            }
            function applyDropToBoard(board, side, toRow, toCol, resultType) {
                const next = copyBoard(board);
                next[toRow][toCol] = codeOf(side, resultType);
                return next;
            }
            function findRoyal(board, side) {
                for (let r = 0; r < BOARD_H; r++) {
                    for (let c = 0; c < BOARD_W; c++) {
                        const code = board[r][c];
                        if (code && sideOfCode(code) === side && isRoyal(code)) return { row: r, col: c, code };
                    }
                }
                return null;
            }
            /** 某方皇棋（旗/將/帥/王）是否正被对方攻击 */
            function isRoyalAttacked(board, side) {
                const royal = findRoyal(board, side);
                if (!royal) return true;
                const enemy = oppositeSide(side);
                for (let r = 0; r < BOARD_H; r++) {
                    for (let c = 0; c < BOARD_W; c++) {
                        const code = board[r][c];
                        if (!code || sideOfCode(code) !== enemy) continue;
                        for (const m of genPieceMoves(board, r, c)) {
                            if (m.row === royal.row && m.col === royal.col) return true;
                        }
                    }
                }
                return false;
            }
            /** 合法走法：剔除走后己方皇棋被吃的着法（不能送将） */
            function legalMovesFrom(board, row, col) {
                const code = board[row] && board[row][col];
                if (!code) return [];
                const side = sideOfCode(code);
                return genPieceMoves(board, row, col).filter((m) =>
                    !isRoyalAttacked(applyMoveToBoard(board, row, col, m.row, m.col, m), side));
            }
            /** 打入是否合法：空格可落（包除外）、己方棋子可融合，且不能送将 */
            function isLegalDrop(board, side, material, toRow, toCol) {
                if (!inBounds(toRow, toCol)) return false;
                const target = board[toRow][toCol];
                let resultType;
                if (!target) {
                    if (material === 'BA') return false;
                    resultType = material;
                } else {
                    if (sideOfCode(target) !== side) return false;
                    resultType = fuseType(PIECES[typeOf(target)].comp, material);
                    if (!resultType) return false;
                }
                return !isRoyalAttacked(applyDropToBoard(board, side, toRow, toCol, resultType), side);
            }

            /* ===== 清线棋子。路径只构建一次，棋盘、驹台和说明共用。 ===== */
            const pieceArt = (() => {
                const stroke = (d, width = 6.7) => ({ path: new Path2D(d), width });
                const solid = (d, width = 2) => ({ ...stroke(d, width), fill: true });
                function ring(x, y, radius, width = 6.7) {
                    const path = new Path2D();
                    path.arc(x, y, radius, 0, 2 * Math.PI);
                    return { path, width };
                }
                const dot = (x, y, r) => ({ ...ring(x, y, r, 0), fill: true });
                const wheel = (x, y, r) => [ring(x, y, r, 7), dot(x, y, 3.6)];
                const flip = new DOMMatrix([-1, 0, 0, 1, 100, 0]);
                function mirror(...parts) {
                    return parts.concat(parts.map(part => {
                        const path = new Path2D();
                        path.addPath(part.path, flip);
                        return { ...part, path };
                    }));
                }
                const cross = stroke('M50 8V36M37 20H63', 8);
                const base = solid('M16 108Q19 102 30 102H70Q81 102 84 108Q77 114 50 114T16 108Z', 1.6);
                const symbols = {
                    flag: [ // 旗
                        stroke('M24 105V16', 8),
                        dot(24, 12, 6.7),
                        stroke('M25 24C45 8 62 36 90 20L77 42L90 61C63 79 49 48 25 63Z'),
                        stroke('M34 41C45 35 55 45 66 45', 5)
                    ],
                    scholar: [ // 士
                        stroke('M50 11Q68 21 84 22V50Q84 77 50 99Q16 77 16 50V22Q32 21 50 11Z'),
                        stroke('M28 72L68 29', 8)
                    ],
                    pawn: [ // 卒
                        ring(41, 31, 14),
                        stroke('M17 98V58Q38 48 59 58V98Z'),
                        stroke('M38 64V87', 4.7),
                        stroke('M65 75Q66 32 88 13', 9),
                        stroke('M57 63L77 69M66 75L64 91', 6)
                    ],
                    bundle: [ // 包
                        stroke('M9 77C23 17 77 17 91 77', 6.5),
                        solid('M76 70L97 63L92 85Z'),
                        dot(50, 17, 10),
                        stroke('M24 97V66H76V97Z'),
                        stroke('M25 81H75M50 67V80', 4.2)
                    ],
                    elephant: [ // 象
                        ...mirror(stroke('M29 35Q4 18 7 55Q10 77 31 67'), solid('M35 63Q32 82 19 83Q29 91 42 73Z')),
                        stroke('M38 67Q23 57 26 36Q28 15 50 15Q72 15 74 36Q77 57 60 67L57 84Q55 98 39 94L37 85Q45 88 44 81Z'),
                        ...mirror(stroke('M36 45L40 48', 6)),
                        stroke('M43 27Q50 31 57 27', 4.5)
                    ],
                    soldier: [ // 兵
                        stroke('M14 46Q14 22 37 21Q60 22 60 46Z'),
                        dot(37, 16, 6),
                        stroke('M9 47H65M24 48Q25 67 37 67Q50 67 51 48'),
                        stroke('M13 99L20 78Q37 67 54 78L61 99'),
                        stroke('M78 101V29', 7),
                        solid('M78 6L88 31L78 38L68 31Z')
                    ],
                    marshal: [ // 帥
                        stroke('M50 15V104', 8),
                        solid('M50 4L58 20L50 28L42 20Z'),
                        ...mirror(stroke('M46 31Q30 33 14 19Q24 43 10 68Q26 53 46 54Z')),
                        stroke('M36 75H64M39 87H61', 5),
                        ...mirror(stroke('M23 34L35 42', 4.7))
                    ],
                    general: [ // 將
                        solid('M44 21Q33 4 61 6L74 13Q52 9 53 24Z'),
                        stroke('M22 48Q22 19 50 19Q78 19 78 48Z'),
                        stroke('M16 49H84', 7),
                        stroke('M26 51L18 82L32 79L31 96H69L68 79L82 82L74 51Z'),
                        stroke('M34 62L43 66M57 66L66 62', 5.6),
                        stroke('M50 72V89', 4.7),
                        stroke('M50 26V43', 4.7)
                    ],
                    king: [ // 王
                        cross,
                        stroke('M16 96L8 43L32 62L50 36L68 62L92 43L84 96Z'),
                        stroke('M18 82H82', 5),
                        stroke('M50 55L57 65L50 75L43 65Z', 3)
                    ],
                    trebuchet: [ // 砲
                        dot(15, 15, 8),
                        stroke('M21 39L34 22L87 61L73 79Z'),
                        stroke('M15 42L36 16', 8),
                        stroke('M35 33L23 48', 4.3),
                        stroke('M47 62L25 97M74 76L80 97'),
                        ...wheel(45, 82, 16)
                    ],
                    artillery: [ // 軳
                        stroke('M11 38H74V61H11Q2 50 11 38Z'),
                        stroke('M74 31V68', 8),
                        stroke('M60 40V59', 5),
                        solid('M81 47L94 31L91 46L98 54L83 60Z'),
                        stroke('M29 63L70 75L82 98'),
                        ...wheel(29, 82, 16)
                    ],
                    cannon: [ // 炮
                        stroke('M31 57L12 20L33 9L50 40L67 9L88 20L69 57Z'),
                        stroke('M7 23L37 7M63 7L93 23', 7),
                        ...mirror(stroke('M25 30L37 51', 4)),
                        stroke('M24 62H76L87 77H13Z'),
                        ...wheel(29, 88, 11),
                        ...wheel(71, 88, 11)
                    ],
                    horse: [ // 馬
                        stroke('M23 101Q29 86 42 72Q51 61 48 49L24 61Q15 59 12 49L30 29L39 26L39 10L54 22Q83 28 82 63L78 100Z'),
                        stroke('M42 36L39 38', 6),
                        stroke('M58 33Q78 58 60 89', 6),
                        stroke('M23 40L31 54', 4.7)
                    ],
                    guard: [ // 衛
                        ...mirror(stroke('M48 28Q27 31 32 13Q50 13 50 36', 5.6)),
                        stroke('M34 38Q14 50 13 76Q12 97 50 97Q88 97 87 76Q86 50 66 38Z'),
                        stroke('M29 36H71', 7),
                        stroke('M50 47V86M25 62Q50 72 75 62', 5)
                    ],
                    knight: [ // 騎
                        stroke('M33 98Q48 76 40 59L19 69L10 57L31 36L51 29Q91 34 88 98Z'),
                        stroke('M28 35L35 19L62 19L72 36Z'),
                        solid('M44 17Q58 -4 87 15Q66 11 55 24Z'),
                        stroke('M36 47L41 45', 6),
                        stroke('M54 39L62 64L80 74M57 65L47 82L72 91', 5.4)
                    ],
                    xiao: [ // 驍
                        stroke('M13 96L27 76Q19 58 45 55L57 33L61 13L72 23L91 36L83 47L67 41L63 62L46 78L34 77L42 97', 7),
                        stroke('M64 59L85 58L90 74M57 68L72 75L69 88', 6),
                        solid('M25 66Q2 74 7 39Q9 58 39 55Z'),
                        dot(71, 30, 3.4)
                    ],
                    steed: [ // 驥
                        stroke('M66 6L74 29L96 37L74 45L66 68L58 45L36 37L58 29Z'),
                        stroke('M39 54L8 85M47 66L25 92M53 79L42 96', 7),
                        stroke('M17 22H33M25 14V30', 5)
                    ],
                    bishop: [ // 撫
                        dot(50, 12, 6),
                        stroke('M31 82Q18 65 32 42L50 18L68 42Q82 65 69 82Z'),
                        stroke('M34 39L52 61', 7),
                        stroke('M24 96L31 84H69L76 96')
                    ],
                    rook: [ // 車
                        stroke('M14 14H29V29H42V14H58V29H71V14H86V43L74 51L70 82L80 98H20L30 82L26 51L14 43Z'),
                        stroke('M26 51H74M31 81H69', 5),
                        stroke('M50 61V71', 6)
                    ],
                    loongma: [ // 驡
                        stroke('M25 72Q5 71 8 52Q10 34 27 35Q30 13 52 15Q68 14 75 33Q93 33 93 51Q93 69 70 72Z'),
                        stroke('M26 71Q51 67 47 51C44 38 27 43 32 54M54 39Q66 24 73 45Q76 58 62 58', 5.5),
                        stroke('M12 91Q26 82 47 86T83 83', 7)
                    ],
                    loong: [ // 龍
                        stroke('M65 43L49 25L66 26L70 7L78 19L92 12L85 28L95 37L78 42Q87 71 54 74Q18 70 35 98Q5 89 19 68Q27 55 51 57Q67 58 65 43Z'),
                        stroke('M74 30L77 31', 5),
                        stroke('M60 37Q42 29 28 44M43 76L53 91H65', 5.5),
                        solid('M34 96L51 82L48 99Z')
                    ],
                    archbishop: [ // 督
                        cross,
                        stroke('M50 34Q66 42 71 61L86 78L62 91L50 79L38 91L14 78L29 61Q34 42 50 34Z'),
                        stroke('M37 60L50 70L63 60', 6)
                    ],
                    chancellor: [ // 相
                        stroke('M31 35V26Q50 6 69 26V35Z'),
                        ...mirror(stroke('M29 32L7 24L9 36L31 40', 6)),
                        ring(50, 51, 14),
                        stroke('M14 98Q15 71 37 69L50 81L64 69Q86 71 86 98Z'),
                        stroke('M64 68L45 95', 6)
                    ],
                    queen: [ // 后
                        stroke('M11 47Q28 64 28 30Q46 61 50 19Q54 61 72 30Q72 64 89 47L74 84Q50 77 26 84Z'),
                        dot(50, 12, 6.8),
                        ...mirror(dot(28, 24, 5.4), dot(10, 43, 5.4)),
                        stroke('M50 54L56 63L50 72L44 63Z', 4.5),
                        stroke('M27 94Q50 88 73 94', 5)
                    ]
                };
                for (const parts of Object.values(symbols)) parts.push(base);
                return symbols;
            })();

            /* ================= 画布与几何 ================= */
            const LOGICAL = 560;         // 逻辑画布边长（正方形，与国际象棋一致）
            const PAD_UNITS = 0.55;      // 四周边距（单位：格）——上下左右相等
            const units = BOARD_W + 2 * PAD_UNITS;
            let cellSize = 0, offsetX = 0, offsetY = 0;

            const canvas = document.getElementById('goBoard');
            const ctx2d = canvas.getContext('2d');
            function applyHiDpiCanvas(redraw) {
                if (typeof QiWeiqiSquarePageRuntime === 'undefined' || !QiWeiqiSquarePageRuntime.setupHiDpiCanvas) return;
                QiWeiqiSquarePageRuntime.setupHiDpiCanvas(canvas, LOGICAL);
                if (redraw) drawBoard();
            }
            applyHiDpiCanvas(false);
            if (window.requestAnimationFrame) window.requestAnimationFrame(() => applyHiDpiCanvas(true));
            window.addEventListener('resize', () => applyHiDpiCanvas(true));

            const turnDisplay = document.getElementById('turnDisplay');
            const colorStatus = document.getElementById('colorStatus');
            const scoreTitle = document.getElementById('scoreTitle');
            const scoreBoard = document.getElementById('scoreBoard');
            const leadInfo = document.getElementById('leadInfo');
            const isMouseDevice = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

            const SLOT_UI = {
                player2: { name: '黑方', emoji: '⚫', continueText: '继续执黑', choiceText: '执黑', youText: '您执黑', absentText: '黑方已退出', statusText: '黑方' },
                player1: { name: '白方', emoji: '⚪', continueText: '继续执白', choiceText: '执白', youText: '您执白', absentText: '白方已退出', statusText: '白方' }
            };

            const ps = {
                board: emptyBoard(),
                sideToMove: 'white',
                currentPlayer: 1,
                mySlot: null,
                gameOver: false,
                gameStarted: false,
                winner: null,
                hand: createInitialHand(),
                turnCount: { white: 0, black: 0 },
                lastFrom: null,
                lastTo: null,
                ws: null,
                isMyTurn: false,
                slots: { player2: false, player1: false },
                reconnectTimer: null,
                replayMode: false,
                tryPlayMode: false,
                matchStarted: false,
                matchTime: null,
                selKind: '',        // 'board' | 'hand'
                selRow: -1,
                selCol: -1,
                selMaterial: '',
                legalTargets: [],
                dropTargets: [],
                selSide: '',
                inCheck: false,
                checkBannerUntil: 0,
                hoverRow: -1,
                hoverCol: -1,
                hoverHandIdx: -1,
                moveHistory: [],
                liveViewStep: 0,
                liveFollowLatest: true,
                replayStep: 0,
                replayTotalSteps: 0,
                replaySnapshots: [],
                tryPlayBaseStep: 0,
                tryPlayStep: 0,
                tryPlayTotalSteps: 0,
                tryPlaySnapshots: [],
                tryPlaySide: 'white',
                recordResultText: null,
                waitingScoreConfirm: false,
                iRejected: false,
                showEstimateActive: false
            };
            // 我的驹台（观战者看白方）
            function myHandSide() { return ps.mySlot ? sideOfSlot(ps.mySlot) : 'white'; }
            function handOf(side) { return ps.hand[side] || { S: 0, Z: 0, BA: 0 }; }
            const MATERIALS = ['Z', 'S', 'BA'];   // 驹台显示顺序：卒 士 包
            /** 己方颜色：白方用白、黑方用深色 */
            function sideInk(side) { return side === 'black' ? '#241a10' : '#ffffff'; }
            function withAlpha(hex, a) {
                const n = parseInt(hex.slice(1), 16);
                return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
            }
            const MARK_LW = () => Math.max(2, cellSize * 0.06);   // 与「最后一步」框同粗细
            const MARK_DOT = () => Math.max(3, cellSize * 0.24);  // 候选格小方块边长

            /* ================= 视角翻转 ================= */
            function boardFlipped() { return !ps.localPlay && ps.mySlot === 'player2'; }
            function toDisplayCoord(row, col) {
                // 先手方(白)在 row 小的一侧且显示在下：先做视角 180° 旋转，再整体 y 镜像
                let r = row, c = col;
                if (boardFlipped()) { r = BOARD_H - 1 - r; c = BOARD_W - 1 - c; }
                return { row: BOARD_H - 1 - r, col: c };
            }
            function toOriginalCoord(dispRow, dispCol) {
                let r = BOARD_H - 1 - dispRow, c = dispCol;
                if (boardFlipped()) { r = BOARD_H - 1 - r; c = BOARD_W - 1 - c; }
                return { row: r, col: c };
            }
            function calcGeometry() {
                cellSize = Math.min(LOGICAL / units, LOGICAL / units);
                offsetX = (LOGICAL - BOARD_W * cellSize) / 2;
                offsetY = (LOGICAL - BOARD_H * cellSize) / 2;
            }
            function squareCenter(dispRow, dispCol) {
                return { x: offsetX + (dispCol + 0.5) * cellSize, y: offsetY + (dispRow + 0.5) * cellSize };
            }

            /* ================= 绘制 ================= */
            function drawPieceSymbol(g, side, type, cx, cy, size) {
                const parts = pieceArt[PIECES[type]?.kind];
                if (!g || !parts) return;
                g.save();
                g.translate(cx, cy);
                g.scale(size / 134, size / 134);
                g.translate(-50, -60);
                g.lineJoin = g.lineCap = 'round';
                function paint(ink, extra) {
                    g.fillStyle = g.strokeStyle = ink;
                    for (const { path, width, fill } of parts) {
                        if (fill) g.fill(path);
                        if (width + extra > 0) {
                            g.lineWidth = width + extra;
                            g.stroke(path);
                        }
                    }
                }
                // 白方先画整枚棋子的深色轮廓，再铺白线，避免交接处出现黑缝。
                if (side === 'white') paint('#2b201a', 7);
                paint(side === 'white' ? '#fff' : '#251b13', 0);
                g.restore();
            }

            function drawCoordinates() {
                const files = [];
                for (let c = 0; c < BOARD_W; c++) files.push(String.fromCharCode(65 + c));
                if (boardFlipped()) files.reverse();
                const ranks = [];
                for (let r = 0; r < BOARD_H; r++) ranks.push(String(BOARD_H - r));
                if (boardFlipped()) ranks.reverse();
                ctx2d.fillStyle = '#5a3a1e';
                ctx2d.textAlign = 'center';
                ctx2d.textBaseline = 'middle';
                ctx2d.font = `bold ${cellSize * 0.375}px Arial`;
                for (let c = 0; c < BOARD_W; c++) {
                    const x = offsetX + (c + 0.5) * cellSize;
                    ctx2d.fillText(files[c], x, offsetY * 0.6);
                    ctx2d.fillText(files[c], x, offsetY + BOARD_H * cellSize + offsetY * 0.6);
                }
                for (let r = 0; r < BOARD_H; r++) {
                    const y = offsetY + (r + 0.5) * cellSize;
                    ctx2d.fillText(ranks[r], offsetX * 0.5, y);
                    ctx2d.fillText(ranks[r], offsetX + BOARD_W * cellSize + offsetX * 0.5, y);
                }
            }

            function drawCheckBanner() {
                if (!ps.checkBannerUntil || Date.now() >= ps.checkBannerUntil) return;
                const cx = offsetX + (BOARD_W * cellSize) / 2;
                const cy = offsetY + (BOARD_H * cellSize) / 2;
                const fontSize = Math.max(48, cellSize * 2.0);
                // 勿用 bold：xiangqi.ttf 仅 Regular，请求粗体时浏览器会回退到系统字体
                const fontSpec = `${fontSize}px XiangqiPiece`;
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

            function drawBoard() {
                calcGeometry();
                ctx2d.clearRect(0, 0, LOGICAL, LOGICAL);

                // 格盘：无黑白格、格子不铺底色（直接用棋盘背景色），只画格线
                const x0 = offsetX, y0 = offsetY, w = BOARD_W * cellSize, h = BOARD_H * cellSize;
                ctx2d.strokeStyle = '#3a281c';   // 与 chess / 路墙棋同一线色
                ctx2d.lineWidth = 1.5;
                for (let i = 0; i <= BOARD_W; i++) {
                    ctx2d.beginPath(); ctx2d.moveTo(x0 + i * cellSize, y0); ctx2d.lineTo(x0 + i * cellSize, y0 + h); ctx2d.stroke();
                }
                for (let j = 0; j <= BOARD_H; j++) {
                    ctx2d.beginPath(); ctx2d.moveTo(x0, y0 + j * cellSize); ctx2d.lineTo(x0 + w, y0 + j * cellSize); ctx2d.stroke();
                }
                ctx2d.strokeStyle = '#3a281c';
                ctx2d.lineWidth = 2;
                ctx2d.strokeRect(x0, y0, w, h);
                drawCoordinates();

                const board = ps.board;

                if (ps.lastFrom || ps.lastTo) {
                    for (const sq of [ps.lastFrom, ps.lastTo]) {
                        if (!sq) continue;
                        const d = toDisplayCoord(sq.row, sq.col);
                        ctx2d.fillStyle = 'rgba(255,255,120,0.38)';
                        ctx2d.fillRect(x0 + d.col * cellSize, y0 + d.row * cellSize, cellSize, cellSize);
                    }
                }
                if (ps.inCheck) {
                    const royal = findRoyal(ps.board, ps.tryPlayMode ? ps.tryPlaySide : ps.sideToMove);
                    if (royal) {
                        const d = toDisplayCoord(royal.row, royal.col);
                        ctx2d.fillStyle = 'rgba(200,40,40,0.35)';
                        ctx2d.fillRect(x0 + d.col * cellSize, y0 + d.row * cellSize, cellSize, cellSize);
                    }
                }
                // 选中格：己方颜色的框（尺寸/粗细与「最后一步」的框一致）
                if (ps.selKind === 'board' && ps.selRow >= 0) {
                    const d = toDisplayCoord(ps.selRow, ps.selCol);
                    ctx2d.strokeStyle = sideInk(ps.selSide || 'white');
                    ctx2d.lineWidth = MARK_LW();
                    ctx2d.strokeRect(x0 + d.col * cellSize + 2, y0 + d.row * cellSize + 2, cellSize - 4, cellSize - 4);
                }
                const ink = sideInk(ps.selSide || 'white');
                // 可走点 / 可吃点 / 可合并点
                for (const t of ps.legalTargets) {
                    const d = toDisplayCoord(t.row, t.col);
                    const px = x0 + d.col * cellSize, py = y0 + d.row * cellSize;
                    const cx = px + cellSize / 2, cy = py + cellSize / 2;
                    if (t.merge) {
                        // 可融合：己方颜色、30% 透明、与选中框同尺寸的实心方块
                        ctx2d.fillStyle = withAlpha(ink, 0.3);
                        ctx2d.fillRect(px + 2, py + 2, cellSize - 4, cellSize - 4);
                    } else if (t.capture) {
                        // 棋类通用：可吃子是棕色方框
                        const half = cellSize * 0.38;
                        ctx2d.strokeStyle = 'rgba(163,92,39,0.9)';
                        ctx2d.lineWidth = 4;
                        ctx2d.strokeRect(cx - half, cy - half, half * 2, half * 2);
                    } else {
                        // 可走空格：己方颜色的小方块
                        ctx2d.fillStyle = ink;
                        ctx2d.fillRect(cx - MARK_DOT() / 2, cy - MARK_DOT() / 2, MARK_DOT(), MARK_DOT());
                    }
                }
                // 打入 / 融合目标
                for (const t of ps.dropTargets) {
                    const d = toDisplayCoord(t.row, t.col);
                    const px = x0 + d.col * cellSize, py = y0 + d.row * cellSize;
                    if (t.fuse) {
                        ctx2d.fillStyle = withAlpha(ink, 0.3);
                        ctx2d.fillRect(px + 2, py + 2, cellSize - 4, cellSize - 4);
                    } else {
                        ctx2d.fillStyle = ink;
                        ctx2d.fillRect(px + (cellSize - MARK_DOT()) / 2, py + (cellSize - MARK_DOT()) / 2, MARK_DOT(), MARK_DOT());
                    }
                }
                // 棋子
                for (let r = 0; r < BOARD_H; r++) {
                    for (let c = 0; c < BOARD_W; c++) {
                        const code = board[r][c];
                        if (!code) continue;
                        const d = toDisplayCoord(r, c);
                        const p = squareCenter(d.row, d.col);
                        drawPieceSymbol(ctx2d, sideOfCode(code), typeOf(code), p.x, p.y, cellSize * 0.83);
                    }
                }
                drawCheckBanner();
                renderBags();   // 驹台是棋盘下方的 DOM 面板
            }

            /* ================= 驹台（DOM，棋盘下方左右两栏） ================= */
            let bagRoot = null, bagWhiteRow = null, bagBlackRow = null, bagSig = '';

            function ensureBagDom() {
                if (bagRoot) return;
                // 站内通用背包槽（左=红方槽、右=绿方槽，与日本将棋共用同一套 DOM/CSS）
                const container = document.getElementById('dyeingBagsPalette');
                const leftSlot = document.getElementById('dyeingRedBagRow');
                const rightSlot = document.getElementById('dyeingGreenBagRow');
                if (!leftSlot || !rightSlot) return;
                bagRoot = container || leftSlot.parentElement;
                bagWhiteRow = leftSlot;
                bagBlackRow = rightSlot;
                if (container) container.classList.add('hx-bags-host');
                const style = document.createElement('style');
                style.textContent = `
                    .hx-bags-host .dyeing-bag-inner{grid-auto-rows:auto}
                    .hx-bag-wrap{grid-column:1/-1;justify-self:stretch;width:100%;display:flex;
                        flex-direction:column;align-items:flex-start;gap:4px;min-height:34px;align-self:start}
                    .hx-bag-items{display:flex;align-items:flex-end;gap:8px;flex-wrap:wrap}
                    .hx-bag-name{font:700 11px/16px "Microsoft YaHei",Arial;color:#5a3a1e;opacity:.8}
                    .hx-bag-row{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px;min-height:34px}
                    .hx-bag-item{display:flex;align-items:center;gap:2px;border:none;background:transparent;
                        padding:1px 2px;cursor:pointer;border-radius:8px}
                    .hx-bag-item.sel{background:rgba(90,160,90,0.35)}
                    .hx-bag-item:disabled{cursor:default}
                    .hx-bag-cnt{font:700 12px/1 Arial;color:#2b1d12}
                    .hx-bag-empty{font:400 11px/20px "Microsoft YaHei",Arial;color:#5a3a1e;opacity:.45}
                    .hx-tip{position:fixed;z-index:80;pointer-events:none;padding:2px 8px;border-radius:6px;
                        background:rgba(43,29,18,0.92);color:#fdfaf3;font:600 12px/18px "Microsoft YaHei",Arial;
                        white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.3);transform:translate(-50%,-160%)}
                    .hx-tip[hidden]{display:none}
                    .hx-rules-icon{width:18px;height:18px;vertical-align:-4px;margin-right:1px}
                `;
                document.head.appendChild(style);
            }

            function renderBags() {
                ensureBagDom();
                if (!bagWhiteRow) return;
                const sig = [
                    JSON.stringify(ps.hand.white || {}), JSON.stringify(ps.hand.black || {}),
                    ps.selKind === 'hand' ? ps.selMaterial : '',
                    ps.tryPlayMode ? ps.tryPlaySide : viewSideToMove(),
                    ps.mySlot || ''
                ].join('|');
                if (sig === bagSig) return;
                bagSig = sig;
                const canPick = (side) => ps.tryPlayMode ? ps.tryPlaySide === side
                    : (ps.mySlot && sideOfSlot(ps.mySlot) === side);
                const fill = (row, side) => {
                    row.innerHTML = '';
                    const wrap = document.createElement('div');
                    wrap.className = 'hx-bag-wrap';
                    const name = document.createElement('span');
                    name.className = 'hx-bag-name';
                    name.textContent = side === 'white' ? '白方驹台' : '黑方驹台';
                    wrap.appendChild(name);
                    const items = document.createElement('div');
                    items.className = 'hx-bag-items';
                    wrap.appendChild(items);
                    row.appendChild(wrap);
                    const hand = handOf(side);
                    let any = false;
                    for (const m of MATERIALS) {
                        const n = hand[m] || 0;
                        if (n <= 0) continue;
                        any = true;
                        const btn = document.createElement('button');
                        btn.type = 'button';
                        btn.className = 'hx-bag-item' + (ps.selKind === 'hand' && ps.selMaterial === m && canPick(side) ? ' sel' : '');
                        btn.disabled = !canPick(side);
                        const h = 30, w = h, dpr = 2;
                        const cv = document.createElement('canvas');
                        cv.width = w * dpr; cv.height = h * dpr;
                        cv.style.width = w + 'px'; cv.style.height = h + 'px';
                        const g = cv.getContext('2d');
                        g.scale(dpr, dpr);
                        drawPieceSymbol(g, side, m, w / 2, h / 2, h);
                        btn.appendChild(cv);
                        const cnt = document.createElement('span');
                        cnt.className = 'hx-bag-cnt';
                        cnt.textContent = '\u00d7' + n;
                        btn.appendChild(cnt);
                        btn.onclick = () => {
                            if (!canPick(side)) return;
                            if (ps.selKind === 'hand' && ps.selMaterial === m) clearSelection();
                            else selectHandMaterial(m);
                            drawBoard();
                        };
                        btn.addEventListener('mouseenter', (e) => showTip(PIECES[m].name, e.clientX, e.clientY));
                        btn.addEventListener('mousemove', (e) => showTip(PIECES[m].name, e.clientX, e.clientY));
                        btn.addEventListener('mouseleave', hideTip);
                        items.appendChild(btn);
                    }
                    if (!any) {
                        const em = document.createElement('span');
                        em.className = 'hx-bag-empty';
                        em.textContent = '（空）';
                        items.appendChild(em);
                    }
                };
                fill(bagWhiteRow, 'white');
                fill(bagBlackRow, 'black');
            }

            /* ================= 视图（直播 / 回放 / 试下） ================= */
            // 服务器局面是真值（syncState 写入 ps.live*）；ps.board / ps.hand 始终是「当前显示」的局面。
            // 回放与试下都通过 applySnapshot 把快照写进显示局面（与国际象棋同一模型）。
            function snapFrom(board, hand, lastFrom, lastTo, side) {
                return {
                    board: copyBoard(board),
                    hand: {
                        white: { S: 0, Z: 0, BA: 0, ...(hand && hand.white) },
                        black: { S: 0, Z: 0, BA: 0, ...(hand && hand.black) }
                    },
                    lastFrom: lastFrom ? { ...lastFrom } : null,
                    lastTo: lastTo ? { ...lastTo } : null,
                    side
                };
            }

            function applySnapshot(s) {
                if (!s) return;
                ps.board = copyBoard(s.board);
                ps.hand = { white: { ...s.hand.white }, black: { ...s.hand.black } };
                ps.lastFrom = s.lastFrom ? { ...s.lastFrom } : null;
                ps.lastTo = s.lastTo ? { ...s.lastTo } : null;
                ps.viewSide = s.side;
                ps.inCheck = isRoyalAttacked(ps.board, s.side);
                clearSelection();
                drawBoard();
                updateTurn();
            }

            /** 服务器 moveHistory → 逐手快照（含吃子分解、融合、合并、每 3 手加子） */
            function buildSnapshots(entries) {
                const snaps = [];
                const board = createInitialBoard();
                const hand = { white: createInitialHand(), black: createInitialHand() };
                snaps.push(snapFrom(board, hand, null, null, 'white'));
                for (const m of entries || []) {
                    const side = sideOfSlot(m.player);
                    let lastFrom = null, lastTo = null;
                    if (m.type === 'drop') {
                        hand[side][m.material] = (hand[side][m.material] || 0) - 1;
                        board[m.toRow][m.toCol] = (side === 'white' ? 'w' : 'b') + (m.result || m.material);
                        lastTo = { row: m.toRow, col: m.toCol };
                    } else if (m.merge) {
                        board[m.toRow][m.toCol] = (side === 'white' ? 'w' : 'b') + m.merge;
                        board[m.fromRow][m.fromCol] = '';
                        lastFrom = { row: m.fromRow, col: m.fromCol };
                        lastTo = { row: m.toRow, col: m.toCol };
                    } else {
                        const code = board[m.fromRow][m.fromCol];
                        const captured = board[m.toRow][m.toCol];
                        if (captured) {
                            for (const mm of materialList(PIECES[typeOf(captured)].comp)) {
                                hand[side][mm] = (hand[side][mm] || 0) + 1;
                            }
                        }
                        board[m.toRow][m.toCol] = code;
                        board[m.fromRow][m.fromCol] = '';
                        lastFrom = { row: m.fromRow, col: m.fromCol };
                        lastTo = { row: m.toRow, col: m.toCol };
                    }
                    if (m.grow) hand[side][m.grow] = (hand[side][m.grow] || 0) + 1;
                    snaps.push(snapFrom(board, hand, lastFrom, lastTo, oppositeSide(side)));
                }
                return snaps;
            }

            function rebuildLiveSnapshots() {
                ps.liveSnapshots = buildSnapshots(ps.moveHistory);
            }

            /** 回放：冻结快照后浏览本局已走的手数 */
            function enterReplayMode() {
                rebuildLiveSnapshots();
                ps.replaySnapshots = ps.liveSnapshots.slice();
                ps.replayTotalSteps = ps.replaySnapshots.length - 1;
                ps.replayMode = true;
                ps.tryPlayMode = false;
                setReplayStep(ps.replayTotalSteps);
                const btn = document.getElementById('tryPlayBtn');
                if (btn) btn.textContent = '试下';
            }
            function exitReplayMode() {
                ps.replayMode = false;
                ps.tryPlayMode = false;
                if (ps.liveSnapshots.length) setLiveViewStep(ps.liveSnapshots.length - 1);
                else { drawBoard(); updateTurn(); updateReplayUI(); }
            }
            function setReplayStep(step) {
                step = Math.max(0, Math.min(ps.replayTotalSteps, step));
                ps.replayStep = step;
                applySnapshot(ps.replaySnapshots[step]);
                updateReplayUI();
            }
            /** 直播态浏览历史（不离开直播） */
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
                const btn = document.getElementById('tryPlayBtn');
                if (btn) btn.textContent = ps.tryPlayMode ? '退出试下' : '试下';
                updateMatchControlButtons();
            }

            /** 对局按钮显隐（照象棋）：入座 + 开局且非回放才显示悔棋/认输/和棋；「试下」按钮反之 */
            function updateMatchControlButtons() {
                const isPlayer = !!ps.mySlot;
                const matchStartedEff = !!(ps.matchStarted || (ps.matchTime && ps.matchTime.settings));
                const showMatch = isPlayer && matchStartedEff && !ps.replayMode;
                ['undoBtn', 'resignBtn', 'drawBtn'].forEach((id) => {
                    const el = document.getElementById(id);
                    if (el) el.style.display = showMatch ? '' : 'none';
                });
                const tryPlayBtn = document.getElementById('tryPlayBtn');
                if (tryPlayBtn) {
                    tryPlayBtn.style.display = showMatch ? 'none' : '';
                    tryPlayBtn.textContent = ps.tryPlayMode ? '退出试下' : '试下';
                }
            }

            /** 试下：在「当前显示的局面」上试走，退出后回到原处 */
            function enterTryPlay() {
                let base;
                if (!ps.replayMode) {
                    if (!ps.liveSnapshots || !ps.liveSnapshots.length) rebuildLiveSnapshots();
                    ps.tryPlayBaseStep = ps.liveViewStep;
                    base = ps.liveSnapshots[ps.liveViewStep];
                } else {
                    ps.tryPlayBaseStep = ps.replayStep;
                    base = ps.replaySnapshots[ps.replayStep];
                }
                ps.tryPlayBase = base;
                ps.tryPlaySnapshots = [snapFrom(base.board, base.hand, base.lastFrom, base.lastTo, base.side)];
                ps.tryPlayStep = 0;
                ps.tryPlayTotalSteps = 0;
                ps.tryPlaySide = base.side;
                ps.tryPlayMode = true;
                applySnapshot(ps.tryPlaySnapshots[0]);
                updateReplayUI();
            }
            function exitTryPlay() {
                ps.tryPlayMode = false;
                if (ps.replayMode) setReplayStep(ps.tryPlayBaseStep);
                else setLiveViewStep(ps.liveSnapshots ? ps.liveSnapshots.length - 1 : 0);
                updateTurn();
                updateReplayUI();
            }
            function setTryPlayStep(step) {
                const n = Math.max(0, Math.min(step, ps.tryPlaySnapshots.length - 1));
                ps.tryPlayStep = n;
                ps.tryPlaySide = ps.tryPlaySnapshots[n].side;
                applySnapshot(ps.tryPlaySnapshots[n]);
                updateReplayUI();
            }
            function tryPlayPush(snap) {
                ps.tryPlaySnapshots = ps.tryPlaySnapshots.slice(0, ps.tryPlayStep + 1);
                ps.tryPlaySnapshots.push(snap);
                ps.tryPlayStep = ps.tryPlaySnapshots.length - 1;
                ps.tryPlayTotalSteps = ps.tryPlayStep;
                ps.tryPlaySide = snap.side;
                applySnapshot(snap);
                updateReplayUI();
            }
            /** 当前显示局面由哪一方行棋 */
            function viewSideToMove() {
                if (ps.tryPlayMode) return ps.tryPlaySide;
                if (ps.replayMode) return ps.viewSide || ps.sideToMove;
                return ps.sideToMove;
            }

            /* ================= 交互 ================= */
            function isMyTurnNow() {
                if (ps.tryPlayMode) return true;              // 试下沙盒：两侧都可摆
                if (!ps.mySlot || ps.gameOver || ps.replayMode) return false;
                return sideOfSlot(ps.mySlot) === ps.sideToMove;
            }

            function clearSelection() {
                ps.selKind = ''; ps.selRow = -1; ps.selCol = -1; ps.selMaterial = '';
                ps.selSide = '';
                ps.legalTargets = []; ps.dropTargets = [];
            }

            function selectBoardPiece(row, col) {
                const board = ps.board;
                const side = viewSideToMove();
                const code = board[row][col];
                clearSelection();
                if (!code || sideOfCode(code) !== side) return false;
                ps.selKind = 'board';
                ps.selRow = row;
                ps.selCol = col;
                ps.selSide = side;
                ps.legalTargets = legalMovesFrom(board, row, col)
                    .map((m) => ({ row: m.row, col: m.col, capture: m.capture, merge: m.merge || null }));
                return true;
            }

            function selectHandMaterial(m) {
                const side = ps.tryPlayMode ? ps.tryPlaySide : (ps.mySlot ? sideOfSlot(ps.mySlot) : viewSideToMove());
                const hand = handOf(side);
                clearSelection();
                if (!hand || (hand[m] || 0) <= 0) return false;
                ps.selKind = 'hand';
                ps.selMaterial = m;
                ps.selSide = side;
                ps.dropTargets = [];
                const board = ps.board;
                for (let r = 0; r < BOARD_H; r++) {
                    for (let c = 0; c < BOARD_W; c++) {
                        if (!isLegalDrop(board, side, m, r, c)) continue;
                        const target = board[r][c];
                        ps.dropTargets.push({ row: r, col: c, fuse: !!target });
                    }
                }
                return true;
            }

            function attemptMove(fr, fc, tr, tc) {
                if (ps.tryPlayMode) {
                    const side = ps.tryPlaySide;
                    const board = copyBoard(ps.board);
                    const hand = { white: { ...ps.hand.white }, black: { ...ps.hand.black } };
                    const code = board[fr][fc];
                    const captured = board[tr][tc];
                    board[fr][fc] = '';
                    if (captured && sideOfCode(captured) === side) {
                        board[tr][tc] = (side === 'white' ? 'w' : 'b') + fuseComps(PIECES[typeOf(code)].comp, PIECES[typeOf(captured)].comp);
                    } else {
                        board[tr][tc] = code;
                        if (captured) {
                            for (const mm of materialList(PIECES[typeOf(captured)].comp)) hand[side][mm] = (hand[side][mm] || 0) + 1;
                        }
                    }
                    tryPlayPush(snapFrom(board, hand, { row: fr, col: fc }, { row: tr, col: tc }, oppositeSide(side)));
                    return;
                }
                if (!isMyTurnNow()) return;
                if (ps.ws && ps.ws.readyState === 1) {
                    ps.ws.send(JSON.stringify({ type: 'move', fromRow: fr, fromCol: fc, toRow: tr, toCol: tc }));
                }
                clearSelection();
                drawBoard();
            }

            function attemptDrop(material, tr, tc) {
                if (ps.tryPlayMode) {
                    const side = ps.tryPlaySide;
                    const board = copyBoard(ps.board);
                    const hand = { white: { ...ps.hand.white }, black: { ...ps.hand.black } };
                    const target = board[tr][tc];
                    hand[side][material] = (hand[side][material] || 0) - 1;
                    const result = target ? fuseType(PIECES[typeOf(target)].comp, material) : material;
                    board[tr][tc] = (side === 'white' ? 'w' : 'b') + result;
                    tryPlayPush(snapFrom(board, hand, null, { row: tr, col: tc }, oppositeSide(side)));
                    return;
                }
                if (!isMyTurnNow()) return;
                if (ps.ws && ps.ws.readyState === 1) {
                    ps.ws.send(JSON.stringify({ type: 'drop', material, toRow: tr, toCol: tc }));
                }
                clearSelection();
                drawBoard();
            }

            /* ===== 棋子名称提示 ===== */
            let tipEl = null;
            function ensureTip() {
                if (tipEl) return tipEl;
                tipEl = document.createElement('div');
                tipEl.className = 'hx-tip';
                tipEl.hidden = true;
                document.body.appendChild(tipEl);
                return tipEl;
            }
            function showTip(text, clientX, clientY) {
                const el = ensureTip();
                el.textContent = text;
                el.hidden = false;
                el.style.left = clientX + 'px';
                el.style.top = clientY + 'px';
            }
            function hideTip() { if (tipEl) tipEl.hidden = true; }

            /** 屏幕坐标 → 棋盘格子（引擎坐标）；不在盘内返回 null */
            function cellAtPoint(clientX, clientY) {
                const rect = canvas.getBoundingClientRect();
                const dispCol = Math.floor(((clientX - rect.left) / rect.width * LOGICAL - offsetX) / cellSize);
                const dispRow = Math.floor(((clientY - rect.top) / rect.height * LOGICAL - offsetY) / cellSize);
                if (dispRow < 0 || dispRow >= BOARD_H || dispCol < 0 || dispCol >= BOARD_W) return null;
                return toOriginalCoord(dispRow, dispCol);
            }

            canvas.addEventListener('mousemove', (e) => {
                const hit = cellAtPoint(e.clientX, e.clientY);
                const code = hit ? (ps.board[hit.row] && ps.board[hit.row][hit.col]) : null;
                if (code) showTip(PIECES[typeOf(code)].name, e.clientX, e.clientY);
                else hideTip();
            });
            canvas.addEventListener('mouseleave', hideTip);

            /* ===== 说明里的棋子图标 ===== */
            function pieceIconDataUrl(type, px) {
                const cv = document.createElement('canvas');
                const dpr = 2;
                cv.width = Math.round(px * dpr);
                cv.height = Math.round(px * dpr);
                const g = cv.getContext('2d');
                g.scale(dpr, dpr);
                drawPieceSymbol(g, 'black', type, px / 2, px / 2, px);
                return cv.toDataURL();
            }
            function decorateRulesHtml(html) {
                if (!html) return html;
                const byName = {};
                for (const t of Object.keys(PIECES)) byName[PIECES[t].name] = t;
                let out = html;
                const names = Object.keys(byName).sort((a, b) => b.length - a.length);
                for (const name of names) {
                    const img = '<img class="hx-rules-icon" alt="" src="' + pieceIconDataUrl(byName[name], 20) + '">';
                    out = out.split('<strong>' + name + '</strong>').join(img + '<strong>' + name + '</strong>');
                }
                return out;
            }

            function handleBoardClick(clientX, clientY) {
                if (ps.replayMode && !ps.tryPlayMode) return;
                const viewingPast = !ps.replayMode && !ps.tryPlayMode && ps.liveSnapshots.length
                    && ps.liveViewStep < ps.liveSnapshots.length - 1;
                if (viewingPast) return;
                const hit0 = cellAtPoint(clientX, clientY);
                if (!hit0) return;
                const row = hit0.row, col = hit0.col;

                if (ps.selKind === 'hand') {
                    if (ps.dropTargets.some((t) => t.row === row && t.col === col)) attemptDrop(ps.selMaterial, row, col);
                    else { clearSelection(); drawBoard(); }
                    return;
                }
                if (ps.selKind === 'board') {
                    if (ps.legalTargets.some((t) => t.row === row && t.col === col)) {
                        attemptMove(ps.selRow, ps.selCol, row, col);
                        return;
                    }
                }
                if (!isMyTurnNow() && !ps.tryPlayMode) return;
                if (!selectBoardPiece(row, col)) clearSelection();
                drawBoard();
            }

            canvas.addEventListener('click', (e) => handleBoardClick(e.clientX, e.clientY));

            /* ================= 状态同步 ================= */
            function syncState(state) {
                if (!state) return;
                if (Array.isArray(state.board)) ps.board = state.board;
                if (state.hand) ps.hand = state.hand;
                if (state.turnCount) ps.turnCount = state.turnCount;
                if (state.sideToMove) ps.sideToMove = state.sideToMove;
                if (state.currentPlayer) ps.currentPlayer = state.currentPlayer;
                if (state.lastFrom !== undefined) ps.lastFrom = state.lastFrom;
                if (state.lastTo !== undefined) ps.lastTo = state.lastTo;
                if (state.gameOver !== undefined) ps.gameOver = state.gameOver;
                if (state.winner !== undefined) ps.winner = state.winner;
                if (state.recordResultText !== undefined) ps.recordResultText = state.recordResultText;
                if (Array.isArray(state.moveHistory)) ps.moveHistory = state.moveHistory;
                if (state.matchStarted !== undefined) ps.matchStarted = state.matchStarted;
                if (state.numberOfHands) ps.gameStarted = state.numberOfHands > 1 || !!state.matchStarted;
                if (state.slots) ps.slots = state.slots;
                if (state.inCheck !== undefined) ps.inCheck = !!state.inCheck;
                if (state.showCheck) triggerCheckBanner();
                rebuildLiveSnapshots();
                if (!ps.replayMode && !ps.tryPlayMode && ps.liveFollowLatest) {
                    ps.liveViewStep = Math.max(0, ps.liveSnapshots.length - 1);
                }
                if (!ps.tryPlayMode && !ps.replayMode) {
                    ps.legalTargets = [];
                    ps.dropTargets = [];
                    ps.selKind = '';
                }
                updateTurn();
                updateReplayUI();
                drawBoard();
            }

            /** turnDisplay：与国际象棋逐字一致 */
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

            function updateTurn() {
                if (ps.gameOver) {
                    let text = '';
                    if (ps.winner === 'draw') text = '和棋';
                    else if (ps.winner === 'player2') text = '⚫ 黑方胜';
                    else if (ps.winner === 'player1') text = '⚪ 白方胜';
                    if (ps.recordResultText) text = ps.recordResultText;
                    turnDisplay.innerText = '对局结束';
                    scoreTitle.innerText = text || '\u3000';   // 结果放这里（与围棋一致）
                    scoreBoard.innerText = '\u3000';
                    leadInfo.innerText = '\u3000';
                    return;
                }
                const bothSelected = !!(ps.slots && ps.slots.player2 && ps.slots.player1);
                const matchStarted = !!(ps.matchStarted || (ps.matchTime && ps.matchTime.settings));
                if (!matchStarted && !ps.tryPlayMode && !ps.replayMode) {
                    turnDisplay.innerText = QiWeiqiSquarePageRuntime.waitingSeatTurnText(ps.slots, ps.mySlot);
                    scoreTitle.innerText = '\u3000';
                    scoreBoard.innerText = '\u3000';
                    leadInfo.innerText = '\u3000';
                    return;
                }
                const side = ps.tryPlayMode ? ps.tryPlaySide : ps.sideToMove;
                if (!ps.tryPlayMode && !ps.replayMode) {
                    // turnDisplay 显示「刚下完这手棋」的一方与回合数（不再写 scoreBoard）
                    const moverLabel = side === 'white' ? '⚫' : '⚪';
                    turnDisplay.innerText = QiWeiqiSquarePageRuntime.roundTurnText(ps.moveHistory.length, moverLabel);
                } else {
                    const label = side === 'white' ? '⚪ 白方行棋' : '⚫ 黑方行棋';
                    turnDisplay.innerText = (ps.tryPlayMode ? '试下 · ' : '') + label + (ps.inCheck ? '（将军）' : '');
                }
                scoreTitle.innerText = '\u3000';
                scoreBoard.innerText = '\u3000';
                leadInfo.innerText = '\u3000';
            }
            function updateIsMyTurn() { ps.isMyTurn = isMyTurnNow(); }

            /* ================= 棋谱下载 ================= */
            function downloadRecord(record) {
                const moves = (record && record.moves) || [];
                const text = [`# ${recordDownloadPrefix}`].concat(moves).join('\n');
                const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `${recordDownloadPrefix}_${roomId}.txt`;
                document.body.appendChild(a);
                a.click();
                setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
            }

            /* ================= 框架绑定 ================= */
            const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
                standardWeiqiMatchTime,
                boardSeatOverlay: true,
                slotUi: SLOT_UI,
                timeControlDefaults: { mainMinutes: 5, byoyomiSeconds: 30, maxTimeouts: 3 },
                roomId,
                gameType,
                pageState: ps,
                recordMoveKind: 'travel',
                recordPointToCanvas: (row, col) => {
                    const p = toDisplayCoord(row, col);
                    return { ...squareCenter(p.row, p.col), cell: cellSize, size: LOGICAL };
                },
                tryPlayOppositeSide: (side) => oppositeSide(side),
                drawBoard,
                exitTryPlay,
                enterTryPlay,
                setTryPlayStep,
                setReplayStep,
                setLiveViewStep,
                getWs: () => ps.ws,
                getBoardSize: () => BOARD_W,
                setBoardSize: () => { },
                getKomi: () => 0,
                setKomi: () => { },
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
                setShowEstimateActive: () => { },
                getWaitingScoreConfirm: () => false,
                setWaitingScoreConfirm: () => { },
                getIRejected: () => false,
                setIRejected: () => { },
                colorStatus,
                scoreTitle,
                turnDisplay,
                syncState: (state) => syncState(state),
                updateBoardGeometry: () => { },
                initBoardArray: () => emptyBoard(),
                exitReplayMode,
                clearEstimate: () => { },
                hideScoreConfirm: () => { },
                showEstimate: () => { },
                clearMobileMovePreview: () => { },
                downloadRecord,
                enterReplayMode,
                updateTurn,
                updateReplayUI,
                showScoreConfirm: () => { },
                isMouseDevice,
                onSeatOverlayUpdated() { drawBoard(); }
            });
            const handleMessage = _weiqiBindings.handleMessage;

            function connectWebSocket() {
                const proto = location.protocol === 'https:' ? 'wss' : 'ws';
                const url = `${proto}://${location.host}/qi/ws?game=${encodeURIComponent(gameType)}&room=${encodeURIComponent(roomId)}`;
                const ws = new WebSocket(url);
                ps.ws = ws;
                ws.onopen = () => { ws.send(JSON.stringify({ type: 'join', password: roomPassword || '' })); };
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
                    }
                    if (msg.type === 'gameRecord') downloadRecord(msg.data);
                };
                ws.onclose = () => {
                    if (window.__qiRoomLeaving) return;
                    if (ps.reconnectTimer) return;
                    ps.reconnectTimer = setTimeout(() => { ps.reconnectTimer = null; connectWebSocket(); }, 1200);
                };
            }

            connectWebSocket();
            const tryBtn = document.getElementById('tryPlayBtn');
            if (tryBtn) tryBtn.onclick = () => { if (ps.tryPlayMode) exitTryPlay(); else enterTryPlay(); };
            const backBtn = document.getElementById('replayBackBtn');
            if (backBtn) backBtn.onclick = () => {
                if (ps.tryPlayMode) setTryPlayStep(ps.tryPlayStep - 1);
                else if (ps.replayMode) setReplayStep(ps.replayStep - 1);
                else setLiveViewStep(ps.liveViewStep - 1);
            };
            const fwdBtn = document.getElementById('replayForwardBtn');
            if (fwdBtn) fwdBtn.onclick = () => {
                if (ps.tryPlayMode) setTryPlayStep(ps.tryPlayStep + 1);
                else if (ps.replayMode) setReplayStep(ps.replayStep + 1);
                else setLiveViewStep(ps.liveViewStep + 1);
            };
            const slider = document.getElementById('replaySlider');
            if (slider) slider.addEventListener('input', (e) => {
                const v = parseInt(e.target.value, 10) || 0;
                if (ps.tryPlayMode) setTryPlayStep(v);
                else if (ps.replayMode) setReplayStep(v);
                else setLiveViewStep(v);
            });
            applyHiDpiCanvas(true);

            /* 侧栏双方名称：背包沿用了通用槽（该槽的默认命名是染色象棋的红/绿方），本棋种按 SLOT_UI 用白/黑 */
            function applySideTitles() {
                const dot = (c) => `<span class="qi-side-dot qi-side-dot--${c}" aria-hidden="true"></span>`;
                const first = document.getElementById('goTimerBlackTitle');   // 先手卡片
                const second = document.getElementById('goTimerWhiteTitle');
                if (first) first.innerHTML = dot('white') + '白方';
                if (second) second.innerHTML = dot('black') + '黑方';
            }
            applySideTitles();
            setTimeout(applySideTitles, 400);

            /* 说明文本里的棋子名前面补上棋子图标（文本内容本身不动） */
            function injectRulesIcons() {
                const self = window.RoomPlugins && window.RoomPlugins['hybrid-xiangqi'];
                const plain = ((self && self.shell && self.shell.rulesHtml) || '').replace(/<img class="hx-rules-icon"[^>]*>/g, '');
                const decorated = decorateRulesHtml(plain);
                if (self && self.shell) self.shell.rulesHtml = decorated;
                const body = document.getElementById('rulesBody');
                if (body && body.innerHTML.indexOf('hx-rules-icon') < 0) body.innerHTML = decorated;
            }
            injectRulesIcons();
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectRulesIcons);
            setTimeout(injectRulesIcons, 400);
        })();
    }
};
