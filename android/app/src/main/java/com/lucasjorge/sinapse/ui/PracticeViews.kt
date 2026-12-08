package com.lucasjorge.sinapse.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.lucasjorge.sinapse.data.Lesson
import com.lucasjorge.sinapse.data.Library
import com.lucasjorge.sinapse.data.Practice
import com.lucasjorge.sinapse.data.ThemeGroup
import com.lucasjorge.sinapse.data.normalizeText
import com.lucasjorge.sinapse.repository

/** 🎯 Para estudar: os temas dos achados do projeto e, em cada um, as aulas e estudos da biblioteca sobre ele. */
@Composable
fun PracticePanel(groups: List<ThemeGroup>, library: Library, onOpenItem: (String) -> Unit, onOpenLesson: (String) -> Unit) {
    Surface(shape = RoundedCornerShape(12.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("🎯 Para estudar", style = MaterialTheme.typography.titleSmall)
            Text("O que a biblioteca tem sobre os problemas que a análise achou neste código.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            groups.forEach { group ->
                val studies = remember(group.theme.id, library) { Practice.studiesFor(group.theme.id, library) }
                Text("${group.theme.label} · ${group.findings.size}", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 4.dp))
                if (studies.isEmpty()) Text("Nada na biblioteca sobre isso ainda.", style = MaterialTheme.typography.bodySmall, color = Sinapse.tokens.textFaint)
                studies.forEach { s ->
                    Surface(
                        onClick = { s.lessonId?.let(onOpenLesson) ?: s.itemId?.let(onOpenItem) },
                        shape = RoundedCornerShape(8.dp),
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.35f),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(Modifier.padding(horizontal = 10.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(if (s.lessonId != null) "🧭" else "📄")
                            Text(s.title, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                            if (s.lessonId != null) Tag("aula")
                        }
                    }
                }
            }
        }
    }
}

/** 🎯 Levar para a prática, no fim da aula: as lições marcadas viram tarefas no projeto escolhido. */
@Composable
fun LessonPracticeBox(lesson: Lesson, library: Library) {
    val repository = LocalContext.current.repository
    val takeaways = remember(lesson) { Practice.takeaways(lesson) }
    val open = library.projects.filter { it.status != "done" }
    if (takeaways.isEmpty() || open.isEmpty()) return
    val suggested = remember(lesson, library) { Practice.projectsFor(lesson, open) }
    val others = open.filter { p -> suggested.none { it.project.id == p.id } }.sortedBy { it.name.lowercase() }
    var checked by rememberSaveable(lesson.id) { mutableStateOf(takeaways.indices.take(2).toList()) }
    var projectId by rememberSaveable(lesson.id) { mutableStateOf((suggested.firstOrNull()?.project ?: others.first()).id) }
    var menu by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf("") }
    val project = library.project(projectId)

    Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.primary.copy(alpha = 0.08f), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("🎯 Levar para a prática", style = MaterialTheme.typography.titleSmall)
            Text("Marque as lições que quer aplicar: cada uma vira uma tarefa no projeto.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            takeaways.forEachIndexed { index, text ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = index in checked, onCheckedChange = { on -> checked = if (on) checked + index else checked - index })
                    Text(text, style = MaterialTheme.typography.bodyMedium)
                }
            }
            Surface(onClick = { menu = true }, shape = RoundedCornerShape(50), color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.7f)) {
                Text("🚀 ${project?.name ?: "Projeto"} ▾", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    suggested.forEach { s ->
                        DropdownMenuItem(
                            text = { Column { Text(s.project.name); Text(s.why, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant) } },
                            onClick = { projectId = s.project.id; menu = false },
                        )
                    }
                    others.forEach { p -> DropdownMenuItem(text = { Text(p.name) }, onClick = { projectId = p.id; menu = false }) }
                }
            }
            Button(
                shape = ControlShape,
                enabled = checked.isNotEmpty() && project != null,
                onClick = {
                    val target = library.project(projectId) ?: return@Button
                    val known = target.tasks.map { normalizeText(it.text) }.toSet()
                    val fresh = checked.sorted().map { Practice.taskText(lesson, takeaways[it]) }.filter { normalizeText(it) !in known }
                    fresh.forEach { repository.addTask(target.id, it) }
                    repository.pushIfPending()
                    result = if (fresh.isEmpty()) "Essas tarefas já estão em ${target.name}." else "✓ ${fresh.size} tarefa(s) em ${target.name}."
                },
            ) { Text("＋ Criar tarefas") }
            if (result.isNotEmpty()) Text(result, style = MaterialTheme.typography.bodySmall, color = Sinapse.tokens.accent)
        }
    }
}
