package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * O mesmo JSON que `stableJson` de extension/lib/workspace.js grava: chaves em ordem alfabética, 2 espaços de recuo e
 * uma quebra de linha no fim. Escrever igual à extensão evita diffs falsos no Git: o mesmo dado gera o mesmo arquivo,
 * venha do celular ou do computador.
 *
 * Duas regras do JavaScript que precisam ser copiadas:
 * - `Object.fromEntries` põe as chaves que são índices de array ("0", "12"…) antes das outras, em ordem numérica;
 * - `JSON.stringify` só escapa aspas, barra invertida e caracteres de controle (acentos e emojis ficam como estão).
 */
object StableJson {
    val parser = Json { isLenient = false; ignoreUnknownKeys = true }

    fun parse(text: String): JsonElement = parser.parseToJsonElement(text)

    fun parseObject(text: String): JsonObject? = runCatching { parse(text) as? JsonObject }.getOrNull()

    fun write(value: JsonElement): String = StringBuilder().also { write(value, it, "") }.append('\n').toString()

    private fun isArrayIndex(key: String): Boolean {
        if (key.isEmpty() || key.length > 10) return false
        if (key != "0" && key.startsWith('0')) return false
        if (!key.all { it in '0'..'9' }) return false
        return key.toLong() < 4294967295L
    }

    /** A ordem das chaves depois de `Object.fromEntries(Object.keys(o).sort()...)`. */
    fun jsKeyOrder(keys: Collection<String>): List<String> {
        val (indexes, others) = keys.partition(::isArrayIndex)
        // String.compareTo compara unidades UTF-16, como o sort padrão do JavaScript.
        return indexes.sortedBy { it.toLong() } + others.sorted()
    }

    private fun write(value: JsonElement, out: StringBuilder, indent: String) {
        when (value) {
            is JsonNull -> out.append("null")
            is JsonPrimitive -> if (value.isString) quote(value.content, out) else out.append(value.content)
            is JsonArray -> {
                if (value.isEmpty()) {
                    out.append("[]")
                    return
                }
                val inner = "$indent  "
                out.append("[\n")
                value.forEachIndexed { index, element ->
                    out.append(inner)
                    write(element, out, inner)
                    if (index < value.size - 1) out.append(',')
                    out.append('\n')
                }
                out.append(indent).append(']')
            }
            is JsonObject -> {
                if (value.isEmpty()) {
                    out.append("{}")
                    return
                }
                val inner = "$indent  "
                val keys = jsKeyOrder(value.keys)
                out.append("{\n")
                keys.forEachIndexed { index, key ->
                    out.append(inner)
                    quote(key, out)
                    out.append(": ")
                    write(value.getValue(key), out, inner)
                    if (index < keys.size - 1) out.append(',')
                    out.append('\n')
                }
                out.append(indent).append('}')
            }
        }
    }

    /** Aspas como no JSON.stringify (ES2019, "well-formed"): surrogates sozinhos viram \udxxx. */
    private fun quote(text: String, out: StringBuilder) {
        out.append('"')
        var index = 0
        while (index < text.length) {
            val char = text[index]
            when {
                char == '"' -> out.append("\\\"")
                char == '\\' -> out.append("\\\\")
                char == '\b' -> out.append("\\b")
                char == '\u000C' -> out.append("\\f")
                char == '\n' -> out.append("\\n")
                char == '\r' -> out.append("\\r")
                char == '\t' -> out.append("\\t")
                char < ' ' -> out.append("\\u").append(String.format("%04x", char.code))
                Character.isHighSurrogate(char) && index + 1 < text.length && Character.isLowSurrogate(text[index + 1]) -> {
                    out.append(char).append(text[index + 1])
                    index++
                }
                Character.isSurrogate(char) -> out.append("\\u").append(String.format("%04x", char.code))
                else -> out.append(char)
            }
            index++
        }
        out.append('"')
    }
}
