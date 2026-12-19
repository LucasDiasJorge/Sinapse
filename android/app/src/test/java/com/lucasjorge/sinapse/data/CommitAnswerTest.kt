package com.lucasjorge.sinapse.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime

/** As mesmas frases do commitAnswer do PC (extension/lib/contributions.js). */
class CommitAnswerTest {
    private fun run(start: String, end: String): Map<String, Int> =
        generateSequence(LocalDate.parse(start)) { it.plusDays(1) }.takeWhile { it <= LocalDate.parse(end) }.associate { it.toString() to 2 }

    private val evening = LocalDateTime.parse("2026-12-19T21:30:00")

    @Test
    fun `com commit hoje diz quantos e a sequencia`() {
        val reply = CommitAnswer.of(run("2023-03-27", "2026-12-18") + ("2026-12-19" to 3), evening)
        assertTrue(reply.done)
        assertEquals(1364, reply.streak)
        assertEquals("Sim! Hoje você já tem 3 contribuições. Sequência de 1.364 dias.", reply.speech)
        assertEquals("Hoje: 3 contribuições. Sequência de 1.364 dias. Faltam 36 dias para 1.400 dias.", reply.message)
    }

    @Test
    fun `sem commit hoje avisa quanto falta para a meia-noite`() {
        val reply = CommitAnswer.of(run("2026-12-10", "2026-12-18"), evening)
        assertFalse(reply.done)
        assertEquals("Ainda não. Nenhuma contribuição hoje. A sequência de 9 dias termina à meia-noite: faltam 2 horas e 30 minutos.", reply.speech)
        assertEquals("Ainda não. Nenhuma contribuição hoje.", CommitAnswer.of(emptyMap(), evening).speech)
        assertEquals("40 minutos", CommitAnswer.untilMidnight(LocalDateTime.parse("2026-12-19T23:20:00")))
        assertEquals("1 hora", CommitAnswer.untilMidnight(LocalDateTime.parse("2026-12-19T23:00:00")))
        assertEquals(100 to 1, CommitAnswer.nextMilestone(99))
    }

    @Test
    fun `entende os jeitos de perguntar`() {
        for (heard in listOf("já commitei hoje?", "Jorge, fiz commit hoje", "já comitei hoje", "comitê hoje", "como está minha sequência", "tem contribuição hoje?")) {
            assertTrue(heard, CommitAnswer.asksCommit(heard))
        }
        // O que o reconhecimento de voz escreve no lugar de "commitei".
        for (heard in listOf("já comentei hoje?", "ja comentei hoje", "já cometi hoje", "Jorge, já comitê hoje?", "hoje eu já comentei?", "já comitou hoje")) {
            assertTrue(heard, CommitAnswer.asksCommit(heard))
        }
        assertFalse(CommitAnswer.asksCommit("qual é a aula de hoje"))
        assertFalse(CommitAnswer.asksCommit("como está o tempo"))
        assertFalse(CommitAnswer.asksCommit("comentei no vídeo")) // sem "hoje" nem "já": não é a pergunta
        assertFalse(CommitAnswer.asksCommit("o que eu comi hoje"))
        assertFalse(CommitAnswer.asksCommit("já comprei o pão hoje"))
        assertFalse(CommitAnswer.asksCommit("já comecei hoje"))
    }
}
