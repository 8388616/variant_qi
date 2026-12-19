window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins["fog-halma"] = {
    shell: {
        title: "迷雾跳达棋",
        scripts: ["/qi/room-plugins/halma-room.js", "/qi/assets/board/fog.js"],
        rulesHtml: "白方先行。先将己方全部棋子移入对角目标区的一方获胜。<br /><br />"
            + "<strong>视野</strong>：每枚己方棋子照亮以它为中心的 3×3 区域。观战者只能看到双方视野的交集。<br /><br />"
            + "<strong>步行与跳行</strong>：可沿直线或斜线走一格，或跳过紧邻的一枚棋子至其后的空格。单步或单跳进入目标区时，若落点有对方棋子，可与其交换位置。<br /><br />"
            + "<strong>试跳</strong>：仅提示视野内的落点。可点击雾中的格子试跳。首跳失败视为虚着。<br /><br />"
            + "<strong>连跳</strong>：每跳一次更新视野，不得重复经过落点或跳回起点。点击当前棋子可结束连跳。中途试跳失败，停在上次成功落点并换手。连跳中不能交换。<br /><br />"
            + "同一局面出现三次或双方连续虚着，和棋。",
        defaultKomiText: "白先",
        boardSizeMin: 8, boardSizeMax: 19, defaultBoardSize: 12,
        boardSizeValues: Array.from({ length: 12 }, (_, i) => i + 8),
        recordDownloadPrefix: "迷雾跳达棋",
        standardWeiqiMatchTime: true,
        features: { woodTexture: true, xiangqi: true, chess: true, allowPass: true }
    },
    mount(ctx) {
        window.RoomPlugins.halma.mount({ ...ctx, createFog: createHalmaFog });

        function createHalmaFog(ps, R, canvas, redraw, size) {
            const draw = QiBoardFog.create(canvas, redraw);
            let animateMask = null;
            let chain = null;
            const live = () => !ps.replayMode && !ps.tryPlayMode && ps.liveFollowLatest && !ps.gameOver;
            const jumping = () => live() && !!chain;
            const active = () => !ps.replayMode && !ps.tryPlayMode && !ps.gameOver && !!ps.fogMask;

            function sync(state) {
                chain = state.chain || null;
                if (state.fogCleared || !state.fogMask) {
                    ps.fogMask = null;
                    return false;
                }
                const step = state.numberOfHands - 1;
                const snapshot = (view, index) => ({
                    board: view.board, fogMask: view.fogMask, lastMove: view.lastMove,
                    sideToMove: index % 2 ? 'black' : 'white'
                });
                // 只在进房、换座和悔棋等全量同步时重建。逐跳临时盘不写进手数历史。
                if (state.fogHistory) ps.liveSnapshots = state.fogHistory.map(snapshot);
                else if (!chain) {
                    if (!step) ps.liveSnapshots = [];
                    ps.liveSnapshots[step] = snapshot(state, step);
                    ps.liveSnapshots.length = step + 1;
                }
                ps.moveHistory = Array(step).fill(null);
                if (!step || ps.liveViewStep >= step) ps.liveFollowLatest = true;
                ps.fogMask = state.fogMask;
                if (live() && (state.action === 'move' || state.action === 'jump')) animateMask = ps.fogMask;
                return true;
            }

            function paint(x, y, cell, flipped, grid) {
                const span = ps.boardSize * cell;
                draw(ps.fogMask, {
                    width: size, left: x, top: y, cell, flipped, slot: ps.mySlot,
                    clip: [x, y, span, span], animate: ps.fogMask === animateMask, grid
                });
                animateMask = null;
            }

            // 候选点只从可见盘推导；不可见的跳点保留点击命中，但绝不画提示。
            function targets(row, col) {
                const n = ps.boardSize, board = ps.board, side = ps.sideToMove;
                const moves = [];
                for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
                    if (!dr && !dc) continue;
                    const r = row + dr, c = col + dc;
                    if (!R.inBounds(n, r, c)) continue;
                    const occupied = !!board[r][c];
                    for (const distance of [1, 2]) {
                        if (distance === 1 ? jumping() : !occupied) continue;
                        const y = row + distance * dr, x = col + distance * dc;
                        if (!R.inBounds(n, y, x)) continue;
                        if (jumping() && ((chain.from.row === y && chain.from.col === x) ||
                            chain.path.some(p => p.row === y && p.col === x))) continue;
                        const swap = !!board[y][x];
                        if (swap && (jumping() || R.pieceSide(board[y][x], n) === side || !R.isTargetCell(n, side, y, x))) continue;
                        moves.push({ from: { row, col }, to: { row: y, col: x }, swap, hidden: ps.fogMask[y][x] });
                    }
                }
                return moves;
            }

            function restoreChain(refresh) {
                if (!jumping()) return;
                ps.selectedRow = chain.to.row;
                ps.selectedCol = chain.to.col;
                refresh();
            }

            return { sync, paint, active, targets, jumping, restoreChain };
        }
    }
};
