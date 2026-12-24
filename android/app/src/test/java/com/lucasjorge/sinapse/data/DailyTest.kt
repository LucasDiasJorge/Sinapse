package com.lucasjorge.sinapse.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime

/** Os mesmos casos do test/daily.test.js: a cópia em Kotlin precisa dar o mesmo resultado. */
class DailyTest {
    private fun lessonFile(id: String) = """
        {"id":"$id","title":"Aula $id","area":"dados","minutes":10,"steps":[
          {"title":"início"},
          {"title":"p","check":{"q":"$id?","options":["a","b","c"],"answer":1,"why":"porque"}}
        ]}
    """.trimIndent()

    private fun library(course: String = "{}", today: String = """{"date":"2026-12-09","lesson":{"id":"b"},"questions":[]}""") = Library.from(
        mapOf(
            "aulas/dados/a.json" to lessonFile("a"),
            "aulas/dados/b.json" to lessonFile("b"),
            "aulas/dados/c.json" to lessonFile("c"),
            Paths.META to """{"course":$course}""",
            Paths.PLAN_TRAIL to """{"goal":"Ser dev backend","lessons":["a","b","c","apagada"]}""",
            Paths.PLAN_TODAY to today,
        ),
    )

    @Test
    fun `a trilha ignora aulas apagadas e a proxima e a em andamento mais recente`() {
        val fresh = Daily.trail(library())
        assertEquals(3, fresh.total)
        assertEquals("a", fresh.next?.id)
        val going = Daily.trail(library("""{"a":{"step":1,"seen":1,"done":5,"updatedAt":1},"c":{"step":1,"seen":1,"updatedAt":9},"b":{"step":1,"seen":1,"updatedAt":3}}"""))
        assertEquals(1, going.done)
        assertEquals("c", going.next?.id)
        assertEquals("Ser dev backend", library().plan.goal)
    }

    private fun ordered(course: String = "{}") = Library.from(
        mapOf(
            "aulas/dados/a.json" to lessonFile("a").replace("\"minutes\"", "\"requires\":[\"c\",\"nao-existe\"],\"minutes\""),
            "aulas/dados/b.json" to lessonFile("b").replace("\"minutes\"", "\"requires\":[\"a\"],\"minutes\""),
            "aulas/dados/c.json" to lessonFile("c"),
            "aulas/dados/d.json" to lessonFile("d"),
            Paths.META to """{"course":$course}""",
            Paths.PLAN_TRAIL to """{"stages":[{"title":"Base","lessons":["c","a"]},{"title":"Depois","lessons":["b"]}],"lessons":["c","a","b"]}""",
        ),
    )

    @Test
    fun `as aulas seguem a trilha e cada uma espera pelas que pede`() {
        val fresh = ordered()
        assertEquals(listOf("c", "a", "b", "d"), fresh.lessons.map { it.id })
        assertEquals("Etapa 2 · Depois", fresh.plan.stageOf("b"))
        assertEquals(null, fresh.plan.stageOf("d"))
        assertFalse(fresh.isWaiting(fresh.lesson("c")!!))
        assertEquals(listOf("c"), fresh.missingBefore(fresh.lesson("a")!!).map { it.id })
        // Para chegar em b: primeiro c (b pede a, que pede c).
        assertEquals("c", Daily.startFor(fresh, fresh.lesson("b")!!).id)
        assertEquals("a", Daily.nextAfter(fresh, fresh.lesson("c")!!)?.id)

        val done = ordered("""{"c":{"step":1,"seen":1,"done":5,"updatedAt":1}}""")
        assertFalse(done.isWaiting(done.lesson("a")!!))
        assertEquals("a", Daily.trail(done).next?.id)
        // Já começada, não espera mais.
        val going = ordered("""{"b":{"step":1,"seen":1,"updatedAt":1}}""")
        assertFalse(going.isWaiting(going.lesson("b")!!))
    }

