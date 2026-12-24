package com.lucasjorge.sinapse.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Os mesmos casos de test/labels.test.js: o PC e o celular põem os rótulos no mesmo lugar. */
class LabelPlacerTest {
    private val left = Area(0f, 73f, 100f, 54f)
    private val right = Area(140f, 73f, 100f, 54f)
    private val across = sampleLink(Pt(105f, 100f), null, Pt(135f, 100f))

    @Test
    fun `rotulo que cabe entre os nos fica no meio, logo acima da seta`() {
        val r = placeLabels(listOf(Tag(20f, 12f, across)), listOf(left, right)).single()
        assertEquals(110f, r.x, 0.01f)
        assertEquals(85f, r.y, 0.01f)
    }

    @Test
    fun `rotulo mais largo que a seta sobe ate nao cobrir nenhuma caixa`() {
        val r = placeLabels(listOf(Tag(90f, 12f, across)), listOf(left, right)).single()
        assertEquals(0f, r.common(left) + r.common(right), 0f)
        assertTrue(r.bottom <= 73f && r.y > 40f)
    }

    @Test
    fun `dois rotulos na mesma altura nao se cobrem, e o de uma seta em pe vai ao lado dela`() {
        val (a, b) = placeLabels(listOf(Tag(80f, 12f, sampleLink(Pt(0f, 50f), null, Pt(100f, 50f))), Tag(80f, 12f, sampleLink(Pt(20f, 52f), null, Pt(120f, 52f)))))
        assertEquals(0f, a.common(b), 0f)
        val c = placeLabels(listOf(Tag(40f, 12f, sampleLink(Pt(50f, 0f), null, Pt(50f, 100f))))).single()
        assertTrue(c.x > 50f || c.right < 50f)
    }

    @Test
    fun `end fica perto da ponta sem sair do desenho`() {
        val r = placeLabels(listOf(Tag(60f, 12f, sampleLink(Pt(0f, 50f), null, Pt(300f, 50f)), end = "end")), view = Area(0f, 0f, 300f, 100f)).single()
        assertTrue(r.x > 200f && r.right <= 300f)
    }

    @Test
    fun `a curva vira pontos igualmente espacados`() {
        val points = samplePath(listOf(Pt(0f, 0f), Pt(10f, 0f), Pt(10f, 30f)), 4)
        assertEquals(listOf(0 to 0, 10 to 0, 10 to 10, 10 to 20, 10 to 30), points.map { Math.round(it.x) to Math.round(it.y) })
    }
}
