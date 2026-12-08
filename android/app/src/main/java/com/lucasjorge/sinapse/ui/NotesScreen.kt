package com.lucasjorge.sinapse.ui

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.lucasjorge.sinapse.data.Classifier
import com.lucasjorge.sinapse.data.Library
import com.lucasjorge.sinapse.data.Note
import com.lucasjorge.sinapse.data.normalizeText
import com.lucasjorge.sinapse.repository
import kotlinx.coroutines.launch

@Composable
fun NotesScreen(outer: PaddingValues, onOpen: (String) -> Unit, onSettings: () -> Unit) {
    val repository = LocalContext.current.repository
    val library by repository.library.collectAsStateWithLifecycle()
    var query by rememberSaveable { mutableStateOf("") }
    var area by rememberSaveable { mutableStateOf("") }
    val groups = remember(library, query, area) { groupNotes(library, query, area) }

    Screen(
        title = "Anotações",
        outer = outer,
        onSettings = onSettings,
        floating = {
            ExtendedFloatingActionButton(onClick = { onOpen("new") }, icon = { Icon(Icons.Outlined.Mic, null) }, text = { Text("Nova anotação") })
        },
    ) { padding ->
        LazyColumn(Modifier.fillMaxSize().padding(padding), contentPadding = PaddingValues(bottom = 96.dp)) {
            item {
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    placeholder = { Text("Buscar nas anotações e respostas") },
                    leadingIcon = { Icon(Icons.Outlined.Search, null) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                )
            }
            item {
                val used = library.notes.map { it.category }.toSet()
                LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    item { FilterChip(selected = area.isEmpty(), onClick = { area = "" }, label = { Text("Todas") }) }
                    items(library.categories.filter { it.id in used }) { c -> FilterChip(selected = area == c.id, onClick = { area = if (area == c.id) "" else c.id }, label = { Text("${c.icon} ${c.name}") }) }
                }
            }
            if (library.notes.isEmpty()) {
                item { EmptyState("🎙", "Nenhuma anotação", "Dite ou escreva uma ideia; ela vai para a aba Anotações da Sinapse no computador.", Modifier.height(360.dp)) }
            }
            groups.forEach { (category, notes) ->
                item(key = "h-${category.id}") {
                    Text(
                        "${category.icon} ${category.name} · ${notes.size}",
                        style = MaterialTheme.typography.titleSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 4.dp),
                    )
                }
                items(notes, key = { it.id }) { note -> NoteRow(note, onClick = { onOpen(note.id) }) }
            }
        }
    }
}

private fun groupNotes(library: Library, query: String, area: String): List<Pair<com.lucasjorge.sinapse.data.Category, List<Note>>> {
    val words = normalizeText(query).split(Regex("\\s+")).filter { it.isNotEmpty() }
    val notes = library.notes.filter { note ->
        (area.isEmpty() || note.category == area) &&
            (words.isEmpty() || normalizeText("${note.text} ${library.category(note.category).name} ${note.subcategories.joinToString(" ")} ${note.replies.joinToString(" ") { "${it.question} ${it.text}" }}").let { hay -> words.all { hay.contains(it) } })
    }
    val known = library.categories.map { it.id }.toSet()
    val byCategory = notes.groupBy { if (it.category in known) it.category else com.lucasjorge.sinapse.data.FALLBACK_CATEGORY }
    return library.categories.filter { it.id in byCategory }.map { it to byCategory.getValue(it.id).sortedByDescending { n -> n.createdAt } }
}

@Composable
private fun NoteRow(note: Note, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(14.dp),
        color = glassFill(), border = glassBorder(),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
    ) {
        Column(Modifier.padding(14.dp)) {
            Text(note.text.ifBlank { "(vazia)" }, style = MaterialTheme.typography.bodyMedium, maxLines = 6, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "${if (note.source == "typed") "⌨" else "🎙"} ${formatDateTime(note.createdAt)}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                note.subcategories.take(2).forEach { Tag(it) }
                if (note.replies.isNotEmpty()) Tag("✨ ${note.replies.size}", MaterialTheme.colorScheme.primaryContainer)
            }
        }
    }
}

/** appendSpeech da extensão: espaço entre os trechos e maiúscula no começo de frase. */
fun appendSpeech(text: String, chunk: String): String {
    val piece = chunk.trim()
    if (piece.isEmpty()) return text
    val sentence = text.isBlank() || Regex("[.!?…:]\\s*$").containsMatchIn(text) || Regex("\\n\\s*$").containsMatchIn(text)
    val cased = if (sentence) piece.replaceFirstChar { it.titlecase(java.util.Locale("pt", "BR")) } else piece
    return if (text.isEmpty() || text.last().isWhitespace()) text + cased else "$text $cased"
}

