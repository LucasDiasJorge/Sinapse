package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Test

/** Os mesmos casos do test/practice.test.js: a cópia em Kotlin precisa dar o mesmo resultado. */
class PracticeTest {
    private fun finding(text: String, dim: String = "design", severity: String = "media") = Finding(severity, text, "", "", 0, dim)
    private fun obj(vararg pairs: Pair<String, Any>) = JsonObject(pairs.associate { (k, v) -> k to toJson(v) })
    private fun toJson(v: Any): kotlinx.serialization.json.JsonElement = when (v) {
        is String -> json(v)
        is Int -> json(v)
        is List<*> -> JsonArray(v.map { toJson(it!!) })
        is JsonObject -> v
        else -> error("tipo")
    }

    @Test
    fun `cada achado cai num tema pelo texto ou pela dimensao`() {
        assertEquals("testes", Practice.themeOf(finding("Nenhum teste encontrado", "tests")))
        assertEquals("segredos", Practice.themeOf(finding("Senha ou chave no arquivo de configuração em application.properties:5", "security")))
        assertEquals("erros", Practice.themeOf(finding("9 capturas genéricas (Exception) em User.cs", "errors")))
        assertEquals("sql", Practice.themeOf(finding("SQL montado com template string em task.js", "security")))
        assertEquals("funcoes", Practice.themeOf(finding("Função publicRoute com 303 linhas", "functions")))
        assertEquals("duplicacao", Practice.themeOf(finding("Trecho de 24 linhas repetido em ItemModel.cs", "duplication")))
        assertEquals("legibilidade", Practice.themeOf(finding("Algo novo e estranho", "readability")))
        assertEquals(null, Practice.themeOf(finding("Algo novo e estranho", "outra")))
    }

    @Test
    fun `um tema puxa estudos e aulas, estudo com aula sai`() {
        val items = listOf(
            Item(obj("id" to "a", "title" to "Testes automatizados", "subcategories" to listOf("Testes"), "status" to "todo")),
            Item(obj("id" to "c", "title" to "TDD na prática", "subcategories" to listOf<String>(), "status" to "discarded")),
            Item(obj("id" to "d", "title" to "Complexidade ciclomática", "subcategories" to listOf("Clean Code"), "status" to "doing")),
        )
        val lessons = listOf(Lesson(obj("id" to "l1", "title" to "Complexidade ciclomática: quantos testes", "topic" to "Clean Code", "summary" to "", "source" to obj("itemId" to "d")), "aulas/x/l1.json"))
        val library = Library(items = items, lessons = lessons)
        assertEquals(listOf("a", "l1"), Practice.studiesFor("testes", library).map { it.itemId ?: it.lessonId })
        assertEquals(listOf("l1"), Practice.studiesFor("complexidade", library).map { it.itemId ?: it.lessonId })
    }

    @Test
    fun `as licoes saem do resumo e a aula sugere o projeto ligado primeiro`() {
        val lesson = Lesson(
            obj(
                "id" to "l", "title" to "Tratamento de erros e resiliência", "topic" to "Resiliência", "summary" to "",
                "source" to obj("itemId" to "itm1"),
                "steps" to listOf(obj("chapter" to "recap", "body" to listOf("<ul class=\"takeaways\"><li>Nunca engula o <b>erro</b></li><li>Retry &amp; backoff</li></ul>"))),
            ),
            "aulas/x/l.json",
        )
        assertEquals(listOf("Nunca engula o erro", "Retry & backoff"), Practice.takeaways(lesson))
        val withFinding = Project(obj("id" to "p1", "name" to "Com achado", "status" to "active", "itemIds" to listOf<String>(), "repo" to obj("analysis" to obj("version" to ANALYSIS_VERSION.toInt(), "findings" to listOf(obj("text" to "Erro engolido em a.js", "dim" to "errors", "severity" to "media"))))))
        val linked = Project(obj("id" to "p2", "name" to "Ligado", "status" to "idea", "itemIds" to listOf("itm1")))
        val done = Project(obj("id" to "p4", "name" to "Concluído", "status" to "done", "itemIds" to listOf("itm1")))
        assertEquals(listOf("p2", "p1"), Practice.projectsFor(lesson, listOf(withFinding, linked, done)).map { it.project.id })
    }
}
