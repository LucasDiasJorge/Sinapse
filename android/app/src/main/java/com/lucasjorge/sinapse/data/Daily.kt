package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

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
    /** O assunto de um cenário de arquitetura (plano/perguntas.json); vazio nas perguntas das aulas. */
    val topic: String = "",
    /** Exemplo da situação (código, log, esquema), mostrado antes de responder; vazio: a pergunta não tem. */
    val code: String = "",
    /** Como fica com a resposta certa, mostrado depois. */
    val fix: String = "",
    /** De 1 (muito fácil) a 5 (muito difícil); 0: um lote montado antes de existir a dificuldade. */
    val difficulty: Int = 0,
    /** Por que cada opção errada erra, na ordem das opções; vazio: a pergunta não explica. */
    val wrong: List<String> = emptyList(),
) {
    val isScenario get() = key.startsWith(SCENARIO_PREFIX)
    /** O porquê desta escolha: o erro dela, se houver, e a explicação. */
    fun whyOf(choice: Int): String =
        listOfNotNull(wrong.getOrNull(choice)?.takeIf { choice != answer && it.isNotEmpty() }, why).joinToString("\n\n")
    val valid get() = key.isNotEmpty() && options.size >= 2 && answer in options.indices

    companion object {
        const val SCENARIO_PREFIX = "cenario:"
        val DIFFICULTIES = listOf("Muito fácil", "Fácil", "Média", "Difícil", "Muito difícil")

        /** A que a pergunta traz ou, sem ela, a do nível da aula (difficultyOf, em extension/lib/daily.js). */
        fun difficultyOf(json: JsonObject, lesson: Lesson): Int =
            json.long("difficulty").toInt().takeIf { it in 1..5 } ?: when (lesson.json.str("level")) { "iniciante" -> 2; "avancado" -> 4; else -> 3 }

        fun from(json: JsonObject) = Question(
            key = json.str("key"),
            lessonId = json.str("lessonId"),
            lessonTitle = json.str("lessonTitle"),
            step = json.long("step").toInt(),
            q = json.str("q"),
            options = json.strings("options"),
            answer = json.long("answer").toInt(),
            why = json.str("why"),
            topic = json.str("topic"),
            code = json.str("code"),
            fix = json.str("fix"),
            difficulty = json.long("difficulty").toInt().takeIf { it in 1..5 } ?: 0,
            wrong = json.strings("wrong"),
        )
    }
}

/** Um trecho da trilha: aulas que se completam. */
data class Stage(val title: String, val lessons: List<String>)

data class Plan(
    val goal: String = "",
    val trail: List<String> = emptyList(),
    val date: String = "",
    val lessonId: String = "",
    val questions: List<Question> = emptyList(),
    val answers: JsonObject? = null,
    /** As respostas de cada PC. */
    val desktopAnswers: List<JsonObject> = emptyList(),
    val scenarios: JsonObject? = null,
    val stages: List<Stage> = emptyList(),
) {
    /** "Etapa 3 · Código fácil de mudar", ou null para uma aula fora das etapas. */
    fun stageOf(lessonId: String): String? =
        stages.withIndex().firstOrNull { lessonId in it.value.lessons }?.let { "Etapa ${it.index + 1} · ${it.value.title}" }

    companion object {
        fun from(trail: JsonObject?, today: JsonObject?, answers: JsonObject?, desktopAnswers: List<JsonObject> = emptyList(), scenarios: JsonObject? = null) = Plan(
            goal = trail?.str("goal").orEmpty().ifEmpty { today?.str("goal").orEmpty() },
            trail = trail?.strings("lessons").orEmpty(),
            date = today?.str("date").orEmpty(),
            lessonId = today?.obj("lesson")?.str("id").orEmpty(),
            questions = today?.objects("questions").orEmpty().map(Question::from).filter { it.valid },
            answers = answers,
            desktopAnswers = desktopAnswers,
            scenarios = scenarios,
            stages = trail?.objects("stages").orEmpty().map { Stage(it.str("title"), it.strings("lessons")) },
        )
    }
}

/** Uma resposta do histórico. chosen vazio: só se sabe se acertou (respostas do PC e as de antes do histórico). */
data class AnsweredQuestion(
    val key: String,
    val lessonTitle: String,
    val q: String,
    val chosen: String,
    val correct: String,
    val right: Boolean,
    val at: Long,
    val fromDesktop: Boolean,
    /** A nota (1 a 3) que você deu à pergunta; 0: sem nota. */
    val rating: Int = 0,
)

