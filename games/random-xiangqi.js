const {
    QiTwoPlayerRoomBase,
    qiProtocol,
    qiMatchTimeControl,
    qiBoardSeatOverlay
} = require('../common');

const R = require('../public/assets/board/random-xiangqi');
const GAME_ID = 'random-xiangqi';
qiProtocol.registerCurrentBoardNewGame(GAME_ID);

// 《国际中文教育中文水平等级标准》GF 0025-2021 汉字表，3000 字，按码位排序。
// https://github.com/zispace/hanzi-chars/tree/main/data-charset
const RESERVED = '王車俥馬傌相象仕士將帥兵卒';
const NAMES = [
    '一丁七万丈三上下不与丐丑专且世丘丙业丛东丝丢两严丧个丫中丰串临丸丹为主丽举乃久么义之乌乎乏乐乒乓乔乖乘乙九乞也习乡书买乱',
    '乳了予争事二于亏云互五井亚些亡交亦产亩享京亭亮亲人亿什仁仅仆仇今介仍从仓仔他仗付仙代令以仪们仰仲件价任份仿企伊伍伏伐休众',
    '优伙会伞伟传伤伦伪伯估伴伸伺似但位低住佐佑体何余佛作你佣佩佳使侃侈例侍供依侠侣侦侧侨侮侵便促俄俊俏俗俘保信俩俭修俯俱倍倒',
    '倔倘候倚借倡倦债值倾假偏做停健偶偷偿傅傍储催傲傻像僚僧僵僻儒儿允元兄充兆先光克免兑兔党兜兢入全八公六兰共关兴兵其具典兹养',
    '兼兽内冈册再冒冗写军农冠冤冬冯冰冲决况冶冷冻净凄准凉凌减凑凝几凡凤凭凯凰凳凶凸凹出击函凿刀刁分切刊刑划列刘则刚创初删判刨',
    '利别刮到制刷券刹刺刻剂剃削前剑剔剖剥剧剩剪副割劈力劝办功加务劣动助努劫励劲劳势勃勇勉勋勒勘募勤勺勾勿匀包匆化北匙匠匪匹区',
    '医匿十千升午卉半华协卑卒卓单卖南博卜占卡卤卦卧卫印危即却卵卷卸厂厄厅历厉压厌厕厘厚原厢厦厨去县参又叉及友双反发叔取受变叙',
    '叛叠口古句另叨只叫召叭叮可台史右叶号司叹叼吁吃各合吉吊同名后吏吐向吓吕吗君吞否吧吨吩含听吭启吴吵吸吹吻吼呀呆呈告呐呕员呛',
    '呜呢周味呵呼命和咏咐咖咙咧咨咬咱咳咸咽哀品哄哆哇哈响哎哑哗哥哦哨哪哭哲哺哼唇唉唐唠唤唬售唯唱唾啃商啊啡啤啦啸喂善喇喉喊喘',
    '喜喝喧喷喻嗅嗓嗜嗦嗽嘉嘛嘱嘲嘴嘿器噪嚷嚼囊囚四回因团园困囱围固国图圆圈土圣在地场圾址均坏坐坑块坚坛坝坟坠坡坦坪垂垃垄型垒',
    '垦垫垮埋城域培基堂堆堕堡堤堪堵塌塑塔塘塞填境墅墓墙增墟墨壁壤士壮声壳壶处备复夏夕外多夜够大天太夫央失头夷夸夹夺奇奈奉奋奏',
    '契奔奖套奠奢奥女奴奶奸她好如妄妆妇妈妒妖妙妥妨妹妻姆始姐姑姓委姜姥姨姻姿威娃娇娘娥娱娶婆婉婚婪婴婿媒媚媲媳嫁嫂嫉嫌嫦嫩嬉',
    '子孔孕字存孙孝孟季孤学孩孪孵宁它宅宇守安宋完宏宗官宙定宜宝实宠审客宣室宪宫宰害宴宵家容宽宾宿寂寄密富寒寓寝寞察寡寥寨寸对',
    '寺寻导寿封射将尊小少尔尖尘尚尝尤尬就尴尸尺尼尽尾尿局层居屈屉届屋屏屑展属屠屡履屯山屹屿岁岂岔岗岛岩岭岳岸峙峡峰峻崇崖崛崩',
    '崭嵌巅川州巡巢工左巧巨巩巫差己已巴巷巾币市布帅帆师希帐帕帖帘帜帝带席帮常帽幅幕幢干平年并幸幻幼幽广庄庆床序库应底店庙府庞',
    '废度座庭康庸廉廊廓延廷建开异弃弄弈弊式弓引弘弛弟张弥弦弧弯弱弹强归当录形彩彬彰影役彻彼往征径待很徊律徐徒得徘御循微德徽心',
    '必忆忌忍志忘忙忠忧快念忽怀态怎怒怕怖怜思怠怡急性怨怪怯总恋恍恐恒恕恢恤恨恩恭息恰恳恶恼悄悉悔悟悠患悦您悬悲悼情惊惋惑惕惜',
    '惠惦惧惨惩惫惭惯惰想惹愁愈愉意愚感愣愤愧愿慈慌慎慑慕慢慧慨慰慷憋憾懂懈懒戈戏成我戒或战戚截戳戴户房所扁扇手才扎扑扒打扔托',
    '扛扣执扩扫扬扭扮扯扰扳扶批找承技抄把抑抒抓投抖抗折抚抛抠抡抢护报抨披抬抱抵抹押抽拄担拆拉拌拍拎拐拒拓拔拖拘拙招拜拟拢拣拥',
    '拦拧拨择括拯拱拳拴拼拽拾拿持挂指按挎挑挖挚挟挠挡挣挤挥挨挪挫振挺挽捂捅捆捉捍捎捏捐捕捞损捡换捣捧据捶捷掀授掉掌掏掐排掘掠',
    '探接控推掩措掰掺揉揍描提插握揣揪揭援揽搀搁搂搅搏搓搜搞搬搭携摄摆摇摊摔摘摧摩摸撇撑撒撕撞撤撬播撰撼擅操擎擦攀攒攘支收改攻',
    '放政故效敌敏救教敛敞敢散敦敬数敲整敷文斑斗料斜斤斥斧斩断斯新方施旁旅旋族旗无既日旦旧旨早旬旭旱时旷旺昂昆昌明昏易昔星映春',
    '昧昨是昼显晃晋晒晓晕晚晤晨普景晰晴晶智暂暑暖暗暮暴曙曝曰曲更曹曾替最月有朋服朗望朝期朦木未末本术朱朴朵机朽杀杂权杆李材村',
    '杖杜束杠条来杨杭杯杰松板极构枉析枕林枚果枝枢枣枪枯架柄柏某染柔柜查柬柱柳柴柿标栋栏树栓栖校株样核根格栽桂桃框案桌桑档桥桨',
    '桩桶梁梅梢梦梨梯械梳检棉棋棍棒棘棚森棱棵棺椅植椒椰楚楷楼概榜榨槐槛槽模横橘橙橡橱欠次欢欣欧欲欺款歇歉歌止正此步武歧歪歹死',
    '歼殃殊残殖殴段殷殿毁毅母每毒比毕毙毛毫毯氏民氓气氛氧水永汁求汇汉汗汛江池污汤汪汰汹汽沃沉沏沐沙沛沟没沧沪沫沮河沸油治沼沽',
    '沾沿泄泉泊泌法泛泡波泣泥注泪泰泳泻泼泽洁洋洒洗洞津洪洲活洽派流浅浆浇浊测济浏浑浓浙浦浩浪浮浴海浸涂消涉涌涕涛涝涡涤润涨涮',
    '涯液涵淀淆淋淌淘淡淮深混淹添清渊渐渔渗渝渠渡渣温港渴游渺湖湾湿溃溅溉源溜溢溪溯溶滋滑滔滚滞满滤滥滨滩滴漂漆漏演漠漫漾潇潘',
    '潜潦潭潮澄澜澡澳激瀑灌火灭灯灰灵灶灸灼灾灿炉炊炎炒炖炫炬炭炮炸点炼烁烂烈烘烛烟烤烦烧烫热烹焊焕焚焦焰然煌煎煤照煮煲煽熄熊',
    '熏熙熟熬燃燕燥爆爪爬爱爵父爷爸爹爽片版牌牙牛牡牢牧物牲牵特牺犬犯状犹狂狈狗狠狡独狭狮狱狼猎猖猛猜猩猪猫献猴猾玄率玉王玩玫',
    '环现玻珍珠班球理琢琴瑞瑰璃瓜瓣瓦瓶瓷甘甚甜生用甩田由甲申电男甸画畅界畏畔留畜略番畴畸疆疏疑疗疫疯疲疼疾病症痒痕痛痪痰痴痹',
    '瘟瘤瘦瘫瘾癌登白百皂的皆皇皮皱盆盈益盏盐监盒盖盗盘盛盟目盯盲直相盹盼盾省眉看真眠眨眼着睁睛睡督睦睬睹瞄瞅瞎瞒瞧瞩瞪瞬瞻矛',
    '矢矣知矩矫短矮石矿码砂砌砍研砖破砸础硕硬确碌碍碎碑碗碟碧碰碳磁磅磊磋磕磨礁示礼社祀祈祖祝神祥票祭祷祸禁禅福离禽禾秀私秃秉',
    '秋种科秒秘租秤秦秧秩积称移秽稀程稍税稚稠稳稻稼稽稿穆穴究穷空穿突窃窄窍窑窒窗窘窜窝窟窥窿立竖站竞竟章竣童竭端竹竿笑笔笛符',
    '笨第笼等筋筐筑筒答策筛筝筷筹签简算管箭箱篇篮篷簇籍米类粉粒粗粘粤粥粪粮粹粽精糊糕糖糙糟系紊素索紧紫累絮繁纠红纤约级纪纬纯',
    '纱纲纳纵纷纸纹纺纽线练组绅细织终绍绎经绑绒结绕绘给络绝绞统绣继绩绪续绯绰绳维绵绷绸综绽绿缀缅缆缉缓缔缕编缘缚缝缠缤缩缴缸',
    '缺罐网罕罗罚罢罩罪置署羊美羞羡群羽翁翅翔翘翠翻翼耀老考者而耍耐耕耗耳耸耻耽耿聊聋职联聘聚聪肃肆肇肉肌肖肚肝肠股肢肤肥肩肪',
    '肯育肺肾肿胀胁胃胆背胎胖胚胜胞胡胧胳胶胸能脂脆脉脊脏脑脖脚脱脸脾腊腐腔腕腥腰腹腺腻腾腿膀膊膏膛膜膝膨膳臂臊臣自臭至致舅舆',
    '舌舍舒舔舞舟航般舰舱舵舶船艇艘良艰色艳艺艾节芒芝芦芬芭芯花芳芽苍苏苗苛若苦英苹茂范茄茅茎茫茶荆草荐荒荡荣荧荫药荷莫莲获莹',
    '莽菇菊菌菜菩萄萌萍萎萝营萧萨落著葡董葬葱蒂蒙蒜蒸蓄蓝蓬蔑蔓蔬蔼蔽蕉蕴蕾薄薪薯藏藤藻蘑蘸虎虏虐虑虔虚虫虹虽虾蚀蚊蛇蛋蛙蛮蜀',
    '蜂蜜蜡蝇融螺蠢血衅行衍衔街衡衣补表衫衬衰衷袁袋袍袖袜被袭袱裁裂装裔裕裙裤裸裹西要覆见观规觅视览觉角解触言誉誓警譬计订认讥',
    '讨让训议讯记讲讳讶许讹论讼讽设访诀证评识诈诉诊词译试诗诚话诞询该详诧诫语误诱说诵请诸诺读诽课谁调谅谈谊谋谍谎谐谓谜谢谣谤',
    '谦谨谬谱谴谷豁豆象豪豫豹貌贝贞负贡财责贤败账货质贩贪贫贬购贮贯贱贴贵贷贸费贺贼贾贿赁赂赃资赋赌赎赏赐赔赖赚赛赞赠赡赢赤赫',
    '走赴赵赶起趁超越趋趟趣足趴跃跌跑距跟跤跨跪路跳践踊踏踢踩踪踹蹈蹦蹬蹭蹲躁身躬躯躲躺车轨转轮软轰轴轻载轿较辅辆辈辉辐辑输辖',
    '辙辛辜辞辟辣辨辩辫辰辱边辽达迁迄迅过迈迎运近返还这进远违连迟迪迫迭述迷迹追退送适逃逆选逊透逐递途逗通逛逝逞速造逢逮逸逻逼',
    '逾遂遇遍遏道遗遛遣遥遭遮遵避邀邓那邦邪邮邻郁郊郎郑部郭都鄙酌配酒酗酝酣酥酬酱酵酷酸酿醇醉醋醒采释里重野量金鉴针钉钓钙钞钟',
    '钢钥钦钧钩钱钳钻铁铃铅铜铝铭铲银铸铺链销锁锅锈锋锐错锡锤锦键锯锻镇镑镜镶长门闪闭问闯闲间闷闸闹闺闻阀阁阂阅阎阐阔队阱防阳',
    '阴阵阶阻阿附际陆陈陋陌降限陡院除陨险陪陵陶陷隆随隐隔隘隙障隧隶难雀雁雄雅集雇雕雨雪零雷雾需震霉霍霜霞露霸青静非靠面革靴靶',
    '鞋鞠鞭韧韩音韵页顶顷项顺须顽顾顿颁颂预领颇颈颊频颓颖颗题颜额颠颤风飘飙飞食餐饥饭饮饰饱饲饵饶饺饼饿馁馅馆馈馋馒首香馨马驭',
    '驮驯驰驱驳驶驻驾骂骄骇验骏骑骗骚骤骨髓高髦鬼魁魂魄魅魏魔鱼鲁鲜鲨鳄鸟鸡鸣鸦鸭鸽鹅鹏鹤鹰鹿麦麻黄黎黏黑默鼎鼓鼠鼻齐齿龄龙龟',
].join('').split('').filter(ch => !RESERVED.includes(ch));

