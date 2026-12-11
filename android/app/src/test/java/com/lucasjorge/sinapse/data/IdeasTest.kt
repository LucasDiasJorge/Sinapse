package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Os mesmos casos do test/ideas.test.js: as duas cópias precisam escolher a mesma ideia. */
class IdeasTest {
    private fun parse(text: String) = Json.parseToJsonElement(text) as JsonObject
    private val lesson = Lesson(
        parse(
            """{"id":"aula","title":"Aula","projects":[
            {"title":"Cache que se explica","what":"Uma API com cache.","steps":["Meça sem cache","Guarde no Redis"],"done":"A segunda chamada leva menos de 5 ms.","hours":4,"base":"Rustdis","terms":["cache","TTL"]},
            {"title":"Fila que não perde","what":"Um worker que cai e volta.","steps":["Publique","Confirme"],"done":"Nenhuma tarefa some.","hours":12,"terms":["fila","confirmação"]},
            {"title":"","what":"sem título"},null]}""",
        ),
        "aulas/x/aula.json",
    )

    private fun pick(key: String, q: String, options: List<String> = listOf("a", "b"), topic: String = "") =
        Ideas.forQuestion(lesson, Question(key, "aula", "Aula", 0, q, options, 0, "", topic))?.title

    @Test
    fun `a pergunta mostra a ideia que combina com o texto dela, e no empate sempre a mesma`() {
        val cache = "Cache que se explica"
        val queue = "Fila que não perde"
        assertEquals(cache, pick("k", "Quando a chave do CACHE vence?"))
        assertEquals(queue, pick("k", "O que fazer?", listOf("Esperar a confirmacao", "Nada")))
        assertEquals(queue, pick("k", "E agora?", topic = "Filas"))
        assertEquals(listOf(queue, cache, queue, cache), listOf("aula#1", "aula#2", "cenario:x", "cenario:y").map { pick(it, "Nada a ver") })
        assertEquals(null, Ideas.forQuestion(Lesson(parse("""{"id":"x"}"""), ""), Question("k", "x", "", 0, "cache", listOf("a", "b"), 0, "")))
    }

    @Test
    fun `o termo casa no comeco da palavra, e os de ate 3 letras so com a palavra inteira`() {
        assertTrue(Ideas.hasTerm("as filas crescem", "fila"))
        assertFalse(Ideas.hasTerm("desfilar", "fila"))
        assertTrue(Ideas.hasTerm("um programa em c.", "c"))
        assertFalse(Ideas.hasTerm("cache", "c"))
        assertFalse(Ideas.hasTerm("qualquer", ""))
    }

    @Test
    fun `a ideia vira projeto, e os passos viram tarefas do projeto que ela continua, sem repetir`() {
        val idea = Ideas.of(lesson).first()
        assertEquals(listOf("uma tarde", "uma semana ou mais"), Ideas.of(lesson).map { it.time })
        val project = Project(Ideas.project(idea, lesson, "itm1"))
        assertEquals(listOf("Cache que se explica", "idea"), listOf(project.name, project.status))
        assertEquals(listOf("itm1"), project.itemIds)
        assertEquals(idea.steps, project.tasks.map { it.text })
        val mine = Project(parse("""{"id":"p1","name":"rustdis","tasks":[{"id":"t","text":"Meça sem cache (ideia “Cache que se explica”)","done":true}]}"""))
        assertEquals("p1", Ideas.base(idea, listOf(mine))?.id)
        assertEquals(null, Ideas.saved(idea, listOf(mine)))
        assertEquals(project.id, Ideas.saved(idea, listOf(mine, project))?.id)
        assertEquals(listOf("Guarde no Redis (ideia “Cache que se explica”)"), Ideas.newTasks(idea, mine))
    }
}
