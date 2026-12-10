package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.JsonObject
import java.time.LocalDate

/** A sequência de dias seguidos com commit. today: o de hoje já entrou. */
data class Streak(val current: Int, val start: LocalDate?, val today: Boolean, val longest: Int) {
    /** A próxima marca redonda (de 100 em 100). */
    val milestone get() = maxOf(100, current / 100 * 100 + 100)
}

/**
 * As sequências do quadro do PC (streaks em extension/lib/contributions.js: mudou lá, mude aqui). A atual continua viva
 * enquanto o dia de hoje ainda não tem contribuição: ela conta até ontem, como no perfil do GitHub.
 */
object Streaks {
    /** days: { "AAAA-MM-DD": contribuições }. null: nada lido ainda. */
    fun of(days: Map<String, Int>, today: LocalDate = LocalDate.now()): Streak? {
        if (days.isEmpty()) return null
        val active = days.filterValues { it > 0 }.keys
            .mapNotNull { runCatching { LocalDate.parse(it) }.getOrNull() }
            .filter { it <= today }
            .sorted()
        var longest = 0
        var run = 0
        var previous: LocalDate? = null
        for (date in active) {
            run = if (previous?.plusDays(1) == date) run + 1 else 1
            previous = date
            longest = maxOf(longest, run)
        }
        val set = active.toHashSet()
        val end = if (today in set) today else today.minusDays(1)
        if (end !in set) return Streak(0, null, false, longest)
        var start = end
        while (start.minusDays(1) in set) start = start.minusDays(1)
        val length = (end.toEpochDay() - start.toEpochDay()).toInt() + 1
        return Streak(length, start, today in set, longest)
    }

    /** O que o celular leu do GitHub mais o que os PCs enviaram: em cada dia, a maior contagem. */
    fun merge(local: Map<String, Int>, files: Collection<JsonObject>): Map<String, Int> {
        val out = HashMap(local)
        for (map in files.mapNotNull { it.obj("contributions") }) {
            for (date in map.keys) out[date] = maxOf(out[date] ?: 0, map.long(date).toInt())
        }
        return out
    }
}
