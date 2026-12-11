package com.lucasjorge.sinapse.data

/**
 * O texto das perguntas em blocos, para a tela desenhar: texto com `código` e **negrito**, blocos de código e fluxos
 * ("A ──► B"). Aceita Markdown (cercas ```), o HTML curto das aulas e as perguntas antigas, sem marcação nenhuma:
 * nessas, o código é achado pelo formato. O que não dá para entender como fluxo continua código.
 */
sealed interface Block {
    data class Paragraph(val spans: List<Span>) : Block
    data class Code(val text: String) : Block
    data class Flow(val lines: List<FlowLine>, val note: String = "") : Block

    /** Uma origem que se divide: "pedido ─┬─► a", "└─► b". */
    data class Fork(val root: String, val rootNote: String, val targets: List<String>) : Block
}

data class Span(val text: String, val code: Boolean = false, val bold: Boolean = false)

/** links[i] fica entre nodes[i] e nodes[i + 1]. */
data class FlowLine(val nodes: List<String>, val links: List<FlowLink>)
data class FlowLink(val label: String = "", val back: Boolean = false)

enum class TokenKind { KEYWORD, STRING, NUMBER, COMMENT, ARROW }
data class CodeToken(val start: Int, val end: Int, val kind: TokenKind)

object QuestionText {
    private val FENCE = Regex("```([\\w#+-]*)[ \\t]*\\n([\\s\\S]*?)(?:\\n[ \\t]*```|$)")
    private val FLOW_LANGS = setOf("fluxo", "flow")
    private val MARKS = Regex("`[^`\\n]+`|\\*\\*[^*\\n]+\\*\\*")
    private const val ARGS = "\\((?:[^()\\n]|\\([^()\\n]*\\))*\\)"

    // Declaração inteira, chamada (com as encadeadas), Tipo<T> ou nome_com_traço; "pedido(s)" é texto.
    private val LOOSE = Regex(
        "\\*\\*[^*\\n]+\\*\\*" +
            "|\\b(?:var|let|const) \\w+ = [^;\\n]+;" +
            "|(?<![\\p{L}\\w.])[A-Za-z_]\\w*(?:\\.\\w+)*(?!\\((?:s|a|as|es|os|ões)\\))$ARGS(?:\\.\\w+(?:$ARGS)?)*" +
            "|(?<![\\p{L}\\w])[A-Z]\\w*<\\w+>" +
            "|(?<![\\p{L}\\w])[A-Za-z]\\w*_\\w+(?:\\.\\w+)*",
    )

    // Só as tags que as aulas usam: "List<string>" numa pergunta de C# é texto.
    private val HTML = Regex("</?(b|i|u|em|strong|code|span|br|p|pre|sub|sup)(\\s[^>]*)?/?>|&(lt|gt|amp|quot|nbsp|#\\d+);")

    private val ARROW = Regex("\\s*(?:─+(?:([^─►◄]+)─+)?►|◄─+(?:([^─►◄]+)─+)?)\\s*")

    // Num bloco ```fluxo: A -> B, A -texto-> B, A → B.
    private val EASY_ARROW = Regex("${ARROW.pattern}|\\s+(?:-+(?:([^\\->]+)-+)?>|→)\\s+")
    private val COMMENT = Regex("^\\s*(//|--\\s)")
    private val BOX = Regex("[─│┌┐└┘├┤┬┴┼●►◄▼▲]")
    private val BRANCH = Regex("^(.*?)\\s*(?:─*[┬┤├┼┌└])─+►\\s*(.+)$")
    private val STEM = Regex("^(.*?\\S)\\s*─+┤\\s*$")

    // As linguagens das perguntas (C#, SQL, JS, Java, C). Ficam de fora as que também são palavras do português (as, do).
    private val KEYWORDS = (
        "abstract async await bool break case catch char class const continue decimal default delete double else enum export extends false finally float for foreach from function goto " +
            "if implements import in int interface internal is let lock long namespace new null override params private protected public readonly record ref return sealed select static string struct " +
            "switch this throw true try typeof using var virtual void volatile where while yield " +
            "SELECT FROM WHERE AND OR NOT NULL INSERT INTO VALUES UPDATE SET DELETE JOIN LEFT INNER ON GROUP BY ORDER HAVING LIMIT CREATE TABLE INDEX ALTER DROP PRIMARY KEY BEGIN COMMIT ROLLBACK " +
            "DISTINCT LIKE BETWEEN EXISTS COUNT SUM AS IS ASC DESC UNION WITH FOR GET POST PUT PATCH"
        ).split(' ').toSet()