    @Test
    fun `a aula do dia e a do plano enquanto nao for concluida`() {
        assertEquals("b", Daily.lessonOfDay(library())?.id)
        assertEquals("a", Daily.lessonOfDay(library("""{"b":{"step":1,"seen":1,"done":7,"updatedAt":7}}"""))?.id)
    }

    @Test
    fun `sem lote do PC as perguntas saem das aulas`() {
        val questions = Daily.questions(library())
        assertEquals(3, questions.size)
        assertEquals(1, questions.first().answer)
        assertEquals("b#1", Daily.question(library(), "b#1")?.key)
    }

    @Test
    fun `um lote curto e completado com as que o celular ja tem, sem repetir`() {
        val today = """{"date":"2026-12-09","questions":[{"key":"b#1","lessonId":"b","q":"b?","options":["a","b"],"answer":0}]}"""
        val day = java.time.LocalDate.of(2026, 12, 9)
        val questions = Daily.questions(library(today = today), day)
        assertEquals("b#1", questions.first().key)
        assertEquals(setOf("a#1", "b#1", "c#1"), questions.map { it.key }.toSet())
        assertEquals(3, questions.size)
        // A começada vem antes das outras, e a tela mostra só quantas você pediu.
        val started = library("""{"c":{"step":1,"seen":1,"updatedAt":1}}""", today)
        assertEquals(listOf("b#1", "c#1"), Daily.questionsToday(started, 2, day).map { it.key })
    }

    @Test
    fun `perguntas por dia de 1 em 1 ate 10 e depois de 5 em 5`() {
        assertEquals(10, Reminders.stepQuestions(9, true))
        assertEquals(15, Reminders.stepQuestions(10, true))
        assertEquals(30, Reminders.stepQuestions(30, true))
        assertEquals(10, Reminders.stepQuestions(15, false))
        assertEquals(9, Reminders.stepQuestions(10, false))
        assertEquals(0, Reminders.stepQuestions(0, false))
    }

    @Test
    fun `respostas somam e guardam a ultima`() {
        var file = Daily.recordAnswer(null, "a#1", false, 10)
        file = Daily.recordAnswer(file, "a#1", true, 20)
        val entry = file.obj("answers")!!.obj("a#1")!!
        assertEquals(1L, entry.long("right"))
        assertEquals(1L, entry.long("wrong"))
        assertEquals(20L, entry.long("last"))
        assertTrue(entry.bool("lastRight"))
    }

    private val scenarios = """{"questions":[
        {"id":"x","topic":"Fan-out","lessonId":"a","q":"x?","options":["1","2"],"answer":0,"why":"p"},
        {"id":"sem-aula","lessonId":"nao","q":"y?","options":["1","2"],"answer":0},
        {"id":"resposta-fora","lessonId":"a","q":"z?","options":["1","2"],"answer":5}
    ]}"""

    private fun withAnswers(mine: String, desktop: String = "{}") = Library.from(
        mapOf(
            "aulas/dados/a.json" to lessonFile("a"),
            Paths.PLAN_SCENARIOS to scenarios,
            Paths.PLAN_ANSWERS to mine,
            Paths.PLAN_ANSWERS_DESKTOP to desktop,
        ),
    )

    @Test
    fun `cenarios de arquitetura validos, achados pela chave`() {
        val library = withAnswers("{}")
        assertEquals(listOf("cenario:x"), Daily.scenarios(library).map { it.key })
        assertEquals("Fan-out", Daily.question(library, "cenario:x")?.topic)
        assertTrue(Paths.isMirrored(Paths.PLAN_SCENARIOS))
    }

