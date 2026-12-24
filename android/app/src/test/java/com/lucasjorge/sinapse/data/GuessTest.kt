package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Os mesmos casos de test/course.test.js: as duas versões precisam dar a mesma pergunta. */
class GuessTest {
    private fun lesson(json: String) = Lesson(StableJson.parse(json) as JsonObject, "aulas/x/a.json")
    private fun two(id: String) = lesson("""{"id":"$id","recall":[{"q":"${id}1","a":"x"},{"q":"${id}2","a":"x"}]}""")
    private val lessons = listOf(two("a"), lesson("""{"id":"sem"}"""), two("b"), two("c"), two("d"))
    private fun pick(id: String, vararg requires: String) =
        Library.warmUp(lesson("""{"id":"$id","requires":[${requires.joinToString { "\"$it\"" }}]}"""), lessons).map { it.q }

    @Test
    fun aquecimentoTrazUmaPerguntaDeCadaAulaPedida() {
        assertEquals(listOf("a1", "b1", "c1"), pick("b", "a", "sem", "sumiu", "b", "c", "d"))
        assertEquals(listOf("b2"), pick("a", "b"))
        assertEquals(emptyList<String>(), pick("x"))
    }

    @Test
    fun palpiteIncompletoNaoAparece() {
        fun guess(answer: Int, step: Int) = lesson("""{"id":"a","steps":[{"title":"1"},{"title":"2"}],"guess":{"q":"?","options":["x","y"],"answer":$answer,"step":$step,"why":"z"}}""").guess
        assertEquals(Guess("?", listOf("x", "y"), 1, 1, "z"), guess(1, 1))
        assertNull(guess(2, 1))
        assertNull(guess(1, 2))
        assertNull(lesson("""{"id":"a","steps":[]}""").guess)
    }
}