data class TrailEntry(val lesson: Lesson, val state: String)
data class TrailState(val items: List<TrailEntry>, val done: Int, val next: Lesson?) {
    val total get() = items.size
}

object Daily {
    /** As aulas da trilha com o estado; a próxima é a em andamento mais recente ou a primeira que não espera por outra. */
    fun trail(library: Library): TrailState {
        val byId = library.lessons.associateBy { it.id }
        val items = library.plan.trail.mapNotNull { byId[it] }.map { TrailEntry(it, library.course[it.id]?.state ?: "new") }
        return TrailState(items, items.count { it.state == "done" }, next(library, items.map { it.lesson }))
    }

    /** Por onde seguir numa lista em ordem: a em andamento mais recente ou a primeira não concluída que não espera por outra. */
    fun next(library: Library, lessons: List<Lesson>): Lesson? {
        val left = lessons.filter { library.lessonState(it.id) != "done" }
        return left.filter { library.lessonState(it.id) == "doing" }.maxByOrNull { library.course[it.id]?.updatedAt ?: 0 }
            ?: left.firstOrNull { !library.isWaiting(it) }
            ?: left.firstOrNull()
    }

    /** A aula que vem depois desta: na trilha ou, fora dela, na área; pula as concluídas e as que esperam por outra. */
    fun nextAfter(library: Library, lesson: Lesson): Lesson? {
        val list = if (lesson.id in library.plan.trail) library.lessons.filter { it.id in library.plan.trail } else library.lessons.filter { it.area == lesson.area }
        return list.drop(list.indexOfFirst { it.id == lesson.id } + 1)
            .firstOrNull { library.lessonState(it.id) != "done" && library.missingBefore(it).all { missing -> missing.id == lesson.id } }
    }

    /** Por onde começar para chegar a uma aula que espera por outras: a primeira delas que não espera por nenhuma. */
    fun startFor(library: Library, lesson: Lesson): Lesson {
        var at = lesson
        val seen = HashSet<String>()
        while (seen.add(at.id) && library.isWaiting(at)) at = library.missingBefore(at).first()
        return at
    }

    /** A aula do dia: a do plano, se ainda não foi concluída; senão, a próxima da trilha. */
    fun lessonOfDay(library: Library): Lesson? {
        val planned = library.lesson(library.plan.lessonId)
        if (planned != null && library.course[planned.id]?.state != "done") return planned
        return trail(library).next
    }

    /**
     * As perguntas do dia: o lote do PC e, até o máximo que se pode pedir, as que este celular já tem (o PC pode estar
     * desligado há dias): os cenários e as aulas que você já começou antes das outras, na mesma ordem o dia inteiro.
     */
    fun questions(library: Library, today: LocalDate = LocalDate.now()): List<Question> {
        val lot = library.plan.questions
        if (lot.size >= Reminders.MAX_QUESTIONS) return lot
        val taken = lot.mapTo(HashSet()) { it.key }
        val seed = today.toString()
        val rest = (scenarios(library) + lessonQuestions(library)).filter { it.key !in taken }
            .sortedWith(compareBy({ !it.isScenario && library.lessonState(it.lessonId) == "new" }, { (seed + it.key).hashCode() }))
        return lot + rest.take(Reminders.MAX_QUESTIONS - lot.size)
    }

    /** As de hoje na tela: tantas quantas você escolheu receber (sem notificações, as 10 primeiras). */
    fun questionsToday(library: Library, perDay: Int, today: LocalDate = LocalDate.now()): List<Question> =
        questions(library, today).take(if (perDay > 0) perDay else 10)

    private fun lessonQuestions(library: Library): List<Question> =
        library.lessons.flatMap { lesson ->
            lesson.steps.mapIndexedNotNull { index, step ->
                val check = step.obj("check") ?: return@mapIndexedNotNull null
                val options = check.strings("options")
                if (check.str("q").isEmpty() || options.size < 2) null
                else Question("${lesson.id}#$index", lesson.id, lesson.title, index, check.str("q"), options, check.long("answer").toInt(), check.str("why"), difficulty = Question.difficultyOf(check, lesson), wrong = check.strings("wrong")).takeIf { it.valid }
            }
        }

