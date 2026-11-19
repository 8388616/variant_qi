package com.variantqi.capturego.game

/** 棋谱里的一手 */
class ImportedMove(val mover: Int, val row: Int, val col: Int, val isPass: Boolean)

/** 与来源格式无关的棋谱中间模型 */
class ImportedRecord(
    val size: Int,
    /** 单位：子（1 子 = 2 目） */
    val komi: Double,
    val handicap: Int,
    /** 开局盘面（让子/编辑棋盘的结果） */
    val opening: IntArray,
    val firstPlayer: Int,
    val moves: List<ImportedMove>,
    val resultText: String?,
)

sealed class ReplayResult {
    class Ok(val session: GameSession) : ReplayResult()
    class Failed(val message: String) : ReplayResult()
}

/**
 * 棋谱回放（照搬网页版 importRecord 的校验与文案）：
 * 坐标越界 / 无法落子 / 禁全同 都会中断并给出「第N手…」的提示；
 * 遇到终局的一手（提子即胜、自杀多颗）就停在那里，结果文案用棋谱里记的。
 */
object RecordReplayer {

    fun replay(record: ImportedRecord): ReplayResult {
        if (record.size !in 7..21) return ReplayResult.Failed("棋谱中棋盘大小无效")
        val session = GameSession(
            size = record.size,
            komi = record.komi,
            handicap = record.handicap,
            firstPlayer = record.firstPlayer,
            openingBoard = record.opening,
        )
        for ((i, m) in record.moves.withIndex()) {
            val label = i + 1
            if (m.isPass) {
                session.pass()
                continue
            }
            if (m.row !in 0 until record.size || m.col !in 0 until record.size) {
                return ReplayResult.Failed("棋谱回放失败：第${label}手坐标越界")
            }
            when (val out = session.playMove(m.row, m.col)) {
                is PlayOutcome.Rejected -> {
                    val reason = when (out.message) {
                        "禁全同。" -> "禁全同"
                        "坐标越界" -> "坐标越界"
                        else -> "无法落子"
                    }
                    return ReplayResult.Failed("棋谱回放失败：第${label}手$reason")
                }
                is PlayOutcome.Played -> if (out.finished != null) return ReplayResult.Ok(session)
            }
        }
        val resultText = record.resultText
        if (resultText != null && session.phase == Phase.PLAYING) {
            session.finishByImportedResult(resultText)
        }
        return ReplayResult.Ok(session)
    }
}

/** 棋盘 → 紧凑开局编码（照搬网页版 encodeOpeningPositionCompact 的 B/W 前缀格式） */
object OpeningPositionCodec {

    fun encode(board: IntArray, size: Int): List<String> {
        val out = ArrayList<String>()
        for (idx in board.indices) {
            val v = board[idx]
            if (v == EMPTY) continue
            val prefix = if (v == BLACK) "B" else "W"
            out.add("$prefix${idx / size},${idx % size}")
        }
        return out
    }

    fun decode(items: List<String>, size: Int): IntArray {
        val board = IntArray(size * size)
        for (s in items) {
            if (s.length < 3) continue
            val prefix = s[0]
            if (prefix != 'B' && prefix != 'W') continue
            val comma = s.indexOf(',')
            if (comma <= 1) continue
            val r = s.substring(1, comma).toIntOrNull() ?: continue
            val c = s.substring(comma + 1).toIntOrNull() ?: continue
            if (r !in 0 until size || c !in 0 until size) continue
            board[r * size + c] = if (prefix == 'B') BLACK else WHITE
        }
        return board
    }
}
