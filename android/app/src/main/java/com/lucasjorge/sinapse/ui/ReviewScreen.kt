package com.lucasjorge.sinapse.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.lucasjorge.sinapse.data.Card
import com.lucasjorge.sinapse.data.DueCard
import com.lucasjorge.sinapse.data.Leitner
import com.lucasjorge.sinapse.data.dueCards
import com.lucasjorge.sinapse.repository

private val GRADES = listOf(
    Triple("again", "Errei", "danger"),
    Triple("hard", "Difícil", "warn"),
    Triple("good", "Acertei", "ok"),
)

private const val SESSION_SIZE = 20

/** Revisão Leitner: uma sessão de até 20 cartões vencidos (de todos os estudos ou de um só). */
@Composable
fun ReviewScreen(outer: PaddingValues, itemId: String, onBack: (() -> Unit)?, onSettings: () -> Unit) {
    val repository = LocalContext.current.repository
    val library by repository.library.collectAsStateWithLifecycle()
    var session by remember { mutableIntStateOf(0) }
    var all by remember { mutableStateOf(false) }
    // A fila é montada no começo da sessão: notas novas que chegarem pela sincronização não embaralham a revisão.
    val queue = remember(session) { mutableStateListOf<DueCard>().apply { addAll(dueCards(library.items, itemId = itemId, all = all).take(SESSION_SIZE)) } }
    val requeued = remember(session) { HashSet<String>() }
    var index by remember(session) { mutableIntStateOf(0) }
    var flipped by remember(session) { mutableStateOf(false) }
    val counts = remember(session) { mutableStateListOf(0, 0, 0) }
    val title = if (itemId.isEmpty()) "Revisar" else library.item(itemId)?.title ?: "Revisar"

    Screen(title = title, outer = if (onBack == null) outer else null, onBack = onBack, onSettings = if (onBack == null) onSettings else null) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
            val entry = queue.getOrNull(index)
            if (entry == null) {
                val remaining = dueCards(library.items, itemId = itemId).size
                val total = dueCards(library.items, itemId = itemId, all = true).size
                val reviewed = counts.sum()
                EmptyState(
                    if (reviewed > 0) "🎉" else "✅",
                    if (reviewed > 0) "Sessão concluída" else "Nada para revisar agora",
                    when {
                        reviewed > 0 -> "Acertos: ${counts[2]} · difíceis: ${counts[1]} · erros: ${counts[0]}." + if (remaining > 0) " Ainda há $remaining vencido(s)." else ""
                        total == 0 -> "Os flashcards dos estudos (do Gemini Notebook, da IA ou do roadmap) aparecem aqui."
                        else -> "$total cartão(ões) em dia. Volte quando vencerem."
                    },
                    Modifier.weight(1f),
                )
                if (remaining > 0) Button(shape = ControlShape, onClick = { all = false; session++ }, modifier = Modifier.fillMaxWidth()) { Text("Continuar ($remaining)") }
                else if (total > 0 && itemId.isNotEmpty()) OutlinedButton(shape = ControlShape, onClick = { all = true; session++ }, modifier = Modifier.fillMaxWidth()) { Text("Revisar todos os $total mesmo assim") }
                return@Column
            }
            SinapseProgress(index.toFloat() / queue.size, Modifier.fillMaxWidth())
            Text(
                "${index + 1} de ${queue.size} · ${entry.itemTitle}",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                modifier = Modifier.padding(vertical = 8.dp),
            )
            Surface(
                onClick = { flipped = true },
                shape = RoundedCornerShape(14.dp),
                color = glassFill(), border = glassBorder(),
                modifier = Modifier.fillMaxWidth().weight(1f),
            ) {
                Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp).heightIn(min = 200.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    MarkdownText(entry.card.q, sizeSp = 18f, selectable = false)
                    AnimatedContent(flipped, label = "resposta") { shown ->
                        if (shown) {
                            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                                HorizontalDivider()
                                MarkdownText(entry.card.a, sizeSp = 16f, selectable = false)
                            }
                        } else {
                            Text("Pense na resposta e toque no cartão.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
                        }
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
            if (!flipped) {
                Button(shape = ControlShape, onClick = { flipped = true }, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text("Mostrar resposta") }
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    GRADES.forEachIndexed { gradeIndex, (grade, label, color) ->
                        Button(shape = ControlShape, 
                            onClick = {
                                repository.gradeCard(entry.itemId, entry.deckId, entry.card.id, grade)
                                counts[gradeIndex] = counts[gradeIndex] + 1
                                // Errou: o cartão volta uma vez no fim desta sessão.
                                if (grade == "again" && requeued.add(entry.card.id)) queue.add(entry.copy(card = Card(Leitner.grade(entry.card.json, grade))))
                                index++
                                flipped = false
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = Sinapse.tokens.tone(color).copy(alpha = 0.16f), contentColor = MaterialTheme.colorScheme.onSurface),
                            modifier = Modifier.weight(1f).height(60.dp),
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(label, style = MaterialTheme.typography.labelLarge)
                                Text(Leitner.hint(entry.card, grade), style = MaterialTheme.typography.labelSmall)
                            }
                        }
                    }
                }
            }
        }
    }
}
