package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class SyncFormatTest {
    /** O repositório de dados: SINAPSE_DADOS ou o sinapse-dados ao lado do repositório da Sinapse (app → android → sinapse). */
    private val dataDir = System.getenv("SINAPSE_DADOS")?.let(::File) ?: File("../../../sinapse-dados")

    @Test
    fun `regrava os arquivos reais da biblioteca sem mudar um byte`() {
        val library = File(dataDir, "library")
        if (!library.isDirectory) return
        val files = library.walkTopDown().filter { it.isFile && it.extension == "json" }.toList()
        assertTrue(files.isNotEmpty())
        for (file in files) {
            val text = file.readText()
            assertEquals("Diferente: ${file.path}", text, StableJson.write(StableJson.parse(text)))
        }
    }

    @Test
    fun `o id de blob bate com o do git`() {
        // git hash-object de "hello\n"
        assertEquals("ce013625030ba8dba906f756967f9e9ca394464a", gitBlobSha("hello\n"))
    }

    @Test
    fun `ordem e escape das chaves como no JavaScript`() {
        val value = StableJson.parse("""{"b":1,"a":"x\u0001\"\\é😀","10":true,"2":null,"01":[],"o":{}}""")
        val expected = "{\n  \"2\": null,\n  \"10\": true,\n  \"01\": [],\n  \"a\": \"x\\u0001\\\"\\\\é😀\",\n  \"b\": 1,\n  \"o\": {}\n}\n"
        assertEquals(expected, StableJson.write(value))
    }

    @Test
    fun `nome de arquivo como o fileNameOf da extensão`() {
        assertEquals("itm_abc-1", Paths.fileNameOf("itm_abc-1"))
        assertEquals("~41b", Paths.fileNameOf("Ab"))
        assertEquals("~d83d~de00", Paths.fileNameOf("😀"))
    }

    private fun obj(text: String) = StableJson.parse(text) as JsonObject

    @Test
    fun `estudo editado nos dois lados junta notas, destaques e cartões`() {
        val local = obj(
            """{"id":"itm_1","updatedAt":200,"createdAt":50,"status":"done","notes":"minha nota","summary":"","subcategories":["A"],"links":[],
            "highlights":[{"id":"h1","text":"um"}],"lessons":[],"timeSpentSec":10,"openedAt":null,
            "materials":[{"id":"m1","kind":"flashcards","updatedAt":5,"cards":[{"id":"c1","q":"q","a":"a","box":2,"due":9,"reviewedAt":300}]}]}""",
        )
        val remote = obj(
            """{"id":"itm_1","updatedAt":100,"createdAt":40,"status":"doing","notes":"nota do pc","summary":"","subcategories":["B"],"links":["itm_2"],
            "highlights":[{"id":"h2","text":"dois"}],"lessons":[],"timeSpentSec":99,"openedAt":70,
            "materials":[{"id":"m1","kind":"flashcards","updatedAt":5,"cards":[{"id":"c1","q":"q","a":"a","box":0,"due":1,"reviewedAt":100}]}]}""",
        )
        val merged = Merge.items(local, remote)
        assertEquals("done", merged.str("status"))
        assertEquals(200L, merged.long("updatedAt"))
        assertEquals(40L, merged.long("createdAt"))
        assertEquals(99L, merged.long("timeSpentSec"))
        assertEquals(listOf("A", "B"), merged.strings("subcategories"))
        assertEquals(listOf("h2", "h1"), merged.objects("highlights").map { it.str("id") })
        assertTrue(merged.str("notes").startsWith("minha nota"))
        assertTrue(merged.str("notes").contains("nota do pc"))
        assertEquals(2L, merged.objects("materials")[0].objects("cards")[0].long("box"))
    }

    @Test
    fun `anotação fica com a edição mais recente e a exclusão vence o empate`() {
        val a = obj("""{"id":"n","text":"velha","createdAt":1,"updatedAt":10}""")
        val b = obj("""{"id":"n","text":"nova","createdAt":2,"updatedAt":20}""")
        assertEquals("nova", Merge.notes(a, b).str("text"))
        assertEquals(1L, Merge.notes(a, b).long("createdAt"))
        val gone = StableJson.write(obj("""{"id":"n","deleted":true,"updatedAt":10}"""))
        assertTrue(StableJson.parse(Merge.file("library/notes/n.json", gone, StableJson.write(a))).let { (it as JsonObject).bool("deleted") })
        assertFalse(StableJson.parse(Merge.file("library/notes/n.json", gone, StableJson.write(b))).let { (it as JsonObject).bool("deleted") })
    }

    @Test
    fun `projeto editado nos dois lados junta estudos e tarefas`() {
        // No celular, marcou t1 e criou t3; no PC (mais novo), mudou o nome e ligou outro estudo.
        val phone = obj("""{"id":"p","name":"velho","itemIds":["a"],"tasks":[{"id":"t1","text":"x","done":true},{"id":"t3","text":"nova","done":false}],"notes":"","createdAt":1,"updatedAt":10}""")
        val pc = obj("""{"id":"p","name":"novo","itemIds":["b"],"tasks":[{"id":"t1","text":"x","done":false},{"id":"t2","text":"y","done":false}],"notes":"","createdAt":2,"updatedAt":20}""")
        val merged = Merge.projects(phone, pc)
        assertEquals("novo", merged.str("name"))
        assertEquals(listOf("b", "a"), merged.strings("itemIds"))
        assertEquals(listOf("t1", "t3", "t2"), merged.objects("tasks").map { it.str("id") })
        assertEquals(1L, merged.long("createdAt"))
        assertEquals(20L, merged.long("updatedAt"))
        assertTrue(Paths.isMirrored("library/projects/p.json"))
    }

    @Test
    fun `progresso das aulas junta as duas máquinas`() {
        val local = obj("""{"settings":{"x":1},"course":{"a":{"step":3,"seen":3,"done":0,"updatedAt":50}}}""")
        val remote = obj("""{"settings":{"x":2},"course":{"a":{"step":1,"seen":5,"done":40,"updatedAt":10},"b":{"step":0,"seen":0,"done":0,"updatedAt":1}}}""")
        val merged = Merge.meta(local, remote)
        assertEquals(2L, merged.obj("settings")!!.long("x"))
        val a = merged.obj("course")!!.obj("a")!!
        assertEquals(3L, a.long("step"))
        assertEquals(5L, a.long("seen"))
        assertEquals(40L, a.long("done"))
        assertTrue(merged.obj("course")!!.containsKey("b"))
    }

    @Test
    fun `classifica pelo vocabulário das áreas da meta`() {
        val meta = File(dataDir, "library/meta.json")
        if (!meta.exists()) return
        val categories = obj(meta.readText()).objects("categories").map(Category::from)
        val (area, _) = Classifier.classify("Estudar índices B-tree e isolamento de transações no PostgreSQL", categories)
        assertEquals("dados", area)
    }

    @Test
    fun `leitner como na extensão`() {
        val card = obj("""{"id":"c","q":"q","a":"a","box":1,"due":0,"reviewedAt":0}""")
        val good = Leitner.grade(card, "good", now = 0)
        assertEquals(2L, good.long("box"))
        assertEquals(3 * DAY_MS, good.long("due"))
        assertEquals(0L, Leitner.grade(card, "again", now = 0).long("box"))
    }
}