    // Comentário (menos o // de https://), texto entre aspas, seta, número e palavra.
    private val TOKEN = Regex(
        "((?<!:)//[^\\n]*|(?<!\\S)--(?=\\s|$)[^\\n]*|/\\*[\\s\\S]*?\\*/|^[ \\t]*#\\s[^\\n]*)" +
            "|(\"[^\"\\n]*\"|'[^'\\n]*')" +
            "|([─│┌┐└┘├┤┬┴┼►◄▼▲→←]+|=>)" +
            "|((?<![\\p{L}\\w.])\\d[\\d_.]*)" +
            "|([\\p{L}_][\\p{L}\\w]*)",
        RegexOption.MULTILINE,
    )

    /** O enunciado, uma opção ou o porquê. */
    fun blocks(source: String): List<Block> {
        val text = fromHtml(source.replace("\r\n", "\n")).trim()
        val marked = if ("```" in text) text else splitStatement(text)
        val out = mutableListOf<Block>()
        fun prose(value: String) = value.split(Regex("\\n\\s*\\n")).map { it.trim() }.filter { it.isNotEmpty() }.forEach { out += Block.Paragraph(spans(it)) }
        var last = 0
        for (fence in FENCE.findAll(marked)) {
            prose(marked.substring(last, fence.range.first))
            val body = fence.groupValues[2].trim('\n').trimEnd()
            if (body.isNotEmpty()) out += (if (fence.groupValues[1] in FLOW_LANGS) diagram(body, EASY_ARROW) else null) ?: Block.Code(body)
            last = fence.range.last + 1
        }
        prose(marked.substring(last))
        return out
    }

    /** O exemplo da pergunta (code, fix): cada trecho entre linhas em branco vira um fluxo, se for um, ou código. */
    fun example(source: String): List<Block> {
        if ("```" in source) return blocks(source)
        val out = mutableListOf<Block>()
        for (part in source.replace("\r\n", "\n").trim('\n').split(Regex("\\n(?:[ \\t]*\\n)+"))) {
            val text = part.trimEnd()
            if (text.isBlank()) continue
            val flow = diagram(text)
            val before = out.lastOrNull()
            // Trechos de código seguidos continuam num bloco só.
            if (flow == null && before is Block.Code) out[out.lastIndex] = Block.Code("${before.text}\n\n$text")
            else out += flow ?: Block.Code(text)
        }
        return out
    }

    /** Sem marcação, para as listas e as notificações. */
    fun plain(source: String): String =
        fromHtml(source).replace(Regex("```\\w*\\n?"), "").replace("`", "").replace("**", "").trim()

    /** Uma linha com `código` e **negrito**; sem crases no texto, o código é achado pelo formato. */
    fun spans(source: String): List<Span> {
        val text = fromHtml(source)
        val out = mutableListOf<Span>()
        var last = 0
        for (m in (if ('`' in text) MARKS else LOOSE).findAll(text)) {
            if (m.range.first > last) out += Span(text.substring(last, m.range.first))
            out += when {
                m.value.startsWith("`") -> Span(m.value.trim('`'), code = true)
                m.value.startsWith("**") -> Span(m.value.removeSurrounding("**"), bold = true)
                else -> Span(m.value, code = true)
            }
            last = m.range.last + 1
        }
        if (last < text.length) out += Span(text.substring(last))
        return out
    }

    /** As partes do código que têm cor. */
    fun tokens(code: String): List<CodeToken> = TOKEN.findAll(code).mapNotNull { m ->
        val g = m.groups
        val kind = when {
            g[1] != null -> TokenKind.COMMENT
            g[2] != null -> TokenKind.STRING
            g[3] != null -> TokenKind.ARROW
            g[4] != null -> TokenKind.NUMBER
            m.value in KEYWORDS -> TokenKind.KEYWORD
            else -> return@mapNotNull null
        }
        CodeToken(m.range.first, m.range.last + 1, kind)
    }.toList()

