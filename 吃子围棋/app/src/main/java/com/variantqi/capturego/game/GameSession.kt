package com.variantqi.capturego.game

/** 一手棋；index < 0 表示虚着 */
class MoveRecord(val mover: Int, val index: Int) {
    val isPass: Boolean get() = index < 0
}

/** 某一时刻的完整局面快照，供悔棋与复盘使用 */
class Snapshot(
    val board: IntArray,
    /** 该局面下的行棋方 */
    val currentPlayer: Int,
    /** 最后一手的点位，-1 表示无（开局或虚着之后） */
    val lastMove: Int,
    val passCount: Int,
    val captures: IntArray,
    val zobrist: Long,
)

enum class Phase { PLAYING, FINISHED }

enum class EndReason { CAPTURE, SUICIDE, COUNTING, RESIGN, DRAW, TIMEOUT }

/** 终局结果；winner 为 BLACK / WHITE，0 表示和棋 */
class GameResult(
    val winner: Int,
    val reason: EndReason,
    /** 写入棋谱的文案（照搬网页版 recordResultText） */
    val text: String,
    val leadPoints: Double? = null,
)

sealed class PlayOutcome {
    class Rejected(val message: String) : PlayOutcome()

    class Played(
        /** 本手提掉的对方子数 */
        val captured: Int,
        /** 本手是否为自杀多颗（对方胜） */
        val selfCapture: Boolean,
        /** 本手直接终局时的结果 */
        val finished: GameResult?,
        /** 连续两次虚着，应由界面发起数点 */
        val proposeScoring: Boolean = false,
    ) : PlayOutcome()
}

/**
 * 吃子围棋对局状态机。规则口径照搬网页版 games/capture-weiqi.js：
 *   提到对方任意一子 → 落子方立即获胜
 *   自杀多颗（落下的子连同别的己方子一起被提）→ 对方立即获胜
 *   自杀单颗（盘面完全不变）→ 被禁全同挡住，不许落子，不判负
 *   禁全同：新盘面等于当前盘面或在历史局面集合里 → 拒绝
 */
