package com.variantqi.capturego

import android.content.Context
import com.variantqi.capturego.game.ImportedMove
import com.variantqi.capturego.game.ImportedRecord
import com.variantqi.capturego.game.JsonParser
import com.variantqi.capturego.game.JsonValue
import com.variantqi.capturego.game.JsonWriter
import com.variantqi.capturego.game.OpeningPositionCodec

/**
 * 对局自动存档：切后台/旋屏/被杀进程后能接着下。
 * 走法编码沿用网页版的紧凑格式，读回来直接回放即成局。
 */
object Persist {

    private const val PREFS = "capturego_state"
    private const val KEY = "current_game"

    class Saved(
        val record: ImportedRecord,
        val timed: Boolean,
        val mainMinutes: Int,
        val byoyomiSeconds: Int,
        val maxTimeouts: Int,
        val reviewStep: Int,
    )

    fun save(
        context: Context,
        size: Int,
        komi: Double,
        handicap: Int,
        firstPlayer: Int,
        opening: IntArray,
        moves: List<ImportedMove>,
        resultText: String?,
        timed: Boolean,
        mainMinutes: Int,
        byoyomiSeconds: Int,
        maxTimeouts: Int,
        reviewStep: Int,
    ) {
        val w = JsonWriter()
        w.beginObject()
        w.name("v").value(1)
        w.name("size").value(size)
        w.name("komi").value(komi)
        w.name("handicap").value(handicap)
        w.name("firstPlayer").value(if (firstPlayer == 1) "B" else "W")
        w.name("opening").beginArray()
        for (item in OpeningPositionCodec.encode(opening, size)) w.value(item)
        w.endArray()
        w.name("moves").beginArray()
        for (m in moves) {
            val prefix = if (m.mover == 1) "B" else "W"
            w.value(if (m.isPass) prefix + "p" else "$prefix${m.row},${m.col}")
        }
        w.endArray()
        w.name("result").let { if (resultText == null) it.nullValue() else it.value(resultText) }
        w.name("clock").beginObject()
        w.name("timed").value(timed)
        w.name("main").value(mainMinutes)
        w.name("byoyomi").value(byoyomiSeconds)
        w.name("timeouts").value(maxTimeouts)
        w.endObject()
        w.name("reviewStep").value(reviewStep)
        w.endObject()
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putString(KEY, w.finish()).apply()
    }

    fun load(context: Context): Saved? {
        val text = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return null
        val root: JsonValue = runCatching { JsonParser.parse(text) }.getOrNull() ?: return null
        val size = root["size"]?.asInt() ?: return null
        if (size !in 7..21) return null
        val komi = root["komi"]?.asDouble() ?: return null
        val handicap = root["handicap"]?.asInt() ?: 0
        val firstPlayer = if (root["firstPlayer"]?.asString() == "W") 2 else 1
        val opening = OpeningPositionCodec.decode(
            root["opening"]?.asArray()?.mapNotNull { it.asString() } ?: emptyList(), size
        )
        val moves = ArrayList<ImportedMove>()
        for (item in root["moves"]?.asArray() ?: emptyList()) {
            val raw = item.asString() ?: continue
            val mover = if (raw.startsWith("B")) 1 else 2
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
        val clock = root["clock"]
        return Saved(
            record = ImportedRecord(
                size = size,
                komi = komi,
                handicap = handicap,
                opening = opening,
                firstPlayer = firstPlayer,
                moves = moves,
                resultText = root["result"]?.asString(),
            ),
            timed = clock?.get("timed")?.asString()?.toBooleanStrictOrNull() ?: false,
            mainMinutes = clock?.get("main")?.asInt() ?: 0,
            byoyomiSeconds = clock?.get("byoyomi")?.asInt() ?: 0,
            maxTimeouts = clock?.get("timeouts")?.asInt() ?: 0,
            reviewStep = root["reviewStep"]?.asInt() ?: -1,
        )
    }

    fun clear(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY).apply()
    }
}
