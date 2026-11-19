package com.variantqi.capturego.game

/**
 * 数点（中国数子法）与形势判断。
 *
 * 口径完全照搬网页版 common.js：`assignTerritoryWithRange` + `computeScore`，
 * 吃子围棋用的是「只用最近归属」那一档——**不判死子、不叠 Benson**，盘面直接算。
 */
object Scoring {

    /** 贴目分档（网页版 komiForSize，单位＝子） */
    fun komiForSize(boardSize: Int): Double = when (boardSize) {
        7 -> 2.5
        8, 9, 10, 11 -> 2.75
        12 -> 3.0
        else -> 3.5
    }

    /**
     * 最近归属 + 距离扩张：
     * 边线两格内 maxDist=5、腹地 maxDist=4；谁近归谁、等距归公共地、
     * 只有一方在范围内就归该方、都超范围也是公共地。
     *
     * 注意：网页版 `assignTerritoryWithRange` 的 isPassable 默认是 `v !== -1`，
     * 也就是**棋子也能被穿过**（只有洞 -1 才挡路）。方格盘上等价于曼哈顿距离，
     * 这里照搬，勿改成「只走空点」。
     */
    fun assignTerritory(board: IntArray, geo: BoardGeometry): ByteArray {
        val territory = ByteArray(geo.pointCount)
        val dist = IntArray(geo.pointCount)
        val queue = IntArray(geo.pointCount)
        for (p in 0 until geo.pointCount) {
            if (board[p] != EMPTY) continue
            val maxDist = if (geo.isNearEdge(p)) 5 else 4
            java.util.Arrays.fill(dist, -1)
            var head = 0
            var tail = 0
            dist[p] = 0
            queue[tail++] = p
            var blackMin = Int.MAX_VALUE
            var whiteMin = Int.MAX_VALUE
            while (head < tail) {
                val cur = queue[head++]
                val d = dist[cur]
                if (d > maxDist) continue
                val v = board[cur]
                if (v == BLACK && d < blackMin) blackMin = d
                if (v == WHITE && d < whiteMin) whiteMin = d
                if (d == maxDist) continue
                for (nb in geo.neighbors(cur)) {
                    if (dist[nb] < 0) {
                        dist[nb] = d + 1
                        queue[tail++] = nb
                    }
                }
            }
            val inBlack = blackMin <= maxDist
            val inWhite = whiteMin <= maxDist
            territory[p] = when {
                inBlack && inWhite -> when {
                    blackMin < whiteMin -> BLACK.toByte()
                    whiteMin < blackMin -> WHITE.toByte()
                    else -> PUBLIC_TERRITORY.toByte()
                }
                inBlack -> BLACK.toByte()
                inWhite -> WHITE.toByte()
                else -> PUBLIC_TERRITORY.toByte()
            }
        }
        return territory
    }

    /**
     * 数子：黑 = 黑子 + 黑地 + 公共地/2，白同理。
     * 公共地两边各加一半，所以不影响胜负差。
     */
    fun computeScore(board: IntArray, territory: ByteArray): Score {
        var blackStones = 0
        var whiteStones = 0
        var blackTerritory = 0
        var whiteTerritory = 0
        var publicTerritory = 0
        for (p in board.indices) {
            when (board[p]) {
                BLACK -> blackStones++
                WHITE -> whiteStones++
                else -> when (territory[p].toInt()) {
                    BLACK -> blackTerritory++
                    WHITE -> whiteTerritory++
                    PUBLIC_TERRITORY -> publicTerritory++
                }
            }
        }
        return Score(blackStones, whiteStones, blackTerritory, whiteTerritory, publicTerritory)
    }

    /** 形势判断 / 数点一次算完：lead 单位为「点」（＝目），黑减白再扣 2×komi */
    fun evaluate(board: IntArray, geo: BoardGeometry, komi: Double): Evaluation {
        val territory = assignTerritory(board, geo)
        val score = computeScore(board, territory)
        return Evaluation(score, territory, score.blackTotal - score.whiteTotal - 2 * komi)
    }
}

class Score(
    val blackStones: Int,
    val whiteStones: Int,
    val blackTerritory: Int,
    val whiteTerritory: Int,
    val publicTerritory: Int,
) {
    /** 黑棋总子数（含半份公共地） */
    val blackTotal: Double get() = blackStones + blackTerritory + publicTerritory / 2.0

    /** 白棋总子数（含半份公共地） */
    val whiteTotal: Double get() = whiteStones + whiteTerritory + publicTerritory / 2.0

    /** 盘面总点数，校验用 */
    val totalPoints: Double get() = blackTotal + whiteTotal
}

class Evaluation(
    val score: Score,
    val territory: ByteArray,
    /** 单位为「点」（＝目）：正数黑领先 */
    val leadPoints: Double,
) {
    /** 换算成「子」：1 子 = 2 目 */
    val leadZi: Double get() = leadPoints / 2.0
}

/** 把小数子数格式化成围棋习惯的 ¼ ½ ¾ 写法：3.75 → 3¾ */
fun formatZi(value: Double): String {
    val abs = kotlin.math.abs(value)
    val whole = abs.toInt()
    val frac = abs - whole
    val fracText = when {
        frac < 0.005 -> ""
        kotlin.math.abs(frac - 0.25) < 0.005 -> "¼"
        kotlin.math.abs(frac - 0.5) < 0.005 -> "½"
        kotlin.math.abs(frac - 0.75) < 0.005 -> "¾"
        else -> String.format("%.2f", frac).substring(1)
    }
    val sign = if (value < 0) "-" else ""
    return if (whole == 0 && fracText.isNotEmpty()) "$sign$fracText" else "$sign$whole$fracText"
}