function weighted(weights) {
    let x = Math.random() * 100;
    for (let i = 0; i < weights.length; i++) if ((x -= weights[i]) < 0) return i;
    return weights.length - 1;
}

function randomMove(home, friendly) {
    const from = Math.floor(Math.random() * 16);
    let to = Math.floor(Math.random() * 15);
    if (to >= from) to++;
    const x = Math.abs((from % 4) - (to % 4)), y = Math.abs((from >> 2) - (to >> 2));
    const limit = [1, 2, 0][weighted([60, 30, 10])]; // 0 表示步数不限
    const path = limit === 1 ? 'clear' : ['clear', 'one', 'enemy', 'ally', 'any'][weighted([75, 10, 5, 5, 5])];
    return { a: Math.max(x,y), b: Math.min(x,y), limit, path, home, friendly };
}

// 每个非王棋种抽一次，前九个签位各占 1%，其余 91 个签位无属性。
const ROLES = ['assassin', 'saint', 'greedy', 'forward', 'guard'];
const TRAITS = ['home', 'friendly', 'swap', 'doubleMove', ...ROLES];

function randomTrait(name) {
    return name === '王' ? null : TRAITS[Math.floor(Math.random() * 100)] ?? null;
}

function randomType(name, trait) {
    const forward = trait === 'forward';
    // 向前必能升变。抽到四种走法时，第四种留到升变后解锁。
    const n = Math.min(1 + weighted([84, 10, 5, 1]), forward ? 3 : 4);
    const canPromote = forward || (n < 4 && Math.random() < 1/3);
    const moves = [];
    while (moves.length < n + Number(canPromote)) {
        const m = randomMove(trait === 'home', trait === 'friendly');
        if (!moves.some(other => JSON.stringify(other) === JSON.stringify(m))) moves.push(m);
    }
    const promotion = canPromote ? { rows: 1 + weighted([40, 30, 30]), move: moves.pop() } : null;
    return { name, moves, promotion, swap: trait === 'swap', doubleMove: trait === 'doubleMove',
        role: ROLES.includes(trait) ? trait : null };
}

