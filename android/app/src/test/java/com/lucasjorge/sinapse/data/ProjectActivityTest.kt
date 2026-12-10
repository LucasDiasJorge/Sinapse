package com.lucasjorge.sinapse.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Os mesmos casos do test/project-activity.test.js. */
class ProjectActivityTest {
    private val day = 86_400_000L
    private val now = System.currentTimeMillis()

    private fun library(phone: String? = null, pc: String? = null, other: String? = null, pushed: Map<String, Long> = emptyMap()) = Library.from(
        listOfNotNull(
            "library/projects/p.json" to """{"id":"p","name":"App","repo":{"fullName":"Dono/App","analysis":{"stats":{"lastCommitAt":20}}}}""",
            phone?.let { Paths.PROJECTS_PHONE to it },
            pc?.let { "plano/projetos/desktop.json" to it },
            other?.let { "plano/projetos/desktop-a1b2c3.json" to it },
        ).toMap(),
        pushed,
    )

    @Test
    fun `o commit e o mais recente entre a analise, o celular e os PCs`() {
        assertEquals(20L, library().projects.single().lastCommitAt)
        assertEquals(50L, library(pushed = mapOf("dono/app" to 50L)).projects.single().lastCommitAt)
        assertEquals(70L, library(pc = """{"pushed":{"dono/app":70}}""", pushed = mapOf("Dono/App" to 50L)).projects.single().lastCommitAt)
        assertEquals(20L, library(pushed = mapOf("dono/app" to 5L)).projects.single().lastCommitAt)
    }

    @Test
    fun `o pedido espera o PC, o resultado aparece e um pedido velho nao conta`() {
        assertNull(library().pull)
        val asked = StableJson.write(ProjectActivity.request(now))
        assertTrue(library(phone = asked).pull!!.waiting)
        val old = """{"pull":{"at":${now - day},"doneAt":${now - day},"state":"done","message":"velho"}}"""
        assertTrue(library(phone = asked, pc = old).pull!!.waiting)
        val done = """{"pull":{"at":$now,"doneAt":${now + 5},"state":"done","message":"Em dia: 2","warnings":["x: Falha"]}}"""
        val status = library(phone = asked, pc = old, other = done).pull!!
        assertFalse(status.waiting || status.failed)
        assertEquals("Em dia: 2" to listOf("x: Falha"), status.message to status.warnings)
        assertNull(library(phone = StableJson.write(ProjectActivity.request(now - 4 * day))).pull)
    }

    @Test
    fun `o celular traz os arquivos dos PCs e so escreve no dele`() {
        assertTrue(Paths.isMirrored("plano/projetos/desktop.json"))
        assertFalse(Paths.isMirrored("plano/projetos/x/y.json"))
        val mine = StableJson.write(ProjectActivity.request(2))
        assertEquals(mine, Merge.file(Paths.PROJECTS_PHONE, mine, StableJson.write(ProjectActivity.request(1))))
    }
}
