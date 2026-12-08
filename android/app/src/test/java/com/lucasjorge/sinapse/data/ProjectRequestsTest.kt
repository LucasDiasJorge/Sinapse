package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ProjectRequestsTest {
    private fun obj(text: String) = StableJson.parse(text) as JsonObject

    @Test
    fun `pedidos ao PC juntam pelo toque mais recente de cada tipo`() {
        val phone = obj("""{"id":"p","updatedAt":300,"requests":{"claude":{"at":100,"from":"android","state":"pending","message":"","doneAt":0}}}""")
        val pc = obj("""{"id":"p","updatedAt":200,"requests":{"claude":{"at":100,"from":"android","state":"done","message":"nota 80","doneAt":250},"pull":{"at":50,"from":"desktop","state":"done","message":"ok","doneAt":60}}}""")
        val merged = Project(Merge.projects(phone, pc))
        assertEquals("done", merged.requests["claude"]!!.state)
        assertEquals("nota 80", merged.requests["claude"]!!.message)
        assertEquals(60L, merged.requests["pull"]!!.doneAt)

        // Um pedido novo, depois do resultado antigo, vence.
        val again = obj("""{"id":"p","updatedAt":100,"requests":{"claude":{"at":400,"from":"android","state":"pending","message":"","doneAt":0}}}""")
        assertEquals("pending", Project(Merge.projects(again, pc)).requests["claude"]!!.state)
    }

    @Test
    fun `sem pedidos o campo nao aparece`() {
        val a = obj("""{"id":"p","updatedAt":2}""")
        val b = obj("""{"id":"p","updatedAt":1,"requests":{"outro":{"at":5}}}""")
        assertFalse(Merge.projects(a, b).containsKey("requests"))
        assertNull(ProjectRequests.merge(null, null))
        assertTrue(ProjectRequests.normalize(obj("""{"pull":{"at":0}}""")).isEmpty())
    }

    @Test
    fun `recomecar a aula vence o progresso antigo da outra maquina`() {
        val old = obj("""{"course":{"a":{"step":6,"seen":7,"done":0,"updatedAt":1000}}}""")
        val reset = obj("""{"course":{"a":${StableJson.write(LessonProgress.reset(2000).toJson())}}}""")
        for ((x, y) in listOf(old to reset, reset to old)) {
            val a = LessonProgress.from(Merge.meta(x, y).obj("course")!!.obj("a"))!!
            assertEquals(0, a.step)
            assertEquals(0, a.seen)
            assertEquals(2000L, a.resetAt)
        }
        // Depois de recomeçar, avançar vale e guarda a marca.
        val after = LessonProgress.advance(LessonProgress.reset(2000), 2, 8, 3000)
        assertEquals(2000L, after.resetAt)
        val later = obj("""{"course":{"a":${StableJson.write(after.toJson())}}}""")
        assertEquals(2, LessonProgress.from(Merge.meta(old, later).obj("course")!!.obj("a"))!!.step)
    }

    @Test
    fun `projeto para estudar tem achados em quatro temas`() {
        val findings = """[{"text":"nenhum teste automatizado","dim":"tests"},{"text":"erro engolido no catch","dim":"errors"},{"text":"complexidade alta","dim":"complexity"},{"text":"codigo repetido","dim":"duplication"}]"""
        assertTrue(Practice.isStudyProject(Project(obj("""{"id":"p","repo":{"analysis":{"version":1,"findings":$findings}}}"""))))
        val three = """[{"text":"erro engolido no catch","dim":"errors"},{"text":"complexidade alta","dim":"complexity"},{"text":"codigo repetido","dim":"duplication"}]"""
        assertFalse(Practice.isStudyProject(Project(obj("""{"id":"p","repo":{"analysis":{"findings":$three}}}"""))))
    }

    @Test
    fun `o texto da revisao sai sem o bloco json da nota`() {
        val text = "```json\n{\"nota\": 80, \"resumo\": \"x\"}\n```\n\n## Visão geral\nBom."
        val review = Review(obj("""{"provider":"claude-code","text":${kotlinx.serialization.json.JsonPrimitive(text)}}"""))
        assertEquals("## Visão geral\nBom.", review.markdown)
        assertEquals("Claude Code", review.reviewer)
    }
}