function validStart(board, rules) {
    // 布局、走法都上下对称，验证红方的每种首着即可同时覆盖黑方。
    if (R.isInCheck(board, 'red', rules)) return false;
    const checked = new Set();
    for (const move of R.legalMoves(board, 'red', rules, [])) {
        if (checked.has(move.key)) continue;
        checked.add(move.key);
        if (R.legalMoves(move.next, 'black', rules, []).next().done) return false;
    }
    return checked.size > 0;
}

function randomOpening() {
    const cols = [9,11,13,15][weighted([40,30,20,10])];
    const rows = cols - 1 + weighted([20,30,40,10]);
    const mid = (cols-1)/2, kingRow = weighted([60,30,10]);
    const initialBoard = Array.from({length: rows}, () => Array(cols).fill(''));
    const names = ['王'], pool = NAMES.slice();
    function place(row, col, id) {
        for (const c of [col, cols-1-col]) {
            initialBoard[row][c] = 'r'+id;
            initialBoard[rows-1-row][c] = 'b'+id;
        }
    }
    place(kingRow, mid, 0);
    const density = [.9, .7, .5, .3, .1];
    for (let r = 0; r < Math.min(density.length, Math.floor(rows/2)-1); r++) {
        for (let c = 0; c <= mid; c++) {
            if (initialBoard[r][c] || Math.random() >= density[r]) continue;
            place(r, c, names.length);
            names.push(pool.splice(Math.floor(Math.random()*pool.length), 1)[0]);
        }
    }
    // 不因开局合法性检查重抽属性。
    const traits = names.map(randomTrait);
    for (;;) {
        const pieceRules = names.map((name, i) => randomType(name, traits[i]));
        if (validStart(initialBoard, pieceRules)) return { initialBoard, pieceRules };
    }
}