@Composable
fun NoteEditorScreen(id: String, initialText: String, onDone: () -> Unit) {
    val context = LocalContext.current
    val repository = context.repository
    val library by repository.library.collectAsStateWithLifecycle()
    val existing = if (id == "new") null else library.note(id)
    var noteId by rememberSaveable { mutableStateOf(if (id == "new") "" else id) }
    var text by rememberSaveable { mutableStateOf(existing?.text ?: initialText) }
    var dictated by rememberSaveable { mutableStateOf(false) }
    // null: a área sugerida pelo texto; senão, a escolhida (fica fixa, como na extensão).
    var chosen by rememberSaveable { mutableStateOf(existing?.takeIf { it.categorySource == "user" }?.category) }
    var areaMenu by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val suggested = remember(text, library.categories) { Classifier.classify(text, library.categories).first }
    val area = library.category(chosen ?: suggested)

    val speech = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            val heard = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull().orEmpty()
            if (heard.isNotBlank()) {
                text = appendSpeech(text, heard)
                dictated = true
            }
        }
    }
    fun listen() {
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "pt-BR")
            .putExtra(RecognizerIntent.EXTRA_PROMPT, "Fale a anotação")
        try {
            speech.launch(intent)
        } catch (_: ActivityNotFoundException) {
            scope.launch { snackbar.showSnackbar("Este aparelho não tem reconhecimento de voz. Use o microfone do teclado.") }
        }
    }
    // Nota nova aberta pela aba (sem texto compartilhado): já começa ouvindo, como a janela do atalho no computador.
    var listenedOnOpen by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        if (id == "new" && initialText.isBlank() && !listenedOnOpen) {
            listenedOnOpen = true
            listen()
        }
    }

    fun save() {
        val clean = text.trim()
        when {
            noteId.isEmpty() && clean.isNotEmpty() -> noteId = repository.createNote(clean, if (dictated) "voice" else "typed", chosen)
            noteId.isNotEmpty() && existing != null && (clean != existing.text || (chosen != null && chosen != existing.category)) ->
                repository.updateNote(noteId, clean, chosen)
        }
    }
    fun finish() {
        save()
        onDone()
    }
    BackHandler { finish() }

    Screen(
        title = if (id == "new") "Nova anotação" else "Anotação",
        onBack = { finish() },
        snackbar = snackbar,
        actions = {
            if (existing != null) IconButton(onClick = { confirmDelete = true }) { Icon(Icons.Outlined.Delete, "Excluir") }
        },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).imePadding().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedTextField(
                value = text,
                onValueChange = { text = it },
                modifier = Modifier.fillMaxWidth().heightIn(min = 200.dp),
                placeholder = { Text("O que você quer lembrar de estudar?") },
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                FilledTonalButton(shape = ControlShape, onClick = { listen() }) {
                    Icon(Icons.Outlined.Mic, null)
                    Text("  Ditar")
                }
                Surface(onClick = { areaMenu = true }, shape = RoundedCornerShape(50), color = parseColor(area.color).copy(alpha = 0.16f)) {
                    Text(
                        "${area.icon} ${area.name}${if (chosen == null) " (sugerida)" else ""} ▾",
                        style = MaterialTheme.typography.labelMedium,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                    )
                    DropdownMenu(expanded = areaMenu, onDismissRequest = { areaMenu = false }) {
                        DropdownMenuItem(text = { Text("✨ Sugerir pelo texto") }, onClick = { chosen = null; areaMenu = false })
                        library.categories.forEach { c -> DropdownMenuItem(text = { Text("${c.icon} ${c.name}") }, onClick = { chosen = c.id; areaMenu = false }) }
                    }
                }
            }
            Button(shape = ControlShape, onClick = { finish() }, enabled = text.isNotBlank(), modifier = Modifier.fillMaxWidth()) { Text("Salvar") }

            existing?.let { note ->
                Text("Criada em ${formatDateTime(note.createdAt)} · ${if (note.source == "typed") "digitada" else "ditada"}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (note.replies.isNotEmpty()) {
                    HorizontalDivider()
                    Text("✨ Respostas da IA", style = MaterialTheme.typography.titleSmall)
                    note.replies.forEach { reply ->
                        Surface(shape = RoundedCornerShape(12.dp), color = glassFill(), border = glassBorder(), modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(12.dp)) {
                                val who = when (reply.provider) { "claude" -> "Claude"; "chatgpt" -> "ChatGPT"; else -> "IA" }
                                Text("$who · ${formatDateTime(reply.createdAt)}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                                if (reply.question.isNotBlank()) Text("“${reply.question}”", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(vertical = 4.dp))
                                MarkdownText(reply.text, sizeSp = 14f)
                            }
                        }
                    }
                }
            }
        }
    }

    if (confirmDelete && existing != null) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("Excluir a anotação?") },
            text = { Text("Ela também sai do computador na próxima sincronização.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = false
                    val backup = existing.json
                    repository.deleteNote(existing.id)
                    noteId = ""
                    text = ""
                    scope.launch {
                        val undo = snackbar.showSnackbar("Anotação excluída.", actionLabel = "Desfazer")
                        if (undo == SnackbarResult.ActionPerformed) {
                            repository.restoreNote(backup)
                            noteId = existing.id
                            text = existing.text
                        } else {
                            onDone()
                        }
                    }
                }) { Text("Excluir") }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Cancelar") } },
        )
    }
}
