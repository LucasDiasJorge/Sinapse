package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import java.security.SecureRandom

// Leitura e escrita "tolerante" dos JSONs da biblioteca. Os objetos são guardados inteiros (JsonObject) e só os campos
// que o celular edita mudam: o que a extensão grava e o app não conhece passa intacto pela sincronização.

fun JsonObject.str(key: String, fallback: String = ""): String =
    (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: fallback

fun JsonObject.long(key: String, fallback: Long = 0): Long {
    val primitive = this[key] as? JsonPrimitive ?: return fallback
    if (primitive.isString) return primitive.content.toLongOrNull() ?: fallback
    return primitive.longOrNull ?: primitive.doubleOrNull?.toLong() ?: fallback
}

fun JsonObject.double(key: String, fallback: Double = 0.0): Double =
    (this[key] as? JsonPrimitive)?.doubleOrNull ?: fallback

fun JsonObject.bool(key: String): Boolean = (this[key] as? JsonPrimitive)?.booleanOrNull ?: false

fun JsonObject.arr(key: String): JsonArray = this[key] as? JsonArray ?: JsonArray(emptyList())

fun JsonObject.obj(key: String): JsonObject? = this[key] as? JsonObject

fun JsonObject.objects(key: String): List<JsonObject> = arr(key).filterIsInstance<JsonObject>()

fun JsonObject.strings(key: String): List<String> =
    arr(key).mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content }

fun JsonObject.with(vararg pairs: Pair<String, JsonElement>): JsonObject =
    JsonObject(this.toMutableMap().apply { pairs.forEach { (key, value) -> put(key, value) } })

fun JsonObject.without(key: String): JsonObject = JsonObject(this - key)

fun json(value: String) = JsonPrimitive(value)
fun json(value: Long) = JsonPrimitive(value)
fun json(value: Int) = JsonPrimitive(value)
fun json(value: Boolean) = JsonPrimitive(value)
fun jsonOrNull(value: Long?): JsonElement = value?.let { JsonPrimitive(it) } ?: JsonNull
fun jsonArray(values: List<String>) = JsonArray(values.map { JsonPrimitive(it) })

/** O mesmo formato de id do `uid` da extensão: prefixo, Date.now() em base 36 e 8 hexadecimais aleatórios. */
fun uid(prefix: String): String {
    val random = ByteArray(4).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
    return "${prefix}_${System.currentTimeMillis().toString(36)}$random"
}

/** Minúsculas e sem acento, para buscas e para comparar palavras-chave (como o normalizeText da extensão). */
fun normalizeText(text: String): String =
    java.text.Normalizer.normalize(text.lowercase(), java.text.Normalizer.Form.NFD)
        .replace(Regex("\\p{M}+"), "")
