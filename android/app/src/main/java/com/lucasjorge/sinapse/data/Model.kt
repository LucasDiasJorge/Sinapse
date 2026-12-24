package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// O modelo visto pela tela: leituras dos JSONs da biblioteca, com os mesmos rótulos da extensão
// (extension/lib/taxonomy.js, db.js, course.js e flashcards.js).

data class Option(val id: String, val label: String, val icon: String)

val STATUSES = listOf(
    Option("todo", "A estudar", "○"),
    Option("doing", "Estudando", "◐"),
    Option("done", "Estudado", "✓"),
    Option("discarded", "Descartável", "🗑"),
)

val TYPES = listOf(
    Option("video", "Vídeo", "🎬"),
    Option("article", "Artigo", "📄"),
    Option("course", "Curso", "🎓"),
    Option("docs", "Documentação", "📚"),
    Option("repo", "Repositório", "💻"),
    Option("paper", "Paper / PDF", "📑"),
    Option("book", "Livro", "📖"),
    Option("podcast", "Podcast / áudio", "🎧"),
    Option("topic", "Tópico para pesquisar", "💡"),
    Option("other", "Outro", "🔗"),
)

const val FALLBACK_CATEGORY = "outros"
const val DAY_MS = 86_400_000L

fun statusOf(id: String) = STATUSES.firstOrNull { it.id == id } ?: STATUSES[0]
fun typeOf(id: String) = TYPES.firstOrNull { it.id == id } ?: TYPES.last()

data class Subcategory(val name: String, val keywords: List<String>)

data class Category(
    val id: String,
    val name: String,
    val icon: String,
    val color: String,
    val keywords: List<String>,
    val subcategories: List<Subcategory>,
) {
    companion object {
        fun from(json: JsonObject) = Category(
            id = json.str("id"),
            name = json.str("name", "Sem nome"),
            icon = json.str("icon", "📁"),
            color = json.str("color", "#64748b"),
            keywords = json.strings("keywords"),
            subcategories = json.objects("subcategories").map { Subcategory(it.str("name"), it.strings("keywords")) },
        )

        val FALLBACK = Category(FALLBACK_CATEGORY, "Outros", "📦", "#64748b", emptyList(), emptyList())
    }
}

class Card(val json: JsonObject) {
    val id get() = json.str("id")
    val q get() = json.str("q")
    val a get() = json.str("a")
    val box get() = json.long("box").toInt()
    val due get() = json.long("due")
    val reviewedAt get() = json.long("reviewedAt")
    fun isDue(now: Long = System.currentTimeMillis()) = due == 0L || due <= now
}

class Material(val json: JsonObject) {
    val id get() = json.str("id")
    val kind get() = json.str("kind")
    val title get() = json.str("title")
    val text get() = json.str("text")
    val url get() = json.str("url")
    val cards get() = json.objects("cards").map(::Card)
}

class Item(val json: JsonObject) {
    val id get() = json.str("id")
    val title get() = json.str("title", "Sem título")
    val url get() = json.str("url")
    val type get() = json.str("type", "article")
    val status get() = json.str("status", "todo")
    val category get() = json.str("category", FALLBACK_CATEGORY)
    val subcategories get() = json.strings("subcategories")
    val important get() = json.bool("important")
    val description get() = json.str("description")
    val notes get() = json.str("notes")
    val summary get() = json.str("summary")
    val thumbnail get() = json.str("thumbnail")
    val estimatedMinutes get() = json.long("estimatedMinutes").toInt()
    val percent get() = json.obj("progress")?.double("percent")?.toInt() ?: 0
    val page get() = json.obj("progress")?.long("page")?.toInt() ?: 0
    val createdAt get() = json.long("createdAt")
    val updatedAt get() = json.long("updatedAt")
    val openedAt get() = json.long("openedAt")
    val author get() = json.obj("source")?.str("author").orEmpty()
    val siteName get() = json.obj("source")?.str("siteName").orEmpty()
    val domain get() = json.obj("source")?.str("domain").orEmpty()
    val aiScore get() = json.obj("aiPriority")?.let { if (it["score"] != null) it.long("score").toInt() else null }
    val aiReason get() = json.obj("aiPriority")?.str("reason").orEmpty()
    val reviewAt get() = json.obj("review")?.long("nextAt") ?: 0L
    val highlights get() = json.objects("highlights")
    val materials get() = json.objects("materials").map(::Material)
    val decks get() = materials.filter { it.kind == "flashcards" }
    val lessons get() = json.objects("lessons")
    val hasText get() = json.bool("hasArticle") || json.bool("hasTranscript") || json.bool("hasPdfText")
    val fileName get() = json.obj("file")?.str("name").orEmpty()
    val pages get() = json.obj("file")?.long("pages")?.toInt() ?: 0
    val youtubeId get() = json.obj("video")?.str("id").orEmpty()
}

