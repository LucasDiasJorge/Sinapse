package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Caminhos da pasta de dados (relativos a ela), como em extension/lib/workspace.js. */
object Paths {
    const val LIBRARY = "library"
    const val META = "library/meta.json"
    const val ITEMS = "library/items/"
    const val NOTES = "library/notes/"
    const val PROJECTS = "library/projects/"
    const val CONTENTS = "library/contents/"
    const val LESSONS = "aulas/"

    // O plano do dia (scripts/plano-diario.mjs no PC): a trilha e o lote do dia vêm de lá; as respostas daqui vão para lá.
    const val PLAN_TRAIL = "plano/trilha.json"
    const val PLAN_TODAY = "plano/hoje.json"
    const val PLAN_ANSWERS = "plano/respostas/android.json"

    // Só leitura no celular: as respostas dos PCs (desktop.json e, sem o host, desktop-xxxxxx.json) e os cenários.
    const val PLAN_ANSWERS_DESKTOP = "plano/respostas/desktop.json"
    val PLAN_ANSWERS_FILE = Regex("^plano/respostas/[^/]+\\.json$")
    const val PLAN_SCENARIOS = "plano/perguntas.json"

    // A atividade dos projetos: o pedido deste celular e o resultado de cada PC (ProjectActivity).
    const val PROJECTS_PHONE = "plano/projetos/android.json"
    val PROJECTS_FILE = Regex("^plano/projetos/[^/]+\\.json$")

    /** fileNameOf da extensão: minúsculas, números, "-" e "_" ficam; o resto vira ~hex. */
    fun fileNameOf(id: String): String {
        // A regex da extensão não tem a flag "u": cada unidade UTF-16 é trocada sozinha (um emoji vira ~d83d~de00).
        val out = StringBuilder()
        for (char in id) {
            if (char in 'a'..'z' || char in '0'..'9' || char == '_' || char == '-') out.append(char)
            else out.append('~').append(Integer.toHexString(char.code))
        }
        return out.toString().ifEmpty { "~" }
    }

    fun item(id: String) = "$ITEMS${fileNameOf(id)}.json"
    fun note(id: String) = "$NOTES${fileNameOf(id)}.json"
    fun project(id: String) = "$PROJECTS${fileNameOf(id)}.json"
    fun content(id: String) = "$CONTENTS${fileNameOf(id)}.json"

    /** O que o celular guarda em cópia: estudos, anotações, projetos, a meta e as aulas. Textos capturados vêm sob demanda. */
    fun isMirrored(path: String) =
        path == META ||
            (path.startsWith(ITEMS) && path.endsWith(".json")) ||
            (path.startsWith(NOTES) && path.endsWith(".json")) ||
            (path.startsWith(PROJECTS) && path.endsWith(".json")) ||
            Regex("^aulas/[^/]+/[^/]+\\.json$").matches(path) ||
            path == PLAN_TRAIL || path == PLAN_TODAY || path == PLAN_SCENARIOS ||
            PLAN_ANSWERS_FILE.matches(path) || PROJECTS_FILE.matches(path)
}

/**
 * A mesclagem de um arquivo editado aqui e mudado lá ao mesmo tempo, com as regras do importData da extensão
 * (extension/lib/db.js): estudos mesclados campo a campo, anotações pela edição mais recente e, na meta, só o
 * progresso das aulas, que é o que o celular muda nela. Entre uma exclusão e uma edição, a mais recente vence.
 */
object Merge {
    fun file(path: String, local: String, remote: String): String {
        if (local == remote) return local
        val mine = StableJson.parseObject(local) ?: return remote
        val theirs = StableJson.parseObject(remote) ?: return local
        val merged = when {
            path == Paths.META -> meta(mine, theirs)
            path.startsWith(Paths.ITEMS) -> withTombstones(mine, theirs, ::items)
            path.startsWith(Paths.NOTES) -> withTombstones(mine, theirs, ::notes)
            path.startsWith(Paths.PROJECTS) -> withTombstones(mine, theirs, ::projects)
            // Só este aparelho escreve as próprias respostas e o próprio pedido.
            path == Paths.PLAN_ANSWERS || path == Paths.PROJECTS_PHONE -> mine
            else -> theirs
        }
        return StableJson.write(merged)
    }

    private fun withTombstones(local: JsonObject, remote: JsonObject, live: (JsonObject, JsonObject) -> JsonObject): JsonObject {
        val localGone = local.bool("deleted")
        val remoteGone = remote.bool("deleted")
        return when {
            localGone && remoteGone -> if (remote.long("updatedAt") > local.long("updatedAt")) remote else local
            // Na extensão, a exclusão vence o empate (reconcile: lápide >= updatedAt).
            localGone -> if (remote.long("updatedAt") > local.long("updatedAt")) remote else local
            remoteGone -> if (local.long("updatedAt") > remote.long("updatedAt")) local else remote
            else -> live(local, remote)
        }
    }

