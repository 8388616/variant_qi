'use strict';

// 只在单实例正常停服/启动时访问。快照含私密棋局，不经 public 或网络协议传输。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WeiqiSuperkoHistory, gridGraphWeiqiScoringOps, qiMatchTimeControl } = require('./common');
const localPlay = require('./qi-local-play');
const matches = require('./qi-match-records');
const filename = path.resolve(process.env.ROOM_SNAPSHOT_FILE || path.join(__dirname, 'data', 'room-snapshots.json'));
const RECONNECT_MS = 30000;

// 只保存数据。游戏实例、挂载的协议方法、引擎、连接和定时器都由新进程重建。
const transient = new Set([
    'room', 'hostWs', '_clockInterval', 'countdownTimer', 'aiTimer', '_timer',
    '_model', 'topology', '_aiSession', '_aiAcquiring', 'katagoAvailable',
    'pendingUndo', 'pendingDraw', 'pendingEnd', 'pendingNewGame', '_qiNewGameRequest', 'pendingScore', 'scoreProposalData'
]);

function stateOf(room, now) {
    const g = room.gameLogic;
    const data = Object.create(null);
    for (const [key, value] of Object.entries(g)) {
        if (typeof value === 'function' || value instanceof WeakMap || transient.has(key) || key.startsWith('_qiKatago')) continue;
        if (key === 'rules' && room.gameType === 'custom-weiqi') continue;
        if (key === 'players' && room.gameType === 'dfw') continue;
        if (key === 'seats' && room.gameType === 'dfw') continue;
        data[key] = value;
    }
    // 协商中的数点/悔棋等弹窗依赖旧连接，取消弹窗不能留下暂停的时钟。
    if (g.tcClock?.timed && !g.gameOver) {
        const clock = data.tcClock = { ...g.tcClock, player1: { ...g.tcClock.player1 }, player2: { ...g.tcClock.player2 } };
        qiMatchTimeControl.drain(clock, now);
        if (g.pendingScore && clock.pauseCount) clock.pauseCount--;
        if (room.reconnectClock === g.tcClock && clock.pauseCount) clock.pauseCount--;
    }
    if (room.gameType === 'real-time-weiqi' && g.sharedClock && !g.gameOver) {
        const clock = data.sharedClock = { ...g.sharedClock };
        if (!clock.pauseCount) clock.remainingMs = Math.max(0, clock.remainingMs - Math.max(0, now - clock.lastUpdateMs));
        clock.pauseCount = 0;
        clock.lastUpdateMs = now;
    }
    return data;
}

function userOf(client) {
    const user = client?.auth?.user;
    return user ? { id: user.id, username: user.username } : null;
}

function snapshot(room, now) {
    const g = room.gameLogic;
    const seats = [];
    function seat(client, slot, dfw) {
        if (!client) return;
        seats.push({ slot, dfw, host: g.hostWs === client, user: userOf(client),
            proof: client._qiReconnectHash, join: client._chatJoinNo, no: client._chatSeatNo });
    }
    if (room.localPlay) seat(room.localPlay.client, 'local');
    else for (const [client, slot] of room.players) seat(client, slot);
    if (room.gameType === 'dfw') {
        for (const [client, info] of g.players) if (info.seat >= 0) seat(client, null, info);
    }
    const { roomId, gameType, passwordHash, maxPlayers, chatLog, chatJoinCounter, chatSeatCounter,
        reservedSeats, _match, _accountImported, _importedPlayers, _qiRatingSubGameId } = room;
    const user = room.localPlay?.user;
    return {
        roomId, gameType, destroyAt: room.destroyAt, passwordHash, maxPlayers, seats,
        local: room.localPlay ? { user: user ? { id: user.id, username: user.username } : null,
            host: room.players.get(g.hostWs) } : null,
        room: { chatLog, chatJoinCounter, chatSeatCounter, reservedSeats, _match, _accountImported,
            _importedPlayers, _qiRatingSubGameId, recordTree: room.recordTree ?
                { ...room.recordTree, cache: new Map() } : null },
        topology: g.topology && { edges: g.topology.edges, cuts: g.topology.cutEdges },
        logic: stateOf(room, now)
    };
}

