package com.lucasjorge.sinapse.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.lucasjorge.sinapse.data.Block
import com.lucasjorge.sinapse.data.FlowLine
import com.lucasjorge.sinapse.data.FlowLink
import com.lucasjorge.sinapse.data.QuestionText
import com.lucasjorge.sinapse.data.Span
import com.lucasjorge.sinapse.data.TokenKind

/** Um texto de pergunta com `código` e **negrito**. */
@Composable
fun questionSpans(text: String): AnnotatedString = annotated(remember(text) { QuestionText.spans(text) })

@Composable
private fun annotated(spans: List<Span>): AnnotatedString {
    val t = Sinapse.tokens
    return remember(spans, t) {
        buildAnnotatedString {
            for (span in spans) when {
                // Menor, porque a monoespaçada é mais larga.
                span.code -> withStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = t.chip, fontSize = 0.92.em, letterSpacing = 0.sp)) { append(span.text) }
                span.bold -> withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(span.text) }
                else -> append(span.text)
            }
        }
    }
}

/** O enunciado ou o porquê: o texto e, em cartões, os blocos de código e os fluxos. */
@Composable
fun QuestionBody(text: String, style: TextStyle, lead: TextStyle = style) {
    val blocks = remember(text) { QuestionText.blocks(text) }
    blocks.forEachIndexed { index, block ->
        if (block is Block.Paragraph) Text(annotated(block.spans), style = if (index == blocks.lastIndex) style else lead)
        else CardFrame("") { BlockView(block) }
    }
}

/** A situação da pergunta, ou como fica com a resposta certa. */
@Composable
fun ExampleCard(title: String, source: String, right: Boolean = false) {
    val blocks = remember(source) { QuestionText.example(source) }
    CardFrame(title, right) { blocks.forEach { BlockView(it) } }
}

@Composable
private fun CardFrame(title: String, right: Boolean = false, content: @Composable () -> Unit) {
    val t = Sinapse.tokens
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = glassFill(strong = true),
        border = if (right) BorderStroke(1.dp, t.ok.copy(alpha = 0.6f)) else glassBorder(),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (title.isNotEmpty()) Text(title, style = MaterialTheme.typography.labelMedium, color = if (right) t.ok else t.textDim, modifier = Modifier.padding(horizontal = 14.dp))
            content()
        }
    }
}

@Composable
private fun BlockView(block: Block) {
    when (block) {
        is Block.Paragraph -> Text(annotated(block.spans), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(horizontal = 14.dp))
        is Block.Code -> CodeText(block.text)
        is Block.Flow -> Column(Modifier.padding(horizontal = 14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            block.lines.forEach { FlowLineView(it) }
            if (block.note.isNotEmpty()) Text(block.note, style = MaterialTheme.typography.bodySmall, color = Sinapse.tokens.textDim)
        }
        is Block.Fork -> ForkView(block)
    }
}

/** Código colorido. As linhas não quebram: as largas rolam para o lado. */
@Composable
private fun CodeText(code: String) {
    val t = Sinapse.tokens
    val colored = remember(code, t) {
        buildAnnotatedString {
            append(code)
            for (token in QuestionText.tokens(code)) {
                val style = when (token.kind) {
                    TokenKind.KEYWORD -> SpanStyle(color = t.accentInk, fontWeight = FontWeight.Bold)
                    TokenKind.STRING -> SpanStyle(color = t.ok)
                    TokenKind.NUMBER -> SpanStyle(color = t.warn)
                    TokenKind.COMMENT -> SpanStyle(color = t.textDim, fontStyle = FontStyle.Italic)
                    TokenKind.ARROW -> SpanStyle(color = t.accentInk)
                }
                addStyle(style, token.start, token.end)
            }
        }
    }
    SelectionContainer {
        Text(
            colored,
            style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace, fontSize = 13.sp, lineHeight = 20.sp, letterSpacing = 0.sp),
            softWrap = false,
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 14.dp),
        )
    }
}

/** Um caminho: as peças e as setas; o que não cabe na largura continua embaixo, começando pela seta. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FlowLineView(flow: FlowLine) {
    val spoken = flow.nodes.first() + flow.links.withIndex().joinToString("") { (i, link) ->
        (if (link.back) ", que recebe de " else ", vai para ") + flow.nodes[i + 1] + if (link.label.isEmpty()) "" else " (${link.label})"
    }
    FlowRow(
        Modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = spoken },
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        flow.nodes.forEachIndexed { i, node ->
            Row(Modifier.align(Alignment.Bottom), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (i > 0) FlowArrow(flow.links[i - 1])
                FlowNode(node, Modifier.weight(1f, fill = false))
            }
        }
    }
}

/** Uma origem e os destinos, um embaixo do outro. */
@Composable
private fun ForkView(fork: Block.Fork) {
    val spoken = "${fork.root} ${fork.rootNote}, vai para ${fork.targets.joinToString(", ")}"
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 14.dp).clearAndSetSemantics { contentDescription = spoken },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column(Modifier.weight(0.8f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            FlowNode(fork.root)
            if (fork.rootNote.isNotEmpty()) Text(fork.rootNote, style = MaterialTheme.typography.labelSmall, color = Sinapse.tokens.textDim)
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            fork.targets.forEach { target ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FlowArrow(FlowLink())
                    FlowNode(target, Modifier.weight(1f, fill = false))
                }
            }
        }
    }
}

@Composable
private fun FlowNode(text: String, modifier: Modifier = Modifier) {
    val t = Sinapse.tokens
    val color = if (text.endsWith("✗")) t.danger else if (text.endsWith("✓")) t.ok else t.accent
    Surface(shape = RoundedCornerShape(8.dp), color = color.copy(alpha = 0.14f), border = BorderStroke(1.dp, color.copy(alpha = 0.5f)), modifier = modifier) {
        Text(text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
    }
}

@Composable
private fun FlowArrow(link: FlowLink) {
    val t = Sinapse.tokens
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        if (link.label.isNotEmpty()) Text(link.label, style = MaterialTheme.typography.labelSmall, color = t.textDim)
        Text(if (link.back) "←" else "→", style = MaterialTheme.typography.titleMedium.copy(fontFamily = FontFamily.SansSerif), color = t.accentInk, modifier = Modifier.padding(vertical = 4.dp))
    }
}