    @Test
    fun `o historico guarda cada tentativa e junta as antigas e as do PC`() {
        val question = Daily.question(withAnswers("{}"), "cenario:x")!!
        // a#1: respondida antes de existir o histórico.
        var file: kotlinx.serialization.json.JsonObject = Daily.recordAnswer(null, "a#1", true, 5)
        file = Daily.recordAttempt(file, question, 1, 10)
        file = Daily.recordAttempt(file, question, 0, 20)
        val desktop = """{"answers":{"a#1":{"right":0,"wrong":1,"last":30,"lastRight":false}}}"""
        val history = Daily.history(withAnswers(StableJson.write(file), desktop))
        assertEquals(listOf(30L, 20L, 10L, 5L), history.map { it.at })
        assertEquals(listOf(true, false, false, false), history.map { it.fromDesktop })
        assertEquals("2" to "1", history[2].chosen to history[2].correct)
        assertFalse(history[2].right)
        assertEquals("a?", history[3].q)
        val long = (0 until 305).fold(file) { acc, i -> Daily.recordAttempt(acc, question, 0, 100L + i) }
        assertEquals(Daily.MAX_HISTORY, long.objects("history").size)
    }

    @Test
    fun `a nota fica guardada, vale a ultima e responder de novo nao a apaga`() {
        val question = Daily.question(withAnswers("{}"), "cenario:x")!!
        var file = Daily.recordAttempt(null, question, 0, 10)
        file = Daily.rate(file, "cenario:x", 1, 11)
        file = Daily.rate(file, "cenario:x", 3, 12)
        file = Daily.recordAttempt(file, question, 1, 20)
        val library = withAnswers(StableJson.write(file))
        assertEquals(3, Daily.rating(library, "cenario:x"))
        assertEquals(0, Daily.rating(library, "a#1"))
        assertEquals(listOf(3, 3), Daily.history(library).map { it.rating })
    }

    @Test
    fun `a proxima pergunta pula as respondidas hoje e passa aos cenarios`() {
        assertEquals("cenario:x", Daily.nextQuestion(withAnswers("{}"), "a#1")?.key)
        assertEquals("a#1", Daily.nextQuestion(withAnswers("{}"), "cenario:x")?.key)
        val question = Daily.question(withAnswers("{}"), "cenario:x")!!
        val done = Daily.recordAttempt(null, question, 0)
        assertEquals(null, Daily.nextQuestion(withAnswers(StableJson.write(done)), "a#1"))
    }

    @Test
    fun `pular nao conta como erro, a pergunta sai da vez so hoje e continua achavel`() {
        val file = Daily.skip(Daily.recordAnswer(null, "a#1", true, 5), "cenario:x")
        val library = withAnswers(StableJson.write(file))
        assertEquals(setOf("cenario:x"), Daily.skippedToday(library))
        assertEquals(null, Daily.nextQuestion(library, "a#1"))
        assertEquals("x?", Daily.question(library, "cenario:x")?.q)
        assertEquals(listOf("a#1"), Daily.history(library).map { it.key })
        assertTrue(Daily.skippedToday(library, java.time.LocalDate.now().plusDays(1)).isEmpty())
        // Responder guarda as puladas; as velhas saem na próxima.
        val answered = Daily.recordAttempt(file, Daily.question(library, "cenario:x")!!, 0)
        assertEquals(1, answered.obj("skips")!!.size)
        val week = 8L * 24 * 60 * 60 * 1000
        assertEquals(setOf("a#1"), Daily.skip(file, "a#1", System.currentTimeMillis() + week).obj("skips")!!.keys)
    }

    @Test
    fun `conta o que foi feito em qualquer PC, com ou sem o host`() {
        assertTrue(Paths.isMirrored("plano/respostas/desktop-a1b2c3.json"))
        assertFalse(Paths.isMirrored("plano/respostas/outra/x.json"))
        val now = System.currentTimeMillis()
        val library = Library.from(
            mapOf(
                "aulas/dados/a.json" to lessonFile("a"),
                Paths.PLAN_SCENARIOS to scenarios,
                Paths.PLAN_ANSWERS_DESKTOP to """{"answers":{"a#1":{"right":0,"wrong":1,"last":30,"lastRight":false}}}""",
                "plano/respostas/desktop-a1b2c3.json" to """{"answers":{"a#1":{"right":1,"wrong":0,"last":$now,"lastRight":true}},"skips":{"cenario:x":$now}}""",
            ),
        )
        assertEquals(mapOf("a#1" to true), Daily.answeredToday(library))
        assertEquals(setOf("cenario:x"), Daily.skippedToday(library))
        assertEquals(listOf(now, 30L), Daily.history(library).map { it.at })
    }

