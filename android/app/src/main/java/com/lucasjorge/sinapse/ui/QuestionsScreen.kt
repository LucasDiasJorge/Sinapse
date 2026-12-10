package com.lucasjorge.sinapse.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.lucasjorge.sinapse.Notifier
import com.lucasjorge.sinapse.data.AnsweredQuestion
import com.lucasjorge.sinapse.data.Daily
import com.lucasjorge.sinapse.data.Library
import com.lucasjorge.sinapse.data.Question
import com.lucasjorge.sinapse.repository

private val LETTERS = listOf("A", "B", "C", "D", "E")
private fun letter(index: Int) = LETTERS.getOrElse(index) { "${index + 1}" }

// Só as tags que as aulas usam: "List<string>" numa pergunta de C# é texto.
private val HTML = Regex("</?(b|i|u|em|strong|code|span|br|p|pre|sub|sup)(\\s[^>]*)?/?>|&(lt|gt|amp|quot|nbsp|#\\d+);")

private fun plain(text: String): String =
    if (!HTML.containsMatchIn(text)) text
    else androidx.core.text.HtmlCompat.fromHtml(text, androidx.core.text.HtmlCompat.FROM_HTML_MODE_COMPACT).toString().trim()

/** Uma pergunta com as opções (aberta pela notificação ou pela lista); escolher uma mostra a correção e o porquê. */
@Composable
fun QuestionScreen(key: String, initialChoice: Int, onBack: () -> Unit, onLesson: (String) -> Unit, onNext: (String) -> Unit, onAll: () -> Unit) {
    val context = LocalContext.current
    val repository = context.repository
    val library by repository.library.collectAsStateWithLifecycle()
    val question = remember(library, key) { Daily.question(library, key) }
    var picked by rememberSaveable(key) { mutableIntStateOf(initialChoice) }

    Screen(title = "Pergunta", onBack = onBack, actions = { TextButton(onClick = onAll) { Text("Todas") } }) { padding ->
        if (question == null) {
            EmptyState("❓", "Pergunta não encontrada", "A aula dela pode ter mudado no computador.", Modifier.padding(padding))
            return@Screen
        }
        val answered = picked >= 0
        Column(Modifier.fillMaxSize().padding(padding)) {
            Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(kicker(question), style = MaterialTheme.typography.labelMedium, color = Sinapse.tokens.accentInk)
                Text(plain(question.q), style = MaterialTheme.typography.titleLarge)
                question.options.forEachIndexed { index, option ->
                    OptionRow(
                        letter = letter(index),
                        text = plain(option),
                        state = when {
                            !answered -> OptionState.OPEN
                            index == question.answer -> OptionState.RIGHT
                            index == picked -> OptionState.WRONG
                            else -> OptionState.OTHER
                        },
                        onClick = {
                            if (picked < 0) {
                                picked = index
                                repository.answerQuestion(question, index)
                                Notifier.dismiss(context, question)
                            }
                        },
                    )
                }
                if (answered) {
                    val right = picked == question.answer
                    Text(
                        if (right) "✓ Isso!" else "✗ A certa é a ${letter(question.answer)}.",
                        style = MaterialTheme.typography.titleMedium,
                        color = if (right) Sinapse.tokens.ok else Sinapse.tokens.danger,
                    )
                    Text(plain(question.why), style = MaterialTheme.typography.bodyLarge)
                }
            }
            if (answered) {
                val next = remember(library, key) { Daily.nextQuestion(library, key) }
                Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    RatingRow(Daily.rating(library, key), onRate = { repository.rateQuestion(question, it) })
                    if (next != null) Button(shape = ControlShape, onClick = { onNext(next.key) }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Próxima pergunta") }
                    OutlinedButton(shape = ControlShape, onClick = { onLesson(question.lessonId) }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                        Text("📚 ${question.lessonTitle}")
                    }
                }
            }
        }
    }
}

/** A nota da pergunta, de 1 a 3: diz ao PC de que tipo criar as próximas. */
@Composable
private fun RatingRow(rating: Int, onRate: (Int) -> Unit) {
    val t = Sinapse.tokens
    Text("Quer mais perguntas assim?", style = MaterialTheme.typography.labelLarge)
    Row(Modifier.fillMaxWidth().selectableGroup(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        listOf("1 · Menos", "2 · Tanto faz", "3 · Mais").forEachIndexed { index, label ->
            val selected = rating == index + 1
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = if (selected) t.accentSoft else glassFill(),
                border = if (selected) BorderStroke(1.5.dp, t.accent) else glassBorder(),
                modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).selectable(selected, role = Role.RadioButton, onClick = { onRate(index + 1) }),
            ) {
                Text(if (selected) "✓ $label" else label, style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center, modifier = Modifier.padding(vertical = 13.dp))
            }
        }
    }
}

private fun kicker(question: Question) = if (question.isScenario) "🏛 Arquitetura · ${question.topic}" else question.lessonTitle

private enum class OptionState { OPEN, RIGHT, WRONG, OTHER }

@Composable
private fun OptionRow(letter: String, text: String, state: OptionState, onClick: () -> Unit) {
    val t = Sinapse.tokens
    val tone = when (state) { OptionState.RIGHT -> t.ok; OptionState.WRONG -> t.danger; else -> null }
    val dim = state == OptionState.OTHER
    Surface(
        onClick = onClick,
        enabled = state == OptionState.OPEN,
        shape = RoundedCornerShape(12.dp),
        color = tone?.copy(alpha = 0.16f) ?: glassFill(),
        border = tone?.let { BorderStroke(1.5.dp, it) } ?: glassBorder(),
        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
    ) {
        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            // A correção não fica só na cor: a letra vira ✓ ou ✗.
            Text(
                when (state) { OptionState.RIGHT -> "✓"; OptionState.WRONG -> "✗"; else -> letter },
                style = MaterialTheme.typography.titleMedium,
                color = tone ?: if (dim) t.textFaint else t.accentInk,
                modifier = Modifier.width(32.dp),
            )
            Text(text, style = MaterialTheme.typography.bodyLarge, color = if (dim) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface, modifier = Modifier.weight(1f))
        }
    }
}

