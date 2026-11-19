package com.variantqi.capturego.view

import android.graphics.Color

/**
 * 棋盘外观。每套主题给出浅色/深色两版调色板，随系统深浅色自动切换。
 */
data class BoardPalette(
    /** 盘面底色 */
    val boardFill: Int,
    /** 盘面外框（奶油边） */
    val boardEdge: Int,
    /** 网格线 */
    val gridLine: Int,
    /** 星位点 */
    val star: Int,
    /** 坐标文字 */
    val coord: Int,
    /** 黑子渐变（左上高光 → 右下暗部）与描边 */
    val blackHigh: Int,
    val blackLow: Int,
    val blackEdge: Int,
    /** 白子渐变与描边 */
    val whiteHigh: Int,
    val whiteLow: Int,
    val whiteEdge: Int,
    /** 最后一手标记 */
    val marker: Int,
    /** 领地覆盖层（黑地 / 白地 / 公共地）；白地在浅色盘上要描边才看得见 */
    val territoryBlack: Int,
    val territoryWhite: Int,
    val territoryPublic: Int,
    val territoryBlackEdge: Int,
    val territoryWhiteEdge: Int,
    /** 提子淡出时用的颜色 */
    val ghost: Int,
    /** 是否画木纹 */
    val woodGrain: Boolean = false,
    /** 木纹颜色 */
    val grainColor: Int = 0,
)

data class BoardTheme(
    val id: String,
    val label: String,
    val light: BoardPalette,
    val dark: BoardPalette,
) {
    fun palette(night: Boolean): BoardPalette = if (night) dark else light
}

object BoardThemes {

