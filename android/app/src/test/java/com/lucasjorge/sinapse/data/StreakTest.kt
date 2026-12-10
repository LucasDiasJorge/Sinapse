package com.lucasjorge.sinapse.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDate

/** Os mesmos casos das sequências em test/contributions.test.js. */
class StreakTest {
    private fun run(start: String, end: String): Map<String, Int> =
        generateSequence(LocalDate.parse(start)) { it.plusDays(1) }.takeWhile { it <= LocalDate.parse(end) }.associate { it.toString() to 2 }

    private val today = LocalDate.parse("2026-11-27")

    @Test
    fun `a atual continua viva sem o commit de hoje, e a maior fica quando ela zera`() {
        val days = run("2023-02-25", "2026-11-26") + ("2026-11-27" to 0) + run("2022-01-01", "2022-01-10")
        assertEquals(Streak(1371, LocalDate.parse("2023-02-25"), false, 1371), Streaks.of(days, today))
        assertEquals(Streak(1372, LocalDate.parse("2023-02-25"), true, 1372), Streaks.of(days + ("2026-11-27" to 3), today))
        assertEquals(Streak(0, null, false, 1370), Streaks.of(days + ("2026-11-26" to 0), today))
        // Dias futuros (o calendário vai até 31/12) não contam.
        assertEquals(8, Streaks.of(run("2026-11-20", "2026-12-31"), today)!!.longest)
        assertNull(Streaks.of(emptyMap(), today))
        assertEquals(1400, Streak(1371, null, true, 0).milestone)
        assertEquals(100, Streak(0, null, false, 0).milestone)
    }

    @Test
    fun `junta o que o celular leu com o que os PCs enviaram, valendo a maior contagem do dia`() {
        val library = Library.from(
            mapOf("plano/projetos/desktop.json" to """{"contributions":{"2026-11-26":5,"2026-11-27":1}}"""),
            contributions = mapOf("2026-11-25" to 1, "2026-11-26" to 2),
        )
        assertEquals(mapOf("2026-11-25" to 1, "2026-11-26" to 5, "2026-11-27" to 1), library.contributions)
        assertEquals(3, Streaks.of(library.contributions, today)!!.current)
    }
}