/** Todas as perguntas: as de hoje, os cenários de arquitetura e o histórico das respostas. */
@Composable
fun QuestionsScreen(onBack: () -> Unit, onOpen: (String) -> Unit) {
    val repository = LocalContext.current.repository
    val library by repository.library.collectAsStateWithLifecycle()
    var tab by rememberSaveable { mutableStateOf("today") }
    var onlyWrong by rememberSaveable { mutableStateOf(false) }
    val history = remember(library) { Daily.history(library) }

    Screen(title = "Perguntas", onBack = onBack) { padding ->
        LazyColumn(Modifier.fillMaxSize().padding(padding), contentPadding = PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(listOf("today" to "Hoje", "scenarios" to "🏛 Arquitetura", "history" to "Histórico")) { (id, label) ->
                        FilterChip(selected = tab == id, onClick = { tab = id }, label = { Text(label) })
                    }
                }
            }
            when (tab) {
                "today" -> {
                    val answered = Daily.answeredToday(library)
                    val questions = Daily.questions(library)
                    if (questions.isEmpty()) item { Hint("As perguntas saem das aulas. Crie uma aula no computador e sincronize.") }
                    items(questions, key = { it.key }) { QuestionRow(it, answered[it.key], onClick = { onOpen(it.key) }) }
                }
                "scenarios" -> {
                    val last = Daily.lastAnswers(library)
                    val scenarios = Daily.scenarios(library)
                    item {
                        Hint(
                            if (scenarios.isEmpty()) "Os cenários ficam em plano/perguntas.json no repositório de dados. Sincronize para trazê-los."
                            else "${scenarios.count { it.key in last }} de ${scenarios.size} respondidos",
                        )
                    }
                    items(scenarios, key = { it.key }) { QuestionRow(it, last[it.key]?.second, onClick = { onOpen(it.key) }) }
                }
                else -> {
                    if (history.isEmpty()) {
                        item { Hint("Suas respostas aparecem aqui.") }
                    } else {
                        item {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) { Hint("${history.size} resposta(s) · ${history.count { it.right } * 100 / history.size}% de acerto") }
                                FilterChip(selected = onlyWrong, onClick = { onlyWrong = !onlyWrong }, label = { Text("Só erradas") })
                            }
                        }
                        val shown = if (onlyWrong) history.filter { !it.right } else history
                        if (shown.isEmpty()) item { Hint("Nenhuma resposta errada.") }
                        shown.groupBy { relativeDay(it.at) }.forEach { (day, list) ->
                            item(key = "d-$day") { Text(day.replaceFirstChar { it.uppercase() }, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 8.dp, start = 4.dp)) }
                            items(list) { HistoryRow(it, onClick = { onOpen(it.key) }) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Hint(text: String) = Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(4.dp))

/** right: null ainda não respondeu. */
@Composable
private fun Mark(right: Boolean?) = Text(
    when (right) { true -> "✓"; false -> "✗"; null -> "○" },
    style = MaterialTheme.typography.titleMedium,
    color = when (right) { true -> Sinapse.tokens.ok; false -> Sinapse.tokens.danger; null -> MaterialTheme.colorScheme.onSurfaceVariant },
    modifier = Modifier.width(30.dp),
)

@Composable
private fun QuestionRow(question: Question, right: Boolean?, onClick: () -> Unit) {
    Surface(onClick = onClick, shape = RoundedCornerShape(12.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
        Row(Modifier.padding(14.dp)) {
            Mark(right)
            Column(Modifier.weight(1f)) {
                Text(kicker(question), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(plain(question.q), style = MaterialTheme.typography.bodyMedium, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

@Composable
private fun HistoryRow(entry: AnsweredQuestion, onClick: () -> Unit) {
    Surface(onClick = onClick, shape = RoundedCornerShape(12.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
        Row(Modifier.padding(14.dp)) {
            Mark(entry.right)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(plain(entry.q), style = MaterialTheme.typography.bodyMedium, maxLines = 3, overflow = TextOverflow.Ellipsis)
                if (entry.chosen.isNotEmpty()) Text("Você: ${plain(entry.chosen)}", style = MaterialTheme.typography.bodySmall, color = if (entry.right) Sinapse.tokens.ok else Sinapse.tokens.danger)
                if (!entry.right && entry.correct.isNotEmpty()) Text("Certa: ${plain(entry.correct)}", style = MaterialTheme.typography.bodySmall, color = Sinapse.tokens.ok)
                Text(
                    listOf(formatDateTime(entry.at), entry.lessonTitle, if (entry.rating > 0) "nota ${entry.rating}" else "", if (entry.fromDesktop) "no computador" else "").filter { it.isNotEmpty() }.joinToString(" · "),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

/** A entrada das perguntas, na aba Aulas. */
@Composable
fun QuestionsCard(library: Library, onClick: () -> Unit) {
    val today = Daily.questions(library)
    val answered = Daily.answeredToday(library)
    Surface(onClick = onClick, shape = RoundedCornerShape(12.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp)) {
            Text("❓ Perguntas", style = MaterialTheme.typography.titleMedium)
            Text("Hoje: ${today.count { it.key in answered }} de ${today.size} · arquitetura e histórico", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
