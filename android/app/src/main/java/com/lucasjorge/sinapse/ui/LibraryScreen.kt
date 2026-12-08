package com.lucasjorge.sinapse.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Sort
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.lucasjorge.sinapse.data.Item
import com.lucasjorge.sinapse.data.Library
import com.lucasjorge.sinapse.data.STATUSES
import com.lucasjorge.sinapse.data.normalizeText
import com.lucasjorge.sinapse.data.statusOf
import com.lucasjorge.sinapse.data.typeOf
import com.lucasjorge.sinapse.repository

private val SORTS = listOf("priority" to "Prioridade", "recent" to "Mais recentes", "opened" to "Abertos por último", "title" to "Título")

@Composable
fun LibraryScreen(outer: PaddingValues, onOpen: (String) -> Unit, onSettings: () -> Unit) {
    val repository = LocalContext.current.repository
    val library by repository.library.collectAsStateWithLifecycle()
    var query by rememberSaveable { mutableStateOf("") }
    var status by rememberSaveable { mutableStateOf("active") }
    var category by rememberSaveable { mutableStateOf("") }
    var sort by rememberSaveable { mutableStateOf("priority") }
    var sortMenu by remember { mutableStateOf(false) }

    // O texto de busca de cada estudo, já normalizado: refeito só quando a biblioteca muda, não a cada letra digitada.
    val index = remember(library) { searchIndex(library) }
    val shown = remember(library, index, query, status, category, sort) { filterItems(library, index, query, status, category, sort) }
    val counts = remember(library) {
        Triple(library.items.count { it.status == "doing" }, com.lucasjorge.sinapse.data.dueCards(library.items).size, library.lessons.size)
    }
    val categories = remember(library) {
        val used = library.items.mapTo(HashSet()) { it.category }
        library.categories.filter { it.id in used }
    }

    Screen(
        title = "Biblioteca",
        outer = outer,
        onSettings = onSettings,
        actions = {
            IconButton(onClick = { sortMenu = true }) { Icon(Icons.AutoMirrored.Filled.Sort, "Ordenar") }
            DropdownMenu(expanded = sortMenu, onDismissRequest = { sortMenu = false }) {
                SORTS.forEach { (id, label) ->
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
                    placeholder = { Text("Buscar nos estudos") },
                    leadingIcon = { Icon(Icons.Outlined.Search, null) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    colors = androidx.compose.material3.OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = glassFill(true), unfocusedContainerColor = glassFill(),
                        unfocusedBorderColor = MaterialTheme.colorScheme.outlineVariant, focusedBorderColor = MaterialTheme.colorScheme.primary,
                    ),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                )
            }
            item {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    StatTile("📖", counts.first, "Estudando", Modifier.weight(1f))
                    StatTile("🃏", counts.second, "Revisar", Modifier.weight(1f))
                    StatTile("🧭", counts.third, "Aulas", Modifier.weight(1f))
                }
            }
            item {
                val filters = listOf("active" to "Ativos", "important" to "★ Importantes", "all" to "Todos") + STATUSES.map { it.id to "${it.icon} ${it.label}" }
                LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(filters) { (id, label) -> FilterChip(selected = status == id, onClick = { status = id }, label = { Text(label) }) }
                }
            }
            item {
                LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    item { FilterChip(selected = category.isEmpty(), onClick = { category = "" }, label = { Text("Todas as áreas") }) }
                    items(categories) { c -> FilterChip(selected = category == c.id, onClick = { category = if (category == c.id) "" else c.id }, label = { Text("${c.icon} ${c.name}") }) }
                }
            }
            item {
                Text(
                    "${shown.size} estudo(s)",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
            if (library.items.isEmpty()) {
                item {
                    EmptyState(
                        "📚",
                        "Nada aqui ainda",
                        if (repository.isConfigured) "Toque na nuvem, no topo, para trazer a biblioteca do workspace." else "Configure o repositório para trazer a biblioteca.",
                        Modifier.height(360.dp),
                    )
                }
            }
            items(shown, key = { it.id }) { item -> ItemRow(item, library, onClick = { onOpen(item.id) }) }
        }
    }
}

