package com.lucasjorge.sinapse.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.launch
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.lucasjorge.sinapse.data.CALLOUTS
import com.lucasjorge.sinapse.data.CHAPTERS
import com.lucasjorge.sinapse.data.Daily
import com.lucasjorge.sinapse.data.TrailState
import com.lucasjorge.sinapse.data.Lesson
import com.lucasjorge.sinapse.data.Library
import com.lucasjorge.sinapse.data.QuestionText
import com.lucasjorge.sinapse.data.arr
import com.lucasjorge.sinapse.data.long
import com.lucasjorge.sinapse.data.obj
import com.lucasjorge.sinapse.data.objects
import com.lucasjorge.sinapse.data.str
import com.lucasjorge.sinapse.data.strings
import com.lucasjorge.sinapse.repository
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull

/** As trilhas: uma por área, com as aulas na ordem de estudar e o andamento de cada uma. */
@Composable
fun LessonsScreen(outer: PaddingValues, onOpen: (String) -> Unit, onQuestions: () -> Unit, onSettings: () -> Unit) {
    val repository = LocalContext.current.repository
    val library by repository.library.collectAsStateWithLifecycle()
    var area by rememberSaveable { mutableStateOf("") }
    var trailOpen by rememberSaveable { mutableStateOf(false) }
    BackHandler(enabled = area.isNotEmpty()) { area = "" }
    // Cada lista com a sua rolagem: a área abre na primeira aula, e a volta cai onde estava.
    val areasScroll = rememberLazyListState()
    val areaScroll = rememberSaveable(area, saver = LazyListState.Saver) { LazyListState() }
    val byArea = remember(library) { library.lessons.groupBy { it.area } }
    // Uma aula que pede outra antes avisa, e abre se a pessoa quiser.
    var waiting by rememberSaveable { mutableStateOf("") }
    val open: (Lesson) -> Unit = { if (library.isWaiting(it)) waiting = it.id else onOpen(it.id) }
    library.lesson(waiting)?.let { lesson -> BeforeDialog(lesson, library, onOpen = { waiting = ""; onOpen(it) }, onDismiss = { waiting = "" }) }

    Screen(
        title = if (area.isEmpty()) "Aulas" else library.category(area).let { "${it.icon} ${it.name}" },
        outer = outer,
        onBack = if (area.isEmpty()) null else ({ area = "" }),
        onSettings = onSettings,
    ) { padding ->
        if (library.lessons.isEmpty()) {
            EmptyState("🧭", "Nenhuma aula ainda", "As aulas criadas no computador (/criar-aula) ficam em aulas/ no workspace e aparecem aqui.", Modifier.padding(padding))
            return@Screen
        }
        LazyColumn(Modifier.fillMaxSize().padding(padding), state = if (area.isEmpty()) areasScroll else areaScroll, contentPadding = PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (area.isEmpty()) {
                item(key = "questions") { QuestionsCard(library, onQuestions) }
                val trail = Daily.trail(library)
                if (trail.total > 0) {
                    item(key = "trail") {
                        TrailCard(library.plan.goal, trail, open = trailOpen, onToggle = { trailOpen = !trailOpen }, onOpen = onOpen)
                    }
                    if (trailOpen) {
                        var position = 0
                        sections(library, trail.items.map { it.lesson }).forEach { (title, lessons) ->
                            val first = position
                            position += lessons.size
                            item(key = "stage-$first") { StageTitle(title, lessons, library) }
                            itemsIndexed(lessons, key = { _, lesson -> "trail-${lesson.id}" }) { index, lesson ->
                                TrailRow(first + index + 1, lesson, library, isNext = lesson.id == trail.next?.id, onClick = { open(lesson) })
                            }
                        }
                    }
                }
                resume(library)?.takeIf { it.id != trail.next?.id }?.let { lesson ->
                    item {
                        Surface(onClick = { onOpen(lesson.id) }, shape = RoundedCornerShape(12.dp), color = Color.Transparent, border = glassBorder(), modifier = Modifier.fillMaxWidth().background(resumeBrush(), RoundedCornerShape(12.dp))) {
                            Column(Modifier.padding(16.dp)) {
                                Text("Continuar", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onPrimaryContainer)
                                Text(lesson.title, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onPrimaryContainer)
                                val progress = library.course[lesson.id]
                                Text("Passo ${(progress?.step ?: 0) + 1} de ${lesson.steps.size}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onPrimaryContainer)
                            }
                        }
                    }
                }
                items(library.categories.filter { it.id in byArea }, key = { it.id }) { category ->
                    val lessons = byArea.getValue(category.id)
                    val done = lessons.count { library.course[it.id]?.state == "done" }
                    Surface(onClick = { area = category.id }, shape = RoundedCornerShape(12.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
                        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(category.icon, style = MaterialTheme.typography.headlineMedium)
                            Spacer(Modifier.width(14.dp))
                            Column(Modifier.weight(1f)) {
                                Text(category.name, style = MaterialTheme.typography.titleMedium)
                                Text("${lessons.size} aula(s) · $done concluída(s)", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Spacer(Modifier.height(8.dp))
                                SinapseProgress(done.toFloat() / lessons.size, Modifier.fillMaxWidth(), color = parseColor(category.color))
                            }
                        }
                    }
                }
            } else {
                val all = byArea[area].orEmpty()
                val next = Daily.next(library, all)
                var position = 0
                sections(library, all).forEach { (title, lessons) ->
                    val first = position
                    position += lessons.size
                    item(key = "stage-$first") { StageTitle(title, lessons, library) }
                    itemsIndexed(lessons, key = { _, lesson -> lesson.id }) { index, lesson ->
                        LessonRow(first + index + 1, lesson, library, isNext = lesson.id == next?.id, onClick = { open(lesson) })
                    }
                }
            }
        }
    }
}

/** A trilha do objetivo (plano/trilha.json, montada pelo PC): progresso, a próxima aula e a lista inteira ao tocar. */
@Composable
private fun TrailCard(goal: String, trail: TrailState, open: Boolean, onToggle: () -> Unit, onOpen: (String) -> Unit) {
    Surface(shape = RoundedCornerShape(12.dp), color = Color.Transparent, border = glassBorder(), modifier = Modifier.fillMaxWidth().background(resumeBrush(), RoundedCornerShape(12.dp))) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            val ink = MaterialTheme.colorScheme.onPrimaryContainer
            Text("🎯 Trilha do objetivo · ${trail.done} de ${trail.total}", style = MaterialTheme.typography.labelMedium, color = ink)
            Text(goal.ifBlank { "Trilha do objetivo" }, style = MaterialTheme.typography.titleMedium, color = ink)
            SinapseProgress(trail.done.toFloat() / trail.total, Modifier.fillMaxWidth())
            trail.next?.let { next ->
                Button(shape = ControlShape, onClick = { onOpen(next.id) }, modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) {
                    Text("▶ ${next.title}", textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                }
            } ?: Text("✓ Trilha concluída", style = MaterialTheme.typography.bodyMedium, color = ink)
            TextButton(onClick = onToggle) { Text(if (open) "Esconder a trilha" else "Ver a trilha (${trail.total} aulas)") }
        }
    }
}

@Composable
private fun TrailRow(position: Int, lesson: Lesson, library: Library, isNext: Boolean, onClick: () -> Unit) {
    val state = library.lessonState(lesson.id)
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(10.dp),
        color = if (isNext) MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.5f) else Color.Transparent,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(
                when (state) { "done" -> "✓"; "doing" -> "◐"; else -> "$position" },
                style = MaterialTheme.typography.labelMedium,
                color = if (state == "done") Sinapse.tokens.ok else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.width(28.dp),
            )
            Column(Modifier.weight(1f)) {
                Text(lesson.title, style = MaterialTheme.typography.bodyMedium, color = if (state == "done" || library.isWaiting(lesson)) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface)
                WaitingFor(lesson, library)
            }
            Spacer(Modifier.width(8.dp))
            Text("${lesson.minutes} min", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/** A aula em andamento mais recente. */
private fun resume(library: Library): Lesson? =
    library.lessons.filter { library.course[it.id]?.state == "doing" }.maxByOrNull { library.course[it.id]?.updatedAt ?: 0 }

/** As aulas, na ordem, em trechos: as etapas da trilha ou, fora dela, os assuntos. */
private fun sections(library: Library, lessons: List<Lesson>): List<Pair<String, List<Lesson>>> {
    val out = ArrayList<Pair<String, MutableList<Lesson>>>()
    for (lesson in lessons) {
        val title = library.plan.stageOf(lesson.id) ?: lesson.topic.ifBlank { "Geral" }
        if (out.lastOrNull()?.first != title) out += title to ArrayList()
        out.last().second += lesson
    }
    return out
}

@Composable
private fun StageTitle(title: String, lessons: List<Lesson>, library: Library) {
    val done = lessons.count { library.lessonState(it.id) == "done" }
    Row(Modifier.fillMaxWidth().padding(top = 12.dp, start = 4.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
        Text("$done de ${lessons.size}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** "Depois de: …", nas aulas que esperam por outra. */
@Composable
private fun WaitingFor(lesson: Lesson, library: Library, modifier: Modifier = Modifier) {
    if (!library.isWaiting(lesson)) return
    Text(
        "Depois de: ${library.missingBefore(lesson).joinToString(" · ") { it.title }}",
        style = MaterialTheme.typography.labelSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier,
    )
}

/** O aviso ao tocar numa aula que pede outras antes. */
@Composable
private fun BeforeDialog(lesson: Lesson, library: Library, onOpen: (String) -> Unit, onDismiss: () -> Unit) {
    val missing = library.missingBefore(lesson)
    val start = Daily.startFor(library, lesson)
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Antes desta aula") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("“${lesson.title}” usa o que você aprende em:")
                missing.forEach { Text("• ${it.title}") }
                if (missing.size > 1 || missing.none { it.id == start.id }) Text("Para chegar lá, comece por “${start.title}”.")
            }
        },
        confirmButton = { TextButton(onClick = { onOpen(start.id) }) { Text("Começar") } },
        dismissButton = { TextButton(onClick = { onOpen(lesson.id) }) { Text("Abrir mesmo assim") } },
    )
}

@Composable
private fun LessonRow(position: Int, lesson: Lesson, library: Library, isNext: Boolean, onClick: () -> Unit) {
    val progress = library.course[lesson.id]
    val shape = RoundedCornerShape(14.dp)
    Surface(
        onClick = onClick,
        shape = shape,
        color = glassFill(),
        border = if (isNext) BorderStroke(1.5.dp, MaterialTheme.colorScheme.primary) else glassBorder(),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    when (progress?.state) { "done" -> "✓"; "doing" -> "◐"; else -> "$position" },
                    style = MaterialTheme.typography.titleMedium,
                    color = when {
                        progress?.state == "done" -> Sinapse.tokens.ok
                        library.isWaiting(lesson) -> MaterialTheme.colorScheme.onSurfaceVariant
                        else -> MaterialTheme.colorScheme.primary
                    },
                    modifier = Modifier.widthIn(min = 24.dp),
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    lesson.title,
                    style = MaterialTheme.typography.titleSmall,
                    color = if (library.isWaiting(lesson)) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.weight(1f),
                )
            }
            WaitingFor(lesson, library, Modifier.padding(top = 6.dp))
            if (lesson.summary.isNotBlank()) Text(lesson.summary, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp))
            Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (isNext && progress?.state != "doing") Tag("Próxima", MaterialTheme.colorScheme.primaryContainer)
                Tag("⏱ ${lesson.minutes} min")
                if (lesson.level.isNotBlank()) Tag(lesson.level)
                Tag("${lesson.steps.size} passos")
                if (progress?.state == "doing") Tag("passo ${progress.step + 1}", MaterialTheme.colorScheme.primaryContainer)
            }
        }
    }
}