// 保留 Map、Set、禁全同历史和棋盘数组的语义。转义用户数据中的同名标记。
function encode(key, value) {
    if (!value || typeof value !== 'object') {
        if (typeof value === 'number' && !Number.isFinite(value)) return { $qi: 'number', v: String(value) };
        return value;
    }
    if (typeof value.send === 'function' || value instanceof Promise || value.constructor?.name === 'Timeout') return null;
    // 数组自身的非枚举属性不会被 JSON 保留（缓提的待提子、镜子的多处落点）。
    if (Array.isArray(value) && (value.pendingCaptures || value.moveMarkers))
        return { $qi: 'board', v: value.slice(), pendingCaptures: value.pendingCaptures, moveMarkers: value.moveMarkers };
    if (value instanceof WeiqiSuperkoHistory) return { $qi: 'ko', v: value.positions };
    if (value instanceof Set) return { $qi: 'set', v: [...value] };
    if (value instanceof Map) return { $qi: 'map', v: [...value] };
    if (value instanceof Uint8Array) return { $qi: 'bytes', v: [...value] };
    if (Object.hasOwn(value, '$qi')) return { $qi: 'object', v: Object.entries(value) };
    return value;
}

function decode(key, obj) {
    if (!obj || typeof obj !== 'object') return obj;
    switch (obj.$qi) {
        case 'board':
            if (obj.pendingCaptures) Object.defineProperty(obj.v, 'pendingCaptures',
                { value: obj.pendingCaptures, writable: true, configurable: true });
            if (obj.moveMarkers) Object.defineProperty(obj.v, 'moveMarkers', { value: obj.moveMarkers });
            return obj.v;
        case 'ko': return new SavedPositions(obj.v);
        case 'set': return new Set(obj.v);
        case 'map': return new Map(obj.v);
        case 'bytes': return Uint8Array.from(obj.v);
        case 'number': return Number(obj.v);
        case 'object': return Object.fromEntries(obj.v);
        default: return obj;
    }
}
class SavedPositions {
    constructor(positions) { this.positions = positions; }
}

function restoreLogic(room, saved) {
    const g = room.gameLogic;
    const data = saved.logic;
    if (g._model && g._buildBoard) {
        g.boardLanes = data.boardLanes;
        if (data.subGameId) g.subGameId = data.subGameId;
        g._buildBoard();
    }
    for (const [key, value] of Object.entries(data)) {
        if (key === '__proto__' || key === 'room' || typeof g[key] === 'function') continue;
        g[key] = value;
    }
    if (saved.topology) {
        const { createTopology } = require('./games/directed-weiqi');
        g.topology = createTopology(g.boardSize, saved.topology.edges, gridGraphWeiqiScoringOps, saved.topology.cuts);
    }
    if (room.gameType === 'custom-weiqi') g.rules = new g.rules.constructor(g.boardSize, g.config);
    for (const [key, value] of Object.entries(g)) {
        if (!(value instanceof SavedPositions)) continue;
        const history = new WeiqiSuperkoHistory(g);
        for (const position of value.positions) history.append(position);
        g[key] = history;
    }
    if (room.gameType === 'choice-weiqi') {
        g._engineSyncedMoves = 0;
        g._engineDirty = true;
    }
}

// 账号始终由现有会话验证。游客只凭原页面持有的随机值，在短暂的重连期内取回座位。
function proof(token) {
    if (typeof token === 'string' && /^[a-f0-9]{64}$/.test(token))
        return crypto.createHash('sha256').update(token).digest('hex');
}

function bindSeat(room, entry, client, previous) {
    const g = room.gameLogic;
    const { slot, dfw, host } = entry;
    if (dfw) {
        if (previous) g.players.delete(previous);
        g.players.set(client, dfw);
        g.seats[dfw.seat] = client;
        if (!previous) room.observers.add(client);
        else room.observers.delete(previous);
    } else if (slot === 'local') {
        room.localPlay.client = client;
        client._qiLocalPlay = room.localPlay;
    } else {
        if (previous) room.players.delete(previous);
        room.players.set(client, slot);
        room.slotOccupancy.set(slot, client);
        const participant = g.players instanceof Map && g.players.get(slot);
        if (participant && 'ws' in participant) participant.ws = client;
    }
    if (host) g.hostWs = client;
}

