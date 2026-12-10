package com.lucasjorge.sinapse.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Sort
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.lucasjorge.sinapse.data.Dimension
import com.lucasjorge.sinapse.data.Finding
import com.lucasjorge.sinapse.data.Library
import com.lucasjorge.sinapse.data.PROJECT_STATUSES
import com.lucasjorge.sinapse.data.Practice
import com.lucasjorge.sinapse.data.ProjectRequests
import com.lucasjorge.sinapse.data.Project
import com.lucasjorge.sinapse.data.PullStatus
import com.lucasjorge.sinapse.data.long
import com.lucasjorge.sinapse.data.normalizeText
import com.lucasjorge.sinapse.data.projectStatusOf
import com.lucasjorge.sinapse.data.scoreTone
import com.lucasjorge.sinapse.repository

// A aba Projetos do PC (extension/app/views/projects.js), para ler no celular: a lista com busca e filtros e, em
// cada projeto, as tarefas (marcar, criar e tirar sincroniza), as notas, os estudos ligados e a análise do código.

private val PROJECT_SORTS = listOf("commit" to "Último commit", "updated" to "Atualizados por último", "score" to "Nota do código", "tasks" to "Tarefas abertas", "name" to "Nome")
private val LANG_COLORS = listOf(0xFF6366F1, 0xFF22C55E, 0xFFF59E0B, 0xFFEF4444, 0xFF06B6D4, 0xFFA855F7).map(::Color)
private val SEVERITY = mapOf("alta" to ("Alta" to "danger"), "media" to ("Média" to "warn"), "baixa" to ("Baixa" to "ink"))

@Composable
private fun scoreColor(score: Int?): Color = if (score == null) Sinapse.tokens.textFaint else Sinapse.tokens.tone(scoreTone(score))

/** O selo da nota do código (🧪 82), na cor do scoreTone. */
@Composable
fun ScoreBadge(score: Int?, prefix: String = "🧪 ") {
    if (score == null) return
    val color = scoreColor(score)
    Surface(shape = RoundedCornerShape(50), color = color.copy(alpha = 0.16f)) {
        Text("$prefix$score", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold, color = color, modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp))
    }
}

@Composable
private fun StatusBadge(status: String) {
    val t = Sinapse.tokens
    val color = when (status) {
        "done" -> t.ok
        "active" -> t.accentInk
        else -> t.textDim
    }
    val option = projectStatusOf(status)
    Surface(shape = RoundedCornerShape(50), color = color.copy(alpha = 0.14f)) {
        Text("${option.icon} ${option.label}", style = MaterialTheme.typography.labelSmall, color = color, modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp))
    }
}

/** ★ projeto importante (de referência): toque liga e desliga. */
@Composable
private fun StarToggle(on: Boolean, onToggle: () -> Unit, modifier: Modifier = Modifier) {
    IconButton(onClick = onToggle, modifier = modifier) {
        Text(
            if (on) "★" else "☆",
            style = MaterialTheme.typography.titleMedium,
            color = if (on) Sinapse.tokens.star else Sinapse.tokens.textFaint,
        )
    }
}

/** 📚 Para estudar: o código do projeto toca em muitos temas que pedem estudo. */
@Composable
private fun StudyBadge() {
    val t = Sinapse.tokens
    Surface(shape = RoundedCornerShape(50), color = t.accentSoft) {
        Text("📚 Para estudar", style = MaterialTheme.typography.labelSmall, color = t.accentInk, maxLines = 1, modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp))
    }
}

