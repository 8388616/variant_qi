package com.variantqi.capturego.game

/**
 * 极简 JSON 读写。工程不引第三方 JSON 库，也不用 org.json
 * （那样引擎就没法在纯 JVM 单测里跑）。只覆盖棋谱需要的对象/数组/字符串/数字/布尔/null。
 */
sealed class JsonValue {
    object Null : JsonValue()
    class Bool(val value: Boolean) : JsonValue()
    class Num(val value: Double) : JsonValue()
    class Str(val value: String) : JsonValue()
    class Arr(val items: List<JsonValue>) : JsonValue()
    class Obj(val entries: Map<String, JsonValue>) : JsonValue()

    operator fun get(key: String): JsonValue? = (this as? Obj)?.entries?.get(key)

    fun asString(): String? = when (this) {
        is Str -> value
        is Num -> if (value == value.toLong().toDouble()) value.toLong().toString() else value.toString()
        is Bool -> value.toString()
        else -> null
    }

    fun asDouble(): Double? = when (this) {
        is Num -> value
        is Str -> value.toDoubleOrNull()
        else -> null
    }

    fun asInt(): Int? = asDouble()?.toInt()

    fun asArray(): List<JsonValue> = (this as? Arr)?.items ?: emptyList()

    fun asObject(): Map<String, JsonValue> = (this as? Obj)?.entries ?: emptyMap()
}

class JsonParseException(message: String) : Exception(message)

object JsonParser {

    fun parse(text: String): JsonValue {
        val p = Parser(text)
        p.skipWhitespace()
        val v = p.parseValue()
        p.skipWhitespace()
        return v
    }

    private class Parser(private val s: String) {
        private var i = 0

        fun skipWhitespace() {
            while (i < s.length && s[i].isWhitespace()) i++
        }

        fun parseValue(): JsonValue {
            skipWhitespace()
            if (i >= s.length) throw JsonParseException("JSON 提前结束")
            return when (s[i]) {
                '{' -> parseObject()
                '[' -> parseArray()
                '"' -> JsonValue.Str(parseString())
                't' -> { expect("true"); JsonValue.Bool(true) }
                'f' -> { expect("false"); JsonValue.Bool(false) }
                'n' -> { expect("null"); JsonValue.Null }
                else -> parseNumber()
            }
        }

        private fun expect(word: String) {
            if (!s.startsWith(word, i)) throw JsonParseException("位置 $i 处期待 $word")
            i += word.length
        }

        private fun parseObject(): JsonValue.Obj {
            i++ // {
            val map = LinkedHashMap<String, JsonValue>()
            skipWhitespace()
            if (i < s.length && s[i] == '}') { i++; return JsonValue.Obj(map) }
            while (true) {
                skipWhitespace()
                val key = parseString()
                skipWhitespace()
                if (i >= s.length || s[i] != ':') throw JsonParseException("对象缺少冒号")
                i++
                map[key] = parseValue()
                skipWhitespace()
                if (i >= s.length) throw JsonParseException("对象未闭合")
                when (s[i]) {
                    ',' -> { i++ }
                    '}' -> { i++; return JsonValue.Obj(map) }
                    else -> throw JsonParseException("对象里出现意外字符 ${s[i]}")
                }
            }
        }

        private fun parseArray(): JsonValue.Arr {
            i++ // [
            val items = ArrayList<JsonValue>()
            skipWhitespace()
            if (i < s.length && s[i] == ']') { i++; return JsonValue.Arr(items) }
            while (true) {
                items.add(parseValue())
                skipWhitespace()
                if (i >= s.length) throw JsonParseException("数组未闭合")
                when (s[i]) {
                    ',' -> { i++ }
                    ']' -> { i++; return JsonValue.Arr(items) }
                    else -> throw JsonParseException("数组里出现意外字符 ${s[i]}")
                }
            }
        }