    private fun fromHtml(source: String): String {
        if (!HTML.containsMatchIn(source)) return source
        return source
            .replace(Regex("<pre[^>]*>\\s*(?:<code[^>]*>)?([\\s\\S]*?)(?:</code>)?\\s*</pre>")) { "\n\n```\n${it.groupValues[1].trim('\n')}\n```\n\n" }
            .replace(Regex("</?code[^>]*>"), "`")
            .replace(Regex("</?(b|strong)(\\s[^>]*)?>"), "**")
            .replace(Regex("<br\\s*/?>"), "\n")
            .replace("</p>", "\n\n")
            .replace(Regex("</?(i|u|em|span|p|sub|sup)(\\s[^>]*)?>"), "")
            .replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&nbsp;", " ").replace("&#39;", "'")
            .replace("&amp;", "&")
            .trim()
    }

    /** "código; mais código; — pergunta?": o código, uma instrução por linha, e a pergunta embaixo. */
    private fun splitStatement(text: String): String {
        val dash = text.lastIndexOf(" — ")
        if (dash < 0 || '`' in text || '\n' in text) return text
        val head = text.substring(0, dash).trim()
        if (!(head.endsWith(';') || head.endsWith('}')) || head.none { it in "=({" }) return text
        val code = StringBuilder()
        var depth = 0
        var quote = ' '
        var newLine = false
        for ((i, c) in head.withIndex()) {
            if (newLine && c == ' ') continue
            newLine = false
            if (quote != ' ') {
                if (c == quote) quote = ' '
            } else when (c) {
                '"', '\'' -> quote = c
                '(', '{', '[' -> depth++
                ')', '}', ']' -> depth--
            }
            code.append(c)
            if (quote == ' ' && depth == 0 && (c == ';' || c == '}') && i < head.lastIndex) {
                code.append('\n')
                newLine = true
            }
        }
        return "```\n$code\n```\n\n${text.substring(dash + 3).trim().replaceFirstChar { it.uppercase() }}"
    }

    /** Um fluxo, ou null se o texto não é um. */
    private fun diagram(text: String, arrow: Regex = ARROW): Block? {
        val all = text.lines().filter { it.isNotBlank() }
        val comments = all.takeLastWhile { COMMENT.containsMatchIn(it) }
        val lines = all.dropLast(comments.size)
        if (lines.isEmpty()) return null
        if (comments.isEmpty()) fork(lines)?.let { return it }
        val flows = lines.map { flowLine(it, arrow) ?: return null }
        return Block.Flow(flows, comments.joinToString(" ") { it.replace(COMMENT, "").trim() })
    }

    private fun flowLine(line: String, arrow: Regex): FlowLine? {
        if (COMMENT.containsMatchIn(line)) return null
        val found = arrow.findAll(line).toList()
        if (found.isEmpty()) return null
        val nodes = mutableListOf<String>()
        var last = 0
        for (m in found) {
            nodes += line.substring(last, m.range.first)
            last = m.range.last + 1
        }
        nodes += line.substring(last)
        val clean = nodes.map { it.trim().replace(Regex("\\s{2,}"), " ") }
        if (clean.any { it.isEmpty() || BOX.containsMatchIn(it) }) return null
        val links = found.map { m -> FlowLink(m.groupValues.drop(1).firstOrNull { it.isNotBlank() }.orEmpty().trim().removeSurrounding("(", ")"), '◄' in m.value) }
        return FlowLine(clean, links)
    }

    private fun fork(lines: List<String>): Block.Fork? {
        val left = mutableListOf<String>()
        val targets = mutableListOf<String>()
        for (line in lines) {
            val branch = BRANCH.find(line)
            val side = branch?.groupValues?.get(1) ?: STEM.find(line)?.groupValues?.get(1) ?: return null
            if (branch != null) targets += branch.groupValues[2].trim().replace(Regex("\\s{2,}"), " · ")
            if (side.isNotBlank()) left += side.trim()
        }
        if (targets.size < 2 || left.isEmpty() || (targets + left).any { BOX.containsMatchIn(it) }) return null
        return Block.Fork(left.first(), left.drop(1).joinToString(" "), targets)
    }
}
