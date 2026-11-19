package com.variantqi.capturego.game

import kotlin.math.abs

/**
 * SGF(FF[4]) 读写。
 *
 * 坐标：SGF 用字母，第一维是列、第二维是行；行 0 在最上方，与内部一维盘面一致。
 * 贴目：SGF 的 KM 以「目」为单位，而内部 komi 以「子」为单位，差 2 倍。
 */
object Sgf {

    private const val APP = "吃子围棋:1.0"

    fun looksLikeSgf(text: String): Boolean = text.trimStart().startsWith("(")

    fun coordOf(row: Int, col: Int): String =
        StringBuilder(2).append('a' + col).append('a' + row).toString()

    private fun parseCoord(s: String): Pair<Int, Int>? {
        if (s.length < 2) return null
        val c = s[0]
        val r = s[1]
        val col = when (c) {
            in 'a'..'z' -> c - 'a'
            in 'A'..'Z' -> c - 'A' + 26
            else -> return null
        }
        val row = when (r) {
            in 'a'..'z' -> r - 'a'
            in 'A'..'Z' -> r - 'A' + 26
            else -> return null
        }
        return row to col
    }

    private fun escape(value: String): String {
        val sb = StringBuilder(value.length)
        for (ch in value) {
            when (ch) {
                '\\', ']' -> sb.append('\\').append(ch)
                '\n' -> sb.append(' ')
                else -> sb.append(ch)
            }
        }
        return sb.toString()
    }

    fun encode(session: GameSession, dateText: String): String {
        val sb = StringBuilder()
        sb.append("(;GM[1]FF[4]CA[UTF-8]AP[").append(escape(APP)).append(']')
        sb.append("RU[CaptureGo]")
        sb.append("SZ[").append(session.size).append(']')
        sb.append("KM[").append(formatNumber(2 * session.komi)).append(']')
        sb.append("HA[").append(if (session.handicap >= 2) session.handicap else 0).append(']')
        sb.append("PB[黑方]PW[白方]")
        sb.append("DT[").append(escape(dateText)).append(']')
        sb.append("C[").append(escape("吃子围棋：提子即获胜；自杀算对方获胜；双方都没有提子则数点。")).append(']')

        // 开局局面（让子 / 编辑棋盘）
        val openingBlack = ArrayList<String>()
        val openingWhite = ArrayList<String>()
        for (idx in session.initialBoard.indices) {
            when (session.initialBoard[idx]) {
                BLACK -> openingBlack.add(coordOf(idx / session.size, idx % session.size))
                WHITE -> openingWhite.add(coordOf(idx / session.size, idx % session.size))
            }
        }
        if (openingBlack.isNotEmpty()) {
            sb.append("AB")
            for (c in openingBlack) sb.append('[').append(c).append(']')
        }
        if (openingWhite.isNotEmpty()) {
            sb.append("AW")
            for (c in openingWhite) sb.append('[').append(c).append(']')
        }
        if (openingBlack.isNotEmpty() || openingWhite.isNotEmpty()) {
            sb.append("PL[").append(if (session.playerAt(0) == BLACK) "B" else "W").append(']')
        }
        resultToSgf(session.result)?.let { sb.append("RE[").append(it).append(']') }

        // 着手
        for (m in session.movesList()) {
            sb.append(';').append(if (m.mover == BLACK) 'B' else 'W')
            if (m.isPass) {
                sb.append("[]")
            } else {
                sb.append('[').append(coordOf(m.index / session.size, m.index % session.size)).append(']')
            }
        }
        sb.append(')')
        return sb.toString()
    }

    fun resultToSgf(result: GameResult?): String? {
        if (result == null) return null
        if (result.winner == 0) return "0"
        val side = if (result.winner == BLACK) "B" else "W"
        return when (result.reason) {
            EndReason.RESIGN, EndReason.CAPTURE, EndReason.SUICIDE -> "$side+R"
            EndReason.TIMEOUT -> "$side+T"
            EndReason.COUNTING -> "$side+" + formatNumber(result.leadPoints?.let { abs(it) } ?: 0.0)
            EndReason.DRAW -> "0"
        }
    }

    private fun formatNumber(v: Double): String =
        if (v == v.toLong().toDouble()) v.toLong().toString() else v.toString()

