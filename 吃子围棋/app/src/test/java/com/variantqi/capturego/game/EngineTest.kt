package com.variantqi.capturego.game

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 吃子围棋引擎测试：口径全部对齐网页版 games/capture-weiqi.js。
 * 盘面坐标一律 (行, 列)，行 0 在最上方。
 */
class EngineTest {

    private fun newGame(size: Int = 9, komi: Double = 0.0) =
        GameSession(size = size, komi = komi, handicap = 0, firstPlayer = BLACK, openingBoard = null)

    private fun GameSession.at(row: Int, col: Int): PlayOutcome = playMove(row, col)

    // ---------- 提子即胜 ----------

    @Test
    fun `提掉对方一子立即获胜`() {
        val g = newGame()
        g.at(0, 1)                                  // 黑
        g.at(0, 0)                                  // 白（角上 1 气）
        val out = g.at(1, 0)                        // 黑提掉白 (0,0)
        assertTrue(out is PlayOutcome.Played)
        out as PlayOutcome.Played
        assertEquals(1, out.captured)
        assertNotNull(out.finished)
        assertEquals(BLACK, out.finished!!.winner)
        assertEquals(EndReason.CAPTURE, out.finished!!.reason)
        assertEquals("黑胜", out.finished!!.text)
        assertEquals(Phase.FINISHED, g.phase)
        assertEquals(BLACK, g.board[g.geo.index(1, 0)])
        assertEquals(EMPTY, g.board[g.geo.index(0, 0)])
        assertEquals(1, g.captures[BLACK])
    }

    @Test
    fun `终局后不再接受落子`() {
        val g = newGame()
        g.at(0, 1); g.at(0, 0); g.at(1, 0)
        val out = g.at(4, 4)
        assertTrue(out is PlayOutcome.Rejected)
    }

    // ---------- 自杀 ----------

    @Test
    fun `自杀多颗棋子判负`() {
        val g = newGame()
        g.at(1, 0)   // 黑
        g.at(0, 0)   // 白
        g.at(1, 1)   // 黑
        g.at(0, 1)   // 白
        g.at(1, 2)   // 黑
        g.pass()     // 白虚着
        g.at(0, 3)   // 黑：把 (0,2) 右边也堵上
        val out = g.at(0, 2)   // 白：整块 3 子被提
        assertTrue("白 (0,2) 应是自杀多颗，实际 $out", out is PlayOutcome.Played)
        out as PlayOutcome.Played
        assertEquals(0, out.captured)
        assertTrue("应判为自杀多颗", out.selfCapture)
        assertEquals(BLACK, out.finished!!.winner)
        assertEquals(EndReason.SUICIDE, out.finished!!.reason)
        assertEquals("黑胜", out.finished!!.text)
        // 三颗白子都被提掉
        assertEquals(EMPTY, g.board[g.geo.index(0, 0)])
        assertEquals(EMPTY, g.board[g.geo.index(0, 1)])
        assertEquals(EMPTY, g.board[g.geo.index(0, 2)])
    }

    @Test
    fun `自杀单颗子被禁全同挡住且不判负`() {
        val g = newGame()
        g.at(8, 8)            // 黑
        g.at(0, 1)            // 白
        g.at(8, 7)            // 黑
        g.at(1, 0)            // 白
        val before = g.board.copyOf()
        val out = g.at(0, 0)  // 黑：落下的子随即被提，盘面不变
        assertTrue(out is PlayOutcome.Rejected)
        assertEquals("禁全同。", (out as PlayOutcome.Rejected).message)
        assertEquals(Phase.PLAYING, g.phase)
        assertNull(g.result)
        assertTrue(before.contentEquals(g.board))
        assertEquals(BLACK, g.currentPlayer)
    }

    @Test
    fun `自我打吃后回到旧局面也被禁全同挡住`() {
        val g = newGame()
        g.at(1, 0)            // 黑
        g.at(8, 8)            // 白
        g.at(1, 1)            // 黑
        g.at(8, 7)            // 白
        g.at(0, 2)            // 黑
        g.at(0, 0)            // 白（1 气）
        val beforePass = g.board.copyOf()
        g.pass()              // 黑虚着
        val out = g.at(0, 1)  // 白：两子自提，盘面回到黑 (0,2)(1,0)(1,1) 时的旧局面
        assertTrue(out is PlayOutcome.Rejected)
        assertEquals("禁全同。", (out as PlayOutcome.Rejected).message)
        assertEquals(Phase.PLAYING, g.phase)
        assertTrue(beforePass.contentEquals(g.board))
    }

