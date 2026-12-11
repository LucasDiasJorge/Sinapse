package com.lucasjorge.sinapse.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.lucasjorge.sinapse.data.Idea
import com.lucasjorge.sinapse.data.Ideas
import com.lucasjorge.sinapse.data.Lesson
import com.lucasjorge.sinapse.data.Library
import com.lucasjorge.sinapse.data.Question
import com.lucasjorge.sinapse.repository

/** 💡 No fim da aula: o que construir para usar o que ela ensinou. */
@Composable
fun LessonIdeas(lesson: Lesson, library: Library, onOpenProject: (String) -> Unit) {
    val ideas = remember(lesson) { Ideas.of(lesson) }
    if (ideas.isEmpty()) return
    Text("💡 Ideias de projeto", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 4.dp))
    ideas.forEach { IdeaCard(it, lesson, library, onOpenProject) }
}

/** 💡 Depois de responder: a ideia da aula que combina com a pergunta. */
@Composable
fun QuestionIdea(question: Question, lesson: Lesson, library: Library, onOpenProject: (String) -> Unit) {
    val idea = remember(lesson, question.key) { Ideas.forQuestion(lesson, question) } ?: return
    Text("💡 Ideia de projeto", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 4.dp))
    IdeaCard(idea, lesson, library, onOpenProject)
}

@Composable
private fun IdeaCard(idea: Idea, lesson: Lesson, library: Library, onOpenProject: (String) -> Unit) {
    val repository = LocalContext.current.repository
    val saved = Ideas.saved(idea, library.projects)
    val base = Ideas.base(idea, library.projects)
    var open by rememberSaveable(lesson.id, idea.title) { mutableStateOf(false) }
    val wide = Modifier.fillMaxWidth().heightIn(min = 48.dp)
    Surface(shape = RoundedCornerShape(12.dp), color = glassFill(strong = true), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Column {
                Text(idea.title, style = MaterialTheme.typography.titleSmall)
                if (idea.time.isNotEmpty()) Text("⏱ ${idea.time}", style = MaterialTheme.typography.labelMedium, color = Sinapse.tokens.textDim)
            }
            Text(idea.what, style = MaterialTheme.typography.bodyMedium)
            if (open) {
                idea.steps.forEachIndexed { index, step ->
                    Row {
                        Text("${index + 1}.", style = MaterialTheme.typography.bodyMedium, color = Sinapse.tokens.accentInk, modifier = Modifier.width(26.dp))
                        Text(step, style = MaterialTheme.typography.bodyMedium)
                    }
                }
                if (idea.done.isNotEmpty()) Text(
                    buildAnnotatedString {
                        withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Pronto quando: ") }
                        append(idea.done)
                    },
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
            TextButton(onClick = { open = !open }) { Text(if (open) "Esconder os passos" else "Como fazer") }
            if (saved != null) OutlinedButton(shape = ControlShape, onClick = { onOpenProject(saved.id) }, modifier = wide) { Text("✓ Guardada: abrir") }
            else Button(shape = ControlShape, onClick = { repository.saveIdea(idea, lesson) }, modifier = wide) { Text("＋ Guardar ideia") }
            if (base != null) {
                val tasks = Ideas.newTasks(idea, base)
                OutlinedButton(shape = ControlShape, onClick = { if (tasks.isEmpty()) onOpenProject(base.id) else repository.addTasks(base.id, tasks) }, modifier = wide) {
                    Text(if (tasks.isEmpty()) "✓ Em ${base.name}: abrir" else "＋ Levar para ${base.name}")
                }
            }
        }
    }
}