function allowedPieces(rules) {
    const values = [''];
    rules.forEach((type, id) => {
        for (const color of ['r','b']) {
            values.push(color+id);
            if (type.promotion) values.push(color+id+'+');
        }
    });
    return values;
}

function validBoard(board, rows, cols, allowed) {
    if (!Array.isArray(board) || board.length !== rows || !board.every(row =>
        Array.isArray(row) && row.length === cols && row.every(p => allowed.includes(p)))) return false;
    const cells = board.flat();
    return ['r','b'].every(color => cells.filter(p => p === color+'0' || p === color+'0+').length === 1);
}

function validRecord(data) {
    const { boardRows: rows, boardCols: cols, pieceRules: rules, initialBoard } = data;
    if (![9,11,13,15].includes(cols) || !Number.isInteger(rows) || rows < cols-1 || rows > cols+2 ||
        !Array.isArray(rules) || !rules.length || rules.length > 41 || !Array.isArray(data.moves)) return false;
    const names = new Set();
    for (const type of rules) {
        if (typeof type?.name !== 'string' || !/^[一-鿿]$/u.test(type.name) || names.has(type.name)
            || (names.size === 0 ? type.name !== '王' : !NAMES.includes(type.name))) return false;
        names.add(type.name);
        if (!Array.isArray(type.moves) || !type.moves.length || type.moves.length > 4) return false;
        if (type.role != null && !ROLES.includes(type.role)) return false;
        if (type.role === 'forward' && !type.promotion) return false;
        for (const flag of ['swap', 'doubleMove']) {
            if (flag in type && typeof type[flag] !== 'boolean') return false;
        }
        const all = type.moves.slice();
        if (type.promotion != null) {
            if (all.length >= 4 || ![1,2,3].includes(type.promotion.rows)) return false;
            all.push(type.promotion.move);
        }
        const unique = new Set();
        for (const m of all) {
            if (!m || ![1,2,3].includes(m.a) || !Number.isInteger(m.b) || m.b < 0 || m.b > m.a ||
                ![0,1,2].includes(m.limit) || !['clear','one','enemy','ally','any'].includes(m.path) ||
                (m.limit === 1 && m.path !== 'clear') || typeof m.home !== 'boolean' ||
                typeof m.friendly !== 'boolean' ||
                m.home !== all[0].home || m.friendly !== all[0].friendly) return false;
            unique.add([m.a,m.b,m.limit,m.path].join('/'));
        }
        if (all.length !== unique.size) return false;
        const { home, friendly } = all[0];
        const count = [home, friendly, type.swap, type.doubleMove, type.role].filter(Boolean).length;
        if (count > (type.name === '王' ? 0 : 1)) return false;
    }
    return validBoard(initialBoard, rows, cols, allowedPieces(rules));
}