@Composable
fun ProjectsScreen(outer: PaddingValues, onOpen: (String) -> Unit, onSettings: () -> Unit) {
    val repository = LocalContext.current.repository
    val library by repository.library.collectAsStateWithLifecycle()
    val updating by repository.projectsUpdate.collectAsStateWithLifecycle()
    val sync by repository.sync.collectAsStateWithLifecycle()
    var query by rememberSaveable { mutableStateOf("") }
    var status by rememberSaveable { mutableStateOf("all") }
    var sort by rememberSaveable { mutableStateOf("commit") }
    var sortMenu by remember { mutableStateOf(false) }

    // Cada palavra da busca precisa aparecer no nome, no repositório, na descrição, nas linguagens ou na stack.
    val index = remember(library) {
        library.projects.associate { p ->
            val a = p.analysis
            p.id to normalizeText("${p.name} ${p.fullName} ${p.description} ${a?.languages?.joinToString(" ") { it.name }.orEmpty()} ${a?.stack?.joinToString(" ").orEmpty()}")
        }
    }
    // 📚 Para estudar: o código toca em muitos temas que pedem estudo (Practice.isStudyProject).
    val studyIds = remember(library) { library.projects.filter(Practice::isStudyProject).map { it.id }.toSet() }
    val shown = remember(library, index, studyIds, query, status, sort) {
        val words = normalizeText(query).split(Regex("\\s+")).filter { it.isNotEmpty() }
        val filtered = library.projects.filter { p ->
            val statusOk = when (status) {
                "all" -> true
                "tasks" -> p.tasks.any { !it.done }
                "important" -> p.important
                "study" -> p.id in studyIds
                else -> p.status == status
            }
            statusOk && (words.isEmpty() || index[p.id].orEmpty().let { hay -> words.all { hay.contains(it) } })
        }
        val sorted = when (sort) {
            "score" -> filtered.sortedByDescending { it.score ?: -1 }
            "tasks" -> filtered.sortedByDescending { p -> p.tasks.count { !it.done } }
            "name" -> filtered.sortedBy { normalizeText(it.name) }
            "updated" -> filtered
            // Os sem data de commit (sem repositório ou ainda não analisados) vão para o fim, pelo mais atualizado.
            else -> filtered.sortedWith(compareByDescending<Project> { it.lastCommitAt }.thenByDescending { it.updatedAt })
        }
        // Os importantes (★) sempre no topo; a ordem escolhida vale dentro de cada grupo (sortedBy é estável).
        sorted.sortedBy { if (it.important) 0 else 1 }
    }
    val stats = remember(library) {
        val scores = library.projects.mapNotNull { it.score }
        Triple(library.projects.size, library.projects.count { it.status == "active" }, if (scores.isEmpty()) null else scores.average().toInt())
    }

    Screen(
        title = "Projetos",
        outer = outer,
        onSettings = onSettings,
        actions = {
            IconButton(onClick = { repository.updateAllProjects() }) { Icon(Icons.Outlined.Refresh, "Atualizar todos os projetos") }
            IconButton(onClick = { sortMenu = true }) { Icon(Icons.AutoMirrored.Filled.Sort, "Ordenar") }
            DropdownMenu(expanded = sortMenu, onDismissRequest = { sortMenu = false }) {
                PROJECT_SORTS.forEach { (id, label) ->
                    DropdownMenuItem(text = { Text((if (id == sort) "✓ " else "    ") + label) }, onClick = { sort = id; sortMenu = false })
                }
            }
        },
    ) { padding ->
        LazyColumn(Modifier.fillMaxSize().padding(padding), contentPadding = PaddingValues(bottom = 24.dp)) {
            item {
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    placeholder = { Text("Buscar projeto, repositório ou stack") },
                    leadingIcon = { Icon(Icons.Outlined.Search, null) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = glassFill(true), unfocusedContainerColor = glassFill(),
                        unfocusedBorderColor = MaterialTheme.colorScheme.outlineVariant, focusedBorderColor = MaterialTheme.colorScheme.primary,
                    ),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                )
            }
            item {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ProjectStat("🚀", "${stats.first}", "Projetos", Modifier.weight(1f))
                    ProjectStat("◐", "${stats.second}", "Andamento", Modifier.weight(1f))
                    ProjectStat("🧪", stats.third?.toString() ?: "—", "Nota média", Modifier.weight(1f), scoreColor(stats.third))
                }
            }
            item {
                val important = library.projects.count { it.important }
                val filters = listOf("all" to "Todos") +
                    listOfNotNull(
                        ("important" to "★ Importantes ($important)").takeIf { important > 0 || status == "important" },
                        ("study" to "📚 Para estudar (${studyIds.size})").takeIf { studyIds.isNotEmpty() || status == "study" },
                    ) +
                    listOf("tasks" to "☑ Com tarefas") + PROJECT_STATUSES.map { it.id to "${it.icon} ${it.label}" }
                LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(filters) { (id, label) -> FilterChip(selected = status == id, onClick = { status = id }, label = { Text(label) }) }
                }
            }
            item {
                Text(
                    if (shown.size == library.projects.size) "${shown.size} projeto(s)" else "${shown.size} de ${library.projects.size} projeto(s)",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
            item { PullLine(library.pull, updating, waitsNetwork = sync.pending > 0 && !sync.running) }
            if (library.projects.isEmpty()) {
                item {
                    EmptyState(
                        "🚀",
                        "Nenhum projeto ainda",
                        if (repository.isConfigured) "Os projetos são criados no computador (ou importados do GitHub). Toque na nuvem, no topo, para trazê-los." else "Configure o repositório para trazer os projetos.",
                        Modifier.height(360.dp),
                    )
                }
            }
            items(shown, key = { it.id }) { p ->
                ProjectCard(p, library, study = p.id in studyIds, onStar = { repository.toggleProjectImportant(p.id) }, onClick = { onOpen(p.id) })
            }
        }
    }
}

