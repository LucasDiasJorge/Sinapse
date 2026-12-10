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
}
