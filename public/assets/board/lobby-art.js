// 大厅只画示意局部，不创建房间，也不加载各棋类的规则和对局脚本。
(() => {
    'use strict';
    const base = '/qi/assets/board/';
    const ink = '#3a281c';
    const tau = Math.PI * 2;
    const tiles = { b: 0, w: 1, r: 2, u: 3, n: 4, h: 16, p: 17, m: 18, s: 19 };
    // 图集每行三个局部，象棋类使用房间画布渲染的对阵示意图，已按 cardTilt 倾斜。
    const boards = [
        'double-xiangqi', 'dyeing-xiangqi', 'fog-xiangqi',
        'hexagon-xiangqi', 'magnetism-xiangqi', 'puppet-xiangqi',
        'xiangqi', 'hybrid-xiangqi', 'hexagon-chess',
        'rhombic-chess', 'circular-chess', 'chess',
        'shogi', 'janggi', 'makruk',
        'caturanga', 'draughts', 'watermelon',
        'salta', 'quoridor', 'hexagon-connection'
    ];
    const backgrounds = ['#f5d49f','#d7e4bf','#f1c2ac','#c4dedb','#e7d4b4',
        '#bdd8c6','#dcd6ed','#f3d3b8','#c6dce8','#efdba5','#d2dec0','#eed0c7'];

    function image(name) {
        const img = new Image();
        img.decoding = 'async';
        img.src = base + name;
        return img.decode().then(() => img).catch(() => null);
    }
    let material, snapshots, biddingGavel;
    function materials() {
        return material ||= Promise.all([image('satin-board-pieces.webp?v=4'), image('lobby-wood.webp')]);
    }

    function grooves(g,x,y,r,from,to) {
        g.save();
        g.translate(x,y);
        g.rotate(-Math.PI/4);
        for (const dy of [-.142,.142]) {
            const top = (dy-.06)*r;
            const grad = g.createLinearGradient(0,top,0,top+.12*r);
            grad.addColorStop(0,from);
            grad.addColorStop(1,to);
            g.fillStyle = grad;
            g.beginPath();
            g.roundRect(-.56*r,top,1.12*r,.12*r,.06*r);
            g.fill();
        }
        g.restore();
    }

    // 与房间的圆形中立子使用相同的草木绿，首次绘制时缓存调色后的图块。
    let neutralTile;
    function neutralSprite(atlas, unit) {
        if (neutralTile) return neutralTile;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = unit;
        const g = canvas.getContext('2d');
        g.drawImage(atlas, tiles.n * unit, 0, unit, unit, 0, 0, unit, unit);
        const pixels = g.getImageData(0, 0, g.canvas.width, g.canvas.height);
        const a = pixels.data;
        for (let i = 0; i < a.length; i += 4) {
            if (!a[i + 3] || a[i + 1] < 60) continue;
            const d = a[i + 1] - 143;
            a[i] = 123 + d * (d > 0 ? 1.35 : 1.04);
            a[i + 1] = 157 + d * 1.04;
            a[i + 2] = 76 + d * (d > 0 ? 1.42 : 0.73);
        }
        g.putImageData(pixels, 0, 0);
        neutralTile = canvas;
        return canvas;
    }

    function stone(g, atlas, symbol, x, y, size, lobed = false) {
        const tile = symbol === 'o' ? tiles.r : tiles[symbol] + (lobed ? 10 : 0);
        const unit = atlas.naturalWidth / 5;
        g.save();
        // 与房间中 paintSatinTile 的投影和桥面增色一致。
        if (symbol !== 'h') {
            g.shadowColor = 'rgba(49,29,16,.34)';
            g.shadowBlur = size * .094;
            g.shadowOffsetX = size * .009;
            g.shadowOffsetY = size * .041;
        }
        if (symbol === 'p' && g.filter === 'none') g.filter = 'saturate(1.65)';
        if (symbol === 'o') {
            g.filter = 'hue-rotate(27deg) saturate(1.25) brightness(1.52)';
        }
        if (symbol === 'n' && !lobed) {
            g.drawImage(neutralSprite(atlas, unit), x - size / 2, y - size / 2, size, size);
        } else {
            g.drawImage(atlas, tile % 5 * unit, Math.floor(tile / 5) * unit, unit, unit,
                x - size / 2, y - size / 2, size, size);
        }
        g.restore();
        if (symbol === 'o') grooves(g,x,y,size*.44,'#883a04','#ffda86');
    }

    // 仅在展开系列时绘制小图标，复用大厅图集，无需引入房间脚本。
    const seriesTiles = {
        'hole-weiqi': 'h', 'bridge-weiqi': 'p', 'neutral-stone-weiqi': 'n',
        'shared-stone-weiqi': 'o', 'mirror-weiqi': 's'
    };
    let seal;
    async function drawSeriesIcon(canvas, id, index) {
        const g = canvas.getContext('2d');
        g.imageSmoothingQuality = 'high';
        if (id === 'seal-weiqi') {
            const knot = await (seal ||= image('ruyi-seal.webp'));
            if (knot) g.drawImage(knot, 0, 0, 64, 64);
            return;
        }
        if (id === 'directed-weiqi' || id === 'fully-directed-weiqi') {
            g.lineWidth = 5;
            g.lineCap = g.lineJoin = 'round';
            g.strokeStyle = '#765637';
            g.stroke(new Path2D('M5 32H57M40 15L57 32 40 49'));
            if (id === 'fully-directed-weiqi') g.stroke(new Path2D('M13 16V48'));
            return;
        }
        const [atlas] = await materials();
        if (!atlas) return;
        if (seriesTiles[id]) {
            stone(g, atlas, seriesTiles[id], 32, 32, 60);
        } else if (id === 'flyover-weiqi') {
            g.strokeStyle = '#9c74b4';
            g.lineWidth = 12;
            for (const p of [21, 43]) {
                g.beginPath();
                g.arc(p,p,12,0,tau);
                g.stroke();
            }
            g.filter = 'hue-rotate(68deg) saturate(1.5)';
            stone(g, atlas, 'p', 32, 32, 60);
        } else if (id === 'family-weiqi') {
            stone(g, atlas, 'h', 22, 22, 40);
            stone(g, atlas, 'n', 42, 42, 40);
        } else {
            stone(g, atlas, 'b', 32, 32, 62);
            g.fillStyle = '#fff';
            g.textAlign = 'center';
            g.font = 'bold 36px sans-serif';
            g.fillText(String(index + 1), 32, 45);
        }
    }
    window.QiLobbyArt = { drawSeriesIcon };

    // 纸笔围棋的禁入点，按需绘制一次，四个方向共用。
    let forbiddenStamp;
    function createForbiddenStamp() {
        const stamp = document.createElement('canvas');
        // 原稿中棋子直径为 160，刻槽外宽 110，槽内两笔各宽约 19。
        stamp.width = stamp.height = 256;
        const brush = stamp.getContext('2d');
        brush.setTransform(2, 0, 0, 2, 128, 128);
        brush.lineJoin = 'round';
        function traceCross() {
            brush.moveTo(-52, -39);
            for (let i = 0; i < 4; i++) {
                brush.lineTo(-39, -52);
                brush.lineTo(0, -13);
                brush.lineTo(39, -52);
                brush.rotate(Math.PI / 2);
            }
            brush.closePath();
        }
        // 先画木质切边，朝上的切边暗，朝下的切边接光。
        brush.beginPath();
        traceCross();
        brush.lineWidth = 5;
        brush.strokeStyle = '#ffdfa7';
        brush.stroke();
        brush.translate(0, -2);
        brush.beginPath();
        traceCross();
        brush.lineWidth = 3;
        brush.strokeStyle = '#b97336';
        brush.stroke();
        brush.translate(0, 2);
        brush.beginPath();
        traceCross();
        const red = brush.createRadialGradient(0, 0, 4, 0, 0, 66);
        red.addColorStop(0, '#ba3c25');
        red.addColorStop(.8, '#b43c23');
        red.addColorStop(1, '#a3331b');
        brush.fillStyle = red;
        brush.fill();
        // 用槽外区域投影到槽内，沿每一段斜边和端面产生内阴影。
        brush.clip();
        brush.beginPath();
        brush.rect(-80, -80, 160, 160);
        traceCross();
        brush.shadowColor = 'rgba(55, 8, 0, .85)';
        brush.shadowOffsetY = 5;
        brush.shadowBlur = 10;
        brush.fill('evenodd');
        return stamp;
    }

    function randomSequence(seed) {
        return () => (seed = seed * 16807 % 2147483647) / 2147483647;
    }

    // 用棋类 ID 作种子，方向和角度各自随机，滚动重绘时构图不跳动。
    function cardTilt(seed) {
        const random = randomSequence(seed);
        const direction = random() < .5 ? -1 : 1;
        return direction * (.14 + random() * .31);
    }

    // 横幅复用页首的曲奇图标，搭配不同口味的曲奇和饼干屑。
    function landscape(canvas, logo) {
        const g = canvas.getContext('2d');
        const scale = Math.min(window.devicePixelRatio || 1, 2);
        const w = canvas.width = Math.round(canvas.clientWidth * scale);
        const h = canvas.height = Math.round(canvas.clientHeight * scale);
        if (!w || !h) return;
        const bg = g.createLinearGradient(0,0,w,h*.4);
        const palette = getComputedStyle(canvas);
        const colorOf = name => palette.getPropertyValue('--' + name).trim();
        bg.addColorStop(0,colorOf('hero-start'));
        bg.addColorStop(.41,colorOf('hero-mid'));
        bg.addColorStop(1,colorOf('hero-end'));
        g.fillStyle = bg;
        g.fillRect(0,0,w,h);

        // 右侧插画按高度缩放，窄屏留出标题和按钮的位置。
        const unit=Math.min(h/200,w/440);
        g.translate(w*.754,h*.5);
        g.scale(unit,unit);
        const left=-w*.754/unit, right=w*.246/unit, bottom=h*.5/unit;
        g.save();
        g.fillStyle = colorOf('wave');
        for (const [y,opacity] of [[0,.19],[47,.31],[85,.54]]) {
            g.beginPath();
            g.moveTo(left,bottom);
            g.bezierCurveTo(-320,140+y, -80,48+y, right,-95+y);
            g.lineTo(right,bottom);
            g.globalAlpha=opacity;
            g.fill();
        }
        g.restore();

        const compact=w/h<3.6;
        const rand=randomSequence(628);
        for(let i=0;i<32;i++) {
            const a=rand()*tau, r=105+rand()*93;
            const x=r*Math.cos(a), y=r*.6*Math.sin(a);
            if (x<left*.4 || Math.hypot(x,y)<96) continue;
            g.beginPath();
            g.arc(x,y,1+rand()*3,0,tau);
            g.fillStyle=['#ffdd8a','#fff9d6','#427651','#b87535'][i%4];
            g.fill();
        }
        g.fillStyle='#fffde1';
        const star=new Path2D('M0 -12 Q1 -1 9 0 Q1 1 0 12 Q-1 1 -9 0 Q-1 -1 0 -12');
        for(const [x,y] of [[-106,-52],[91,65],[66,-73]]) {
            g.save();
            g.translate(x,y);
            g.fill(star);
            g.restore();
        }
        if (!logo.naturalWidth) return;
        g.imageSmoothingQuality='high';
        function cookie(x,y,r,angle,filter='none') {
            g.save();
            g.translate(x,y);
            g.rotate(angle);
            g.shadowColor='#224c3e55';
            g.shadowBlur=unit*r*.16;
            g.shadowOffsetY=unit*r*.1;
            g.filter=filter;
            g.drawImage(logo,-r,-r,2*r,2*r);
            g.restore();
        }
        if (!compact) {
            cookie(-213,-38,32,-1.1);
            cookie(180,54,40,.6,'saturate(.55) brightness(1.1)');
        }
        cookie(compact?-68:-110,39,compact?43:57,-1.24,'saturate(.55) brightness(1.1)');
        cookie(compact?68:107,-27,compact?48:65,.85,'hue-rotate(45deg) saturate(.68)');
        cookie(0,3,compact?68:87,-.13);
    }

    // 环面截取近侧的一段。用同一张木纹和棋子，弧线沿环面两个方向投影。
    function torus(g, atlas, id, tilt) {
        const radius = 249, tube = 99, depth = .575;
        const project = (i,j,major=radius,minor=tube) => {
            const a = i*tau/28;
            const b = j*tau/10;
            const r = major + minor*Math.cos(b);
            return [r*Math.sin(a), r*Math.cos(a)*depth - minor*Math.sin(b)*Math.sqrt(1-depth*depth)];
        };
        g.translate(-38,-110);
        g.rotate(tilt);
        function arc(i0,j0,di,dj) {
            for (let k=0;k<=100;k++) {
                const [x,y] = project(i0+di*k/100,j0+dj*k/100);
                if (!k) g.moveTo(x,y);
                else g.lineTo(x,y);
            }
        }
        // 内侧开口和外沿仅留一层浅阴影，保留木纹。
        g.beginPath();
        arc(-7,3.5,14,0);
        g.lineTo(300,-150); g.lineTo(-300,-150);
        g.closePath();
        g.fillStyle='#37534260';
        g.fill();
        g.save();
        g.beginPath();
        arc(-7,3.5,14,0);
        g.lineTo(460,-120);g.lineTo(460,390);g.lineTo(-460,390);g.lineTo(-460,-120);
        g.closePath();
        g.clip();
        const light = g.createLinearGradient(0,26,0,249);
        light.addColorStop(0,'#37534244');
        light.addColorStop(.39,'#fff9e729');
        light.addColorStop(.68,'#fff6eb0a');
        light.addColorStop(1,'#5c46265c');
        g.fillStyle=light;
        g.fillRect(-400,-150,800,550);
        g.strokeStyle=ink;
        g.lineWidth=2.3;
        g.beginPath();
        for (let i=-6;i<=6;i++) arc(i,-1,0,4.5);
        for (let j=-1;j<=3;j++) arc(-7,j,14,0);
        g.stroke();
        g.restore();
        if (id === 'torus-fill-weiqi') {
            // 由远及近。沿曲面法线的投影方向压缩扁球形棋子，侧视时仍有厚度。
            const thickness = .34;
            const shade = g.createLinearGradient(-1,0,1,0);
            shade.addColorStop(0,'rgba(32,29,27,.4)');
            shade.addColorStop(.25,'rgba(32,29,27,.14)');
            shade.addColorStop(.55,'rgba(32,29,27,0)');
            for (let j=3;j>=0;j--) {
                const size = [66,66,59,47][j];
                const left = j===3 ? -3 : -2;
                for (let i=left;i<=4;i++) {
                    const [x,y] = project(i,j);
                    // 同一角度下，主半径为 0、管半径为 1 时投影得到单位法线的屏幕分量。
                    const [nx,ny] = project(i,j,0,1);
                    const angle = Math.atan2(ny,nx);
                    const slant = nx*nx + ny*ny;
                    const scale = Math.sqrt(1 - (1 - thickness**2)*slant);
                    const black = i+j<=-1 || (i===4 && j===2);
                    g.save();
                    g.translate(x + nx*size*.09, y + ny*size*.09);
                    g.rotate(angle);
                    g.scale(scale,1);
                    // 抵消纹理旋转，让各处棋子的高光方向一致。
                    g.rotate(-angle-tilt);
                    stone(g,atlas,black ? 'b' : 'w',0,0,size);
                    g.rotate(angle+tilt);
                    g.scale(size*.44,size*.44);
                    // 侧视时缩窄的棋面会挤密渐变，按压缩比例减弱叠加阴影。
                    g.globalAlpha = slant*scale;
                    g.fillStyle = shade;
                    g.beginPath();
                    g.arc(0,0,1,0,tau);
                    g.fill();
                    g.restore();
                }
            }
            return;
        }
        const positions = id === 'torus-weiqi' ? [[-2,2,'b'],[-1,2,'w'],[0,1,'b'],[1,2,'b'],[1,1,'w'],[2,1,'b'],[2,0,'w'],[3,1,'w']] :
            [[-3,2,'w'],[-2,1,'b'],[-1,1,'w'],[0,1,'w'],[0,2,'b'],[1,2,'b'],[2,1,'w'],[2,2,'b'],[3,0,'w']];
        for (const [i,j,c] of positions) {
            const [x,y] = project(i,j);
            stone(g, atlas, c, x,y, j===2 ? 59 : 66);
            if (id === 'torus-trike' && i === 1 && j === 2) grooves(g,x,y,26,'#111','#777');
        }
    }

    function stoneRows(g,atlas,rows,d) {
        rows.forEach((row,j)=>[...row].forEach((c,i)=>{
            if (c!=='.') stone(g,atlas,c,(i-(row.length-1)/2)*d,(j-(rows.length-1)/2)*d,d);
        }));
    }

    // 半红半蓝的磁性棋子。异色子向中心靠拢，同色子向外弹开。
    function magnetism(g,atlas,five) {
        // 用尖细的漫画速度线标出运动方向，宽端藏在运动棋子下方。
        function movingStone(c,x,y,vx,vy) {
            g.save();
            g.translate(x,y);
            g.rotate(Math.atan2(vy,vx));
            for (const [offset,len,width] of [[-19,80,4],[-6,96,6],[9,82,5],[21,68,3]]) {
                g.beginPath();
                g.moveTo(-len,offset*1.26);
                g.lineTo(-10,offset-width);
                g.lineTo(-10,offset+width);
                g.closePath();
                g.fillStyle = c==='b' ? '#27212a' : '#fffcf3';
                g.strokeStyle = c==='b' ? '#fff8df' : '#5a4533';
                g.lineWidth=2;
                g.stroke();
                g.fill();
            }
            g.restore();
            stone(g,atlas,c,x,y,71);
        }
        const side = five ? -1 : 1;
        stone(g,atlas,'w',-142*side,-71*side,71);
        stone(g,atlas,'b',five ? -142 : 71,71*side,71);
        movingStone('w',-92*side,0,side,0);
        movingStone('b',five ? -155 : 150,0,side,0);

        g.save();
        g.scale(side,1);
        const spark = new Path2D('M53 -36 L77 -53 L70 -38 L89 -40 L54 -17 L62 -34 Z');
        g.fillStyle='#fff8bb';
        g.strokeStyle='#96622a';
        g.lineWidth=2.5;
        g.stroke(spark);
        g.fill(spark);
        g.restore();
        // 直接拼合房间素材中的红、蓝圆子，尺寸和周围黑白棋子相同。
        for (const color of ['r','u']) {
            g.save();
            g.beginPath();
            g.rect(color==='r' ? -52 : 0,-52,52,104);
            g.clip();
            stone(g,atlas,color,0,0,71);
            g.restore();
        }
    }

    function rotation(g,atlas,five,d) {
        // 外侧格线止于旋转区之外。内部直接在原木纹上画转过的格线和棋子。
        g.beginPath();
        for (let i=-6;i<=6;i++) {
            const gap = Math.abs(i)<2 ? 1.85*d : 0;
            for (const s of [-1,1]) {
                g.moveTo(i*d,s*gap); g.lineTo(i*d,s*6*d);
                g.moveTo(s*gap,i*d); g.lineTo(s*6*d,i*d);
            }
        }
        g.stroke();
        const outer = five ? ['.b.....w.', 'bw.....wb', 'w.......b'] :
            ['.w.....b.', 'wb.....w.', 'ww.....bw'];
        stoneRows(g,atlas,outer,d);
        g.rotate(.57);
        const half = 1.48*d;
        g.save();
        // 正片叠底，让边线沿用各自的棋盘底色和木纹。
        g.globalCompositeOperation = 'multiply';
        g.strokeStyle = '#c9c2b9';
        g.lineWidth = 2.6;
        g.strokeRect(-half,-half,2*half,2*half);
        g.restore();
        g.beginPath();
        for (let i=-1;i<=1;i++) {
            g.moveTo(-half,i*d); g.lineTo(half,i*d);
            g.moveTo(i*d,-half); g.lineTo(i*d,half);
        }
        g.stroke();
        const center = five ? ['.wb','bww','bw.'] : ['wb.','wbw','.bb'];
        stoneRows(g,atlas,center,d);
    }

    function drift(g,atlas,five) {
        // 四块棋盘保持格线同向，错开内角，沿各自的平移方向标出箭头。
        const d=46, side=5*d;
        const groups = five ? [
            ['.bw.b','..bw.','...b.','.ww..','.bb..'],
            ['..b..','..wb.','..w.b','...w.','..wb.'],
            ['...w.','..bw.','.bb.w','...bw','..w.b'],
            ['.b.b.','..w..','b.b..','..bw.','bw...']
        ] : [
            ['.bw..','..b..','..ww.','.wbb.','bbw..'],
            ['..b..','..wb.','bw.ww','..bb.','..bw.'],
            ['..wbb','..wwb','.bww.','...b.','..w..'],
            ['..b..','..wb.','b.wb.','..bw.','bw...']
        ];
        const arrow = new Path2D('M-76 -6 H-33 V-16 L-9 0 L-33 16 V6 H-76 Z');
        for (let k=0;k<4;k++) {
            g.save();
            g.rotate(k*Math.PI/2);
            g.translate(14,-25);
            g.beginPath();
            g.roundRect(-side,-side,side,side,4);
            g.fillStyle = k%2 ? '#fff6dc' : '#cb9665';
            g.shadowColor = '#56331680';
            g.shadowOffsetY = 4;
            g.shadowBlur = 8;
            g.globalAlpha = k%2 ? .45 : .85;
            g.fill();
            g.globalAlpha=1;
            g.shadowColor='transparent';
            g.strokeStyle='#73462177';
            g.stroke();
            g.strokeStyle=ink;
            g.lineWidth=1.8;
            g.beginPath();
            for (let i=0;i<5;i++) {
                const v=-(i+.5)*d;
                g.moveTo(-side,v); g.lineTo(0,v);
                g.moveTo(v,-side); g.lineTo(v,0);
            }
            g.stroke();
            g.save();
            g.translate(-side/2,-side/2);
            g.rotate(-k*Math.PI/2);
            stoneRows(g,atlas,groups[k],d);
            g.restore();

            g.translate(0,-d/2);
            g.lineJoin='round';
            g.strokeStyle='#824111';
            g.lineWidth=5;
            g.stroke(arrow);
            g.fillStyle='#fff6d3';
            g.fill(arrow);
            g.restore();
        }
    }

    // 局部图沿用房间的炭灰纹理、格线和圆弧边界。象棋图集已带倾角。
    function mist(g, id) {
        const xiangqi = id === 'fog-xiangqi';
        const cell = xiangqi ? 98 : 71;
        const span = cell * 9;
        const openings = {
            'fog-weiqi': [[-2,0],[-1,0],[-1,-1],[0,0],[0,-1],[1,0],[1,1],[2,0],[2,1]],
            'fog-halma': [[-1,-1],[-1,0],[-1,1],[0,-1],[0,0],[0,1],[1,-1],[1,0],[1,1],[2,0],[2,1]],
            'fog-xiangqi': [[-1,-1],[0,-1],[0,0],[1,-1],[1,0]]
        };
        const mask = Array.from({length:9}, () => Array(9).fill(true));
        for (const [x,y] of openings[id]) mask[4-y][4+x] = false;
        g.save();
        if (xiangqi) {
            g.translate(214,148);
            g.rotate(-.248);
        }
        g.translate(-span/2,-span/2);
        QiBoardFog.paint(g, mask, {
            width: span, left: 0, top: 0, cell,
            grid(ctx) {
                ctx.lineWidth = xiangqi ? 3 : 2.2;
                ctx.strokeStyle = ink;
                ctx.beginPath();
                for (let p = id === 'fog-halma' ? 0 : cell/2; p < span; p += cell) {
                    ctx.moveTo(p,0); ctx.lineTo(p,span);
                    ctx.moveTo(0,p); ctx.lineTo(span,p);
                }
                ctx.stroke();
            }
        });
        g.restore();
    }

    // 沿棋盘侧边平视，只能看到木板的厚度和两侧凸起的棋子。
    function doubleSided(g,atlas) {
        const rim = g.createLinearGradient(0,-17,0,17);
        ['#704429','#ffe3a8','#eaba79','#c98f58','#73402a'].forEach((c,i)=>
            rim.addColorStop([0,.09,.20,.89,1][i],c));
        g.fillStyle=rim;
        g.fillRect(-270,-17,540,34);
        const rand=randomSequence(187);
        g.lineWidth=1;
        for (let i=0;i<30;i++) {
            const x=rand()*630-360, y=rand()*22-10;
            g.strokeStyle=i%2?'#99511945':'#ffefbc70';
            g.beginPath();
            g.moveTo(x,y);
            g.quadraticCurveTo(x+53,y+rand()*4-2,x+135,y);
            g.stroke();
        }
        for (const side of [-1,1]) {
            const row=side===1?'b.wbb.w':'wb.bwwb';
            [...row].forEach((c,i)=>{
                if (c==='.') return;
                g.save();
                g.translate((i-3)*75,side*29);
                g.scale(1,.42);
                stone(g,atlas,c,0,0,77);
                g.restore();
            });
        }
    }

    function twistedSpace(g,atlas,label) {
        const h = 92, side = h*2/Math.sqrt(3);
        // 格线、格心、编号使用同一旋涡映射，靠近中心时逐渐收缩。
        function warp(x,y) {
            const r = Math.hypot(x,y);
            const turn = 2.5/(1+(r/105)**2);
            const scale = 1-.55*Math.exp(-((r/110)**2));
            const a = Math.atan2(y,x)+turn;
            return [r*scale*Math.cos(a),r*scale*Math.sin(a),scale];
        }
        function curve(x,y,dx,dy) {
            for (let k=-60;k<=60;k++) {
                const [u,v] = warp(x+k*dx,y+k*dy);
                if (k===-60) g.moveTo(u,v);
                else g.lineTo(u,v);
            }
        }
        g.beginPath();
        for (let i=-4;i<=4;i++) {
            curve(0,i*h-h/2,6,0);
            for (const sign of [-1,1]) curve(i*side,-h/2,sign*3,3*Math.sqrt(3));
        }
        g.stroke();
        for (let j=-2;j<=2;j++) for (let i=-5;i<=5;i++) {
            const [x,y,s] = warp(i*side/2,j*h+((i+j)%2?-1:1)*h/6);
            if (Math.abs(x)>265 || Math.abs(y)>195) continue;
            const c = Math.abs(i+2*j)%3;
            if (c) stone(g,atlas,c===1?'b':'w',x,y,54*s);
            label(1+Math.abs(i*7+j*4)%31,x,y,c===1?'white':ink,23*s);
        }
    }

    function sudoku(g,atlas,label) {
        const d=52;
        for (let i=-5;i<=7;i++) {
            const a=(i-1.5)*d;
            g.lineWidth = i%3 ? 1.8 : 5;
            g.beginPath();
            g.moveTo(-265,a);g.lineTo(265,a);
            g.moveTo(a,-175);g.lineTo(a,175);
            g.stroke();
        }
        // 以完整的 3×3 宫为中心，数字来自同一组数独解。
        const rows = ['.bw.bw.b.', 'w..wb..wb', '.wb.wbw..'];
        rows.forEach((row,j)=>[...row].forEach((c,i)=>{
            if (c==='.') return;
            const x=(i-4)*d, y=(j-1)*d;
            stone(g,atlas,c,x,y,d*.97);
            label((i+j*3)%9+1,x-5,y-5,c==='b'?'white':ink,24);
        }));
    }

    function integration(g,label) {
        // 让棋盘逐渐隐入坐标轴，以两条阶梯曲线下的面积表示逐手累加。
        const fade=g.createLinearGradient(-130,0,-23,0);
        fade.addColorStop(0,'#f1dfcc00');
        fade.addColorStop(1,'#f1dfccf5');
        g.fillStyle=fade;
        g.fillRect(-235,-100,470,200);
        const left=-27, base=50;
        const scores = [27,43,43,62,54,68,87,98,79,92,66,82,75];
        const lines=[false,true].map(black=>{
            const path=new Path2D();
            path.moveTo(left,base);
            scores.forEach((v,i)=>{
                const y=base-(black?v:126-v);
                path.lineTo(left+i*17,y);
                path.lineTo(left+(i+1)*17,y);
            });
            g.fillStyle = black?'#698eccbb':'#fffef7e6';
            const area=new Path2D(path);
            area.lineTo(left+scores.length*17,base);
            g.fill(area);
            return path;
        });
        g.lineWidth=2;
        g.strokeStyle='#374f83';
        g.stroke(lines[1]);
        g.strokeStyle='#fffdfa';
        g.stroke(lines[0]);
        g.strokeStyle=ink;
        g.beginPath();
        g.moveTo(left,-77);g.lineTo(left,base);g.lineTo(200,base);
        g.stroke();
        label('σ',left-20,-56,ink,26);
        label('τ',180,base+15,ink,26);
        label('∫',42,24,'#fff',40);
    }

    // 每行自左向右，. 为空点，* 为白方候选点。图案用固定小局面，切换分类时不会重新随机。
    const layouts = {
        'bidding-weiqi':      ['.wb..wb', 'bww..bw', 'w..w.wb', '.b.....'],
        'choice-weiqi':       ['..wb...', '.*w*bw.', '.bb*w..'],
        'traitor-weiqi':      ['....w..', '..wbwb.', '.wbwbb.', '..b....'],
        'ggzqq-weiqi':        ['..bb.w.', '.b.wwb.', '.bw..w.'],
        'directed-weiqi':     ['.w..b..', '..bw.w.', '.bb.w..'],
        'broken-line-weiqi':  ['..wb.b.', '.bw..w.', '..b.ww.'],
        'hole-weiqi':         ['..w.bb.', '.bwhbw.', '..bh.w.'],
        'neutral-stone-weiqi':['.w.bw..', '.wbnwb.', '..bn.w.'],
        'bridge-weiqi':       ['.wbw.b.', '.bbpbw.', '..wwbb.'],
        'attachment-weiqi':  ['.b.wpb.', '.whnbw.', '..bm.w.'],
        'family-weiqi':       ['.b.wpb.', '.whnbw.', '..bm.w.'],
        'mirror-weiqi':       ['..bwb..', '.ws.bw.', '.bw.sb.'],
        'greedy-weiqi':       ['..wbb..', '.wb*w..', '..w.wb.'],
        'capture-weiqi':      ['..wbb..', '.wbwbw.', '..b.w..'],
        'ukrainian-weiqi':    ['..bbw..', '..bww..', '...bbb.'],
        'russian-weiqi':      ['.bb..w.', '..bbww.', '...bw..'],
        'rus-weiqi':          ['.w.bw..', '.bbwbb.', '....w..'],
        'compound-stone-weiqi':['..b.b..', '.w.w.w.', '..b.b..'],
        'symmetry-weiqi':     ['..w.w..', '.bb.bb.', '..wbw..'],
        'duo-quadricolour-weiqi':['..uwr..', '.rbwur.', '..bubw.'],
        'sync-weiqi':         ['..bw...', '.wwhb..', '.bb.wb.'],
        'sync-wuziqi':        ['.w..b..', '..whbw.', '..b.w..'],
        'bury-mine-weiqi':    ['...bwb.', '.wmwb..', '..bmww.'],
        'minesweeper-weiqi':  ['..wwb..', '.bwmww.', '...bb..'],
        'three-phase':        ['..bww..', '.bbwbb.', '..wwb..'],
        'dots-and-boxes':     ['.bwwb..', '.bbwww.', '..bbw..'],
        'neutron':            ['.w..b..', '..bobw.', '..w.b..'],
        'pairing':            ['.bb..b.', '...bw..', '.w..ww.'],
        'ataxx':              ['..wb.b.', '.wbbbw.', '...bw..'],
        'neutreeko':          ['.b..b..', '...w...', '..wb.w.'],
        'reversi':            ['..bwb..', '.wbwwb.', '..bw...'],
        'triangle-reversi':   ['..wb...', '..b.w..', '..wb...'],
        'wuziqi':             ['.wb..w.', '..wbb..', '...wbw.'],
        'short-liberty-weiqi': ['..bwb..', '.bwwwb.', '..b.b..'],
        'zeroliberty-weiqi':   ['..wwb..', '.wbbwb.', '..wwb..'],
        'delayed-capture-weiqi':['.bwwb..', '.wbwwb.', '.wwb.b.'],
        'minor-variant-weiqi': ['..bw.w.', '.bbww..', '.w.b.b.'],
        'che-style-weiqi':    ['...w...', 'b..b..w', '...w...'],
        'global-liberty-weiqi':['.ww.b..', '.w.bbw.', '.w..bb.'],
        'skip-adjacency-weiqi':['.bX.b..', '.XwX.w.', '.bXb...'],
        'travel-expense-weiqi':['..w....', '.b..bw.', '....b..'],
        'reversi-weiqi':      ['bbbbbbb', 'wbbbbbb', 'wbbbbbb'],
        'translocation-weiqi':['..bww..', '.wbbwb.', '..w.bw.'],
        'fat-weiqi':          ['.b.w.w.', '..b.b..', '.b.w.w.'],
        'instability-weiqi':  ['..wb...', '.wbbwb.', '.b.w.w.'],
        'fog-weiqi':          ['.wb..b.', '.bwwbb.', '.wwbw..'],
        'invisible-stone-weiqi':['..b...w', '.bwbww.', '...b.b.'],
        'radar-weiqi':        ['..b....', '.b.bb..', '....b..'],
        'sonar-weiqi':        ['...w.b.', '.b..wb.', '...b...'],
        'real-time-weiqi':    ['..wbw..', '.wbbww.', '..bw.b.'],
        'point-integration-weiqi':['.b.....', 'bw.....', '.wb....'],
        'fotte-weiqi':        ['..ww...', '.wbb.w.', '...bw..'],
        'shizi-weiqi':        ['..bbbw.', '.bbwbw.', '.wbbb..'],
        'custom-weiqi':       ['..bhn..', '.wpbw..', '..wmb..'],
        'weiqi':              ['...bb..', '.bwwbw.', '..wb.w.'],
        'choice-wuziqi':      ['..b.w*.', '.*bwb..', '..w*...'],
        'guess-wuziqi':       ['..b.w..', '.wgbr..', '..b..w.'],
        'random-instability-wuziqi':['...wb..', '.bbbww.', '...wb..'],
        'mutual-wuziqi':      ['..wb.w.', '.wbbw..', '..b.ww.'],
        'match-wuziqi':       ['..ww.b.', '.bbbbb.', '.w..ww.'],
        'square-diagonal-four':['..wbb..', '.w.ww..', '..bb...'],
        'random-colour-wuziqi':['..wbb..', '.bwbww.', '..wb.b.'],
        'noweiqi':            ['..wbb..', '.wb.bw.', '..bww..'],
        'reverse-noweiqi':    ['..bwb..', '.wbw.w.', '..bw.b.'],
        'nopincer':           ['.ww..b.', '..bb.w.', '.b..ww.'],
        'nowuziqi':           ['.w..wb.', '.bbbb..', '..www..'],
        'nort':               ['..bbb..', '..b.w..', '.b..ww.'],
        'wudao':              ['.bb.bb.', '..b.w..', '.ww..w.'],
        'neighbours':         ['.bbb...', '...bw..', '..wwww.'],
        'halma':              ['.w.....', '..w.b..', '...wbb.'],
        'fog-halma':          ['..b..w.', '.w.w.w.', '..bwb..'],
        'lines-of-action':    ['.b.ww..', '..bb.w.', '.b..bw.'],
    };
    // WxD 保留原来的随机数序列，生成格内数字和棋子后再覆盖中央五列的配色。
    const wxdStones = ['bb.ww', 'bbww.', '...w.'];
    // 棋盘倾斜时，中央白子上的斗篷图案保持直立。
    function drawTraitorMark(g, angle) {
        g.save();
        g.rotate(-angle);
        g.scale(1.06,1.06);
        const fill = (path,color) => {
            g.fillStyle = color;
            g.fill(new Path2D(path));
        };
        const cloak = g.createLinearGradient(-15,-20,12,19);
        cloak.addColorStop(0,'#465763');
        cloak.addColorStop(.5,'#26323e');
        cloak.addColorStop(1,'#171e25');
        fill('M-21 12 Q-17 8 -17 3 C-16 -9 -10 -19 -1 -23 Q1 -24 4 -21 C14 -14 16 -5 17 3 Q18 9 21 12 Q12 20 0 20 Q-12 20 -21 12Z',cloak);
        fill('M-15 3 Q-12 -7 0 -14 Q12 -7 15 3 Q10 12 0 13 Q-11 11 -15 3Z','#11181e');
        g.lineCap = g.lineJoin = 'round';
        g.strokeStyle = '#839aa7';
        g.lineWidth = 1.7;
        g.stroke(new Path2D('M-14 0 Q-10 -9 0 -14 Q8 -10 12 -4'));
        fill('M-10 -3 L-3 -.5 Q-9 5 -10 -3Z M10 -3 L3 -.5 Q9 5 10 -3Z','#fbfdff');
        fill('M-18 11 Q-11 13 -3 17 L-8 19 Q-14 17 -18 11Z','#627c8a');
        fill('M-4 15 L-6 11 Q-7 8 -4 8 L-2 10 L-2 4 Q-2 .8 1 1 Q3 1 3 4 V9 L7 10 Q10 11 8 15 L6 18 H-2Z','#d3e7f0');
        fill('M-4 17 L8 16 L7 20 Q1 23 -5 21Z','#26323e');
        g.restore();
    }

    function taikyokuPosition(g) {
        // 大局将棋中央对阵的局部，沿用房间中的木质五边形驹。
        const rows = [
            '歩兵 飛将 竪豹 獅鷹 大将 狛犬 酔象 王将 太子 鉤行 歩兵',
            '角行 歩兵 - 角鷹 - 猛龍 - 竪馬 獅子 - 歩兵',
            '犬 - 犬 - 奔王 - 天狗 - 仲人 歩兵 -',
            '歩兵 歩兵 - 獅子 - 龍王 - 奔鷲 - 猛虎 歩兵',
            '竪豹 角行 盲虎 飛龍 太子 王将 香車 副将 歩兵 横行 鳳凰'
        ];
        g.strokeStyle = ink;
        g.lineWidth = 1.6;
        for (let i=-6; i<=6; i++) {
            g.beginPath();
            g.moveTo(i*55-27.5,-300); g.lineTo(i*55-27.5,300);
            g.moveTo(-300,i*60-30); g.lineTo(300,i*60-30);
            g.stroke();
        }
        rows.forEach((line,r) => line.split(' ').forEach((name,c) => {
            if (name === '-') return;
            g.save();
            g.translate((c-5)*55,(r-2)*60);
            const down = r < 2 || (r === 2 && c >= 6);
            if (down) g.rotate(Math.PI);
            const wood = g.createLinearGradient(0,-24,0,24);
            wood.addColorStop(0,down ? '#e7b574' : '#fff0cc');
            wood.addColorStop(1,down ? '#fff0cc' : '#e7b574');
            g.beginPath();
            g.moveTo(0,-25); g.lineTo(18,-14); g.lineTo(22,24); g.lineTo(-22,24); g.lineTo(-18,-14); g.closePath();
            g.shadowColor = '#512b1477'; g.shadowOffsetY = down ? -4 : 4; g.shadowBlur = 4;
            g.fillStyle = wood; g.fill();
            g.shadowColor = 'transparent';
            g.lineWidth = 1; g.strokeStyle = '#9c6535'; g.stroke();
            g.fillStyle = '#2e2017'; g.textAlign = 'center'; g.textBaseline = 'middle';
            g.font = 'bold 20px "Yu Mincho",serif';
            [...name].forEach((ch,i) => g.fillText(ch,0,2 + (i-(name.length-1)/2)*20));
            g.restore();
        }));
    }


    function drawPosition(g, atlas, id, seed) {
        const rand = randomSequence(seed);
        const compact = id==='skip-adjacency-weiqi' || id==='symmetry-weiqi';
        const step = id.startsWith('rotation-') ? 52 : compact ? 54 : id==='match-wuziqi' ? 60 : 71;
        const rowHeight = step * Math.sqrt(3) / 2;
        const line = (x,y,u,v) => { g.moveTo(x,y); g.lineTo(u,v); };
        function disk(x,y,r,fill) {
            g.beginPath();
            g.arc(x,y,r,0,tau);
            if (fill) { g.fillStyle = fill; g.fill(); }
            else g.stroke();
        }
        function label(value,x,y,color,size = 26) {
            g.fillStyle = color;
            g.font = 'bold ' + size + 'px Arial';
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText(value,x,y+1);
        }
        g.lineWidth = 2.2;
        g.strokeStyle = ink;
        const tilt = cardTilt(seed);
        if (id.startsWith('torus-')) return torus(g,atlas,id,tilt);
        // 保证四个漂移方向和五连两端在横幅裁切后仍然可见。
        const angle = id.startsWith('drift-') ? tilt*.45 : id==='match-wuziqi' ? tilt*.60 : tilt;
        g.rotate(angle);
        if (id==='random-xiangqi') {
            g.beginPath();
            for (let i=-4;i<=4;i++) {
                line(i*step,-300,i*step,300);
                line(-300,i*step,300,i*step);
            }
            g.stroke();
            for (const [c,r,name,red,up] of [
                [-3,0,'风',1],[-2,-1,'山',0],[-2,1,'月',1],[-1,0,'星',1,1],
                [0,-1,'王',0],[0,1,'云',1],[1,0,'月',0],[2,-1,'星',0],[2,1,'王',1],[3,0,'山',1]
            ]) {
                const x=c*step, y=r*step, color=red?'#932c13':'#222';
                g.save();
                g.shadowColor='#381d0b66'; g.shadowBlur=8; g.shadowOffsetY=5;
                disk(x,y,30,'#c29864');
                g.shadowColor='transparent';
                disk(x,y-4,27,'#fbdea5');
                g.strokeStyle=color; g.lineWidth=1.7;
                disk(x,y-4,22);
                if (up) disk(x,y-4,25);
                g.fillStyle=color;
                g.font='500 31px "LXGW WenKai GB", KaiTi, serif';
                g.textAlign='center'; g.textBaseline='alphabetic';
                const m=g.measureText(name);
                g.fillText(name, x+(m.actualBoundingBoxLeft-m.actualBoundingBoxRight)/2,
                    y-4+(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2);
                g.restore();
            }
            return;
        }
        if (id==='taikyoku-shogi') return taikyokuPosition(g);
        if (compact) g.translate(0,-11);
        if (id.startsWith('magnetism-')) g.translate(tilt < 0 ? -22 : 14,12);
        if (id.startsWith('rotation-')) return rotation(g,atlas,id==='rotation-wuziqi',step);
        if (id==='drift-weiqi' || id==='drift-wuziqi') return drift(g,atlas,id==='drift-wuziqi');
        if (id==='front-back-weiqi') return doubleSided(g,atlas);
        if (id==='twisted-space-weiqi') return twistedSpace(g,atlas,label);
        if (id==='sudoku-weiqi') return sudoku(g,atlas,label);
        if (id === 'large-small-circle-weiqi') {
            const r = 88, small = r / (1 + Math.SQRT2), d = r - small;
            for (let i=-2; i<=2; i++) for (let j=-1; j<=1; j++) {
                const x = i*2*r, y = j*2*r;
                disk(x,y,r);
                for (const sign of [-1,1]) {
                    disk(x+d*sign,y,small);
                    disk(x,y+d*sign,small);
                }
            }
            for (const [x,y,c] of [[-r,0,'w'],[-d/2,d/2,'b'],[d/2,-d/2,'w'],[r,0,'b'],[2*r-d/2,d/2,'w'],[-2*r+d/2,-d/2,'b']]) {
                stone(g,atlas,c,x,y,d);
            }
            return;
        }
        if (id === 'nogrid-weiqi' || id === 'coin-weiqi') {
            const coin = id === 'coin-weiqi';
            const coords = coin ? [[-2,0],[-1,0],[-.5,-.866],[0,0],[1,0],[1.5,.866],[2,0],[.5,-.866]] :
                [[-2.3,.3],[-1.24,-.48],[-.2,-.1],[.9,-.85],[.95,.32],[2,-.15],[-.85,.87]];
            if (coin) {
                for (let x=-4;x<=4;x++) for (let y=-2;y<=2;y++) disk(x*78,y*78,1.8,'#b08e60');
            }
            coords.forEach(([x,y],i)=>{
                if (!coin) return stone(g,atlas,i%2?'w':'b',x*78,y*78,79);
                const gradient=g.createRadialGradient(x*78-10,y*78-12,6,x*78,y*78,39);
                const colors=i%2 ? ['#fff','#f0efeb','#bfbcb4'] : ['#575757','#242424','#101010'];
                colors.forEach((color,k)=>gradient.addColorStop([0,.6,1][k],color));
                g.shadowColor='#0006';
                g.shadowBlur=4;
                g.shadowOffsetY=2;
                disk(x*78,y*78,39,gradient);
            });
            return;
        }
        if (id === 'super-24' || id === 'guess-number') {
            const chars = id === 'super-24' ? ['3','8','8','3'] : ['5','?','2','?'];
            chars.forEach((ch,i)=>{
                const x = (i - (chars.length-1)/2)*90;
                g.fillStyle = '#fffdf1';
                g.beginPath(); g.roundRect(x-39,-53,78,106,10); g.fill();
                label(ch,x,0,i%2?'#994331':ink,46);
            });
            return;
        }
        const tri = ['non-rectangular-weiqi','triangle-wuziqi','triangle-reversi','sternhalma'].includes(id);
        const cell = ['weight-weiqi','white-cell-weiqi','wxd','reversi','neutron','ataxx','neutreeko',
            'lines-of-action','wudao','neighbours','pairing','halma','fog-halma','versus-minesweeper','speed-minesweeper'].includes(id);
        const directed = id === 'directed-weiqi' || id === 'ggzqq-weiqi';
        if (tri) {
            g.beginPath();
            for (let i=-6;i<=6;i++) {
                line(-360,i*rowHeight,360,i*rowHeight);
                for (const dx of [step,-step]) line(i*step-2*dx,-4*rowHeight,i*step+2*dx,4*rowHeight);
            }
            g.stroke();
        } else {
            g.save();
            if (cell) g.translate(-step/2,-step/2);
            g.beginPath();
            for (let i=-5;i<=5;i++) for (let j=-5;j<=5;j++) {
                for (const vertical of [false,true]) {
                    const x = i*step, y = j*step, dx = vertical?0:step, dy = vertical?step:0;
                    if (id === 'broken-line-weiqi' && (vertical ? (i+2*j)%4===1 : (2*i+j)%4===0)) continue;
                    if (directed && rand()<.38) {
                        // 有向围棋的 90° 箭头画到箭尖即止，另一半不画格线。
                        const rev = rand()<.5;
                        const u = rev?-dx:dx, v = rev?-dy:dy;
                        const a = x+dx/2, b = y+dy/2, k = Math.hypot(.108,.13)*1.2/Math.SQRT2;
                        const tx = a+u*k/2, ty = b+v*k/2;
                        line(a-u/2,b-v/2,tx,ty);
                        line(tx-(u+v)*k,ty+(u-v)*k,tx,ty);
                        g.lineTo(tx+(v-u)*k,ty-(v+u)*k);
                    } else line(x,y,x+dx,y+dy);
                }
            }
            g.stroke();
            g.restore();
        }
        if (id==='symmetry-weiqi') {
            g.save();
            g.strokeStyle = '#fff';
            g.lineWidth = 5;
            g.shadowColor = '#333';
            g.shadowBlur = 4;
            g.shadowOffsetY = 1;
            g.beginPath();
            line(-3*step,-3*step,3*step,3*step);
            g.stroke();
            g.restore();
        }
        if (id.startsWith('magnetism-')) return magnetism(g,atlas,id==='magnetism-wuziqi');
        const layout = layouts[id];
        const centerRow = id==='traitor-weiqi' ? 2 : 1;
        const cells = [];
        for (let j=-2;j<=2;j++) for (let i=-4;i<=4;i++) {
            const x = (i+(tri && j%2 ? .5 : 0))*step, y = j*(tri?rowHeight:step);
            const value = id.endsWith('schulte-grid') ? 1 + ((j+2)*9+i+4)*17%81 : 1+Math.floor(rand()*81);
            if (id === 'white-cell-weiqi') {
                if (value%3===0) {
                    g.fillStyle = 'rgba(64,43,29,.45)';
                    g.fillRect(x-35,y-35,70,70);
                } else if (value%3===1) {
                    g.save();
                    g.strokeStyle='rgba(64,43,29,.54)';
                    g.beginPath();
                    for (let t=-24;t<=24;t+=16) line(x+t-8,y+20,x+t+8,y-20);
                    g.stroke();g.restore();
                }
            }
            if (id === 'weight-weiqi' || id === 'wxd') {
                if (value>60) {
                    g.fillStyle='rgba(208,144,64,.8)';
                    g.fillRect(x-34,y-34,68,68);
                }
            }
            if (id.endsWith('minesweeper')) {
                if (value%3===0) {
                    g.fillStyle = '#436d5866';
                    g.fillRect(x-33,y-33,66,66);
                } else label(value%3,x,y,value%3===1?'#315b93':'#286845',34);
                continue;
            }
            let c = layout ? layout[j+centerRow]?.[i+3] : rand()<.48 ? (rand()<.5?'b':'w') : '.';
            if (id==='reversi-weiqi' && j===-2) c = 'b';
            if (id==='wxd') c = wxdStones[j+1]?.[i+2] ?? c;
            if (id==='non-rectangular-weiqi' && i===-2 && j===-1) continue;
            if (id.endsWith('schulte-grid')) c = value%2 ? 'b':'w';
            if (c && c!=='.') cells.push({c,x,y,value});
            else if (id==='weight-weiqi' || id==='wxd') label(value,x,y,ink,25);
        }
        for (const {c,x,y,value} of cells) {
            if (c === 'X') {
                forbiddenStamp ??= createForbiddenStamp();
                const size = step * .704;
                g.drawImage(forbiddenStamp,x-size/2,y-size/2,size,size);
                continue;
            }
            if (c === '*') {
                const half = step * .18;
                g.fillStyle = 'rgba(255,255,255,.7)';
                g.fillRect(x-half,y-half,half*2,half*2);
                continue;
            }
            if (id==='guess-wuziqi' && (c==='g' || c==='r')) {
                g.fillStyle = c==='g' ? '#00a040b3' : '#c00000b3';
                g.fillRect(x-13,y-13,26,26);
                continue;
            }
            if (id==='random-colour-wuziqi') {
                const hue = value*31%360;
                const grad = g.createRadialGradient(x-10,y-10,6,x,y,36);
                grad.addColorStop(0,'hsl('+hue+' 62% 72%)');
                grad.addColorStop(1,'hsl('+hue+' 55% 36%)');
                disk(x,y,31,grad);
                continue;
            }
            if (c==='w' && (id==='sonar-weiqi' || (id==='invisible-stone-weiqi' && !y && Math.abs(x)===step))) {
                g.globalAlpha=.58;
            }
            stone(g,atlas,c,x,y,step,directed && (id !== 'ggzqq-weiqi' || c === 'w'));
            g.globalAlpha=1;
            if ((id==='fotte-weiqi' && !y && c==='b') ||
                (id==='mutual-wuziqi' && y===0 && (x===0 || x===step)) ||
                (id==='skip-adjacency-weiqi' && x===-step && y===0) ||
                (id==='symmetry-weiqi' && ((x===0 && y===step) || (x===step && y===0)))) {
                g.fillStyle=c==='w' ? '#222' : '#fff';
                g.beginPath();
                g.moveTo(x,y);
                g.lineTo(x+step*.352,y);
                g.lineTo(x,y+step*.352);
                g.fill();
            }
            if ((id==='zeroliberty-weiqi' && x===0 && y===0 && c==='b') ||
                (id==='match-wuziqi' && y===0 && c==='b')) {
                g.strokeStyle = '#d62828';
                g.lineWidth = step * .055;
                disk(x,y,step * .44 + 1);
            }
            if (id==='translocation-weiqi' && !y && (!x || x===step)) {
                g.strokeStyle = x ? '#0099ff' : '#ff9900';
                g.lineWidth=4;
                disk(x,y,34);
            }
            if (id==='instability-weiqi' && !y && x>=0) {
                g.strokeStyle = x ? '#ff0000' : '#ff9900';
                g.lineWidth=3;
                disk(x,y,30);
                label(x?3:6,x,y,g.strokeStyle);
            }
            if (['radar-weiqi','random-instability-wuziqi','various-liberty-weiqi'].includes(id)) {
                const max=id==='random-instability-wuziqi'?15:4;
                label(value%max+1,x-11,y-11,c==='b'?'white':ink,22);
            }
            if (['weight-weiqi','wxd','schulte-grid','versus-schulte-grid'].includes(id)) {
                label(value,x,y,c==='b'?'white':ink);
            }
        }
        if (id==='traitor-weiqi') drawTraitorMark(g, angle);
        if (id==='dots-and-boxes') {
            const marker = new Path2D('M0 -404 Q50 -404 67 -340 121 -121 340 -67 404 -50 404 0 Q404 50 340 67 121 121 67 340 50 404 0 404 Q-50 404 -67 340 -121 121 -340 67 -404 50 -404 0 Q-404 -50 -340 -67 -121 -121 -67 -340 -50 -404 0 -404 Z');
            for (const [x,y,c] of [[-1.5,-.5,ink],[-.5,-.5,'white'],[.5,-.5,'white'],[-.5,.5,ink],[.5,.5,ink]]) {
                g.save();
                g.translate(x*step,y*step);
                g.scale(step/2000,step/2000);
                g.fillStyle=c;
                g.fill(marker);
                g.restore();
            }
        }
        if (id==='point-integration-weiqi') {
            g.rotate(-tilt);
            integration(g,label);
        }
    }

    async function paint(canvas) {
        const id = canvas.parentElement.dataset.gameId;
        if (id.startsWith('fog-')) await import('./fog.js');
        const index = boards.indexOf(id);
        const sheet = index >= 0 ? await (snapshots ||= image('lobby-boards.webp?v=5')) : null;
        const gavel = id === 'bidding-weiqi' ? (biddingGavel ||= image('maple-gavel.webp')) : null;
        const [atlas,wood] = sheet ? [] : await materials();
        const hammer = gavel && await gavel;
        if (!canvas.clientWidth || (!atlas && !sheet)) return;
        canvas.width = sheet ? sheet.naturalWidth/3 : 470;
        canvas.height = sheet ? sheet.naturalHeight/7 : 200;
        const g = canvas.getContext('2d');
        if (sheet) {
            const {width:w,height:h}=canvas;
            g.drawImage(sheet,index%3*w,Math.floor(index/3)*h,w,h,0,0,w,h);
        } else {
            const seed = Array.from(id).reduce((n,ch) => (31*n+ch.charCodeAt(0))%2147483647, 17);
            g.fillStyle = id === 'torus-weiqi' ? '#b4d6c4' : backgrounds[seed%backgrounds.length];
            g.fillRect(0,0,470,200);
            if (wood) {
                g.globalCompositeOperation = 'luminosity';
                g.globalAlpha = .67;
                g.drawImage(wood,0,0);
                g.globalAlpha = 1;
                g.globalCompositeOperation = 'source-over';
            }
            g.translate(235,100);
            g.imageSmoothingQuality = 'high';
            drawPosition(g, atlas, id, seed);
            if (hammer) {
                g.setTransform(1,0,0,1,0,0);
                g.shadowColor = '#321c126b';
                g.shadowBlur = 8;
                g.shadowOffsetX = 1.5;
                g.shadowOffsetY = 6;
                g.drawImage(hammer,0,0);
            }
        }
        if (id.startsWith('fog-')) mist(g, id);
    }

    // 只为可见区附近的插画分配位图。离开后释放，整页浏览不累积百余张画布。
    const observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
            const canvas = entry.target;
            if (entry.isIntersecting && canvas.clientWidth) paint(canvas);
            else if (canvas.width) canvas.width = 0;
        }
    }, {rootMargin: '220px 0px'});
    document.querySelectorAll('.game-art').forEach(canvas => observer.observe(canvas));

    const hero = document.getElementById('landscape');
    const logo = document.querySelector('.brand-emblem');
    const drawBanner = () => landscape(hero,logo);
    window.addEventListener('qiThemeChanged', drawBanner);
    new ResizeObserver(drawBanner).observe(hero);
    if (!logo.complete) logo.addEventListener('load',drawBanner,{once:true});
})();