/** O "atualizar todos": o que está acontecendo ou o último resultado. Com avisos, o toque mostra quais. */
@Composable
private fun PullLine(pull: PullStatus?, updating: String, waitsNetwork: Boolean) {
    var open by rememberSaveable { mutableStateOf(false) }
    val t = Sinapse.tokens
    val text = when {
        pull == null -> ""
        pull.waiting && waitsNetwork -> "⤓ O git pull vai no Wi-Fi ou pelo botão da nuvem."
        pull.waiting -> "⤓ git pull pedido ${relativeAge(pull.at)}: o PC faz com a Sinapse aberta."
        pull.failed -> "⤓ O git pull no PC falhou ${relativeAge(pull.at)}: ${pull.message}"
        else -> "⤓ git pull no PC ${relativeAge(pull.at)}. ${pull.message}"
    }
    if (text.isEmpty() && updating.isEmpty()) return
    val warnings = pull?.warnings.orEmpty().takeIf { pull?.waiting == false }.orEmpty()
    Column(
        Modifier.fillMaxWidth().then(if (warnings.isEmpty()) Modifier else Modifier.clickable { open = !open }).padding(horizontal = 16.dp, vertical = 4.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        val style = MaterialTheme.typography.labelMedium
        if (updating.isNotEmpty()) Text(updating, style = style, color = t.textDim)
        if (text.isNotEmpty()) Text(text, style = style, color = if (pull?.failed == true) t.danger else t.textDim)
        if (warnings.isNotEmpty()) Text(if (open) "Esconder os avisos" else "Ver ${warnings.size} aviso(s)", style = style, color = t.accentInk)
        if (open) warnings.forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = t.textDim) }
    }
}