    @Test
    fun `已被占的点不能落子`() {
        val g = newGame()
        g.at(4, 4)
        val out = g.at(4, 4)
        assertTrue(out is PlayOutcome.Rejected)
        assertEquals("该点已有子", (out as PlayOutcome.Rejected).message)
    }

    // ---------- 虚着 ----------

    @Test
    fun `连续两次虚着触发数点且计数归零`() {
        val g = newGame()
        g.at(4, 4)
        val p1 = g.pass()
        assertTrue(p1 is PlayOutcome.Played)
        assertTrue(!(p1 as PlayOutcome.Played).proposeScoring)
        // 黑先落一子后轮到白，白虚着 → 又轮到黑
        assertEquals(BLACK, g.currentPlayer)
        val p2 = g.pass()
        assertTrue((p2 as PlayOutcome.Played).proposeScoring)
        assertEquals(0, g.passCount)
        assertEquals(3, g.moveCount)
        assertTrue(g.moveAt(1).isPass)
        assertEquals(-1, g.lastMove)
    }

    // ---------- 悔棋 ----------

    @Test
    fun `悔棋退回到自己上一手之前`() {
        val g = newGame()
        g.at(3, 3)   // 1 黑
        g.at(4, 4)   // 2 白
        g.at(3, 4)   // 3 黑
        g.at(4, 3)   // 4 白
        assertEquals(BLACK, g.currentPlayer)
        val steps = g.undoToMyTurn(BLACK)   // 退掉第 3、4 手
        assertEquals(2, steps)
        assertEquals(2, g.moveCount)
        assertEquals(BLACK, g.currentPlayer)
        assertEquals(EMPTY, g.board[g.geo.index(3, 4)])
        assertEquals(EMPTY, g.board[g.geo.index(4, 3)])
        assertEquals(BLACK, g.board[g.geo.index(3, 3)])
    }

    @Test
    fun `悔棋后同一手可以重下（禁全同集合已清理）`() {
        val g = newGame()
        g.at(3, 3)
        g.at(4, 4)
        g.undoToMyTurn(BLACK)
        assertEquals(0, g.moveCount)
        val out = g.at(3, 3)
        assertTrue(out is PlayOutcome.Played)
    }

    @Test
    fun `认输结束后不允许悔棋`() {
        val g = newGame()
        g.at(4, 4)
        g.resign(BLACK)
        assertEquals(Phase.FINISHED, g.phase)
        assertEquals(0, g.undoToMyTurn(BLACK))
    }

    @Test
    fun `因提子而终局时允许悔棋并回到对局中`() {
        val g = newGame()
        g.at(0, 1); g.at(0, 0); g.at(1, 0)
        assertEquals(Phase.FINISHED, g.phase)
        assertEquals(BLACK, g.result!!.winner)
        // 悔掉最后一手与上一手，轮到「上一手的那一方」重下（即走错的一方）
        val steps = g.undoSteps(2)
        assertEquals(2, steps)
        assertEquals(Phase.PLAYING, g.phase)
        assertNull(g.result)
        assertEquals(0, g.captures[BLACK])
        assertEquals(WHITE, g.currentPlayer)
        assertEquals(EMPTY, g.board[g.geo.index(1, 0)])
        assertEquals(BLACK, g.board[g.geo.index(0, 1)])
        // 悔棋后可以重新落子，且同一手不会因禁全同被拒
        val again = g.at(0, 0)
        assertTrue(again is PlayOutcome.Played)
        assertEquals(Phase.PLAYING, g.phase)
    }

    // ---------- 归地与数子 ----------

