// 三种迷雾棋共用的炭灰雾层。输入只包含可见性和棋盘格线，不读取棋子。
(function () {
    'use strict';

    // 沿雾区外缘顺时针走，斜角相接时优先右转，保留独立的轮廓和内部空洞。
    function fogPath(mask, left, top, cell, flipped) {
        const path = new Path2D();
        const rows = mask.length, cols = mask[0].length;
        const stride = cols + 1;
        const edges = new Map();
        const hidden = (x, y) => flipped ? !!mask[y]?.[cols - 1 - x] : !!mask[rows - 1 - y]?.[x];
        function link(from, to) {
            if (!edges.has(from)) edges.set(from, []);
            edges.get(from).push(to);
        }
        for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
                if (!hidden(x, y)) continue;
                const i = y * stride + x;
                if (!hidden(x, y - 1)) link(i, i + 1);
                if (!hidden(x + 1, y)) link(i + 1, i + 1 + stride);
                if (!hidden(x, y + 1)) link(i + stride + 1, i + stride);
                if (!hidden(x - 1, y)) link(i + stride, i);
            }
        }
        const right = { 1: stride, [stride]: -1, [-1]: -stride, [-stride]: 1 };
        while (edges.size) {
            const start = edges.keys().next().value;
            const loop = [];
            let vertex = start, direction = 0;
            do {
                const next = edges.get(vertex);
                const turn = vertex + right[direction];
                const to = next.splice(next[1] === turn ? 1 : 0, 1)[0];
                if (!next.length) edges.delete(vertex);
                loop.push(vertex);
                direction = to - vertex;
                vertex = to;
            } while (vertex !== start);

            // 圆角之间略微向外鼓起，每段弧线的端点都落在格子的半格线上。
            for (let i = 0; i < loop.length; i++) {
                const v = loop[i], to = loop[(i + 1) % loop.length];
                const x = left + v % stride * cell, y = top + Math.floor(v / stride) * cell;
                const dx = (to - v) % stride * cell, dy = Math.trunc((to - v) / stride) * cell;
                if (i === 0) {
                    const back = loop[loop.length - 1] - v;
                    path.moveTo(x + back % stride * cell * .24, y + Math.trunc(back / stride) * cell * .24);
                }
                path.quadraticCurveTo(x, y, x + dx * .24, y + dy * .24);
                path.bezierCurveTo(x + dx * .32 + dy * .074, y + dy * .32 - dx * .074,
                    x + dx * .68 + dy * .074, y + dy * .68 - dx * .074, x + dx * .76, y + dy * .76);
            }
            path.closePath();
        }
        return path;
    }

    // 固定纹理的随机种子，视野改变时未变化的区域不闪动。
    function paintCharcoalFog(g, size, pad) {
        const gradient = g.createLinearGradient(pad, 0, size - pad, size);
        gradient.addColorStop(0, '#3d3d3d');
        gradient.addColorStop(.54, '#5a5a5a');
        gradient.addColorStop(1, '#393939');
        g.fillStyle = gradient;
        g.fillRect(0, 0, size, size);
        let seed = 954;
        const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
        for (let i = 0; i < 34; i++) {
            const x = size * random(), y = size * random(), r = 65 + random() * 170;
            g.save();
            g.translate(x, y);
            g.rotate(-.6 + random() * .5);
            g.scale(1, .42 + random() * .32);
            const glow = g.createRadialGradient(0, 0, 0, 0, 0, r);
            const tone = i % 2 === 0 ? '#ffffff' : '#0d0d0d';
            glow.addColorStop(0, tone + '2e');
            glow.addColorStop(1, tone + '00');
            g.fillStyle = glow;
            g.fillRect(-r, -r, r * 2, r * 2);
            g.restore();
        }
        for (let j = 0; j < 10; j++) {
            const y = j * 70 + 16;
            g.beginPath();
            g.moveTo(0, y);
            for (let x = 0; x < size; x += 150) {
                const z = y + (random() - .5) * 65 - .14 * x;
                g.bezierCurveTo(x + 50, z - 48 * random(), x + 110, z - 42 * random(), x + 150, z);
            }
            g.lineTo(size, size + 10);
            g.lineTo(0, size + 10);
            const band = g.createLinearGradient(0, y - 110, 22, y + 20);
            band.addColorStop(0, '#ffffff30');
            band.addColorStop(1, '#ffffff00');
            g.fillStyle = band;
            g.fill();
        }
    }

    // left、top 是左上格的外沿，clip 可把交叉点棋盘的边界收进半格。
    function paint(g, mask, { width, height = width, left, top, cell, flipped, clip, grid }) {
        const path = fogPath(mask, left, top, cell, flipped);
        g.save();
        if (clip) {
            g.beginPath();
            g.rect(...clip);
            g.clip();
        }
        g.save();
        g.clip(path);
        g.save();
        g.scale(width / 600, height / 600);
        paintCharcoalFog(g, 600, (left + cell / 2) * 600 / width);
        g.restore();
        g.globalAlpha = .71;
        g.filter = 'grayscale(1)';
        grid(g);
        g.filter = 'none';
        g.globalAlpha = 1;
        g.strokeStyle = '#0d0d0d24';
        g.lineWidth = cell * .31;
        g.stroke(path);
        g.strokeStyle = '#0d0d0d40';
        g.lineWidth = cell * .15;
        g.stroke(path);
        g.restore();
        g.lineWidth = 3.1;
        g.strokeStyle = '#0d0d0da0';
        g.stroke(path);
        g.strokeStyle = '#f8f8f8';
        g.lineWidth = 1.75;
        g.stroke(path);
        g.restore();
    }

    function create(canvas, redraw) {
        const ctx = canvas.getContext('2d');
        function makeLayer() {
            const layer = document.createElement('canvas');
            layer.width = canvas.width;
            layer.height = canvas.height;
            return layer;
        }
        let cached, transition, frame = 0;
        function stop() {
            if (frame) cancelAnimationFrame(frame);
            frame = 0;
            transition = null;
        }

        return function draw(mask, options) {
            if (!mask?.length || !mask[0].length) {
                stop();
                cached = null;
                return;
            }
            const { width, height = width, flipped, slot, animate } = options;
            const reset = !cached || cached.image.width !== canvas.width || cached.image.height !== canvas.height ||
                cached.mask.length !== mask.length || cached.mask[0].length !== mask[0].length ||
                cached.flipped !== flipped || cached.slot !== slot;
            if (reset || cached.mask !== mask) {
                const changed = reset || mask.some((row, r) => row.some((v, c) => v !== cached.mask[r][c]));
                if (changed) {
                    stop();
                    const image = makeLayer();
                    const g = image.getContext('2d');
                    g.scale(image.width / width, image.height / height);
                    paint(g, mask, options);
                    if (!reset && animate && !document.hidden && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
                        transition = { from: cached.image, buffer: makeLayer(), start: performance.now() };
                    }
                    cached = { image, mask, flipped, slot };
                } else {
                    cached.mask = mask;
                    if (!animate) stop();
                }
            }
            // 混合两张不含棋子的雾层。按预乘透明度相加，重叠区域始终不透底。
            let image = cached.image;
            if (transition) {
                const { from, buffer, start } = transition;
                const t = Math.min(1, (performance.now() - start) / 280);
                if (t >= 1) stop();
                else {
                    const progress = t * t * (3 - 2 * t);
                    const g = buffer.getContext('2d');
                    g.globalCompositeOperation = 'copy';
                    g.globalAlpha = 1 - progress;
                    g.drawImage(from, 0, 0);
                    g.globalCompositeOperation = 'lighter';
                    g.globalAlpha = progress;
                    g.drawImage(image, 0, 0);
                    image = buffer;
                    if (!frame) frame = requestAnimationFrame(() => {
                        frame = 0;
                        if (canvas.isConnected) redraw();
                        else stop();
                    });
                }
            }
            ctx.drawImage(image, 0, 0, width, height);
        };
    }

    window.QiBoardFog = { create, paint };
})();