function resumeClock(room) {
    // 一方先行动可提前恢复计时，但不能取消其他座位的到期清理。
    if (!room.returningSeats?.size) {
        clearTimeout(room.reconnectTimer);
        room.reconnectTimer = null;
    }
    const clock = room.reconnectClock;
    room.reconnectClock = null;
    if (!clock || room.retired) return;
    const g = room.gameLogic;
    if (clock === g.tcClock) qiMatchTimeControl.setPaused(clock, false);
    else if (clock === g.sharedClock) g._sharedPause(-1);
    else return;
    g._broadcastClock?.();
}

function restoreSeats(room, saved, detach) {
    if (saved.local) localPlay.restore(room, saved.local);
    if (!saved.seats.length) return;
    // 仅在此次重连期间保留占位；未回来的玩家随后走原来的离房流程。
    room.returningSeats = new Map();
    for (const entry of saved.seats) {
        const client = { room, readyState: 1, send() {}, _qiReturning: true,
            auth: entry.user ? { user: entry.user } : null, _qiReconnectHash: entry.proof,
            _chatJoinNo: entry.join, _chatSeatNo: entry.no };
        room.returningSeats.set(client, entry);
        bindSeat(room, entry, client);
    }
    room.reconnectTimer = setTimeout(() => {
        const absent = [...room.returningSeats.keys()];
        room.returningSeats.clear();
        for (const client of absent) detach(client);
        resumeClock(room);
        room.syncSwitchState();
    }, RECONNECT_MS);
}

function rejoin(room, ws, token, sendJoined) {
    if (token !== undefined) ws._qiReconnectHash = proof(token);
    if (!room.returningSeats?.size) return false;
    for (const [previous, entry] of room.returningSeats) {
        if (entry.user ? String(entry.user.id) !== String(ws.auth?.user?.id)
            : !entry.proof || entry.proof !== ws._qiReconnectHash) continue;
        room.returningSeats.delete(previous);
        room.observers.delete(ws);
        ws._chatJoinNo = entry.join;
        ws._chatSeatNo = entry.no;
        const g = room.gameLogic;
        if (entry.slot === 'local') {
            room.localPlay.client = null;
            room.addObserver(ws);
            localPlay.resume(room, ws, sendJoined);
        } else {
            bindSeat(room, entry, ws, previous);
            if (entry.dfw) room.addObserver(ws);
            sendJoined(entry.slot);
            if (g.tcNego) g._qiResendNegotiationUi?.(ws);
            if (g.settingsNego?.waitingSlot === entry.slot && room.gameType === 'versus-minesweeper') {
                if (g.settingsNego.phase === 'respond') g._sendRespondSettings(entry.slot, g.settingsNego.proposal);
                else ws.send(JSON.stringify({ type: 'settingsNegotiation', mode: 'propose', defaults: {
                    mineCount: g.mineCount, buryMinutes: g.buryMinutes, sweepMinutes: g.sweepMinutes, boardSize: g.boardSize
                } }));
            }
            if (g.computerSlot) g.resumeComputerGame?.(ws);
        }
        if (g.aiCandidatesEnabled && !g.gameOver) g._warmAiCandidates?.(ws, true);
        if (!room.returningSeats.size) resumeClock(room);
        return true;
    }
    return false;
}