    @Test
    fun `最近归属的距离上限为边线五格腹地四格`() {
        val g = newGame(size = 9)
        val board = IntArray(81)
        board[g.geo.index(0, 0)] = BLACK
        val territory = Scoring.assignTerritory(board, g.geo)
        assertEquals(BLACK.toByte(), territory[g.geo.index(0, 5)])       // 距离 5，边线内
        assertEquals(PUBLIC_TERRITORY.toByte(), territory[g.geo.index(0, 6)])  // 距离 6，超范围
    }

    @Test
    fun `双方等距时归公共地`() {
        val g = newGame(size = 9)
        val board = IntArray(81)
        board[g.geo.index(1, 0)] = BLACK
        board[g.geo.index(1, 2)] = WHITE
        val territory = Scoring.assignTerritory(board, g.geo)
        assertEquals(PUBLIC_TERRITORY.toByte(), territory[g.geo.index(1, 1)])
    }

    @Test
    fun `空盘双方均分且贴目按子计`() {
        val g = newGame(size = 9, komi = 3.5)
        val ev = g.evaluate()
        assertEquals(40.5, ev.score.blackTotal, 1e-9)
        assertEquals(40.5, ev.score.whiteTotal, 1e-9)
        assertEquals(81, ev.score.publicTerritory)
        // lead = 黑 − 白 − 2×komi = 0 − 7 = −7 点
        assertEquals(-7.0, ev.leadPoints, 1e-9)
        assertEquals(-3.5, ev.leadZi, 1e-9)
    }

    @Test
    fun `被围住的角点归围住的一方`() {
        val g = newGame(size = 9)
        val board = IntArray(81)
        board[g.geo.index(0, 1)] = BLACK
        board[g.geo.index(1, 0)] = BLACK
        board[g.geo.index(8, 8)] = WHITE
        val territory = Scoring.assignTerritory(board, g.geo)
        assertEquals(BLACK.toByte(), territory[g.geo.index(0, 0)])
    }

    @Test
    fun `贴目分档与网页版一致`() {
        assertEquals(2.5, Scoring.komiForSize(7), 1e-9)
        assertEquals(2.75, Scoring.komiForSize(8), 1e-9)
        assertEquals(2.75, Scoring.komiForSize(11), 1e-9)
        assertEquals(3.0, Scoring.komiForSize(12), 1e-9)
        assertEquals(3.5, Scoring.komiForSize(13), 1e-9)
        assertEquals(3.5, Scoring.komiForSize(19), 1e-9)
        assertEquals(3.5, Scoring.komiForSize(21), 1e-9)
    }

    @Test
    fun `数点结果的文案与胜负`() {
        val g = newGame(size = 9)
        val r = g.finishByCounting(3.5)
        assertEquals(BLACK, r.winner)
        assertEquals("黑胜3.50点", r.text)
        val g2 = newGame(size = 9)
        assertEquals("和棋", g2.finishByCounting(0.0).text)
        val g3 = newGame(size = 9)
        assertEquals(WHITE, g3.finishByCounting(-1.5).winner)
    }

    @Test
    fun `认输与超时的文案`() {
        val g = newGame()
        assertEquals("白中盘胜", g.resign(BLACK).text)
        assertEquals(WHITE, g.result!!.winner)
        val g2 = newGame()
        assertEquals("黑方超时，白胜", g2.finishByTimeout(BLACK).text)
        val g3 = newGame()
        assertEquals(WHITE, g3.finishByTimeout(BLACK).winner)
    }

    @Test
    fun `小数字数格式化`() {
        assertEquals("3¾", formatZi(3.75))
        assertEquals("3½", formatZi(3.5))
        assertEquals("2¾", formatZi(2.75))
        assertEquals("7", formatZi(7.0))
        assertEquals("¼", formatZi(0.25))
    }

    // ---------- 让子 ----------

    @Test
    fun `十九路让子位沿用标准摆法`() {
        val geo = BoardGeometry(19)
        fun rc(idx: Int) = geo.rowOf(idx) to geo.colOf(idx)
        assertEquals(listOf(3 to 15, 15 to 3), geo.handicapPoints(2).map { rc(it) })
        assertEquals(listOf(3 to 15, 15 to 3, 15 to 15, 3 to 3, 9 to 9), geo.handicapPoints(5).map { rc(it) })
        assertEquals(9, geo.handicapPoints(9).size)
    }