class Reply(val json: JsonObject) {
    val provider get() = json.str("provider")
    val question get() = json.str("question")
    val text get() = json.str("text")
    val createdAt get() = json.long("createdAt")
}

class Note(val json: JsonObject) {
    val id get() = json.str("id")
    val text get() = json.str("text")
    val category get() = json.str("category", FALLBACK_CATEGORY)
    val categorySource get() = json.str("categorySource", "auto")
    val subcategories get() = json.strings("subcategories")
    val source get() = json.str("source", "voice")
    val replies get() = json.objects("replies").map(::Reply)
    val createdAt get() = json.long("createdAt")
    val updatedAt get() = json.long("updatedAt")
}

/** Projetos (extension/lib/db.js: PROJECT_STATUSES e normalizeProject; app/views/projects.js). */
val PROJECT_STATUSES = listOf(
    Option("idea", "Ideia", "💡"),
    Option("active", "Em andamento", "◐"),
    Option("done", "Concluído", "✓"),
)

fun projectStatusOf(id: String) = PROJECT_STATUSES.firstOrNull { it.id == id } ?: PROJECT_STATUSES[0]

/** A versão da análise do código que a extensão considera atual (lib/repo-analysis.js). */
const val ANALYSIS_VERSION = 2L

/** scoreTone da extensão: 75+ bom, 55+ médio, abaixo disso baixo. */
fun scoreTone(score: Int?) = when {
    score == null -> "faint"
    score >= 75 -> "ok"
    score >= 55 -> "warn"
    else -> "danger"
}

private fun JsonObject.intOrNull(key: String): Int? =
    (this[key] as? JsonPrimitive)?.takeIf { it !is kotlinx.serialization.json.JsonNull && !it.isString }?.let { long(key).toInt() }

class Task(val json: JsonObject) {
    val id get() = json.str("id")
    val text get() = json.str("text")
    val done get() = json.bool("done")
}

data class Dimension(val id: String, val label: String, val score: Int?, val detail: String)
data class Finding(val severity: String, val text: String, val fix: String, val file: String, val line: Int, val dim: String = "")
data class Language(val name: String, val pct: Int)

private fun dimensions(json: JsonObject?) = json?.objects("dimensions").orEmpty().map {
    Dimension(it.str("id"), it.str("label"), it.intOrNull("score"), it.str("detail").ifEmpty { it.str("comment") })
}

private fun findings(json: JsonObject?) = json?.objects("findings").orEmpty().map {
    Finding(it.str("severity", "baixa"), it.str("text"), it.str("fix"), it.str("file"), it.long("line").toInt(), it.str("dim"))
}.sortedBy { listOf("alta", "media", "baixa").indexOf(it.severity).let { i -> if (i < 0) 3 else i } }

/** A análise do código no GitHub (só a versão atual) e a revisão da IA, quando há. */
class Analysis(val json: JsonObject) {
    val score get() = json.intOrNull("score")
    val summary get() = json.str("summary")
    val ref get() = json.str("ref")
    val stack get() = json.strings("stack")
    val languages get() = json.objects("languages").map { Language(it.str("name"), it.long("pct").toInt()) }
    val dimensions get() = dimensions(json)
    val findings get() = findings(json)
    val metrics get() = json.obj("metrics")
    val stats get() = json.obj("stats")
}