@Composable
private fun ProjectStat(icon: String, value: String, label: String, modifier: Modifier = Modifier, color: Color = MaterialTheme.colorScheme.onSurface) {
    Surface(shape = RoundedCornerShape(12.dp), color = glassFill(), border = glassBorder(), modifier = modifier) {
        Row(Modifier.padding(horizontal = 12.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(icon, style = MaterialTheme.typography.titleMedium)
            Column(Modifier.padding(start = 8.dp)) {
                Text(value, style = MaterialTheme.typography.titleMedium, color = color)
                Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProjectCard(p: Project, library: Library, study: Boolean, onStar: () -> Unit, onClick: () -> Unit) {
    val tasks = p.tasks
    val done = tasks.count { it.done }
    val categories = remember(p, library) { p.itemIds.mapNotNull { library.item(it)?.category }.distinct().map(library::category) }
    val languages = p.analysis?.languages.orEmpty()
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(12.dp),
        color = glassFill(), border = glassBorder(),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                StarToggle(p.important, onStar, Modifier.size(28.dp))
                StatusBadge(p.status)
                ScoreBadge(p.score)
                if (study) StudyBadge()
                Spacer(Modifier.weight(1f))
                Text(if (p.lastCommitAt > 0) "commit ${relativeAge(p.lastCommitAt)}" else "atualizado ${relativeDay(p.updatedAt)}", style = MaterialTheme.typography.labelSmall, color = Sinapse.tokens.textFaint, maxLines = 1)
            }
            Text(p.name, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            val text = p.description.ifBlank { p.goal }.ifBlank { "Sem descrição ainda." }
            Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 3, overflow = TextOverflow.Ellipsis)
            if (languages.isNotEmpty()) LanguageBar(languages.map { it.pct }, Modifier.padding(top = 2.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                val parts = listOfNotNull(
                    "📚 ${p.itemIds.size} estudo(s)".takeIf { p.itemIds.isNotEmpty() },
                    "☑ $done/${tasks.size} tarefa(s)".takeIf { tasks.isNotEmpty() },
                    languages.take(3).joinToString(" · ") { it.name }.takeIf { it.isNotEmpty() },
                )
                if (parts.isNotEmpty()) Text(parts.joinToString(" · "), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (tasks.isNotEmpty()) SinapseProgress(done.toFloat() / tasks.size, Modifier.fillMaxWidth(), color = if (done == tasks.size) Sinapse.tokens.ok else Sinapse.tokens.accent)
            if (categories.isNotEmpty()) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    categories.forEach { CategoryChip(it) }
                }
            }
        }
    }
}

/** A barra de linguagens do PC (.lang-bar): uma faixa fina com a fatia de cada uma. */
@Composable
private fun LanguageBar(pcts: List<Int>, modifier: Modifier = Modifier, height: androidx.compose.ui.unit.Dp = 5.dp) {
    val track = Sinapse.tokens.chip
    Canvas(modifier.fillMaxWidth().height(height)) {
        val radius = CornerRadius(size.height / 2)
        drawRoundRect(track, cornerRadius = radius)
        val total = pcts.sum().coerceAtLeast(1)
        var x = 0f
        pcts.forEachIndexed { i, pct ->
            val w = size.width * pct / total
            drawRect(LANG_COLORS[i % LANG_COLORS.size], topLeft = Offset(x, 0f), size = Size(w, size.height))
            x += w
        }
    }
}

// ---------------------------------------------------------------- detalhe

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ProjectScreen(id: String, onBack: () -> Unit, onOpenItem: (String) -> Unit, onOpenLesson: (String) -> Unit = {}) {
    val context = LocalContext.current
    val repository = context.repository
    val library by repository.library.collectAsStateWithLifecycle()
    val project = library.project(id)
    var newTask by rememberSaveable { mutableStateOf("") }

    var reviewOpen by rememberSaveable { mutableStateOf(false) }

    Screen(
        title = project?.name ?: "Projeto",
        onBack = onBack,
        actions = { if (project != null) StarToggle(project.important, { repository.toggleProjectImportant(project.id) }) },
    ) { padding ->
        if (project == null) {
            EmptyState("🚀", "Projeto não encontrado", "Ele pode ter sido excluído no computador.", Modifier.padding(padding))
            return@Screen
        }
        val p: Project = project
        val tasks = p.tasks
        val done = tasks.count { it.done }
        val items = remember(p, library) { p.itemIds.mapNotNull(library::item) }
        val analysis = p.analysis
        val review = p.review
        val practice = remember(p) { Practice.themesOf(analysis?.findings.orEmpty() + review?.findings.orEmpty()).take(5) }
        val study = remember(p) { Practice.isStudyProject(p) }

        LazyColumn(Modifier.fillMaxSize().padding(padding), contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 32.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        ScoreBadge(p.score)
                        if (study) StudyBadge()
                        if (p.fullName.isNotEmpty()) Text((if (p.isPrivate) "🔒 " else "") + p.fullName, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(PROJECT_STATUSES) { s ->
                            FilterChip(selected = p.status == s.id, onClick = { if (p.status != s.id) repository.setProjectStatus(p.id, s.id) }, label = { Text("${s.icon} ${s.label}") })
                        }
                    }
                    if (p.description.isNotBlank()) Text(p.description, style = MaterialTheme.typography.bodyMedium)
                    if (p.goal.isNotBlank() && p.goal != p.description) {
                        Surface(shape = RoundedCornerShape(12.dp), color = Sinapse.tokens.accentSoft.copy(alpha = 0.5f)) {
                            Column(Modifier.fillMaxWidth().padding(12.dp)) {
                                Text("🎯 Objetivo", style = MaterialTheme.typography.labelMedium, color = Sinapse.tokens.accentInk)
                                Text(p.goal, style = MaterialTheme.typography.bodyMedium)
                            }
                        }
                    }
                    if (p.repoUrl.isNotEmpty()) {
                        OutlinedButton(onClick = { openUrl(context, p.repoUrl) }, shape = ControlShape) { Text("🐙 Abrir no GitHub") }
                    }
                }
            }

            // Pedidos ao PC: o celular grava o pedido e sincroniza; a Sinapse aberta no PC roda e devolve o resultado.
            if (p.fullName.isNotEmpty()) {
                item {
                    Card {
                        Text("⚡ Pedir ao PC", style = MaterialTheme.typography.titleSmall)
                        Text(
                            "Roda no computador com a Sinapse aberta (ela confere a cada 4 minutos). O pedido sai sozinho no Wi-Fi; nos dados móveis, toque na nuvem para enviar. O resultado volta na próxima sincronização.",
                            style = MaterialTheme.typography.labelSmall,
                            color = Sinapse.tokens.textFaint,
                            modifier = Modifier.padding(top = 2.dp, bottom = 6.dp),
                        )
                        val requests = p.requests
                        ProjectRequests.KINDS.forEach { (kind, info) ->
                            val request = requests[kind]
                            val busy = request?.state == "pending" || request?.state == "running"
                            Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                                OutlinedButton(onClick = { repository.requestProject(p.id, kind) }, enabled = !busy, shape = ControlShape) {
                                    Text("${info.first} ${info.second}")
                                }
                                if (request != null) {
                                    Text(
                                        request.description + " · " + relativeAge(maxOf(request.at, request.doneAt)),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = if (request.state == "error") Sinapse.tokens.danger else MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.padding(top = 2.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Tarefas
            item {
                Card {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("☑ Tarefas", style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                        if (tasks.isNotEmpty()) Text("$done de ${tasks.size}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (tasks.isNotEmpty()) SinapseProgress(done.toFloat() / tasks.size, Modifier.fillMaxWidth().padding(vertical = 6.dp), color = if (done == tasks.size) Sinapse.tokens.ok else Sinapse.tokens.accent)
                    // As abertas primeiro, na ordem do PC; as feitas embaixo.
                    (tasks.filter { !it.done } + tasks.filter { it.done }).forEach { task ->
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().clickable { repository.toggleTask(p.id, task.id) }) {
                            Checkbox(
                                checked = task.done,
                                onCheckedChange = { repository.toggleTask(p.id, task.id) },
                                colors = CheckboxDefaults.colors(checkedColor = Sinapse.tokens.accent, checkmarkColor = Sinapse.tokens.onAccent),
                            )
                            Text(
                                task.text,
                                style = MaterialTheme.typography.bodyMedium,
                                color = if (task.done) Sinapse.tokens.textFaint else MaterialTheme.colorScheme.onSurface,
                                textDecoration = if (task.done) TextDecoration.LineThrough else null,
                                modifier = Modifier.weight(1f).padding(vertical = 6.dp),
                            )
                            IconButton(onClick = { repository.deleteTask(p.id, task.id) }, modifier = Modifier.size(36.dp)) {
                                Icon(Icons.Outlined.Close, "Tirar a tarefa", tint = Sinapse.tokens.textFaint, modifier = Modifier.size(18.dp))
                            }
                        }
                    }
                    val add = {
                        repository.addTask(p.id, newTask)
                        newTask = ""
                    }
                    OutlinedTextField(
                        value = newTask,
                        onValueChange = { newTask = it },
                        placeholder = { Text("Nova tarefa") },
                        singleLine = true,
                        shape = ControlShape,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { add() }),
                        trailingIcon = { if (newTask.isNotBlank()) IconButton(onClick = add) { Text("＋", style = MaterialTheme.typography.titleMedium, color = Sinapse.tokens.accentInk) } },
                        modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                    )
                }
            }

            if (p.notes.isNotBlank()) {
                item { Card { Text("📝 Notas", style = MaterialTheme.typography.titleSmall); MarkdownText(p.notes, Modifier.padding(top = 4.dp), sizeSp = 14f) } }
            }

            if (analysis != null) {
                item {
                    Card {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text("🧪 Código", style = MaterialTheme.typography.titleSmall)
                                analysis.stats?.let { s ->
                                    val parts = listOfNotNull(
                                        s.long("stars").takeIf { it > 0 }?.let { "★ $it" },
                                        s.long("commits90d").let { "$it commit(s) em 90 dias" },
                                        p.lastCommitAt.takeIf { it > 0 }?.let { "último commit ${relativeAge(it)}" },
                                    )
                                    Text(parts.joinToString(" · "), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                            ScoreRing(analysis.score)
                        }
                        HistoryLine(p.history)
                        if (analysis.languages.isNotEmpty()) {
                            LanguageBar(analysis.languages.map { it.pct }, Modifier.padding(top = 10.dp), height = 8.dp)
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 4.dp)) {
                                analysis.languages.forEachIndexed { i, l ->
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Box(Modifier.size(8.dp).background(LANG_COLORS[i % LANG_COLORS.size], CircleShape))
                                        Text(" ${l.name} ${l.pct}%", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                }
                            }
                        }
                        if (analysis.stack.isNotEmpty()) {
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.padding(top = 8.dp)) {
                                analysis.stack.forEach { Tag(it, Sinapse.tokens.chip) }
                            }
                        }
                        metricsLine(analysis.metrics)?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = Sinapse.tokens.textFaint, modifier = Modifier.padding(top = 8.dp)) }
                        if (analysis.dimensions.isNotEmpty()) {
                            Spacer(Modifier.height(10.dp))
                            DimensionRows(analysis.dimensions, review?.dimensions.orEmpty())
                            if (review?.dimensions?.isNotEmpty() == true) {
                                Text("▮ a marca escura é a nota da revisão da IA", style = MaterialTheme.typography.labelSmall, color = Sinapse.tokens.textFaint, modifier = Modifier.padding(top = 4.dp))
                            }
                        }
                    }
                }
                if (analysis.findings.isNotEmpty()) {
                    item { Card { Text("🔎 Achados da análise", style = MaterialTheme.typography.titleSmall); FindingsList(analysis.findings, p.fullName, analysis.ref) } }
                }
            }

            if (review != null) {
                item {
                    Card {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("✨ Nota da IA", style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                            ScoreBadge(review.score, prefix = "")
                        }
                        Text("Revisão do ${review.reviewer} · ${relativeDay(review.at)}", style = MaterialTheme.typography.labelSmall, color = Sinapse.tokens.textFaint)
                        if (review.summary.isNotBlank()) Text(review.summary, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 6.dp))
                        if (review.findings.isNotEmpty()) FindingsList(review.findings, p.fullName, analysis?.ref.orEmpty())
                        if (review.report.isNotEmpty()) {
                            Text("📄 Relatório no workspace: ${review.report}", style = MaterialTheme.typography.labelSmall, color = Sinapse.tokens.textFaint, modifier = Modifier.padding(top = 6.dp))
                        }
                        val markdown = review.markdown
                        if (markdown.isNotBlank()) {
                            OutlinedButton(onClick = { reviewOpen = !reviewOpen }, shape = ControlShape, modifier = Modifier.padding(top = 8.dp)) {
                                Text(if (reviewOpen) "Esconder a análise completa" else "📖 Ler a análise completa")
                            }
                            if (reviewOpen) MarkdownText(markdown, Modifier.padding(top = 8.dp), sizeSp = 14f)
                        }
                    }
                }
            }

            if (practice.isNotEmpty()) {
                item { PracticePanel(practice, library, onOpenItem, onOpenLesson) }
            }

            if (items.isNotEmpty()) {
                item { Text("📚 Estudos ligados (${items.size})", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                items(items, key = { "it-" + it.id }) { item -> ItemRow(item, library, onClick = { onOpenItem(item.id) }) }
            }

            item {
                Text(
                    listOfNotNull(
                        p.createdAt.takeIf { it > 0 }?.let { "Criado em ${formatDateTime(it)}" },
                        p.updatedAt.takeIf { it > 0 }?.let { "atualizado ${relativeDay(it)}" },
                    ).joinToString(" · "),
                    style = MaterialTheme.typography.labelSmall,
                    color = Sinapse.tokens.textFaint,
                )
            }
        }
    }
}

/** Um bloco do detalhe: vidro com borda, como os painéis do PC. */
@Composable
private fun Card(content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
    Surface(shape = RoundedCornerShape(12.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), content = content)
    }
}

/** A nota grande, num anel que enche até ela. */
@Composable
private fun ScoreRing(score: Int?) {
    val color = scoreColor(score)
    val track = Sinapse.tokens.chip
    Box(Modifier.size(56.dp), contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val stroke = 5.dp.toPx()
            val inset = stroke / 2
            val arcSize = Size(size.width - stroke, size.height - stroke)
            drawArc(track, 0f, 360f, false, topLeft = Offset(inset, inset), size = arcSize, style = Stroke(stroke))
            if (score != null) drawArc(color, -90f, 360f * score / 100f, false, topLeft = Offset(inset, inset), size = arcSize, style = Stroke(stroke, cap = StrokeCap.Round))
        }
        Text(score?.toString() ?: "—", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = color)
    }
}

/** historyLine do PC: a nota em cada análise (uma por dia) e quanto mudou desde a primeira. */
@Composable
private fun HistoryLine(history: List<Pair<Long, Int>>) {
    if (history.size < 2) return
    val t = Sinapse.tokens
    val delta = history.last().second - history.first().second
    val color = when {
        delta > 0 -> t.ok
        delta < 0 -> t.danger
        else -> t.textDim
    }
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 8.dp)) {
        Canvas(Modifier.width(110.dp).height(24.dp)) {
            val min = history.minOf { it.second }
            val max = history.maxOf { it.second }
            val range = (max - min).coerceAtLeast(1)
            val step = size.width / (history.size - 1)
            val path = Path()
            history.forEachIndexed { i, (_, score) ->
                val x = i * step
                val y = if (max == min) size.height / 2 else size.height - 2.dp.toPx() - (score - min).toFloat() / range * (size.height - 4.dp.toPx())
                if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            drawPath(path, t.accent, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round))
        }
        Text(
            (if (delta > 0) "▲ $delta" else if (delta < 0) "▼ ${-delta}" else "igual") + " desde ${relativeDay(history.first().first)}",
            style = MaterialTheme.typography.labelSmall,
            color = color,
            modifier = Modifier.padding(start = 8.dp),
        )
    }
}

/** dimensionRows do PC: cada dimensão em barra de 0 a 100; a nota da IA para a mesma dimensão é uma marca. */
@Composable
private fun DimensionRows(dimensions: List<Dimension>, reviewed: List<Dimension>) {
    val ai = remember(reviewed) { reviewed.associate { it.id to it.score } }
    val t = Sinapse.tokens
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        dimensions.forEach { d ->
            val color = scoreColor(d.score)
            val other = ai[d.id]
            Column {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(d.label, style = MaterialTheme.typography.labelMedium, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(d.score?.toString() ?: "—", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, color = color, modifier = Modifier.widthIn(min = 24.dp))
                }
                Canvas(Modifier.fillMaxWidth().height(10.dp).padding(vertical = 2.dp)) {
                    val radius = CornerRadius(size.height / 2)
                    drawRoundRect(t.chip, cornerRadius = radius)
                    if (d.score != null) drawRoundRect(color, size = Size(size.width * d.score / 100f, size.height), cornerRadius = radius)
                    if (other != null) {
                        val x = size.width * other / 100f
                        drawRect(t.text, topLeft = Offset((x - 1.5.dp.toPx()).coerceIn(0f, size.width - 3.dp.toPx()), -2.dp.toPx()), size = Size(3.dp.toPx(), size.height + 4.dp.toPx()))
                    }
                }
                if (d.detail.isNotBlank()) Text(d.detail, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun FindingsList(findings: List<Finding>, fullName: String, ref: String) {
    val context = LocalContext.current
    val t = Sinapse.tokens
    Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 8.dp)) {
        findings.forEach { f ->
            val (label, tone) = SEVERITY[f.severity] ?: (f.severity to "ink")
            val color = t.tone(tone)
            Row {
                Box(Modifier.padding(top = 4.dp).width(3.dp).height(36.dp).background(color, RoundedCornerShape(2.dp)))
                Column(Modifier.padding(start = 10.dp)) {
                    Text(label, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold, color = color)
                    Text(f.text, style = MaterialTheme.typography.bodySmall)
                    if (f.fix.isNotBlank()) {
                        val short = if (f.file.isNotEmpty()) f.fix.replace(f.file, f.file.substringAfterLast('/')) else f.fix
                        Text("→ $short", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 2.dp))
                    }
                    if (f.file.isNotEmpty()) {
                        val where = f.file + if (f.line > 0) ":${f.line}" else ""
                        Text(
                            where,
                            style = MaterialTheme.typography.labelSmall,
                            color = t.accentInk,
                            modifier = Modifier.padding(top = 2.dp).clickable(enabled = fullName.isNotEmpty()) { openUrl(context, blobUrl(fullName, ref, f)) },
                        )
                    }
                }
            }
        }
    }
}

/** "hoje", "há 5 dias", "há 3 meses", "há 2 anos": datas de commit podem ser bem antigas. */
private fun relativeAge(at: Long, now: Long = System.currentTimeMillis()): String {
    val days = (now - at) / 86_400_000L
    return when {
        days < 31 -> relativeDay(at, now)
        days < 365 -> (days / 30).let { if (it == 1L) "há 1 mês" else "há $it meses" }
        else -> (days / 365).let { if (it == 1L) "há 1 ano" else "há $it anos" }
    }
}

private fun encodePath(path: String) = path.split('/').joinToString("/") { java.net.URLEncoder.encode(it, "UTF-8").replace("+", "%20") }

private fun blobUrl(fullName: String, ref: String, f: Finding) =
    "https://github.com/$fullName/blob/${encodePath(ref.ifEmpty { "HEAD" })}/${encodePath(f.file)}" + if (f.line > 0) "#L${f.line}" else ""

private fun metricsLine(m: kotlinx.serialization.json.JsonObject?): String? {
    if (m == null) return null
    val pt = java.text.NumberFormat.getIntegerInstance(java.util.Locale("pt", "BR"))
    fun has(key: String) = m[key] != null && m[key] !is kotlinx.serialization.json.JsonNull
    return listOfNotNull(
        if (has("sourceFiles")) "${m.long("sampledFiles")} de ${m.long("sourceFiles")} arquivo(s) de código lido(s)" else null,
        m.long("estimatedLines").takeIf { it > 0 }?.let { "~${pt.format(it)} linhas" },
        m.long("functions").takeIf { it > 0 }?.let { "$it função(ões)" },
        m.long("testFiles").takeIf { it > 0 }?.let { "$it arquivo(s) de teste" },
    ).joinToString(" · ").ifEmpty { null }
}