function restartTimers(room, savedAt) {
    const g = room.gameLogic;
    const now = Date.now();
    const offline = Math.max(0, now - savedAt);
    if (g.tcClock?.timed && g.matchStarted && !g.gameOver) {
        g.tcClock.lastUpdateMs = now;
        if (room.returningSeats?.size) {
            room.reconnectClock = g.tcClock;
            qiMatchTimeControl.setPaused(g.tcClock, true);
        }
        g._startClockTicker();
    }
    // 几个非标准玩法各有自己的阶段计时器。
    if (room.gameType === 'real-time-weiqi' && g.sharedClock && !g.gameOver) {
        g.sharedClock.lastUpdateMs = now;
        if (room.returningSeats?.size) {
            room.reconnectClock = g.sharedClock;
            g._sharedPause(1);
        }
        g._startClockTicker();
    } else if (room.gameType === 'guess-number') {
        for (const slot of Object.keys(g.deadline)) if (g.deadline[slot] != null) g.deadline[slot] += offline;
        g._armTimer();
    } else if (room.gameType === 'versus-schulte-grid' && g.phase === 'countdown') {
        g.countdownTimer = setTimeout(() => g._beginPlay(), 3000);
    } else if (room.gameType === 'speed-minesweeper') {
        if (g.matchStartAt) g.matchStartAt += offline;
        for (const p of g.players.values()) {
            const b = p.board;
            if (!b || b.finished) continue;
            if (b.personalStartAt) b.personalStartAt += offline;
            if (b.roundEnteredAt) b.roundEnteredAt += offline;
            if (b.failed) g._enterNextRound(p);
        }
    } else if (room.gameType === 'super-24' && g.roundClock && g.phase === 'playing') {
        const clock = g.roundClock;
        clock.lastUpdateMs += offline;
        clock.endMs += offline;
        g._startRoundClock();
        g.roundClock = clock;
    } else if (room.gameType === 'versus-minesweeper' && g.sharedClock?.running && !g.gameOver) {
        const clock = g.sharedClock;
        clock.lastUpdateMs += offline;
        g._startPhaseClock(clock.totalMs, clock.label);
        g.sharedClock = clock;
    } else if (room.gameType === 'dfw' && g.phase === 'playing') {
        if (g.roundPhase === 'rolling') g._scheduleAiDiceReady();
        else if (g._isMovementPhase()) g._scheduleAiMoveReady();
        else if (g.roundPhase === 'choosing' && g.actionDeadline) {
            g.actionDeadline += offline;
            g.aiTimer = setTimeout(() => g._resolveUnchosenActions(), Math.max(0, g.actionDeadline - now));
        }
    }
}

function save(rooms) {
    const savedAt = Date.now();
    const tmp = filename + '.' + process.pid + '.tmp';
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    const fd = fs.openSync(tmp, 'wx', 0o600);
    let count = 0;
    let errors = 0;
    try {
        const header = JSON.stringify({ version: 1, savedAt, pending: matches.snapshotPending() });
        fs.writeFileSync(fd, header.slice(0, -1) + ',"rooms":[');
        for (const group of Object.values(rooms)) {
            for (const room of Object.values(group)) {
                if (room.retired) continue;
                let json;
                try { json = JSON.stringify(snapshot(room, savedAt), encode); }
                catch (e) {
                    errors++;
                    console.error('[rooms] 无法保存', room.roomId, room.gameType, e.message);
                    continue;
                }
                fs.writeFileSync(fd, (count ? ',' : '') + json);
                count++;
            }
        }
        fs.writeFileSync(fd, ']}');
        fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, filename);
    console.info('[rooms] 重启快照已保存', { count, errors });
}

function restore(rooms, create, detach) {
    if (!fs.existsSync(filename)) return;
    let count = 0, expired = 0, errors = 0;
    try {
        const state = JSON.parse(fs.readFileSync(filename, 'utf8'), decode);
        if (state.version !== 1 || !Number.isFinite(state.savedAt) || !Array.isArray(state.rooms))
            throw new Error('无法识别的快照版本');
        matches.restorePending(state.pending);
        for (const saved of state.rooms) {
            const { gameType, roomId, destroyAt } = saved;
            if (destroyAt && destroyAt <= Date.now()) { expired++; continue; }
            let room;
            try {
                if (!/^\d{4}$/.test(roomId) || !/^[a-zA-Z0-9_-]+$/.test(gameType) || gameType in Object.prototype)
                    throw new Error('无效房间');
                room = create(saved);
                Object.assign(room, saved.room);
                restoreLogic(room, saved);
                restoreSeats(room, saved, detach);
                restartTimers(room, state.savedAt);
                (rooms[gameType] ||= {})[roomId] = room;
                room.scheduleDestruction(destroyAt);
                matches.resume(room);
                count++;
            } catch (e) {
                if (room) {
                    clearTimeout(room.reconnectTimer);
                    clearInterval(room.gameLogic?._clockInterval);
                    room.clearDestroyTimer();
                    if (rooms[gameType]) delete rooms[gameType][roomId];
                }
                errors++;
                console.error('[rooms] 无法恢复', roomId, gameType, e.message);
            }
        }
        console.info('[rooms] 重启快照已恢复', { count, expired, errors });
    } catch (e) {
        errors++;
        console.error('[rooms] 读取重启快照失败', e.message);
    }
    // 一次性消费，之后意外崩溃也不能回滚到更早的局面。异常文件保留供手动检查。
    if (errors) fs.renameSync(filename, filename + '.failed-' + Date.now());
    else fs.unlinkSync(filename);
}

module.exports = { save, restore, rejoin, resumeClock };
