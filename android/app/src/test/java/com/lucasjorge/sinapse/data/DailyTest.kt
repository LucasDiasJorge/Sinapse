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