class RandomXiangqiRoom extends QiTwoPlayerRoomBase {
    constructor(room, setup) {
        super(room);
        this.resetToEmpty(setup);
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
            if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
            const { lostSlot, winnerSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
            if (lostSlot) {
                this._stopClockTicker();
                this.gameOver = true;
                this.winner = winnerSlot;
                this.recordResultText = lostSlot === 'player1' ? '红方超时，黑胜' : '黑方超时，红胜';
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
        if (this.gameOver || !this.matchStarted || this.tcNego || this.tcSettings === null) return false;
        return slot === R.slotFromSide(this.sideToMove);
    }

    _drainClockBeforeMove(slot) {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return true;
        if (slot !== R.slotFromSide(this.sideToMove)) return true;
        const { lostSlot, winnerSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
        if (lostSlot) {
            this._stopClockTicker();
            this.gameOver = true;
            this.winner = winnerSlot;
            this.recordResultText = lostSlot === 'player1' ? '红方超时，黑胜' : '黑方超时，红胜';
            this.broadcast({ type: 'broadcast', action: 'timeLoss', player: lostSlot, winner: winnerSlot, ...this.getState() });
            return false;
        }
        return true;
    }

    _syncClockAfterTurnChange() {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
        qiMatchTimeControl.setActiveSlot(this.tcClock, R.slotFromSide(this.sideToMove), Date.now());
        this._broadcastClock();
    }

    getMoveCount() {
        return this.moveHistory.length;
    }

    getState() {
        return {
            board: this.board,
            boardSize: this.boardCols,
            boardRows: this.boardRows,
            initialBoard: this.openingBoard,
            pieceRules: this.pieceRules,
            boardCols: this.boardCols,
            sideToMove: this.sideToMove,
            currentPlayer: this.sideToMove === 'red' ? 1 : 2,
            numberOfHands: this.moveHistory.length + 1,
            lastFrom: this.lastFrom,
            lastTo: this.lastTo,
            lastVia: this.moveHistory.at(-1)?.via ?? null,
            lastMoveMarkers: this.lastTo ? [{ row: this.lastTo.row, col: this.lastTo.col, color: this.sideToMove === 'red' ? 2 : 1 }] : [],
            gameOver: this.gameOver,
            winner: this.winner,
            halfmoveClock: this.halfmoveClock,
            inCheck: R.isInCheck(this.board, this.sideToMove, this.pieceRules),
            moveHistory: this.moveHistory.map((m) => ({ ...m })),
            moveCoords: this.wireMoveCoords(),
            matchTime: {
                negotiation: this.tcNego,
                settings: this.tcSettings,
                clock: this.tcClock && this.tcClock.timed ? qiMatchTimeControl.snapshotForClient(this.tcClock) : null
            },
            matchStarted: this.matchStarted,
            recordResultText: this.recordResultText,
            slots: {
                player1: !!this.room.getPlayerBySlot('player1'),
                player2: !!this.room.getPlayerBySlot('player2')
            }
        };
    }

    wireMoveCoords() {
        return this.moveHistory.map(m => ({ type:'move', ...m }));
    }

    exportRecord() {
        return {
            format: 'muzei',
            version: 2,
            gameType: '随机象棋',
            gameId: GAME_ID,
            boardRows: this.boardRows,
            initialBoard: this.openingBoard,
            pieceRules: this.pieceRules,
            boardCols: this.boardCols,
            moves: this.moveHistory.map((m) => (
                `${(m.player === 'player1' ? 'R' : 'B')}${m.fromRow},${m.fromCol}-${m.toRow},${m.toCol}` +
                (m.via ? '~' + m.via.row + ',' + m.via.col : '')
            )),
            result: this.gameOver ? this.winner : null,
            timeControl: this.tcSettings ? {
                enabled: this.tcSettings.timed === true,
                mainMinutes: this.tcSettings.timed ? this.tcSettings.mainMinutes : 0,
                byoyomiSeconds: this.tcSettings.timed ? this.tcSettings.byoyomiSeconds : 0,
                maxTimeouts: this.tcSettings.timed ? this.tcSettings.maxTimeouts : 0
            } : null,
            resultText: this.recordResultText
        };
    }

    resetToEmpty(setup = randomOpening()) {
        this.pieceRules = setup.pieceRules;
        this.openingBoard = R.copyBoard(setup.initialBoard);
        this.board = R.copyBoard(this.openingBoard);
        this.boardRows = this.board.length;
        this.boardCols = this.board[0].length;
        this.editBoardAllowedValues = allowedPieces(this.pieceRules);
        this.sideToMove = 'red';
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.historyHalfmoves = [];
        this.historyKeys = [R.positionKey(this.board, this.sideToMove)];
        this.lastFrom = this.lastTo = null;
        this.moveHistory = [];
        this.gameOver = false;
        this.winner = this.recordResultText = null;
        this.pendingNewGame = this.pendingUndo = this.pendingDraw = null;
        this.halfmoveClock = 0;
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = this.tcSettings = this.tcClock = null;
        this.matchStarted = false;
        this.hostWs = null;
        this._stopClockTicker();
    }

    applyEditBoard(ws, msg) {
        if (!validBoard(msg.board, this.boardRows, this.boardCols, this.editBoardAllowedValues)) {
            ws.send(JSON.stringify({ type: 'error', message: '请使用本局棋子，并为双方各保留一枚王。' }));
            this.sendState(ws);
            return;
        }
        this.historyKeys = [R.positionKey(msg.board, 'red')];
        this.halfmoveClock = 0;
        this.sideToMove = 'red';
        this.lastFrom = this.lastTo = null;
        this.historyHalfmoves = [];
        qiProtocol.applyOpeningBoard(this, msg.board);
    }

    _applyMoveCore(fromRow, fromCol, toRow, toCol, slot, via = null) {
        const side = this.sideToMove;
        if (slot !== R.slotFromSide(side) ||
            (via !== null && (!Number.isInteger(via.row) || !Number.isInteger(via.col)))) return { ok: false };
        for (const move of R.legalTargets(this.board, side, this.pieceRules, this.historyKeys, fromRow, fromCol)) {
            if (move.row !== toRow || move.col !== toCol ||
                move.via?.row !== via?.row || move.via?.col !== via?.col) continue;
            const piece = this.board[fromRow][fromCol];
            this.historyBoards.push(this.board);
            this.historyHalfmoves.push(this.halfmoveClock);
            this.historyKeys.push(move.key);
            this.board = move.next;
            this.lastFrom = { row: fromRow, col: fromCol };
            this.lastTo = { row: toRow, col: toCol };
            this.moveHistory.push({ player: slot, fromRow, fromCol, toRow, toCol, piece, captured: move.captured,
                ...(move.via ? { via: move.via, firstCaptured: move.firstCaptured } : {}) });
            this.halfmoveClock = move.firstCaptured || move.captured || move.upgraded ? 0 : this.halfmoveClock + 1;
            this.sideToMove = R.oppositeSide(side);
            this.currentPlayer = this.sideToMove === 'red' ? 1 : 2;
            return { ok: true, gaveCheck: R.isInCheck(this.board, this.sideToMove, this.pieceRules) };
        }
        return { ok: false };
    }

    onMatchStarted() {
        this._resolveAfterMove();
    }

    _resolveAfterMove() {
        const side = this.sideToMove;
        if (!R.king(this.board, side) || R.legalMoves(this.board, side, this.pieceRules, this.historyKeys).next().done) {
            this.winner = R.slotFromSide(R.oppositeSide(side));
            const reason = !R.king(this.board, side) ? '王被吃' :
                R.isInCheck(this.board, side, this.pieceRules) ? '被将死' : '无子可动';
            this.recordResultText = this.getChatSideLabel(R.slotFromSide(side)) + reason +
                (side === 'red' ? '，黑胜' : '，红胜');
        } else if (this.halfmoveClock >= 200) {
            this.winner = 'draw';
            this.recordResultText = '连续100回合无吃子或升变，和棋';
        } else return;
        this.gameOver = true;
        this._stopClockTicker();
    }

    importRecord(data, requesterWs) {
        const fail = message => requesterWs.send(JSON.stringify({ type: 'error', message }));
        if (data?.gameId !== GAME_ID || !validRecord(data)) return fail('随机象棋棋谱的棋盘或走法无效。');
        // 先独立重放，损坏的棋谱不得覆盖正在查看的随机开局。
        const replay = new RandomXiangqiRoom(this.room, data);
        for (const [i, raw] of data.moves.entries()) {
            const m = typeof raw === 'string' && raw.match(/^([RB])(\d+),(\d+)-(\d+),(\d+)(?:~(\d+),(\d+))?$/);
            if (replay.gameOver || !m || !replay._applyMoveCore(+m[2], +m[3], +m[4], +m[5],
                m[1] === 'R' ? 'player1' : 'player2', m[6] ? {row:+m[6], col:+m[7]} : null).ok) return fail('棋谱第' + (i+1) + '手无效。');
            replay._resolveAfterMove();
        }
        if (['player1','player2','draw'].includes(data.result)) {
            replay.gameOver = true;
            replay.winner = data.result;
            replay.recordResultText = data.resultText || null;
        }
        this._stopClockTicker();
        Object.assign(this, replay);
        this._qiOpeningEdited = true;
        if (this.moveHistory.length) {
            this.matchStarted = true;
            this.tcSettings = { timed: false };
        }
        this.broadcast({ type: 'importSuccess', ...this.getState(),
            replayData: { moves: this.wireMoveCoords(), resultText: this.recordResultText } });
    }


    getChatSideLabel(slot) {
        return slot === 'player1' ? '红方' : (slot === 'player2' ? '黑方' : String(slot));
    }

    handleMessage(ws, msg) {
        const slot = this.room.getSlotByWs(ws);
        switch (msg.type) {
            case 'selectColor':
                qiProtocol.selectColor(this, ws, msg);
                break;
            case 'timeControlSubmit':
                this._handleTimeControlSubmit(ws, msg);
                break;
            case 'timeControlAccept':
                this._handleTimeControlAccept(ws);
                break;
            case 'exportRecord':
                qiProtocol.exportRecord(this, ws);
                break;
            case 'importRecord':
                qiProtocol.importRecord(this, ws, msg);
                break;
            case 'resetRoom':
                qiProtocol.resetRoomToEmpty(this, ws);
                break;
            case 'move': {
                if (this.gameOver) return;
                if (!this._timeAllowsPlay(slot)) return;
                if (!this._drainClockBeforeMove(slot)) return;
                const { fromRow, fromCol, toRow, toCol } = msg;
                if (![fromRow, fromCol, toRow, toCol].every((n) => Number.isInteger(n))) return;
                const r = this._applyMoveCore(fromRow, fromCol, toRow, toCol, slot, msg.via);
                if (!r.ok) return;
                this._resolveAfterMove();
                if (!this.gameOver) this._syncClockAfterTurnChange();
                this.broadcast({ type: 'broadcast', action: 'move', ...this.getState(), showCheck: !!r.gaveCheck && !this.gameOver });
                break;
            }
            case 'requestUndo':
            case 'undoResponse':
                return qiProtocol.handleHistoryUndo(this, ws, msg, slot);
            case 'resign':
                if (slot && !this.gameOver) {
                    this.recordResultText = slot === 'player1' ? '红方认输，黑胜' : '黑方认输，红胜';
                    this._stopClockTicker();
                }
                qiProtocol.resign(this, ws, slot);
                break;
            case 'requestNewGame':
                qiProtocol.requestNewGame(this, ws, slot, msg);
                break;
            case 'newGameResponse':
                qiProtocol.newGameResponse(this, ws, msg);
                break;
            case 'requestDraw':
                qiProtocol.requestDraw(this, ws, slot);
                break;
            case 'drawResponse':
                qiProtocol.drawResponse(this, ws, msg, {
                    onDrawResolved: () => {
                        this.recordResultText = '双方同意作和';
                        this._stopClockTicker();
                    }
                });
                break;
            default:
                break;
        }
    }

    _undoOne() {
        if (this.historyBoards.length === 0) return;
        this.board = this.historyBoards.pop();
        this.sideToMove = R.oppositeSide(this.sideToMove);
        this.currentPlayer = this.sideToMove === 'red' ? 1 : 2;
        this.halfmoveClock = this.historyHalfmoves.pop();
        this.moveHistory.pop();
        this.historyKeys.pop();
        const last = this.moveHistory[this.moveHistory.length - 1];
        if (last) {
            this.lastFrom = { row: last.fromRow, col: last.fromCol };
            this.lastTo = { row: last.toRow, col: last.toCol };
        } else {
            this.lastFrom = null;
            this.lastTo = null;
        }
        this.gameOver = false;
        this.winner = null;
        this.recordResultText = null;
    }

    resetGame({ reuseOpening = false } = {}) {
        this.resetToEmpty(reuseOpening ? { initialBoard: this.openingBoard, pieceRules: this.pieceRules } : undefined);
        qiProtocol.releaseAllSeats(this);
        this.broadcast({ type: 'newGameStarted', ...this.getState(), slots: { player1: false, player2: false } });
    }

    onPlayerLeave(ws) {
        const slot = this.room.getSlotByWs(ws);
        if (slot) this.room.broadcast({ type: 'playerLeft', slot });
        if (slot) this.slotJoinedAt[slot] = null;
        if (this.tcNego) {
            this.tcNego = null;
            this.room.broadcast({ type: 'timeControlReset', reason: 'playerLeft' });
        }
    }
}

module.exports = {
    initRoom(room) {
        room.gameLogic = new RandomXiangqiRoom(room);
        qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
    }
};