/** O HTML de um parágrafo da aula, ajustado para o TextView: tabelas viram linhas e blocos de código mantêm as quebras. */
internal fun lessonHtml(html: String): String =
    html.replace(Regex("(?s)<pre[^>]*>(.*?)</pre>")) { match ->
        "<br><tt>" + match.groupValues[1].replace(Regex("</?code[^>]*>"), "").trim().replace("\n", "<br>").replace("  ", "&nbsp;&nbsp;") + "</tt><br>"
    }
        .replace(Regex("</t[dh]>\\s*<t[dh][^>]*>"), " │ ")
        .replace(Regex("</tr>"), "<br>")
        .replace(Regex("</?(table|thead|tbody|tr|td|th)[^>]*>"), "")
        .replace(Regex("<span class=[\"']term[\"']>(.*?)</span>"), "<b><i>$1</i></b>")
        // O Html do Android não conhece <code>, só <tt>.
        .replace(Regex("<(/?)code[^>]*>"), "<$1tt>")

@Composable
fun LessonScreen(id: String, onBack: () -> Unit, onOpenLesson: (String) -> Unit, onOpenItem: (String) -> Unit, onOpenProject: (String) -> Unit) {
    val repository = LocalContext.current.repository
    val library by repository.library.collectAsStateWithLifecycle()
    val lesson = library.lesson(id)
    if (lesson == null) {
        Screen(title = "Aula", onBack = onBack) { padding -> EmptyState("🧭", "Aula não encontrada", "Ela pode ter sido apagada no workspace.", Modifier.padding(padding)) }
        return
    }
    val steps = lesson.steps
    var step by rememberSaveable(id) { mutableIntStateOf((library.course[id]?.step ?: 0).coerceIn(0, steps.size - 1)) }
    LaunchedEffect(id, step) {
        val saved = library.course[id]
        if (saved == null || saved.step != step || (step == steps.size - 1 && saved.done == 0L)) repository.lessonStep(id, step, steps.size)
    }
    // O palpite vale para o artigo e para os passos, e some ao sair da aula.
    var guess by rememberSaveable(id) { mutableIntStateOf(-1) }
    // Cada passo começa do alto, e não de onde o anterior parou.
    val scroll = rememberScrollState()
    LaunchedEffect(step) { scroll.scrollTo(0) }
    var article by remember { mutableStateOf(repository.settings.lessonArticle) }
    // O item 0 da lista do artigo é a abertura; o passo n é o item n + 1.
    val list = rememberLazyListState(if (step > 0) step + 1 else 0)
    val scope = rememberCoroutineScope()
    fun goTo(index: Int) {
        step = index.coerceIn(0, steps.size - 1)
        if (article) scope.launch { list.scrollToItem(step + 1) }
    }
    var showSteps by rememberSaveable { mutableStateOf(false) }
    if (showSteps) StepsSheet(steps, step, onPick = { goTo(it); showSteps = false }, onDismiss = { showSteps = false })
    val snackbar = remember { SnackbarHostState() }
    var confirmReset by remember { mutableStateOf(false) }
    if (confirmReset) {
        AlertDialog(
            onDismissRequest = { confirmReset = false },
            title = { Text("Recomeçar a aula") },
            text = { Text("O progresso e a conclusão de “${lesson.title}” voltam ao zero, aqui e no computador.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmReset = false
                    repository.resetLesson(id)
                    goTo(0)
                }) { Text("Recomeçar") }
            },
            dismissButton = { TextButton(onClick = { confirmReset = false }) { Text("Cancelar") } },
        )
    }

    Scaffold(
        contentWindowInsets = WindowInsets.navigationBars,
        containerColor = Color.Transparent,
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            LessonHeader(lesson, step, snackbar, onBack = onBack, onSteps = { showSteps = true }, onReset = { confirmReset = true }, article = article, onMode = {
                article = !article
                repository.settings.lessonArticle = article
                if (article) scope.launch { list.scrollToItem(if (step > 0) step + 1 else 0) }
            })
        },
    ) { padding ->
        if (article) {
            LessonArticle(lesson, library, list, Modifier.padding(padding), onStep = { step = it }, onGoTo = ::goTo, onBack = onBack, onOpenLesson = onOpenLesson, onOpenItem = onOpenItem, onOpenProject = onOpenProject, guess = guess, onGuess = { guess = it })
        } else Column(Modifier.fillMaxSize().padding(padding)) {
            Column(Modifier.weight(1f).verticalScroll(scroll).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                StepContent(lesson, step, library, onGoTo = { step = it }, onOpenLesson = onOpenLesson, guess = guess, onGuess = { guess = it })
                if (step == steps.size - 1) {
                    val next = Daily.nextAfter(library, lesson)
                    if (next != null) Button(shape = ControlShape, onClick = { onOpenLesson(next.id) }, modifier = Modifier.fillMaxWidth()) { Text("Próxima aula: ${next.title}") }
                    LessonReview(lesson)
                    LessonIdeas(lesson, library, onOpenProject)
                    LessonPracticeBox(lesson, library)
                    if (lesson.sourceItemId.isNotBlank() && library.item(lesson.sourceItemId) != null) {
                        OutlinedButton(shape = ControlShape, onClick = { onOpenItem(lesson.sourceItemId) }, modifier = Modifier.fillMaxWidth()) { Text("Abrir o estudo: ${lesson.sourceTitle}") }
                    }
                }
            }
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(shape = ControlShape, onClick = { step-- }, enabled = step > 0, modifier = Modifier.weight(1f).heightIn(min = 48.dp)) { Text("‹ Anterior") }
                val last = step == steps.size - 1
                Button(shape = ControlShape, onClick = { if (last) onBack() else step++ }, modifier = Modifier.weight(1.5f).heightIn(min = 48.dp)) { Text(if (last) "Concluir" else "Próximo ›") }
            }
        }
    }
}