    fun question(library: Library, key: String): Question? =
        // O cenário vem do banco antes do lote: um lote montado por um PC desatualizado não traz os exemplos.
        scenarios(library).firstOrNull { it.key == key }
            ?: questions(library).firstOrNull { it.key == key }
            ?: library.lessons.firstNotNullOfOrNull { lesson ->
                if (!key.startsWith("${lesson.id}#")) return@firstNotNullOfOrNull null
                val index = key.substringAfterLast('#').toIntOrNull() ?: return@firstNotNullOfOrNull null
                val check = lesson.steps.getOrNull(index)?.obj("check") ?: return@firstNotNullOfOrNull null
                Question(key, lesson.id, lesson.title, index, check.str("q"), check.strings("options"), check.long("answer").toInt(), check.str("why"), difficulty = Question.difficultyOf(check, lesson), wrong = check.strings("wrong")).takeIf { it.valid }
            }

    /** Os cenários de arquitetura (plano/perguntas.json); cada um aponta a aula que o explica. */
    fun scenarios(library: Library): List<Question> =
        library.plan.scenarios?.objects("questions").orEmpty().mapNotNull { json ->
            val lesson = library.lesson(json.str("lessonId")) ?: return@mapNotNull null
            Question(
                key = Question.SCENARIO_PREFIX + json.str("id"),
                lessonId = lesson.id,
                lessonTitle = lesson.title,
                step = 0,
                q = json.str("q"),
                options = json.strings("options"),
                answer = json.long("answer", -1).toInt(),
                why = json.str("why"),
                topic = json.str("topic", "Arquitetura"),
                code = json.str("code"),
                fix = json.str("fix"),
                difficulty = Question.difficultyOf(json, lesson),
            ).takeIf { it.valid && json.str("id").isNotEmpty() }
        }

    /** O ranking: da mais fácil para a mais difícil (ou ao contrário); no empate, a ordem do banco. level 0: todas. */
    fun ranked(questions: List<Question>, level: Int = 0, hardFirst: Boolean = false): List<Question> {
        val list = if (level == 0) questions else questions.filter { it.difficulty == level }
        return if (hardFirst) list.sortedByDescending { it.difficulty } else list.sortedBy { it.difficulty }
    }

    /** A última resposta de cada pergunta, no celular ou no PC: chave → (quando, acertou). */
    fun lastAnswers(library: Library): Map<String, Pair<Long, Boolean>> {
        val out = HashMap<String, Pair<Long, Boolean>>()
        for (file in library.plan.desktopAnswers + library.plan.answers) {
            file?.obj("answers")?.forEach { (key, value) ->
                val entry = value as? JsonObject ?: return@forEach
                if (entry.long("last") > (out[key]?.first ?: 0)) out[key] = entry.long("last") to entry.bool("lastRight")
            }
        }
        return out
    }

    /** Respondida hoje: a última resposta, se foi hoje. */
    fun answeredToday(library: Library, today: LocalDate = LocalDate.now()): Map<String, Boolean> {
        val start = today.atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
        return lastAnswers(library).filterValues { it.first >= start }.mapValues { it.value.second }
    }

    /** Puladas hoje: não contam como erro e continuam na lista, mas não voltam sozinhas nem viram notificação. */
    fun skippedToday(library: Library, today: LocalDate = LocalDate.now()): Set<String> {
        val start = today.atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
        return (library.plan.desktopAnswers + library.plan.answers).mapNotNull { it?.obj("skips") }.flatMapTo(HashSet()) { skips -> skips.keys.filter { skips.long(it) >= start } }
    }

    /** A próxima pergunta: do lote do dia e, no fim dele, um cenário; nenhuma das que você já respondeu ou pulou hoje. */
    fun nextQuestion(library: Library, currentKey: String, today: LocalDate = LocalDate.now()): Question? {
        val answered = answeredToday(library, today).keys + skippedToday(library, today)
        fun open(list: List<Question>): Question? {
            // A partir da atual, dando a volta.
            val start = list.indexOfFirst { it.key == currentKey } + 1
            return (list.drop(start) + list.take(start)).firstOrNull { it.key != currentKey && it.key !in answered }
        }
        val last = lastAnswers(library)
        return open(questions(library, today)) ?: open(scenarios(library).sortedBy { last[it.key]?.first ?: 0 })
    }

