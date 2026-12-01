'use strict';

const { QiTwoPlayerRoomBase, qiProtocol, qiMatchTimeControl, qiBoardSeatOverlay } = require('../common');

const recordTree = require('../public/record-tree');

// 硬币围棋复刻包 SPEC.md §§2–8。前后端的规则须保持一致。
const coinRules = (() => {
    const R = 0.5, TOL = 1e-7, ANG_TOL = 1e-7, EPS_A = 1e-9, SNAP_MAX = 0.8, TAU = 2 * Math.PI;
    const BLACK = 1, WHITE = -1;

    function touching(a, b){ return Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - 1) <= TOL; }
    // a coordinate within TOL of a board edge line is put exactly on it
    function clean(v, L){ return Math.abs(v) <= TOL ? 0 : Math.abs(L - v) <= TOL ? L : v; }

    // why (x, y) cannot take a centre before captures, or "" when it can
    function spotProblem(stones, x, y, L){
        if (!Number.isFinite(x) || !Number.isFinite(y)) return "非法坐标";
        if (x < -TOL || x > L + TOL || y < -TOL || y > L + TOL) return "超出棋盘";
        for (const s of stones) if (Math.hypot(x - s.x, y - s.y) < 1 - TOL) return "和别的子重叠";
        return "";
    }

    //==================== room ====================
    // The contact circle of stone i (radius 1 around its centre) holds the centres of coins that would touch it.
    // A stone t at distance d < 2 forbids the open arc of half-width acos(d/2) around the direction to t (points
    // closer than 1 to t); the board forbids the arcs that leave [0,L]^2. Each forbidden arc is shrunk by ANG_TOL so
    // points exactly 1 from a stone (a groove) stay free. Returns the free arcs as [start, end] in radians
    // (start in [0, 2pi), end > start; a zero-length arc is a single free point).
    // the forbidden arcs on stone i's contact circle as [start, length, who] (who: the stone's index, -1 the board)
    function cutsOf(stones, i, L){
        const s = stones[i], cut = [];
        const add = (c, hw, who) => { hw -= ANG_TOL; if (hw > 0) cut.push([((c - hw) % TAU + TAU) % TAU, 2 * hw, who]); };
        for (let k = 0; k < stones.length; k++){
            if (k === i) continue;
            const dx = stones[k].x - s.x, dy = stones[k].y - s.y, d = Math.hypot(dx, dy);
            if (d < 2) add(Math.atan2(dy, dx), Math.acos(Math.min(1, d / 2)), k);
        }
        if (s.x < 1) add(Math.PI, Math.acos(s.x), -1);
        if (L - s.x < 1) add(0, Math.acos(L - s.x), -1);
        if (s.y < 1) add(-Math.PI / 2, Math.acos(s.y), -1);
        if (L - s.y < 1) add(Math.PI / 2, Math.acos(L - s.y), -1);
        return cut;
    }

    function freeArcs(stones, i, L){
        const cut = cutsOf(stones, i, L);
        if (!cut.length) return [[0, TAU]];
        // EPS_A (far below ANG_TOL) absorbs rounding where two forbidden arcs end at the same point, which exact
        // constructions make common (two stones touching a third stone's contact circle at one point)
        const mod = v => ((v % TAU) + TAU) % TAU;
        const inside = (p, [a, len]) => { const t = mod(p - a); return t > EPS_A && t < len - EPS_A; };
        const out = [];
        for (let k = 0; k < cut.length; k++){            // a free arc starts where a forbidden arc ends, if no other covers it
            const [a, len] = cut[k], e = mod(a + len);
            if (cut.some((c, j) => j !== k && inside(e, c))) continue;
            if (out.some(([s]) => Math.min(Math.abs(s - e), TAU - Math.abs(s - e)) < EPS_A)) continue;   // same end, taken
            let gap = TAU;
            for (const [b] of cut){ let t = mod(b - e); if (t > TAU - EPS_A) t = 0; if (t < gap) gap = t; }
            out.push([e, e + gap]);
        }
        return out;
    }

    function groupRoom(stones, comp, L){              // total free arc (radians) over the group's stones
        let r = 0;
        for (const i of comp) for (const [a, b] of freeArcs(stones, i, L)) r += b - a;
        return r;
    }
    function hasRoom(stones, comp, L){
        return comp.some(i => freeArcs(stones, i, L).length > 0);
    }

    function componentOf(stones, idx){
        const color = stones[idx].color, seen = new Set([idx]), stack = [idx], comp = [];
        while (stack.length){
            const j = stack.pop(); comp.push(j);
            for (let k = 0; k < stones.length; k++)
                if (!seen.has(k) && stones[k].color === color && touching(stones[j], stones[k])){
                    seen.add(k); stack.push(k);
                }
        }
        return comp;
    }

    function groups(stones){
        const seen = new Set(), out = [];
        for (let i = 0; i < stones.length; i++){
            if (seen.has(i)) continue;
            const comp = componentOf(stones, i);
            comp.forEach(j => seen.add(j));
            out.push(comp);
        }
        return out;
    }

    function removeDead(stones, color, L){
        const dead = new Set();
        for (const comp of groups(stones))
            if (stones[comp[0]].color === color && !hasRoom(stones, comp, L))
                comp.forEach(i => dead.add(i));
        return { survivors: stones.filter((_, i) => !dead.has(i)), captured: dead.size };
    }

    function posKey(stones){
        const f = v => (Math.abs(v) < 5e-6 ? 0 : v).toFixed(5);
        return stones.map(s => `${s.color}@${f(s.x)},${f(s.y)}`).sort().join("|");
    }

    //==================== the ko graph ====================
    // Is the arc [a, a + len] covered by the arcs of cut other than index skip? Gaps up to EPS_A are closed (as in
    // freeArcs); a groove point between two arcs (a gap of 2 ANG_TOL) is not.
    function arcCovered(a, len, cut, skip){
        let pos = 0;
        for (let it = 0; it <= cut.length; it++){
            if (pos >= len - EPS_A) return true;
            let best = pos;
            for (let k = 0; k < cut.length; k++){
                if (k === skip) continue;
                const s = ((cut[k][0] - a) % TAU + TAU) % TAU, e = s + cut[k][1];
                if (s <= pos + EPS_A && e > best) best = e;
                if (s - TAU <= pos + EPS_A && e - TAU > best) best = e - TAU;   // the part that wraps round past a
            }
            if (best <= pos + EPS_A) return false;
            pos = best;
        }
        return pos >= len - EPS_A;
    }

    // Stones that touch are joined (type 1), and so are two that don't when one blocks some of the other's room
    // (type 2): the arc j forbids on i's contact circle is not wholly covered by the arcs the other stones and the
    // board forbid, so without j, stone i would have more room. Returns per stone a list of [j, type].
    function koGraph(stones, L){
        const adj = stones.map(() => new Map());
        stones.forEach((s, i) => {
            const cut = cutsOf(stones, i, L);
            cut.forEach(([a, len, j], q) => {
                if (j < 0 || adj[i].has(j)) return;
                const t = touching(s, stones[j]) ? 1 : arcCovered(a, len, cut, q) ? 0 : 2;
                if (t){ adj[i].set(j, t); adj[j].set(i, t); }
            });
        });
        return adj.map(m => [...m]);
    }

    //==================== the ko rule: canonical form of the coloured ko graph ====================
    // graphCode(labels, adj): a string that is equal for two vertex-labelled graphs exactly when they are
    // isomorphic (labels must match). Per connected component: trees hanging off the component are folded into
    // their attachment vertex's label (AHU codes), a tree component is coded from its centre, and what is left
    // (the 2-core) gets the minimum code over an individualisation-refinement search. Component codes are sorted.
    const SEARCH_CAP = 20000;
    class SearchCapped extends Error {}

    function refine(cls, adj){                         // colour refinement to an equitable partition; ranks 0..k-1
        let count = -1;
        for (;;){
            const sig = cls.map((c, v) => [c].concat(adj[v].map(u => cls[u]).sort((a, b) => a - b)));
            const order = sig.map((_, v) => v).sort((a, b) => cmpArr(sig[a], sig[b]));
            const next = new Array(cls.length);
            let r = -1;
            order.forEach((v, i) => { if (i === 0 || cmpArr(sig[order[i - 1]], sig[v]) !== 0) r++; next[v] = r; });
            if (r + 1 === count) return next;
            count = r + 1; cls = next;
        }
    }
    function cmpArr(a, b){
        for (let i = 0; i < a.length && i < b.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
        return a.length - b.length;
    }

    function coreCode(labels, adj){                    // min code over the individualisation-refinement tree
        const names = [...new Set(labels)].sort();
        let leaves = 0;
        const search = cls => {
            const size = new Map();
            for (const c of cls) size.set(c, (size.get(c) || 0) + 1);
            let target = -1;
            for (const [c, n] of size) if (n > 1 && (target < 0 || c < target)) target = c;
            if (target < 0){
                if (++leaves > SEARCH_CAP) throw new SearchCapped();
                const at = new Array(cls.length);
                cls.forEach((c, v) => { at[c] = v; });
                return at.map(v => labels[v] + "[" + adj[v].map(u => cls[u]).sort((a, b) => a - b).join(",") + "]").join("");
            }
            let best = null;
            cls.forEach((c, v) => {
                if (c !== target) return;
                const code = search(refine(cls.map((d, u) => (d === target && u !== v ? d + 0.5 : d)), adj));
                if (best === null || code < best) best = code;
            });
            return best;
        };
        return search(refine(labels.map(l => names.indexOf(l)), adj));
    }

    function componentCode(verts, labels, adjAll){
        const n = verts.length, local = new Map(verts.map((v, i) => [v, i]));
        const adj = verts.map(v => adjAll[v].map(u => local.get(u)));
        const lab = verts.map(v => labels[v]);
        const deg = adj.map(a => a.length), gone = new Array(n).fill(false), hang = verts.map(() => []);
        const tree = adj.reduce((s, a) => s + a.length, 0) / 2 === n - 1;
        const code = v => "(" + lab[v] + hang[v].sort().join("") + ")";
        let left = n, layer = [];
        for (let v = 0; v < n; v++) if (deg[v] === 1) layer.push(v);
        // peel leaves; a tree layer by layer down to its centre, otherwise all the way to the 2-core
        while (layer.length && (!tree || left > 2)){
            const next = [];
            for (const v of layer){ gone[v] = true; left--; }
            for (const v of layer){
                const p = adj[v].find(u => !gone[u]);
                if (p === undefined) continue;
                hang[p].push(code(v));
                if (--deg[p] === 1) next.push(p);
            }
            layer = next;
        }
        const rest = [];
        for (let v = 0; v < n; v++) if (!gone[v]) rest.push(v);
        if (tree){
            if (rest.length === 1) return "T" + code(rest[0]);
            const [a, b] = rest.map(code).sort();        // two adjacent centres
            return "E" + a + b;
        }
        const idx = new Map(rest.map((v, i) => [v, i]));
        return "C" + coreCode(rest.map(code), rest.map(v => adj[v].filter(u => !gone[u]).map(u => idx.get(u))));
    }

    function graphCode(labels, adj){
        const seen = new Array(labels.length).fill(false), codes = [];
        for (let s = 0; s < labels.length; s++){
            if (seen[s]) continue;
            const comp = [s]; seen[s] = true;
            for (let i = 0; i < comp.length; i++)
                for (const u of adj[comp[i]]) if (!seen[u]){ seen[u] = true; comp.push(u); }
            codes.push(componentCode(comp, labels, adj));
        }
        return codes.sort().join("|");
    }


    // the ko key of a position: equal exactly when the coloured ko graphs (edge types included) are isomorphic.
    // A type-2 edge becomes a vertex labelled "k" between its two stones, so the plain vertex-labelled canonical
    // form tells the edge types apart.
    function graphKey(stones, L){
        const labels = stones.map(s => (s.color === BLACK ? "b" : "w")), adj = stones.map(() => []);
        koGraph(stones, L).forEach((nbs, i) => {
            for (const [j, t] of nbs){
                if (j < i) continue;
                if (t === 1){ adj[i].push(j); adj[j].push(i); continue; }
                const v = labels.length;
                labels.push("k"); adj.push([i, j]); adj[i].push(v); adj[j].push(v);
            }
        });
        try { return graphCode(labels, adj); }
        catch (e){
            if (!(e instanceof SearchCapped)) throw e;
            if (typeof console !== "undefined") console.warn("graph too symmetric for the isomorphism search; ko falls back to exact coordinates here");
            return "?" + posKey(stones);
        }
    }

    // try a move without changing anything: {ok, reason?, stones?, captured?, key?, x?, y?}. ko: the stone {x, y}
    // just played, when its move captured exactly one stone (else null): taking it back at once, and nothing
    // else, is refused (basic ko).
    function tryMove(stones, x, y, color, L, history, ko = null){
        x = clean(x, L); y = clean(y, L);
        const why = spotProblem(stones, x, y, L);
        if (why) return { ok:false, reason:why, spot:true };
        const newStone = { color, x, y };
        const { survivors, captured } = removeDead(stones.concat([newStone]), -color, L);
        // every own group must keep room: a stone can block an own group it does not touch
        for (const comp of groups(survivors))
            if (survivors[comp[0]].color === color && !hasRoom(survivors, comp, L))
                return { ok:false, reason: comp.includes(survivors.indexOf(newStone)) ? "自杀（这块没有空位了）" : "自杀（堵死了自己另一块棋的空位）" };
        if (ko && captured === 1 && !survivors.some(s => s.x === ko.x && s.y === ko.y))
            return { ok:false, reason:"劫：对方刚提了一子，不能马上把那颗子提回" };
        const key = history && graphKey(survivors, L);
        if (history?.has(key)) return { ok:false, reason:"劫：局面与以前的同构（挡气图）" };
        return { ok:true, stones:survivors, captured, key, x, y };
    }

    //==================== snapping a pointer to a spot ====================
    function circleCircle(a, b, out){
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d < 1e-12 || d > 2 + 1e-9) return;
        const t = d / 2, h = Math.sqrt(Math.max(0, 1 - t * t));
        const mx = a.x + dx * t / d, my = a.y + dy * t / d;
        out.push({ x: mx - dy * h / d, y: my + dx * h / d }, { x: mx + dy * h / d, y: my - dx * h / d });
    }
    function circleLine(c, l, out){
        const off = l.v - (l.ax === "x" ? c.x : c.y), h2 = 1 - off * off;
        if (h2 < -1e-9) return;
        const h = Math.sqrt(Math.max(0, h2));
        if (l.ax === "x") out.push({ x: l.v, y: c.y + h }, { x: l.v, y: c.y - h });
        else out.push({ x: c.x + h, y: l.v }, { x: c.x - h, y: l.v });
    }

    // The spot nearest to the pointer (px, py) where a centre may go: the pointer itself, its projection onto a
    // contact circle (distance 1 from a stone) or an edge line, or a crossing of two of those (e.g. the groove
    // between two stones). So pointing inside a stone pushes out to touching it, and pointing where two stones'
    // circles overlap lands touching both. Captures, suicide and ko are not looked at. null when no spot lies
    // within SNAP_MAX.
    function snapSpot(stones, px, py, L){
        const circles = [], lines = [], cand = [{ x:px, y:py }];
        for (const s of stones) if (Math.abs(Math.hypot(px - s.x, py - s.y) - 1) <= SNAP_MAX) circles.push(s);
        for (const v of [0, L]){
            if (Math.abs(px - v) <= SNAP_MAX) lines.push({ ax:"x", v });
            if (Math.abs(py - v) <= SNAP_MAX) lines.push({ ax:"y", v });
        }
        for (const c of circles){
            const dx = px - c.x, dy = py - c.y, d = Math.hypot(dx, dy);
            if (d > 1e-12) cand.push({ x: c.x + dx / d, y: c.y + dy / d });
        }
        for (const l of lines) cand.push(l.ax === "x" ? { x:l.v, y:py } : { x:px, y:l.v });
        for (let i = 0; i < circles.length; i++){
            for (let j = i + 1; j < circles.length; j++) circleCircle(circles[i], circles[j], cand);
            for (const l of lines) circleLine(circles[i], l, cand);
        }
        for (const a of lines) for (const b of lines)
            if (a.ax === "x" && b.ax === "y") cand.push({ x:a.v, y:b.v });
        let best = null, bd = Infinity;
        for (const q of cand){
            const x = clean(q.x, L), y = clean(q.y, L), d = Math.hypot(x - px, y - py);
            if (d <= SNAP_MAX + 1e-9 && d < bd && !spotProblem(stones, x, y, L)){ best = { x, y }; bd = d; }
        }
        return best;
    }

    //==================== 计分 (扩展区 + 50/50 平分) ====================
    // 返回 {black, white, mixed, owner: Uint8Array(N*N)}  owner: 1黑 2白 3混合 0无子
    function computeTerritory(stones, L, N){
        const owner = new Uint8Array(N * N);
        const span = L + 2 * R;                 // = S
        const lo = -R, step = span / N;
        let cntB = 0, cntW = 0, cntMix = 0;
        if (stones.length === 0) return { black:0, white:0, mixed:0, owner };

        const sx = stones.map(s => s.x), sy = stones.map(s => s.y), sc = stones.map(s => s.color);
        for (let iy = 0; iy < N; iy++){
            const py = lo + (iy + 0.5) * step;
            for (let ix = 0; ix < N; ix++){
                const px = lo + (ix + 0.5) * step;
                let best = Infinity, hasB = false, hasW = false;
                let maxDistanceSquared = Infinity;
                for (let k = 0; k < sx.length; k++){
                    const dx = px - sx[k], dy = py - sy[k];
                    // Only skip stones strictly beyond the tie tolerance. Preserve the reference order and hypot.
                    if (dx * dx + dy * dy > maxDistanceSquared) continue;
                    let d = Math.hypot(dx, dy) - R;
                    if (d < 0) d = 0;
                    if (d < best - 1e-6){
                        best = d;
                        // Leave a floating-point margin for the squared-distance prefilter.
                        maxDistanceSquared = ((best + R + 1e-6) * (1 + 1e-12)) ** 2;
                        hasB = sc[k] === BLACK; hasW = sc[k] === WHITE;
                    }
                    else if (d <= best + 1e-6){ if (sc[k] === BLACK) hasB = true; else hasW = true; }
                }
                const cell = iy * N + ix;
                if (hasB && hasW){ owner[cell] = 3; cntMix++; }
                else if (hasB){ owner[cell] = 1; cntB++; }
                else if (hasW){ owner[cell] = 2; cntW++; }
            }
        }
        const cellA = step * step;
        const half = 0.5 * cntMix * cellA;
        return {
            black: cntB * cellA + half,
            white: cntW * cellA + half,
            mixed: cntMix * cellA,
            owner
        };
    }

    // Adaptive-resolution scoring for the AUTHORITATIVE winner (not the visual
    // overlay). A fixed low-N raster makes the win/loss resolution-dependent and
    // can flip tight games; here we raise N until `diff` converges, and flag
    // `uncertain` when the residual quantization error could exceed the margin.
    function scoreGame(stones, L, komi){
        komi = komi || 0;
        if (stones.length === 0)
            return { black:0, white:0, mixed:0, diff:-komi, komi, winner: komi>0?WHITE:(komi<0?BLACK:0), N:0, converged:true, uncertain:false };
        const seq = [256, 512];   // capped so end-of-game scoring never blocks the loop long; `uncertain` conveys residual
        let prevDiff = null, best = null;
        for (const N of seq){
            const t = computeTerritory(stones, L, N);
            const diff = t.black - t.white - komi;
            best = { black:t.black, white:t.white, mixed:t.mixed, diff, komi, N, converged:false };
            if (prevDiff !== null && Math.abs(diff - prevDiff) < 0.02){ best.converged = true; break; }
            prevDiff = diff;
        }
        best.winner = best.diff > 1e-9 ? BLACK : best.diff < -1e-9 ? WHITE : 0;
        // residual error ~ Voronoi-boundary-length × pixel-size; flag uncertain if the
        // margin is within ~2× that (razor-thin games we can't confidently call).
        const pixel = (L + 2 * R) / best.N;
        const residual = (L + 1) * pixel;
        best.uncertain = !best.converged || Math.abs(best.diff) < Math.max(0.05, 2 * residual);
        return best;
    }

    // keep the part of polygon P (a list of [x, y]) where (p - m) . n <= 0
    function clip(P, mx, my, nx, ny){
        const out = [];
        for (let i = 0; i < P.length; i++){
            const a = P[i], b = P[(i + 1) % P.length];
            const fa = (a[0] - mx) * nx + (a[1] - my) * ny, fb = (b[0] - mx) * nx + (b[1] - my) * ny;
            if (fa <= 0) out.push(a);
            if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)){
                const t = fa / (fa - fb);
                out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
            }
        }
        return out;
    }
    function area(P){
        let s = 0;
        for (let i = 0; i < P.length; i++){ const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; }
        return Math.abs(s) / 2;
    }

    // the Voronoi cell of stone i inside the scoring square
    function cell(stones, i, L){
        const lo = -R, hi = L + R, s = stones[i];
        let P = [[lo, lo], [hi, lo], [hi, hi], [lo, hi]];
        // nearer stones first: they cut the cell down quickly, so farther ones mostly test a few vertices
        const order = stones.map((t, k) => k).filter(k => k !== i)
            .sort((a, b) => Math.hypot(stones[a].x - s.x, stones[a].y - s.y) - Math.hypot(stones[b].x - s.x, stones[b].y - s.y));
        for (const k of order){
            const t = stones[k], nx = t.x - s.x, ny = t.y - s.y;
            const d = Math.hypot(nx, ny);
            // a stone farther than twice the cell's reach from s cannot cut it
            let reach = 0;
            for (const v of P) reach = Math.max(reach, Math.hypot(v[0] - s.x, v[1] - s.y));
            if (d > 2 * reach) break;
            P = clip(P, (s.x + t.x) / 2, (s.y + t.y) / 2, nx, ny);
            if (P.length < 3) return [];
        }
        return P;
    }

    function exactAreas(stones, L){
        let black = 0, white = 0;
        for (let i = 0; i < stones.length; i++){
            const a = area(cell(stones, i, L));
            if (stones[i].color === BLACK) black += a; else white += a;
        }
        return { black, white };
    }

    // L = board size minus one (8 / 12 / 18 for 9 / 13 / 19 路)
    function newGame(L, komi = 0, stones = []){
        const key = graphKey(stones, L);
        return { L, komi, stones, toPlay: BLACK, lastWasPass: false, gameOver: false,
                          lastMove: null, lastCap: 0, ply: 0, history: new Set([key]) };
    }

    // the stone the side to move may not take back at once: the last move's, when it captured exactly one stone
    function koStone(g){ return g.lastMove && g.lastCap === 1 ? g.lastMove : null; }

    // a placement by the side to move; returns the engine's verdict and, when legal, updates g
    function play(g, x, y){
        if (g.gameOver) return { ok: false, reason: "对局已结束" };
        const res = tryMove(g.stones, x, y, g.toPlay, g.L, g.history, koStone(g));
        if (!res.ok) return res;
        g.stones = res.stones;
        g.lastMove = { x: res.x, y: res.y };          // the cleaned coordinates the stone was put at
        g.lastCap = res.captured;
        g.lastWasPass = false;
        g.toPlay = -g.toPlay;
        g.history.add(res.key);
        g.ply++;
        return res;
    }

    // a pass: always legal while the game goes on; the second pass in a row ends it. A pass lifts the basic ko.
    function pass(g){
        if (g.gameOver) return { ok: false, reason: "对局已结束" };
        g.lastMove = null;
        g.lastCap = 0;
        if (g.lastWasPass) g.gameOver = true;
        g.lastWasPass = true;
        g.toPlay = -g.toPlay;
        g.ply++;
        return { ok: true, pass: true, gameOver: g.gameOver };
    }

    return { R, BLACK, WHITE, clean, spotProblem, freeArcs, groups, hasRoom, koGraph, graphKey, tryMove, snapSpot,
                      newGame, koStone, play, pass, computeTerritory, scoreGame, cell, exactAreas };
})();

