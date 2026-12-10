package com.lucasjorge.sinapse.ui

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.lucasjorge.sinapse.Notifier
import com.lucasjorge.sinapse.data.Reminders
import com.lucasjorge.sinapse.repository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Configurações da aula do dia e das perguntas rápidas deste celular (o PC tem as dele). */
@Composable
fun RemindersSection() {
    val context = LocalContext.current
    val settings = context.repository.settings
    val scope = rememberCoroutineScope()
    var config by remember { mutableStateOf(settings.reminders) }
    var allowed by remember { mutableStateOf(Notifier.canNotify(context)) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed = Notifier.canNotify(context) }

    fun save(next: Reminders) {
        config = next
        settings.reminders = next
        config = settings.reminders
        Notifier.schedule(context)
        if (next.enabled && !allowed && Build.VERSION.SDK_INT >= 33) ask.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    fun test(kind: String) {
        if (!allowed && Build.VERSION.SDK_INT >= 33) {
            ask.launch(Manifest.permission.POST_NOTIFICATIONS)
            return
        }
        scope.launch { withContext(Dispatchers.IO) { Notifier.check(context, force = kind) } }
    }

    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("Aula do dia e perguntas", style = MaterialTheme.typography.titleMedium)
        Text(
            "A aula vem da trilha do objetivo; as perguntas, das aulas e dos cenários de arquitetura (as que você errou voltam). Toque na notificação para abrir a pergunta, ou responda pelos botões A, B e C. O plano é montado todo dia no PC.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (!allowed && config.enabled) {
            Text("⚠ As notificações da Sinapse estão bloqueadas neste celular.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("📚 Aula do dia", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
            Switch(config.lesson, { save(config.copy(lesson = it)) })
        }
        if (config.lesson) Stepper("Às", "%02dh".format(config.lessonHour), onMinus = { save(config.copy(lessonHour = (config.lessonHour - 1).coerceAtLeast(0))) }, onPlus = { save(config.copy(lessonHour = (config.lessonHour + 1).coerceAtMost(23))) })
        Stepper(
            "❓ Perguntas por dia",
            if (config.questions == 0) "nenhuma" else "${config.questions}",
            onMinus = { save(config.copy(questions = Reminders.stepQuestions(config.questions, up = false))) },
            onPlus = { save(config.copy(questions = Reminders.stepQuestions(config.questions, up = true))) },
        )
        if (config.questions > 0) {
            Stepper("Das", "%02dh".format(config.startHour), onMinus = { save(config.copy(startHour = (config.startHour - 1).coerceAtLeast(0))) }, onPlus = { save(config.copy(startHour = (config.startHour + 1).coerceAtMost(config.endHour - 1))) })
            Stepper("Até", "%02dh".format(config.endHour), onMinus = { save(config.copy(endHour = (config.endHour - 1).coerceAtLeast(config.startHour + 1))) }, onPlus = { save(config.copy(endHour = (config.endHour + 1).coerceAtMost(24))) })
            val hours = config.endHour - config.startHour
            // O trabalho periódico do Android roda de 15 em 15 min e solta uma pergunta por vez.
            val fit = hours * 4
            Text(
                if (config.questions > fit) "Nesse horário cabem umas $fit: o celular avisa no máximo a cada 15 min."
                else if (config.questions == 1) "Uma no meio desse horário."
                else "Uma a cada ${interval(hours * 60 / config.questions)}, mais ou menos.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(shape = ControlShape, onClick = { test("lesson") }, modifier = Modifier.weight(1f)) { Text("Testar a aula") }
            OutlinedButton(shape = ControlShape, onClick = { test("question") }, modifier = Modifier.weight(1f)) { Text("Testar uma pergunta") }
        }
    }
}

private fun interval(minutes: Int) = if (minutes < 60) "$minutes min" else if (minutes % 60 == 0) "${minutes / 60} h" else "${minutes / 60} h ${minutes % 60} min"

@Composable
private fun Stepper(label: String, value: String, onMinus: () -> Unit, onPlus: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        TextButton(onClick = onMinus) { Text("−", style = MaterialTheme.typography.titleMedium) }
        Text(value, style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.Center, modifier = Modifier.width(72.dp))
        TextButton(onClick = onPlus) { Text("+", style = MaterialTheme.typography.titleMedium) }
    }
}
