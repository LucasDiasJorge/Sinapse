package com.lucasjorge.sinapse.data

/** Um pedaço do texto da aula: prosa em HTML, um bloco de código ou uma tabela. */
sealed interface LessonBlock {
    data class Prose(val html: String) : LessonBlock
    data class Code(val text: String) : LessonBlock
    /** As células guardam o HTML curto delas (<b>, <code>). */
    data class Table(val rows: List<List<String>>, val header: Boolean) : LessonBlock
}

/** Separa o HTML das aulas em prosa, código e tabela: os dois últimos têm desenho próprio na tela. */
object LessonText {
    private val BLOCK = Regex("(?s)<pre[^>]*>(.*?)</pre>|<table[^>]*>(.*?)</table>")
    private val ROW = Regex("(?s)<tr[^>]*>(.*?)</tr>")
    private val CELL = Regex("(?s)<(t[hd])[^>]*>(.*?)</\\1>")
    private val OL = Regex("(?s)<ol[^>]*>.*?</ol>")
    private val LI = Regex("<li[^>]*>\\s*")
    const val NUMBER = '\u2063'
    private val TAG = Regex("<[^>]+>")
    private val CONTAINERS = listOf("ul", "ol", "li", "p", "blockquote")

    fun blocks(html: String): List<LessonBlock> {
        val out = mutableListOf<LessonBlock>()
        var from = 0
        for (match in BLOCK.findAll(html)) {
            prose(html.substring(from, match.range.first))?.let(out::add)
            val table = match.groups[2]
            if (table == null) out += LessonBlock.Code(plain(match.groupValues[1]).trim('\n').trimEnd())
            else table(table.value)?.let(out::add)
            from = match.range.last + 1
        }
        prose(html.substring(from))?.let(out::add)
        // Um bloco no meio de uma lista partiria as marcas dela: aí o texto fica inteiro.
        return if (out.all { it !is LessonBlock.Prose || balanced(it.html) }) out else listOf(LessonBlock.Prose(html))
    }

    /**
     * A largura de cada coluna, como o navegador faz: se cabe, folga para todas; se não, encolhe até a palavra mais
     * comprida; se nem assim cabe, colunas de leitura confortável (a tabela rola para o lado).
     */
    fun columnWidths(min: List<Float>, max: List<Float>, available: Float): List<Float> {
        val sumMin = min.sum()
        val sumMax = max.sum()
        return when {
            sumMax <= 0f -> max
            sumMax <= available -> max.map { it * available / sumMax }
            sumMin <= available -> min.zip(max) { a, b -> a + (b - a) * (available - sumMin) / (sumMax - sumMin) }
            else -> min.zip(max) { a, b -> minOf(b, maxOf(a, available * 0.42f)) }
        }
    }

    /** O Html do Android mostra <ol> sem os números: eles entram no texto, com uma marca que HtmlText tira. */
    fun numbered(html: String): String = OL.replace(html) { list ->
        var at = 0
        LI.replace(list.value) { "<li>$NUMBER${++at}. " }
    }

    private fun prose(html: String) = html.trim().takeIf { it.isNotEmpty() }?.let { LessonBlock.Prose(it) }

    private fun table(html: String): LessonBlock.Table? {
        val rows = ROW.findAll(html).map { row -> CELL.findAll(row.groupValues[1]).map { it.groupValues[1] to it.groupValues[2].trim() }.toList() }.filter { it.isNotEmpty() }.toList()
        if (rows.isEmpty()) return null
        return LessonBlock.Table(rows.map { row -> row.map { it.second } }, header = rows.first().all { it.first == "th" })
    }

    private fun balanced(html: String) = CONTAINERS.all { tag -> Regex("<$tag[ >]").findAll(html).count() == Regex("</$tag>").findAll(html).count() }

    private fun plain(html: String) = html.replace(TAG, "").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&nbsp;", " ").replace("&amp;", "&")
}