const DEFAULT_BOARD_SIZE = 19;
const MAX_PLACEMENT_PLY = 1000;
const LEGACY_SCALE = 1_000_000_000;
const slotOf = color => color === coinRules.BLACK ? 'player1' : 'player2';
const roomStones = stones => stones.map(({ x, y, color }) => ({ ix: x, iy: y, color: color === coinRules.BLACK ? 1 : 2 }));

function validBoardSize(size) {
    return Number.isInteger(size) && size >= 5 && size <= 41;
}

function openingPosition(stones, length) {
    if (!Array.isArray(stones) || stones.length > (length + 1) ** 2 / (Math.PI * coinRules.R ** 2)) return null;
    const points = [];
    for (const stone of stones) {
        if (stone?.color !== 1 && stone?.color !== 2) return null;
        if (!Number.isFinite(stone.ix) || !Number.isFinite(stone.iy)) return null;
        const x = coinRules.clean(stone.ix, length), y = coinRules.clean(stone.iy, length);
        if (coinRules.spotProblem(points, x, y, length)) return null;
        points.push({ x, y, color: stone.color === 1 ? coinRules.BLACK : coinRules.WHITE });
    }
    return points;
}

function parseCoinMove(entry) {
    if (typeof entry === 'string') {
        const match = /^([BW])(?:p|(\d+),(\d+))$/.exec(entry);
        if (!match) return null;
        const player = match[1] === 'B' ? 'player1' : 'player2';
        return match[2] === undefined ? { type: 'pass', player }
            : { type: 'move', player, ix: Number(match[2]), iy: Number(match[3]) };
    }
    if (!entry || (entry.player !== 'player1' && entry.player !== 'player2')) return null;
    const { type, player, ix, iy } = entry;
    if (type === 'pass') return { type, player };
    return type === 'move' && Number.isFinite(ix) && Number.isFinite(iy) ? { type, player, ix, iy } : null;
}

