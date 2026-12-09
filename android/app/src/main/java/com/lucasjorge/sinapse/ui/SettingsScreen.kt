package com.lucasjorge.sinapse.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHostState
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.lucasjorge.sinapse.SinapseApp
import com.lucasjorge.sinapse.data.SyncConfig
import com.lucasjorge.sinapse.repository
import com.lucasjorge.sinapse.data.obj
import com.lucasjorge.sinapse.data.str
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private const val TOKEN_URL = "https://github.com/settings/personal-access-tokens/new"

/** "Sépia · fonte do sistema · fundo translúcido · cor do sistema", o que vem do PC. */
private fun describeDesktop(desktop: kotlinx.serialization.json.JsonObject): String {
    val theme = when (desktop.str("theme", "system")) { "dark" -> "Escuro"; "light" -> "Claro"; "sepia" -> "Sépia"; else -> "Tema do sistema" }
    val font = when (desktop.str("font", "opendyslexic")) {
        "opendyslexic" -> "OpenDyslexic"
        // Atkinson, Lexend e Literata ainda não vêm no app: usa a do sistema.
        else -> "fonte do sistema"
    }
    val backdrop = if (desktop.str("backdrop") == "mica") "fundo translúcido" else "fundo sólido"
    val accent = desktop.str("accentColor").ifEmpty { "cor do Windows" }
    return "$theme · $font · $backdrop · $accent"
}

