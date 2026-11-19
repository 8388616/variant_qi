package com.variantqi.capturego.game

/**
 * 基本用时 + 读秒计时（沿用网页版 qiMatchTimeControl 的口径）：
 * 先用基本用时；用完后进入读秒，每手重置读秒；读秒用尽消耗一次超时次数并重新读秒；
 * 超时次数也用尽后再超时 → 判负。数点确认期间暂停。
 */
class GameClock(
    val mainMinutes: Int,
    val byoyomiSeconds: Int,
    val maxTimeouts: Int,
) {
    val mainMs: Long = mainMinutes * 60_000L
    val byoyomiMs: Long = byoyomiSeconds * 1_000L

    private val mainLeft = longArrayOf(0L, mainMs, mainMs)
    private val byoyomiLeft = longArrayOf(0L, byoyomiMs, byoyomiMs)
    private val timeoutsLeft = intArrayOf(0, maxTimeouts, maxTimeouts)

    private var active = 0
    private var lastTick = 0L
    private var paused = true

    /** 超时判负的一方（0 表示还没人超时） */
    var loser = 0
        private set

    val isOver: Boolean get() = loser != 0

    fun start(side: Int, now: Long) {
        if (mainLeft[side] <= 0 && byoyomiMs > 0) byoyomiLeft[side] = byoyomiMs
        active = side
        lastTick = now
        paused = false
    }

    /** 换手：先把旧的一方的用时结清，再给新的一方开表 */
    fun switchTo(side: Int, now: Long) {
        settle(now)
        if (mainLeft[side] <= 0 && byoyomiMs > 0) byoyomiLeft[side] = byoyomiMs
        active = side
        lastTick = now
        paused = false
    }

    fun pause(now: Long) {
        settle(now)
        paused = true
    }

    fun resume(now: Long) {
        lastTick = now
        paused = false
    }

    fun stop() {
        paused = true
        active = 0
    }

    /** 结算到 now，返回是否在这一刻发生了超时判负 */
    fun settle(now: Long): Boolean {
        if (paused || active == 0) {
            lastTick = now
            return false
        }
        val side = active
        var dt = (now - lastTick).coerceAtLeast(0)
        lastTick = now
        if (mainLeft[side] > 0) {
            val used = minOf(dt, mainLeft[side])
            mainLeft[side] -= used
            dt -= used
        }
        if (dt > 0 && mainLeft[side] <= 0) {
            if (byoyomiMs <= 0) {
                loser = side
                return true
            }
            byoyomiLeft[side] -= dt
            while (byoyomiLeft[side] <= 0) {
                if (timeoutsLeft[side] > 0) {
                    timeoutsLeft[side]--
                    byoyomiLeft[side] += byoyomiMs
                } else {
                    loser = side
                    return true
                }
            }
        }
        return false
    }

    fun mainRemaining(side: Int): Long = mainLeft[side].coerceAtLeast(0)

    fun byoyomiRemaining(side: Int): Long = byoyomiLeft[side].coerceAtLeast(0)

    fun timeoutsRemaining(side: Int): Int = timeoutsLeft[side].coerceAtLeast(0)

    fun inByoyomi(side: Int): Boolean = mainLeft[side] <= 0

    fun activeSide(): Int = if (paused) 0 else active
}

/** 毫秒 → mm:ss；不足 1 分钟显示 mm:ss 依然更直观 */
fun formatClock(ms: Long): String {
    val total = (ms + 999) / 1000
    val m = total / 60
    val s = total % 60
    return "%d:%02d".format(m, s)
}