    fun notes(local: JsonObject, remote: JsonObject): JsonObject {
        if (remote.long("updatedAt") <= local.long("updatedAt")) return local
        return remote.with("createdAt" to json(minOf(local.long("createdAt"), remote.long("createdAt"))))
    }

    /** mergeProjects da extensão: a versão mais nova, com os estudos dos dois, as tarefas por id e as notas juntas. */
    fun projects(local: JsonObject, remote: JsonObject): JsonObject {
        val remoteNewer = remote.long("updatedAt") > local.long("updatedAt")
        val newer = if (remoteNewer) remote else local
        val older = if (remoteNewer) local else remote
        // Os pedidos ao PC: por tipo, o mais recente (o pedido do celular e o resultado do PC não se apagam).
        val requests = ProjectRequests.merge(newer.obj("requests"), older.obj("requests"))
        val base = if (requests != null) newer.with("requests" to requests) else newer.without("requests")
        return base.with(
            "id" to json(local.str("id")),
            "itemIds" to jsonArray((newer.strings("itemIds") + older.strings("itemIds")).distinct()),
            "tasks" to JsonArray(byId(newer.objects("tasks"), older.objects("tasks"))),
            "notes" to json(text(newer.str("notes"), older.str("notes"))),
            "createdAt" to json(minOf(local.long("createdAt"), remote.long("createdAt"))),
            "updatedAt" to json(maxOf(local.long("updatedAt"), remote.long("updatedAt"))),
        )
    }

    /** mergeText: se um texto contém o outro, fica o maior; senão, os dois, com um separador. */
    fun text(newer: String, older: String): String {
        if (older.isBlank() || newer.contains(older.trim())) return newer
        if (newer.isBlank() || older.contains(newer.trim())) return older
        return "$newer\n\n---\n_Mesclado de outra máquina:_\n\n$older"
    }

    private fun uniqueStrings(values: List<String>): List<String> {
        val seen = HashSet<String>()
        return values.map { it.trim() }.filter { it.isNotEmpty() && seen.add(normalizeText(it)) }
    }

    /** mergeById: os mais antigos primeiro; o mesmo id fica com a versão do mais novo. */
    private fun byId(newer: List<JsonObject>, older: List<JsonObject>): List<JsonObject> {
        val map = LinkedHashMap<String, JsonObject>()
        older.forEach { map[it.str("id")] = it }
        newer.forEach { map[it.str("id")] = it }
        return map.values.toList()
    }

    private fun materials(mine: List<JsonObject>, theirs: List<JsonObject>): List<JsonObject> {
        val map = LinkedHashMap<String, JsonObject>()
        theirs.forEach { map[it.str("id")] = it }
        for (material in mine) {
            val other = map[material.str("id")]
            if (other == null) {
                map[material.str("id")] = material
                continue
            }
            val (newer, older) = if (material.long("updatedAt") >= other.long("updatedAt")) material to other else other to material
            val seen = maxOf(material.long("seenAt"), other.long("seenAt"))
            var merged = newer.with("seenAt" to (if (seen > 0) json(seen) else JsonNull))
            if (newer.str("kind") == "flashcards" && older.str("kind") == "flashcards") {
                val cards = LinkedHashMap<String, JsonObject>()
                older.objects("cards").forEach { cards[it.str("id")] = it }
                for (card in newer.objects("cards")) {
                    val previous = cards[card.str("id")]
                    cards[card.str("id")] = if (previous == null || card.long("reviewedAt") >= previous.long("reviewedAt")) card else previous
                }
                merged = merged.with("cards" to JsonArray(cards.values.toList()))
            } else if (newer.str("kind") == "summary" && older.str("kind") == "summary") {
                val untouched = older.long("updatedAt") <= older.long("createdAt")
                merged = merged.with("text" to json(if (untouched) newer.str("text") else text(newer.str("text"), older.str("text"))))
            }
            map[material.str("id")] = merged
        }
        return map.values.toList()
    }

    private fun priority(local: JsonElement?, incoming: JsonElement?): JsonElement {
        val a = local as? JsonObject
        val b = incoming as? JsonObject
        fun rank(ai: JsonObject?) = if (ai == null) 0 else if (ai.str("source") == "roadmap") 1 else 2
        if (rank(a) != rank(b)) return (if (rank(b) > rank(a)) b else a) ?: JsonNull
        return (if ((b?.long("at") ?: 0) > (a?.long("at") ?: 0)) b else a) ?: JsonNull
    }

