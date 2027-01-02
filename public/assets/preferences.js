/* 大厅和房间共用账号偏好。访客只保存到本机，账号缓存按用户隔离。 */
(function () {
    'use strict';
    const themes = new Map([
        ['wisteria', '藤紫'], ['bamboo', '竹青'], ['blue', '霁蓝'],
        ['persimmon', '柿红'], ['rose', '豆沙粉'], ['midnight', '夜墨金']
    ]);
    const guestKey = 'qiRoomPreferences';
    const storageKey = id => id === null ? guestKey : guestKey + ':' + id;
    const holeStyles = new Set(['block', 'hole', 'void']);
    let active = readProfile(null);
    let themeBeforeLoginCheck;

    function readProfile(id) {
        let values = {}, changes = [];
        try {
            const saved = JSON.parse(localStorage.getItem(storageKey(id))) || {};
            if (saved.values && typeof saved.values === 'object') values = saved.values;
            if (Array.isArray(saved.changes)) changes = saved.changes.filter(Array.isArray);
            if (id === null && !Object.hasOwn(values, 'holeStyle')) {
                const oldStyle = localStorage.getItem('holeWeiqiDisplayStyle_hole-weiqi');
                if (holeStyles.has(oldStyle)) values.holeStyle = oldStyle;
            }
        } catch (_) { /* 浏览器存储不可用时使用页面内的偏好 */ }
        return { id, values, pending: new Map(changes), loaded: id === null };
    }

    function cache(profile) {
        try {
            localStorage.setItem(storageKey(profile.id), JSON.stringify({
                values: profile.values, changes: [...profile.pending]
            }));
            return true;
        } catch (_) { return false; }
    }

    function applyChange(values, { setting, game, value }) {
        let target = values, key = setting;
        if (setting === 'gameStoneShape') {
            target = values.stoneShapeByGame ??= {};
            key = game;
        }
        if (value === null) delete target[key];
        else target[key] = value;
    }

    function acceptServerValues(profile, values) {
        profile.values = values;
        for (const change of profile.pending.values()) applyChange(values, change);
        cache(profile);
        if (profile === active) render();
    }

    function showStatus(message = '') {
        const status = document.getElementById('roomPreferencesStatus') || document.getElementById('lobbyThemeStatus');
        if (!status) return;
        status.hidden = !message;
        status.textContent = message;
    }

    async function loadOrSave(profile) {
        if (profile.id === null || profile.syncing) return;
        profile.syncing = true;
        try {
            if (!profile.loaded) {
                const response = await fetch('/qi/auth/preferences', { cache: 'no-store' });
                if (!response.ok) throw new Error('preferences read failed');
                const data = await response.json();
                if (String(data.userId) !== profile.id) return;
                profile.loaded = true;
                acceptServerValues(profile, data.preferences);
            }
            while (!window.__qiTsumego && profile === active && profile.pending.size) {
                const [key, change] = profile.pending.entries().next().value;
                const response = await fetch('/qi/auth/preferences', {
                    method: 'POST', keepalive: true,
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ...change, accountId: profile.id })
                });
                if (!response.ok) throw new Error('preferences write failed');
                const data = await response.json();
                if (profile.pending.get(key) === change) profile.pending.delete(key);
                acceptServerValues(profile, data.preferences);
            }
            if (profile === active) showStatus();
        } catch (_) {
            if (profile === active) showStatus(cache(profile)
                ? '暂时无法同步账号偏好，当前浏览器仍可使用。'
                : '暂时无法保存账号偏好。');
        } finally { profile.syncing = false; }
    }

    function accountChanged() {
        const id = window.qiAccountUserId == null ? null : String(window.qiAccountUserId);
        if (active.id !== id) active = readProfile(id);
        showStatus();
        if (themeBeforeLoginCheck) {
            const choice = themeBeforeLoginCheck;
            themeBeforeLoginCheck = undefined;
            update('theme', choice);
            return;
        }
        render();
        void loadOrSave(active);
    }

    function update(setting, value, game) {
        // 身份未确认时先显示选择，确认后再写入对应的账号或访客缓存。
        if (setting === 'theme' && window.qiAccountUserId === undefined) {
            themeBeforeLoginCheck = value;
            applyTheme(value);
            return;
        }
        const change = { setting, value, ...(game ? { game } : {}) };
        applyChange(active.values, change);
        if (active.id !== null) active.pending.set(game || setting, change);
        if (active.id === null) {
            // 大厅和房间可能同时打开，访客也只合并本次改动，避免覆盖另一页的棋子偏好。
            const guest = readProfile(null);
            applyChange(guest.values, change);
            if (!cache(guest)) showStatus('当前浏览器无法保存偏好。');
        } else cache(active);
        render();
        void loadOrSave(active);
    }

    function applyTheme(value) {
        const id = themes.has(value) ? value : 'wisteria';
        const root = document.documentElement;
        if (root.dataset.theme !== id) {
            root.dataset.theme = id;
            window.dispatchEvent(new Event('qiThemeChanged'));
        }
        const select = document.getElementById('roomThemeSelect');
        if (select) select.value = id;
        for (const button of document.querySelectorAll('#lobbyThemeMenu [data-choice]')) {
            button.setAttribute('aria-pressed', String(button.dataset.choice === id));
        }
    }

    function render() {
        applyTheme(active.values.theme);
        try { localStorage.setItem('qiLastTheme', document.documentElement.dataset.theme); } catch (_) {}
        window.dispatchEvent(new Event('qiPreferencesChanged'));
    }

    function bindThemes() {
        const select = document.getElementById('roomThemeSelect');
        const toggle = document.getElementById('lobbyThemeBtn');
        const menu = document.getElementById('lobbyThemeMenu');
        if (select) {
            for (const [id, name] of themes) select.add(new Option(name, id));
            select.onchange = () => update('theme', select.value);
        }
        if (toggle && menu) {
            function setOpen(open) {
                menu.hidden = !open;
                toggle.setAttribute('aria-expanded', String(open));
            }
            for (const [id, name] of themes) {
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.choice = id;
                const swatch = document.createElement('i');
                swatch.dataset.theme = id;
                button.append(swatch, name);
                button.onclick = () => {
                    update('theme', id);
                    setOpen(false);
                    toggle.focus();
                };
                menu.append(button);
            }
            toggle.onclick = () => setOpen(menu.hidden);
            document.addEventListener('click', e => {
                if (!toggle.parentElement.contains(e.target)) setOpen(false);
            });
            toggle.parentElement.addEventListener('focusout', e => {
                if (e.relatedTarget && !toggle.parentElement.contains(e.relatedTarget)) setOpen(false);
            });
            document.addEventListener('keydown', e => {
                if (e.key === 'Escape' && !menu.hidden) {
                    setOpen(false);
                    toggle.focus();
                }
            });
        }
        applyTheme(document.documentElement.dataset.theme);
    }

    // 身份返回前仅复用上次显示的颜色，绝不借用其他账号的对局选项。
    let firstTheme = active.values.theme;
    try { firstTheme = localStorage.getItem('qiLastTheme') || firstTheme; } catch (_) {}
    applyTheme(firstTheme);
    // 死活题外层只显示加载状态，跟随题目页的颜色，不重复请求账号偏好。
    if (document.currentScript?.hasAttribute('data-theme-preview')) {
        window.addEventListener('storage', event => {
            if (event.key === 'qiLastTheme') applyTheme(event.newValue);
        });
        return;
    }

    // 解题和出题沿用账号主题，不启用房间的棋子、棋盘和自动落子设置。
    if (!window.__qiTsumego) window.QiPreferences = {
        get values() { return active.values; },
        get loaded() { return active.loaded; },
        update,
        retry() { void loadOrSave(active); }
    };
    window.addEventListener('qiAccountChanged', accountChanged);
    window.addEventListener('online', () => void loadOrSave(active));
    window.addEventListener('storage', event => {
        if (event.key !== storageKey(active.id) || active.pending.has('theme') || themeBeforeLoginCheck) return;
        // 跨标签页只同步外观，不改变另一场正在进行的对弈设置。
        const theme = readProfile(active.id).values.theme;
        if (theme !== active.values.theme) {
            active.values.theme = theme;
            applyTheme(theme);
        }
    });
    if (window.qiAccountUserId !== undefined) accountChanged();
    if (window.__qiTsumego) return;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindThemes);
    else bindThemes();
})();
