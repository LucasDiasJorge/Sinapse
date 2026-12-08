package com.lucasjorge.sinapse.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.PrimaryScrollableTabRow
import androidx.compose.material3.Slider
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.border
import androidx.compose.foundation.background
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.lucasjorge.sinapse.data.Item
import com.lucasjorge.sinapse.data.Library
import com.lucasjorge.sinapse.data.STATUSES
import com.lucasjorge.sinapse.data.arr
import com.lucasjorge.sinapse.data.bool
import com.lucasjorge.sinapse.data.double
import com.lucasjorge.sinapse.data.dueCards
import com.lucasjorge.sinapse.data.long
import com.lucasjorge.sinapse.data.obj
import com.lucasjorge.sinapse.data.objects
import com.lucasjorge.sinapse.data.str
import com.lucasjorge.sinapse.data.typeOf
import com.lucasjorge.sinapse.repository
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
fun ItemScreen(id: String, onBack: () -> Unit, onReview: (String) -> Unit, onLesson: (String) -> Unit) {
    val repository = LocalContext.current.repository
    val library by repository.library.collectAsStateWithLifecycle()
    val item = library.item(id)
    if (item == null) {
        Screen(title = "Estudo", onBack = onBack) { padding -> EmptyState("🔍", "Estudo não encontrado", "Ele pode ter sido excluído em outra máquina.", Modifier.padding(padding)) }
        return
    }
    val tabs = buildList {
        add("Estudo")
        add("Notas")
        if (item.summary.isNotBlank()) add("Resumo")
        if (item.materials.any { it.kind == "summary" }) add("Materiais")
        if (item.hasText) add("Texto")
    }
    var tab by rememberSaveable { mutableIntStateOf(0) }
    val current = tabs.getOrElse(tab) { tabs[0] }

    Screen(
        title = typeOf(item.type).label,
        onBack = onBack,
        actions = {
            IconButton(onClick = { repository.toggleImportant(id) }) {
                if (item.important) Icon(Icons.Filled.Star, "Tirar de importantes", tint = Sinapse.tokens.star) else Icon(Icons.Outlined.StarOutline, "Marcar como importante")
            }
        },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            PrimaryScrollableTabRow(selectedTabIndex = tabs.indexOf(current), edgePadding = 12.dp, containerColor = androidx.compose.ui.graphics.Color.Transparent) {
                tabs.forEachIndexed { index, label -> Tab(selected = current == label, onClick = { tab = index }, text = { Text(label) }) }
            }
            when (current) {
                "Estudo" -> Overview(item, library, onReview, onLesson)
                "Notas" -> NotesTab(item)
                "Resumo" -> Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp)) { MarkdownText(item.summary) }
                "Materiais" -> MaterialsTab(item)
                "Texto" -> CapturedText(item)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
private fun Overview(item: Item, library: Library, onReview: (String) -> Unit, onLesson: (String) -> Unit) {
    val context = LocalContext.current
    val repository = context.repository
    var categoryMenu by remember { mutableStateOf(false) }
    Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Text(item.title, style = MaterialTheme.typography.headlineSmall)
        val origin = listOf(item.author, item.siteName.ifEmpty { item.domain }, item.fileName).filter { it.isNotBlank() }.joinToString(" · ")
        if (origin.isNotEmpty()) Text(origin, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Surface(onClick = { categoryMenu = true }, shape = RoundedCornerShape(50), color = parseColor(library.category(item.category).color).copy(alpha = 0.16f)) {
                Text("${library.category(item.category).icon} ${library.category(item.category).name} ▾", style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp))
                DropdownMenu(expanded = categoryMenu, onDismissRequest = { categoryMenu = false }) {
                    library.categories.forEach { c -> DropdownMenuItem(text = { Text("${c.icon} ${c.name}") }, onClick = { repository.setCategory(item.id, c.id); categoryMenu = false }) }
                }
            }
            item.subcategories.forEach { Tag(it) }
            if (item.estimatedMinutes > 0) Tag("⏱ ${formatMinutes(item.estimatedMinutes)}")
            if (item.pages > 0) Tag("${item.pages} págs.")
        }

        if (item.url.isNotBlank()) {
            FilledTonalButton(shape = ControlShape, onClick = {
                // Como na extensão: abrir o original marca openedAt, sem contar como edição.
                repository.markOpened(item.id)
                openUrl(context, item.url)
            }) {
                Icon(Icons.AutoMirrored.Outlined.OpenInNew, null)
                Text(if (item.youtubeId.isNotEmpty()) "  Abrir no YouTube" else "  Abrir o original", modifier = Modifier.padding(start = 4.dp))
            }
        }

        Section("Status") {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                STATUSES.forEach { s -> FilterChip(selected = item.status == s.id, onClick = { repository.setStatus(item.id, s.id) }, label = { Text("${s.icon} ${s.label}") }) }
            }
            if (item.status == "done" && item.reviewAt > 0) {
                Text("Revisão ${relativeDay(item.reviewAt)}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }

        Section("Progresso") {
            var percent by remember(item.id, item.percent) { mutableFloatStateOf(item.percent.toFloat()) }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Slider(
                    value = percent,
                    onValueChange = { percent = it },
                    onValueChangeFinished = { repository.setPercent(item.id, percent.toInt()) },
                    valueRange = 0f..100f,
                    steps = 19,
                    modifier = Modifier.weight(1f),
                    // O trilho e o botão do PC: barra fina de --chip com o destaque e um círculo, sem os tiques do Material.
                    thumb = {
                        androidx.compose.foundation.layout.Box(
                            Modifier.size(20.dp)
                                .background(Sinapse.tokens.accent, androidx.compose.foundation.shape.CircleShape)
                                .border(2.dp, Sinapse.tokens.bgElev.copy(alpha = 1f), androidx.compose.foundation.shape.CircleShape),
                        )
                    },
                    track = { SinapseProgress(percent / 100f, Modifier.fillMaxWidth(), height = 6.dp) },
                )
                Text("${percent.toInt()}%", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(start = 12.dp))
            }
            if (item.page > 0) Text("Parou na página ${item.page}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }

        item.aiScore?.let { score ->
            Section("🎯 Nota da IA: $score/10") {
                if (item.aiReason.isNotBlank()) Text(item.aiReason, style = MaterialTheme.typography.bodyMedium)
            }
        }

        if (item.description.isNotBlank()) Section("Descrição") { Text(item.description, style = MaterialTheme.typography.bodyMedium) }

        val decks = item.decks
        if (decks.isNotEmpty()) {
            val due = dueCards(listOf(item)).size
            Section("🃏 Flashcards") {
                Text("${decks.sumOf { it.cards.size }} cartão(ões) · $due para revisar agora", style = MaterialTheme.typography.bodyMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(shape = ControlShape, onClick = { onReview(item.id) }, enabled = decks.any { it.cards.isNotEmpty() }) { Text(if (due > 0) "Revisar $due" else "Revisar todos") }
                }
            }
        }

        val lessons = library.lessons.filter { it.sourceItemId == item.id }
        if (lessons.isNotEmpty()) {
            Section("🧭 Aulas deste estudo") {
                lessons.forEach { lesson ->
                    OutlinedButton(shape = ControlShape, onClick = { onLesson(lesson.id) }, modifier = Modifier.fillMaxWidth()) { Text(lesson.title) }
                }
            }
        }

        if (item.lessons.isNotEmpty()) {
            Section("Aulas do curso (${item.lessons.count { it.bool("done") }}/${item.lessons.size})") {
                item.lessons.forEach { lesson ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = lesson.bool("done"), onCheckedChange = { repository.toggleLesson(item.id, lesson.str("id")) })
                        Text(lesson.str("title"), style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
        }

        if (item.highlights.isNotEmpty()) {
            Section("Destaques") {
                item.highlights.forEach { highlight ->
                    Surface(shape = RoundedCornerShape(8.dp), color = Sinapse.tokens.star.copy(alpha = 0.2f), modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(10.dp)) {
                            Text(highlight.str("text"), style = MaterialTheme.typography.bodyMedium)
                            val page = highlight.long("page")
                            if (page > 0) Text("p. $page", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
fun Section(title: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(title, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        content()
    }
}

fun formatMinutes(minutes: Int): String = when {
    minutes < 60 -> "$minutes min"
    minutes % 60 == 0 -> "${minutes / 60} h"
    else -> "${minutes / 60} h ${minutes % 60} min"
}

@Composable
private fun NotesTab(item: Item) {
    val repository = LocalContext.current.repository
    var editing by remember { mutableStateOf(false) }
    var draft by remember(item.id) { mutableStateOf(item.notes) }
    if (editing) {
        Column(Modifier.fillMaxSize().padding(16.dp)) {
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it },
                modifier = Modifier.fillMaxWidth().weight(1f),
                label = { Text("Notas (Markdown)") },
            )
            Row(Modifier.padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(shape = ControlShape, onClick = { repository.setNotes(item.id, draft); editing = false }) { Text("Salvar") }
                TextButton(onClick = { draft = item.notes; editing = false }) { Text("Cancelar") }
            }
        }
        return
    }
    Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp)) {
        FilledTonalButton(shape = ControlShape, onClick = { draft = item.notes; editing = true }) {
            Icon(Icons.Outlined.Edit, null)
            Text("  Editar notas")
        }
        Spacer(Modifier.height(12.dp))
        if (item.notes.isBlank()) Text("Sem notas ainda.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        else MarkdownText(item.notes)
    }
}

@Composable
private fun MaterialsTab(item: Item) {
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        items(item.materials.filter { it.kind == "summary" }, key = { it.id }) { material ->
            Column {
                Text("📝 ${material.title.ifBlank { "Resumo" }}", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(6.dp))
                MarkdownText(material.text)
                HorizontalDivider(Modifier.padding(top = 12.dp))
            }
        }
    }
}

/** O texto capturado: artigo (HTML), transcrição do vídeo ou o texto do PDF, em blocos de páginas. */
@Composable
private fun CapturedText(item: Item) {
    val repository = LocalContext.current.repository
    var content by remember(item.id) { mutableStateOf<JsonObject?>(null) }
    var loading by remember(item.id) { mutableStateOf(true) }
    LaunchedEffect(item.id) {
        content = repository.content(item.id)
        loading = false
    }
    when {
        loading -> Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
            CircularProgressIndicator()
            Text("Baixando o texto…", modifier = Modifier.padding(top = 12.dp))
        }
        content == null -> EmptyState("📄", "Texto indisponível", "O texto deste estudo não está no workspace (a opção de enviar os textos pode estar desligada no computador) ou não deu para baixar agora.")
        else -> {
            val data = content!!
            val article = data.obj("article")
            val transcript = data.obj("transcript")
            val pdf = data.obj("pdfText")
            when {
                article != null && article.str("html").isNotBlank() -> ArticleView(article.str("html"), Modifier.fillMaxSize())
                transcript != null -> Transcript(transcript)
                pdf != null -> PdfText(pdf, item.page)
                else -> EmptyState("📄", "Sem texto", "Este estudo não tem texto capturado.")
            }
        }
    }
}

@Composable
private fun Transcript(transcript: JsonObject) {
    val segments = transcript.objects("segments")
    // Junta os trechos em parágrafos de ~1 minuto, com o tempo no começo.
    val paragraphs = remember(segments) {
        val out = mutableListOf<Pair<Double, String>>()
        var start = -1.0
        val text = StringBuilder()
        for (segment in segments) {
            val at = segment.double("s")
            if (start < 0) start = at
            text.append(segment.str("t")).append(' ')
            if (at - start >= 60) {
                out += start to text.toString().trim()
                text.clear()
                start = -1.0
            }
        }
        if (text.isNotBlank()) out += maxOf(0.0, start) to text.toString().trim()
        out
    }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Text(transcript.str("label", "Transcrição"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        items(paragraphs) { (at, text) ->
            Column {
                Text(timestamp(at), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                Text(text, style = MaterialTheme.typography.bodyLarge)
            }
        }
    }
}

private fun timestamp(seconds: Double): String {
    val total = seconds.toInt()
    return if (total >= 3600) "%d:%02d:%02d".format(total / 3600, total / 60 % 60, total % 60) else "%d:%02d".format(total / 60, total % 60)
}

@Composable
private fun PdfText(pdf: JsonObject, savedPage: Int) {
    val pages = remember(pdf) { pdf.arr("pages").map { (it as? JsonPrimitive)?.content.orEmpty() } }
    val blockSize = 10
    val blocks = maxOf(1, (pages.size + blockSize - 1) / blockSize)
    var block by rememberSaveable { mutableIntStateOf(((savedPage - 1).coerceAtLeast(0) / blockSize).coerceIn(0, blocks - 1)) }
    var jump by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = { block-- }, enabled = block > 0) { Text("‹ Anteriores") }
            TextButton(onClick = { jump = true }, modifier = Modifier.weight(1f)) {
                Text("Págs. ${block * blockSize + 1}–${minOf(pages.size, (block + 1) * blockSize)} de ${pages.size}")
            }
            TextButton(onClick = { block++ }, enabled = block < blocks - 1) { Text("Próximas ›") }
        }
        HorizontalDivider()
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            val start = block * blockSize
            items((start until minOf(pages.size, start + blockSize)).toList(), key = { it }) { index ->
                Column {
                    Text("p. ${index + 1}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                    // O texto do PDF vem com uma quebra por linha da página: junta as linhas do mesmo parágrafo.
                    val text = pages[index].replace(Regex("(?<![.!?:])\\n(?=\\p{Ll})"), " ")
                    Text(text.ifBlank { "(página sem texto)" }, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.heightIn(min = 24.dp))
                }
            }
        }
    }
    if (jump) {
        var value by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { jump = false },
            title = { Text("Ir para a página") },
            text = { OutlinedTextField(value, { value = it.filter(Char::isDigit) }, singleLine = true, label = { Text("1 a ${pages.size}") }) },
            confirmButton = {
                TextButton(onClick = {
                    value.toIntOrNull()?.let { block = ((it - 1).coerceIn(0, pages.size - 1)) / blockSize }
                    jump = false
                }) { Text("Ir") }
            },
            dismissButton = { TextButton(onClick = { jump = false }) { Text("Cancelar") } },
        )
    }
}
