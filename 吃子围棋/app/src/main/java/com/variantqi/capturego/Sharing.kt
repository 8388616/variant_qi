package com.variantqi.capturego

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import androidx.core.content.FileProvider
import com.variantqi.capturego.game.GameSession
import com.variantqi.capturego.view.BoardPalette
import com.variantqi.capturego.view.BoardView
import java.io.File

/**
 * 导出与分享：文件写到应用缓存目录，用 FileProvider 授权分享。
 * 全程不需要任何存储权限。
 */
object Sharing {

    private fun shareDir(context: Context): File =
        File(context.cacheDir, "share").apply { mkdirs() }

    fun shareText(context: Context, title: String, fileName: String, mime: String, content: String) {
        val file = File(shareDir(context), fileName)
        file.writeText(content, Charsets.UTF_8)
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = mime
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, title)
            putExtra(Intent.EXTRA_TEXT, content)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(intent, title))
    }

    fun shareBitmap(context: Context, title: String, fileName: String, bitmap: Bitmap) {
        val file = File(shareDir(context), fileName)
        file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "image/png"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, title)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(intent, title))
    }

    /** 把棋盘画到一张独立位图上（复用 BoardView 的绘制，因此样式与屏幕完全一致） */
    fun renderBoardImage(
        context: Context,
        session: GameSession,
        palette: BoardPalette,
        showCoordinates: Boolean,
        showNumbers: Boolean,
        sizePx: Int,
    ): Bitmap {
        val view = BoardView(context)
        view.setBoardSize(session.size)
        view.palette = palette
        view.showCoordinates = showCoordinates
        view.showNumbers = showNumbers
        view.interactive = false
        val numbers = if (showNumbers) session.stoneNumbers() else null
        view.setPosition(session.board, session.lastMove, numbers, null, animate = false)

        val spec = View.MeasureSpec.makeMeasureSpec(sizePx, View.MeasureSpec.EXACTLY)
        view.measure(spec, spec)
        view.layout(0, 0, sizePx, sizePx)

        val bitmap = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawColor(palette.boardEdge)
        view.draw(canvas)
        return bitmap
    }
}
