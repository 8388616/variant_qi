/**
 * 统一房间页脚本
 * 1. 消息框（房间页样式）
 * 2. 房间 WebSocket / 消息绑定 / 限时（QiBoardRoomClient）
 * 3. 方格棋盘绘制与几何（QiSquareWeiqiCanvas）
 * 4. 方格页运行时（QiWeiqiSquarePageRuntime）
 * 5. 房间壳 boot（棋种配置在各 *-room.js 的 shell 字段）
 */

/* ========== 1. 消息框 ========== */
(function () {
    'use strict';

    const DEFAULTS = {
        alertTitle: '提示',
        confirmTitle: '确认',
        okText: '确认',
        cancelText: '取消',
        yesText: '是',
        noText: '否'
    };
    const queue = [];
    let active = false;
    let ui = null;

    function normalize(type, message, options) {
        const o = options || {};
        const useYesNo = o.buttons === 'yesNo' || o.choice === 'yesNo';
        return {
            type: type === 'confirm' ? 'confirm' : 'alert',
            title: o.title || (type === 'confirm' ? DEFAULTS.confirmTitle : DEFAULTS.alertTitle),
            message: message == null ? '' : String(message),
            okText: o.okText || o.confirmText || (useYesNo ? DEFAULTS.yesText : DEFAULTS.okText),
            cancelText: o.cancelText || o.noText || (useYesNo ? DEFAULTS.noText : DEFAULTS.cancelText),
            // 可选的第三个按钮（「导出棋谱」里的 JSON/SGF 二选一）：给了 extraText 才显示，点击 resolve('extra')
            extraText: o.extraText ? String(o.extraText) : null
        };
    }

    function ensureUi() {
        if (ui) return ui;
        document.querySelectorAll('.qi-message-modal').forEach((el) => {
            el.style.display = 'none';
            el.setAttribute('aria-hidden', 'true');
        });
        const wrap = document.createElement('div');
        wrap.className = 'qi-room-msg-modal';
        wrap.setAttribute('aria-hidden', 'true');
        wrap.style.display = 'none';
        wrap.innerHTML =
            '<div class="qi-room-msg-dialog" role="dialog" aria-modal="true" aria-labelledby="qiRoomMsgTitle">' +
            '<h3 class="qi-room-msg-title" id="qiRoomMsgTitle"></h3>' +
            '<div class="qi-room-msg-text" id="qiRoomMsgText"></div>' +
            '<div class="qi-room-msg-footer">' +
            '<button type="button" class="qi-room-msg-btn" id="qiRoomMsgOk"></button>' +
            '<button type="button" class="qi-room-msg-btn" id="qiRoomMsgExtra"></button>' +
            '<button type="button" class="qi-room-msg-btn" id="qiRoomMsgCancel"></button>' +
            '</div></div>';
        document.body.appendChild(wrap);
        ui = {
            wrap,
            title: wrap.querySelector('#qiRoomMsgTitle'),
            text: wrap.querySelector('#qiRoomMsgText'),
            ok: wrap.querySelector('#qiRoomMsgOk'),
            extra: wrap.querySelector('#qiRoomMsgExtra'),
            cancel: wrap.querySelector('#qiRoomMsgCancel')
        };
        return ui;
    }

    function closeCurrent(result) {
        const item = queue.shift();
        const box = ensureUi();
        box.wrap.classList.remove('is-open');
        box.wrap.style.display = 'none';
        box.wrap.setAttribute('aria-hidden', 'true');
        active = false;
        if (item) item.resolve(result === 'extra' ? 'extra' : !!result);
        setTimeout(showNext, 0);
    }

    function showNext() {
        if (active || queue.length === 0) return;
        active = true;
        const item = queue[0];
        const box = ensureUi();
        box.title.textContent = item.title;
        box.text.textContent = item.message;
        box.ok.textContent = item.okText;
        box.cancel.textContent = item.cancelText;
        box.cancel.style.display = item.type === 'confirm' ? '' : 'none';
        if (box.extra) {
            box.extra.textContent = item.extraText || '';
            box.extra.style.display = item.extraText ? '' : 'none';
        }
        box.wrap.classList.add('is-open');
        box.wrap.style.display = 'flex';
        box.wrap.setAttribute('aria-hidden', 'false');
        box.ok.onclick = () => closeCurrent(true);
        if (box.extra) box.extra.onclick = () => closeCurrent('extra');
        box.cancel.onclick = () => closeCurrent(false);
        box.wrap.onclick = (e) => {
            if (e.target === box.wrap && item.type === 'confirm') closeCurrent(false);
        };
        box.wrap.onkeydown = (e) => {
            if (e.key === 'Escape') closeCurrent(item.type !== 'confirm');
            if (e.key === 'Enter') closeCurrent(true);
        };
        setTimeout(() => box.ok.focus(), 0);
    }

    function showMessage(type, message, options) {
        if (!document.body) return Promise.resolve(type !== 'confirm');
        const item = normalize(type, message, options);
        return new Promise((resolve) => {
            queue.push({ ...item, resolve });
            showNext();
        });
    }

    const api = {
        qiAlert(message, options) { return showMessage('alert', message, options); },
        confirm(message, options) { return showMessage('confirm', message, options); },
        ask(message, options) {
            return showMessage('confirm', message, { ...(options || {}), buttons: 'yesNo' });
        }
    };
    window.QiMessageBox = api;
    window.qiAlert = api.qiAlert;
    window.qiConfirm = api.confirm;
    window.qiAsk = api.ask;
})();

/* ========== 2. 房间客户端（QiBoardRoomClient） ========== */
(function (global) {
    /** 房间页活跃 WebSocket；离开时统一 leave/close，避免服务端仍占座 */
    const activeRoomSockets = new Set();

    function setQiRoomLeaving(v) {
        const on = !!v;
        if (typeof window !== 'undefined') window.__qiRoomLeaving = on;
    }

    function qiRegisterRoomSocket(socket) {
        if (!socket) return socket;
        activeRoomSockets.add(socket);
        const drop = () => { activeRoomSockets.delete(socket); };
        socket.addEventListener('close', drop);
        socket.addEventListener('error', drop);
        return socket;
    }

    /** 主动离开房间：通知服务端并关闭连接；禁止随后自动重连 */
    function qiLeaveRoomIntentionally() {
        setQiRoomLeaving(true);
        const sockets = Array.from(activeRoomSockets);
        for (const s of sockets) {
            try {
                if (s.readyState === WebSocket.OPEN) {
                    s.send(JSON.stringify({ type: 'leave' }));
                }
            } catch (_) { /* ignore */ }
            try { s.close(); } catch (_) { /* ignore */ }
            activeRoomSockets.delete(s);
        }
    }

    function qiLeaveRoomAndGoLobby() {
        qiLeaveRoomIntentionally();
        window.location.href = '/qi';
    }

    // 笔迹只保留在本页，不进入对局消息和棋谱。各棋类仍按原方式重绘自己的棋盘。
    let penViewState;
    let boardPen;
    function initBoardPen() {
        const toggle = document.getElementById('boardPenToggle');
        if (!toggle || boardPen || global.__qiTsumego) return;
        const panel = document.getElementById('boardMarkPanel');
        const tools = document.getElementById('boardPenTools');
        const colors = tools.querySelectorAll('.board-pen-colors button');
        const undo = document.getElementById('boardPenUndo');
        const clear = document.getElementById('boardPenClear');
        const namespace = 'http://www.w3.org/2000/svg';
        const layers = [];
        const strokes = [];
        let active = false;
        let drawing = null;
        let color = colors[0];
        const panelTitle = panel.title;

        function updateActions() {
            undo.disabled = clear.disabled = !strokes.length;
        }

        function finishStroke() {
            if (!drawing) return;
            const { svg, id } = drawing;
            drawing = null;
            if (svg.hasPointerCapture(id)) svg.releasePointerCapture(id);
        }

        function addPoint(event) {
            const { line, inverse } = drawing;
            // 指针捕获期间可以拖出棋盘，SVG 自动裁剪越界部分。
            const p = line.ownerSVGElement.createSVGPoint();
            p.x = event.clientX;
            p.y = event.clientY;
            line.points.appendItem(p.matrixTransform(inverse));
        }

        function attachLayer(board) {
            const svg = document.createElementNS(namespace, 'svg');
            svg.classList.add('board-pen-layer');
            svg.setAttribute('aria-hidden', 'true');
            svg.setAttribute('preserveAspectRatio', 'none');
            board.after(svg);
            function fit() {
                Object.assign(svg.style, {
                    left: board.offsetLeft + 'px', top: board.offsetTop + 'px',
                    width: board.offsetWidth + 'px', height: board.offsetHeight + 'px'
                });
            }
            const observer = new ResizeObserver(fit);
            observer.observe(board);
            observer.observe(board.parentElement);
            fit();
            svg.addEventListener('contextmenu', e => e.preventDefault());
            svg.addEventListener('pointerdown', e => {
                if (!active || drawing || !e.isPrimary || (e.button !== 0 && e.button !== 2)) return;
                e.preventDefault();
                syncView();
                svg.setPointerCapture(e.pointerId);
                const line = document.createElementNS(namespace, 'polyline');
                line.setAttribute('stroke', color.style.getPropertyValue('--ink'));
                line.setAttribute('stroke-width', 3.5 / zoom());
                svg.appendChild(line);
                drawing = { id: e.pointerId, svg, line, inverse: svg.getScreenCTM().inverse() };
                addPoint(e);
                addPoint(e); // 单击也画出圆点
                strokes.push(line);
                updateActions();
            });
            svg.addEventListener('pointermove', e => {
                if (drawing?.id !== e.pointerId) return;
                const samples = e.getCoalescedEvents?.();
                if (samples?.length) samples.forEach(addPoint);
                else addPoint(e);
            });
            svg.addEventListener('pointerup', e => {
                if (drawing?.id !== e.pointerId) return;
                addPoint(e);
                finishStroke();
            });
            for (const type of ['pointercancel', 'lostpointercapture']) {
                svg.addEventListener(type, e => {
                    if (drawing?.id === e.pointerId) finishStroke();
                });
            }
            layers.push(svg);
        }

        // 与方格棋盘使用相同的逻辑坐标和视口，缩放、拖动时不重绘每一笔。
        const zoom = () => Math.min(10, Math.max(1, penViewState?.viewZoom || 1));
        function syncView() {
            const size = global.QiSquareWeiqiCanvas.DEFAULT_CANVAS_SIZE;
            const z = zoom();
            const side = size / z;
            const x = z > 1 ? penViewState.viewCenterX - side / 2 : 0;
            const y = z > 1 ? penViewState.viewCenterY - side / 2 : 0;
            const view = [x, y, side, side].join(' ');
            for (const svg of layers) {
                if (svg.getAttribute('viewBox') !== view) svg.setAttribute('viewBox', view);
            }
        }

        let pending = false;
        function scheduleView() {
            if (pending || !strokes.length || penViewState?.viewZoom == null) return;
            pending = true;
            requestAnimationFrame(() => {
                pending = false;
                syncView();
            });
        }

        function setActive(value) {
            finishStroke();
            active = value;
            if (active && !layers.length) {
                const boards = document.body.classList.contains('qi-room-dual-boards') ? ['boardA', 'boardB']
                    : document.body.classList.contains('qi-room-versus-ms') ? ['msGrid'] : ['goBoard'];
                for (const id of boards) attachLayer(document.getElementById(id));
                const container = document.getElementById('boardContainer');
                for (const type of ['wheel', 'input', 'pointermove', 'touchmove'])
                    container.addEventListener(type, scheduleView, { capture: true, passive: true });
            }
            if (active) syncView();
            for (const svg of layers) svg.classList.toggle('is-drawing', active);
            panel.classList.toggle('pen-active', active);
            panel.title = active ? '拖动画线，点击完成或按 Esc 退出画笔' : panelTitle;
            tools.hidden = !active;
            toggle.setAttribute('aria-pressed', String(active));
            toggle.title = active ? '退出画笔，保留笔迹' : '自由画笔';
            toggle.querySelector('span').textContent = active ? '完成' : '画笔';
        }

        function clearInk() {
            finishStroke();
            for (const svg of layers) svg.replaceChildren();
            strokes.length = 0;
            updateActions();
        }
        toggle.addEventListener('click', () => setActive(!active));
        for (const button of colors) button.addEventListener('click', () => {
            color.setAttribute('aria-pressed', 'false');
            color = button;
            color.setAttribute('aria-pressed', 'true');
        });
        undo.addEventListener('click', () => {
            finishStroke();
            strokes.pop()?.remove();
            updateActions();
        });
        clear.addEventListener('click', clearInk);
        function close() { if (active) setActive(false); }
        document.getElementById('boardMarkFoldBtn').addEventListener('click', close);
        document.getElementById('editModeCheckbox')?.addEventListener('change', close);
        document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
        window.addEventListener('blur', finishStroke);
        boardPen = {
            onMessage(type) {
                if (['newGameStarted', 'roomReset', 'subGameChanged', 'boardSizeChanged', 'importSuccess'].includes(type)) {
                    close();
                    clearInk();
                } else scheduleView();
            }
        };
    }

    function qiOpenRoomWebSocket(opts) {
        // 新连接表示仍在房间内（含断线重连），允许再次自动重连
        setQiRoomLeaving(false);
        const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = `${protocol}//${location.host}/qi/ws?game=${encodeURIComponent(opts.gameType)}&room=${encodeURIComponent(opts.roomId)}`;
        const socket = new WebSocket(url);
        qiRegisterRoomSocket(socket);
        socket.onopen = function () {
            socket.send(JSON.stringify({
                type: 'join',
                password: opts.roomPassword != null ? opts.roomPassword : null,
                requestedSlot: null
            }));
        };
        socket.onmessage = function (e) {
            const msg = JSON.parse(e.data);
            if (global.RoomChat && typeof global.RoomChat.consumeIncoming === 'function'
                && global.RoomChat.consumeIncoming(msg)) {
                return;
            }
            opts.onMessage(msg);
            boardPen?.onMessage(msg.type);
        };
        socket.onclose = opts.onClose;
        if (global.RoomChat && typeof global.RoomChat.setSocket === 'function') {
            global.RoomChat.setSocket(socket);
        }
        return socket;
    }

    /**
     * @typedef {object} WeiqiMessageCtx
     * @property {object} pageState 页面状态对象（如围棋页的 ps），供控制按钮与棋盘回调读写
     * @property {() => void} drawBoard
     * @property {() => void} exitTryPlay
     * @property {() => void} enterTryPlay
     * @property {(n:number) => void} setTryPlayStep
     * @property {(n:number) => void} setReplayStep
     * @property {(n:number) => void} setLiveViewStep
     * @property {string} roomId
     * @property {string} gameType
     * @property {() => WebSocket} getWs
     * @property {() => number} getBoardSize
     * @property {(n:number)=>void} setBoardSize
     * @property {() => number} getKomi
     * @property {(n:number)=>void} setKomi
     * @property {() => *} getBoard
     * @property {(b:*)=>void} setBoard
     * @property {() => *} getSlots
     * @property {(s:*)=>void} setSlots
     * @property {() => string|null} getMySlot
     * @property {(s:string|null)=>void} setMySlot
     * @property {() => boolean} getGameOver
     * @property {(v:boolean)=>void} setGameOver
     * @property {() => *} getWinner
     * @property {(w:*)=>void} setWinner
     * @property {() => boolean} getReplayMode
     * @property {() => boolean} getShowEstimateActive
     * @property {(v:boolean)=>void} setShowEstimateActive
     * @property {() => boolean} getWaitingScoreConfirm
     * @property {(v:boolean)=>void} setWaitingScoreConfirm
     * @property {() => boolean} getIRejected
     * @property {(v:boolean)=>void} setIRejected
     * @property {HTMLElement} colorStatus
     * @property {HTMLElement} scoreTitle
     * @property {HTMLElement} turnDisplay
     * @property {HTMLElement} labelBlack
     * @property {HTMLElement} labelWhite
     * @property {HTMLInputElement} radioBlack
     * @property {HTMLInputElement} radioWhite
     * @property {(state:any)=>void} syncState
     * @property {()=>void} updateBoardGeometry
     * @property {(n:number)=>*} initBoardArray
     * @property {()=>void} exitReplayMode
     * @property {()=>void} clearEstimate
     * @property {()=>void} hideScoreConfirm
     * @property {()=>void} showEstimate
     * @property {()=>void} clearMobileMovePreview
     * @property {(data:any)=>void} downloadRecord
     * @property {(data:any)=>void} enterReplayMode
     * @property {()=>void} updateTurn
     * @property {(lead:number)=>void} showScoreConfirm
     * @property {(msg:any, prevBoardSize:number)=>void} [onImportSuccessBeforeSync]
     * @property {()=>void} [onNewGameStarted]
     * @property {()=>void} [onRoomReset]
     * @property {(msg:any)=>void} [onBoardSizeChanged]
     * @property {boolean} [standardWeiqiMatchTime] 标准围棋房间：限时协商与计时面板
     * @property {number} [timeControlMainByoScale] 仅主时间/步时倍率（读秒次数不受影响）
     */

    const BYOYOMI_WARNING_SECONDS = 10;
    const BYOYOMI_ANNOUNCEMENTS = ['start', 'two-left', 'last'];

    // 走子和读秒共用浏览器的音频设备，但各自播放，不会互相打断。
    let roomAudio;
    function getRoomAudio() {
        const AudioContext = global.AudioContext || global.webkitAudioContext;
        if (!AudioContext || global.__qiTsumego) return null;
        if (roomAudio) return roomAudio;

        let audio;
        const clips = new Map();
        let unlock;
        const ready = new Promise(resolve => { unlock = resolve; });
        function prepare(event) {
            if (!event.isTrusted) return;
            if (!audio) {
                try { audio = new AudioContext(); } catch (_) { return; }
                unlock();
            }
            if (audio.state !== 'running') audio.resume().catch(() => { /* 等待下次页面交互 */ });
        }
        for (const type of ['pointerdown', 'pointerup', 'keydown']) {
            document.addEventListener(type, prepare, { capture: true, passive: true });
        }
        roomAudio = {
            ready,
            load(path) {
                if (clips.has(path)) return;
                clips.set(path, false);
                const data = fetch('/qi/assets/audio/' + path + '.mp3')
                    .then(response => response.ok ? response.arrayBuffer() : null);
                Promise.all([ready, data])
                    .then(([, bytes]) => bytes && audio.decodeAudioData(bytes))
                    .then(clip => clips.set(path, clip))
                    .catch(() => clips.set(path, null));
            },
            source(path) {
                const clip = clips.get(path);
                if (clip === null) return null;
                if (audio?.state !== 'running' || !clip) return false;
                const source = audio.createBufferSource();
                source.buffer = clip;
                source.connect(audio.destination);
                return source;
            }
        };
        return roomAudio;
    }

    function createByoyomiVoice() {
        const audio = getRoomAudio();
        if (!audio) return null;
        let playing = null;
        const numbers = Array.from({ length: BYOYOMI_WARNING_SECONDS }, (_, i) => i + 1);
        audio.ready.then(() => {
            for (const name of [...numbers, ...BYOYOMI_ANNOUNCEMENTS]) audio.load('byoyomi/' + name);
        });

        function stop() {
            if (!playing) return;
            const { source } = playing;
            playing = null;
            source.stop();
        }
        global.addEventListener('pagehide', stop);

        return {
            stop,
            isAnnouncing: () => typeof playing?.name === 'string',
            play(name) {
                const source = audio.source('byoyomi/' + name);
                if (!source) return source;
                stop();
                source.onended = () => {
                    source.disconnect();
                    if (playing?.source === source) playing = null;
                };
                source.start();
                playing = { source, name };
                return true;
            }
        };
    }

    const moveSounds = new WeakMap();
    function moveSoundKind(game) {
        if (/(^|-)(xiangqi|shogi|janggi)$/.test(game) || game === 'quoridor') return 'wood';
        if (/(^|-)(chess|halma)$/.test(game) ||
            ['caturanga', 'makruk', 'draughts', 'salta'].includes(game)) return 'chess';
        return 'stone';
    }

    function isPlayedMove(game, msg) {
        if (msg.type !== 'broadcast') return false;
        // 猜点时第一条 move 只公布候选点，猜错才真正落子。
        if (game === 'guess-wuziqi') return msg.action === 'guess' && !!msg.lastMoveMarkers?.length;
        if (game === 'sync-weiqi' || game === 'sync-wuziqi') {
            if (msg.action !== 'turnResolved' && msg.action !== 'move') return false;
            const turn = msg.moveCoords?.at(-1);
            return !!turn && !(turn.blackPass && turn.whitePass) && !(turn.black?.pass && turn.white?.pass);
        }
        return msg.action === 'move' || msg.action === 'drop';
    }

    function createMoveSound(game, state) {
        const audio = getRoomAudio();
        if (!audio) return null;
        const path = 'moves/' + moveSoundKind(game);
        audio.load(path);
        function play() {
            if (global.QiPreferences?.values?.moveSound === false || state.tryPlayMode ||
                state.replayMode || state.editModeEnabled || state.liveFollowLatest === false) return false;
            const source = audio.source(path);
            if (!source) return false;
            // 轻微变化敲击音高，连续落子时避免听起来完全相同。
            source.playbackRate.value = 0.97 + Math.random() * 0.06;
            source.onended = () => source.disconnect();
            source.start();
            return true;
        }
        moveSounds.set(state, play);
        return msg => {
            if (isPlayedMove(game, msg) && !pendingMoves.get(state)?.sounded) play();
        };
    }


    // 本地对弈的两个席位由同一个人控制，退出和返回时一同更新。
    function timerSlots(ctx) {
        const state = ctx.pageState;
        if (state.soloMode === 'local')
            return { player1: state.soloOccupied, player2: state.soloOccupied };
        return ctx.getSlots?.() || state.slots || {};
    }

    function updateTimerAbsence(panel, absentBlack, absentWhite) {
        panel.querySelector('[data-go-timer="player1"]')?.classList.toggle('is-player-left', absentBlack);
        panel.querySelector('[data-go-timer="player2"]')?.classList.toggle('is-player-left', absentWhite);
    }

    function qiCreateStandardWeiqiMatchTimeController(ctx) {
        const S = ctx.pageState;
        let ui = null;
        let rafId = 0;
        let adjustMode = false;
        let observedClock = null;
        let clockReceivedAt = 0;
        let clockSocket = null;
        let clockSample = null;
        let clockProbeId = 0;
        let clockProbeSentAt = -Infinity;
        const byoyomiVoice = createByoyomiVoice();
        let voicePeriod = null;
        let lastSpokenSecond = Infinity;
        let pendingAnnouncement = null;
        const announcedPhases = new Set();

        function getDefaultTimeControlByBoardSize(boardSize) {
            if (typeof ctx.getTimeControlDefaults === 'function') {
                const custom = ctx.getTimeControlDefaults(boardSize);
                if (custom && typeof custom === 'object') {
                    return {
                        mainMinutes: Number(custom.mainMinutes) || 5,
                        byoyomiSeconds: Number(custom.byoyomiSeconds) || 30,
                        maxTimeouts: Number(custom.maxTimeouts) || 3
                    };
                }
            }
            if (ctx.timeControlDefaults && typeof ctx.timeControlDefaults === 'object') {
                return {
                    mainMinutes: Number(ctx.timeControlDefaults.mainMinutes) || 5,
                    byoyomiSeconds: Number(ctx.timeControlDefaults.byoyomiSeconds) || 30,
                    maxTimeouts: Number(ctx.timeControlDefaults.maxTimeouts) || 3
                };
            }
            const n = Number.isFinite(boardSize) && boardSize > 0 ? boardSize : 19;
            // 物理总点数优先走各棋种的 ctx.getTotalPoints 接口（总点数表/闭式，桥/全家福等按各自定义）；
            // 接口缺失时再从客户端棋盘数组（ctx.pageState.board）现数（旧口径，多数棋种与接口一致）：
            // flat 数组取长度（六角/五边形），二维数组按行求和并排除无效格（-1，开罗/扭棱/洞）。
            // 开局前棋盘已随游戏状态同步；取不到时退回方形 n²。
            let points = n * n;
            let viaInterface = false;
            if (typeof ctx.getTotalPoints === 'function') {
                const t = ctx.getTotalPoints();
                if (typeof t === 'number' && Number.isFinite(t) && t > 0) {
                    points = t;
                    viaInterface = true;
                }
            }
            const board = ctx.pageState && ctx.pageState.board;
            if (!viaInterface && Array.isArray(board)) {
                if (Array.isArray(board[0])) {
                    let cnt = 0;
                    for (const row of board) {
                        if (!Array.isArray(row)) continue;
                        for (const v of row) if (v !== -1) cnt++;
                    }
                    if (cnt > 0) points = cnt;
                } else if (board.length > 0) {
                    points = board.length;
                }
            }
            const scaleRaw = Number(ctx.timeControlMainByoScale);
            const scale = Number.isFinite(scaleRaw) && scaleRaw > 0 ? scaleRaw : 1;
            // 主用时系数：默认围棋口径 0.013，个别棋种可经 ctx.timeControlMainCoef 覆盖（读秒/次数不变）
            const coefRaw = Number(ctx.timeControlMainCoef);
            const mainCoef = Number.isFinite(coefRaw) && coefRaw > 0 ? coefRaw : 0.013;
            const baseMain = Math.ceil(mainCoef * points);
            const baseByo = Math.ceil(0.24 * Math.pow(points, 0.75));
            return {
                mainMinutes: Math.ceil(baseMain * scale),
                byoyomiSeconds: Math.ceil(baseByo * scale),
                maxTimeouts: Math.ceil(0.6 * Math.pow(points, 0.25))
            };
        }

        function fmtRuleLine(mainMin, byoSec, maxT) {
            const m = Math.max(0, parseInt(mainMin, 10) || 0);
            const h = Math.floor(m / 60);
            const mm = m % 60;
            const head = h > 0 ? `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00` : `${String(mm).padStart(2, '0')}:00`;
            return `${head} ${byoSec}秒${maxT}次`;
        }

        function ensureModal() {
            if (ui) return ui;
            const wrap = document.createElement('div');
            wrap.className = 'qi-time-control-modal';
            wrap.innerHTML = `
<div class="qi-time-control-dialog" role="dialog" aria-modal="true">
  <button type="button" class="qi-time-control-close" id="qiTcBtnClose" aria-label="关闭并离座">&times;</button>
  <h3 class="qi-time-control-title">对局设置</h3>
  <div class="qi-time-control-row qi-time-control-radio-row">
    <label class="qi-time-control-radio"><input type="radio" name="qiTimedMode" value="limited" checked> 限时</label>
    <label class="qi-time-control-radio"><input type="radio" name="qiTimedMode" value="unlimited"> 不限时</label>
  </div>
  <div class="qi-time-control-fields">
    <label class="qi-time-control-field"><span>基本用时(分)</span><input type="number" id="qiTcMainMin" min="1" max="20000" value=""></label>
    <label class="qi-time-control-field"><span>步时(秒)</span><input type="number" id="qiTcByoSec" min="0" max="2000" value=""></label>
    <label class="qi-time-control-field"><span>读秒次数</span><input type="number" id="qiTcMaxT" min="0" max="100" value=""></label>
  </div>
  <div class="qi-time-control-row qi-time-control-color-row" id="qiTcColorRow" style="display:none;">
    <label class="qi-time-control-radio"><input type="radio" name="qiColorChoice" value="player1" checked> 执黑</label>
    <label class="qi-time-control-radio"><input type="radio" name="qiColorChoice" value="player2"> 执白</label>
    <label class="qi-time-control-radio"><input type="radio" name="qiColorChoice" value="random"> 猜先</label>
    <label class="qi-time-control-radio" id="qiTcHandicapLabel" style="display:none;">
      <select class="qi-time-control-select" id="qiTcHandicapSel" aria-label="让子"></select>
    </label>
  </div>
  <div class="qi-time-control-row qi-time-control-ai-row" id="qiTcAiLevelRow" style="display:none;">
    <label class="qi-time-control-radio">电脑棋力
      <select class="qi-time-control-select" id="qiTcAiLevelSel">
        <option value="entry">入门</option>
        <option value="novice">新手</option>
        <option value="basic">初级</option>
        <option value="intermediate">中级</option>
      </select>
    </label>
  </div>
  <div class="qi-time-control-row qi-time-control-friendly-row">
    <label class="qi-time-control-radio"><input type="checkbox" id="qiTcFriendlyMatch"> 友谊赛</label>
  </div>
  <p class="qi-time-control-hint"><span id="qiTcHint"></span><span class="qi-handicap-hint" id="qiTcHandicapHint" style="display:none;">被让子的一方执白。</span></p>
  <div class="qi-time-control-footer" id="qiTcFooterPropose">
    <button type="button" class="qi-time-control-primary" id="qiTcBtnProposeOk">确认</button>
  </div>
  <div class="qi-time-control-footer" id="qiTcFooterRespond" style="display:none;">
    <button type="button" class="qi-time-control-primary" id="qiTcBtnAccept">确认</button>
    <button type="button" class="qi-time-control-secondary" id="qiTcBtnAdjust">调整</button>
  </div>
  <div class="qi-time-control-wait" id="qiTcWaitText" style="display:none;"></div>
</div>`;
            document.body.appendChild(wrap);
            const mainIn = wrap.querySelector('#qiTcMainMin');
            const byoIn = wrap.querySelector('#qiTcByoSec');
            const maxTIn = wrap.querySelector('#qiTcMaxT');
            const hint = wrap.querySelector('#qiTcHint');
            const footProp = wrap.querySelector('#qiTcFooterPropose');
            const footResp = wrap.querySelector('#qiTcFooterRespond');
            const waitEl = wrap.querySelector('#qiTcWaitText');
            const btnProposeOk = wrap.querySelector('#qiTcBtnProposeOk');
            const btnAccept = wrap.querySelector('#qiTcBtnAccept');
            const btnAdjust = wrap.querySelector('#qiTcBtnAdjust');
            const btnClose = wrap.querySelector('#qiTcBtnClose');
            const colorRow = wrap.querySelector('#qiTcColorRow');
            const radios = Array.from(wrap.querySelectorAll('input[name="qiTimedMode"]'));
            const colorRadios = Array.from(wrap.querySelectorAll('input[name="qiColorChoice"]'));
            const handicapLabel = wrap.querySelector('#qiTcHandicapLabel');
            const handicapSel = wrap.querySelector('#qiTcHandicapSel');
            const handicapHint = wrap.querySelector('#qiTcHandicapHint');
            const aiLevelRow = wrap.querySelector('#qiTcAiLevelRow');
            const aiLevelSel = wrap.querySelector('#qiTcAiLevelSel');
            const friendlyMatch = wrap.querySelector('#qiTcFriendlyMatch');
            ctx.mountTimeSettings?.(wrap);
            let friendlyReadonly = false, friendlyForced = false, friendlyBeforeForce = false;
            function syncFriendlyMatch() {
                const localPlay = !!S.localPlay;
                const nonRectangular = ctx.gameType === 'non-rectangular-weiqi';
                const smallComputerBoard = ui?.vsComputerMode && (nonRectangular
                    ? ctx.getTotalPoints?.() < 81
                    : ctx.getBoardSize() < 9);
                const seats = window.__qiPlayerIdentities;
                const guest = ui?.vsComputerMode ? window.qiAccountUserId == null
                    : seats?.player1?.id == null || seats?.player2?.id == null;
                const forced = guest || !!ctx.friendlyOnly || localPlay || !!S._openingEdited || currentHandicap() > 0 || !!smallComputerBoard;
                if (forced) {
                    if (!friendlyForced) friendlyBeforeForce = friendlyMatch.checked;
                    friendlyMatch.checked = true;
                } else if (friendlyForced) friendlyMatch.checked = friendlyBeforeForce;
                friendlyForced = forced;
                friendlyMatch.disabled = forced || friendlyReadonly || wrap.classList.contains('qi-time-control-readonly');
                friendlyMatch.title = ctx.friendlyOnly ? '本棋类仅支持友谊赛。' : localPlay ? '本地对弈固定为友谊赛。'
                    : guest ? '有玩家未登入，固定为友谊赛。'
                    : smallComputerBoard ? (nonRectangular
                        ? '不足 81 点的棋盘与电脑对弈时固定为友谊赛。'
                        : '小于 9 路的棋盘与电脑对弈时固定为友谊赛。')
                    : forced ? '让子棋和编辑过的棋盘固定为友谊赛。' : '';
            }
            friendlyMatch.addEventListener('qiSeatsChanged', syncFriendlyMatch);
            function setFriendlyMatch(checked, readonly) {
                friendlyForced = false;
                friendlyMatch.checked = !!checked;
                friendlyReadonly = !!readonly;
                syncFriendlyMatch();
            }
            function setFriendlyReadonly(readonly) {
                friendlyReadonly = !!readonly;
                syncFriendlyMatch();
            }
            aiLevelSel.onchange = () => { ui._aiLevelChosen = true; };
            const lowerControls = [mainIn, byoIn, maxTIn];
            if (handicapSel) handicapSel.onchange = () => {
                updateHandicapHint();
                if (typeof refreshRespondHint === 'function') refreshRespondHint();
            };

            function leaveSeatAndClose() {
                const w = ctx.getWs && ctx.getWs();
                const my = ctx.getMySlot && ctx.getMySlot();
                closeModal();
                if (my && ctx.setMySlot) {
                    ctx.setMySlot(null);
                    const slots = ctx.getSlots && ctx.getSlots();
                    if (slots) {
                        if (my === 'black') slots.player1 = false;
                        else if (my === 'white') slots.player2 = false;
                    }
                }
                if (ctx.colorStatus) ctx.colorStatus.innerText = '观战';
                if (typeof ctx.onLeaveSeatLocal === 'function') ctx.onLeaveSeatLocal();
                else if (typeof ctx.updateTurn === 'function') ctx.updateTurn();
                if (w && w.readyState === WebSocket.OPEN) {
                    w.send(JSON.stringify({ type: 'leaveSeat' }));
                }
            }
            if (btnClose) btnClose.onclick = leaveSeatAndClose;

            function readPayloadFromInputs() {
                const unlimited = wrap.querySelector('input[name="qiTimedMode"][value="unlimited"]').checked;
                const payload = unlimited
                    ? { timed: false, unlimited: true }
                    : {
                        timed: true,
                        mainMinutes: parseInt(mainIn.value, 10),
                        byoyomiSeconds: parseInt(byoIn.value, 10),
                        maxTimeouts: parseInt(maxTIn.value, 10)
                    };
                if (ctx.boardSeatOverlay || (colorRow && colorRow.style.display !== 'none')) {
                    // player1/player2/random：座位，服务端按座位交换（左=先手）
                    const c = wrap.querySelector('input[name="qiColorChoice"]:checked');
                    let v = c ? c.value : 'player1';
                    if (v === 'hostBlack') v = 'player1';
                    if (v === 'hostWhite') v = 'player2';
                    if (v !== 'player1' && v !== 'player2' && v !== 'random') v = 'player1';
                    payload.colorChoice = S.localPlay ? 'player1' : v;
                }
                // 让子：控件可见时总是发（0 = 不让子，用来取消原来的设置）
                if (handicapLabel && handicapLabel.style.display !== 'none') payload.handicap = currentHandicap();
                syncFriendlyMatch();
                payload.friendlyMatch = friendlyMatch.checked;
                return payload;
            }

            function setLimitedDisabled(dis) {
                mainIn.disabled = dis;
                byoIn.disabled = dis;
                maxTIn.disabled = dis;
            }

            function setLowerDisabled(dis) {
                lowerControls.forEach((el) => { if (el) el.disabled = dis; });
            }

            function setDialogReadonly(dis) {
                setFriendlyReadonly(dis);
                radios.forEach((r) => { r.disabled = dis; });
                setLowerDisabled(dis);
                colorRadios.forEach((r) => { r.disabled = dis || !!S.localPlay; });
                wrap.classList.toggle('qi-time-control-readonly', !!dis);
            }

            function setColorRowVisible(vis, readonly, preferHandicap) {
                if (!colorRow) return;
                colorRow.style.display = vis ? 'flex' : 'none';
                colorRadios.forEach((r) => { r.disabled = !!readonly || !!S.localPlay; });
                buildHandicapOptions(preferHandicap);
                if (handicapSel) handicapSel.disabled = !!readonly;
            }

            /* ---------- 让子 ---------- */

            /** 本棋种声明的功能（插件 shell.features）；让子在 shell.features.handicap 里开 */
            function qiGameFeatures() {
                const route = (typeof window !== 'undefined' && window.__qiRoomRoute) || null;
                const gameId = String((ctx && ctx.gameType) || (route && route.gameType) || '');
                const plugins = (typeof window !== 'undefined' && window.RoomPlugins) || null;
                const plugin = gameId ? (plugins && plugins[gameId]) : null;
                return (plugin && plugin.shell && plugin.shell.features) || {};
            }

            /**
             * 这个路数能选的最大让子数（与 common.js 的 qiMaxHandicap 同口径：四角 → 天元 → 边星，
             * 摆法放不下就不给）。服务端会随状态下发 maxHandicap；没下发时用本地这份兜底
             * （少传一个服务端文件也不至于整行消失）。
             */
            function localMaxHandicapOf(size) {
                const n = Number(size);
                if (!Number.isInteger(n) || n < 5) return 0;
                const o = n <= 11 ? 2 : 3;
                const S = n - 1;
                const uniq = (pts) => pts.filter((p, i) => pts.findIndex((q) => q[0] === p[0] && q[1] === p[1]) === i);
                const ok = (pts) => uniq(pts.filter(([r, c]) => r >= 0 && c >= 0 && r < n && c < n));
                const RB = [o, S - o], LT = [S - o, o], LB = [o, o], RT = [S - o, S - o];
                const corners = ok([RB, LT, LB, RT]);
                const odd = n % 2 === 1;
                const c0 = odd ? (n - 1) / 2 : 0;
                const CEN = [c0, c0];
                const LM = [c0, o], RM = [c0, S - o], BM = [o, c0], TM = [S - o, c0];
                const hasCenter = odd && n >= 9 && ok([CEN]).length === 1;
                const hasSides = odd && n >= 15 && ok([LM, RM]).length === 2;
                const hasAllSides = hasSides && ok([LM, RM, BM, TM]).length === 4;
                let max = 0;
                if (ok([RB]).length === 1) max = Math.max(max, 1);
                if (ok([RB, LT]).length === 2) max = Math.max(max, 2);
                if (ok([RB, LT, LB]).length === 3) max = Math.max(max, 3);
                if (corners.length === 4) {
                    max = 4;
                    if (hasCenter) max = 5;
                    if (hasSides) max = 6;
                    if (hasSides && hasCenter) max = 7;
                    if (hasAllSides) max = 8;
                    if (hasAllSides && hasCenter) max = 9;
                }
                return max;
            }

            /** 这个棋盘能选的最大让子数：优先服务端下发的 maxHandicap，没有就用本地那份算 */
            function handicapMax() {
                if (!qiGameFeatures().handicap) return 0;
                const max = Number(S._maxHandicap);
                if (Number.isFinite(max) && max > 0) return Math.min(9, Math.floor(max));
                const size = Number(ctx.getBoardSize && ctx.getBoardSize());
                return Math.min(9, localMaxHandicapOf(size));
            }

            function buildHandicapOptions(prefer) {
                if (!handicapLabel || !handicapSel) return;
                const max = handicapMax();
                if (max <= 0) {
                    handicapLabel.style.display = 'none';
                    updateHandicapHint();
                    return;
                }
                // 优先用调用方给的值（回应/调整时按对方的提案）→ 再看当前选择 → 再看上次的设置
                const cur = (prefer != null ? Number(prefer) : (Number(handicapSel.value) || Number(S._handicap))) || 0;
                handicapLabel.style.display = '';
                handicapSel.innerHTML = '';
                const mk = (v, text) => {
                    const o = document.createElement('option');
                    o.value = String(v);
                    o.textContent = text;
                    handicapSel.appendChild(o);
                    return o;
                };
                mk(0, '不让子');
                for (let i = 1; i <= max; i++) mk(i, `让${i}子`);
                handicapSel.value = String(Math.max(0, Math.min(cur, max)));
                updateHandicapHint();
            }

            /** 当前选择的让子数（控件不可见时按 0） */
            function currentHandicap() {
                if (!handicapSel || !handicapLabel || handicapLabel.style.display === 'none') return 0;
                const v = parseInt(handicapSel.value, 10);
                return Number.isFinite(v) && v > 0 ? v : 0;
            }

            /** 选了让子才显示那行红字提示 */
            function updateHandicapHint() {
                syncFriendlyMatch();
                if (!handicapHint) return;
                handicapHint.style.display = currentHandicap() > 0 ? '' : 'none';
            }

            /** 提议文案后缀：「；让3子」 */
            function handicapSuffix(n) {
                const h = Number(n) || 0;
                return h > 0 ? `；让${h}子` : '';
            }

            function normalizeColorChoice(val) {
                if (val === 'player2' || val === 'white' || val === 'hostWhite') return 'player2';
                if (val === 'random') return 'random';
                return 'player1';
            }

            function setColorChoice(val) {
                const v = normalizeColorChoice(val);
                const el = wrap.querySelector(`input[name="qiColorChoice"][value="${v}"]`);
                if (el) el.checked = true;
            }

            /** 该座位的执方名（执红/执黑/执白/执黑蓝…） */
            function seatChoiceText(slot, prefix) {
                const ui = (ctx.slotUi && ctx.slotUi[slot]) || null;
                if (prefix && ui && ui.youText) return ui.youText;
                if (ui && ui.choiceText) return prefix ? '您' + String(ui.choiceText).replace(/^执/, '执') : ui.choiceText;
                const S2 = (ctx.pageState) || {};
                const name = (S2.sideLabels && S2.sideLabels[slot]) || (ctx.sideLabels && ctx.sideLabels[slot]) || '';
                if (name) return (prefix ? '您执' : '执') + String(name).replace(/方$/, '');
                return (prefix ? '您执' : '执') + (slot === 'player1' ? '黑' : '白');
            }

            /** 选项相对己方：直接显示您执X / 猜先 */
            function colorChoiceLabel(cc) {
                const v = normalizeColorChoice(cc);
                if (v === 'random') return '猜先';
                return seatChoiceText(v, true);
            }

            function applySlotUiColorLabels() {
                [['player1', '执黑'], ['player2', '执白']].forEach(([slot, fallback]) => {
                    const input = wrap.querySelector(`input[name="qiColorChoice"][value="${slot}"]`);
                    if (!input || !input.parentElement) return;
                    const has = (ctx.slotUi && ctx.slotUi[slot]) || (ctx.pageState && ctx.pageState.sideLabels && ctx.pageState.sideLabels[slot]);
                    const label = has ? seatChoiceText(slot, false) : fallback;
                    const lab = input.parentElement;
                    lab.textContent = '';
                    lab.appendChild(input);
                    lab.appendChild(document.createTextNode(' ' + label));
                });
            }
            applySlotUiColorLabels();
            S._refreshTcColorLabels = applySlotUiColorLabels;   // 状态到达后再刷新一次（sideLabels 可能晚到）

            function currentColorChoice() {
                const c = wrap.querySelector('input[name="qiColorChoice"]:checked');
                return normalizeColorChoice(c ? c.value : 'player1');
            }

            /**
             * 将提议中的执子（相对选择者）换算成当前页面己方执子，供只读展示。
             * proposal.colorChoice: black|white|random；colorChooserSlot: 选择者座位。
             */
            function selfColorFromProposal(pr) {
                if (!pr) return 'player1';
                const raw = normalizeColorChoice(pr.colorChoice || 'player1');
                if (raw === 'random') return 'random';
                const chooser = pr.colorChooserSlot;
                const my = ctx.getMySlot && ctx.getMySlot();
                if (!chooser || !my || my === chooser) return raw;
                return raw === 'player2' ? 'player1' : 'player2';
            }

            function refreshRespondHint(proposal) {
                const showColor = !!(ctx.boardSeatOverlay || (colorRow && colorRow.style.display !== 'none'));
                const pr = proposal !== undefined ? proposal : lastRespondProposal;
                if (!pr) {
                    hint.textContent = showColor
                        ? colorChoiceLabel(currentColorChoice()) + handicapSuffix(currentHandicap())
                        : '';
                    return;
                }
                const base = pr.timed
                    ? `对方提议：${fmtRuleLine(pr.mainMinutes, pr.byoyomiSeconds, pr.maxTimeouts)}`
                    : '对方提议：不限时';
                if (!showColor) {
                    hint.textContent = base;
                    return;
                }
                const cc = adjustMode ? currentColorChoice() : selfColorFromProposal(pr);
                const hc = adjustMode ? currentHandicap() : (Number(pr.handicap) || 0);
                hint.textContent = `${base}；${colorChoiceLabel(cc)}${handicapSuffix(hc)}`;
            }

            let lastRespondProposal = null;

            function clearProposalHintState() {
                lastRespondProposal = null;
                hint.textContent = '';
            }

            function onRadioChange() {
                const un = wrap.querySelector('input[name="qiTimedMode"][value="unlimited"]').checked;
                // 选“不限时”后，radio 下方控件整体不可用（灰态）；选“限时”恢复。
                setLowerDisabled(un);
                setLimitedDisabled(un);
            }
            radios.forEach(r => r.addEventListener('change', onRadioChange));
            colorRadios.forEach(r => r.addEventListener('change', () => {
                if (colorRow && colorRow.style.display !== 'none')
                    refreshRespondHint(lastRespondProposal);
            }));

            btnProposeOk.onclick = () => {
                const w = ctx.getWs();
                if (!w || w.readyState !== WebSocket.OPEN) return;
                const p = readPayloadFromInputs();
                if (ui && ui.vsComputerMode) {
                    ui._vsComputerStarting = true;
                    w.send(JSON.stringify({
                        type: 'startVsComputer',
                        colorChoice: p.colorChoice || 'black',
                        handicap: p.handicap || 0,
                        friendlyMatch: p.friendlyMatch,
                        aiLevel: (aiLevelRow && aiLevelRow.style.display !== 'none' && aiLevelSel)
                            ? aiLevelSel.value : 'basic'
                    }));
                    setDialogReadonly(true);
                    btnProposeOk.disabled = true;
                    return;
                }
                if (p.timed !== false) {
                    if (!Number.isFinite(p.mainMinutes) || !Number.isFinite(p.byoyomiSeconds) || !Number.isFinite(p.maxTimeouts)) {
                        qiAlert('请填写主时间、读秒与读秒次数。');
                        return;
                    }
                }
                w.send(JSON.stringify(Object.assign({ type: 'timeControlSubmit' }, p)));
                // 等服务端 timeControlWaitPeer，避免提交失败后卡在本地等待态
                setDialogReadonly(true);
                btnProposeOk.disabled = true;
            };

            btnAccept.onclick = () => {
                const w = ctx.getWs();
                if (!w || w.readyState !== WebSocket.OPEN) return;
                if (adjustMode) {
                    const p = readPayloadFromInputs();
                    if (p.timed !== false) {
                        if (!Number.isFinite(p.mainMinutes) || !Number.isFinite(p.byoyomiSeconds) || !Number.isFinite(p.maxTimeouts)) {
                            qiAlert('请填写主时间、读秒与读秒次数。');
                            return;
                        }
                    }
                    w.send(JSON.stringify(Object.assign({ type: 'timeControlSubmit' }, p)));
                    adjustMode = false;
                    setDialogReadonly(true);
                    btnAccept.disabled = true;
                    btnAdjust.disabled = true;
                    return;
                }
                w.send(JSON.stringify({ type: 'timeControlAccept' }));
                setDialogReadonly(true);
                btnAccept.disabled = true;
                btnAdjust.disabled = true;
            };

            btnAdjust.onclick = () => {
                adjustMode = true;
                setFriendlyReadonly(false);
                setLimitedDisabled(false);
                radios.forEach((r) => { r.disabled = false; });
                if (colorRow && colorRow.style.display !== 'none') {
                    colorRadios.forEach((r) => { r.disabled = !!S.localPlay; });
                    if (handicapSel) handicapSel.disabled = false;   // 让子也允许调整
                }
                const un = wrap.querySelector('input[name="qiTimedMode"][value="unlimited"]').checked;
                setLowerDisabled(un);
                btnAdjust.style.display = 'none';
                refreshRespondHint(lastRespondProposal);
            };

            ui = {
                wrap, mainIn, byoIn, maxTIn, hint, footProp, footResp, waitEl,
                btnProposeOk, btnAccept, btnAdjust, btnClose, colorRow, colorRadios,
                vsComputerMode: false,
                _vsComputerStarting: false,
                leaveSeatAndClose,
                setLimitedDisabled, readPayloadFromInputs, setColorRowVisible, setColorChoice, colorChoiceLabel,
                selfColorFromProposal, refreshRespondHint, clearProposalHintState,
                currentHandicap, handicapSuffix,   // 让子（下拉框在执子那一行）
                aiLevelRow, aiLevelSel, friendlyMatch, syncFriendlyMatch, setFriendlyMatch, setFriendlyReadonly,
                getLastRespondProposal: () => lastRespondProposal,
                setLastRespondProposal: (p) => { lastRespondProposal = p; },
                restoreAfterError() {
                    if (!ui || !ui.wrap || ui.wrap.style.display === 'none') return;
                    ui.wrap.classList.remove('qi-time-control-readonly');
                    ui.waitEl.style.display = 'none';
                    if (ui.vsComputerMode) {
                        setFriendlyReadonly(false);
                        // 开局失败：可重试，保留已预热进程；关掉窗口时再 cancel
                        ui._vsComputerStarting = false;
                        ui.footProp.style.display = 'flex';
                        ui.footResp.style.display = 'none';
                        ui.wrap.querySelector('input[name="qiTimedMode"][value="unlimited"]').checked = true;
                        ui.wrap.querySelector('input[name="qiTimedMode"][value="limited"]').checked = false;
                        ui.setLimitedDisabled(true);
                        ui.mainIn.disabled = true;
                        ui.byoIn.disabled = true;
                        ui.maxTIn.disabled = true;
                        ui.wrap.querySelector('input[name="qiTimedMode"][value="unlimited"]').disabled = true;
                        ui.wrap.querySelector('input[name="qiTimedMode"][value="limited"]').disabled = true;
                        ui.setColorRowVisible(true, false);
                        ui.btnProposeOk.disabled = false;
                        ui.colorRadios.forEach((r) => { r.disabled = !!S.localPlay; });
                        return;
                    }
                    if (lastRespondProposal) {
                        setFriendlyMatch(lastRespondProposal.friendlyMatch === true, true);
                        ui.footProp.style.display = 'none';
                        ui.footResp.style.display = 'flex';
                        ui.btnAdjust.style.display = '';
                        adjustMode = false;
                        if (lastRespondProposal && Number(lastRespondProposal.handicap) > 0)
                            S._handicap = Number(lastRespondProposal.handicap);
                        ui.setColorRowVisible(!!ctx.boardSeatOverlay, true,
                            lastRespondProposal ? lastRespondProposal.handicap : null);   // 按对方提案预选
                        ui.setColorChoice(selfColorFromProposal(lastRespondProposal));
                        ui.wrap.querySelector('input[name="qiTimedMode"][value="unlimited"]').disabled = true;
                        ui.wrap.querySelector('input[name="qiTimedMode"][value="limited"]').disabled = true;
                        ui.setLimitedDisabled(true);
                        ui.btnAccept.disabled = false;
                        ui.btnAdjust.disabled = false;
                        refreshRespondHint(lastRespondProposal);
                    } else {
                        setFriendlyMatch(false, false);
                        clearProposalHintState();
                        ui.footProp.style.display = 'flex';
                        ui.footResp.style.display = 'none';
                        ui.setColorRowVisible(!!ctx.boardSeatOverlay, false);
                        ui.wrap.querySelector('input[name="qiTimedMode"][value="unlimited"]').disabled = false;
                        ui.wrap.querySelector('input[name="qiTimedMode"][value="limited"]').disabled = false;
                        ui.setLimitedDisabled(false);
                        ui.btnProposeOk.disabled = false;
                        ui.setColorChoice('black');
                    }
                }
            };
            return ui;
        }

        function closeModal() {
            if (!ui) return;
            const wasVsComputer = !!ui.vsComputerMode;
            const startingVsComputer = !!ui._vsComputerStarting;
            ui.wrap.style.display = 'none';
            adjustMode = false;
            ui.vsComputerMode = false;
            ui._vsComputerStarting = false;
            ui.footProp.style.display = 'none';
            ui.footResp.style.display = 'none';
            ui.waitEl.style.display = 'none';
            ui.btnAdjust.style.display = '';
            ui.wrap.classList.remove('qi-time-control-readonly');
            ui.wrap.querySelectorAll('input, button').forEach((el) => { el.disabled = false; });
            ui.setFriendlyReadonly(false);
            ui.wrap.querySelector('input[name="qiTimedMode"][value="unlimited"]').disabled = false;
            if (typeof ui.clearProposalHintState === 'function') ui.clearProposalHintState();
            else if (ui.hint) ui.hint.textContent = '';
            // 打开人机设置后取消：归还预热进程；确认开局则不取消（由 startVsComputer 接手）
            if (wasVsComputer && !startingVsComputer) {
                const w = ctx.getWs && ctx.getWs();
                if (w && w.readyState === WebSocket.OPEN) {
                    w.send(JSON.stringify({ type: 'cancelVsComputerPrepare' }));
                }
            }
        }

        /**
         * 人机始终提供入门/新手/初级；中级沿用配置 maxVisits > 1 的条件。
         * 服务端的状态可能晚于第一次打开（`S._katagoMaxVisits` 还没到），所以值到了要能就地刷新。
         */
        function refreshAiLevelRow() {
            if (!ui || !ui.aiLevelRow) return;
            if (!ui.vsComputerMode) {
                ui.aiLevelRow.style.display = 'none';
                return;
            }
            const cfgVisits = Number(S._katagoMaxVisits);
            const intermediate = Number.isFinite(cfgVisits) && cfgVisits > 1;
            ui.aiLevelRow.style.display = '';
            if (ui.aiLevelSel) {
                const option = ui.aiLevelSel.querySelector('[value="intermediate"]');
                option.hidden = !intermediate;
                option.disabled = !intermediate;
                // 配置可能异步到达；只有用户尚未选择时才更新默认档位。
                if (!ui._aiLevelChosen || (!intermediate && ui.aiLevelSel.value === 'intermediate'))
                    ui.aiLevelSel.value = intermediate ? 'intermediate' : 'basic';
            }
        }

        function openVsComputerSetup() {
            ensureModal();
            ui.vsComputerMode = true;
            ui.setFriendlyMatch(false, false);
            ui._aiLevelChosen = false;
            ui._vsComputerStarting = false;
            ui.wrap.style.display = 'flex';
            ui.waitEl.style.display = 'none';
            if (typeof ui.clearProposalHintState === 'function') ui.clearProposalHintState();
            else ui.hint.textContent = '';
            ui.footProp.style.display = 'flex';
            ui.footResp.style.display = 'none';
            ui.wrap.classList.remove('qi-time-control-readonly');
            ui.wrap.querySelector('input[name="qiTimedMode"][value="unlimited"]').checked = true;
            ui.wrap.querySelector('input[name="qiTimedMode"][value="limited"]').checked = false;
            ui.setLimitedDisabled(true);
            ui.mainIn.disabled = true;
            ui.byoIn.disabled = true;
            ui.maxTIn.disabled = true;
            ui.wrap.querySelector('input[name="qiTimedMode"][value="unlimited"]').disabled = true;
            ui.wrap.querySelector('input[name="qiTimedMode"][value="limited"]').disabled = true;
            ui.btnProposeOk.disabled = false;
            ui.setColorRowVisible(true, false);
            ui.setColorChoice('black');
            refreshAiLevelRow();
            // 与设置并行：预热/复用 KataGo 进程
            {
                const w = ctx.getWs && ctx.getWs();
                if (w && w.readyState === WebSocket.OPEN) {
                    w.send(JSON.stringify({ type: 'prepareVsComputer' }));
                }
            }
            if (ui.hint) ui.hint.textContent = ui.colorChoiceLabel('black') + ui.handicapSuffix(ui.currentHandicap());
            ui.colorRadios.forEach((r) => {
                r.disabled = !!S.localPlay;
                r.onchange = () => {
                    if (ui.hint) ui.hint.textContent = ui.colorChoiceLabel(
                        (ui.wrap.querySelector('input[name="qiColorChoice"]:checked') || {}).value || 'player1'
                    ) + ui.handicapSuffix(ui.currentHandicap());
                };
            });
        }

        function openNegotiation(msg) {
            ensureModal();
            ui.vsComputerMode = false;
            if (ui.aiLevelRow) ui.aiLevelRow.style.display = 'none';   // 棋力只给人机对战
            ui.wrap.style.display = 'flex';
            ui.waitEl.style.display = 'none';
            // 每次打开先清空上一局/上一轮的「对方提议」，再按本次 mode 写入
            if (typeof ui.clearProposalHintState === 'function') ui.clearProposalHintState();
            else ui.hint.textContent = '';
            const showColor = !!(msg.boardSeatOverlay || ctx.boardSeatOverlay);
            if (msg.mode === 'propose') {
                ui.setFriendlyMatch(false, false);
                const d = getDefaultTimeControlByBoardSize(ctx.getBoardSize());
                ui.wrap.classList.remove('qi-time-control-readonly');
                ui.footProp.style.display = 'flex';
                ui.footResp.style.display = 'none';
                ui.wrap.querySelector('input[name="qiTimedMode"][value="limited"]').checked = true;
                ui.mainIn.value = d.mainMinutes;
                ui.byoIn.value = d.byoyomiSeconds;
                ui.maxTIn.value = d.maxTimeouts;
                ui.setLimitedDisabled(false);
                ui.mainIn.disabled = false;
                ui.byoIn.disabled = false;
                ui.maxTIn.disabled = false;
                ui.btnProposeOk.disabled = false;
                ui.btnAccept.disabled = false;
                ui.btnAdjust.disabled = false;
                ui.wrap.querySelector('input[name="qiTimedMode"][value="unlimited"]').disabled = false;
                ui.wrap.querySelector('input[name="qiTimedMode"][value="limited"]').disabled = false;
                ui.setColorRowVisible(showColor, false);
                if (showColor) ui.setColorChoice('black');
            } else if (msg.mode === 'respond' && msg.proposal) {
                ui.wrap.classList.remove('qi-time-control-readonly');
                ui.footProp.style.display = 'none';
                ui.footResp.style.display = 'flex';
                adjustMode = false;
                ui.btnAdjust.style.display = '';
                const pr = msg.proposal;
                ui.setFriendlyMatch(pr.friendlyMatch === true, true);
                if (ui.setLastRespondProposal) ui.setLastRespondProposal(pr);
                if (!pr.timed) {
                    ui.wrap.querySelector('input[name="qiTimedMode"][value="unlimited"]').checked = true;
                    ui.setLimitedDisabled(true);
                } else {
                    ui.wrap.querySelector('input[name="qiTimedMode"][value="limited"]').checked = true;
                    ui.mainIn.value = pr.mainMinutes;
                    ui.byoIn.value = pr.byoyomiSeconds;
                    ui.maxTIn.value = pr.maxTimeouts;
                    ui.setLimitedDisabled(true);
                }
                ui.wrap.querySelector('input[name="qiTimedMode"][value="unlimited"]').disabled = true;
                ui.wrap.querySelector('input[name="qiTimedMode"][value="limited"]').disabled = true;
                ui.btnAccept.disabled = false;
                ui.btnAdjust.disabled = false;
                if (showColor && pr.handicap != null) S._handicap = Number(pr.handicap) || 0;
                ui.setColorRowVisible(showColor, true, showColor ? pr.handicap : null);   // 下拉框按对方提议预选
                // 只读展示换算成「您」的执子
                if (showColor) {
                    const mine = ui.selfColorFromProposal ? ui.selfColorFromProposal(pr) : (pr.colorChoice || 'black');
                    ui.setColorChoice(mine);
                }
                if (ui.refreshRespondHint) ui.refreshRespondHint(pr);
                else {
                    const colorHint = showColor
                        ? `；${ui.colorChoiceLabel(pr.colorChoice || 'black')}${ui.handicapSuffix(pr.handicap)}`
                        : '';
                    ui.hint.textContent = (pr.timed ? `对方提议：${fmtRuleLine(pr.mainMinutes, pr.byoyomiSeconds, pr.maxTimeouts)}` : '对方提议：不限时') + colorHint;
                }
            }
        }

        function countdownDisplaySeconds(ms) {
            return Number.isFinite(ms) ? Math.floor(Math.max(0, ms) / 1000) : 0;
        }

        function formatHMS(ms) {
            const t = countdownDisplaySeconds(ms);
            const h = Math.floor(t / 3600);
            const m = Math.floor((t % 3600) / 60);
            const s = t % 60;
            if (h > 0)
                return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;              
            return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        }

        /** 时间框标题里的执方名（不含 emoji）与无圆点时的回退 emoji */
        function timerSideName(slot) {
            const ui = (ctx.slotUi && ctx.slotUi[slot]) || null;
            return {
                name: (ui && ui.name) ? ui.name : (slot === 'player1' ? '黑方' : '白方'),
                emoji: (ui && ui.emoji) || (slot === 'player1' ? '⚫' : '⚪')
            };
        }

        /**
         * 写时间框标题：**保留标题里既有的颜色圆点**（.qi-side-dot），只换文字。
         * 这里以前直接把 emoji 写回标题，而 emoji 圆点大小不一 —— ⚫=MEDIUM、🔴=LARGE（CSS 里
         * .qi-side-dot 的注释就是为解决这个才引入的圆点），于是进房后第一次刷新时间框就会
         * 把「两边一样大的圆点」变成「一红大一黑小」。标题里没有圆点时仍退回 emoji 文字。
         */
        function setTimerTitle(titleEl, text, emoji) {
            if (!titleEl) return;
            const dot = titleEl.querySelector('.qi-side-dot');
            const m = dot && /qi-side-dot--([a-z]+)/.exec(dot.className);
            if (!m) {
                titleEl.textContent = `${emoji || ''} ${text}`.trim();
                return;
            }
            titleEl.textContent = '';
            const span = document.createElement('span');
            span.className = `qi-side-dot qi-side-dot--${m[1]}`;
            span.setAttribute('aria-hidden', 'true');
            titleEl.appendChild(span);
            titleEl.appendChild(document.createTextNode(text));
        }

        function setByoyomiWarning(block, remainingMs) {
            const urgent = Number.isFinite(remainingMs)
                && countdownDisplaySeconds(remainingMs) <= BYOYOMI_WARNING_SECONDS;
            block.classList.toggle('is-byoyomi-urgent', urgent);
            if (!urgent) {
                block.style.removeProperty('--qi-byoyomi-glow');
                return;
            }
            // 从每秒半次脉动起步，按倒计时连续加速，避免变速时跳变。
            const elapsed = BYOYOMI_WARNING_SECONDS + 1 - Math.max(0, remainingMs) / 1000;
            const cycles = elapsed * (0.5 + 0.04 * elapsed);
            const opacity = 0.35 + 0.65 * (1 - Math.cos(2 * Math.PI * cycles)) / 2;
            block.style.setProperty('--qi-byoyomi-glow', opacity.toFixed(3));
        }

        function clearByoyomiWarning(panel) {
            panel?.querySelectorAll('.is-byoyomi-urgent').forEach(el => setByoyomiWarning(el, null));
        }

        function resetByoyomiVoice() {
            voicePeriod = null;
            lastSpokenSecond = Infinity;
            pendingAnnouncement = null;
            byoyomiVoice?.stop();
        }

        function byoyomiAnnouncement(slot, timeoutsUsed, settings) {
            if (!(Number(settings.byoyomiSeconds) >= 5)) return null;
            const periodsLeft = (settings.maxTimeouts || 0) - timeoutsUsed;
            if (periodsLeft <= 0) return null;
            const name = periodsLeft === 1 ? 'last' : periodsLeft === 2 ? 'two-left'
                : timeoutsUsed === 0 ? 'start' : null;
            if (!name) return null;
            const announced = slot + ':' + name;
            if (announcedPhases.has(announced)) return null;
            announcedPhases.add(announced);
            return name;
        }

        function updateByoyomiVoice(slot, clockPlayer, active, remainingMs, settings) {
            if (!byoyomiVoice) return;
            if (!active) {
                resetByoyomiVoice();
                return;
            }
            if (!Number.isFinite(remainingMs) || remainingMs <= 0 || (clockSocket && clockSocket.readyState !== 1)) {
                byoyomiVoice.stop();
                return;
            }
            const timeoutsUsed = clockPlayer.timeoutsUsed || 0;
            const period = `${slot}:${S.numberOfHands}:${timeoutsUsed}`;
            if (voicePeriod !== period) {
                resetByoyomiVoice();
                voicePeriod = period;
                pendingAnnouncement = byoyomiAnnouncement(slot, timeoutsUsed, settings);
            }
            if (pendingAnnouncement) {
                const result = byoyomiVoice.play(pendingAnnouncement);
                if (result !== false) pendingAnnouncement = null;
                if (result !== null) return;
            }
            if (byoyomiVoice.isAnnouncing()) return;
            const second = countdownDisplaySeconds(remainingMs);
            if (second > BYOYOMI_WARNING_SECONDS) {
                byoyomiVoice.stop();
            } else if (second > 0 && second < lastSpokenSecond && byoyomiVoice.play(second)) {
                // 提示结束后只读当前显示的数字；校时回跳时不重读。
                lastSpokenSecond = second;
            }
        }

        function receiveClockSync(event) {
            if (typeof event.data !== 'string' || !event.data.includes('"clockSync"')) return;
            let reply;
            try { reply = JSON.parse(event.data); } catch (_) { return; }
            if (reply?.type !== 'clockSync' || reply.id !== clockProbeId || !Number.isFinite(reply.serverNow)) return;
            const receivedAt = performance.now();
            const roundTrip = receivedAt - clockProbeSentAt;
            // 选近期往返最快的样本，降低网络排队和页面卡顿对校时的影响。
            if (!clockSample || roundTrip <= clockSample.roundTrip || receivedAt - clockSample.receivedAt >= 60000) {
                const offset = reply.serverNow - (clockProbeSentAt + roundTrip / 2);
                clockSample = { offset, roundTrip, receivedAt };
            }
        }

        function setClockSocket(socket) {
            if (socket === clockSocket) return;
            clockSocket?.removeEventListener('message', receiveClockSync);
            clockSocket = socket;
            clockSample = null;
            clockProbeSentAt = -Infinity;
            clockSocket?.addEventListener('message', receiveClockSync);
        }

        function elapsedSinceClockUpdate(clock) {
            const now = performance.now();
            if (clock !== observedClock) {
                observedClock = clock;
                clockReceivedAt = now;
            }
            setClockSocket(ctx.getWs?.() || null);
            if (clockSocket?.readyState === 1 && now - clockProbeSentAt >= 15000) {
                clockProbeSentAt = now;
                try { clockSocket.send(JSON.stringify({ type: 'clockSync', id: ++clockProbeId })); } catch (_) { /* 连接已断开 */ }
            }
            if (!Number.isFinite(clock.serverNow)) return now - clockReceivedAt;
            const clockUpdatedAt = clock.clockUpdatedAt ?? clock.serverNow;
            // 校时完成前，从收到快照的时刻起用单调时钟计时。
            const receivedServerNow = clock.serverNow + (now - clockReceivedAt);
            const estimatedServerNow = clockSample ? Math.max(receivedServerNow, now + clockSample.offset) : receivedServerNow;
            return Math.max(0, estimatedServerNow - clockUpdatedAt);
        }

        function updateTimerPanel() {
            const panel = document.getElementById('goTimerPanel');
            const mt = S.matchTime;
            if (!panel || !mt?.settings) resetByoyomiVoice();
            if (!panel) return;
            if (!mt || !mt.settings) {
                announcedPhases.clear();
                clearByoyomiWarning(panel);
                // 时钟设置暂缺时保留已有的计时卡和退出提示。
                const slotsNow = timerSlots(ctx);
                if (S.matchStarted && S._timerPanelUsed && (!slotsNow.player1 || !slotsNow.player2)) {
                    panel.hidden = false;
                    updateTimerAbsence(panel, !slotsNow.player1, !slotsNow.player2);
                } else {
                    panel.hidden = true;
                }
                updateSeatAbsentNotice();
                return;
            }
            panel.hidden = false;
            const rule = mt.clock && mt.clock.ruleLine
                ? `${mt.clock.ruleLine}`
                : (mt.settings.timed === false ? '不限时' : '');
            S._timerPanelUsed = true;
            const slots = timerSlots(ctx);
            const isTimed = mt.settings.timed;
            panel.classList.toggle('is-untimed', isTimed === false);
            const clk = mt.clock;
            const syncMode = clk?.display?.syncMode;
            const gameOver = ctx.getGameOver ? ctx.getGameOver() : S.gameOver;
            const elapsed = isTimed && clk && !gameOver ? elapsedSinceClockUpdate(clk) : 0;
            const mySlot = ctx.getMySlot ? ctx.getMySlot() : S.mySlot;
            let myClockActive = false;
            let myByoyomiMs = null;

            function line(slot) {
                const active = isTimed && (syncMode ? !!clk.display[slot + 'Live'] : clk?.activeSlot === slot);
                const running = active && !gameOver && !clk.paused;
                let countdown = '—';
                let ox = '—';
                let byoyomiMs = null;
                if (isTimed && clk?.player1 && clk.player2) {
                    const p = clk[slot];
                    let ms = p.inByo ? p.byoMs : p.mainMs;
                    if (running && (syncMode || clk.display?.slot === slot)) {
                        const base = syncMode ? clk.display[slot + 'CountdownMs'] : clk.display.countdownMs;
                        ms = Math.max(0, base - elapsed);
                    }
                    countdown = formatHMS(ms);
                    if (slot === mySlot) {
                        myClockActive = active && !gameOver;
                        if (running && p.inByo) myByoyomiMs = byoyomiMs = ms;
                    }
                    const rem = Math.max(0, (mt.settings.maxTimeouts || 0) - (p.timeoutsUsed || 0));
                    const tot = mt.settings.maxTimeouts || 0;
                    ox = `${rem}/${tot}`;
                }
                const el = panel.querySelector('[data-go-timer="' + slot + '"]');
                if (el) {
                    el.querySelector('.go-timer-count').textContent = countdown;
                    el.querySelector('.go-timer-over').textContent = ox;
                    // 不限时：按状态里的 currentPlayer 高亮行棋方。
                    const cur = S._timerPanelCurrentPlayer;
                    const untimedActive = isTimed === false && slot === (cur === 1 ? 'player1' : cur === 2 ? 'player2' : null);
                    el.classList.toggle('is-active', !!active || untimedActive);
                    setByoyomiWarning(el, byoyomiMs);
                    const ruleEl = el.querySelector('.go-timer-rule');
                    if (ruleEl) {
                        // 时钟会逐帧刷新，规则和退出提示只需创建一次。
                        let text = ruleEl.firstElementChild;
                        if (!text) {
                            text = document.createElement('span');
                            const status = document.createElement('span');
                            status.className = 'qi-player-left-status';
                            status.textContent = '已退出';
                            ruleEl.replaceChildren(text, status);
                        }
                        if (text.textContent !== rule) text.textContent = text.title = rule;
                    }
                    const { name, emoji } = timerSideName(slot);
                    setTimerTitle(el.querySelector('.go-timer-title'), name, emoji);
                    el.classList.toggle('is-player-left', !slots[slot]);
                }
            }
            line('player1');
            line('player2');
            updateByoyomiVoice(mySlot, clk?.[mySlot], myClockActive, myByoyomiMs, mt.settings);
            updateSeatAbsentNotice();
        }

        function updateSeatAbsentNotice() {
            let notice = document.getElementById('qiSeatAbsentNotice');
            const panel = document.getElementById('goTimerPanel');
            const parent = panel && panel.parentElement;
            if (!parent) return;
            if (!notice) {
                notice = document.createElement('div');
                notice.id = 'qiSeatAbsentNotice';
                notice.className = 'qi-seat-absent-notice';
                parent.insertBefore(notice, panel.nextSibling);
            }
            const slots = timerSlots(ctx);
            const matchStarted = !!(S.matchStarted || (S.matchTime && S.matchTime.settings));
            const absentBlack = !!(matchStarted && !slots.player1);
            const absentWhite = !!(matchStarted && !slots.player2);
            const panelVisible = panel && !panel.hidden;
            if (!matchStarted || (!absentBlack && !absentWhite)) {
                notice.hidden = true;
                notice.textContent = '';
                return;
            }
            if (panelVisible || (panel && S._timerPanelUsed)) {
                // 分边时间框已能显示「已退出」时不再用提示条
                notice.hidden = true;
                notice.textContent = '';
                return;
            }
            const parts = [];
            if (absentBlack) parts.push(((ctx.slotUi && ctx.slotUi.player1 && ctx.slotUi.player1.absentText) || '黑方已退出'));
            if (absentWhite) parts.push(((ctx.slotUi && ctx.slotUi.player2 && ctx.slotUi.player2.absentText) || '白方已退出'));
            notice.textContent = parts.join('　');
            notice.hidden = !parts.length;
        }

        function resetTimerPanelToInitial() {
            announcedPhases.clear();
            resetByoyomiVoice();
            const panel = document.getElementById('goTimerPanel');
            clearByoyomiWarning(panel);
            if (!panel) return;
            const blocks = panel.querySelectorAll('.go-timer-block');
            blocks.forEach((el) => {
                const c = el.querySelector('.go-timer-count');
                const o = el.querySelector('.go-timer-over');
                const r = el.querySelector('.go-timer-rule');
                const t = el.querySelector('.go-timer-title');
                if (c) c.textContent = '—';
                if (o) o.textContent = '—';
                if (r) r.textContent = '　';
                if (t) {
                    const slot = el.getAttribute('data-go-timer');
                    const { name, emoji } = timerSideName(slot);
                    setTimerTitle(t, name, emoji);
                }
                el.classList.remove('is-active', 'is-player-left');
            });
            panel.hidden = true;
            panel.classList.remove('is-untimed');
            updateSeatAbsentNotice();
        }

        function tickRaf() {
            cancelAnimationFrame(rafId);
            function frame() {
                updateTimerPanel();
                const mt = S.matchTime;
                if (mt && mt.settings && mt.settings.timed && !S.gameOver) rafId = requestAnimationFrame(frame);
            }
            rafId = requestAnimationFrame(frame);
        }

        function applyMatchTimeFromState(msg) {
            if (msg.matchTime === undefined) return;
            S.matchTime = msg.matchTime;
            const nego = msg.matchTime && msg.matchTime.negotiation;
            const my = ctx.getMySlot();
            if (nego && my) {
                const showingWait = !!(ui && ui.wrap && ui.wrap.style.display !== 'none'
                    && ui.waitEl && ui.waitEl.style.display !== 'none');
                if (nego.waitingSlot === my && nego.phase === 'propose') {
                    // 已在等待对方确认时不要被 gameState 重置回提议表单
                    if (!showingWait)
                        openNegotiation({ mode: 'propose', boardSeatOverlay: !!ctx.boardSeatOverlay });
                } else if (nego.waitingSlot === my && nego.phase === 'respond' && nego.proposal
                    && (nego.proposal.ok === true || nego.proposal.timed === false || nego.proposal.timed === true)) {
                    openNegotiation({ mode: 'respond', proposal: nego.proposal, boardSeatOverlay: !!ctx.boardSeatOverlay });
                } else if (nego.waitingSlot !== my && nego.lastProposerSlot === my) {
                    ensureModal();
                    if (typeof ui.clearProposalHintState === 'function') ui.clearProposalHintState();
                    else if (ui.hint) ui.hint.textContent = '';
                    ui.footProp.style.display = 'none';
                    ui.footResp.style.display = 'none';
                    ui.waitEl.style.display = 'block';
                    ui.waitEl.textContent = '等待对方确认...';
                    ui.wrap.style.display = 'flex';
                    ui.wrap.classList.add('qi-time-control-readonly');
                    ui.wrap.querySelectorAll('input, button').forEach((el) => {
                        if (el && el.classList && el.classList.contains('qi-time-control-close')) return;
                        el.disabled = true;
                    });
                    ui.btnAdjust.disabled = false;
                    if (ui.btnClose) ui.btnClose.disabled = false;
                }
            }
            if (msg.matchTime && msg.matchTime.settings) {
                updateTimerPanel();
                tickRaf();
            } else {
                announcedPhases.clear();
                resetByoyomiVoice();
                const panel = document.getElementById('goTimerPanel');
                clearByoyomiWarning(panel);
                if (panel) panel.hidden = true;
            }
        }

        function stop() {
            cancelAnimationFrame(rafId);
            rafId = 0;
            setClockSocket(null);
            observedClock = null;
            closeModal();
            S.matchTime = null;
            resetTimerPanelToInitial();
        }

        function restoreAfterError() {
            ensureModal();
            if (ui && typeof ui.restoreAfterError === 'function')
                ui.restoreAfterError();
        }

        return {
            refreshFriendlyMatch() { if (ui) ui.syncFriendlyMatch(); },
            openVsComputerSetup,
            refreshAiLevelRow,
            handleMessage(msg) {
                switch (msg.type) {
                    case 'timeControlNegotiation':
                        openNegotiation(msg);
                        break;
                    case 'timeControlWaitPeer':
                        ensureModal();
                        if (typeof ui.clearProposalHintState === 'function') ui.clearProposalHintState();
                        else if (ui.hint) ui.hint.textContent = '';
                        ui.footProp.style.display = 'none';
                        ui.footResp.style.display = 'none';
                        ui.waitEl.style.display = 'block';
                        ui.waitEl.textContent = msg.text || '请稍候…';
                        ui.wrap.style.display = 'flex';
                        ui.wrap.classList.add('qi-time-control-readonly');
                        ui.wrap.querySelectorAll('input, button').forEach((el) => {
                            if (el && el.classList && el.classList.contains('qi-time-control-close')) return;
                            el.disabled = true;
                        });
                        ui.btnAdjust.disabled = false;
                        if (ui.btnClose) ui.btnClose.disabled = false;
                        break;
                    case 'timeControlAgreed':
                        closeModal();
                        S.matchTime = S.matchTime || {};
                        S.matchTime.settings = msg.settings;
                        S.matchTime.clock = msg.clock;
                        S.matchTime.negotiation = null;
                        S.matchStarted = true;
                        S.matchStartedOnce = true;
                        updateTimerPanel();
                        tickRaf();
                        ctx.updateTurn();
                        if (typeof ctx.updateReplayUI === 'function') ctx.updateReplayUI();
                        {
                            const edit = document.getElementById('editControls');
                            if (edit && edit.dataset.qiEditFeature === '1') edit.hidden = true;
                        }
                        if (typeof ctx.updateEditModeUI === 'function') ctx.updateEditModeUI();
                        break;
                    case 'timeControlReset':
                        stop();
                        S.matchStarted = false;
                        if (S.matchTime) {
                            S.matchTime.negotiation = null;
                            S.matchTime.settings = null;
                            S.matchTime.clock = null;
                        }
                        updateTimerPanel();
                        ctx.updateTurn();
                        if (typeof ctx.updateReplayUI === 'function') ctx.updateReplayUI();
                        {
                            const edit = document.getElementById('editControls');
                            if (edit && edit.dataset.qiEditFeature === '1') edit.hidden = false;
                        }
                        if (typeof ctx.updateEditModeUI === 'function') ctx.updateEditModeUI();
                        break;
                    case 'clockUpdate':
                        if (S.matchTime) S.matchTime.clock = msg.clock;
                        updateTimerPanel();
                        break;
                    default:
                        break;
                }
            },
            applyMatchTimeFromState,
            updateTimerPanel,
            stop,
            restoreAfterError,
            closeDialog: closeModal
        };
    }

    /**
     * 试下模式的「虚着 / 悔棋」：实现在公共绘制模块里（QiWeiqiSquarePageRuntime），
     * 这里只做转发——room.js 由多个 IIFE 组成，跨块调用必须走 global。
     */
    function qiRoomRuntime() {
        return (typeof window !== 'undefined' ? window : global).QiWeiqiSquarePageRuntime;
    }
    function qiSyncTryPlayActionButtons(pageState) {
        const rt = qiRoomRuntime();
        if (rt && typeof rt.syncTryPlayActionButtons === 'function') rt.syncTryPlayActionButtons(pageState);
    }
    function qiTryPlayPassDefault(ctx) {
        const rt = qiRoomRuntime();
        return !!(rt && typeof rt.tryPlayPassDefault === 'function' && rt.tryPlayPassDefault(ctx));
    }
    function qiTryPlayUndoDefault(ctx) {
        const rt = qiRoomRuntime();
        return !!(rt && typeof rt.tryPlayUndoDefault === 'function' && rt.tryPlayUndoDefault(ctx));
    }

    /**
     * 试下模式的「虚着 / 悔棋」按钮接管（在 createWeiqiMessageBindings 里统一安装）：
     * - 显隐：进入试下给 body 加 qi-tryplay（CSS 用 !important 覆盖各棋种自己写的 display），退出即移除。
     *   各棋种进入/退出试下的路径五花八门（还有 seatOverlayOnly 短路、自绘棋种自定义按钮），
     *   所以这里用观察器跟随「试下 / 试下结束」按钮与步数显示的变化。
     * - 点击：用 document 捕获阶段拦截，避免各棋种自己的对局处理器（如悔棋要给对手发申请）在试下里生效。
     */
    function qiInstallTryPlayActionControls(opts) {
        if (typeof document === 'undefined') return;
        const state = opts.pageState;
        const inTryPlay = () => !!(state && state.tryPlayMode);
        let lastTryPlayOn = null;
        const syncTryPlayUi = () => {
            const on = inTryPlay();
            qiSyncTryPlayActionButtons(state);
            if (on === lastTryPlayOn) return;
            lastTryPlayOn = on;
            // 试下要让出棋盘：座位浮层（qi-seat-overlay）会盖住棋盘、吃掉落子/悬停点击。
            // 用公共「试下」按钮进入的棋种会自己设置这个标志，自带按钮的棋种（黑白棋/路墙棋等）不会。
            state.seatOverlayForceHide = on;
            if (typeof opts.refreshSeatOverlay === 'function') opts.refreshSeatOverlay();
        };
        syncTryPlayUi();
        if (typeof MutationObserver !== 'undefined' && !state._qiTryPlayObserver) {
            const observed = { attributes: true, attributeFilter: ['style', 'class'], childList: true, subtree: true, characterData: true };
            const observer = new MutationObserver(syncTryPlayUi);
            for (const id of ['tryPlayBtn', 'replayStepDisplay']) {
                const el = document.getElementById(id);
                if (el) observer.observe(el, observed);
            }
            state._qiTryPlayObserver = observer;
        }
        if (state._qiTryPlayClickHooked) return;
        state._qiTryPlayClickHooked = true;
        document.addEventListener('click', (e) => {
            if (!inTryPlay()) return;
            const target = e.target && e.target.closest ? e.target.closest('#passBtn, #undoBtn') : null;
            if (!target) return;
            // 拦下棋种自己的处理器：试下里虚着/悔棋直接生效，不需要对方同意，也不发任何消息
            e.stopImmediatePropagation();
            e.preventDefault();
            if (target.id === 'passBtn') opts.runPass();
            else opts.runUndo();
        }, true);
    }

    function installNewGameOptions(newGameBtn, requestNewGame) {
        const controls = document.createElement('div');
        controls.className = 'qi-new-game-controls';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'ctrl-btn qi-new-game-toggle';
        toggle.textContent = '▾';
        toggle.setAttribute('aria-label', '展开新局选项');

        const menu = document.createElement('div');
        menu.id = 'qiNewGameOptions';
        menu.className = 'qi-new-game-options';
        toggle.setAttribute('aria-controls', menu.id);
        const setOpen = open => {
            menu.hidden = !open;
            toggle.setAttribute('aria-expanded', String(open));
        };
        setOpen(false);
        for (const [text, reuseOpening] of [
            ['在新棋盘上开始新局', false],
            ['在当前棋盘上开始新局', true]
        ]) {
            const item = document.createElement('button');
            item.type = 'button';
            item.textContent = text;
            item.onclick = () => {
                setOpen(false);
                toggle.focus();
                requestNewGame(reuseOpening);
            };
            menu.append(item);
        }
        newGameBtn.before(controls);
        controls.append(newGameBtn, toggle, menu);
        toggle.onclick = () => setOpen(menu.hidden);
        newGameBtn.addEventListener('click', () => setOpen(false));
        document.addEventListener('pointerdown', event => {
            if (!controls.contains(event.target)) setOpen(false);
        });
        controls.addEventListener('focusout', event => {
            if (!controls.contains(event.relatedTarget)) setOpen(false);
        });
        controls.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || menu.hidden) return;
            event.preventDefault();
            setOpen(false);
            toggle.focus();
        });
    }

    function createWeiqiMessageBindings(ctx) {
        const S = ctx.pageState;
        if (!S) throw new Error('createWeiqiMessageBindings requires ctx.pageState (page state object, e.g. ps)');
        if (!global.__qiTsumego) penViewState = S;
        if (ctx.pieceBoardMarks && !global.__qiTsumego) qiRoomRuntime().installPieceBoardMarks(ctx);
        if (global.__qiTsumego) global.QiTsumego.attachReplay(ctx);
        const onRoomMessage = createMoveSound(qiRoomGameId(), S);
        const recordTreeController = window.QiRoomRecordTree ? window.QiRoomRecordTree.create(ctx) : null;
        const vsComputerBtn = document.getElementById('vsComputerBtn');
        let lastBusyAlertAt = 0;
        let mtCtl = ctx.standardWeiqiMatchTime ? qiCreateStandardWeiqiMatchTimeController(ctx) : null;
        function runTryPlayPass() {
            if (typeof ctx.tryPlayPass === 'function') return ctx.tryPlayPass();
            return qiTryPlayPassDefault(ctx);
        }
        function runTryPlayUndo() {
            if (typeof ctx.tryPlayUndo === 'function') return ctx.tryPlayUndo();
            return qiTryPlayUndoDefault(ctx);
        }
        // 试下模式的虚着/悔棋：装在函数最前面，seatOverlayOnly 的棋种（黑白棋/路墙棋等）也会生效
        qiInstallTryPlayActionControls({
            pageState: S,
            runPass: runTryPlayPass,
            runUndo: runTryPlayUndo,
            refreshSeatOverlay: () => { if (typeof updateSeatOverlay === 'function') updateSeatOverlay(); }
        });
        function ensureMatchTimeCtl() {
            if (!mtCtl) mtCtl = qiCreateStandardWeiqiMatchTimeController(ctx);
            return mtCtl;
        }
        if (S.seatOverlayLocalHide === undefined) S.seatOverlayLocalHide = false;
        if (S.seatOverlayForceHide === undefined) S.seatOverlayForceHide = false;
        if (S._prevSeatVacant === undefined) S._prevSeatVacant = null;
        if (S.katagoAvailable === undefined) S.katagoAvailable = false;
        if (S.computerSlot === undefined) S.computerSlot = null;
        function canUseSeat(seat) {
            return S.seatAvailability?.[seat] !== false;
        }

        function syncSoloRoomState(msg) {
            const data = msg.type === 'joined' ? msg.state : msg;
            if (!data) return;
            if (msg.type === 'joined' || data.seatAvailability) S.seatAvailability = data.seatAvailability;
            if (data.soloMode !== undefined) S.soloMode = data.soloMode;
            if (data.soloOccupied !== undefined) S.soloOccupied = !!data.soloOccupied;
            global.__qiSoloSeatState = { soloMode: S.soloMode, soloOccupied: S.soloOccupied };
        }

        /** 座位 → 执方名（服务端下发的 sideLabels 优先，其次插件 slotUi，兜底黑/白） */
        function qiSideNameOfSlot(slot) {
            if (!slot) return '';
            if (S.sideLabels && S.sideLabels[slot]) return String(S.sideLabels[slot]);
            const ui = ctx.slotUi && ctx.slotUi[slot];
            if (ui && ui.name) return String(ui.name);
            return slot === 'player1' ? '黑方' : '白方';
        }
        /** 胜方座位 → 「黑胜/白胜/红胜…」：按实际执方名（player1 未必执黑），不写死黑白 */
        function qiWinTextOfSlot(slot) {
            if (slot === 'draw') return '和棋';
            const name = qiSideNameOfSlot(slot);
            return name ? name.replace(/方$/, '') + '胜' : '';
        }

        /* ---------- 棋谱导出 / 导入（含 SGF） ---------- */

        /** 房间棋种 id（插件把它当 gameType 传进来；短链页再兜底 window.__qiRoomRoute） */
        function qiRoomGameId() {
            const route = (typeof window !== 'undefined' && window.__qiRoomRoute) || null;
            return String(ctx.gameType || (route && route.gameType) || '');
        }

        /** 棋谱文件名前缀：插件 ctx → 棋种 shell 配置 → 「棋谱」（与各插件 downloadRecord 的口径一致） */
        function qiRecordPrefix() {
            if (ctx.recordDownloadPrefix) return String(ctx.recordDownloadPrefix);
            const plugins = (typeof window !== 'undefined' && window.RoomPlugins) || null;
            const plugin = plugins && plugins[qiRoomGameId()];
            const shell = plugin && plugin.shell;
            if (shell && shell.recordDownloadPrefix) return String(shell.recordDownloadPrefix);
            return '棋谱';
        }

        function qiRecordFileStamp() {
            const now = new Date();
            const pad = (n) => String(n).padStart(2, '0');
            return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        }

        function qiDownloadTextFile(text, filename, mime) {
            const blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }

        let qiSgfMissingWarned = false;

        /** 导出棋谱：能导 SGF 时问一句格式（JSON 走插件自己的 downloadRecord，SGF 走公共转换） */
        function qiExportRecordWithFormatChoice(data) {
            const Sgf = (typeof window !== 'undefined' && window.QiSgf) || null;
            const gameId = qiRoomGameId();
            const check = Sgf && data ? Sgf.canExportSgf(data, gameId) : { ok: false };
            if (!check.ok) {
                // 脚本没加载（/qi/sgf.js 404）时只有 JSON 一条路，别静默——留一条控制台线索
                if (!Sgf && !qiSgfMissingWarned && typeof console !== 'undefined' && console.warn) {
                    qiSgfMissingWarned = true;
                    console.warn('[sgf] 未加载 /qi/sgf.js：本次只导出 JSON 棋谱（服务端需已更新，且页面要加载到该脚本）。');
                }
                ctx.downloadRecord(data);
                return;
            }
            const prefix = qiRecordPrefix();
            qiConfirm('请选择格式。SGF格式可能会损失信息。',
                { title: '导出棋谱', okText: 'JSON 棋谱', extraText: 'SGF 棋谱', cancelText: '取消' })
                .then((choice) => {
                    if (choice === 'extra') {
                        try {
                            const text = Sgf.recordToSgf(data, { gameId });
                            qiDownloadTextFile(text, `${prefix}_${qiRecordFileStamp()}.sgf`, 'application/x-go-sgf;charset=utf-8');
                        } catch (err) {
                            qiAlert('SGF 导出失败：' + ((err && err.message) ? err.message : err));
                        }
                        return;
                    }
                    if (choice === true) ctx.downloadRecord(data);
                });
        }

        /** SGF 导入：转成站内棋谱再走原来的 importRecord（服务端不用改） */
        function qiImportSgfText(text) {
            const Sgf = (typeof window !== 'undefined' && window.QiSgf) || null;
            if (!Sgf) { qiAlert('SGF 解析脚本没加载（/qi/sgf.js）'); return; }
            const res = Sgf.sgfToRecord(text, { gameId: qiRoomGameId() });
            if (!res.ok) { qiAlert(res.error || 'SGF 解析失败'); return; }
            if (!S.ws || S.ws.readyState !== WebSocket.OPEN) { qiAlert('连接已断开，稍后再试。'); return; }
            S.ws.send(JSON.stringify({ type: 'importRecord', data: res.record }));
        }

        function canStartVsComputer() {
            const slots = (ctx.getSlots && ctx.getSlots()) || S.slots || {};
            const mySlot = ctx.getMySlot ? ctx.getMySlot() : S.mySlot;
            const seatedCount = (slots.player1 ? 1 : 0) + (slots.player2 ? 1 : 0);
            const matchStarted = !!(S.matchStarted || (S.matchTime && S.matchTime.settings));
            return !!S.katagoAvailable
                && !matchStarted
                && !S.computerSlot
                && !S.gameOver
                && !S.replayMode
                && !S.waitingScoreConfirm
                && (seatedCount === 0 || (seatedCount === 1 && mySlot));
        }
        function canShowComputerOnSeatOverlay() {
            const slots = (ctx.getSlots && ctx.getSlots()) || S.slots || {};
            const mySlot = ctx.getMySlot ? ctx.getMySlot() : S.mySlot;
            return !!vsComputerBtn && !S.soloMode && !mySlot && !slots.player1 && !slots.player2
                && canStartVsComputer();
        }
        function updateVsComputerBtn() {
            if (vsComputerBtn) vsComputerBtn.style.display = canStartVsComputer() ? '' : 'none';
            // 子棋类的引擎状态可能晚于盘面同步，面板和蒙版按钮必须一起刷新。
            if (ctx.boardSeatOverlay) {
                const visible = canShowComputerOnSeatOverlay();
                getSeatOverlayMounts().forEach(container => {
                    const button = container.querySelector(':scope > .qi-seat-overlay [data-seat-action="computer"]');
                    if (button) button.hidden = !visible;
                });
            }
        }
        if (vsComputerBtn) {
            vsComputerBtn.onclick = () => {
                if (!S.ws || S.ws.readyState !== WebSocket.OPEN) return;
                if (!S.katagoAvailable || S.computerSlot || S.matchStarted) return;
                // 尽早预热（openVsComputerSetup 内也会再发，服务端幂等）
                S.ws.send(JSON.stringify({ type: 'prepareVsComputer' }));
                const ctl = ensureMatchTimeCtl();
                if (ctl && typeof ctl.openVsComputerSetup === 'function') ctl.openVsComputerSetup();
            };
        }

        if (global.RoomChat && typeof global.RoomChat.bindSlotContext === 'function') {
            global.RoomChat.bindSlotContext({
                onRoomMessage,
                slotUi: ctx.slotUi || null,
                getWs: typeof ctx.getWs === 'function' ? ctx.getWs : null
            });
        }

        function vacantCount(slots) {
            let n = 0;
            if (!slots || !slots.player1) n++;
            if (!slots || !slots.player2) n++;
            return n;
        }

        /** 新局 / 房间重置：清除本地编辑开局缓存与勾选 UI，并重新显示编辑选项 */
        function clearLocalEditCachesForNewGame() {
            S.liveOpeningBoard = null;
            S._editCommitSnapshot = null;
            S._editCommitPending = false;
            S._editLocalBoard = null;
            S.editDirty = false;
            S.editModeEnabled = false;
            if (S.userBoardMarks && typeof S.userBoardMarks === 'object') {
                for (const k of Object.keys(S.userBoardMarks)) delete S.userBoardMarks[k];
            }
            if (global.QiBoardMarks && typeof global.QiBoardMarks.clear === 'function') {
                try { global.QiBoardMarks.clear(); } catch (e) { /* ignore */ }
            }
            if (global.QiBoardEditUi && typeof global.QiBoardEditUi.clear === 'function') {
                try { global.QiBoardEditUi.clear(); } catch (e) { /* ignore */ }
            }
            const editModeCheckbox = document.getElementById('editModeCheckbox');
            const editToolSelect = document.getElementById('editToolSelect');
            const clearBoardBtn = document.getElementById('clearBoardBtn');
            const editControls = document.getElementById('editControls');
            S._suppressEditCheckboxChange = true;
            if (editModeCheckbox) {
                editModeCheckbox.checked = false;
                editModeCheckbox.disabled = false;
            }
            S._suppressEditCheckboxChange = false;
            if (editToolSelect) editToolSelect.classList.add('hidden');
            if (clearBoardBtn) clearBoardBtn.classList.add('hidden');
            if (editControls && editControls.dataset.qiEditFeature === '1') editControls.hidden = false;
            if (typeof ctx.updateEditModeUI === 'function') {
                try { ctx.updateEditModeUI(); } catch (e) { /* ignore */ }
            }
        }

        function noteSeatVacancyChange() {
            const slots = ctx.getSlots();
            const v = vacantCount(slots);
            if (S._prevSeatVacant != null && v > S._prevSeatVacant)
                S.seatOverlayLocalHide = false;
            S._prevSeatVacant = v;
        }

        function refreshColorStatus() {
            if (!ctx.colorStatus) return;
            const mySlot = ctx.getMySlot();
            const matchStarted = !!(S.matchStarted || (S.matchTime && S.matchTime.settings));
            if (!mySlot) {
                ctx.colorStatus.innerText = '观战';
                return;
            }
            const ui = (ctx.slotUi && ctx.slotUi[mySlot]) || null;
            const name = (ui && (ui.statusText || ui.name)) || (mySlot === 'player1' ? '黑方' : '白方');
            if (S.localPlay)
                ctx.colorStatus.innerText = `本地对战 · ${name}`;
            else if (ctx.boardSeatOverlay && !matchStarted)
                ctx.colorStatus.innerText = '已落座';
            else {
                ctx.colorStatus.innerText = `已选择: ${name}`;
            }
        }

        function getSeatOverlayMounts() {
            if (ctx.seatOverlayDualBoards) {
                const wraps = document.querySelectorAll('.dual-boards .board-wrap');
                if (wraps.length) return Array.from(wraps);
            }
            const sel = ctx.seatOverlayContainer || '.board-container';
            const c = document.querySelector(sel);
            return c ? [c] : [];
        }

        /** 600×600 画布坐标下的伪外框顶点（与三角/六角绘制一致） */
        function defaultSeatOverlayVertices(shape) {
            if (shape === 'triangle') {
                return [
                    { x: 300, y: 38.49364905389035 },
                    { x: 11.02885682970026, y: 539.0063509461097 },
                    { x: 588.9711431702997, y: 539.0063509461097 }
                ];
            }
            if (shape === 'hexagon') {
                const pts = [];
                for (let i = 0; i < 6; i++) {
                    const a = (i * 60) * Math.PI / 180;
                    pts.push({ x: 300 + 280 * Math.cos(a), y: 300 + 280 * Math.sin(a) });
                }
                return pts;
            }
            return null;
        }

        function defaultSeatOverlayCornerRadius(shape) {
            if (shape === 'triangle') return 3;
            if (shape === 'hexagon') return 12;
            if (shape === 'rhombus') return 4;
            return 0;
        }

        /**
         * 与棋盘外框完全同一套 canvas arcTo 路径（三角/六角/菱三角 drawRounded*）。
         */
        function traceRoundedPolygon(ctx2d, vertices, radius) {
            global.QiSquareWeiqiCanvas.traceRoundedPolygon(ctx2d, vertices, radius);
        }

        function resolveSeatOverlayShapeGeom() {
            let vertices = null;
            let radius = null;
            if (typeof ctx.getSeatOverlayVertices === 'function') {
                try {
                    const v = ctx.getSeatOverlayVertices();
                    if (Array.isArray(v) && v.length >= 3) vertices = v;
                } catch (e) { /* ignore */ }
            }
            if (typeof ctx.seatOverlayCornerRadius === 'number' && ctx.seatOverlayCornerRadius >= 0)
                radius = ctx.seatOverlayCornerRadius;
            if (!vertices && typeof ctx.getSeatOverlayPolygonPoints === 'function') {
                try {
                    const custom = ctx.getSeatOverlayPolygonPoints();
                    if (custom && typeof custom === 'string') {
                        vertices = custom.trim().split(/\s+/).map((pair) => {
                            const [x, y] = pair.split(',').map(Number);
                            return { x, y };
                        }).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
                    }
                } catch (e) { /* ignore */ }
            }
            if (!vertices)
                vertices = defaultSeatOverlayVertices(ctx.seatOverlayShape);
            if (radius == null)
                radius = defaultSeatOverlayCornerRadius(ctx.seatOverlayShape);
            if (!vertices || vertices.length < 3) return null;
            return { vertices, radius: radius || 0 };
        }

        function layoutSeatOverlayToCanvas(container, overlay) {
            // 蒙版一律对齐主棋盘 canvas（跳过蒙版自身的 shape canvas）：木色画布=棋盘外观，
            // 与其它棋类一致。画布可能小于容器（象棋画布居中留边），因此不能用容器 inset。
            const boardCanvas = Array.from(container.querySelectorAll('canvas')).find(
                (c) => !c.matches('.qi-seat-overlay-shape-canvas, .board-pen-layer') && c.getBoundingClientRect().width > 0
            ) || null;
            const target = boardCanvas;
            if (!target) {
                overlay.style.left = '';
                overlay.style.top = '';
                overlay.style.width = '';
                overlay.style.height = '';
                overlay.style.right = '';
                overlay.style.bottom = '';
                overlay.style.inset = '';
                return null;
            }
            const cRect = target.getBoundingClientRect();
            const pRect = container.getBoundingClientRect();
            if (!cRect.width || !pRect.width) return target;
            overlay.style.inset = 'auto';
            overlay.style.right = 'auto';
            overlay.style.bottom = 'auto';
            // 木棋盘左右各有 1px 包边，底部有 5px 厚度（room.css 的实色投影）。
            const wood = target.matches('body.qi-match:not(.qi-room-transparent-canvas) #goBoard')
                && !overlay.classList.contains('qi-seat-overlay--shaped');
            overlay.style.left = `${cRect.left - pRect.left - container.clientLeft - (wood ? 1 : 0)}px`;
            overlay.style.top = `${cRect.top - pRect.top - container.clientTop}px`;
            overlay.style.width = `${cRect.width + (wood ? 2 : 0)}px`;
            overlay.style.height = `${cRect.height + (wood ? 5 : 0)}px`;
            overlay.style.borderRadius = wood ? '3px' : getComputedStyle(target).borderRadius;
            return target;
        }

        function applySeatOverlayShape(overlay, container) {
            overlay.classList.remove(
                'qi-seat-overlay--shaped',
                'qi-seat-overlay--triangle',
                'qi-seat-overlay--hexagon',
                'qi-seat-overlay--rhombus'
            );
            const geom = resolveSeatOverlayShapeGeom();
            const oldSvg = overlay.querySelector(':scope > .qi-seat-overlay-shape-svg');
            if (oldSvg) oldSvg.remove();
            let shapeCanvas = overlay.querySelector(':scope > .qi-seat-overlay-shape-canvas');
            if (!geom) {
                if (shapeCanvas) shapeCanvas.remove();
                layoutSeatOverlayToCanvas(container, overlay);
                return;
            }
            overlay.classList.add('qi-seat-overlay--shaped');
            if (ctx.seatOverlayShape === 'triangle')
                overlay.classList.add('qi-seat-overlay--triangle');
            else if (ctx.seatOverlayShape === 'hexagon')
                overlay.classList.add('qi-seat-overlay--hexagon');
            else if (ctx.seatOverlayShape === 'rhombus')
                overlay.classList.add('qi-seat-overlay--rhombus');
            if (!shapeCanvas) {
                shapeCanvas = document.createElement('canvas');
                shapeCanvas.className = 'qi-seat-overlay-shape-canvas';
                shapeCanvas.setAttribute('aria-hidden', 'true');
                // 内联压过全局 canvas 木纹/阴影，避免正方形框盖住棋盘
                shapeCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;max-width:none;aspect-ratio:auto;background:transparent;border:none;border-radius:0;box-shadow:none;pointer-events:none;z-index:0;display:block;margin:0;padding:0;';
                overlay.insertBefore(shapeCanvas, overlay.firstChild);
            } else {
                shapeCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;max-width:none;aspect-ratio:auto;background:transparent;border:none;border-radius:0;box-shadow:none;pointer-events:none;z-index:0;display:block;margin:0;padding:0;';
            }
            layoutSeatOverlayToCanvas(container, overlay);
            // 蒙版多边形顶点坐标以 600×600 逻辑画布为基准（默认顶点与各插件的 seatOverlayShape 顶点均为 600 基准）。
            // 棋盘 canvas 物理尺寸会被 dpr 放大（600×dpr），不能用作 viewSize，否则 dpr>1 时蒙版形状只覆盖棋盘左上角。
            const viewSize = Number(ctx.seatOverlayViewSize) > 0 ? Number(ctx.seatOverlayViewSize) : 600;
            if (shapeCanvas.width !== viewSize) shapeCanvas.width = viewSize;
            if (shapeCanvas.height !== viewSize) shapeCanvas.height = viewSize;
            const sctx = shapeCanvas.getContext('2d');
            sctx.setTransform(1, 0, 0, 1, 0, 0);
            sctx.clearRect(0, 0, viewSize, viewSize);
            sctx.fillStyle = 'rgba(70, 70, 70, 0.75)';
            traceRoundedPolygon(sctx, geom.vertices, geom.radius);
            sctx.fill();
        }

        function setAllSeatOverlaysHidden(hidden) {
            getSeatOverlayMounts().forEach((container) => {
                const o = container.querySelector(':scope > .qi-seat-overlay');
                if (o) o.hidden = hidden;
            });
        }

        function ensureSeatOverlay() {
            const mounts = getSeatOverlayMounts();
            if (!mounts.length) return null;
            let primary = null;
            mounts.forEach((container, idx) => {
                let overlay = container.querySelector(':scope > .qi-seat-overlay');
                if (!overlay) {
                    overlay = document.createElement('div');
                    overlay.className = 'qi-seat-overlay';
                    if (idx === 0) {
                        const contB = (ctx.slotUi && ctx.slotUi.player1 && ctx.slotUi.player1.continueText) || '继续执黑';
                        const contW = (ctx.slotUi && ctx.slotUi.player2 && ctx.slotUi.player2.continueText) || '继续执白';
                        overlay.innerHTML =
                            '<div class="qi-seat-overlay-inner">' +
                            '<button type="button" class="qi-seat-overlay-btn" data-seat-action="sit">落座</button>' +
                            '<button type="button" class="qi-seat-overlay-btn" data-seat-action="computer" hidden>与电脑对战</button>' +
                            '<button type="button" class="qi-seat-overlay-btn" data-seat-action="local" hidden>本地对战</button>' +
                            '<button type="button" class="qi-seat-overlay-btn" data-seat-action="continue-solo" hidden>继续</button>' +
                            `<button type="button" class="qi-seat-overlay-btn" data-seat-action="continue-player1">${contB}</button>` +
                            `<button type="button" class="qi-seat-overlay-btn" data-seat-action="continue-player2">${contW}</button>` +
                            '<button type="button" class="qi-seat-overlay-btn qi-seat-overlay-btn--secondary" data-seat-action="cancel">取消</button>' +
                            '</div>';
                        overlay.addEventListener('click', (e) => {
                            const btn = e.target.closest('[data-seat-action]');
                            if (!btn || btn.disabled) return;
                            const action = btn.getAttribute('data-seat-action');
                            const w = ctx.getWs();
                            if (action === 'cancel') {
                                S.seatOverlayLocalHide = true;
                                updateSeatOverlay();
                                return;
                            }
                            if (!w || w.readyState !== WebSocket.OPEN) return;
                            const slots = ctx.getSlots();
                            if (action === 'continue-solo') {
                                if (!S.soloMode || S.soloOccupied || !canUseSeat('solo') || S._soloResumePending) return;
                                S._soloResumePending = true;
                                btn.disabled = true;
                                w.send(JSON.stringify({ type: 'continueSoloGame' }));
                            } else if (action === 'computer' || action === 'local') {
                                if (slots.player1 || slots.player2 || S.matchStarted || S.gameOver) return;
                                if (action === 'computer') {
                                    if (vsComputerBtn) vsComputerBtn.click();
                                } else {
                                    w.send(JSON.stringify({ type: 'startLocalGame' }));
                                }
                            } else if (action === 'sit') {
                                if (slots.player1 && slots.player2) return;
                                const color = !slots.player1 ? 'player1' : (!slots.player2 ? 'player2' : null);
                                if (!color) return;
                                // takeSeat：新协议由服务端分配；selectColor：兼容旧服务端
                                w.send(JSON.stringify({ type: 'takeSeat' }));
                                w.send(JSON.stringify({ type: 'selectColor', color }));
                                S._optimisticSeat = color;
                                S._seatRetryOther = true;
                                ctx.setMySlot(color);
                                slots[color] = true;
                                refreshColorStatus();
                                updateSeatOverlay();
                                if (typeof ctx.updateTurn === 'function') ctx.updateTurn();
                            } else if (action === 'continue-player1' || action === 'continue-player2') {
                                const color = action === 'continue-player1' ? 'player1' : 'player2';
                                if (canUseSeat(color)) w.send(JSON.stringify({ type: 'takeSeat', color }));
                            }
                        });
                    } else {
                        overlay.classList.add('qi-seat-overlay--mute');
                    }
                    container.appendChild(overlay);
                    // 工具栏和字体加载也会改变实际棋盘尺寸，不一定触发 window.resize。
                    if (window.ResizeObserver) {
                        const observer = new ResizeObserver(() => {
                            if (!overlay.isConnected) observer.disconnect();
                            else if (!overlay.hidden) applySeatOverlayShape(overlay, container);
                        });
                        observer.observe(container);
                        container.querySelectorAll('canvas:not(.board-pen-layer)').forEach(c => observer.observe(c));
                    }
                    if (!S._seatOverlayResizeBound) {
                        S._seatOverlayResizeBound = true;
                        window.addEventListener('resize', () => {
                            if (!ctx.boardSeatOverlay) return;
                            getSeatOverlayMounts().forEach((c) => {
                                const o = c.querySelector(':scope > .qi-seat-overlay');
                                if (o) applySeatOverlayShape(o, c);
                            });
                        });
                    }
                }
                applySeatOverlayShape(overlay, container);
                if (idx === 0) primary = overlay;
            });
            return primary;
        }

        function notifySeatOverlayVisibility() {
            let visible = false;
            getSeatOverlayMounts().forEach((c) => {
                const o = c.querySelector(':scope > .qi-seat-overlay');
                if (o && !o.hidden) visible = true;
            });
            if (typeof ctx.onSeatOverlayUpdated === 'function') {
                try { ctx.onSeatOverlayUpdated({ visible }); } catch (e) { /* ignore */ }
            }
        }

        function updateSeatOverlay() {
            if (!ctx.boardSeatOverlay) return;
            noteSeatVacancyChange();
            const overlay = ensureSeatOverlay();
            if (!overlay) {
                notifySeatOverlayVisibility();
                return;
            }

            const slots = ctx.getSlots();
            const mySlot = ctx.getMySlot();
            const matchStarted = !!(S.matchStarted || (S.matchTime && S.matchTime.settings));
            const btnSit = overlay.querySelector('[data-seat-action="sit"]');
            const btnCB = overlay.querySelector('[data-seat-action="continue-player1"]');
            const btnCW = overlay.querySelector('[data-seat-action="continue-player2"]');
            const btnCancel = overlay.querySelector('[data-seat-action="cancel"]');
            const btnComputer = overlay.querySelector('[data-seat-action="computer"]');
            const btnLocal = overlay.querySelector('[data-seat-action="local"]');
            const btnContinueSolo = overlay.querySelector('[data-seat-action="continue-solo"]');
            if (btnContinueSolo) btnContinueSolo.hidden = true;
            const hideForPage = !!ctx.hideSeatOverlay?.();
            if (S.soloMode) {
                [btnSit, btnCB, btnCW, btnCancel, btnComputer, btnLocal].forEach((button) => { if (button) button.hidden = true; });
                const vacant = !mySlot && !S.soloOccupied && canUseSeat('solo') && !S.tryPlayMode;
                if (btnCancel) btnCancel.hidden = !vacant;
                if (btnContinueSolo) {
                    btnContinueSolo.hidden = !vacant;
                    btnContinueSolo.disabled = !!S._soloResumePending;
                }
                setAllSeatOverlaysHidden(!vacant || S.seatOverlayLocalHide || hideForPage);
                refreshColorStatus();
                updatePlayerLeftIndicators();
                notifySeatOverlayVisibility();
                return;
            }
            const canStartSolo = !matchStarted && !mySlot && !slots.player1 && !slots.player2 && !S.gameOver;
            if (btnComputer) btnComputer.hidden = !canShowComputerOnSeatOverlay();
            if (btnLocal) btnLocal.hidden = !canStartSolo;

            const gameOver = typeof ctx.getGameOver === 'function' && !!ctx.getGameOver();
            const forceHide = !!(S.seatOverlayForceHide || hideForPage || S.tryPlayMode || (S.replayMode && !matchStarted));
            if (forceHide || S.seatOverlayLocalHide || gameOver) {
                /* 对局已结束：不再提供续坐蒙版，进入者直接观战 */
                setAllSeatOverlaysHidden(true);
                refreshColorStatus();
                updatePlayerLeftIndicators();
                notifySeatOverlayVisibility();
                return;
            }

            if (matchStarted && mySlot) {
                setAllSeatOverlaysHidden(true);
                refreshColorStatus();
                updatePlayerLeftIndicators();
                notifySeatOverlayVisibility();
                return;
            }

            if (!matchStarted) {
                if (mySlot) {
                    setAllSeatOverlaysHidden(true);
                    refreshColorStatus();
                    updatePlayerLeftIndicators();
                    notifySeatOverlayVisibility();
                    return;
                }
                const bothFull = !!(slots.player1 && slots.player2);
                if (btnSit) {
                    btnSit.hidden = false;
                    btnSit.disabled = bothFull;
                }
                if (btnCB) btnCB.hidden = true;
                if (btnCW) btnCW.hidden = true;
                if (btnCancel) btnCancel.hidden = false;
                setAllSeatOverlaysHidden(false);
                refreshColorStatus();
                updatePlayerLeftIndicators();
                notifySeatOverlayVisibility();
                return;
            }

            const needPlayer1 = !slots.player1 && canUseSeat('player1');
            const needPlayer2 = !slots.player2 && canUseSeat('player2');
            if (!needPlayer1 && !needPlayer2) {
                setAllSeatOverlaysHidden(true);
                refreshColorStatus();
                updatePlayerLeftIndicators();
                notifySeatOverlayVisibility();
                return;
            }
            if (btnSit) btnSit.hidden = true;
            if (btnCB) {
                btnCB.hidden = !needPlayer1;
                btnCB.disabled = false;
            }
            if (btnCW) {
                btnCW.hidden = !needPlayer2;
                btnCW.disabled = false;
            }
            if (btnCancel) btnCancel.hidden = false;
            setAllSeatOverlaysHidden(false);
            refreshColorStatus();
            updatePlayerLeftIndicators();
            notifySeatOverlayVisibility();
        }

        function updateRadioStylesForSeatOverlay() {
            updateSeatOverlay();
        }

        function handleSeatOverlayMessage(msg) {
            if (!ctx.boardSeatOverlay || !msg) return false;
            syncSoloRoomState(msg);
            if (ctx.seatOverlayOnly && recordTreeController) recordTreeController.handle(msg);
            const state = msg.type === 'joined' ? msg.state : msg;
            if (state) {
                if (state.localPlay !== undefined) S.localPlay = !!state.localPlay;
                if (state.katagoAvailable !== undefined) S.katagoAvailable = !!state.katagoAvailable;
                if (state.computerSlot !== undefined) S.computerSlot = state.computerSlot;
            }
            switch (msg.type) {
                case 'roomSeatAvailability':
                case 'soloSeatState':
                    S._soloResumePending = false;
                    updateSeatOverlay();
                    return true;
                case 'joined':
                    S.seatOverlayLocalHide = false;
                    S.seatOverlayForceHide = false;
                    if (msg.state && msg.state.boardSeatOverlay) ctx.boardSeatOverlay = true;
                    if (msg.state && msg.state.hostSlot !== undefined) {
                        S.hostSlot = msg.state.hostSlot;
                        if (ctx.getMySlot()) S.isHost = ctx.getMySlot() === msg.state.hostSlot;
                    }
                    updateSeatOverlay();
                    return true;
                case 'slotOccupied':
                case 'slotReleased':
                case 'playerLeft':
                    updateSeatOverlay();
                    return true;
                case 'colorAssigned':
                    S._soloResumePending = false;
                    S._optimisticSeat = null;
                    S._seatRetryOther = false;
                    if (msg.isHost != null) S.isHost = !!msg.isHost;
                    if (msg.isHost) S.hostSlot = msg.color;
                    updateSeatOverlay();
                    return true;
                case 'colorsFinalized':
                    if (msg.slots) ctx.setSlots(msg.slots);
                    if (msg.hostSlot !== undefined) {
                        S.hostSlot = msg.hostSlot;
                        S.isHost = ctx.getMySlot() === msg.hostSlot;
                    }
                    updateSeatOverlay();
                    return true;
                case 'gameState':
                case 'roomReset':
                case 'editBoardAccepted':
                    if (msg.boardSeatOverlay) ctx.boardSeatOverlay = true;
                    if (msg.hostSlot !== undefined) S.hostSlot = msg.hostSlot;
                    if (msg.type === 'roomReset') {
                        S.seatOverlayLocalHide = false;
                        S.seatOverlayForceHide = false;
                        S.matchStarted = false;
                        S.matchTime = null;
                    }
                    updateSeatOverlay();
                    return true;
                case 'timeControlAgreed':
                    if (msg.slots) ctx.setSlots(msg.slots);
                    if (msg.hostSlot !== undefined) S.hostSlot = msg.hostSlot;
                    S.matchStarted = true;
                    updateSeatOverlay();
                    return true;
                case 'timeControlReset':
                    S.matchStarted = false;
                    updateSeatOverlay();
                    return true;
                case 'newGameStarted':
                    S.seatOverlayLocalHide = false;
                    S.seatOverlayForceHide = false;
                    S.matchStarted = false;
                    S.matchTime = null;
                    updateSeatOverlay();
                    return true;
                case 'importSuccess':
                    S.seatOverlayForceHide = true;
                    S.seatOverlayLocalHide = true;
                    updateSeatOverlay();
                    return true;
                default:
                    return false;
            }
        }

        if (ctx.seatOverlayOnly) {
            // 自绘走子棋类使用默认的 600 × 600 逻辑坐标，不经过方格棋盘的 create()。
            if (ctx.pieceBoardMarks?.drawBoard) {
                global.QiSquareWeiqiCanvas.bindHiDpiCanvas(document.getElementById('goBoard'), ctx.pieceBoardMarks.drawBoard);
            }
            if (ctx.boardSeatOverlay) updateRadioStylesForSeatOverlay();
            return {
                updateSeatOverlay,
                updateRadioStyles: updateRadioStylesForSeatOverlay,
                refreshColorStatus,
                handleSeatOverlayMessage,
                matchTimeCtl: mtCtl
            };
        }

        function updatePlayerLeftIndicators() {
            const panel = document.getElementById('goTimerPanel');
            const slots = timerSlots(ctx);
            const matchStarted = !!(S.matchStarted || (S.matchTime && S.matchTime.settings));
            const absentBlack = !!(matchStarted && !slots.player1);
            const absentWhite = !!(matchStarted && !slots.player2);
            const showAbsence = matchStarted && (absentBlack || absentWhite);
            if (S.matchTime && S.matchTime.settings) S._timerPanelUsed = true;
            if (panel && showAbsence && S._timerPanelUsed) panel.hidden = false;
            if (panel && !panel.hidden) updateTimerAbsence(panel, absentBlack, absentWhite);
            // 独立提示条只在「没有可用的分边时间框」时兜底
            let notice = document.getElementById('qiSeatAbsentNotice');
            const parent = panel && panel.parentElement;
            if (parent) {
                if (!notice) {
                    notice = document.createElement('div');
                    notice.id = 'qiSeatAbsentNotice';
                    notice.className = 'qi-seat-absent-notice';
                    parent.insertBefore(notice, panel.nextSibling);
                }
                if (!showAbsence || (panel && !panel.hidden)) {
                    notice.hidden = true;
                    notice.textContent = '';
                } else {
                    const parts = [];
                    if (absentBlack) parts.push(((ctx.slotUi && ctx.slotUi.player1 && ctx.slotUi.player1.absentText) || '黑方已退出'));
                    if (absentWhite) parts.push(((ctx.slotUi && ctx.slotUi.player2 && ctx.slotUi.player2.absentText) || '白方已退出'));
                    notice.textContent = parts.join('　');
                    notice.hidden = !parts.length;
                }
            }
        }

        function syncStateWithMatch(msg) {
            // 分边时间框要知道「轮到谁」：不限时那档没有时钟，只能用状态里的 currentPlayer
            if (msg && (msg.currentPlayer === 1 || msg.currentPlayer === 2))
                S._timerPanelCurrentPlayer = msg.currentPlayer;
            if (msg && msg.sideLabels) S.sideLabels = msg.sideLabels;
            if (typeof applySeatRadioText === 'function') applySeatRadioText();
            if (typeof S._refreshTcColorLabels === 'function') { try { S._refreshTcColorLabels(); } catch (_) {} }
            // 子层标记跟随/剪枝：在写盘之前按原始 msg 处理（拿得到 board 与 moveCoords）
            if (msg && Array.isArray(msg.board) && global.QiWeiqiSquarePageRuntime
                && typeof global.QiWeiqiSquarePageRuntime.syncStoneMarksWithState === 'function')
                global.QiWeiqiSquarePageRuntime.syncStoneMarksWithState(S, msg);
            // 编辑盘面提交 / 导入棋谱：整盘替换，棋子没有身份连续性 → 子层先清
            if (msg && (msg.type === 'editBoardAccepted' || msg.type === 'importSuccess') && global.QiWeiqiSquarePageRuntime
                && typeof global.QiWeiqiSquarePageRuntime.resetStoneMarks === 'function')
                global.QiWeiqiSquarePageRuntime.resetStoneMarks(S);
            ctx.syncState(msg);
            // 部分自绘插件只同步棋盘，不同步开局标志；重新进入时也要恢复行棋权限。
            if (msg.matchStarted !== undefined && S.matchStarted !== !!msg.matchStarted) {
                S.matchStarted = !!msg.matchStarted;
                if (typeof ctx.updateTurn === 'function') ctx.updateTurn();
            }
            if (Object.prototype.hasOwnProperty.call(msg, 'katagoAvailable'))
                S.katagoAvailable = !!msg.katagoAvailable;
            if (Object.prototype.hasOwnProperty.call(msg, 'computerSlot'))
                S.computerSlot = msg.computerSlot || null;
            if (mtCtl && msg.matchTime !== undefined) mtCtl.applyMatchTimeFromState(msg);
            if (msg.hostSlot !== undefined) {
                S.hostSlot = msg.hostSlot;
                if (ctx.getMySlot()) S.isHost = ctx.getMySlot() === msg.hostSlot;
            }
            if (msg.boardSeatOverlay) ctx.boardSeatOverlay = true;
            updateVsComputerBtn();
        }
        function handleMessageCore(msg) {
            if (msg && typeof msg === 'object') {
                syncSoloRoomState(msg);
                const localState = msg.type === 'joined' ? msg.state : msg;
                if (localState && localState.localPlay !== undefined) S.localPlay = !!localState.localPlay;
                if (localState && (localState.localPlay !== undefined || localState.openingEdited !== undefined)) {
                    if (localState.openingEdited !== undefined) S._openingEdited = !!localState.openingEdited;
                    mtCtl?.refreshFriendlyMatch();
                }
                // 让子：服务端在当前路数上算出的上限，与当前设置（对话框据此建下拉框/预选）
                if (Number.isFinite(Number(msg.maxHandicap))) S._maxHandicap = Number(msg.maxHandicap);
                if (msg.katagoMaxVisits !== undefined && msg.katagoMaxVisits !== null
                    && Number.isFinite(Number(msg.katagoMaxVisits))) {
                    const v = Number(msg.katagoMaxVisits);
                    if (S._katagoMaxVisits !== v) {
                        S._katagoMaxVisits = v;
                        // 值晚于「与电脑对战」窗口打开时，就地刷新那一行（否则要关掉重开才出现）
                        if (mtCtl && typeof mtCtl.refreshAiLevelRow === 'function') mtCtl.refreshAiLevelRow();
                    }
                }
                if (Number.isFinite(Number(msg.handicap))) S._handicap = Number(msg.handicap);
            }
            if (global.RoomChat && typeof global.RoomChat.consumeIncoming === 'function'
                && global.RoomChat.consumeIncoming(msg)) {
                return;
            }
            const ws = ctx.getWs();
            if (mtCtl && (msg.type === 'timeControlNegotiation' || msg.type === 'timeControlWaitPeer'
                || msg.type === 'timeControlAgreed' || msg.type === 'timeControlReset' || msg.type === 'clockUpdate')) {
                mtCtl.handleMessage(msg);
                if (msg.type === 'timeControlAgreed') {
                    if (msg.slots) ctx.setSlots(msg.slots);
                    if (msg.hostSlot !== undefined) S.hostSlot = msg.hostSlot;
                    if (Object.prototype.hasOwnProperty.call(msg, 'computerSlot'))
                        S.computerSlot = msg.computerSlot || null;
                    if (Object.prototype.hasOwnProperty.call(msg, 'katagoAvailable'))
                        S.katagoAvailable = !!msg.katagoAvailable;
                    refreshColorStatus();
                    // 选点等棋种会在约定限时时带上 candidates；勿等下一包 gameState 才画选点
                    // 人机开局也会带完整局面
                    if (msg.board != null || (msg.candidates && msg.candidates.length) || msg.moveCoords || msg.moveLog
                        || msg.computerSlot)
                        syncStateWithMatch(msg);
                    updateVsComputerBtn();
                }
                if (msg.type === 'timeControlReset') {
                    if (Object.prototype.hasOwnProperty.call(msg, 'computerSlot'))
                        S.computerSlot = msg.computerSlot || null;
                    updateVsComputerBtn();
                }
                if (typeof ctx.updateReplayUI === 'function') ctx.updateReplayUI();
                updateSeatOverlay();
                return;
            }
            switch (msg.type) {
                case 'roomSeatAvailability':
                case 'soloSeatState':
                    S._soloResumePending = false;
                    updateSeatOverlay();
                    break;
                case 'joined':
                    sessionStorage.removeItem(`roomPassword_${ctx.roomId}`);
                    S.seatOverlayLocalHide = false;
                    S.seatOverlayForceHide = false;
                    if (msg.state && msg.state.boardSize && msg.state.boardSize !== ctx.getBoardSize()) {
                        ctx.setBoardSize(msg.state.boardSize);
                        if (msg.state.komi != null && Number.isFinite(msg.state.komi))
                            ctx.setKomi(msg.state.komi);
                        ctx.setBoard(ctx.initBoardArray(ctx.getBoardSize()));
                        ctx.updateBoardGeometry();
                        const boardSizeSelect = document.getElementById('boardSizeSelect');
                        if (boardSizeSelect) 
                            boardSizeSelect.value = ctx.getBoardSize();
                    }
                    if (msg.state && msg.state.boardSeatOverlay) ctx.boardSeatOverlay = true;
                    if (msg.role === 'player') {
                        ctx.setMySlot(msg.slot);
                        if (msg.state) syncStateWithMatch(msg.state);
                        refreshColorStatus();
                    } else {
                        ctx.setMySlot(null);
                        if (msg.state) syncStateWithMatch(msg.state);
                        refreshColorStatus();
                    }
                    updateRadioStyles();
                    // 大厅「导入棋谱」：创建房间并跳转后，在此处发送 importRecord（与房间内选文件导入一致）
                    (function lobbyPendingImportAfterJoin() {
                        const raw = sessionStorage.getItem('qiLobbyPendingImport');
                        if (!raw || !ws || ws.readyState !== WebSocket.OPEN) return;
                        try {
                            const pending = JSON.parse(raw);
                            const rid = String(ctx.roomId);
                            if (
                                pending.record
                                && typeof pending.record === 'object'
                                && pending.expectedRoomId === rid
                                && pending.expectedGameId === ctx.gameType
                                && pending.record.gameId === ctx.gameType
                            ) {
                                sessionStorage.removeItem('qiLobbyPendingImport');
                                ws.send(JSON.stringify({ type: 'importRecord', data: pending.record }));
                            }
                        } catch (e) {
                            sessionStorage.removeItem('qiLobbyPendingImport');
                        }
                    })();
                    break;
                case 'slotOccupied':
                    {
                        const s = ctx.getSlots();
                        if (msg.slot === 'player1') s.player1 = true;
                        else if (msg.slot === 'player2') s.player2 = true;
                    }
                    updateRadioStyles();
                    ctx.updateTurn();
                    break;
                case 'slotReleased':
                    {
                        const s = ctx.getSlots();
                        if (msg.slot === 'player1') s.player1 = false;
                        else if (msg.slot === 'player2') s.player2 = false;
                        if (ctx.getMySlot() === msg.slot) {
                            ctx.setMySlot(null);
                            refreshColorStatus();
                        }
                    }
                    updateRadioStyles();
                    ctx.updateTurn();
                    break;
                case 'playerLeft':
                    {
                        const s = ctx.getSlots();
                        if (msg.slot === 'player1') s.player1 = false;
                        else if (msg.slot === 'player2') s.player2 = false;
                        if (ctx.getMySlot() === msg.slot) {
                            ctx.setMySlot(null);
                            refreshColorStatus();
                        }
                        if (msg.matchStarted || S.matchStarted)
                            S.seatOverlayLocalHide = false;
                    }
                    updateRadioStyles();
                    ctx.updateTurn();
                    break;
                case 'colorAssigned':
                    S._soloResumePending = false;
                    S._optimisticSeat = null;
                    S._seatRetryOther = false;
                    ctx.setMySlot(msg.color);
                    if (msg.isHost != null) S.isHost = !!msg.isHost;
                    {
                        const s = ctx.getSlots();
                        if (ctx.getMySlot() === 'player1') s.player1 = true;
                        else s.player2 = true;
                    }
                    if (msg.isHost) S.hostSlot = msg.color;
                    refreshColorStatus();
                    updateRadioStyles();
                    ctx.updateTurn();
                    break;
                case 'seatLeft':
                    S._optimisticSeat = null;
                    S._seatRetryOther = false;
                    ctx.setMySlot(null);
                    if (msg.hostSlot !== undefined) {
                        S.hostSlot = msg.hostSlot;
                        S.isHost = false;
                    }
                    if (mtCtl) mtCtl.stop();
                    S.matchTime = null;
                    S.matchStarted = false;
                    syncStateWithMatch(msg);
                    refreshColorStatus();
                    updateRadioStyles();
                    ctx.updateTurn();
                    if (typeof updateVsComputerBtn === 'function') updateVsComputerBtn();
                    break;
                case 'colorsFinalized':
                    if (msg.slots) ctx.setSlots(msg.slots);
                    if (msg.hostSlot !== undefined) {
                        S.hostSlot = msg.hostSlot;
                        S.isHost = ctx.getMySlot() === msg.hostSlot;
                    }
                    refreshColorStatus();
                    updateRadioStyles();
                    break;
                case 'gameState':
                    syncStateWithMatch(msg);
                    updateRadioStyles();
                    break;
                case 'editBoardAccepted':
                    syncStateWithMatch(msg);
                    updateRadioStyles();
                    break;
                case 'broadcast':
                    if (msg.action === 'move' || msg.action === 'clearMine' || msg.action === 'guess' || msg.action === 'pass' || msg.action === 'drop' || msg.action === 'capture' || msg.action === 'undoAccept' || msg.action === 'drawAgreed' || msg.action === 'resign'
                        || msg.action === 'invisibleReveal' || msg.action === 'endAgreed' || msg.action === 'scoreCountingStarted' || msg.action === 'mineHit' || msg.action === 'timeLoss'
                        || msg.action === 'setupSwap' || msg.action === 'setupDone'
                        // 开局即判（编辑盘面后某方无将/无子可动，公共层在 matchStarted 时广播）：不处理的话
                        // 页面既不提示胜负、本地 gameOver 也是旧的，点棋盘毫无反应（约 25 个棋种受影响）
                        || msg.action === 'matchStartOver'
                        || msg.action === 'buryClick' || msg.action === 'buryDone' || msg.action === 'buryDoneAll' || msg.action === 'buryPhase') {
                        const wasOver = ctx.getGameOver();
                        syncStateWithMatch(msg);
                        if (msg.gameOver && !wasOver) {
                            // 胜方文案按站点惯例去掉「方」：黑胜/白胜/红胜…（按实际执方名，见 qiWinTextOfSlot）
                            if (msg.action === 'timeLoss') {
                                // 少数棋种的 timeLoss 广播没带 player：败方 = 胜方的另一座
                                const loserSlot = msg.player
                                    || (msg.winner === 'player1' ? 'player2' : (msg.winner === 'player2' ? 'player1' : null));
                                const loser = loserSlot ? qiSideNameOfSlot(loserSlot) : '';
                                const winText = qiWinTextOfSlot(msg.winner);
                                qiAlert(`${loser}超时，${winText}。`);
                            }
                            else if (msg.recordResultText) qiAlert(msg.recordResultText);
                            else if (msg.winner === 'player1') qiAlert(`${qiWinTextOfSlot('player1')}。`);
                            else if (msg.winner === 'player2') qiAlert(`${qiWinTextOfSlot('player2')}。`);
                            else if (msg.winner === 'draw') qiAlert('和棋');
                        } else if (msg.action === 'drawAgreed' && !wasOver) qiAlert('和棋');
                        else if (msg.action === 'resign' && !wasOver) {
                            qiAlert(`${qiSideNameOfSlot(msg.player)}认输`);
                        }
                    }
                    break;
                case 'newGameStarted':
                    if (mtCtl) mtCtl.stop();
                    ctx.exitReplayMode();
                    // 开新局等于重新开始：退出试下（连试下的棋子一起清掉）并关闭形势判断
                    if (S.tryPlayMode && typeof ctx.exitTryPlay === 'function') ctx.exitTryPlay();
                    S.showEstimateActive = false;
                    if (typeof ctx.setShowEstimateActive === 'function') ctx.setShowEstimateActive(false);
                    ctx.clearEstimate();
                    ctx.hideScoreConfirm();
                    ctx.setWaitingScoreConfirm(false);
                    ctx.setIRejected(false);
                    ctx.setMySlot(null);
                    S.computerSlot = null;
                    S.seatOverlayLocalHide = false;
                    S.seatOverlayForceHide = false;
                    refreshColorStatus();
                    ctx.setSlots({ black: false, white: false });
                    ctx.scoreTitle.innerText = '　';
                    S.matchTime = null;
                    S.matchStarted = false;
                    S.matchStartedOnce = false;
                    clearLocalEditCachesForNewGame();
                    if (ctx.onNewGameStarted) ctx.onNewGameStarted();
                    syncStateWithMatch(msg);
                    updateRadioStyles();
                    updateVsComputerBtn();
                    break;
                case 'newGameRequest':
                    qiConfirm(msg.reuseOpening === true
                        ? '对方请求在当前棋盘上开始新的一局，是否同意？'
                        : '对方请求开始新的一局，是否同意？').then(ok => {
                        ws.send(JSON.stringify({ type: 'newGameResponse', accept: !!ok, requestId: msg.requestId }));
                    });
                    break;
                case 'undoRequest':
                    qiConfirm('对方请求悔棋，是否同意？').then(ok => { ws.send(JSON.stringify({ type: 'undoResponse', accept: !!ok })); });
                    break;
                case 'drawRequest':
                    qiConfirm('对方申请和棋，是否同意？').then(ok => { ws.send(JSON.stringify({ type: 'drawResponse', accept: !!ok })); });
                    break;
                case 'scoreProposal': {
                    if (msg.board) syncStateWithMatch(msg);
                    const lead = msg.lead;
                    ctx.clearMobileMovePreview();
                    ctx.setWaitingScoreConfirm(true);
                    ctx.setIRejected(false);
                    if (!ctx.getShowEstimateActive()) {
                        ctx.setShowEstimateActive(true);
                        ctx.showEstimate();
                    } else {
                        ctx.showEstimate();
                    }
                    ctx.showScoreConfirm(lead);
                    break;
                }
                case 'scoreAgreed':
                    if (msg.board) syncStateWithMatch(msg);
                    ctx.setGameOver(true);
                    ctx.setWinner(msg.winner);
                    {
                        const finalLead = msg.lead;
                        const finalWinnerText = finalLead > 0 ? `黑胜${finalLead.toFixed(1)}点` : (finalLead < 0 ? `白胜${(-finalLead).toFixed(1)}点` : '和棋');
                        ctx.scoreTitle.innerText = finalWinnerText;
                        ctx.turnDisplay.innerText = '对局结束';
                        if (ctx.getShowEstimateActive()) {
                            ctx.setShowEstimateActive(false);
                            ctx.clearEstimate();
                        }
                        ctx.hideScoreConfirm();
                        ctx.setWaitingScoreConfirm(false);
                        ctx.setIRejected(false);
                        ctx.clearMobileMovePreview();
                        ctx.updateTurn();
                    }
                    break;
                case 'scoreRejected':
                    if (msg.board) syncStateWithMatch(msg);
                    if (ctx.getIRejected()) ctx.setIRejected(false);
                    else qiAlert('对方未同意数点结果。');
                    ctx.clearMobileMovePreview();
                    if (ctx.getShowEstimateActive()) {
                        ctx.setShowEstimateActive(false);
                        ctx.clearEstimate();
                    }
                    ctx.hideScoreConfirm();
                    ctx.setWaitingScoreConfirm(false);
                    break;
                case 'requestEnd': {
                    const gameId = qiRoomGameId();
                    const direct = gameId === 'point-integration-weiqi' || gameId === 'coin-weiqi';
                    const prompt = direct ? '对方申请数点，同意后将直接结算并结束对局。是否同意？' : '对方申请数点，是否同意？';
                    qiConfirm(prompt).then(ok => { ws.send(JSON.stringify({ type: 'endResponse', accept: !!ok })); });
                    break;
                }
                case 'gameRecord':
                    qiExportRecordWithFormatChoice(msg.data);
                    break;
                case 'importSuccess': {
                    const importPrevBoardSize = ctx.getBoardSize();
                    if (msg.boardSize && msg.boardSize !== ctx.getBoardSize()) {
                        ctx.setBoardSize(msg.boardSize);
                        if (msg.komi != null && Number.isFinite(msg.komi))
                            ctx.setKomi(msg.komi);
                        ctx.setBoard(ctx.initBoardArray(ctx.getBoardSize()));
                        ctx.updateBoardGeometry();
                        const boardSizeSelect = document.getElementById('boardSizeSelect');
                        if (boardSizeSelect)
                             boardSizeSelect.value = msg.boardSize;
                    }
                    if (ctx.onImportSuccessBeforeSync) ctx.onImportSuccessBeforeSync(msg, importPrevBoardSize);
                    syncStateWithMatch(msg);
                    // 「是否已开局」以服务端状态为准（导入前可能已经是 true）：
                    // 空棋谱（没有着法也没有胜负）导入后服务端是 matchStarted=false = 开局前，
                    // 客户端若沿用旧值就会一直按「对局已开始但双方已退出」显示
                    S.matchStarted = !!msg.matchStarted;
                    ctx.clearEstimate();
                    ctx.hideScoreConfirm();
                    ctx.setWaitingScoreConfirm(false);
                    // 没有着法的棋谱（空盘/只是导入了开局盘面）不进回放：回放面板会写「初始局面」，
                    // 而这时房间应该停在「开局前」（等待入座 + 可继续编辑）
                    if (msg.replayData && Array.isArray(msg.replayData.moves) && msg.replayData.moves.length > 0) {
                        ctx.enterReplayMode(msg.replayData);
                    }
                    S.seatOverlayForceHide = true;
                    S.seatOverlayLocalHide = true;
                    updateRadioStyles();
                    // 回合框/按钮区立刻按新状态刷新（导入把房间从「已开局」拉回「开局前」时，
                    // 面板上的「等待双方入座」要马上回来，不能停在旧文案上）
                    if (typeof ctx.updateTurn === 'function') ctx.updateTurn();
                    break;
                }
                case 'roomReset':
                    if (mtCtl) mtCtl.stop();
                    ctx.exitReplayMode();
                    if (S.tryPlayMode && typeof ctx.exitTryPlay === 'function') ctx.exitTryPlay();
                    S.showEstimateActive = false;
                    if (typeof ctx.setShowEstimateActive === 'function') ctx.setShowEstimateActive(false);
                    S.matchTime = null;
                    S.matchStarted = false;
                    S.matchStartedOnce = false;
                    S.computerSlot = null;
                    S.seatOverlayLocalHide = false;
                    S.seatOverlayForceHide = false;
                    clearLocalEditCachesForNewGame();
                    if (ctx.onRoomReset) ctx.onRoomReset();
                    syncStateWithMatch(msg);
                    ctx.clearEstimate();
                    ctx.hideScoreConfirm();
                    ctx.setWaitingScoreConfirm(false);
                    updateRadioStyles();
                    updateVsComputerBtn();
                    break;
                case 'subGameChanged':
                    // 子棋类切换（非四角/不邻前手/权重/超级24 等）：以服务端状态校正客户端的乐观切换，
                    // 切换子棋类会重置棋局，旧棋谱、试下和编辑盘面的快照必须一并清掉。
                    ctx.exitReplayMode();
                    if (S.tryPlayMode && typeof ctx.exitTryPlay === 'function') ctx.exitTryPlay();
                    S.showEstimateActive = false;
                    if (typeof ctx.setShowEstimateActive === 'function') ctx.setShowEstimateActive(false);
                    ctx.clearEstimate();
                    clearLocalEditCachesForNewGame();
                    syncStateWithMatch(msg);
                    mtCtl?.refreshFriendlyMatch();
                    break;
                case 'boardSizeChanged':
                    if (ctx.onBoardSizeChanged) ctx.onBoardSizeChanged(msg);
                    else if (msg.boardSize)
                    {
                        const boardSizeSelect = document.getElementById('boardSizeSelect');
                        if (boardSizeSelect) 
                            boardSizeSelect.value = msg.boardSize;
                    }
                    mtCtl?.refreshFriendlyMatch();
                    break;
                case 'error':
                    if (S._optimisticSeat) {
                        const s = ctx.getSlots();
                        const c = S._optimisticSeat;
                        const occupied = msg.message && /(颜色|座位)已被占用/.test(msg.message);
                        const seatsFull = msg.message && /双方均已落座/.test(msg.message);
                        // 开局落座抢座：自动改试另一色，不弹旧提示
                        if (occupied && S._seatRetryOther && (c === 'black' || c === 'white')) {
                            const other = c === 'player1' ? 'player2' : 'player1';
                            S._seatRetryOther = false;
                            if (ctx.getMySlot() === c) ctx.setMySlot(null);
                            s[c] = false;
                            if (!s[other]) {
                                const w2 = ctx.getWs();
                                S._optimisticSeat = other;
                                ctx.setMySlot(other);
                                s[other] = true;
                                if (w2 && w2.readyState === WebSocket.OPEN) {
                                    w2.send(JSON.stringify({ type: 'takeSeat', color: other }));
                                    w2.send(JSON.stringify({ type: 'selectColor', color: other }));
                                }
                                refreshColorStatus();
                                updateRadioStyles();
                                if (typeof ctx.updateTurn === 'function') ctx.updateTurn();
                                break;
                            }
                        }
                        if (ctx.getMySlot() === c) ctx.setMySlot(null);
                        if (c === 'player1') s.player1 = false;
                        else if (c === 'player2') s.player2 = false;
                        S._optimisticSeat = null;
                        S._seatRetryOther = false;
                        S.seatOverlayLocalHide = false;
                        refreshColorStatus();
                        updateRadioStyles();
                        if (typeof ctx.updateTurn === 'function') ctx.updateTurn();
                        if (ctx.boardSeatOverlay && (occupied || seatsFull))
                            break;
                    }
                    if (msg.message === '密码错误') {
                        sessionStorage.removeItem(`roomPassword_${ctx.roomId}`);
                        window.location.href = `/qi?game=${ctx.gameType}&room=${ctx.roomId}&needPassword=1`;
                    } else if (ctx.boardSeatOverlay && msg.message && /双方均已落座/.test(msg.message)) {
                        // 座位已满时点击落座：静默忽略
                        break;
                    } else if (ctx.boardSeatOverlay && msg.message && /请选择继续执/.test(msg.message)) {
                        // 终局观战等场景：不再弹续坐提示
                        break;
                    } else {
                        const isBusy = msg.message && msg.message.indexOf('服务器繁忙') >= 0;
                        if (isBusy) {
                            // 引擎进程已满：关闭人机/限时设置窗，回到点击前状态；
                            // 预取与开局两条失败路径的重复提示 3 秒内去重，只弹一次
                            if (mtCtl && typeof mtCtl.closeDialog === 'function')
                                mtCtl.closeDialog();
                            const now = Date.now();
                            if (now - lastBusyAlertAt >= 3000) {
                                lastBusyAlertAt = now;
                                qiAlert(msg.message);
                            }
                        } else {
                            if (mtCtl && typeof mtCtl.restoreAfterError === 'function')
                                mtCtl.restoreAfterError();
                            // 各棋类和电脑对手仍沿用原协议的终局提示，统一显示为数点。
                            const message = typeof msg.message === 'string'
                                ? msg.message.replace('申请终局', '申请数点').replace(/^对方拒绝终局。?$/, '对方拒绝数点。')
                                : msg.message;
                            qiAlert(message);
                        }
                    }
                    break;
                default:
                    console.log('未知消息', msg);
            }
        }

        function isQiLobbyFreshCatalogRoom() {
            try {
                const raw = sessionStorage.getItem('qiLobbyFreshRoom');
                if (!raw) return false;
                const o = JSON.parse(raw);
                return !!(o && String(o.roomId) === String(ctx.roomId) && o.gameId === ctx.gameType);
            } catch (e) {
                return false;
            }
        }

        function updateRecordButtons() {
            const importBtn = document.getElementById('importBtn');
            const exportBtn = document.getElementById('exportBtn');
            if (!importBtn || !exportBtn) return;
            // 「导出棋谱」任何时候都显示（还没开局就导空棋谱），所以它能和「导入棋谱」同时出现
            exportBtn.style.display = '';
            const board = ctx.getBoard();
            // 围棋等用 0 表示空；象棋等用 '' 表示空；异形一维棋盘直接扫元素
            const hasAnyStone = Array.isArray(board) && (
                Array.isArray(board[0])
                    ? board.some(row => Array.isArray(row) && row.some(v => v !== 0 && v !== '' && v != null))
                    : board.some(v => v !== 0 && v !== '' && v != null)
            );
            const s = ctx.getSlots();
            const noPlayers = !s.player1 && !s.player2;
            const matchStarted = !!(S.matchStarted || (S.matchTime && S.matchTime.settings));
            const freshCatalog = isQiLobbyFreshCatalogRoom();
            if (ctx.getReplayMode()) {
                importBtn.style.display = 'none';
                return;
            }
            if (noPlayers && !hasAnyStone && (!matchStarted || freshCatalog)) {
                importBtn.style.display = '';
                return;
            }
            importBtn.style.display = 'none';
        }

        function updateRadioStyles() {
            // 进入房间 / 续坐 / 离座同样会改变对局按钮；自绘棋种的 updateTurn 不一定刷新它们。
            if (typeof ctx.updateReplayUI === 'function') ctx.updateReplayUI();
            if (ctx.boardSeatOverlay) {
                updateRecordButtons();
                updateSeatOverlay();
                updateVsComputerBtn();
                return;
            }
            if (!ctx.labelBlack || !ctx.labelWhite || !ctx.radioBlack || !ctx.radioWhite) {
                updateRecordButtons();
                updateVsComputerBtn();
                return;
            }
            ctx.labelBlack.classList.remove('self-radio', 'opponent-radio', 'checked-disabled');
            ctx.labelWhite.classList.remove('self-radio', 'opponent-radio', 'checked-disabled');
            const slots = ctx.getSlots();
            const mySlot = ctx.getMySlot();
            if (slots.player1) {
                ctx.labelBlack.classList.add(mySlot === 'player1' ? 'self-radio' : 'opponent-radio');
                ctx.labelBlack.classList.add('checked-disabled');
                ctx.radioBlack.disabled = true;
                ctx.radioBlack.checked = true;
            } else {
                ctx.radioBlack.disabled = false;
                ctx.radioBlack.checked = false;
            }
            if (slots.player2) {
                ctx.labelWhite.classList.add(mySlot === 'player2' ? 'self-radio' : 'opponent-radio');
                ctx.labelWhite.classList.add('checked-disabled');
                ctx.radioWhite.disabled = true;
                ctx.radioWhite.checked = true;
            } else {
                ctx.radioWhite.disabled = false;
                ctx.radioWhite.checked = false;
            }
            updateRecordButtons();
            updateVsComputerBtn();
        }

        ctx.onLeaveSeatLocal = function () {
            refreshColorStatus();
            updateRadioStyles();
            updateVsComputerBtn();
            if (typeof ctx.updateTurn === 'function') ctx.updateTurn();
        };

        const newGameBtn = document.getElementById('newGameBtn');
        if (newGameBtn) {
            function requestNewGame(reuseOpening) {
                if (S.soloMode) {
                    if (!ctx.getMySlot() && S.soloOccupied) { qiAlert('只有对局者可以开始新局。'); return; }
                } else if (!S.mySlot && (S.slots.player1 || S.slots.player2) && !S.computerSlot) {
                    qiAlert('只有对局者可以开始新局。');
                    return;
                }
                const opponentSlot = S.mySlot === 'player1' ? 'player2' : 'player1';
                const askOpponent = !S.soloMode && S.mySlot && S.slots[opponentSlot] && S.computerSlot !== opponentSlot;
                const confirmation = reuseOpening
                    ? (askOpponent ? '确定向对方申请在当前棋盘上开始新的一局吗？' : '确定在当前棋盘上开始新的一局吗？')
                    : (askOpponent ? '确定向对方申请开始新的一局吗？' : '确定开始新的一局吗？');
                qiConfirm(confirmation).then(ok => {
                    if (ok) S.ws.send(JSON.stringify({ type: 'requestNewGame', reuseOpening: reuseOpening || undefined }));
                });
            }
            newGameBtn.onclick = () => requestNewGame(false);
            if (global.__qiRoomRoute?.supportsCurrentBoardNewGame && !global.__qiTsumego) {
                installNewGameOptions(newGameBtn, requestNewGame);
            }
        }

        const estimateBtn = document.getElementById('estimateBtn');
        if (estimateBtn !== null) 
        {
            estimateBtn.onclick = () => {
                S.showEstimateActive = !S.showEstimateActive;
                if (S.showEstimateActive) ctx.showEstimate();
                else ctx.clearEstimate();
            };
        }

        const tryPlayBtn = document.getElementById('tryPlayBtn');
        if (tryPlayBtn !== null) 
        {
            tryPlayBtn.onclick = () => {
                if (S.tryPlayMode) {
                    ctx.exitTryPlay();
                    S.seatOverlayForceHide = false;
                    updateSeatOverlay();
                } else {
                    ctx.enterTryPlay();
                    S.seatOverlayForceHide = true;
                    updateSeatOverlay();
                }
                qiSyncTryPlayActionButtons(S);
            };
        }

        const passBtn = document.getElementById('passBtn');
        if (passBtn !== null)
        {
            passBtn.onclick = () => {
                // 试下中：直接走一步虚着（不用对方确认，也不发消息；捕获阶段的接管见 qiInstallTryPlayActionControls）
                if (S.tryPlayMode) { runTryPlayPass(); return; }
                if (!S.isMyTurn) return;
                S.ws.send(JSON.stringify({ type: 'pass' }));
            };
        }

        const undoBtn = document.getElementById('undoBtn');
        if (undoBtn !== null)
        {
            undoBtn.onclick = () => {
                // 试下中：直接退回上一手（不用对方确认，也不发消息）
                if (S.tryPlayMode) { runTryPlayUndo(); return; }
                if (!S.mySlot) { qiAlert('只有对局者可以悔棋'); return; }
                if (S.localPlay) { S.ws.send(JSON.stringify({ type: 'requestUndo' })); return; }
                const opponentSlot = S.mySlot === 'player1' ? 'player2' : 'player1';
                const hasOpponent = S.slots[opponentSlot];
                if (hasOpponent) {
                    qiConfirm('确定向对方申请悔棋吗？').then(ok => { if (ok) S.ws.send(JSON.stringify({ type: 'requestUndo' })); });
                } else {
                    qiConfirm('确定悔棋吗？').then(ok => { if (ok) S.ws.send(JSON.stringify({ type: 'requestUndo' })); });
                }
            };
        }

        const resignBtn = document.getElementById('resignBtn');
        if (resignBtn !== null) 
        {
            resignBtn.onclick = () => {
                if (!S.mySlot) { qiAlert('只有对局者可以认输'); return; }
                qiConfirm('确定认输吗？').then(ok => { if (ok) S.ws.send(JSON.stringify({ type: 'resign' })); });
            };
        }

        const drawBtn = document.getElementById('drawBtn');
        if (drawBtn !== null) 
        {
            drawBtn.onclick = () => {
                if (!S.mySlot) { qiAlert('只有对局者可以申请和棋'); return; }
                const opponentSlot = S.mySlot === 'player1' ? 'player2' : 'player1';
                const hasOpponent = S.slots[opponentSlot];
                if (hasOpponent) {
                    qiConfirm('确定向对方申请和棋吗？').then(ok => { if (ok) S.ws.send(JSON.stringify({ type: 'requestDraw' })); });
                } else {
                    qiConfirm('确定和棋吗？').then(ok => { if (ok) S.ws.send(JSON.stringify({ type: 'requestDraw' })); });
                }
            };
        }

        const endReqBtn = document.getElementById('endReqBtn');
        if (endReqBtn !== null) 
        {
            endReqBtn.onclick = () => {
                if (!S.mySlot) { qiAlert('只有对局者可以申请数点'); return; }
                S.ws.send(JSON.stringify({ type: 'requestEnd' }));
            };
        }

        const exportBtn = document.getElementById('exportBtn');
        if (exportBtn !== null)
        {
            exportBtn.onclick = () => {
                S.ws.send(JSON.stringify({ type: 'exportRecord' }));
            };
        }

        const importBtn = document.getElementById('importBtn');
        if (importBtn !== null) 
        {
            importBtn.onclick = () => {
                document.getElementById('importFileInput').click();
            };
        }
    
        const showNumbersCheck = document.getElementById('showNumbersCheck');
        if (showNumbersCheck !== null) 
        {
            showNumbersCheck.onchange = (e) => {
                S.showMoveNumbers = e.target.checked;
                ctx.drawBoard();
            };
        }

        const importFileInput = document.getElementById('importFileInput');
        if (importFileInput !== null) 
            {importFileInput.onchange = (e) => {
                const file = e.target.files[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = (ev) => {
                    const text = String(ev.target.result || '');
                    // .sgf 后缀，或内容（去掉 BOM 后）以 ( 开头 → 按 SGF 走
                    const isSgf = /\.sgf$/i.test(file.name || '')
                        || text.replace(/^﻿/, '').trim().startsWith('(');
                    if (isSgf) { qiImportSgfText(text); return; }
                    try {
                        const data = JSON.parse(text);
                        S.ws.send(JSON.stringify({ type: 'importRecord', data }));
                    } catch (err) {
                        qiAlert('棋谱文件解析失败');
                    }
                };
                reader.readAsText(file);
                e.target.value = '';
            };
        }

        const boardSizeSelect = document.getElementById('boardSizeSelect');
        if (boardSizeSelect) 
        {
            boardSizeSelect.addEventListener('change', (e) =>
            {
                const newSize = parseInt(e.target.value, 10);
                if (S.ws && S.ws.readyState === WebSocket.OPEN)
                    S.ws.send(JSON.stringify({ type: 'setBoardSize', size: newSize }));
            });
        }

        const backToLobbyBtn = document.getElementById('backToLobbyBtn');
        if (backToLobbyBtn !== null)
            backToLobbyBtn.onclick = () => { qiLeaveRoomAndGoLobby(); };

        // 执子单选文字（左=player1、右=player2，按棋种执方命名）——放在块外，状态刷新时也能更新
        const applySeatRadioText = () => {
            const seatLabel = (slot) => {
                const ui = ctx.slotUi && ctx.slotUi[slot];
                if (ui && ui.choiceText) return ui.choiceText;
                const name = (S.sideLabels && S.sideLabels[slot]) || (ctx.sideLabels && ctx.sideLabels[slot]) || '';
                if (name) return '执' + String(name).replace(/方$/, '');
                return slot === 'player1' ? '执黑' : '执白';
            };
            const seatEmoji = (slot) => {
                const ui = ctx.slotUi && ctx.slotUi[slot];
                return (ui && ui.emoji) || '';
            };
            [['player1', ctx.radioBlack, 'labelBlack'], ['player2', ctx.radioWhite, 'labelWhite']].forEach(([slot, radio, labelId]) => {
                const label = document.getElementById(labelId) || (radio && radio.parentElement);
                if (!label) return;
                const text = ' ' + [seatEmoji(slot), seatLabel(slot)].filter(Boolean).join(' ');
                for (const node of label.childNodes) {
                    if (node.nodeType === 3 && node.textContent.trim()) node.textContent = text;
                }
            });
        };
        applySeatRadioText();
        if (!ctx.boardSeatOverlay) {
            if (ctx.radioBlack)
                ctx.radioBlack.onchange = function () { if (this.checked && !this.disabled) S.ws.send(JSON.stringify({ type: 'selectColor', color: 'player1' })); };
            if (ctx.radioWhite)
                ctx.radioWhite.onchange = function () { if (this.checked && !this.disabled) S.ws.send(JSON.stringify({ type: 'selectColor', color: 'player2' })); };
        }

        if (ctx.boardSeatOverlay)
            updateSeatOverlay();
        if (typeof applySeatRadioText === 'function') applySeatRadioText();

        const replayBackBtn = document.getElementById('replayBackBtn');
        if (replayBackBtn !== null)
        {
            replayBackBtn.onclick = () => {
                if (S.replayMode) {
                    if (S.tryPlayMode) ctx.setTryPlayStep(S.tryPlayStep - 1);
                    else ctx.setReplayStep(S.replayStep - 1);
                } else {
                    ctx.setLiveViewStep(S.liveViewStep - 1);
                }
            };
        }
        
        const replayForwardBtn = document.getElementById('replayForwardBtn');
        if (replayForwardBtn !== null)
        {
            replayForwardBtn.onclick = () => {
                if (S.replayMode) {
                    if (S.tryPlayMode) ctx.setTryPlayStep(S.tryPlayStep + 1);
                    else ctx.setReplayStep(S.replayStep + 1);
                } else {
                    ctx.setLiveViewStep(S.liveViewStep + 1);
                }
            };
        }

        const replaySlider = document.getElementById('replaySlider');
        if (replaySlider !== null)
        {
            replaySlider.addEventListener('input', (e) => {
                if (S._suppressReplaySliderInput) return;
                const val = parseInt(e.target.value, 10);
                if (S.replayMode) {
                    if (S.tryPlayMode) ctx.setTryPlayStep(val);
                    else ctx.setReplayStep(val);
                } else {
                    ctx.setLiveViewStep(val);
                }
            });
        }

        const rulesModal = document.getElementById('rulesModal');
        if (rulesModal !== null)
        {
            const helpBtn = document.getElementById('helpBtn');
            if (helpBtn !== null)
                helpBtn.onclick = () => rulesModal.style.display = 'flex';
            const closeRulesBtn = document.getElementById('closeRulesBtn');
            if (closeRulesBtn !== null)
                closeRulesBtn.onclick = () => rulesModal.style.display = 'none';
            rulesModal.onclick = (e) => { if (e.target === rulesModal) rulesModal.style.display = 'none'; };
        }
        function handleMessage(msg) {
            if (!['recordTree', 'recordVariation', 'recordTreeUpdated', 'recordVariationIgnored'].includes(msg.type)) handleMessageCore(msg);
            if (recordTreeController) recordTreeController.handle(msg);
        }
        return {
            handleMessage, updateRecordButtons, updateRadioStyles, updateSeatOverlay, updateVsComputerBtn,
            // 自己接管 gameRecord 的插件（黑白棋/WxD棋）也走同一套：能导 SGF 时先问格式
            exportRecordWithFormatChoice: qiExportRecordWithFormatChoice
        };
    }

    /**
     * 自绘棋种（seatOverlayOnly，短路了公共 bindings）的「新局 / 悔棋 / 认输 / 和棋」按钮统一绑定：
     * 与公共 bindings 里那四个按钮**同一套确认对话框**，避免各棋种自己绑成「点一下就认输」。
     * opts: { getWs, getMySlot, getSlots, getComputerSlot }
     */
    function qiBindPanelButtons(opts) {
        const o = opts || {};
        const getWs = typeof o.getWs === 'function' ? o.getWs : () => null;
        const getMySlot = typeof o.getMySlot === 'function' ? o.getMySlot : () => null;
        const getSlots = typeof o.getSlots === 'function' ? o.getSlots : () => ({});
        const getComputerSlot = typeof o.getComputerSlot === 'function' ? o.getComputerSlot : () => null;
        const send = (msg) => {
            const ws = getWs();
            if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
        };
        const opponentPresent = () => {
            const mine = getMySlot();
            if (!mine) return false;
            const slots = getSlots() || {};
            return !!slots[mine === 'player1' ? 'player2' : 'player1'];
        };
        const bind = (id, fn) => {
            const el = document.getElementById(id);
            if (el) el.onclick = fn;
        };
        bind('newGameBtn', () => {
            const solo = global.__qiSoloSeatState;
            if (solo && solo.soloMode) {
                if (!getMySlot() && solo.soloOccupied) { qiAlert('只有对局者可以开始新局。'); return; }
                qiConfirm('确定开始新的一局吗？').then((ok) => { if (ok) send({ type: 'requestNewGame' }); });
                return;
            }
            if (!getMySlot()) {
                const slots = getSlots() || {};
                if ((slots.player1 || slots.player2) && !getComputerSlot()) {
                    qiAlert('只有对局者可以开始新局。');
                    return;
                }
            }
            qiConfirm('确定开始新的一局吗？').then((ok) => { if (ok) send({ type: 'requestNewGame' }); });
        });
        bind('undoBtn', () => {
            if (!getMySlot()) { qiAlert('只有对局者可以悔棋'); return; }
            if (global.__qiSoloSeatState && global.__qiSoloSeatState.soloMode === 'local') {
                send({ type: 'requestUndo' });
                return;
            }
            qiConfirm(opponentPresent() ? '确定向对方申请悔棋吗？' : '确定悔棋吗？')
                .then((ok) => { if (ok) send({ type: 'requestUndo' }); });
        });
        bind('resignBtn', () => {
            if (!getMySlot()) { qiAlert('只有对局者可以认输'); return; }
            qiConfirm('确定认输吗？').then((ok) => { if (ok) send({ type: 'resign' }); });
        });
        bind('drawBtn', () => {
            if (!getMySlot()) { qiAlert('只有对局者可以申请和棋'); return; }
            qiConfirm(opponentPresent() ? '确定向对方申请和棋吗？' : '确定和棋吗？')
                .then((ok) => { if (ok) send({ type: 'requestDraw' }); });
        });
    }

    // 仅绘制尚未确认的着法。真实棋盘、计时、行棋权和棋谱仍由服务端同步。
    const pendingMoves = new WeakMap();
    let nextPreviewId = 0;

    function moveView(state) {
        const pending = pendingMoves.get(state);
        if (!pending || state.board !== pending.board || state.tryPlayMode || state.replayMode
            || state.editModeEnabled || state.gameOver || state.liveFollowLatest === false) return state;
        return pending.view;
    }

    function sendPreviewMove(state, redraw, move, preview) {
        const ws = state.ws;
        if (!ws || ws.readyState !== 1 || pendingMoves.has(state)) return;
        if (!preview) {
            ws.send(JSON.stringify(move));
            return;
        }
        const previewId = ++nextPreviewId;
        ws.send(JSON.stringify({ ...move, previewId }));
        const view = Object.assign(Object.create(state), {
            selectedRow: -1, selectedCol: -1, legalTargets: [], inCheck: false, isHoverValid: false
        }, preview);
        if ('lastTo' in state && !('lastTo' in preview)) {
            view.lastFrom = move.fromRow == null ? null : { row: move.fromRow, col: move.fromCol };
            view.lastTo = { row: move.toRow, col: move.toCol };
        }
        const canvas = document.getElementById('goBoard');
        function blockClick(event) {
            if (moveView(state) === view) event.stopImmediatePropagation();
        }
        function finish(repaint = true) {
            pendingMoves.delete(state);
            clearTimeout(timer);
            canvas.removeEventListener('click', blockClick, true);
            ws.removeEventListener('message', onReply, true);
            ws.removeEventListener('close', finish);
            if (repaint) redraw();
        }
        function onReply(event) {
            const msg = JSON.parse(event.data);
            // 正常广播会紧接着绘制正式局面，不能在此之前重绘旧盘。
            if ((msg.type === 'broadcast' && (msg.board || msg.action === 'move' || msg.gameOver))
                || ['joined', 'newGameStarted', 'roomReset'].includes(msg.type)) {
                finish(false);
            } else if (msg.type === 'error' || (msg.type === 'moveProcessed' && msg.previewId === previewId)) {
                finish();
            }
        }
        const timer = setTimeout(finish, 10000);
        // 预览已播放时，随后的正式走子广播不再重复播放。
        const sounded = moveSounds.get(state)?.();
        pendingMoves.set(state, { board: state.board, view, sounded });
        canvas.addEventListener('click', blockClick, true);
        ws.addEventListener('message', onReply, true);
        ws.addEventListener('close', finish);
        redraw();
    }

    const QiBoardRoomClient = {
        moveView, sendPreviewMove,
        initBoardPen,
        openRoomWebSocket: qiOpenRoomWebSocket,
        registerRoomSocket: qiRegisterRoomSocket,
        leaveRoomIntentionally: qiLeaveRoomIntentionally,
        leaveRoomAndGoLobby: qiLeaveRoomAndGoLobby,
        createWeiqiMessageBindings,
        bindPanelButtons: qiBindPanelButtons,
        createStandardWeiqiMatchTimeController: qiCreateStandardWeiqiMatchTimeController
    };

    global.qiOpenRoomWebSocket = qiOpenRoomWebSocket;
    global.qiRegisterRoomSocket = qiRegisterRoomSocket;
    global.qiLeaveRoomIntentionally = qiLeaveRoomIntentionally;
    global.qiLeaveRoomAndGoLobby = qiLeaveRoomAndGoLobby;
    global.QiBoardRoomClient = QiBoardRoomClient;

    // 捕获期拦截「返回大厅」，覆盖各插件自行绑定的 location.href
    if (typeof document !== 'undefined') {
        document.addEventListener('click', (e) => {
            const t = e.target;
            if (!t || typeof t.closest !== 'function') return;
            const btn = t.closest('#backToLobbyBtn');
            if (!btn) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            qiLeaveRoomAndGoLobby();
        }, true);
        window.addEventListener('pagehide', () => { qiLeaveRoomIntentionally(); });
        window.addEventListener('beforeunload', () => { qiLeaveRoomIntentionally(); });
    }
})(typeof window !== 'undefined' ? window : global);

/* ========== 3. 方格棋盘（QiSquareWeiqiCanvas） ==========
 * 星位、空棋盘、几何、形势判断 DOM、棋盘绘制、标准房间 WebSocket。
 * 三角/六角/扭棱等非方格棋盘请勿使用绘制部分。
 */
(function (global) {
    const DEFAULT_CANVAS_SIZE = 600;
    const GRID_LINE_COLOR = '#3a281c';
    const FOUR_LOBED_VALLEY = 0.55;
    const fourLobedCurves = (() => {
        // 每瓣外缘为圆弧，两侧平滑接入凹口，再绕中心旋转四次。
        const outer = 0.94;
        const center = 0.57;
        const radius = outer - center;
        const handle = 4 / 3 * radius * Math.tan(Math.PI / 16);
        const peak = center + radius * Math.SQRT1_2;
        const diagonalHandle = handle * Math.SQRT1_2;
        let lobe = [
            [0.31, -FOUR_LOBED_VALLEY, 0.23, -outer, center, -outer],
            [center + handle, -outer, peak - diagonalHandle, -peak - diagonalHandle, peak, -peak],
            [peak + diagonalHandle, -peak + diagonalHandle, outer, -center - handle, outer, -center],
            [outer, -0.23, FOUR_LOBED_VALLEY, -0.31, FOUR_LOBED_VALLEY, 0]
        ];
        const curves = [];
        for (let quarter = 0; quarter < 4; quarter++) {
            curves.push(...lobe);
            lobe = lobe.map(([x1, y1, x2, y2, x3, y3]) => [-y1, x1, -y2, x2, -y3, x3]);
        }
        return curves;
    })();

    const petalRingContours = (() => {
        // 内外轮廓沿半径保持等宽，只保留轻微起伏。
        const scale = 0.95;
        const bandWidth = 0.61 * scale;
        const outer = [], inner = [];
        for (let i = 0; i < 24; i++) {
            const angle = i * Math.PI / 12;
            const edge = scale * (1.068 + 0.008 * Math.cos(3 * angle + 0.42) + 0.004 * Math.sin(2 * angle - 0.7));
            const x = Math.cos(angle), y = Math.sin(angle);
            outer.push([x * edge, y * edge]);
            inner.push([x * (edge - bandWidth), y * (edge - bandWidth)]);
        }
        // 内轮廓反向，使用普通 fill() 时也能留出中空。
        return [outer, inner.reverse()];
    })();

    // Match the approved square-board preview, leaving a small gap between neighboring stones.
    const normalTriangleScale = 1.3;
    let currentStoneShape = 'round';

    function resolveStoneShape(shape, color) {
        if (shape === 'petal-ring') return color === 2 ? 'ring' : 'four-lobed';
        return shape;
    }

    function stoneHighlightOffset(radius, offset, color, shape = currentStoneShape) {
        return resolveStoneShape(shape, color) === 'ring' ? radius * 0.49 : offset;
    }

    function stoneMarkerPlacement(x, y, radius, markLen, color, shape, centerTriangle) {
        const outline = resolveStoneShape(shape, color);
        if (outline === 'triangle') {
            // 沿用六角围棋的标记比例：棋盘格距的 0.684 × 0.52，常规棋子半径为格距的 0.44。
            const size = radius * (0.684 * 0.52 / 0.44);
            if (centerTriangle) return { x, y, size };
            // 普通三角形的底边离中心较近，略向左上移，让标记完整落在棋面内。
            return { x: x - radius * 0.14, y: y - radius * 0.16, size };
        }
        const ring = outline === 'ring';
        const offset = ring ? radius * 0.375 : 0;
        const size = ring || outline === 'four-lobed' ? Math.min(markLen, radius * FOUR_LOBED_VALLEY) : markLen;
        return { x: x + offset, y: y + offset, size };
    }

    function stoneShadeStrength(shape = currentStoneShape) {
        return shape === 'four-lobed' || shape === 'petal-ring' || shape === 'ring' ? 0.5 : 1;
    }

    function stoneShadowColor(opacity = 0.5, shape = currentStoneShape) {
        return `rgba(0,0,0,${opacity * stoneShadeStrength(shape)})`;
    }

    function fourLobedStoneTone(color, shape = currentStoneShape, middle = color) {
        const strength = stoneShadeStrength(shape);
        if (strength === 1) return color;
        const rgb = hex => parseInt(hex.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3').slice(1), 16);
        const face = rgb(color), mid = rgb(middle);
        const lift = 0.08;
        const channels = [16, 8, 0].map(shift => {
            const shaded = (face >> shift & 255) * strength + (mid >> shift & 255) * (1 - strength);
            return Math.round(shaded + (255 - shaded) * lift);
        });
        return 'rgb(' + channels.join(',') + ')';
    }

    function stoneRimColor(dark, middle, shape = currentStoneShape) {
        // 公共和自绘棋盘的白子共用较浅的正方形边色。
        if (shape === 'square' && (middle === '#eee' || middle === '#e8e8e8')) return mixStoneMidpoint(dark, middle);
        return fourLobedStoneTone(dark, shape, middle);
    }

    function stoneToneMidpoint(color, anchor, shape = currentStoneShape) {
        return stoneShadeStrength(shape) === 1 ? color : mixStoneMidpoint(color, anchor);
    }

    function mixStoneMidpoint(color, anchor) {
        const channels = value => {
            if (value.startsWith('rgb(')) return value.slice(4, -1).split(',').map(Number);
            const hex = value.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3');
            return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
        };
        const target = channels(anchor);
        const midpoint = channels(color).map((channel, i) => Math.round((channel + target[i]) / 2));
        return 'rgb(' + midpoint.join(',') + ')';
    }

    function honeycombTrianglesPointDown(points, neighbors) {
        return points.map((point, index) => {
            // The tip points away from the vertical edge. At the rim, the two slants can determine the direction alone.
            let slantGoesDown = false;
            for (const other of neighbors[index]) {
                const { x, y } = points[other];
                if (Math.abs(x - point.x) < 1e-6) return y < point.y;
                slantGoesDown = y > point.y;
            }
            return slantGoesDown;
        });
    }

    function traceStoneOutline(ctx, x, y, radius, shape = currentStoneShape, color = 1,
        trianglePointsDown = false, triangleScale = normalTriangleScale, positionKey) {
        const outline = resolveStoneShape(shape, color);
        if (outline === 'pebble') {
            const hash = pebbleHash(x, y, radius, positionKey);
            const tile = getPebbleTile(hash, color);
            if (tile) {
                ctx.save();
                transformPebble(ctx, x, y, radius, hash, tile.canvas.width);
                const points = pebbleContour(tile);
                ctx.moveTo(...points[0]);
                for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
                ctx.closePath();
                ctx.restore();
                return;
            }
        }
        if (outline === 'triangle') {
            radius *= triangleScale;
            const height = radius * 1.08;
            const halfWidth = height * Math.sqrt(3) / 2;
            const direction = trianglePointsDown ? -1 : 1;
            const tip = y - height * direction;
            const base = y + height * 0.5 * direction;
            const corner = radius * 0.12;
            ctx.moveTo(x, base);
            ctx.arcTo(x - halfWidth, base, x, tip, corner);
            ctx.arcTo(x, tip, x + halfWidth, base, corner);
            ctx.arcTo(x + halfWidth, base, x, base, corner);
            ctx.closePath();
            return;
        }
        if (outline === 'square') {
            const half = radius * 0.9;
            const corner = half * 0.28;
            const left = x - half, right = x + half, top = y - half, bottom = y + half;
            ctx.moveTo(left + corner, top);
            ctx.arcTo(right, top, right, bottom, corner);
            ctx.arcTo(right, bottom, left, bottom, corner);
            ctx.arcTo(left, bottom, left, top, corner);
            ctx.arcTo(left, top, right, top, corner);
            ctx.closePath();
            return;
        }
        if (outline === 'ring') {
            for (const contour of petalRingContours) {
                const [firstX, firstY] = contour[0];
                const [lastX, lastY] = contour[contour.length - 1];
                ctx.moveTo(x + radius * (lastX + firstX) / 2, y + radius * (lastY + firstY) / 2);
                for (let i = 0; i < contour.length; i++) {
                    const [px, py] = contour[i];
                    const [nx, ny] = contour[(i + 1) % contour.length];
                    ctx.quadraticCurveTo(x + radius * px, y + radius * py,
                        x + radius * (px + nx) / 2, y + radius * (py + ny) / 2);
                }
                ctx.closePath();
            }
            return;
        }
        if (outline !== 'four-lobed') {
            ctx.arc(x, y, radius, 0, 2 * Math.PI);
            return;
        }
        ctx.moveTo(x, y - radius * FOUR_LOBED_VALLEY);
        for (const [x1, y1, x2, y2, x3, y3] of fourLobedCurves) {
            ctx.bezierCurveTo(x + radius * x1, y + radius * y1,
                x + radius * x2, y + radius * y2, x + radius * x3, y + radius * y3);
        }
        ctx.closePath();
    }

    // 前三行是五色圆子、方子和四瓣子，最后一行是白环和四种棋盘元素。
    const satinAtlasColumns = 5;
    const satinStoneRadiusRatio = 46 / 104;
    let satinAtlas;

    function getSatinAtlas() {
        if (!satinAtlas && typeof global.Image === 'function') {
            satinAtlas = new global.Image();
            satinAtlas.onload = () => global.dispatchEvent(new Event('qiStoneAppearanceChanged'));
            satinAtlas.src = '/qi/assets/board/satin-board-pieces.webp?v=4';
        }
        return satinAtlas?.complete && satinAtlas.naturalWidth ? satinAtlas : null;
    }

    function paintSatinTile(ctx, image, sourceX, sourceY, tile, x, y, size, shadowScale, flipX, flipY) {
        ctx.save();
        ctx.shadowColor = shadowScale > 0 ? 'rgba(49,29,16,0.34)' : 'transparent';
        ctx.shadowBlur = size * 0.094 * shadowScale;
        ctx.shadowOffsetX = size * 0.009 * shadowScale;
        ctx.shadowOffsetY = size * 0.041 * shadowScale;
        ctx.translate(x, y);
        if (flipX || flipY) ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(image, sourceX, sourceY, tile, tile, -size / 2, -size / 2, size, size);
        ctx.restore();
    }

    function drawSatinSprite(ctx, column, row, x, y, size, shadowScale = 1, flipX = false, flipY = false) {
        const atlas = getSatinAtlas();
        if (!atlas) return false;
        const tile = atlas.naturalWidth / satinAtlasColumns;
        paintSatinTile(ctx, atlas, column * tile, row * tile, tile, x, y, size, shadowScale, flipX, flipY);
        return true;
    }

    // 收口坐标按定稿的桥面图块计量，和实际图集的分辨率分开。
    const bridgeArtSize = 208;
    const bridgeRailLeft = 76;
    const bridgeRailRight = 132;
    let bridgeArtwork;

    function bridgeCanvasContext() {
        const canvas = global.document.createElement('canvas');
        canvas.width = canvas.height = bridgeArtSize;
        return canvas.getContext('2d');
    }

    function eraseBridgeRailEnds(ctx, top, bottom) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath();
        if (top) {
            ctx.moveTo(73, 0);
            ctx.lineTo(135, 0);
            ctx.lineTo(135, 74);
            ctx.quadraticCurveTo(104, 72, 73, 74);
            ctx.closePath();
        }
        if (bottom) {
            ctx.moveTo(73, 127);
            ctx.quadraticCurveTo(104, 117, 135, 127);
            ctx.lineTo(135, bridgeArtSize);
            ctx.lineTo(73, bridgeArtSize);
            ctx.closePath();
        }
        ctx.fill();
        ctx.restore();
    }

    function separateBridgeLayers(artwork) {
        const deck = bridgeCanvasContext();
        deck.drawImage(artwork.original, 0, 0);
        eraseBridgeRailEnds(deck, true, true);

        const rail = bridgeCanvasContext();
        const stripLeft = 74, stripWidth = 60;
        const strip = artwork.source.getImageData(stripLeft, 0, stripWidth, bridgeArtSize);
        const stride = stripWidth * 4;
        const upperJoin = 67, lowerJoin = 136;
        // 用竖轨两端的颜色接合被横桥面遮住的部分，供圆角处露出的窄边使用。
        for (let y = upperJoin + 1; y < lowerJoin; y++) {
            const t = (y - upperJoin) / (lowerJoin - upperJoin);
            for (let i = 0; i < stride; i++) {
                const upper = strip.data[upperJoin * stride + i];
                const lower = strip.data[lowerJoin * stride + i];
                strip.data[y * stride + i] = upper + (lower - upper) * t;
            }
        }
        rail.putImageData(strip, stripLeft, 0);
        artwork.rail = rail.canvas;
        artwork.deck = deck.canvas;
    }

    function traceBridgeDeckEnd(ctx, left) {
        const edge = left ? bridgeRailLeft : bridgeRailRight;
        const inside = left ? 1 : -1;
        const far = left ? bridgeArtSize : 0;
        const inset = edge + inside * 14;
        const upper = 73.3, lower = 125;
        ctx.beginPath();
        ctx.moveTo(far, 0);
        ctx.lineTo(inset, 0);
        ctx.lineTo(inset, upper);
        ctx.quadraticCurveTo(edge, upper, edge, upper + 14);
        ctx.lineTo(edge, lower - 14);
        ctx.quadraticCurveTo(edge, lower, inset, lower);
        ctx.lineTo(inset, bridgeArtSize);
        ctx.lineTo(far, bridgeArtSize);
        ctx.closePath();
    }

    function roundedBridgeDeck(artwork, left) {
        if (artwork.ends.has(left)) return artwork.ends.get(left);
        const ctx = bridgeCanvasContext();
        const edge = left ? bridgeRailLeft : bridgeRailRight;
        const inset = edge + (left ? 13 : -13);
        ctx.save();
        traceBridgeDeckEnd(ctx, left);
        ctx.clip();
        ctx.drawImage(artwork.deck, 0, 0);
        ctx.globalCompositeOperation = 'source-atop';
        const bevel = ctx.createLinearGradient(edge, 0, inset, 0);
        bevel.addColorStop(0, 'rgba(31,59,84,0.42)');
        bevel.addColorStop(0.43, 'rgba(52,84,112,0.15)');
        bevel.addColorStop(1, 'rgba(52,84,112,0)');
        ctx.fillStyle = bevel;
        ctx.fillRect(Math.min(edge, inset), 71, 13, 56);

        ctx.globalAlpha = 0.38;
        const highlight = ctx.createLinearGradient(0, 73, 0, 125);
        highlight.addColorStop(0, 'rgba(232,246,255,0.89)');
        highlight.addColorStop(0.46, 'rgba(215,231,242,0.44)');
        highlight.addColorStop(1, 'rgba(128,154,173,0.26)');
        ctx.strokeStyle = highlight;
        ctx.lineWidth = 2.15;
        ctx.stroke();
        ctx.restore();
        artwork.ends.set(left, ctx.canvas);
        return ctx.canvas;
    }

    function drawSatinBridge(ctx, x, y, size, { top, bottom, left, right }) {
        const atlas = getSatinAtlas();
        if (!atlas) return false;
        if (!bridgeArtwork) {
            const source = bridgeCanvasContext();
            const tile = atlas.naturalWidth / satinAtlasColumns;
            source.drawImage(atlas, 2 * tile, 3 * tile, tile, tile, 0, 0, bridgeArtSize, bridgeArtSize);
            // Tint only the shared bridge tile, keeping the shading and transparency of the atlas.
            const pixels = source.getImageData(0, 0, bridgeArtSize, bridgeArtSize);
            const data = pixels.data;
            const saturation = 1.65;
            for (let i = 0; i < data.length; i += 4) {
                if (!data[i + 3]) continue;
                const luma = data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
                data[i] = luma + (data[i] - luma) * saturation;
                data[i + 1] = luma + (data[i + 1] - luma) * saturation;
                data[i + 2] = luma + (data[i + 2] - luma) * saturation;
            }
            source.putImageData(pixels, 0, 0);
            bridgeArtwork = { source, original: source.canvas, ends: new Map(), tiles: new Map([['', source.canvas]]) };
        }
        const artwork = bridgeArtwork;
        const key = (top ? 'T' : bottom ? 'B' : '') + (left ? 'L' : right ? 'R' : '');
        let tile = artwork.tiles.get(key);
        if (!tile) {
            const layer = bridgeCanvasContext();
            if (left || right) {
                if (!artwork.rail) separateBridgeLayers(artwork);
                const railTop = top ? 97 : 0;
                const railEnd = bottom ? 108 : bridgeArtSize;
                const height = railEnd - railTop;
                layer.drawImage(artwork.rail, 0, railTop, bridgeArtSize, height, 0, railTop, bridgeArtSize, height);
                layer.drawImage(roundedBridgeDeck(artwork, left), 0, 0);
            } else {
                layer.drawImage(artwork.original, 0, 0);
                eraseBridgeRailEnds(layer, top, bottom);
            }
            tile = layer.canvas;
            artwork.tiles.set(key, tile);
        }
        paintSatinTile(ctx, tile, 0, 0, bridgeArtSize, x, y, size, 1);
        return true;
    }

    const stonePalettes = {
        1: ['#575350', '#373433', '#292725', '#1c1a19'],
        2: ['#ffffff', '#fafafa', '#eaeaea', '#cecece'],
        3: ['#e56451', '#c53e2e', '#ae2d21', '#842319'],
        4: ['#578bd0', '#3465aa', '#264d91', '#1e3860'],
        10000: ['#acb499', '#8d9679', '#788264', '#596449']
    };

    // 当前路径是棋子的轮廓。共用柔和的左上高光和贴近棋盘的投影。
    function paintSatinPath(ctx, x, y, radius, palette, shadowScale = 1, lightOffset = 0.38) {
        ctx.save();
        if (shadowScale > 0) {
            ctx.shadowBlur = radius * 0.27 * shadowScale;
            ctx.shadowColor = 'rgba(50,30,19,0.36)';
            ctx.shadowOffsetX = radius * 0.018 * shadowScale;
            ctx.shadowOffsetY = radius * 0.083 * shadowScale;
        } else {
            ctx.shadowColor = 'transparent';
        }
        const light = radius * lightOffset;
        const tone = ctx.createRadialGradient(x - light, y - light, radius * 0.08, x, y, radius * 1.09);
        tone.addColorStop(0, palette[0]);
        tone.addColorStop(0.48, palette[1]);
        tone.addColorStop(0.86, palette[2]);
        tone.addColorStop(1, palette[3]);
        ctx.fillStyle = tone;
        ctx.fill();
        if (shadowScale > 0 && ctx.globalAlpha === 1) {
            ctx.shadowColor = 'transparent';
            const bevel = ctx.createLinearGradient(x - radius, y - radius, x + radius, y + radius);
            bevel.addColorStop(0, 'rgba(255,247,233,0.24)');
            bevel.addColorStop(0.55, 'rgba(255,247,233,0.025)');
            bevel.addColorStop(1, 'rgba(25,20,16,0.21)');
            ctx.strokeStyle = bevel;
            ctx.lineWidth = radius * 0.035;
            ctx.stroke();
        }
        ctx.restore();
    }

    function drawNeutralGrooves(ctx, x, y, radius, outline) {
        const length = radius * (outline === 'triangle' ? 0.66 : outline === 'four-lobed' ? 0.89 : 1.02);
        const width = radius * 0.106;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(-Math.PI / 4);
        for (const offset of [-radius * 0.142, radius * 0.142]) {
            const top = offset - width / 2;
            ctx.beginPath();
            ctx.roundRect(-length / 2, top, length, width, width / 2);
            const lip = ctx.createLinearGradient(0, top, 0, top + width);
            lip.addColorStop(0, 'rgba(213,221,188,0.08)');
            lip.addColorStop(1, 'rgba(225,233,204,0.65)');
            ctx.strokeStyle = lip;
            ctx.lineWidth = width * 0.17;
            ctx.stroke();
            const groove = ctx.createLinearGradient(0, top, 0, top + width);
            groove.addColorStop(0, '#5c6649');
            groove.addColorStop(0.25, '#505b3f');
            groove.addColorStop(1, '#7e8a6a');
            ctx.fillStyle = groove;
            ctx.fill();
        }
        ctx.restore();
    }

    const satinTriangleSize = 128;
    const satinTriangleTiles = new Map();

    // Smooth luminance samples from the approved stones, from top to bottom and across each row.
    const blackTriangleLight = [
        [97, 97, 95, 95, 95, 95, 90, 90, 90, 87, 87, 87, 87, 83, 83],
        [102, 100, 100, 97, 96, 93, 91, 90, 88, 86, 86, 86, 83, 81, 79],
        [109, 107, 104, 104, 100, 96, 92, 89, 86, 82, 79, 78, 74, 71, 70],
        [109, 109, 109, 107, 103, 100, 95, 91, 85, 83, 79, 76, 73, 72, 70],
        [107, 108, 108, 108, 103, 98, 92, 89, 85, 81, 79, 75, 73, 71, 71],
        [104, 108, 111, 109, 104, 97, 95, 87, 82, 80, 76, 74, 71, 71, 71],
        [106, 112, 120, 122, 111, 99, 93, 86, 82, 77, 74, 71, 69, 67, 67],
        [108, 115, 128, 128, 115, 102, 91, 85, 81, 76, 73, 70, 67, 65, 65],
        [108, 121, 132, 130, 116, 100, 91, 84, 79, 75, 71, 68, 64, 62, 63],
        [99, 114, 129, 128, 115, 98, 88, 83, 77, 73, 69, 66, 63, 62, 62],
        [95, 108, 121, 122, 108, 95, 86, 82, 77, 71, 67, 64, 61, 61, 62],
        [97, 107, 116, 112, 100, 92, 84, 79, 74, 70, 66, 63, 61, 60, 61],
        [98, 106, 107, 100, 93, 88, 82, 76, 72, 67, 64, 62, 60, 60, 63],
        [92, 98, 99, 96, 90, 84, 79, 74, 71, 66, 63, 61, 59, 59, 61],
        [78, 89, 92, 93, 89, 83, 77, 70, 67, 64, 61, 58, 58, 57, 55],
        [78, 85, 87, 86, 82, 77, 72, 67, 64, 62, 59, 58, 57, 55, 54],
        [70, 77, 80, 79, 76, 72, 67, 63, 61, 59, 57, 55, 52, 51, 53],
        [70, 71, 73, 73, 69, 65, 61, 59, 58, 56, 55, 52, 50, 49, 52],
        [68, 66, 66, 65, 63, 60, 57, 56, 53, 53, 52, 50, 47, 46, 49],
        [59, 58, 57, 56, 54, 51, 50, 49, 47, 47, 47, 46, 43, 40, 40],
        [51, 51, 52, 50, 47, 44, 44, 43, 42, 43, 43, 40, 37, 35, 36],
        [44, 47, 46, 43, 40, 40, 39, 38, 38, 38, 38, 37, 34, 31, 27],
        [38, 41, 38, 36, 34, 34, 33, 34, 33, 33, 34, 34, 32, 29, 25],
        [25, 34, 32, 31, 31, 31, 30, 31, 30, 30, 30, 31, 31, 28, 21],
        [13, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13],
    ];
    const whiteTriangleLight = [
        [241, 241, 241, 241, 239, 239, 239, 239, 239, 239, 239, 238, 238, 238, 238],
        [241, 241, 241, 241, 240, 239, 239, 238, 237, 236, 235, 235, 234, 234, 233],
        [242, 242, 242, 240, 239, 239, 238, 237, 235, 235, 234, 233, 231, 231, 230],
        [244, 244, 243, 242, 241, 240, 238, 237, 235, 234, 233, 232, 230, 229, 229],
        [246, 246, 245, 243, 241, 240, 238, 236, 235, 233, 232, 232, 231, 229, 228],
        [246, 247, 247, 246, 242, 239, 238, 236, 234, 233, 232, 230, 229, 228, 227],
        [247, 247, 249, 247, 243, 239, 236, 235, 233, 232, 230, 229, 228, 226, 224],
        [246, 248, 249, 247, 242, 237, 235, 234, 232, 231, 229, 228, 227, 224, 223],
        [246, 248, 249, 247, 242, 237, 235, 233, 232, 230, 229, 228, 226, 223, 222],
        [245, 248, 249, 246, 240, 237, 234, 232, 230, 229, 228, 226, 224, 222, 217],
        [243, 246, 247, 245, 240, 236, 234, 232, 230, 228, 227, 225, 223, 220, 216],
        [242, 244, 247, 242, 238, 235, 233, 231, 230, 228, 226, 224, 222, 216, 212],
        [240, 243, 244, 241, 238, 235, 233, 230, 228, 227, 225, 222, 219, 215, 208],
        [238, 241, 241, 239, 236, 233, 232, 230, 228, 225, 224, 221, 218, 213, 205],
        [235, 238, 239, 237, 235, 232, 229, 229, 226, 224, 222, 220, 216, 210, 203],
        [235, 237, 237, 236, 234, 232, 230, 228, 225, 224, 221, 219, 214, 209, 203],
        [234, 236, 236, 235, 232, 229, 227, 226, 224, 223, 220, 216, 213, 208, 204],
        [233, 233, 234, 232, 230, 228, 226, 224, 223, 221, 218, 215, 212, 207, 203],
        [230, 231, 231, 229, 227, 225, 223, 221, 220, 218, 216, 213, 211, 206, 199],
        [228, 228, 228, 226, 224, 222, 219, 217, 216, 214, 213, 211, 209, 202, 193],
        [225, 224, 224, 222, 219, 217, 215, 212, 211, 210, 209, 208, 205, 198, 187],
        [220, 219, 217, 214, 212, 208, 207, 204, 202, 202, 201, 201, 197, 193, 181],
        [211, 211, 209, 206, 202, 200, 198, 196, 196, 194, 193, 192, 190, 186, 178],
        [196, 198, 195, 192, 190, 189, 189, 187, 185, 185, 182, 181, 180, 178, 176],
        [186, 182, 179, 176, 177, 178, 177, 174, 172, 172, 170, 170, 170, 168, 170],
    ];

    function triangleLightAt(light, u, v) {
        const x = u * (light[0].length - 1), y = v * (light.length - 1);
        const col = Math.floor(x), row = Math.floor(y);
        const nextCol = Math.min(col + 1, light[0].length - 1);
        const nextRow = Math.min(row + 1, light.length - 1);
        const dx = x - col, dy = y - row;
        const upper = light[row][col] + (light[row][nextCol] - light[row][col]) * dx;
        const lower = light[nextRow][col] + (light[nextRow][nextCol] - light[nextRow][col]) * dx;
        return upper + (lower - upper) * dy;
    }

    function paintSatinTriangleTile(ctx, color, pointsDown) {
        const size = satinTriangleSize, center = size / 2;
        const radius = size * satinStoneRadiusRatio;
        ctx.beginPath();
        traceStoneOutline(ctx, center, center, radius, 'triangle', color, pointsDown, 1);
        ctx.fillStyle = '#fff';
        ctx.fill();

        const image = ctx.getImageData(0, 0, size, size);
        const data = image.data;
        const rows = [];
        for (let y = 0; y < size; y++) {
            let left = size, right = -1;
            for (let x = 0; x < size; x++) {
                if (data[(y * size + x) * 4 + 3] < 128) continue;
                left = Math.min(left, x);
                right = x;
            }
            if (left <= right) rows[y] = { left, right };
        }
        const top = rows.findIndex(Boolean), bottom = rows.length - 1;
        if (top === -1) return;

        const light = color === 2 ? whiteTriangleLight : blackTriangleLight;
        const colorPalette = color === 1 || color === 2 ? null : stonePalettes[color].map(hex =>
            [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
        for (let y = 0; y < size; y++) {
            const row = Math.max(top, Math.min(bottom, y));
            const { left, right } = rows[row];
            const v = (row - top) / Math.max(1, bottom - top);
            for (let x = 0; x < size; x++) {
                const offset = (y * size + x) * 4;
                if (!data[offset + 3]) continue;
                const u = Math.max(0, Math.min(1, (x - left) / Math.max(1, right - left)));
                const luminance = triangleLightAt(light, u, v);
                if (colorPalette) {
                    // Apply the same lighting range to each of the existing colored-stone palettes.
                    const level = Math.max(0, Math.min(3, (119 - luminance) * 3 / 94));
                    const index = Math.floor(level), next = Math.min(index + 1, 3);
                    for (let channel = 0; channel < 3; channel++) {
                        const low = colorPalette[index][channel], high = colorPalette[next][channel];
                        data[offset + channel] = low + (high - low) * (level - index);
                    }
                } else if (color === 2) {
                    // 按圆形白子的暗部、中间调和高光校准亮度，保留三角形的光影分布。
                    const roundWhite = luminance < 223
                        ? 198 + (luminance - 176) * (238 - 198) / (223 - 176)
                        : 238 + (luminance - 223) * (255 - 238) / (249 - 223);
                    // 尖朝下时，较亮的上半部面积更大，只需少量提亮。
                    const white = pointsDown ? luminance + (roundWhite - luminance) / 3 : roundWhite;
                    data[offset] = white;
                    data[offset + 1] = white;
                    data[offset + 2] = white;
                } else {
                    data[offset] = luminance + 1;
                    data[offset + 1] = luminance;
                    data[offset + 2] = luminance - 2;
                }
            }
        }
        ctx.putImageData(image, 0, 0);
        if (color === 10000) drawNeutralGrooves(ctx, center, center, radius, 'triangle');
    }

    function drawSatinTriangle(ctx, x, y, radius, color, shadowScale, pointsDown) {
        const key = color + ':' + Number(pointsDown);
        let tile = satinTriangleTiles.get(key);
        if (!tile && global.document) {
            const canvas = global.document.createElement('canvas');
            canvas.width = canvas.height = satinTriangleSize;
            const tileCtx = canvas.getContext('2d');
            if (tileCtx) {
                paintSatinTriangleTile(tileCtx, color, pointsDown);
                satinTriangleTiles.set(key, canvas);
                tile = canvas;
            }
        }
        if (tile) {
            paintSatinTile(ctx, tile, 0, 0, satinTriangleSize, x, y, radius / satinStoneRadiusRatio, shadowScale);
        } else {
            ctx.beginPath();
            traceStoneOutline(ctx, x, y, radius, 'triangle', color, pointsDown, 1);
            paintSatinPath(ctx, x, y, radius, stonePalettes[color], shadowScale);
            if (color === 10000) drawNeutralGrooves(ctx, x, y, radius, 'triangle');
        }
    }

    // 图集上两行是黑石，下两行是白石，每种十颗。只在选用石子时加载。
    let pebbleAtlas;
    const pebbleTiles = new Map();
    const pebbleRoomSeed = Array.from(String(global.__qiRoomRoute?.roomId ?? ''))
        .reduce((hash, ch) => Math.imul(hash, 31) + ch.charCodeAt(0) | 0, 0);

    function pebbleHash(x, y, radius, positionKey) {
        // 固定棋盘坐标，避免重绘时石子跳变。环面棋盘传入等价位置共用的格点编号。
        const key = positionKey ?? (Math.round(x / radius * 16) + 65536 * Math.round(y / radius * 16));
        let h = Math.imul(key ^ pebbleRoomSeed, 0x9e3779b1);
        h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
        // 将十种外形分成两组，普通方格盘上相邻的同色棋子不会重复。
        const parity = positionKey ?? (Math.round(x * 0.44 / radius) + Math.round(y * 0.44 / radius));
        return (((h ^ (h >>> 13)) & ~1) | ((parity ^ pebbleRoomSeed) & 1)) >>> 0;
    }

    function getPebbleAtlas() {
        if (!pebbleAtlas && typeof global.Image === 'function') {
            pebbleAtlas = new global.Image();
            pebbleAtlas.onload = () => global.dispatchEvent(new Event('qiStoneAppearanceChanged'));
            pebbleAtlas.src = '/qi/assets/board/pebble-stones.webp';
        }
        return pebbleAtlas?.complete && pebbleAtlas.naturalWidth ? pebbleAtlas : null;
    }

    function getPebbleTile(hash, color) {
        const atlas = getPebbleAtlas();
        if (!atlas) return null;
        const index = hash % 10;
        const key = color * 10 + index;
        if (pebbleTiles.has(key)) return pebbleTiles.get(key);

        const size = atlas.naturalWidth / 5;
        const canvas = global.document.createElement('canvas');
        canvas.width = canvas.height = size;
        const g = canvas.getContext('2d');
        if (!g) return null;
        const row = Math.floor(index / 5) + (color === 2 ? 2 : 0);
        g.drawImage(atlas, index % 5 * size, row * size, size, size, 0, 0, size, size);
        // 只在生成缓存时调色。黑白石将原色与调整后的灰度各混合一半，保留少量暖色和断面层次。
        const monochrome = color === 1 || color === 2;
        const palette = monochrome ? null : stonePalettes[color].map(hex =>
            [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
        const image = g.getImageData(0, 0, size, size);
        const data = image.data;
        for (let i = 0; i < data.length; i += 4) {
            if (!data[i + 3]) continue;
            if (monochrome) {
                const light = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
                const midtone = light * (1 - light / 255);
                const tone = light + (color === 1 ? -0.48 : 0.52) * midtone;
                for (let ch = 0; ch < 3; ch++) {
                    data[i + ch] = (data[i + ch] + tone) / 2;
                }
                continue;
            }
            // 彩色子按原图的亮度上色。
            const level = Math.max(0, Math.min(3, (115 - data[i + 1]) / 35));
            const low = Math.min(2, Math.floor(level));
            for (let c = 0; c < 3; c++) {
                data[i + c] = palette[low][c] + (palette[low + 1][c] - palette[low][c]) * (level - low);
            }
        }
        g.putImageData(image, 0, 0);
        const tile = { canvas };
        pebbleTiles.set(key, tile);
        return tile;
    }

    // 部分棋类的悬停提示只填充轮廓，按图块透明边界取样并缓存。
    function pebbleContour(tile) {
        if (tile.contour) return tile.contour;
        const n = tile.canvas.width;
        const pixels = tile.canvas.getContext('2d').getImageData(0, 0, n, n).data;
        tile.contour = [];
        for (let i = 0; i < 48; i++) {
            const a = i * Math.PI / 24;
            const dx = Math.cos(a), dy = Math.sin(a);
            for (let r = n * 0.71; r > 0; r--) {
                const x = Math.floor(n / 2 + r * dx), y = Math.floor(n / 2 + r * dy);
                if (x < 0 || y < 0 || x >= n || y >= n || pixels[4 * (y * n + x) + 3] < 128) continue;
                tile.contour.push([r * dx, r * dy]);
                break;
            }
        }
        return tile.contour;
    }

    function transformPebble(ctx, x, y, radius, hash, size) {
        ctx.translate(x, y);
        ctx.rotate(((hash >>> 8) % 31 - 15) * Math.PI / 180);
        const scale = radius / (size * (50 / 112));
        ctx.scale(scale, scale);
    }

    function drawPebble(ctx, x, y, radius, color, shadowScale, positionKey) {
        const hash = pebbleHash(x, y, radius, positionKey);
        const tile = getPebbleTile(hash, color);
        if (!tile) return false;
        const size = tile.canvas.width;
        ctx.save();
        ctx.shadowColor = shadowScale > 0 ? 'rgba(46,22,8,0.62)' : 'transparent';
        ctx.shadowBlur = radius * 0.24 * shadowScale;
        ctx.shadowOffsetX = radius * 0.12 * shadowScale;
        ctx.shadowOffsetY = radius * 0.21 * shadowScale;
        transformPebble(ctx, x, y, radius, hash, size);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(tile.canvas, -size / 2, -size / 2);
        ctx.restore();
        if (color === 10000) drawNeutralGrooves(ctx, x, y, radius, 'pebble');
        return true;
    }

    // 草木绿按各类材质原有的中间调校准，保留刻槽、高光和投影。
    const neutralTiles = new Map();
    global.addEventListener?.('qiStoneAppearanceChanged', () => neutralTiles.clear());

    function drawSatinStone(ctx, x, y, radius, color, shape = currentStoneShape, shadowScale = 1,
        trianglePointsDown = false, triangleScale = normalTriangleScale, positionKey) {
        if (color !== 10000 || !ctx.getTransform) {
            return drawStoneMaterial(ctx, x, y, radius, color, shape, shadowScale, trianglePointsDown, triangleScale, positionKey);
        }
        const outline = resolveStoneShape(shape, color);
        const transform = ctx.getTransform();
        const scale = Math.hypot(transform.a, transform.b);
        if (!scale || !(radius > 0)) return;
        const hash = outline === 'pebble' ? pebbleHash(x, y, radius, positionKey) : 0;
        const key = [outline, radius * scale, shadowScale, trianglePointsDown, triangleScale, hash % 10, (hash >>> 8) % 31].join(':');
        let tile = neutralTiles.get(key);
        if (!tile) {
            tile = global.document.createElement('canvas');
            const half = Math.ceil(radius * scale * 1.9);
            tile.width = tile.height = half * 2;
            const g = tile.getContext('2d', { willReadFrequently: true });
            // 保持传入的格点坐标，石子的随机外形与旋转角度仍由原位置决定。
            g.setTransform(scale, 0, 0, scale, half - x * scale, half - y * scale);
            drawStoneMaterial(g, x, y, radius, color, shape, shadowScale, trianglePointsDown, triangleScale, positionKey);
            const middle = outline === 'triangle' ? 134 : outline === 'pebble' ? 127 : 143;
            const pixels = g.getImageData(0, 0, g.canvas.width, g.canvas.height);
            const a = pixels.data;
            for (let i = 0; i < a.length; i += 4) {
                if (!a[i + 3] || a[i + 1] < 60) continue;
                const d = a[i + 1] - middle;
                a[i] = 123 + d * (d > 0 ? 1.35 : 1.04);
                a[i + 1] = 157 + d * 1.04;
                a[i + 2] = 76 + d * (d > 0 ? 1.42 : 0.73);
            }
            g.putImageData(pixels, 0, 0);
            if (neutralTiles.size >= 128) neutralTiles.delete(neutralTiles.keys().next().value);
            neutralTiles.set(key, tile);
        }
        const size = tile.width / scale;
        ctx.drawImage(tile, x - size / 2, y - size / 2, size, size);
    }

    function drawStoneMaterial(ctx, x, y, radius, color, shape = currentStoneShape, shadowScale = 1,
        trianglePointsDown = false, triangleScale = normalTriangleScale, positionKey) {
        const palette = stonePalettes[color];
        if (!palette) return;
        const outline = resolveStoneShape(shape, color);
        if (outline === 'pebble' && drawPebble(ctx, x, y, radius, color, shadowScale, positionKey)) return;
        if (outline === 'triangle') {
            drawSatinTriangle(ctx, x, y, radius * triangleScale, color, shadowScale, trianglePointsDown);
            return;
        }
        const column = color === 10000 ? 4 : color - 1;
        const row = { round: 0, square: 1, 'four-lobed': 2 }[outline];
        const size = radius / satinStoneRadiusRatio;
        if (row !== undefined && drawSatinSprite(ctx, column, row, x, y, size, shadowScale)) return;
        if (outline === 'ring' && color === 2 && drawSatinSprite(ctx, 0, 3, x, y, size, shadowScale)) return;

        ctx.beginPath();
        traceStoneOutline(ctx, x, y, radius, shape, color);
        paintSatinPath(ctx, x, y, radius, palette, shadowScale, outline === 'ring' ? 0.54 : 0.38);
        if (color === 10000 && outline !== 'ring') drawNeutralGrooves(ctx, x, y, radius, outline);
    }

    // 公共子沿用调色前的材质及双斜槽，避免受中立子的草木绿影响。
    function paintSharedStone(g, x, y, radius) {
        drawStoneMaterial(g, x, y, radius, 10000, undefined, 1, false, undefined, 0);
        const pixels = g.getImageData(0, 0, g.canvas.width, g.canvas.height);
        const a = pixels.data;
        for (let i = 0; i < a.length; i += 4) {
            // 保留透明背景和棕色投影。
            if (!a[i + 3] || a[i + 1] < 60) continue;
            const light = a[i + 1];
            a[i] = light * 1.5 + 24;
            a[i + 1] = light * 1.25 - 32;
            a[i + 2] = light * 1.35 - 140;
        }
        g.putImageData(pixels, 0, 0);
    }

    // 同一种棋子只生成一次贴图。缓存与主画布共用物理像素坐标，
    // 落点对齐到整像素，避免将向上取整的贴图再缩放到小数尺寸。
    function createCachedPieceDrawer(ctx, logicalSize, paint = drawSatinStone) {
        const cache = new Map();
        let lastRadius, lastScale;
        global.addEventListener('qiStoneAppearanceChanged', () => cache.clear());
        return function drawPiece(x, y, radius, key) {
            const scale = ctx.canvas.width / logicalSize;
            if (radius !== lastRadius || scale !== lastScale) {
                cache.clear();
                lastRadius = radius;
                lastScale = scale;
            }
            let tile = cache.get(key);
            if (!tile) {
                const half = Math.ceil(radius * 1.9 * scale); // 包含投影
                tile = document.createElement('canvas');
                tile.width = tile.height = half * 2;
                const g = tile.getContext('2d');
                g.setTransform(scale, 0, 0, scale, half, half);
                paint(g, 0, 0, radius, key);
                cache.set(key, tile);
            }
            ctx.save();
            ctx.resetTransform();
            ctx.drawImage(tile, Math.round(x * scale) - tile.width / 2, Math.round(y * scale) - tile.height / 2);
            ctx.restore();
        };
    }

    function setStoneShape(shape) {
        if (shape === currentStoneShape) return;
        currentStoneShape = shape;
        if (shape === 'pebble') getPebbleAtlas();
        global.dispatchEvent(new Event('qiStoneAppearanceChanged'));
    }

    // 只补缺少整条横轴或纵轴的格点。拐角有两个方向，星位已有较大的圆点。
    function getGridHintPoints(size, visibleNeighbors) {
        const stars = getStarPoints(size);
        const hints = [];
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                const neighbors = visibleNeighbors(r, c);
                if (neighbors.some(([nr]) => nr === r) && neighbors.some(([, nc]) => nc === c)) continue;
                if (!stars.some(([sr, sc]) => sr === r && sc === c)) hints.push([r, c]);
            }
        }
        return hints;
    }

    function getStarPoints(boardSize) {
        const stars = [];
        let cornerOffset = boardSize <= 11 ? 2 : 3;
        const corners = [
            [cornerOffset, cornerOffset],
            [cornerOffset, boardSize - 1 - cornerOffset],
            [boardSize - 1 - cornerOffset, cornerOffset],
            [boardSize - 1 - cornerOffset, boardSize - 1 - cornerOffset]
        ];
        stars.push(...corners);
        if (boardSize >= 9 && boardSize % 2 === 1) {
            const center = Math.floor(boardSize / 2);
            stars.push([center, center]);
        }
        if (boardSize >= 15 && boardSize % 2 === 1) {
            const center = Math.floor(boardSize / 2);
            const sideOffset = 3;
            stars.push([sideOffset, center]);
            stars.push([boardSize - 1 - sideOffset, center]);
            stars.push([center, sideOffset]);
            stars.push([center, boardSize - 1 - sideOffset]);
        }
        return stars;
    }

    function initBoardArray(size) {
        return Array(size).fill().map(() => Array(size).fill(0));
    }

    /**
     * @param {number} boardSize
     * @param {number} [canvasSize=600]
     * @returns {{ padding: number, cellSize: number, canvasSize: number }}
     */
    function computePaddingAndCell(boardSize, canvasSize) {
        const cs = canvasSize != null ? canvasSize : DEFAULT_CANVAS_SIZE;
        const padding = 475 / boardSize;
        const cellSize = (cs - 2 * padding) / (boardSize - 1);
        return { padding, cellSize, canvasSize: cs };
    }

    function getClosestIntersection(x, y, boardSize, padding, cellSize) {
        const col = Math.round((x - padding) / cellSize);
        // 画布顶部 = 大行号(row=boardSize-1),底部 = row 0(小号在下)
        const row = boardSize - 1 - Math.round((y - padding) / cellSize);
        if (row < 0 || row >= boardSize || col < 0 || col >= boardSize) return { row: -1, col: -1 };
        return { row, col };
    }

    /** 落在格内的棋盘（权重围棋等）：命中最近的格子（按格心距离） */
    function getClosestCell(x, y, boardSize, padding, cellSize) {
        let bestRow = -1;
        let bestCol = -1;
        let bestDist = Infinity;
        for (let r = 0; r < boardSize; r++) {
            const cy = padding + (boardSize - 1 - r) * cellSize + cellSize / 2;
            for (let c = 0; c < boardSize; c++) {
                const cx = padding + c * cellSize + cellSize / 2;
                const d = Math.hypot(x - cx, y - cy);
                if (d < bestDist) { bestDist = d; bestRow = r; bestCol = c; }
            }
        }
        return { row: bestRow, col: bestCol };
    }

    function canvasCoordsFromClient(clientX, clientY, canvas, logicalSize) {
        const ls = logicalSize != null ? logicalSize : DEFAULT_CANVAS_SIZE;
        const rect = canvas.getBoundingClientRect();
        const scale = ls / rect.width;
        return {
            x: (clientX - rect.left) * scale,
            y: (clientY - rect.top) * scale
        };
    }

    /**
     * 与围棋页「形势判断」面板文案一致（需已算好 live/territory）。
     * @returns {{ cachedLiveBoard: *, cachedTerritory: *, lead: number }}
     */
    function computeWeiqiEstimateCaches(board, removeDeadAndDying, assignTerritoryWithRange, computeScore, komi) {
        const cachedLiveBoard = removeDeadAndDying(board);
        const cachedTerritory = assignTerritoryWithRange(cachedLiveBoard);
        const { blackTotal, whiteTotal } = computeScore(cachedLiveBoard, cachedTerritory);
        const lead = blackTotal - whiteTotal - 2 * komi;
        return { cachedLiveBoard, cachedTerritory, lead, blackTotal, whiteTotal };
    }

    function fillWeiqiEstimatePanel(scoreTitle, scoreBoard, leadInfo, blackTotal, whiteTotal, lead) {
        scoreTitle.innerText = '形势判断';
        scoreBoard.innerText = `黑: ${Number(blackTotal.toFixed(2))}　白: ${Number(whiteTotal.toFixed(2))}`;
        leadInfo.innerText = `黑${lead >= 0 ? '+' : ''}${lead.toFixed(1)}点`;
    }

    function clearWeiqiEstimatePanel(scoreTitle, scoreBoard, leadInfo) {
        scoreTitle.innerText = '　';
        scoreBoard.innerText = '　';
        leadInfo.innerText = '　';
    }

    /* ===== 棋盘标记分层（点层 / 子层）公共逻辑 =====
     * 点层：空点/附加物（洞 -1、桥 -2、雷 -3、中立子 10000…）上的标记，绑在「点」上，
     *       空点被落子后保留但被盖住，点重新为空时重新显现。
     * 子层：棋子上的标记，绑在「棋子」上，棋子移动时跟随、被提时消失。
     * 颜色：白子(2)上用深色字，黑/红/蓝/中立子/洞/桥/雷上用白色字（棋子与附加物只画字、不加圆底）。
     */
    const BOARD_MARK_BADGE_FILL = '#fdcc90';   /* 与 room.css 的 --qi-room-board 一致 */
    const BOARD_MARK_DARK_TEXT = '#3a281c';
    const BOARD_MARK_LIGHT_TEXT = '#ffffff';

    /** 盘面格值 → 标记层：正数 1..4（黑/白/红/蓝）是棋子；其余（含 0 与附加物）是点层 */
    // 序号属于最后一次落在这个点的手，提子后仍保留。只读取当前视图之前的记录。
    function moveNumbersForView(ps, useLiveMarkers = false) {
        const n = ps.BOARD_SIZE;
        const nums = initBoardArray(n);
        function put(m, step) {
            if (m && !m.capture && Number.isInteger(m.row) && Number.isInteger(m.col)
                && m.row >= 0 && m.row < n && m.col >= 0 && m.col < n) nums[m.row][m.col] = step;
        }
        const browsing = ps.liveViewStep < (ps.liveReplayBoards?.length || 0) - 1;
        if (ps.tryPlayMode || ps.replayMode || browsing || useLiveMarkers) {
            const marks = ps.tryPlayMode ? ps.tryPlayMarkers : ps.replayMode ? ps.replayMarkers : ps.liveReplayMarkers;
            const step = ps.tryPlayMode ? ps.tryPlayStep : ps.replayMode ? ps.replayStep : ps.liveViewStep;
            for (let i = 1; i <= step; i++) {
                for (const m of marks?.[i] || []) put(m, i);
            }
        } else {
            (ps.moveLog || []).forEach((move, index) => {
                if (Array.isArray(move)) {
                    for (const m of move) put(m, index + 1);
                } else if (move?.type === 'move' && move.stones) {
                    for (const [row, col] of move.stones) put({ row, col }, index + 1);
                } else put(move, index + 1);
            });
        }
        return nums;
    }

    function isStoneCellValue(v) {
        return v === 1 || v === 2 || v === 3 || v === 4;
    }
    function boardMarkCellKind(v) {
        if (v === 0 || v == null) return 'empty';
        return isStoneCellValue(v) ? 'stone' : 'attachment';
    }

    /** 实战最新盘面的棋子标记可以随服务器消息更新。 */
    function boardMarksLiveLatest(ps) {
        if (!ps) return true;
        if (ps.replayMode || ps.tryPlayMode || ps.editModeEnabled || ps.showEstimateActive) return false;
        const history = ps.liveReplayBoards?.length ? ps.liveReplayBoards : ps.liveSnapshots;
        if (Array.isArray(history) && history.length && ps.liveViewStep < history.length - 1) return false;
        return true;
    }

    const stoneMarksBySnapshot = new WeakMap();

    function stoneMarksForSnapshot(liveMarks, snapshot, create = false) {
        if (!liveMarks || !snapshot) return liveMarks;
        let bySnapshot = stoneMarksBySnapshot.get(liveMarks);
        if (create && !bySnapshot) stoneMarksBySnapshot.set(liveMarks, bySnapshot = new WeakMap());
        let marks = bySnapshot?.get(snapshot);
        if (!marks && create) bySnapshot.set(snapshot, marks = Object.create(null));
        return marks;
    }

    function moveMarkedStones(prev, next, marks, move, n, transform) {
        const expectedMoves = prev?.length === n && move && transform?.(prev, move, n);
        const swaps = move?.type === 'swap' && [move, {
            fromRow: move.row, fromCol: move.col, row: move.fromRow, col: move.fromCol
        }];
        const moves = expectedMoves || swaps || move;
        syncStoneMarks(prev, next, marks, n, moves ? [moves] : null, !expectedMoves && !swaps && !!global.QiBoardMarks?._stoneFollow);
    }

    function carryTryPlayStoneMarks(ps, nextSnapshot, move) {
        const current = stoneMarksForView(ps);
        if (!current || !Object.keys(current).length) return;
        const marks = stoneMarksForSnapshot(ps.userStoneMarks, nextSnapshot, true);
        Object.assign(marks, current);
        moveMarkedStones(ps.board, nextSnapshot, marks, move, ps.BOARD_SIZE, global.QiBoardMarks?._stoneMoves);
    }

    function boardMarkSnapshot(ps) {
        if (ps.tryPlayMode) {
            const step = ps.tryPlayStep;
            return ps.tryPlayBoards?.[step] ?? ps.tryPlaySnapshots?.[step] ?? ps.trySnapshots?.[step];
        }
        if (ps.replayMode) return ps.replayBoards?.[ps.replayStep] ?? ps.replaySnapshots?.[ps.replayStep];
        return ps.liveReplayBoards?.[ps.liveViewStep] ?? ps.liveSnapshots?.[ps.liveViewStep];
    }

    function stoneMarksForView(ps, create = false, liveMarks = ps.userStoneMarks) {
        if (ps.editModeEnabled || ps.showEstimateActive) return null;
        if (boardMarksLiveLatest(ps)) return liveMarks;
        const snapshot = boardMarkSnapshot(ps);
        return snapshot ? stoneMarksForSnapshot(liveMarks, snapshot, create) : null;
    }


    /**
     * 空点标记的「留白」：把格线从标记旁挪开（老版是画一块与棋盘同色的实心圆底）。
     * 木纹上线后实心圆会截断纹路，改为按盘面自身的背景就地处理：
     *   1) 画布透明（木纹/底色铺在 canvas 的 CSS 背景上）→ destination-out 擦出圆洞，背景（连木纹）原样透出；
     *   2) 盘底画在画布里的木纹（异形棋盘用 getWoodFill 自绘）→ 用同一张木纹图案就地重铺，纹路无缝；
     *   3) 画布里有平色/渐变底色 → 取邻近背景像素近似填圆（比固定色贴合）；
     *   4) 探测失败 → 退回原来的实心圆底。
     * 画布的处理方式只探测一次并缓存在 canvasEl.__qiMarkGapKind。
     * 留白半径 = 0.3×格距（就是标记与格线的间距，想调间距就改这个系数）。
     */
    function applyEmptyPointMarkGap(ctx, x, y, cellSize) {
        const r = cellSize * 0.3;
        const canvasEl = ctx.canvas;
        const sampleAt = (dx, dy) => {   // 逻辑坐标 → 设备像素（当前变换含 dpr 与缩放）
            const m = ctx.getTransform();
            const sx = Math.round(m.a * (x + dx) + m.c * (y + dy) + m.e);
            const sy = Math.round(m.b * (x + dx) + m.d * (y + dy) + m.f);
            const d = ctx.getImageData(sx, sy, 1, 1).data;
            return [d[0], d[1], d[2], d[3]];
        };
        let kind = canvasEl && canvasEl.__qiMarkGapKind;
        if (!kind) {
            try {
                // 圆内对角取样（避开穿过圆心的十字格线）；两个点都透明才算「画布透明」，
                // 避免异形棋盘边缘的标记把木框判成透明而擦出洞。
                const s1 = sampleAt(r * 0.72, -r * 0.72);
                const s2 = sampleAt(-r * 0.72, r * 0.72);
                const t1 = s1[3] === 0, t2 = s2[3] === 0;
                if (t1 && t2) kind = 'erase';                               // 画布透明：背景在 CSS 层
                else if (!t1 && !t2) kind = (canvasEl && canvasEl.__qiWoodFill) ? 'wood' : 'sample';   // 画布里有底
                else kind = 'badge';                                        // 一透一不透（形状边缘）：稳妥起见用老实心圆底
            } catch (_) {
                kind = 'badge';
            }
            // 只有判定明确时才缓存；'badge' 的边界点逐次重判，不污染整块画布
            if (canvasEl && kind !== 'badge') canvasEl.__qiMarkGapKind = kind;
        }
        ctx.save();
        ctx.globalAlpha = 1;
        if (kind === 'erase') {
            ctx.globalCompositeOperation = 'destination-out';
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 2 * Math.PI);
            ctx.fillStyle = '#000';
            ctx.fill();
        } else if (kind === 'wood') {
            const pat = typeof getWoodFill === 'function' ? getWoodFill(ctx, canvasEl, DEFAULT_CANVAS_SIZE) : null;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 2 * Math.PI);
            ctx.clip();
            ctx.fillStyle = pat || BOARD_MARK_BADGE_FILL;
            ctx.fillRect(x - r, y - r, r * 2, r * 2);
        } else if (kind === 'sample') {
            let col = BOARD_MARK_BADGE_FILL;
            try {
                // 两个对角取样取较亮的一个：底色一般比格线亮，避免把圆填成格线色
                const lumOf = (s) => 0.299 * s[0] + 0.587 * s[1] + 0.114 * s[2];
                const s1 = sampleAt(r * 0.72, -r * 0.72);
                const s2 = sampleAt(-r * 0.72, r * 0.72);
                const s = lumOf(s1) >= lumOf(s2) ? s1 : s2;
                col = 'rgb(' + s[0] + ',' + s[1] + ',' + s[2] + ')';
            } catch (_) { /* 保持兜底色 */ }
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 2 * Math.PI);
            ctx.fillStyle = col;
            ctx.fill();
        } else {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 2 * Math.PI);
            ctx.fillStyle = BOARD_MARK_BADGE_FILL;
            ctx.fill();
        }
        ctx.restore();
    }

    /**
     * 标记切换（纯逻辑）：
     *   pointMap/stoneMap 两张表；layer='point'|'stone'；clear=清除当前层；
     *   minesweeper 模式的 🚩 循环只在点层保持原样。
     * @returns {boolean} 是否有变化（调用方决定是否重绘）
     */
    // 拖动采样沿用各棋种右键入口及其坐标映射。一次笔画内，同一层的同一个点只处理一次。
    function sampleBoardDragPath(canvas, stroke, event, spacing, visit) {
        const rect = canvas.getBoundingClientRect();
        for (const { clientX, clientY } of [...(event.getCoalescedEvents?.() || []), event]) {
            const dx = clientX - stroke.x, dy = clientY - stroke.y;
            const count = Math.ceil(Math.hypot(dx, dy) / spacing);
            for (let i = 1; i <= count; i++) {
                const x = stroke.x + dx * i / count;
                const y = stroke.y + dy * i / count;
                if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) visit(x, y);
            }
            stroke.x = clientX;
            stroke.y = clientY;
        }
    }

    const boardMarkDrags = new WeakMap();
    let boardMarkStroke = null;

    function redrawBoardMark(draw) {
        if (boardMarkStroke) boardMarkStroke.redraw.add(draw);
        else draw();
    }

    function bindBoardMarkDrag(canvas) {
        if (!canvas || boardMarkDrags.has(canvas)) return;
        const win = canvas.ownerDocument.defaultView;
        const control = { dragging: false };
        boardMarkDrags.set(canvas, control);
        let stroke = null, recent = null;
        let sampledEvent = null;

        function sample(x, y, event, dragging) {
            if (dragging) stroke.sample = { x, y };
            sampledEvent = new win.MouseEvent('contextmenu', {
                bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y,
                ctrlKey: dragging || event.ctrlKey, metaKey: event.metaKey,
                shiftKey: event.shiftKey, altKey: event.altKey
            });
            try { canvas.dispatchEvent(sampledEvent); } finally { sampledEvent = null; }
        }

        function extend(event) {
            if (!control.dragging && Math.hypot(event.clientX - stroke.x, event.clientY - stroke.y) < 4) return;
            const first = !control.dragging;
            if (first) {
                control.dragging = true;
                canvas.dispatchEvent(new win.Event('qiBoardMarkDragStart'));
            }
            boardMarkStroke = stroke;
            try {
                if (first) sample(stroke.x, stroke.y, event, true);
                sampleBoardDragPath(canvas, stroke, event, 4, (x, y) => sample(x, y, event, true));
            } finally {
                boardMarkStroke = null;
                for (const draw of stroke.redraw) draw();
                stroke.redraw.clear();
            }
        }

        function stop() {
            if (!stroke) return;
            const { id } = stroke;
            stroke = null;
            control.dragging = false;
            if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
        }

        canvas.addEventListener('pointerdown', event => {
            if (!event.isPrimary || event.pointerType === 'touch') return;
            recent = null;
            if (event.button !== 2 || event.defaultPrevented || document.getElementById('editModeCheckbox')?.checked) return;
            stop();
            stroke = { id: event.pointerId, x: event.clientX, y: event.clientY, visited: new Map(), redraw: new Set(), nativeMenu: false };
            if (event.isTrusted) canvas.setPointerCapture?.(event.pointerId);
        });
        canvas.addEventListener('pointermove', event => {
            if (event.pointerId !== stroke?.id || !stroke) return;
            if (event.buttons & 2) extend(event);
            else stop();
        });
        canvas.addEventListener('pointerup', event => {
            if (event.pointerId !== stroke?.id || !stroke || event.button !== 2) return;
            extend(event);
            // 某些平台在松手前就发 contextmenu；若已拦截，补发一次单点命中。
            if (!control.dragging && stroke.nativeMenu) sample(event.clientX, event.clientY, event, false);
            if (control.dragging || stroke.nativeMenu) recent = { until: Date.now() + 700 };
            stop();
        });
        for (const type of ['pointercancel', 'lostpointercapture']) {
            canvas.addEventListener(type, event => {
                if (event.pointerId === stroke?.id) stop();
            });
        }
        win.addEventListener('blur', stop);
        canvas.addEventListener('contextmenu', event => {
            if (event === sampledEvent || event.pointerType === 'touch') return;
            if (!stroke && !(recent && Date.now() < recent.until)) return;
            if (stroke) stroke.nativeMenu = true;
            event.preventDefault();
            event.stopImmediatePropagation();
        }, true);
    }
    function toggleUserBoardMark(pointMap, stoneMap, key, layer, ch, clear, minesweeper, pointSpacing = 0) {
        const map = layer === 'stone' ? stoneMap : pointMap;
        if (!map) return false;
        const existing = map[key];
        if (boardMarkStroke) {
            let visited = boardMarkStroke.visited.get(map);
            if (!visited) boardMarkStroke.visited.set(map, visited = new Set());
            if (visited.has(key)) return false;
            visited.add(key);
            if (layer === 'point' && pointSpacing > 0 && !clear) {
                const last = boardMarkStroke.lastPoint;
                const point = boardMarkStroke.sample;
                if (last && Math.hypot(point.x - last.x, point.y - last.y) < pointSpacing) return false;
                boardMarkStroke.lastPoint = point;
            }
            if (!clear) {
                if (existing === ch) return false;
                map[key] = ch;
                return true;
            }
        }
        if (clear) {
            if (existing === undefined) return false;
            delete map[key];
            return true;
        }
        if (minesweeper && layer === 'point' && ch === '🚩') {
            if (existing === undefined) map[key] = '🚩';
            else if (existing === '🚩') map[key] = '×';
            else if (existing === '×') delete map[key];
            else map[key] = '🚩';
            return true;
        }
        if (existing === undefined || existing !== ch) map[key] = ch;
        else delete map[key];
        return true;
    }

    /**
     * 子层标记跟随/剪枝（纯函数，原地修改 stoneMarks）。
     *   1) 精确走子：moveCoords 末项里带 fromRow/fromCol 的记录（含 swap 的两条）先把标记搬过去；
     *   2) 存活剪枝：标记所在格在 next 上不是棋子 → 删除（被提/被编辑掉/出盘）；
     *   3) 就近配对（仅 allowPairing 的棋种）：把「消失的同色子」上的标记按距离最小一对一挪到
     *      「新出现的同色子」上，配不上的删除（磁力/旋转/漂移这类服务端不记录移动明细的棋种）。
     * prev/next 尺寸不同/缺失时退化为只删不配。
     */
    function syncStoneMarks(prevBoard, nextBoard, stoneMarks, boardSize, moveCoords, allowPairing, isStone = isStoneCellValue) {
        if (!stoneMarks) return;
        const keys = Object.keys(stoneMarks);
        if (!keys.length) return;
        if (!nextBoard) {
            for (const k of keys) delete stoneMarks[k];
            return;
        }
        const n = boardSize || nextBoard.length;
        const valAt = (b, r, c) => (b && b[r] != null ? b[r][c] : undefined);
        const nextIsStone = (r, c) => isStone(valAt(nextBoard, r, c));

        // 1) 精确走子（整批先摘后放，防 swap 时互相覆盖）
        const last = Array.isArray(moveCoords) && moveCoords.length ? moveCoords[moveCoords.length - 1] : null;
        if (last) {
            const recs = Array.isArray(last) ? last : [last];
            const pending = [];
            const affected = new Set();
            for (const m of recs) {
                if (!m || !Number.isFinite(m.fromRow) || !Number.isFinite(m.fromCol)
                    || !Number.isFinite(m.row) || !Number.isFinite(m.col)) continue;
                const fk = m.fromRow + ',' + m.fromCol;
                const tk = m.row + ',' + m.col;
                affected.add(fk);
                affected.add(tk);
                if (stoneMarks[fk] !== undefined) pending.push([tk, stoneMarks[fk]]);
            }
            for (const key of affected) delete stoneMarks[key];
            for (const [tk, ch] of pending) stoneMarks[tk] = ch;
        }

        // 2) 新增子列表（只在允许配对且两盘同尺寸时算）
        const sameDims = prevBoard && prevBoard.length === nextBoard.length;
        const appeared = [];
        if (allowPairing && sameDims) {
            for (let r = 0; r < n; r++) {
                for (let c = 0; c < (nextBoard[r]?.length || 0); c++) {
                    if (nextIsStone(r, c) && !isStone(valAt(prevBoard, r, c)))
                        appeared.push({ r, c });
                }
            }
        }

        // 3) 剪枝 / 配对
        let candidates = null;
        for (const k of Object.keys(stoneMarks)) {
            const parts = k.split(',');
            const r = Number(parts[0]);
            const c = Number(parts[1]);
            if (!Number.isFinite(r) || !Number.isFinite(c)) { delete stoneMarks[k]; continue; }
            if (nextIsStone(r, c)) continue;   // 原地存活（变色也保留，字色绘制时现算）
            const pv = valAt(prevBoard, r, c);
            if (allowPairing && sameDims && isStone(pv)) {
                (candidates || (candidates = [])).push({ k, pv, r, c, ch: stoneMarks[k] });
            } else {
                delete stoneMarks[k];
            }
        }
        if (candidates && candidates.length) {
            const pairs = [];
            for (const cand of candidates) {
                for (const a of appeared) {
                    if (a.r === cand.r && a.c === cand.c) continue;
                    pairs.push({ cand, a, d: Math.abs(a.r - cand.r) + Math.abs(a.c - cand.c) });
                }
            }
            pairs.sort((x, y) => x.d - y.d);
            const usedCand = new Set();
            const usedApp = new Set();
            for (const p of pairs) {
                if (usedCand.has(p.cand) || usedApp.has(p.a)) continue;
                if (p.cand.pv !== valAt(nextBoard, p.a.r, p.a.c)) continue;   // 同色才算同一颗子
                usedCand.add(p.cand);
                usedApp.add(p.a);
                delete stoneMarks[p.cand.k];
                stoneMarks[p.a.r + ',' + p.a.c] = p.cand.ch;
            }
            for (const cand of candidates) {
                if (!usedCand.has(cand)) delete stoneMarks[cand.k];
            }
        }
    }

    /** Shared convex frame path: arc radius and tangent distance differ at non-right angles. */
    function traceRoundedPolygon(ctx, vertices, radius) {
        const n = vertices && vertices.length;
        ctx.beginPath();
        if (!n || n < 3) return;
        const corners = [];
        for (let i = 0; i < n; i++) {
            const p = vertices[i], a = vertices[(i + n - 1) % n], b = vertices[(i + 1) % n];
            const la = Math.hypot(a.x - p.x, a.y - p.y), lb = Math.hypot(b.x - p.x, b.y - p.y);
            if (!la || !lb) { corners.push({ start: p, end: p, radius: 0 }); continue; }
            const cosine = Math.max(-1, Math.min(1, ((a.x - p.x) * (b.x - p.x) + (a.y - p.y) * (b.y - p.y)) / (la * lb)));
            const tanHalf = Math.tan(Math.acos(cosine) * 0.5);
            // Rhombus tips have a smaller radius than the obtuse top/bottom corners.
            const wanted = Math.max(0, Number(radius) || 0) * (n === 4 && cosine > 1e-6 ? 0.5 : 1);
            const distance = tanHalf > 1e-9 ? Math.min(wanted / tanHalf, la * 0.5, lb * 0.5) : 0;
            corners.push({ start: { x: p.x + (a.x - p.x) / la * distance, y: p.y + (a.y - p.y) / la * distance },
                end: { x: p.x + (b.x - p.x) / lb * distance, y: p.y + (b.y - p.y) / lb * distance },
                radius: distance * tanHalf });
        }
        ctx.moveTo(corners[n - 1].end.x, corners[n - 1].end.y);
        for (let i = 0; i < n; i++) {
            const corner = corners[i], p = vertices[i];
            ctx.lineTo(corner.start.x, corner.start.y);
            if (corner.radius > 0) ctx.arcTo(p.x, p.y, corner.end.x, corner.end.y, corner.radius);
            else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
    }

    const draw = {
        clear(ctx, canvasSize) {
            const s = canvasSize != null ? canvasSize : DEFAULT_CANVAS_SIZE;
            ctx.clearRect(0, 0, s, s);
        },

        grid(ctx, boardSize, padding, cellSize, canvasSize, strokeInvScale, traceGrid) {
            const cs = canvasSize != null ? canvasSize : DEFAULT_CANVAS_SIZE;
            ctx.strokeStyle = GRID_LINE_COLOR;
            let lw = 1.5;
            if (strokeInvScale != null && strokeInvScale > 0 && strokeInvScale < 1)
                lw = Math.max(0.5, 28 / boardSize * strokeInvScale);
            ctx.lineWidth = lw;
            if (traceGrid) {
                ctx.beginPath();
                traceGrid(ctx);
                ctx.stroke();
                return;
            }
            for (let i = 0; i < boardSize; i++) {
                ctx.beginPath();
                ctx.moveTo(padding + i * cellSize, padding);
                ctx.lineTo(padding + i * cellSize, cs - padding);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(padding, padding + i * cellSize);
                ctx.lineTo(cs - padding, padding + i * cellSize);
                ctx.stroke();
            }
        },

        gridPointHints(ctx, boardSize, padding, cellSize, points) {
            if (!points?.length) return;
            const radius = cellSize * 0.08;
            ctx.fillStyle = GRID_LINE_COLOR;
            ctx.beginPath();
            for (const [r, c] of points) {
                const x = padding + c * cellSize, y = padding + (boardSize - 1 - r) * cellSize;
                ctx.moveTo(x + radius, y);
                ctx.arc(x, y, radius, 0, 2 * Math.PI);
            }
            ctx.fill();
        },

        starPoints(ctx, boardSize, padding, cellSize, starPts) {
            const pts = starPts != null ? starPts : getStarPoints(boardSize);
            ctx.fillStyle = '#3a281c';
            for (let [r, c] of pts) {
                ctx.beginPath();
                ctx.arc(padding + c * cellSize, padding + (boardSize - 1 - r) * cellSize, cellSize * 0.12, 0, 2 * Math.PI);
                ctx.fill();
            }
        },

        coordLabels(ctx, boardSize, padding, cellSize, drawLabels) {
            ctx.font = `bold ${250 / boardSize}px Arial`;
            ctx.fillStyle = GRID_LINE_COLOR;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (drawLabels) {
                drawLabels(ctx);
                return;
            }
            for (let c = 0; c < boardSize; c++)
            {
                let letter = String.fromCharCode(65 + c);
                if (c >= 26)
                    letter = String.fromCharCode(64 + Math.floor(c / 26)) + String.fromCharCode(65 + c % 26);
                const x = padding + c * cellSize;
                const y = 0.6 * padding;
                ctx.fillText(letter, x, y);
            }
            for (let r = 0; r < boardSize; r++)
                {
                // 行号从上到下从大到小（GTP 惯例：顶部 = 路数）
                const number = (boardSize - r).toString();
                const x = padding / 2;
                const y = padding + r * cellSize;
                ctx.fillText(number, x, y);
            }
        },

        /** 显示序号或形势判断时：三角形最后落子标记（在棋子下方） */
        lastMoveMarkersLower(ctx, lastMoveMarkers, padding, cellSize, stoneRadius, boardSize) {
            for (let { row, col, color } of lastMoveMarkers) {
                const x = padding + col * cellSize;
                const y = padding + (boardSize - 1 - row) * cellSize;
                ctx.beginPath();
                ctx.moveTo(x + stoneRadius, y + stoneRadius);
                ctx.lineTo(x, y + stoneRadius);
                ctx.lineTo(x + stoneRadius, y);
                ctx.closePath();
                ctx.fillStyle = color === 2 ? '#222' : '#fff';
                ctx.fill();
            }
        },

        stone: drawSatinStone,

        // 复合子预览与棋盘共用材质和坐标方向，中心是落子锚点。
        compoundShape(host, offsets, player, owners) {
            let canvas = host.firstElementChild;
            if (!canvas) {
                canvas = document.createElement('canvas');
                canvas.width = canvas.height = 144;
                host.appendChild(canvas);
            }
            const ctx = canvas.getContext('2d');
            const center = canvas.width / 2;
            const extent = Math.max(1, ...offsets.flat().map(Math.abs));
            const step = canvas.width / (2 * extent + 1);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            offsets.forEach(([dr, dc], i) => {
                const color = owners?.[i] === 'opp' ? 3 - player : player;
                drawSatinStone(ctx, center + dc * step, center - dr * step, step * 0.44, color);
            });
        },

        stonesBlackWhite(ctx, board, boardSize, padding, cellSize, stoneRadius, showMoveNumbers, shadowInvScale, stoneShape = currentStoneShape) {
            const shadowScale = shadowInvScale > 0 ? shadowInvScale : 1;
            for (let r = 0; r < boardSize; r++) {
                for (let c = 0; c < boardSize; c++) {
                    const color = board[r][c];
                    if (color !== 1 && color !== 2) continue;
                    const x = padding + c * cellSize;
                    const y = padding + (boardSize - 1 - r) * cellSize;
                    drawSatinStone(ctx, x, y, stoneRadius, color, stoneShape, shadowScale);
                }
            }
        },

        /** 双人四色围棋的红子、蓝子，供棋盘和编辑工具共用。 */
        colourStone(ctx, x, y, radius, color, invScale = 1) {
            drawSatinStone(ctx, x, y, radius, color, undefined, invScale);
        },

        /** 直角三角形最后落子标记（棋子之上） */
        lastMoveMarkersUpper(ctx, lastMoveMarkers, padding, cellSize, markLen, boardSize, stoneShape = currentStoneShape) {
            for (const { row, col, color } of lastMoveMarkers) {
                const px = padding + col * cellSize;
                const py = padding + (boardSize - 1 - row) * cellSize;
                draw.lastMoveMarkerUpper(ctx, px, py, cellSize * 0.44, markLen, color, stoneShape);
            }
        },

        lastMoveMarkerUpper(ctx, px, py, radius, markLen, color, stoneShape = currentStoneShape, centerTriangle = false) {
            const { x, y, size } = stoneMarkerPlacement(px, py, radius, markLen, color, stoneShape, centerTriangle);
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + size, y);
            ctx.lineTo(x, y + size);
            ctx.closePath();
            ctx.fillStyle = color === 2 ? '#222' : '#fff';
            ctx.fill();
        },

        syncPendingMoveRing(ctx, board, point, color, padding, cellSize, boardSize) {
            if (!Number.isInteger(point?.row) || !Number.isInteger(point?.col)
                || board[point.row]?.[point.col] !== 0) return;
            const x = padding + point.col * cellSize;
            const y = padding + (boardSize - 1 - point.row) * cellSize;
            ctx.save();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = color === 1 ? '#111111' : '#f8f8f8';
            ctx.shadowBlur = 6;
            ctx.shadowColor = 'rgba(0,0,0,0.35)';
            ctx.beginPath();
            ctx.arc(x, y, cellSize * 0.4, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        },

        userBoardMarks(ctx, userBoardMarksMap, boardSize, padding, cellSize, isVisibleAt, opts) {
            const o = opts || null;
            const board = o && Array.isArray(o.board) ? o.board : null;
            const kindAt = (r, c) => {
                if (!board || !board[r]) return 'empty';
                if (typeof o.cellKind === 'function') return o.cellKind(r, c, board[r][c]) || 'empty';
                return boardMarkCellKind(board[r][c]);
            };
            for (const key of Object.keys(userBoardMarksMap || {})) {
                const [r, c] = key.split(',').map(Number);
                if (r < 0 || r >= boardSize || c < 0 || c >= boardSize) continue;
                const kind = board ? kindAt(r, c) : 'empty';
                if (kind === 'stone') continue;   // 点被棋子盖住：标记保留但不画
                if (isVisibleAt && !isVisibleAt(r, c)) continue;
                const ch = userBoardMarksMap[key];
                const x = padding + c * cellSize;
                const y = padding + (boardSize - 1 - r) * cellSize;
                draw.boardMarkGlyph(ctx, x, y, cellSize, ch,
                    kind === 'attachment' ? 'light' : 'point');
            }
            const stoneMap = o && o.stoneMarks ? o.stoneMarks : null;
            if (!stoneMap || !board || !o.live) return;
            for (const key of Object.keys(stoneMap)) {
                const [r, c] = key.split(',').map(Number);
                if (r < 0 || r >= boardSize || c < 0 || c >= boardSize) continue;
                if (kindAt(r, c) !== 'stone' || (o.isStoneVisibleAt && !o.isStoneVisibleAt(r, c))) continue;
                const ch = stoneMap[key];
                const v = board[r][c];
                const x = padding + c * cellSize;
                const y = padding + (boardSize - 1 - r) * cellSize;
                draw.boardMarkGlyph(ctx, x, y, cellSize, ch, v === 2 ? 'dark' : 'light');
            }
        },

        /**
         * 画单个标记符号。
         *   style='point' —— 空点：擦出/重铺一块留白（把格线从标记旁挪开），深色字；
         *                    原来用浅木色实心圆底，木纹上线后会截断纹路，改为按盘面自身背景处理（见 applyEmptyPointMarkGap）。
         *   style='light' —— 黑/红/蓝/中立子/洞/桥/雷等深底：白色字、无圆底；
         *   style='dark'  —— 白子（浅底）：深色字、无圆底。
         */
        boardMarkGlyph(ctx, x, y, cellSize, ch, style) {
            if (ch == null || ch === '') return;
            const fontPx = cellSize * (ch === '🚩' ? 0.5 : 0.55);
            ctx.font = `bold ${fontPx}px "Segoe UI", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (style !== 'light' && style !== 'dark') {
                applyEmptyPointMarkGap(ctx, x, y, cellSize);
                ctx.fillStyle = BOARD_MARK_DARK_TEXT;
                ctx.fillText(ch, x, y + 1);
                return;
            }
            const light = style === 'light';
            ctx.lineJoin = 'round';
            ctx.lineWidth = Math.max(1.5, cellSize * 0.07);
            ctx.fillStyle = light ? BOARD_MARK_LIGHT_TEXT : '#1a1a1a';
            ctx.fillText(ch, x, y + 1);
        },

        /** 空点标记的留白（共用）：自绘插件的点层标记也调它，不要再用实心圆底 */
        boardMarkGap(ctx, x, y, cellSize) {
            applyEmptyPointMarkGap(ctx, x, y, cellSize);
        },

        // 连续坐标棋盘：重落不一定严格同坐标，后来的棋子压到旧点也要遮住旧序号。
        freeMoveNumbers(ctx, markers, step, stones, project, radius, marks) {
            const points = new Map();
            // 只查覆盖半径内的相邻格，避免每次重绘逐对比较所有着法。
            const bins = new Map();
            let hand = 0;
            for (let i = 1; i <= step; i++) {
                const m = markers[i]?.[0];
                if (!m) continue;
                const pos = project(m.ix, m.iy);
                const bx = Math.floor(pos[0] / radius), by = Math.floor(pos[1] / radius);
                for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
                    const bin = bins.get((bx + dx) + ',' + (by + dy));
                    if (!bin) continue;
                    for (const key of bin) {
                        const old = points.get(key);
                        if ((old.pos[0] - pos[0]) ** 2 + (old.pos[1] - pos[1]) ** 2 < radius ** 2) {
                            points.delete(key);
                            bin.delete(key);
                        }
                    }
                }
                const binKey = bx + ',' + by;
                const key = m.ix + ',' + m.iy;
                if (!bins.has(binKey)) bins.set(binKey, new Set());
                bins.get(binKey).add(key);
                points.set(key, { pos, hand: ++hand });
            }
            const active = new Map(stones.map(s => [s.ix + ',' + s.iy, s]));
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            for (const [key, { pos: [x, y], hand }] of points) {
                const stone = active.get(key);
                if (!stone && marks[key]) continue;
                ctx.fillStyle = stone?.color === 1 ? '#fff' : '#000';
                ctx.fillText(String(hand), x, y);
            }
        },

        moveNumberAt(ctx, num, x, y, cellSize, color) {
            const text = String(num);
            ctx.font = 'bold ' + Math.max(9, Math.floor(cellSize * (text.length >= 3 ? 0.34 : 0.44))) + 'px Arial';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = color;
            ctx.fillText(text, x, y + 1);
        },

        moveNumbersOnStones(ctx, nums, board, boardSize, padding, cellSize, stoneMarks, pointMarks = global.QiBoardMarks?._active) {
            for (let r = 0; r < boardSize; r++) {
                for (let c = 0; c < boardSize; c++) {
                    const num = nums[r]?.[c];
                    if (!(num > 0)) continue;
                    const value = board[r][c];
                    const empty = value === 0;
                    if (!empty && !isStoneCellValue(value)) continue;
                    if ((empty ? pointMarks : stoneMarks)?.[r + ',' + c]) continue;
                    const x = padding + c * cellSize;
                    const y = padding + (boardSize - 1 - r) * cellSize;
                    if (empty) applyEmptyPointMarkGap(ctx, x, y, cellSize);
                    draw.moveNumberAt(ctx, num, x, y, cellSize, value === 1 ? '#fff' : '#000');
                }
            }
        },

        hoverPreviewStone(ctx, hoverRow, hoverCol, board, padding, cellSize, options) {
            const { tryPlayMode, tryPlayCurrentPlayer, gameOver, isMyTurn, mySlot } = options;
            const ps = options.pageState;
            const editCb = typeof document !== 'undefined' ? document.getElementById('editModeCheckbox') : null;
            const editSel = typeof document !== 'undefined' ? document.getElementById('editToolSelect') : null;
            const editMode = !!(options.editModeEnabled != null
                ? options.editModeEnabled
                : ((ps && ps.editModeEnabled) || (editCb && editCb.checked)));
            const canHover = editMode || tryPlayMode || (!gameOver && isMyTurn);
            if (!canHover || hoverRow < 0 || hoverCol < 0) return;
            if (!options.isHoverValid) return;
            if (!editMode && (options.canPlaceAt ? !options.canPlaceAt(hoverRow, hoverCol) : board[hoverRow][hoverCol] !== 0)) return;
            if (!editMode && options.hoverCapture) return;

            if (editMode) {
                if (ps?.editEdgeTool) return;
                const RT = global.QiWeiqiSquarePageRuntime;
                const tool = (options.editTool != null
                    ? options.editTool
                    : ((ps && ps.editTool) || (editSel && editSel.value))) || 'empty';
                const defaults = (RT && RT.DEFAULT_EDIT_CELL_BY_TOOL) || {
                    empty: 0, black: 1, white: 2, hole: -1, bridge: -2, mine: -3, neutral: 10000
                };
                const valueMap = Object.assign({}, defaults, options.editToolValues || null);
                const cellVal = (RT && typeof RT.resolveEditToolCellValue === 'function')
                    ? RT.resolveEditToolCellValue(tool, valueMap)
                    : (Object.prototype.hasOwnProperty.call(valueMap, tool) ? valueMap[tool] : 0);
                const boardSize = options.boardSize
                    || (ps && (ps.BOARD_SIZE || ps.boardSize))
                    || (board && board.length)
                    || 19;
                const holeStyle = options.holeDisplayStyle
                    || (ps && ps.holeDisplayStyle) || RT?.getHoleDisplayStyle?.() || 'block';
                // 空：无悬停预览
                if (cellVal === 0 || tool === 'empty') return;
                const x = padding + hoverCol * cellSize;
                const y = padding + (boardSize - 1 - hoverRow) * cellSize;
                ctx.save();
                ctx.globalAlpha = 0.45;
                if (cellVal >= 1 && cellVal <= 4) {
                    drawSatinStone(ctx, x, y, cellSize * 0.44, cellVal, ps?.stoneShape, 0);
                } else if (cellVal === -1 && RT) {
                    if (holeStyle === 'hole' && RT.drawPitHole)
                        RT.drawPitHole(hoverRow, hoverCol, ctx, padding, cellSize, boardSize, (r, c) => board[r]?.[c] === -1);
                    else if (holeStyle !== 'void' && RT.drawRedBlockHole)
                        RT.drawRedBlockHole(hoverRow, hoverCol, ctx, padding, cellSize, boardSize);
                } else if (tool === 'flyover') {
                    RT.drawFlyover(hoverRow, hoverCol, ctx, padding, cellSize, boardSize);
                } else if (tool === 'forbidden') {
                    RT.drawForbiddenPoint(hoverRow, hoverCol, ctx, padding, cellSize, boardSize);
                } else if (cellVal === -2 && RT && RT.drawBridge) {
                    RT.drawBridge(hoverRow, hoverCol, ctx, padding, cellSize, boardSize);
                } else if (cellVal === -3 && RT && typeof RT.drawMine === 'function') {
                    RT.drawMine(hoverRow, hoverCol, ctx, padding, cellSize, boardSize);
                } else if (cellVal === -3) {
                    const r = cellSize * 0.28;
                    ctx.beginPath();
                    ctx.arc(x, y, r, 0, 2 * Math.PI);
                    ctx.fillStyle = '#222';
                    ctx.fill();
                } else if ((cellVal === 10000 || tool === 'neutral' || tool === 'shared') && RT) {
                    if (options.drawSharedStone) options.drawSharedStone(x, y, cellSize * 0.44);
                    else if (typeof RT.drawNeutralStone === 'function')
                        RT.drawNeutralStone(hoverRow, hoverCol, ctx, padding, cellSize, boardSize);
                    else if (typeof RT.neutralDrawSmallMarker === 'function')
                        RT.neutralDrawSmallMarker(ctx, x, y, cellSize * 0.36);
                }
                ctx.restore();
                return;
            }

            ctx.save();
            ctx.globalAlpha *= 0.45;
            const bsHover = (board && board.length) || 19;
            const color = options.previewStoneColor ?? (tryPlayMode ? (tryPlayCurrentPlayer === 1 ? 1 : 2) : (mySlot === 'player1' ? 1 : 2));
            drawSatinStone(ctx, padding + hoverCol * cellSize, padding + (bsHover - 1 - hoverRow) * cellSize,
                cellSize * 0.44, color, ps?.stoneShape, 0);
            ctx.restore();
        },

        hoverCaptureRing(ctx, hoverRow, hoverCol, padding, cellSize, stoneRadius, options) {
            const { tryPlayMode, gameOver, isMyTurn, isHoverValid, hoverCapture } = options;
            const strokeInv = options && options.strokeInvScale != null && options.strokeInvScale > 0
                ? options.strokeInvScale
                : 1;
            const canHover = tryPlayMode || (!gameOver && isMyTurn);
            if (!canHover || !hoverCapture || !isHoverValid || hoverRow < 0 || hoverCol < 0) return;
            const x = padding + hoverCol * cellSize;
            const y = padding + ((options.boardSize || 19) - 1 - hoverRow) * cellSize;
            ctx.save();
            ctx.beginPath();
            ctx.arc(x, y, stoneRadius + 1, 0, 2 * Math.PI);
            ctx.strokeStyle = '#d62828';
            ctx.lineWidth = cellSize * 0.055 * strokeInv;
            ctx.stroke();
            ctx.restore();
        },

        estimateOverlay(ctx, board, boardSize, padding, cellSize, cachedLiveBoard, cachedTerritory) {
            if (!cachedLiveBoard || !cachedTerritory) return;
            const dotRadius = cellSize * 0.18;
            for (let r = 0; r < boardSize; r++) {
                for (let c = 0; c < boardSize; c++) {
                    if ((board[r][c] === 1 || board[r][c] === 2) && cachedLiveBoard[r][c] === 0) {
                        const x = padding + c * cellSize;
                        const y = padding + (boardSize - 1 - r) * cellSize;
                        ctx.fillStyle = board[r][c] === 1 ? '#fff' : '#222';
                        ctx.fillRect(x - dotRadius, y - dotRadius, dotRadius * 2, dotRadius * 2);
                    } else if (board[r][c] === 0 && cachedTerritory[r][c] === 1) {
                        const x = padding + c * cellSize;
                        const y = padding + (boardSize - 1 - r) * cellSize;
                        ctx.fillStyle = '#222';
                        ctx.fillRect(x - dotRadius, y - dotRadius, dotRadius * 2, dotRadius * 2);
                    } else if (board[r][c] === 0 && cachedTerritory[r][c] === 2) {
                        const x = padding + c * cellSize;
                        const y = padding + (boardSize - 1 - r) * cellSize;
                        ctx.fillStyle = '#f0f0f0';
                        ctx.fillRect(x - dotRadius, y - dotRadius, dotRadius * 2, dotRadius * 2);
                    }
                }
            }
        }
    };

    /**
     * @param {object} o
     * @param {Function} o.connectWebSocket — 页面上的重连入口（会赋给 ws）
     * @param {() => any} o.getReconnectTimer
     * @param {(t: any) => void} o.setReconnectTimer
     * @param {HTMLElement} o.colorStatus
     */
    function standardRoomSocketOnClose(o) {
        return function (event) {
            if (event.code === 1008 && event.reason && String(event.reason).includes('房间不存在')) {
                qiAlert('房间不存在，请返回大厅');
                window.location.href = '/qi';
                return;
            }
            // 返回大厅 / 关页主动 leave 后不再重连，避免幽灵占座
            if (typeof window !== 'undefined' && window.__qiRoomLeaving) return;
            if (o.colorStatus) o.colorStatus.innerText = '连接断开，重连中...';
            const id = setTimeout(o.connectWebSocket, 2000);
            if (o.setReconnectTimer) o.setReconnectTimer(id);
        };
    }

    /**
     * 与围棋页 connectWebSocket 等价：清 timer、qiOpenRoomWebSocket、标准 onClose。
     * @param {object} opts
     * @param {() => void} [opts.clearReconnectTimer] 若提供则先调用（典型：`if (reconnectTimer) clearTimeout(reconnectTimer)`）
     */
    function connectWeiqiRoomWebSocket(opts) {
        const {
            gameType, roomId, roomPassword,
            onMessage,
            colorStatus,
            connectWebSocket
        } = opts;
        if (opts.clearReconnectTimer) opts.clearReconnectTimer();
        return global.qiOpenRoomWebSocket({
            gameType,
            roomId,
            roomPassword,
            onMessage,
            onClose: standardRoomSocketOnClose({
                connectWebSocket,
                getReconnectTimer: opts.getReconnectTimer,
                setReconnectTimer: opts.setReconnectTimer,
                colorStatus
            })
        });
    }

    function deepCopyBoard(src) {
        return src.map(row => row.slice());
    }

    /**
     * 由隐藏的 #boardMarkSelect 生成符号网格（面板里的按钮；点选 = 改 select.value 并高亮）。
     * select 仍是唯一值源（各棋种直读 .value），网格只是它的可视化。
     */
    function refreshBoardMarkGrid(boardMarkSelect) {
        const grid = document.getElementById('boardMarkGrid');
        if (!grid || !boardMarkSelect) return;
        grid.textContent = '';
        const tabs = document.getElementById('boardMarkTabs');
        const groupOf = ch => /^[A-N]$/.test(ch) ? 'A–N' : /^[O-Z]$/.test(ch) ? 'O–Z' : /^\d$/.test(ch) ? '数字' : '符号';
        const tiles = [];
        const syncHighlight = () => {
            const v = boardMarkSelect.value;
            for (const btn of tiles) {
                const selected = btn.dataset.value === v;
                btn.classList.toggle('is-selected', selected);
                btn.setAttribute('aria-pressed', String(selected));
            }
        };
        for (const opt of Array.from(boardMarkSelect.options)) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'board-mark-tile' + (opt.value === '' ? ' board-mark-tile--clear' : '');
            btn.dataset.value = opt.value;
            btn.dataset.group = groupOf(opt.value);
            btn.textContent = opt.value === '' ? '清除' : opt.value;
            btn.title = opt.value === '' ? '清除该点当前层的标记' : `标记 ${opt.value}`;
            btn.addEventListener('click', () => {
                boardMarkSelect.value = opt.value;
                syncHighlight();
            });
            tiles.push(btn);
            grid.appendChild(btn);
        }
        if (tabs) {
            tabs.replaceChildren();
            const show = group => {
                for (const tab of tabs.children) tab.setAttribute('aria-pressed', String(tab.textContent === group));
                for (const tile of tiles) tile.hidden = !!tile.dataset.value && tile.dataset.group !== group;
                grid.scrollTop = 0;
            };
            for (const group of ['符号', 'A–N', 'O–Z', '数字']) {
                if (!tiles.some(tile => tile.dataset.value && tile.dataset.group === group)) continue;
                const tab = document.createElement('button');
                tab.type = 'button';
                tab.textContent = group;
                tab.addEventListener('click', () => show(group));
                tabs.appendChild(tab);
            }
            show(groupOf(boardMarkSelect.value));
        }
        syncHighlight();
    }

    /**
     * @param {HTMLSelectElement|null} boardMarkSelect
     * @param {string[]} charList
     * @param {string} [defaultSelectedChar='?']
     */
    function initBoardMarkSelectDom(boardMarkSelect, charList, defaultSelectedChar) {
        if (!boardMarkSelect) return;
        const def = defaultSelectedChar != null ? defaultSelectedChar : '?';
        boardMarkSelect.textContent = '';
        const frag = document.createDocumentFragment();
        const optEmpty = document.createElement('option');
        optEmpty.value = '';
        optEmpty.textContent = '清除';
        frag.appendChild(optEmpty);
        const chars = new Set(charList);
        if (document.getElementById('boardMarkTabs')) {
            for (const ch of '＋◎●1234567890') chars.add(ch);
        }
        for (const ch of chars) {
            const o = document.createElement('option');
            o.value = ch;
            o.textContent = ch;
            if (ch === def) o.selected = true;
            frag.appendChild(o);
        }
        boardMarkSelect.appendChild(frag);
        refreshBoardMarkGrid(boardMarkSelect);
    }

    function initBoardMarkFoldDom(panel, foldBtn, expandBtn) {
        if (!panel || !foldBtn || !expandBtn) return;
        function setCollapsed(collapsed) {
            panel.hidden = collapsed;
            expandBtn.hidden = !collapsed;
            // 收起时整个占位也收掉：窄屏右栏横排时不给空面板留一行
            const outer = document.getElementById('boardMarkOuter');
            if (outer && outer.contains(panel)) outer.hidden = collapsed;
            foldBtn.setAttribute('aria-expanded', String(!collapsed));
            expandBtn.setAttribute('aria-expanded', String(!collapsed));
        }
        foldBtn.onclick = () => setCollapsed(true);
        expandBtn.onclick = () => setCollapsed(false);
        setCollapsed(!document.getElementById('boardMarkTabs') || !!window.matchMedia?.('(max-width: 700px)').matches);
    }

    /**
     * @param {object} data 棋谱 JSON
     * @param {string} filenamePrefix 文件名前缀（如「围棋」「二气围棋」）
     */
    function downloadWeiqiJsonRecord(data, filenamePrefix) {
        const now = new Date();
        const pad = n => n.toString().padStart(2, '0');
        const dateStr = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        const filename = `${filenamePrefix}_${dateStr}.json`;   // 棋类_时间.json（不再带路数）
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    function fillScoreConfirmText(scoreConfirmTextEl, lead) {
        const absLead = Math.abs(lead).toFixed(1);
        const winnerText = lead > 0 ? `黑胜${absLead}点` : (lead < 0 ? `白胜${absLead}点` : '和棋');
        scoreConfirmTextEl.innerText = `${winnerText}，是否同意该结果？`;
    }

    /**
     * HiDPI：按 CSS 显示尺寸与 devicePixelRatio 设置 backing store，
     * 并把变换设为逻辑坐标（默认 600 × 600，可另外指定逻辑高度）。
     */
    function setupHiDpiCanvas(canvas, logicalSize, logicalHeight) {
        if (!canvas) return null;
        const logical = logicalSize > 0 ? logicalSize : DEFAULT_CANVAS_SIZE;
        const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
        const rect = canvas.getBoundingClientRect();
        const cssWidth = rect.width > 0 ? rect.width : logical;
        const height = logicalHeight > 0 ? logicalHeight : logical;
        const cssHeight = logicalHeight > 0 && rect.height > 0 ? rect.height : cssWidth * height / logical;
        const backingWidth = Math.max(1, Math.round(cssWidth * dpr));
        const backingHeight = Math.max(1, Math.round(cssHeight * dpr));
        if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
            canvas.width = backingWidth;
            canvas.height = backingHeight;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.setTransform(backingWidth / logical, 0, 0, backingHeight / height, 0, 0);
        ctx.imageSmoothingEnabled = true;
        return ctx;
    }

    // 固定逻辑坐标，按实际显示面积分配画布。布局变化和屏幕倍率变化都可触发。
    function bindHiDpiCanvas(canvas, redraw, logicalSize = DEFAULT_CANVAS_SIZE, logicalHeight) {
        const ctx = setupHiDpiCanvas(canvas, logicalSize, logicalHeight);
        if (!ctx) return null;
        function resize() {
            const { width, height } = canvas;
            setupHiDpiCanvas(canvas, logicalSize, logicalHeight);
            if (width !== canvas.width || height !== canvas.height) redraw();
        }
        if (global.ResizeObserver) new global.ResizeObserver(resize).observe(canvas);
        else global.requestAnimationFrame?.(resize);
        global.addEventListener('resize', resize);
        return ctx;
    }

    /* ===== 棋盘木纹（程序化生成，不用图片素材） =====
     * 做法：1D 不规则「线剖面」(线心位置/间距/深浅/宽度全部随机) + 2D 弯曲场采样
     *       + 沿线淡出(线在长度方向时隐时现) + 纤维层 + 明暗块 + 细颗粒。
     * 关键点：
     *   - 线距不规则、深浅偏态(多数淡、少数深)、且沿线淡出 → 不会出现"代码条纹"的规整感；
     *   - 弯曲场的波长远大于线距 → 线条是长直纹+缓弯，而不是同步摆动；
     *   - 纹理只贡献「相对底色的偏离」，幅度归一化到参考贴图的 std，因此底色均值不变。
     * 生成一次后按 (底色,尺寸,预设,强度) 缓存，同一会话内复用。
     */
    const WOOD_TEXTURE_PRESET = 'liuguan';     // 用哪套木纹预设（'liuguan' 竖直 / 'chengshuang' 水平浅色）
    const WOOD_CELL_REF = 512;                 // 预设中的格点数以此尺寸为基准，生成时按比例缩放
    const WOOD_PRESETS = {
        // 竖直木纹（橡木/白蜡风格，中等对比）
        liuguan: {
            seed: 7, vertical: true, profScale: 4, blur: 0,
            spacing: 9.0, depth: 0.62, lineW: 1.8, drift: 0.35,
            bundle: 2, bundleGap: 1.5,
            fiberSpacing: 1.1, fiber: 0.70, fiberW: 0.55,
            warpCells: [1.0, 1.0], warpOct: 1, warpCycles: 0.5,   // 缓慢起伏：大体直、小弯小曲
            wobbleCells: [4.0, 3.0], wobble: 0.02,
            deepSkew: 6.0,                  // 深线稀有度：越大深线越少
            compressCells: [2.5, 3.0], compress: 0,   // 压缩场会沿纹理方向推移线条 → 造成波形感，不用
            densCells: [5.0, 1.5], densZ0: -0.8, densZ1: 0.3, fiberFloor: 0.30,
            groupSize: 4, groupCellsV: 5, groupJitter: 0.20,
            fadeCells: [3.0, 4.0], fadeMin: 0.12,
            toneCells: [3.0, 3.5], tone: 0.14,
            speckCells: [240, 240], speck: 0.15,
            // 全局幅度：参考图为 7.05，这里调低以压低"深色比例"
            targetStd: 5.6, chRatio: [0.94, 1.04, 1.09],
        },
        // 水平浅色木纹（北欧白木风格，细横纹、低对比）
        chengshuang: {
            seed: 21, vertical: false, profScale: 4, blur: 0,
            spacing: 7.0, depth: 0.48, lineW: 1.5, drift: 0.30,
            bundle: 2, bundleGap: 1.4,
            fiberSpacing: 1.6, fiber: 0.28, fiberW: 0.5,
            warpCells: [1.1, 1.1], warpOct: 1, warpCycles: 0.4,
            wobbleCells: [5.0, 4.0], wobble: 0.02,
            deepSkew: 6.0,
            compressCells: [2.5, 3.0], compress: 0,
            densCells: [4.0, 1.2], densZ0: -0.5, densZ1: 0.6, fiberFloor: 0.30,
            groupSize: 5, groupCellsV: 4, groupJitter: 0.16,
            fadeCells: [5.0, 6.0], fadeMin: 0.40,
            toneCells: [2.5, 3.0], tone: 0.14,
            speckCells: [230, 230], speck: 0.10,
            targetStd: 3.9, chRatio: [0.85, 1.06, 1.28],
        },
    };
    const woodTextureCache = new Map();
    const staticCanvasCache = new Map();
    let staticCanvasPixels = 0;
    function sharedBoardCache() {
        try {
            return global.__qiTsumego && global.parent !== global ? global.parent.QiTsumegoBoardCache : null;
        } catch (_) { return null; }
    }
    function cachedBoardCanvas(key, create) {
        const shared = sharedBoardCache();
        if (shared) return shared.getCanvas(key, create);
        let canvas = staticCanvasCache.get(key);
        if (canvas) {
            staticCanvasCache.delete(key); staticCanvasCache.set(key, canvas);
            return canvas;
        }
        canvas = create(document);
        staticCanvasCache.set(key, canvas);
        staticCanvasPixels += canvas.width * canvas.height;
        while (staticCanvasCache.size > 16 || (staticCanvasPixels > 6 * 1024 * 1024 && staticCanvasCache.size > 1)) {
            const oldest = staticCanvasCache.keys().next().value;
            const previous = staticCanvasCache.get(oldest);
            staticCanvasPixels -= previous.width * previous.height;
            staticCanvasCache.delete(oldest);
        }
        return canvas;
    }

    /** 标准方格盘的透明底层：只有几何、视角或物理分辨率改变时才重新画格线和坐标。 */
    function drawSquareBoardBase(ctx, boardSize, padding, cellSize, canvasSize, z, vcx, vcy, grid) {
        const cs = canvasSize || DEFAULT_CANVAS_SIZE;
        const transform = ctx.getTransform();
        const key = 'square-grid|' + [boardSize, padding, cellSize, cs, ctx.canvas.width, ctx.canvas.height,
            transform.a, transform.b, transform.c, transform.d, transform.e, transform.f, z, vcx, vcy, grid?.key].join('|');
        const layer = cachedBoardCanvas(key, (ownerDocument) => {
            const canvas = ownerDocument.createElement('canvas');
            canvas.width = ctx.canvas.width; canvas.height = ctx.canvas.height;
            const base = canvas.getContext('2d');
            base.setTransform(transform);
            if (z > 1) {
                base.translate(cs / 2, cs / 2); base.scale(z, z); base.translate(-vcx, -vcy);
            }
            draw.grid(base, boardSize, padding, cellSize, cs, z > 1 ? 1 / z : undefined, grid?.trace);
            draw.gridPointHints(base, boardSize, padding, cellSize, grid?.pointHints);
            draw.starPoints(base, boardSize, padding, cellSize, grid?.starPoints);
            draw.coordLabels(base, boardSize, padding, cellSize);
            return canvas;
        });
        // 位图已按 backing store 分辨率绘制，避免再缩放而让线条变糊。
        ctx.save(); ctx.resetTransform(); ctx.drawImage(layer, 0, 0); ctx.restore();
        // 保留原先连续调用 grid/starPoints/coordLabels 后的上下文状态。
        ctx.strokeStyle = ctx.fillStyle = '#3a281c';
        ctx.lineWidth = z > 1 ? Math.max(0.5, 28 / boardSize / z) : 1.5;
        ctx.font = `bold ${250 / boardSize}px Arial`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    }

    function parseCssRgb(str) {
        const t = (str || '').trim();
        const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(t);
        if (m) return [+m[1], +m[2], +m[3]];
        const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(t);
        if (hex) {
            const h = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1];
            return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
        }
        return null;
    }

    /** 棋盘木色的来源：CSS 变量 --qi-room-board（改主题色时木纹自动跟随） */
    function boardBaseColor() {
        return parseCssRgb(getComputedStyle(document.body).getPropertyValue('--qi-room-board'))
            || parseCssRgb(getComputedStyle(document.body).getPropertyValue('--qi-room-board-fallback'))
            || [253, 204, 144];
    }

    /** 普通房间按画布随机；死活题整页共用，避免切题时重新生成木纹。 */
    function woodSeedFor(canvasEl) {
        if (!canvasEl) return (Math.random() * 0x7fffffff) | 0;
        let seed = canvasEl.__qiWoodSeed;
        if (seed == null) {
            seed = sharedBoardCache()?.woodSeed ?? ((Math.random() * 0x7fffffff) | 0);
            canvasEl.__qiWoodSeed = seed;
        }
        return seed;
    }

    function woodRng(a) {
        return function () {
            a |= 0; a = (a + 0x6D2B79F5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function woodValueNoise(nx, ny, rnd) {
        const g = new Float32Array(nx * ny);
        for (let i = 0; i < g.length; i++) g[i] = rnd() * 2 - 1;
        return function (u, v) {
            const gx = u * nx, gy = v * ny;
            const ix = gx | 0, iy = gy | 0;
            const fx0 = gx - ix, fy0 = gy - iy;
            const fx = fx0 * fx0 * (3 - 2 * fx0), fy = fy0 * fy0 * (3 - 2 * fy0);
            const x0 = Math.min(ix, nx - 1), y0 = Math.min(iy, ny - 1);
            const x1 = Math.min(ix + 1, nx - 1), y1 = Math.min(iy + 1, ny - 1);
            const a = g[y0 * nx + x0], b = g[y0 * nx + x1], c = g[y1 * nx + x0], d = g[y1 * nx + x1];
            const top = a + (b - a) * fx, bot = c + (d - c) * fx;
            return top + (bot - top) * fy;
        };
    }

    // 低频场：在粗网格上算 fbm 再双线性放大；cellsU/cellsV = 场在 x/y 方向的格点数
    function woodField(res, rnd, cellsU, cellsV, octaves, gain) {
        const layers = [];
        let tot = 0;
        for (let i = 0; i < octaves; i++) {
            const f = Math.pow(2, i), w = Math.pow(gain, i);
            layers.push([woodValueNoise(Math.max(2, Math.round(cellsU * f)), Math.max(2, Math.round(cellsV * f)), rnd), w]);
            tot += w;
        }
        const c = new Float32Array(res * res);
        for (let y = 0; y < res; y++) {
            const v = y / res;
            for (let x = 0; x < res; x++) {
                const u = x / res;
                let s = 0;
                for (let i = 0; i < layers.length; i++) s += layers[i][0](u, v) * layers[i][1];
                c[y * res + x] = s / tot;
            }
        }
        let m = 0; for (let i = 0; i < c.length; i++) m += c[i]; m /= c.length;
        let sq = 0; for (let i = 0; i < c.length; i++) { const d = c[i] - m; sq += d * d; }
        const fn = function (u, v) {                 // 双线性放大
            const gx = u * (res - 1), gy = v * (res - 1);
            const ix = Math.min(res - 2, gx | 0), iy = Math.min(res - 2, gy | 0);
            const fx = gx - ix, fy = gy - iy;
            const a = c[iy * res + ix], b = c[iy * res + ix + 1];
            const d = c[(iy + 1) * res + ix], e = c[(iy + 1) * res + ix + 1];
            const top = a + (b - a) * fx, bot = d + (e - d) * fx;
            return top + (bot - top) * fy;
        };
        fn.mean = m; fn.std = Math.sqrt(sq / c.length) || 1;   // 供按 z 值做阈值映射
        return fn;
    }

    // 往剖面里画一条线（中心深、两侧渐淡的不对称剖面）
    function woodAddLine(out, n, center, d, wd) {
        const lo = Math.max(0, Math.floor(center - wd * 3));
        const hi = Math.min(n - 1, Math.ceil(center + wd * 4));
        for (let i = lo; i <= hi; i++) {
            const t = (i - center) / wd;
            out[i] += d * (t < 0 ? 0.65 * Math.exp(-(t / 0.7) * (t / 0.7))
                                 : 0.35 * Math.exp(-(t / 1.5) * (t / 1.5)));
        }
    }

    // 1D 线剖面：不规则间距 + 偏态深浅 + 不定宽度 + 成束(1~bundle 条紧挨的线)
    // 真实木纹的线是成束出现的，束内几条细线、束间留白，这是"丰富不单调"的关键
    function woodBuildProfile(out, n, rnd, spacing, depthMean, widthMean, drift, jitter, bundle, bundleGap, deepSkew) {
        const skew = deepSkew || 6.0;
        let center = rnd() * spacing;
        let dens = 0;
        const bg = bundleGap || 2.2;
        while (center < n) {
            dens += (rnd() * 2 - 1) * 0.18;
            if (dens > drift) dens = drift; else if (dens < -drift) dens = -drift;
            const jit = jitter ? (0.35 + 1.5 * Math.pow(rnd(), 1.6)) : 1;
            const step = spacing * (1 + dens) * jit;
            const strong = Math.pow(rnd(), 1.6);                  // 少数束很深
            const m = 1 + Math.floor(Math.pow(rnd(), 1.3) * (bundle - 1 + 1e-6));
            let c = center;
            for (let k = 0; k < m; k++) {
                const d0 = depthMean * (0.04 + 1.7 * Math.pow(strong, skew)) * (k === 0 ? 1 : 0.3 + 0.5 * rnd());
                const wd0 = widthMean * (0.35 + 2.8 * Math.pow(rnd(), 1.6)) * (k === 0 ? 1 : 0.6);
                woodAddLine(out, n, c, d0, wd0);
                c += bg * (0.8 + 1.6 * rnd());
            }
            center += step;
        }
    }

    // 可分离箱式模糊(迭代 3 次近似高斯)，边缘钳位；radius 单位=像素
    function woodBlur(val, size, radius) {
        const r = Math.max(1, Math.round(radius));
        const passes = radius < 1.5 ? 1 : 3;   // 小半径只做 1 次(3 次会把 1~2px 的纤维抹平)
        let src = val, dst = new Float32Array(val.length);
        for (let pass = 0; pass < passes; pass++) {
            for (let y = 0; y < size; y++) {
                const row = y * size;
                let sum = 0;
                for (let x = -r; x <= r; x++) sum += src[row + Math.min(size - 1, Math.max(0, x))];
                for (let x = 0; x < size; x++) {
                    dst[row + x] = sum / (2 * r + 1);
                    const o = row + Math.min(size - 1, Math.max(0, x - r));
                    const i = row + Math.min(size - 1, Math.max(0, x + r + 1));
                    sum += src[i] - src[o];
                }
            }
            let t = src; src = dst; dst = t;
            for (let x = 0; x < size; x++) {
                let sum = 0;
                for (let y = -r; y <= r; y++) sum += src[Math.min(size - 1, Math.max(0, y)) * size + x];
                for (let y = 0; y < size; y++) {
                    dst[y * size + x] = sum / (2 * r + 1);
                    const o = Math.min(size - 1, Math.max(0, y - r)) * size + x;
                    const i = Math.min(size - 1, Math.max(0, y + r + 1)) * size + x;
                    sum += src[i] - src[o];
                }
            }
            const t2 = src; src = dst; dst = t2;
        }
        return src;
    }

    function woodSampleProfile(prof, pos) {
        const n = prof.length;
        let p = pos % n; if (p < 0) p += n;
        const i0 = p | 0, f = p - i0;
        const i1 = i0 + 1 >= n ? 0 : i0 + 1;
        return prof[i0] * (1 - f) + prof[i1] * f;
    }

    /** 生成 size×size 木纹画布：底色 base 均值不变，只叠木纹偏离 */
    function makeWoodTextureCanvas(size, base, presetName, opt, ownerDocument = document) {
        const P = Object.assign({}, WOOD_PRESETS[presetName] || WOOD_PRESETS.liuguan, opt || {});
        const S = size / WOOD_CELL_REF;          // 尺度无关：生成尺寸变化时观感一致
        const rnd = woodRng(P.seed);
        const n = size * P.profScale;
        const prof = new Float32Array(n);
        woodBuildProfile(prof, n, rnd, P.spacing * S * P.profScale, P.depth, P.lineW * S * P.profScale, P.drift, true,
                         P.bundle || 1, (P.bundleGap || 2.2) * S * P.profScale, P.deepSkew);
        const fprof = new Float32Array(n);
        woodBuildProfile(fprof, n, rnd, P.fiberSpacing * S * P.profScale, P.fiber, P.fiberW * S * P.profScale, P.drift, false, 1, 0, 3.0);

        const period = P.spacing * S * P.profScale;
        const RES = Math.max(64, Math.min(256, size >> 2));
        const warp = woodField(RES, rnd, P.warpCells[0] * S, P.warpCells[1] * S, P.warpOct, 0.5);
        const wobble = woodField(RES, rnd, P.wobbleCells[0] * S, P.wobbleCells[1] * S, 2, 0.5);
        const tone = woodField(RES, rnd, P.toneCells[0] * S, P.toneCells[1] * S, 2, 0.5);
        const fade = woodField(RES, rnd, P.fadeCells[0] * S, P.fadeCells[1] * S, 2, 0.5);
        const spk = woodField(size, rnd, P.speckCells[0] * S, P.speckCells[1] * S, 2, 0.5);
        // 局部密度：有的区域线挤紧、有的舒展（真实木料绝非均匀分布）
        const compress = woodField(RES, rnd, P.compressCells[0] * S, P.compressCells[1] * S, 2, 0.5);
        // 成组弯曲：按「组号」取噪声 → 一组线整体弯向同一方向、组内互相平行，组间弯度方向各异
        // （真实木纹就是这样成束出现的，而不是每条线各自乱弯、也不是全盘一起摆）
        const lineCount = Math.max(8, Math.round(n / period));
        const groupSize = Math.max(1, P.groupSize || 4);
        const groupCells = Math.max(2, Math.round(lineCount / groupSize));
        const groupJit = woodField(Math.max(64, groupCells), rnd, groupCells, P.groupCellsV || 5, 2, 0.5);
        // 疏密场：竖条带状，低处线完全消失(最稀疏处为 0)、高处满密度
        const densF = woodField(RES, rnd, P.densCells[0] * S, P.densCells[1] * S, 2, 0.5);

        const val = new Float32Array(size * size);
        for (let y = 0; y < size; y++) {
            const v = y / size;
            for (let x = 0; x < size; x++) {
                const u = x / size;
                const U = P.vertical ? u : v, V = P.vertical ? v : u;
                let pos = U * n * (1 + compress(U, V) * P.compress)
                        + (warp(U, V) * P.warpCycles + wobble(U, V) * P.wobble) * period;
                if (P.groupJitter > 0) {
                    let li = Math.floor(pos / period) % lineCount;
                    if (li < 0) li += lineCount;
                    pos += P.groupJitter * period * groupJit(li / lineCount, V);
                }
                // 疏密：按疏密场的 z 值映射，最稀疏处为 0(完全无线条)，最密处为 1
                const z = (densF(U, V) - densF.mean) / densF.std;
                let presence = (z - P.densZ0) / (P.densZ1 - P.densZ0);
                presence = presence < 0 ? 0 : presence > 1 ? 1 : presence;
                const fd = P.fadeMin + (1 - P.fadeMin) * (fade(U, V) * 0.5 + 0.5);
                val[y * size + x] = 1 - woodSampleProfile(prof, pos) * fd * presence
                    - woodSampleProfile(fprof, pos) * (0.55 + 0.45 * fd)
                      * (P.fiberFloor + (1 - P.fiberFloor) * presence)
                    + tone(U, V) * P.tone + spk(U, V) * P.speck;
            }
        }
        // 柔化：木纹是拍出来的，边缘要软，不能像矢量线
        const field = P.blur > 0 ? woodBlur(val, size, P.blur * S) : val;
        // 幅度归一化到目标 std，再叠到底色 → 纹理平均色 = 底色，颜色不变
        let sum = 0; for (let i = 0; i < field.length; i++) sum += field[i];
        const mean = sum / field.length;
        let sq = 0; for (let i = 0; i < field.length; i++) { const d = field[i] - mean; sq += d * d; }
        const k = (P.targetStd * (P.strength != null ? P.strength : 1)) / (Math.sqrt(sq / field.length) || 1);
        const cv = ownerDocument.createElement('canvas');
        cv.width = size; cv.height = size;
        const cctx = cv.getContext('2d');
        const img = cctx.createImageData(size, size);
        const data = img.data;
        for (let i = 0; i < field.length; i++) {
            const d = (field[i] - mean) * k;
            for (let c = 0; c < 3; c++) {
                const col = base[c] + d * P.chRatio[c];
                data[i * 4 + c] = col < 0 ? 0 : col > 255 ? 255 : col;
            }
            data[i * 4 + 3] = 255;
        }
        cctx.putImageData(img, 0, 0);
        return cv;
    }

    /**
     * 异形棋盘（三角/六角/扭棱/扭曲空间等「画布自绘木色」的棋种）用：
     * 返回铺满整块逻辑画布的木纹图案，直接拿来当 fillStyle 填自己的棋盘形状即可。
     * 图案只铺一次(no-repeat)、边长＝逻辑画布尺寸，所以不会被平铺重复。
     * @param {CanvasRenderingContext2D} ctx
     * @param {HTMLCanvasElement} canvasEl 用于绑定随机种子（同一块画布木纹稳定）
     * @param {number} [logicalSize=600] 逻辑画布边长
     */
    function getWoodFill(ctx, canvasEl, logicalSize) {
        const ls = logicalSize > 0 ? logicalSize : DEFAULT_CANVAS_SIZE;
        const base = boardBaseColor();
        if (canvasEl) canvasEl.__qiWoodFill = true;   // 供标记圆底判断「盘底是画布自绘木纹」
        const key = 'fill|' + base.join(',') + '|' + ls + '|' + WOOD_TEXTURE_PRESET + '|' + woodSeedFor(canvasEl);
        let pat = woodTextureCache.get(key);
        if (!pat) {
            const src = woodTextureCanvas(ls, base, WOOD_TEXTURE_PRESET, { seed: woodSeedFor(canvasEl) });
            pat = ctx.createPattern(src, 'no-repeat');
            woodTextureCache.set(key, pat);
            if (woodTextureCache.size > 16) woodTextureCache.delete(woodTextureCache.keys().next().value);
        }
        return pat;
    }

    function woodTextureCanvas(size, base, preset, options) {
        const key = 'wood|' + base.join(',') + '|' + size + '|' + preset + '|'
            + JSON.stringify(Object.keys(options).sort().reduce((acc, k) => (acc[k] = options[k], acc), {}));
        return cachedBoardCanvas(key, (ownerDocument) => makeWoodTextureCanvas(size, base, preset, options, ownerDocument));
    }

    /**
     * 给棋盘 canvas 铺木纹（CSS 背景层，绘制层保持透明，格线/棋子照常叠在上面）。
     * 底色取元素自身的 background-color → 改主题色自动跟随，且纹理不改变该底色。
     * @param {HTMLCanvasElement} canvasEl
     * @param {{preset?:string, base?:number[], strength?:number, longSide?:number}} [opts]
     */
    function applyBoardWoodTexture(canvasEl, opts) {
        if (!canvasEl || typeof document === 'undefined') return false;
        const o = opts || {};
        const preset = o.preset || WOOD_TEXTURE_PRESET;
        const base = o.base || parseCssRgb(getComputedStyle(canvasEl).backgroundColor) || boardBaseColor();
        if (!base) return false;
        const seed = o.seed != null ? o.seed : woodSeedFor(canvasEl);
        const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
        const rect = canvasEl.getBoundingClientRect();
        const cssSize = Math.max(rect && rect.width ? rect.width : 0, rect && rect.height ? rect.height : 0, 256);
        // 生成尺寸：够清晰即可，过大只是徒增耗时(纹理尺度与生成尺寸无关)
        const size = Math.min(o.longSide || 768, Math.max(512, Math.round(cssSize * Math.min(dpr, 2))));
        const texture = woodTextureCanvas(size, base, preset, Object.assign({}, o, { seed }));
        const url = texture.__qiWoodUrl || (texture.__qiWoodUrl = texture.toDataURL('image/png'));
        if (canvasEl.__qiWoodUrl !== url) {
            canvasEl.__qiWoodUrl = url;
            canvasEl.style.backgroundImage = 'url("' + url + '")';
            canvasEl.style.backgroundSize = '100% 100%';
            canvasEl.style.backgroundRepeat = 'no-repeat';
            canvasEl.style.backgroundPosition = 'center';
            canvasEl.__qiWoodView = null;
        }
        return true;
    }

    /**
     * 棋盘放大/平移时，让铺在 CSS 背景层的木纹同步缩放、平移。
     * 画布内容是靠 ctx 变换缩放的（逻辑坐标 600），而木纹是 CSS 背景层，
     * 两者必须手动对齐，否则会出现「格线放大了、木纹没动」。
     * @param {HTMLCanvasElement} canvasEl
     * @param {number} z 缩放倍数（1 = 原始大小）
     * @param {number} vcx 视图中心（逻辑坐标）
     * @param {number} vcy 视图中心（逻辑坐标）
     * @param {number} [logicalSize=600] 逻辑画布边长
     */
    function syncBoardWoodView(canvasEl, z, vcx, vcy, logicalSize) {
        if (!canvasEl || !canvasEl.style || !canvasEl.style.backgroundImage) return;
        if (!(z > 1)) {                                  // 未缩放：木纹铺满整块画布
            if (canvasEl.__qiWoodView !== 'fit') {
                canvasEl.__qiWoodView = 'fit';
                canvasEl.style.backgroundSize = '100% 100%';
                canvasEl.style.backgroundPosition = 'center';
            }
            return;
        }
        const cs = logicalSize > 0 ? logicalSize : DEFAULT_CANVAS_SIZE;
        const rect = canvasEl.getBoundingClientRect();
        const w = rect.width || cs, h = rect.height || cs;
        const key = z + '|' + vcx + '|' + vcy + '|' + Math.round(w) + 'x' + Math.round(h);
        if (canvasEl.__qiWoodView === key) return;       // 视图没变就不重复写样式
        canvasEl.__qiWoodView = key;
        // 逻辑点 (vcx,vcy) 要落在画布中心；缩放后每逻辑单位 = z * 画布尺寸 / 逻辑边长
        canvasEl.style.backgroundSize = (z * 100) + '% ' + (z * 100) + '%';
        canvasEl.style.backgroundPosition =
            (w / 2 - vcx * z * w / cs) + 'px ' + (h / 2 - vcy * z * h / cs) + 'px';
    }

    /** 鼠标拖动只平移视角；在捕获阶段拦住松手后产生的 click，避免落子或编辑棋盘。 */
    function bindBoardMousePan({ canvas, getZoom, screenPointFromClient, panBy, onActiveChanged,
        canPan = () => getZoom() > 1 }) {
        const win = canvas.ownerDocument.defaultView;
        let active = false;
        let start = null;
        let last = null;
        let dragged = false;
        let suppressClick = false;
        const moved = e => start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 3;

        function finish() {
            if (!active) return;
            suppressClick = dragged;
            active = false;
            start = last = null;
            onActiveChanged(false);
        }

        win.addEventListener('mousedown', e => {
            if (e.button !== 0) return;
            // 新的一次按下代表主动点击，不沿用上一次拖动的点击屏蔽。
            suppressClick = false;
            if (e.target !== canvas || !canPan()) return;
            active = true;
            dragged = false;
            start = { x: e.clientX, y: e.clientY };
            last = screenPointFromClient(e.clientX, e.clientY);
            onActiveChanged(true);
            e.preventDefault();
        }, true);

        win.addEventListener('mousemove', e => {
            if (!active) return;
            // 在窗口外松手可能收不到 mouseup；返回时也不能继续平移。
            if (!(e.buttons & 1) || !canPan()) { finish(); return; }
            if (!dragged && !moved(e)) return;
            dragged = true;
            const p = screenPointFromClient(e.clientX, e.clientY);
            const dx = p.x - last.x;
            const dy = p.y - last.y;
            last = p;
            panBy(dx, dy);
        }, true);

        win.addEventListener('mouseup', e => {
            if (e.button !== 0 || !active) return;
            dragged = dragged || moved(e);
            finish();
        }, true);
        win.addEventListener('blur', finish);
        canvas.ownerDocument.addEventListener('visibilitychange', () => {
            if (canvas.ownerDocument.hidden) finish();
        });
        win.addEventListener('click', e => {
            if (e.target !== canvas || e.button !== 0 || !suppressClick) return;
            suppressClick = false;
            e.preventDefault();
            e.stopImmediatePropagation();
        }, true);
    }

    // 象棋木胎按每格 100 单位绘制。只缓存不含文字的部分，让各种字形和半透明预览共用底图。
    // 原侧面可见高度为 13.375。上下各延伸一半，保持轮廓中心在格点上。
    const xiangqiHalfExtension = 13.375 * .20 / 2;
    function createXiangqiDisc(ownerDocument) {
        const canvas = ownerDocument.createElement('canvas');
        canvas.width = canvas.height = 256;
        const g = canvas.getContext('2d');
        g.setTransform(2, 0, 0, 2, 128, 128);
        function gradient(fill, colors, positions) {
            colors.forEach((color, i) => fill.addColorStop(positions ? positions[i] : i / (colors.length - 1), color));
            return fill;
        }
        const h = xiangqiHalfExtension;
        function body(radius, fill, lineWidth = 0) {
            g.beginPath();
            g.arc(0, -h, radius, Math.PI, 2 * Math.PI);
            g.arc(0, h, radius, 0, Math.PI);
            g.closePath();
            if (lineWidth) {
                g.lineWidth = lineWidth;
                g.strokeStyle = fill;
                g.stroke();
            } else {
                g.fillStyle = fill;
                g.fill();
            }
        }

        // 浅蜜色，侧面中间受光，向两边渐暗。
        const side = gradient(g.createLinearGradient(-42, 0, 42, 0),
            ['#b78246', '#d79f5e', '#eabb78', '#e6b16b', '#d79d59', '#b97e40'], [0, .085, .32, .62, .88, 1]);
        g.save();
        g.shadowOffsetY = 13.44;
        g.shadowBlur = 23.52;
        g.shadowColor = 'rgba(0,0,0,.35)';
        body(42, side);
        g.restore();
        const rim = 2.45 * .45;
        body(43.225 - rim / 2, side);
        body(43.225 - rim / 2, gradient(g.createLinearGradient(-10, -42 - h, 10, 42 + h),
            ['#e2b775', '#c59152', '#b17a42']), rim);
        body(43.225 - rim - .075, gradient(g.createLinearGradient(0, 12, 0, 42 + h),
            ['#9d623000', '#a6692f20', '#90582770']), 1.1 * .45);

        // 只抬高顶面，保持棋面和棋字的比例。
        g.translate(0, -h);
        function circle(y, radius, fill) {
            g.beginPath();
            g.arc(0, y, radius, 0, 2 * Math.PI);
            g.fillStyle = fill;
            g.fill();
        }
        circle(-6.3, 36.15, gradient(g.createLinearGradient(-9, -42, 9, 30), ['#fff0bf', '#e0ac67', '#bd7d3e']));
        circle(-6.3, 35.25, gradient(g.createLinearGradient(-7, -42, 7, 29), ['#fff5d3', '#ffe8b0', '#f8ce8b']));
        circle(-6.3, 33.9, gradient(g.createRadialGradient(-8, -18, 0, 0, -6.3, 36),
            ['#ffe3af', '#ffdea5', '#ffdaa0', '#fbd496'], [0, .57, .88, 1]));
        return canvas;
    }

    function drawXiangqiPiece(ctx, x, y, cellSize, label, side, options) {
        const body = cachedBoardCanvas('xiangqi-disc', createXiangqiDisc);
        const red = side === 'red', green = side === 'green';
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(cellSize / 100, cellSize / 100);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'medium';
        ctx.drawImage(body, -64, -64, 128, 128);
        ctx.translate(0, -6.3 - xiangqiHalfExtension);
        ctx.strokeStyle = red ? '#a0472b' : green ? '#28674f' : '#544338';
        ctx.lineWidth = 1.98;
        ctx.beginPath();
        ctx.arc(0, 0, 30.24, 0, Math.PI * 2);
        ctx.stroke();
        if (options?.promoted) {
            ctx.lineWidth = 2.94;
            ctx.beginPath();
            ctx.arc(0, 0, 35.28, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.fillStyle = red ? '#9e3021' : green ? '#1c7353' : '#302c2a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        if (options?.wenkai) {
            // 随机象棋沿用文楷，按墨迹居中并限制对角线长度，以免碰到内圈。
            ctx.font = '500 100px "LXGW WenKai GB"';
            const m = ctx.measureText(label);
            const w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
            const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
            const scale = .93 * Math.min(.49, 53.76 / Math.hypot(w, h));
            ctx.scale(scale, scale);
            ctx.fillText(label, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2,
                (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
        } else {
            // XiangqiPiece 字面中心在基线上方 88/256 em。
            ctx.font = '50px XiangqiPiece, "Segoe UI", sans-serif';
            ctx.scale(1, 1.12);
            ctx.fillText(label, 0, 50 * 88 / 256);
        }
        ctx.restore();
    }


    const QiSquareWeiqiCanvas = {
        drawXiangqiPiece,
        DEFAULT_CANVAS_SIZE,
        GRID_LINE_COLOR,
        setStoneShape,
        getStoneShape: () => currentStoneShape,
        honeycombTrianglesPointDown,
        traceStoneOutline,
        paintSatinPath,
        drawSatinSprite,
        drawSatinBridge,
        stoneHighlightOffset,
        stoneShadeStrength,
        stoneShadowColor,
        fourLobedStoneTone,
        stoneToneMidpoint,
        stoneRimColor,
        getStarPoints,
        getGridHintPoints,
        moveNumbersForView,
        initBoardArray,
        deepCopyBoard,
        computePaddingAndCell,
        getClosestIntersection,
        getClosestCell,
        canvasCoordsFromClient,
        computeWeiqiEstimateCaches,
        fillWeiqiEstimatePanel,
        clearWeiqiEstimatePanel,
        draw,
        drawSquareBoardBase,
        standardRoomSocketOnClose,
        connectWeiqiRoomWebSocket,
        boardMarkCellKind,
        boardMarksLiveLatest,
        boardMarkSnapshot,
        stoneMarksForSnapshot,
        stoneMarksForView,
        carryTryPlayStoneMarks,
        moveMarkedStones,
        bindBoardMarkDrag,
        sampleBoardDragPath,
        redrawBoardMark,
        isStoneCellValue,
        toggleUserBoardMark,
        syncStoneMarks,
        initBoardMarkSelectDom,
        refreshBoardMarkGrid,
        initBoardMarkFoldDom,
        downloadWeiqiJsonRecord,
        fillScoreConfirmText,
        setupHiDpiCanvas,
        bindHiDpiCanvas,
        createCachedPieceDrawer,
        paintSharedStone,
        applyBoardWoodTexture,
        syncBoardWoodView,
        getWoodFill,
        traceRoundedPolygon,
        bindBoardMousePan,
        WOOD_TEXTURE_PRESET
    };

    global.QiSquareWeiqiCanvas = QiSquareWeiqiCanvas;
})(typeof window !== 'undefined' ? window : global);

/* ========== 4. 方格页运行时（QiWeiqiSquarePageRuntime） ==========
 * create(ps,dom,opts)：绘制、形势、打谱/试下、局面浏览、WebSocket、同步状态等。
 * 依赖 QiSquareWeiqiCanvas、QiBoardRoomClient。
 *
 * @typedef {Object} SquareWeiqiPageState 由页面持有的可变状态（同一引用贯穿整局）
 * @property {number} BOARD_SIZE
 * @property {number} KOMI
 * @property {number} PADDING
 * @property {number} CELL_SIZE
 * @property {number[][]} board
 * @property {number} numberOfHands
 * @property {number} currentPlayer
 * @property {string|null} mySlot
 * @property {boolean} gameOver
 * @property {string|null} winner
 * @property {Array<{row:number,col:number,color:number}>} lastMoveMarkers
 * @property {boolean} showEstimateActive
 * @property {number[][]|null} cachedLiveBoard
 * @property {number[][]|null} cachedTerritory
 * @property {boolean} waitingScoreConfirm
 * @property {boolean} iRejected
 * @property {WebSocket|null} ws
 * @property {boolean} isMyTurn
 * @property {{black:boolean,white:boolean}} slots
 * @property {ReturnType<typeof setTimeout>|null} reconnectTimer
 * @property {boolean} replayMode
 * @property {number[][][]} replayBoards
 * @property {Array<Array<{row:number,col:number,color:number}>>} replayMarkers
 * @property {number[]} replayStepPlayers
 * @property {number} replayStep
 * @property {number} replayTotalSteps
 * @property {boolean} showMoveNumbers
 * @property {Array<{row:number,col:number}|null>} moveLog
 * @property {boolean} tryPlayMode
 * @property {number} tryPlayBaseStep
 * @property {number[][][]} tryPlayBoards
 * @property {Array<Array<{row:number,col:number,color:number}>>} tryPlayMarkers
 * @property {number} tryPlayCurrentPlayer
 * @property {number} tryPlayStep
 * @property {number} tryPlayTotalSteps
 * @property {number[][][]} liveReplayBoards
 * @property {Array<Array<{row:number,col:number,color:number}>>} liveReplayMarkers
 * @property {number[]} liveReplayStepPlayers
 * @property {number} liveViewStep
 * @property {boolean} liveFollowLatest
 * @property {Record<string,string>} userBoardMarks
 * @property {number} hoverRow
 * @property {number} hoverCol
 * @property {boolean} isHoverValid
 */
(function (global) {
    const C = () => global.QiSquareWeiqiCanvas;
    const R = () => global.QiWeiqiSquarePageRuntime;

    /** 开局前 turnDisplay 文案：入座人数 / 等待对手 / 确认规则（各棋种共用） */
    function waitingSeatTurnText(slots, mySlot) {
        const bothSelected = !!(slots && slots.player1 && slots.player2);
        if (bothSelected) return '等待双方确认规则';
        const seated = (slots && slots.player1 ? 1 : 0) + (slots && slots.player2 ? 1 : 0);
        if (seated === 1 && mySlot) return '等待对手入座(1/2)';
        return `等待双方入座(${seated}/2)`;
    }

    /**
     * 象棋类/国际跳棋/路墙棋统一的回合文本（显示在 turnDisplay，不再写 scoreBoard）：
     * 显示**刚下完这手棋**的一方与当前回合数，未走子时显示「初始局面」。
     * @param {number} moveCount 当前显示局面已走的手数
     * @param {string} sideLabel 该方在本棋种中的称呼（'⚪'/'⚫'/'红方'/'黑方'…）
     */
    function roundTurnText(moveCount, sideLabel) {
        const n = moveCount | 0;
        if (n <= 0) return '初始局面';
        return `${sideLabel} 第${Math.ceil(n / 2)}回合`;
    }

    /**
     * 终局结果文案（比分框）：**棋谱记录原文优先**（「黑胜1.5点」「白中盘胜」「黑方超时，白胜」…，
     * 导入棋谱以记录为准），没有记录文案时按胜方座位推「黑胜/白胜/和棋」。
     * @param {{recordResultText?:?string, winner?:?string, sideLabels?:Object}} state 状态对象（ps 或闭包变量打包）
     * @param {(winner:string)=>string} [winTextOf] 可选：座位 → 胜方文案（棋种自己的称呼）；缺省按 sideLabels 或黑/白
     */
    function gameResultTitleText(state, winTextOf) {
        const s = state || {};
        if (s.recordResultText) return String(s.recordResultText);
        const w = s.winner;
        if (w === 'player1' || w === 'player2') {
            if (typeof winTextOf === 'function') {
                const t = winTextOf(w);
                if (t) return t;
            }
            const label = (s.sideLabels && s.sideLabels[w]) || (w === 'player1' ? '黑方' : '白方');
            return String(label).replace(/方$/, '') + '胜';
        }
        if (w === 'draw') return '和棋';
        return '　';
    }

    /**
     * @param {Object} ps
     * @param {{
     *   turnDisplay: HTMLElement,
     *   scoreTitle: HTMLElement,
     *   scoreBoard: HTMLElement,
     *   leadInfo: HTMLElement,
     *   scoreConfirmPanel: HTMLElement,
     *   scoreConfirmText: HTMLElement,
     *   komiInfo: HTMLElement,
     *   canvas: HTMLCanvasElement,
     *   ctx: CanvasRenderingContext2D,
     *   boardMarkSelect: HTMLSelectElement|null,
     *   colorStatus: HTMLElement,
     * }} dom
     * @param {{
     *   recordDownloadPrefix: string,
     *   minLib?: number,
     *   maxWeakLiberties?: number,
     *   gameType: string,
     *   roomId: string,
     *   roomPassword: string|null,
     *   isMouseDevice: boolean,
     *   tryPlaceStone?: (boardBefore: number[][], row: number, col: number, playerVal: number) => number[][]|null,
     *   enforceTryPlaySuperko?: boolean,
     *   drawBoard?: () => void,
     *   getBoardGrid?: () => { key: string, trace: (ctx: CanvasRenderingContext2D) => void }|undefined,
     *   afterDrawBoard?: (nums: number[][] | null) => void,
     *   syncState?: (state: any) => void,
     *   setReplayStep?: (step: number) => void,
     *   removeDeadAndDying?: (srcBoard: number[][]) => number[][],
     *   assignTerritoryWithRange?: (liveBoard: number[][]) => number[][],
     *   estimateKomi?: number,   // 形势判断专用贴点；缺省走 ps.KOMI
     *   komiInfoText?: string | ((ps: any) => string),   // 自定义贴点条全文（含「无贴点/无禁手/无贴目」类）；缺省走 totalScorePoints
     *   totalPoints?: (ps: any) => number,               // 物理总点数接口（格点/顶点/面积点数，限时默认等用）；缺省 N²
     *   totalScorePoints?: (ps: any) => number,          // 计分总点数接口（和棋线 yyy 用；带权棋种=权重和）；缺省 = totalPoints
     * }} opts
     */
    /**
     * 编辑工具 → 棋盘格取值。默认仅空/黑/白；桥/洞/雷/中立子等为约定名，
     * 也可通过 opts.editToolValues 或 editTools[].cellValue 覆盖/扩展。
     */
    const DEFAULT_EDIT_CELL_BY_TOOL = Object.freeze({
        empty: 0,
        black: 1,
        white: 2,
        hole: -1,
        bridge: -2,
        flyover: -6,
        forbidden: -5,
        mine: -3,
        neutral: 10000,
        shared: 10001
    });

    function buildEditToolValueMap(opts) {
        const map = Object.assign({}, DEFAULT_EDIT_CELL_BY_TOOL);
        const putValue = (key, v) => {
            if (v === '') { map[key] = ''; return; }
            const n = Number(v);
            map[key] = Number.isFinite(n) ? n : v;
        };
        const extra = opts && opts.editToolValues;
        if (extra && typeof extra === 'object') {
            for (const k of Object.keys(extra)) putValue(k, extra[k]);
        }
        const tools = opts && opts.editTools;
        if (Array.isArray(tools)) {
            for (const t of tools) {
                if (!t || t.value == null || t.cellValue == null) continue;
                putValue(String(t.value), t.cellValue);
            }
        }
        return map;
    }

    function resolveEditToolCellValue(tool, valueMap) {
        if (tool == null || tool === '') return 0;
        const key = String(tool);
        if (Object.prototype.hasOwnProperty.call(valueMap, key)) return valueMap[key];
        return 0;
    }

    function drawEditPiecePreview(ctx, ps, drawPiece) {
        if (!ps.editModeEnabled || !ps.isHoverValid || ps.hoverRow < 0 || ps.hoverCol < 0) return;
        const piece = resolveEditToolCellValue(ps.editTool, ps.editToolValueMap || DEFAULT_EDIT_CELL_BY_TOOL);
        if (!piece) return;
        ctx.save();
        ctx.globalAlpha *= 0.45;
        try { drawPiece(piece, ps.hoverRow, ps.hoverCol); }
        finally { ctx.restore(); }
    }

    /** 统计棋盘上黑白子数量（支持二维 / 一维 flat） */
    function countBoardPlayerStones(bd) {
        if (!bd) return 0;
        let n = 0;
        if (Array.isArray(bd[0])) {
            for (let r = 0; r < bd.length; r++) {
                const row = bd[r];
                if (!row) continue;
                for (let c = 0; c < row.length; c++) {
                    const v = row[c];
                    if (v === 1 || v === 2) n++;
                }
            }
        } else {
            for (let i = 0; i < bd.length; i++) {
                const v = bd[i];
                if (v === 1 || v === 2) n++;
            }
        }
        return n;
    }

    /**
     * 在多个棋盘候选中选「有子更多」的；全 0 盘分数更低。
     * 勿用 `initialBoard || board`：空 initialBoard 在 JS 里仍为真，会盖住有子的 board。
     */
    function pickRichestBoard() {
        let best = null;
        let bestScore = -1;
        for (let i = 0; i < arguments.length; i++) {
            const bd = arguments[i];
            if (!bd) continue;
            const score = countBoardPlayerStones(bd);
            if (score > bestScore) {
                best = bd;
                bestScore = score;
            }
        }
        return best;
    }

    function clearUserBoardMarksMap(map) {
        if (!map || typeof map !== 'object') return;
        for (const k of Object.keys(map)) delete map[k];
    }

    /** 独立棋类本地 userBoardMarks：注册后新局/重置可一并清空（点层 + 子层两张表） */
    function bindActiveUserBoardMarks(map, stoneMap) {
        if (!map || typeof map !== 'object') return;
        global.QiBoardMarks = global.QiBoardMarks || {};
        global.QiBoardMarks._active = map;
        global.QiSquareWeiqiCanvas.bindBoardMarkDrag(document.getElementById('goBoard'));
        if (stoneMap && typeof stoneMap === 'object') global.QiBoardMarks._activeStone = stoneMap;
        global.QiBoardMarks.clear = function () {
            clearUserBoardMarksMap(global.QiBoardMarks._active);
            clearUserBoardMarksMap(global.QiBoardMarks._activeStone);
        };
    }

    // 自绘走子棋盘沿用棋谱的坐标映射，并用当前可见棋子决定标记颜色。
    function installPieceBoardMarks(ctx) {
        const ps = ctx.pageState;
        const canvas = document.getElementById('goBoard');
        const C = global.QiSquareWeiqiCanvas;
        const { drawBoard, getBoard = ctx.getBoard, pieceColor = v => C.isStoneCellValue(v) ? v : 0 } = ctx.pieceBoardMarks;
        if (!canvas || !getBoard || !drawBoard || !ctx.recordPointToCanvas) return;
        const points = Object.create(null);
        const liveMarks = Object.create(null);
        bindActiveUserBoardMarks(points, liveMarks);
        global.QiBoardMarks._stoneSyncSkip = true;

        let previousBoard = null, previousPly = null;
        let previousTrial = null;
        const isPiece = value => !!pieceColor(value);

        function movement(move) {
            const end = move?.path?.at(-1);
            const fromRow = move?.fromRow, fromCol = move?.fromCol;
            const row = move?.toRow ?? end?.row ?? move?.row;
            const col = move?.toCol ?? end?.col ?? move?.col;
            if (![fromRow, fromCol, row, col].every(Number.isInteger)) return null;
            const moves = [{ fromRow, fromCol, row, col }];
            if (move.swap) moves.push({ fromRow: row, fromCol: col, row: fromRow, col: fromCol });
            return moves;
        }

        function syncLive(board) {
            const history = ps.moveLog || ps.moveHistory;
            const ply = history?.length ?? ps.numberOfHands;
            if (previousBoard && (board.length !== previousBoard.length || ply < previousPly)) clearUserBoardMarksMap(liveMarks);
            if (previousBoard && ply !== previousPly) {
                const moves = movement(ps.lastMove || history?.at(-1));
                C.syncStoneMarks(previousBoard, board, liveMarks, board.length, moves && [moves], !moves, isPiece);
            }
            previousPly = ply;
            previousBoard = C.deepCopyBoard(board);
        }

        function syncTrial(board) {
            const snapshot = C.boardMarkSnapshot(ps);
            if (!snapshot || previousTrial?.snapshot === snapshot) return;
            const step = ps.tryPlayStep;
            const sequence = ps.tryPlayBoards || ps.tryPlaySnapshots || ps.trySnapshots;
            if (previousTrial && sequence === previousTrial.sequence && step === previousTrial.step + 1
                && !C.stoneMarksForSnapshot(liveMarks, snapshot)) {
                const marks = C.stoneMarksForSnapshot(liveMarks, previousTrial.snapshot);
                if (marks && Object.keys(marks).length) {
                    const next = C.stoneMarksForSnapshot(liveMarks, snapshot, true);
                    Object.assign(next, marks);
                    const moves = movement(snapshot.lastMove || ps.lastMove);
                    C.syncStoneMarks(previousTrial.board, board, next, board.length, moves && [moves], !moves, isPiece);
                }
            }
            previousTrial = { snapshot, sequence, step, board: C.deepCopyBoard(board) };
        }

        ps.drawPieceBoardMarks = context => {
            const board = getBoard();
            if (!Array.isArray(board)) return;
            if (C.boardMarksLiveLatest(ps)) {
                if (Object.keys(liveMarks).length) syncLive(board);
                else previousBoard = null;
            }
            if (ps.tryPlayMode) syncTrial(board);
            else previousTrial = null;
            const stones = C.stoneMarksForView(ps, false, liveMarks);
            if (!Object.keys(points).length && !Object.keys(stones || {}).length) return;
            context.save();
            for (const [marks, onPiece] of [[points, false], [stones || {}, true]]) {
                for (const [key, mark] of Object.entries(marks)) {
                    const [row, col] = key.split(',').map(Number);
                    const color = pieceColor(board[row]?.[col]);
                    if (!!color !== onPiece) continue;
                    const p = ctx.recordPointToCanvas(row, col);
                    if (p) C.draw.boardMarkGlyph(context, p.x, p.y, p.cell, mark,
                        onPiece ? (color === 2 ? 'dark' : 'light') : 'point');
                }
            }
            context.restore();
        };

        function markAt(clientX, clientY) {
            if (ps.editModeEnabled || ps.showEstimateActive) return false;
            const board = getBoard();
            if (!Array.isArray(board)) return false;
            let point = ctx.recordPointFromClient?.(clientX, clientY);
            if (!ctx.recordPointFromClient) {
                const rect = canvas.getBoundingClientRect();
                let nearest = Infinity;
                board.forEach((row, r) => row.forEach((value, c) => {
                    const p = ctx.recordPointToCanvas(r, c);
                    if (!p) return;
                    const scale = (p.size || 600) / rect.width;
                    const distance = Math.hypot((clientX - rect.left) * scale - p.x, (clientY - rect.top) * scale - p.y);
                    if (distance > p.cell * 0.54 || distance >= nearest) return;
                    nearest = distance;
                    point = { row: r, col: c };
                }));
            }
            if (!point || board[point.row]?.[point.col] === undefined) return false;
            const stone = isPiece(board[point.row][point.col]);
            if (stone && C.boardMarksLiveLatest(ps)) syncLive(board);
            if (stone && ps.tryPlayMode) syncTrial(board);
            const select = document.getElementById('boardMarkSelect');
            const mark = select?.options.length ? select.value : '?';
            const key = point.row + ',' + point.col;
            const stones = stone ? C.stoneMarksForView(ps, true, liveMarks) : null;
            if (C.toggleUserBoardMark(points, stones, key, stone ? 'stone' : 'point', mark, !mark, false))
                C.redrawBoardMark(drawBoard);
            return true;
        }

        let press = null;
        let suppressClickUntil = 0;
        function cancelPress() {
            clearTimeout(press?.timer);
            press = null;
        }
        canvas.addEventListener('contextmenu', event => {
            const fromTouch = event.pointerType === 'touch' || (!event.pointerType && event.sourceCapabilities?.firesTouchEvents);
            if (fromTouch && (press || Date.now() < suppressClickUntil)) {
                event.preventDefault();
                return;
            }
            if (markAt(event.clientX, event.clientY)) event.preventDefault();
        });
        canvas.addEventListener('pointerdown', event => {
            cancelPress();
            suppressClickUntil = 0;
            if (event.pointerType !== 'touch' || !event.isPrimary || ps.editModeEnabled) return;
            const { clientX: x, clientY: y } = event;
            press = { x, y, timer: setTimeout(() => {
                if (markAt(x, y)) suppressClickUntil = Date.now() + 1000;
                press = null;
            }, 450) };
        });
        canvas.addEventListener('pointermove', event => {
            if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) cancelPress();
        });
        for (const type of ['pointerup', 'pointercancel', 'pointerleave']) canvas.addEventListener(type, cancelPress);
        canvas.addEventListener('click', event => {
            if (Date.now() >= suppressClickUntil) return;
            suppressClickUntil = 0;
            event.preventDefault();
            event.stopImmediatePropagation();
        }, true);
    }

    /* 子层标记的「上一盘」快照（按标记表对象存；表被整体替换时自然失效 → 退化为只剪不配） */
    const stoneMarkSnapshots = new WeakMap();

    /** 清空子层标记（编辑盘面提交 / 导入棋谱：棋子没有身份连续性，整盘替换前先清） */
    function resetStoneMarks(pageState) {
        const g = global.QiBoardMarks;
        const psStone = pageState && pageState.userStoneMarks;
        const maps = [];
        if (psStone) maps.push(psStone);
        if (g && g._activeStone && g._activeStone !== psStone) maps.push(g._activeStone);
        for (const m of maps) {
            clearUserBoardMarksMap(m);
            stoneMarkSnapshots.delete(m);
        }
    }

    /**
     * 收到局面状态后维护子层标记：精确跟随（moveCoords 的 from→to）、存活剪枝、回退只剪不配。
     * 由 createWeiqiMessageBindings.syncStateWithMatch 与运行时 syncState 两处调用；幂等（同一盘面重复调用无变化）。
     * 就近配对只在棋种声明 QiBoardMarks._stoneFollow 时启用（磁力/旋转/漂移这类服务端不记录移动明细的棋种）。
     */
    function syncStoneMarksWithState(pageState, state) {
        if (!state || !Array.isArray(state.board) || !Array.isArray(state.board[0])) return;
        const C = global.QiSquareWeiqiCanvas;
        if (!C || typeof C.syncStoneMarks !== 'function') return;
        const g = global.QiBoardMarks;
        // 漂移类棋种由插件自己按盘面变换精确搬移子层标记（公共配对会重复搬）
        if (g && g._stoneSyncSkip) return;
        const psStone = pageState && pageState.userStoneMarks && typeof pageState.userStoneMarks === 'object'
            ? pageState.userStoneMarks : null;
        const maps = [];
        if (psStone) maps.push(psStone);
        if (g && g._activeStone && typeof g._activeStone === 'object' && g._activeStone !== psStone)
            maps.push(g._activeStone);
        if (!maps.length) return;
        const size = state.board.length;
        const mc = Array.isArray(state.moveCoords) ? state.moveCoords.length : null;
        for (const map of maps) {
            const snap = stoneMarkSnapshots.get(map);
            let allowPairing = !!(g && g._stoneFollow);
            let prev = snap ? snap.board : null;
            if (snap && mc != null && snap.moveCount != null && mc < snap.moveCount) {
                // 回退（悔棋/新局/导入/换路数）：盘面不与上一盘配对，只剪
                allowPairing = false;
                prev = null;
            }
            // 同一个状态会先后经公共消息层和棋局同步层，着法只能搬移一次。
            if (snap && mc != null && snap.moveCount === mc && snap.board.length === size
                && snap.board.every((row, r) => row.length === state.board[r]?.length && row.every((v, c) => v === state.board[r][c]))) continue;
            const fresh = snap?.moveCount != null && mc != null && mc > snap.moveCount ? state.moveCoords.slice(snap.moveCount) : [];
            if (fresh.length === 1) C.moveMarkedStones(prev, state.board, map, fresh[0], size, g?._stoneMoves);
            else C.syncStoneMarks(prev, state.board, map, size, null, allowPairing && fresh.length > 0);
            stoneMarkSnapshots.set(map, { board: C.deepCopyBoard(state.board), moveCount: mc });
        }
    }

    /**
     * 贴点显示文本：黑贴白xxx点。
     * TODO(用户考虑中): 是否追加「(黑yyy点和棋)」，yyy = 计分总点数/2 + 贴目（totalScorePoints 参数保留备用）。
     */
    function formatKomiInfoText(komi, totalScorePoints) {
        void totalScorePoints;
        return `黑贴白${komi}点`;
    }

    /** 公共写入口：把贴点文本写入 komiInfo 元素；元素缺失则 no-op */
    function writeKomiInfoText(el, komi, totalScorePoints) {
        if (!el) return false;
        el.innerText = formatKomiInfoText(komi, totalScorePoints);
        return true;
    }

    /**
     * 方格 N×N 棋盘的默认物理总点数（N = ps.BOARD_SIZE）。
     * 物理总点数（totalPoints）与计分总点数（totalScorePoints）在大多数棋种相等；
     * 仅权重/三权重围棋等计分带权的棋种不同（物理=N²，计分=权重和）。
     */
    function defaultKomiTotalPoints(ps) {
        return ps.BOARD_SIZE * ps.BOARD_SIZE;
    }

    function sameWeiqiPosition(left, right) {
        return !!left && left.length === right.length && left.every((row, r) =>
            Array.isArray(row) ? row.length === right[r].length && row.every((cell, c) => cell === right[r][c])
                : row === right[r]);
    }

    function tryPlayRepeatsSituation(ps, next, phaseAt = ply => ply % 2) {
        const base = ps.tryPlayFromLive ? ps.tryPlayFromLiveStep : ps.tryPlayBaseStep;
        const origin = base || 0;
        const candidatePhase = phaseAt(origin + ps.tryPlayStep + 1);
        const matches = (board, ply) => phaseAt(ply) === candidatePhase && sameWeiqiPosition(board, next);
        const history = ps.tryPlayFromLive ? ps.liveReplayBoards : ps.replayBoards;
        return (history || []).some((board, i) => i <= origin && matches(board, i))
            || ps.tryPlayBoards.some((board, i) => i <= ps.tryPlayStep && matches(board, origin + i));
    }

    // 只记录画面进度。落子、判胜、点击和计时始终使用已经结算的 ps.board。
    function createStoneMotion(ps, dom, opts, redraw) {
        const rotate = opts.stoneMotion === 'rotation';
        const movesFor = global.QiBoardMarks._stoneMoves;
        // 落子和移子略有重叠，旋转与磁力沿各自轨迹同步推进。
        const dropMs = 78, moveStartMs = 30, moveMs = 300;
        const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
        let last, active, scheduled, numberCache, edgeCanvas;

        // 按棋子来源搬移序号，先读后写，避免相邻棋子同时移动时互相覆盖。
        function numbers(boards, markers, step) {
            const cache = numberCache;
            if (cache && cache.step === step && cache.board === boards[step]) return cache.grid;
            const resume = cache && cache.step < step && cache.board === boards[cache.step];
            const grid = resume ? cache.grid : C().initBoardArray(ps.BOARD_SIZE);
            for (let i = resume ? cache.step + 1 : 1; i <= step; i++) {
                const marker = markers[i]?.[0];
                if (!marker || !boards[i - 1]) continue;
                const moves = movesFor(boards[i - 1], { ...marker, type: 'move' }, ps.BOARD_SIZE) || [];
                const ids = moves.map(m => grid[m.fromRow][m.fromCol]);
                for (const m of moves) {
                    if (boards[i - 1][m.fromRow][m.fromCol]) grid[m.fromRow][m.fromCol] = 0;
                }
                moves.forEach(({ row, col, fromRow, fromCol }, j) => {
                    if (boards[i - 1][fromRow][fromCol]) grid[row][col] = ids[j];
                });
                grid[marker.row][marker.col] = i;
            }
            numberCache = { board: boards[step], step, grid };
            return grid;
        }

        function begin(before, marker) {
            const n = ps.BOARD_SIZE;
            const moves = movesFor(before, { ...marker, type: 'move' }, n) || [];
            const fixed = C().deepCopyBoard(ps.board);
            const moving = [];
            const sources = new Set();
            const add = (row, col, fromRow, fromCol, color, placed) => {
                moving.push({ row, col, fromRow, fromCol, color, placed, taken: !ps.board[row][col] });
                fixed[row][col] = 0;
            };
            add(marker.row, marker.col, marker.row, marker.col, marker.color, true);
            for (const { row, col, fromRow, fromCol } of moves) {
                const color = before[fromRow][fromCol];
                if (!color) continue;
                sources.add(fromRow * n + fromCol);
                add(row, col, fromRow, fromCol, color, false);
            }
            // 未移动但被提的棋子也保留到移动结束。
            for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
                if (before[r][c] && !ps.board[r][c] && !sources.has(r * n + c))
                    add(r, c, r, c, before[r][c], false);
            }
            const duration = sources.size ? moveStartMs + moveMs : dropMs;
            return { fixed, moving, marker, duration, start: performance.now() };
        }

        function offset(m, origin, t) {
            const dx = m.col - m.fromCol, dy = m.fromRow - m.row;
            if (rotate && (dx || dy)) {
                // 屏幕坐标中顺时针。边上跨两格走半圆，角上斜跨走短弧。
                const a = m.fromCol - origin.col, b = origin.row - m.fromRow;
                const across = Math.abs(dx) === 2 || Math.abs(dy) === 2;
                if (!across && dx && dy) {
                    const arch = .82 * t * (1 - t);
                    return [dx * (t - 1) + dy * arch, dy * (t - 1) - dx * arch];
                }
                if (across) {
                    const turn = Math.PI * t, rise = .88 * Math.sin(turn);
                    return [a * (1 + Math.cos(turn)) - b * rise, b * (1 + Math.cos(turn)) + a * rise];
                }
                const angle = Math.atan2(b, a) + Math.PI * t * .25;
                const radius = Math.hypot(a, b) * (1 - t) + Math.hypot(a + dx, b + dy) * t;
                return [radius * Math.cos(angle) - a - dx, radius * Math.sin(angle) - b - dy];
            }
            return [dx * (t - 1), dy * (t - 1)];
        }

        // 实际棋盘的木边不足一格。仅跨边的棋子用透明小画布，避免半圆轨迹被裁掉。
        function edgeContext(x, y, cell) {
            if (!edgeCanvas) {
                edgeCanvas = document.createElement('canvas');
                edgeCanvas.style.cssText = 'position:fixed;pointer-events:none;max-width:none;max-height:none;z-index:2';
                edgeCanvas.setAttribute('aria-hidden', 'true');
                document.body.appendChild(edgeCanvas);
            }
            const rect = dom.canvas.getBoundingClientRect();
            const scale = rect.width / C().DEFAULT_CANVAS_SIZE;
            const side = cell * 1.6 * scale;
            // 手机棋盘接近屏幕宽度，左右边线用较浅的弧，保证棋子始终可见。
            const radius = cell * .46 * scale;
            const centerX = Math.max(radius, Math.min(global.innerWidth - radius, rect.left + x * scale));
            const pixels = Math.max(1, Math.ceil(side * (global.devicePixelRatio || 1)));
            if (edgeCanvas.width !== pixels) edgeCanvas.width = edgeCanvas.height = pixels;
            Object.assign(edgeCanvas.style, {
                display: 'block', width: side + 'px', height: side + 'px',
                left: centerX - side / 2 + 'px', top: rect.top + y * scale - side / 2 + 'px'
            });
            const ctx = edgeCanvas.getContext('2d');
            const ratio = pixels / (cell * 1.6);
            ctx.setTransform(ratio, 0, 0, ratio, pixels / 2, pixels / 2);
            ctx.clearRect(-cell, -cell, 2 * cell, 2 * cell);
            return ctx;
        }

        function paint(frame, invZ, stoneMarks, nums) {
            const { elapsed, moving, marker } = frame;
            const drop = ease(elapsed / dropMs);
            const t = Math.max(0, (elapsed - moveStartMs) / moveMs);
            const lift = Math.sin(Math.PI * t);
            const cell = ps.CELL_SIZE, d = C().draw;
            if (edgeCanvas) edgeCanvas.style.display = 'none';
            for (const m of moving) {
                const { row, col, color, placed, taken } = m;
                const [dx, dy] = offset(m, marker, t);
                const height = placed ? 1 - drop : (row !== m.fromRow || col !== m.fromCol) ? lift : 0;
                const x = ps.PADDING + col * cell, y = ps.PADDING + (ps.BOARD_SIZE - 1 - row) * cell;
                const px = x + dx * cell, py = y + (dy - height * .03) * cell;
                const across = rotate && invZ === 1 && (Math.abs(m.fromRow - row) === 2 || Math.abs(m.fromCol - col) === 2);
                const ctx = across ? edgeContext(px, py, cell) : dom.ctx;
                ctx.save();
                if (!across) ctx.translate(px, py);
                ctx.scale(1 + height * (placed ? .105 : .016), 1 + height * (placed ? .105 : .016));
                ctx.translate(-x, -y);
                ctx.globalAlpha = placed ? drop : 1;
                d.stone(ctx, x, y, cell * .44, color, ps.stoneShape, invZ * (1 + height * .75));
                const mark = !taken && stoneMarks?.[row + ',' + col];
                if (mark) d.boardMarkGlyph(ctx, x, y, cell, mark, color === 1 ? 'light' : 'dark');
                else if (nums?.[row]?.[col]) d.moveNumberAt(ctx, nums[row][col], x, y, cell, color === 1 ? '#fff' : '#000');
                if (placed && !nums) d.lastMoveMarkerUpper(ctx, x, y, cell * .44, cell * .352, color, ps.stoneShape);
                ctx.restore();
            }
        }

        function update() {
            const [boards, markers, step] = ps.tryPlayMode ? [ps.tryPlayBoards, ps.tryPlayMarkers, ps.tryPlayStep]
                : ps.replayMode ? [ps.replayBoards, ps.replayMarkers, ps.replayStep]
                : [ps.liveReplayBoards, ps.liveReplayMarkers, ps.liveViewStep];
            const board = boards?.[step], prev = boards?.[step - 1], marker = markers?.[step]?.[0];
            if (ps.editModeEnabled || ps.showEstimateActive || !board || !sameWeiqiPosition(board, ps.board)) {
                last = active = null;
            } else if (last?.board !== board || last.step !== step) {
                const forward = last && (last.step + 1 === step || (ps.tryPlayMode && step === 1))
                    && prev && sameWeiqiPosition(last.board, prev);
                const duplicate = last?.step === step && sameWeiqiPosition(last.board, board);
                if (!duplicate) {
                    active = forward && marker && prev[marker.row]?.[marker.col] === 0
                        && global.requestAnimationFrame && !global.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                        ? begin(prev, marker) : null;
                }
                last = { board, step };
            }
            if (active) {
                active.elapsed = performance.now() - active.start;
                if (active.elapsed >= active.duration) active = null;
            }
            if (!active && edgeCanvas) { edgeCanvas.remove(); edgeCanvas = null; }
            if (active && !scheduled) {
                scheduled = global.requestAnimationFrame(() => {
                    scheduled = null;
                    if (!dom.canvas.isConnected) {
                        edgeCanvas?.remove();
                        active = edgeCanvas = null;
                        return;
                    }
                    if (active) redraw();
                });
            }
            const nums = ps.showMoveNumbers && last ? numbers(boards, markers, step) : null;
            return { frame: active, nums };
        }
        return { update, paint };
    }

    function create(ps, dom, opts) {
        const fotte = opts.gameType === 'fotte-weiqi';
        const phaseAt = fotte ? (ply => ply === 0 ? 3 : ply % 4) : undefined;
        const situationalSuperko = opts.enforceTryPlaySuperko || (
            /(?:^|-)weiqi$/.test(opts.gameType) &&
            !['capture-weiqi', 'sync-weiqi', 'real-time-weiqi', 'nogrid-weiqi', 'noweiqi',
                'reversi-weiqi', 'torus-fill-weiqi', 'coin-weiqi', 'delayed-capture-weiqi'].includes(opts.gameType)
        );
        const tryPlayOrigin = () => ps.tryPlayFromLive ? ps.tryPlayFromLiveStep || 0 : ps.tryPlayBaseStep || 0;
        const fottePlayerAt = ply => ply % 4 < 1 || ply % 4 === 3 ? 1 : 2;
        const minLib = opts.minLib != null ? opts.minLib : 1;
        const maxWeakLiberties = opts.maxWeakLiberties != null ? opts.maxWeakLiberties : 2;
        const isMouse = !!opts.isMouseDevice;
        const enableEditBoard = !!opts.enableEditBoard;
        let editApi = null;
        if (ps.hoverCapture === undefined) ps.hoverCapture = false;
        if (!ps.userBoardMarks) ps.userBoardMarks = Object.create(null);
        if (!ps.userStoneMarks) ps.userStoneMarks = Object.create(null);
        bindActiveUserBoardMarks(ps.userBoardMarks, ps.userStoneMarks);
        if (enableEditBoard) {
            if (ps.editModeEnabled === undefined) ps.editModeEnabled = false;
            if (ps.editTool === undefined) ps.editTool = 'empty';
            if (ps.gameStarted === undefined) ps.gameStarted = false;
            if (ps.liveOpeningBoard === undefined) ps.liveOpeningBoard = null;
        }

        // 方格棋盘和独立绘制的棋盘共用同一套高清适配，保留首帧重绘。
        const motion = opts.stoneMotion && createStoneMotion(ps, dom, opts, drawBoard);
        if (dom.canvas) {
            C().bindHiDpiCanvas(dom.canvas, drawBoard);
            drawBoard();
            global.requestAnimationFrame?.(drawBoard);
        }

        function mobileTwoStepPlacing() {
            return !isMouse && ps.BOARD_SIZE > 9;
        }

        function clearMobileMovePreview() {
            ps.hoverRow = -1;
            ps.hoverCol = -1;
            ps.isHoverValid = false;
            ps.hoverCapture = false;
        }

        function deepCopyBoard(src) {
            if (opts.copyBoard) return opts.copyBoard(src);
            return C().deepCopyBoard(src);
        }

        function countGroupLiberties(board, row, col) {
            return R().countGroupLiberties(board, row, col, ps.BOARD_SIZE);
        }

        function removeGroup(board, row, col, color) {
            R().removeGroup(board, row, col, color, ps.BOARD_SIZE);
        }

        function tryPlaceStone(boardBefore, row, col, playerVal) {
            if (opts.tryPlaceStone)
                return opts.tryPlaceStone(boardBefore, row, col, playerVal);
            return R().tryPlaceStoneNLiberty(boardBefore, row, col, playerVal, ps.BOARD_SIZE, deepCopyBoard, minLib);
        }

        function removeDeadAndDying(srcBoard) {
            if (opts.removeDeadAndDying)
                return opts.removeDeadAndDying(srcBoard);
            return R().removeDeadAndDying(srcBoard, ps.BOARD_SIZE, deepCopyBoard, maxWeakLiberties);
        }

        function assignTerritoryWithRange(liveBoard) {
            if (opts.assignTerritoryWithRange)
                return opts.assignTerritoryWithRange(liveBoard);
            return R().assignTerritoryWithRange(liveBoard, ps.BOARD_SIZE);
        }

        function computeScore(liveBoard, territory) {
            if (opts.computeScore)
                return opts.computeScore(liveBoard, territory);
            return R().computeScore(liveBoard, territory, ps.BOARD_SIZE);
        }

        function computeScoreFromBoard(srcBoard) {
            const liveBoard = removeDeadAndDying(srcBoard);
            const territory = assignTerritoryWithRange(liveBoard);
            return computeScore(liveBoard, territory);
        }

        const estimateKomi = () => opts.estimateKomi ?? ps.KOMI;

        function computeLead() {
            const { blackTotal, whiteTotal } = computeScoreFromBoard(ps.board);
            return blackTotal - whiteTotal - 2 * estimateKomi();
        }

        function isUserBoardMarkVisibleAt(r, c) {
            if (ps.showEstimateActive) return false;
            if (r < 0 || r >= ps.BOARD_SIZE || c < 0 || c >= ps.BOARD_SIZE) return false;
            // 点层标记：棋子盖住时不画（保留），空点与附加物（洞/桥/雷/中立子）都可见
            if (C().isStoneCellValue(ps.board[r][c])) return false;
            return true;
        }

        function computeStoneNumbers() {
            const nums = C().moveNumbersForView(ps);
            // 其它棋类（如五子棋）仍只在现有棋子上显示序号。
            if (!/(?:^|-)weiqi$/.test(opts.gameType)) {
                for (let r = 0; r < ps.BOARD_SIZE; r++) {
                    for (let c = 0; c < ps.BOARD_SIZE; c++) if (ps.board[r][c] === 0) nums[r][c] = 0;
                }
            }
            return nums;
        }

        /**
         * 可选棋盘局部缩放（由页面在 ps 上设置 viewZoom / viewCenterX / viewCenterY）。
         * 逻辑坐标仍为 DEFAULT_CANVAS_SIZE；仅绘制与 canvasCoordsFromClient 做视口变换。
         */
        function getBoardViewTransform() {
            const cs = C().DEFAULT_CANVAS_SIZE;
            const zRaw = ps.viewZoom;
            const z = typeof zRaw === 'number' && zRaw >= 1 ? Math.min(10, zRaw) : 1;
            const vcx = typeof ps.viewCenterX === 'number' ? ps.viewCenterX : cs / 2;
            const vcy = typeof ps.viewCenterY === 'number' ? ps.viewCenterY : cs / 2;
            return { z, vcx, vcy, cs };
        }
        ps.recordPointToCanvas = (row, col) => {
            const { z, vcx, vcy, cs } = getBoardViewTransform();
            const x = ps.PADDING + col * ps.CELL_SIZE;
            const y = ps.PADDING + (ps.BOARD_SIZE - 1 - row) * ps.CELL_SIZE;
            return { x: z > 1 ? (x - vcx) * z + cs / 2 : x,
                y: z > 1 ? (y - vcy) * z + cs / 2 : y, cell: ps.CELL_SIZE * z, size: cs };
        };

        function boardScreenToWorld(sx, sy) {
            const { z, vcx, vcy, cs } = getBoardViewTransform();
            if (z <= 1) return { x: sx, y: sy };
            return {
                x: (sx - cs / 2) / z + vcx,
                y: (sy - cs / 2) / z + vcy
            };
        }

        function boardScreenPointFromClient(clientX, clientY) {
            return C().canvasCoordsFromClient(clientX, clientY, dom.canvas, C().DEFAULT_CANVAS_SIZE);
        }

        function drawBoard() {
            if (opts.drawBoard) {
                opts.drawBoard();
                // 自绘棋种（如乌克兰/俄罗斯围棋）：画完后同样同步木纹的缩放与平移
                const vt = getBoardViewTransform();
                C().syncBoardWoodView(dom.canvas, vt.z, vt.vcx, vt.vcy, vt.cs);
                return;
            }
            const d = C().draw;
            const cs = C().DEFAULT_CANVAS_SIZE;
            const cellSize = ps.CELL_SIZE;
            const { z, vcx, vcy } = getBoardViewTransform();
            d.clear(dom.ctx, cs);
            C().drawSquareBoardBase(dom.ctx, ps.BOARD_SIZE, ps.PADDING, cellSize, cs, z, vcx, vcy, opts.getBoardGrid?.());
            const useView = z > 1;
            const invZ = useView ? 1 / z : 1;
            if (useView) {
                dom.ctx.save();
                dom.ctx.translate(cs / 2, cs / 2);
                dom.ctx.scale(z, z);
                dom.ctx.translate(-vcx, -vcy);
            }
            const stoneRadius = cellSize * 0.44;
            const markLenDefault = cellSize * 0.352;
            const lowerLastMoveMarker = ps.showMoveNumbers || ps.showEstimateActive;
            if (lowerLastMoveMarker) {
                d.lastMoveMarkersLower(dom.ctx, ps.lastMoveMarkers, ps.PADDING, cellSize, stoneRadius, ps.BOARD_SIZE);
            }
            const scene = motion?.update();
            const frame = scene?.frame;
            const fixed = frame?.fixed || ps.board;
            d.stonesBlackWhite(dom.ctx, fixed, ps.BOARD_SIZE, ps.PADDING, cellSize, stoneRadius, ps.showMoveNumbers, invZ, ps.stoneShape);
            if (!lowerLastMoveMarker && !frame) {
                d.lastMoveMarkersUpper(dom.ctx, ps.lastMoveMarkers, ps.PADDING, cellSize, markLenDefault, ps.BOARD_SIZE, ps.stoneShape);
            }
            d.userBoardMarks(dom.ctx, ps.userBoardMarks, ps.BOARD_SIZE, ps.PADDING, cellSize, isUserBoardMarkVisibleAt,
                { board: ps.board });
            const stoneMarks = C().stoneMarksForView(ps);
            const nums = ps.showMoveNumbers ? scene?.nums || computeStoneNumbers() : null;
            if (nums) {
                const staticNums = frame ? deepCopyBoard(nums) : nums;
                if (frame) for (const m of frame.moving) staticNums[m.row][m.col] = 0;
                d.moveNumbersOnStones(dom.ctx, staticNums, ps.board, ps.BOARD_SIZE, ps.PADDING, cellSize, stoneMarks, ps.userBoardMarks);
            }
            if (frame) motion.paint(frame, invZ, stoneMarks, nums);
            opts.drawCandidates?.(dom.ctx, cellSize);
            d.hoverPreviewStone(dom.ctx, ps.hoverRow, ps.hoverCol, ps.board, ps.PADDING, cellSize, {
                tryPlayMode: ps.tryPlayMode,
                tryPlayCurrentPlayer: ps.tryPlayCurrentPlayer,
                gameOver: ps.gameOver,
                isMyTurn: ps.isMyTurn,
                mySlot: ps.mySlot,
                isHoverValid: ps.isHoverValid,
                hoverCapture: !!ps.hoverCapture,
                previewStoneColor: opts.getPreviewStoneColor?.(),
                pageState: ps,
                editModeEnabled: !!ps.editModeEnabled,
                editTool: ps.editTool,
                holeDisplayStyle: ps.holeDisplayStyle,
                boardSize: ps.BOARD_SIZE
            });
            if (ps.hoverCapture) {
                d.hoverCaptureRing(dom.ctx, ps.hoverRow, ps.hoverCol, ps.PADDING, cellSize, stoneRadius, {
                    tryPlayMode: ps.tryPlayMode,
                    gameOver: ps.gameOver,
                    isMyTurn: ps.isMyTurn || !!ps.editModeEnabled,
                    isHoverValid: ps.isHoverValid,
                    hoverCapture: !!ps.hoverCapture,
                    strokeInvScale: invZ,
                    boardSize: ps.BOARD_SIZE
                });
            }
            if (ps.showEstimateActive && ps.cachedLiveBoard && ps.cachedTerritory) {
                d.estimateOverlay(dom.ctx, ps.board, ps.BOARD_SIZE, ps.PADDING, cellSize, ps.cachedLiveBoard, ps.cachedTerritory);
            }
            if (useView) dom.ctx.restore();
            // 木纹（CSS 背景层）跟随缩放/平移，避免格线与木纹脱节
            C().syncBoardWoodView(dom.canvas, z, vcx, vcy, cs);
            if (typeof opts.afterDrawBoard === 'function') opts.afterDrawBoard(nums);

            // 箭头等棋种自己的覆盖层完成后，再在棋盘坐标中画棋子标记。
            if (stoneMarks && Object.keys(stoneMarks).length) {
                dom.ctx.save();
                if (useView) {
                    dom.ctx.translate(cs / 2, cs / 2);
                    dom.ctx.scale(z, z);
                    dom.ctx.translate(-vcx, -vcy);
                }
                d.userBoardMarks(dom.ctx, null, ps.BOARD_SIZE, ps.PADDING, cellSize, null,
                    { board: fixed, stoneMarks, live: true });
                dom.ctx.restore();
            }
        }

        /** 终局结果文案（比分框）：公共实现在 gameResultTitleText（棋谱记录原文优先，导入棋谱以记录为准） */
        function updateResultTitle() {
            dom.scoreTitle.innerText = gameResultTitleText(ps);
        }

        function updateTurn() {
            // 终局结果在**所有**模式下都要显示在比分区（含回放/浏览历史）：导入带胜负的棋谱后，
            // 回放面板只写「第N手」，比分区不能空着（结果只按棋谱记录显示）
            if (ps.gameOver) updateResultTitle();
            if (ps.replayMode) {
                drawBoard();
                return;
            }
            if (ps.matchStartedOnce === undefined) ps.matchStartedOnce = false;
            if (ps.matchStarted) ps.matchStartedOnce = true;
            const bothSelected = !!(ps.slots && ps.slots.player1 && ps.slots.player2);
            const matchReady = !!(ps.matchTime && ps.matchTime.settings);
            if (bothSelected && matchReady) ps.matchStartedOnce = true;
            /** 对局已开始后因离座等只剩一方时，slots 不全为 true；用盘面/手数保持「已开局」以免误判为等待入座、禁止落子 */
            const hasStoneOnBoard = ps.board && ps.board.some(row => row.some(v => v === 1 || v === 2));
            if (ps.numberOfHands > 1 || hasStoneOnBoard) ps.matchStartedOnce = true;
            const liveTotal = ps.liveReplayBoards.length > 0 ? ps.liveReplayBoards.length - 1 : 0;
            const browsingLive = ps.liveReplayBoards.length > 0 && ps.liveViewStep < liveTotal;
            if (browsingLive) {
                if (ps.liveViewStep === 0) {
                    dom.turnDisplay.innerText = '初始局面';
                } else {
                    const emoji = ps.liveReplayStepPlayers[ps.liveViewStep] === 1 ? '⚫' : '⚪';
                    dom.turnDisplay.innerText = `${emoji} 第${ps.liveViewStep}手`;
                }
                ps.isMyTurn = false;
                drawBoard();
                return;
            }
            if (ps.gameOver) {
                dom.turnDisplay.innerText = '对局结束';
                updateResultTitle();
                ps.isMyTurn = false;
                drawBoard();
                return;
            }
            if (!ps.matchStarted) {
                dom.turnDisplay.innerText = waitingSeatTurnText(ps.slots, ps.mySlot);
                ps.isMyTurn = false;
                drawBoard();
                return;
            }
            const total = ps.liveReplayBoards.length > 0 ? ps.liveReplayBoards.length - 1 : 0;
            if (document.body.classList.contains('qi-match') && bothSelected && !ps.tryPlayMode
                && (ps.currentPlayer === 1 || ps.currentPlayer === 2) && !ps.matchTime?.clock?.display?.syncMode) {
                const black = ps.currentPlayer === 1;
                const mine = ps.mySlot === (black ? 'player1' : 'player2');
                const step = document.createElement('span');
                step.textContent = '第 ' + (ps.numberOfHands || total + 1) + ' 手';
                const side = document.createElement('span');
                side.textContent = (mine ? '轮到你了 · ' : '轮到') + (black ? '黑' : '白') + (mine ? '' : '方');
                dom.turnDisplay.replaceChildren(step, side);
            } else if (ps.liveReplayBoards.length === 0) {
                const emptyBoard = !ps.board.some(row => row.some(v => v === 1 || v === 2));
                dom.turnDisplay.innerText = emptyBoard ? '初始局面' : `${ps.currentPlayer === 1 ? '⚫' : '⚪'} 第${ps.numberOfHands}手`;
            } else if (total === 0) {
                dom.turnDisplay.innerText = '初始局面';
            } else {
                const p = ps.liveReplayStepPlayers[total];
                dom.turnDisplay.innerText = `${p === 1 ? '⚫' : '⚪'} 第${total}手`;
            }
            ps.isMyTurn = !!(ps.matchStarted && (ps.mySlot !== null)
                && ((ps.mySlot === 'player1' && ps.currentPlayer === 1) || (ps.mySlot === 'player2' && ps.currentPlayer === 2)));
            drawBoard();
        }

        function showEstimate() {
            if (!ps.showEstimateActive) {
                clearEstimate();
                return;
            }
            const r = C().computeWeiqiEstimateCaches(
                ps.board, removeDeadAndDying, assignTerritoryWithRange, computeScore, estimateKomi()
            );
            ps.cachedLiveBoard = r.cachedLiveBoard;
            ps.cachedTerritory = r.cachedTerritory;
            C().fillWeiqiEstimatePanel(dom.scoreTitle, dom.scoreBoard, dom.leadInfo, r.blackTotal, r.whiteTotal, r.lead);
            drawBoard();
        }

        function clearEstimate() {
            ps.cachedLiveBoard = null;
            ps.cachedTerritory = null;
            C().clearWeiqiEstimatePanel(dom.scoreTitle, dom.scoreBoard, dom.leadInfo);
            drawBoard();
        }

        function downloadRecord(data) {
            C().downloadWeiqiJsonRecord(data, opts.recordDownloadPrefix);
        }

        function showScoreConfirm(lead) {
            if (!dom.scoreConfirmPanel || !dom.scoreConfirmText) return;
            C().fillScoreConfirmText(dom.scoreConfirmText, lead);
            if (dom.scoreConfirmPanel.classList && dom.scoreConfirmPanel.classList.contains('score-confirm-modal'))
                dom.scoreConfirmPanel.style.display = 'flex';
            else
            dom.scoreConfirmPanel.style.display = 'block';
        }

        function hideScoreConfirm() {
            if (!dom.scoreConfirmPanel) return;
            dom.scoreConfirmPanel.style.display = 'none';
        }

        function enterReplayMode(data) {
            if (opts.enterReplayMode) {
                opts.enterReplayMode(data);
                return;
            }
            const built = buildReplayFromImportData(
                data, tryPlaceStone, deepCopyBoard, () => initBoardArray(ps.BOARD_SIZE)
            );
            ps.replayBoards = built.replayBoards;
            ps.replayMarkers = built.replayMarkers;
            ps.replayStepPlayers = built.replayStepPlayers;
            ps.replayTotalSteps = built.replayTotalSteps;
            // 导入只重放一次；直播回看沿用刚构建的同一份历史。
            ps.liveReplayBoards = built.replayBoards.slice();
            ps.liveReplayMarkers = built.replayMarkers.slice();
            ps.liveReplayStepPlayers = built.replayStepPlayers.slice();
            ps.replayMode = true;
            const slider = document.getElementById('replaySlider');
            slider.max = ps.replayTotalSteps;
            setReplayStep(ps.replayTotalSteps);
            updateReplayUI();
        }

        function exitReplayMode() {
            if (opts.exitReplayMode) {
                opts.exitReplayMode();
                return;
            }
            clearMobileMovePreview();
            ps.tryPlayMode = false;
            ps.tryPlayBoards = [];
            ps.tryPlayMarkers = [];
            ps.tryPlayStep = 0;
            ps.tryPlayTotalSteps = 0;
            ps.replayMode = false;
            ps.replayBoards = [];
            ps.replayMarkers = [];
            ps.replayStepPlayers = [];
            ps.replayStep = 0;
            ps.replayTotalSteps = 0;
            if ('tryPlayCaptureStep' in ps) ps.tryPlayCaptureStep = 0;
            updateReplayUI();
        }

        function setReplayStep(step) {
            if (opts.setReplayStep) {
                opts.setReplayStep(step);
                return;
            }
            clearMobileMovePreview();
            if (step < 0) step = 0;
            if (step > ps.replayTotalSteps) step = ps.replayTotalSteps;
            ps.replayStep = step;
            ps.board = deepCopyBoard(ps.replayBoards[step]);
            ps.lastMoveMarkers = ps.replayMarkers[step].map(m => ({ ...m }));
            if (typeof opts.onReplayStep === 'function') opts.onReplayStep(step);

            document.getElementById('replaySlider').value = step;
            document.getElementById('replayStepDisplay').innerText = `${step} / ${ps.replayTotalSteps}`;

            if (step === 0) {
                dom.turnDisplay.innerText = '初始局面';
            } else {
                const emoji = ps.replayStepPlayers[step] === 1 ? '⚫' : '⚪';
                dom.turnDisplay.innerText = `${emoji} 第${step}手`;
            }
            ps.isMyTurn = false;

            if (ps.showEstimateActive) showEstimate();
            else drawBoard();
        }

        function updateReplayUI() {
            syncTryPlayActionButtons(ps);
            // 对局按钮/试下按钮的可见性走公共函数（插件不要自己再写一份，见 syncGameActionButtons）
            syncGameActionButtons(ps, { gameButtonIds: opts.replayGameButtonIds });
            // 插件若还传了 updateReplayUI，那是它自己的**额外** UI（如回放视角开关），跑在后面
            if (opts.updateReplayUI) opts.updateReplayUI();
        }

        function enterTryPlay() {
            if (opts.enterTryPlay) {
                opts.enterTryPlay();
                syncTryPlayActionButtons(ps);
                return;
            }
            clearMobileMovePreview();
            const fromLive = !ps.replayMode;
            let startPlayer = null;
            if (typeof opts.resolveTryPlayStartPlayer === 'function') {
                const resolved = opts.resolveTryPlayStartPlayer({ fromLive, ps });
                if (resolved === 1 || resolved === 2) startPlayer = resolved;
            }
            if (startPlayer == null) {
                startPlayer = R().resolveTryPlaySideToMove({
                    fromLive,
                    replayStep: ps.replayStep,
                    replayStepPlayers: ps.replayStepPlayers,
                    replayBoardsLength: (ps.replayBoards && ps.replayBoards.length) || 0,
                    liveViewStep: ps.liveViewStep,
                    liveReplayStepPlayers: ps.liveReplayStepPlayers,
                    liveReplayBoardsLength: (ps.liveReplayBoards && ps.liveReplayBoards.length) || 0,
                    currentPlayer: ps.currentPlayer
                });
            }
            if (fotte) startPlayer = fottePlayerAt((fromLive ? ps.liveViewStep : ps.replayStep) || 0);
            if (fromLive) {
                ps.tryPlayFromLive = true;
                ps.tryPlayFromLiveStep = ps.liveViewStep || 0;
                ps.replayMode = true;
                ps.replayBoards = [deepCopyBoard(ps.board)];
                ps.replayMarkers = [(ps.lastMoveMarkers || []).map(m => ({ ...m }))];
                ps.replayStepPlayers = [startPlayer === 1 ? 2 : 1];
                ps.replayStep = 0;
                ps.replayTotalSteps = 0;
            } else {
                ps.tryPlayFromLive = false;
            }
            ps.tryPlayMode = true;
            ps.tryPlayBaseStep = ps.replayStep;
            ps.tryPlayBasePlayer = startPlayer;
            ps.tryPlayBoards = [deepCopyBoard(ps.board)];
            ps.tryPlayMarkers = [ps.lastMoveMarkers.map(m => ({ ...m }))];
            ps.tryPlayCurrentPlayer = startPlayer;
            ps.tryPlayStep = 0;
            ps.tryPlayTotalSteps = 0;
            if ('tryPlayCaptureStep' in ps) ps.tryPlayCaptureStep = 0;

            const slider = document.getElementById('replaySlider');
            slider.min = 0;
            slider.max = 0;
            slider.value = 0;
            updateTryPlayDisplay();
            updateReplayUI();
            // 可选钩子：自定义棋种（如易位围棋）在此补专属试下状态（高亮/易位计数/选中子等）
            if (typeof opts.onEnterTryPlay === 'function') opts.onEnterTryPlay();
        }

        function exitTryPlay() {
            if (opts.exitTryPlay) {
                opts.exitTryPlay();
                syncTryPlayActionButtons(ps);
                return;
            }
            if (!ps.tryPlayMode) return;   // 不在试下状态时什么都不做（否则 setReplayStep(undefined) 会取到空盘而报错）
            clearMobileMovePreview();
            const fromLive = !!ps.tryPlayFromLive;
            const savedLiveStep = ps.tryPlayFromLiveStep != null ? ps.tryPlayFromLiveStep : ps.liveViewStep;
            const snapBoard = fromLive && ps.tryPlayBoards.length > 0 ? deepCopyBoard(ps.tryPlayBoards[0]) : null;
            const snapMarkers = fromLive && ps.tryPlayMarkers.length > 0 && ps.tryPlayMarkers[0]
                ? ps.tryPlayMarkers[0].map(m => ({ ...m }))
                : [];
            ps.tryPlayMode = false;
            ps.tryPlayFromLive = false;
            if ('tryPlayFromLiveStep' in ps) ps.tryPlayFromLiveStep = null;
            if ('tryPlayBasePlayer' in ps) ps.tryPlayBasePlayer = null;
            ps.tryPlayBoards = [];
            ps.tryPlayMarkers = [];
            ps.tryPlayStep = 0;
            ps.tryPlayTotalSteps = 0;
            if ('tryPlayCaptureStep' in ps) ps.tryPlayCaptureStep = 0;
            const slider = document.getElementById('replaySlider');
            slider.min = 0;
            if (fromLive) {
                ps.replayMode = false;
                ps.replayBoards = [];
                ps.replayMarkers = [];
                ps.replayStepPlayers = [];
                ps.replayStep = 0;
                ps.replayTotalSteps = 0;
                if (snapBoard) {
                    ps.board = snapBoard;
                    ps.lastMoveMarkers = snapMarkers.map(m => ({ ...m }));
                    if (ps.liveReplayBoards.length > 0) {
                        const step = Math.min(Math.max(0, savedLiveStep), ps.liveReplayBoards.length - 1);
                        ps.liveReplayBoards[step] = deepCopyBoard(snapBoard);
                        if (!ps.liveReplayMarkers[step]) ps.liveReplayMarkers[step] = [];
                        ps.liveReplayMarkers[step] = snapMarkers.map(m => ({ ...m }));
                        ps.liveViewStep = step;
                    } else {
                        ps.liveReplayBoards = [deepCopyBoard(snapBoard)];
                        ps.liveReplayMarkers = [snapMarkers.map(m => ({ ...m }))];
                        ps.liveReplayStepPlayers = [0];
                        ps.liveViewStep = 0;
                    }
                } else {
                    applyLiveViewBoard();
                }
                updateLiveReplayPanelUI();
                if (ps.showEstimateActive) showEstimate();
                else updateTurn();
            } else {
                slider.max = ps.replayTotalSteps;
                setReplayStep(ps.tryPlayBaseStep);
            }
            // 可选钩子：自定义棋种在此清掉 onEnterTryPlay 里补的专属试下状态
            if (typeof opts.onExitTryPlay === 'function') opts.onExitTryPlay();
            updateReplayUI();
        }

        function tryPlayMove(row, col) {
            if (opts.tryPlayMove) return opts.tryPlayMove(row, col);
            if (opts.canPlaceAt ? !opts.canPlaceAt(row, col) : ps.board[row][col] !== 0) return false;
            const playerVal = ps.tryPlayCurrentPlayer;
            const newBoard = tryPlaceStone(ps.board, row, col, playerVal);
            if (!newBoard) return false;
            if (situationalSuperko && tryPlayRepeatsSituation(ps, newBoard, phaseAt)) return false;

            if (ps.tryPlayStep < ps.tryPlayTotalSteps) {
                ps.tryPlayBoards.length = ps.tryPlayStep + 1;
                ps.tryPlayMarkers.length = ps.tryPlayStep + 1;
            }

            const snapshot = deepCopyBoard(newBoard);
            C().carryTryPlayStoneMarks(ps, snapshot, { type: 'move', row, col, color: ps.tryPlayCurrentPlayer });
            ps.tryPlayBoards.push(snapshot);
            ps.tryPlayMarkers.push(newBoard.moveMarkers || [{ row, col, color: playerVal }]);
            ps.tryPlayTotalSteps = ps.tryPlayBoards.length - 1;
            ps.tryPlayStep = ps.tryPlayTotalSteps;
            ps.tryPlayCurrentPlayer = fotte ? fottePlayerAt(tryPlayOrigin() + ps.tryPlayStep) : 3 - ps.tryPlayCurrentPlayer;

            ps.board = deepCopyBoard(newBoard);
            ps.lastMoveMarkers = newBoard.moveMarkers || [{ row, col, color: playerVal }];

            const slider = document.getElementById('replaySlider');
            slider.max = ps.tryPlayTotalSteps;
            slider.value = ps.tryPlayStep;
            updateTryPlayDisplay();
            if (ps.showEstimateActive) showEstimate();
            else drawBoard();
            return true;
        }

        function setTryPlayStep(step) {
            if (opts.setTryPlayStep) {
                opts.setTryPlayStep(step);
                return;
            }
            clearMobileMovePreview();
            if (step < 0) step = 0;
            if (step > ps.tryPlayTotalSteps) step = ps.tryPlayTotalSteps;
            ps.tryPlayStep = step;
            ps.board = deepCopyBoard(ps.tryPlayBoards[step]);
            ps.lastMoveMarkers = ps.tryPlayMarkers[step].map(m => ({ ...m }));

            const basePlayer = (ps.tryPlayBasePlayer === 1 || ps.tryPlayBasePlayer === 2)
                ? ps.tryPlayBasePlayer
                : (ps.tryPlayBaseStep === 0 ? 1 : (3 - ps.replayStepPlayers[ps.tryPlayBaseStep]));
            ps.tryPlayCurrentPlayer = fotte ? fottePlayerAt(tryPlayOrigin() + step) : (step % 2 === 0 ? basePlayer : 3 - basePlayer);

            document.getElementById('replaySlider').value = step;
            updateTryPlayDisplay();
            if (ps.showEstimateActive) showEstimate();
            else drawBoard();
        }

        function updateTryPlayDisplay() {
            syncTryPlayActionButtons(ps);
            if (opts.updateTryPlayDisplay) {
                opts.updateTryPlayDisplay();
                return;
            }
            const stepDisplay = document.getElementById('replayStepDisplay');
            if (ps.tryPlayMode) {
                stepDisplay.innerText = `试下 ${ps.tryPlayStep} / ${ps.tryPlayTotalSteps}`;
                const emoji = ps.tryPlayCurrentPlayer === 1 ? '⚫' : '⚪';
                dom.turnDisplay.innerText = `${emoji} 试下`;
            }
        }

        let liveReplayCache = null;
        function rebuildLiveReplayBoard(moveCoords, openingBoard) {
            if (opts.rebuildLiveReplayFromMoveCoords) {
                opts.rebuildLiveReplayFromMoveCoords(moveCoords, openingBoard);
                return;
            }
            // 增量（仅公共路径；自定义棋类各自处理）：已同步到 startLen 手时只对新的一手本地计算提子
            const mcs = moveCoords || [];
            const openingKey = JSON.stringify([ps.BOARD_SIZE, openingBoard || ps.liveOpeningBoard || null]);
            const moveKeys = mcs.map(m => JSON.stringify(m));
            const sameBase = liveReplayCache && liveReplayCache.boards === ps.liveReplayBoards
                && liveReplayCache.openingKey === openingKey;
            const samePrefix = sameBase && liveReplayCache.moveKeys.every((key, i) => key === moveKeys[i]);
            if (samePrefix && liveReplayCache.moveKeys.length === moveKeys.length) return;
            const remember = () => { liveReplayCache = { openingKey, moveKeys, boards: ps.liveReplayBoards }; };
            const syncedLen = ps.liveReplayBoards.length - 1;
            if (samePrefix && syncedLen >= 0 && mcs.length > syncedLen) {
                const inc = R().applyLiveReplayIncrementalBoards(
                    ps.liveReplayBoards, ps.liveReplayMarkers, ps.liveReplayStepPlayers,
                    mcs, tryPlaceStone, deepCopyBoard);
                if (inc.ok) { remember(); return; }
            }
            const o = R().rebuildLiveReplayFromMoveCoords(
                mcs,
                tryPlaceStone,
                deepCopyBoard,
                () => {
                    // 起始棋盘必须与当前棋盘同尺寸：尺寸变化后旧开局盘（state.initialBoard/
                    // liveOpeningBoard 缓存）维度不匹配，重放序列越界（drawBoard board[r] undefined）
                    const empty = initBoardArray(ps.BOARD_SIZE);
                    const sameDim = (b) => b && Array.isArray(b) && Array.isArray(b[0])
                        && b.length === empty.length && b[0].length === empty[0].length;
                    if (sameDim(openingBoard)) return deepCopyBoard(openingBoard);
                    if (sameDim(ps.liveOpeningBoard)) return deepCopyBoard(ps.liveOpeningBoard);
                    return empty;
                }
            );
            ps.liveReplayBoards = o.liveReplayBoards;
            ps.liveReplayMarkers = o.liveReplayMarkers;
            ps.liveReplayStepPlayers = o.liveReplayStepPlayers;
            remember();
        }

        function applyLiveViewBoard() {
            if (opts.applyLiveViewBoard) {
                opts.applyLiveViewBoard();
                return;
            }
            if (!ps.liveReplayBoards.length) {
                ps.board = initBoardArray(ps.BOARD_SIZE);
                ps.lastMoveMarkers = [];
                return;
            }
            if (ps.liveViewStep < 0) ps.liveViewStep = 0;
            if (ps.liveViewStep >= ps.liveReplayBoards.length) ps.liveViewStep = ps.liveReplayBoards.length - 1;
            ps.board = deepCopyBoard(ps.liveReplayBoards[ps.liveViewStep]);
            ps.lastMoveMarkers = ps.liveReplayMarkers[ps.liveViewStep].map(m => ({ ...m }));
        }

        function updateLiveReplayPanelUI() {
            if (ps.replayMode) return;
            const total = Math.max(0, ps.liveReplayBoards.length - 1);
            const slider = document.getElementById('replaySlider');
            ps._suppressReplaySliderInput = true;
            slider.min = 0;
            slider.max = total;
            slider.value = ps.liveViewStep;
            ps._suppressReplaySliderInput = false;
            document.getElementById('replayStepDisplay').innerText = `${ps.liveViewStep} / ${total}`;
        }

        function setLiveViewStep(step) {
            clearMobileMovePreview();
            if (ps.replayMode) return;
            const total = Math.max(0, ps.liveReplayBoards.length - 1);
            if (step < 0) step = 0;
            if (step > total) step = total;
            ps.liveViewStep = step;
            ps.liveFollowLatest = step >= total;
            applyLiveViewBoard();
            updateLiveReplayPanelUI();
            if (ps.showEstimateActive) showEstimate();
            else updateTurn();
        }

        /** 重连时 setTimeout 会无参调用，故首次传入后缓存 handler */
        let cachedRoomMessageHandler = null;
        function connectWebSocket(onMessage) {
            if (onMessage) cachedRoomMessageHandler = onMessage;
            ps.ws = C().connectWeiqiRoomWebSocket({
                gameType: opts.gameType,
                roomId: opts.roomId,
                roomPassword: opts.roomPassword,
                onMessage: m => {
                    if (cachedRoomMessageHandler) cachedRoomMessageHandler(m);
                },
                clearReconnectTimer: () => {
                    if (ps.reconnectTimer) {
                        clearTimeout(ps.reconnectTimer);
                        ps.reconnectTimer = null;
                    }
                },
                getReconnectTimer: () => ps.reconnectTimer,
                setReconnectTimer: t => {
                    ps.reconnectTimer = t;
                },
                colorStatus: dom.colorStatus,
                connectWebSocket
            });
            if (global.RoomChat && typeof global.RoomChat.bindSlotContext === 'function') {
                global.RoomChat.bindSlotContext({ getWs: () => ps.ws });
            }
        }

        function initBoardArray(size) {
            return C().initBoardArray(size);
        }

        /**
         * 状态同步后刷新贴点条：贴目以服务器下发的 state.komi 为准（变体棋种的贴目随变体变化），
         * 各棋种不必自己刷新贴目文本。
         */
        function syncKomiInfoFromState(state) {
            if (state && Number.isFinite(state.komi)) ps.KOMI = state.komi;
            if (dom.komiInfo) dom.komiInfo.innerText = resolveKomiInfoText();
        }

        /** 贴点条文本解析：komiInfoText（函数/常量）优先；否则取计分总点数
         *  （opts.totalScorePoints，缺省 = opts.totalPoints 物理总点数，再缺省 N²）
         *  输出「黑贴白xxx点」（双段格式待定，见 formatKomiInfoText）。 */
        function resolveKomiInfoText() {
            if (typeof opts.komiInfoText === 'function') return opts.komiInfoText(ps);
            if (opts.komiInfoText != null) return opts.komiInfoText;
            const totalScorePoints = (typeof opts.totalScorePoints === 'function')
                ? opts.totalScorePoints(ps)
                : ((typeof opts.totalPoints === 'function')
                    ? opts.totalPoints(ps)
                    : defaultKomiTotalPoints(ps));
            if (typeof totalScorePoints === 'number' && Number.isFinite(totalScorePoints) && totalScorePoints > 0)
                return formatKomiInfoText(ps.KOMI, totalScorePoints);
            return `黑贴白${ps.KOMI}点`;
        }

        function updateBoardGeometry() {
            const g = C().computePaddingAndCell(ps.BOARD_SIZE);
            ps.PADDING = g.padding;
            ps.CELL_SIZE = g.cellSize;
            if (typeof ps.viewZoom === 'number' && ps.viewZoom > 1) {
                const cs = C().DEFAULT_CANVAS_SIZE;
                ps.viewZoom = 1;
                ps.viewCenterX = cs / 2;
                ps.viewCenterY = cs / 2;
            }
            drawBoard();
            if (dom.komiInfo) dom.komiInfo.innerText = resolveKomiInfoText();
        }

        function updateEditModeUI() {
            if (editApi) editApi.updateEditModeUI();
        }

        function clearEditModeUi() {
            if (editApi) editApi.clearEditModeUi();
        }

        function boardPlayerStoneCount(bd) {
            return countBoardPlayerStones(bd);
        }

        function pickRichestOpening() {
            return pickRichestBoard.apply(null, arguments);
        }

        function applyOpeningBoardIfRicher(state) {
            if (ps.editModeEnabled || ps.replayMode) return;
            const moves = (state && state.moveCoords) || [];
            if (moves.length) return;
            // 只接受与当前棋盘同尺寸的候选开局盘（尺寸变化后旧尺寸棋盘必须丢弃）
            const sameDim = (b) => b && Array.isArray(b) && Array.isArray(b[0])
                && b.length === ps.board.length && b[0].length === ps.board[0].length;
            const opening = pickRichestOpening(
                sameDim(ps._editCommitSnapshot) ? ps._editCommitSnapshot : null,
                sameDim(ps.liveOpeningBoard) ? ps.liveOpeningBoard : null,
                sameDim(state && state.initialBoard) ? state.initialBoard : null,
                sameDim(state && state.board) ? state.board : null,
                ps.board
            );
            if (!opening) return;
            if (boardPlayerStoneCount(opening) < boardPlayerStoneCount(ps.board)) return;
            ps.liveOpeningBoard = deepCopyBoard(opening);
            ps.liveReplayBoards = [deepCopyBoard(opening)];
            ps.liveReplayMarkers = [[]];
            ps.liveReplayStepPlayers = [0];
            ps.liveViewStep = 0;
            ps.liveFollowLatest = true;
            applyLiveViewBoard();
            updateLiveReplayPanelUI();
        }

        function syncState(state) {
            if (opts.editEdges && ps.editModeEnabled) {
                if (state.boardSize && state.boardSize !== ps.BOARD_SIZE) editApi.clearEditModeUi();
                else editApi.noteServerEdges(opts.editEdges.readState
                    ? opts.editEdges.readState(state) : state[opts.editEdges.field]);
            }
            // 子层标记跟随/剪枝的兜底（绕过 createWeiqiMessageBindings 直调 syncState 的路径也会走到；同一消息重复调用是幂等的）
            syncStoneMarksWithState(ps, state);
            // 终局结果文案（棋谱记录原文，导入棋谱以记录为准）：随状态下发，比分区显示用
            if (state && state.recordResultText !== undefined) ps.recordResultText = state.recordResultText || null;
            else if (state && state.gameOver === false) ps.recordResultText = null;
            // 贴目：以服务端下发的为准（导入棋谱采纳记录贴目；重置后服务端回到默认值，这里跟着回）。
            // 放在自定义 syncState（opts.syncState）之前，带自定义同步的棋种也能拿到
            if (state && state.komi != null && Number.isFinite(state.komi) && state.komi !== ps.KOMI) {
                ps.KOMI = state.komi;
                if (dom.komiInfo) updateBoardGeometry();
            }
            if (enableEditBoard && state && !ps.editModeEnabled) {
                // 尺寸变化时旧尺寸开局盘（initialBoard/liveOpeningBoard）不能用作 opening：
                // 以其为起点重放会产生维度不匹配的棋盘，drawBoard 越界。按新尺寸过滤
                const openingSize = (state.boardSize && Number.isFinite(state.boardSize))
                    ? state.boardSize : ps.BOARD_SIZE;
                const emptyRef = initBoardArray(openingSize);
                const sameDim = (b) => b && Array.isArray(b) && Array.isArray(b[0])
                    && b.length === emptyRef.length && b[0].length === emptyRef[0].length;
                const opening = pickRichestOpening(
                    ps._editCommitSnapshot,
                    sameDim(state.initialBoard) ? state.initialBoard : null,
                    (!(state.moveCoords && state.moveCoords.length) ? state.board : null),
                    sameDim(ps.liveOpeningBoard) ? ps.liveOpeningBoard : null
                );
                if (opening) ps.liveOpeningBoard = deepCopyBoard(opening);
                ps.gameStarted = (state.numberOfHands || 1) > 1;
            } else if (enableEditBoard && state && ps.editModeEnabled) {
                // 编辑中：只更新开局标记，不覆盖本地正在编辑的棋盘
                ps.gameStarted = (state.numberOfHands || 1) > 1;
            }
            if (opts.syncState) {
                // 与下方全量同步一致：matchTime/matchStarted 必须在自定义 syncState 之外同步，
                // 否则对局中途重新进入房间的玩家 ps.matchStarted 恒为 undefined，isMyTurn 永远 false 无法落子
                if (state.matchTime !== undefined) ps.matchTime = state.matchTime;
                if (state.matchStarted !== undefined) ps.matchStarted = !!state.matchStarted;
                opts.syncState(state);
                // 自定义 sync 常从空盘 rebuild，会丢掉 editBoard 写入的 opening / initialBoard
                applyOpeningBoardIfRicher(state);
                // 选点类：opening/编辑补丁之后若仍在直播末手，补回服务器本回合候选点
                if (Array.isArray(ps.serverCandidatesSnapshot) && !ps.replayMode && !ps.tryPlayMode) {
                    const tip = Math.max(0, ps.liveReplayBoards.length - 1);
                    if (ps.liveViewStep >= tip)
                        ps.candidates = ps.serverCandidatesSnapshot.map(c => ({ row: c.row, col: c.col }));
                }
                updateEditModeUI();
                if (editApi) editApi.restoreLocalEditAfterSync();
                if (editApi) editApi.ensureCommitSnapshotVisible();
                if (editApi && state && state.type === 'editBoardAccepted')
                    editApi.noteEditBoardAccepted(state);
                return;
            }
            if (ps.editModeEnabled) {
                // 编辑中跳过棋盘全量同步，仅刷新座位/用时等元数据与编辑锁
                if (state.slots) ps.slots = state.slots;
                if (state.matchTime !== undefined) ps.matchTime = state.matchTime;
                if (state.matchStarted !== undefined) ps.matchStarted = !!state.matchStarted;
                if (state.mySlot !== undefined) ps.mySlot = state.mySlot;
                updateEditModeUI();
                if (ps.editModeEnabled) {
                    if (editApi) editApi.restoreLocalEditAfterSync();
                    return;
                }
            }
            const prevMatchStarted = !!ps.matchStarted;
            // 勿在每次 gameState 广播时无条件清除触摸预览：桌面端下一帧 mousemove 会重画红圈，
            // 手机端没有 hover，重复同步会导致两步落子/提子的第一次预览立刻消失。
            const incomingMoveLen = (state.moveCoords && state.moveCoords.length) || 0;
            const prevSyncedLen = ps._syncMoveCoordsLen;
            const incomingNH = state.numberOfHands || 1;
            const incomingGO = state.gameOver || false;
            const sizeWillChange = !!(state.boardSize && state.boardSize !== ps.BOARD_SIZE);
            const handsChanged = incomingNH !== ps.numberOfHands;
            const gameOverChanged = incomingGO !== ps.gameOver;
            const playerChanged = state.currentPlayer !== undefined && state.currentPlayer !== ps.currentPlayer;
            const moveListChanged = incomingMoveLen !== (prevSyncedLen !== undefined ? prevSyncedLen : -1);
            if (sizeWillChange || handsChanged || gameOverChanged || playerChanged || moveListChanged)
                clearMobileMovePreview();
            if (state.boardSize && state.boardSize !== ps.BOARD_SIZE) {
                ps.BOARD_SIZE = state.boardSize;
                if (state.komi != null && Number.isFinite(state.komi)) ps.KOMI = state.komi;
                ps.board = initBoardArray(ps.BOARD_SIZE);
                // 换路数：旧标记（点层/子层）都按旧坐标，清掉
                clearUserBoardMarksMap(ps.userBoardMarks);
                clearUserBoardMarksMap(ps.userStoneMarks);
                // 尺寸变化后旧尺寸直播重放序列不可再用（增量扩展会越界），强制全量重建
                ps.liveReplayBoards = [];
                ps.liveReplayMarkers = [];
                ps.liveReplayStepPlayers = [];
                ps.liveViewStep = 0;
                updateBoardGeometry();
                const boardSizeSelect = document.getElementById('boardSizeSelect');
                if (boardSizeSelect) 
                    boardSizeSelect.value = ps.BOARD_SIZE;
            } else if (state.komi != null && Number.isFinite(state.komi) && state.komi !== ps.KOMI) {
                ps.KOMI = state.komi;
                if (dom.komiInfo) updateBoardGeometry();
            }
            ps.numberOfHands = state.numberOfHands || 1;
            ps.currentPlayer = state.currentPlayer;
            ps.gameOver = state.gameOver || false;
            ps.winner = state.winner || null;
            if (state.moveCoords) {
                ps.moveLog = state.moveCoords.map(m =>
                    (m.type === 'move') ? { row: m.row, col: m.col } : null
                );
            }
            if (state.slots)
                ps.slots = state.slots;
            if (state.matchTime !== undefined)
                ps.matchTime = state.matchTime;
            if (state.matchStarted !== undefined)
                ps.matchStarted = !!state.matchStarted;
            if (
                ps.numberOfHands <= 1
                && !ps.gameOver
                && !(ps.slots && ps.slots.player1 && ps.slots.player2)
                && !(ps.matchTime && ps.matchTime.settings)
            ) {
                ps.matchStarted = false;
                ps.matchStartedOnce = false;
            }

            const sameDim = b => Array.isArray(b?.[0]) && Array.isArray(ps.board?.[0])
                && b.length === ps.board.length && b[0].length === ps.board[0].length;
            const undoBoard = state.action === 'undoAccept' && Array.isArray(state.moveCoords) && sameDim(state.board)
                ? state.board : null;
            const importingReplay = !opts.enterReplayMode && state.type === 'importSuccess' && state.replayData
                && Array.isArray(state.replayData.moves) && state.replayData.moves.length > 0;
            if (!ps.replayMode && !importingReplay) {
                const prevTotal = Math.max(0, ps.liveReplayBoards.length - 1);
                const wasAtEnd = ps.liveFollowLatest || ps.liveViewStep >= prevTotal;
                const moves = state.moveCoords || [];
                if (!moves.length) {
                    // 尺寸变化后旧尺寸开局盘不可用（重放序列维度不匹配会越界），只接受同尺寸候选
                    const opening = undoBoard || pickRichestOpening(
                        sameDim(ps._editCommitSnapshot) ? ps._editCommitSnapshot : null,
                        sameDim(ps.liveOpeningBoard) ? ps.liveOpeningBoard : null,
                        sameDim(state.initialBoard) ? state.initialBoard : null,
                        sameDim(state.board) ? state.board : null
                    );
                    if (opening) {
                        ps.liveOpeningBoard = deepCopyBoard(opening);
                        ps.liveReplayBoards = [deepCopyBoard(opening)];
                        ps.liveReplayMarkers = [[]];
                        ps.liveReplayStepPlayers = [0];
                    } else {
                        rebuildLiveReplayBoard(moves);
                    }
                } else {
                    rebuildLiveReplayBoard(moves);
                }
                const newTotal = Math.max(0, ps.liveReplayBoards.length - 1);
                if (undoBoard && newTotal === moves.length) {
                    // 悔棋以服务器回退后的盘面为准，防止缓存的编辑盘或旧棋子留在末手。
                    if (newTotal > 0) {
                        ps.liveReplayBoards[newTotal] = deepCopyBoard(undoBoard);
                        ps.liveReplayMarkers[newTotal] = (state.lastMoveMarkers || []).map(marker => ({ ...marker }));
                    }
                    ps._editCommitSnapshot = null;
                    ps._editCommitPending = false;
                }
                if (newTotal === 0) {
                    ps.liveViewStep = 0;
                    ps.liveFollowLatest = true;
                } else if (wasAtEnd) {
                    ps.liveViewStep = newTotal;
                    ps.liveFollowLatest = true;
                } else {
                    ps.liveViewStep = Math.min(ps.liveViewStep, newTotal);
                    if (ps.liveViewStep === newTotal)
                        ps.liveFollowLatest = true;
                }
                // 试下中只更新后台直播历史，不刷新展示盘面
                if (!ps.tryPlayMode) {
                    applyLiveViewBoard();
                    updateLiveReplayPanelUI();
                    if (editApi) editApi.ensureCommitSnapshotVisible();
                }
            } else if (!ps.tryPlayMode) {
                ps.board = state.board;
                ps.lastMoveMarkers = state.lastMoveMarkers || [];
            }

            const boardSizeSelect = document.getElementById('boardSizeSelect');
            window.QiRoomGameSwitcher.syncSettingsSelect(boardSizeSelect);

            if (ps.showEstimateActive) {
                showEstimate();
            }
            const nowMatchStarted = !!ps.matchStarted;
            const shouldForceEndTryPlay = !!(ps.tryPlayMode && ps.mySlot && nowMatchStarted);
            if (!prevMatchStarted && shouldForceEndTryPlay) {
                exitTryPlay();
            }
            // 形势判断开启时也要更新 turnDisplay / isMyTurn（仅 showEstimate 会漏掉）
            updateTurn();
            updateReplayUI();
            ps._syncMoveCoordsLen = incomingMoveLen;
            updateEditModeUI();
            if (editApi) editApi.restoreLocalEditAfterSync();
            if (editApi && state && state.type === 'editBoardAccepted')
                editApi.noteEditBoardAccepted(state);
            // 贴目随状态刷新（重新进入房间/切换变体后不再残留默认贴目）
            syncKomiInfoFromState(state);
        }

        if (enableEditBoard && dom.canvas) {
            editApi = installBoardEditUI({
                ps,
                canvas: dom.canvas,
                mode: 'grid2d',
                editTools: opts.editTools,
                editToolValues: opts.editToolValues,
                editEdges: opts.editEdges,
                pickEdgeAtClient(clientX, clientY) {
                    const { x, y } = canvasCoordsFromClient(clientX, clientY);
                    return pickSquareGridEdge(x, y, ps.BOARD_SIZE, ps.PADDING, ps.CELL_SIZE);
                },
                deepCopyBoard,
                drawBoard: () => drawBoard(),
                emptyBoard: () => initBoardArray(ps.BOARD_SIZE),
                pickAtClient(clientX, clientY) {
                    const { x, y } = canvasCoordsFromClient(clientX, clientY);
                    // 异形棋盘（自定义围棋的三角/六角/花形…）：插件自带几何取点（传画布逻辑坐标）
                    if (typeof opts.editPickAtCanvas === 'function') return opts.editPickAtCanvas(x, y);
                    // 棋子落在格内的棋种（opts.editPickCell，如权重围棋）：按格子命中，否则按交叉点
                    return opts.editPickCell ? getClosestCell(x, y) : getClosestIntersection(x, y);
                },
                syncLiveOpening: true
            });
        }

        function commitMove(row, col) {
            if (ps.gameOver) return false;
            if (!ps.isMyTurn) return false;
            if (opts.canPlaceAt ? !opts.canPlaceAt(row, col) : ps.board[row][col] !== 0) return false;
            ps.ws.send(JSON.stringify({ type: 'move', row, col }));
            return true;
        }

        function getClosestIntersection(x, y) {
            if (typeof opts.getClosestIntersection === 'function') return opts.getClosestIntersection(x, y);
            return C().getClosestIntersection(x, y, ps.BOARD_SIZE, ps.PADDING, ps.CELL_SIZE);
        }

        /** 落在格内的棋种（权重围棋等）：命中最近格心 */
        function getClosestCell(x, y) {
            return C().getClosestCell(x, y, ps.BOARD_SIZE, ps.PADDING, ps.CELL_SIZE);
        }

        function canvasCoordsFromClient(clientX, clientY) {
            const p = C().canvasCoordsFromClient(clientX, clientY, dom.canvas, C().DEFAULT_CANVAS_SIZE);
            return boardScreenToWorld(p.x, p.y);
        }
        ps.recordPointFromClient = (clientX, clientY) => {
            const p = canvasCoordsFromClient(clientX, clientY);
            const point = getClosestIntersection(p.x, p.y);
            return point && point.row >= 0 && point.col >= 0 ? point : null;
        };

        function getSelectedBoardMark() {
            if (!dom.boardMarkSelect?.options.length) return { clear: false, ch: '?' };
            const v = dom.boardMarkSelect.value;
            if (v === '') return { clear: true, ch: '' };
            return { clear: false, ch: v };
        }

        function applyUserBoardMark(row, col) {
            if (row < 0 || col < 0 || row >= ps.BOARD_SIZE || col >= ps.BOARD_SIZE) return;
            const stone = C().isStoneCellValue(ps.board[row][col]) && opts.isStoneVisibleAt?.(row, col) !== false;
            const layer = stone ? 'stone' : 'point';
            if (!ps.userBoardMarks) ps.userBoardMarks = Object.create(null);
            if (!ps.userStoneMarks) ps.userStoneMarks = Object.create(null);
            const stoneMarks = stone ? C().stoneMarksForView(ps, true) : null;
            const { clear, ch } = getSelectedBoardMark();
            const key = row + ',' + col;
            // 扫雷围棋：选中 🚩 时右键循环 空→旗→×→清除（只在点层）；其它标记仍为放置/替换/同号取消
            if (C().toggleUserBoardMark(ps.userBoardMarks, stoneMarks, key, layer, ch, clear,
                opts.boardMarkMode === 'minesweeper'))
                C().redrawBoardMark(drawBoard);
        }

        // 挂载即写贴点条：入房时尺寸/贴目与默认一致的话几何路径可能永不触发，
        // 公共默认文本（shell defaultKomiText）就会一直停留在旧格式；这里与 applyShellChrome 同 tick 覆盖。
        if (dom.komiInfo) dom.komiInfo.innerText = resolveKomiInfoText();
        global.addEventListener('qiStoneAppearanceChanged', drawBoard);
        if (opts.supportsHoleStyle) global.addEventListener('qiHoleAppearanceChanged', drawBoard);

        return {
            mobileTwoStepPlacing,
            clearMobileMovePreview,
            deepCopyBoard,
            countGroupLiberties,
            removeGroup,
            tryPlaceStone,
            removeDeadAndDying,
            assignTerritoryWithRange,
            computeScore,
            computeScoreFromBoard,
            computeLead,
            isUserBoardMarkVisibleAt,
            computeStoneNumbers,
            drawBoard,
            updateTurn,
            showEstimate,
            clearEstimate,
            downloadRecord,
            showScoreConfirm,
            hideScoreConfirm,
            enterReplayMode,
            exitReplayMode,
            setReplayStep,
            updateReplayUI,
            enterTryPlay,
            exitTryPlay,
            tryPlayMove,
            setTryPlayStep,
            updateTryPlayDisplay,
            rebuildLiveReplayFromMoveCoords: rebuildLiveReplayBoard,
            applyLiveReplayIncrementalBoards,
            applyLiveViewBoard,
            updateLiveReplayPanelUI,
            setLiveViewStep,
            connectWebSocket,
            initBoardArray,
            updateBoardGeometry,
            syncState,
            commitMove,
            getClosestIntersection,
            canvasCoordsFromClient,
            boardScreenPointFromClient,
            getSelectedBoardMark,
            applyUserBoardMark,
            updateEditModeUI,
            clearEditModeUi,
            applyEditChange: (board) => {
                if (editApi) editApi.applyEditChange(board);
            },
            commitEditToServer: (force) => {
                if (editApi) editApi.commitEditToServer(force);
            },
            ensureCommitSnapshotVisible: () => {
                if (editApi) editApi.ensureCommitSnapshotVisible();
            }
        };
    }

    function bindBoardEditDrag(canvas, { isEditing, sampleSpacing, apply, onEnd }) {
        let stroke = null;
        let suppressClick = false;
        let suppressContextMenu = false;

        function finish() {
            if (!stroke) return;
            const { id } = stroke;
            stroke = null;
            if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
            onEnd?.();
        }

        function extend(event) {
            const samples = [];
            global.QiSquareWeiqiCanvas.sampleBoardDragPath(canvas, stroke, event, sampleSpacing(canvas.getBoundingClientRect()),
                (x, y) => samples.push([x, y]));
            if (samples.length) apply(samples, stroke.visited, stroke.erase);
        }

        canvas.addEventListener('pointerdown', event => {
            if (!event.isPrimary || (event.button !== 0 && event.button !== 2)) return;
            const erase = event.button === 2;
            if (erase) suppressContextMenu = false;
            else suppressClick = false;
            if (!isEditing()) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            if (event.isTrusted) canvas.setPointerCapture(event.pointerId);
            stroke = { id: event.pointerId, x: event.clientX, y: event.clientY, visited: new Set(), erase };
            suppressClick = !erase;
            suppressContextMenu = erase;
            apply([[stroke.x, stroke.y]], stroke.visited, erase);
        }, true);
        canvas.addEventListener('pointermove', event => {
            if (event.pointerId !== stroke?.id) return;
            if (!isEditing() || !(event.buttons & (stroke.erase ? 2 : 1))) {
                finish();
                return;
            }
            event.stopImmediatePropagation();
            extend(event);
        }, true);
        canvas.addEventListener('pointerup', event => {
            if (event.pointerId !== stroke?.id) return;
            event.stopImmediatePropagation();
            if (isEditing() && event.button === (stroke.erase ? 2 : 0)) extend(event);
            finish();
        }, true);
        for (const type of ['pointercancel', 'lostpointercapture']) {
            canvas.addEventListener(type, event => {
                if (event.pointerId === stroke?.id) finish();
            });
        }
        canvas.ownerDocument.defaultView.addEventListener('blur', finish);
        canvas.addEventListener('click', event => {
            const handled = suppressClick && event.detail > 0;
            if (handled) suppressClick = false;
            if (!handled && !isEditing()) return;
            event.stopImmediatePropagation();
            event.preventDefault();
            if (handled) return;
            // 保留没有指针按下事件的点击入口。
            apply([[event.clientX, event.clientY]], new Set(), false);
            onEnd?.();
        }, true);
        // 棋种已有的触屏长按标记和拖动平移在编辑时让给编辑手势。
        for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
            canvas.addEventListener(type, event => {
                if (stroke || isEditing()) event.stopImmediatePropagation();
            }, { capture: true, passive: true });
        }
        canvas.addEventListener('contextmenu', event => {
            const fromTouch = event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents;
            const handled = !fromTouch && (stroke?.erase || (suppressContextMenu && event.button === 2));
            if (handled) suppressContextMenu = false;
            if (!handled && !isEditing() && !(fromTouch && stroke)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            // 右键已由指针事件处理；保留仅收到 contextmenu 的单点擦除入口。
            if (fromTouch || handled) return;
            apply([[event.clientX, event.clientY]], new Set(), true);
            onEnd?.();
        }, true);
    }

    /**
     * 非 Runtime.create 的棋种：安装空/黑/白编辑 UI 与按住拖动。
     * opts: { ps, canvas 或 canvases, pickAtClient(clientX,clientY,canvas)->{row,col}|{index}|null,
     *   drawBoard, deepCopyBoard?, emptyBoard?, isEditableCell?(row,col)|isEditableIndex?(i),
     *   mode:'grid2d'|'flat', getBoard(), setBoard(b), sendBoard(b) }
     */
    /**
     * 统一棋盘编辑 UI（勾选框 / 工具下拉 / 清空 / 点击落子右键清空）。
     * 编辑过程中只改本地；关闭「编辑」勾选（或因开局被强制退出）时再一次性提交服务器。
     * @param {object} opts
     * @param {object} opts.ps
     * @param {HTMLCanvasElement} opts.canvas
     * @param {'grid2d'|'flat'} [opts.mode='grid2d']
     * @param {Array<{value:string,label:string,cellValue?:number}>} [opts.editTools]
     * @param {Record<string, number>} [opts.editToolValues] 覆盖/扩展默认工具取值
     * @param {boolean} [opts.syncLiveOpening=false] 方格页：同步 liveOpeningBoard / liveReplayBoards
     */
    function pickSquareGridEdge(x, y, size, padding, cellSize) {
        const r = size - 1 - (y - padding) / cellSize;
        const c = (x - padding) / cellSize;
        const row = Math.round(r), col = Math.round(c);
        const startRow = Math.floor(r), startCol = Math.floor(c);
        const rDist = Math.abs(r - row), cDist = Math.abs(c - col);
        // 只在两点之间命中，交叉点附近留给点编辑。
        if (rDist <= 0.26 && cDist >= 0.16 && rDist < cDist
            && row >= 0 && row < size && startCol >= 0 && startCol < size - 1) {
            return [row, startCol, row, startCol + 1];
        }
        if (cDist <= 0.26 && rDist >= 0.16 && cDist < rDist
            && col >= 0 && col < size && startRow >= 0 && startRow < size - 1) {
            return [startRow, col, startRow + 1, col];
        }
        return null;
    }

    function installBoardEditUI(opts) {
        const ps = opts.ps;
        const canvases = opts.canvases || [opts.canvas];
        if (!ps || !canvases[0]) return null;
        if (ps.editModeEnabled === undefined) ps.editModeEnabled = false;
        if (ps.editTool === undefined) ps.editTool = 'empty';
        if (ps.gameStarted === undefined) ps.gameStarted = false;
        if (ps.editDirty === undefined) ps.editDirty = false;
        if (ps._editPreState === undefined) ps._editPreState = null;

        const deepCopy = opts.deepCopyBoard || ((b) => {
            if (!b) return b;
            if (Array.isArray(b[0])) return b.map((r) => r.slice());
            return b.slice();
        });
        const mode = opts.mode || 'grid2d';
        const toolValueMap = buildEditToolValueMap(opts);
        ps.editToolValueMap = toolValueMap;
        const syncLiveOpening = !!opts.syncLiveOpening;
        const editEdges = opts.editEdges;
        let edgesBeforeEdit = null;
        let edgeDraft = null;

        function currentBoard() {
            return opts.getBoard ? opts.getBoard() : ps.board;
        }

        function writeBoard(newBoard) {
            if (typeof opts.setBoard === 'function') opts.setBoard(newBoard);
            else ps.board = newBoard;
        }

        function countPlayerStones(bd) {
            if (!bd) return 0;
            let n = 0;
            if (Array.isArray(bd[0])) {
                for (let r = 0; r < bd.length; r++) {
                    const row = bd[r];
                    if (!row) continue;
                    for (let c = 0; c < row.length; c++) {
                        const v = row[c];
                        if (v === 1 || v === 2 || (typeof v === 'string' && v !== '')) n++;
                    }
                }
            } else {
                for (let i = 0; i < bd.length; i++) {
                    const v = bd[i];
                    if (v === 1 || v === 2 || (typeof v === 'string' && v !== '')) n++;
                }
            }
            return n;
        }

        function clearEditHover() {
            const hadHover = !!ps.hoverEditEdge || ps.hoverRow >= 0 || ps.isHoverValid;
            ps.hoverEditEdge = null;
            ps.hoverRow = -1;
            ps.hoverCol = -1;
            ps.isHoverValid = false;
            return hadHover;
        }

        function updateEditModeUI() {
            const editModeCheckbox = document.getElementById('editModeCheckbox');
            const editToolSelect = document.getElementById('editToolSelect');
            const clearBoardBtn = document.getElementById('clearBoardBtn');
            const editControls = document.getElementById('editControls');
            const canEdit = !ps.gameOver && !ps.gameStarted && !ps.matchStarted
                && !(ps.matchTime && ps.matchTime.settings);
            // 开局后隐藏整块编辑区；新局可编辑时再显示（仅本棋种支持编辑时）
            if (editControls && editControls.dataset.qiEditFeature === '1') {
                editControls.hidden = !canEdit;
            }
            if (editModeCheckbox) editModeCheckbox.disabled = !canEdit;
            if (!canEdit && ps.editModeEnabled) {
                ps.hoverEditEdge = null;
                const lockedByMatch = !!(ps.matchStarted || (ps.matchTime && ps.matchTime.settings));
                // 已正式开局则勿再提交（服务器会拒绝）；本地脏编辑直接丢弃
                if (!lockedByMatch) commitEditToServer(true);
                else {
                    if (edgeDraft !== null) editEdges.write(edgesBeforeEdit);
                    ps.editDirty = false;
                    ps._editCommitPending = false;
                    ps._editCommitSnapshot = null;
                    ps._editLocalBoard = null;
                    ps._editPreState = null;
                }
                ps.editModeEnabled = false;
                edgeDraft = null;
                edgesBeforeEdit = null;
                // 避免设定 checked=false 再次触发 change（会二次 commit / 清脏标记）
                ps._suppressEditCheckboxChange = true;
                if (editModeCheckbox) editModeCheckbox.checked = false;
                ps._suppressEditCheckboxChange = false;
                if (editToolSelect) editToolSelect.classList.add('hidden');
                if (clearBoardBtn) clearBoardBtn.classList.add('hidden');
                opts.onEditModeChange?.(false);
            }
        }

        function syncOpeningCaches(board) {
            if (!syncLiveOpening || ps.replayMode) return;
            const preGame = !ps.gameStarted && (ps.numberOfHands || 1) <= 1;
            if (preGame) {
                ps.liveOpeningBoard = deepCopy(board);
                if (!Array.isArray(ps.liveReplayBoards) || ps.liveReplayBoards.length === 0) {
                    ps.liveReplayBoards = [deepCopy(board)];
                    ps.liveReplayMarkers = [[]];
                    ps.liveReplayStepPlayers = [0];
                    ps.liveViewStep = 0;
                } else {
                    const i = Math.min(ps.liveViewStep, ps.liveReplayBoards.length - 1);
                    ps.liveReplayBoards[i] = deepCopy(board);
                }
            } else if (Array.isArray(ps.liveReplayBoards) && ps.liveReplayBoards.length > 0) {
                const i = Math.min(ps.liveViewStep, ps.liveReplayBoards.length - 1);
                ps.liveReplayBoards[i] = deepCopy(board);
            }
        }

        function resolveEditWs() {
            if (typeof opts.getWs === 'function') {
                try {
                    const w = opts.getWs();
                    if (w && w.readyState === 1) return w;
                } catch (e) { /* ignore */ }
            }
            if (ps && ps.ws && ps.ws.readyState === 1) return ps.ws;
            return null;
        }

        function sendEditBoardToServer(board) {
            const locked = !!(ps.gameOver || ps.gameStarted || ps.matchStarted
                || (ps.matchTime && ps.matchTime.settings));
            if (locked) return false;
            if (typeof opts.sendBoard === 'function') {
                opts.sendBoard(board);
                return true;
            }
            const w = resolveEditWs();
            if (!w) return false;
            const msg = { type: 'editBoard', board };
            if (edgeDraft !== null) msg[editEdges.field] = edgeDraft;
            w.send(JSON.stringify(msg));
            return true;
        }

        /**
         * 将本地编辑一次性提交服务器（供其它客户端同步）。
         * @param {boolean} [force=false] 结束编辑时强制提交当前棋盘（不依赖 editDirty）
         */
        function commitEditToServer(force) {
            if (!force && !ps.editDirty) return;
            let board = deepCopy(currentBoard());
            // 编辑缓存比当前盘更完整时以缓存为准（同步曾冲掉 ps.board）
            if (ps._editLocalBoard != null
                && countPlayerStones(ps._editLocalBoard) > countPlayerStones(board)) {
                board = deepCopy(ps._editLocalBoard);
            }
            writeBoard(board);
            ps.liveOpeningBoard = deepCopy(board);
            ps.liveReplayBoards = [deepCopy(board)];
            ps.liveReplayMarkers = [[]];
            ps.liveReplayStepPlayers = [0];
            ps.liveViewStep = 0;
            ps.liveFollowLatest = true;
            ps._editCommitSnapshot = deepCopy(board);
            ps._editCommitPending = true;
            if (typeof opts.onCommitEdit === 'function') {
                try { opts.onCommitEdit(deepCopy(board)); } catch (e) { /* ignore */ }
            }
            sendEditBoardToServer(board);
            ps.editDirty = false;
            ps._editLocalBoard = deepCopy(board);
            if (typeof opts.drawBoard === 'function') opts.drawBoard();
        }

        /** 同步后若提交快照比当前盘更「有子」，恢复本地显示；远端已跟上则丢弃快照 */
        function ensureCommitSnapshotVisible() {
            const snap = ps._editCommitSnapshot;
            if (!snap || ps.editModeEnabled) return;
            const snapN = countPlayerStones(snap);
            const cur = currentBoard();
            const curN = countPlayerStones(cur);
            if (snapN > curN) {
                writeBoard(deepCopy(snap));
                ps.liveOpeningBoard = deepCopy(snap);
                ps.liveReplayBoards = [deepCopy(snap)];
                ps.liveReplayMarkers = [[]];
                ps.liveReplayStepPlayers = [0];
                ps.liveViewStep = 0;
                ps.liveFollowLatest = true;
                if (typeof opts.onCommitEdit === 'function') {
                    try { opts.onCommitEdit(deepCopy(snap)); } catch (e) { /* ignore */ }
                }
                if (typeof opts.drawBoard === 'function') opts.drawBoard();
                return;
            }
            if (snapN > 0 && curN >= snapN) {
                ps._editCommitPending = false;
                ps._editCommitSnapshot = null;
            }
        }

        /** 收到 editBoardAccepted：远端局面已带上提交的子则清除本地快照 */
        function noteEditBoardAccepted(state) {
            const remote = pickRichestBoard(state && state.initialBoard, state && state.board);
            const remoteN = countPlayerStones(remote);
            const snapN = countPlayerStones(ps._editCommitSnapshot);
            if (remoteN >= snapN) {
                ps._editCommitPending = false;
                ps._editCommitSnapshot = null;
            }
        }

        function applyEditChange(newBoard) {
            writeBoard(newBoard);
            const board = currentBoard();
            ps._editLocalBoard = deepCopy(board);
            ps.editDirty = true;
            syncOpeningCaches(board);
            if (typeof opts.onEditApplied === 'function') opts.onEditApplied(board);
            if (typeof opts.drawBoard === 'function') opts.drawBoard();
            // 编辑中不同步服务器；关闭编辑勾选时再 commitEditToServer
        }

        function toolValue() {
            return resolveEditToolCellValue(ps.editTool, toolValueMap);
        }

        /** 远程 sync 后若仍在编辑，恢复本地未提交局面，避免闪一下被冲掉 */
        function restoreLocalEditAfterSync() {
            if (!ps.editModeEnabled || ps._editLocalBoard == null) return;
            if (edgeDraft !== null) editEdges.write(edgeDraft);
            writeBoard(deepCopy(ps._editLocalBoard));
            syncOpeningCaches(ps._editLocalBoard);
            if (typeof opts.drawBoard === 'function') opts.drawBoard();
        }

        const editModeCheckbox = document.getElementById('editModeCheckbox');
        const editToolSelect = document.getElementById('editToolSelect');
        const clearBoardBtn = document.getElementById('clearBoardBtn');
        if (editModeCheckbox) {
            editModeCheckbox.addEventListener('change', () => {
                if (ps._suppressEditCheckboxChange) return;
                const on = !!editModeCheckbox.checked;
                const hadHover = clearEditHover();
                if (on) {
                    ps.editModeEnabled = true;
                    edgesBeforeEdit = editEdges ? editEdges.read() : null;
                    ps.editDirty = false;
                    ps._editLocalBoard = deepCopy(currentBoard());
                    // 编辑前的状态快照，供「取消」按钮还原
                    ps._editPreState = deepCopy(currentBoard());
                    if (editToolSelect) editToolSelect.classList.remove('hidden');
                    if (clearBoardBtn) clearBoardBtn.classList.remove('hidden');
                } else {
                    // 关闭编辑 = 编辑完成 → 强制提交当前棋盘（即使 dirty 标记丢失）
                    commitEditToServer(true);
                    edgeDraft = null;
                    edgesBeforeEdit = null;
                    ps.editModeEnabled = false;
                    if (editToolSelect) editToolSelect.classList.add('hidden');
                    if (clearBoardBtn) clearBoardBtn.classList.add('hidden');
                }
                opts.onEditModeChange?.(on);
                if (hadHover) opts.drawBoard?.();
            });
        }
        if (editToolSelect) {
            editToolSelect.addEventListener('change', () => {
                ps.editTool = editToolSelect.value;
                ps.editEdgeTool = !!editEdges?.tools.includes(ps.editTool);
                ps.hoverEditEdge = null;
                if (typeof opts.drawBoard === 'function') opts.drawBoard();
            });
        }
        if (clearBoardBtn) {
            clearBoardBtn.addEventListener('click', () => {
                if (editEdges && ps.editModeEnabled) {
                    const emptyEdges = [];
                    editEdges.write(emptyEdges);
                    edgeDraft = emptyEdges;
                    ps.hoverEditEdge = null;
                }
                const emptyVal = Object.prototype.hasOwnProperty.call(toolValueMap, 'empty')
                    ? toolValueMap['empty'] : 0;
                if (typeof opts.emptyBoard === 'function') applyEditChange(opts.emptyBoard());
                else if (mode === 'flat') {
                    const n = currentBoard().length;
                    applyEditChange(Array(n).fill(emptyVal));
                } else {
                    const n = ps.BOARD_SIZE || ps.boardSize || currentBoard().length;
                    applyEditChange(Array(n).fill(null).map(() => Array(n).fill(emptyVal)));
                }
            });
        }

        // 确定/取消按钮：仅在编辑开启时显示（显隐跟随清空按钮，覆盖各棋类插件的所有显隐点）
        const confirmEditBtn = document.getElementById('confirmEditBtn');
        const cancelEditBtn = document.getElementById('cancelEditBtn');
        const syncEditActionBtns = () => {
            if (!clearBoardBtn) return;
            const hidden = clearBoardBtn.classList.contains('hidden');
            if (confirmEditBtn) confirmEditBtn.classList.toggle('hidden', hidden);
            if (cancelEditBtn) cancelEditBtn.classList.toggle('hidden', hidden);
        };
        syncEditActionBtns();
        if (typeof MutationObserver !== 'undefined' && clearBoardBtn) {
            new MutationObserver(syncEditActionBtns).observe(clearBoardBtn, { attributes: true, attributeFilter: ['class'] });
        }
        if (confirmEditBtn) {
            confirmEditBtn.addEventListener('click', () => {
                if (!editModeCheckbox || !editModeCheckbox.checked) return;
                // 与取消勾选编辑框一致：提交当前编辑并退出编辑
                editModeCheckbox.checked = false;
                editModeCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
            });
        }
        if (cancelEditBtn) {
            cancelEditBtn.addEventListener('click', () => {
                if (!editModeCheckbox || !editModeCheckbox.checked) return;
                // 取消本次编辑：还原为编辑前的状态，再走退出提交（提交的即还原后的盘）
                const restore = ps._editPreState != null ? deepCopy(ps._editPreState) : deepCopy(currentBoard());
                if (edgeDraft !== null) {
                    editEdges.write(edgesBeforeEdit);
                    edgeDraft = null;
                }
                writeBoard(restore);
                if (opts.onCancelEdit) {
                    api.clearEditModeUi();
                    opts.onCancelEdit();
                    return;
                }
                ps._editLocalBoard = deepCopy(restore);
                syncOpeningCaches(restore);
                if (typeof opts.drawBoard === 'function') opts.drawBoard();
                editModeCheckbox.checked = false;
                editModeCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
            });
        }

        function editSamples(canvas, samples, visited, erase) {
            if (!erase && ps.editEdgeTool) {
                const current = editEdges.read();
                let next = current;
                for (const [x, y] of samples) {
                    const edge = opts.pickEdgeAtClient(x, y, canvas);
                    if (!edge) continue;
                    const key = edge.join(',');
                    if (visited.has(key)) continue;
                    visited.add(key);
                    next = editEdges.change(ps.editTool, edge, next) || next;
                }
                if (next === current) return;
                try {
                    editEdges.write(next);
                } catch (error) {
                    global.qiAlert(error.message);
                    return;
                }
                edgeDraft = next;
                ps.hoverEditEdge = null;
                ps.editDirty = true;
                opts.drawBoard();
                return;
            }
            const board = currentBoard();
            let next = board;
            const v = erase ? toolValueMap.empty : toolValue();
            for (const [x, y] of samples) {
                const hit = opts.pickAtClient(x, y, canvas);
                if (!hit) continue;
                if (mode === 'flat') {
                    const i = hit.index ?? hit.v;
                    if (i == null || i < 0 || i >= next.length || next[i] === v) continue;
                    if (opts.isEditableIndex && !opts.isEditableIndex(i)) continue;
                    if (next === board) next = deepCopy(board);
                    next[i] = v;
                } else {
                    const { row, col } = hit;
                    if (row == null || col == null || col < 0 || !next[row] || col >= next[row].length
                        || next[row][col] === v) continue;
                    if (opts.isEditableCell && !opts.isEditableCell(row, col)) continue;
                    if (next === board) next = deepCopy(board);
                    next[row][col] = v;
                }
            }
            if (next !== board) {
                ps.isHoverValid = false;
                applyEditChange(next);
            }
        }

        for (const canvas of canvases) {
            // 编辑中未入座/非己方回合时，公共 hoverPreview 也要能画：同步 hover 坐标并重绘
            canvas.addEventListener('mousemove', (e) => {
                if (!ps.editModeEnabled) return;
                if (ps.editEdgeTool) {
                    const edge = e.buttons ? null : opts.pickEdgeAtClient(e.clientX, e.clientY, canvas);
                    const previous = ps.hoverEditEdge || null;
                    if (edge ? edge.every((part, i) => part === previous?.[i]) : !previous) return;
                    ps.hoverEditEdge = edge;
                    opts.drawBoard();
                    return;
                }
                if (typeof opts.pickAtClient !== 'function') return;
                const hit = opts.pickAtClient(e.clientX, e.clientY, canvas);
                const row = mode === 'flat' ? (hit?.index ?? hit?.v) : hit?.row;
                const col = mode === 'flat' ? 0 : hit?.col;
                const hasPoint = Number.isInteger(row) && row >= 0 && Number.isInteger(col) && col >= 0;
                const editable = hasPoint && (mode === 'flat'
                    ? !opts.isEditableIndex || opts.isEditableIndex(row)
                    : !opts.isEditableCell || opts.isEditableCell(row, col));
                if (!editable) {
                    if (clearEditHover()) opts.drawBoard?.();
                    return;
                }
                if (ps.hoverRow === row && ps.hoverCol === col && ps.isHoverValid) return;
                ps.hoverRow = row;
                ps.hoverCol = col;
                ps.isHoverValid = true;
                opts.drawBoard?.();
            });
            canvas.addEventListener('mouseleave', () => {
                if (ps.editModeEnabled && clearEditHover()) opts.drawBoard?.();
            });
            bindBoardEditDrag(canvas, {
                isEditing: () => ps.editModeEnabled,
                sampleSpacing(rect) {
                    const board = currentBoard();
                    const size = ps.BOARD_SIZE || ps.boardSize || Math.max(board.length, board[0]?.length || 0);
                    return Math.max(0.5, Math.min(4, Math.min(rect.width, rect.height) / (5 * size * (ps.viewZoom || 1))));
                },
                apply: (samples, visited, erase) => editSamples(canvas, samples, visited, erase)
            });
        }

        const api = {
            updateEditModeUI,
            isEditModeActive: () => !!ps.editModeEnabled,
            applyEditChange,
            commitEditToServer,
            restoreLocalEditAfterSync,
            ensureCommitSnapshotVisible,
            noteEditBoardAccepted,
            noteServerEdges(edges) {
                if (Array.isArray(edges)) edgesBeforeEdit = edges;
            },
            clearEditModeUi() {
                // 强制退出不提交（新局等）
                ps.editModeEnabled = false;
                clearEditHover();
                edgeDraft = null;
                edgesBeforeEdit = null;
                ps.editDirty = false;
                ps._editLocalBoard = null;
                ps._editPreState = null;
                ps._editCommitSnapshot = null;
                ps._editCommitPending = false;
                ps.liveOpeningBoard = null;
                ps._suppressEditCheckboxChange = true;
                if (editModeCheckbox) editModeCheckbox.checked = false;
                ps._suppressEditCheckboxChange = false;
                if (editToolSelect) editToolSelect.classList.add('hidden');
                if (clearBoardBtn) clearBoardBtn.classList.add('hidden');
                opts.onEditModeChange?.(false);
            },
            toolValueMap
        };
        // 供 newGameStarted / roomReset 统一清空（含独立 _editPs 的异形棋插件）
        global.QiBoardEditUi = global.QiBoardEditUi || {};
        global.QiBoardEditUi.clear = () => api.clearEditModeUi();
        return api;
    }

    function countGroupLiberties(board, row, col, boardSize) {
        const color = board[row][col];
        if (color === 0) return 0;
        const visited = Array(boardSize).fill().map(() => Array(boardSize).fill(false));
        const queue = [[row, col]];
        visited[row][col] = true;
        const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        const liberties = new Set();
        while (queue.length) {
            const [r, c] = queue.shift();
            for (const [dr, dc] of dirs) {
                const nr = r + dr;
                const nc = c + dc;
                if (nr < 0 || nr >= boardSize || nc < 0 || nc >= boardSize) continue;
                if (board[nr][nc] === 0) {
                    liberties.add(nr + ',' + nc);
                } else if (board[nr][nc] === color && !visited[nr][nc]) {
                    visited[nr][nc] = true;
                    queue.push([nr, nc]);
                }
            }
        }
        return liberties.size;
    }

    function hasLiberty(board, row, col, boardSize) {
        return countGroupLiberties(board, row, col, boardSize) > 0;
    }

    function removeGroup(board, row, col, color, boardSize) {
        const queue = [[row, col]];
        board[row][col] = 0;
        const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        while (queue.length) {
            const [r, c] = queue.shift();
            for (const [dr, dc] of dirs) {
                const nr = r + dr;
                const nc = c + dc;
                if (nr >= 0 && nr < boardSize && nc >= 0 && nc < boardSize && board[nr][nc] === color) {
                    board[nr][nc] = 0;
                    queue.push([nr, nc]);
                }
            }
        }
    }

    function tryPlaceStoneNLiberty(boardBefore, row, col, playerVal, boardSize, copyBoardFn, minLib = 1) {
        if (boardBefore[row][col] !== 0) return null;
        const newBoard = copyBoardFn(boardBefore);
        newBoard[row][col] = playerVal;

        const enemyColor = 3 - playerVal;
        const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        const checkedEnemy = new Set();

        for (const [dr, dc] of dirs) {
            const nr = row + dr;
            const nc = col + dc;
            if (nr >= 0 && nr < boardSize && nc >= 0 && nc < boardSize && newBoard[nr][nc] === enemyColor) {
                const key = `${nr},${nc}`;
                if (!checkedEnemy.has(key)) {
                    checkedEnemy.add(key);
                    if (countGroupLiberties(newBoard, nr, nc, boardSize) < minLib) {
                        removeGroup(newBoard, nr, nc, enemyColor, boardSize);
                    }
                }
            }
        }

        if (countGroupLiberties(newBoard, row, col, boardSize) < minLib) {
            removeGroup(newBoard, row, col, playerVal, boardSize);
        }

        return newBoard;
    }

    function isLibertySurroundedByOpponent(board, libertyRow, libertyCol, opponentColor, boardSize) {
        const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        for (const [dr, dc] of dirs) {
            const nr = libertyRow + dr;
            const nc = libertyCol + dc;
            if (nr >= 0 && nr < boardSize && nc >= 0 && nc < boardSize && board[nr][nc] === opponentColor) return true;
        }
        return false;
    }

    /**
     * Benson 无条件活（pass-alive）判定：四邻方格。
     * @returns {{ alive: boolean[][], territory: number[][] }}
     *   alive[r][c]=true 表示该子属于无条件活棋链；
     *   territory[r][c]∈{0,1,2} 表示该空点所在的"确定领地"归属（0=不定）。
     */
    function bensonAlive(board, boardSize) {
        const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        // 1) 棋链
        const chainOf = Array(boardSize).fill().map(() => Array(boardSize).fill(-1));
        const chains = [];
        for (let r = 0; r < boardSize; r++) {
            for (let c = 0; c < boardSize; c++) {
                const v = board[r][c];
                if ((v !== 1 && v !== 2) || chainOf[r][c] >= 0) continue;
                const id = chains.length;
                const stones = [[r, c]];
                chainOf[r][c] = id;
                const queue = [[r, c]];
                for (let qi = 0; qi < queue.length; qi++) {
                    const [rr, cc] = queue[qi];
                    for (const [dr, dc] of dirs) {
                        const nr = rr + dr, nc = cc + dc;
                        if (nr < 0 || nr >= boardSize || nc < 0 || nc >= boardSize) continue;
                        if (board[nr][nc] === v && chainOf[nr][nc] < 0) {
                            chainOf[nr][nc] = id;
                            stones.push([nr, nc]);
                            queue.push([nr, nc]);
                        }
                    }
                }
                chains.push({ color: v, stones });
            }
        }
        // 2) 空点区域与其邻接棋链
        const regionOf = Array(boardSize).fill().map(() => Array(boardSize).fill(-1));
        const regions = [];
        for (let r = 0; r < boardSize; r++) {
            for (let c = 0; c < boardSize; c++) {
                if (board[r][c] !== 0 || regionOf[r][c] >= 0) continue;
                const id = regions.length;
                const points = [[r, c]];
                const adj = new Set();
                regionOf[r][c] = id;
                const queue = [[r, c]];
                for (let qi = 0; qi < queue.length; qi++) {
                    const [rr, cc] = queue[qi];
                    for (const [dr, dc] of dirs) {
                        const nr = rr + dr, nc = cc + dc;
                        if (nr < 0 || nr >= boardSize || nc < 0 || nc >= boardSize) continue;
                        const nv = board[nr][nc];
                        if (nv === 0) {
                            if (regionOf[nr][nc] < 0) {
                                regionOf[nr][nc] = id;
                                points.push([nr, nc]);
                                queue.push([nr, nc]);
                            }
                        } else if (chainOf[nr][nc] >= 0) {
                            adj.add(chainOf[nr][nc]);
                        }
                    }
                }
                regions.push({ points, adj });
            }
        }
        const chainRegions = chains.map(() => new Set());
        regions.forEach((reg, ri) => { reg.adj.forEach((ci) => chainRegions[ci].add(ri)); });
        // 3) 最大不动点：先假设全部链存活，反复剔除"不足两个要害区域"的链
        //    （要害区域 = 其邻接的所有链当前均存活且同色）
        const alive = new Array(chains.length).fill(true);
        let changed = true;
        while (changed) {
            changed = false;
            for (let ci = 0; ci < chains.length; ci++) {
                if (!alive[ci]) continue;
                const color = chains[ci].color;
                let vital = 0;
                for (const ri of chainRegions[ci]) {
                    let ok = true;
                    for (const aj of regions[ri].adj) {
                        if (!alive[aj] || chains[aj].color !== color) { ok = false; break; }
                    }
                    if (ok && ++vital >= 2) break;
                }
                if (vital < 2) { alive[ci] = false; changed = true; }
            }
        }
        // 4) 输出：活棋格与确定领地
        const aliveGrid = Array(boardSize).fill().map(() => Array(boardSize).fill(false));
        chains.forEach((ch, ci) => {
            if (!alive[ci]) return;
            for (const [r, c] of ch.stones) aliveGrid[r][c] = true;
        });
        const territory = Array(boardSize).fill().map(() => Array(boardSize).fill(0));
        for (const reg of regions) {
            if (!reg.adj.size) continue;
            let owner = 0;
            let ok = true;
            for (const aj of reg.adj) {
                if (!alive[aj]) { ok = false; break; }
                const c = chains[aj].color;
                if (owner === 0) owner = c;
                else if (owner !== c) { ok = false; break; }
            }
            if (ok && owner) {
                for (const [r, c] of reg.points) territory[r][c] = owner;
            }
        }
        return { alive: aliveGrid, territory };
    }

function bensonCoreGrid(opts) {
    const width = opts.width, height = opts.height;
    const getNeighbors = opts.getNeighbors, isValid = opts.isValid, get = opts.get;
    const nb = Array(height).fill().map(() => Array(width).fill(null));
    for (let r = 0; r < height; r++) {
        for (let c = 0; c < width; c++) {
            if (!isValid(r, c)) continue;
            nb[r][c] = getNeighbors(r, c).filter((p) =>
                p[0] >= 0 && p[0] < height && p[1] >= 0 && p[1] < width && isValid(p[0], p[1]));
        }
    }
    const chainOf = Array(height).fill().map(() => Array(width).fill(-1));
    const chains = [];
    for (let r = 0; r < height; r++) {
        for (let c = 0; c < width; c++) {
            if (!nb[r][c]) continue;
            const v = get(r, c);
            if ((v !== 1 && v !== 2) || chainOf[r][c] >= 0) continue;
            const id = chains.length;
            const stones = [[r, c]];
            chainOf[r][c] = id;
            const queue = [[r, c]];
            for (let qi = 0; qi < queue.length; qi++) {
                const rr = queue[qi][0], cc = queue[qi][1];
                for (const p of nb[rr][cc]) {
                    const nr = p[0], nc = p[1];
                    if (get(nr, nc) === v && chainOf[nr][nc] < 0) {
                        chainOf[nr][nc] = id;
                        stones.push([nr, nc]);
                        queue.push([nr, nc]);
                    }
                }
            }
            chains.push({ color: v, stones });
        }
    }
    const regionOf = Array(height).fill().map(() => Array(width).fill(-1));
    const regions = [];
    for (let r = 0; r < height; r++) {
        for (let c = 0; c < width; c++) {
            if (!nb[r][c] || get(r, c) !== 0 || regionOf[r][c] >= 0) continue;
            const id = regions.length;
            const points = [[r, c]];
            const adj = new Set();
            regionOf[r][c] = id;
            const queue = [[r, c]];
            for (let qi = 0; qi < queue.length; qi++) {
                const rr = queue[qi][0], cc = queue[qi][1];
                for (const p of nb[rr][cc]) {
                    const nr = p[0], nc = p[1];
                    const nv = get(nr, nc);
                    if (nv === 0) {
                        if (regionOf[nr][nc] < 0) {
                            regionOf[nr][nc] = id;
                            points.push([nr, nc]);
                            queue.push([nr, nc]);
                        }
                    } else if (chainOf[nr][nc] >= 0) {
                        adj.add(chainOf[nr][nc]);
                    }
                }
            }
            regions.push({ points, adj });
        }
    }
    const chainRegions = chains.map(() => new Set());
    regions.forEach((reg, ri) => { reg.adj.forEach((ci) => chainRegions[ci].add(ri)); });
    // 最大不动点：先全部存活，反复剔除不足两个要害区域（邻接链均存活且同色）的链
    const alive = new Array(chains.length).fill(true);
    let changed = true;
    while (changed) {
        changed = false;
        for (let ci = 0; ci < chains.length; ci++) {
            if (!alive[ci]) continue;
            const color = chains[ci].color;
            let vital = 0;
            for (const ri of chainRegions[ci]) {
                let ok = true;
                for (const aj of regions[ri].adj) {
                    if (!alive[aj] || chains[aj].color !== color) { ok = false; break; }
                }
                if (ok && ++vital >= 2) break;
            }
            if (vital < 2) { alive[ci] = false; changed = true; }
        }
    }
    const aliveGrid = Array(height).fill().map(() => Array(width).fill(false));
    chains.forEach((ch, ci) => {
        if (!alive[ci]) return;
        for (const p of ch.stones) aliveGrid[p[0]][p[1]] = true;
    });
    const territory = Array(height).fill().map(() => Array(width).fill(0));
    for (const reg of regions) {
        if (!reg.adj.size) continue;
        let owner = 0;
        let ok = true;
        for (const aj of reg.adj) {
            if (!alive[aj]) { ok = false; break; }
            const cc2 = chains[aj].color;
            if (owner === 0) owner = cc2;
            else if (owner !== cc2) { ok = false; break; }
        }
        if (ok && owner) {
            for (const p of reg.points) territory[p[0]][p[1]] = owner;
        }
    }
    return { alive: aliveGrid, territory };
}

/**
 * Benson 无条件活（通用扁平图版）。
 * opts: { n, neighbors(id)->number[], get(id)->0/1/2 }
 * @returns {{ alive: boolean[], territory: number[] }}
 */
function bensonCoreGraph(opts) {
    const n = opts.n, neighbors = opts.neighbors, get = opts.get;
    const nb = new Array(n).fill(null);
    for (let i = 0; i < n; i++) {
        nb[i] = (neighbors(i) || []).filter((j) => Number.isInteger(j) && j >= 0 && j < n);
    }
    const chainOf = new Array(n).fill(-1);
    const chains = [];
    for (let i = 0; i < n; i++) {
        const v = get(i);
        if ((v !== 1 && v !== 2) || chainOf[i] >= 0) continue;
        const id = chains.length;
        const stones = [i];
        chainOf[i] = id;
        const queue = [i];
        for (let qi = 0; qi < queue.length; qi++) {
            for (const j of nb[queue[qi]]) {
                if (get(j) === v && chainOf[j] < 0) {
                    chainOf[j] = id;
                    stones.push(j);
                    queue.push(j);
                }
            }
        }
        chains.push({ color: v, stones });
    }
    const regionOf = new Array(n).fill(-1);
    const regions = [];
    for (let i = 0; i < n; i++) {
        if (get(i) !== 0 || regionOf[i] >= 0) continue;
        const id = regions.length;
        const points = [i];
        const adj = new Set();
        regionOf[i] = id;
        const queue = [i];
        for (let qi = 0; qi < queue.length; qi++) {
            for (const j of nb[queue[qi]]) {
                const nv = get(j);
                if (nv === 0) {
                    if (regionOf[j] < 0) {
                        regionOf[j] = id;
                        points.push(j);
                        queue.push(j);
                    }
                } else if (chainOf[j] >= 0) {
                    adj.add(chainOf[j]);
                }
            }
        }
        regions.push({ points, adj });
    }
    const chainRegions = chains.map(() => new Set());
    regions.forEach((reg, ri) => { reg.adj.forEach((ci) => chainRegions[ci].add(ri)); });
    const alive = new Array(chains.length).fill(true);
    let changed = true;
    while (changed) {
        changed = false;
        for (let ci = 0; ci < chains.length; ci++) {
            if (!alive[ci]) continue;
            const color = chains[ci].color;
            let vital = 0;
            for (const ri of chainRegions[ci]) {
                let ok = true;
                for (const aj of regions[ri].adj) {
                    if (!alive[aj] || chains[aj].color !== color) { ok = false; break; }
                }
                if (ok && ++vital >= 2) break;
            }
            if (vital < 2) { alive[ci] = false; changed = true; }
        }
    }
    const aliveArr = new Array(n).fill(false);
    chains.forEach((ch, ci) => { if (alive[ci]) for (const i of ch.stones) aliveArr[i] = true; });
    const territory = new Array(n).fill(0);
    for (const reg of regions) {
        if (!reg.adj.size) continue;
        let owner = 0;
        let ok = true;
        for (const aj of reg.adj) {
            if (!alive[aj]) { ok = false; break; }
            const cc2 = chains[aj].color;
            if (owner === 0) owner = cc2;
            else if (owner !== cc2) { ok = false; break; }
        }
        if (ok && owner) for (const i of reg.points) territory[i] = owner;
    }
    return { alive: aliveArr, territory };
}

    /** 通用入口：供插件传入自定义邻接/有效点（网格图、带洞、桥等） */
    function bensonAliveGrid(opts) {
        return bensonCoreGrid(opts);
    }

    /** 通用入口：扁平顶点图 */
    function bensonAliveGraph(opts) {
        return bensonCoreGraph(opts);
    }

    /** Benson 无条件活（带洞方格版） */
    function bensonAliveWithHoles(board, boardSize, isHole) {
        return bensonCoreGrid({
            width: boardSize,
            height: boardSize,
            getNeighbors: function (r, c) { return [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]; },
            isValid: function (r, c) { return !isHole(r, c); },
            get: function (r, c) { return board[r][c]; }
        });
    }

    function removeDeadAndDying(srcBoard, boardSize, copyBoardFn, maxWeakLiberties = 2) {
        let boardCopy = copyBoardFn(srcBoard);
        let changed = true;
        while (changed) {
            changed = false;
            const visited = Array(boardSize).fill().map(() => Array(boardSize).fill(false));
            for (let r = 0; r < boardSize; r++) {
                for (let c = 0; c < boardSize; c++) {
                    const val = boardCopy[r][c];
                    if ((val === 1 || val === 2) && !visited[r][c]) {
                        const color = val;
                        const queue = [[r, c]];
                        visited[r][c] = true;
                        const stones = [[r, c]];
                        const liberties = new Set();
                        let idx = 0;
                        const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
                        while (idx < queue.length) {
                            const [rr, cc] = queue[idx++];
                            for (const [dr, dc] of dirs) {
                                const nr = rr + dr;
                                const nc = cc + dc;
                                if (nr < 0 || nr >= boardSize || nc < 0 || nc >= boardSize) continue;
                                if (boardCopy[nr][nc] === 0) liberties.add(nr + ',' + nc);
                                else if (boardCopy[nr][nc] === color && !visited[nr][nc]) {
                                    visited[nr][nc] = true;
                                    queue.push([nr, nc]);
                                    stones.push([nr, nc]);
                                }
                            }
                        }
                        if (liberties.size === 0) {
                            for (const [rr, cc] of stones) boardCopy[rr][cc] = 0;
                            changed = true;
                            continue;
                        }
                        if (liberties.size <= maxWeakLiberties) {
                            let allControlled = true;
                            for (const lib of liberties) {
                                const [lr, lc] = lib.split(',').map(Number);
                                if (!isLibertySurroundedByOpponent(boardCopy, lr, lc, 3 - color, boardSize)) {
                                    allControlled = false;
                                    break;
                                }
                            }
                            if (allControlled) {
                                for (const [rr, cc] of stones) boardCopy[rr][cc] = 0;
                                changed = true;
                            }
                        }
                    }
                }
            }
        }
        return boardCopy;
    }

    function assignNearestWeiqiTerritory(cells, getNeighbors) {
        // Search from the stones on the reversed graph to find the distance from each point to a stone.
        const incoming = Array.from(cells, () => []);
        for (let from = 0; from < cells.length; from++) {
            for (const to of getNeighbors(from)) incoming[to].push(from);
        }

        function distancesTo(color) {
            const unreachable = cells.length;
            const distances = new Int32Array(cells.length).fill(unreachable);
            const queue = [];
            for (let point = 0; point < cells.length; point++) {
                if (cells[point] === color) {
                    distances[point] = 0;
                    queue.push(point);
                }
            }
            for (let head = 0; head < queue.length; head++) {
                const point = queue[head];
                for (const previous of incoming[point]) {
                    if (distances[previous] !== unreachable) continue;
                    distances[previous] = distances[point] + 1;
                    queue.push(previous);
                }
            }
            return distances;
        }

        const black = distancesTo(1);
        const white = distancesTo(2);
        return Array.from(cells, (value, i) => {
            if (value !== 0) return 0;
            if (black[i] < white[i]) return 1;
            if (white[i] < black[i]) return 2;
            return 3;
        });
    }

    function squareTerritoryNeighbors(size) {
        const offsets = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        return (row, col) => offsets.map(([dr, dc]) => [row + dr, col + dc])
            .filter(([r, c]) => r >= 0 && r < size && c >= 0 && c < size);
    }

    function assignTerritoryWithRange(liveBoard, boardSize, options = {}) {
        return assignTerritoryWithRangeGrid(liveBoard, boardSize, boardSize,
            squareTerritoryNeighbors(boardSize), () => true, { passCell: options.isPassable });
    }

    function computeScore(liveBoard, territory, boardSize) {
        let blackStones = 0;
        let whiteStones = 0;
        let blackTerritory = 0;
        let whiteTerritory = 0;
        let publicTerritory = 0;
        for (let r = 0; r < boardSize; r++) {
            for (let c = 0; c < boardSize; c++) {
                if (liveBoard[r][c] === 1) blackStones++;
                else if (liveBoard[r][c] === 2) whiteStones++;
                else if (liveBoard[r][c] === 0) {
                    if (territory[r][c] === 1) blackTerritory++;
                    else if (territory[r][c] === 2) whiteTerritory++;
                    else if (territory[r][c] === 3) publicTerritory++;
                }
            }
        }
        const blackTotal = blackStones + blackTerritory + publicTerritory / 2;
        const whiteTotal = whiteStones + whiteTerritory + publicTerritory / 2;
        return { blackTotal, whiteTotal };
    }

    function removeDeadAndDyingWithHoles(srcBoard, boardSize, copyBoardFn, isHole, maxWeakLiberties = 2) {
        let boardCopy = copyBoardFn(srcBoard);
        const isLibertyCell = (r, c) =>
            r >= 0 && r < boardSize && c >= 0 && c < boardSize &&
            boardCopy[r][c] === 0 && !isHole(r, c);
        let changed = true;
        while (changed) {
            changed = false;
            const visited = Array(boardSize).fill().map(() => Array(boardSize).fill(false));
            for (let r = 0; r < boardSize; r++) {
                for (let c = 0; c < boardSize; c++) {
                    const val = boardCopy[r][c];
                    if ((val === 1 || val === 2) && !visited[r][c]) {
                        const color = val;
                        const queue = [[r, c]];
                        visited[r][c] = true;
                        const stones = [[r, c]];
                        const liberties = new Set();
                        let idx = 0;
                        const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
                        while (idx < queue.length) {
                            const [rr, cc] = queue[idx++];
                            for (const [dr, dc] of dirs) {
                                const nr = rr + dr;
                                const nc = cc + dc;
                                if (nr < 0 || nr >= boardSize || nc < 0 || nc >= boardSize) continue;
                                if (isLibertyCell(nr, nc)) liberties.add(nr + ',' + nc);
                                else if (boardCopy[nr][nc] === color && !visited[nr][nc]) {
                                    visited[nr][nc] = true;
                                    queue.push([nr, nc]);
                                    stones.push([nr, nc]);
                                }
                            }
                        }
                        if (liberties.size === 0) {
                            for (const [rr, cc] of stones) boardCopy[rr][cc] = 0;
                            changed = true;
                            continue;
                        }
                        if (liberties.size <= maxWeakLiberties) {
                            let allControlled = true;
                            for (const lib of liberties) {
                                const [lr, lc] = lib.split(',').map(Number);
                                if (!isLibertySurroundedByOpponent(boardCopy, lr, lc, 3 - color, boardSize)) {
                                    allControlled = false;
                                    break;
                                }
                            }
                            if (allControlled) {
                                for (const [rr, cc] of stones) boardCopy[rr][cc] = 0;
                                changed = true;
                            }
                        }
                    }
                }
            }
        }
        return boardCopy;
    }

    function assignTerritoryWithRangeWithHoles(liveBoard, boardSize, isHole) {
        return assignTerritoryWithRangeGrid(liveBoard, boardSize, boardSize,
            squareTerritoryNeighbors(boardSize), (r, c) => !isHole(r, c), { passCell: () => true });
    }

    function computeScoreWithHoles(liveBoard, territory, boardSize, isHole) {
        let blackStones = 0;
        let whiteStones = 0;
        let blackTerritory = 0;
        let whiteTerritory = 0;
        let publicTerritory = 0;
        for (let r = 0; r < boardSize; r++) {
            for (let c = 0; c < boardSize; c++) {
                if (liveBoard[r][c] === 1) blackStones++;
                else if (liveBoard[r][c] === 2) whiteStones++;
                else if (liveBoard[r][c] === 0 && !isHole(r, c)) {
                    if (territory[r][c] === 1) blackTerritory++;
                    else if (territory[r][c] === 2) whiteTerritory++;
                    else if (territory[r][c] === 3) publicTerritory++;
                }
            }
        }
        const blackTotal = blackStones + blackTerritory + publicTerritory / 2;
        const whiteTotal = whiteStones + whiteTerritory + publicTerritory / 2;
        return { blackTotal, whiteTotal };
    }

    function applyInitialPositionCompact(board, boardSize, initialPosition, opts) {
        if (!initialPosition || !Array.isArray(initialPosition)) return;
        for (const s of initialPosition) {
            if (typeof s !== 'string' || s.length < 3) continue;
            const prefix = s[0];
            if (prefix !== 'B' && prefix !== 'W' && prefix !== 'N' && prefix !== 'H' && prefix !== 'I' && prefix !== 'M' && prefix !== 'J' && opts?.extraValues?.[prefix] == null) continue;
            const comma = s.indexOf(',');
            if (comma <= 1) continue;
            const r = parseInt(s.slice(1, comma), 10);
            const c = parseInt(s.slice(comma + 1), 10);
            if (!Number.isInteger(r) || !Number.isInteger(c)) continue;
            if (r < 0 || r >= boardSize || c < 0 || c >= boardSize) continue;
            if (prefix === 'B') board[r][c] = 1;
            else if (prefix === 'W') board[r][c] = 2;
            else if (prefix === 'N') board[r][c] = 10000;
            else if (prefix === 'H') board[r][c] = -1;
            else if (prefix === 'I') board[r][c] = -2;
            else if (prefix === 'M') board[r][c] = -3;
            else if (prefix === 'J') board[r][c] = -4;
            else board[r][c] = opts.extraValues[prefix];
        }
    }

    function buildReplayFromImportData(data, tryPlaceStone, deepCopyBoard, createEmptyBoard, opts) {
        let curBoard = createEmptyBoard();
        const boardSize = curBoard.length;
        if (data.initialPosition && Array.isArray(data.initialPosition)) {
            // 掩码盘（异形棋盘）按棋种给出的有效点判定落子，否则列号 ≥ 行数的开局点会被丢掉
            const isValid = (opts && typeof opts.isValid === 'function') ? opts.isValid : undefined;
            applyInitialPositionCompact(curBoard, boardSize, data.initialPosition, isValid ? { isValid } : undefined);
        }
        const replayBoards = [deepCopyBoard(curBoard)];
        const replayMarkers = [[]];
        const replayStepPlayers = [0];

        for (const move of (data.moves || [])) {
            const playerVal = slotColorValue(null, move.player);
            // 内奸只改变棋子归属，着手方仍用于回放行棋顺序和试下起始执方。
            const stoneVal = move.traitor === true ? 3 - playerVal : playerVal;
            replayStepPlayers.push(playerVal);
            if (move.type === 'move') {
                const newBoard = tryPlaceStone(curBoard, move.row, move.col, stoneVal);
                if (newBoard) curBoard = newBoard;
                replayBoards.push(deepCopyBoard(curBoard));
                replayMarkers.push((newBoard && newBoard.moveMarkers) || [{ row: move.row, col: move.col, color: stoneVal }]);
            } else if (move.type === 'pass') {
                replayBoards.push(deepCopyBoard(curBoard));
                replayMarkers.push([]);
            }
        }

        return {
            replayBoards,
            replayMarkers,
            replayStepPlayers,
            replayTotalSteps: replayBoards.length - 1
        };
    }

    /**
     * 座位 → 棋子颜色值（1 黑 / 2 白）。
     * 默认约定 player1 执黑；白先棋种（国际象棋等）在 opts.slotColor 里给出自己的换算。
     */
    function slotColorValue(opts, slot) {
        if (opts && typeof opts.slotColor === 'function') {
            try {
                const v = opts.slotColor(slot);
                if (v === 1 || v === 2) return v;
            } catch (_) { /* ignore */ }
        }
        return slot === 'player1' ? 1 : 2;
    }

    function rebuildLiveReplayFromMoveCoords(moveCoords, tryPlaceStone, deepCopyBoard, createEmptyBoard) {
        let curBoard = createEmptyBoard();
        const liveReplayBoards = [deepCopyBoard(curBoard)];
        const liveReplayMarkers = [[]];
        const liveReplayStepPlayers = [0];
        for (const move of (moveCoords || [])) {
            const playerVal = slotColorValue(null, move.player);
            const stoneVal = move.traitor === true ? 3 - playerVal : playerVal;
            liveReplayStepPlayers.push(playerVal);
            if (move.type === 'move') {
                const newBoard = tryPlaceStone(curBoard, move.row, move.col, stoneVal);
                if (newBoard) curBoard = newBoard;
                liveReplayBoards.push(deepCopyBoard(curBoard));
                liveReplayMarkers.push((newBoard && newBoard.moveMarkers) || [{ row: move.row, col: move.col, color: stoneVal }]);
            } else if (move.type === 'pass') {
                liveReplayBoards.push(deepCopyBoard(curBoard));
                liveReplayMarkers.push([]);
            }
        }
        return { liveReplayBoards, liveReplayMarkers, liveReplayStepPlayers };
    }

    /**
     * 增量版：liveReplayBoards 已同步到 startLen 手时，只对新的一手本地计算落子/提子。
     * 遇到不认识的着法类型返回 { ok: false }，调用方回退全量重建。
     */
    function applyLiveReplayIncrementalBoards(liveReplayBoards, liveReplayMarkers, liveReplayStepPlayers, moveCoords, tryPlaceStone, deepCopyBoard) {
        const startLen = liveReplayBoards.length - 1;
        const mcs = moveCoords || [];
        if (mcs.length <= startLen) return { ok: true };
        let curBoard = deepCopyBoard(liveReplayBoards[liveReplayBoards.length - 1]);
        for (let i = startLen; i < mcs.length; i++) {
            const move = mcs[i];
            const playerVal = slotColorValue(null, move.player);
            const stoneVal = move.traitor === true ? 3 - playerVal : playerVal;
            liveReplayStepPlayers.push(playerVal);
            if (move.type === 'move') {
                const newBoard = tryPlaceStone(curBoard, move.row, move.col, stoneVal);
                if (newBoard) curBoard = newBoard;
                liveReplayBoards.push(deepCopyBoard(curBoard));
                liveReplayMarkers.push((newBoard && newBoard.moveMarkers) || [{ row: move.row, col: move.col, color: stoneVal }]);
            } else if (move.type === 'pass') {
                liveReplayBoards.push(deepCopyBoard(curBoard));
                liveReplayMarkers.push([]);
            } else {
                return { ok: false };
            }
        }
        return { ok: true };
    }

    /**
     * 试下开始时的行棋方：直播/回放当前局面的下一手，而非一律黑棋。
     * stepPlayers[step] 表示该步落子方；下一手为 3 - stepPlayers[step]。
     */
    function resolveTryPlaySideToMove(opts) {
        const fromLive = !!opts.fromLive;
        const currentPlayer = opts.currentPlayer;
        const stepPlayers = fromLive ? opts.liveReplayStepPlayers : opts.replayStepPlayers;
        const step = fromLive ? (opts.liveViewStep || 0) : (opts.replayStep || 0);
        const boardsLen = fromLive
            ? (opts.liveReplayBoardsLength || 0)
            : (opts.replayBoardsLength || 0);
        const total = Math.max(0, boardsLen - 1);
        if (step > 0 && stepPlayers && (stepPlayers[step] === 1 || stepPlayers[step] === 2)) {
            return 3 - stepPlayers[step];
        }
        // 直播跟最新的初始/当前局面：用服务器 currentPlayer（含白先等）
        if (fromLive && (currentPlayer === 1 || currentPlayer === 2) && step >= total) {
            return currentPlayer;
        }
        return 1;
    }

    function getHoleDisplayStyle() {
        return global.QiRoomPreferences?.getHoleStyle?.() || 'block';
    }

    function getHoleEditPreview(state) {
        if (state?.editModeEnabled && state.editTool === 'hole' && state.isHoverValid
            && state.hoverRow >= 0 && state.hoverCol >= 0) {
            return { row: state.hoverRow, col: state.hoverCol };
        }
        return null;
    }

    function traceGridWithoutHoles(path, size, padding, cellSize, breaksGrid) {
        for (let row = 0; row < size; row++) {
            const y = padding + (size - 1 - row) * cellSize;
            for (let col = 0; col < size; col++) {
                if (breaksGrid(row, col)) continue;
                const x = padding + col * cellSize;
                if (col + 1 < size && !breaksGrid(row, col + 1)) {
                    path.moveTo(x, y);
                    path.lineTo(x + cellSize, y);
                }
                if (row + 1 < size && !breaksGrid(row + 1, col)) {
                    path.moveTo(x, y);
                    path.lineTo(x, y - cellSize);
                }
            }
        }
    }

    function drawSquareHoleBoard(ctx, board, size, padding, cellSize, canvasSize, opts = {}) {
        const C = global.QiSquareWeiqiCanvas;
        const style = getHoleDisplayStyle();
        const holes = [];
        const isHole = (row, col) => board[row]?.[col] === -1;
        for (let row = 0; row < size; row++) {
            for (let col = 0; col < size; col++) {
                if (isHole(row, col)) holes.push([row, col]);
            }
        }

        const preview = style === 'block' ? null : getHoleEditPreview(opts.pageState);
        let grid;
        if (style !== 'block' && (holes.length || preview)) {
            const breaksGrid = (row, col) => isHole(row, col) || (preview?.row === row && preview.col === col);
            grid = {
                key: 'holes:' + holes.map(([row, col]) => row * size + col).join(',') + ':' +
                    (preview ? preview.row * size + preview.col : ''),
                trace: path => traceGridWithoutHoles(path, size, padding, cellSize, breaksGrid),
                starPoints: C.getStarPoints(size).filter(([row, col]) => !breaksGrid(row, col))
            };
        }
        if (style === 'hole') {
            for (const [row, col] of holes) drawPitHole(row, col, ctx, padding, cellSize, size, isHole);
        }
        if (opts.cacheBase) {
            C.drawSquareBoardBase(ctx, size, padding, cellSize, canvasSize, undefined, undefined, undefined, grid);
        } else {
            C.draw.grid(ctx, size, padding, cellSize, canvasSize, opts.strokeInvScale, grid?.trace);
            C.draw.starPoints(ctx, size, padding, cellSize, grid?.starPoints);
            C.draw.coordLabels(ctx, size, padding, cellSize);
        }
        if (style === 'block') {
            for (const [row, col] of holes) drawInsetHole(row, col, ctx, padding, cellSize, size);
        }
    }

    function drawPitSurface(ctx, left, top, width, height, cellSize, openTop = false, openLeft = false, openRight = false) {
        ctx.fillStyle = '#967553';
        ctx.fillRect(left, top, width, height);

        const shadowWidth = Math.min(width, height, Math.max(4, cellSize * 0.2));
        if (!openTop) {
            const grad = ctx.createLinearGradient(left, top, left, top + shadowWidth);
            grad.addColorStop(0, 'rgba(49,28,15,0.45)');
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = grad;
            ctx.fillRect(left, top, width, shadowWidth);
        }
        if (!openLeft) {
            const grad = ctx.createLinearGradient(left, top, left + shadowWidth, top);
            grad.addColorStop(0, 'rgba(49,28,15,0.3)');
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = grad;
            ctx.fillRect(left, top, shadowWidth, height);
        }
        if (!openRight) {
            const right = left + width;
            const grad = ctx.createLinearGradient(right - shadowWidth, top, right, top);
            grad.addColorStop(0, 'rgba(0,0,0,0)');
            grad.addColorStop(1, 'rgba(49,28,15,0.3)');
            ctx.fillStyle = grad;
            ctx.fillRect(right - shadowWidth, top, shadowWidth, height);
        }
    }

    function drawPitHole(row, col, ctx, padding, cellSize, boardSize, isHole) {
        const left = padding + Math.max(col - 0.5, 0) * cellSize;
        const top = padding + Math.max(boardSize - 1 - row - 0.5, 0) * cellSize;
        const right = padding + Math.min(col + 0.5, boardSize - 1) * cellSize;
        const bottom = padding + Math.min(boardSize - 1 - row + 0.5, boardSize - 1) * cellSize;
        drawPitSurface(ctx, left, top, right - left, bottom - top, cellSize,
            isHole(row + 1, col), isHole(row, col - 1), isHole(row, col + 1));
    }

    /** 为没有方格坐标的棋盘绘制居中的洞。 */
    function drawHoleAtPoint(ctx, x, y, cellSize, style = getHoleDisplayStyle()) {
        if (style === 'block') drawInsetHoleAtPoint(ctx, x, y, cellSize);
        else if (style === 'hole') {
            const size = cellSize * 0.84;
            drawPitSurface(ctx, x - size / 2, y - size / 2, size, size, cellSize);
        }
    }

    function drawInsetHole(row, col, ctx, padding, cellSize, boardSize) {
        drawInsetHoleAtPoint(ctx, padding + col * cellSize, padding + (boardSize - 1 - row) * cellSize, cellSize);
    }

    /** 方块样式：格线在圆角木缘处收住，碗底用内阴影表现下凹。 */
    function drawInsetHoleAtPoint(ctx, x, y, cellSize) {
        if (global.QiSquareWeiqiCanvas.drawSatinSprite(ctx, 1, 3, x, y, cellSize, 0)) return;
        const outer = cellSize * 0.415, inner = cellSize * 0.348;
        ctx.save();

        ctx.beginPath();
        ctx.roundRect(x - outer, y - outer, 2 * outer, 2 * outer, cellSize * 0.18);
        const rim = ctx.createLinearGradient(x - outer, y - outer, x + outer, y + outer);
        rim.addColorStop(0, '#aa6d3e');
        rim.addColorStop(0.44, '#c48d55');
        rim.addColorStop(1, '#efbe80');
        ctx.fillStyle = rim;
        ctx.fill();
        ctx.lineWidth = cellSize * 0.021;
        ctx.strokeStyle = '#b07a49';
        ctx.stroke();

        ctx.beginPath();
        ctx.roundRect(x - inner, y - inner, 2 * inner, 2 * inner, cellSize * 0.13);
        const floor = ctx.createLinearGradient(x - inner, y - inner, x + inner, y + inner);
        floor.addColorStop(0, '#362317');
        floor.addColorStop(0.30, '#4b3321');
        floor.addColorStop(1, '#765637');
        ctx.fillStyle = floor;
        ctx.fill();
        ctx.restore();
    }

    const bridgeUnderPalette = ['#75a0c4', '#5481aa', '#406689', '#325576'];
    const bridgeDeckPalette = ['#9ec0d9', '#7fa8cb', '#5e85ab', '#386186'];

    // 复用普通桥的纹理。按边、角缓存，移动鼠标或回放时只需贴图。
    const flyoverTiles = new Map();
    function drawFlyover(row, col, ctx, padding, cellSize, boardSize) {
        const x = padding + col * cellSize, y = padding + (boardSize - 1 - row) * cellSize;
        const top = row === boardSize - 1, bottom = row === 0;
        const left = col === 0, right = col === boardSize - 1;
        const key = (top ? 'T' : bottom ? 'B' : '') + (left ? 'L' : right ? 'R' : '');
        let tile = flyoverTiles.get(key);
        if (!tile) {
            tile = makeFlyoverTile({ top, bottom, left, right });
            if (!tile) return drawBridge(row, col, ctx, padding, cellSize, boardSize);
            flyoverTiles.set(key, tile);
        }
        ctx.drawImage(tile, x - cellSize * .6, y - cellSize * .6, cellSize * 1.2, cellSize * 1.2);
    }

    function makeFlyoverTile(edges) {
        const C = global.QiSquareWeiqiCanvas;
        function layer(size) {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = size;
            return canvas.getContext('2d', { willReadFrequently: true });
        }
        const src = layer(208);
        if (!C.drawSatinBridge(src, 104, 104, 208, {})) return null;
        const rgba = src.getImageData(0, 0, 208, 208).data;
        const sample = (x, y, k) => rgba[4 * (208 * y + x) + k];
        // 双环外沿收至主桥端部附近，内圈留出可见的开口。
        const size = 336, cell = 280, radius = .161, offset = .180, half = .101;
        const ctx = layer(size), ramps = layer(size);
        const pixels = ramps.createImageData(size, size);
        const { top, bottom, left, right } = edges;
        // 通常走左上、右下两环。另两个角把匝道转到棋盘内侧。
        const flip = (top && right) || (bottom && left);
        for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) {
            const x = (j + .5) / cell - .6, y = (i + .5) / cell - .6;
            const sy = (flip ? -x : x) + y > 0 ? 1 : -1;
            const sx = flip ? -sy : sy;
            if ((left && sx < 0) || (right && sx > 0) || (top && sy < 0) || (bottom && sy > 0)) continue;
            const dx = x - sx * offset, dy = y - sy * offset;
            const distance = Math.hypot(dx, dy), t = (distance - radius) / half;
            if (Math.abs(t) >= 1) continue;
            // 沿圆弧采样原横桥与竖桥的横截面，朝左上的一侧受光。
            const light = (dx * .53 + dy * .85) / distance;
            const a = (light + 1) / 2;
            const shine = 29 * Math.exp(-(((t * light + .69) / .16) ** 2));
            const idx = 4 * (i * size + j);
            for (let k = 0; k < 3; k++) {
                const profile = q => .48 * sample(65, Math.round(96 + 22 * q), k)
                    + .52 * sample(Math.round(104 + 26 * q), sy < 0 ? 48 : 167, k);
                const tone = profile(t) * a + profile(-t) * (1 - a);
                pixels.data[idx + k] = tone * (.927 - .105 * y - .025 * x - .086 * t ** 4) + shine - 21 * t ** 8;
            }
            pixels.data[idx + 3] = 255 * Math.min(1, (1 - Math.abs(t)) * 16);
        }
        ramps.putImageData(pixels, 0, 0);
        ctx.save();
        ctx.shadowColor = 'rgba(49,29,16,.34)';
        ctx.shadowOffsetX = .009 * cell;
        ctx.shadowOffsetY = .041 * cell;
        ctx.shadowBlur = .094 * cell;
        // 在桥面下方露出深色侧壁，投影只从底层绘制一次。
        ctx.filter = 'brightness(.48) blur(1.15px)';
        ctx.drawImage(ramps.canvas, 0, cell * .034);
        ctx.shadowColor = 'transparent';
        ctx.filter = 'blur(1.15px)';
        ctx.drawImage(ramps.canvas, 0, 0);
        ctx.restore();
        C.drawSatinBridge(ctx, size / 2, size / 2, cell, edges);

        // 整体从桥蓝转成藤紫，木色投影保持原色。
        const image = ctx.getImageData(0, 0, size, size), d = image.data;
        for (let i = 0; i < d.length; i += 4) {
            const chroma = d[i + 2] - d[i];
            if (chroma <= 0) continue;
            const luma = d[i] * .2126 + d[i + 1] * .7152 + d[i + 2] * .0722;
            d[i] = luma + .38 * chroma;
            d[i + 1] = luma - .22 * chroma;
            d[i + 2] = luma + .72 * chroma;
        }
        ctx.putImageData(image, 0, 0);
        return ctx.canvas;
    }

    function drawForbiddenPoint(row, col, ctx, padding, cellSize, boardSize) {
        const x = padding + col * cellSize, y = padding + (boardSize - 1 - row) * cellSize;
        const half = cellSize * .193;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineWidth = cellSize * .106;
        ctx.strokeStyle = '#cb3426';
        ctx.beginPath();
        ctx.moveTo(x - half, y - half);
        ctx.lineTo(x + half, y + half);
        ctx.moveTo(x - half, y + half);
        ctx.lineTo(x + half, y - half);
        ctx.stroke();
        ctx.restore();
    }

    function drawBridge(row, col, ctx, padding, cellSize, boardSize) {
        const x = padding + col * cellSize;
        const y = padding + (boardSize - 1 - row) * cellSize;
        const C = global.QiSquareWeiqiCanvas;
        const edges = {
            top: boardSize > 1 && row === boardSize - 1,
            bottom: boardSize > 1 && row === 0,
            left: boardSize > 1 && col === 0,
            right: boardSize > 1 && col === boardSize - 1
        };
        if (C.drawSatinBridge(ctx, x, y, cellSize, edges)) return;

        const halfLength = cellSize * 0.429, halfWidth = cellSize * 0.127;
        const left = x - (edges.left ? halfWidth : halfLength);
        const right = x + (edges.right ? halfWidth : halfLength);
        const top = edges.top ? y - halfWidth * 0.2 : y - halfLength;
        const bottom = edges.bottom ? y + halfWidth * 0.2 : y + halfLength;

        ctx.beginPath();
        ctx.roundRect(x - halfWidth, top, halfWidth * 2, bottom - top, halfWidth * 0.85);
        C.paintSatinPath(ctx, x, y, halfLength, bridgeUnderPalette);

        // 短的投影留在纵向桥面上，强调两条线从不同高度通过。
        const shadowStart = y + halfWidth * 0.32;
        if (bottom > shadowStart) {
            ctx.save();
            const shadowEnd = Math.min(bottom, y + halfWidth + cellSize * 0.070);
            const shadow = ctx.createLinearGradient(0, shadowStart, 0, shadowEnd);
            shadow.addColorStop(0, 'rgba(24,38,51,0.52)');
            shadow.addColorStop(1, 'rgba(24,38,51,0)');
            ctx.fillStyle = shadow;
            ctx.fillRect(x - halfWidth, shadowStart, halfWidth * 2, shadowEnd - shadowStart);
            ctx.restore();
        }

        // 横向桥面覆盖下层线，抬高的中段留下清楚的跨越感。
        const inset = halfWidth * 0.82, rise = cellSize * 0.073;
        ctx.beginPath();
        ctx.moveTo(left + inset, y - halfWidth);
        ctx.quadraticCurveTo(x, y - halfWidth - rise, right - inset, y - halfWidth);
        ctx.quadraticCurveTo(right, y - halfWidth * 0.78, right, y);
        ctx.quadraticCurveTo(right, y + halfWidth, right - inset, y + halfWidth);
        ctx.quadraticCurveTo(x, y + halfWidth - rise, left + inset, y + halfWidth);
        ctx.quadraticCurveTo(left, y + halfWidth, left, y);
        ctx.quadraticCurveTo(left, y - halfWidth * 0.78, left + inset, y - halfWidth);
        ctx.closePath();
        C.paintSatinPath(ctx, x, y, halfLength, bridgeDeckPalette);
    }

    function drawNeutralStone(row, col, ctx, padding, cellSize, boardSize) {
        global.QiSquareWeiqiCanvas.draw.stone(ctx, padding + col * cellSize,
            padding + (boardSize - 1 - row) * cellSize, cellSize * 0.44, 10000);
    }

    const minePalette = ['#706965', '#4e4946', '#383532', '#292724'];
    const mineCorePalette = ['#f3967d', '#df7158', '#bd5140', '#933c30'];
    const mineValley = [-0.340, 0.340 * Math.sqrt(3)];
    // 一颗圆钝的凸齿，连同两侧凹口，绕中心转六次。
    const mineLobe = [
        [-0.313, 0.605, -0.163, 0.645, -0.164, 0.752],
        [-0.185, 0.855, -0.125, 1.018, 0, 1.018],
        [0.125, 1.018, 0.185, 0.855, 0.164, 0.752],
        [0.163, 0.645, 0.313, 0.605, -mineValley[0], mineValley[1]]
    ];

    function drawMine(row, col, ctx, padding, cellSize, boardSize) {
        const x = padding + col * cellSize;
        const y = padding + (boardSize - 1 - row) * cellSize;
        const radius = cellSize * 0.427;
        const C = global.QiSquareWeiqiCanvas;
        if (C.drawSatinSprite(ctx, 3, 3, x, y, cellSize)) return;
        ctx.beginPath();
        ctx.moveTo(x + mineValley[0] * radius, y - mineValley[1] * radius);
        for (let i = 0; i < 6; i++) {
            const angle = i * Math.PI / 3;
            const cos = Math.cos(angle), sin = Math.sin(angle);
            for (const [x1, y1, x2, y2, x3, y3] of mineLobe) {
                ctx.bezierCurveTo(
                    x + (x1 * cos + y1 * sin) * radius, y + (x1 * sin - y1 * cos) * radius,
                    x + (x2 * cos + y2 * sin) * radius, y + (x2 * sin - y2 * cos) * radius,
                    x + (x3 * cos + y3 * sin) * radius, y + (x3 * sin - y3 * cos) * radius
                );
            }
        }
        ctx.closePath();
        C.paintSatinPath(ctx, x, y, radius, minePalette);
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, radius * 0.408, 0, 2 * Math.PI);
        ctx.fillStyle = '#34302e';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, radius * 0.354, 0, 2 * Math.PI);
        C.paintSatinPath(ctx, x, y, radius * 0.354, mineCorePalette, 0);
        ctx.restore();
    }

    const stoneAccent = {
        BLACK_ORANGE: '#ff9900',
        WHITE_BLUE: '#0099ff',
        drawRing(ctx, cx, cy, radius, strokeColor, lineWidth) {
            ctx.save();
            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = lineWidth != null ? lineWidth : 2;
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
            ctx.stroke();
            ctx.restore();
        },
        /** 易位围棋：上一手方棋子描边（黑橙 / 白蓝） */
        drawLastMoveSideRing(ctx, cx, cy, cellSize, lastMovePlayerIsBlack) {
            const strokeColor = lastMovePlayerIsBlack ? stoneAccent.BLACK_ORANGE : stoneAccent.WHITE_BLUE;
            stoneAccent.drawRing(ctx, cx, cy, cellSize * 0.44, strokeColor, 2);
        }
    };

    const stoneDanger = {
        DEFAULT_RED: '#cc2222',
        drawRing(ctx, cx, cy, radius, color, lineWidth) {
            ctx.save();
            ctx.strokeStyle = color || stoneDanger.DEFAULT_RED;
            ctx.lineWidth = lineWidth != null ? lineWidth : 3;
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
            ctx.stroke();
            ctx.restore();
        }
    };

    function invisibleDrawStone(ctx, cx, cy, radius, isBlack, alpha = 0.45) {
        ctx.save();
        ctx.globalAlpha *= alpha;
        global.QiSquareWeiqiCanvas.draw.stone(ctx, cx, cy, radius, isBlack ? 1 : 2, undefined, 0);
        ctx.restore();
    }

    const cellWeight = {
        /**
         * 权重围棋 / 三权重：棋子中心在格心，外圈权重数字。
         * @param {CanvasRenderingContext2D} ctx
         * @param {number} cx 格心 x
         * @param {number} cy 格心 y
         * @param {number} cellSize
         * @param {string|number} text
         * @param {string} fillStyle
         */
        drawWeightLabel(ctx, cx, cy, cellSize, text, fillStyle) {
            ctx.save();
            ctx.font = `bold ${Math.floor(cellSize * 0.35)}px Arial`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = fillStyle || '#2c1f15';
            ctx.fillText(String(text), cx, cy);
            ctx.restore();
        }
    };

    function neutralDrawSmallMarker(ctx, cx, cy, radius) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
        ctx.fillStyle = '#888';
        ctx.strokeStyle = '#555';
        ctx.lineWidth = 1;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }

    function checkWuziqiFiveInRow(board, row, col, colorVal, boardSize) {
        if (board[row][col] !== colorVal) return false;
        const directions = [[1, 0], [0, 1], [1, 1], [1, -1]];
        for (let [dx, dy] of directions) {
            let count = 1;
            for (let step = 1; step < 5; step++) {
                const nr = row + dx * step, nc = col + dy * step;
                if (nr < 0 || nr >= boardSize || nc < 0 || nc >= boardSize || board[nr][nc] !== colorVal) break;
                count++;
            }
            for (let step = 1; step < 5; step++) {
                const nr = row - dx * step, nc = col - dy * step;
                if (nr < 0 || nr >= boardSize || nc < 0 || nc >= boardSize || board[nr][nc] !== colorVal) break;
                count++;
            }
            if (count >= 5) return true;
        }
        return false;
    }

    function checkDiagonalFour(board, row, col, colorVal, boardSize) {
        if (board[row][col] !== colorVal) return false;
        const dirs = [[1, 1], [1, -1]];
        for (const [dr, dc] of dirs) {
            for (let start = -3; start <= 0; start++) {
                let ok = true;
                for (let i = 0; i < 4; i++) {
                    const r = row + (start + i) * dr;
                    const c = col + (start + i) * dc;
                    if (r < 0 || r >= boardSize || c < 0 || c >= boardSize || board[r][c] !== colorVal) {
                        ok = false;
                        break;
                    }
                }
                if (ok) return true;
            }
        }
        return false;
    }

    function checkSquareFour(board, row, col, colorVal, boardSize) {
        if (board[row][col] !== colorVal) return false;
        const origins = [
            [row, col],
            [row - 1, col],
            [row, col - 1],
            [row - 1, col - 1]
        ];
        for (const [a, b] of origins) {
            if (a < 0 || b < 0 || a + 1 >= boardSize || b + 1 >= boardSize) continue;
            if (
                board[a][b] === colorVal &&
                board[a + 1][b] === colorVal &&
                board[a][b + 1] === colorVal &&
                board[a + 1][b + 1] === colorVal
            ) {
                return true;
            }
        }
        return false;
    }

    /** @returns {'win'|'lose'|null} 斜四负优先于方四胜 */
    function evaluateSquareDiagonalFour(board, row, col, colorVal, boardSize) {
        if (checkDiagonalFour(board, row, col, colorVal, boardSize)) return 'lose';
        if (checkSquareFour(board, row, col, colorVal, boardSize)) return 'win';
        return null;
    }

    function isWuziqiBoardFull(board, boardSize) {
        for (let r = 0; r < boardSize; r++)
            for (let c = 0; c < boardSize; c++)
                if (board[r][c] === 0) return false;
        return true;
    }

    function tryPlaceStoneWuziqi(boardBefore, row, col, playerVal, boardSize, copyBoardFn) {
        if (row < 0 || row >= boardSize || col < 0 || col >= boardSize) return null;
        if (boardBefore[row][col] !== 0) return null;
        const nb = copyBoardFn(boardBefore);
        nb[row][col] = playerVal;
        return nb;
    }

    function parseWuziqiRecordMoveEntry(entry) {
        if (typeof entry === 'string') {
            const ch = entry[0];
            if (ch !== 'B' && ch !== 'W') return null;
            const player = ch === 'B' ? 'player1' : 'player2';
            if (entry.length >= 2 && entry[1] === 'p') return { type: 'pass', player };
            const coords = entry.substring(1).split(',').map(Number);
            if (coords.length < 2 || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return null;
            return { type: 'move', player, row: coords[0], col: coords[1] };
        }
        if (entry && entry.type === 'pass' && entry.player)
            return { type: 'pass', player: entry.player };
        if (entry && entry.player && Number.isFinite(entry.row) && Number.isFinite(entry.col))
            return { type: 'move', player: entry.player, row: entry.row, col: entry.col };
        return null;
    }

    /**
     * @param {boolean} reverseWin 反五子棋：连成五子的一方判负
     */
    function buildWuziqiReplaySnapshotsFromMoves(moves, boardSize, reverseWin, initBoardArray, deepCopyBoard) {
        const history = [];
        for (const raw of moves || []) {
            const p = parseWuziqiRecordMoveEntry(raw);
            if (!p) return null;
            history.push(p);
        }
        const snaps = [];
        let b = initBoardArray(boardSize);
        let cur = 1;
        let trailingPass = 0;
        snaps.push({
            board: deepCopyBoard(b),
            lastMoveMarkers: [],
            currentPlayer: 1,
            gameOver: false,
            winner: null
        });
        for (const m of history) {
            let go = false;
            let win = null;
            let nextCur = cur;
            let markers = [];
            if (m.type === 'pass') {
                trailingPass++;
                markers = [];
                nextCur = cur === 1 ? 2 : 1;
                if (trailingPass >= 2) {
                    go = true;
                    win = 'draw';
                    nextCur = cur;
                }
            } else {
                trailingPass = 0;
                const pv = slotColorValue(null, m.player);
                b[m.row][m.col] = pv;
                markers = [{ row: m.row, col: m.col, color: pv }];
                if (checkWuziqiFiveInRow(b, m.row, m.col, pv, boardSize)) {
                    go = true;
                    win = reverseWin ? (m.player === 'player1' ? 'player2' : 'player1') : m.player;
                    nextCur = cur;
                } else if (isWuziqiBoardFull(b, boardSize)) {
                    go = true;
                    win = 'draw';
                    nextCur = cur === 1 ? 2 : 1;
                } else {
                    nextCur = cur === 1 ? 2 : 1;
                }
            }
            snaps.push({
                board: deepCopyBoard(b),
                lastMoveMarkers: markers.map(x => ({ ...x })),
                currentPlayer: nextCur,
                gameOver: go,
                winner: go ? win : null
            });
            cur = nextCur;
            if (go) break;
        }
        return snaps;
    }

    function buildSquareDiagonalFourReplaySnapshotsFromMoves(moves, boardSize, initBoardArray, deepCopyBoard) {
        const history = [];
        for (const raw of moves || []) {
            const p = parseWuziqiRecordMoveEntry(raw);
            if (!p) return null;
            history.push(p);
        }
        const snaps = [];
        let b = initBoardArray(boardSize);
        let cur = 1;
        let trailingPass = 0;
        snaps.push({
            board: deepCopyBoard(b),
            lastMoveMarkers: [],
            currentPlayer: 1,
            gameOver: false,
            winner: null
        });
        for (const m of history) {
            let go = false;
            let win = null;
            let nextCur = cur;
            let markers = [];
            if (m.type === 'pass') {
                trailingPass++;
                markers = [];
                nextCur = cur === 1 ? 2 : 1;
                if (trailingPass >= 2) {
                    go = true;
                    win = 'draw';
                    nextCur = cur;
                }
            } else {
                trailingPass = 0;
                const pv = slotColorValue(null, m.player);
                b[m.row][m.col] = pv;
                markers = [{ row: m.row, col: m.col, color: pv }];
                const outcome = evaluateSquareDiagonalFour(b, m.row, m.col, pv, boardSize);
                if (outcome === 'lose') {
                    go = true;
                    win = m.player === 'player1' ? 'player2' : 'player1';
                    nextCur = cur;
                } else if (outcome === 'win') {
                    go = true;
                    win = m.player;
                    nextCur = cur;
                } else if (isWuziqiBoardFull(b, boardSize)) {
                    go = true;
                    win = 'draw';
                    nextCur = cur === 1 ? 2 : 1;
                } else {
                    nextCur = cur === 1 ? 2 : 1;
                }
            }
            snaps.push({
                board: deepCopyBoard(b),
                lastMoveMarkers: markers.map(x => ({ ...x })),
                currentPlayer: nextCur,
                gameOver: go,
                winner: go ? win : null
            });
            cur = nextCur;
            if (go) break;
        }
        return snaps;
    }

    /**
     * 试下模式的「虚着 / 悔棋」公共实现（所有棋类共用，按钮绑定见 createWeiqiMessageBindings）。
     * - 进入试下时给 body 加 qi-tryplay 类：CSS 用它强制显示 #passBtn / #undoBtn（平时这两个按钮
     *   被各棋类按对局状态藏起来）；退出试下时移除类，按钮立刻回到各棋类自己设置的显隐。
     * - 虚着：直接推进一手（棋盘不变、本步无落子标记），不需要对方确认。
     * - 悔棋：直接退回上一手，同样不需要对方确认。
     * 特殊棋类可在 bindings 的 ctx 里传 tryPlayPass / tryPlayUndo 覆盖默认实现。
     */
    function syncTryPlayActionButtons(pageState) {
        if (typeof document === 'undefined' || !document.body) return;
        document.body.classList.toggle('qi-tryplay', !!(pageState && pageState.tryPlayMode));
    }

    /**
     * 对局控制按钮（虚着/悔棋/认输/和棋/申请数点）与「试下」按钮的可见性：
     * 只有**本人在座 + 对局已开始 + 不在回放**才显示对局按钮，其余情况只留「试下」。
     * 自绘/自写插件要动这段就调这个函数，**别自己再抄一份**——雷达/声呐/隐身围棋抄了旧版，
     * 非回放分支无条件把按钮全显示出来，于是开局前满屏按钮（与人机/普通围棋不一致）。
     * @param {object} pageState 至少用到 mySlot / replayMode / tryPlayMode 与 matchStarted（或 matchTime.settings）
     * @param {{ gameButtonIds?: string[] }} [options] 少数棋种没有「申请数点」等按钮时可覆盖
     */
    function syncGameActionButtons(pageState, options = {}) {
        if (typeof document === 'undefined' || !document.body) return;
        const ps = pageState || {};
        const gameButtonIds = options.gameButtonIds || ['passBtn', 'undoBtn', 'resignBtn', 'drawBtn', 'endReqBtn'];
        const replayPanel = document.getElementById('replayPanel');
        const tryPlayBtn = document.getElementById('tryPlayBtn');
        const isPlayer = !!ps.mySlot;
        const matchStarted = !!(ps.matchStarted || (ps.matchTime && ps.matchTime.settings));
        const showMatchControlButtons = isPlayer && matchStarted && !ps.replayMode;
        for (const id of gameButtonIds) {
            const el = document.getElementById(id);
            if (el) el.style.display = showMatchControlButtons ? '' : 'none';
        }
        if (replayPanel) replayPanel.style.display = '';
        if (tryPlayBtn) {
            tryPlayBtn.style.display = showMatchControlButtons && !ps.gameOver ? 'none' : '';
            tryPlayBtn.innerText = ps.tryPlayMode ? '试下结束' : '试下';
        }
    }

    /** 深拷贝一步状态：只处理按步数据里会出现的普通对象/数组/Set/Map */
    function copyTryPlayStepValue(v) {
        if (Array.isArray(v)) return v.map((x) => copyTryPlayStepValue(x));
        if (v instanceof Set) return new Set(Array.from(v, (x) => copyTryPlayStepValue(x)));
        if (v instanceof Map) return new Map(Array.from(v, ([k, x]) => [k, copyTryPlayStepValue(x)]));
        if (v && typeof v === 'object') {
            const out = {};
            for (const k of Object.keys(v)) out[k] = copyTryPlayStepValue(v[k]);
            return out;
        }
        return v;
    }

    /** 快照型棋类：找「另一方」的取值（'red'↔'black'、'white'↔'black' 等） */
    function findTryPlayOppositeSide(ctx, S, curSide) {
        if (typeof ctx.tryPlayOppositeSide === 'function') {
            const v = ctx.tryPlayOppositeSide(curSide);
            if (v != null && v !== curSide) return v;
        }
        // 各棋类的历史快照里两侧都出现过，取一个与当前方不同的值即可
        const pools = [S.tryPlaySnapshots, S.liveSnapshots, S.replaySnapshots, S.tryPlaySnaps, S.liveSnaps];
        for (const pool of pools) {
            if (!Array.isArray(pool)) continue;
            for (const s of pool) {
                if (!s || typeof s !== 'object') continue;
                const v = s.sideToMove != null ? s.sideToMove : (s.side != null ? s.side : null);
                if (v != null && v !== curSide) return v;
            }
        }
        return null;
    }

    /** 虚着默认实现：棋子型（tryPlayBoards）与快照型（tryPlaySnapshots）都能直接推进一手 */
    function tryPlayPassDefault(ctx) {
        const S = ctx.pageState;
        if (!S || !S.tryPlayMode) return false;
        const step = S.tryPlayStep | 0;
        const total = S.tryPlayTotalSteps | 0;
        // 在分支中段虚着：先砍掉后面的分支（只截断长度与总步数一致的按步数组）
        for (const key of Object.keys(S)) {
            if (!/^tryPlay[A-Z]/.test(key)) continue;
            const arr = S[key];
            if (Array.isArray(arr) && arr.length === total + 1 && arr.length > step + 1) arr.length = step + 1;
        }
        // 其余按步数据原样复制一步：虚着不改变它们（如易位/提子计数/不稳信息/镜像轴等）
        const copyOtherSteps = (skipKeys) => {
            for (const key of Object.keys(S)) {
                if (!/^tryPlay[A-Z]/.test(key) || skipKeys.indexOf(key) >= 0) continue;
                const arr = S[key];
                if (!Array.isArray(arr) || arr.length !== step + 1) continue;
                arr.push(copyTryPlayStepValue(arr[step]));
            }
        };

        let totalSteps;
        if (Array.isArray(S.tryPlayBoards) && S.tryPlayBoards.length > step) {
            // 棋子型（围棋/五子棋/黑白棋等）：棋盘不变、本步没有落子标记
            const playerNow = (Array.isArray(S.tryPlayCurrentPlayers) && S.tryPlayCurrentPlayers[step] != null)
                ? S.tryPlayCurrentPlayers[step]
                : ((S.tryPlayCurrentPlayer === 1 || S.tryPlayCurrentPlayer === 2) ? S.tryPlayCurrentPlayer : null);
            const snapshot = copyTryPlayStepValue(S.tryPlayBoards[step]);
            global.QiSquareWeiqiCanvas.carryTryPlayStoneMarks(S, snapshot);
            S.tryPlayBoards.push(snapshot);
            if (Array.isArray(S.tryPlayMarkers)) S.tryPlayMarkers.push([]);
            copyOtherSteps(['tryPlayBoards', 'tryPlayMarkers', 'tryPlayStepPlayers', 'tryPlayCurrentPlayers']);
            if (playerNow != null) {
                if (Array.isArray(S.tryPlayStepPlayers)) S.tryPlayStepPlayers.push(playerNow);
                if (Array.isArray(S.tryPlayCurrentPlayers)) S.tryPlayCurrentPlayers.push(3 - playerNow);
            }
            totalSteps = S.tryPlayBoards.length - 1;
        } else if (Array.isArray(S.tryPlaySnapshots) && S.tryPlaySnapshots.length > step) {
            // 快照型（象棋/国际象棋/将棋/韩国将棋等）：复制当前快照、交换行棋方、清掉上一手痕迹
            const cur = S.tryPlaySnapshots[step];
            if (!cur || typeof cur !== 'object') return false;
            const next = copyTryPlayStepValue(cur);
            let flipped = false;
            if (next.currentPlayer === 1 || next.currentPlayer === 2) {
                next.currentPlayer = 3 - next.currentPlayer;
                flipped = true;
            } else {
                const field = ('sideToMove' in next) ? 'sideToMove' : (('side' in next) ? 'side' : null);
                if (field) {
                    const opp = findTryPlayOppositeSide(ctx, S, next[field]);
                    if (opp != null) { next[field] = opp; flipped = true; }
                }
            }
            if (!flipped) return false;
            if ('lastFrom' in next) next.lastFrom = null;
            if ('lastTo' in next) next.lastTo = null;
            if ('enPassant' in next) next.enPassant = null;
            S.tryPlaySnapshots.push(next);
            copyOtherSteps(['tryPlaySnapshots']);
            totalSteps = S.tryPlaySnapshots.length - 1;
        } else {
            return false;
        }

        S.tryPlayTotalSteps = totalSteps;
        if (typeof ctx.setTryPlayStep === 'function') ctx.setTryPlayStep(totalSteps);
        // 部分棋类的 setTryPlayStep 只同步滑块 value、不同步 max，这里补齐（否则拉不到新的一手）
        const slider = document.getElementById('replaySlider');
        if (slider) {
            slider.max = String(totalSteps);
            slider.value = String(totalSteps);
        }
        // 也有棋种的步进函数只动滑块（不刷新步数显示/棋盘），补一次；各棋种自己的显示函数优先
        if (typeof ctx.updateTryPlayDisplay === 'function') ctx.updateTryPlayDisplay();
        if (typeof ctx.drawBoard === 'function') ctx.drawBoard();
        syncTryPlayActionButtons(S);
        return true;
    }

    /** 悔棋默认实现：直接退回上一手 */
    function tryPlayUndoDefault(ctx) {
        const S = ctx.pageState;
        if (!S || !S.tryPlayMode || typeof ctx.setTryPlayStep !== 'function') return false;
        const step = S.tryPlayStep | 0;
        if (step <= 0) return false;
        ctx.setTryPlayStep(step - 1);
        // 少数棋类的 setTryPlayStep 不更新滑块/显示，这里补一次（与虚着保持一致）。
        // 注意：闭包型棋种（试下状态在插件局部变量里）的 pageState 上没有这两个字段，此时不要动滑块，
        // 否则会把 max 写成 0、把滑块夹回去。
        const slider = document.getElementById('replaySlider');
        if (slider && typeof S.tryPlayStep === 'number' && typeof S.tryPlayTotalSteps === 'number') {
            slider.max = String(S.tryPlayTotalSteps);
            slider.value = String(S.tryPlayStep);
        }
        if (typeof ctx.updateTryPlayDisplay === 'function') ctx.updateTryPlayDisplay();
        if (typeof ctx.drawBoard === 'function') ctx.drawBoard();
        return true;
    }

    /** 网格图版：死子判定（口径同服务端 gridGraphWeiqiRules.removeDeadAndDying：无气，或弱气(≤阈值)且每口气都被对方棋子贴住） */
    function removeDeadAndDyingGrid(srcBoard, gridW, gridH, copyBoardFn, getNeighbors, isIntersection, maxWeakLiberties) {
        const mwl = maxWeakLiberties != null ? maxWeakLiberties : 2;
        let boardCopy = copyBoardFn(srcBoard);
        let changed = true;
        while (changed) {
            changed = false;
            const visited = Array(gridW).fill().map(() => Array(gridH).fill(false));
            for (let r = 0; r < gridW; r++) {
                for (let c = 0; c < gridH; c++) {
                    if (!isIntersection(r, c)) continue;
                    const val = boardCopy[r][c];
                    if ((val !== 1 && val !== 2) || visited[r][c]) continue;
                    const color = val;
                    const queue = [[r, c]];
                    visited[r][c] = true;
                    const stones = [[r, c]];
                    const liberties = new Set();
                    let idx = 0;
                    while (idx < queue.length) {
                        const [rr, cc] = queue[idx++];
                        for (const [nr, nc] of getNeighbors(rr, cc)) {
                            if (boardCopy[nr][nc] === 0) liberties.add(nr + ',' + nc);
                            else if (boardCopy[nr][nc] === color && !visited[nr][nc]) {
                                visited[nr][nc] = true;
                                queue.push([nr, nc]);
                                stones.push([nr, nc]);
                            }
                        }
                    }
                    let dead = false;
                    if (liberties.size === 0) dead = true;
                    else if (liberties.size <= mwl) {
                        dead = true;
                        for (const lib of liberties) {
                            const [lr, lc] = lib.split(',').map(Number);
                            let surrounded = false;
                            for (const [nr, nc] of getNeighbors(lr, lc))
                                if (boardCopy[nr][nc] === 3 - color) { surrounded = true; break; }
                            if (!surrounded) { dead = false; break; }
                        }
                    }
                    if (dead) {
                        for (const [rr, cc] of stones) boardCopy[rr][cc] = 0;
                        changed = true;
                    }
                }
            }
        }
        return boardCopy;
    }

    /** 网格图版最近归属，使用棋种的可通行邻接。 */
    // 普通桥沿来向直穿，立交桥可从任一出口继续。每座立交桥只展开一次，避免环路。
    function bridgeNeighbors(board, row, col, allFlyovers = false) {
        const n = board.length;
        const seen = new Set([row * n + col]);
        const junctions = [[row, col]];
        const out = [];
        for (let i = 0; i < junctions.length; i++) {
            const [r, c] = junctions[i];
            for (const [dr, dc] of bridgeDirections) {
                let y = r + dr, x = c + dc;
                while (!allFlyovers && board[y]?.[x] === -2) {
                    y += dr;
                    x += dc;
                }
                if (y < 0 || y >= n || x < 0 || x >= n) continue;
                const key = y * n + x;
                if (seen.has(key)) continue;
                seen.add(key);
                const value = board[y][x];
                if (value === -6 || (allFlyovers && value === -2)) junctions.push([y, x]);
                else out.push([y, x]);
            }
        }
        return out;
    }
    const bridgeDirections = [[-1, 0], [1, 0], [0, -1], [0, 1]];

    function assignTerritoryWithRangeGrid(liveBoard, gridW, gridH, getNeighbors, isIntersection, options = {}) {
        const passCell = options?.passCell ?? (value => value !== -1);
        const cells = Array.from({ length: gridW * gridH }, (_, i) => {
            const r = Math.floor(i / gridH), c = i % gridH;
            return isIntersection(r, c) ? liveBoard[r][c] : null;
        });
        const territory = assignNearestWeiqiTerritory(cells, (point) => {
            if (cells[point] === null) return [];
            const r = Math.floor(point / gridH), c = point % gridH;
            return getNeighbors(r, c)
                .map(([nr, nc]) => nr * gridH + nc)
                .filter(i => cells[i] !== null && passCell(cells[i]));
        });
        return Array.from({ length: gridW }, (_, r) => territory.slice(r * gridH, (r + 1) * gridH));
    }

    /** 网格图版：计分（子 + 地 + 公共地各半） */
    function computeScoreGrid(liveBoard, territory, gridW, gridH, isIntersection) {
        let blackStones = 0, whiteStones = 0, blackTerritory = 0, whiteTerritory = 0, publicTerritory = 0;
        for (let r = 0; r < gridW; r++) {
            for (let c = 0; c < gridH; c++) {
                if (!isIntersection(r, c)) continue;
                if (liveBoard[r][c] === 1) blackStones++;
                else if (liveBoard[r][c] === 2) whiteStones++;
                else if (liveBoard[r][c] === 0) {
                    if (territory[r][c] === 1) blackTerritory++;
                    else if (territory[r][c] === 2) whiteTerritory++;
                    else if (territory[r][c] === 3) publicTerritory++;
                }
            }
        }
        return {
            blackTotal: blackStones + blackTerritory + publicTerritory / 2,
            whiteTotal: whiteStones + whiteTerritory + publicTerritory / 2
        };
    }

    /** 网格图版的两档原语（与服务端 gridGraphWeiqiScoringOps 同口径），供三角 / 扭曲空间等异形棋盘用 */
    function gridGraphWeiqiScoringOps(gridW, gridH, getNeighbors, isIntersection, options) {
        const o = options || {};
        const maxWeakLiberties = o.maxWeakLiberties != null ? o.maxWeakLiberties : 2;
        const copy = o.copyBoard || ((b) => b.map((row) => row.slice()));
        return {
            copyBoard: copy,
            bensonAlive: (bd) => bensonAliveGrid({
                width: gridW,
                height: gridH,
                getNeighbors: (r, c) => getNeighbors(r, c),
                isValid: (r, c) => isIntersection(r, c),
                get: (r, c) => (bd[r] ? bd[r][c] : undefined)
            }),
            removeDeadAndDying: (bd) => removeDeadAndDyingGrid(bd, gridW, gridH, copy, getNeighbors, isIntersection, maxWeakLiberties),
            assignTerritoryWithRange: (bd) => assignTerritoryWithRangeGrid(
                bd, gridW, gridH, getNeighbors, isIntersection, o.passCell ? { passCell: o.passCell } : {}
            ),
            computeScore: (b, t) => computeScoreGrid(b, t, gridW, gridH, isIntersection)
        };
    }

    /**
     * 「用 Benson」档：弱气去死子 ↔ Benson 保活 → 最近归属 → 确定领地覆盖 → 计分（口径同服务端 computeBensonWeiqiLead）。
     * ops 用 squareWeiqiScoringOps / gridGraphWeiqiScoringOps 生成。返回 { lead, blackTotal, whiteTotal, liveBoard, territory }。
     */
    function computeBensonWeiqiLead(board, komi, ops) {
        const benson = ops.bensonAlive(board);
        let liveBoard = ops.copyBoard(board);
        let changed = true;
        while (changed) {
            changed = false;
            const cleaned = ops.removeDeadAndDying(liveBoard);
            for (let r = 0; r < board.length; r++) {
                const row = board[r];
                for (let c = 0; c < row.length; c++) {
                    if (benson.alive[r][c] && (row[c] === 1 || row[c] === 2) && cleaned[r][c] !== row[c]) {
                        cleaned[r][c] = row[c];
                        changed = true;
                    }
                }
            }
            liveBoard = cleaned;
        }
        const territory = ops.assignTerritoryWithRange(liveBoard);
        // Benson 确定领地优先于「距离扩张」归属
        const secure = ops.bensonAlive(liveBoard);
        for (let r = 0; r < liveBoard.length; r++) {
            const row = liveBoard[r];
            for (let c = 0; c < row.length; c++) {
                if (row[c] === 0 && secure.territory[r][c]) territory[r][c] = secure.territory[r][c];
            }
        }
        const { blackTotal, whiteTotal } = ops.computeScore(liveBoard, territory);
        return { lead: blackTotal - whiteTotal - 2 * komi, blackTotal, whiteTotal, liveBoard, territory };
    }

    /** 「只用最近归属」档：不判死子、不做 Benson，盘面直接最近归属 + 计分（口径同服务端 computeNearestWeiqiLead） */
    function computeNearestWeiqiLead(board, komi, ops) {
        const liveBoard = ops.copyBoard(board);
        const territory = ops.assignTerritoryWithRange(liveBoard);
        const { blackTotal, whiteTotal } = ops.computeScore(liveBoard, territory);
        return { lead: blackTotal - whiteTotal - 2 * komi, blackTotal, whiteTotal, liveBoard, territory };
    }

    /**
     * 围棋「形势判断 / 数点」两档口径的现成钩子（与服务端 computeBensonWeiqiLead / computeNearestWeiqiLead 同口径）。
     * 棋种把返回值 spread 进 create(ps, domPage, opts) 即可用上该档；useBenson 缺省视为 true（同服务端开关默认）。
     * @param {boolean} useBenson
     * @param {object} options boardSize 必填（可传数字，或传函数懒取——棋种可改路数时必须传函数）；
     *                         maxWeakLiberties 弱气去死子阈值（默认 2；也可传函数懒取，短气围棋传该档位气数）；
     *                         isPassable 距离扩张可穿越判据（中立子围棋传 v => v !== NEUTRAL）；
     *                         bensonAlive 覆盖 Benson 内核（中立子围棋传带洞版）；copyBoard 自定义拷贝
     */
    function weiqiScoringHooks(useBenson, options) {
        const o = options || {};
        const sizeOf = typeof o.boardSize === 'function' ? o.boardSize : () => o.boardSize;
        const mwlOf = typeof o.maxWeakLiberties === 'function'
            ? o.maxWeakLiberties
            : () => (o.maxWeakLiberties != null ? o.maxWeakLiberties : 2);
        const copy = o.copyBoard || ((b) => b.map((row) => row.slice()));
        const rdd = removeDeadAndDying;
        const atwr = assignTerritoryWithRange;
        const ben = o.bensonAlive || bensonAlive;
        const assign = (liveBoard) => atwr(liveBoard, sizeOf(), o.isPassable ? { isPassable: o.isPassable } : {});
        if (useBenson === false)
            return { removeDeadAndDying: (b) => copy(b), assignTerritoryWithRange: assign };
        return {
            // 弱气去死子 ↔ Benson 保活，迭代到稳定
            removeDeadAndDying(srcBoard) {
                const bs = sizeOf();
                const benson = ben(srcBoard, bs);
                let live = copy(srcBoard);
                let changed = true;
                while (changed) {
                    changed = false;
                    const cleaned = rdd(live, bs, copy, mwlOf());
                    for (let r = 0; r < srcBoard.length; r++) {
                        const row = srcBoard[r];
                        for (let c = 0; c < row.length; c++) {
                            if (benson.alive[r][c] && (row[c] === 1 || row[c] === 2) && cleaned[r][c] !== row[c]) {
                                cleaned[r][c] = row[c];
                                changed = true;
                            }
                        }
                    }
                    live = cleaned;
                }
                return live;
            },
            // 最近归属 + Benson 确定领地覆盖
            assignTerritoryWithRange(liveBoard) {
                const territory = assign(liveBoard);
                const secure = ben(liveBoard, sizeOf());
                for (let r = 0; r < liveBoard.length; r++) {
                    const row = liveBoard[r];
                    for (let c = 0; c < row.length; c++) {
                        if (row[c] === 0 && secure.territory[r][c]) territory[r][c] = secure.territory[r][c];
                    }
                }
                return territory;
            }
        };
    }

    global.QiWeiqiSquarePageRuntime = {
        create,
        tryPlayRepeatsSituation,
        syncTryPlayActionButtons,
        /** 对局按钮（虚着/悔棋/认输/和棋/申请数点）与「试下」按钮的可见性：自写插件统一调它 */
        syncGameActionButtons,
        tryPlayPassDefault,
        tryPlayUndoDefault,
        setupHiDpiCanvas: global.QiSquareWeiqiCanvas.setupHiDpiCanvas,
        applyBoardWoodTexture: global.QiSquareWeiqiCanvas.applyBoardWoodTexture,
        getWoodFill: global.QiSquareWeiqiCanvas.getWoodFill,
        clearUserBoardMarksMap,
        bindActiveUserBoardMarks,
        installPieceBoardMarks,
        syncStoneMarksWithState,
        resetStoneMarks,
        waitingSeatTurnText,
        roundTurnText,
        gameResultTitleText,
        countGroupLiberties, 
        hasLiberty, 
        removeGroup, 
        tryPlaceStoneNLiberty, 
        isLibertySurroundedByOpponent, 
        removeDeadAndDying, 
        bensonAlive, 
        bensonAliveWithHoles, 
        bensonAliveGrid, 
        bensonAliveGraph, 
        assignTerritoryWithRange, 
        computeScore, 
        removeDeadAndDyingWithHoles,
        assignTerritoryWithRangeWithHoles,
        computeScoreWithHoles,
        weiqiScoringHooks,
        removeDeadAndDyingGrid,
        assignNearestWeiqiTerritory,
        bridgeNeighbors,
        assignTerritoryWithRangeGrid,
        computeScoreGrid,
        gridGraphWeiqiScoringOps,
        computeBensonWeiqiLead,
        computeNearestWeiqiLead,
        rebuildLiveReplayFromMoveCoords, 
        applyLiveReplayIncrementalBoards, 
        buildReplayFromImportData,
        resolveTryPlaySideToMove,
        applyInitialPositionCompact,
        bindBoardEditDrag,
        installBoardEditUI,
        drawEditPiecePreview,
        DEFAULT_EDIT_CELL_BY_TOOL,
        buildEditToolValueMap,
        resolveEditToolCellValue,
        formatKomiInfoText,
        writeKomiInfoText,
        defaultKomiTotalPoints,
        countBoardPlayerStones,
        pickRichestBoard,
        getHoleDisplayStyle,
        getHoleEditPreview,
        drawSquareHoleBoard,
        drawHoleAtPoint,
        drawPitHole,
        drawRedBlockHole: drawInsetHole,
        drawBridge,
        drawFlyover,
        drawForbiddenPoint,
        drawNeutralStone,
        drawMine,
        stoneAccent,
        stoneDanger,
        invisibleDrawStone,
        cellWeight,
        neutralDrawSmallMarker,
        checkWuziqiFiveInRow,
        isWuziqiBoardFull,
        tryPlaceStoneWuziqi,
        parseWuziqiRecordMoveEntry,
        buildWuziqiReplaySnapshotsFromMoves,
        evaluateSquareDiagonalFour,
        checkDiagonalFour,
        checkSquareFour,
        buildSquareDiagonalFourReplaySnapshotsFromMoves,
    };
})(typeof window !== 'undefined' ? window : global);

/* 对局页的棋子、洞和各棋类专属偏好。 */
(function () {
    const stoneShapes = new Set(['round', 'square', 'four-lobed', 'petal-ring', 'triangle', 'pebble']);
    const holeStyles = new Set(['block', 'hole', 'void']);
    const whiteCellMarkers = new Set(['hatch', 'corners', 'dots']);
    let gameType, gameTitle, subGameId, supportsStoneShape, ui;
    let stoneShapeSource = null;
    const stoneShapeId = () => stoneShapeSource || subGameId;
    const supportsGreedy = () => gameType === 'greedy-weiqi' || gameType === 'ggzqq-weiqi';
    let displayedHoleStyle = 'block';
    let displayedWhiteCellMarker = 'hatch';
    let autoSingleCaptureEnabled = false;
    function render() {
        const values = window.QiPreferences?.values || {};
        const generalShape = stoneShapes.has(values.stoneShape) ? values.stoneShape : 'round';
        const shapeId = stoneShapeId();
        const directed = gameType === 'directed-weiqi' || shapeId === 'directed-weiqi';
        const byGame = values.stoneShapeByGame || {};
        const gameShape = Object.hasOwn(byGame, shapeId) && stoneShapes.has(byGame[shapeId]) ? byGame[shapeId] : '';
        const effectiveShape = gameShape || (directed ? 'four-lobed' : generalShape);
        if (supportsStoneShape) window.QiSquareWeiqiCanvas.setStoneShape(effectiveShape);
        const holeStyle = holeStyles.has(values.holeStyle) ? values.holeStyle : 'block';
        if (displayedHoleStyle !== holeStyle) {
            displayedHoleStyle = holeStyle;
            window.dispatchEvent(new Event('qiHoleAppearanceChanged'));
        }
        // 自动落子会改变对局，须等到当前身份和对应偏好都已确认。
        const greedyReady = supportsGreedy() && !window.__qiTsumego
            && window.qiAccountUserId !== undefined && window.QiPreferences?.loaded;
        const autoSingleCapture = greedyReady && values.greedyAutoSingleCapture === true;
        if (autoSingleCaptureEnabled !== autoSingleCapture) {
            autoSingleCaptureEnabled = autoSingleCapture;
            window.dispatchEvent(new Event('qiGreedyAutoSingleCaptureChanged'));
        }
        const whiteCellMarker = whiteCellMarkers.has(values.whiteCellNextBlackMarker)
            ? values.whiteCellNextBlackMarker : 'hatch';
        if (gameType === 'white-cell-weiqi' && displayedWhiteCellMarker !== whiteCellMarker) {
            displayedWhiteCellMarker = whiteCellMarker;
            window.dispatchEvent(new Event('qiWhiteCellNextBlackMarkerChanged'));
        }
        if (!ui) return;
        if (ui.moveSound) ui.moveSound.checked = values.moveSound !== false;
        if (ui.whiteCellMarker) ui.whiteCellMarker.value = whiteCellMarker;
        if (ui.greedyAutoSingle) {
            ui.greedyAutoSingle.checked = values.greedyAutoSingleCapture === true;
            ui.greedyAutoSingle.disabled = !greedyReady;
        }
        ui.hole.value = holeStyle;
        ui.general.value = generalShape;
        ui.game.options[0].hidden = ui.game.options[0].disabled = directed;
        ui.game.value = directed ? effectiveShape : gameShape;
        ui.game.disabled = !supportsStoneShape;
        ui.game.title = supportsStoneShape ? '' : '此棋类不支持切换';
        const name = window.QiGameCatalog?.getGameName(subGameId);
        ui.gameTab.textContent = name && name !== subGameId ? name : gameTitle;
    }

    function bindDialog(button) {
        const dialog = document.getElementById('roomPreferencesDialog');
        const tabs = [...dialog.querySelectorAll('[role="tab"]')];
        const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
        ui = {
            gameTab: tabs[1],
            hole: document.getElementById('holeStyleSelect'),
            moveSound: document.getElementById('roomMoveSoundCheckbox'),
            general: document.getElementById('roomGeneralStoneShapeSelect'),
            game: document.getElementById('roomGameStoneShapeSelect'),
            greedyAutoSingle: document.getElementById('greedyAutoSingleCaptureCheckbox'),
            whiteCellMarker: document.getElementById('whiteCellNextBlackMarkerSelect')
        };
        function selectTab(index) {
            tabs.forEach((tab, i) => {
                const selected = index === i;
                tab.setAttribute('aria-selected', String(selected));
                tab.tabIndex = selected ? 0 : -1;
                panels[i].hidden = !selected;
            });
            tabs[index].focus();
        }
        tabs.forEach((tab, i) => {
            tab.onclick = () => selectTab(i);
            tab.onkeydown = event => {
                const indices = { ArrowLeft: 1 - i, ArrowRight: 1 - i, Home: 0, End: 1 };
                if (!Object.hasOwn(indices, event.key)) return;
                const index = indices[event.key];
                event.preventDefault();
                selectTab(index);
            };
        });
        const update = window.QiPreferences.update;
        ui.hole.onchange = () => update('holeStyle', ui.hole.value);
        if (ui.moveSound) ui.moveSound.onchange = () => update('moveSound', ui.moveSound.checked);
        ui.general.onchange = () => update('stoneShape', ui.general.value);
        ui.game.onchange = () => update('gameStoneShape', ui.game.value || null, stoneShapeId());
        if (ui.greedyAutoSingle) {
            document.getElementById('roomGreedyPreferences').hidden = !supportsGreedy();
            ui.greedyAutoSingle.onchange = () => update('greedyAutoSingleCapture', ui.greedyAutoSingle.checked);
        }
        if (ui.whiteCellMarker) {
            document.getElementById('roomWhiteCellPreferences').hidden = gameType !== 'white-cell-weiqi';
            ui.whiteCellMarker.onchange = () => update('whiteCellNextBlackMarker', ui.whiteCellMarker.value);
        }
        button.onclick = () => {
            dialog.showModal();
            selectTab(0);
            window.QiPreferences.retry();
        };
        button.hidden = false;
    }

    window.QiRoomPreferences = {
        setStoneShapeSource(id) {
            if (stoneShapeSource === id) return;
            stoneShapeSource = id;
            const label = ui?.game.labels?.[0]?.firstChild;
            if (label) label.nodeValue = id ? '棋子的样式（与有向围棋共用） ' : '棋子的样式 ';
            render();
        },
        getHoleStyle: () => displayedHoleStyle,
        getGreedyAutoSingleCapture: () => autoSingleCaptureEnabled,
        getWhiteCellNextBlackMarker: () => displayedWhiteCellMarker,
        init(game, title, stone) {
            gameType = subGameId = game;
            gameTitle = title;
            supportsStoneShape = stone;
            const button = document.getElementById('roomPreferencesBtn');
            if (!button || window.__qiTsumego) {
                render();
                return;
            }
            bindDialog(button);
            window.addEventListener('qiRoomSubGameChanged', event => {
                subGameId = event.detail;
                render();
            });
            window.addEventListener('qiPreferencesChanged', render);
            render();
        }
    };
})();

/* ========== 5. 房间壳 boot ========== */
(function () {
    'use strict';

    function parseRoomFromPath() {
        // 只认房间短链：variantqi.com/rooms/<房间号>、maoshazhihe.com/qi/rooms/<房间号>。
        // 棋种不在地址里，由服务端在页面 <head> 注入（qi-server.js 的 /rooms/:roomId、/qi/rooms/:roomId）
        const m = window.location.pathname.match(/^\/(?:qi\/)?rooms\/(\d+)\/?$/);
        const route = window.__qiRoomRoute;
        if (window.__qiTsumego && route && route.gameType) return { gameType: route.gameType, roomId: '' };
        if (m && route && route.gameType) return { gameType: route.gameType, roomId: m[1] };
        return null;
    }

    function fillBoardSizeSelect(select, config) {
        if (!select) return;
        select.innerHTML = '';
        const values = Array.isArray(config.boardSizeValues) && config.boardSizeValues.length
            ? config.boardSizeValues.slice()
            : null;
        const min = config.boardSizeMin;
        const max = config.boardSizeMax;
        const step = config.boardSizeStep > 1 ? config.boardSizeStep : 1;
        const selected = config.defaultBoardSize;
        const labelIsPrefix = !!config.sizeLabelIsPrefix;
        const label = config.sizeLabel || '路';
        const nums = values || (() => {
            const a = [];
            for (let n = min; n <= max; n += step) a.push(n);
            return a;
        })();
        for (const n of nums) {
            const opt = document.createElement('option');
            opt.value = String(n);
            opt.textContent = labelIsPrefix ? (label + n) : (n + label);
            if (n === selected) opt.selected = true;
            select.appendChild(opt);
        }
    }

    /**
     * 编辑工具图标的文字颜色：优先取工具自带 color（国际象棋等自定色）；否则按棋盘值默认：
     * 围棋黑子黑、白子深灰；象棋红方 #932c13、黑方 #222
     */
    function editToolGlyphColor(t) {
        if (t && t.color) return t.color;
        const v = t && t.cellValue;
        if (v === 1) return '#222';
        if (v === 2) return '#444';
        if (typeof v === 'string') {
            if (v.charAt(0) === 'r') return '#932c13';
            if (v.charAt(0) === 'w') return '#333';
            if (v.charAt(0) === 'b') return '#222';
        }
        return 'var(--qi-room-ink)';
    }

    function makeEditToolIcon(tool, config) {
        if (tool.value === 'empty' || tool.icon === false) return null;
        const C = window.QiSquareWeiqiCanvas;
        const R = window.QiWeiqiSquarePageRuntime;
        const value = tool.cellValue ?? R.DEFAULT_EDIT_CELL_BY_TOOL[tool.value];
        if (!config.features.xiangqiPieceIcons && typeof value === 'string' && value && !config.drawEditToolIcon && config.title !== '国际跳棋') {
            const icon = document.createElement('span');
            icon.className = 'qi-edit-tool-glyph';
            const chess = /^[♔-♟]/.test(tool.label);
            const white = chess && value[0] === 'w';
            icon.style.color = white ? '#f7f7f7' : editToolGlyphColor(tool);
            if (white) icon.style.webkitTextStroke = '0.8px #1a1a1a';
            if (!chess) icon.classList.add(config.features.janggi ? 'is-janggi-piece' : 'is-xiangqi-piece');
            const glyphs = Array.from(tool.label, char => {
                const code = char.codePointAt(0);
                return code >= 0x2654 && code <= 0x2659 ? String.fromCodePoint(code + 6) : char;
            });
            icon.textContent = glyphs.join('');
            if (tool.stack) {
                icon.classList.add('is-stacked');
                icon.replaceChildren(...glyphs.map(char => {
                    const glyph = document.createElement('span');
                    glyph.textContent = char;
                    return glyph;
                }));
            }
            if (tool.upsideDown) icon.classList.add('is-inverted');
            return icon;
        }

        const icon = document.createElement('canvas');
        icon.className = 'qi-edit-tool-icon';
        icon.width = icon.height = 44;
        const ctx = icon.getContext('2d');
        const center = 22, cell = 34, pad = center - cell;
        if (config.drawEditToolIcon?.(ctx, tool, center, center, cell)) return icon;
        if (config.features.xiangqiPieceIcons) {
            C.drawXiangqiPiece(ctx, center, center, cell * 1.3, tool.label, value[0] === 'r' ? 'red' : 'black');
            return icon;
        }

        if (value === 1 || value === 2 || typeof value === 'string') {
            const color = typeof value === 'string' ? (value[0] === 'w' ? 2 : 1) : value;
            C.draw.stonesBlackWhite(ctx, [[color]], 1, center, cell, cell * 0.44, false);
            if (typeof value === 'string' && value[1] === 'k') {
                ctx.fillStyle = color === 2 ? '#1a1a1a' : '#f7f7f7';
                ctx.font = '19px Segoe UI Symbol, sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('♕', center, center + 1);
            }
        } else if (value === 3 || value === 4) {
            C.draw.colourStone(ctx, center, center, cell * 0.44, value);
        } else if (tool.value === 'shared' || tool.shared) {
            C.paintSharedStone(ctx, center, center, cell * 0.44);
        } else if (tool.value === 'neutral') {
            R.drawNeutralStone(1, 1, ctx, pad, cell, 3);
        } else if (tool.value === 'hole') {
            const style = R.getHoleDisplayStyle();
            if (style === 'hole') R.drawPitHole(1, 1, ctx, pad, cell, 3, (r, c) => r === 1 && c === 1);
            else if (style === 'void') {
                // 显示洞四周剩下的格线，中心保留木色。
                ctx.fillStyle = '#deb887';
                ctx.fillRect(0, 0, 44, 44);
                ctx.strokeStyle = C.GRID_LINE_COLOR;
                ctx.lineWidth = 2.4;
                const gap = 14;
                ctx.beginPath();
                ctx.moveTo(0, center);
                ctx.lineTo(center - gap, center);
                ctx.moveTo(center + gap, center);
                ctx.lineTo(44, center);
                ctx.moveTo(center, 0);
                ctx.lineTo(center, center - gap);
                ctx.moveTo(center, center + gap);
                ctx.lineTo(center, 44);
                ctx.stroke();
            } else R.drawRedBlockHole(1, 1, ctx, pad, cell, 3);
        } else if (tool.value === 'flyover') {
            R.drawFlyover(1, 1, ctx, pad, cell, 3);
        } else if (tool.value === 'forbidden') {
            R.drawForbiddenPoint(1, 1, ctx, pad, cell, 3);
        } else if (tool.value === 'bridge') {
            R.drawBridge(1, 1, ctx, pad, cell, 3);
        } else if (tool.value === 'mine') {
            R.drawMine(1, 1, ctx, pad, cell, 3);
        }
        return icon;
    }

    function createEditToolPicker(select, tools, config) {
        if (!select.parentNode || tools.length < 2) return;
        const wrap = document.createElement('div');
        wrap.className = 'qi-edit-tool-picker hidden';
        const current = document.createElement('button');
        current.type = 'button';
        current.className = 'qi-edit-tool-current';
        const panel = document.createElement('div');
        panel.className = 'qi-edit-tool-panel hidden';
        const chessNames = { k: '王', q: '后', r: '车', b: '象', n: '马', p: '兵', e: '象', f: '士', c: '相', a: '亚' };
        function toolLabel(t) {
            if (/^[♔-♟]/.test(t.label)) return (t.value[0] === 'w' ? '白' : '黑') + (chessNames[t.value[1]] || t.label);
            return t.label;
        }
        function render(button, tool) {
            const icon = makeEditToolIcon(tool, config);
            button.textContent = '';
            if (icon) {
                icon.setAttribute('aria-hidden', 'true');
                button.appendChild(icon);
            }
            button.append(toolLabel(tool));
        }
        function renderCurrent() {
            const tool = tools.find(t => t.value === select.value) || tools[0];
            render(current, tool);
            current.setAttribute('aria-label', '编辑工具 ' + toolLabel(tool));
        }
        const hidePanel = () => {
            panel.classList.add('hidden');
            current.setAttribute('aria-expanded', 'false');
        };
        const cols = tools.some(t => t.cellValue && typeof t.cellValue === 'string') ? 4 : 1;
        panel.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0, 1fr))';
        const items = tools.map(tool => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'qi-edit-tool-item' + (tool.value === 'empty' ? ' is-empty' : '');
            b.addEventListener('click', () => {
                select.value = tool.value;
                select.dispatchEvent(new Event('change', { bubbles: true }));
                hidePanel();
                current.focus();
            });
            panel.appendChild(b);
            return b;
        });
        const renderItems = () => items.forEach((button, i) => {
            button.style.display = select.options[i]?.hidden ? 'none' : '';
            render(button, tools[i]);
        });
        current.addEventListener('click', () => {
            if (!panel.classList.contains('hidden')) return hidePanel();
            renderItems();
            const r = current.getBoundingClientRect();
            panel.classList.remove('hidden');
            panel.style.left = Math.max(4, Math.min(r.left, window.innerWidth - panel.offsetWidth - 4)) + 'px';
            panel.style.top = (r.bottom + 4) + 'px';
            current.setAttribute('aria-expanded', 'true');
        });
        wrap.appendChild(current);
        select.after(wrap);
        document.body.appendChild(panel);
        select.style.display = 'none';
        hidePanel();
        renderCurrent();
        const syncHidden = () => {
            const hidden = select.classList.contains('hidden');
            wrap.classList.toggle('hidden', hidden);
            if (hidden) hidePanel();
        };
        syncHidden();
        new MutationObserver(syncHidden).observe(select, { attributes: true, attributeFilter: ['class'] });
        document.addEventListener('pointerdown', e => {
            if (!wrap.contains(e.target) && !panel.contains(e.target)) hidePanel();
        });
        select.addEventListener('change', renderCurrent);
        window.addEventListener('qiStoneAppearanceChanged', () => {
            renderCurrent();
            if (!panel.classList.contains('hidden')) renderItems();
        });
        window.addEventListener('qiHoleAppearanceChanged', () => {
            renderCurrent();
            if (!panel.classList.contains('hidden')) renderItems();
        });
    }

    function fillEditToolSelect(select, config) {
        if (!select) return;
        const tools = config.editTools?.length ? config.editTools : [
            { value: 'empty', label: '空' },
            { value: 'black', label: '黑子' },
            { value: 'white', label: '白子' }
        ];
        select.replaceChildren(...tools.map(t => new Option(t.label, t.value)));
        createEditToolPicker(select, tools, config);
    }

    function bindMobileColorStatus(status) {
        if (!status) return;
        const sides = { 黑: 'black', 白: 'white', 红: 'red', 蓝: 'blue', 绿: 'green', 先手: 'sente', 后手: 'gote' };
        const update = () => {
            const label = status.textContent.trim();
            const role = label.includes('重连') ? 'reconnecting'
                : label.startsWith('本地对战') ? 'local'
                : /^(观战|未选择阵营)$/.test(label) ? 'spectator' : 'player';
            const side = role === 'player' && sides[label.match(/先手|后手|[黑白红蓝绿]/)?.[0]];
            status.title = label;
            status.dataset.mobileRole = role;
            if (side) status.dataset.mobileSide = side;
            else delete status.dataset.mobileSide;
        };
        update();
        // 棋类插件继续更新原来的状态文字，手机端图标跟随文字变化。
        new MutationObserver(update).observe(status, { childList: true, characterData: true, subtree: true });
    }

    function bindResponsiveEditActions(editControls) {
        const actions = editControls?.querySelector('.room-edit-actions');
        const rightButtons = editControls?.closest('.room-top-panel')?.querySelector('.right-buttons');
        if (!actions || !rightButtons) return;
        const mobile = window.matchMedia('(max-width: 700px)');
        const positionActions = () => {
            if (mobile.matches) rightButtons.before(actions);
            else editControls.appendChild(actions);
        };
        mobile.addEventListener('change', positionActions);
        positionActions();
    }

    function applyShellChrome(config, gameType) {
        const features = config.features || {};
        document.title = config.title;
        const titleEl = document.getElementById('gameTitleInfo');
        if (titleEl) titleEl.textContent = config.title;
        const komiInfo = document.getElementById('komiInfo');
        if (komiInfo) komiInfo.textContent = config.defaultKomiText;
        const rulesTitle = document.getElementById('rulesTitle');
        if (rulesTitle) rulesTitle.textContent = config.title;
        const rulesBody = document.getElementById('rulesBody');
        if (rulesBody) rulesBody.innerHTML = config.rulesHtml;

        const sizeSel = document.getElementById('boardSizeSelect');
        fillBoardSizeSelect(sizeSel, config);
        if (sizeSel) {
            sizeSel.style.display = features.hideBoardSize ? 'none' : sizeSel.style.display;
            if (features.hideBoardSize) sizeSel.hidden = true;
        }

        const edit = document.getElementById('editControls');
        if (edit) {
            if (features.editBoard) edit.dataset.qiEditFeature = '1';
            else delete edit.dataset.qiEditFeature;
            edit.hidden = !features.editBoard;
        }
        const category = window.QiGameCatalog?.games.find(game => game.id === gameType)?.category;
        const stoneCategories = ['围棋/占地', '五子棋/成型', '不围棋/封锁', '结子棋/成型', '贯棋/连接', '国际跳棋/全歼', '跳达棋/到达'];
        const hasStoneShape = stoneCategories.includes(category);
        window.QiRoomPreferences.init(gameType, config.title,
            hasStoneShape && gameType !== 'nogrid-weiqi' && gameType !== 'coin-weiqi');
        if (features.editBoard) {
            fillEditToolSelect(document.getElementById('editToolSelect'), config);
            bindResponsiveEditActions(edit);
        }

        const setHidden = (id, on) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.hidden = !on;
            if (!on && el.style) {
                if (id === 'replayMinesRow' || id === 'replayPerspectiveRow') el.style.display = 'none';
            }
        };
        setHidden('replayMinesRow', !!features.replayMines);
        setHidden('replayPerspectiveRow', !!features.replayPerspective);
        setHidden('showLibertyStonesLabel', !!features.nogridExtras);
        setHidden('showAdjacentLinesLabel', !!features.nogridExtras);
        setHidden('showLibertyLabel', !!features.continuousExtras);
        setHidden('showGridLabel', !!features.continuousExtras);
        setHidden('sideSelect', !!features.versusMinesweeper);
        setHidden('scoreCompoundRow', !!features.russianCompound);

        const titleEl2 = document.getElementById('gameTitleInfo');
        const komiEl = document.getElementById('komiInfo');
        if (features.versusMinesweeper) {
            // 对战扫雷没有贴目：只藏贴目位，游戏名照常显示（与其它非棋类一致）
            if (komiEl) komiEl.hidden = true;
            if (titleEl2) titleEl2.hidden = false;
        }

        const palette = document.getElementById('bottomPalette');
        const vlBags = document.getElementById('vlBagsPalette');
        const qdBags = document.getElementById('quoridorBagsPalette');
        const dyeingBags = document.getElementById('dyeingBagsPalette');
        const boardAndInfo = document.getElementById('boardAndInfo');
        const useCompound = !!features.compoundPalette;
        const useVlBags = !!features.vlBags;
        const useQdBags = !!features.quoridorBags;
        const useDyeingBags = !!features.dyeingBags;
        const useRussian = !!features.russianCompound;
        const useShogiBags = !!features.shogiBags;

        if (palette) palette.hidden = !useCompound;
        if (vlBags) vlBags.hidden = !useVlBags;
        if (qdBags) qdBags.hidden = !useQdBags;
        if (dyeingBags) dyeingBags.hidden = !useDyeingBags;

        if (useRussian) {
            const host = document.getElementById('compoundTransformButtons');
            const transforms = palette && palette.querySelector('.transform-buttons');
            const pieceRow = document.getElementById('shapeSelector');
            if (host && transforms && transforms.parentElement !== host) host.appendChild(transforms);
            if (pieceRow) pieceRow.hidden = true;
            if (palette) palette.hidden = true;
        } else {
            const host = document.getElementById('compoundTransformButtons');
            const transforms = host && host.querySelector('.transform-buttons');
            if (palette && transforms && transforms.parentElement !== palette) {
                palette.appendChild(transforms);
            }
            const pieceRow = document.getElementById('shapeSelector');
            if (pieceRow) pieceRow.hidden = false;
        }

        if (useCompound || useVlBags || useQdBags || useDyeingBags) {
            if (boardAndInfo) boardAndInfo.classList.add('board-and-info--palette-stack');
        } else if (boardAndInfo) {
            boardAndInfo.classList.remove('board-and-info--palette-stack');
        }

        document.body.classList.toggle('qi-room-has-palette', useCompound || useRussian);
        document.body.classList.toggle('qi-room-has-vl-bags', useVlBags);
        document.body.classList.toggle('qi-room-has-qd-bags', useQdBags);
        document.body.classList.toggle('qi-room-has-dyeing-bags', useDyeingBags);
        document.body.classList.toggle('qi-room-shogi-bags', useShogiBags);
        document.body.classList.toggle('qi-room-transparent-canvas', !!features.transparentCanvas);
        document.body.classList.toggle('qi-room-circular-chess', !!features.circularChess);
        document.body.classList.toggle('qi-room-xiangqi', !!features.xiangqi);
        document.body.classList.toggle('qi-room-chess', !!features.chess);
        document.body.classList.toggle('qi-room-makruk', !!features.makruk);
        document.body.classList.toggle('qi-room-shogi', !!features.shogi);
        document.body.classList.toggle('qi-room-janggi', !!features.janggi);
        document.body.classList.toggle('qi-room-hexagon-xiangqi', !!features.hexagonXiangqi);
        document.body.classList.toggle('qi-room-dual-boards', !!features.dualBoards);
        document.body.classList.toggle('qi-room-versus-ms', !!features.versusMinesweeper);

        const boardViewStack = document.getElementById('boardViewStack');
        const dual = document.getElementById('dualBoardsContainer');
        const msWrap = document.getElementById('msBoardWrap');
        if (boardViewStack) boardViewStack.hidden = !!(features.dualBoards || features.versusMinesweeper);
        if (dual) dual.hidden = !features.dualBoards;
        if (msWrap) msWrap.hidden = !features.versusMinesweeper;

        const boardContainer = document.getElementById('boardContainer');
        if (boardContainer) {
            boardContainer.classList.toggle('xiangqi-board-wrap', !!features.xiangqi);
        }

        if (features.xiangqi) {
            const blackTitle = document.getElementById('goTimerBlackTitle');
            const whiteTitle = document.getElementById('goTimerWhiteTitle');
            const sideDot = (color) =>
                `<span class="qi-side-dot qi-side-dot--${color}" aria-hidden="true"></span>`;
            if (features.shogi) {
                if (blackTitle) blackTitle.textContent = '▲ 先手';
                if (whiteTitle) whiteTitle.textContent = '△ 后手';
            } else if (features.dyeingBags) {
                if (blackTitle) blackTitle.innerHTML = sideDot('red') + '红方';
                if (whiteTitle) whiteTitle.innerHTML = sideDot('green') + '绿方';
            } else if (features.chess || features.makruk) {
                if (blackTitle) blackTitle.innerHTML = sideDot('white') + '白方';
                if (whiteTitle) whiteTitle.innerHTML = sideDot('black') + '黑方';
            } else if (features.janggi) {
                if (blackTitle) blackTitle.innerHTML = sideDot('blue') + '蓝方';
                if (whiteTitle) whiteTitle.innerHTML = sideDot('red') + '红方';
        } else {
                if (blackTitle) blackTitle.innerHTML = sideDot('red') + '红方';
                if (whiteTitle) whiteTitle.innerHTML = sideDot('black') + '黑方';
            }
            // 允许虚着的象棋变种（朝鲜将棋、磁性象棋）保留「虚着」按钮：
            // 不做将死/困毙判断的棋种，无子可动时只能靠虚着把行棋权交出去
            const keepPass = features.janggi || features.allowPass;
            const hideIds = keepPass
                ? ['estimateBtn', 'endReqBtn']
                : ['estimateBtn', 'passBtn', 'endReqBtn'];
            hideIds.forEach((id) => {
                const b = document.getElementById(id);
                if (b) b.style.display = 'none';
            });
            const showNum = document.querySelector('.show-numbers-label');
            if (showNum) showNum.hidden = true;
            const komiEl = document.getElementById('komiInfo');
            if (komiEl) komiEl.hidden = true;
        }

        if (features.versusMinesweeper) {
            ['estimateBtn', 'tryPlayBtn', 'passBtn', 'undoBtn', 'drawBtn', 'endReqBtn', 'importBtn', 'exportBtn'].forEach((id) => {
                const b = document.getElementById(id);
                if (b) b.style.display = 'none';
            });
            const showNum = document.querySelector('.show-numbers-label');
            if (showNum) showNum.hidden = true;
            const blackBlk = document.getElementById('goTimerBlack');
            const whiteBlk = document.getElementById('goTimerWhite');
            if (blackBlk) blackBlk.hidden = true;
            if (whiteBlk) whiteBlk.hidden = true;
        }

        /* WxD / 路墙棋：用公共限时弹窗，无形势判断与数点 */
        if (features.customTimeControl) {
            ['estimateBtn', 'passBtn', 'endReqBtn'].forEach((id) => {
                const b = document.getElementById(id);
                if (b) b.style.display = 'none';
            });
        }

        // 形势判断按钮与贴目信息：**默认隐藏**，棋种在 shell.features.showEstimate 里声明才显示。
        // 围棋类（含翻转围棋、旋转/漂移围棋等）都声明了；WxD棋声明它是为了保持现状——它另有
        // customTimeControl 隐掉按钮、贴目照旧显示；黑白棋/三角黑白棋现状本来就都隐藏，无需声明。
        // 不围棋、不夹棋、五子棋等非围棋类一律看不到这两样。
        if (!features.showEstimate) {
            const estimateBtn = document.getElementById('estimateBtn');
            if (estimateBtn) estimateBtn.style.display = 'none';
            const komiInfoEl = document.getElementById('komiInfo');
            if (komiInfoEl) komiInfoEl.hidden = true;
        }
        if (features.quoridorBags) {
            const showNum = document.querySelector('.show-numbers-label');
            if (showNum) showNum.hidden = true;
            const komiEl2 = document.getElementById('komiInfo');
            if (komiEl2) komiEl2.hidden = true;
        }

        if (features.zoomScroll) {
            document.body.classList.remove('qi-room-no-zoom');
            const canvas = document.getElementById('goBoard');
            if (canvas) canvas.style.touchAction = 'none';
        } else {
            document.body.classList.add('qi-room-no-zoom');
            const canvas = document.getElementById('goBoard');
            if (canvas) canvas.style.touchAction = '';
        }

        const markPanel = document.getElementById('boardMarkPanel');
        if (markPanel && config.boardMarkTitle) markPanel.title = config.boardMarkTitle;
    }

    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = () => resolve();
            s.onerror = () => reject(new Error('Failed to load ' + src));
            document.head.appendChild(s);
        });
    }

    async function boot() {
        const room = parseRoomFromPath();
        if (!room) {
            if (typeof qiAlert === 'function') qiAlert('无效的房间链接。');
            else alert('无效的房间链接。');
            throw new Error('Invalid room URL');
        }

        // 须在插件 mount（创建 WebSocket）之前挂钩，否则自建 WS 的棋种收不到聊天广播
        if (!window.__qiTsumego) RoomChat.installWebSocketHook();

        const pluginVersion = room.gameType === 'non-rectangular-weiqi' ? '?v=3' : '';
        await loadScript('/qi/room-plugins/' + room.gameType + '-room.js' + pluginVersion);

        const plugin = window.RoomPlugins && window.RoomPlugins[room.gameType];
        if (!plugin || typeof plugin.mount !== 'function') {
            if (typeof qiAlert === 'function') qiAlert('未知棋种：' + room.gameType);
            else alert('未知棋种：' + room.gameType);
            throw new Error('Plugin missing for ' + room.gameType);
        }

        const config = plugin.shell;
        if (!config || typeof config !== 'object') {
            throw new Error('Plugin shell config missing for ' + room.gameType);
        }

        const roomPassword = sessionStorage.getItem('roomPassword_' + room.roomId) || null;
        // 按插件声明加载共用绘制或基础棋类，其他房间不增加请求。
        if (config.scripts) await Promise.all(config.scripts.map(loadScript));
        applyShellChrome(config, room.gameType);
        bindMobileColorStatus(document.getElementById('colorStatus'));

        if (config.features && config.features.xiangqi) {
            // 染色象棋 / 国际象棋等：规则内联在插件内，不加载通用象棋规则
            const inlineRules = config.features.dyeingBags
                || config.features.chess
                || config.features.makruk
                || config.features.shogi
                || config.features.janggi
                || config.features.hexagonXiangqi;
            if (!inlineRules) {
                // ?v= 后缀避免命中旧缓存（旧版 rules 无 flipped，象棋插件会取到 undefined）
                await loadScript('/qi/xiangqi-rules.js?v=3');
                if (!window.QiXiangqiRules || typeof window.QiXiangqiRules.createInitialBoard !== 'function' || !window.QiXiangqiRules.flipped) {
                    throw new Error('QiXiangqiRules missing after loading xiangqi-rules.js');
                }
            }
            if (document.fonts && document.fonts.load) {
                try {
                    await document.fonts.load('48px XiangqiPiece');
                } catch (_) { /* 仍继续；插件内会再尝试 redraw */ }
            }
        }

        plugin.mount({
            gameType: room.gameType,
            roomId: room.roomId,
            roomPassword,
            config: {
                title: config.title,
                minLib: config.minLib,
                recordDownloadPrefix: config.recordDownloadPrefix,
                standardWeiqiMatchTime: config.standardWeiqiMatchTime,
                boardSizeMin: config.boardSizeMin,
                boardSizeMax: config.boardSizeMax,
                features: config.features,
                editTools: config.editTools,
                useBenson: config.useBenson
            }
        });

        // 统一铺棋盘木纹（要不要铺见棋种 shell.features.woodTexture）
        applyBoardWoodTextureForGame(config);

        // 壳层统一绑定标记折叠，避免部分棋种插件未初始化导致 expand 无效
        ensureBoardMarkFoldControls();
        initMatchLayout();

        // 聊天 UI 延至下一帧绑定。
        requestAnimationFrame(() => {
            if (!window.__qiTsumego) try { RoomChat.init(); } catch (e) { console.warn('RoomChat.init failed', e); }
        });
    }

    /**
     * 建页后铺棋盘木纹：**是否铺由棋种自己在 shell.features.woodTexture 里声明**（默认不铺），
     * 新增棋种不用再来改这个公共文件。
     * 异形棋盘（画布自绘木色）不在这里处理——它们由插件用 QiSquareWeiqiCanvas.getWoodFill() 自己填。
     */
    function applyBoardWoodTextureForGame(config) {
        if (!config || !config.features || config.features.woodTexture !== true) return;
        if (document.body.classList.contains('qi-room-transparent-canvas')) return;
        const C = window.QiSquareWeiqiCanvas;
        if (!C || typeof C.applyBoardWoodTexture !== 'function') return;
        const canvas = document.getElementById('goBoard');
        if (!canvas) return;
        // 放到首帧之后算，避免拖慢进房（生成一张约 200ms，之后按画布缓存）
        const run = () => C.applyBoardWoodTexture(canvas);
        if (window.requestAnimationFrame) window.requestAnimationFrame(run);
        else run();
    }

    function initMatchLayout() {
        if (!document.body.classList.contains('qi-match')) return;
        window.QiBoardRoomClient.initBoardPen();
        // 跳至首尾也走棋种自身的进度条事件，兼容实战、试下和棋谱回放。
        const slider = document.getElementById('replaySlider');
        for (const [id, limit] of [['replayStartBtn', 'min'], ['replayLatestBtn', 'max']]) {
            document.getElementById(id).onclick = () => {
                if (slider.disabled) return;
                slider.value = slider[limit];
                slider.dispatchEvent(new Event('input', { bubbles: true }));
            };
        }

        // 各插件用空串或全角空格清空比分，自动收起空的信息栏。
        const score = document.querySelector('.score-box');
        const fields = [document.getElementById('turnDisplay'), ...score.querySelectorAll('#scoreTitle, #scoreBoard, #leadInfo')];
        function refreshScore() {
            for (const field of fields) field.classList.toggle('is-blank', !field.textContent.trim() && !field.childElementCount);
        }
        const changes = new MutationObserver(refreshScore);
        for (const field of fields) changes.observe(field, { childList: true, subtree: true, characterData: true });
        refreshScore();
    }

    function ensureBoardMarkFoldControls() {
        const C = window.QiSquareWeiqiCanvas;
        if (!C || typeof C.initBoardMarkFoldDom !== 'function') return;
        const panel = document.getElementById('boardMarkPanel');
        const foldBtn = document.getElementById('boardMarkFoldBtn');
        const expandBtn = document.getElementById('boardMarkExpandBtn');
        C.initBoardMarkFoldDom(panel, foldBtn, expandBtn);
        const sel = document.getElementById('boardMarkSelect');
        if (sel && sel.options.length === 0 && typeof C.initBoardMarkSelectDom === 'function') {
            const chars = ['?', '!'];
            for (let i = 0; i < 26; i++) chars.push(String.fromCharCode(65 + i));
            chars.push('△', '▽', '♡', '○', '◇', '□', '☆', '×', '🚩');
            C.initBoardMarkSelectDom(sel, chars);
        } else if (sel && typeof C.refreshBoardMarkGrid === 'function') {
            C.refreshBoardMarkGrid(sel);   // 插件已填过 select：确保网格与高亮已建立
        }
    }

    /** 房间预设聊天：服务端按当前座位发送可选文案。 */
    const RoomChat = (function () {
        let socket = null;
        let getWs = null;
        let onRoomMessage = null;
        let presets = [];
        let ready = false;
        const sendTimestamps = [];
        const RATE_WINDOW_MS = 10000;
        const RATE_MAX = 3;

        function formatTime(at) {
            const d = new Date(typeof at === 'number' ? at : Date.now());
            const hh = String(d.getHours()).padStart(2, '0');
            const mm = String(d.getMinutes()).padStart(2, '0');
            return hh + ':' + mm;
        }

        function appendEntry(entry) {
            const log = document.getElementById('roomChatLog');
            if (!log || !entry) return;
            const line = document.createElement('div');
            line.className = 'room-chat-line';

            const meta = document.createElement('span');
            meta.className = 'room-chat-meta';
            // 发送人称呼由服务端按「观战者N / 入座者N / 执方」写入 senderLabel
            const who = entry.senderLabel || '观战者';
            meta.textContent = formatTime(entry.at) + ' ' + who + '：';

            const body = document.createElement('span');
            body.className = 'room-chat-body';
            body.textContent = entry.content || '';

            line.appendChild(meta);
            line.appendChild(body);
            log.appendChild(line);
            log.scrollTop = log.scrollHeight;
        }

        function syncSelectFace() {
            const sel = document.getElementById('roomChatSelect');
            const face = document.getElementById('roomChatSelectFace');
            if (!sel || !face) return;
            const opt = sel.selectedIndex >= 0 && sel.selectedOptions
                ? sel.selectedOptions[0]
                : null;
            // 闭合态由 face 显示完整文案并用 CSS 截断为 ...；option 本身始终保留全文
            const full = opt ? (opt.getAttribute('data-full') || opt.textContent || '') : '';
            face.textContent = full;
            face.title = full;
        }

        function clearSelection() {
            const sel = document.getElementById('roomChatSelect');
            if (!sel) return;
            // 不提供空白 option，用 selectedIndex=-1 表示「当前未选」
            sel.selectedIndex = -1;
            syncSelectFace();
        }

        function fillSelect() {
            const sel = document.getElementById('roomChatSelect');
            if (!sel) return;
            const btn = document.getElementById('roomChatSendBtn');
            if (btn) btn.disabled = presets.length === 0;
            sel.innerHTML = '';
            if (!presets.length) {
                sel.disabled = true;
                clearSelection();
                return;
            }
            sel.disabled = false;
            for (const p of presets) {
                const opt = document.createElement('option');
                opt.value = p.id;
                // 下拉列表必须显示完整内容；闭合态截断交给 .room-chat-select-face
                opt.textContent = p.content;
                opt.setAttribute('data-full', p.content);
                sel.appendChild(opt);
            }
            clearSelection();
        }

        function hookSocket(ws) {
            if (!ws || ws.__roomChatHooked) return;
            ws.__roomChatHooked = true;
            ws.addEventListener('close', () => { if (socket === ws) setSocket(null); });
            ws.addEventListener('message', (e) => {
                if (socket && socket !== ws) return;
                let msg;
                try {
                    msg = JSON.parse(e.data);
                } catch (_) {
                    return;
                }
                if (!msg || typeof msg !== 'object') return;
                // 这里是所有棋类共用的消息入口，包含自建连接及自行处理同步回合的棋类。
                if (consumeIncoming(msg)) e.stopImmediatePropagation?.();
                else onRoomMessage?.(msg);
            }, true);
        }

        function resolveSocket() {
            if (typeof getWs === 'function') {
                try {
                    const w = getWs();
                    if (w) {
                        hookSocket(w);
                        if (w.readyState === 1) return w;
                    }
                } catch (_) { /* ignore */ }
            }
            if (socket) {
                hookSocket(socket);
                if (socket.readyState === 1) return socket;
            }
            return null;
        }

        function allowSendByRate() {
            const now = Date.now();
            while (sendTimestamps.length && now - sendTimestamps[0] >= RATE_WINDOW_MS) {
                sendTimestamps.shift();
            }
            if (sendTimestamps.length >= RATE_MAX) return false;
            sendTimestamps.push(now);
            return true;
        }

        function sendSelected() {
            const sel = document.getElementById('roomChatSelect');
            if (!sel || !sel.value) return;
            const messageId = sel.value;
            const ws = resolveSocket();
            if (!ws) {
                if (typeof qiAlert === 'function') qiAlert('尚未连接房间，请稍后再试');
                return;
            }
            if (!allowSendByRate()) {
                if (typeof qiAlert === 'function') qiAlert('发送过于频繁，请稍后再试');
                return;
            }
            try {
                ws.send(JSON.stringify({ type: 'chat', messageId }));
                clearSelection();
            } catch (e) {
                if (typeof qiAlert === 'function') qiAlert('发送失败');
            }
        }

        function consumeIncoming(msg) {
            if (!msg || typeof msg !== 'object') return false;
            if (msg.type === 'chatPresets') {
                presets = Array.isArray(msg.presets) ? msg.presets : [];
                if (ready) fillSelect();
                return true;
            }
            if (msg.type === 'chat') {
                appendEntry(msg);
                return true;
            }
            if (msg.type === 'chatHistory') {
                const log = document.getElementById('roomChatLog');
                if (log) log.innerHTML = '';
                const list = Array.isArray(msg.messages) ? msg.messages : [];
                for (const entry of list) appendEntry(entry);
                return true;
            }
            if (msg.type === 'chatError') {
                if (typeof qiAlert === 'function') qiAlert(msg.message || '聊天发送失败');
                return true;
            }
            return false;
        }

        function bindSlotContext(ctx) {
            if (!ctx) return;
            if (ctx.onRoomMessage) onRoomMessage = ctx.onRoomMessage;
            if (typeof ctx.getWs === 'function') getWs = ctx.getWs;
            if (typeof getWs === 'function') {
                try { hookSocket(getWs()); } catch (_) { /* ignore */ }
            }
        }

        function setSocket(ws) {
            if (socket === ws) return;
            socket = ws;
            presets = [];
            if (ready) fillSelect();
            hookSocket(socket);
        }

        function installWebSocketHook() {
            if (installWebSocketHook.done) return;
            installWebSocketHook.done = true;
            const Native = window.WebSocket;
            if (!Native) return;
            try {
                window.WebSocket = class RoomChatWebSocket extends Native {
                    constructor(url, protocols) {
                        if (protocols === undefined) super(url);
                        else super(url, protocols);
                        try {
                            if (String(url || '').indexOf('/qi/ws') !== -1) {
                                setSocket(this);
                                if (typeof globalThis.qiRegisterRoomSocket === 'function') {
                                    globalThis.qiRegisterRoomSocket(this);
                                }
                            }
                        } catch (_) { /* ignore */ }
                    }
                };
            } catch (e) {
                console.warn('RoomChat WebSocket hook failed', e);
            }
        }

        function init() {
            if (ready) return;
            ready = true;
            const btn = document.getElementById('roomChatSendBtn');
            if (btn) btn.onclick = sendSelected;
            const sel = document.getElementById('roomChatSelect');
            if (sel) {
                sel.addEventListener('change', syncSelectFace);
                sel.addEventListener('input', syncSelectFace);
                sel.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        sendSelected();
                    }
                });
            }
            fillSelect();
        }

        return {
            init,
            installWebSocketHook,
            setSocket,
            bindSlotContext,
            consumeIncoming
        };
    })();
    window.RoomChat = RoomChat;

    boot().catch((err) => {
        console.error(err);
        if (typeof qiAlert === 'function') qiAlert('房间页加载失败。');
    });
})();
