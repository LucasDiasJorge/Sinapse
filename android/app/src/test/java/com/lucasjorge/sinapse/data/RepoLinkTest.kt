package com.lucasjorge.sinapse.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Os mesmos casos do test/github-workspace.test.js: a cópia em Kotlin precisa dar o mesmo resultado. */
class RepoLinkTest {
    @Test
    fun `o link do repositorio vale em qualquer formato que o GitHub mostra`() {
        val main = RepoLink("LucasDiasJorge", "sinapse-dados")
        listOf(
            "https://github.com/LucasDiasJorge/sinapse-dados",
            "  https://github.com/LucasDiasJorge/sinapse-dados.git ",
            "http://www.github.com/LucasDiasJorge/sinapse-dados/",
            "github.com/LucasDiasJorge/sinapse-dados?tab=readme",
            "https://github.com/LucasDiasJorge/sinapse-dados/pulls",
            "git@github.com:LucasDiasJorge/sinapse-dados.git",
            "ssh://git@github.com/LucasDiasJorge/sinapse-dados.git",
            "LucasDiasJorge/sinapse-dados",
            SyncConfig().link,
        ).forEach { assertEquals(it, main, RepoLink.parse(it)) }
        assertEquals(RepoLink("a", "b.c", "feat/x"), RepoLink.parse("https://github.com/a/b.c/tree/feat/x"))
        listOf("", "sinapse-dados", "https://gitlab.com/a/b", "https://github.com/a", "a/..", "javascript:alert(1)", "a/b c", "a/b/tree/%", "a/b/tree/%zz").forEach { assertEquals(it, null, RepoLink.parse(it)) }
    }

    @Test
    fun `o link de criar o token ja leva o dono e a permissao de gravar`() {
        val url = RepoLink("lucas", "dados").tokenUrl
        assertTrue(url.startsWith("https://github.com/settings/personal-access-tokens/new?"))
        assertTrue("target_name=lucas" in url && "contents=write" in url)
    }
}
