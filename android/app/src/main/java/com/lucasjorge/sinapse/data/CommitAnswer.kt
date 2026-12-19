package com.lucasjorge.sinapse.data

import java.text.Normalizer
import java.text.NumberFormat
import java.time.LocalDateTime
import java.util.Locale

/** A resposta de "já commitei hoje?": o título e o texto do cartão e a frase para falar. */
data class CommitReply(val done: Boolean, val count: Int, val streak: Int, val title: String, val message: String, val speech: String)

/**
 * O comando de voz "já commitei hoje?" (commitAnswer em extension/lib/contributions.js: mudou lá, mude aqui), com as
 * mesmas frases do PC. No celular não há palavra de ativação: a tela de voz (VoiceActivity) é aberta por um toque.
 */
object CommitAnswer {
    private val pt = Locale.forLanguageTag("pt-BR")

    private fun number(n: Int) = NumberFormat.getIntegerInstance(pt).format(n)
    private fun countText(n: Int) = "${number(n)} ${if (n == 1) "contribuição" else "contribuições"}"
    private fun daysText(n: Int) = "${number(n)} ${if (n == 1) "dia" else "dias"}"

    /** A próxima marca da sequência (100, 200…) e quantos dias faltam. */
    fun nextMilestone(length: Int): Pair<Int, Int> {
        val target = maxOf(100, length / 100 * 100 + 100)
        return target to target - length
    }

    /** Quanto falta até a meia-noite, por extenso ("3 horas e 12 minutos", "40 minutos"). */
    fun untilMidnight(now: LocalDateTime): String {
        val midnight = now.toLocalDate().plusDays(1).atStartOfDay()
        val seconds = java.time.Duration.between(now, midnight).seconds
        val minutes = maxOf(1, ((seconds + 59) / 60).toInt())
        val h = minutes / 60
        val m = minutes % 60
        val hours = if (h > 0) "$h ${if (h == 1) "hora" else "horas"}" else ""
        val mins = if (m > 0) "$m ${if (m == 1) "minuto" else "minutos"}" else ""
        return listOf(hours, mins).filter { it.isNotEmpty() }.joinToString(" e ")
    }

    fun of(days: Map<String, Int>, now: LocalDateTime = LocalDateTime.now()): CommitReply {
        val today = now.toLocalDate()
        val count = days[today.toString()] ?: 0
        val streak = Streaks.of(days, today)?.current ?: 0
        if (count > 0) {
            val (target, left) = nextMilestone(streak)
            val streakLine = "Sequência de ${daysText(streak)}."
            return CommitReply(
                done = true,
                count = count,
                streak = streak,
                title = "✓ Commit de hoje feito",
                message = "Hoje: ${countText(count)}. $streakLine Faltam ${daysText(left)} para ${daysText(target)}.",
                speech = "Sim! Hoje você já tem ${countText(count)}. $streakLine",
            )
        }
        val risk = if (streak > 0) "A sequência de ${daysText(streak)} termina à meia-noite: faltam ${untilMidnight(now)}." else ""
        return CommitReply(
            done = false,
            count = 0,
            streak = streak,
            title = "✗ Ainda sem commit hoje",
            message = "Nenhuma contribuição hoje. ${if (risk.isNotEmpty()) "$risk " else ""}(O GitHub pode levar alguns minutos para contar um push.)",
            speech = "Ainda não. Nenhuma contribuição hoje.${if (risk.isNotEmpty()) " $risk" else ""}",
        )
    }

    /**
     * A fala pergunta do commit? O reconhecimento de voz em português não conhece "commitei" e escreve uma palavra
     * parecida: "comitei", "comitê", "kommit" e, muito, "comentei" ou "cometi". Valem: qualquer forma de "commit";
     * "contribuição" e "sequência"; e, numa pergunta sobre hoje ("hoje" ou "já"), uma palavra a até duas letras de
     * "comitei"/"commit" que comece como ela e tenha o "t".
     */
    fun asksCommit(heard: String): Boolean {
        val plain = Normalizer.normalize(heard.lowercase(pt), Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "")
        if (Regex("\\b(c+o+m+m*i+t|k+o+m+m*i+t|contribu|sequencia|streak)").containsMatchIn(plain)) return true
        val words = Regex("[a-z]+").findAll(plain).map { it.value }.toList()
        if ("hoje" !in words && "ja" !in words) return false
        // Começa como "commit" e tem o "t" dele: "comprei" e "comecei" também ficam a duas letras de "comitei".
        return words.any { word -> word.length >= 5 && word.take(3) in STARTS && 't' in word && TARGETS.any { distance(word, it) <= 2 } }
    }

    private val TARGETS = listOf("comitei", "commitei", "comitou", "commit", "comitar")
    private val STARTS = setOf("com", "kom", "cum")

    /** Quantas letras trocar, pôr ou tirar para ir de a até b (Levenshtein). */
    fun distance(a: String, b: String): Int {
        var previous = IntArray(b.length + 1) { it }
        for (i in a.indices) {
            val row = IntArray(b.length + 1)
            row[0] = i + 1
            for (j in b.indices) row[j + 1] = minOf(row[j] + 1, previous[j + 1] + 1, previous[j] + if (a[i] == b[j]) 0 else 1)
            previous = row
        }
        return previous[b.length]
    }
}