    /** mergeItems da extensão. local é o daqui, remote o que veio do Git. */
    fun items(local: JsonObject, remote: JsonObject): JsonObject {
        val remoteNewer = remote.long("updatedAt") > local.long("updatedAt")
        val newer = if (remoteNewer) remote else local
        val older = if (remoteNewer) local else remote
        val newerNotebook = newer.obj("notebook")
        val openedAt = maxOf(local.long("openedAt"), remote.long("openedAt"))
        return newer.with(
            "id" to json(local.str("id")),
            "subcategories" to jsonArray(uniqueStrings(newer.strings("subcategories") + older.strings("subcategories")).take(12)),
            "links" to jsonArray(uniqueStrings(newer.strings("links") + older.strings("links"))),
            "highlights" to JsonArray(byId(newer.objects("highlights"), older.objects("highlights"))),
            "lessons" to (if (newer.arr("lessons").isNotEmpty()) newer.arr("lessons") else older.arr("lessons")),
            "materials" to JsonArray(materials(newer.objects("materials"), older.objects("materials"))),
            "file" to ((local["file"] as? JsonObject) ?: remote["file"] ?: JsonNull),
            "notebook" to (if (newerNotebook?.str("url").isNullOrEmpty()) (older["notebook"] as? JsonObject ?: newer["notebook"] ?: JsonNull) else newerNotebook!!),
            "aiPriority" to priority(local["aiPriority"], remote["aiPriority"]),
            "notes" to json(text(newer.str("notes"), older.str("notes"))),
            "summary" to json(text(newer.str("summary"), older.str("summary"))),
            "timeSpentSec" to json(maxOf(local.long("timeSpentSec"), remote.long("timeSpentSec"))),
            "createdAt" to json(minOf(local.long("createdAt"), remote.long("createdAt"))),
            "openedAt" to (if (openedAt > 0) json(openedAt) else JsonNull),
            "hasArticle" to json(local.bool("hasArticle") || remote.bool("hasArticle")),
            "hasTranscript" to json(local.bool("hasTranscript") || remote.bool("hasTranscript")),
            "hasPdfText" to json(local.bool("hasPdfText") || remote.bool("hasPdfText")),
            "updatedAt" to json(maxOf(local.long("updatedAt"), remote.long("updatedAt"))),
        )
    }

    /** mergeCourseProgress: o passo da edição mais recente; o mais longe e a conclusão ficam com o maior; resetAt vence o antigo. */
    fun course(local: JsonObject?, remote: JsonObject?): JsonObject {
        val out = LinkedHashMap<String, JsonElement>()
        local?.forEach { (id, value) -> if (value is JsonObject) out[id] = value }
        remote?.forEach { (id, value) ->
            val other = value as? JsonObject ?: return@forEach
            val current = out[id] as? JsonObject
            if (current == null) {
                out[id] = other
                return@forEach
            }
            // Um recomeço (resetAt) apaga o que veio antes dele: o lado editado antes do resetAt mais novo não conta.
            val resetAt = maxOf(current.long("resetAt"), other.long("resetAt"))
            val sides = listOf(current, other).filter { it.long("updatedAt") >= resetAt }
            if (sides.size == 1) {
                out[id] = if (resetAt > 0) sides[0].with("resetAt" to json(resetAt)) else sides[0]
                return@forEach
            }
            val newer = if (other.long("updatedAt") > current.long("updatedAt")) other else current
            val a = current.long("done")
            val b = other.long("done")
            val done = if (a > 0 && b > 0) minOf(a, b) else maxOf(a, b)
            out[id] = JsonObject(
                mapOf(
                    "step" to json(newer.long("step")),
                    "seen" to json(maxOf(current.long("seen"), other.long("seen"))),
                    "done" to json(done),
                    "updatedAt" to json(maxOf(current.long("updatedAt"), other.long("updatedAt"))),
                ) + (if (resetAt > 0) mapOf("resetAt" to json(resetAt)) else emptyMap()),
            )
        }
        return JsonObject(out)
    }

    /** Na meta, o celular só mexe no progresso das aulas: o resto vem de lá. */
    fun meta(local: JsonObject, remote: JsonObject): JsonObject {
        val course = course(local.obj("course"), remote.obj("course"))
        return if (course.isEmpty()) remote else remote.with("course" to course)
    }
}

/** O id de blob do Git para um texto: sha1("blob <tamanho>\0<bytes>"). Permite comparar com a árvore do GitHub. */
fun gitBlobSha(text: String): String {
    val bytes = text.toByteArray(Charsets.UTF_8)
    val digest = java.security.MessageDigest.getInstance("SHA-1")
    digest.update("blob ${bytes.size}\u0000".toByteArray(Charsets.UTF_8))
    digest.update(bytes)
    return digest.digest().joinToString("") { "%02x".format(it) }
}
