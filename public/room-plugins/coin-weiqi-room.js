(function () {
    'use strict';

    // 房间坐标以左下角为原点；画布的 y 轴向下。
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

    const TAU = 2 * Math.PI;
    const PIECE_RADIUS = 0.5;
    const coinPoints = stones => stones.map(({ ix, iy, color }) => ({ x: ix, y: iy, color: color === 1 ? 1 : -1 }));
    const roomPoints = stones => stones.map(({ x, y, color }) => ({ ix: x, iy: y, color: color === 1 ? 1 : 2 }));

    function mountCoinRoom(roomContext) {
        const { gameType, roomId } = roomContext;
        const roomPassword = roomContext.roomPassword || null;
        const standardWeiqiMatchTime = true;

        const BOARD_SIZE_PX = 600;
        let KOMI = 0;
        let boardLength = 18;
        let scale = BOARD_SIZE_PX / (boardLength + 1);
        let piecePx = scale;

        function pxToGame(px, py) { return [px / scale - PIECE_RADIUS, boardLength + PIECE_RADIUS - py / scale]; }
        function gameToPx(x, y) { return [(x + PIECE_RADIUS) * scale, (boardLength - y + PIECE_RADIUS) * scale]; }

        function deepCopyStones(source) { return source.map(stone => ({ ...stone })); }
        function stonesEqual(a, b) { return a.ix === b.ix && a.iy === b.iy && a.color === b.color; }

        let stones = [];
        let openingStones = [];
        let currentPlayer = 1;
        let mySlot = null;
        let hostSlot = null;
        let slots = { player1: false, player2: false };
        let numberOfHands = 1;
        let gameOver = false;
        let winner = null;
        let recordResultText = null;     // 终局结果原文（棋谱记录；导入棋谱以记录为准）
        let moveCoords = [];
        let lastMoveMarkers = [];
        let showEstimateActive = false;
        let territoryCanvas;
        let scorePreview;
        let territoryKey = null;
        let vacancyView = null;
        let hoverGx = -1, hoverGy = -1;
        let isHoverValid = false;
        let showMoveNumbers = false;
        let showLiberty = false;
        let showGrid = true;
        let userBoardMarks = Object.create(null);
        let userStoneMarks = Object.create(null);   // 子层：棋子上的标记
        if (typeof QiWeiqiSquarePageRuntime !== 'undefined' && QiWeiqiSquarePageRuntime.bindActiveUserBoardMarks) QiWeiqiSquarePageRuntime.bindActiveUserBoardMarks(userBoardMarks, userStoneMarks);
        let replayMode = false;
        let replayStonesSeq = [];
        let replayMarkersSeq = [];
        let replayMoves = [];
        let replayStep = 0;
        let replayTotalSteps = 0;
        let tryPlayMode = false;
        let tryPlaySeq = [];
        let tryPlayMarkersSeq = [];
        let tryPlayStep = 0;
        let tryPlayTotalSteps = 0;
        let tryPlayPlayer = 1;
        let tryPlayBasePlayer = 1;
        let tryPlayHistoryBase = [];
        let tryPlayBaseKo = null;
        const tryPlayGraphs = new WeakMap();
        let _tryPlayBackup = null;
        let liveReplayStonesSeq = [];
        let liveReplayCache = null;
        let liveReplayMarkers = [];
        let liveViewStep = 0;
        let liveFollowLatest = true;
        let waitingScoreConfirm = false;
        let iRejected = false;
        let reconnectTimer = null;
        let matchTime = null;
        let matchStarted = false;
        let matchStartedOnce = false;
        let gameStarted = false;
        let editModeEnabled = false;
        let editTool = 'empty';
        let ws;

        // 本棋种专属选项原在 room.html，已移入棋种代码按需创建（显示序号 label 之后插入）
        (function ensureExtrasLabels() {
            const anchor = document.querySelector('.show-numbers-label');
            if (!anchor || !anchor.parentNode) return;
            const parent = anchor.parentNode;
            const mk = (labelId, html) => {
                if (document.getElementById(labelId)) return;
                const el = document.createElement('label');
                el.className = 'chk-inline';
                el.id = labelId;
                el.innerHTML = html;
                parent.insertBefore(el, anchor.nextSibling);
            };
            mk('showLibertyLabel', '<input type="checkbox" id="showLibertyCheck"> 显示空位');
            mk('showGridLabel', '<input type="checkbox" id="showGridCheck" checked> 参考刻度');
        })();

        const canvas = document.getElementById('goBoard');
        const ctx = canvas.getContext('2d');
        const turnDisplay = document.getElementById('turnDisplay');
        const colorStatus = document.getElementById('colorStatus');
        const scoreTitle = document.getElementById('scoreTitle');
        const scoreBoard = document.getElementById('scoreBoard');
        const leadInfo = document.getElementById('leadInfo');
        const boardSizeSelect = document.getElementById('boardSizeSelect');
        const komiInfo = document.getElementById('komiInfo');
        function canSetKomi() {
            return !!mySlot && mySlot === hostSlot && !matchStarted && !gameStarted && !gameOver
                && matchTime?.negotiation?.phase !== 'respond';
        }
        let komiDialog;
        function editKomi() {
            if (!canSetKomi() || ws?.readyState !== WebSocket.OPEN) return;
            if (!komiDialog) {
                komiDialog = document.createElement('dialog');
                komiDialog.className = 'qi-room-msg-dialog';
                komiDialog.setAttribute('aria-labelledby', 'coinKomiTitle');
                komiDialog.innerHTML = '<form><h3 class="qi-room-msg-title" id="coinKomiTitle">设定贴目</h3>' +
                    '<label class="qi-room-msg-text">黑贴白（目） <input type="number" step="0.5" required autofocus></label>' +
                    '<div class="qi-room-msg-footer"><button type="submit" class="qi-room-msg-btn">确认</button>' +
                    '<button type="button" class="qi-room-msg-btn">取消</button></div></form>';
                komiDialog.querySelector('button[type=button]').onclick = () => komiDialog.close();
                komiDialog.querySelector('form').onsubmit = event => {
                    event.preventDefault();
                    const komi = komiDialog.querySelector('input').valueAsNumber;
                    if (!Number.isSafeInteger(komi * 2)) return;
                    if (canSetKomi() && ws?.readyState === WebSocket.OPEN) {
                        ws.send(JSON.stringify({ type: 'setCoinKomi', komi }));
                    }
                    komiDialog.close();
                };
                document.body.appendChild(komiDialog);
            }
            komiDialog.querySelector('input').value = String(KOMI);
            komiDialog.showModal();
        }
        if (komiInfo) {
            komiInfo.addEventListener('click', editKomi);
            komiInfo.addEventListener('keydown', event => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                editKomi();
            });
        }
        const showNumbersCheck = document.getElementById('showNumbersCheck');
        const showLibertyCheck = document.getElementById('showLibertyCheck');
        const showGridCheck = document.getElementById('showGridCheck');
        const boardMarkSelect = document.getElementById('boardMarkSelect');
        const editModeCheckbox = document.getElementById('editModeCheckbox');
        const editToolSelect = document.getElementById('editToolSelect');
        const clearBoardBtn = document.getElementById('clearBoardBtn');

        const BOARD_MARK_CHAR_LIST = (() => {
            const a = ['?', '!'];
            for (let i = 0; i < 26; i++) a.push(String.fromCharCode(65 + i));
            a.push('△', '▽', '♡', '○', '◇', '□', '☆', '×', '🚩');
            return a;
        })();
        QiSquareWeiqiCanvas.initBoardMarkSelectDom(boardMarkSelect, BOARD_MARK_CHAR_LIST);
        QiSquareWeiqiCanvas.initBoardMarkFoldDom(
            document.getElementById('boardMarkPanel'),
            document.getElementById('boardMarkFoldBtn'),
            document.getElementById('boardMarkExpandBtn')
        );

        function formatScore(n) {
            return String(Number(n.toFixed(2)));
        }

        function updateGeometry() {
            scale = BOARD_SIZE_PX / (boardLength + 1);
            piecePx = scale;
        }

        function displayedStones() {
            return replayMode && !tryPlayMode ? replayStonesSeq[replayStep] || [] : stones;
        }

        function snapCoin(gx, gy, view = displayedStones()) {
            const point = coinRules.snapSpot(coinPoints(view), gx, gy, boardLength);
            return point ? [point.x, point.y] : null;
        }

        function getScorePreview() {
            const view = displayedStones();
            if (!scorePreview || scorePreview.view !== view || scorePreview.length !== boardLength || scorePreview.komi !== KOMI) {
                const points = coinPoints(view);
                scorePreview = { view, points, length: boardLength, komi: KOMI, ...coinRules.scoreGame(points, boardLength, KOMI) };
            }
            return scorePreview;
        }

        function renderTerritoryCanvas(score) {
            const off = document.createElement('canvas');
            off.width = BOARD_SIZE_PX;
            off.height = BOARD_SIZE_PX;
            const painter = off.getContext('2d');
            for (const [i, { color }] of score.points.entries()) {
                const polygon = coinRules.cell(score.points, i, boardLength);
                if (!polygon.length) continue;
                painter.beginPath();
                painter.moveTo(...gameToPx(...polygon[0]));
                for (const point of polygon.slice(1)) painter.lineTo(...gameToPx(...point));
                painter.closePath();
                painter.fillStyle = color === 1 ? 'rgba(25,18,10,.38)' : 'rgba(255,248,220,.59)';
                painter.fill();
            }
            return off;
        }

        function drawVacancies(view) {
            if (!vacancyView || vacancyView.view !== view || vacancyView.length !== boardLength) {
                const points = coinPoints(view);
                vacancyView = { view, length: boardLength,
                    stones: points.map((point, i) => ({ point, arcs: coinRules.freeArcs(points, i, boardLength) })) };
            }
            ctx.save();
            ctx.strokeStyle = '#34734f';
            ctx.lineWidth = 2.5;
            ctx.lineCap = 'round';
            for (const { point, arcs } of vacancyView.stones) {
                const [x, y] = gameToPx(point.x, point.y);
                const radius = scale * 0.61;
                for (const [start, end] of arcs) {
                    ctx.beginPath();
                    ctx.arc(x, y, radius, -Math.max(end, start + 0.015), -start);
                    ctx.stroke();
                }
            }
            ctx.restore();
        }

        function drawBoard() {
            const viewStones = displayedStones();
            ctx.clearRect(0, 0, BOARD_SIZE_PX, BOARD_SIZE_PX);
            if (showGrid) {
                ctx.fillStyle = '#b08e60';
                for (let i = 0; i <= boardLength; i++) {
                    for (let j = 0; j <= boardLength; j++) {
                        const [px, py] = gameToPx(i, j);
                        ctx.beginPath();
                        ctx.arc(px, py, 1, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
            }
            if (showEstimateActive) {
                const score = getScorePreview();
                if (territoryKey !== score) {
                    territoryCanvas = renderTerritoryCanvas(score);
                    territoryKey = score;
                }
                ctx.drawImage(territoryCanvas, 0, 0);
            }
            const radius = scale * PIECE_RADIUS;
            const markers = replayMode && !tryPlayMode ? replayMarkersSeq[replayStep] : lastMoveMarkers;
            // 共用标记绘制以左下角为原点，行列可使用连续坐标。
            const boardMarkers = (markers || []).map(({ ix, iy, color }) => ({
                row: iy, col: ix, color
            }));
            const draw = QiSquareWeiqiCanvas.draw;
            const markerUnderStone = showMoveNumbers || showEstimateActive;
            if (markerUnderStone) {
                draw.lastMoveMarkersLower(ctx, boardMarkers, radius, scale, radius, boardLength + 1);
            }
            for (const stone of viewStones) {
                const [x, y] = gameToPx(stone.ix, stone.iy);
                const shade = ctx.createRadialGradient(x - radius * .26, y - radius * .32, radius * .15, x, y, radius);
                const colors = stone.color === 1 ? ['#575757', '#242424', '#101010'] : ['#fff', '#f0efeb', '#bfbcb4'];
                shade.addColorStop(0, colors[0]);
                shade.addColorStop(.6, colors[1]);
                shade.addColorStop(1, colors[2]);
                ctx.save();
                ctx.shadowBlur = 2;
                ctx.shadowColor = 'rgba(0,0,0,.42)';
                ctx.shadowOffsetY = 1;
                ctx.beginPath();
                ctx.arc(x, y, radius, 0, TAU);
                ctx.fillStyle = shade;
                ctx.fill();
                ctx.restore();
            }
            if (!markerUnderStone) {
                draw.lastMoveMarkersUpper(ctx, boardMarkers, radius, scale, radius * 0.8, boardLength + 1);
            }
            if (showLiberty) drawVacancies(viewStones);
            if (showMoveNumbers) {
                const numMap = new Map();
                let n = 0;
                const end = replayMode && !tryPlayMode ? replayStep : liveViewStep;
                const moves = replayMode && !tryPlayMode ? replayMoves : moveCoords;
                for (const m of moves.slice(0, end)) {
                    if (m.type !== 'move') continue;
                    n++;
                    numMap.set([coinRules.clean(m.ix, boardLength), coinRules.clean(m.iy, boardLength)].join(), n);
                }
                ctx.font = `bold ${Math.max(9, Math.floor(radius * 0.7))}px sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                for (const s of viewStones) {
                    const num = numMap.get(`${s.ix},${s.iy}`);
                    if (!num) continue;
                    const [px, py] = gameToPx(s.ix, s.iy);
                    ctx.fillStyle = s.color === 1 ? '#fff' : '#111';
                    ctx.fillText(String(num), px, py);
                }
            }
            if ((tryPlayMode || (!replayMode && !editModeEnabled && isMyTurn())) && isHoverValid && hoverGx >= 0) {
                const [px, py] = gameToPx(hoverGx, hoverGy);
                ctx.globalAlpha = 0.45;
                ctx.fillStyle = (tryPlayMode ? tryPlayPlayer : currentPlayer) === 1 ? '#1a1a1a' : '#f4f1ea';
                ctx.beginPath();
                ctx.arc(px, py, radius, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 1;
            }
            if (editModeEnabled && isHoverValid && hoverGx >= 0 && (editTool === 'black' || editTool === 'white')) {
                const [px, py] = gameToPx(hoverGx, hoverGy);
                ctx.globalAlpha = 0.45;
                ctx.fillStyle = editTool === 'black' ? '#1a1a1a' : '#f4f1ea';
                ctx.beginPath();
                ctx.arc(px, py, radius, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 1;
            }
            for (const key of Object.keys(userBoardMarks)) {
                if (showEstimateActive) continue;
                const [ixs, iys] = key.split(',').map(Number);
                if (stoneAtPoint(ixs, iys)) continue;   // 被棋子盖住：保留不画
                const [px, py] = gameToPx(ixs, iys);
                const ch = userBoardMarks[key];
                ctx.font = `bold ${Math.max(10, radius)}px sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = '#3a281c';
                ctx.fillText(ch, px, py);
            }
            const stoneMarks = visibleStoneMarks();
            for (const key of Object.keys(stoneMarks || {})) {
                const [ixs, iys] = key.split(',').map(Number);
                const st = stoneAtPoint(ixs, iys);
                if (!st) { delete stoneMarks[key]; continue; }   // 子没了（被提/悔棋）：标记随之消失
                if (showEstimateActive || replayMode || tryPlayMode) continue;
                const [px, py] = gameToPx(ixs, iys);
                QiSquareWeiqiCanvas.draw.boardMarkGlyph(ctx, px, py, radius * 2.2, stoneMarks[key], st.color === 2 ? 'dark' : 'light');
            }
        }

        function isMyTurn() {
            if (!matchStarted || !mySlot || gameOver || liveViewStep < liveReplayStonesSeq.length - 1) return false;
            return (mySlot === 'player1' && currentPlayer === 1) || (mySlot === 'player2' && currentPlayer === 2);
        }

        function updateEstimate() {
            if (!showEstimateActive) {
                // 终局结果优先留在比分区（导入棋谱以记录为准）；没结束才清空
                scoreTitle.innerText = gameOver
                    ? QiWeiqiSquarePageRuntime.gameResultTitleText({ recordResultText, winner })
                    : '　';
                scoreBoard.innerText = '　';
                leadInfo.innerText = '　';
                return;
            }
            const { black, white, diff, winner: predictedWinner } = getScorePreview();
            scoreTitle.innerText = '🏆 形势';
            scoreBoard.innerText = `黑: ${formatScore(black)}　|　白: ${formatScore(white)}${KOMI ? ` (${KOMI > 0 ? "+" : ""}${KOMI})` : ""}`;
            leadInfo.innerText = predictedWinner ? (predictedWinner === 1 ? '黑+' : '白+') + Math.abs(diff).toFixed(1) : '和棋';
        }

        function updateTurn() {
            if (matchStarted) matchStartedOnce = true;
            if (!replayMode && !tryPlayMode && liveViewStep < liveReplayStonesSeq.length - 1) {
                const previous = moveCoords[liveViewStep - 1];
                turnDisplay.innerText = previous
                    ? `${previous.player === 'player1' ? '⚫' : '⚪'} 第${liveViewStep}手` : '初始局面';
            } else if (gameOver) {
                // 终局结果（导入棋谱以记录为准）：与其它围棋路数的比分框显示一致
                turnDisplay.innerText = '对局结束';
                scoreTitle.innerText = QiWeiqiSquarePageRuntime.gameResultTitleText({ recordResultText, winner });
            }
            else if (!matchStarted) turnDisplay.innerText = QiWeiqiSquarePageRuntime.waitingSeatTurnText(slots, mySlot);
            else if (numberOfHands <= 1) turnDisplay.innerText = '初始局面';
            else {
                const lastPlayer = currentPlayer === 1 ? 2 : 1;
                turnDisplay.innerText = `${lastPlayer === 1 ? '⚫' : '⚪'} 第${numberOfHands - 1}手`;
            }
            if (komiInfo) {
                const editable = canSetKomi();
                komiInfo.title = editable ? '点击设置贴目' : '';
                komiInfo.tabIndex = editable ? 0 : -1;
                komiInfo.style.cursor = editable ? 'pointer' : '';
            }
            window.QiRoomGameSwitcher?.syncSettingsSelect(boardSizeSelect);
            updateEditModeUI();
            updateReplayUI();
            drawBoard();
            updateEstimate();
        }

        /** 对局按钮（虚着/悔棋/认输/申请终局）与「试下」按钮的显隐：统一走公共函数（含试下中的文字/显隐） */
        function updateReplayUI() {
            QiWeiqiSquarePageRuntime.syncGameActionButtons({
                mySlot: gameOver ? null : mySlot, matchStarted, matchTime, replayMode, tryPlayMode
            });
        }

        function updateEditModeUI() {
            const canEdit = !gameOver && !gameStarted && !(typeof matchStarted !== "undefined" && matchStarted)
                && !(matchTime && matchTime.settings);
            const editControls = document.getElementById('editControls');
            if (editControls && editControls.dataset.qiEditFeature === '1') {
                editControls.hidden = !canEdit;
            }
            if (editModeCheckbox) editModeCheckbox.disabled = !canEdit;
            if (!canEdit && editModeEnabled) {
                editModeEnabled = false;
                if (editModeCheckbox) editModeCheckbox.checked = false;
                if (editToolSelect) editToolSelect.classList.add('hidden');
                if (clearBoardBtn) clearBoardBtn.classList.add('hidden');
            }
        }

        function sendEditBoard(newStones) {
            if (!ws || ws.readyState !== WebSocket.OPEN) return;
            if (gameOver || gameStarted || matchStarted || (matchTime && matchTime.settings)) return;
            ws.send(JSON.stringify({ type: 'editBoard', stones: newStones }));
        }

        function applyEditChange(newStones, submit = true) {
            stones = deepCopyStones(newStones);
            openingStones = deepCopyStones(newStones);
            liveReplayStonesSeq = [deepCopyStones(stones)];
            liveReplayMarkers = [[]];
            liveViewStep = 0;
            territoryKey = null;
            drawBoard();
            if (submit) sendEditBoard(stones);
        }

        function appendReplay(coords, positions, markers) {
            for (let i = positions.length - 1; i < coords.length; i++) {
                const move = coords[i];
                const current = positions[positions.length - 1];
                if (move.type === 'pass') {
                    positions.push(current);
                    markers.push([]);
                    continue;
                }
                const color = move.player === 'player1' ? 1 : 2;
                // Replay moves already validated by the server; only restore captures and snapped coordinates.
                const next = coinRules.tryMove(coinPoints(current), move.ix, move.iy, color === 1 ? 1 : -1, boardLength, null);
                positions.push(next.ok ? roomPoints(next.stones) : current);
                markers.push(next.ok ? [{ ix: next.x, iy: next.y, color }] : []);
            }
        }

        function syncLiveReplayFromState() {
            const base = JSON.stringify([boardLength, openingStones]);
            const keys = moveCoords.map(move => JSON.stringify(move));
            if (liveReplayCache?.base !== base || liveReplayCache.seq !== liveReplayStonesSeq
                || !liveReplayCache.keys.every((key, i) => key === keys[i])) {
                liveReplayStonesSeq = [openingStones];
                liveReplayMarkers = [[]];
            }
            appendReplay(moveCoords, liveReplayStonesSeq, liveReplayMarkers);
            liveReplayCache = { base, keys, seq: liveReplayStonesSeq };
        }

        function setLiveViewStep(step) {
            if (tryPlayMode) return setTryPlayStep(step);
            const total = Math.max(0, liveReplayStonesSeq.length - 1);
            liveViewStep = Math.max(0, Math.min(step, total));
            liveFollowLatest = liveViewStep === total;
            stones = liveReplayStonesSeq[liveViewStep] || [];
            lastMoveMarkers = liveReplayMarkers[liveViewStep] || [];
            isHoverValid = false;
            updateTimeline(liveViewStep, total);
            updateTurn();
        }

        function setReplayStep(step) {
            replayStep = Math.max(0, Math.min(step, replayTotalSteps));
            isHoverValid = false;
            updateTimeline(replayStep, replayTotalSteps);
            drawBoard();
            updateEstimate();
        }

        function updateTimeline(step, total) {
            const slider = document.getElementById('replaySlider');
            slider.max = total;
            slider.value = step;
            document.getElementById('replayStepDisplay').textContent = `${step} / ${total}`;
        }

        function exitReplayMode() {
            replayMode = false;
            replayStonesSeq = [];
            replayMarkersSeq = [];
            replayMoves = [];
            replayStep = 0;
            replayTotalSteps = 0;
            const slider = document.getElementById('replaySlider');
            if (slider) { slider.max = 0; slider.value = 0; }
            syncStateFromServer();
        }

        function syncStateFromServer() {
            setLiveViewStep(liveFollowLatest ? liveReplayStonesSeq.length - 1 : liveViewStep);
        }

        function enterTryPlay() {
            if (tryPlayMode) return;
            _tryPlayBackup = {
                stones: deepCopyStones(stones),
                lastMoveMarkers: lastMoveMarkers.map(m => ({ ...m })),
                currentPlayer
            };
            const sequence = replayMode ? replayStonesSeq : liveReplayStonesSeq;
            const moves = replayMode ? replayMoves : moveCoords;
            const step = replayMode ? replayStep : liveViewStep;
            const previous = moves[step - 1];
            tryPlayBasePlayer = previous ? (previous.player === 'player1' ? 2 : 1)
                : (moves[0]?.player === 'player2' ? 2 : (moves.length ? 1 : currentPlayer));
            tryPlayHistoryBase = sequence.slice(0, step);
            tryPlayBaseKo = previous?.type === 'move' && sequence[step - 1].length === sequence[step].length
                ? { x: coinRules.clean(previous.ix, boardLength), y: coinRules.clean(previous.iy, boardLength) } : null;
            if (replayMode) stones = sequence[step] || [];
            tryPlayMode = true;
            tryPlaySeq = [stones];
            tryPlayMarkersSeq = [[]];
            tryPlayStep = 0;
            tryPlayTotalSteps = 0;
            tryPlayPlayer = tryPlayBasePlayer;
            stones = deepCopyStones(tryPlaySeq[0]);
            lastMoveMarkers = [];
            const tryPlayBtn = document.getElementById('tryPlayBtn');
            if (tryPlayBtn) tryPlayBtn.innerText = '试下结束';
            isHoverValid = false;
            updateTryPlayDisplay();
            drawBoard();
        }

        function tryPlayMove(gx, gy) {
            if (!tryPlayMode) return false;
            const history = new Set();
            for (const position of new Set(tryPlayHistoryBase.concat(tryPlaySeq.slice(0, tryPlayStep + 1)))) {
                let graph = tryPlayGraphs.get(position);
                if (!graph) {
                    graph = coinRules.graphKey(coinPoints(position), boardLength);
                    tryPlayGraphs.set(position, graph);
                }
                history.add(graph);
            }
            const mvPlayer = tryPlayPlayer;
            let ko = tryPlayBaseKo;
            if (tryPlayStep > 0) {
                const marker = tryPlayMarkersSeq[tryPlayStep][0];
                ko = marker && tryPlaySeq[tryPlayStep - 1].length === stones.length
                    ? { x: marker.ix, y: marker.iy } : null;
            }
            const result = coinRules.tryMove(coinPoints(stones), gx, gy, mvPlayer === 1 ? 1 : -1, boardLength, history, ko);
            if (!result.ok) return false;
            const newStones = roomPoints(result.stones);
            const marker = { ix: result.x, iy: result.y, color: mvPlayer };

            if (tryPlayStep < tryPlayTotalSteps) {
                tryPlaySeq.length = tryPlayStep + 1;
                tryPlayMarkersSeq.length = tryPlayStep + 1;
            }
            tryPlaySeq.push(newStones);
            tryPlayMarkersSeq.push([marker]);
            tryPlayTotalSteps = tryPlaySeq.length - 1;
            tryPlayStep = tryPlayTotalSteps;
            tryPlayPlayer = 3 - mvPlayer;
            stones = deepCopyStones(newStones);
            lastMoveMarkers = [marker];
            updateTryPlayDisplay();
            drawBoard();
            if (showEstimateActive) updateEstimate();
            return true;
        }

        /** 试下：虚着一手（棋盘不变、本步无落子标记），供公共的「虚着」按钮调用 */
        function tryPlayPass() {
            if (!tryPlayMode) return false;
            if (tryPlayStep < tryPlayTotalSteps) {
                tryPlaySeq.length = tryPlayStep + 1;
                tryPlayMarkersSeq.length = tryPlayStep + 1;
            }
            tryPlaySeq.push(stones);
            tryPlayMarkersSeq.push([]);
            tryPlayTotalSteps = tryPlaySeq.length - 1;
            tryPlayStep = tryPlayTotalSteps;
            tryPlayPlayer = 3 - tryPlayPlayer;

            // 本步无落子：与 setTryPlayStep 落到该步时的效果一致
            lastMoveMarkers = [];

            updateTryPlayDisplay();
            drawBoard();
            return true;
        }

        function setTryPlayStep(step) {
            if (!tryPlayMode) return;
            if (step < 0) step = 0;
            if (step > tryPlayTotalSteps) step = tryPlayTotalSteps;
            tryPlayStep = step;
            stones = deepCopyStones(tryPlaySeq[step] || []);
            lastMoveMarkers = (tryPlayMarkersSeq[step] || []).map(m => ({ ...m }));
            tryPlayPlayer = (tryPlayBasePlayer === 1 || tryPlayBasePlayer === 2)
                ? (step % 2 === 0 ? tryPlayBasePlayer : 3 - tryPlayBasePlayer)
                : (step % 2 === 0 ? 1 : 2);
            const slider = document.getElementById('replaySlider');
            if (slider) slider.value = step;
            updateTryPlayDisplay();
            drawBoard();
            if (showEstimateActive) updateEstimate();
        }

        function exitTryPlay() {
            if (!tryPlayMode) return;
            tryPlayMode = false;
            if (_tryPlayBackup) {
                stones = _tryPlayBackup.stones;
                lastMoveMarkers = _tryPlayBackup.lastMoveMarkers;
                currentPlayer = _tryPlayBackup.currentPlayer;
                _tryPlayBackup = null;
            }
            tryPlaySeq = [];
            tryPlayHistoryBase = [];
            tryPlayBaseKo = null;
            tryPlayMarkersSeq = [];
            tryPlayStep = 0;
            tryPlayTotalSteps = 0;
            const tryPlayBtn = document.getElementById('tryPlayBtn');
            if (tryPlayBtn) tryPlayBtn.innerText = '试下';
            if (replayMode) setReplayStep(replayStep);
            else syncStateFromServer();
        }

        function updateTryPlayDisplay() {
            const stepDisplay = document.getElementById('replayStepDisplay');
            if (tryPlayMode && stepDisplay) {
                stepDisplay.innerText = `试下 ${tryPlayStep} / ${tryPlayTotalSteps}`;
            }
            const slider = document.getElementById('replaySlider');
            if (slider && tryPlayMode) {
                slider.max = tryPlayTotalSteps;
                slider.value = tryPlayStep;
            }
        }

        function syncState(state) {
            if (state.boardLength != null) {
                boardLength = state.boardLength;
                boardSizeSelect.value = String(boardLength + 1);
                updateGeometry();
            }
            if (Number.isFinite(state.komi)) {
                KOMI = state.komi;
                const label = document.getElementById('komiInfo');
                if (label) label.textContent = KOMI === 0 ? '不贴目'
                    : (KOMI > 0 ? '黑贴白' : '白贴黑') + formatScore(Math.abs(KOMI)) + '点';
            }
            slots = state.slots || slots;
            if (state.hostSlot !== undefined) hostSlot = state.hostSlot;
            if (tryPlayMode) return;
            const wasLatest = liveViewStep >= liveReplayStonesSeq.length - 1;
            openingStones = state.openingStones || [];
            currentPlayer = state.currentPlayer || 1;
            numberOfHands = state.numberOfHands || 1;
            gameOver = !!state.gameOver;
            winner = state.winner || null;
            recordResultText = state.recordResultText || null;
            moveCoords = state.moveCoords || [];
            lastMoveMarkers = state.lastMoveMarkers || [];
            gameStarted = numberOfHands > 1;
            const importing = state.type === 'importSuccess' && state.replayData?.moves?.length;
            syncLiveReplayFromState();
            liveFollowLatest = wasLatest || !moveCoords.length;
            liveViewStep = Math.min(liveViewStep, moveCoords.length);
            isHoverValid = false;
            if (!replayMode && !importing) syncStateFromServer();
            updateEditModeUI();
        }

        function enterReplayMode(data) {
            replayMoves = data.moves || [];
            const base = JSON.stringify([boardLength, data.openingStones || openingStones]);
            if (liveReplayCache?.base === base && replayMoves.length === liveReplayCache.keys.length
                && replayMoves.every((move, i) => JSON.stringify(move) === liveReplayCache.keys[i])) {
                replayStonesSeq = liveReplayStonesSeq;
                replayMarkersSeq = liveReplayMarkers;
            } else {
                replayStonesSeq = [data.openingStones || openingStones];
                replayMarkersSeq = [[]];
                appendReplay(replayMoves, replayStonesSeq, replayMarkersSeq);
            }
            replayTotalSteps = replayMoves.length;
            replayMode = true;
            setReplayStep(replayTotalSteps);
            updateReplayUI();
        }

        function clearEstimate() {
            showEstimateActive = false;
            territoryCanvas = null;
            territoryKey = null;
            scoreTitle.innerText = '　';
            scoreBoard.innerText = '　';
            leadInfo.innerText = '　';
            drawBoard();
        }
        function showEstimate() {
            showEstimateActive = true;
            territoryKey = null;
            drawBoard();
            updateEstimate();
        }
        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
            roomId, gameType,
            pageState: {
                get matchTime() { return matchTime; }, set matchTime(v) { matchTime = v; },
                get matchStarted() { return matchStarted; }, set matchStarted(v) { matchStarted = !!v; },
                get matchStartedOnce() { return matchStartedOnce; }, set matchStartedOnce(v) { matchStartedOnce = !!v; },
                get numberOfHands() { return numberOfHands; }, set numberOfHands(v) { numberOfHands = v; },
                get currentPlayer() { return currentPlayer; }, set currentPlayer(v) { currentPlayer = v; },
                get isMyTurn() { return isMyTurn(); },
                get mySlot() { return mySlot; }, set mySlot(v) { mySlot = v; },
                get hostSlot() { return hostSlot; }, set hostSlot(v) { hostSlot = v; },
                get gameOver() { return gameOver; }, set gameOver(v) { gameOver = !!v; },
                get winner() { return winner; }, set winner(v) { winner = v; },
                get lastMoveMarkers() { return lastMoveMarkers; }, set lastMoveMarkers(v) { lastMoveMarkers = v || []; },
                get showEstimateActive() { return showEstimateActive; }, set showEstimateActive(v) { showEstimateActive = !!v; },
                get waitingScoreConfirm() { return waitingScoreConfirm; }, set waitingScoreConfirm(v) { waitingScoreConfirm = !!v; },
                get iRejected() { return iRejected; }, set iRejected(v) { iRejected = !!v; },
                get slots() { return slots; }, set slots(v) { slots = v || { player1: false, player2: false }; },
                get ws() { return ws; }, set ws(v) { ws = v; },
                get replayMode() { return replayMode; }, set replayMode(v) { replayMode = !!v; },
                get replayStep() { return replayStep; },
                get liveViewStep() { return tryPlayMode ? tryPlayStep : liveViewStep; },
                get tryPlayMode() { return tryPlayMode; }, set tryPlayMode(v) { tryPlayMode = !!v; },
                get tryPlayStep() { return tryPlayStep; }, set tryPlayStep(v) { tryPlayStep = v; },
                get tryPlayTotalSteps() { return tryPlayTotalSteps; }, set tryPlayTotalSteps(v) { tryPlayTotalSteps = v; }
            },
            drawBoard, exitTryPlay, enterTryPlay, tryPlayPass, setTryPlayStep, updateTryPlayDisplay,
            setReplayStep, setLiveViewStep,
            getWs: () => ws,
            getBoardSize: () => boardLength + 1,
            recordPointToCanvas: (ix, iy) => {
                const [x, y] = gameToPx(ix, iy);
                return { x, y, cell: piecePx, size: BOARD_SIZE_PX };
            },
            recordPointFromClient: (clientX, clientY) => {
                const p = canvasCoordsFromClient(clientX, clientY);
                const point = snapCoin(...pxToGame(p.x, p.y));
                return point ? { ix: point[0], iy: point[1] } : null;
            },
            getTotalPoints: () => (boardLength + 1) ** 2,
            setBoardSize: (size) => { boardLength = size - 1; boardSizeSelect.value = String(size); updateGeometry(); },
            getKomi: () => KOMI, setKomi: (value) => { KOMI = value; },
            getBoard: displayedStones, setBoard: (value) => { stones = value; },
            getSlots: () => slots, setSlots: (s) => { slots = s; },
            getMySlot: () => mySlot, setMySlot: (s) => { mySlot = s; },
            getGameOver: () => gameOver, setGameOver: (v) => { gameOver = !!v; },
            getWinner: () => winner, setWinner: (w) => { winner = w; },
            getReplayMode: () => replayMode,
            getShowEstimateActive: () => showEstimateActive, setShowEstimateActive: (v) => { showEstimateActive = !!v; },
            getWaitingScoreConfirm: () => waitingScoreConfirm, setWaitingScoreConfirm: (v) => { waitingScoreConfirm = !!v; },
            getIRejected: () => iRejected, setIRejected: (v) => { iRejected = !!v; },
            colorStatus, scoreTitle, turnDisplay, syncState, updateBoardGeometry: updateGeometry, initBoardArray: () => [],
            exitReplayMode, clearEstimate, hideScoreConfirm: () => {}, showEstimate,
            downloadRecord: data => QiSquareWeiqiCanvas.downloadWeiqiJsonRecord(data, '硬币围棋'),
            clearMobileMovePreview: () => { isHoverValid = false; },
            enterReplayMode, updateTurn, updateReplayUI, showScoreConfirm: () => {},
            onBoardSizeChanged(msg) {
                if (tryPlayMode) exitTryPlay();
                if (replayMode) exitReplayMode();
                matchTime = msg.matchTime;
                matchStarted = !!msg.matchStarted;
                syncState(msg);
            },
            isMouseDevice: window.matchMedia('(hover: hover) and (pointer: fine)').matches,
            standardWeiqiMatchTime,
            boardSeatOverlay: true,
            onNewGameStarted() {
                editModeEnabled = false;
                gameStarted = false;
                if (editModeCheckbox) {
                    editModeCheckbox.checked = false;
                    editModeCheckbox.disabled = false;
                }
                if (editToolSelect) editToolSelect.classList.add('hidden');
                if (clearBoardBtn) clearBoardBtn.classList.add('hidden');
                updateEditModeUI();
            },
            updateEditModeUI
        });
        function connectWebSocket() {
            if (reconnectTimer) clearTimeout(reconnectTimer);
            const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
            ws = new WebSocket(`${protocol}//${location.host}/qi/ws?game=${gameType}&room=${roomId}`);
            ws.onopen = () => ws.send(JSON.stringify({ type: 'join', password: roomPassword, requestedSlot: null }));
            ws.onmessage = event => _weiqiBindings.handleMessage(JSON.parse(event.data));
            ws.onclose = (ev) => {
                if (ev.code === 1008 && String(ev.reason || '').includes('房间')) {
                    qiAlert('房间不存在');
                    window.location.href = '/qi';
                    return;
                }
                colorStatus.innerText = '连接断开，重连中...';
                reconnectTimer = setTimeout(connectWebSocket, 2000);
            };
        }

        function canvasCoordsFromClient(cx, cy) {
            const rect = canvas.getBoundingClientRect();
            const s = BOARD_SIZE_PX / rect.width;
            return { x: (cx - rect.left) * s, y: (cy - rect.top) * s };
        }

        function findNearestStone(gx, gy, maxDist, source = stones) {
            let best = null, bestD = maxDist;
            for (const s of source) {
                const d = Math.hypot(gx - s.ix, gy - s.iy);
                if (d < bestD) { bestD = d; best = s; }
            }
            return best;
        }

        function commitMoveFromCanvas(px, py) {
            if (!tryPlayMode && (replayMode || !isMyTurn() || !ws || ws.readyState !== WebSocket.OPEN)) return;
            const point = snapCoin(...pxToGame(px, py));
            if (!point) return;
            const [gx, gy] = point;
            if (tryPlayMode) tryPlayMove(gx, gy);
            else ws.send(JSON.stringify({ type: 'move', ix: gx, iy: gy }));
        }

        function stoneAtPoint(ix, iy) {
            for (const s of stones) {
                if (s.ix === ix && s.iy === iy) return s;
            }
            return null;
        }

        function visibleStoneMarks(create = false) {
            const snapshot = tryPlayMode ? tryPlaySeq[tryPlayStep]
                : replayMode ? replayStonesSeq[replayStep]
                : liveViewStep < liveReplayStonesSeq.length - 1 ? liveReplayStonesSeq[liveViewStep] : null;
            return QiSquareWeiqiCanvas.stoneMarksForSnapshot(userStoneMarks, snapshot, create);
        }

        function applyUserBoardMarkAt(ix, iy) {
            const layer = stoneAtPoint(ix, iy) ? 'stone' : 'point';
            const key = `${ix},${iy}`;
            const v = boardMarkSelect ? boardMarkSelect.value : '?';
            const clear = !v;
            if (QiSquareWeiqiCanvas.toggleUserBoardMark(userBoardMarks, visibleStoneMarks(true), key, layer, clear ? '' : v, clear, false, canvas.getBoundingClientRect().width / (boardLength + 1)))
                QiSquareWeiqiCanvas.redrawBoardMark(drawBoard);
        }

        if (editModeCheckbox) {
            editModeCheckbox.addEventListener('change', () => {
                editModeEnabled = editModeCheckbox.checked;
                if (editToolSelect) editToolSelect.classList.toggle('hidden', !editModeEnabled);
                if (clearBoardBtn) clearBoardBtn.classList.toggle('hidden', !editModeEnabled);
            });
        }
        if (editToolSelect) editToolSelect.addEventListener('change', () => { editTool = editToolSelect.value; });
        if (clearBoardBtn) clearBoardBtn.addEventListener('click', () => applyEditChange([]));

        if (boardSizeSelect) {
            boardSizeSelect.addEventListener('change', () => {
                const size = Number(boardSizeSelect.value);
                if (!ws || ws.readyState !== WebSocket.OPEN) return;
                ws.send(JSON.stringify({ type: 'setBoardSize', size }));
            });
        }
        if (showNumbersCheck) showNumbersCheck.addEventListener('change', () => { showMoveNumbers = showNumbersCheck.checked; drawBoard(); });
        if (showLibertyCheck) showLibertyCheck.addEventListener('change', () => { showLiberty = showLibertyCheck.checked; drawBoard(); });
        if (showGridCheck) showGridCheck.addEventListener('change', () => { showGrid = showGridCheck.checked; drawBoard(); });

        canvas.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            const { x, y } = canvasCoordsFromClient(e.clientX, e.clientY);
            const [gx, gy] = pxToGame(x, y);
            if (editModeEnabled) return;
            const nearest = findNearestStone(gx, gy, PIECE_RADIUS);
            if (nearest) applyUserBoardMarkAt(nearest.ix, nearest.iy);
            else if (gx >= 0 && gy >= 0 && gx <= boardLength && gy <= boardLength) applyUserBoardMarkAt(gx, gy);
        });

        function editPlacement(gx, gy, source = stones) {
            const near = findNearestStone(gx, gy, PIECE_RADIUS, source);
            const position = near ? source.filter(stone => !stonesEqual(stone, near)) : source;
            const point = near ? [near.ix, near.iy] : snapCoin(gx, gy, position);
            return { position, point, near };
        }

        let dragStones = null;
        QiWeiqiSquarePageRuntime.bindBoardEditDrag(canvas, {
            isEditing: () => editModeEnabled && !waitingScoreConfirm,
            sampleSpacing: rect => Math.max(0.5, rect.width * scale / (5 * BOARD_SIZE_PX)),
            apply(samples, _visited, erase) {
                const before = dragStones || stones;
                let next = before;
                const clearing = erase || editTool === 'empty';
                const color = editTool === 'black' ? 1 : 2;
                for (const [clientX, clientY] of samples) {
                    const { x, y } = canvasCoordsFromClient(clientX, clientY);
                    const [gx, gy] = pxToGame(x, y);
                    if (clearing) {
                        const near = findNearestStone(gx, gy, erase ? 0.6 : PIECE_RADIUS, next);
                        if (near) next = next.filter(stone => !stonesEqual(stone, near));
                        continue;
                    }
                    const { position, point, near } = editPlacement(gx, gy, next);
                    if (point && near?.color !== color) {
                        const [cx, cy] = point;
                        next = [...position, { ix: cx, iy: cy, color }];
                    }
                }
                if (next === before) return;
                dragStones = next;
                isHoverValid = false;
                applyEditChange(next, false);
            },
            onEnd() {
                if (!dragStones) return;
                const edited = dragStones;
                dragStones = null;
                if (editModeEnabled) sendEditBoard(edited);
            }
        });

        canvas.addEventListener('mousemove', (event) => {
            const { x, y } = canvasCoordsFromClient(event.clientX, event.clientY);
            const [gx, gy] = pxToGame(x, y);
            const point = editModeEnabled ? (editTool === 'empty' ? null : editPlacement(gx, gy).point)
                : ((tryPlayMode || (!replayMode && isMyTurn())) ? snapCoin(gx, gy) : null);
            const valid = !!point;
            if (valid === isHoverValid && (!valid || (point[0] === hoverGx && point[1] === hoverGy))) return;
            isHoverValid = valid;
            if (point) [hoverGx, hoverGy] = point;
            drawBoard();
        });
        canvas.addEventListener('mouseleave', () => {
            if (!isHoverValid) return;
            isHoverValid = false;
            drawBoard();
        });

        canvas.addEventListener('click', (event) => {
            if (waitingScoreConfirm || editModeEnabled) return;
            const { x, y } = canvasCoordsFromClient(event.clientX, event.clientY);
            commitMoveFromCanvas(x, y);
        });

        document.getElementById('helpBtn').onclick = () => { document.getElementById('rulesModal').style.display = 'flex'; };
        document.getElementById('closeRulesBtn').onclick = () => { document.getElementById('rulesModal').style.display = 'none'; };
        document.getElementById('backToLobbyBtn').onclick = () => { window.location.href = '/qi'; };

        connectWebSocket();
        updateTurn();
    }

    window.RoomPlugins = window.RoomPlugins || {};
    window.RoomPlugins["coin-weiqi"] = {
        shell: {
            "title": "硬币围棋",
            "rulesHtml": "黑先，双方轮流在棋盘任意位置落子或虚着。棋子可以相切，不能重叠。<br /><br /><strong>接触和空位：</strong>只有恰好相切的棋子才算接触。同色棋子相切连成一块。能再放一颗棋子贴住棋块、且不重叠的位置叫空位。<br /><br /><strong>提子：</strong>同时提掉没有空位的所有对方棋块。提子后，己方每块棋都须有空位。<br /><br /><strong>劫：</strong>对方刚提一子时，不能立即只提回对方刚落的那颗子。新局面的带色挡气图也不能与本局任何已有局面同构。挡气图同时记录相切和有效挡气关系。<br /><br /><strong>终局与计分：</strong>连续两次虚着即终局，按最终盘面计分。棋盘上的面积归离它最近的棋子，黑白等距的部分平分。终局保留盘上所有棋子，按 512 × 512 栅格计分。默认不贴目。<br /><br /><strong>设计者：@MO</strong>。<br /><br />",
            "defaultKomiText": "不贴目",
            "recordDownloadPrefix": "硬币围棋",
            "boardSizeMin": 5,
            "boardSizeMax": 41,
            "defaultBoardSize": 19,
            "standardWeiqiMatchTime": true,
            "features": {
                "showEstimate": true,
                "woodTexture": true,
                "editBoard": true,
                "continuousExtras": true
            },
            "editTools": [
                {
                    "value": "empty",
                    "label": "空"
                },
                {
                    "value": "black",
                    "label": "黑子"
                },
                {
                    "value": "white",
                    "label": "白子"
                }
            ],
            "sizeLabel": "路"
        },
        mount: mountCoinRoom
    };
})();
