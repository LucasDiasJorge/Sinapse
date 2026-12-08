package com.lucasjorge.sinapse.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.lucasjorge.sinapse.data.Classifier
import com.lucasjorge.sinapse.data.LinkMeta
import com.lucasjorge.sinapse.data.Share
import com.lucasjorge.sinapse.data.Shared
import com.lucasjorge.sinapse.repository

/** Os tipos de estudo da extensão (taxonomy.js), na mesma ordem. */
private val ITEM_TYPES = listOf(
    "video" to "🎬 Vídeo", "article" to "📄 Artigo", "course" to "🎓 Curso", "docs" to "📚 Documentação", "repo" to "💻 Repositório",
    "paper" to "📑 Paper / PDF", "book" to "📖 Livro", "podcast" to "🎧 Podcast / áudio", "other" to "🔗 Outro",
)

/**
 * Um link ou PDF compartilhado de outro app vira um estudo, com a área sugerida pelo classificador. O título vem do
 * próprio compartilhamento ou da página (oEmbed no YouTube); dá para corrigir antes de salvar. onSaved: o id do estudo.
 * onAsNote: guardar o texto como anotação, como antes.
 */
@Composable
fun ShareScreen(shared: Shared, onSaved: (String) -> Unit, onAsNote: (String) -> Unit, onCancel: () -> Unit) {
    val context = LocalContext.current
    val repository = context.repository
    val library by repository.library.collectAsStateWithLifecycle()
    val link = shared as? Shared.Link
    val pdf = shared as? Shared.Pdf
    val url = link?.url.orEmpty()
    val existing = remember(url, library.items.size) { if (url.isEmpty()) null else repository.itemByUrl(url) }

    var title by rememberSaveable { mutableStateOf(link?.subject?.let { Share.cleanTitle(it) }.orEmpty()) }
    var notes by rememberSaveable { mutableStateOf(link?.extra.orEmpty()) }
    var type by rememberSaveable { mutableStateOf(if (link != null) Share.typeOf(url) else "paper") }
    var chosen by rememberSaveable { mutableStateOf<String?>(null) }
    var pages by rememberSaveable { mutableStateOf(0) }
    var loading by remember { mutableStateOf(true) }
    var meta by remember { mutableStateOf(LinkMeta()) }
    var typeMenu by remember { mutableStateOf(false) }
    var areaMenu by remember { mutableStateOf(false) }

    LaunchedEffect(shared) {
        if (link != null) {
            meta = Share.fetchMeta(url)
            // O título da página costuma ser melhor que o assunto do compartilhamento (que às vezes é o próprio link).
            if (title.isBlank() || title.startsWith("http") || (meta.title.isNotBlank() && title.length < 8)) title = Share.cleanTitle(meta.title, meta.siteName).ifBlank { title }
            if (title.isBlank()) title = url
        } else if (pdf != null) {
            val info = Share.pdfInfo(context, pdf.uri)
            pages = info.pages
            if (title.isBlank()) title = Share.titleFromFile(info.name)
            if (info.pages >= 100) type = "book"
            if (notes.isBlank()) notes = "PDF compartilhado do celular: ${info.name}${if (info.pages > 0) " (${info.pages} páginas)" else ""}. Anexe o arquivo no computador para ler e criar a aula."
        }
        loading = false
    }

    val suggested = remember(title, meta, library.categories) { Classifier.classify(listOf(title, meta.description).joinToString("\n"), library.categories).first }
    val area = library.category(chosen ?: suggested)

    fun save() {
        val id = repository.createStudy(title.trim().ifEmpty { url }, url, type, meta, notes.trim(), chosen, pages)
        repository.pushIfPending()
        onSaved(id)
    }
    BackHandler { onCancel() }

    Screen(title = if (pdf != null) "PDF para a biblioteca" else "Link para a biblioteca", onBack = onCancel) { padding ->
        Column(
            Modifier.fillMaxSize().padding(padding).imePadding().verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (existing != null) {
                Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.primary.copy(alpha = 0.12f)) {
                    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Este link já está na biblioteca", style = MaterialTheme.typography.titleSmall)
                        Text(existing.title, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Button(onClick = { onSaved(existing.id) }, shape = ControlShape) { Text("Abrir o estudo") }
                    }
                }
                return@Column
            }
            if (url.isNotEmpty()) Text(url, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (loading) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                    Text(if (pdf != null) "Lendo o PDF…" else "Buscando o título da página…", style = MaterialTheme.typography.bodySmall)
                }
            }
            OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Título") }, modifier = Modifier.fillMaxWidth())
            if (meta.description.isNotBlank()) Text(meta.description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 4, overflow = TextOverflow.Ellipsis)
            if (meta.author.isNotBlank()) Text("Por ${meta.author}", style = MaterialTheme.typography.labelMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Surface(onClick = { typeMenu = true }, shape = RoundedCornerShape(50), color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.7f)) {
                    Text("${ITEM_TYPES.firstOrNull { it.first == type }?.second ?: type} ▾", style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
                    DropdownMenu(expanded = typeMenu, onDismissRequest = { typeMenu = false }) {
                        ITEM_TYPES.forEach { (id, label) -> DropdownMenuItem(text = { Text(label) }, onClick = { type = id; typeMenu = false }) }
                    }
                }
                Surface(onClick = { areaMenu = true }, shape = RoundedCornerShape(50), color = parseColor(area.color).copy(alpha = 0.16f)) {
                    Text("${area.icon} ${area.name}${if (chosen == null) " (sugerida)" else ""} ▾", style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
                    DropdownMenu(expanded = areaMenu, onDismissRequest = { areaMenu = false }) {
                        DropdownMenuItem(text = { Text("✨ Sugerir pelo título") }, onClick = { chosen = null; areaMenu = false })
                        library.categories.forEach { c -> DropdownMenuItem(text = { Text("${c.icon} ${c.name}") }, onClick = { chosen = c.id; areaMenu = false }) }
                    }
                }
            }
            OutlinedTextField(value = notes, onValueChange = { notes = it }, label = { Text("Notas (opcional)") }, modifier = Modifier.fillMaxWidth(), minLines = 2)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { save() }, enabled = !loading || title.isNotBlank(), shape = ControlShape) { Text("Salvar estudo") }
                if (link != null) OutlinedButton(onClick = { onAsNote(listOf(title, url, notes).filter { it.isNotBlank() }.distinct().joinToString("\n")) }, shape = ControlShape) { Text("Salvar como anotação") }
            }
            Text(
                if (pdf != null) "O PDF fica no celular: o estudo leva o título, as páginas e a área. No computador, anexe o arquivo ao estudo para ler, extrair o texto e criar a aula."
                else "No computador, a Sinapse busca o texto (artigo ou transcrição) quando você abrir o estudo.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