function normalizeCoinRecord(data) {
    if (!data || !Array.isArray(data.moves)) return data;
    const length = data.L ?? data.boardLength ?? ((data.boardSize ?? DEFAULT_BOARD_SIZE) - 1);
    const game = data.gameId || data.gameType;
    const rawMoves = data.moves.some(move => move === null || Array.isArray(move));
    if (data.L != null && (!game || game === 'coin-weiqi' && rawMoves)) {
        if (!data.moves.every(move => move === null || Array.isArray(move) && move.length === 2 && move.every(Number.isFinite)))
            throw new Error('硬币围棋棋谱的着法须为 [x, y] 或 null。');
        return {
            ...data, gameId: 'coin-weiqi', boardLength: length,
            moves: data.moves.map((move, i) => {
                const player = i % 2 ? 'player2' : 'player1';
                return move === null ? { type: 'pass', player }
                    : { type: 'move', player, ix: move[0], iy: move[1] };
            })
        };
    }
    if (game !== 'coin-weiqi' || (data.coordScale == null && data.version !== 2)) return data;
    if (data.coordScale != null && data.coordScale !== LEGACY_SCALE) throw new Error('棋谱的坐标比例无效。');
    const convert = ({ ix, iy }) => {
        if (![ix, iy].every(value => Number.isInteger(value) && value >= 0 && value <= LEGACY_SCALE))
            throw new Error('旧版棋谱的坐标无效。');
        return { ix: ix * length / LEGACY_SCALE, iy: length - iy * length / LEGACY_SCALE };
    };
    const parseOpening = entry => {
        if (entry && typeof entry === 'object' && 'color' in entry) return { ...convert(entry), color: entry.color };
        const move = parseCoinMove(entry);
        if (move?.type !== 'move') throw new Error('旧版棋谱的初始局面无效。');
        return { ...convert(move), color: move.player === 'player1' ? 1 : 2 };
    };
    const tree = recordTree.parse(data.moves);
    for (const node of tree.nodes.slice(1)) {
        const move = parseCoinMove(node.move);
        if (!move) throw new Error('旧版棋谱的着法无效。');
        node.move = move.type === 'pass' ? move : { ...move, ...convert(move) };
    }
    return { ...data, version: 3, coordScale: undefined, initialPosition: (data.initialPosition ?? []).map(parseOpening),
        moves: recordTree.serialize(tree) };
}