    /** O histórico, da resposta mais recente para a mais antiga, com as do PC. */
    fun history(library: Library): List<AnsweredQuestion> {
        val attempts = library.plan.answers?.objects("history").orEmpty().map {
            AnsweredQuestion(it.str("key"), it.str("lessonTitle"), it.str("q"), it.str("chosen"), it.str("correct"), it.bool("right"), it.long("at"), fromDesktop = false, rating = rating(library, it.str("key")))
        }
        val recorded = attempts.mapTo(HashSet()) { it.key }
        // Sem o registro de cada tentativa, resta a última de cada pergunta.
        fun totals(file: JsonObject?, desktop: Boolean): List<AnsweredQuestion> = file?.obj("answers").orEmpty().mapNotNull { (key, value) ->
            val entry = value as? JsonObject ?: return@mapNotNull null
            if (!desktop && key in recorded) return@mapNotNull null
            val question = question(library, key)
            AnsweredQuestion(key, question?.lessonTitle.orEmpty(), question?.q ?: "Pergunta que saiu das aulas", "", question?.let { it.options.getOrNull(it.answer) }.orEmpty(), entry.bool("lastRight"), entry.long("last"), desktop, rating(library, key))
        }
        return (attempts + totals(library.plan.answers, false) + library.plan.desktopAnswers.flatMap { totals(it, true) }).sortedByDescending { it.at }
    }

    /** A nota da pergunta: 1 (menos assim), 2 (tanto faz) ou 3 (mais assim). O PC usa as notas para escolher e criar as próximas. */
    fun rate(file: JsonObject?, key: String, value: Int, now: Long = System.currentTimeMillis()): JsonObject {
        val current = file ?: JsonObject(emptyMap())
        val entry = JsonObject(mapOf("value" to json(value.coerceIn(1, 3)), "at" to json(now)))
        return current.with("updatedAt" to json(now), "ratings" to (current.obj("ratings") ?: JsonObject(emptyMap())).with(key to entry))
    }

    /** Pular: { skips: { chave: quando } }, só os da última semana. */
    fun skip(file: JsonObject?, key: String, now: Long = System.currentTimeMillis()): JsonObject {
        val recent = file?.obj("skips").orEmpty().filterValues { ((it as? JsonPrimitive)?.longOrNull ?: 0) > now - 7L * 24 * 60 * 60 * 1000 }
        return (file ?: JsonObject(emptyMap())).with("updatedAt" to json(now), "skips" to JsonObject(recent + (key to json(now))))
    }

    /** 0: ainda sem nota. */
    fun rating(library: Library, key: String): Int = library.plan.answers?.obj("ratings")?.obj(key)?.long("value")?.toInt() ?: 0

    const val MAX_HISTORY = 300

    /** recordAnswer e mais o histórico do celular: cada tentativa com a pergunta e a opção escolhida, as 300 mais recentes. */
    fun recordAttempt(file: JsonObject?, question: Question, choice: Int, now: Long = System.currentTimeMillis()): JsonObject {
        val right = choice == question.answer
        val attempt = JsonObject(
            mapOf(
                "key" to json(question.key),
                "lessonTitle" to json(question.lessonTitle),
                "q" to json(question.q),
                "chosen" to json(question.options.getOrNull(choice).orEmpty()),
                "correct" to json(question.options.getOrNull(question.answer).orEmpty()),
                "right" to json(right),
                "at" to json(now),
            ),
        )
        return recordAnswer(file, question.key, right, now).with("history" to JsonArray((file?.objects("history").orEmpty() + attempt).takeLast(MAX_HISTORY)))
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
        return (file ?: JsonObject(emptyMap())).with("updatedAt" to json(now), "answers" to answers.with(key to next))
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
        /** O mesmo que POOL_SIZE, em extension/lib/daily.js. */
        const val MAX_QUESTIONS = 30

        /** O − e o + das configurações: de 1 em 1 até 10; depois, de 5 em 5. */
        fun stepQuestions(current: Int, up: Boolean): Int =
            (if (up) current + (if (current < 10) 1 else 5) else current - (if (current > 10) 5 else 1)).coerceIn(0, MAX_QUESTIONS)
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