@Composable
fun SettingsScreen(onBack: (() -> Unit)?, onReady: () -> Unit, onAppearance: () -> Unit) {
    val context = LocalContext.current
    val repository = context.repository
    val settings = repository.settings
    val sync by repository.sync.collectAsStateWithLifecycle()
    val saved = remember { settings.config }
    var owner by remember { mutableStateOf(saved.owner) }
    var repo by remember { mutableStateOf(saved.repo) }
    var branch by remember { mutableStateOf(saved.branch) }
    var dataDir by remember { mutableStateOf(saved.dataDir) }
    var message by remember { mutableStateOf(saved.commitMessage) }
    var autoSync by remember { mutableStateOf(saved.autoSync) }
    var token by remember { mutableStateOf("") }
    var theme by remember { mutableStateOf(settings.theme) }
    var dyslexic by remember { mutableStateOf(settings.dyslexicFont) }
    var followDesktop by remember { mutableStateOf(settings.followDesktop) }
    val library by repository.library.collectAsStateWithLifecycle()
    var busy by remember { mutableStateOf(false) }
    var confirmMove by remember { mutableStateOf(false) }
    var confirmReset by remember { mutableStateOf(false) }
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()

    fun connect() {
        val config = SyncConfig(owner.trim(), repo.trim(), branch.trim().ifEmpty { "main" }, dataDir.trim().trim('/'), message, autoSync)
        val moved = config.owner != saved.owner || config.repo != saved.repo || config.branch != saved.branch || config.dataDir != saved.dataDir
        busy = true
        scope.launch {
            val previousToken = settings.token
            settings.config = config
            if (token.isNotBlank()) settings.token = token
            try {
                val name = withContext(Dispatchers.IO) { repository.checkConnection() }
                if (moved && sync.last.at > 0) repository.resetLocal()
                SinapseApp.scheduleSync(context)
                val result = repository.syncNow()
                token = ""
                if (result.error.isNotEmpty()) snackbar.showSnackbar(result.error)
                else {
                    snackbar.showSnackbar("Conectado a $name. ${result.received} arquivo(s) recebido(s).")
                    if (onBack == null) onReady()
                }
            } catch (error: Exception) {
                settings.config = saved
                if (token.isNotBlank()) settings.token = previousToken
                snackbar.showSnackbar(error.message ?: "Não deu para conectar.")
            } finally {
                busy = false
            }
        }
    }

    Screen(title = "Configurações", onBack = onBack, snackbar = snackbar) { padding ->
        Column(
            Modifier.fillMaxSize().padding(padding).imePadding().verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Workspace no GitHub", style = MaterialTheme.typography.titleMedium)
            Text(
                "O celular lê e grava a mesma pasta de dados que a extensão usa no computador, direto no repositório de dados (pasta vazia: a raiz dele). No computador, o 🔄 Sincronizar da Sinapse traz o que você fez aqui.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(owner, { owner = it }, label = { Text("Dono") }, singleLine = true, modifier = Modifier.weight(1f))
                OutlinedTextField(repo, { repo = it }, label = { Text("Repositório") }, singleLine = true, modifier = Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(branch, { branch = it }, label = { Text("Branch") }, singleLine = true, modifier = Modifier.weight(1f))
                OutlinedTextField(dataDir, { dataDir = it }, label = { Text("Pasta de dados") }, singleLine = true, modifier = Modifier.weight(1f))
            }
            OutlinedTextField(
                token,
                { token = it },
                label = { Text(if (settings.hasToken) "Token do GitHub (guardado; preencha para trocar)" else "Token do GitHub") },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                modifier = Modifier.fillMaxWidth(),
            )
            Text(
                "Crie um token fine-grained só para este repositório, com a permissão Contents: Read and write. Ele fica cifrado neste aparelho (Android Keystore) e não vai para backup.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            TextButton(onClick = { openUrl(context, TOKEN_URL) }) { Text("Criar o token no GitHub ↗") }
            OutlinedTextField(message, { message = it }, label = { Text("Mensagem do commit") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Sincronizar sozinho no Wi-Fi", style = MaterialTheme.typography.bodyLarge)
                    Text("Ao abrir e ao sair do app, e a cada 2 h, só no Wi-Fi. Nos dados móveis, só pelo botão da nuvem. Desligado: só pelo botão.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Switch(autoSync, { autoSync = it })
            }
            Button(shape = ControlShape, 
                onClick = {
                    val moved = owner.trim() != saved.owner || repo.trim() != saved.repo || branch.trim() != saved.branch || dataDir.trim().trim('/') != saved.dataDir
                    if (moved && sync.pending > 0) confirmMove = true else connect()
                },
                enabled = !busy && owner.isNotBlank() && repo.isNotBlank() && (token.isNotBlank() || settings.hasToken),
                modifier = Modifier.fillMaxWidth(),
            ) { Text(if (busy) "Conectando…" else "Salvar e sincronizar") }

            if (sync.last.at > 0) {
                val last = sync.last
                Text(
                    "Última sincronização: ${formatDateTime(last.at)}" +
                        (if (last.error.isNotEmpty()) "\n⚠ ${last.error}" else "") +
                        (if (last.commit.isNotEmpty()) "\nÚltimo envio: commit ${last.commit}" else "") +
                        (if (sync.pending > 0) "\n${sync.pending} alteração(ões) por enviar" else ""),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            HorizontalDivider(Modifier.padding(vertical = 8.dp))
            RemindersSection()

            HorizontalDivider(Modifier.padding(vertical = 8.dp))
            Text("Aparência", style = MaterialTheme.typography.titleMedium)
            val desktop = library.meta?.obj("settings")
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Igual ao computador", style = MaterialTheme.typography.bodyLarge)
                    Text(
                        if (desktop == null) "Sincronize para trazer o tema, a fonte, o fundo e a cor de destaque do PC."
                        else describeDesktop(desktop),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Switch(followDesktop, {
                    followDesktop = it
                    settings.followDesktop = it
                    onAppearance()
                })
            }
            if (!followDesktop || desktop == null) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("system" to "Sistema", "dark" to "Escuro", "light" to "Claro", "sepia" to "Sépia").forEach { (id, label) ->
                        FilterChip(selected = theme == id, onClick = {
                            theme = id
                            settings.theme = id
                            onAppearance()
                        }, label = { Text(label) })
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Fonte OpenDyslexic", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                    Switch(dyslexic, {
                        dyslexic = it
                        settings.dyslexicFont = it
                        onAppearance()
                    })
                }
            }

            HorizontalDivider(Modifier.padding(vertical = 8.dp))
            OutlinedButton(shape = ControlShape, onClick = { confirmReset = true }, modifier = Modifier.fillMaxWidth()) { Text("Apagar a cópia local e baixar de novo") }
        }
    }

    if (confirmMove) {
        AlertDialog(
            onDismissRequest = { confirmMove = false },
            title = { Text("Trocar de repositório?") },
            text = { Text("Há ${sync.pending} alteração(ões) ainda não enviadas para o repositório atual. Trocar apaga a cópia local, e elas se perdem.") },
            confirmButton = { TextButton(onClick = { confirmMove = false; connect() }) { Text("Trocar mesmo assim") } },
            dismissButton = { TextButton(onClick = { confirmMove = false }) { Text("Cancelar") } },
        )
    }
    if (confirmReset) {
        AlertDialog(
            onDismissRequest = { confirmReset = false },
            title = { Text("Apagar a cópia local?") },
            text = { Text(if (sync.pending > 0) "As ${sync.pending} alteração(ões) ainda não enviadas se perdem. O resto volta do GitHub na próxima sincronização." else "Tudo volta do GitHub na próxima sincronização.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmReset = false
                    repository.resetLocal()
                    repository.syncInBackground()
                }) { Text("Apagar") }
            },
            dismissButton = { TextButton(onClick = { confirmReset = false }) { Text("Cancelar") } },
        )
    }
}