        private fun parseString(): String {
            if (i >= s.length || s[i] != '"') throw JsonParseException("位置 $i 处期待字符串")
            i++
            val sb = StringBuilder()
            while (i < s.length) {
                val c = s[i]
                when {
                    c == '"' -> { i++; return sb.toString() }
                    c == '\\' -> {
                        i++
                        if (i >= s.length) throw JsonParseException("转义未结束")
                        when (val e = s[i]) {
                            '"' -> sb.append('"')
                            '\\' -> sb.append('\\')
                            '/' -> sb.append('/')
                            'b' -> sb.append('\b')
                            'f' -> sb.append('\u000C')
                            'n' -> sb.append('\n')
                            'r' -> sb.append('\r')
                            't' -> sb.append('\t')
                            'u' -> {
                                if (i + 4 >= s.length) throw JsonParseException("\\u 转义不完整")
                                val hex = s.substring(i + 1, i + 5)
                                sb.append(hex.toInt(16).toChar())
                                i += 4
                            }
                            else -> throw JsonParseException("未知转义 \\$e")
                        }
                        i++
                    }
                    else -> { sb.append(c); i++ }
                }
            }
            throw JsonParseException("字符串未闭合")
        }

        private fun parseNumber(): JsonValue.Num {
            val start = i
            if (i < s.length && (s[i] == '-' || s[i] == '+')) i++
            while (i < s.length && (s[i].isDigit() || s[i] == '.' || s[i] == 'e' || s[i] == 'E' || s[i] == '-' || s[i] == '+')) i++
            if (start == i) throw JsonParseException("位置 $i 处期待数字")
            val text = s.substring(start, i)
            return JsonValue.Num(text.toDoubleOrNull() ?: throw JsonParseException("数字无法解析：$text"))
        }
    }
}

/** 紧凑 JSON 写出（键序稳定）。每层容器各自记录状态，嵌套时逗号不会串层。 */
class JsonWriter {
    private val sb = StringBuilder()

    /** 每层容器的状态：0=还没写过元素，1=已写过（下一个前面补逗号），2=刚写完键（下一个值不补逗号） */
    private val levels = ArrayList<Int>()

    private fun beforeValue() {
        if (levels.isEmpty()) return
        val top = levels.size - 1
        if (levels[top] == 1) sb.append(',')
        levels[top] = 1
    }

    fun beginObject(): JsonWriter {
        beforeValue(); sb.append('{'); levels.add(0); return this
    }

    fun endObject(): JsonWriter {
        levels.removeAt(levels.size - 1); sb.append('}'); return this
    }

    fun beginArray(): JsonWriter {
        beforeValue(); sb.append('['); levels.add(0); return this
    }

    fun endArray(): JsonWriter {
        levels.removeAt(levels.size - 1); sb.append(']'); return this
    }

    fun name(key: String): JsonWriter {
        val top = levels.size - 1
        if (levels[top] == 1) sb.append(',')
        levels[top] = 2
        sb.append(quote(key)).append(':')
        return this
    }

    fun value(v: String?): JsonWriter {
        beforeValue()
        sb.append(if (v == null) "null" else quote(v))
        return this
    }

    fun value(v: Int): JsonWriter {
        beforeValue(); sb.append(v.toString()); return this
    }

    fun value(v: Double): JsonWriter {
        beforeValue()
        sb.append(if (v == v.toLong().toDouble()) v.toLong().toString() else v.toString())
        return this
    }

    fun value(v: Boolean): JsonWriter {
        beforeValue(); sb.append(v.toString()); return this
    }

    fun nullValue(): JsonWriter {
        beforeValue(); sb.append("null"); return this
    }

    fun raw(json: String): JsonWriter {
        beforeValue(); sb.append(json); return this
    }

    fun finish(): String = sb.toString()

    companion object {
        fun quote(s: String): String {
            val out = StringBuilder(s.length + 2)
            out.append('"')
            for (c in s) {
                when (c) {
                    '"' -> out.append("\\\"")
                    '\\' -> out.append("\\\\")
                    '\n' -> out.append("\\n")
                    '\r' -> out.append("\\r")
                    '\t' -> out.append("\\t")
                    else -> if (c < ' ') out.append("\\u%04x".format(c.code)) else out.append(c)
                }
            }
            out.append('"')
            return out.toString()
        }
    }
}
