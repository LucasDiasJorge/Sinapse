package com.lucasjorge.sinapse.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class QuestionTextTest {
    private fun codeOf(text: String) = QuestionText.spans(text).filter { it.code }.map { it.text }

    @Test
    fun `codigo antes do travessao vira bloco, uma instrucao por linha`() {
        val blocks = QuestionText.blocks("var notas = repo.LerUmaAUma(); Console.WriteLine(notas.Count()); foreach (var n in notas) { … } — quantas vezes o corpo do iterador roda?")
        assertEquals(
            listOf(
                Block.Code("var notas = repo.LerUmaAUma();\nConsole.WriteLine(notas.Count());\nforeach (var n in notas) { … }"),
                Block.Paragraph(listOf(Span("Quantas vezes o corpo do iterador roda?"))),
            ),
            blocks,
        )
    }

    @Test
    fun `o for nao se parte nos pontos e virgulas dos parenteses`() {
        assertEquals(Block.Code("for (i = 0; i < 3; i++) { x(); }\ny();"), QuestionText.blocks("for (i = 0; i < 3; i++) { x(); } y(); — e agora?")[0])
    }

    @Test
    fun `texto comum com travessao fica como esta`() {
        val text = "Um app lê muito — e grava pouco. O que fazer?"
        assertEquals(listOf(Block.Paragraph(listOf(Span(text)))), QuestionText.blocks(text))
    }

    @Test
    fun `acha codigo no meio da frase e poupa o plural entre parenteses`() {
        assertEquals(listOf("calculatePrice(30)"), codeOf("calculatePrice(30) falha em produção"))
        assertEquals(listOf("expect(page.getByText('Pagamento aprovado')).toBeVisible()"), codeOf("Usar await expect(page.getByText('Pagamento aprovado')).toBeVisible(), que tenta de novo"))
        assertEquals(listOf("var nome = apelido ?? cadastro.BuscarNome(id);"), codeOf("Em var nome = apelido ?? cadastro.BuscarNome(id); com apelido"))
        assertEquals(emptyList<String>(), codeOf("Feche a(s) conexão(ões) do(s) servidor(es) e o IDbConnection (Scoped)"))
    }

    @Test
    fun `markdown e o html das aulas`() {
        assertEquals(listOf(Span("O "), Span("yield", code = true), Span(" é "), Span("preguiçoso", bold = true)), QuestionText.spans("O `yield` é **preguiçoso**"))
        assertEquals(listOf("List<int>"), codeOf("Um <code>List&lt;int&gt;</code> cheio"))
        val blocks = QuestionText.blocks("Olhe:\n```csharp\nvar a = 1;\n```\nE agora?")
        assertEquals(3, blocks.size)
        assertEquals(Block.Code("var a = 1;"), blocks[1])
        assertEquals("O yield roda", QuestionText.plain("O `yield` **roda**"))
    }

    @Test
    fun `fluxo em linha, com rotulo e sentido contrario`() {
        val flow = QuestionText.example("celular ──2 GB──► API ─5s─► S3\n// de uma vez").single() as Block.Flow
        assertEquals(FlowLine(listOf("celular", "API", "S3"), listOf(FlowLink("2 GB"), FlowLink("5s"))), flow.lines.single())
        assertEquals("de uma vez", flow.note)
        val both = QuestionText.example("Vendas ──► clientes ◄── Cobrança").single() as Block.Flow
        assertEquals(listOf(FlowLink(), FlowLink(back = true)), both.lines.single().links)
        val retry = QuestionText.example("A ──(até 3×)──► B").single() as Block.Flow
        assertEquals("até 3×", retry.lines.single().links.single().label)
    }

    @Test
    fun `fluxo que se divide`() {
        assertEquals(Block.Fork("visualização", "200 mil/s", listOf("tela", "pagamento")), QuestionText.example("visualização ─┬─► tela\n  200 mil/s   └─► pagamento").single())
        assertEquals(Block.Fork("pedido", "", listOf("servidor 1", "servidor 2")), QuestionText.example("        ┌─► servidor 1\npedido ─┤\n        └─► servidor 2").single())
    }

    @Test
    fun `desenho que nao da para entender continua como codigo`() {
        for (text in listOf("a ──► b\n     │\n     ▼\n     c", "v2 com 5% ── 10 min ──►\nv2 com 100%", "3. despachar   ◄ só depois", "main ─●──●──►", "GET /x → 302")) {
            assertEquals(listOf(Block.Code(text)), QuestionText.example(text))
        }
    }

    @Test
    fun `fluxo e codigo no mesmo exemplo`() {
        val blocks = QuestionText.example("a ──► b\n\nvar x = 1;\n\nvar y = 2;")
        assertEquals(2, blocks.size)
        assertTrue(blocks[0] is Block.Flow)
        assertEquals(Block.Code("var x = 1;\n\nvar y = 2;"), blocks[1])
    }

    @Test
    fun `cerca de fluxo aceita setas simples`() {
        val flow = QuestionText.blocks("```fluxo\nA -> B → C -sim-> D\n```").single() as Block.Flow
        assertEquals(listOf("A", "B", "C", "D"), flow.lines.single().nodes)
        assertEquals("sim", flow.lines.single().links.last().label)
    }

    @Test
    fun `cores do codigo`() {
        val code = "return \"a\"; // volta 2\nhttps://x"
        assertEquals(
            listOf("return" to TokenKind.KEYWORD, "\"a\"" to TokenKind.STRING, "// volta 2" to TokenKind.COMMENT),
            QuestionText.tokens(code).map { code.substring(it.start, it.end) to it.kind },
        )
    }
}
