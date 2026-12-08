package com.lucasjorge.sinapse.ui

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.CloudDone
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.CloudUpload
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.lucasjorge.sinapse.repository
import kotlinx.coroutines.launch

/**
 * A moldura de uma tela: barra de topo (voltar, título, ações e o botão de sincronizar) e os avisos.
 * outer: o espaço da barra de abas, nas telas principais; null nas telas de detalhe, que cuidam das margens do sistema.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Screen(
    title: String,
    outer: PaddingValues? = null,
    onBack: (() -> Unit)? = null,
    onSettings: (() -> Unit)? = null,
    snackbar: SnackbarHostState = remember { SnackbarHostState() },
    actions: @Composable RowScope.() -> Unit = {},
    floating: @Composable () -> Unit = {},
    content: @Composable (PaddingValues) -> Unit,
) {
    Scaffold(
        modifier = if (outer != null) Modifier.padding(bottom = outer.calculateBottomPadding()) else Modifier,
        contentWindowInsets = if (outer != null) WindowInsets(0) else WindowInsets.navigationBars,
        topBar = {
            TopAppBar(
                title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleLarge) },
                navigationIcon = {
                    if (onBack != null) IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Voltar") }
                },
                actions = {
                    actions()
                    SyncButton(snackbar)
                    if (onSettings != null) IconButton(onClick = onSettings) { Icon(Icons.Outlined.Settings, "Configurações") }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent, scrolledContainerColor = Color.Transparent),
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
        floatingActionButton = floating,
        containerColor = Color.Transparent,
        content = content,
    )
}

/** O estado da sincronização: girando, com o número de alterações por enviar, com erro ou em dia. Um toque sincroniza. */
@Composable
fun SyncButton(snackbar: SnackbarHostState) {
    val repository = LocalContext.current.repository
    val sync by repository.sync.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    LaunchedEffect(sync.last.at) {
        val last = sync.last
        if (last.at > 0 && last.error.isNotEmpty() && System.currentTimeMillis() - last.at < 10_000) snackbar.showSnackbar(last.error)
    }
    IconButton(
        enabled = !sync.running,
        onClick = {
            scope.launch {
                val result = repository.syncNow()
                snackbar.showSnackbar(
                    when {
                        result.error.isNotEmpty() -> result.error
                        result.received + result.merged + result.sent == 0 -> "Tudo em dia."
                        else -> listOfNotNull(
                            "${result.received} recebido(s)".takeIf { result.received > 0 },
                            "${result.merged} mesclado(s)".takeIf { result.merged > 0 },
                            "${result.sent} enviado(s) no commit ${result.commit}".takeIf { result.sent > 0 },
                        ).joinToString(" · ")
                    },
                )
            }
        },
    ) {
        when {
            sync.running -> CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            sync.pending > 0 -> BadgedBox(badge = { Badge(containerColor = MaterialTheme.colorScheme.primary) { Text("${sync.pending}") } }) { Icon(Icons.Outlined.CloudUpload, "Enviar alterações") }
            sync.last.error.isNotEmpty() -> Icon(Icons.Outlined.CloudOff, "Erro na sincronização", tint = MaterialTheme.colorScheme.error)
            else -> Icon(Icons.Outlined.CloudDone, "Sincronizado")
        }
    }
}
