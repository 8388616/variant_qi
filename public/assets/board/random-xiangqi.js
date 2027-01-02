// 随机象棋：服务器裁定和浏览器的候选、试下、回放共用同一份走法。
(function (root) {
    'use strict';
    const oppositeSide = side => side === 'red' ? 'black' : 'red';
    const slotFromSide = side => side === 'red' ? 'player1' : 'player2';
    const sideFromSlot = slot => slot === 'player1' ? 'red' : 'black';
    const copyBoard = board => board.map(row => row.slice());
    const indexOfPiece = piece => parseInt(piece.slice(1), 10);
    const promoted = piece => piece.endsWith('+');
    const positionKey = (board, side) => side + ':' + board.map(row => row.join(',')).join('/');
    const vectors = new Map();
    function directions(a, b) {
        const key = 4 * a + b;
        if (!vectors.has(key)) {
            const results = [];
            for (const [x, y] of a === b ? [[a, b]] : [[a, b], [b, a]]) {
                for (const dx of x ? [x, -x] : [0]) {
                    for (const dy of y ? [y, -y] : [0]) results.push([dx, dy]);
                }
            }
            vectors.set(key, results);
        }
        return vectors.get(key);
    }

    function movements(piece, rules) {
        const type = rules[indexOfPiece(piece)];
        return promoted(piece) ? type.moves.concat(type.promotion.move) : type.moves;
    }

    function inRange(move, color, row, height) {
        return !move.home || (color === 'r' ? 2*row <= height-1 : 2*row >= height-1);
    }

    // 被动易位只要求原点在该子的活动范围内，无须它能按自己的步形走回原点。
    function canSwapWith(piece, rules, row, height) {
        return movements(piece, rules).some(m => inRange(m, piece[0], row, height));
    }

    // 吃子须同时满足进攻方和目标的限制，升变不改变王的身份。
    function canCapture(piece, target, rules, friendly) {
        const attacker = indexOfPiece(piece), victim = indexOfPiece(target);
        const a = rules[attacker].role, b = rules[victim].role;
        if (a === 'saint' || b === 'saint') return false;
        if (piece[0] === target[0] && (!friendly || a === 'assassin' || victim === 0)) return false;
        return (a !== 'assassin' || victim === 0) && (b !== 'assassin' || attacker === 0);
    }

    // 仅在每一步的终点检查障碍。先判断能否在这里落脚，再把它计入更远处的路径。
    function* targets(board, rules, row, col, aim = null) {
        const piece = board[row][col], color = piece[0];
        const { swap, role } = rules[indexOfPiece(piece)];
        const forward = role === 'forward' && !promoted(piece);
        const guard = role === 'guard' && !aim;
        const moves = movements(piece, rules);
        const seen = !aim && (moves.length > 1 || guard) ? new Set() : null;
        for (const move of moves) {
            if (!inRange(move, color, row, board.length)) continue;
            // 判将时，最后一段只需检查指向王的一条路径。
            let vectors;
            if (aim) {
                const dx = aim[0]-row, dy = aim[1]-col;
                const n = Math.max(Math.abs(dx), Math.abs(dy)) / move.a;
                if (!Number.isInteger(n) || n === 0 || (move.limit && n > move.limit) ||
                    Math.min(Math.abs(dx), Math.abs(dy)) !== n * move.b) continue;
                vectors = [[dx/n, dy/n]];
            } else vectors = directions(move.a, move.b);
            for (const [dr, dc] of vectors) {
                // 仅限制主动走子，也适用于判将；被动易位不经过这里。
                if (forward && (color === 'r' ? dr <= 0 : dr >= 0)) continue;
                let count = 0;
                for (let n = 1; !move.limit || n <= move.limit; n++) {
                    const r = row + n*dr, c = col + n*dc;
                    const target = board[r]?.[c];
                    if (target === undefined || !inRange(move, color, r, board.length)) break;
                    const own = target[0] === color;
                    if ((!aim || (r === aim[0] && c === aim[1])) && (move.path !== 'one' || count === 1) &&
                        (!target || (own && swap ? canSwapWith(target, rules, row, board.length) :
                            canCapture(piece, target, rules, move.friendly)))) {
                        const key = r * board[0].length + c;
                        if (!seen?.has(key)) {
                            seen?.add(key);
                            yield [r, c];
                        }
                    }
                    if (aim && r === aim[0] && c === aim[1]) break;
                    if (!target) continue;
                    count++;
                    if (move.path === 'clear' || (move.path === 'one' && count > 1)
                        || (move.path === 'enemy' && own) || (move.path === 'ally' && !own)) break;
                }
            }
        }
        // 护驾只到空点，不产生攻击。送王和重复局面仍由整手合法性检查处理。
        if (guard) {
            const pos = king(board, color);
            if (!pos) return;
            for (const [dr, dc] of directions(1, 0)) {
                const r = pos[0]+dr, c = pos[1]+dc;
                if (board[r]?.[c] === '' && !seen.has(r * board[0].length + c)) yield [r, c];
            }
        }
    }

    function king(board, side) {
        for (let r = 0; r < board.length; r++) {
            const c = board[r].findIndex(p => p === side[0]+'0' || p === side[0]+'0+');
            if (c >= 0) return [r, c];
        }
        return null;
    }

    function afterLanding(piece, row, height, rules) {
        const promo = rules[indexOfPiece(piece)].promotion;
        const depth = piece[0] === 'r' ? height-1-row : row;
        return promo && !promoted(piece) && depth < promo.rows ? piece+'+' : piece;
    }

    // 一段独立结算吃子、易位及升变，第二段从这块新棋盘开始。
    function playLeg(board, fr, fc, tr, tc, rules) {
        const next = copyBoard(board);
        const piece = board[fr][fc], target = board[tr][tc];
        const swap = target[0] === piece[0] && rules[indexOfPiece(piece)].swap;
        next[fr][fc] = swap ? afterLanding(target, fr, board.length, rules) : '';
        next[tr][tc] = afterLanding(piece, tr, board.length, rules);
        return {
            next, captured: swap ? '' : target,
            upgraded: next[tr][tc] !== piece || (swap && next[fr][fc] !== target)
        };
    }

    function applyMoveOnBoard(board, fr, fc, tr, tc, rules, via = null) {
        if (via) {
            board = playLeg(board, fr, fc, via.row, via.col, rules).next;
            fr = via.row; fc = via.col;
        }
        return playLeg(board, fr, fc, tr, tc, rules).next;
    }

    // 将军与合法着法共用同一套路径。第二段可重新选走法，但不会继续递归。
    function* routes(board, rules, fr, fc, aim = null) {
        const twice = rules[indexOfPiece(board[fr][fc])].doubleMove;
        for (const [row, col] of targets(board, rules, fr, fc, twice ? null : aim)) {
            yield { row, col };
            const target = board[row][col];
            if (!twice || (target && target[0] !== board[fr][fc][0] && indexOfPiece(target) === 0)) continue;
            const first = playLeg(board, fr, fc, row, col, rules);
            const via = { row, col };
            for (const [r, c] of targets(first.next, rules, row, col, aim)) {
                if (r !== fr || c !== fc) yield { row:r, col:c, via, first };
            }
        }
    }

    function isInCheck(board, side, rules) {
        const pos = king(board, side);
        if (!pos) return true;
        for (let r = 0; r < board.length; r++) {
            for (let c = 0; c < board[r].length; c++) {
                if (!board[r][c] || board[r][c][0] === side[0]) continue;
                for (const { row, col } of routes(board, rules, r, c, pos)) {
                    if (row === pos[0] && col === pos[1]) return true;
                }
            }
        }
        return false;
    }

    function* safeTargets(board, side, rules, history, fr, fc) {
        for (const { row, col, via, first } of routes(board, rules, fr, fc)) {
            const last = playLeg(first?.next ?? board, via?.row ?? fr, via?.col ?? fc, row, col, rules);
            const next = last.next;
            if (isInCheck(next, side, rules)) continue;
            const key = positionKey(next, oppositeSide(side));
            let times = 0;
            for (const prev of history) if (prev === key && ++times === 3) break;
            if (times < 3) yield {
                row, col, next, key, via, captured: last.captured, firstCaptured: first?.captured || '',
                upgraded: !!(first?.upgraded || last.upgraded)
            };
        }
    }

    function* legalTargets(board, side, rules, history, fr, fc) {
        if (!Number.isInteger(fr) || !Number.isInteger(fc) || board[fr]?.[fc]?.[0] !== side[0]) return;
        const moves = safeTargets(board, side, rules, history, fr, fc);
        if (rules[indexOfPiece(board[fr][fc])].role !== 'greedy') {
            yield* moves;
            return;
        }
        // 只在这枚棋子的合法着法中判断必吃，不能用送王等禁着排除普通移动。
        const legal = [...moves];
        const captures = legal.filter(move => move.captured);
        yield* (captures.length ? captures : legal);
    }

    function* legalMoves(board, side, rules, history) {
        for (let r = 0; r < board.length; r++) {
            for (let c = 0; c < board[r].length; c++) {
                if (board[r][c][0] !== side[0]) continue;
                for (const move of legalTargets(board, side, rules, history, r, c)) {
                    yield { ...move, fromRow: r, fromCol: c };
                }
            }
        }
    }

    const api = { oppositeSide, slotFromSide, sideFromSlot, copyBoard, indexOfPiece, promoted, positionKey,
        movements, king, isInCheck, applyMoveOnBoard, legalTargets, legalMoves };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.QiRandomXiangqi = api;
})(globalThis);
