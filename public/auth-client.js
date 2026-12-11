(function () {
  "use strict";
  const roomSockets = new Set();
  let user = null;
  let currentSubGameId = window.__qiRoomRoute?.gameType || null;
  const roomSlots = { player1: null, player2: null };
  let soloMode = null;
  let soloOccupied = false;
  let roomMatchStarted = false;
  const login = document.getElementById("lobbyLoginBtn") || document.getElementById("roomLoginBtn");
  const isRoom = !!window.__qiRoomRoute && !window.__qiTsumego;

  async function refreshSocket(socket) {
    socket._qiAuthRefreshPending = true;
    if (!socket._qiJoined || socket.readyState !== 1 || socket._qiAuthRefreshing || !user) return;
    socket._qiAuthRefreshing = true;
    socket._qiAuthRefreshPending = false;
    try {
      const response = await fetch("/qi/auth/socket-ticket", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}"
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (socket.readyState === 1) socket.send(JSON.stringify({ type: "authenticate", ticket: data.ticket }));
    } catch (_) {
      if (window.qiAlert) window.qiAlert("已登入，但房间身份同步失败，请重新进入房间。");
    } finally { socket._qiAuthRefreshing = false; }
  }

  // 死活题页（room.html 注入 __qiTsumego）同样显示登入并走同一套账户菜单；
  // 它没有真实房间 socket（roomSockets 为空），所以下面的身份同步自然空转
  if (login) {
    let loading = false;
    let reloadPending = false;
    const isLobby = login.id === "lobbyLoginBtn";
    const menu = document.createElement("div");
    menu.id = "qiAccountMenu";
    menu.hidden = true;
    menu.className = "qi-account-menu";
    menu.setAttribute("role", "menu");
    const ratingInfo = document.createElement('div');
    ratingInfo.className = 'qi-account-rating';
    ratingInfo.setAttribute('role', 'status');
    if (isLobby) menu.classList.add('qi-account-menu--ratings');
    menu.append(ratingInfo);
    const logout = document.createElement("button");
    logout.type = "button";
    logout.setAttribute("role", "menuitem");
    logout.textContent = "登出";
    menu.append(logout);
    document.body.append(menu);

    function closeMenu(focus) {
      menu.hidden = true;
      login.setAttribute("aria-expanded", "false");
      if (focus) login.focus();
    }
    function render(nextUser) {
      const previousId = window.qiAccountUserId;
      user = nextUser;
      window.qiAccountUserId = user?.id ?? null;
      if (previousId !== window.qiAccountUserId) window.dispatchEvent(new Event("qiAccountChanged"));
      const chars = user ? [...user.username] : [];
      const label = login.querySelector(".room-mobile-label") || login;
      label.textContent = user ? chars.slice(0, 8).join("") + (chars.length > 8 ? "…" : "") : "登入";
      login.title = user ? user.username : "登入";
      login.classList.toggle("qi-account-name", !!user);
      if (isLobby) login.classList.toggle("header-action-btn", !user);
      login.setAttribute("aria-label", user ? user.username + "，账户菜单" : "登入");
      if (user) {
        login.setAttribute("aria-haspopup", "menu");
        login.setAttribute("aria-controls", menu.id);
      } else {
        login.removeAttribute("aria-haspopup");
        login.removeAttribute("aria-controls");
      }
      closeMenu(false);
      if (isLobby) {
        window.qiLobbyAccountId = user?.id ?? null;
        window.dispatchEvent(new Event("qiLobbyAccountRefreshed"));
      }
    }
    function announce() {
      try { localStorage.setItem("qiAuthChanged", Date.now() + ":" + Math.random()); } catch (_) {}
    }
    function positionMenu() {
      const rect = login.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(rect.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8)) + 'px';
      menu.style.top = Math.max(8, Math.min(rect.bottom + 6, innerHeight - menu.offsetHeight - 8)) + 'px';
    }
    async function loadRatings() {
      const accountId = user.id;
      ratingInfo.textContent = '等级分读取中…';
      positionMenu();
      try {
        const response = await fetch('/qi/auth/ratings', { cache: 'no-store' });
        if (!response.ok) throw new Error('等级分暂时不可用');
        const data = await response.json();
        if (!user || user.id !== accountId || menu.hidden) return;
        const integerRating = rating => Math.floor(Number(rating));
        const label = row => row ? `${integerRating(row.rating)} (${row.rank})` : '1500 (1k)';
        ratingInfo.replaceChildren();
        const summary = document.createElement('div');
        summary.className = 'qi-account-rating-summary';
        const total = document.createElement('div');
        total.className = 'qi-account-rating-total';
        total.textContent = '总等级分：' + label(data.overall);
        summary.append(total);
        ratingInfo.append(summary);
        if (isRoom && currentSubGameId) {
          const game = data.games.find(row => row.sub_game_id === currentSubGameId);
          const counts = data.match_stats_by_game?.[currentSubGameId] ?? game?.match_stats;
          const stats = document.createElement('div');
          stats.className = 'qi-account-match-stats';
          const name = document.createElement('strong');
          name.textContent = game?.game_name || window.QiGameCatalog?.getGameName(currentSubGameId) || currentSubGameId;
          const current = document.createElement('div');
          current.textContent = '等级分：' + label(game);
          stats.append(name, current);
          for (const [title, key] of [['对局场数', 'total'], ['胜场数', 'wins'], ['负场数', 'losses']]) {
            const line = document.createElement('div');
            line.textContent = `${title}：${counts?.[key] ?? 0}`;
            stats.append(line);
          }
          ratingInfo.append(stats);
        }
        if (isLobby) {
          const list = document.createElement('div');
          list.className = 'qi-account-game-ratings';
          list.tabIndex = 0;
          const table = document.createElement('table');
          table.setAttribute('aria-label', '棋类战绩，按等级分从高到低排列');
          const header = table.createTHead().insertRow();
          for (const label of ['', '胜场', '等级分', '段位']) {
            const cell = document.createElement('th');
            cell.scope = 'col';
            cell.textContent = label;
            if (!label) cell.setAttribute('aria-label', '棋类名称');
            header.append(cell);
          }
          const body = table.createTBody();
          const games = [...data.games].sort((a, b) => Number(b.rating) - Number(a.rating) || a.sub_game_id.localeCompare(b.sub_game_id));
          for (const game of games) {
            const row = body.insertRow();
            row.className = 'qi-account-game-rating';
            row.dataset.game = game.sub_game_id;
            const name = document.createElement('th');
            name.scope = 'row';
            name.className = 'qi-account-game-name';
            name.textContent = game.game_name || window.QiGameCatalog?.getGameName(game.sub_game_id) || game.sub_game_id;
            name.title = name.textContent;
            row.append(name);
            const wins = row.insertCell();
            wins.className = 'qi-account-game-wins';
            wins.textContent = `${game.match_stats?.wins ?? '—'}/${game.match_stats?.total ?? '—'}`;
            const score = row.insertCell();
            score.className = 'qi-account-game-score';
            score.textContent = String(integerRating(game.rating));
            const rank = row.insertCell();
            rank.className = 'qi-account-game-rank';
            rank.textContent = game.rank;
          }
          if (!games.length) {
            const empty = body.insertRow().insertCell();
            empty.colSpan = 4;
            empty.className = 'qi-account-ratings-empty';
            empty.textContent = '暂无棋类评分记录';
          }
          list.append(table);
          ratingInfo.append(list);
        }
      } catch (_) {
        if (!user || user.id !== accountId || menu.hidden) return;
        ratingInfo.textContent = '等级分暂时不可用';
      }
      positionMenu();
    }
    login.onclick = () => {
      if (!user) {
        const returnTo = location.pathname + location.search + location.hash;
        // 死活题的棋盘嵌在宿主页（/qi/tsumego）的 iframe 里，而登录页 CSP frame-ancestors 'none'
        // 不允许内嵌：嵌入时改为整个顶层窗口跳转，回跳地址用宿主页而不是视图页
        if (window.__qiTsumego && window.parent !== window) {
          window.top.location.href = "/qi/login?returnTo="
            + encodeURIComponent(returnTo.replace("/qi/tsumego-view", "/qi/tsumego"));
          return;
        }
        location.href = "/qi/login?returnTo=" + encodeURIComponent(returnTo);
        return;
      }
      if (!menu.hidden) return closeMenu(false);
      menu.hidden = false;
      login.setAttribute("aria-expanded", "true");
      void loadRatings();
      logout.focus();
    };
    document.addEventListener("pointerdown", e => {
      if (!menu.contains(e.target) && !login.contains(e.target)) closeMenu(false);
    });
    document.addEventListener("focusin", e => {
      if (!menu.contains(e.target) && !login.contains(e.target)) closeMenu(false);
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && !menu.hidden) { e.preventDefault(); closeMenu(true); }
    });
    window.addEventListener("resize", () => closeMenu(false));
    window.addEventListener('scroll', event => {
      if (!(event.target instanceof Node) || !menu.contains(event.target)) closeMenu(false);
    }, true);
    logout.onclick = async () => {
      logout.disabled = true;
      try {
        const response = await fetch("/qi/auth/logout", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: "{}"
        });
        if (!response.ok) throw new Error("登出失败，请重试。");
        render(null);
        announce();
      } catch (e) {
        if (window.qiAlert) window.qiAlert(e.message);
      } finally { logout.disabled = false; }
    };
    async function load() {
      if (loading) { reloadPending = true; return; }
      loading = true;
      try {
        const response = await fetch("/qi/auth/me", { cache: "no-store" });
        if (!response.ok) return;
        const nextUser = (await response.json()).user;
        const changed = String(user?.id || "") !== String(nextUser?.id || "");
        render(nextUser);
        if (changed && user) for (const socket of roomSockets) void refreshSocket(socket);
      } catch (_) { /* 网络恢复后再次读取 */ }
      finally {
        loading = false;
        if (reloadPending) { reloadPending = false; void load(); }
      }
    }
    window.addEventListener("pageshow", load);
    window.addEventListener("focus", load);
    window.addEventListener("storage", e => { if (e.key === "qiAuthChanged") void load(); });
    void load();
  }

  if (!isRoom) return;
  window.__qiPlayerIdentities = {};
  function playerRankLabel(rank) {
    const match = /^(\d+)([dk])$/.exec(rank || '1k');
    return match ? match[1] + (match[2] === 'd' ? '段' : '级') : '1级';
  }
  function updateTitles() {
    for (const slot of ["player1", "player2"]) {
      const title = document.querySelector('[data-go-timer="' + slot + '"] .go-timer-title')
        || document.getElementById(slot === "player1" ? "goTimerBlackTitle" : "goTimerWhiteTitle");
      if (!title) continue;
      const previous = title.querySelector(".qi-player-username");
      let rankSpan = title.querySelector('.qi-player-rank');
      const username = window.__qiPlayerIdentities[slot]?.username;
      title.classList.toggle("qi-timer-has-username", !!username);
      let leftStatus = title.querySelector(".qi-player-left-status");
      if (username) {
        // 只处理执方标签的文字，用户名本身可能也包含“(已退出)”。
        const labelNodes = [...title.childNodes].filter(node => node.nodeType === Node.TEXT_NODE);
        const labelHasLeft = labelNodes.some(node => node.textContent.includes('(已退出)'));
        const hasLeft = soloMode === "local" ? roomMatchStarted && !soloOccupied
          : roomSlots[slot] === null ? labelHasLeft || !!leftStatus : roomMatchStarted && !roomSlots[slot];
        for (const node of labelNodes) {
          if (node.textContent.includes('(已退出)')) node.textContent = node.textContent.replace('(已退出)', '');
        }
        if (hasLeft) {
          if (!leftStatus) {
            leftStatus = document.createElement("span");
            leftStatus.className = "qi-player-left-status";
            leftStatus.textContent = '\u00a0(已退出)';
          }
        } else if (leftStatus) {
          leftStatus.remove();
          leftStatus = null;
        }
      } else if (leftStatus) {
        leftStatus.replaceWith(document.createTextNode("(已退出)"));
        leftStatus = null;
      }
      // 不换行空格在 inline-block 开头仍保留宽度，避免普通空格被折叠。
      const unchanged = !!username && previous && previous.textContent === "\u00a0" + username;
      if (previous && !unchanged) previous.remove();
      if (username && !unchanged) {
        const span = document.createElement("span");
        span.className = "qi-player-username";
        span.textContent = "\u00a0" + username;
        span.title = username;
        span.style.cssText = "display:inline-block;max-width:min(10em,100%);overflow:hidden;text-overflow:ellipsis;vertical-align:bottom";
        title.append(span);
      }
      if (username) {
        const nameSpan = title.querySelector('.qi-player-username');
        if (!rankSpan) {
          rankSpan = document.createElement('span');
          rankSpan.className = 'qi-player-rank';
        }
        const rankText = '\u00a0' + playerRankLabel(window.__qiPlayerIdentities[slot]?.rank);
        if (rankSpan.textContent !== rankText) rankSpan.textContent = rankText;
        if (nameSpan.nextSibling !== rankSpan) nameSpan.after(rankSpan);
        if (leftStatus && leftStatus.textContent !== '\u00a0(已退出)') leftStatus.textContent = '\u00a0(已退出)';
      } else if (rankSpan) rankSpan.remove();
      if (leftStatus && title.lastChild !== leftStatus) title.append(leftStatus);
    }
  }
  const Native = window.WebSocket;
  window.WebSocket = class extends Native {
    constructor(url, protocols) {
      if (protocols === undefined) super(url); else super(url, protocols);
      if (new URL(String(url), location.href).pathname !== "/qi/ws") return;
      roomSockets.add(this);
      this.addEventListener("close", () => roomSockets.delete(this));
      this.addEventListener("message", e => {
        let msg;
        try { msg = JSON.parse(e.data); } catch (_) { return; }
        const state = msg.state || msg;
        const gameType = window.__qiRoomRoute.gameType;
        const subGameId = msg.subGameId || state.subGameId ||
          (gameType === "custom-weiqi" && state.boardShape ? gameType : null) ||
          (msg.type === "joined" ? gameType : null);
        if (subGameId && subGameId !== currentSubGameId) {
          currentSubGameId = subGameId;
          window.dispatchEvent(new CustomEvent("qiRoomSubGameChanged", { detail: subGameId }));
        }
        if (state.soloMode !== undefined) soloMode = state.soloMode;
        if (state.soloOccupied !== undefined) soloOccupied = !!state.soloOccupied;
        if (state.slots) {
          for (const slot of ['player1', 'player2'])
            if (state.slots[slot] !== undefined) roomSlots[slot] = !!state.slots[slot];
        }
        if (msg.type === 'slotReleased' && Object.hasOwn(roomSlots, msg.slot)) roomSlots[msg.slot] = false;
        if (msg.type === 'slotOccupied' && Object.hasOwn(roomSlots, msg.slot)) roomSlots[msg.slot] = true;
        if (state.matchStarted !== undefined) roomMatchStarted = !!state.matchStarted;
        else if (msg.type === 'timeControlAgreed') roomMatchStarted = true;
        if (msg.type === "joined") {
          this._qiJoined = true;
          if (this._qiAuthRefreshPending) void refreshSocket(this);
        }
        const identities = msg.playerIdentities || state.playerIdentities;
        if (identities) window.__qiPlayerIdentities = identities;
        if (identities || state.soloOccupied !== undefined) queueMicrotask(updateTitles);
        if (msg.type === "accountAuthenticated" || msg.type === "playerIdentities") e.stopImmediatePropagation();
      });
    }
  };
  const panel = document.getElementById("goTimerPanel");
  if (panel) new MutationObserver(updateTitles).observe(panel, { subtree: true, childList: true });
})();