class Review(val json: JsonObject) {
    val provider get() = json.str("provider")
    val at get() = json.long("at")
    val score get() = json.intOrNull("score")
    val summary get() = json.str("summary")
    val dimensions get() = dimensions(json)
    val findings get() = findings(json)
    /** A resposta inteira (Markdown com o bloco JSON da nota no começo). */
    val text get() = json.str("text")
    /** O relatório .md no workspace (análise do Claude Code): "analises/dono-repo.md". */
    val report get() = json.str("report")
    /** O texto sem o bloco JSON da nota (reviewMarkdown da extensão). */
    val markdown get() = text.replace(Regex("```(?:json)?\\s*\\{[\\s\\S]*?\"nota\"[\\s\\S]*?\\}\\s*```"), "").trim()
    val reviewer get() = when (provider) {
        "claude-code" -> "Claude Code"
        "claude" -> "Claude"
        "chatgpt" -> "ChatGPT"
        "colada" -> "colada"
        else -> provider.ifEmpty { "IA" }
    }
}

class Project(val json: JsonObject, pushed: Map<String, Long> = emptyMap()) {
    val id get() = json.str("id")
    val name get() = json.str("name", "Sem nome")
    val description get() = json.str("description")
    val goal get() = json.str("goal")
    val notes get() = json.str("notes")
    val status get() = json.str("status", "idea")
    val itemIds get() = json.strings("itemIds")
    val tasks get() = json.objects("tasks").map(::Task)
    val createdAt get() = json.long("createdAt")
    val updatedAt get() = json.long("updatedAt")
    private val repo get() = json.obj("repo")
    val fullName get() = repo?.str("fullName").orEmpty().ifEmpty {
        Regex("github\\.com/([^/]+/[^/#?]+)").find(json.str("repoUrl"))?.groupValues?.get(1)?.removeSuffix(".git").orEmpty()
    }
    val repoUrl get() = json.str("repoUrl").ifEmpty { if (fullName.isNotEmpty()) "https://github.com/$fullName" else "" }
    val isPrivate get() = repo?.bool("private") ?: false
    val analysis get() = repo?.obj("analysis")?.takeIf { it.long("version") == ANALYSIS_VERSION }?.let(::Analysis)
    val review get() = repo?.obj("ai")?.let(::Review)
    val history get() = repo?.objects("history").orEmpty().map { it.long("at") to it.long("score").toInt() }
    val score get() = analysis?.score
    /** O commit mais recente que se conhece: o da análise do código (de qualquer versão) ou o último push; 0 quando não há. */
    val lastCommitAt = maxOf(repo?.obj("analysis")?.obj("stats")?.long("lastCommitAt") ?: 0L, pushed[fullName.lowercase()] ?: 0L)
    /** ★ Projeto importante (de referência). */
    val important get() = json.bool("important")
    /** Pedidos ao PC (reanalisar, puxar, Claude Code), por tipo. */
    val requests get() = ProjectRequests.normalize(json.obj("requests"))
    /** Os achados da análise (de qualquer versão) e da revisão: a base do "Para estudar" (projectThemes da extensão). */
    val allFindings get() = findings(repo?.obj("analysis")) + findings(repo?.obj("ai"))
}

/** Um pedido do projeto ao PC (extension/lib/project-requests.js — mudou lá, mude aqui). */
data class ProjectRequest(val at: Long, val from: String, val state: String, val message: String, val doneAt: Long) {
    val lastTouch get() = maxOf(at, doneAt)

    fun toJson() = JsonObject(mapOf("at" to json(at), "from" to json(from), "state" to json(state), "message" to json(message), "doneAt" to json(doneAt)))

    /** describeRequest: o estado em poucas palavras. */
    val description get() = when (state) {
        "pending" -> "esperando o PC" + (if (from == "android") " (pedido aqui)" else "")
        "running" -> "rodando no PC"
        "error" -> "falhou: " + message.ifEmpty { "erro desconhecido" }
        else -> message.ifEmpty { "feito" }
    }
}

object ProjectRequests {
    /** tipo → (ícone, rótulo), na ordem da tela. */
    val KINDS = linkedMapOf(
        "analyze" to ("🔎" to "Reanalisar o código"),
        "pull" to ("⤓" to "Puxar o repositório"),
        "claude" to ("🤖" to "Análise do Claude Code"),
    )
    private val STATES = setOf("pending", "running", "done", "error")