    /** 只解析主线（每个分支只取第一个变化） */
    fun decode(text: String): ImportedRecord? {
        val nodes = parseNodes(text) ?: return null
        if (nodes.isEmpty()) return null

        var size = 19
        var komiZi = Scoring.komiForSize(19)
        var handicap = 0
        val openingBlack = ArrayList<Pair<Int, Int>>()
        val openingWhite = ArrayList<Pair<Int, Int>>()
        var firstPlayer: Int? = null
        var resultText: String? = null
        val moves = ArrayList<ImportedMove>()

        for (node in nodes) {
            for ((key, values) in node) {
                when (key) {
                    "SZ" -> values.firstOrNull()?.substringBefore(':')?.toIntOrNull()?.let { size = it }
                    "KM" -> values.firstOrNull()?.toDoubleOrNull()?.let { komiZi = it / 2.0 }
                    "HA" -> values.firstOrNull()?.toIntOrNull()?.let { handicap = it }
                    "PL" -> firstPlayer = if (values.firstOrNull()?.uppercase()?.startsWith("W") == true) WHITE else BLACK
                    "RE" -> resultText = resultTextFromSgf(values.firstOrNull())
                    "AB" -> for (v in values) parseCoord(v)?.let { openingBlack.add(it) }
                    "AW" -> for (v in values) parseCoord(v)?.let { openingWhite.add(it) }
                    "B", "W" -> {
                        val mover = if (key == "B") BLACK else WHITE
                        val raw = values.firstOrNull() ?: ""
                        if (raw.isEmpty()) {
                            moves.add(ImportedMove(mover, -1, -1, true))
                        } else {
                            val rc = parseCoord(raw) ?: continue
                            moves.add(ImportedMove(mover, rc.first, rc.second, false))
                        }
                    }
                }
            }
        }

        if (size !in 7..21) return null
        val opening = IntArray(size * size)
        for ((r, c) in openingBlack) if (r in 0 until size && c in 0 until size) opening[r * size + c] = BLACK
        for ((r, c) in openingWhite) if (r in 0 until size && c in 0 until size) opening[r * size + c] = WHITE

        val first = firstPlayer
            ?: moves.firstOrNull()?.mover
            ?: BLACK

        return ImportedRecord(
            size = size,
            komi = komiZi,
            handicap = handicap,
            opening = opening,
            firstPlayer = first,
            moves = moves,
            resultText = resultText,
        )
    }

    private fun resultTextFromSgf(value: String?): String? {
        if (value.isNullOrBlank()) return null
        if (value == "0" || value.equals("Draw", true)) return "和棋"
        val side = value.substringBefore('+')
        val rest = value.substringAfter('+', "")
        val winnerIsBlack = side.equals("B", true)
        return when {
            rest.equals("R", true) -> if (winnerIsBlack) "黑中盘胜" else "白中盘胜"
            rest.equals("T", true) -> if (winnerIsBlack) "白方超时，黑胜" else "黑方超时，白胜"
            rest.equals("F", true) -> null
            else -> {
                val margin = rest.toDoubleOrNull() ?: return null
                val sign = if (winnerIsBlack) "黑胜" else "白胜"
                sign + String.format("%.2f", margin) + "点"
            }
        }
    }

    /** 解析出节点序列（按属性顺序保留），只走主线 */
    private fun parseNodes(text: String): List<List<Pair<String, List<String>>>>? {
        val nodes = ArrayList<List<Pair<String, List<String>>>>()
        var i = 0
        val n = text.length
        var depth = 0
        var sawParen = false
        while (i < n) {
            when (text[i]) {
                '(' -> { sawParen = true; depth++; i++ }
                ')' -> { depth--; i++; if (depth <= 0 && sawParen) break }
                ';' -> {
                    if (depth <= 1) {
                        val (node, next) = parseNode(text, i + 1)
                        nodes.add(node)
                        i = next
                    } else {
                        i++
                    }
                }
                else -> i++
            }
        }
        if (!sawParen && nodes.isEmpty()) return null
        return nodes
    }

    /** 从 i 开始读一个节点的属性列表 */
    private fun parseNode(text: String, start: Int): Pair<List<Pair<String, List<String>>>, Int> {
        val props = ArrayList<Pair<String, List<String>>>()
        var i = start
        val n = text.length
        while (i < n) {
            val ch = text[i]
            if (ch == ';' || ch == '(' || ch == ')') break
            if (ch.isWhitespace()) { i++; continue }
            // 属性名：大写字母
            val nameStart = i
            while (i < n && text[i].isLetter()) i++
            if (i == nameStart) { i++; continue }
            val name = text.substring(nameStart, i).uppercase()
            val values = ArrayList<String>()
            while (i < n && text[i] == '[') {
                val sb = StringBuilder()
                i++
                while (i < n && text[i] != ']') {
                    if (text[i] == '\\' && i + 1 < n) {
                        sb.append(text[i + 1])
                        i += 2
                    } else {
                        sb.append(text[i])
                        i++
                    }
                }
                i++ // ]
                values.add(sb.toString())
            }
            props.add(name to values)
        }
        return props to i
    }
}
