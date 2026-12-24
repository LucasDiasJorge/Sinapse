package com.lucasjorge.sinapse.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LessonTextTest {
    @Test
    fun separaProsaCodigoETabela() {
        val blocks = LessonText.blocks("Antes <b>disso</b>.<pre><code>if (a &lt; b &amp;&amp; c)\n    x();\n</code></pre>Depois.<table class='compare'><tr><th>A</th><th>B</th></tr><tr><td>1</td><td><b>2</b></td></tr></table>")
        assertEquals(
            listOf(
                LessonBlock.Prose("Antes <b>disso</b>."),
                LessonBlock.Code("if (a < b && c)\n    x();"),
                LessonBlock.Prose("Depois."),
                LessonBlock.Table(listOf(listOf("A", "B"), listOf("1", "<b>2</b>")), header = true),
            ),
            blocks,
        )
    }

    @Test
    fun codigoDentroDeListaNaoParteALista() {
        val html = "<ul><li>Um<pre><code>x</code></pre></li><li>Dois</li></ul>"
        assertEquals(listOf(LessonBlock.Prose(html)), LessonText.blocks(html))
    }

    @Test
    fun textoComumFicaInteiro() = assertEquals(listOf(LessonBlock.Prose("Só <code>texto</code>.")), LessonText.blocks("Só <code>texto</code>."))

    @Test
    fun colunasOcupamAFolgaEncolhemOuRolam() {
        assertEquals(listOf(100f, 200f), LessonText.columnWidths(listOf(20f, 40f), listOf(50f, 100f), 300f))
        val tight = LessonText.columnWidths(listOf(50f, 50f), listOf(100f, 300f), 300f)
        assertEquals(300f, tight.sum(), 0.01f)
        assertTrue(tight[0] >= 50f && tight[1] > tight[0])
        val wide = LessonText.columnWidths(listOf(200f, 120f), listOf(400f, 150f), 300f)
        assertEquals(200f, wide[0], 0.01f)
        assertEquals(126f, wide[1], 0.01f)
    }

    @Test
    fun `a lista numerada leva o numero no texto e a de marcadores fica igual`() {
        val n = LessonText.NUMBER
        assertEquals("<ol><li>${n}1. um</li><li>${n}2. dois</li></ol>", LessonText.numbered("<ol><li>um</li><li> dois</li></ol>"))
        assertEquals("<ul><li>a</li></ul><ol><li>${n}1. b</li></ol><ol><li>${n}1. c</li></ol>", LessonText.numbered("<ul><li>a</li></ul><ol><li>b</li></ol><ol><li>c</li></ol>"))
    }
}
