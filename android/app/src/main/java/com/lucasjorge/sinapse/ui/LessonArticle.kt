package com.lucasjorge.sinapse.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.text.HtmlCompat
import com.lucasjorge.sinapse.data.CALLOUTS
import com.lucasjorge.sinapse.data.Daily
import com.lucasjorge.sinapse.data.Lesson
import com.lucasjorge.sinapse.data.Library
import com.lucasjorge.sinapse.data.long
import com.lucasjorge.sinapse.data.obj
import com.lucasjorge.sinapse.data.objects
import com.lucasjorge.sinapse.data.str
import com.lucasjorge.sinapse.data.strings
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull

// A aula como artigo, como na versão de PC: uma lista que rola com a abertura e uma seção por passo (texto, figura
// parada com os números e a legenda, destaque, nota e teste rápido). A lista só desenha o que está na tela.

@Composable
fun LessonArticle(
    lesson: Lesson,
    library: Library,
    list: LazyListState,
    modifier: Modifier,
    onStep: (Int) -> Unit,
    onGoTo: (Int) -> Unit,
    onBack: () -> Unit,
    onOpenLesson: (String) -> Unit,
    onOpenItem: (String) -> Unit,
    onOpenProject: (String) -> Unit,
    guess: Int,
    onGuess: (Int) -> Unit,
) {
    val steps = lesson.steps
    val report by rememberUpdatedState(onStep)
    // A seção em vista é a que passou do primeiro quarto da tela; no fim da lista, a última.
    LaunchedEffect(lesson.path, list) {
        snapshotFlow {
            val info = list.layoutInfo
            val visible = info.visibleItemsInfo
            when {
                visible.isEmpty() -> null
                !list.canScrollForward -> steps.size - 1
                else -> {
                    val line = info.viewportStartOffset + (info.viewportEndOffset - info.viewportStartOffset) / 4
                    ((visible.lastOrNull { it.offset <= line } ?: visible.first()).index - 1).coerceIn(0, steps.size - 1)
                }
            }
        }.distinctUntilChanged().collect { at -> if (at != null) report(at) }
    }

    Box(modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        LazyColumn(
            Modifier.widthIn(max = 640.dp).fillMaxSize(),
            state = list,
            contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 20.dp, bottom = 40.dp),
        ) {
            item(key = "head") { ArticleHead(lesson, library, onGoTo, onOpenLesson, guess, onGuess) }
            itemsIndexed(steps, key = { index, _ -> "s$index" }) { index, _ -> ArticleSection(lesson, index, guess) }
            item(key = "end") {
                Column(Modifier.padding(top = 32.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    LessonReview(lesson)
                    val next = Daily.nextAfter(library, lesson)
                    if (next != null) Button(shape = ControlShape, onClick = { onOpenLesson(next.id) }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Próxima aula: ${next.title}") }
                    else Button(shape = ControlShape, onClick = onBack, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Concluir") }
                    LessonIdeas(lesson, library, onOpenProject)
                    LessonPracticeBox(lesson, library)
                    if (lesson.sourceItemId.isNotBlank() && library.item(lesson.sourceItemId) != null) {
                        OutlinedButton(shape = ControlShape, onClick = { onOpenItem(lesson.sourceItemId) }, modifier = Modifier.fillMaxWidth()) { Text("Abrir o estudo: ${lesson.sourceTitle}") }
                    }
                }
            }
        }
    }
}

@Composable
private fun ArticleHead(lesson: Lesson, library: Library, onGoTo: (Int) -> Unit, onOpenLesson: (String) -> Unit, guess: Int, onGuess: (Int) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (lesson.topic.isNotBlank()) Text(lesson.topic, style = MaterialTheme.typography.labelLarge, color = Sinapse.tokens.accentInk)
        Text(lesson.title, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold, modifier = Modifier.semantics { heading() })
        if (lesson.summary.isNotBlank()) Text(lesson.summary, style = MaterialTheme.typography.bodyLarge, fontSize = 17.sp, lineHeight = 27.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(
            listOf("${lesson.minutes} min de leitura", "${lesson.steps.size} seções", lesson.level).filter { it.isNotBlank() }.joinToString(" · "),
            style = MaterialTheme.typography.labelMedium,
            color = Sinapse.tokens.textDim,
        )
        if (lesson.goals.isNotEmpty()) Surface(shape = RoundedCornerShape(14.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(vertical = 8.dp)) {
                Text("Nesta aula", style = MaterialTheme.typography.labelLarge, color = Sinapse.tokens.textDim, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
                lesson.goals.forEachIndexed { at, goal ->
                    Row(
                        Modifier.fillMaxWidth().clickable(role = Role.Button) { onGoTo(goal.long("step").toInt()) }.heightIn(min = 48.dp).padding(horizontal = 16.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("${at + 1}.", style = MaterialTheme.typography.bodyMedium, color = Sinapse.tokens.accentInk, modifier = Modifier.width(26.dp))
                        Text(goal.str("text"), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                    }
                }
            }
        }
        val before = lesson.requires.mapNotNull(library::lesson)
        if (before.isNotEmpty()) Column {
            Text("Antes desta aula", style = MaterialTheme.typography.labelLarge, color = Sinapse.tokens.textDim)
            before.forEach { other ->
                val done = library.lessonState(other.id) == "done"
                Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { onOpenLesson(other.id) }.heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(if (done) "✓" else "○", color = if (done) Sinapse.tokens.ok else Sinapse.tokens.textDim, modifier = Modifier.width(26.dp))
                    Text(other.title, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                }
            }
        }
        WarmUp(lesson, library, onOpenLesson)
        GuessBox(lesson, guess, onGuess, onGoTo)
    }
}

@Composable
private fun ArticleSection(lesson: Lesson, index: Int, guess: Int) {
    val step = lesson.steps[index]
    val (chapter, color) = chapterOf(step)
    Column(Modifier.fillMaxWidth().padding(top = 32.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        HorizontalDivider(color = Sinapse.tokens.border, modifier = Modifier.padding(bottom = 14.dp))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(
                "${index + 1}".padStart(2, '0'),
                style = MaterialTheme.typography.labelLarge,
                color = color,
                modifier = Modifier.background(color.copy(alpha = 0.15f), RoundedCornerShape(6.dp)).padding(horizontal = 8.dp, vertical = 2.dp),
            )
            Text(chapter, style = MaterialTheme.typography.labelLarge, color = color)
        }
        Text(step.str("title"), style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
        step.strings("body").forEach { LessonProse(it, sizeSp = 17f) }
        ArticleFigure(lesson, index)
        step.obj("callout")?.let { callout ->
            val (title, icon) = CALLOUTS[callout.str("kind")] ?: ("Nota" to "💡")
            Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.5f), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp)) {
                    Text("$icon $title", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onPrimaryContainer)
                    LessonProse(callout.str("text"), sizeSp = 15f, color = MaterialTheme.colorScheme.onPrimaryContainer)
                }
            }
        }
        val aside = step.str("aside")
        if (aside.isNotBlank()) {
            val bar = Sinapse.tokens.borderStrong
            // A barra é desenhada atrás: o texto é um TextView, que não informa a altura para um layout intrínseco.
            HtmlText(
                lessonHtml(aside),
                Modifier.fillMaxWidth().drawBehind { drawRect(bar, size = Size(3.dp.toPx(), size.height)) }.padding(start = 14.dp),
                sizeSp = 15f,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        step.objects("more").forEach { MorePart(it) }
        GuessAnswer(lesson, index, guess)
        step.obj("check")?.let { Check(it, key = "${lesson.id}-$index") }
    }
}

/** Um aprofundamento do passo (more): título e texto, com um fio que o separa do principal. */
@Composable
internal fun MorePart(part: JsonObject) {
    val bar = Sinapse.tokens.accentInk.copy(alpha = 0.45f)
    Column(
        Modifier.fillMaxWidth().drawBehind { drawRect(bar, size = Size(2.dp.toPx(), size.height)) }.padding(start = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(part.str("title"), style = MaterialTheme.typography.titleMedium, modifier = Modifier.semantics { heading() })
        part.strings("body").forEach { LessonProse(it) }
    }
}

/** O exercício do fim: a situação, uma dica fechada e, em cada pergunta, a resposta fechada. */
@Composable
private fun Exercise(exercise: JsonObject, lessonId: String) {
    val hint = exercise.str("hint")
    Text("Exercício", style = MaterialTheme.typography.labelLarge, color = Sinapse.tokens.accentInk, modifier = Modifier.padding(top = 16.dp))
    Text(exercise.str("title"), style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { heading() })
    exercise.strings("intro").forEach { LessonProse(it) }
    if (hint.isNotEmpty()) Fold("$lessonId-dica", "💡 Uma dica") { LessonProse(hint) }
    exercise.objects("items").forEachIndexed { index, item ->
        Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(
                "${index + 1}",
                style = MaterialTheme.typography.labelLarge,
                color = Sinapse.tokens.accentInk,
                modifier = Modifier.background(Sinapse.tokens.accentInk.copy(alpha = 0.15f), RoundedCornerShape(6.dp)).padding(horizontal = 8.dp, vertical = 2.dp),
            )
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) { item.strings("q").forEach { LessonProse(it) } }
        }
        Fold("$lessonId-$index", "Ver a resposta") { item.strings("a").forEach { LessonProse(it) } }
    }
}

/** Um cartão que abre e fecha. Só o título recebe o toque: o texto de dentro pode ser selecionado e o código, rolado. */
@Composable
internal fun Fold(key: String, title: String, content: @Composable () -> Unit) {
    var open by rememberSaveable(key) { mutableStateOf(false) }
    Surface(shape = RoundedCornerShape(14.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
        Column {
            Text(
                (if (open) "▾ " else "▸ ") + title,
                style = MaterialTheme.typography.titleSmall,
                modifier = Modifier.fillMaxWidth().clickable(role = Role.Button) { open = !open }.heightIn(min = 48.dp).padding(horizontal = 14.dp, vertical = 13.dp),
            )
            if (open) Column(Modifier.padding(start = 14.dp, end = 14.dp, bottom = 14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) { content() }
        }
    }
}

/** O fim da aula, para fixar: exercício, erros comuns, perguntas para responder de cabeça, vocabulário, leituras e fontes. */
@Composable
internal fun LessonReview(lesson: Lesson) {
    val mistakes = lesson.json.objects("mistakes")
    val recall = lesson.json.objects("recall")
    val glossary = lesson.json.objects("glossary")
    val further = lesson.json.strings("further")
    val sources = lesson.json.objects("sources").filter { it.str("url").startsWith("https://") || it.str("url").startsWith("http://") }
    val dim = MaterialTheme.colorScheme.onSurfaceVariant
    lesson.json.obj("exercise")?.let { Exercise(it, lesson.id) }
    if (mistakes.isNotEmpty()) {
        ReviewTitle("Erros comuns")
        mistakes.forEach { m ->
            Surface(shape = RoundedCornerShape(14.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("✗", color = Sinapse.tokens.danger, fontWeight = FontWeight.Bold, modifier = Modifier.width(16.dp).clearAndSetSemantics { contentDescription = "Errado" })
                        HtmlText(lessonHtml(m.str("wrong")), Modifier.weight(1f), color = dim)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("✓", color = Sinapse.tokens.ok, fontWeight = FontWeight.Bold, modifier = Modifier.width(16.dp).clearAndSetSemantics { contentDescription = "Certo" })
                        HtmlText(lessonHtml(m.str("right")), Modifier.weight(1f))
                    }
                }
            }
        }
    }
    if (recall.isNotEmpty()) {
        ReviewTitle("Responda sem olhar")
        Text("Tente dizer a resposta em voz alta antes de abrir.", style = MaterialTheme.typography.bodySmall, color = dim)
        recall.forEachIndexed { index, r ->
            var open by rememberSaveable(lesson.id, index) { mutableStateOf(false) }
            Surface(onClick = { open = !open }, shape = RoundedCornerShape(14.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    // Texto simples: um TextView pegaria o toque do cartão.
                    Text((if (open) "▾ " else "▸ ") + plainHtml(r.str("q")), style = MaterialTheme.typography.titleSmall)
                    if (open) Text(plainHtml(r.str("a")), style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
    }
    if (glossary.isNotEmpty()) {
        ReviewTitle("Vocabulário")
        glossary.forEach { g ->
            Column {
                Text(plainHtml(g.str("term")), style = MaterialTheme.typography.titleSmall)
                HtmlText(lessonHtml(g.str("def")), color = dim)
            }
        }
    }
    if (further.isNotEmpty()) {
        ReviewTitle("Para ir além")
        further.forEach { HtmlText("• " + lessonHtml(it), color = dim) }
    }
    if (sources.isNotEmpty()) {
        val context = LocalContext.current
        ReviewTitle("Fontes")
        Text("Para conferir e ir mais fundo.", style = MaterialTheme.typography.bodySmall, color = dim)
        sources.forEach { source ->
            Column(Modifier.fillMaxWidth().clickable(role = Role.Button) { openUrl(context, source.str("url")) }.heightIn(min = 48.dp).padding(vertical = 4.dp)) {
                Text(source.str("title"), style = MaterialTheme.typography.titleSmall, color = Sinapse.tokens.accentInk, textDecoration = TextDecoration.Underline)
                // Texto simples: um TextView pegaria o toque da linha.
                if (source.str("note").isNotEmpty()) Text(plainHtml(source.str("note")), style = MaterialTheme.typography.bodyMedium, color = dim)
            }
        }
    }
}

@Composable
private fun ReviewTitle(text: String) = Text(text, style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = 16.dp).semantics { heading() })

internal fun plainHtml(html: String) = HtmlCompat.fromHtml(html, HtmlCompat.FROM_HTML_MODE_COMPACT).toString().trim()

private val PLACES = Regex("""\b(à|na|da|pela) (esquerda|direita)\b|\b(em|de|na parte de) cima\b|\bembaixo\b|\bde baixo\b|\b(linha|fileira|coluna) (de|do|da)\b""", RegexOption.IGNORE_CASE)

/** O texto do passo aponta lugares do desenho ("à esquerda", "em cima")? Então o desenho não pode ser virado. */
internal fun saysWhere(step: JsonObject): Boolean =
    PLACES.containsMatchIn((step.strings("body") + listOf(step.obj("figure")?.str("caption"), step.obj("callout")?.str("html"), step.obj("callout")?.str("text"))).joinToString(" "))

/** A cena do passo parada, os números numa linha e a legenda. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ArticleFigure(lesson: Lesson, index: Int) {
    val step = lesson.steps[index]
    val scene = step.obj("scene") ?: return
    val values = step.obj("metrics")
    val previous = lesson.steps.getOrNull(index - 1)?.obj("metrics")
    val caption = step.obj("figure")?.str("caption").orEmpty()
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SceneStage(scene, animate = false, turnable = remember(step) { !saysWhere(step) })
        val shown = lesson.metrics.filter { values?.get(it.str("key")) != null && values[it.str("key")] !is JsonNull }
        if (shown.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(20.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            shown.forEach { metric ->
                val key = metric.str("key")
                val value = (values?.get(key) as? JsonPrimitive)?.content.orEmpty()
                val now = (values?.get(key) as? JsonPrimitive)?.doubleOrNull
                val before = (previous?.get(key) as? JsonPrimitive)?.doubleOrNull
                val arrow = if (now == null || before == null || now == before) "" else if (now < before) "↓" else "↑"
                val good = now != null && before != null && ((now < before) == (metric.str("better") != "high"))
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(metric.str("label"), style = MaterialTheme.typography.labelMedium, color = Sinapse.tokens.textDim)
                    Text("$value ${metric.str("unit")}".trim(), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                    if (arrow.isNotEmpty()) Text(arrow, style = MaterialTheme.typography.labelMedium, color = if (good) Sinapse.tokens.ok else Sinapse.tokens.danger)
                }
            }
        }
        if (caption.isNotBlank()) Text("Figura ${index + 1}. $caption", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
