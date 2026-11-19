package com.variantqi.capturego.game

/**
 * 网页版（猫鲨/棋 · variantqi.com）的自定义棋谱格式 muzei，
 * 字段与 games/capture-weiqi.js 的 exportRecord / importRecord 逐项对齐，方便两边互导。
 *
 * 走法编码：'B' / 'W' 前缀 + "row,col"；虚着写作 "Bp" / "Wp"。
 */
object MuzeiRecord {

    const val GAME_ID = "capture-weiqi"
    const val GAME_TYPE = "吃子围棋"

    fun looksLikeMuzei(text: String): Boolean =
        text.trimStart().startsWith("{") && text.contains(GAME_ID)

    fun encode(session: GameSession, timeControlText: String?): String {
        val w = JsonWriter()
        w.beginObject()
        w.name("format").value("muzei")
        w.name("version").value(1)
        w.name("gameType").value(GAME_TYPE)
        w.name("gameId").value(GAME_ID)
        w.name("boardSize").value(session.size)
        w.name("komi").value(session.komi)
        w.name("players").beginObject().name("player1").nullValue().name("player2").nullValue().endObject()
        w.name("initialPosition").beginArray()
        for (item in OpeningPositionCodec.encode(session.initialBoard, session.size)) w.value(item)
        w.endArray()
        w.name("moves").beginArray()
        val stride = session.size
        for (m in session.movesList()) {
            val prefix = if (m.mover == BLACK) "B" else "W"
            if (m.isPass) {
                w.value(prefix + "p")
            } else {
                w.value(prefix + (m.index / stride) + "," + (m.index % stride))
            }
        }
        w.endArray()
        w.name("timeControl").let { if (timeControlText == null) it.nullValue() else it.value(timeControlText) }
        w.name("result").let { if (session.result == null) it.nullValue() else it.value(session.result!!.text) }
        w.endObject()
        return w.finish()
    }

    /** 时间设置编码：S主分,读秒秒,超时次数（与网页版一致） */
    fun encodeTimeControl(mainMinutes: Int, byoyomiSeconds: Int, maxTimeouts: Int): String =
        "S$mainMinutes,$byoyomiSeconds,$maxTimeouts"

    fun decode(text: String): ImportedRecord? {
        val root = try {
            JsonParser.parse(text)
        } catch (e: JsonParseException) {
            return null
        }
        val gameId = root["gameId"]?.asString()
        if (gameId != null && gameId != GAME_ID) return null

        val size = root["boardSize"]?.asInt() ?: 19
        if (size !in 7..21) return null
        val komi = root["komi"]?.asDouble() ?: Scoring.komiForSize(size)

        val openingItems = root["initialPosition"]?.asArray()?.mapNotNull { it.asString() } ?: emptyList()
        val opening = OpeningPositionCodec.decode(openingItems, size)

        val moves = ArrayList<ImportedMove>()
        for (item in root["moves"]?.asArray() ?: emptyList()) {
            val raw = item.asString() ?: continue
            val mover = if (raw.startsWith("B")) BLACK else WHITE
            val body = raw.substring(1)
            if (body.equals("p", true)) {
                moves.add(ImportedMove(mover, -1, -1, true))
                continue
            }
            val parts = body.split(',')
            if (parts.size != 2) continue
            val r = parts[0].toIntOrNull() ?: continue
            val c = parts[1].toIntOrNull() ?: continue
            moves.add(ImportedMove(mover, r, c, false))
        }

        val resultText = root["result"]?.asString()
        val firstPlayer = moves.firstOrNull()?.mover ?: BLACK
        var handicap = 0
        root["handicap"]?.asInt()?.let { handicap = it }

        return ImportedRecord(
            size = size,
            komi = komi,
            handicap = handicap,
            opening = opening,
            firstPlayer = firstPlayer,
            moves = moves,
            resultText = resultText,
        )
    }
}
