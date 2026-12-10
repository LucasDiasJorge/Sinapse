package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.JsonObject

/** O último "atualizar todos" (git pull nos clones do PC). waiting: pedido aqui e ainda não feito lá. */
data class PullStatus(val waiting: Boolean, val at: Long, val failed: Boolean = false, val message: String = "", val warnings: List<String> = emptyList())

/**
 * A atividade dos projetos (extension/lib/project-activity.js: mudou lá, mude aqui): o último push de cada repositório e
 * o "atualizar todos". O celular grava plano/projetos/android.json (o pedido); cada PC, o dele (o resultado e os pushes).
 */
object ProjectActivity {
    private const val REQUEST_TTL_MS = 3L * 24 * 60 * 60 * 1000

    /** O arquivo do celular com um pedido novo. */
    fun request(now: Long = System.currentTimeMillis()) = JsonObject(mapOf("pull" to JsonObject(mapOf("at" to json(now)))))

    /** O último push de cada repositório ("dono/nome" em minúsculas): o que o celular leu do GitHub e o que os PCs leram. */
    fun pushed(local: Map<String, Long>, files: Collection<JsonObject>): Map<String, Long> {
        val out = HashMap<String, Long>()
        fun add(name: String, at: Long) {
            val key = name.lowercase()
            if (at > (out[key] ?: 0)) out[key] = at
        }
        local.forEach(::add)
        files.mapNotNull { it.obj("pushed") }.forEach { map -> map.keys.forEach { add(it, map.long(it)) } }
        return out
    }

    /** null: nunca se pediu, e nenhum PC atualizou. */
    fun status(files: Map<String, JsonObject>, now: Long = System.currentTimeMillis()): PullStatus? {
        val asked = files[Paths.PROJECTS_PHONE]?.obj("pull")?.long("at") ?: 0
        val done = files.filterKeys { it != Paths.PROJECTS_PHONE }.values.mapNotNull { it.obj("pull") }.maxByOrNull { it.long("doneAt") }
        if (asked > (done?.long("at") ?: 0) && now - asked < REQUEST_TTL_MS) return PullStatus(waiting = true, at = asked)
        if (done == null) return null
        return PullStatus(false, done.long("doneAt"), done.str("state") == "error", done.str("message"), done.strings("warnings"))
    }
}