    fun request(raw: JsonObject?): ProjectRequest? {
        if (raw == null || raw.long("at") <= 0) return null
        return ProjectRequest(
            raw.long("at"),
            if (raw.str("from") == "android") "android" else "desktop",
            raw.str("state").takeIf { it in STATES } ?: "pending",
            raw.str("message").take(600),
            maxOf(0, raw.long("doneAt")),
        )
    }

    fun normalize(raw: JsonObject?): Map<String, ProjectRequest> =
        KINDS.keys.mapNotNull { kind -> request(raw?.obj(kind))?.let { kind to it } }.toMap()

    /** mergeRequests: por tipo, fica o toque mais recente (pedido ou resultado). null: nenhum pedido. */
    fun merge(a: JsonObject?, b: JsonObject?): JsonObject? {
        val left = normalize(a)
        val right = normalize(b)
        val out = KINDS.keys.mapNotNull { kind ->
            val x = left[kind]
            val y = right[kind]
            val pick = if (y == null || (x != null && x.lastTouch >= y.lastTouch)) x else y
            pick?.let { kind to it.toJson() }
        }.toMap()
        return if (out.isEmpty()) null else JsonObject(out)
    }

    fun new(now: Long = System.currentTimeMillis()) = ProjectRequest(now, "android", "pending", "", 0)
}

/** Rótulos dos capítulos e quadros das aulas (extension/lib/course.js). */
val CHAPTERS = mapOf(
    "contexto" to ("Contexto" to 0xFFC8A165),
    "problema" to ("Problema" to 0xFFE5484D),
    "tecnica" to ("Técnica" to 0xFF3E8EF7),
    "solucao" to ("Solução" to 0xFF30A46C),
    "tradeoff" to ("Trade-off" to 0xFFF5A524),
    "insight" to ("Insight" to 0xFF8E4EC6),
    "recap" to ("Resumo" to 0xFF8B8D98),
)

val CALLOUTS = mapOf(
    "insight" to ("Para guardar" to "💡"),
    "dica" to ("Dica" to "👉"),
    "alerta" to ("Cuidado" to "⚠️"),
    "proxima" to ("Próxima aula" to "➜"),
)

val LEVELS = mapOf("iniciante" to "iniciante", "intermediario" to "intermediário", "avancado" to "avançado")

class Lesson(val json: JsonObject, val path: String) {
    val id get() = json.str("id")
    val title get() = json.str("title")
    val summary get() = json.str("summary")
    val minutes get() = json.long("minutes").toInt()
    val level get() = LEVELS[json.str("level")] ?: json.str("level")
    val area get() = json.str("area", path.split('/').getOrElse(1) { FALLBACK_CATEGORY })
    val topic get() = json.str("topic")
    val order get() = json.long("order", 9999)

    /** As aulas para ver antes desta (ids). */
    val requires get() = json.strings("requires")
    val steps get() = json.objects("steps")
    val goals get() = json.objects("goals")
    val metrics get() = json.objects("metrics")
    val sourceItemId get() = json.obj("source")?.str("itemId").orEmpty()
    val sourceTitle get() = json.obj("source")?.str("title").orEmpty()

    /** O palpite antes de ler, ou null (também quando a pergunta está incompleta). */
    val guess: Guess? by lazy {
        json.obj("guess")?.let { Guess(it.str("q"), it.strings("options"), it.long("answer", -1).toInt(), it.long("step", -1).toInt(), it.str("why")) }
            ?.takeIf { it.q.isNotBlank() && it.options.size > 1 && it.answer in it.options.indices && it.step in steps.indices }
    }
}

/** Uma pergunta sobre a ideia central, feita antes de ler. step: o passo que a responde, a partir de 0. */
data class Guess(val q: String, val options: List<String>, val answer: Int, val step: Int, val why: String)

/** Uma pergunta para lembrar (recall) de uma aula anterior. */
data class WarmUpQuestion(val lesson: Lesson, val q: String, val a: String)

