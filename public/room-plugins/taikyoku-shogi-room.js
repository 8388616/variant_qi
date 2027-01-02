// 大局将棋。浏览器与服务端共用棋种表和走法，只有浏览器会挂载房间。
(function () {
'use strict';

/*
 * Piece data and starting position adapted from
 * https://github.com/taikyoku-shogi/taikyoku-shogi.github.io
 * src/assets/{pieces.csv,initial.tsfen} @ d03f863
 * MIT License
 *
 * Copyright (c) 2025 taikyoku-shogi
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
const R = (() => {
    const BOARD_W = 36, BOARD_H = 36;
    const backRanks = [
        'IC TS RR W FD LME T BC RH FDM ED CDV FDE FK RS LG GLG K CP GLG RIG RS FK FDE WDV ED FDM RH BC T RME FD W RR WT IC',
        'RVC WE TD FSW FWO RDM FOD MS RP RSR SSP GD RTG RBE BD SWR SVG NK DE SVG GOG NS RBE RTG GD SSP RSR RP MS FOD RDM FWO FSW TD FEL RVC',
        'GCH SD RUS RW AG FLG LTG LDR BO WID FP RBI OK PCK WD FDR COG KM PHM COG FDR WD PCK OK RBI FP WID BO RDR RIT FLG AG RW RUS SD GCH',
        'SVC VB CH PIG CG PG HG OG CST SBO SR GOS L FWC GS FID WDM GG VG WDM FID GS FWC L GOS SR SBO CST OG HG PG CG PIG CH VB SVC',
        'SC CLE AM FCH SW FLC MH VT S LS CLD CPC RC RHS FIO GDR GBI DV DS GBI GDR FIO RHS RC CPC CLD LS S VT MH FLC SW FCH AM CLE SC',
        'WC WF LHD SM PS WO FIL FIE FLD PSR FGO SCR BDG WG FG KR C GT LT HM PH FG WG BDG SCR FGO PSR FLD FIE FIL WO PS SM RHD WF WC',
        'TC VW SO DO FLH FB AB EW WIH FC OM HC WB EB FIS FIW TF PM CM TF FIW FIS SB NB HC OM FC WIH EW AB FB FLH DO SO VW TC',
        'EC BDR EBG H SWO CMK CSW SWW BM BT OC SF BBE OR SQM CS RD LH FE RD CS SQM OR BBE SF OC BT BM SWW CSW CMK SWO H EBG VSP EC',
        'CHS SS VS WIG RG MG FST HS WOG OS EG BOS SG LPS TG BES IG GM GST IG BES TG LPS SG BOS EG OS WOG HS FST MG RG WIG VS SS CHS',
        'LC SMK VM FLO LBS VP VH CAS DH DK SWS HHW FLE SPS VL FIT CBS LD RDG CBS FIT VL SPS FLE HHW SWS DK DH CAS VH VP LBS FLO VM SMK RCH',
        'P P P P P P P P P P P P P P P P P P P P P P P P P P P P P P P P P P P P',
        '. . . . . D . . . . GB . . . D . . . . . . D . . . GB . . . . D . . . . .',
    ];
    // 代号、棋面、基本走法（Betza）、升变。特殊走法在下方单列。
    const pieces = new Map();
    const rows = `K 王将 Q2 -
CP 太子 K K
GG 大将  -
GLG 金将 WfF FCH
FCH 飛車 R DK
RIG 右将 lFvWlW RA
RA 右軍 KrQ -
LG 左将 rFvWrW LA
LA 左軍 KlQ -
RS 後旗 B2R CST
CST 中旗 B3R FST
FK 奔王 Q GG
FDE 奔獏 vQsR5 FK
WDV 鳩槃 R2BG -
CDV 鳩盤 R2B -
ED 地龍 fFbWfR2bB RDM
RDM 雨龍 WbsRFbB GDR
FDM 奔鬼 BvR5sR FK
RH 走馬 bWbAfQ FDM
BC 獣曹 B2fsR2 BO
BO 獣吏 B3sR2fR3 BB
T 天狗 B -
RME 右山鷲 RrAblB2fBbrB FLE
FLE 飛鷲 QfA GE
LME 左山鷲 RlAfBblBbrB2 FLE
FD 火鬼 vR2sQ FF
FF 奔火 sQvR5 -
W 鯨鯢 vRbB GWH
GWH 大鯨 BvR -
RR 走兎 bKfQ TF
TF 隠狐 BAGvRvDvH MC
WT 白虎 vR2sRflB DTG
DTG 神虎 bR2fsRflB -
TS 玄武 KfrBblB DT
DT 神亀 KfrBbB -
IC 香車 fR WF
WF 白駒 vRfB GF
RVC 反車 vR W
FEL 香象 Q2 EK
EK 象王 R2B -
WE 白象 Q2 EK
TD 山鳩 fB5bsW GD
GD 大鳩 R3B WDV
FSW 飛燕 bWfB FCH
FWO 禽吏 B3fsR2 F
F 禽鳥 BbR2sR3fR -
GDR 大龍 BvR3 AD
FOD 森鬼 fsR3fBbR TR
TR 雷走 bsR4fQ -
MS 山鹿 fB3fWsR2bR4 GS
GS 大鹿 RfAbB2 FSG
RP 走狗 WvR FL
FL 奔豹 BvR -
RSR 走蛇 WvR FSR
FSR 奔蛇 vRbB -
SSP 横蛇 bWfR3sR GSH
GSH 大鱗 RbB2fB5 -
RTG 走虎 vRsR2 FT
FT 奔虎 BbsR -
RBE 走熊 vRsR2 FBE
FBE 奔熊 BvR -
NS 夜叉 fFbWsR3 HT
HT 四天 Q4 -
BD 羅刹 fB3bsW HT
GOG 金剛 R3 HT
SWR 力士 B3 HT
SVG 銀将 FfW VM
VM 竪行 WvR FLO
DE 酔象 fsK CP
NK 近王 fsK FST
FST 前旗 B3R GST
GCH 金車 FsR2vR PP
PP 遊䳇 bB2fB3sR5vR -
SD 横龍 fsR RUD
RUD 走龍 fsQbR5 -
RUS 走鹿 bR2sRfB FSG
FSG 奔鹿 Q -
RW 走狼 fWfBsR FW
FW 奔狼 fBfsR -
AG 角将  RAD
RAD 霖鬼 fR3sR2bB2bRfB -
FLG 飛将  FCR
FCR 飛鰐 bB2fB3 -
RIT 右虎 FlQ WT
LTG 左虎 FrQ TS
RDR 右龍 rR2lQ BDR
BDR 青龍 sR2vRfrB DD
LDR 左龍 lR2rQ VSP
VSP 朱雀 KflBbrB DSP
BB 獣鳥 BbR2sR3fR -
WID 風龍 FfBbrBsR FRD
FRD 奔龍 BbsR -
FP 奔狗 FsR2vRfB FDG
FDG 奔犬 sR2bB2vRfB -
RBI 行鳥 FsWfW2 FDM
OK 古鵄 B2sW T
PCK 孔雀 bB2fB T
WD 水龍 RfB2bB4 PHM
PHM 鳳師 vQfGsR3 -
FDR 火龍 RbB2fB4 KM
KM 麟師 vQvHsR3 -
COG 銅将 vWfF SM
SM 横行 WsR FBO
SVC 銀車 bFfB2vR GW
GW 鴻翼 FsW3vWW -
VB 竪熊 bWsR2fR FBE
CH 桂馬 ffN SS
SS 横兵 bWfR2sR WO
PIG 豚将 bR2fB4 FPI
FPI 奔豚 FsR2vRfB -
CG 鶏将 bFfR4 FRC
FRC 奔鶏 sR2bB2vRfB -
PG 狗将 bFfR4 FP
HG 馬将 fFbWfR3 FH
FH 奔馬 FsR2vRfB -
OG 牛将 fFbWfR3 FRO
FRO 奔牛 FsR2vRfB -
SBO 横猪 KsR FBO
FBO 奔猪 WfsRfB -
SR 銀兎 fB2bB W
GOS 金鹿 fBbB2 WF
L 獅子 KDAN FFI
FFI 奮迅 Q3DAN -
FWC 禽曹 B3fsR3 FWO
FID 猛龍 W2 GDR
WDM 林鬼 sR2bB2vRfB SP
SP 石鵬 BsR5 -
VG 副将 D GG
SC 石車 fFsR2vR WH
WH 歩䳲 sR2fB2vR -
CLE 雲鷲 sWfF3vWW SE
SE 勁鷲 Q -
AM 角行 B DH
DH 龍馬 WB HHW
DK 龍王 RF FLE
SW 横狼 flFbrFsR FW
FLC 飛猫 bWbFfsHfG FCH
MH 山鷹 fDbB2RfB HHW
HHW 角鷹 QfD GH
VT 竪虎 fRbR2 FT
S 兵士 R CV
CV 騎士 RfB -
LS 小旗 RfB2bF RS
CLD 雲龍 BWbR GDR
CPC 銅車 fB3vR CE
CE 銅象 KvR -
RC 走車 R CAC
CAC 炮車 WfBvR -
RHS 羊兵 bWfB TGS
TGS 虎兵 bWfR2fB -
FIO 猛牛 vWfB FLO
FLO 飛牛 BvR FO
AD 元龍 B -
GBI 金翅 bF3sbW3vR FBI
FBI 奔翅 RbB3 -
DS 無明 WfrFbF BS
BS 法性 QDAN -
DV 提婆 WflFbF KT
KT 教王  -
WC 木車 flFbrFvR WST
WST 風鼈 fB2vR -
GF 大駒 sR2vRfB -
LHD 左𠵇犬 bWfR LED
LED 左犬 bWfRbrB -
RHD 右𠵇犬 bWfR RID
RID 右犬 bWfRblB -
PS 踊鹿 vWsW2fF SQM
SQM 方行 R STC
WO 水牛 vR2sQ GDE
GDE 大獏 QsH -
FIL 猛豹 vK AM
FIE 猛鷲 B2fsW FLE
FLD 飛龍 A DK
PSR 毒蛇 sfW2bW1fF HM
HM 鉤行 R -
FGO 鳫飛 vWfF SWW
SWW 燕羽 WsR GSW
SCR 烏行 fWbF FHW
FHW 飛鷹 BfW -
BDG 盲犬 fFbsW FIS
FIS 猛鹿 FfW RSB
WG 水将 fB3vW VG
FG 火将 fFvR3 GG
PH 鳳凰 WA GBI
KR 麒麟 FvWsD GBI
LT 小亀 vQsR2vD TT
TT 宝亀 QD -
GT 大亀 vQvHsR3 ST
ST 霊亀 QH -
C 摩羯 B HM
TC 瓦車 frFblFvR RT
RT 走瓦 vRsR2 -
VW 竪狼 sWbR3fR RW
SO 横牛 frFblFsR FLO
DO 驢馬 R2 CDV
FLH 馬麟 B2 FK
FB 猛熊 fB2fsW GBE
GBE 大熊 WfQ -
AB 嗔猪 sK FBO
EW 悪狼 fFfsW PW
PW 毒狼 K -
WIH 風馬 fFbR2fR HH
HH 天馬 vNfR -
FC 鶏飛 sWfF RHW
RHW 延鷹 fFsWfR -
OM 古猿 FbW MW
MW 山母 BbR -
HC 淮鶏 fFbsW WS
WS 仙鷦 fBsbR -
NB 北狄 vWsW2fF WDV
SB 南蛮 vWsW2fF GBI
WB 西戎 sWvW2fF LD
LD 狛犬 QHG GEL
EB 東夷 sWvW2fF L
RSB 行猪 fsK -
FIW 猛狼 WfF BE
BE 熊眼 K -
MC 山鶻 QDAHGXY -
CM 中師 sR3bB3vDfAvRfB -
PM 鵬師 fGbB5fBsR5vR -
EC 土車 WvR RB
RB 芦鳥 sR2bB2vR -
DSP 神雀 WfrFflBbB -
DD 神龍 lR2vrRfrB -
EBG 変狸 R2 CDV
H 騎兵 sR2vRfB CV
SWO 鴟行 fWbF CLE
CMK 登猿 vWfF FIS
CSW 猫刀 F DH
GSW 燕行 R -
BM 盲猿 sK FLS
FLS 飛鹿 KvR -
BT 盲虎 FbWsW FLS
OC 牛車 fR PO
PO 歬牛 FvR -
SF 横飛 FsR SD
BBE 盲熊 sK FLS
OR 老鼠 fWbF MB
MB 古時鳥 vRfB -
STC 強車 RfB -
CS 蟠蛇 vWbF CD
CD 蟠龍 vRbB -
RD 臥龍 W GDR
FE 奔鷲 QDAHGfY -
LH 獅鷹 WBDAN -
CHS 車兵 sR2vQ HTK
HTK 四天王 QDA -
VS 竪兵 bWsR2fR CHS
WIG 風将 fFbWfR3 FWI
FWI 暴風 vQW -
RG 川将 fFbWfR3 HR
HR 淮川 WsQ -
MG 山将 fB3vW MT
MT 泰山 BfsR5 -
GST 大旗 RbB3fB -
HS 馬兵 bWsR3fQ RH
WOG 木将 fB2 WE
OS 牛兵 bWsR3fQ RO
RO 走牛 bR2fsRfB -
EG 土将 vW WE
BOS 猪兵 bWsR2fQ RBO
RBO 走猪 WvR -
SG 石将 fF WE
LPS 豹兵 bWsR2fQ RL
RL 走豹 fBfsR -
TG 瓦将 bWfF WE
BES 熊兵 bWsR2fQ STB
STB 強熊 bR2fsQ -
IG 鉄将 fWfF WE
GM 大師 fGfHbB5sR5fBvR -
RCH 右車 rWfRflBbrB RIC
RIC 右鉄車 rWbBflB -
LC 左車 lWfRfrBblB LIC
LIC 左鉄車 lWbBfrB -
SMK 横猿 bWfFsR SS
FO 火牛 vQW -
LBS 弩兵 bWsR2fRfB5 LBG
LBG 弩将 fBvRsR5 -
VP 竪狗 bFbWfR LK
LK 豹王 Q5 -
VH 竪馬 fFbWfR DH
CAS 炮兵 fB5bWsR3fR7 CAG
CAG 炮将 bR2sR3fQ -
SWS 刀兵 bWfF SWG
SWG 刀将 bWfQ3 -
GH 大鷹 QfD -
GE 大鷲 QfA -
SPS 鎗兵 WfR SPG
SPG 鎗将 bR2sR3fR -
VL 竪豹 WfFfR GL
GL 大豹 bWsR2fRfB3 -
FIT 猛虎 fR GTG
GTG 大虎 WbsR -
CBS 弓兵 fB3bWsR3fR5 CBG
CBG 弓将 bR2sR3fRfB5 -
RDG 吼犬 HfGRbB3fB LD
GEL 大象 fB3 -
D 犬 fWfF MUG
MUG 雜将 vRfB -
GB 仲人 vW DE
P 歩兵 fW GLG`;
    // 坐标按先手视角写为 [向前,向右]，后手将两个分量同时取反。
    const dirs = [[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
    const knights = [[2,1],[2,-1],[-2,1],[-2,-1],[1,2],[1,-2],[-1,2],[-1,-2]];
    const ranks = { K:4, CP:4, GG:3, VG:2, AG:1, FLG:1, FCR:1, FID:1 };
    const sweep = { GG:'Q', VG:'B', AG:'B', FLG:'R', FCR:'R', FID:'B' };
    const bends = { T:'B', C:'B', HM:'R', PCK:'fB' };
    const twoSteps = new Set(['L','LH','FFI','BS','FE']);
    const vaults = { AD:[0,4], GBI:[1,7], FBI:[1,7], KT:[0,1,2,3,4,5,6,7], GEL:[0,2,3,4,5,6] };
    // 跳至指定距离后，可沿原方向继续行走。鳩槃最多续走两格。
    const runningJumps = { WDV:'G', TF:'AGvDvH', RAD:'fA', MC:'DAHGXY', FE:'DAHGfY',
        HTK:'DA', GH:'fD', GE:'fA' };

    function directions(mod, atom) {
        if (atom === 'N') return knights.filter(([r]) => !mod || (mod === 'ff' ? r === 2 : Math.abs(r) === 2));
        return dirs.filter(([r,c]) => {
            if (r && c) {
                if ('WRDHX'.includes(atom)) return false;
                return !mod || /[vs]/.test(mod) || mod === (r > 0 ? 'f' : 'b') ||
                    mod === (c > 0 ? 'r' : 'l') || mod === (r > 0 ? 'f' : 'b') + (c > 0 ? 'r' : 'l');
            }
            if ('FBAGY'.includes(atom)) return false;
            return !mod || (r ? mod.includes('v') || mod.includes(r > 0 ? 'f' : 'b')
                : mod.includes('s') || mod.includes(c > 0 ? 'r' : 'l'));
        });
    }

    // W/F/K 为直、斜、八向一步，R/B/Q 为对应长走，数字限制距离。
    // D/A、H/G、X/Y 分别跳至直或斜向的第 2、3、4 格，N 为桂马跳。
    function parseMoves(text) {
        const rays = [];
        for (const [,mod,atom,n] of text.matchAll(/([fbrlsv]*)([WFKRBQNDAHGXY])(\d?)/g)) {
            const distance = ({D:2,A:2,H:3,G:3,X:4,Y:4})[atom] || 1;
            const limit = Number(n) || ('RBQ'.includes(atom) ? 35 : distance);
            for (const [dr,dc] of directions(mod,atom)) rays.push({ dr,dc,distance,limit });
        }
        return rays;
    }
    for (const line of rows.split('\n')) {
        const [id,label,notation,promotion] = line.split(' ');
        const rays = parseMoves(notation);
        for (const ray of parseMoves(runningJumps[id] || '')) {
            rays.push({ ...ray, limit: id === 'WDV' ? 5 : 35 });
        }
        for (const ray of parseMoves(sweep[id] || '')) rays.push({ ...ray, sweep:true });
        for (const ray of parseMoves(bends[id] || '')) rays.push({ ...ray, bend:true });
        for (const i of vaults[id] || []) {
            const [dr,dc] = dirs[i];
            rays.push({ dr,dc,distance:1,limit:35,vault:true });
        }
        pieces.set(id, { label, rays, promotion:promotion === '-' ? null : promotion });
    }

    const sideFromSlot = slot => slot === 'player1' ? 'red' : 'black';
    const slotFromSide = side => side === 'red' ? 'player1' : 'player2';
    const oppositeSide = side => side === 'red' ? 'black' : 'red';
    const sideColorChar = side => side === 'red' ? 'r' : 'b';
    const inBounds = (r,c) => Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < 36 && c >= 0 && c < 36;
    const pieceType = p => p.slice(p[1] === '+' ? 2 : 1);
    const pieceLabel = p => p === 'bK' ? '玉将' : pieces.get(pieceType(p)).label;
    const emptyBoard = () => Array.from({length:36}, () => Array(36).fill(''));
    function createInitialBoard() {
        const board = emptyBoard();
        backRanks.forEach((line, r) => line.split(' ').forEach((id, c) => {
            if (id === '.') return;
            board[r][c] = 'r' + id;
            board[35-r][35-c] = 'b' + id;
        }));
        return board;
    }

    // via 为狮子类的第一步格号。直跳和先吃再走即使终点相同也要分别保留。
    function targets(board, fr, fc) {
        const piece = board[fr]?.[fc];
        if (!piece) return [];
        const id = pieceType(piece), sign = piece[0] === 'r' ? 1 : -1;
        const result = new Map();
        function add(row, col, via = null, swept = []) {
            const key = (via === null ? 0 : via + 1) * 1296 + row * 36 + col;
            if (!result.has(key)) result.set(key, { row, col, via, swept });
        }
        for (const ray of pieces.get(id).rays) {
            const dr = sign * ray.dr, dc = sign * ray.dc;
            let jumped = 0, swept = [];
            for (let i = ray.distance; i <= ray.limit; i++) {
                const r = fr + dr*i, c = fc + dc*i;
                if (!inBounds(r,c)) break;
                const hit = board[r][c];
                if (ray.sweep) {
                    if (hit && (ranks[pieceType(hit)] || 0) >= ranks[id]) break;
                    add(r,c,null,swept);
                    if (hit) swept = swept.concat(r*36+c);
                    continue;
                }
                if (!hit || hit[0] !== piece[0]) add(r,c);
                if (hit) {
                    if (ray.vault && jumped++ < 3) continue;
                    break;
                }
                if (ray.bend) {
                    for (const turn of [-1,1]) {
                        const vr = dc*turn, vc = -dr*turn;
                        for (let y = r+vr, x = c+vc; inBounds(y,x); y += vr, x += vc) {
                            const at = board[y][x];
                            if (!at || at[0] !== piece[0]) add(y,x);
                            if (at) break;
                        }
                    }
                }
            }
        }
        if (twoSteps.has(id)) {
            for (const [dr,dc] of dirs) {
                const r = fr+dr, c = fc+dc;
                if (!inBounds(r,c) || board[r][c][0] === piece[0]) continue;
                for (const [vr,vc] of dirs) {
                    const y = r+vr, x = c+vc;
                    const back = y === fr && x === fc;
                    if (!back && (id === 'FE' || !inBounds(y,x) || board[y][x][0] === piece[0])) continue;
                    add(y,x,r*36+c);
                }
            }
        }
        return [...result.values()];
    }

    function hasRoyal(board, side) {
        const ch = sideColorChar(side);
        return board.some(row => row.some(p => p[0] === ch && ranks[pieceType(p)] === 4));
    }

    function play(board, side, move) {
        const { fromRow:fr, fromCol:fc, toRow:tr, toCol:tc, via = null } = move;
        if (!inBounds(fr,fc) || !inBounds(tr,tc) || board[fr][fc][0] !== sideColorChar(side)) return null;
        const target = targets(board,fr,fc).find(t => t.row === tr && t.col === tc && t.via === via);
        if (!target) return null;
        // 只复制变化的行，长棋谱可直接保留每手的棋盘引用。
        const next = board.slice(), changes = [];
        function write(r,c,p) {
            if (next[r] === board[r]) next[r] = board[r].slice();
            changes.push([r,c,next[r][c]]);
            next[r][c] = p;
        }
        const piece = board[fr][fc];
        const inZone = r => side === 'red' ? r >= 25 : r < 11;
        const promotion = piece[1] !== '+' && pieces.get(pieceType(piece)).promotion;
        const promote = !!promotion && (inZone(tr) || (via !== null && inZone(Math.floor(via/36))));
        const placed = promote ? piece[0] + '+' + promotion : piece;
        write(fr,fc,'');
        for (const pos of target.swept) write(Math.floor(pos/36),pos%36,'');
        if (via !== null) write(Math.floor(via/36),via%36,'');
        write(tr,tc,placed);
        return { board:next, changes, placed, promote };
    }

    return { BOARD_W, BOARD_H, pieces, dirs, twoSteps, ranks, createInitialBoard, emptyBoard, pieceType, pieceLabel,
        sideFromSlot, slotFromSide, sideColorChar, oppositeSide, inBounds, targets, play, hasRoyal };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = R;
    return;
}

window.RoomPlugins = window.RoomPlugins || {};
window.RoomPlugins["taikyoku-shogi"] = {
    shell: {
        "title": "大局将棋",
        "rulesHtml": "双方在 36×36 的棋盘上各有 402 枚棋子。先手先行，之后轮流走一枚棋子。棋尖指向对方。<br /><br /><strong>胜负</strong><br />吃掉对方最后一枚王将（玉将）或太子即获胜。王将和太子都在时，只吃掉其中一枚不能获胜。可以走入受攻击的格子，无须应将。被吃掉的棋子不能再打入。<br /><br /><strong>走子</strong><br />点选棋子可查看名称、升变和可达位置。圆点表示空格，方框表示可吃的棋子。通常不能越子或走到己方棋子所在的格子。<br />王将沿八个方向走一至两格，太子走一格。天狗、摩羯、鉤行、孔雀的部分走法可以中途转一次直角，不能在转弯处吃子。选取终点即可。<br /><br />獅子、獅鷹、奮迅、法性可以连走两步，每步可吃一子。先点相邻格，再点终点。再点一次第一步的格子即停步，点原位可返回。也可以直接跳到两格外。奔鷲可走一步后返回原位。<br /><br />部分棋子能跳过障碍。贯通吃子则会清除沿途和终点的所有低阶棋子，包括己方棋子，不能越过或吃掉同阶、较高阶的棋子。由高到低为王将与太子、大将、副将、飛将与角将及猛龍与飛鰐、其余棋子。<br /><br /><strong>升变</strong><br />对方底部 11 行为升变区。可升变的棋子走入该区会自动升变，棋面改用红字。每枚棋子只能升变一次。酔象升为太子后，也须被吃掉才能判负。<br /><br />",
        "defaultKomiText": "先手先行",
        "boardSizeMin": 36,
        "boardSizeMax": 36,
        "defaultBoardSize": 36,
        "minLib": 1,
        "recordDownloadPrefix": "大局将棋",
        "standardWeiqiMatchTime": true,
        "features": {
            "editBoard": false,
            "xiangqi": true,
            "woodTexture": true,
            "shogi": true,
            "hideBoardSize": true
        }
    },
    mount: function (ctx) {
        var gameType = ctx.gameType;
        var roomId = ctx.roomId;
        var roomPassword = ctx.roomPassword || null;
        var config = ctx.config || {};
        var recordDownloadPrefix = config.recordDownloadPrefix != null ? config.recordDownloadPrefix : "大局将棋";
        var standardWeiqiMatchTime = config.standardWeiqiMatchTime != null ? config.standardWeiqiMatchTime : true;

        (function () {
        const SLOT_UI = {
            player1: { name: '先手', emoji: '▲', continueText: '继续走先手', choiceText: '▲ 先手', youText: '您是先手', absentText: '先手已退出', statusText: '▲ 先手' },
            player2: { name: '后手', emoji: '△', continueText: '继续走后手', choiceText: '△ 后手', youText: '您是后手', absentText: '后手已退出', statusText: '△ 后手' }
        };

        const canvas = document.getElementById('goBoard');
        const BOARD_WIDTH = 600;
        const BOARD_HEIGHT = BOARD_WIDTH;
        const boardCanvas = window.QiSquareWeiqiCanvas;
        const ctx2d = boardCanvas.setupHiDpiCanvas(canvas, BOARD_WIDTH, BOARD_HEIGHT);
        const cellWidth = BOARD_WIDTH / (R.BOARD_W + 1);
        const cellHeight = BOARD_HEIGHT / (R.BOARD_H + 1);
        const offsetX = cellWidth / 2;
        const offsetY = cellHeight / 2;
        const turnDisplay = document.getElementById('turnDisplay');
        const colorStatus = document.getElementById('colorStatus');
        const scoreTitle = document.getElementById('scoreTitle');
        const scoreBoard = document.getElementById('scoreBoard');
        const leadInfo = document.getElementById('leadInfo');
        const isMouseDevice = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

        const ps = {
            board: R.createInitialBoard(),
            viewZoom: 1, viewCenterX: BOARD_WIDTH/2, viewCenterY: BOARD_HEIGHT/2,
            via: null, canContinue: new Set(),
            sideToMove: 'red',
            currentPlayer: 1,
            mySlot: null,
            gameOver: false,
            winner: null,
            lastFrom: null,
            lastTo: null,
            ws: null,
            isMyTurn: false,
            slots: { player1: false, player2: false },
            reconnectTimer: null,
            replayMode: false,
            tryPlayMode: false,
            matchStarted: false,
            matchTime: null,
            selectedRow: -1,
            selectedCol: -1,
            legalTargets: [],
            hoverRow: -1,
            hoverCol: -1,
            moveHistory: [],
            liveViewStep: 0,
            liveFollowLatest: true,
            liveSnapshots: [],
            replaySnapshots: [],
            replayStep: 0,
            replayTotalSteps: 0,
            tryPlayBaseStep: 0,
            tryPlaySnapshots: [],
            tryPlayStep: 0,
            tryPlayTotalSteps: 0,
            tryPlaySide: 'red',
            recordResultText: null,
            waitingScoreConfirm: false,
            iRejected: false,
            showEstimateActive: false,
        };

        function slotOfSide(side) { return R.slotFromSide(side); }

        function clearSelection() {
            hidePieceTip();
            ps.selectedRow = -1;
            ps.selectedCol = -1;
            ps.via = null;
            ps.canContinue.clear();
            ps.hoverRow = ps.hoverCol = -1;
            ps.legalTargets = [];
        }

        function boardFlipped() {
            return !ps.localPlay && ps.mySlot === 'player2';
        }

        function toDisplayCoord(row, col) {
            // 先手在下，后手视角旋转半周。
            let r = row, c = col;
            if (boardFlipped()) { r = R.BOARD_H - 1 - r; c = R.BOARD_W - 1 - c; }
            return { row: R.BOARD_H - 1 - r, col: c };
        }

        function toOriginalCoord(dispRow, dispCol) {
            let r = R.BOARD_H - 1 - dispRow, c = dispCol;
            if (boardFlipped()) { r = R.BOARD_H - 1 - r; c = R.BOARD_W - 1 - c; }
            return { row: r, col: c };
        }

        function squareCenter(dispRow, dispCol) {
            return {
                x: offsetX + (dispCol + 0.5) * cellWidth,
                y: offsetY + (dispRow + 0.5) * cellHeight
            };
        }

        function drawCoordinates() {
            const flipped = boardFlipped();
            boardCanvas.draw.coordLabels(ctx2d, R.BOARD_W, offsetX, cellWidth, (context) => {
                context.font = `bold ${cellWidth * 0.37}px Arial`;
                for (let col = 0; col < R.BOARD_W; col++) {
                    const file = flipped ? col + 1 : R.BOARD_W - col;
                    context.fillText(String(file), squareCenter(0, col).x, offsetY / 2);
                }
                for (let row = 0; row < R.BOARD_H; row++) {
                    const rank = flipped ? R.BOARD_H - row : row + 1;
                    context.fillText(rank, BOARD_WIDTH - offsetX / 2, squareCenter(row, 0).y);
                }
            });
        }

        function refreshLegalTargets() {
            const moves = R.targets(ps.board,ps.selectedRow,ps.selectedCol);
            ps.legalTargets = moves.filter(t => t.via === ps.via);
            ps.canContinue = new Set(moves.filter(t => t.via != null).map(t => t.via));
            if (ps.via != null) {
                ps.legalTargets.push({ row:Math.floor(ps.via/36), col:ps.via%36, via:null });
            }
        }

        // 按该棋子所属方的视角，把实际走法中步数和限制相同的方向合并。
        function directionText(mask) {
            if (mask === 255) return '八个方向';
            const parts = [];
            for (const [bits, label] of [
                [85,'前后左右'], [170,'四个斜向'], [17,'前后'], [68,'左右'],
                [130,'斜前方'], [40,'斜后方'], [1,'正前方'], [16,'正后方'],
                [64,'左方'], [4,'右方'], [128,'左前方'], [2,'右前方'], [32,'左后方'], [8,'右后方']
            ]) {
                if ((mask & bits) !== bits) continue;
                parts.push(label);
                mask &= ~bits;
            }
            return parts.join('、');
        }

        function pieceRules(id) {
            const { rays } = R.pieces.get(id);
            const groups = new Map();
            const knights = rays.filter(r => Math.abs(r.dr) === 2 || Math.abs(r.dc) === 2);
            for (const ray of rays) {
                if (knights.includes(ray)) continue;
                const { dr, dc, distance, limit, bend, sweep, vault } = ray;
                // 同方向有多条走法时，略去已包含在长走或特殊走法中的短走。
                if (!bend && !sweep && !vault && rays.some(other =>
                    other.dr === dr && other.dc === dc && other.distance === distance &&
                    (other.limit > limit || other.bend || other.vault))) continue;

                let action;
                if (sweep) action = '贯通任意格';
                else if (vault) action = '走任意格，可越过最多三枚棋子';
                else if (bend) action = '走任意格，途中可在空格转直角一次，不可越子';
                else if (distance > 1) {
                    action = '跳到第' + distance + '格';
                    if (limit > distance) action += limit === 35 ? '，可沿原方向续走' : '，可沿原方向再走至多' + (limit-distance) + '格';
                } else if (limit === 1) action = '走1格';
                else action = limit === 35 ? '走任意格' : '走1至' + limit + '格';
                const bit = 1 << R.dirs.findIndex(([r,c]) => r === dr && c === dc);
                groups.set(action, (groups.get(action) || 0) | bit);
            }
            const moves = Array.from(groups, ([action, mask]) => directionText(mask) + action + '。');
            if (knights.length === 2) moves.push('向前两格再向左或右一格，直接跳到终点。');
            if (knights.length === 4) moves.push('向前或后两格再向左或右一格，直接跳到终点。');
            if (knights.length === 8) moves.push('可跳日字，横两格纵一格或纵两格横一格。');
            if (R.twoSteps.has(id)) {
                moves.push(id === 'FE' ? '可吃掉相邻的敌子后立即返回原位。' :
                    '可向任意方向连走两步，每步一格，可转向、连续吃子或返回原位。');
            }
            const rules = [moves.length === 1 ? moves[0] :
                '以下走法任选其一。\n' + moves.map((move, i) => String.fromCodePoint(0x2460 + i) + ' ' + move).join('\n')];
            if (rays.some(r => r.distance > 1 && r.limit > r.distance)) {
                rules.push('跳过的棋子保留。跳到空格才能续走，续走不可越子。');
            }
            if (rays.some(r => r.sweep)) {
                const blockers = Object.keys(R.ranks).filter(k => R.ranks[k] >= R.ranks[id])
                    .map(k => k === 'K' ? '王将（玉将）' : R.pieces.get(k).label);
                rules.push('贯通时，' + blockers.join('、') + '不可越过或吃掉，其余棋子无论敌我，沿途全部移除。');
            }
            if (id === 'K' || id === 'CP') rules.push('己方最后一枚王将（玉将）或太子被吃即负。');
            return rules.join('\n');
        }


        // 连走的第一步只在本地预览，提示和绘制必须读取同一枚棋子。
        function displayedPiece(view, row, col) {
            if (view.via != null) {
                if (view.via === row * R.BOARD_W + col) return view.board[view.selectedRow][view.selectedCol];
                if (row === view.selectedRow && col === view.selectedCol) return '';
            }
            return view.board[row]?.[col];
        }

        const pieceTip = document.createElement('div');
        pieceTip.setAttribute('role', 'tooltip');
        pieceTip.style.cssText = [
            'position:fixed', 'z-index:1000', 'pointer-events:none', 'max-width:min(310px, calc(100vw - 16px))',
            'box-sizing:border-box', 'padding:6px 10px', 'border-radius:8px', 'font-size:15px',
            'line-height:1.45', 'font-family:var(--qi-room-font)', 'color:var(--qi-room-ink)',
            'background:var(--qi-room-paper)', 'border:1px solid var(--qi-room-line)',
            'box-shadow:0 3px 12px rgba(0,0,0,.16)'
        ].join(';');
        const tipTitle = document.createElement('div');
        const tipRules = document.createElement('div');
        tipTitle.style.fontWeight = 'bold';
        tipRules.style.cssText = 'white-space:pre-line;font-size:14px;margin-top:3px';
        pieceTip.append(tipTitle, tipRules);
        let tipTimer;
        function hidePieceTip() {
            clearTimeout(tipTimer);
            pieceTip.remove();
        }

        function showPieceTip(row, col) {
            hidePieceTip();
            const p = displayedPiece(QiBoardRoomClient.moveView(ps), row, col);
            if (!p || !canvas.isConnected) return;
            const id = R.pieceType(p);
            const data = R.pieces.get(id);
            let rules = pieceRules(id);
            if (p[1] !== '+') {
                const promotion = data.promotion ? '可升变为' + R.pieces.get(data.promotion).label + '。' : '不可升变。';
                rules += '\n\n' + promotion;
            }
            tipRules.textContent = rules;
            const owner = p[0] === 'r' ? '▲ 先手' : '△ 后手';
            tipTitle.textContent = owner + ' · ' + R.pieceLabel(p);
            document.body.appendChild(pieceTip);

            // 贴近格子上方，顶部空间不足时改放下方，不挡住该格或拦截点击。
            const box = canvas.getBoundingClientRect();
            const display = toDisplayCoord(row, col);
            const center = squareCenter(display.row, display.col);
            const x = box.left + box.width * (0.5 + (center.x-ps.viewCenterX)*ps.viewZoom/BOARD_WIDTH);
            const y = box.top + box.height * (0.5 + (center.y-ps.viewCenterY)*ps.viewZoom/BOARD_HEIGHT);
            const gap = box.height * ps.viewZoom * cellHeight / BOARD_HEIGHT / 2 + 7;
            const { width, height } = pieceTip.getBoundingClientRect();
            const top = y-gap-height >= 8 ? y-gap-height : y+gap;
            pieceTip.style.left = Math.max(8, Math.min(x-width/2, innerWidth-width-8)) + 'px';
            pieceTip.style.top = Math.max(8, Math.min(top, innerHeight-height-8)) + 'px';
            if (!isMouseDevice) tipTimer = setTimeout(hidePieceTip, 4500);
        }

        window.addEventListener('scroll', hidePieceTip, { passive:true });
        window.addEventListener('resize', hidePieceTip);
        window.addEventListener('blur', hidePieceTip);
        canvas.addEventListener('pointerdown', hidePieceTip);

        function playMove(move) {
            const { fromRow,fromCol,toRow,toCol } = move;
            const side = ps.tryPlayMode ? ps.tryPlaySide : ps.sideToMove;
            const next = R.play(ps.board,side,move);
            if (!next) return;
            clearSelection();
            if (ps.tryPlayMode) {
                ps.tryPlaySnapshots.length = ps.tryPlayStep + 1;
                ps.tryPlaySnapshots.push(snapshotFrom(next.board, R.oppositeSide(side),
                    { row:fromRow,col:fromCol }, { row:toRow,col:toCol }));
                ps.tryPlayTotalSteps = ps.tryPlaySnapshots.length - 1;
                setTryPlayStep(ps.tryPlayTotalSteps);
            } else {
                QiBoardRoomClient.sendPreviewMove(ps, drawBoard, move, { board:next.board });
            }
        }

        function handleBoardClick(clientX,clientY) {
            const { row,col } = getRowColFromClient(clientX,clientY);
            const canPlay = ps.tryPlayMode || (ps.isMyTurn && ps.liveFollowLatest && !ps.gameOver && !ps.replayMode);
            const move = selectPoint(row,col,canPlay);
            if (move) playMove(move);
        }

        // 实战、试下和分支编辑以相同的点击顺序确定整手走法。
        function selectPoint(row,col,canPlay) {
            const side = ps.tryPlayMode ? ps.tryPlaySide : ps.sideToMove;
            if (canPlay && ps.board[ps.selectedRow]?.[ps.selectedCol]?.[0] === R.sideColorChar(side)) {
                const hit = ps.legalTargets.find(t => t.row === row && t.col === col);
                if (hit) {
                    const pos = row*36+col;
                    if (ps.via === null && ps.canContinue.has(pos)) {
                        ps.via = pos;
                        refreshLegalTargets();
                        showPieceTip(row,col);
                        drawBoard();
                        return null;
                    }
                    return { type:'move', fromRow:ps.selectedRow, fromCol:ps.selectedCol,
                        toRow:row, toCol:col, via:hit.via };
                }
            }
            const deselect = row === ps.selectedRow && col === ps.selectedCol;
            clearSelection();
            // 观战、复盘和双方非行棋时间也能查阅棋面及可达格。
            if (!deselect && ps.board[row]?.[col]) {
                ps.selectedRow = row;
                ps.selectedCol = col;
                refreshLegalTargets();
                showPieceTip(row,col);
            }
            drawBoard();
        }

        canvas.addEventListener('mousemove', e => {
            if (e.buttons) return;
            const { row, col } = getRowColFromClient(e.clientX, e.clientY);
            if (row === ps.hoverRow && col === ps.hoverCol) return;
            ps.hoverRow = row;
            ps.hoverCol = col;
            hidePieceTip();
            if (displayedPiece(QiBoardRoomClient.moveView(ps), row, col)) {
                tipTimer = setTimeout(() => showPieceTip(row, col), 180);
            }
            if (ps.legalTargets.some(t => t.swept?.length)) drawBoard();
        });
        canvas.addEventListener('mouseleave', () => {
            hidePieceTip();
            ps.hoverRow = ps.hoverCol = -1;
            if (ps.legalTargets.some(t => t.swept?.length)) drawBoard();
        });

        function screenPoint(clientX,clientY) {
            const box = canvas.getBoundingClientRect();
            return { x:(clientX-box.left)*BOARD_WIDTH/box.width, y:(clientY-box.top)*BOARD_HEIGHT/box.height };
        }
        function getRowColFromClient(x,y) {
            const p = screenPoint(x,y);
            const col = Math.floor(((p.x-BOARD_WIDTH/2)/ps.viewZoom + ps.viewCenterX-offsetX)/cellWidth);
            const row = Math.floor(((p.y-BOARD_HEIGHT/2)/ps.viewZoom + ps.viewCenterY-offsetY)/cellHeight);
            return R.inBounds(row,col) ? toOriginalCoord(row,col) : { row:-1,col:-1 };
        }
        const toolbar = document.createElement('div');
        toolbar.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;width:100%';
        document.getElementById('gameActionTools').appendChild(toolbar);
        function tool(label, title, action) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = label;
            btn.title = title;
            btn.setAttribute('aria-label',title);
            btn.onclick = action;
            toolbar.appendChild(btn);
            return btn;
        }
        const minus = tool('−','缩小',() => zoomAt(ps.viewZoom/1.5));
        const reset = tool('100%','恢复全盘',() => zoomAt(1));
        const plus = tool('＋','放大',() => zoomAt(ps.viewZoom*1.5));
        minus.disabled = true;
        let frame = 0;
        function refreshView() {
            hidePieceTip();
            ps.hoverRow = ps.hoverCol = -1;
            const clamp = (v,max) => Math.max(max/(2*ps.viewZoom),Math.min(max-max/(2*ps.viewZoom),v));
            ps.viewCenterX = clamp(ps.viewCenterX,BOARD_WIDTH);
            ps.viewCenterY = clamp(ps.viewCenterY,BOARD_HEIGHT);
            if (!frame) frame = requestAnimationFrame(() => {
                frame = 0;
                reset.textContent = Math.round(100*ps.viewZoom)+'%';
                minus.disabled = ps.viewZoom === 1;
                plus.disabled = ps.viewZoom === 6;
                drawBoard();
            });
        }
        function zoomAt(z,p = {x:BOARD_WIDTH/2,y:BOARD_HEIGHT/2}) {
            const next = Math.min(6,Math.max(1,z));
            ps.viewCenterX += (p.x-BOARD_WIDTH/2)*(1/ps.viewZoom-1/next);
            ps.viewCenterY += (p.y-BOARD_HEIGHT/2)*(1/ps.viewZoom-1/next);
            ps.viewZoom = next;
            refreshView();
        }
        function panBy(dx,dy) {
            ps.viewCenterX -= dx/ps.viewZoom;
            ps.viewCenterY -= dy/ps.viewZoom;
            refreshView();
        }
        boardCanvas.bindBoardMousePan({ canvas, getZoom:() => ps.viewZoom, screenPointFromClient:screenPoint,
            panBy, onActiveChanged:active => { canvas.style.cursor = active ? 'grabbing' : ''; } });
        canvas.addEventListener('wheel',e => {
            e.preventDefault();
            zoomAt(ps.viewZoom*Math.exp(-e.deltaY*0.002),screenPoint(e.clientX,e.clientY));
        },{ passive:false });
        let touch = null;
        function gesture(e) {
            const [a,b] = e.touches;
            if (!a) return null;
            const p = screenPoint(a.clientX,a.clientY);
            if (!b) return p;
            const q = screenPoint(b.clientX,b.clientY);
            return { x:(p.x+q.x)/2, y:(p.y+q.y)/2, distance:Math.hypot(p.x-q.x,p.y-q.y) };
        }
        canvas.style.touchAction = 'none';
        for (const type of ['touchstart','touchend','touchcancel']) {
            canvas.addEventListener(type,e => { touch = gesture(e); },{ passive:true });
        }
        canvas.addEventListener('touchmove',e => {
            const p = gesture(e);
            if (touch && p && (p.distance || ps.viewZoom > 1)) {
                e.preventDefault();
                if (p.distance && touch.distance) zoomAt(ps.viewZoom*p.distance/touch.distance,touch);
                panBy(p.x-touch.x,p.y-touch.y);
            }
            touch = p;
        },{ passive:false });


        function drawGrid() {
            const width = R.BOARD_W * cellWidth;
            const height = R.BOARD_H * cellHeight;
            boardCanvas.draw.grid(ctx2d, R.BOARD_W, offsetX, cellWidth, BOARD_WIDTH, 0.85/ps.viewZoom, (context) => {
                context.rect(offsetX, offsetY, width, height);
                for (let col = 1; col < R.BOARD_W; col++) {
                    const x = offsetX + col * cellWidth;
                    context.moveTo(x, offsetY);
                    context.lineTo(x, offsetY + height);
                }
                for (let row = 1; row < R.BOARD_H; row++) {
                    const y = offsetY + row * cellHeight;
                    context.moveTo(offsetX, y);
                    context.lineTo(offsetX + width, y);
                }
            });

            ctx2d.fillStyle = boardCanvas.GRID_LINE_COLOR;
            for (const row of [6,12,18,24,30]) {
                for (const col of [6,12,18,24,30]) {
                    ctx2d.beginPath();
                    ctx2d.arc(offsetX + col * cellWidth, offsetY + row * cellHeight,
                        cellWidth * 0.043, 0, Math.PI * 2);
                    ctx2d.fill();
                }
            }
        }

        function highlightSquare(point, color) {
            const { row, col } = toDisplayCoord(point.row, point.col);
            ctx2d.fillStyle = color;
            ctx2d.fillRect(offsetX + col * cellWidth, offsetY + row * cellHeight, cellWidth, cellHeight);
        }

        function traceShogiPiece(context, x, y, halfWidth, halfHeight) {
            context.beginPath();
            context.moveTo(x, y - halfHeight);
            context.lineTo(x + halfWidth * 0.79, y - halfHeight * 0.50);
            context.lineTo(x + halfWidth, y + halfHeight);
            context.lineTo(x - halfWidth, y + halfHeight);
            context.lineTo(x - halfWidth * 0.79, y - halfHeight * 0.50);
            context.closePath();
        }

        // 只在大局将棋房间加载。升变前用佑字·朴，升变后用圆笔重绘的正風毛筆。
        const faceFonts = ['QiTaikyokuBoku', 'QiTaikyokuRunning'];
        const fontReady = [false, false];
        function loadPieceFonts() {
            if (!document.fonts || typeof FontFace !== 'function') return;
            ['taikyoku-boku', 'taikyoku-running'].forEach((name, index) => {
                const face = new FontFace(faceFonts[index], 'url(/qi/fonts/' + name + '.woff2) format("woff2")');
                face.load().then(font => {
                    if (!canvas.isConnected) return;
                    document.fonts.add(font);
                    fontReady[index] = true;
                    faces.clear();
                    drawBoard();
                }, () => { /* 加载失败时保留系统字体。 */ });
            });
        }

        // 只补足佑字·朴中偏细的字，避免密集笔画糊在一起。
        const bokuWeights = new Map();
        [
            '元兎南古子孔師延摩方旗暴朱横牛狗狛猿獅羯羽翅走軍迅酔雨雲雷霖馬騎鯢鳫鵄鶏',
            '䳲仲奮婆左戎提教時武淮炮無獏登神翼蛇蛮豹鉄鉤雀香鬼鳩鹿',
            '兵前嗔奔宝後性桂森毒法泰烏狄狐玄盲禽羊虎行車近金鳥𠵇',
            '将歩芦青鴻', '弩', '歬'
        ].forEach((group, i) => {
            for (const ch of group) bokuWeights.set(ch, (i + 1) * 0.2);
        });

        function drawInscription(context, piece, halfWidth, halfHeight) {
            const promoted = piece[1] === '+';
            const index = promoted ? 1 : 0;
            const chars = Array.from(R.pieceLabel(piece));
            const n = chars.length;
            context.fillStyle = promoted ? '#a62e22' : '#251c18';
            context.textAlign = 'center';
            if (!fontReady[index]) {
                const size = halfHeight * (n === 1 ? 1.3 : n === 2 ? 0.91 : 0.60);
                context.font = '600 ' + size + 'px "Yu Mincho", "Hiragino Mincho ProN", "Noto Serif CJK JP", serif';
                context.textBaseline = 'middle';
                chars.forEach((ch,i) => context.fillText(ch, 0, halfHeight*0.10 + (i-(n-1)/2)*size, halfWidth*1.48));
                return;
            }

            // 按实际墨迹居中。上方较窄，越靠近棋底可用宽度越大。
            context.textBaseline = 'alphabetic';
            context.font = '1000px ' + faceFonts[index];
            chars.forEach((ch, i) => {
                const m = context.measureText(ch);
                const w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
                const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
                let sx = halfWidth * (n === 1 ? 1.23 : 1.03 + 0.20*i/(n-1)) / w;
                let sy = halfHeight * (n === 1 ? 1.28 : 1.39/n) / h;
                if (n > 1) sy = Math.min(sy, sx * 0.95);
                if (promoted && ch === '王') { sx *= 0.79; sy *= 0.82; }
                const x = (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2;
                const y = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
                context.save();
                context.translate(0, halfHeight * (0.075 + (i-(n-1)/2)*1.46/n));
                context.scale(sx, sy);
                const weight = !promoted && n === 2 && bokuWeights.get(ch);
                if (weight) {
                    context.lineJoin = 'round';
                    context.strokeStyle = context.fillStyle;
                    context.lineWidth = weight * (sx*w/61 + sy*h/40) / (2*Math.sqrt(sx*sy));
                    context.strokeText(ch, x, y);
                }
                context.fillText(ch, x, y);
                context.restore();
            });
        }


        function drawShogiPiece(context, piece, x, y, maxWidth, maxHeight, pointsDown) {
            const type = R.pieceType(piece);
            const scale = type === 'P' ? 0.93 : 1;
            const halfWidth = maxWidth * 0.41 * scale;
            const halfHeight = maxHeight * 0.42 * scale;
            const direction = pointsDown ? -1 : 1;
            const signedHeight = halfHeight * direction;

            context.save();
            // 厚度和光源固定在屏幕方向，两侧棋子翻转时投影方向一致。
            const pixelScale = context.getTransform().a;
            const side = context.createLinearGradient(x - halfWidth, y, x + halfWidth, y + halfHeight);
            side.addColorStop(0, '#bc8a54');
            side.addColorStop(1, '#805335');
            traceShogiPiece(context, x + halfWidth * 0.040, y + halfHeight * 0.095, halfWidth, signedHeight);
            context.fillStyle = side;
            context.shadowColor = 'rgba(66, 36, 15, 0.38)';
            context.shadowOffsetX = halfWidth * 0.05 * pixelScale;
            context.shadowOffsetY = halfHeight * 0.08 * pixelScale;
            context.shadowBlur = halfWidth * 0.14 * pixelScale;
            context.fill();
            context.shadowColor = 'transparent';

            const bevel = context.createLinearGradient(x - halfWidth, y - halfHeight, x + halfWidth, y + halfHeight);
            bevel.addColorStop(0, '#fff3d7');
            bevel.addColorStop(0.32, '#ffe9bd');
            bevel.addColorStop(0.68, '#d8a56d');
            bevel.addColorStop(1, '#ac794c');
            traceShogiPiece(context, x, y, halfWidth, signedHeight);
            context.fillStyle = bevel;
            context.fill();
            context.strokeStyle = 'rgba(109, 68, 35, 0.58)';
            context.lineWidth = halfWidth * 0.034;
            context.lineJoin = 'round';
            context.stroke();

            const wood = context.createLinearGradient(x - halfWidth, y - halfHeight, x + halfWidth, y + halfHeight);
            wood.addColorStop(0, '#ffefd1');
            wood.addColorStop(0.52, '#f6d7a5');
            wood.addColorStop(1, '#eac08b');
            traceShogiPiece(context, x, y, halfWidth * 0.91, signedHeight * 0.92);
            context.fillStyle = wood;
            context.fill();

            context.translate(x, y);
            if (pointsDown) context.rotate(Math.PI);
            drawInscription(context, piece, halfWidth, halfHeight);
            context.restore();
        }

        // 每种棋面只绘制一次。按当前屏幕像素缓存，放大、缩小时重新采样。
        const faces = new Map();
        let faceSize = 0;
        function paintPiece(piece,x,y,down) {
            const key = (down ? 'v' : '^') + piece;
            let tile = faces.get(key);
            if (!tile) {
                tile = document.createElement('canvas');
                tile.width = tile.height = faceSize;
                const g = tile.getContext('2d');
                g.scale(faceSize/cellWidth,faceSize/cellHeight);
                drawShogiPiece(g,piece,cellWidth/2,cellHeight/2,cellWidth,cellHeight,down);
                faces.set(key,tile);
            }
            ctx2d.drawImage(tile,x-cellWidth/2,y-cellHeight/2,cellWidth,cellHeight);
        }
        function drawBoard() {
            const z = ps.viewZoom;
            boardCanvas.syncBoardWoodView(canvas,z,ps.viewCenterX,ps.viewCenterY,BOARD_WIDTH);
            const size = Math.max(48,Math.ceil(canvas.height*z/37/8)*8);
            if (faceSize !== size) { faceSize = size; faces.clear(); }
            ctx2d.clearRect(0,0,BOARD_WIDTH,BOARD_HEIGHT);
            ctx2d.save();
            ctx2d.translate(BOARD_WIDTH/2,BOARD_HEIGHT/2);
            ctx2d.scale(z,z);
            ctx2d.translate(-ps.viewCenterX,-ps.viewCenterY);
            paintBoard(QiBoardRoomClient.moveView(ps));
            ctx2d.restore();
        }

        function paintBoard(ps) {
            if (ps.lastFrom) highlightSquare(ps.lastFrom, 'rgba(255, 251, 130, 0.45)');
            if (ps.lastTo) highlightSquare(ps.lastTo, 'rgba(255, 251, 130, 0.45)');
            if (ps.via != null) highlightSquare({row:Math.floor(ps.via/36),col:ps.via%36},'#f8d453');
            const hovered = ps.legalTargets.find(t => t.row === ps.hoverRow && t.col === ps.hoverCol);
            for (const pos of hovered?.swept || []) {
                highlightSquare({ row:Math.floor(pos/36), col:pos%36 },'rgba(218,65,40,.55)');
            }
            drawGrid();
            drawCoordinates();

            const bottomColor = boardFlipped() ? 'b' : 'r';
            for (let row = 0; row < R.BOARD_H; row++) {
                for (let col = 0; col < R.BOARD_W; col++) {
                    const piece = displayedPiece(ps, row, col);
                    if (!piece) continue;
                    const display = toDisplayCoord(row, col);
                    const { x, y } = squareCenter(display.row, display.col);
                    if (Math.abs(x-ps.viewCenterX) > BOARD_WIDTH/(2*ps.viewZoom)+cellWidth ||
                        Math.abs(y-ps.viewCenterY) > BOARD_HEIGHT/(2*ps.viewZoom)+cellHeight) continue;
                    paintPiece(piece,x,y,piece[0] !== bottomColor);
                }
            }

            for (const target of ps.legalTargets) {
                const display = toDisplayCoord(target.row, target.col);
                const { x, y } = squareCenter(display.row, display.col);
                ctx2d.beginPath();
                if (ps.board[target.row][target.col] || ps.via === target.row*36+target.col) {
                    ctx2d.strokeStyle = '#a35c27';
                    ctx2d.lineWidth = 1.2;
                    ctx2d.strokeRect(offsetX + display.col * cellWidth + 0.75, offsetY + display.row * cellHeight + 0.75,
                        cellWidth - 1.5, cellHeight - 1.5);
                } else {
                    ctx2d.arc(x, y, cellWidth * 0.18, 0, Math.PI * 2);
                    ctx2d.fillStyle = 'rgba(163, 92, 39, 0.9)';
                    ctx2d.fill();
                }
            }

            if (ps.selectedRow >= 0) {
                const { row, col } = toDisplayCoord(ps.selectedRow, ps.selectedCol);
                ctx2d.strokeStyle = '#a35c27';
                ctx2d.lineWidth = 1.3;
                ctx2d.strokeRect(offsetX + col * cellWidth + 0.75, offsetY + row * cellHeight + 0.75,
                    cellWidth - 1.5, cellHeight - 1.5);
            }

        }

        function updateTurn() {
            if (ps.gameOver && !ps.tryPlayMode) {
                const result = QiWeiqiSquarePageRuntime.gameResultTitleText(ps, slot => SLOT_UI[slot].name + "胜");
                const text = result.replace(/先手|后手/g, side => SLOT_UI[side === '先手' ? 'player1' : 'player2'].statusText);
                turnDisplay.innerText = '对局结束';
                scoreTitle.innerText = text || '　';   // 结果放这里（与围棋一致）
                scoreBoard.innerText = '　';
                leadInfo.innerText = '　';
                return;
            }
            const matchStarted = !!(ps.matchStarted || (ps.matchTime && ps.matchTime.settings));
            if (!matchStarted && !ps.tryPlayMode && !ps.replayMode) {
                turnDisplay.innerText = QiWeiqiSquarePageRuntime.waitingSeatTurnText(ps.slots, ps.mySlot);
                scoreTitle.innerText = '　';
                scoreBoard.innerText = '　';
                leadInfo.innerText = '　';
                return;
            }
            const side = ps.tryPlayMode ? ps.tryPlaySide : ps.sideToMove;
            if (!ps.tryPlayMode && !ps.replayMode) {
                // turnDisplay 显示「刚下完这手棋」的一方与回合数（不再写 scoreBoard）
                const moverLabel = SLOT_UI[R.slotFromSide(R.oppositeSide(side))].statusText;
                turnDisplay.innerText = QiWeiqiSquarePageRuntime.roundTurnText(ps.moveHistory.length, moverLabel);
            } else {
                const label = SLOT_UI[R.slotFromSide(side)].statusText + '行棋';
                turnDisplay.innerText = (ps.tryPlayMode ? '试下 · ' : '') + label;
            }
            scoreTitle.innerText = '　';
            scoreBoard.innerText = '　';
            leadInfo.innerText = '　';
        }

        function snapshotFrom(board, sideToMove, lastFrom, lastTo) {
            return { board, sideToMove, lastFrom, lastTo };
        }

        function appendMoves(snaps, moves) {
            for (let i = snaps.length-1; i < moves.length; i++) {
                const prev = snaps[i], m = moves[i];
                const step = R.play(prev.board,prev.sideToMove,m);
                if (!step) break;
                snaps.push(snapshotFrom(step.board,R.oppositeSide(prev.sideToMove),
                    { row:m.fromRow,col:m.fromCol }, { row:m.toRow,col:m.toCol }));
            }
        }

        function sameMove(a,b) {
            return a.fromRow === b.fromRow && a.fromCol === b.fromCol &&
                a.toRow === b.toRow && a.toCol === b.toCol && a.via === b.via;
        }

        function syncHistory(moves) {
            let same = 0;
            while (same < moves.length && same < ps.liveSnapshots.length-1 &&
                   sameMove(ps.moveHistory[same],moves[same])) same++;
            ps.liveSnapshots.length = same+1;
            ps.moveHistory = moves;
            appendMoves(ps.liveSnapshots,moves);
        }
        ps.liveSnapshots = [snapshotFrom(ps.board,'red',null,null)];

        function syncState(state) {
            if (!state) return;
            if (state.type === 'roomReset' || state.type === 'newGameStarted' || state.type === 'importSuccess') {
                ps.tryPlayMode = ps.replayMode = false;
                ps.liveFollowLatest = true;
                zoomAt(1);
            }
            if (state.board) ps.board = state.board;
            if (state.sideToMove) {
                ps.sideToMove = state.sideToMove;
                ps.currentPlayer = state.sideToMove === 'red' ? 1 : 2;
            } else if (state.currentPlayer) {
                ps.currentPlayer = state.currentPlayer;
                ps.sideToMove = state.currentPlayer === 1 ? 'red' : 'black';
            }
            ps.gameOver = !!state.gameOver;
            ps.winner = state.winner != null ? state.winner : null;
            ps.lastFrom = state.lastFrom || null;
            ps.lastTo = state.lastTo || null;
            if (state.slots) ps.slots = state.slots;
            if (state.matchStarted != null) ps.matchStarted = !!state.matchStarted;
            if (state.matchTime !== undefined) ps.matchTime = state.matchTime;
            if (state.moveCoords) syncHistory(state.moveCoords);
            if (state.recordResultText !== undefined) ps.recordResultText = state.recordResultText;
            const last = ps.liveSnapshots.length-1;
            if (!last || ps.liveViewStep >= last) ps.liveFollowLatest = true;
            ps.liveViewStep = ps.liveFollowLatest ? last : Math.min(last,ps.liveViewStep);
            if (ps.tryPlayMode || ps.replayMode || !ps.liveFollowLatest) {
                const snap = ps.tryPlayMode ? ps.tryPlaySnapshots[ps.tryPlayStep] :
                    ps.replayMode ? ps.replaySnapshots[ps.replayStep] : ps.liveSnapshots[ps.liveViewStep];
                if (snap) applySnapshot(snap);
            }
            clearSelection();
            updateIsMyTurn();
            updateTurn();
            drawBoard();
            updateReplayUI();
        }

        function updateIsMyTurn() {
            const matchStarted = !!(ps.matchStarted || (ps.matchTime && ps.matchTime.settings));
            if (ps.gameOver || ps.replayMode || ps.tryPlayMode || !matchStarted || (!ps.mySlot && !ps.localPlay)) {
                ps.isMyTurn = false;
            } else {
                ps.isMyTurn = ps.localPlay || ps.mySlot === slotOfSide(ps.sideToMove);
            }
            updateMatchControlButtons();
        }

        function updateMatchControlButtons() {
            const isPlayer = !!ps.mySlot || !!ps.localPlay;
            const matchStarted = !!(ps.matchStarted || (ps.matchTime && ps.matchTime.settings));
            const showMatch = isPlayer && matchStarted && !ps.gameOver && !ps.replayMode;
            ['undoBtn', 'resignBtn', 'drawBtn'].forEach((id) => {
                const el = document.getElementById(id);
                if (el) el.style.display = showMatch ? '' : 'none';
            });
            const tryPlayBtn = document.getElementById('tryPlayBtn');
            if (tryPlayBtn) {
                tryPlayBtn.style.display = showMatch ? 'none' : '';
                tryPlayBtn.textContent = ps.tryPlayMode ? '试下结束' : '试下';
            }
            updateRecordButtons();
        }

        function applySnapshot(s) {
            ps.board = s.board;
            ps.sideToMove = s.sideToMove;
            ps.currentPlayer = s.sideToMove === 'red' ? 1 : 2;
            ps.lastFrom = s.lastFrom;
            ps.lastTo = s.lastTo;
            updateIsMyTurn();
            clearSelection();
            updateTurn();
            drawBoard();
        }

        function setLiveViewStep(step) {
            if (!ps.liveSnapshots.length) return;
            const max = ps.liveSnapshots.length - 1;
            step = Math.max(0, Math.min(max, step));
            ps.liveViewStep = step;
            ps.liveFollowLatest = step >= max;
            if (!ps.replayMode && !ps.tryPlayMode) applySnapshot(ps.liveSnapshots[step]);
            updateReplayUI();
        }

        function updateReplayUI() {
            const slider = document.getElementById('replaySlider');
            const stepDisp = document.getElementById('replayStepDisplay');
            let total = 0, cur = 0;
            if (ps.tryPlayMode) {
                total = ps.tryPlayTotalSteps;
                cur = ps.tryPlayStep;
            } else if (ps.replayMode) {
                total = ps.replayTotalSteps;
                cur = ps.replayStep;
            } else {
                total = Math.max(0, ps.liveSnapshots.length - 1);
                cur = ps.liveViewStep;
            }
            if (slider) { slider.max = total; slider.value = cur; }
            if (stepDisp) stepDisp.textContent = `${cur} / ${total}`;
            updateMatchControlButtons();
        }

        function downloadRecord(data) {
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `${recordDownloadPrefix}_${Date.now()}.json`;
            a.click();
            URL.revokeObjectURL(a.href);
        }

        function enterReplayMode(data) {
            const moves = data.moves || [];
            const sameLine = moves.length === ps.moveHistory.length && moves.every((m,i) => sameMove(m,ps.moveHistory[i]));
            const snaps = sameLine ? ps.liveSnapshots.slice() : [snapshotFrom(R.createInitialBoard(),'red',null,null)];
            if (!sameLine) appendMoves(snaps,moves);
            ps.replaySnapshots = snaps;
            ps.replayTotalSteps = snaps.length - 1;
            ps.replayMode = true;
            ps.tryPlayMode = false;
            setReplayStep(ps.replayTotalSteps);
            document.getElementById('tryPlayBtn').textContent = '试下';
            ['undoBtn', 'resignBtn', 'drawBtn'].forEach((id) => {
                const el = document.getElementById(id);
                if (el) el.style.display = 'none';
            });
        }

        function exitReplayMode() {
            ps.replayMode = false;
            ps.tryPlayMode = false;
            document.getElementById('tryPlayBtn').textContent = '试下';
            if (ps.liveSnapshots.length) setLiveViewStep(ps.liveSnapshots.length - 1);
            else {
                ps.board = R.createInitialBoard();
                ps.sideToMove = 'red';
                updateTurn();
                drawBoard();
            }
        }

        function setReplayStep(step) {
            step = Math.max(0, Math.min(ps.replayTotalSteps, step));
            ps.replayStep = step;
            applySnapshot(ps.replaySnapshots[step]);
            updateReplayUI();
        }

        function enterTryPlay() {
            if (!ps.replayMode) {
                ps.tryPlayBaseStep = ps.liveViewStep;
                const base = ps.liveSnapshots[ps.liveViewStep] || snapshotFrom(ps.board, ps.sideToMove, ps.lastFrom, ps.lastTo);
                ps.tryPlaySnapshots = [snapshotFrom(base.board, base.sideToMove, base.lastFrom, base.lastTo)];
            } else {
                ps.tryPlayBaseStep = ps.replayStep;
                const base = ps.replaySnapshots[ps.replayStep];
                ps.tryPlaySnapshots = [snapshotFrom(base.board, base.sideToMove, base.lastFrom, base.lastTo)];
            }
            ps.tryPlayMode = true;
            ps.tryPlayStep = 0;
            ps.tryPlayTotalSteps = 0;
            ps.tryPlaySide = ps.tryPlaySnapshots[0].sideToMove;
            applySnapshot(ps.tryPlaySnapshots[0]);
            document.getElementById('tryPlayBtn').textContent = '退出试下';
            updateReplayUI();
        }

        function exitTryPlay() {
            ps.tryPlayMode = false;
            document.getElementById('tryPlayBtn').textContent = '试下';
            if (ps.replayMode) setReplayStep(ps.tryPlayBaseStep);
            else setLiveViewStep(ps.tryPlayBaseStep);
        }

        function setTryPlayStep(step) {
            step = Math.max(0, Math.min(ps.tryPlayTotalSteps, step));
            ps.tryPlayStep = step;
            const s = ps.tryPlaySnapshots[step];
            ps.tryPlaySide = s.sideToMove;
            applySnapshot(s);
            updateReplayUI();
        }

        const _weiqiBindings = QiBoardRoomClient.createWeiqiMessageBindings({
            standardWeiqiMatchTime,
            boardSeatOverlay: true,
            slotUi: SLOT_UI,
            timeControlDefaults: { mainMinutes: 5, byoyomiSeconds: 30, maxTimeouts: 3 },
            roomId,
            gameType,
            pageState: ps,
            recordVariationEditor: {
                key: null,
                update(key) {
                    if (key !== this.key) {
                        this.key = key;
                        clearSelection();
                        drawBoard();
                    }
                    return key == null ? null : { color:'#a35c27' };
                },
                select({row,col}) { return selectPoint(row,col,true); }
            },
            recordPointToCanvas: (row, col) => {
                const p = toDisplayCoord(row, col);
                const xy = squareCenter(p.row, p.col);
                // 棋谱标记与缩放、平移后的格心对齐。
                return { x: (xy.x-ps.viewCenterX)*ps.viewZoom + BOARD_WIDTH/2,
                    y: (xy.y-ps.viewCenterY)*ps.viewZoom + BOARD_HEIGHT/2,
                    cell: cellWidth*ps.viewZoom, size: BOARD_WIDTH };
            },
            recordPointFromClient: (clientX, clientY) => {
                const point = getRowColFromClient(clientX, clientY);
                return R.inBounds(point.row, point.col) ? point : null;
            },
            // 试下虚着：快照型棋种要由棋种自己给出「另一方」的取值，才能生成跳过一手的快照
            tryPlayOppositeSide: (side) => R.oppositeSide(side),
            drawBoard,
            exitTryPlay,
            enterTryPlay,
            setTryPlayStep,
            setReplayStep,
            setLiveViewStep,
            getWs: () => ps.ws,
            getBoardSize: () => R.BOARD_W,
            setBoardSize: () => {},
            getKomi: () => 0,
            setKomi: () => {},
            getBoard: () => ps.board,
            setBoard: (b) => { ps.board = b; },
            getSlots: () => ps.slots,
            setSlots: (s) => { ps.slots = s; },
            getMySlot: () => ps.mySlot,
            setMySlot: (s) => { ps.mySlot = s; },
            getGameOver: () => ps.gameOver,
            setGameOver: (v) => { ps.gameOver = v; },
            getWinner: () => ps.winner,
            setWinner: (w) => { ps.winner = w; },
            getReplayMode: () => ps.replayMode,
            getShowEstimateActive: () => false,
            setShowEstimateActive: () => {},
            getWaitingScoreConfirm: () => false,
            setWaitingScoreConfirm: () => {},
            getIRejected: () => false,
            setIRejected: () => {},
            colorStatus,
            scoreTitle,
            turnDisplay,
            syncState,
            updateBoardGeometry: () => {},
            initBoardArray: () => R.createInitialBoard(),
            exitReplayMode,
            clearEstimate: () => {},
            hideScoreConfirm: () => {},
            showEstimate: () => {},
            clearMobileMovePreview: () => {},
            downloadRecord,
            enterReplayMode,
            updateTurn,
            updateReplayUI,
            showScoreConfirm: () => {},
            isMouseDevice,
            onSeatOverlayUpdated() { drawBoard(); }
        });

        const handleMessage = _weiqiBindings.handleMessage;
        const updateRecordButtons = _weiqiBindings.updateRecordButtons;

        function connectWebSocket() {
            const proto = location.protocol === 'https:' ? 'wss' : 'ws';
            const url = `${proto}://${location.host}/qi/ws?game=${encodeURIComponent(gameType)}&room=${encodeURIComponent(roomId)}`;
            const ws = new WebSocket(url);
            ps.ws = ws;
            ws.onopen = () => {
                ws.send(JSON.stringify({ type: 'join', password: roomPassword || '' }));
            };
            ws.onmessage = (ev) => {
                let msg;
                try { msg = JSON.parse(ev.data); } catch (e) { return; }
                handleMessage(msg);
                if (['timeControlAgreed','colorAssigned','colorsFinalized','seatLeft'].includes(msg.type)) {
                    updateIsMyTurn();
                    drawBoard();
                    updateTurn();
                    updateReplayUI();
                }
            };
            ws.onclose = () => {
                if (typeof window !== 'undefined' && window.__qiRoomLeaving) return;
                if (ps.reconnectTimer) return;
                ps.reconnectTimer = setTimeout(() => {
                    ps.reconnectTimer = null;
                    connectWebSocket();
                }, 1200);
            };
        }

        connectWebSocket();
        canvas.addEventListener('click', (e) => handleBoardClick(e.clientX, e.clientY));

        document.getElementById('tryPlayBtn').onclick = () => {
            if (ps.tryPlayMode) exitTryPlay();
            else enterTryPlay();
            updateMatchControlButtons();
        };
        document.getElementById('replayBackBtn').onclick = () => {
            if (ps.tryPlayMode) setTryPlayStep(ps.tryPlayStep - 1);
            else if (ps.replayMode) setReplayStep(ps.replayStep - 1);
            else setLiveViewStep(ps.liveViewStep - 1);
        };
        document.getElementById('replayForwardBtn').onclick = () => {
            if (ps.tryPlayMode) setTryPlayStep(ps.tryPlayStep + 1);
            else if (ps.replayMode) setReplayStep(ps.replayStep + 1);
            else setLiveViewStep(ps.liveViewStep + 1);
        };
        document.getElementById('replaySlider').addEventListener('input', (e) => {
            const v = parseInt(e.target.value, 10);
            if (ps.tryPlayMode) setTryPlayStep(v);
            else if (ps.replayMode) setReplayStep(v);
            else setLiveViewStep(v);
        });

        document.getElementById('helpBtn').onclick = () => { document.getElementById('rulesModal').style.display = 'flex'; };
        document.getElementById('closeRulesBtn').onclick = () => { document.getElementById('rulesModal').style.display = 'none'; };
        document.getElementById('backToLobbyBtn').onclick = () => { location.href = '/qi'; };

        function resizeBoard() {
            const { width, height } = canvas;
            boardCanvas.setupHiDpiCanvas(canvas, BOARD_WIDTH, BOARD_HEIGHT);
            if (canvas.width !== width || canvas.height !== height) drawBoard();
        }

        window.addEventListener('resize', resizeBoard);
        if (typeof ResizeObserver === 'function') new ResizeObserver(resizeBoard).observe(canvas);

        loadPieceFonts();
        updateTurn();
        drawBoard();
        updateMatchControlButtons();
        })();
    }
};
})();