function applyTurn(game, move) {
    if (move.player !== slotOf(game.toPlay)) return { ok: false, reason: '还没轮到该方。' };
    if (move.type === 'pass') return coinRules.pass(game);
    if (game.ply >= MAX_PLACEMENT_PLY)
        return { ok: false, reason: '已达 1000 手，本局只能虚着或认输。' };
    if (!Number.isFinite(move.ix) || !Number.isFinite(move.iy)) return { ok: false, reason: '非法坐标' };
    return coinRules.play(game, move.ix, move.iy);
}

class CoinWeiqiRoom extends QiTwoPlayerRoomBase {
    constructor(room) {
        super(room);
        this.useCustomEditBoard = true;
        this.boardSize = DEFAULT_BOARD_SIZE;
        this.resetToEmpty();
    }

    get boardLength() { return this.boardSize - 1; }

    initPosition(stones) {
        this.board = coinRules.newGame(this.boardLength, this.komi, stones);
    }

    _stopClockTicker() {
        if (this._clockInterval) {
            clearInterval(this._clockInterval);
            this._clockInterval = null;
        }
    }

    _broadcastClock() {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
        this.broadcast({ type: 'clockUpdate', clock: qiMatchTimeControl.snapshotForClient(this.tcClock) });
    }

    _startClockTicker() {
        this._stopClockTicker();
        if (!this.tcClock || !this.tcClock.timed) return;
        this._clockInterval = setInterval(() => {
            if (!this.tcClock || !this.tcClock.timed || this.gameOver) return this._stopClockTicker();
            const { lostSlot, winnerSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
            if (lostSlot) {
                this._stopClockTicker();
                this.gameOver = true;
                this.winner = winnerSlot;
                this.setTimeLossResultText(lostSlot);
                this.broadcast({ type: 'broadcast', action: 'timeLoss', player: lostSlot, winner: winnerSlot, ...this.getState() });
                return;
            }
            this._broadcastClock();
        }, 1000);
    }

    _firstPickerSlot() {
        const tb = this.slotJoinedAt.player1;
        const tw = this.slotJoinedAt.player2;
        if (tb == null || tw == null) return 'player1';
        return tb <= tw ? 'player1' : 'player2';
    }
    afterColorAssigned(ws, slot) {
        this.slotJoinedAt[slot] = Date.now();
        this._maybeBeginTimeNegotiation();
    }
    _timeAllowsPlay(slot) {
        if (this.gameOver || !this.matchStarted) return false;
        if (this.tcNego || this.tcSettings === null) return false;
        if (!this.tcClock || !this.tcClock.timed) return true;
        return slot === (this.currentPlayer === 1 ? 'player1' : 'player2');
    }

    _drainClockBeforeMove(slot) {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return true;
        const expect = this.currentPlayer === 1 ? 'player1' : 'player2';
        if (slot !== expect) return true;
        const { lostSlot, winnerSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
        if (!lostSlot) return true;
        this._stopClockTicker();
        this.gameOver = true;
        this.winner = winnerSlot;
        this.setTimeLossResultText(lostSlot);
        this.broadcast({ type: 'broadcast', action: 'timeLoss', player: lostSlot, winner: winnerSlot, ...this.getState() });
        return false;
    }

    _syncClockAfterTurnChange() {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
        qiMatchTimeControl.setActiveSlot(this.tcClock, this.currentPlayer === 1 ? 'player1' : 'player2', Date.now());
        this._broadcastClock();
    }

    onResignResolved(resignSlot) {
        this.recordResultText = resignSlot === 'player1' ? '白中盘胜' : '黑中盘胜';
    }

    onDrawResolved() {
        this.recordResultText = '和棋';
    }

    setScoreResultText(score) {
        if (!score.winner) this.recordResultText = '和棋';
        else this.recordResultText = (score.winner === coinRules.BLACK ? '黑胜' : '白胜') + Math.abs(score.diff).toFixed(1) + '点';
    }

    setTimeLossResultText(lostSlot) {
        if (lostSlot === 'player1') this.recordResultText = '黑方超时，白胜';
        else if (lostSlot === 'player2') this.recordResultText = '白方超时，黑胜';
    }

    getState() {
        return {
            boardSize: this.boardSize,
            boardLength: this.boardLength,
            komi: this.komi,
            hostSlot: this.hostWs ? this.room.getSlotByWs(this.hostWs) : null,
            stones: roomStones(this.board.stones),
            openingStones: roomStones(this.openingStones),
            numberOfHands: this.moveCoords.length + 1,
            currentPlayer: this.currentPlayer,
            lastMoveMarkers: this.lastMoveMarkers,
            gameOver: this.gameOver,
            winner: this.winner,
            recordResultText: this.recordResultText,
            moveCoords: this.moveCoords,
            slots: {
                player1: !!this.room.getPlayerBySlot('player1'),
                player2: !!this.room.getPlayerBySlot('player2')
            },
            matchTime: {
                negotiation: this.tcNego,
                settings: this.tcSettings,
                clock: this.tcClock?.timed
                    ? qiMatchTimeControl.snapshotForClient(this.tcClock)
                    : (this.tcSettings?.timed === false ? { timed: false, ruleLine: '本局不限时' } : null)
            },
            matchStarted: this.matchStarted
        };
    }

    startScoreCounting() {
        if (this.gameOver || !this.matchStarted) return;
        if (!this._drainClockBeforeMove(slotOf(this.board.toPlay))) return;
        // Both players agreed to end. Record the remaining passes so the game replays identically.
        while (!this.board.gameOver) {
            const move = { type: 'pass', player: slotOf(this.board.toPlay) };
            const result = applyTurn(this.board, move);
            this.recordTurn(move, result);
        }
        this.finishByScore();
        this.broadcast({ type: 'broadcast', action: 'endAgreed', ...this.getState() });
    }

    finishByScore() {
        if (this.tcClock?.timed) qiMatchTimeControl.setPaused(this.tcClock, true);
        this._stopClockTicker();
        const score = coinRules.scoreGame(this.board.stones, this.boardLength, this.komi);
        this.gameOver = true;
        this.winner = score.winner ? slotOf(score.winner) : 'draw';
        this.setScoreResultText(score);
    }

    performUndo(steps) {
        if (steps <= 0 || steps > this.moveCoords.length) return;
        const remaining = this.moveCoords.slice(0, -steps);
        this.initPosition(this.openingStones);
        this.historyBoards = [];
        this.moveHistory = [];
        this.moveCoords = [];
        this.lastMoveMarkers = [];
        this.currentPlayer = 1;
        for (const move of remaining) this.recordTurn(move, applyTurn(this.board, move));
        this.broadcast({ type: 'broadcast', action: 'undoAccept', ...this.getState() });
        this._syncClockAfterTurnChange();
    }

    resetGame() {
        this.resetToEmpty();
        qiProtocol.releaseAllSeats(this);
        this.broadcast({ type: 'newGameStarted', ...this.getState() });
    }

    resetToEmpty() {
        this._stopClockTicker();
        this.komi = 0;
        this.openingStones = [];
        this.initPosition(this.openingStones);
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.moveHistory = [];
        this.moveCoords = [];
        this.lastMoveMarkers = [];
        this.gameOver = false;
        this.winner = null;
        this.recordResultText = null;
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this.matchStarted = false;
        this.pendingNewGame = null;
        this.pendingUndo = null;
        this.pendingDraw = null;
        this.pendingEnd = null;
    }

    exportRecord() {
        return {
            format: 'muzei',
            version: 3,
            gameType: 'coin-weiqi',
            gameId: 'coin-weiqi',
            boardSize: this.boardSize,
            boardLength: this.boardLength,
            komi: this.komi,
            players: { player1: '', player2: '' },
            initialPosition: roomStones(this.openingStones),
            moves: this.moveCoords,

            result: this.gameOver ? this.recordResultText || this.winner : null
        };
    }

    static parseRecordedMove(entry) {
        return parseCoinMove(entry);
    }

    importRecord(data, requester) {
        const fail = message => requester.send(JSON.stringify({ type: 'error', message }));
        try { data = normalizeCoinRecord(data); } catch (error) { return fail(error.message); }
        if ((data?.gameId || data?.gameType) !== 'coin-weiqi')
            return fail('棋谱格式不匹配，需要硬币围棋 JSON 棋谱。');
        const size = data.boardSize ?? ((data.L ?? data.boardLength ?? (DEFAULT_BOARD_SIZE - 1)) + 1);
        if (!validBoardSize(size) || [data.L, data.boardLength].some(length => length != null && length !== size - 1))
            return fail('棋谱的棋盘尺寸无效。');
        if (!Array.isArray(data.moves)) return fail('无效的棋谱数据。');
        const opening = openingPosition(data.initialPosition ?? [], size - 1);
        if (!opening) return fail('初始局面无效，棋子不能重叠或出界。');
        const komi = Number.isFinite(data.komi) ? data.komi : 0;
        const board = coinRules.newGame(size - 1, komi, opening);
        const moves = [];
        for (const [index, entry] of data.moves.entries()) {
            const move = parseCoinMove(entry);
            if (!move) return fail('棋谱回放失败：第' + (index + 1) + '手的格式无效。');
            const result = applyTurn(board, move);
            if (!result.ok) return fail('棋谱回放失败：第' + (index + 1) + '手，' + result.reason);
            moves.push({ move, result });
        }

        this.resetToEmpty();
        this.boardSize = size;
        this.komi = komi;
        this.openingStones = opening;
        this.board = board;
        this._qiOpeningEdited = !!opening.length;
        for (const { move, result } of moves) this.recordTurn(move, result);
        if (data.timeControl?.enabled === true) {
            const { mainMinutes, byoyomiSeconds, maxTimeouts } = data.timeControl;
            this.tcSettings = { timed: true, mainMinutes, byoyomiSeconds, maxTimeouts };
            this.matchStarted = true;
        }
        if (board.gameOver) this.finishByScore();
        else if (data.result || data.resultText) {
            this.gameOver = true;
            this.winner = ['player1', 'player2', 'draw'].includes(data.result) ? data.result : null;
            this.recordResultText = data.resultText || null;
        }
        this.broadcast({ type: 'importSuccess', ...this.getState(),
            replayData: { openingStones: roomStones(this.openingStones), moves: this.moveCoords } });
    }

    getMoveCount() {
        return this.moveCoords.length;
    }

    // 通用悔棋协议用 historyBoards 的长度确认可以回退多少手。
    recordTurn(move, result) {
        this.moveCoords.push(move);
        this.moveHistory.push(move.player);
        this.historyBoards.push(null);
        this.currentPlayer = move.player === 'player1' ? 2 : 1;
        this.lastMoveMarkers = move.type === 'move'
            ? [{ ix: result.x, iy: result.y, color: move.player === 'player1' ? 1 : 2 }] : [];
    }

    handleTurn(ws, msg, slot) {
        if (!slot || this.gameOver) return;
        const fail = message => ws.send(JSON.stringify({ type: 'error', message }));
        if (slot !== slotOf(this.board.toPlay)) return fail('还没轮到你。');
        if (!this._timeAllowsPlay(slot)) return fail('请先确认对局设置。');
        if (!this._drainClockBeforeMove(slot)) return;
        const move = { type: msg.type, player: slot };
        if (move.type === 'move') {
            move.ix = msg.ix;
            move.iy = msg.iy;
        }
        const result = applyTurn(this.board, move);
        if (!result.ok) return fail(result.reason);
        this.recordTurn(move, result);
        if (this.board.gameOver) this.finishByScore();
        this.broadcast({ type: 'broadcast', action: move.type, ...this.getState() });
        this._syncClockAfterTurnChange();
    }

    handleMessage(ws, msg) {
        const slot = this.room.getSlotByWs(ws);
        switch (msg.type) {
            case 'selectColor':
                qiProtocol.selectColor(this, ws, msg, { afterColorAssigned: (logic, client, s) => logic.afterColorAssigned(client, s) });
                break;
            case 'timeControlSubmit':
                this._handleTimeControlSubmit(ws, msg);
                break;
            case 'timeControlAccept':
                this._handleTimeControlAccept(ws);
                break;
            case 'setCoinKomi':
                if (!slot || ws !== this.hostWs || this.matchStarted || this.gameOver || this.moveCoords.length
                    || this.tcNego?.phase === 'respond') break;
                if (!Number.isFinite(msg.komi) || !Number.isSafeInteger(msg.komi * 2)) {
                    ws.send(JSON.stringify({ type: 'error', message: '贴目须为 0.5 的整数倍。' }));
                    break;
                }
                this.komi = msg.komi;
                this.broadcast({ type: 'gameState', ...this.getState() });
                break;
            case 'move':
            case 'pass':
                this.handleTurn(ws, msg, slot);
                break;
            case 'requestUndo':
                qiProtocol.weiqiRequestUndo(this, ws, slot);
                break;
            case 'undoResponse':
                if (slot && this.pendingUndo?.requester !== ws) qiProtocol.weiqiUndoResponse(this, ws, msg);
                break;
            case 'resign':
                qiProtocol.resign(this, ws, slot, { onResignResolved: (logic, s) => logic.onResignResolved(s) });
                break;
            case 'requestNewGame':
                qiProtocol.requestNewGame(this, ws, slot);
                break;
            case 'newGameResponse':
                qiProtocol.newGameResponse(this, ws, msg, { newGameDeniedMsg: '对方拒绝开始新局。' });
                break;
            case 'requestDraw':
                qiProtocol.requestDraw(this, ws, slot);
                break;
            case 'drawResponse':
                if (slot && this.pendingDraw !== ws) qiProtocol.drawResponse(this, ws, msg);
                break;
            case 'requestEnd':
                if (this.matchStarted && !this.gameOver && slot) {
                    const peer = this.room.getPlayerBySlot(slot === 'player1' ? 'player2' : 'player1');
                    if (peer) qiProtocol.requestEnd(this, ws, slot);
                    else ws.send(JSON.stringify({ type: 'error', message: '对手未落座，无法申请终局。' }));
                }
                break;
            case 'endResponse':
                if (this.pendingEnd?.opponent === ws) qiProtocol.endResponse(this, ws, msg);
                break;
            case 'importRecord': {
                try { msg = { ...msg, data: normalizeCoinRecord(msg.data) }; }
                catch (error) { ws.send(JSON.stringify({ type: 'error', message: error.message })); break; }
                qiProtocol.importRecord(this, ws, msg);
                break;
            }
            case 'exportRecord':
                qiProtocol.exportRecord(this, ws);
                break;
            case 'resetRoom':
                qiProtocol.resetRoomToEmpty(this, ws);
                break;
            case 'editBoard':
                this.applyEditBoard(ws, msg);
                break;
            case 'setBoardSize': {
                if (!qiProtocol.canChangeRoomSettings(this)) break;
                const size = Number(msg.size);
                if (!validBoardSize(size)) {
                    ws.send(JSON.stringify({ type: 'error', message: '棋盘尺寸须在 5～41 之间。' }));
                    break;
                }
                if (size === this.boardSize) break;
                qiProtocol.prepareRoomSettingsChange(this);
                this.boardSize = size;
                this.initPosition(this.openingStones);
                this.broadcast({ type: 'boardSizeChanged', ...this.getState() });
                break;
            }
        }
    }

    applyEditBoard(ws, msg) {
        if (qiProtocol.isBoardEditLocked(this)) {
            ws.send(JSON.stringify({ type: 'error', message: '对局已开始，不能编辑棋盘。' }));
            return;
        }
        const opening = openingPosition(msg.stones, this.boardLength);
        if (!opening) {
            ws.send(JSON.stringify({ type: 'error', message: '棋子不能重叠或出界。' }));
            return;
        }
        this.openingStones = opening;
        this.initPosition(this.openingStones);
        this._qiOpeningEdited = !!this.openingStones.length;
        this.broadcast({ type: 'editBoardAccepted', ...this.getState() });
    }

    onPlayerLeave(ws) {
        const slot = this.room.getSlotByWs(ws);
        if (!slot) return;
        this.room.broadcast({ type: 'playerLeft', slot });
        this.pendingUndo = null;
        this.pendingNewGame = null;
        this.pendingDraw = null;
        this.pendingEnd = null;
        if (this.tcNego) {
            this.tcNego = null;
            this.room.broadcast({ type: 'timeControlReset', reason: 'playerLeft' });
        }
        this.slotJoinedAt[slot] = null;
    }
}

module.exports = {
    initRoom(room) {
        room.gameLogic = new CoinWeiqiRoom(room);
        qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
    }
};