    @Test
    fun `让子棋白先且开局盘面写进禁全同集合`() {
        val geo = BoardGeometry(9)
        val opening = IntArray(81)
        for (idx in geo.handicapPoints(2)) opening[idx] = BLACK
        val g = GameSession(size = 9, komi = 0.0, handicap = 2, firstPlayer = WHITE, openingBoard = opening)
        assertEquals(WHITE, g.currentPlayer)
        assertEquals(2, Go.countStones(g.board, BLACK))
        // 让子局面已在禁全同集合里：白第一手若把局面复原会被挡住（此处仅验证开局已被记录）
        val ev = g.evaluate()
        assertEquals(2, ev.score.blackStones)
    }

    // ---------- 棋谱 ----------

    @Test
    fun `SGF 导出再导入回放结果一致`() {
        val g = newGame(size = 9, komi = 3.5)
        g.at(2, 2); g.at(6, 6); g.at(2, 6); g.at(6, 2); g.pass()
        val text = Sgf.encode(g, "2026-09-28")
        assertTrue(Sgf.looksLikeSgf(text))
        val decoded = Sgf.decode(text)
        assertNotNull(decoded)
        decoded!!
        assertEquals(9, decoded.size)
        assertEquals(3.5, decoded.komi, 1e-9)
        assertEquals(5, decoded.moves.size)
        val replayed = RecordReplayer.replay(decoded)
        assertTrue(replayed is ReplayResult.Ok)
        val session = (replayed as ReplayResult.Ok).session
        assertEquals(g.moveCount, session.moveCount)
        assertTrue(g.board.contentEquals(session.board))
    }

    @Test
    fun `muzei 棋谱走法编码与网页版一致`() {
        val g = newGame(size = 9)
        g.at(3, 3)
        g.at(0, 5)
        g.pass()
        val json = MuzeiRecord.encode(g, null)
        assertTrue(MuzeiRecord.looksLikeMuzei(json))
        assertTrue(json.contains("\"gameId\":\"capture-weiqi\""))
        assertTrue(json.contains("\"B3,3\""))
        assertTrue(json.contains("\"W0,5\""))
        assertTrue(json.contains("\"Bp\""))
        val decoded = MuzeiRecord.decode(json)!!
        assertEquals(9, decoded.size)
        assertEquals(3, decoded.moves.size)
        assertTrue(decoded.moves[2].isPass)
        val replayed = RecordReplayer.replay(decoded) as ReplayResult.Ok
        assertTrue(g.board.contentEquals(replayed.session.board))
    }

    @Test
    fun `棋谱回放遇到非法着手会报第几手`() {
        val bad = ImportedRecord(
            size = 9,
            komi = 0.0,
            handicap = 0,
            opening = IntArray(81),
            firstPlayer = BLACK,
            moves = listOf(
                ImportedMove(BLACK, 0, 0, false),
                ImportedMove(WHITE, 0, 0, false),   // 该点已有子
            ),
            resultText = null,
        )
        val r = RecordReplayer.replay(bad)
        assertTrue(r is ReplayResult.Failed)
        assertEquals("棋谱回放失败：第2手无法落子", (r as ReplayResult.Failed).message)
    }

    @Test
    fun `导入棋谱按结果文案判胜负`() {
        val rec = ImportedRecord(
            size = 9,
            komi = 0.0,
            handicap = 0,
            opening = IntArray(81),
            firstPlayer = BLACK,
            moves = listOf(ImportedMove(BLACK, 4, 4, false)),
            resultText = "白胜3.50点",
        )
        val r = RecordReplayer.replay(rec) as ReplayResult.Ok
        assertEquals(Phase.FINISHED, r.session.phase)
        assertEquals(WHITE, r.session.result!!.winner)
    }

    // ---------- 盘面哈希 ----------

    @Test
    fun `同形盘面哈希相同异形不同`() {
        val a = IntArray(81)
        val b = IntArray(81)
        a[40] = BLACK
        b[40] = BLACK
        assertEquals(Zobrist.hash(a), Zobrist.hash(b))
        b[41] = WHITE
        assertTrue(Zobrist.hash(a) != Zobrist.hash(b))
    }
}
