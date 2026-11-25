window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins.dfw = (() => {
    'use strict';
    const SVG = 'http://www.w3.org/2000/svg';
    const roleIcons = ['engineer', 'scout', 'rescue'];
    const teamNames = ['赤曜', '苍澜'];
    const fallbackRoles = [{ name: '工程师' }, { name: '侦察员' }, { name: '救援员' }];
    const rarityNames = { common: '普通', rare: '稀有', news: '重大新闻', legendary: '百年一遇' };
    const neutralNames = { thief: '小偷', robber: '强盗' };
    // Angle in SVG coordinates for each server direction index.
    const directionAngles = { hex: [-30, 150, -90, 90, 30, -150], square: [90, 0, -90, 180] };
    const directionNames = { hex: ['右上', '左下', '上', '下', '右下', '左上'], square: ['下', '右', '上', '左'] };
    const seatDiePips = [
        [], [4], [2, 6], [2, 4, 6], [0, 2, 6, 8], [0, 2, 4, 6, 8],
        [0, 2, 3, 5, 6, 8], [0, 2, 3, 4, 5, 6, 8], [0, 1, 2, 3, 5, 6, 7, 8],
        [0, 1, 2, 3, 4, 5, 6, 7, 8]
    ];
    const mapColors = {
        move: '#69b6ff', moveHover: '#369bf2', moveEdge: '#07549b',
        place: '#a1e7cd', placeHover: '#61c7a4', placeEdge: '#1c8064'
    };
    const labels = {
        developableLandA: ['plot', '可开发地块'], developableLandB: ['premium', '优质地块'],
        mine: ['mine', '资源矿'], stop: ['stop', '停车站'],
        redLandA: ['building', '赤曜地块'], redLandB: ['building', '赤曜优质地块'],
        blueLandA: ['building', '苍澜地块'], blueLandB: ['building', '苍澜优质地块']
    };
    const iconShapes = {
        skyline: '<path d="M3 41V25l9-5v21M12 41V12l12-7 12 7v29M36 41V22l9 5v14M3 41h42M24 5v36M16 16l4-2m-4 9 4-2m-4 9 4-2m8-14 4 2m-4 5 4 2m-4 5 4 2"/>',
        coin: '<ellipse cx="24" cy="13" rx="13" ry="6"/><path d="M11 13v7c0 8 26 8 26 0v-7M11 20v7c0 8 26 8 26 0v-7M11 27v7c0 8 26 8 26 0v-7"/>',
        compass: '<circle cx="24" cy="24" r="17"/><path d="m30 17-4 11-10 4 4-11zM24 7v4m0 26v4M7 24h4m26 0h4"/>',
        move: '<path d="M8 24h30m-11-11 11 11-11 11" stroke-width="5"/>',
        dice: '<path d="M14 6h20a8 8 0 0 1 8 8v20a8 8 0 0 1-8 8H14a8 8 0 0 1-8-8V14a8 8 0 0 1 8-8Z"/><g fill="currentColor" stroke="none"><circle cx="16" cy="16" r="2.7"/><circle cx="24" cy="24" r="2.7"/><circle cx="32" cy="32" r="2.7"/></g>',
        card: '<path d="m14 8 22 2 3 28-22-2zM14 8l-6 3 3 29 22 2 6-4"/><path d="m24 17 2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
        grant: '<path d="m8 17 16-8 16 8M11 19h26M13 36h22m-19-13v9m8-9v9m8-9v9M9 40h30"/>',
        repair: '<path d="M29 10a10 10 0 0 0-10 13L9 33a4 4 0 0 0 6 6l10-10a10 10 0 0 0 13-10l-6 5-6-6z"/>',
        express: '<path d="m26 5-15 22h11l-1 16 16-23H26zM5 15h10m19 16h8"/>',
        traffic: '<path d="M15 13h18v23H15zm4-5h10m-5 28v7M7 17h8m18 0h8M7 25h8m18 0h8"/><circle cx="24" cy="20" r="2"/><circle cx="24" cy="29" r="2"/>',
        closure: '<path d="M7 15h34v14H7zm5 14v10m24-10v10M12 28l11-12m0 12 11-12"/>',
        market: '<path d="M9 21 13 9h22l4 12c-1 5-7 6-10 2-3 5-7 5-10 0-3 4-9 3-10-2Zm3 5v13h24V26M20 39V29h8v10m-9-18 2-12m8 12L27 9"/>',
        plot: '<path d="m7 26 17-10 17 10-17 10zM7 31l17 10 17-10m-17-9v8m-4-4h8"/>',
        premium: '<path d="m8 28 16-8 16 8-16 9zM8 33l16 9 16-9M24 6l2.5 5.5 6 1-4.3 4.3 1 5.7-5.2-3-5.2 3 1-5.7-4.3-4.3 6-1z"/>',
        mine: '<path d="m6 33 8-13 8 8 8-17 12 22-18 7zM14 20l2 13m14-22 2 22M23 28l1 12"/>',
        stop: '<path d="M17 7h14l10 10v14L31 41H17L7 31V17zM15 24h18"/>',
        building: '<path d="M8 39h33M12 39V20l8-5v24m0-24V9l9-5 8 5v30M29 4v35m-5-22 2-1m-2 8 2-1m-2 8 2-1m6-14 2 1m-2 6 2 1m-2 6 2 1m-19-6 2-1m-2 7 2-1"/>',
        engineer: '<path d="M6 42v-5l7-7 6-3h10l6 3 7 7v5Z" fill="#27374b"/><path d="m13 31 6-4 5 7 5-7 6 4-4 11H17Z" fill="var(--role-accent,#ffc471)"/><path d="M16 18v4c0 5 4 9 8 9s8-4 8-9v-4" fill="#deb095" stroke="#473d43"/><path d="M12 18h24v-3h-2c-1-7-4-10-10-10s-9 3-10 10h-2z" fill="var(--role-accent,#ffc471)" stroke="#714e3d"/><path d="M21 6v7m6-7v7m-7 9h1m6 0h1m-6 4h4m-9 11h5m4 0h5" stroke="#493e46"/><path d="M9 40h30" stroke="#e5b575" opacity=".6"/>',
        scout: '<path d="M5 42v-5l8-7 6-3h10l6 3 8 7v5Z" fill="#27374b"/><path d="M14 20c0-9 3-15 10-15s10 6 10 15l-5 9H19z" fill="var(--role-accent,#78e0ca)" stroke="#345e66"/><path d="M17 16h14v7c0 5-4 8-7 8s-7-3-7-8Z" fill="#d9ad99" stroke="#463c48"/><path d="M15 16h18l-2 6H17Z" fill="#16263b" stroke="#536d7f"/><path d="M18 19h4m4 0h4" stroke="#a6f3e9"/><path d="m14 29 20 1-5 7-12-2Z" fill="var(--role-accent,#78e0ca)" stroke="#345e66"/><path d="m12 41 5-6m18 6-5-6m-8-9h4" stroke="#7e99a8"/>',
        rescue: '<path d="M6 42v-5l7-7 6-3h10l6 3 7 7v5Z" fill="#34435a"/><path d="m14 31 5-4 5 7 5-7 5 4-3 11H17Z" fill="var(--role-accent,#f7a6a9)" stroke="#725364"/><path d="M16 17h16v5c0 5-4 9-8 9s-8-4-8-9Z" fill="#dcad96" stroke="#4c414a"/><path d="M12 18v-4a12 9 0 0 1 24 0v4z" fill="#e5eaf0" stroke="#67788a"/><path d="M24 9v6m-3-3h6" stroke="#c5505c" stroke-width="2.1"/><path d="M19 22h2m6 0h2m-7 4h4m2 11h5m-2-2v4" stroke="#583f52"/>',
        thief: '<path d="M5 42v-5l8-7 6-3h10l6 3 8 7v5Z" fill="#252a31" stroke="#161a21"/><path d="M13 22c0-10 5-17 11-17s11 7 11 17l-6 9H19Z" fill="#414850" stroke="#171b22"/><path d="M16 18h16v5c0 5-4 8-8 8s-8-3-8-8Z" fill="#cda38d" stroke="#4c3c39"/><path d="M15 18q9-5 18 0l-2 6H17Z" fill="#1c1f26" stroke="#15181e"/><path d="M18 20h4m4 0h4" stroke="#e8e9ec"/><path d="m14 30 10 4 10-4m-10 4v8m10-5h4" stroke="#78818a"/><path d="m17 9 7-3 7 3" stroke="#636c77"/>',
        robber: '<path d="M5 42v-5l8-7 6-4h10l6 4 8 7v5Z" fill="#20252d" stroke="#15191f"/><path d="m13 31 7-4 4 5 4-5 7 4-5 11H18Z" fill="#424b55" stroke="#262c33"/><path d="M15 17h18v6l-4 8H19l-4-8Z" fill="#b68774" stroke="#54443d"/><path d="M14 17v-3c0-5 4-8 10-8s10 3 10 8v3Z" fill="#242a31" stroke="#14181d"/><path d="M13 18h22m-18 3 4 1m10-1-4 1" stroke="#383a3f"/><path d="m15 24 9 3 9-3-3 6-6 4-6-4Z" fill="#262b32" stroke="#1f2229"/><path d="M18 10h12m-17 26h5m12 0h5" stroke="#7b848f"/>'
    };
    const symbols = Object.entries(iconShapes).map(([id, shape]) =>
        `<symbol id="dfw-icon-${id}" viewBox="0 0 48 48"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${shape}</g></symbol>`).join('');
    const icon = (name, cls = '') => `<svg class="${cls}" viewBox="0 0 48 48" aria-hidden="true"><use href="#dfw-icon-${name}"/></svg>`;

    const css = `
body.dfw-page{margin:0;padding:0;background:#f5f9fc;display:block;min-height:100vh;color:#233a4b;font-family:Inter,"Microsoft YaHei",system-ui,sans-serif}
.dfw-page>.top-panel{display:none!important}.dfw-page>.main-area{display:none!important}
.dfw-page .rules-content{background:#ffffff;color:#233a4b;border:1px solid #cbdce5;max-width:min(620px,86vw)}
.dfw-page .rules-content h3,.dfw-page .rules-content p,.dfw-page .close-rules{color:#233a4b}
.dfw-hub{--panel:#fff;--edge:#cfdee7;--muted:#4f6475;--red:#a63547;--blue:#17638c;--mint:#116e61;box-sizing:border-box;margin:auto;padding:0 14px 12px;color:#233a4b;background:radial-gradient(ellipse at 40% 0,#e4f2fa 0,transparent 52%);font-size:14px}
.dfw-hub *{box-sizing:border-box}.dfw-hub [hidden]{display:none!important}.dfw-hub svg{display:block}.dfw-library{position:absolute;width:0;height:0;overflow:hidden}
.dfw-header{min-height:58px;display:grid;grid-template-columns:minmax(0,1fr) auto minmax(max-content,1fr);align-items:center;gap:12px;border-bottom:1px solid var(--edge);margin-bottom:10px}.dfw-brand{display:flex;align-items:center;gap:9px}.dfw-brand>svg{width:36px;height:36px;color:var(--mint);background:#dcf2eb;padding:6px;border:1px solid #a8d9cc;border-radius:10px}.dfw-brand strong{display:block;font-size:20px;letter-spacing:.08em;line-height:1.1}.dfw-brand span{font-size:10px;color:var(--muted);font-weight:700}.dfw-nav{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.dfw-hub button,.dfw-hub select{font:inherit;color:#233a4b;background:#f4f9fc;border:1px solid #bfdae6;border-radius:8px;padding:8px 12px;cursor:pointer;min-width:0;box-shadow:none;margin:0;white-space:normal}.dfw-hub button:hover:not(:disabled),.dfw-hub select:hover:not(:disabled){background:#e5f3fa;border-color:#78aabb}.dfw-hub button:focus-visible,.dfw-hub select:focus-visible{outline:2px solid var(--mint);outline-offset:2px}.dfw-hub button:disabled,.dfw-hub select:disabled{opacity:.57;cursor:default}.dfw-hub .dfw-primary{color:#124c42;background:#b7ead9;border-color:#b7ead9;font-weight:750}.dfw-hub .dfw-primary:hover:not(:disabled){color:#124c42;background:#a3dfca;border-color:#a3dfca}
body.dfw-page .dfw-nav button{color:#233a4b;background:#f4f9fc;border:1px solid #bfdae6;border-radius:8px;box-shadow:none}body.dfw-page .dfw-nav button:hover:not(:disabled),body.dfw-page .dfw-nav button[aria-expanded=true]{background:#e5f3fa;color:#233a4b;border-color:#78aabb}
.dfw-cycle{min-width:102px;text-align:center;padding:5px 12px;border:1px solid var(--edge);border-radius:8px;background:#f5fafc;color:#31495c;font-size:13px;font-weight:750;white-space:nowrap}
.dfw-hub .red{--team:var(--red);--team-portrait:#f28b7d;--team-surface:#fff2ed}.dfw-hub .blue{--team:var(--blue);--team-portrait:#78c8ec;--team-surface:#eaf6ff}
.dfw-team{background:linear-gradient(var(--team-surface),#fff 70px)}.dfw-team-title{display:flex;align-items:center;justify-content:space-between;gap:5px;color:var(--team);font-size:14px;margin:0 0 9px}.dfw-team-title small{font-size:11px}
.dfw-team-points{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;margin:0 0 10px}.dfw-team-points div{min-width:0;padding:6px;border-radius:7px;background:#fff9;border:1px solid var(--edge)}.dfw-team-points dt{font-size:10px;color:var(--muted)}.dfw-team-points dd{margin:1px 0 0;font-size:clamp(13px,1.25vw,20px);font-weight:800;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.dfw-muted{color:var(--muted);font-size:12px}
.dfw-grid{display:grid;grid-template-columns:clamp(130px,12.5vw,186px) minmax(0,1fr) clamp(130px,12.5vw,186px);grid-template-areas:"opponent map own";align-items:stretch;gap:10px}.dfw-left{grid-area:opponent}.dfw-right{grid-area:own}.dfw-map-panel{grid-area:map;display:flex;flex-direction:column}
.dfw-panel{border:1px solid var(--edge);border-radius:13px;background-color:var(--panel);min-width:0;overflow:hidden;box-shadow:0 4px 16px #3061760c}.dfw-maphead,.dfw-section-title{display:flex;align-items:center;justify-content:space-between;gap:6px}.dfw-maphead{padding:8px 11px}.dfw-maphead h2,.dfw-section-title h2{font-size:14px;margin:0}.dfw-maptools{display:flex;align-items:center;gap:5px}.dfw-maptools button{padding:4px 7px;min-width:30px}.dfw-maptools button svg{width:16px;height:16px}
.dfw-map-frame{position:relative;isolation:isolate;overflow:hidden;min-height:max(475px,calc(100vh - 121px));min-height:max(475px,calc(100dvh - 121px));flex:1;border-top:1px solid var(--edge);border-bottom:1px solid var(--edge);background:#e7f4f9}.dfw-map{position:absolute;inset:0;width:100%;height:100%;touch-action:none;user-select:none;cursor:grab;outline:none}.dfw-map:active{cursor:grabbing}.dfw-map:focus-visible{outline:2px solid #116e61;outline-offset:-3px}.dfw-map-hint{position:absolute;left:9px;bottom:9px;padding:4px 6px;background:#fffffff0;color:#3f586a;border:1px solid #bfd6e2;border-radius:6px;font-size:10px;pointer-events:none}.dfw-tooltip{position:absolute;z-index:2;pointer-events:none;padding:6px 8px;background:#fffffff7;border:1px solid #9cb8c8;border-radius:6px;color:#233a4b;font-size:12px;max-width:75%}
.dfw-dice{position:absolute;z-index:3;right:10px;bottom:10px;display:grid;justify-items:center;pointer-events:none;color:#28354c}.dfw-dice-stage{width:88px;height:88px;display:grid;place-items:center;filter:drop-shadow(0 3px 4px #16283d55)}.dfw-dice-stage>*{grid-area:1/1;display:block;width:100%;height:100%}.dfw-dice-result{font-size:12px;font-weight:750;background:#fffffff5;border:1px solid #afc3d1;border-radius:6px;padding:3px 7px;text-align:center;font-variant-numeric:tabular-nums;line-height:1.2}.dfw-dice.is-rolling{top:50%;left:50%;right:auto;bottom:auto;transform:translate(-50%,-50%)}.dfw-dice.is-rolling .dfw-dice-stage{width:180px;height:180px}.dfw-dice.is-rolling .dfw-dice-result{display:none}
.dfw-legend{display:flex;flex-wrap:wrap;gap:8px 14px;padding:10px 14px;color:var(--muted);font-size:11px}.dfw-legend span{display:inline-flex;align-items:center;gap:4px}.dfw-legend svg{width:17px;height:17px;color:#4f7489}.dfw-legend .targets{color:#07549b;font-weight:700}.dfw-legend .targets svg{color:#fff;background:#07549b;border-radius:4px}.dfw-legend i{width:15px;height:13px;border-radius:3px;border:1px solid #889ab0}.dfw-legend .outside{background:#e3f0f7;border-color:#c8dce8}.dfw-legend .unseen{background:repeating-linear-gradient(135deg,#b7c2d2 0 3px,#8fa0b7 3px 4px)}.dfw-legend .open{background:#fff}
.dfw-side{display:flex;flex-direction:column;gap:9px;min-width:0}.dfw-side .dfw-panel{padding:9px}.dfw-right .dfw-action{margin-top:auto}.dfw-seats{display:grid;gap:4px}.dfw-hub .dfw-seat{display:grid;grid-template-columns:30px minmax(0,1fr);grid-template-rows:auto auto;align-items:center;justify-items:start;gap:1px 6px;padding:4px 5px;background:#f6fafc;border-color:#d1e1e9;text-align:left}.dfw-hub .dfw-seat:disabled{opacity:1}.dfw-hub .dfw-seat.mine{border-color:var(--team);box-shadow:inset 0 0 0 1px var(--team)}.dfw-seat>svg:first-child{grid-row:1/3;width:29px;height:29px;color:var(--team);--role-accent:var(--team-portrait)}.dfw-seat strong{font-size:11px;line-height:1.25;align-self:end}.dfw-seat small{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted);font-size:10px}
.dfw-action-copy{color:#405a6e;font-size:12px;line-height:1.55;margin:7px 0 10px}.dfw-action-copy:empty{display:none}.dfw-controls{display:flex;flex-wrap:wrap;gap:6px}.dfw-person{display:flex;align-items:center;gap:9px;margin-top:11px}.dfw-person>svg{width:38px;height:38px;flex:none;--role-accent:var(--team-portrait)}.dfw-person strong{font-size:13px}.dfw-person small{display:block;line-height:1.5;color:var(--muted);margin-top:3px}.dfw-roll{display:flex;gap:5px;align-items:center;color:var(--mint);font-size:13px;font-weight:700;white-space:nowrap}.dfw-roll svg{width:22px;height:22px}
.dfw-event-card{--card-ink:#414e60;--card-edge:#aeb9c6;--card-tint:#e6ebf1;--card-paper:#f7f9fb;display:grid;grid-template-columns:58px minmax(0,1fr);gap:10px;margin-top:10px;padding:10px;border:1px solid var(--card-edge);border-left:4px solid var(--card-ink);border-radius:10px;background:linear-gradient(125deg,var(--card-tint),var(--card-paper));color:var(--card-ink)}
.dfw-event-card[data-rarity="rare"]{--card-ink:#1b5688;--card-edge:#83b4d9;--card-tint:#d9ebfb;--card-paper:#f3faff}
.dfw-event-card[data-rarity="news"]{--card-ink:#62418a;--card-edge:#bca2db;--card-tint:#ecdef9;--card-paper:#fcf7ff}
.dfw-event-card[data-rarity="legendary"]{--card-ink:#924315;--card-edge:#e3a264;--card-tint:#ffe6c5;--card-paper:#fff8ef}
.dfw-card-art{display:grid;place-items:center;width:58px;height:62px;padding:5px;border:1px solid var(--card-edge);border-radius:8px;background:radial-gradient(circle at 50% 38%,#fff,var(--card-paper) 50%,var(--card-tint));box-shadow:inset 0 0 0 2px #ffffff70}
.dfw-card-art svg{width:100%;height:100%}.dfw-card-art.neutral svg{color:#242932}
.dfw-card-heading{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px}.dfw-card-heading strong{font-size:15px}
.dfw-card-heading span{padding:1px 6px;border:1px solid var(--card-edge);border-radius:20px;background:var(--card-paper);font-size:10px;font-weight:700;white-space:nowrap}
.dfw-event-card p{margin:5px 0 0;color:#34495b;font-size:12px;line-height:1.55}
.dfw-mileage{color:var(--mint);font-weight:750;font-variant-numeric:tabular-nums;white-space:nowrap}
.dfw-card-dialog{box-sizing:border-box;width:min(740px,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow:auto;margin:auto;padding:17px;border:1px solid #a7bfce;border-radius:16px;background:#f8fcff;color:#233a4b;box-shadow:0 20px 65px #1632494d}.dfw-card-dialog::backdrop{background:#18304772}
.dfw-dialog-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:13px}.dfw-dialog-head h2{font-size:19px;margin:0}.dfw-dialog-meta{display:flex;align-items:center;gap:8px}.dfw-dialog-meta button{padding:4px 8px}
.dfw-card-dialog p.dfw-card-hint{margin:0 0 10px;color:var(--muted);font-size:12px;line-height:1.45}.dfw-draw-footer{display:grid;justify-items:center;margin-top:14px}
.dfw-draw-body .dfw-card-hint{min-height:18px}
.dfw-draw-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;perspective:1050px}
.dfw-flip{display:grid;min-width:0;min-height:244px;transform-style:preserve-3d;transition:transform 540ms cubic-bezier(.22,.7,.2,1)}.dfw-flip:nth-child(2){transition-delay:75ms}.dfw-flip:nth-child(3){transition-delay:150ms}.dfw-flip.is-revealed{transform:rotateY(180deg)}
.dfw-flip-back,.dfw-flip-front{grid-area:1/1;min-width:0;min-height:100%;backface-visibility:hidden;border-radius:12px}.dfw-flip-front{display:flex;transform:rotateY(180deg)}
.dfw-flip-back{display:grid;place-items:center;padding:10px;border:1px solid #366788;background:repeating-linear-gradient(135deg,#295777 0 7px,#2c5c7e 7px 8px);color:#c7e7f5;box-shadow:inset 0 0 0 4px #193f5c}.dfw-flip-back svg{width:min(95%,68px);aspect-ratio:1;padding:9px;border:1px solid #80afc8;border-radius:18px;background:#1d4868}
.dfw-flip-front .dfw-event-card{display:flex;flex:1;flex-direction:column;gap:7px;margin:0;padding:8px;border-left-width:1px;border-top:3px solid var(--card-ink)}.dfw-flip-front .dfw-card-art{width:42px;height:44px}.dfw-flip-front .dfw-card-heading{gap:3px 5px}.dfw-flip-front .dfw-card-description{display:flex;flex:1;flex-direction:column}.dfw-flip-front .dfw-card-description button{align-self:start;margin-top:auto;padding:4px 8px;font-size:12px}.dfw-flip-front .dfw-card-description p{margin-bottom:8px}
.dfw-hand-dialog-body{display:grid;gap:7px}.dfw-hand-dialog-body .dfw-event-card{margin:0}.dfw-hand-dialog-body .dfw-event-card button{margin-top:6px;padding:4px 8px;font-size:12px}
.dfw-action-stage{display:block;font-size:12px;margin-top:6px}.dfw-dock-tools{display:flex;flex-wrap:wrap;gap:4px;margin-top:7px}.dfw-dock-tools button{padding:4px 6px;font-size:11px;white-space:nowrap}.dfw-dock-tools small{font-size:9px;color:var(--muted)}.dfw-action .dfw-action-tiles{max-height:90px;overflow:auto}
.dfw-action .dfw-section-title{flex-wrap:wrap}.dfw-action .dfw-section-title h2{white-space:nowrap}.dfw-action .dfw-roll,.dfw-action .dfw-roll .dfw-muted{font-size:10px}.dfw-action .dfw-roll svg{width:14px;height:14px}
.dfw-person-panel .dfw-person{margin:0;gap:5px}.dfw-person-panel .dfw-person>svg{width:29px;height:29px}
.dfw-legend-panel h2{font-size:14px;margin:0 0 8px}.dfw-legend-panel .dfw-legend{display:grid;gap:6px;padding:0}
@media(prefers-reduced-motion:reduce){.dfw-flip{transition:none}}





.dfw-feed{display:grid;gap:7px;margin:9px 0 0;padding:0;list-style:none;max-height:170px;overflow:auto}.dfw-feed li{display:flex;align-items:center;gap:8px;font-size:12px;color:#3c5668;line-height:1.35}.dfw-feed svg{width:21px;height:21px;color:var(--mint);flex:none}.dfw-feed li small{display:block;color:var(--muted)}.dfw-feed .dfw-muted{display:block}.dfw-notice{min-height:16px;color:#9a372f;margin:7px 0 0;font-size:12px}.dfw-notice:empty{display:none}.dfw-card-tiles{margin-top:6px;display:flex;flex-wrap:wrap;gap:4px}.dfw-card-tiles button{padding:4px 7px;font-size:11px}
.dfw-hub{--self-marker:#c9192b}
.dfw-maptools [data-center]{display:flex;align-items:center;gap:4px;white-space:nowrap;color:var(--self-marker);background:#fff0f1;border-color:#ebb6bc}
.dfw-hub [data-own-marker]{fill:var(--self-marker)}
.dfw-hub .dfw-seat{position:relative}
.dfw-hub .dfw-seat.is-active,.dfw-hub .dfw-seat.is-active:hover:not(:disabled){background:#ffe389;border-color:#cf9b2a}
.dfw-seat small{line-height:16px}
.dfw-seat.has-die small{justify-self:stretch;margin-right:24px}
.dfw-seat .dfw-seat-die{position:absolute;right:4px;bottom:3px;width:21px;height:21px;color:#463523;filter:drop-shadow(0 1px 1px #51350843)}
@media(max-width:860px){.dfw-hub{padding-inline:8px}.dfw-grid{gap:6px}.dfw-side .dfw-panel{padding:7px}.dfw-maptools{gap:3px}}
@media(max-width:700px){
.dfw-hub{padding-inline:5px}.dfw-header{grid-template-columns:minmax(0,1fr) auto;gap:4px;min-height:50px}.dfw-brand>svg{width:28px;height:28px;padding:4px}.dfw-brand strong{font-size:16px}.dfw-brand span{display:none}.dfw-nav{grid-column:1/-1;justify-content:flex-end}.dfw-nav button{font-size:10px;padding:3px 5px}.dfw-cycle{min-width:0;font-size:11px;padding:4px 6px}
.dfw-grid{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-areas:"map map" "actions actions" "opponent own" "feed feed" "legend legend";gap:6px}.dfw-side{display:contents}.dfw-left .dfw-team{grid-area:opponent}.dfw-right .dfw-team{grid-area:own}.dfw-left .dfw-event-feed{grid-area:feed}.dfw-left .dfw-legend-panel{grid-area:legend}.dfw-legend-panel .dfw-legend{display:flex}.dfw-right .dfw-action{grid-area:actions;justify-self:end;width:min(100%,300px);margin:0;position:sticky;bottom:5px;z-index:4}.dfw-person-panel{display:none}
.dfw-map-frame{min-height:max(420px,calc(100dvh - 164px))}.dfw-maphead{padding:5px 7px}.dfw-maphead h2{font-size:12px}.dfw-legend{padding:5px 7px;gap:3px 8px;font-size:10px}
.dfw-card-dialog{width:calc(100vw - 12px);padding:8px}.dfw-draw-grid{gap:4px}.dfw-flip{min-height:206px}.dfw-flip-front .dfw-event-card{padding:5px;gap:4px}.dfw-flip-front .dfw-card-art{width:30px;height:32px;padding:2px}.dfw-flip-front .dfw-card-heading strong{font-size:13px}.dfw-flip-front .dfw-card-description p{font-size:11px;line-height:1.35}
}
`;

    let diceEngine;

    return {
        shell: {
            title: 'DFW',
            rulesHtml: '赤曜和苍澜各有三名角色。同步掷骰后有 10 秒选择目的地，先提交的角色先移动。目标格已有其他玩家就不能选，中立角色占据的格子可以选，抵达时结算遭遇。所有目标受阻时可原地调整朝向。超时席位会随机排序，再依次随机选择可用目标。<br><br>工程师可占领地块收租，侦察员提供更远视野。抵达矿场可采集财富，停车站会提前结束移动。<br><br>每走一格积 1 里程。选择行动时可花 40 里程转移到地图上的任意无人格，抵达时不触发格内事件。救援员转移后下一轮可继续行动。<br><br>花费 10 里程可随时抽三选一。卡片可留在手中，再盖放在最近一次步行经过、仍无人无地物无卡片的格子。除布置者外，队友和对手经过或停在该格都会触发，卡片随即移除。<br><br>共进行十二轮。财富较多的一方获胜，财富相同则比较游历格数，仍相同则平局。',
            features: { zoomScroll: true }
        },
        mount
    };

    /** 生成 d8 三角面圆点纹理（CanvasTexture：浅黄底圆点）。
     *  纹理三角占满画布（顶点 (128,0) 底 (0,256)-(256,256)），切角六边形面区域：
     *  顶边 y 33、底边 y 223（rCut=0.13），半宽 16.6 → 94.7；
     *  行围绕六边形中心（y 171）对称分布，点数居中在面上。 */
    function makePipsTexture(THREE, num) {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const g = c.getContext('2d');
        g.fillStyle = '#fffae0';   // 很浅很浅的黄色
        g.fillRect(0, 0, 256, 256);
        g.fillStyle = '#3a281c';
        // 三角形面（UV：等边三角形（与面片相似）——A→(0.5,0.9) B→(0.1535,0.3) C→(0.8465,0.3)，
        // 重心 (0.5,0.5) 面中心居中；等边保证纹理圆点映射到面上保持正圆不拉长）。
        const rad = 9;    // 直径 18px——行距 19px（6/7/8 点同列行距）> 直径——不粘连
        if (num === 3 || num === 6) {
            // 3 点：等边三角形（顶点在上）——底距 2w = 44px，高 h = w√3 = 38px
            // 6 点：同一三角形的三个顶点 + 顶点两两的中点（三个中点）——间距为 3 点的 1.5 倍
            const w3 = num === 6 ? 26 : 22, h3 = Math.round(w3 * Math.sqrt(3));   // 6 点：底距 52（1.2 倍）、高 45
            const yTop = 128 - h3 / 2, yBot = 128 + h3 / 2;
            const A = [128, yTop], B = [128 - w3, yBot], C = [128 + w3, yBot];
            const triPts = num === 3
                ? [A, B, C]
                : [A, B, C,
                   [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2],
                   [(A[0] + C[0]) / 2, (A[1] + C[1]) / 2],
                   [(B[0] + C[0]) / 2, (B[1] + C[1]) / 2]];
            for (const [x, y] of triPts) {
                g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
            }
            return new THREE.CanvasTexture(c);
        }
        // 行 i=0 在上（v 大），行距均匀围绕中心；每行内点间距统一为 P（2 点行与 3 点行同间距）；
        // 单独的点数 2（一行两个）间距加宽（P+6）。
        const rows = { 1: [1], 2: [2], 4: [1, 3], 5: [2, 3], 6: [1, 2, 3], 7: [1, 3, 3], 8: [2, 3, 3] }[num] || [1];
        const nR = rows.length;
        const P = 22;     // 行内点间距（3 点行 x=106/128/150，2 点行 x=117/139——同间距紧凑）
        const P2 = 28;    // 点数 2 的两个点间距加宽（x=114/142）
        for (let i = 0; i < nR; i++) {
            // 7/8 点行高与 6 点相同（6 点三角形点阵的行位置 y=105.5/128/150.5——行距 22.5px）、点距同 6 点（26px）
            const v = (num === 7 || num === 8) ? [0.588, 0.5, 0.412][i] : 0.67 - 0.33 * (i + 0.5) / nR;
            const y = (1 - v) * 256;
            const cnt = rows[i];
            const step = (num === 7 || num === 8) ? 26 : ((num === 2 && cnt === 2) ? P2 : P);
            for (let k = 0; k < cnt; k++) {
                const x = 128 + step * (k - (cnt - 1) / 2);
                g.beginPath();
                g.arc(x, y, rad, 0, Math.PI * 2);
                g.fill();
            }
        }
        return new THREE.CanvasTexture(c);
    }

    /** 生成骰子面纹理（CanvasTexture：浅黄面 + 圆点） */
    function makeFaceTexture(THREE, n) {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const g = c.getContext('2d');
        g.fillStyle = '#fffae0';   // 很浅很浅的黄色
        g.fillRect(0, 0, 256, 256);
        g.fillStyle = '#3a281c';
        // 网格 -1..1（中心 128，间距 52——范围 76..180，点在面中央区域）
        const PIPS = {
            1: [[0, 0]],
            2: [[-1, 1], [1, -1]],
            3: [[-1, 1], [0, 0], [1, -1]],
            4: [[-1, 1], [1, 1], [-1, -1], [1, -1]],
            5: [[-1, 1], [1, 1], [0, 0], [-1, -1], [1, -1]],
            6: [[-1, 1], [1, 1], [-1, 0], [1, 0], [-1, -1], [1, -1]]
        };
        for (const [u, v] of PIPS[n]) {
            g.beginPath();
            g.arc(128 + u * 52, 128 + v * 52, 24, 0, Math.PI * 2);   // 半径 1.5 倍（圆心不变）
            g.fill();
        }
        return new THREE.CanvasTexture(c);
    }

    /** 初始化骰子场景（type: 'd6' 圆角立方体 / 'd8' 切角八面体）——
     *  统一 MeshStandardMaterial + 灯光；d8 = 切角八面体（8 六边形大面 + 6 角面），
     *  顶点法线平滑 = 圆角感，保持八面骰形状。 */
    /** 构建骰子网格（d6/d8 统一入口）：返回 { mesh, targetFor }。
     *  仅构建几何/材质（不含场景/渲染器）——右下角大骰子与角色右上角小骰子共用同一网格。 */
    function buildDice(THREE, type) {
        let mesh;
        let targetFor;
        if (type === 'd8') {
            // 测试：只显示面（缩小留边——面片之间空出棱的位置——面与棱/角分离）+ 法线
            const k = 1 - 0.2 * Math.sqrt(3) / 1.725;
            const geo = new THREE.OctahedronGeometry(1.725, 0);
            // 面片缩小（每面沿重心缩 0.8——留 20% 边距——面与面分离）
            {
                const posA2 = geo.attributes.position;
                for (let i = 0; i < posA2.count; i += 3) {
                    const cx = (posA2.getX(i) + posA2.getX(i + 1) + posA2.getX(i + 2)) / 3;
                    const cy = (posA2.getY(i) + posA2.getY(i + 1) + posA2.getY(i + 2)) / 3;
                    const cz = (posA2.getZ(i) + posA2.getZ(i + 1) + posA2.getZ(i + 2)) / 3;
                    for (let kk = 0; kk < 3; kk++) {
                        posA2.setXYZ(i + kk,
                            cx + (posA2.getX(i + kk) - cx) * 0.8,
                            cy + (posA2.getY(i + kk) - cy) * 0.8,
                            cz + (posA2.getZ(i + kk) - cz) * 0.8);
                    }
                }
            }
            const normToNum = {
                '1,1,1': 1, '-1,-1,-1': 5,
                '1,1,-1': 6, '-1,-1,1': 7,
                '1,-1,1': 3, '-1,1,-1': 2,
                '-1,1,1': 4, '1,-1,-1': 8
            };
            const DV = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
            const FACES = [[0, 2, 4], [0, 4, 3], [0, 3, 5], [0, 5, 2], [1, 4, 2], [1, 3, 4], [1, 5, 3], [1, 2, 5]];
            const faceNormals = FACES.map((f) => {
                const n = [DV[f[0]][0] + DV[f[1]][0] + DV[f[2]][0], DV[f[0]][1] + DV[f[1]][1] + DV[f[2]][1], DV[f[0]][2] + DV[f[1]][2] + DV[f[2]][2]];
                const l = Math.hypot(n[0], n[1], n[2]) || 1;
                return [n[0] / l, n[1] / l, n[2] / l];
            });
            // 每母面点数：细分面归属 8 个母面（法线匹配）+ UV 重心坐标 + groups
            {
                const posA = geo.attributes.position;
                const nFaces = posA.count / 3;
                const uvs = new Float32Array(posA.count * 2);
                for (let i = 0; i < nFaces; i++) {
                    const cx = (posA.getX(i * 3) + posA.getX(i * 3 + 1) + posA.getX(i * 3 + 2)) / 3;
                    const cy = (posA.getY(i * 3) + posA.getY(i * 3 + 1) + posA.getY(i * 3 + 2)) / 3;
                    const cz = (posA.getZ(i * 3) + posA.getZ(i * 3 + 1) + posA.getZ(i * 3 + 2)) / 3;
                    let best = 0, bestDot = -Infinity;
                    for (let m = 0; m < 8; m++) {
                        const d = cx * faceNormals[m][0] + cy * faceNormals[m][1] + cz * faceNormals[m][2];
                        if (d > bestDot) { bestDot = d; best = m; }
                    }
                    const A = DV[FACES[best][0]], B = DV[FACES[best][1]], C = DV[FACES[best][2]];
                    for (let k = 0; k < 3; k++) {
                        // 直接解重心（面片顶点在母面平面内，1.725 尺度——Σ(la,lb,lc)≈1.725；
                        // 不能归一化到单位球——面片顶点不在单位球上，归一化偏离平面使 UV 重心偏移）
                        const px = posA.getX(i * 3 + k), py = posA.getY(i * 3 + k), pz = posA.getZ(i * 3 + k);
                        const M = [
                            [A[0], B[0], C[0], px],
                            [A[1], B[1], C[1], py],
                            [A[2], B[2], C[2], pz]
                        ];
                        for (let col = 0; col < 3; col++) {
                            let piv = col;
                            for (let r2 = col + 1; r2 < 3; r2++) if (Math.abs(M[r2][col]) > Math.abs(M[piv][col])) piv = r2;
                            const tmp = M[col]; M[col] = M[piv]; M[piv] = tmp;
                            for (let r2 = 0; r2 < 3; r2++) {
                                if (r2 === col) continue;
                                const f = M[r2][col] / M[col][col];
                                for (let k2 = col; k2 < 4; k2++) M[r2][k2] -= f * M[col][k2];
                            }
                        }
                        const la = M[0][3] / M[0][0], lb = M[1][3] / M[1][1], lc = M[2][3] / M[2][2];
                        // 除以总和归一化（Σ≈1.725→1；缩放绕原点但重心 (1/3,1/3,1/3) 不变——UV 重心精确 (0.5,0.5)）。
                        // UV 三角形为等边（与面片相似——底/高 = 2/√3）：A→(0.5,0.9) B→(0.1535,0.3) C→(0.8465,0.3)
                        // ——纹理圆点映射到面上保持正圆（此前扁三角形把点上下拉长成椭圆）
                        const S = la + lb + lc;
                        uvs[(i * 3 + k) * 2] = (0.5 * la + 0.1535 * lb + 0.8465 * lc) / S;
                        uvs[(i * 3 + k) * 2 + 1] = (0.9 * la + 0.3 * lb + 0.3 * lc) / S;
                    }
                    geo.addGroup(i * 3, 3, best);
                }
                geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
            }
            // 材质按母面索引排列（groups 的 materialIndex = 母面索引——与点数顺序不同！）
            const materials = FACES.map((_, f) => {
                const n = faceNormals[f];
                const key = [n[0] > 0 ? 1 : -1, n[1] > 0 ? 1 : -1, n[2] > 0 ? 1 : -1].join(',');
                return new THREE.MeshStandardMaterial({ map: makePipsTexture(THREE, normToNum[key]), roughness: 0.45, metalness: 0 });
            });
            mesh = new THREE.Mesh(geo, materials);
            // 公共几何（棱弧/角球共用）：内缩角、面法线、棱-面表
            const N3 = 4;
            const DV3 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
            const FACES3 = [[0, 2, 4], [0, 4, 3], [0, 3, 5], [0, 5, 2], [1, 4, 2], [1, 3, 4], [1, 5, 3], [1, 2, 5]];
            const corner3 = DV3.map((v) => [v[0] * 1.725 * k, v[1] * 1.725 * k, v[2] * 1.725 * k]);
            const fn3 = FACES3.map((f) => {
                const n = [DV3[f[0]][0] + DV3[f[1]][0] + DV3[f[2]][0], DV3[f[0]][1] + DV3[f[1]][1] + DV3[f[2]][1], DV3[f[0]][2] + DV3[f[1]][2] + DV3[f[2]][2]];
                const l = Math.hypot(n[0], n[1], n[2]) || 1;
                return [n[0] / l, n[1] / l, n[2] / l];
            });
            const edgeF3 = {};
            FACES3.forEach((f, fi) => {
                for (let q = 0; q < 3; q++) {
                    const a = f[q], b = f[(q + 1) % 3];
                    const key = Math.min(a, b) + ',' + Math.max(a, b);
                    (edgeF3[key] = edgeF3[key] || []).push(fi);
                }
            });
            // 棱弧（12 条圆柱弧——绕内缩棱、半径 r=0.2——外推棱；角不显示——端点悬空）
            {
                const vArr3 = [];
                const seen3 = new Set();
                for (let a = 0; a < 6; a++) {
                    for (let b = a + 1; b < 6; b++) {
                        const key = a + ',' + b;
                        if (!edgeF3[key]) continue;
                        if (seen3.has(key)) continue;
                        seen3.add(key);
                        const F = edgeF3[key][0], G = edgeF3[key][1];
                        if (G === undefined) continue;
                        const cA = corner3[a], cB = corner3[b];
                        const nF = fn3[F], nG = fn3[G];
                        const cosT = Math.max(-1, Math.min(1, nF[0] * nG[0] + nF[1] * nG[1] + nF[2] * nG[2]));
                        const theta = Math.acos(cosT);
                        const mRaw = [nG[0] - nF[0] * cosT, nG[1] - nF[1] * cosT, nG[2] - nF[2] * cosT];
                        const mL = Math.hypot(mRaw[0], mRaw[1], mRaw[2]) || 1;
                        const m = [mRaw[0] / mL, mRaw[1] / mL, mRaw[2] / mL];
                        const pt3 = (s, u) => {
                            const dS = [
                                nF[0] * Math.cos(theta * s) + m[0] * Math.sin(theta * s),
                                nF[1] * Math.cos(theta * s) + m[1] * Math.sin(theta * s),
                                nF[2] * Math.cos(theta * s) + m[2] * Math.sin(theta * s)
                            ];
                            const axis = [
                                cA[0] + (cB[0] - cA[0]) * u,
                                cA[1] + (cB[1] - cA[1]) * u,
                                cA[2] + (cB[2] - cA[2]) * u
                            ];
                            return [axis[0] + dS[0] * 0.2, axis[1] + dS[1] * 0.2, axis[2] + dS[2] * 0.2];
                        };
                        for (let si = 0; si < N3; si++) {
                            for (let ui = 0; ui < N3; ui++) {
                                const p0 = pt3(si / N3, ui / N3), p1 = pt3(si / N3, (ui + 1) / N3);
                                const p2 = pt3((si + 1) / N3, ui / N3), p3 = pt3((si + 1) / N3, (ui + 1) / N3);
                                vArr3.push(...p0, ...p1, ...p2, ...p1, ...p3, ...p2);
                            }
                        }
                    }
                }
                // 三角强制法线朝外（远离原点——背面剔除下 12 条棱都可见）
                for (let qi = 0; qi < vArr3.length; qi += 9) {
                    const p0x = vArr3[qi], p0y = vArr3[qi + 1], p0z = vArr3[qi + 2];
                    const p1x = vArr3[qi + 3], p1y = vArr3[qi + 4], p1z = vArr3[qi + 5];
                    const p2x = vArr3[qi + 6], p2y = vArr3[qi + 7], p2z = vArr3[qi + 8];
                    const ux = p1x - p0x, uy = p1y - p0y, uz = p1z - p0z;
                    const vx = p2x - p0x, vy = p2y - p0y, vz = p2z - p0z;
                    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
                    const cx = (p0x + p1x + p2x) / 3, cy = (p0y + p1y + p2y) / 3, cz = (p0z + p1z + p2z) / 3;
                    if (nx * cx + ny * cy + nz * cz < 0) {
                        for (let qk = 0; qk < 3; qk++) {
                            const t = vArr3[qi + qk]; vArr3[qi + qk] = vArr3[qi + 3 + qk]; vArr3[qi + 3 + qk] = t;
                        }
                    }
                }
                const lg3 = new THREE.BufferGeometry();
                lg3.setAttribute('position', new THREE.Float32BufferAttribute(vArr3, 3));
                lg3.computeVertexNormals();
                // 棱弧颜色与面一致（浅黄——参照六面骰）
                mesh.add(new THREE.Mesh(lg3, new THREE.MeshStandardMaterial({ color: 0xfffae0, roughness: 0.45 })));
            }
            // 角球（6 个——球面绕内缩角、半径 0.2——连接 4 条棱弧端点——浅黄）
            {
                const neighC = Array.from({ length: 6 }, () => []);
                for (const f of FACES3) for (const a of f) for (const b of f) {
                    if (a !== b && !neighC[a].includes(b)) neighC[a].push(b);
                }
                const vArrC = [];
                for (let a = 0; a < 6; a++) {
                    const ua = DV3[a];
                    // 邻居环排序（绕 ua 角度）
                    const refN = neighC[a][0];
                    const refP = DV3[refN];
                    const ddot = refP[0] * ua[0] + refP[1] * ua[1] + refP[2] * ua[2];
                    const refD = [refP[0] - ua[0] * ddot, refP[1] - ua[1] * ddot, refP[2] - ua[2] * ddot];
                    const vx = ua[1] * refD[2] - ua[2] * refD[1];
                    const vy = ua[2] * refD[0] - ua[0] * refD[2];
                    const vz = ua[0] * refD[1] - ua[1] * refD[0];
                    neighC[a].sort((b1, b2) => {
                        const p1 = DV3[b1], p2 = DV3[b2];
                        const d1 = p1[0] * ua[0] + p1[1] * ua[1] + p1[2] * ua[2];
                        const d2 = p2[0] * ua[0] + p2[1] * ua[1] + p2[2] * ua[2];
                        const q1 = [p1[0] - ua[0] * d1, p1[1] - ua[1] * d1, p1[2] - ua[2] * d1];
                        const q2 = [p2[0] - ua[0] * d2, p2[1] - ua[1] * d2, p2[2] - ua[2] * d2];
                        return Math.atan2(q1[0] * vx + q1[1] * vy + q1[2] * vz, q1[0] * refD[0] + q1[1] * refD[1] + q1[2] * refD[2])
                            - Math.atan2(q2[0] * vx + q2[1] * vy + q2[2] * vz, q2[0] * refD[0] + q2[1] * refD[1] + q2[2] * refD[2]);
                    });
                    const Oc = corner3[a];
                    // 边界环（每棱 5 点：与棱弧网格相同的 dS 插值（s=0..1）——与棱弧端点严丝合缝）
                    const ring = [];
                    for (const nb of neighC[a]) {
                        const key = Math.min(a, nb) + ',' + Math.max(a, nb);
                        const F = edgeF3[key][0], G = edgeF3[key][1];
                        const nF = fn3[F], nG = fn3[G];
                        const cosT = Math.max(-1, Math.min(1, nF[0] * nG[0] + nF[1] * nG[1] + nF[2] * nG[2]));
                        const theta = Math.acos(cosT);
                        const mRaw = [nG[0] - nF[0] * cosT, nG[1] - nF[1] * cosT, nG[2] - nF[2] * cosT];
                        const mL = Math.hypot(mRaw[0], mRaw[1], mRaw[2]) || 1;
                        const m = [mRaw[0] / mL, mRaw[1] / mL, mRaw[2] / mL];
                        for (let si = 0; si <= N3; si++) {
                            const s = si / N3;
                            const dS = [
                                nF[0] * Math.cos(theta * s) + m[0] * Math.sin(theta * s),
                                nF[1] * Math.cos(theta * s) + m[1] * Math.sin(theta * s),
                                nF[2] * Math.cos(theta * s) + m[2] * Math.sin(theta * s)
                            ];
                            ring.push([Oc[0] + dS[0] * 0.2, Oc[1] + dS[1] * 0.2, Oc[2] + dS[2] * 0.2]);
                        }
                    }
                    // 环排序（绕 ua）
                    ring.sort((p1, p2) => {
                        const d1 = p1[0] * ua[0] + p1[1] * ua[1] + p1[2] * ua[2];
                        const d2 = p2[0] * ua[0] + p2[1] * ua[1] + p2[2] * ua[2];
                        const q1 = [p1[0] - ua[0] * d1, p1[1] - ua[1] * d1, p1[2] - ua[2] * d1];
                        const q2 = [p2[0] - ua[0] * d2, p2[1] - ua[1] * d2, p2[2] - ua[2] * d2];
                        return Math.atan2(q1[0] * vx + q1[1] * vy + q1[2] * vz, q1[0] * refD[0] + q1[1] * refD[1] + q1[2] * refD[2])
                            - Math.atan2(q2[0] * vx + q2[1] * vy + q2[2] * vz, q2[0] * refD[0] + q2[1] * refD[1] + q2[2] * refD[2]);
                    });
                    // 相邻重复点去重（同一面法线端点被相邻两棱共用——排序后必相邻）
                    const uni = [];
                    for (const p of ring) {
                        const last = uni[uni.length - 1];
                        if (!last || last[0] !== p[0] || last[1] !== p[1] || last[2] !== p[2]) uni.push(p);
                    }
                    ring.length = 0;
                    ring.push(...uni);
                    // 球面顶点（角方向）
                    const cSph = [Oc[0] + ua[0] * 0.2, Oc[1] + ua[1] * 0.2, Oc[2] + ua[2] * 0.2];
                    // 层（球面上向顶点滑动）
                    const lay = (pts, s) => pts.map((p) => {
                        const dx = p[0] - Oc[0], dy = p[1] - Oc[1], dz = p[2] - Oc[2];
                        const ex = cSph[0] - Oc[0], ey = cSph[1] - Oc[1], ez = cSph[2] - Oc[2];
                        const ix = dx + (ex - dx) * s, iy = dy + (ey - dy) * s, iz = dz + (ez - dz) * s;
                        const l = Math.hypot(ix, iy, iz) || 1;
                        return [Oc[0] + ix / l * 0.2, Oc[1] + iy / l * 0.2, Oc[2] + iz / l * 0.2];
                    });
                    const L1 = lay(ring, 0.45), L2 = lay(ring, 0.8);
                    for (let k = 0; k < ring.length; k++) {
                        const k2 = (k + 1) % ring.length;
                        vArrC.push(...ring[k], ...ring[k2], ...L1[k], ...ring[k2], ...L1[k2], ...L1[k]);
                        vArrC.push(...L1[k], ...L1[k2], ...L2[k], ...L1[k2], ...L2[k2], ...L2[k]);
                        vArrC.push(...L2[k], ...L2[k2], ...cSph);
                    }
                }
                // 三角强制法线朝外（远离原点）
                for (let qi = 0; qi < vArrC.length; qi += 9) {
                    const p0x = vArrC[qi], p0y = vArrC[qi + 1], p0z = vArrC[qi + 2];
                    const p1x = vArrC[qi + 3], p1y = vArrC[qi + 4], p1z = vArrC[qi + 5];
                    const p2x = vArrC[qi + 6], p2y = vArrC[qi + 7], p2z = vArrC[qi + 8];
                    const ux = p1x - p0x, uy = p1y - p0y, uz = p1z - p0z;
                    const vx = p2x - p0x, vy = p2y - p0y, vz = p2z - p0z;
                    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
                    const cx = (p0x + p1x + p2x) / 3, cy = (p0y + p1y + p2y) / 3, cz = (p0z + p1z + p2z) / 3;
                    if (nx * cx + ny * cy + nz * cz < 0) {
                        for (let qk = 0; qk < 3; qk++) {
                            const t = vArrC[qi + qk]; vArrC[qi + qk] = vArrC[qi + 3 + qk]; vArrC[qi + 3 + qk] = t;
                        }
                    }
                }
                const lgC = new THREE.BufferGeometry();
                lgC.setAttribute('position', new THREE.Float32BufferAttribute(vArrC, 3));
                lgC.computeVertexNormals();
                mesh.add(new THREE.Mesh(lgC, new THREE.MeshStandardMaterial({ color: 0xfffae0, roughness: 0.45 })));
            }
            targetFor = (p) => {
                let n = null;
                for (const [key, num] of Object.entries(normToNum)) {
                    if (num === p) { n = key.split(',').map(Number); break; }
                }
                if (!n) return [0, 0];
                const q = new THREE.Quaternion().setFromUnitVectors(
                    new THREE.Vector3(n[0], n[1], n[2]).normalize(),
                    new THREE.Vector3(0, 0, 1)
                );
                const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
                return [e.x, e.y, e.z];
            };
        } else {
            // 圆角立方体（六面骰）
            const geo = new THREE.RoundedBoxGeometry(2, 2, 2, 6, 0.4);
            const faceMap = [5, 2, 3, 4, 1, 6];   // 材质顺序 +X,-X,+Y,-Y,+Z,-Z → 点数
            const materials = faceMap.map((n) => new THREE.MeshStandardMaterial({ map: makeFaceTexture(THREE, n), roughness: 0.45, metalness: 0 }));
            mesh = new THREE.Mesh(geo, materials);
            targetFor = (p) => ({
                1: [0, 0], 2: [0, Math.PI / 2], 3: [Math.PI / 2, 0],
                4: [-Math.PI / 2, 0], 5: [0, -Math.PI / 2], 6: [0, Math.PI]
            }[p] || [0, 0]);
        }
        return { mesh, targetFor };
    }

    function loadDiceEngine() {
        function load(name) {
            return new Promise((resolve, reject) => {
                const script = document.createElement('script');
                script.src = `/qi/vendor/${name}`;
                script.onload = resolve;
                script.onerror = reject;
                document.head.append(script);
            });
        }
        if (!diceEngine) {
            diceEngine = (async () => {
                if (!window.THREE) await load('three.min.js');
                if (!window.THREE.RoundedBoxGeometry) await load('RoundedBoxGeometry.js');
                return window.THREE;
            })();
        }
        return diceEngine;
    }

    function createDiceDisplay(element, svg) {
        const stage = element.querySelector('.dfw-dice-stage');
        const caption = element.querySelector('.dfw-dice-result');
        const fallback = svg('svg', { viewBox: '0 0 100 100' }, stage);
        const models = new Map();
        let renderer, scene, camera, activeModel, initialized, unavailable = false, disposed = false;
        let engine, result, frame, settleTimer;

        function pipPositions(sides, face) {
            const standard = {
                1: [[0,0]], 2: [[-1,-1],[1,1]], 3: [[-1,-1],[0,0],[1,1]],
                4: [[-1,-1],[1,-1],[-1,1],[1,1]], 5: [[-1,-1],[1,-1],[0,0],[-1,1],[1,1]],
                6: [[-1,-1],[1,-1],[-1,0],[1,0],[-1,1],[1,1]]
            };
            if (sides === 6) return standard[face].map(([x,y]) => [50 + x*14, 50 + y*14]);
            const rows = { 1:[1], 2:[2], 3:[1,2], 4:[1,3], 5:[2,3], 6:[1,2,3], 7:[1,3,3], 8:[2,3,3] }[face];
            return rows.flatMap((count,row) => Array.from({ length:count }, (_,i) => [
                50 + (i - (count - 1)/2) * 11, 56 + (row - (rows.length - 1)/2) * 10
            ]));
        }

        function paintFallback(face, sides) {
            fallback.replaceChildren();
            const attrs = { fill: '#fffae0', stroke: '#b99363', 'stroke-width': 3, 'stroke-linejoin': 'round' };
            if (sides === 8) svg('path', { ...attrs, d: 'M44 13H56L91 73 85 83H15L9 73Z' }, fallback);
            else svg('rect', { ...attrs, x: 14, y: 14, width: 72, height: 72, rx: 14 }, fallback);
            for (const [cx,cy] of pipPositions(sides,face)) {
                svg('circle', { cx, cy, r: sides === 8 ? 3.8 : 5.4, fill: '#3a281c' }, fallback);
            }
        }

        function prepare() {
            if (initialized) return;
            initialized = loadDiceEngine().then(THREE => {
                if (disposed) return;
                const canvas = document.createElement('canvas');
                const options = { alpha: true, antialias: true };
                const context = canvas.getContext('webgl2', options) || canvas.getContext('webgl', options);
                if (!context) { unavailable = true; return; }
                renderer = new THREE.WebGLRenderer({ canvas, context, ...options });
                engine = THREE;
                renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
                renderer.setSize(180, 180, false);
                renderer.setClearColor(0, 0);
                scene = new THREE.Scene();
                camera = new THREE.PerspectiveCamera(45, 1, .1, 100);
                camera.position.set(0, 0, 4.5);
                scene.add(new THREE.AmbientLight(0xffffff, .65));
                const light = new THREE.DirectionalLight(0xffffff, .85);
                light.position.set(3, 4, 5);
                scene.add(light);
                canvas.hidden = true;
                stage.append(canvas);
                if (result && frame == null) paint();
            }).catch(() => { unavailable = true; });
        }

        function paint(turns = [0,0,0], progress = 1) {
            const { face, sides } = result;
            if (renderer && !unavailable) {
                try {
                    if (!models.has(sides)) models.set(sides, buildDice(engine, `d${sides}`));
                    const model = models.get(sides);
                    if (model !== activeModel) {
                        if (activeModel) scene.remove(activeModel.mesh);
                        scene.add(model.mesh);
                        activeModel = model;
                    }
                    const [x,y,z = 0] = model.targetFor(face);
                    model.mesh.rotation.set(x + turns[0], y + turns[1], z + turns[2]);
                    renderer.render(scene, camera);
                    renderer.domElement.hidden = false;
                    fallback.setAttribute('hidden', '');
                    return;
                } catch (_) {
                    unavailable = true;
                    renderer.domElement.hidden = true;
                }
            }
            fallback.removeAttribute('hidden');
            const previewFace = progress === 1 ? face : 1 + Math.floor(progress * 23) % sides;
            if (fallback.dataset.face !== `${sides}/${previewFace}`) {
                paintFallback(previewFace,sides);
                fallback.dataset.face = `${sides}/${previewFace}`;
            }
            fallback.style.transform = progress === 1 ? ''
                : `perspective(240px) rotateX(${turns[0]}rad) rotateY(${turns[1]}rad) rotateZ(${turns[2]}rad)`;
        }

        function stop() {
            if (frame != null) cancelAnimationFrame(frame);
            clearTimeout(settleTimer);
            frame = null;
            settleTimer = null;
        }

        function show(next) {
            stop();
            result = next;
            element.hidden = false;
            element.classList.remove('is-rolling');
            caption.textContent = next.face === next.steps ? `${next.face} 点` : `${next.face} 点 · 可走 ${next.steps} 步`;
            paint();
            prepare();
        }

        function play(next, reducedMotion, complete) {
            if (reducedMotion) {
                show(next);
                settleTimer = setTimeout(complete,0);
                return;
            }
            stop();
            result = next;
            element.hidden = false;
            element.classList.add('is-rolling');
            prepare();
            const turns = Array.from({ length:3 }, () => (Math.random() < .5 ? -1 : 1) * (4 + Math.random()*2) * Math.PI);
            const start = performance.now();
            const render = now => {
                const progress = Math.min(1,(now - start)/2000);
                paint(turns.map(turn => turn * (1-progress)**3),progress);
                if (progress < 1) frame = requestAnimationFrame(render);
                else {
                    frame = null;
                    settleTimer = setTimeout(() => { show(next); complete(); },480);
                }
            };
            frame = requestAnimationFrame(render);
        }

        function hide() {
            stop();
            result = null;
            element.hidden = true;
        }

        function dispose() {
            hide();
            disposed = true;
            for (const { mesh } of models.values()) mesh.traverse(object => {
                object.geometry?.dispose();
                const materials = Array.isArray(object.material) ? object.material : [object.material];
                for (const material of materials) {
                    material?.map?.dispose();
                    material?.dispose();
                }
            });
            renderer?.dispose();
        }

        return { play, show, hide, dispose };
    }

    function mount({ gameType, roomId, roomPassword }) {
        document.body.classList.add('dfw-page');
        const style = document.createElement('style');
        style.textContent = css;
        document.head.append(style);
        const hub = document.createElement('main');
        hub.className = 'dfw-hub';
        hub.innerHTML = `
            <svg class="dfw-library" aria-hidden="true"><defs>${symbols}</defs></svg>
            <header class="dfw-header"><div class="dfw-brand">${icon('skyline')}<div><strong>DFW</strong><span>三对三城市桌游</span></div></div><div class="dfw-cycle"></div><nav class="dfw-nav" aria-label="房间操作"></nav></header>
            <div class="dfw-grid">
                <aside class="dfw-side dfw-left">
                    <section class="dfw-panel dfw-team dfw-team-opponent"></section>
                    <section class="dfw-panel dfw-event-feed" aria-label="事件记录"><div class="dfw-section-title"><h2>事件记录</h2></div><ul class="dfw-feed" aria-live="polite"></ul></section>
                    <section class="dfw-panel dfw-legend-panel" aria-label="地图图例"><h2>地图图例</h2><div class="dfw-legend"><span class="targets">${icon('move')}可达目的地</span><span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12L8 13Z" data-own-marker/></svg>我的角色</span><span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 5-10 5Z" fill="#243449"/></svg>角色朝向</span><span><i class="outside" aria-hidden="true"></i>地图外</span><span><i class="unseen" aria-hidden="true"></i>无视野</span><span><i class="open" aria-hidden="true"></i>可见空格</span><span>${icon('plot')}开发地块</span><span>${icon('building')}已占地块</span><span>${icon('mine')}资源矿</span><span>${icon('stop')}停车站</span><span>${icon('card')}城市事件</span></div></section>
                </aside>
                <section class="dfw-panel dfw-map-panel" aria-label="地图">
                    <div class="dfw-maphead"><h2>城市路网</h2><div class="dfw-maptools"><select aria-label="地图形状"><option value="hex">六角地图</option><option value="square">方格地图</option></select><button type="button" data-zoom="1" aria-label="放大地图">+</button><button type="button" data-zoom="-1" aria-label="缩小地图">−</button><button type="button" data-center aria-label="定位我的角色">${icon('compass')}找我</button></div></div>
                    <div class="dfw-map-frame"><svg class="dfw-map" viewBox="0 0 720 720" tabindex="0" aria-label="城市地图，拖动平移，可用滚轮缩放">
                        <defs><pattern id="dfw-fog" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(40)"><rect width="6" height="6" fill="#b7c2d2"/><path d="M3 0v6" stroke="#899ab2" stroke-opacity=".6" stroke-width="1.4"/></pattern></defs>
                        <rect x="-900" y="-900" width="2520" height="2520" fill="#e3f0f7"/>
                        <g class="dfw-terrain"></g><g class="dfw-buildings" pointer-events="none"></g><g class="dfw-route" pointer-events="none"></g><g class="dfw-tokens" pointer-events="none"></g><g class="dfw-destinations" pointer-events="none"></g>
                    </svg><div class="dfw-map-hint">拖动平移 · 滚轮缩放</div><div class="dfw-tooltip" hidden></div><div class="dfw-dice" hidden><div class="dfw-dice-stage" aria-hidden="true"></div><div class="dfw-dice-result" role="status"></div></div></div>
                </section>
                <aside class="dfw-side dfw-right">
                    <section class="dfw-panel dfw-team dfw-team-own"></section>
                    <section class="dfw-panel dfw-person-panel" hidden><div class="dfw-person"></div></section>
                    <section class="dfw-panel dfw-action" aria-label="动作区">
                        <div class="dfw-section-title"><h2>动作区</h2><span class="dfw-roll"></span></div>
                        <strong class="dfw-action-stage"></strong><p class="dfw-action-copy" aria-live="polite"></p>
                        <div class="dfw-controls"></div><div class="dfw-action-tiles dfw-card-tiles"></div>
                        <div class="dfw-dock-tools" hidden>
                            <button type="button" data-open-draw>抽卡</button><button type="button" data-open-hand>手牌</button>
                            <button type="button" data-transfer></button>
                        </div>
                        <p class="dfw-notice" role="status"></p>
                    </section>
                </aside>
            </div>
            <dialog class="dfw-card-dialog" aria-labelledby="dfw-card-dialog-title">
                <div class="dfw-dialog-head"><h2 id="dfw-card-dialog-title">抽卡</h2><div class="dfw-dialog-meta"><span class="dfw-mileage"></span><button type="button" data-close-cards aria-label="关闭卡牌窗口">关闭</button></div></div>
                <div class="dfw-draw-body"><p class="dfw-card-hint" aria-live="polite"></p>
                    <div class="dfw-draw-grid">${Array.from({ length: 3 }, () =>
                        `<div class="dfw-flip"><div class="dfw-flip-back" aria-hidden="true">${icon('card')}</div><div class="dfw-flip-front" inert></div></div>`).join('')}</div>
                    <div class="dfw-draw-footer"><button type="button" class="dfw-primary" data-draw-cards>抽卡</button></div>
                </div>
                <div class="dfw-hand-dialog-body" hidden></div>
            </dialog>`;
        document.body.append(hub);
        const $ = selector => hub.querySelector(selector);
        const nav = $('.dfw-nav');
        for (const id of ['gameTitleInfo', 'roomShareBtn', 'roomLoginBtn', 'helpBtn', 'backToLobbyBtn']) {
            const button = document.getElementById(id);
            if (button) nav.append(button);
        }
        const lobby = document.getElementById('backToLobbyBtn');
        if (lobby) lobby.onclick = () => { location.href = '/qi'; };
        const help = document.getElementById('helpBtn');
        const modal = document.getElementById('rulesModal');
        if (help && modal) help.onclick = () => { modal.style.display = 'flex'; };
        const close = document.getElementById('closeRulesBtn');
        if (close && modal) close.onclick = () => { modal.style.display = 'none'; };

        const map = $('.dfw-map');
        const terrain = $('.dfw-terrain');
        const buildings = $('.dfw-buildings');
        const route = $('.dfw-route');
        const tokens = $('.dfw-tokens');
        const destinations = $('.dfw-destinations');
        const tooltip = $('.dfw-tooltip');
        const mapSelect = $('.dfw-maptools select');
        const cardDialog = $('.dfw-card-dialog');
        const flipCards = Array.from(cardDialog.querySelectorAll('.dfw-flip'));
        const dice = createDiceDisplay($('.dfw-dice'), svg);
        const num = new Intl.NumberFormat('zh-CN');
        let state, socket, reconnect, animation, reconnecting = false, leaving = false;
        let geometryKey, centers = [], tiles = [], cellRadius = 0;
        let view = { x: 360, y: 360, size: 720 }, hovered = null;
        let visible = new Set(), cards = new Map(), targets = new Set(), placement = new Set(), placingCardId = null;
        let transferring = false, knownOccupied = new Set();
        let cardMode, presentedOfferId, dialogOpener;
        let matchKey = 0, animationKey, moveStep = null, clock = null;
        let walkingKey, walkTimer = null, walkIndex = 0, walkStep = null, walkAckSeat = null;
        const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

        function svg(tag, attrs, parent) {
            const el = document.createElementNS(SVG, tag);
            for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
            if (parent) parent.append(el);
            return el;
        }

        function createButton(parent, text, onClick, primary = false) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = text;
            if (primary) button.className = 'dfw-primary';
            button.onclick = onClick;
            parent.append(button);
            return button;
        }

        function send(type, fields = {}) {
            if (socket?.readyState !== WebSocket.OPEN) return false;
            $('.dfw-notice').textContent = '';
            socket.send(JSON.stringify({ type, round: state?.round, ...fields }));
            return true;
        }

        function buildMap() {
            const key = `${state.mapType}/${state.boardSize}/${state.removed.join('')}`;
            if (key === geometryKey) return;
            geometryKey = key;
            terrain.replaceChildren();
            centers = [];
            const size = state.boardSize;
            const square = state.mapType === 'square';
            if (square) {
                for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
                    centers.push([x + .5 - size / 2, y + .5 - size / 2]);
                }
            } else {
                const radius = size - 2;
                for (let q = -radius; q <= radius; q++) for (let r = -radius; r <= radius; r++) {
                    if (Math.abs(q + r) <= radius) {
                        centers.push([1.5 * q, Math.sqrt(3) * (r + q / 2)]);
                    }
                }
            }
            const span = Math.max(...centers.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y)))) + 1;
            const scale = 337 / span;
            cellRadius = scale * (square ? .47 : .95);
            centers = centers.map(([x, y]) => ({ x: 360 + x * scale, y: 360 - y * scale }));
            tiles = centers.map(({ x, y }, cell) => {
                if (state.removed[cell]) return null;
                const r = cellRadius;
                const attrs = { 'data-cell': cell, stroke: '#9bbdcb', 'stroke-width': .65 };
                if (square) return svg('rect', { ...attrs, x: x-r, y:y-r, width:r*2, height:r*2, rx:r*.15 }, terrain);
                // Use the full lattice radius so adjacent hexagons share an edge.
                return svg('polygon', { ...attrs, points: hexCorners(x, y, scale).join(' ') }, terrain);
            });
            setView(360, 360, 720);
        }

        function hexCorners(x, y, radius) {
            return Array.from({ length: 6 }, (_, i) => {
                const angle = Math.PI * i / 3;
                return `${x + radius * Math.cos(angle)},${y + radius * Math.sin(angle)}`;
            });
        }

        function tileFill(cell) {
            if (state.phase !== 'lobby' && !visible.has(cell)) return 'url(#dfw-fog)';
            const type = state.cellProps?.[cell]?.type;
            if (type?.startsWith('redLand')) return '#ffd0c6';
            if (type?.startsWith('blueLand')) return '#bce6fa';
            if (type === 'mine') return '#ffe4a4';
            if (type === 'stop') return '#f6cdd0';
            if (type?.startsWith('developable')) return '#cfe9d8';
            return '#ffffff';
        }

        function paintTile(cell) {
            const tile = tiles[cell];
            if (!tile) return;
            const canMove = !transferring && targets.has(cell);
            const canPlace = !transferring && placement.has(cell);
            const isHovered = cell === hovered;
            const transferHover = transferring && isHovered && !knownOccupied.has(cell);
            const fill = transferHover ? '#c7b6f1' : canPlace ? (isHovered ? mapColors.placeHover : mapColors.place)
                : canMove ? (isHovered ? mapColors.moveHover : mapColors.move) : tileFill(cell);
            const normalEdge = state.phase === 'lobby' || visible.has(cell) ? '#7194ac' : '#7f8fa6';
            tile.setAttribute('fill', fill);
            tile.setAttribute('stroke', transferHover ? '#573893' : canPlace ? mapColors.placeEdge : canMove ? mapColors.moveEdge : normalEdge);
            tile.setAttribute('stroke-width', canMove || canPlace ? cellRadius * .15 : cellRadius * .08);
            tile.setAttribute('stroke-linejoin', 'round');
            tile.style.cursor = transferring ? (knownOccupied.has(cell) ? 'not-allowed' : 'crosshair')
                : canMove || canPlace ? 'pointer' : '';
        }

        function mapIcon(group, name, x, y, size, color, accent) {
            return svg('use', { href: `#dfw-icon-${name}`, x: x - size/2, y: y - size/2, width: size, height: size,
                style: `color:${color};${accent ? `--role-accent:${accent}` : ''}` }, group);
        }

        function renderMap() {
            buildings.replaceChildren();
            for (let cell = 0; cell < tiles.length; cell++) {
                if (!tiles[cell]) continue;
                paintTile(cell);
                const { x, y } = centers[cell];
                const card = cards.get(cell);
                const prop = labels[state.cellProps?.[cell]?.type];
                if (card) {
                    mapIcon(buildings, card.event?.id || 'card', x, y, cellRadius * 1.52,
                        card.owner === state.mySeat ? '#196b55' : card.owner < 3 ? '#a63547' : '#17638c');
                } else if (prop) {
                    const color = prop[0] === 'mine' ? '#8a5911' : prop[0] === 'stop' ? '#9a3549' : '#345e6b';
                    mapIcon(buildings, prop[0], x, y, cellRadius * 1.46, color);
                } else if (placement.has(cell)) {
                    mapIcon(buildings, 'card', x, y, cellRadius * 1.22, '#195e53');
                }
            }
            renderRoute();
            renderTokens();
            renderDestinations();
        }

        function renderDestinations() {
            destinations.replaceChildren();
            if (transferring) return;
            for (const cell of targets) {
                if (!tiles[cell] || placement.has(cell)) continue;
                const { x, y } = centers[cell];
                // Keep the arrow inside the tile and clear of a landmark or portrait.
                const hasIcon = cards.has(cell) || state.cellProps?.[cell] || state.piecePositions?.includes(cell)
                    || state.neutrals?.some(actor => actor.cell === cell);
                const markerY = y + (hasIcon ? cellRadius * .47 : 0);
                const radius = cellRadius * (hasIcon ? .28 : .44);
                svg('circle', { cx: x, cy: markerY, r: radius, fill: mapColors.moveEdge, stroke: '#fff',
                    'stroke-width': cellRadius * .065 }, destinations);
                mapIcon(destinations, 'move', x, markerY, radius * 1.85, '#fff');
            }
        }

        function renderRoute() {
            route.replaceChildren();
            if (transferring) return;
            const path = state?.myPaths?.[hovered];
            if (!path?.length) return;
            svg('polyline', { points: path.map(cell => `${centers[cell].x},${centers[cell].y}`).join(' '),
                fill: 'none', stroke: mapColors.moveEdge, 'stroke-width': Math.max(2, cellRadius * .20),
                'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-opacity': .88 }, route);
        }

        function renderTokens() {
            tokens.replaceChildren();
            const actorsByCell = new Map();
            const angles = directionAngles[state.mapType];
            const walking = state.roundPhase === 'choosing' || state.roundPhase === 'moving';
            const queued = walking ? (state.playerMoves || []).slice(walkIndex) : [];
            const queuedPlayers = new Map(queued.map(move => [move.seat, move]));
            const activeWalk = walkStep != null ? queued[0] : null;
            const neutralMoves = new Map((moveStep == null ? [] : state.neutralMoves || []).map(move => [move.id, move]));

            function addActor(actor, path, step) {
                let { cell } = actor;
                let angle = angles[actor.direction];
                if (path) {
                    const index = Math.min(step, path.length - 1);
                    cell = path[index];
                    const current = centers[cell], next = centers[path[index + 1]];
                    if (current && next) angle = Math.atan2(next.y - current.y, next.x - current.x) * 180 / Math.PI;
                    else if (index < path.length - 1) angle = undefined;
                }
                // A moving actor can pass through an occupied tile without overlapping its portrait.
                if (tiles[cell] && !actorsByCell.has(cell)) actorsByCell.set(cell, { ...actor, angle });
            }

            let walker;
            state.piecePositions?.forEach((cell, seat) => {
                const actor = { cell, seat, direction: state.pieceDirections?.[seat], icon: roleIcons[seat % 3] };
                const move = queuedPlayers.get(seat);
                if (move && move === activeWalk) walker = actor;
                else if (move) addActor({ ...actor, cell: move.path[0], direction: move.direction });
                else addActor(actor);
            });
            for (const actor of state.neutrals || []) {
                addActor({ ...actor, icon: actor.type }, neutralMoves.get(actor.id)?.path, moveStep);
                neutralMoves.delete(actor.id);
            }
            for (const move of neutralMoves.values()) {
                if (moveStep < move.path.length) addActor({ type: move.type, icon: move.type }, move.path, moveStep);
            }
            for (const move of queued) {
                if (move.encounter && (move !== activeWalk || walkStep < move.path.length - 1)) {
                    addActor({ ...move.encounter, icon: move.encounter.type });
                }
            }
            if (walker) addActor(walker, activeWalk.path, walkStep);

            const inner = cellRadius * (state.mapType === 'square' ? 1 : Math.sqrt(3) / 2) * .91;
            const radius = inner * .70;
            for (const [cell, actor] of actorsByCell) {
                const { x, y } = centers[cell];
                const own = actor.seat === state.mySeat;
                const cy = y + (own ? inner * .17 : 0);
                const group = svg('g', { 'data-token-cell': cell }, tokens);
                const red = actor.seat < 3;
                const color = actor.type ? '#242932' : red ? '#963849' : '#195f85';
                const fill = actor.type ? '#e4e7ed' : red ? '#ffe4dd' : '#d4effc';
                const accent = actor.type ? '#444b54' : red ? '#f08777' : '#78c8ec';
                const portrait = svg('g', actor.type ? { 'data-neutral': actor.type, 'aria-label': neutralNames[actor.type] }
                    : { 'data-seat': actor.seat }, group);
                svg('circle', { cx: x, cy, r: radius, fill, stroke: color, 'stroke-width': inner * .075 }, portrait);
                mapIcon(portrait, actor.icon, x, cy, radius * 1.7, color, accent);
                if (actor.angle != null) {
                    svg('path', { d: `M${radius * 1.14},0L${radius * .58},${radius * .30}V${-radius * .30}Z`,
                        transform: `translate(${x} ${cy}) rotate(${actor.angle})`, fill: '#243449', stroke: '#fff',
                        'stroke-width': radius * .10, 'stroke-linejoin': 'round', 'data-direction': actor.angle }, portrait);
                }
                if (own) {
                    const tip = cy - radius * 1.12 - inner * .07;
                    const top = y - inner * .90;
                    const wing = inner * .46;
                    svg('path', { d: `M${x - wing},${top}H${x + wing}L${x},${tip}Z`,
                        stroke: '#fff', 'stroke-width': inner * .07, 'stroke-linejoin': 'round',
                        'aria-label': '我的角色', 'data-own-marker': '' }, group);
                }
            }
        }

        function setView(x, y, size) {
            const half = size / 2;
            view = { x: Math.max(half, Math.min(720-half,x)), y: Math.max(half, Math.min(720-half,y)), size };
            map.setAttribute('viewBox', `${view.x - half} ${view.y - half} ${size} ${size}`);
        }

        function zoom(factor) { setView(view.x, view.y, Math.max(135, Math.min(720, view.size * factor))); }
        for (const button of hub.querySelectorAll('[data-zoom]')) button.onclick = () => zoom(Number(button.dataset.zoom) > 0 ? .77 : 1.3);
        $('[data-center]').onclick = () => {
            const cell = state?.piecePositions?.[state.mySeat];
            if (centers[cell]) setView(centers[cell].x, centers[cell].y, 310);
            else setView(360,360,720);
        };
        mapSelect.onchange = () => send('dfwSetMapType', { mapType: mapSelect.value });
        map.addEventListener('wheel', event => { event.preventDefault(); zoom(Math.exp(event.deltaY * .001)); }, { passive: false });
        let drag, suppressClick = false;
        map.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            suppressClick = false;
            drag = { x: event.clientX, y: event.clientY, pointer: event.pointerId, start: view, moved: false };
        });
        map.addEventListener('pointermove', event => {
            if (drag && drag.pointer === event.pointerId) {
                const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
                if (drag.moved || Math.hypot(dx,dy) > 5) {
                    if (!drag.moved) map.setPointerCapture(event.pointerId);
                    drag.moved = true;
                    const scale = view.size / Math.min(map.clientWidth, map.clientHeight);
                    setView(drag.start.x - dx * scale, drag.start.y - dy * scale, drag.start.size);
                    tooltip.hidden = true;
                    return;
                }
            }
            const tile = event.target.closest('[data-cell]');
            const cell = tile ? Number(tile.dataset.cell) : null;
            if (hovered !== cell) {
                const old = hovered;
                hovered = cell;
                paintTile(old);
                paintTile(cell);
                renderRoute();
            }
            showTooltip(cell,event);
        });
        const release = () => { suppressClick = !!drag?.moved; drag = null; };
        map.addEventListener('pointerup', release);
        map.addEventListener('pointercancel', release);
        map.addEventListener('pointerleave', () => {
            const old = hovered;
            hovered = null;
            paintTile(old);
            tooltip.hidden = true;
            renderRoute();
        });
        map.addEventListener('click', event => {
            if (suppressClick) { suppressClick = false; return; }
            const tile = event.target.closest('[data-cell]');
            if (!tile) return;
            const cell = Number(tile.dataset.cell);
            if (transferring) {
                if (!knownOccupied.has(cell)) send('dfwTransfer', { to: cell });
                else showTooltip(cell, event);
            } else if (placement.has(cell)) send('dfwPlaceCard', { cardId: placingCardId, cell });
            else if (targets.has(cell)) send('move', { to: cell });
            else showTooltip(cell,event);
        });
        map.addEventListener('keydown', event => {
            const directions = { ArrowUp:[0,-1], ArrowDown:[0,1], ArrowLeft:[-1,0], ArrowRight:[1,0] };
            if (event.key === 'Escape' && (transferring || placingCardId != null)) setMapMode(false, null);
            else if (event.key === '+' || event.key === '=') zoom(.77);
            else if (event.key === '-') zoom(1.3);
            else if (directions[event.key]) {
                const [dx,dy] = directions[event.key];
                setView(view.x+dx*view.size/12,view.y+dy*view.size/12,view.size);
            } else return;
            event.preventDefault();
        });

        function showTooltip(cell, event) {
            const type = state?.cellProps?.[cell]?.type;
            const card = cards.get(cell);
            let title = '';
            if (transferring && tiles[cell]) title = knownOccupied.has(cell) ? '这格已有角色' : `转移到 ${cellLabel(cell)}`;
            else if (placement.has(cell)) title = '点击在此布置事件';
            else if (targets.has(cell)) title = `点击前进 ${(state.myPaths?.[cell]?.length || 1) - 1} 格`;
            else if (card) title = card.event ? `${card.event.name} · ${card.event.description}` : '盖放的城市事件';
            else if (labels[type]) {
                title = labels[type][1];
                if (type === 'mine') title += ` · 剩余 ${num.format(state.mineWealth[cell])}`;
                if (type.endsWith('LandA') || type.endsWith('LandB')) title += ` · 每轮租金 ${state.landValue[cell]}`;
            }
            const neutrals = (state?.neutrals || []).filter(actor => actor.cell === cell).map(actor => neutralNames[actor.type]);
            if (neutrals.length) title = [title, ...neutrals].filter(Boolean).join(' · ');
            tooltip.hidden = !title;
            if (title) {
                const bounds = map.getBoundingClientRect();
                tooltip.textContent = title;
                tooltip.style.left = `${Math.max(6,Math.min(event.clientX-bounds.left+10,bounds.width-tooltip.offsetWidth-8))}px`;
                tooltip.style.top = `${Math.max(6,Math.min(event.clientY-bounds.top+10,bounds.height-tooltip.offsetHeight-8))}px`;
            }
        }

        function renderSeats() {
            $('.dfw-cycle').textContent = state.round ? `第 ${state.round} / ${state.roundLimit} 轮` : '对局准备';
            const travel = state.travelCounts || [0, 0];
            const rightTeam = state.mySeat < 0 ? 1 : Math.floor(state.mySeat / 3);
            const roles = state.roles || fallbackRoles;
            const walkingSeat = state.roundPhase === 'moving' && walkStep != null
                ? state.playerMoves?.[walkIndex]?.seat : null;
            for (let team = 0; team < 2; team++) {
                const color = team === 0 ? 'red' : 'blue';
                const mine = team === rightTeam;
                const panel = $(mine ? '.dfw-team-own' : '.dfw-team-opponent');
                panel.classList.toggle('red', color === 'red');
                panel.classList.toggle('blue', color === 'blue');
                panel.setAttribute('aria-label', `${teamNames[team]}席位和分数`);
                const ownLabel = mine && state.mySeat >= 0 ? '己方' : '';
                panel.innerHTML = `<h2 class="dfw-team-title"><span>${teamNames[team]}</span><small>${ownLabel}</small></h2>
                    <dl class="dfw-team-points"><div><dt>财富</dt><dd>${num.format(state.wealth[team])}</dd></div><div><dt>游历</dt><dd>${num.format(travel[team])}</dd></div></dl>
                    <div class="dfw-seats"></div>`;
                const seats = panel.lastElementChild;
                roles.forEach((role,index) => {
                    const seat = team*3+index;
                    const player = state.seats[seat];
                    const own = state.mySeat === seat;
                    const active = state.phase === 'playing' && (state.activeSeats?.includes(seat) || walkingSeat === seat);
                    const steps = active ? state.dicePoints?.[seat] : null;
                    const button = createButton(seats, '', () => own ? send('leaveSeat') : send('takeSeat',{seat}));
                    button.className = `dfw-seat${own ? ' mine' : ''}`;
                    button.classList.toggle('is-active', !!active);
                    button.innerHTML = `${icon(roleIcons[index])}<strong></strong><small></small>`;
                    button.querySelector('strong').textContent = role.name;
                    const caption = own && state.phase === 'lobby' ? '我 · 离座' : own ? '我' : player || (state.phase === 'lobby' ? '空席 · 入座' : '电脑托管');
                    button.querySelector('small').textContent = caption;
                    button.title = `${role.skill || role.name}：${role.description || ''}`;
                    const status = active ? '，正在行动' : '';
                    const stepLabel = steps == null ? '' : `，可走 ${steps} 步`;
                    button.setAttribute('aria-label', `${teamNames[team]} ${role.name} ${caption}${status}${stepLabel}`);
                    button.disabled = own ? state.phase !== 'lobby' : !!player || (state.mySeat >= 0 && state.phase !== 'lobby');
                    if (steps != null) {
                        button.classList.add('has-die');
                        renderSeatDie(button, steps);
                    }
                });
            }
        }

        function renderSeatDie(button, steps) {
            const die = svg('svg', { class: 'dfw-seat-die', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, button);
            svg('title', {}, die).textContent = `可走 ${steps} 步`;
            svg('rect', { x: 1, y: 1, width: 22, height: 22, rx: 5, fill: '#fffdf5', stroke: '#a7855a' }, die);
            const pips = seatDiePips[steps];
            if (pips) {
                for (const pip of pips) {
                    svg('circle', { cx: 6 + pip % 3 * 6, cy: 6 + Math.floor(pip / 3) * 6, r: 1.55, fill: 'currentColor' }, die);
                }
            } else {
                svg('text', { x: 12, y: 16, 'text-anchor': 'middle', 'font-size': 12,
                    'font-weight': 750, fill: 'currentColor' }, die).textContent = steps;
            }
        }

        function updateClock() {
            if (!clock) return;
            const deadline = state.actionDeadline;
            clock.textContent = `剩余 ${Math.max(0, Math.ceil((deadline - Date.now())/1000))} 秒`;
        }

        function renderAction() {
            const title = $('.dfw-action-stage');
            const copy = $('.dfw-action-copy');
            const roll = $('.dfw-roll');
            const controls = $('.dfw-controls');
            const choices = $('.dfw-action-tiles');
            controls.replaceChildren(); choices.replaceChildren(); roll.replaceChildren();
            clock = null;
            const seat = state.mySeat;
            const host = state.myId && state.myId === state.hostId;
            const role = (state.roles || fallbackRoles)[seat % 3];
            const person = $('.dfw-person');
            person.replaceChildren();
            $('.dfw-person-panel').hidden = seat < 0 || state.phase !== 'playing';
            $('.dfw-dock-tools').hidden = seat < 0 || state.phase !== 'playing';
            const transferButton = $('[data-transfer]');
            transferButton.disabled = !state.canTransfer;
            transferButton.textContent = transferring ? '取消转移' : `转移 · ${state.transferCost} 里程`;
            transferButton.setAttribute('aria-pressed', String(transferring));
            const handCount = state.hand?.length || 0;
            $('[data-open-hand]').textContent = handCount ? `手牌 (${handCount})` : '手牌';
            if (state.actionDeadline && !state.hasChosen) {
                clock = document.createElement('span');
                clock.className = 'dfw-muted';
            }
            if (seat >= 0 && role) {
                person.className = `dfw-person ${seat < 3 ? 'red' : 'blue'}`;
                person.innerHTML = `${icon(roleIcons[seat%3])}<div><strong></strong><small></small></div>`;
                person.querySelector('strong').textContent = `${role.name} · ${role.skill}`;
                person.querySelector('small').textContent = role.description;
            }
            if (state.phase === 'lobby') {
                title.textContent = '准备出发';
                copy.textContent = host ? '选择地图后即可开局，空席由电脑补位。' : seat < 0 ? '选择阵营和角色入座。第一个入座者成为房主。' : '等待房主开始对局。';
                if (host) createButton(controls,'开始对局',() => send('startGame'),true);
            } else if (state.phase === 'finished') {
                title.textContent = state.winner === 'draw' ? '双方平局' : `${teamNames[state.winner === 'red' ? 0 : 1]}获胜`;
                copy.textContent = '十二轮已结算，胜负按财富、游历格数依次比较。';
                if (host) createButton(controls,'开启新局',() => send('dfwRematch'),true);
            } else {
                const points = state.dicePoints?.[seat];
                if (points != null && state.roundPhase === 'choosing') {
                    const unit = state.diceFaces?.[seat] != null && state.diceFaces[seat] !== points ? '步' : '点';
                    roll.innerHTML = `${icon('dice')}<span>${points} ${unit}</span>`;
                }
                if (clock) { roll.append(clock); updateClock(); }
                if (state.roundPhase === 'rolling') {
                    title.textContent = '本轮掷骰';
                    copy.textContent = points == null ? (seat < 0 ? '正在等待各席位掷骰。' : '本轮休整。') : '掷骰后可在地图上选择目的地。';
                } else if (state.roundPhase === 'choosing') {
                    title.textContent = '选择行动';
                    if (seat < 0) copy.textContent = '等待六个席位选择行动。';
                    else if (points == null) copy.textContent = '本轮休整。';
                    else if (state.hasChosen) copy.textContent = '已提交行动，等待其他席位。';
                    else {
                        if (transferring) {
                            copy.textContent = '在地图上选一个无人格转移，抵达时不触发格内事件。';
                        } else if (placingCardId != null) {
                            copy.textContent = placement.size ? '选择绿色格子盖放卡片。' : '最近经过的路线目前没有可布置的空格。';
                        } else if (targets.size) {
                            copy.textContent = '点击地图上的蓝色格子前进。超时后会随机选一格。';
                        } else {
                            copy.textContent = '当前没有可选的目的地。可以改变朝向，或原地保持方向。';
                            createButton(controls, '保持方向', () => send('dfwTurn', { direction: null }));
                            const names = directionNames[state.mapType];
                            for (const direction of state.turnDirections || []) {
                                if (direction === state.pieceDirections?.[seat]) continue;
                                createButton(choices, `转向${names[direction]}`, () => send('dfwTurn', { direction }));
                            }
                        }
                    }
                } else if (state.roundPhase === 'moving') {
                    title.textContent = '结算行动'; copy.textContent = '角色沿路线移动，经过事件格时结算效果。';
                } else if (state.roundPhase === 'neutral') {
                    title.textContent = '中立角色行动'; copy.textContent = '小偷和强盗掷骰后各自移动。';
                } else { title.textContent = '对局暂停'; copy.textContent = '入座后继续对局。'; }
            }
            if (!transferring && placingCardId != null) {
                if (state.roundPhase !== 'choosing' || state.hasChosen) {
                    copy.textContent = placement.size ? '选择绿色格子盖放卡片。' : '最近经过的路线目前没有可布置的空格。';
                }
                createButton(controls, '取消布置', () => setMapMode(false, null));
                for (const cell of placement) {
                    createButton(choices, `布置于 ${cellLabel(cell)}`, () => send('dfwPlaceCard', { cardId: placingCardId, cell }));
                }
            }
        }

        function setMapMode(transfer, cardId) {
            transferring = transfer;
            placingCardId = cardId;
            placement = new Set(cardId == null ? [] : state.cardCells);
            tooltip.hidden = true;
            renderAction();
            renderMap();
            if (transfer || cardId != null) map.focus({ preventScroll: true });
        }

        function openCardDialog(mode, opener) {
            if (state.phase !== 'playing' || state.mySeat < 0) return;
            cardMode = mode;
            dialogOpener = opener;
            presentedOfferId = undefined;
            renderCardDialog();
            cardDialog.showModal();
        }

        $('[data-open-draw]').onclick = event => openCardDialog('draw', event.currentTarget);
        $('[data-open-hand]').onclick = event => openCardDialog('hand', event.currentTarget);
        $('[data-close-cards]').onclick = () => cardDialog.close();
        $('[data-draw-cards]').onclick = () => send('dfwDrawCard');
        $('[data-transfer]').onclick = () => setMapMode(!transferring, null);
        cardDialog.addEventListener('close', () => {
            cardMode = null;
            if (placingCardId != null) map.focus({ preventScroll: true });
            else dialogOpener?.focus({ preventScroll: true });
        });

        function renderCardDialog() {
            if (!cardMode) return;
            if (state.phase !== 'playing' || state.mySeat < 0) {
                if (cardDialog.open) cardDialog.close();
                return;
            }
            const drawing = cardMode === 'draw';
            $('#dfw-card-dialog-title').textContent = drawing ? '抽卡' : '手牌';
            $('.dfw-mileage').textContent = `里程 ${num.format(state.mileage)}`;
            $('.dfw-draw-body').hidden = !drawing;
            const hand = $('.dfw-hand-dialog-body');
            hand.hidden = drawing;
            if (!drawing) {
                hand.replaceChildren();
                if (!state.hand?.length) {
                    const empty = document.createElement('p');
                    empty.className = 'dfw-card-hint';
                    empty.textContent = '暂无手牌。';
                    hand.append(empty);
                }
                for (const { id, event } of state.hand || []) {
                    const card = renderEventCard(event, hand);
                    const button = createButton(card, '布置', () => {
                        cardDialog.close();
                        setMapMode(false, id);
                    });
                    button.setAttribute('aria-label', `布置${event.name}`);
                }
                return;
            }

            const offer = state.cardOffer;
            const draw = $('[data-draw-cards]');
            draw.textContent = `抽卡 · ${state.cardCost} 里程`;
            draw.disabled = state.mileage < state.cardCost || !!offer;
            $('.dfw-card-hint').textContent = offer ? '从三张卡里选一张加入手牌。'
                : state.mileage < state.cardCost ? `再积 ${state.cardCost - state.mileage} 里程即可抽卡。` : '';
            const offerId = offer?.id ?? 0;
            if (presentedOfferId === offerId) return;
            if (offerId === 0 && presentedOfferId > 0 && cardDialog.open) {
                cardDialog.close();
                return;
            }
            presentedOfferId = offerId;
            for (const [index, flip] of flipCards.entries()) {
                const front = flip.querySelector('.dfw-flip-front');
                const event = offer?.cards[index];
                front.replaceChildren();
                front.toggleAttribute('inert', !event);
                if (event) {
                    const card = renderEventCard(event, front);
                    const choose = createButton(card, '选择', () => send('dfwChooseCard', { offerId, index }));
                    choose.setAttribute('aria-label', `选择${event.name}`);
                }
                flip.classList.toggle('is-revealed', !!event);
            }
        }

        function renderEventCard(event, parent) {
            const card = document.createElement('div');
            card.className = 'dfw-event-card';
            card.dataset.rarity = event.rarity || 'common';
            card.innerHTML = `<div class="dfw-card-art">${icon(event.id)}</div><div class="dfw-card-description"><div class="dfw-card-heading"><strong></strong><span></span></div><p></p></div>`;
            card.querySelector('.dfw-card-art').classList.toggle('neutral', !!neutralNames[event.id]);
            card.querySelector('strong').textContent = event.name;
            card.querySelector('.dfw-card-heading span').textContent = rarityNames[card.dataset.rarity];
            card.querySelector('p').textContent = event.description;
            parent.append(card);
            return card.lastElementChild;
        }

        function cellLabel(cell) {
            return state.mapType === 'square'
                ? `${String.fromCharCode(65 + cell % state.boardSize)}${Math.floor(cell / state.boardSize) + 1}`
                : `格 ${cell + 1}`;
        }

        function renderFeed() {
            const feed = $('.dfw-feed');
            feed.replaceChildren();
            const events = (state.events || []).slice(-8).reverse();
            if (!events.length) {
                const item = document.createElement('li');
                item.className = 'dfw-muted';
                item.textContent = '尚无已触发的事件。';
                feed.append(item);
            }
            for (const entry of events) {
                const item = document.createElement('li');
                item.innerHTML = `${icon(entry.event.id)}<div><strong></strong><small></small></div>`;
                const player = entry.seat == null ? null
                    : state.seats[entry.seat] || `${teamNames[Math.floor(entry.seat/3)]}${state.roles[entry.seat%3].name}`;
                item.querySelector('strong').textContent = player == null ? entry.event.name : `${player} · ${entry.event.name}`;
                item.querySelector('small').textContent = `第 ${entry.round} 轮 · ${entry.detail || entry.event.description}`;
                feed.append(item);
            }
        }

        function animatePhase() {
            const phase = state.roundPhase;
            const seat = state.mySeat;
            const steps = state.dicePoints?.[seat];
            const sides = state.roles?.[seat % 3]?.die || (seat % 3 === 0 ? 8 : 6);
            const face = state.diceFaces?.[seat] ?? Math.min(steps, sides);
            const diceResult = steps != null && { face, steps, sides };
            if (phase === 'choosing' && diceResult) dice.show(diceResult);
            else if (phase !== 'rolling' || !diceResult) dice.hide();
            const canAnimate = phase === 'neutral' || (seat >= 0 && phase === 'rolling' && diceResult);
            if (!canAnimate) { clearTimeout(animation); animationKey = null; moveStep = null; return; }
            const key = `${matchKey}/${state.round}/${phase}/${state.mySeat}`;
            if (key === animationKey) return;
            clearTimeout(animation);
            animationKey = key;
            const round = state.round;
            const complete = () => {
                moveStep = null;
                renderTokens();
                if (seat >= 0) send('dfwAnimDone', { anim: phase === 'rolling' ? 'dice' : 'neutral', round });
            };
            if (phase === 'rolling') {
                dice.play(diceResult, reducedMotion, complete);
                return;
            }
            const moves = state.neutralMoves;
            if (!moves?.length || reducedMotion) {
                moveStep = null;
                animation = setTimeout(complete, 0);
                return;
            }
            let step = 0;
            const limit = Math.max(0, ...moves.map(move => move.path.length - 1));
            const frame = () => {
                moveStep = step;
                renderTokens();
                if (step++ < limit) animation = setTimeout(frame,115);
                else animation = setTimeout(complete,120);
            };
            frame();
        }

        function animatePlayerMoves() {
            const key = `${matchKey}/${state.round}`;
            const walking = state.roundPhase === 'choosing' || state.roundPhase === 'moving';
            if (key !== walkingKey || !walking) {
                clearTimeout(walkTimer);
                walkTimer = null;
                walkStep = null;
                if (key !== walkingKey) {
                    walkingKey = key;
                    walkIndex = 0;
                    walkAckSeat = null;
                }
            }
            if (!walking || walkTimer != null) return;

            const moves = state.playerMoves || [];
            // Hidden moves still keep their place in the server sequence.
            while (walkIndex < moves.length && (reducedMotion || !moves[walkIndex].path.some(cell => cell != null))) walkIndex++;
            const move = moves[walkIndex];
            if (!move) {
                if (state.roundPhase === 'moving' && state.mySeat >= 0 && walkAckSeat !== state.mySeat) {
                    if (send('dfwAnimDone', { anim: 'move', round: state.round })) walkAckSeat = state.mySeat;
                }
                return;
            }

            function frame(step) {
                walkStep = step;
                if (step === 0 && state.roundPhase === 'moving') renderSeats();
                renderTokens();
                if (step + 1 < move.path.length) {
                    walkTimer = setTimeout(() => frame(step + 1), 115);
                } else {
                    walkTimer = setTimeout(() => {
                        walkIndex++;
                        walkStep = null;
                        walkTimer = null;
                        animatePlayerMoves();
                        if (walkStep == null && state.roundPhase === 'moving') renderSeats();
                        renderTokens();
                    }, 120);
                }
            }
            frame(0);
        }

        function applyState(next) {
            if (state && (next.round < state.round || next.phase === 'lobby' && state.phase !== 'lobby')) matchKey++;
            state = next;
            visible = new Set(state.visibleCells || []);
            cards = new Map((state.cards || []).map(card => [card.cell,card]));
            targets = new Set(state.myReachable || []);
            knownOccupied = new Set([...(state.piecePositions || []), ...(state.neutrals || []).map(actor => actor.cell)]);
            if (!state.canTransfer) transferring = false;
            if (!state.hand?.some(card => card.id === placingCardId) || state.phase !== 'playing') placingCardId = null;
            placement = new Set(placingCardId == null ? [] : state.cardCells);
            mapSelect.value = state.mapType;
            mapSelect.disabled = state.phase !== 'lobby' || !state.myId || state.myId !== state.hostId;
            buildMap(); renderSeats(); renderAction(); renderCardDialog(); renderFeed();
            animatePhase(); animatePlayerMoves(); renderMap();
        }

        function connect() {
            const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
            socket = new WebSocket(`${protocol}//${location.host}/qi/ws?${new URLSearchParams({game:gameType,room:roomId})}`);
            socket.onopen = () => {
                if (reconnecting) { animationKey = null; walkAckSeat = null; }
                reconnecting = false;
                send('join',{password:roomPassword,requestedSlot:null});
                send('dfwEnter');
            };
            socket.onmessage = event => {
                const message = JSON.parse(event.data);
                if (message.type === 'dfwState') applyState(message.state);
                else if (message.type === 'error') $('.dfw-notice').textContent = message.message;
            };
            socket.onclose = event => {
                if (leaving) return;
                if (event.code === 1008) { $('.dfw-notice').textContent = event.reason || '无法加入房间。'; return; }
                reconnecting = true;
                $('.dfw-notice').textContent = '连接已断开，正在重连。';
                reconnect = setTimeout(connect,1800);
            };
        }
        $('.dfw-action-stage').textContent = '正在连接';
        const timer = setInterval(updateClock,500);
        window.addEventListener('pagehide', () => {
            leaving = true;
            clearTimeout(reconnect); clearTimeout(animation); clearTimeout(walkTimer); clearInterval(timer);
            dice.dispose();
            socket?.close();
        }, { once:true });
        connect();
    }
})();
