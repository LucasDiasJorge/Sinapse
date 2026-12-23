package com.lucasjorge.sinapse.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.fromHtml
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.lucasjorge.sinapse.data.LessonBlock
import com.lucasjorge.sinapse.data.LessonText

/** O texto de uma aula: a prosa num TextView, o código e as tabelas com desenho próprio. */
@Composable
fun LessonProse(html: String, modifier: Modifier = Modifier, sizeSp: Float = 16f, color: Color = MaterialTheme.colorScheme.onSurface) {
    val blocks = remember(html) { LessonText.blocks(html) }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        blocks.forEach { block ->
            when (block) {
                is LessonBlock.Prose -> HtmlText(lessonHtml(block.html), sizeSp = sizeSp, color = color, read = true)
                is LessonBlock.Code -> CodeBlock(block.text)
                is LessonBlock.Table -> TableBlock(block)
            }
        }
    }
}

/** Código não quebra linha: rola para o lado. */
@Composable
private fun CodeBlock(text: String) {
    Surface(shape = RoundedCornerShape(10.dp), color = Sinapse.tokens.chip, border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
        SelectionContainer {
            Text(
                text,
                Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 14.dp, vertical = 12.dp),
                color = MaterialTheme.colorScheme.onSurface,
                fontFamily = FontFamily.Monospace,
                fontSize = 13.sp,
                lineHeight = 19.sp,
                letterSpacing = 0.sp,
                softWrap = false,
            )
        }
    }
}

@Composable
private fun TableBlock(table: LessonBlock.Table) {
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val body = MaterialTheme.typography.bodyMedium
    val head = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold)
    val line = Sinapse.tokens.border
    val cells = remember(table) { table.rows.map { row -> row.map { AnnotatedString.fromHtml(lessonHtml(it)) } } }
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val available = with(density) { maxWidth.toPx() }
        val widths = remember(cells, available, body, head) {
            val gap = with(density) { CELL_GAP.toPx() }
            val comfortable = with(density) { 64.dp.toPx() }
            val columns = List(cells.maxOf { it.size }) { at ->
                cells.mapIndexedNotNull { index, row ->
                    row.getOrNull(at)?.let { measurer.measure(it, if (index == 0 && table.header) head else body).multiParagraph }
                }
            }
            val max = columns.map { column -> column.maxOf { it.maxIntrinsicWidth } + gap + 1f }
            val min = columns.mapIndexed { at, column -> minOf(max[at], maxOf(column.maxOf { it.minIntrinsicWidth }, comfortable) + gap + 1f) }
            LessonText.columnWidths(min, max, available)
        }
        SelectionContainer {
            Column(Modifier.horizontalScroll(rememberScrollState())) {
                cells.forEachIndexed { index, row ->
                    val header = index == 0 && table.header
                    Row(Modifier.drawBehind { drawRect(line, topLeft = Offset(0f, size.height - 1.dp.toPx()), size = Size(size.width, 1.dp.toPx())) }) {
                        row.forEachIndexed { at, cell ->
                            Text(
                                cell,
                                Modifier.width(with(density) { widths[at].toDp() }).padding(end = CELL_GAP, top = 8.dp, bottom = 8.dp),
                                style = if (header) head else body,
                                color = if (header) Sinapse.tokens.textDim else MaterialTheme.colorScheme.onSurface,
                            )
                        }
                    }
                }
            }
        }
    }
}

private val CELL_GAP = 12.dp