internal fun chapterOf(step: JsonObject): Pair<String, Color> =
    CHAPTERS[step.str("chapter")]?.let { it.first to Color(it.second) } ?: ("Passo" to Color(0xFF8B8D98))

/** O topo da aula: o título inteiro (quebra em quantas linhas precisar) e onde você está. */
@Composable
private fun LessonHeader(lesson: Lesson, step: Int, snackbar: SnackbarHostState, onBack: () -> Unit, onSteps: () -> Unit, onReset: () -> Unit, article: Boolean, onMode: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().statusBarsPadding()) {
        // Modo foco: a aula ocupa a tela (sem as abas) e o andamento corre numa barra fina em degradê no topo.
        AuroraMeter((step + 1f) / lesson.steps.size)
        Row(Modifier.padding(horizontal = 4.dp)) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Voltar") }
            // 12 dp em cima e embaixo alinham a primeira linha com os botões de 48 dp.
            Text(lesson.title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f).padding(horizontal = 4.dp, vertical = 12.dp))
            SyncButton(snackbar)
            Box {
                IconButton(onClick = { menu = true }) { Icon(Icons.Outlined.MoreVert, "Mais opções") }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    DropdownMenuItem(text = { Text(if (article) "Ver em passos" else "Ler como artigo") }, onClick = { menu = false; onMode() })
                    DropdownMenuItem(text = { Text("Recomeçar a aula") }, onClick = { menu = false; onReset() })
                }
            }
        }
        // O andamento: um traço por passo, na cor do capítulo. Tocar abre a lista de todos.
        val (chapter, color) = chapterOf(lesson.steps[step])
        Column(
            Modifier.fillMaxWidth().clickable(onClickLabel = "Ver todos os passos", role = Role.Button, onClick = onSteps).padding(horizontal = 16.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                lesson.steps.forEachIndexed { index, s ->
                    val done = index <= step
                    Box(Modifier.weight(1f).height(5.dp).background(if (done) chapterOf(s).second else Sinapse.tokens.borderStrong, RoundedCornerShape(50)))
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Dot(color)
                Text("$chapter · passo ${step + 1} de ${lesson.steps.size}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f).padding(start = 8.dp))
                Text("Todos os passos", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Icon(Icons.Outlined.ExpandMore, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        HorizontalDivider(color = Sinapse.tokens.border)
    }
}

/** Todos os passos, com o título inteiro; tocar pula para ele. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun StepsSheet(steps: List<JsonObject>, current: Int, onPick: (Int) -> Unit, onDismiss: () -> Unit) {
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = Sinapse.tokens.bg) {
        LazyColumn(state = rememberLazyListState(maxOf(0, current - 2)), contentPadding = PaddingValues(start = 12.dp, end = 12.dp, bottom = 24.dp)) {
            itemsIndexed(steps) { index, s ->
                val (chapter, color) = chapterOf(s)
                Surface(
                    onClick = { onPick(index) },
                    shape = RoundedCornerShape(10.dp),
                    color = if (index == current) Sinapse.tokens.accentSoft else Color.Transparent,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(Modifier.heightIn(min = 52.dp).padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("${index + 1}", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(28.dp))
                        Column(Modifier.weight(1f)) {
                            Text(s.str("title"), style = MaterialTheme.typography.bodyMedium)
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Dot(color)
                                Text(chapter, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StepContent(lesson: Lesson, index: Int, library: Library, onGoTo: (Int) -> Unit, onOpenLesson: (String) -> Unit, guess: Int, onGuess: (Int) -> Unit) {
    val step = lesson.steps[index]
    if (index == 0) Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Tag("⏱ ${lesson.minutes} min")
        if (lesson.level.isNotBlank()) Tag(lesson.level)
        if (lesson.topic.isNotBlank()) Tag(lesson.topic)
    }
    Text(step.str("title"), style = MaterialTheme.typography.headlineSmall)
    // O diagrama animado do passo, como na versão de PC: os nós deslizam de um passo para o outro.
    if (lesson.steps.any { it.obj("scene") != null }) SceneStage(step.obj("scene"))
    step.strings("body").forEach { LessonProse(it) }

    if (index == 0 && lesson.goals.isNotEmpty()) {
        Section("Nesta aula") {
            Surface(shape = RoundedCornerShape(12.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
                Column {
                    lesson.goals.forEachIndexed { at, goal ->
                        if (at > 0) HorizontalDivider(color = Sinapse.tokens.border)
                        Row(
                            Modifier.fillMaxWidth().clickable(role = Role.Button) { onGoTo((goal.long("step").toInt()).coerceIn(0, lesson.steps.size - 1)) }.heightIn(min = 48.dp).padding(horizontal = 14.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(goal.str("text"), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                            Text("›", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
    }

    val before = lesson.requires.mapNotNull(library::lesson)
    if (index == 0 && before.isNotEmpty()) {
        Section("Antes desta aula") {
            before.forEach { other ->
                val done = library.lessonState(other.id) == "done"
                Row(
                    Modifier.fillMaxWidth().clickable(role = Role.Button) { onOpenLesson(other.id) }.heightIn(min = 48.dp).padding(horizontal = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(if (done) "✓" else "○", style = MaterialTheme.typography.titleMedium, color = if (done) Sinapse.tokens.ok else MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(28.dp))
                    Text(other.title, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                    Text(if (done) "vista" else "ver antes", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }

    if (index == 0) {
        WarmUp(lesson, library, onOpenLesson)
        GuessBox(lesson, guess, onGuess, onGoTo)
    }

    step.obj("callout")?.let { callout ->
        val (title, icon) = CALLOUTS[callout.str("kind")] ?: ("Nota" to "💡")
        Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.5f), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(12.dp)) {
                Text("$icon $title", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onPrimaryContainer)
                LessonProse(callout.str("text"), sizeSp = 15f, color = MaterialTheme.colorScheme.onPrimaryContainer)
            }
        }
    }

    val changes = step.strings("changes")
    if (changes.isNotEmpty()) {
        Section("O que mudou") {
            changes.forEach { change ->
                val color = when (change.firstOrNull()) { '+' -> Sinapse.tokens.ok; '−', '-' -> Sinapse.tokens.danger; else -> Sinapse.tokens.warn }
                Text(change, style = MaterialTheme.typography.bodyMedium, color = color)
            }
        }
    }

    Metrics(lesson, index)
    step.objects("more").forEachIndexed { at, part ->
        var open by rememberSaveable(lesson.id, index, at) { mutableStateOf(false) }
        TextButton(onClick = { open = !open }) { Text((if (open) "▾ " else "▸ Aprofundar: ") + (if (open) "Esconder" else part.str("title"))) }
        if (open) MorePart(part)
    }
    GuessAnswer(lesson, index, guess)
    step.obj("check")?.let { Check(it, key = "${lesson.id}-$index") }
}

/** Os números do sistema no passo, com a seta de melhora ou piora em relação ao passo anterior. */
@Composable
private fun Metrics(lesson: Lesson, index: Int) {
    val values = lesson.steps[index].obj("metrics") ?: return
    val previous = lesson.steps.getOrNull(index - 1)?.obj("metrics")
    val shown = lesson.metrics.filter { values[it.str("key")] != null && values[it.str("key")] !is JsonNull }
    if (shown.isEmpty()) return
    Section("Números") {
        shown.chunked(2).forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                row.forEach { metric ->
                    val key = metric.str("key")
                    val value = (values[key] as? JsonPrimitive)?.content.orEmpty()
                    val now = (values[key] as? JsonPrimitive)?.doubleOrNull
                    val before = (previous?.get(key) as? JsonPrimitive)?.doubleOrNull
                    val lowIsBetter = metric.str("better") != "high"
                    val arrow = if (now == null || before == null || now == before) "" else if (now < before) "↓" else "↑"
                    val good = now != null && before != null && ((now < before) == lowIsBetter)
                    Surface(shape = RoundedCornerShape(10.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.weight(1f)) {
                        Column(Modifier.padding(10.dp)) {
                            Text(metric.str("label"), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2)
                            Row(verticalAlignment = Alignment.Bottom) {
                                Text("$value ${metric.str("unit")}".trim(), style = MaterialTheme.typography.titleMedium)
                                if (arrow.isNotEmpty()) Text(" $arrow", style = MaterialTheme.typography.titleMedium, color = if (good) Sinapse.tokens.ok else Sinapse.tokens.danger)
                            }
                        }
                    }
                }
                if (row.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

/** O teste rápido: escolher uma opção mostra se acertou e o porquê. */
@Composable
internal fun Check(check: JsonObject, key: String) {
    // Salvo: no artigo, o teste sai da tela ao rolar e não pode esquecer a resposta.
    var picked by rememberSaveable(key) { mutableIntStateOf(-1) }
    val answer = check.long("answer").toInt()
    Section("Teste rápido") {
        HtmlText(lessonHtml(check.str("q")))
        check.arr("options").forEachIndexed { index, option ->
            val text = (option as? JsonPrimitive)?.content.orEmpty()
            val color = when {
                picked < 0 -> glassFill()
                index == answer -> Sinapse.tokens.ok.copy(alpha = 0.33f)
                index == picked -> Sinapse.tokens.danger.copy(alpha = 0.33f)
                else -> glassFill()
            }
            Surface(onClick = { if (picked < 0) picked = index }, shape = RoundedCornerShape(10.dp), color = color, modifier = Modifier.fillMaxWidth()) {
                // Texto simples: um TextView com links pegaria o toque da opção.
                Text(QuestionText.plain(text), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(12.dp))
            }
        }
        if (picked >= 0) {
            Text(if (picked == answer) "✓ Isso mesmo." else "✕ Não é essa.", style = MaterialTheme.typography.titleSmall, color = if (picked == answer) Sinapse.tokens.ok else Sinapse.tokens.danger)
            check.strings("wrong").getOrNull(picked)?.takeIf { it.isNotEmpty() }?.let { HtmlText(lessonHtml(it), sizeSp = 15f) }
            HtmlText(lessonHtml(check.str("why")), sizeSp = 15f)
        }
    }
}
