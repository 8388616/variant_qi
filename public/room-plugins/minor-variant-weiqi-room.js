window.RoomPlugins = window.RoomPlugins || {};
(function () {
'use strict';

const GAME_ID = 'minor-variant-weiqi';
const SIMULTANEOUS = 'simultaneous-capture-weiqi';
const DELAYED = 'delayed-refill-weiqi';
const NAMES = new Map([[SIMULTANEOUS, '同提围棋'], [DELAYED, '缓填围棋']]);

// 必须先找齐所有无气棋块，再统一清除。扫描全盘也能处理编辑开局已有的无气棋块。
function simultaneousCapture(before, row, col, color) {
    if (before[row]?.[col] !== 0) return null;
    const board = before.map(line => line.slice());
    board[row][col] = color;
    const n = board.length;
    const seen = new Uint8Array(n * n);
    const dead = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        const stone = board[r][c];
        const start = r * n + c;
        if (!stone || seen[start]) continue;
        const group = [start];
        seen[start] = 1;
        let alive = false;
        function visit(y, x) {
            const value = board[y]?.[x];
            if (value === 0) alive = true;
            const i = y * n + x;
            if (value !== stone || seen[i]) return;
            seen[i] = 1;
            group.push(i);
        }
        for (let i = 0; i < group.length; i++) {
            const y = Math.floor(group[i] / n), x = group[i] % n;
            visit(y - 1, x);
            visit(y + 1, x);
            visit(y, x - 1);
            visit(y, x + 1);
        }
        if (!alive) dead.push(...group);
    }
    for (const i of dead) board[Math.floor(i / n)][i % n] = 0;
    return board;
}

// 只禁上一手刚被提空的点。自杀时还要计入刚落下又被提的那颗子。
function removedAt(previous, current, last, row, col) {
    return current[row]?.[col] === 0 && (!!previous?.[row]?.[col] ||
        (last?.row === row && last.col === col));
}

const base = () => window.RoomPlugins.weiqi;
const rules = new Map([
    [SIMULTANEOUS, '基本规则同围棋。<br /><br />落子后，同时判定双方的提子，同时提掉没有气的棋子。<br /><br />'],
    [DELAYED, '基本规则同围棋。<br /><br />上一手提子后的所有格点均不可落子。<br /><br />']
]);
function description(id) {
    return rules.get(id);
}

function priorBoard(ps) {
    if (ps.tryPlayMode) {
        if (ps.tryPlayStep) return ps.tryPlayBoards[ps.tryPlayStep - 1];
        return ps.tryPlayFromLive ? ps.liveReplayBoards[ps.tryPlayFromLiveStep - 1]
            : ps.replayBoards[ps.tryPlayBaseStep - 1];
    }
    return ps.replayMode ? ps.replayBoards[ps.replayStep - 1] : ps.liveReplayBoards[ps.liveViewStep - 1];
}

function createVariant(ps) {
    const select = document.getElementById('subGameSelect');
    select.replaceChildren(...Array.from(NAMES, ([id, name]) => new Option(name, id)));
    select.style.display = 'inline-block';

    function useRule(id) {
        ps.subGameId = id;
        select.value = id;
        window.QiRoomGameSwitcher?.syncSettingsSelect(select);
        document.getElementById('rulesTitle').textContent = NAMES.get(id);
        document.getElementById('rulesBody').innerHTML = description(id);
    }
    select.addEventListener('change', () => {
        const next = select.value;
        select.value = ps.subGameId;
        if (next !== ps.subGameId && NAMES.has(next) && ps.ws?.readyState === 1)
            ps.ws.send(JSON.stringify({ type: 'setSubGame', subGameId: next }));
    });
    useRule(SIMULTANEOUS);

    function blocked(row, col) {
        if (ps.subGameId !== DELAYED || ps.editModeEnabled || !ps.lastMoveMarkers?.length) return false;
        return removedAt(priorBoard(ps), ps.board, ps.lastMoveMarkers[0], row, col);
    }

    return {
        beforeMessage(state, page) {
            if (!NAMES.has(state.subGameId) || state.subGameId === ps.subGameId) return;
            if (ps.tryPlayMode) page.exitTryPlay();
            if (ps.replayMode) page.exitReplayMode();
            page.clearEditModeUi();
            ps.liveOpeningBoard = null;
            ps.liveReplayBoards = [];
            ps.userBoardMarks = Object.create(null);
            ps.userStoneMarks = Object.create(null);
            page.clearMobileMovePreview();
            useRule(state.subGameId);
        },
        downloadRecord: data => QiSquareWeiqiCanvas.downloadWeiqiJsonRecord(data, NAMES.get(ps.subGameId)),
        runtime: {
            // 回放只重建已校验的棋盘。实战与试下按当前浏览的手数检查禁点。
            tryPlaceStone(board, row, col, color) {
                if (ps.subGameId === SIMULTANEOUS) return simultaneousCapture(board, row, col, color);
                return QiWeiqiSquarePageRuntime.tryPlaceStoneNLiberty(board, row, col, color,
                    board.length, QiSquareWeiqiCanvas.deepCopyBoard, 1);
            },
            canPlaceAt(row, col) { return ps.board[row]?.[col] === 0 && !blocked(row, col); },
            drawCandidates(ctx, cell) {
                if (ps.subGameId !== DELAYED || ps.editModeEnabled || ps.showEstimateActive
                    || !ps.lastMoveMarkers?.length || !priorBoard(ps)) return;
                ctx.save();
                ctx.strokeStyle = '#b53325';
                ctx.lineWidth = Math.max(1.5, cell * .06);
                ctx.lineCap = 'round';
                // 显示被提子的序号时，禁点符号让出中央。
                const off = ps.showMoveNumbers ? cell * .29 : 0;
                const half = cell * (ps.showMoveNumbers ? .095 : .16);
                ctx.beginPath();
                for (let r = 0; r < ps.BOARD_SIZE; r++) for (let c = 0; c < ps.BOARD_SIZE; c++) {
                    if (!blocked(r, c)) continue;
                    const x = ps.PADDING + c * cell + off;
                    const y = ps.PADDING + (ps.BOARD_SIZE - 1 - r) * cell + off;
                    ctx.moveTo(x - half, y - half);
                    ctx.lineTo(x + half, y + half);
                    ctx.moveTo(x + half, y - half);
                    ctx.lineTo(x - half, y + half);
                }
                ctx.stroke();
                ctx.restore();
            }
        }
    };
}

window.RoomPlugins[GAME_ID] = {
    shell: {
        title: '小改动围棋', recordDownloadPrefix: '小改动围棋',
        scripts: ['/qi/room-plugins/weiqi-room.js'],
        rulesHtml: description(SIMULTANEOUS),
        defaultKomiText: '黑贴白3.5点', boardSizeMin: 7, boardSizeMax: 21, defaultBoardSize: 19,
        minLib: 1, standardWeiqiMatchTime: true, useBenson: true,
        get features() { return base().shell.features; },
        get editTools() { return base().shell.editTools; }
    },
    mount(ctx) { base().mount({ ...ctx, createVariant }); }
};
})();