    @Test
    fun `o exemplo em codigo vem do banco mesmo quando o lote do dia nao o traz`() {
        val library = Library.from(
            mapOf(
                "aulas/dados/a.json" to lessonFile("a"),
                Paths.PLAN_SCENARIOS to """{"questions":[{"id":"x","lessonId":"a","q":"x?","options":["1","2"],"answer":0,"code":"UPDATE","fix":"INSERT"}]}""",
                Paths.PLAN_TODAY to """{"date":"2026-12-09","questions":[{"key":"cenario:x","lessonId":"a","q":"x?","options":["1","2"],"answer":0}]}""",
            ),
        )
        val question = Daily.question(library, "cenario:x")!!
        assertEquals("UPDATE" to "INSERT", question.code to question.fix)
        assertEquals("", Daily.question(library, "a#1")!!.code)
    }

    @Test
    fun `horarios iguais aos do computador`() {
        val config = Reminders(lesson = true, lessonHour = 8, questions = 3, startHour = 9, endHour = 21)
        assertEquals(listOf(11 * 60, 15 * 60, 19 * 60), config.slots())
        val at = { h: Int -> LocalDateTime.of(2026, 12, 9, h, 0) }
        assertFalse(dueReminders(config, null, at(7)).first)
        assertTrue(dueReminders(config, null, at(8)).first)
        assertEquals(0, dueReminders(config, ReminderState("2026-12-09", true, 0), at(18)).second)
        assertEquals(-1, dueReminders(config, ReminderState("2026-12-09", true, 3), at(18)).second)
        assertEquals(0, dueReminders(config, ReminderState("2026-12-08", true, 3), at(12)).second)
    }

    @Test
    fun `o celular guarda as proprias respostas na mesclagem`() {
        val mine = """{"answers":{"a#1":{"right":1}}}"""
        assertEquals(mine.let { StableJson.write(StableJson.parseObject(it)!!) }, Merge.file(Paths.PLAN_ANSWERS, mine, """{"answers":{}}"""))
        assertTrue(Paths.isMirrored(Paths.PLAN_TODAY))
    }

    @Test
    fun `a dificuldade vem da pergunta ou do nivel da aula e o ranking vai da facil para a dificil`() {
        val library = Library.from(
            mapOf(
                "aulas/dados/a.json" to lessonFile("a").replace("\"minutes\"", "\"level\":\"avancado\",\"minutes\""),
                Paths.PLAN_SCENARIOS to """{"questions":[
                  {"id":"x","lessonId":"a","q":"x?","options":["1","2"],"answer":0,"difficulty":5},
                  {"id":"y","lessonId":"a","q":"y?","options":["1","2"],"answer":0,"difficulty":1},
                  {"id":"z","lessonId":"a","q":"z?","options":["1","2"],"answer":0,"difficulty":9}]}""",
            ),
        )
        val scenarios = Daily.scenarios(library)
        assertEquals(listOf(5, 1, 4), scenarios.map { it.difficulty })
        assertEquals(4, Daily.question(library, "a#1")?.difficulty)
        assertEquals(listOf("y?", "z?", "x?"), Daily.ranked(scenarios).map { it.q })
        assertEquals(listOf("x?", "z?", "y?"), Daily.ranked(scenarios, hardFirst = true).map { it.q })
        assertEquals(listOf("y?"), Daily.ranked(scenarios, level = 1).map { it.q })
    }

    @Test
    fun `quem erra le o porque daquela opcao antes da explicacao`() {
        val question = Question("a#0", "a", "A", 0, "?", listOf("x", "y", "z"), 1, "porque", wrong = listOf("não x", "", "não z"))
        assertEquals("não x\n\nporque", question.whyOf(0))
        assertEquals("porque", question.whyOf(1))
        assertEquals("porque", question.copy(wrong = emptyList()).whyOf(2))
    }
}
