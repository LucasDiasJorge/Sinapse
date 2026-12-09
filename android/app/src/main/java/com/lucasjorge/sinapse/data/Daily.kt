package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.JsonObject
import java.time.LocalDate
import java.time.LocalDateTime

/**
 * O plano do dia no celular: a versão pequena de extension/lib/daily.js. O PC monta (scripts/plano-diario.mjs) a trilha
 * do objetivo (plano/trilha.json) e o lote de perguntas do dia (plano/hoje.json); aqui o app escolhe a aula do dia,
 * mostra as perguntas nos horários e grava as respostas em plano/respostas/android.json.
 */
data class Question(
    val key: String,
    val lessonId: String,
    val lessonTitle: String,
    val step: Int,
    val q: String,
    val options: List<String>,
    val answer: Int,
    val why: String,
) {
    companion object {
        fun from(json: JsonObject) = Question(
            key = json.str("key"),
            lessonId = json.str("lessonId"),
            lessonTitle = json.str("lessonTitle"),
            step = json.long("step").toInt(),
            q = json.str("q"),
            options = json.strings("options"),
            answer = json.long("answer").toInt(),
            why = json.str("why"),
        )
    }
}

data class Plan(
    val goal: String = "",
    val trail: List<String> = emptyList(),
    val date: String = "",
    val lessonId: String = "",
    val questions: List<Question> = emptyList(),
    val answers: JsonObject? = null,
) {
    companion object {
        fun from(trail: JsonObject?, today: JsonObject?, answers: JsonObject?) = Plan(
            goal = trail?.str("goal").orEmpty().ifEmpty { today?.str("goal").orEmpty() },
            trail = trail?.strings("lessons").orEmpty(),
            date = today?.str("date").orEmpty(),
            lessonId = today?.obj("lesson")?.str("id").orEmpty(),
            questions = today?.objects("questions").orEmpty().map(Question::from).filter { it.key.isNotEmpty() && it.options.size >= 2 },
            answers = answers,
        )
    }
}

data class TrailEntry(val lesson: Lesson, val state: String)
data class TrailState(val items: List<TrailEntry>, val done: Int, val next: Lesson?) {
    val total get() = items.size
}

object Daily {
    /** As aulas da trilha com o estado; a próxima é a em andamento mais recente ou a primeira não concluída. */
    fun trail(library: Library): TrailState {
        val byId = library.lessons.associateBy { it.id }
        val items = library.plan.trail.mapNotNull { byId[it] }.map { TrailEntry(it, library.course[it.id]?.state ?: "new") }
        val doing = items.filter { it.state == "doing" }.maxByOrNull { library.course[it.lesson.id]?.updatedAt ?: 0 }
        val next = doing ?: items.firstOrNull { it.state != "done" }
        return TrailState(items, items.count { it.state == "done" }, next?.lesson)
    }

    /** A aula do dia: a do plano, se ainda não foi concluída; senão, a próxima da trilha. */
    fun lessonOfDay(library: Library): Lesson? {
        val planned = library.lesson(library.plan.lessonId)
        if (planned != null && library.course[planned.id]?.state != "done") return planned
        return trail(library).next
    }

    /** O lote do dia; sem plano (o PC ainda não montou), as perguntas das aulas que você já começou. */
    fun questions(library: Library, today: LocalDate = LocalDate.now()): List<Question> {
        if (library.plan.questions.isNotEmpty()) return library.plan.questions
        val started = library.lessons.filter { (library.course[it.id]?.state ?: "new") != "new" }.ifEmpty { library.lessons }
        val all = started.flatMap { lesson ->
            lesson.steps.mapIndexedNotNull { index, step ->
                val check = step.obj("check") ?: return@mapIndexedNotNull null
                val options = check.strings("options")
                if (check.str("q").isEmpty() || options.size < 2) null
                else Question("${lesson.id}#$index", lesson.id, lesson.title, index, check.str("q"), options, check.long("answer").toInt(), check.str("why"))
            }
        }
        val seed = today.toString()
        return all.sortedBy { (seed + it.key).hashCode() }.take(10)
    }

    fun question(library: Library, key: String): Question? =
        questions(library).firstOrNull { it.key == key }
            ?: library.lessons.firstNotNullOfOrNull { lesson ->
                if (!key.startsWith("${lesson.id}#")) return@firstNotNullOfOrNull null
                val index = key.substringAfterLast('#').toIntOrNull() ?: return@firstNotNullOfOrNull null
                val check = lesson.steps.getOrNull(index)?.obj("check") ?: return@firstNotNullOfOrNull null
                Question(key, lesson.id, lesson.title, index, check.str("q"), check.strings("options"), check.long("answer").toInt(), check.str("why"))
            }

    /** recordAnswer: { updatedAt, answers: { chave: { right, wrong, last, lastRight } } }. */
    fun recordAnswer(file: JsonObject?, key: String, right: Boolean, now: Long = System.currentTimeMillis()): JsonObject {
        val answers = file?.obj("answers") ?: JsonObject(emptyMap())
        val entry = answers.obj(key)
        val next = JsonObject(
            mapOf(
                "right" to json(entry?.long("right")?.plus(if (right) 1 else 0) ?: if (right) 1L else 0L),
                "wrong" to json(entry?.long("wrong")?.plus(if (right) 0 else 1) ?: if (right) 0L else 1L),
                "last" to json(now),
                "lastRight" to json(right),
            ),
        )
        return JsonObject(mapOf("updatedAt" to json(now), "answers" to answers.with(key to next)))
    }
}

/** Os lembretes deste celular (o PC tem os dele). */
data class Reminders(
    val lesson: Boolean = true,
    val lessonHour: Int = 8,
    val questions: Int = 3,
    val startHour: Int = 9,
    val endHour: Int = 21,
) {
    val enabled get() = lesson || questions > 0

    /** Os minutos do dia em que cada pergunta sai: espalhadas por igual entre startHour e endHour. */
    fun slots(): List<Int> {
        val span = (endHour - startHour) * 60
        return List(questions) { i -> Math.round(startHour * 60 + (i + 0.5) * span / questions).toInt() }
    }

    companion object {
        const val MAX_QUESTIONS = 10
    }
}

/** O que já saiu hoje neste aparelho. */
data class ReminderState(val date: String, val lesson: Boolean, val asked: Int)

/** dueReminders: no máximo uma pergunta por vez (as atrasadas não saem todas juntas). */
fun dueReminders(config: Reminders, state: ReminderState?, now: LocalDateTime = LocalDateTime.now()): Triple<Boolean, Int, ReminderState> {
    val today = now.toLocalDate().toString()
    val fresh = if (state?.date == today) state else ReminderState(today, false, 0)
    val minutes = now.hour * 60 + now.minute
    val lesson = config.lesson && !fresh.lesson && minutes >= config.lessonHour * 60 && now.hour < 23
    val reached = config.slots().count { minutes >= it }
    val question = if (fresh.asked < reached && minutes < config.endHour * 60 + 60) fresh.asked else -1
    return Triple(lesson, question, fresh)
}
