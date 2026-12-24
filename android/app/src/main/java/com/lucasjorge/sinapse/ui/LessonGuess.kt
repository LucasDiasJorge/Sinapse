package com.lucasjorge.sinapse.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import com.lucasjorge.sinapse.data.Lesson
import com.lucasjorge.sinapse.data.Library
import com.lucasjorge.sinapse.data.Library.Companion.warmUp
import com.lucasjorge.sinapse.data.str

// O palpite antes de ler (guess da extensão, course/guess.js) e o aquecimento. A tela não diz na hora se o palpite está
// certo: avisa em que seção está a resposta, e lá mostra o palpite ao lado do certo. Não conta ponto nem sincroniza.

/** A pergunta, para antes da primeira seção. picked: a opção escolhida, ou -1. */
@Composable
internal fun GuessBox(lesson: Lesson, picked: Int, onPick: (Int) -> Unit, onGoTo: (Int) -> Unit) {
    val guess = lesson.guess ?: return
    Surface(shape = RoundedCornerShape(14.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Antes de ler, dê um palpite", style = MaterialTheme.typography.labelLarge, color = Sinapse.tokens.textDim)
            Text(guess.q, style = MaterialTheme.typography.titleMedium)
            guess.options.forEachIndexed { index, option ->
                val chosen = index == picked
                Surface(
                    onClick = { onPick(index) },
                    shape = RoundedCornerShape(10.dp),
                    color = if (chosen) Sinapse.tokens.accentSoft else glassFill(),
                    border = if (chosen) BorderStroke(1.5.dp, Sinapse.tokens.accentInk) else glassBorder(),
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).semantics { selected = chosen },
                ) { Text(option, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(12.dp)) }
            }
            if (picked < 0) Text("Pode errar à vontade: tentar antes ajuda a lembrar depois.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            else Column {
                Text("Palpite guardado. A resposta está na seção ${guess.step + 1}:", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                LinkText(lesson.steps[guess.step].str("title")) { onGoTo(guess.step) }
            }
        }
    }
}

/** A resposta, no fim da seção que a explica. Sem palpite, a pergunta volta com a resposta fechada. */
@Composable
internal fun GuessAnswer(lesson: Lesson, index: Int, picked: Int) {
    val guess = lesson.guess?.takeIf { it.step == index } ?: return
    val right = guess.options[guess.answer]
    val said = guess.options.getOrNull(picked)
    if (said == null) {
        Fold("${lesson.id}-palpite", "Do começo da aula: ${guess.q}") {
            Text(right, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Bold)
            Text(guess.why, style = MaterialTheme.typography.bodyMedium)
        }
        return
    }
    val hit = picked == guess.answer
    Surface(shape = RoundedCornerShape(14.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("O seu palpite", style = MaterialTheme.typography.labelLarge, color = Sinapse.tokens.textDim)
            Text(guess.q, style = MaterialTheme.typography.titleMedium)
            Verdict(hit, "Você disse: $said")
            if (!hit) Verdict(true, right)
            Text(guess.why, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun Verdict(right: Boolean, text: String) = Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    val color: Color = if (right) Sinapse.tokens.ok else Sinapse.tokens.danger
    Text(if (right) "✓" else "✗", color = color, fontWeight = FontWeight.Bold, modifier = Modifier.width(16.dp).clearAndSetSemantics { contentDescription = if (right) "Certo" else "Errado" })
    Text(text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
}

/** O aquecimento: perguntas das aulas que esta pede, para responder de cabeça antes de começar. */
@Composable
internal fun WarmUp(lesson: Lesson, library: Library, onOpenLesson: (String) -> Unit) {
    val questions = warmUp(lesson, library.lessons)
    if (questions.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Aquecimento", style = MaterialTheme.typography.labelLarge, color = Sinapse.tokens.textDim)
        Text("Responda de cabeça. Se travar, vale rever a aula.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        questions.forEach { (from, q, a) ->
            Fold("${lesson.id}-${from.id}", plainHtml(q)) {
                Text(plainHtml(a), style = MaterialTheme.typography.bodyMedium)
                LinkText("Rever: ${from.title}") { onOpenLesson(from.id) }
            }
        }
    }
}

@Composable
private fun LinkText(text: String, onClick: () -> Unit) = Text(
    text,
    style = MaterialTheme.typography.bodyMedium,
    color = Sinapse.tokens.accentInk,
    textDecoration = TextDecoration.Underline,
    modifier = Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick).heightIn(min = 48.dp).padding(vertical = 12.dp),
)
