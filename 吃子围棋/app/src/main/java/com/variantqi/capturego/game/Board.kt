package com.variantqi.capturego.game

/** 空点 */
const val EMPTY = 0

/** 黑棋 */
const val BLACK = 1

/** 白棋 */
const val WHITE = 2

/** 归属为公共地（双方等距或都超出范围），仅用于领地标记 */
const val PUBLIC_TERRITORY = 3

/** 提子即胜所依据的落子方，恒为当前行棋方 */
fun opponentOf(color: Int): Int = 3 - color

/**
 * 矩形方格盘的几何：一维盘面 + 预计算邻居表。
 * 与网页版 squareWeiqiRules 一致：四邻（上下左右）。
 */
class BoardGeometry(val size: Int) {

    val pointCount: Int = size * size

    /** 每个点的邻居（上下左右，越界不列） */
    private val neighborTable: Array<IntArray> = Array(pointCount) { idx ->
        val r = idx / size
        val c = idx % size
        var n = 0
        if (r > 0) n++
        if (r < size - 1) n++
        if (c > 0) n++
        if (c < size - 1) n++
        val out = IntArray(n)
        var i = 0
        if (r > 0) out[i++] = idx - size
        if (r < size - 1) out[i++] = idx + size
        if (c > 0) out[i++] = idx - 1
        if (c < size - 1) out[i++] = idx + 1
        out
    }

    fun neighbors(idx: Int): IntArray = neighborTable[idx]

    fun index(row: Int, col: Int): Int = row * size + col

    fun rowOf(idx: Int): Int = idx / size

    fun colOf(idx: Int): Int = idx % size

    fun inBounds(row: Int, col: Int): Boolean = row in 0 until size && col in 0 until size

    /** 是否「边线两格内」——最近归属的距离扩张上限由它决定（边线 5 格、腹地 4 格） */
    fun isNearEdge(idx: Int): Boolean {
        val r = rowOf(idx)
        val c = colOf(idx)
        return r <= 1 || r >= size - 2 || c <= 1 || c >= size - 2
    }

    /** 星位：边距 3（≥13 路）或 2（小路数）；返回去重后的星位列表 */
    val starPoints: IntArray by lazy {
        val d = if (size >= 13) 3 else 2
        val far = size - 1 - d
        val center = size / 2
        val pts = LinkedHashSet<Int>()
        val odd = size % 2 == 1
        // 四角
        pts.add(index(d, d))
        pts.add(index(d, far))
        pts.add(index(far, d))
        pts.add(index(far, far))
        // 天元
        if (odd) pts.add(index(center, center))
        // 边中星（≥15 路才有）
        if (size >= 15) {
            pts.add(index(d, center))
            pts.add(index(far, center))
            pts.add(index(center, d))
            pts.add(index(center, far))
        }
        pts.toIntArray()
    }

    /**
     * 让子摆放点（沿用标准围棋让子位，顺序即传统摆法）：
     * 2 右上+左下 / 3 +右下 / 4 +左上 / 5 +天元 / 6 +左右边中 / 7 +天元 / 8 +上下边中 / 9 +天元
     */
    fun handicapPoints(count: Int): IntArray {
        if (count < 2) return IntArray(0)
        val d = if (size >= 13) 3 else 2
        val far = size - 1 - d
        val center = size / 2
        val odd = size % 2 == 1
        val tr = index(d, far)
        val bl = index(far, d)
        val br = index(far, far)
        val tl = index(d, d)
        val c = if (odd) index(center, center) else -1
        val leftMid = index(center, d)
        val rightMid = index(center, far)
        val topMid = index(d, center)
        val bottomMid = index(far, center)
        val ordered = when (count) {
            2 -> intArrayOf(tr, bl)
            3 -> intArrayOf(tr, bl, br)
            4 -> intArrayOf(tr, bl, br, tl)
            5 -> intArrayOf(tr, bl, br, tl, c)
            6 -> intArrayOf(tr, bl, br, tl, leftMid, rightMid)
            7 -> intArrayOf(tr, bl, br, tl, leftMid, rightMid, c)
            8 -> intArrayOf(tr, bl, br, tl, leftMid, rightMid, topMid, bottomMid)
            else -> intArrayOf(tr, bl, br, tl, leftMid, rightMid, topMid, bottomMid, c)
        }
        return ordered.filter { it >= 0 }.distinct().toIntArray()
    }
}