    val all: List<BoardTheme> = listOf(
        BoardTheme(
            id = "cream",
            label = "奶油甜点",
            light = BoardPalette(
                boardFill = 0xFFFBF3E4.toInt(),
                boardEdge = 0xFFEBD9BE.toInt(),
                gridLine = 0xFFD9C3A3.toInt(),
                star = 0xFFC0A47F.toInt(),
                coord = 0xFFB29A78.toInt(),
                blackHigh = 0xFF6E6A7C.toInt(),
                blackLow = 0xFF23222C.toInt(),
                blackEdge = 0xFF1B1A22.toInt(),
                whiteHigh = 0xFFFFFFFF.toInt(),
                whiteLow = 0xFFE2D5C0.toInt(),
                whiteEdge = 0xFFCBBB9F.toInt(),
                marker = 0xFFF2604E.toInt(),
                territoryBlack = 0x33222A3A,
                territoryWhite = 0x33FFFFFF,
                territoryPublic = 0x22F2604E,
                territoryBlackEdge = 0x661E1B28,
                territoryWhiteEdge = 0x77FFFFFF,
                ghost = 0x66F2604E,
            ),
            dark = BoardPalette(
                boardFill = 0xFF2E2839.toInt(),
                boardEdge = 0xFF3D3550.toInt(),
                gridLine = 0xFF544A69.toInt(),
                star = 0xFF6E6389.toInt(),
                coord = 0xFF7C7194.toInt(),
                blackHigh = 0xFF8E8AA0.toInt(),
                blackLow = 0xFF2A2933.toInt(),
                blackEdge = 0xFF17161D.toInt(),
                whiteHigh = 0xFFF6F1E8.toInt(),
                whiteLow = 0xFFC9BDAA.toInt(),
                whiteEdge = 0xFF9C917F.toInt(),
                marker = 0xFFFF9E93.toInt(),
                territoryBlack = 0x44A9A2C0,
                territoryWhite = 0x33FFFFFF,
                territoryPublic = 0x33FF9E93,
                territoryBlackEdge = 0x661E1B28,
                territoryWhiteEdge = 0x77FFFFFF,
                ghost = 0x66FF9E93,
            ),
        ),
        BoardTheme(
            id = "wood",
            label = "淡木纹",
            light = BoardPalette(
                boardFill = 0xFFEBCFA4.toInt(),
                boardEdge = 0xFFCBA772.toInt(),
                gridLine = 0xB3785A38.toInt(),
                star = 0xCC5A4126.toInt(),
                coord = 0xCC6B5233.toInt(),
                blackHigh = 0xFF6A6474.toInt(),
                blackLow = 0xFF201F27.toInt(),
                blackEdge = 0xFF191820.toInt(),
                whiteHigh = 0xFFFFFFFF.toInt(),
                whiteLow = 0xFFE6DAC6.toInt(),
                whiteEdge = 0xFFC9B99B.toInt(),
                marker = 0xFFE8523F.toInt(),
                territoryBlack = 0x331F1B2E,
                territoryWhite = 0x40FFFFFF,
                territoryPublic = 0x22E8523F,
                territoryBlackEdge = 0x661E1B28,
                territoryWhiteEdge = 0x77FFFFFF,
                ghost = 0x66E8523F,
                woodGrain = true,
                grainColor = 0x12704A22,
            ),
            dark = BoardPalette(
                boardFill = 0xFF4A3A28.toInt(),
                boardEdge = 0xFF2F2519.toInt(),
                gridLine = 0xFF8A7148.toInt(),
                star = 0xFF9A8258.toInt(),
                coord = 0xFFA08A61.toInt(),
                blackHigh = 0xFF8E8AA0.toInt(),
                blackLow = 0xFF2A2933.toInt(),
                blackEdge = 0xFF17161D.toInt(),
                whiteHigh = 0xFFF6F1E8.toInt(),
                whiteLow = 0xFFC9BDAA.toInt(),
                whiteEdge = 0xFF9C917F.toInt(),
                marker = 0xFFFF9E93.toInt(),
                territoryBlack = 0x44C0B49A,
                territoryWhite = 0x33FFFFFF,
                territoryPublic = 0x33FF9E93,
                territoryBlackEdge = 0x661E1B28,
                territoryWhiteEdge = 0x77FFFFFF,
                ghost = 0x66FF9E93,
                woodGrain = true,
                grainColor = 0x1AE8C99B,
            ),
        ),
        BoardTheme(
            id = "sakura",
            label = "樱花粉",
            light = BoardPalette(
                boardFill = 0xFFFDECEF.toInt(),
                boardEdge = 0xFFF3D3DA.toInt(),
                gridLine = 0xFFDCAEB9.toInt(),
                star = 0xFFC88C9C.toInt(),
                coord = 0xFFBE8592.toInt(),
                blackHigh = 0xFF7A6A80.toInt(),
                blackLow = 0xFF2B2532.toInt(),
                blackEdge = 0xFF211C27.toInt(),
                whiteHigh = 0xFFFFFFFF.toInt(),
                whiteLow = 0xFFF2DFE4.toInt(),
                whiteEdge = 0xFFD9BCC4.toInt(),
                marker = 0xFFE2597C.toInt(),
                territoryBlack = 0x332B2532,
                territoryWhite = 0x40FFFFFF,
                territoryPublic = 0x33E2597C,
                territoryBlackEdge = 0x661E1B28,
                territoryWhiteEdge = 0x77FFFFFF,
                ghost = 0x66E2597C,
            ),
            dark = BoardPalette(
                boardFill = 0xFF3A2733.toInt(),
                boardEdge = 0xFF4C3442.toInt(),
                gridLine = 0xFF6E4A5C.toInt(),
                star = 0xFF8B6076.toInt(),
                coord = 0xFF9A7186.toInt(),
                blackHigh = 0xFF8E8AA0.toInt(),
                blackLow = 0xFF2A2933.toInt(),
                blackEdge = 0xFF17161D.toInt(),
                whiteHigh = 0xFFF6F1E8.toInt(),
                whiteLow = 0xFFC9BDAA.toInt(),
                whiteEdge = 0xFF9C917F.toInt(),
                marker = 0xFFFFA8B8.toInt(),
                territoryBlack = 0x44C0A6B4,
                territoryWhite = 0x33FFFFFF,
                territoryPublic = 0x33FFA8B8,
                territoryBlackEdge = 0x661E1B28,
                territoryWhiteEdge = 0x77FFFFFF,
                ghost = 0x66FFA8B8,
            ),
        ),
        BoardTheme(
            id = "ink",
            label = "墨玉",
            light = BoardPalette(
                boardFill = 0xFFE7E9EF.toInt(),
                boardEdge = 0xFFCFD3DE.toInt(),
                gridLine = 0xFFA7AEC0.toInt(),
                star = 0xFF8E96AB.toInt(),
                coord = 0xFF8E96AB.toInt(),
                blackHigh = 0xFF6E6A7C.toInt(),
                blackLow = 0xFF23222C.toInt(),
                blackEdge = 0xFF1B1A22.toInt(),
                whiteHigh = 0xFFFFFFFF.toInt(),
                whiteLow = 0xFFE4E7EE.toInt(),
                whiteEdge = 0xFFC3C8D4.toInt(),
                marker = 0xFF5B8DEF.toInt(),
                territoryBlack = 0x33222A3A,
                territoryWhite = 0x40FFFFFF,
                territoryPublic = 0x335B8DEF,
                territoryBlackEdge = 0x661E1B28,
                territoryWhiteEdge = 0x77FFFFFF,
                ghost = 0x665B8DEF,
            ),
            dark = BoardPalette(
                boardFill = 0xFF1E2230.toInt(),
                boardEdge = 0xFF2C3243.toInt(),
                gridLine = 0xFF414A61.toInt(),
                star = 0xFF5A6480.toInt(),
                coord = 0xFF6B7592.toInt(),
                blackHigh = 0xFF8E8AA0.toInt(),
                blackLow = 0xFF2A2933.toInt(),
                blackEdge = 0xFF17161D.toInt(),
                whiteHigh = 0xFFF6F1E8.toInt(),
                whiteLow = 0xFFC9BDAA.toInt(),
                whiteEdge = 0xFF9C917F.toInt(),
                marker = 0xFF8FB6FF.toInt(),
                territoryBlack = 0x446F7EA8,
                territoryWhite = 0x33FFFFFF,
                territoryPublic = 0x338FB6FF,
                territoryBlackEdge = 0x661E1B28,
                territoryWhiteEdge = 0x77FFFFFF,
                ghost = 0x668FB6FF,
            ),
        ),
    )

    fun byId(id: String?): BoardTheme = all.firstOrNull { it.id == id } ?: all.first()

    /** 默认：浅色用奶油，深色用墨玉 */
    fun defaultFor(night: Boolean): BoardTheme = if (night) byId("ink") else byId("cream")

    fun argb(color: Int, alpha: Float): Int =
        Color.argb((alpha * 255).toInt().coerceIn(0, 255), Color.red(color), Color.green(color), Color.blue(color))
}
