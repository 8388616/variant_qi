'use strict';

// 按当时的座位视野重建各手，不能使用后来因显形被回写的 move.invisible。
// 声呐和雷达共用前六个字段，雷达只追加己方棋子上的测距读数。
module.exports = function buildSeatFrames(game, rejections, { denied = [], forEndCheck = false } = {}) {
    const slot = game.computerSlot;
    if (slot !== 'player1' && slot !== 'player2') throw new Error('缺少电脑座位');
    const me = slot === 'player1' ? 1 : 2;
    const frames = [];
    // d<格点> 属于下一手尝试前的私有反馈，不占手数，也不能随棋谱广播。
    const rejectionsAt = hand => {
        const feedback = rejections[hand];
        return feedback?.slot === slot ? feedback.points : [];
    };
    const cache = game._qiKatagoViewFrames ??= new WeakMap();
    for (let hand = 0; hand <= game.moveCoords.length; hand++) {
        if (hand) for (const index of rejectionsAt(hand - 1)) frames.push('d' + index);
        const board = hand ? game.historyBoards[hand - 1] : game.openingBoard;
        const inv = hand ? game.historyInvisible[hand - 1] : null;
        const plain = game.plainWeiqiStartHand != null && hand >= game.plainWeiqiStartHand - 1;
        const cached = cache.get(board);
        if (cached && cached.slot === slot && cached.inv === inv && cached.plain === plain) {
            frames.push(cached.frame);
            continue;
        }
        const hidden = inv || game.emptyInvisible();
        const view = game.buildViewBoardFromState(board, hidden, slot, false);
        const counts = game.countInvisibleOn(board, hidden);
        const mine = me === 1 ? counts.black : counts.white;
        const theirs = me === 1 ? counts.white : counts.black;
        // 与 GTP 坐标换算一致，网站 row=0 对应引擎首行。
        let cells = '';
        for (let r = 0; r < game.boardSize; r++) {
            for (let c = 0; c < game.boardSize; c++) {
                const v = view[r][c];
                if (!v) cells += '0';
                else if (hidden[r][c]) cells += v === me ? '1' : '2';
                else cells += v === me ? '3' : '4';
            }
        }
        const move = game.moveCoords[hand - 1];
        let event = 's', index = -1;
        if (move?.reason === 'hitInvisible') {
            event = 'h';
            index = move.revealRow * game.boardSize + move.revealCol;
        } else if (move?.type === 'pass') {
            event = 'p';
        } else if (move) {
            if (move.player === slot) event = 'm';
            else event = view[move.row][move.col] === 3 - me ? 'o' : 'u';
            if (event !== 'u') index = move.row * game.boardSize + move.col;
        }
        const fields = [event, index, mine, theirs, Number(plain), cells];
        if (game.katagoRadarDistances) fields.push(game.katagoRadarDistances(board, hidden, slot, me));
        const frame = fields.join(':');
        cache.set(board, { slot, inv, plain, frame });
        frames.push(frame);
    }
    if (forEndCheck && game.currentPlayer !== me) {
        // 引擎按搜索方和手数反推先手。人类申请数点时，仅在查询中假设其虚着。
        frames.push('p:-1:' + frames.at(-1).split(':').slice(2).join(':'));
    } else {
        const pending = new Set([...rejectionsAt(game.moveCoords.length), ...denied]);
        for (const index of pending) frames.push('d' + index);
    }
    return frames.join(' ');
};