/** resetAt (só quando houve): quando a aula foi recomeçada; o progresso de antes dele não volta na mesclagem. */
data class LessonProgress(val step: Int, val seen: Int, val done: Long, val updatedAt: Long, val resetAt: Long = 0) {
    val state get() = if (done > 0) "done" else if (seen > 0 || step > 0) "doing" else "new"

    fun toJson() = JsonObject(
        mapOf("step" to json(step), "seen" to json(seen), "done" to json(done), "updatedAt" to json(updatedAt)) +
            (if (resetAt > 0) mapOf("resetAt" to json(resetAt)) else emptyMap()),
    )

    companion object {
        fun from(json: JsonObject?): LessonProgress? = json?.let {
            val step = maxOf(0, it.long("step").toInt())
            LessonProgress(step, maxOf(step, it.long("seen").toInt()), maxOf(0, it.long("done")), maxOf(0, it.long("updatedAt")), maxOf(0, it.long("resetAt")))
        }

        /** resetProgress da extensão: recomeçar do passo 0, sem conclusão. */
        fun reset(now: Long = System.currentTimeMillis()) = LessonProgress(0, 0, 0, now, now)

        /** advanceProgress: ir ao passo `step` de `total`; chegar ao último conclui a aula. */
        fun advance(current: LessonProgress?, step: Int, total: Int, now: Long = System.currentTimeMillis()): LessonProgress {
            val before = current ?: LessonProgress(0, 0, 0, 0)
            val last = maxOf(0, total - 1)
            val at = step.coerceIn(0, last)
            return LessonProgress(at, maxOf(before.seen, at), if (before.done > 0) before.done else if (at >= last && total > 0) now else 0, now, before.resetAt)
        }
    }
}

/** Flashcards: a revisão Leitner da extensão. */
object Leitner {
    val BOX_DAYS = listOf(0, 1, 3, 7, 14, 30, 60)
    const val MAX_BOX = 6
    private const val AGAIN_DELAY_MS = 10 * 60 * 1000L

    fun grade(card: JsonObject, grade: String, now: Long = System.currentTimeMillis()): JsonObject {
        val box = card.long("box").toInt()
        return when (grade) {
            "again" -> card.with("box" to json(0), "due" to json(now + AGAIN_DELAY_MS), "reviewedAt" to json(now))
            "hard" -> card.with("box" to json(maxOf(1, box)), "due" to json(now + DAY_MS), "reviewedAt" to json(now))
            else -> {
                val next = minOf(MAX_BOX, box + 1)
                card.with("box" to json(next), "due" to json(now + BOX_DAYS[next] * DAY_MS), "reviewedAt" to json(now))
            }
        }
    }

    /** Quando o cartão volta, para o rótulo do botão. */
    fun hint(card: Card, grade: String): String = when (grade) {
        "again" -> "10 min"
        "hard" -> "1 dia"
        else -> BOX_DAYS[minOf(MAX_BOX, card.box + 1)].let { if (it == 1) "1 dia" else "$it dias" }
    }
}

data class DueCard(val itemId: String, val itemTitle: String, val deckId: String, val card: Card)

/** dueCards: os já revisados antes dos novos; em cada grupo, pela ordem de vencimento. */
fun dueCards(items: List<Item>, now: Long = System.currentTimeMillis(), itemId: String = "", all: Boolean = false): List<DueCard> =
    items.asSequence()
        .filter { it.status != "discarded" && (itemId.isEmpty() || it.id == itemId) }
        .flatMap { item -> item.decks.asSequence().flatMap { deck -> deck.cards.asSequence().map { DueCard(item.id, item.title, deck.id, it) } } }
        .filter { all || it.card.isDue(now) }
        .sortedWith(compareBy<DueCard> { if (it.card.reviewedAt == 0L) 1 else 0 }.thenBy { it.card.due })
        .toList()

/**
 * Área e subcategorias de um texto pelas palavras-chave das áreas da biblioteca (uma versão enxuta do classify da
 * extensão: n-gramas das palavras, a 1ª linha pesando como título).
 */
object Classifier {
    private val TOKEN = Regex("[\\p{L}\\p{N}+#.]+")