class GameSession(
    val size: Int,
    var komi: Double = Scoring.komiForSize(size),
    var handicap: Int = 0,
    firstPlayer: Int = BLACK,
    openingBoard: IntArray? = null,
) {

    val geo = BoardGeometry(size)

    /** 开局盘面（让子/编辑棋盘的结果），禁全同集合里也会有它 */
    val initialBoard: IntArray = openingBoard?.copyOf() ?: IntArray(size * size)

    /** 各时刻快照：snapshots[0] 为开局，snapshots[k] 为第 k 手之后 */
    private val snapshots = ArrayList<Snapshot>()

    /** 已下的着手，moves.size == snapshots.size - 1 */
    private val moves = ArrayList<MoveRecord>()

    /** 禁全同：出现过的盘面哈希 */
    private val superko = HashSet<Long>()

    /** captures[color] = 该方提掉的对方子数 */
    val captures = IntArray(3)

    var board: IntArray = initialBoard.copyOf()
        private set

    var currentPlayer: Int = firstPlayer
        private set

    var lastMove: Int = -1
        private set

    var passCount: Int = 0
        private set

    var phase: Phase = Phase.PLAYING
        private set

    var result: GameResult? = null
        private set

    /** 每点当前棋子的手数（1 起），0 表示无 */
    private val stoneAge = IntArray(size * size)

    init {
        val snap = Snapshot(initialBoard.copyOf(), firstPlayer, -1, 0, IntArray(3), Zobrist.hash(initialBoard))
        snapshots.add(snap)
        superko.add(snap.zobrist)
    }

    val moveCount: Int get() = moves.size

    val currentMoveNumber: Int get() = moves.size + 1

    fun moveAt(k: Int): MoveRecord = moves[k]

    fun movesList(): List<MoveRecord> = moves

    /** 第 step 手的盘面：step=0 为开局 */
    fun boardAt(step: Int): IntArray = snapshots[step.coerceIn(0, snapshots.size - 1)].board

    /** 第 step 手时的行棋方 */
    fun playerAt(step: Int): Int = snapshots[step.coerceIn(0, snapshots.size - 1)].currentPlayer

    /** 第 step 手时的最后一手点位 */
    fun lastMoveAt(step: Int): Int = snapshots[step.coerceIn(0, snapshots.size - 1)].lastMove

    /** 当前盘面每一点的手数（1 起，0 表示无子） */
    fun stoneNumbers(): IntArray = stoneAge.copyOf()

    /** 某一步时每一点的手数 */
    fun stoneNumbersAt(step: Int): IntArray {
        val ages = IntArray(size * size)
        for (k in 0 until step.coerceAtMost(moves.size)) {
            val m = moves[k]
            if (!m.isPass) ages[m.index] = k + 1
        }
        return ages
    }

    /** 落子。坐标越界／该点有子／禁全同都会返回 Rejected */
    fun playMove(row: Int, col: Int): PlayOutcome {
        if (phase != Phase.PLAYING) return PlayOutcome.Rejected("对局已结束")
        if (!geo.inBounds(row, col)) return PlayOutcome.Rejected("坐标越界")
        val idx = geo.index(row, col)
        if (board[idx] != EMPTY) return PlayOutcome.Rejected("该点已有子")

        val mover = currentPlayer
        val next = Go.placeStone(board, geo, idx, mover)
            ?: return PlayOutcome.Rejected("该点已有子")
        val opp = opponentOf(mover)
        val captured = Go.countStones(board, opp) - Go.countStones(next, opp)
        val hash = Zobrist.hash(next)

        // 禁全同优先：自杀单颗子时盘面不变，这种着手直接禁止，不判负
        if (next.contentEquals(board) || superko.contains(hash)) {
            return PlayOutcome.Rejected("禁全同。")
        }

        val placedSurvives = next[idx] == mover
        val finished: GameResult? = when {
            captured > 0 -> GameResult(mover, EndReason.CAPTURE, if (mover == BLACK) "黑胜" else "白胜")
            placedSurvives -> null
            else -> GameResult(opp, EndReason.SUICIDE, if (opp == BLACK) "黑胜" else "白胜")
        }

        if (captured > 0) captures[mover] += captured
        commit(next, idx, if (finished != null) currentPlayer else opp, 0)
        if (finished != null) {
            phase = Phase.FINISHED
            result = finished
        }
        return PlayOutcome.Played(
            captured = captured,
            selfCapture = finished?.reason == EndReason.SUICIDE,
            finished = finished,
        )
    }

    /** 虚着。连续两次虚着由界面接手续行数点 */
    fun pass(): PlayOutcome {
        if (phase != Phase.PLAYING) return PlayOutcome.Rejected("对局已结束")
        val mover = currentPlayer
        val newPassCount = passCount + 1
        val propose = newPassCount >= 2
        // 与网页版一致：触发数点后计数器归零，若对方拒绝数点则需重新累计两次虚着
        val storedPassCount = if (propose) 0 else newPassCount
        commit(board.copyOf(), -1, opponentOf(mover), storedPassCount)
        return PlayOutcome.Played(captured = 0, selfCapture = false, finished = null, proposeScoring = propose)
    }

    /**
     * 悔棋：退回到 slot 自己上一手之前（对方刚下完就退两手），与网页版 weiqiRequestUndo 一致。
     * 另外放开一种本地对局才有的情况：因某一手（提子即胜 / 自杀多颗）而终局时也允许悔棋，
     * 认输、和棋、数点确认、超时这几种终局仍然禁止。
     */
    fun undoToMyTurn(slot: Int): Int {
        if (!canUndo()) return 0
        var steps = 0
        for (i in moves.indices.reversed()) {
            steps++
            if (moves[i].mover == slot) break
        }
        if (steps == 0 || steps > moves.size) return 0
        return popMoves(steps)
    }

    /** 悔掉最后 n 手（终局后反悔最后一手时用） */
    fun undoSteps(n: Int): Int {
        if (!canUndo()) return 0
        val steps = n.coerceIn(0, moves.size)
        if (steps == 0) return 0
        return popMoves(steps)
    }

    /** 对局中随时可悔；因某一手（提子即胜／自杀多颗）终局时也允许，其余终局方式禁止 */
    fun canUndo(): Boolean {
        if (phase == Phase.PLAYING) return true
        val reason = result?.reason
        return reason == EndReason.CAPTURE || reason == EndReason.SUICIDE
    }

    private fun popMoves(steps: Int): Int {
        repeat(steps) {
            val removed = snapshots.removeAt(snapshots.size - 1)
            superko.remove(removed.zobrist)
            moves.removeAt(moves.size - 1)
        }
        val last = snapshots.last()
        board = last.board.copyOf()
        currentPlayer = last.currentPlayer
        lastMove = last.lastMove
        passCount = last.passCount
        java.lang.System.arraycopy(last.captures, 0, captures, 0, 3)
        rebuildStoneAge()
        // 若上一手把对局判终了，悔棋后回到对局中
        phase = Phase.PLAYING
        result = null
        return steps
    }

    /** 认输 */
    fun resign(slot: Int): GameResult {
        val winner = opponentOf(slot)
        val r = GameResult(winner, EndReason.RESIGN, if (winner == BLACK) "黑中盘胜" else "白中盘胜")
        phase = Phase.FINISHED
        result = r
        return r
    }

    /** 和棋 */
    fun agreeDraw(): GameResult {
        val r = GameResult(0, EndReason.DRAW, "和棋")
        phase = Phase.FINISHED
        result = r
        return r
    }

    /** 双方确认数点结果（lead 单位为「点」＝目） */
    fun finishByCounting(leadPoints: Double): GameResult {
        val winner = when {
            leadPoints > 0 -> BLACK
            leadPoints < 0 -> WHITE
            else -> 0
        }
        val r = GameResult(winner, EndReason.COUNTING, countingResultText(leadPoints), leadPoints)
        phase = Phase.FINISHED
        result = r
        return r
    }

    /** 导入棋谱时按棋谱里记的结果收尾（照搬网页版 parseResultTextToWinner） */
    fun finishByImportedResult(text: String): GameResult {
        val winner = when {
            text == "和棋" || text == "draw" -> 0
            text.contains("白胜") -> WHITE
            text.contains("黑胜") -> BLACK
            else -> 0
        }
        val r = GameResult(winner, EndReason.COUNTING, text)
        phase = Phase.FINISHED
        result = r
        return r
    }

    /** 超时判负 */
    fun finishByTimeout(loser: Int): GameResult {
        val winner = opponentOf(loser)
        val text = if (loser == BLACK) "黑方超时，白胜" else "白方超时，黑胜"
        val r = GameResult(winner, EndReason.TIMEOUT, text)
        phase = Phase.FINISHED
        result = r
        return r
    }

    private fun commit(newBoard: IntArray, idx: Int, nextPlayer: Int, newPassCount: Int) {
        val hash = Zobrist.hash(newBoard)
        val snap = Snapshot(newBoard.copyOf(), nextPlayer, idx, newPassCount, captures.copyOf(), hash)
        snapshots.add(snap)
        moves.add(MoveRecord(currentPlayer, idx))
        superko.add(hash)
        board = newBoard.copyOf()
        currentPlayer = nextPlayer
        lastMove = idx
        passCount = newPassCount
        if (idx >= 0) stoneAge[idx] = moves.size
    }

    private fun rebuildStoneAge() {
        java.util.Arrays.fill(stoneAge, 0)
        for (k in moves.indices) {
            val m = moves[k]
            if (!m.isPass) stoneAge[m.index] = k + 1
        }
    }

    /** 当前盘面的最近归属评估（形势判断与数点共用同一算法） */
    fun evaluate(): Evaluation = Scoring.evaluate(board, geo, komi)

    companion object {
        /** 数点结果文案（与网页版 setScoreResultTextByLead 一致） */
        fun countingResultText(leadPoints: Double): String {
            if (!leadPoints.isFinite() || leadPoints == 0.0) return "和棋"
            val side = if (leadPoints > 0) "黑" else "白"
            return side + "胜" + String.format("%.2f", kotlin.math.abs(leadPoints)) + "点"
        }
    }

    /** 某一手之后的评估，供复盘看形势 */
    fun evaluateAt(step: Int): Evaluation = Scoring.evaluate(boardAt(step), geo, komi)
}
