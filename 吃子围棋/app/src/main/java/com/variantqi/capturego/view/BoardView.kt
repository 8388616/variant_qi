package com.variantqi.capturego.view

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.util.AttributeSet
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import androidx.core.content.res.ResourcesCompat
import com.variantqi.capturego.R
import com.variantqi.capturego.game.BLACK
import com.variantqi.capturego.game.BoardGeometry
import com.variantqi.capturego.game.EMPTY
import com.variantqi.capturego.game.PUBLIC_TERRITORY
import com.variantqi.capturego.game.WHITE
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** 提子淡出动画用的一颗"幽灵"棋子 */
private class GhostStone(val index: Int, val color: Int, val startTime: Long)

/**
 * 自绘棋盘：奶油甜点风。
 * 负责画盘面/网格/星位/坐标/棋子/最后一手标记/手数/领地覆盖层，并处理点击、缩放、拖动与落子动画。
 * 只做显示与手势，不含任何规则判断。
 */
class BoardView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0,
) : View(context, attrs, defStyleAttr) {

    // ---------- 数据 ----------

    var boardSize: Int = 19
        private set

    private var geo = BoardGeometry(19)
    private var board: IntArray = IntArray(19 * 19)
    private var stoneNumbers: IntArray? = null
    private var lastMove: Int = -1
    private var territory: ByteArray? = null

    /** 提子后淡出中的棋子 */
    private val ghosts = ArrayList<GhostStone>()

    /** 刚落下的一手（缩放进入动画） */
    private var placedIndex = -1
    private var placedColor = 0
    private var placedAt = 0L

    // ---------- 显示选项 ----------

    var palette: BoardPalette = BoardThemes.byId("cream").light
        set(value) {
            field = value
            shaderKey = ""
            invalidate()
        }

    var showCoordinates: Boolean = false
        set(value) { field = value; requestLayout(); invalidate() }

    var showNumbers: Boolean = false
        set(value) { field = value; invalidate() }

    /** 复盘/编辑态可关掉点击落子 */
    var interactive: Boolean = true

    /** 「落子二次确认」时预览的那一点（-1 表示无） */
    var previewPoint: Int = -1
        set(value) {
            field = value
            invalidate()
        }

    var previewColor: Int = BLACK

    // ---------- 回调 ----------

    var onPointTapped: ((row: Int, col: Int) -> Unit)? = null

    // ---------- 布局与变换 ----------

    private val boardRect = RectF()
    private var cell = 40f
    private var originX = 0f
    private var originY = 0f

    private var scale = 1f
    private var transX = 0f
    private var transY = 0f

    // ---------- 画笔 ----------

    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
    }
    private val stonePaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val shadowPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
    }
    private val markerPath = Path()
    private val roundRect = RectF()
    private val clipPath = Path()

    private var blackShader: RadialGradient? = null
    private var whiteShader: RadialGradient? = null
    private var shadowShader: RadialGradient? = null
    private var shaderKey = ""

    private val cuteTypeface: Typeface? by lazy {
        runCatching { ResourcesCompat.getFont(context, R.font.cute_round) }.getOrNull()
    }

    private val gestureDetector = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
        override fun onDown(e: MotionEvent): Boolean = true

        override fun onSingleTapUp(e: MotionEvent): Boolean {
            if (!interactive) return false
            val p = hitPoint(e.x, e.y) ?: return false
            onPointTapped?.invoke(geo.rowOf(p), geo.colOf(p))
            return true
        }

        override fun onScroll(e1: MotionEvent?, e2: MotionEvent, dx: Float, dy: Float): Boolean {
            if (scale <= 1.01f) return false
            onPan(-dx, -dy)
            return true
        }

        override fun onDoubleTap(e: MotionEvent): Boolean {
            resetView()
            return true
        }
    })

    private val scaleDetector = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        override fun onScale(detector: ScaleGestureDetector): Boolean {
            val old = scale
            val next = (scale * detector.scaleFactor).coerceIn(1f, 6f)
            if (abs(next - old) < 1e-4f) return false
            // 保持捏合焦点不动
            val cx = width / 2f
            val cy = height / 2f
            transX = detector.focusX - cx - (detector.focusX - transX - cx) * next / old
            transY = detector.focusY - cy - (detector.focusY - transY - cy) * next / old
            scale = next
            clampTranslation()
            invalidate()
            return true
        }
    })

    // ---------- 对外接口 ----------

    fun setBoardSize(size: Int) {
        if (size == boardSize) return
        boardSize = size
        geo = BoardGeometry(size)
        board = IntArray(size * size)
        stoneNumbers = null
        lastMove = -1
        territory = null
        ghosts.clear()
        placedIndex = -1
        requestLayout()
        resetView()
        invalidate()
    }

    /**
     * 刷新盘面。
     * @param animate 是否播放落子/提子动画（与上一帧比较得出）
     */
    fun setPosition(
        board: IntArray,
        lastMove: Int,
        numbers: IntArray?,
        territory: ByteArray?,
        animate: Boolean,
    ) {
        val old = this.board
        if (animate && old.size == board.size) {
            // 找出新落下的子与被提掉的子
            var newlyPlaced = -1
            for (i in board.indices) {
                if (board[i] != EMPTY && old[i] == EMPTY) { newlyPlaced = i; break }
            }
            for (i in old.indices) {
                if (old[i] != EMPTY && board[i] == EMPTY) {
                    ghosts.add(GhostStone(i, old[i], System.currentTimeMillis()))
                }
            }
            if (newlyPlaced >= 0) {
                placedIndex = newlyPlaced
                placedColor = board[newlyPlaced]
                placedAt = System.currentTimeMillis()
            }
        }
        this.board = board.copyOf()
        this.lastMove = lastMove
        this.stoneNumbers = numbers
        this.territory = territory
        if (!animate) {
            ghosts.clear()
            placedIndex = -1
        }
        invalidate()
    }

    fun resetView() {
        scale = 1f
        transX = 0f
        transY = 0f
        invalidate()
    }

    // ---------- 尺寸与坐标 ----------

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        val inset = resources.displayMetrics.density * 5f
        boardRect.set(inset, inset, w - inset, h - inset)
        val avail = min(boardRect.width(), boardRect.height())
        // 外缘留白（以格为单位）：显示坐标时留得更多
        val first = if (showCoordinates) 1.45f else 0.85f
        cell = avail / ((boardSize - 1) + 2 * first)
        originX = boardRect.centerX() - (boardSize - 1) * cell / 2f
        originY = boardRect.centerY() - (boardSize - 1) * cell / 2f
        buildShaders()
    }

    private fun buildShaders() {
        val key = "$cell-$boardSize"
        if (key == shaderKey) return
        shaderKey = key
        val r = cell * STONE_RATIO
        blackShader = RadialGradient(
            -r * 0.34f, -r * 0.36f, r * 1.65f,
            intArrayOf(palette.blackHigh, blend(palette.blackHigh, palette.blackLow, 0.55f), palette.blackLow),
            floatArrayOf(0f, 0.5f, 1f), Shader.TileMode.CLAMP,
        )
        whiteShader = RadialGradient(
            -r * 0.34f, -r * 0.36f, r * 1.65f,
            intArrayOf(palette.whiteHigh, blend(palette.whiteHigh, palette.whiteLow, 0.5f), palette.whiteLow),
            floatArrayOf(0f, 0.5f, 1f), Shader.TileMode.CLAMP,
        )
        shadowShader = RadialGradient(
            r * 0.10f, r * 0.22f, r * 1.25f,
            intArrayOf(0x40000000, 0x1A000000, 0x00000000),
            floatArrayOf(0f, 0.55f, 1f), Shader.TileMode.CLAMP,
        )
    }

    private fun pointX(col: Int) = originX + col * cell
    private fun pointY(row: Int) = originY + row * cell

    private fun hitPoint(x: Float, y: Float): Int? {
        val cx = width / 2f
        val cy = height / 2f
        val bx = cx + (x - transX - cx) / scale
        val by = cy + (y - transY - cy) / scale
        val col = ((bx - originX) / cell).roundToInt()
        val row = ((by - originY) / cell).roundToInt()
        if (col < 0 || col >= boardSize || row < 0 || row >= boardSize) return null
        val dx = bx - pointX(col)
        val dy = by - pointY(row)
        if (dx * dx + dy * dy > (cell * 0.72f) * (cell * 0.72f)) return null
        return row * boardSize + col
    }

    private fun onPan(dx: Float, dy: Float) {
        transX += dx
        transY += dy
        clampTranslation()
        invalidate()
    }

    private fun clampTranslation() {
        val mx = (scale - 1f) * width / 2f
        val my = (scale - 1f) * height / 2f
        transX = transX.coerceIn(-mx, mx)
        transY = transY.coerceIn(-my, my)
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        scaleDetector.onTouchEvent(event)
        if (!scaleDetector.isInProgress) gestureDetector.onTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_UP) performClick()
        return true
    }

    override fun performClick(): Boolean = super.performClick()

    // ---------- 绘制 ----------

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (cell <= 0f) return
        canvas.save()
        canvas.translate(transX, transY)
        canvas.scale(scale, scale, width / 2f, height / 2f)

        drawBoardSurface(canvas)
        drawGrid(canvas)
        drawTerritory(canvas)
        drawStones(canvas)
        drawPreview(canvas)
        drawLastMove(canvas)
        drawNumbers(canvas)
        drawCoordinates(canvas)

        canvas.restore()
        if (hasRunningAnimation()) postInvalidateOnAnimation()
    }

    private fun drawBoardSurface(canvas: Canvas) {
        val radius = cell * 0.9f
        roundRect.set(boardRect)
        clipPath.reset()
        clipPath.addRoundRect(boardRect, radius, radius, Path.Direction.CW)

        fillPaint.shader = null
        fillPaint.style = Paint.Style.FILL
        fillPaint.color = palette.boardFill
        canvas.drawRoundRect(boardRect, radius, radius, fillPaint)

        if (palette.woodGrain) {
            canvas.save()
            canvas.clipPath(clipPath)
            // 很淡的手绘感木纹：细、稀、起伏小，别抢棋子的视觉
            linePaint.color = palette.grainColor
            linePaint.strokeWidth = cell * 0.02f
            var y = boardRect.top + cell * 0.6f
            var i = 0
            while (y < boardRect.bottom) {
                val amp = cell * (0.03f + 0.02f * (i % 2))
                val path = Path()
                path.moveTo(boardRect.left - cell, y)
                var x = boardRect.left - cell
                var k = 0
                while (x < boardRect.right + cell) {
                    path.quadTo(x + cell * 0.9f, y + if (k % 2 == 0) amp else -amp, x + cell * 1.8f, y)
                    x += cell * 1.8f
                    k++
                }
                canvas.drawPath(path, linePaint)
                y += cell * 1.8f
                i++
            }
            canvas.restore()
        }

        linePaint.color = palette.boardEdge
        linePaint.strokeWidth = cell * 0.06f
        canvas.drawRoundRect(boardRect, radius, radius, linePaint)
    }

    private fun drawGrid(canvas: Canvas) {
        linePaint.color = palette.gridLine
        linePaint.strokeWidth = max(1f, cell * 0.045f)
        val left = pointX(0)
        val right = pointX(boardSize - 1)
        val top = pointY(0)
        val bottom = pointY(boardSize - 1)
        for (i in 0 until boardSize) {
            val x = pointX(i)
            canvas.drawLine(x, top, x, bottom, linePaint)
            val y = pointY(i)
            canvas.drawLine(left, y, right, y, linePaint)
        }

        // 星位
        fillPaint.shader = null
        fillPaint.color = palette.star
        val r = cell * 0.10f
        for (idx in geo.starPoints) {
            canvas.drawCircle(pointX(geo.colOf(idx)), pointY(geo.rowOf(idx)), r, fillPaint)
        }
    }

    private fun drawTerritory(canvas: Canvas) {
        val terr = territory ?: return
        fillPaint.shader = null
        linePaint.style = Paint.Style.STROKE
        val r = cell * 0.21f
        for (i in board.indices) {
            if (board[i] != EMPTY) continue
            val (fill, edge) = when (terr[i].toInt()) {
                BLACK -> palette.territoryBlack to palette.territoryBlackEdge
                WHITE -> palette.territoryWhite to palette.territoryWhiteEdge
                PUBLIC_TERRITORY -> palette.territoryPublic to 0
                else -> continue
            }
            val cx = pointX(geo.colOf(i))
            val cy = pointY(geo.rowOf(i))
            val rr = RectF(cx - r, cy - r, cx + r, cy + r)
            fillPaint.color = fill
            canvas.drawRoundRect(rr, r * 0.72f, r * 0.72f, fillPaint)
            if (edge != 0) {
                linePaint.color = edge
                linePaint.strokeWidth = max(1f, cell * 0.035f)
                canvas.drawRoundRect(rr, r * 0.72f, r * 0.72f, linePaint)
            }
        }
        linePaint.style = Paint.Style.STROKE
    }

    private fun drawStones(canvas: Canvas) {
        val now = System.currentTimeMillis()
        val r = cell * STONE_RATIO

        // 提子淡出
        val it = ghosts.iterator()
        while (it.hasNext()) {
            val g = it.next()
            val t = (now - g.startTime) / CAPTURE_MS.toFloat()
            if (t >= 1f) {
                it.remove()
                continue
            }
            val cx = pointX(geo.colOf(g.index))
            val cy = pointY(geo.rowOf(g.index))
            val grow = 1f + 0.28f * t
            shadowPaint.shader = shadowShader
            canvas.save()
            canvas.translate(cx, cy)
            canvas.scale(grow, grow)
            canvas.drawCircle(0f, 0f, r, shadowPaint)
            canvas.restore()
            stonePaint.shader = if (g.color == BLACK) blackShader else whiteShader
            stonePaint.alpha = ((1f - t) * 255).toInt().coerceIn(0, 255)
            canvas.save()
            canvas.translate(cx, cy)
            canvas.scale(grow, grow)
            canvas.drawCircle(0f, 0f, r, stonePaint)
            canvas.restore()
            stonePaint.alpha = 255
        }

        for (i in board.indices) {
            val color = board[i]
            if (color == EMPTY) continue
            val cx = pointX(geo.colOf(i))
            val cy = pointY(geo.rowOf(i))

            var grow = 1f
            var alpha = 255
            if (i == placedIndex && now - placedAt < PLACE_MS) {
                val t = (now - placedAt) / PLACE_MS.toFloat()
                // 弹性放大：0.55 → 1.06 → 1.0
                grow = if (t < 0.65f) 0.55f + (1.08f - 0.55f) * easeOutBack(t / 0.65f)
                else 1.08f - 0.08f * ((t - 0.65f) / 0.35f)
                alpha = (60 + 195 * min(1f, t / 0.35f)).toInt()
            }

            shadowPaint.shader = shadowShader
            shadowPaint.alpha = (110 * (alpha / 255f)).toInt().coerceIn(0, 255)
            canvas.save()
            canvas.translate(cx, cy + r * 0.08f)
            canvas.scale(grow, grow)
            canvas.drawCircle(0f, 0f, r * 1.02f, shadowPaint)
            canvas.restore()

            stonePaint.shader = if (color == BLACK) blackShader else whiteShader
            stonePaint.alpha = alpha
            canvas.save()
            canvas.translate(cx, cy)
            canvas.scale(grow, grow)
            canvas.drawCircle(0f, 0f, r, stonePaint)
            canvas.restore()

            linePaint.color = if (color == BLACK) palette.blackEdge else palette.whiteEdge
            linePaint.strokeWidth = max(1f, cell * 0.03f)
            linePaint.alpha = alpha
            canvas.drawCircle(cx, cy, r, linePaint)
            linePaint.alpha = 255
            stonePaint.alpha = 255
        }
    }

    /** 二次确认时的半透明预览棋子 */
    private fun drawPreview(canvas: Canvas) {
        val idx = previewPoint
        if (idx < 0 || idx >= board.size || board[idx] != EMPTY) return
        val r = cell * STONE_RATIO
        stonePaint.shader = if (previewColor == BLACK) blackShader else whiteShader
        stonePaint.alpha = 130
        canvas.save()
        canvas.translate(pointX(geo.colOf(idx)), pointY(geo.rowOf(idx)))
        canvas.drawCircle(0f, 0f, r, stonePaint)
        canvas.restore()
        stonePaint.alpha = 255
        linePaint.color = palette.marker
        linePaint.strokeWidth = max(1.5f, cell * 0.05f)
        canvas.drawCircle(pointX(geo.colOf(idx)), pointY(geo.rowOf(idx)), r, linePaint)
    }

    /** 最后一手标记：画在棋子内右上的小花瓣（与网页版口径一致：有棋子时画在内，无棋子时画在点上） */
    private fun drawLastMove(canvas: Canvas) {
        val idx = lastMove
        if (idx < 0 || idx >= board.size) return
        val cx = pointX(geo.colOf(idx))
        val cy = pointY(geo.rowOf(idx))
        val color = board[idx]
        val onStone = color != EMPTY
        val centerX = if (onStone) cx + cell * 0.176f else cx
        val centerY = if (onStone) cy - cell * 0.176f else cy
        val rOuter = cell * (if (onStone) 0.15f else 0.18f)
        val rInner = rOuter * 0.42f

        markerPath.reset()
        val petals = 4
        for (k in 0 until petals * 2) {
            val angle = Math.PI * k / petals - Math.PI / 2
            val rr = if (k % 2 == 0) rOuter else rInner
            val px = centerX + (rr * Math.cos(angle)).toFloat()
            val py = centerY + (rr * Math.sin(angle)).toFloat()
            if (k == 0) markerPath.moveTo(px, py) else markerPath.lineTo(px, py)
        }
        markerPath.close()

        fillPaint.shader = null
        fillPaint.color = if (onStone && color == BLACK) Color.WHITE else palette.marker
        canvas.drawPath(markerPath, fillPaint)
    }

    private fun drawNumbers(canvas: Canvas) {
        if (!showNumbers) return
        val nums = stoneNumbers ?: return
        textPaint.typeface = cuteTypeface
        textPaint.textSize = cell * 0.52f
        for (i in board.indices) {
            val color = board[i]
            if (color == EMPTY) continue
            val n = nums.getOrElse(i) { 0 }
            if (n <= 0) continue
            textPaint.color = if (color == BLACK) Color.WHITE else Color.BLACK
            val cx = pointX(geo.colOf(i))
            val cy = pointY(geo.rowOf(i)) - (textPaint.descent() + textPaint.ascent()) / 2f
            canvas.drawText(n.toString(), cx, cy, textPaint)
        }
    }

    private fun drawCoordinates(canvas: Canvas) {
        if (!showCoordinates) return
        textPaint.typeface = cuteTypeface
        textPaint.textSize = cell * 0.46f
        textPaint.color = palette.coord
        val left = pointX(0)
        val bottom = pointY(boardSize - 1)
        // 列字母：A 起、跳过 I，画在下方
        for (c in 0 until boardSize) {
            canvas.drawText(columnLabel(c), pointX(c), bottom + cell * 0.75f, textPaint)
        }
        // 行数字：画在左侧，最下一行为 1
        for (r in 0 until boardSize) {
            val y = pointY(r) - (textPaint.descent() + textPaint.ascent()) / 2f
            canvas.drawText((boardSize - r).toString(), left - cell * 0.82f, y, textPaint)
        }
    }

    private fun hasRunningAnimation(): Boolean {
        if (ghosts.isNotEmpty()) return true
        return placedIndex >= 0 && System.currentTimeMillis() - placedAt < PLACE_MS
    }

    companion object {
        /** 棋子半径 ÷ 格宽 */
        const val STONE_RATIO = 0.455f
        private const val PLACE_MS = 220L
        private const val CAPTURE_MS = 260L

        private val LETTERS = buildString {
            var ch = 'A'
            while (length < 26) {
                if (ch != 'I') append(ch)
                ch++
            }
        }.toCharArray()

        fun columnLabel(col: Int): String =
            if (col < LETTERS.size) LETTERS[col].toString() else "?"

        fun easeOutBack(t: Float): Float {
            val c1 = 1.70158f
            val c3 = c1 + 1f
            val x = t - 1f
            return 1f + c3 * x * x * x + c1 * x * x
        }

        fun blend(a: Int, b: Int, ratio: Float): Int {
            val r = (Color.red(a) + (Color.red(b) - Color.red(a)) * ratio).toInt()
            val g = (Color.green(a) + (Color.green(b) - Color.green(a)) * ratio).toInt()
            val bl = (Color.blue(a) + (Color.blue(b) - Color.blue(a)) * ratio).toInt()
            return Color.rgb(r, g, bl)
        }
    }
}