    private fun tokens(text: String) = TOKEN.findAll(normalizeText(text)).map { it.value.trim('.') }.filter { it.isNotEmpty() }.toList()

    fun classify(text: String, categories: List<Category>): Pair<String, List<String>> {
        data class Entry(val cat: String, val sub: String?, val words: Int)
        val index = HashMap<String, MutableList<Entry>>()
        var maxN = 1
        for (category in categories) {
            fun add(keyword: String, sub: String?) {
                val gram = tokens(keyword).joinToString(" ")
                if (gram.isEmpty()) return
                val words = gram.count { it == ' ' } + 1
                maxN = maxOf(maxN, words)
                index.getOrPut(gram) { mutableListOf() } += Entry(category.id, sub, words)
            }
            add(category.name, null)
            category.keywords.forEach { add(it, null) }
            category.subcategories.forEach { sub ->
                add(sub.name, sub.name)
                sub.keywords.forEach { add(it, sub.name) }
            }
        }
        val catScores = HashMap<String, Double>()
        val subScores = HashMap<Pair<String, String>, Double>()
        val title = text.trim().lineSequence().firstOrNull().orEmpty()
        for ((part, weight) in listOf(title to 3.0, text to 1.0)) {
            val words = tokens(part)
            val counts = HashMap<String, Int>()
            for (n in 1..maxN) for (start in 0..words.size - n) counts.merge(words.subList(start, start + n).joinToString(" "), 1, Int::plus)
            for ((gram, count) in counts) {
                val entries = index[gram] ?: continue
                for (entry in entries) {
                    val value = weight * minOf(count, 3) * (1 + 0.5 * (entry.words - 1))
                    catScores.merge(entry.cat, value, Double::plus)
                    if (entry.sub != null) subScores.merge(entry.cat to entry.sub, value, Double::plus)
                }
            }
        }
        val top = catScores.filterKeys { it != FALLBACK_CATEGORY }.maxByOrNull { it.value }?.key ?: return FALLBACK_CATEGORY to emptyList()
        val subs = subScores.filterKeys { it.first == top }.entries.sortedByDescending { it.value }.take(3).map { it.key.second }
        return top to subs
    }
}