/** 棋串搜索结果 */
class Group(val stones: IntArray, val liberties: IntArray) {
    val stoneCount: Int get() = stones.size
    val libertyCount: Int get() = liberties.size
}

/**
 * 围棋基础算法（照搬网页版 squareWeiqiRules）：
 * 气只数空点，棋子不当作气；BFS 洪泛，不用并查集。
 */
object Go {

    /** 找 start 所在的同色棋串及其气 */
    fun findGroup(board: IntArray, geo: BoardGeometry, start: Int): Group {
        val color = board[start]
        val visited = BooleanArray(geo.pointCount)
        val libMark = BooleanArray(geo.pointCount)
        val stones = IntArray(geo.pointCount)
        val liberties = IntArray(geo.pointCount)
        val queue = IntArray(geo.pointCount)
        var nStones = 0
        var nLibs = 0
        var head = 0
        var tail = 0
        queue[tail++] = start
        visited[start] = true
        while (head < tail) {
            val p = queue[head++]
            stones[nStones++] = p
            for (nb in geo.neighbors(p)) {
                val v = board[nb]
                if (v == EMPTY) {
                    if (!libMark[nb]) {
                        libMark[nb] = true
                        liberties[nLibs++] = nb
                    }
                } else if (v == color && !visited[nb]) {
                    visited[nb] = true
                    queue[tail++] = nb
                }
            }
        }
        return Group(stones.copyOf(nStones), liberties.copyOf(nLibs))
    }

    fun countStones(board: IntArray, color: Int): Int {
        var n = 0
        for (v in board) if (v == color) n++
        return n
    }

    fun countEmpty(board: IntArray): Int {
        var n = 0
        for (v in board) if (v == EMPTY) n++
        return n
    }

    /**
     * 落子并结算提子（照搬网页版 tryPlaceStoneNLiberty(..., minLib)）：
     * 先提掉对方无气块，再查己方块；己方块气数 < minLib 则整块自提（不算「禁入点」）。
     * 返回新盘面；该点已有子时返回 null。
     */
    fun placeStone(board: IntArray, geo: BoardGeometry, idx: Int, color: Int, minLib: Int = 1): IntArray? {
        if (board[idx] != EMPTY) return null
        val next = board.copyOf()
        next[idx] = color
        val opp = opponentOf(color)
        // 1) 提对方 0 气块
        for (nb in geo.neighbors(idx)) {
            if (next[nb] == opp) {
                val g = findGroup(next, geo, nb)
                if (g.libertyCount < 1) {
                    for (s in g.stones) next[s] = EMPTY
                }
            }
        }
        // 2) 己方块气不足 → 自提
        val own = findGroup(next, geo, idx)
        if (own.libertyCount < minLib) {
            for (s in own.stones) next[s] = EMPTY
        }
        return next
    }
}

/**
 * 盘面 Zobrist 哈希，用于禁全同（定位超级劫）判定。
 * 固定种子，保证同一进程内一致。
 */
object Zobrist {
    private const val SEED = 0x5EED1234ABCDL
    private const val MAX_POINTS = 21 * 21
    private val table: LongArray = run {
        val rnd = java.util.Random(SEED)
        LongArray(3 * MAX_POINTS) { rnd.nextLong() }
    }

    fun hash(board: IntArray): Long {
        var h = 0L
        for (idx in board.indices) {
            val v = board[idx]
            if (v != EMPTY) h = h xor table[v * MAX_POINTS + idx]
        }
        return h
    }
}