private fun searchIndex(library: Library): Map<String, String> =
    library.items.associate { item ->
        item.id to normalizeText("${item.title} ${item.description} ${item.author} ${item.siteName} ${item.subcategories.joinToString(" ")} ${library.category(item.category).name}")
    }

private fun filterItems(library: Library, index: Map<String, String>, query: String, status: String, category: String, sort: String): List<Item> {
    val words = normalizeText(query).split(Regex("\\s+")).filter { it.isNotEmpty() }
    val filtered = library.items.filter { item ->
        val statusOk = when (status) {
            "active" -> item.status == "todo" || item.status == "doing"
            "important" -> item.important && item.status != "discarded"
            "all" -> true
            else -> item.status == status
        }
        val categoryOk = category.isEmpty() || item.category == category
        val textOk = words.isEmpty() || index[item.id].orEmpty().let { hay -> words.all { hay.contains(it) } }
        statusOk && categoryOk && textOk
    }
    return when (sort) {
        "recent" -> filtered.sortedByDescending { it.createdAt }
        "opened" -> filtered.sortedByDescending { maxOf(it.openedAt, it.updatedAt) }
        "title" -> filtered.sortedBy { normalizeText(it.title) }
        // Em andamento primeiro; depois importantes, nota da IA e os mais novos.
        else -> filtered.sortedWith(
            compareByDescending<Item> { it.status == "doing" }
                .thenByDescending { it.important }
                .thenByDescending { it.aiScore ?: -1 }
                .thenByDescending { it.createdAt },
        )
    }
}

@Composable
fun ItemRow(item: Item, library: Library, onClick: () -> Unit) {
    val type = typeOf(item.type)
    val status = statusOf(item.status)
    val stripe = parseColor(library.category(item.category).color).copy(alpha = 0.85f)
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(12.dp),
        color = glassFill(), border = glassBorder(),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
    ) {
        Column(Modifier.drawBehind { drawRect(stripe, size = Size(4.dp.toPx(), size.height)) }.padding(start = 18.dp, top = 14.dp, end = 14.dp, bottom = 14.dp)) {
            Row(verticalAlignment = Alignment.Top) {
                Text(type.icon, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(end = 10.dp))
                Column(Modifier.weight(1f)) {
                    Text(item.title, style = MaterialTheme.typography.titleSmall, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    val origin = listOf(item.author, item.siteName.ifEmpty { item.domain }).filter { it.isNotBlank() }.joinToString(" · ")
                    if (origin.isNotEmpty()) Text(origin, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (item.important) Icon(Icons.Filled.Star, "Importante", tint = Sinapse.tokens.star, modifier = Modifier.padding(start = 6.dp))
            }
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                CategoryChip(library.category(item.category), Modifier.weight(1f, fill = false))
                Tag("${status.icon} ${status.label}")
                item.aiScore?.let { Tag("🎯 $it", MaterialTheme.colorScheme.primaryContainer) }
                if (item.decks.isNotEmpty()) Tag("🃏 ${item.decks.sumOf { it.cards.size }}")
            }
            if (item.status == "doing" && item.percent > 0) {
                Spacer(Modifier.height(10.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    SinapseProgress(item.percent / 100f, Modifier.weight(1f))
                    Spacer(Modifier.width(8.dp))
                    Text("${item.percent}%", style = MaterialTheme.typography.labelSmall)
                }
            }
        }
    }
}

/** Um número em destaque no topo da biblioteca. */
@Composable
private fun StatTile(icon: String, value: Int, label: String, modifier: Modifier = Modifier) {
    Surface(shape = RoundedCornerShape(12.dp), color = glassFill(), border = glassBorder(), modifier = modifier) {
        Row(Modifier.padding(horizontal = 12.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(icon, style = MaterialTheme.typography.titleMedium)
            Column(Modifier.padding(start = 8.dp)) {
                Text("$value", style = MaterialTheme.typography.titleMedium)
                Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
            }
        }
    }
}