/** A biblioteca inteira, lida da cópia local. */
data class Library(
    val items: List<Item> = emptyList(),
    val notes: List<Note> = emptyList(),
    val projects: List<Project> = emptyList(),
    val categories: List<Category> = listOf(Category.FALLBACK),
    val lessons: List<Lesson> = emptyList(),
    val course: Map<String, LessonProgress> = emptyMap(),
    val meta: JsonObject? = null,
    val plan: Plan = Plan(),
    /** O último "atualizar todos" os projetos no PC. */
    val pull: PullStatus? = null,
    /** As contribuições no GitHub de cada dia, para a sequência. */
    val contributions: Map<String, Int> = emptyMap(),
) {
    fun category(id: String) = categories.firstOrNull { it.id == id } ?: categories.firstOrNull { it.id == FALLBACK_CATEGORY } ?: Category.FALLBACK
    fun item(id: String) = items.firstOrNull { it.id == id }
    fun note(id: String) = notes.firstOrNull { it.id == id }
    fun project(id: String) = projects.firstOrNull { it.id == id }
    fun lesson(id: String) = lessons.firstOrNull { it.id == id }
    fun lessonState(id: String) = course[id]?.state ?: "new"

    /** As aulas que vêm antes desta e ainda não foram concluídas (missingBefore da extensão). */
    fun missingBefore(lesson: Lesson) = lesson.requires.mapNotNull(::lesson).filter { lessonState(it.id) != "done" }

    /** A aula ainda espera por outra; uma já começada não espera mais. É um aviso: dá para abrir do mesmo jeito. */
    fun isWaiting(lesson: Lesson) = lessonState(lesson.id) == "new" && missingBefore(lesson).isNotEmpty()

    companion object {
        /**
         * warmUp da extensão: uma pergunta para lembrar de cada aula que esta pede, até três. Qual pergunta sai depende do
         * id desta aula, então duas aulas que pedem a mesma costumam trazer perguntas diferentes.
         */
        fun warmUp(lesson: Lesson, lessons: List<Lesson>): List<WarmUpQuestion> {
            val seed = lesson.id.sumOf { it.code }
            return lesson.requires.mapNotNull { id -> lessons.firstOrNull { it.id == id } }
                .mapNotNull { other -> other.json.objects("recall").takeIf { it.isNotEmpty() }?.let { other to it[seed % it.size] } }
                .take(3)
                .map { (other, r) -> WarmUpQuestion(other, r.str("q"), r.str("a")) }
        }

        /** pushed: o último push de cada repositório que o celular leu do GitHub. */
        fun from(files: Map<String, String>, pushed: Map<String, Long> = emptyMap(), contributions: Map<String, Int> = emptyMap()): Library {
            val items = ArrayList<Item>()
            val notes = ArrayList<Note>()
            val projects = ArrayList<JsonObject>()
            val lessons = ArrayList<Lesson>()
            var meta: JsonObject? = null
            val planFiles = HashMap<String, JsonObject>()
            for ((path, text) in files) {
                val value = StableJson.parseObject(text) ?: continue
                when {
                    path == Paths.META -> meta = value
                    path.startsWith("plano/") -> planFiles[path] = value
                    value.bool("deleted") -> Unit
                    path.startsWith(Paths.ITEMS) -> items += Item(value)
                    path.startsWith(Paths.NOTES) -> notes += Note(value)
                    path.startsWith(Paths.PROJECTS) -> projects += value
                    path.startsWith(Paths.LESSONS) -> if (value.arr("steps").isNotEmpty()) lessons += Lesson(value, path)
                }
            }
            val categories = meta?.objects("categories")?.map(Category::from)?.takeIf { it.isNotEmpty() } ?: listOf(Category.FALLBACK)
            val course = meta?.obj("course")?.mapNotNull { (id, value) -> LessonProgress.from(value as? JsonObject)?.let { id to it } }?.toMap().orEmpty()
            val plan = Plan.from(planFiles[Paths.PLAN_TRAIL], planFiles[Paths.PLAN_TODAY], planFiles[Paths.PLAN_ANSWERS], planFiles.filterKeys { it != Paths.PLAN_ANSWERS && Paths.PLAN_ANSWERS_FILE.matches(it) }.values.toList(), planFiles[Paths.PLAN_SCENARIOS])
            val activity = planFiles.filterKeys { Paths.PROJECTS_FILE.matches(it) }
            val lastPush = ProjectActivity.pushed(pushed, activity.values)
            // As aulas na ordem da trilha; as de fora dela, pela área e pela ordem na área.
            val position = plan.trail.withIndex().associate { it.value to it.index }
            return Library(
                items = items.sortedByDescending { it.createdAt },
                notes = notes.sortedByDescending { it.createdAt },
                projects = projects.map { Project(it, lastPush) }.sortedByDescending { it.updatedAt },
                categories = if (categories.any { it.id == FALLBACK_CATEGORY }) categories else categories + Category.FALLBACK,
                lessons = lessons.sortedWith(compareBy({ position[it.id] ?: Int.MAX_VALUE }, { it.area }, { it.order }, { it.title })),
                course = course,
                meta = meta,
                plan = plan,
                pull = ProjectActivity.status(activity),
                contributions = Streaks.merge(contributions, activity.values),
            )
        }
    }
}

/** Uma anotação nova ou editada no formato de normalizeNote. */
fun newNote(text: String, category: String, categorySource: String, subcategories: List<String>, source: String, now: Long = System.currentTimeMillis()) =
    JsonObject(
        mapOf(
            "id" to json(uid("nte")),
            "text" to json(text),
            "category" to json(category),
            "categorySource" to json(categorySource),
            "subcategories" to jsonArray(subcategories),
            "source" to json(source),
            "lang" to json("pt-BR"),
            "replies" to JsonArray(emptyList()),
            "createdAt" to json(now),
            "updatedAt" to json(now),
        ),
    )

fun tombstone(id: String, now: Long = System.currentTimeMillis()) =
    JsonObject(mapOf("id" to json(id), "deleted" to JsonPrimitive(true), "updatedAt" to json(now)))
