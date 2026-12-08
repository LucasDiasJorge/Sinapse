package com.lucasjorge.sinapse

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.outlined.Explore
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.Style
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.lucasjorge.sinapse.data.dueCards
import com.lucasjorge.sinapse.ui.GlassBackdrop
import com.lucasjorge.sinapse.ui.glassFill
import com.lucasjorge.sinapse.ui.ItemScreen
import com.lucasjorge.sinapse.ui.LessonScreen
import com.lucasjorge.sinapse.ui.LessonsScreen
import com.lucasjorge.sinapse.ui.LibraryScreen
import com.lucasjorge.sinapse.ui.NoteEditorScreen
import com.lucasjorge.sinapse.ui.NotesScreen
import com.lucasjorge.sinapse.ui.ReviewScreen
import com.lucasjorge.sinapse.ui.SettingsScreen
import com.lucasjorge.sinapse.ui.SinapseTheme

private data class Tab(val route: String, val label: String, val icon: ImageVector)

private val TABS = listOf(
    Tab("library", "Biblioteca", Icons.AutoMirrored.Outlined.MenuBook),
    Tab("notes", "Anotações", Icons.Outlined.Mic),
    Tab("review", "Revisar", Icons.Outlined.Style),
    Tab("lessons", "Aulas", Icons.Outlined.Explore),
)

class MainActivity : ComponentActivity() {
    private var shared by mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        shared = sharedText(intent)
        setContent {
            var theme by remember { mutableStateOf(repository.settings.theme) }
            var dyslexic by remember { mutableStateOf(repository.settings.dyslexicFont) }
            SinapseTheme(theme, dyslexic) {
                App(
                    shared = shared,
                    onSharedHandled = { shared = null },
                    onAppearance = { newTheme, newDyslexic ->
                        theme = newTheme
                        dyslexic = newDyslexic
                    },
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        sharedText(intent)?.let { shared = it }
    }

    private fun sharedText(intent: Intent?): String? {
        if (intent?.action != Intent.ACTION_SEND) return null
        val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT).orEmpty()
        val text = intent.getStringExtra(Intent.EXTRA_TEXT).orEmpty()
        return listOf(subject, text).filter { it.isNotBlank() }.joinToString("\n").ifBlank { null }
    }
}

@Composable
private fun App(shared: String?, onSharedHandled: () -> Unit, onAppearance: (String, Boolean) -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val repository = context.repository
    val library by repository.library.collectAsStateWithLifecycle()
    val nav = rememberNavController()
    val entry by nav.currentBackStackEntryAsState()
    val route = entry?.destination?.route
    val start = if (repository.isConfigured) "library" else "settings"

    LaunchedEffect(shared) {
        if (shared != null) {
            nav.navigate("note/new")
        }
    }

    GlassBackdrop {
    Scaffold(
        containerColor = androidx.compose.ui.graphics.Color.Transparent,
        // Cada tela cuida das próprias margens do sistema; daqui só vem a altura da barra de abas.
        contentWindowInsets = androidx.compose.foundation.layout.WindowInsets(0),
        bottomBar = {
            if (TABS.any { it.route == route }) {
                androidx.compose.foundation.layout.Column {
                androidx.compose.material3.HorizontalDivider(color = androidx.compose.material3.MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
                NavigationBar(containerColor = glassFill(true), tonalElevation = androidx.compose.ui.unit.Dp.Hairline) {
                    val due = dueCards(library.items).size
                    TABS.forEach { tab ->
                        NavigationBarItem(
                            selected = route == tab.route,
                            onClick = {
                                nav.navigate(tab.route) {
                                    popUpTo(nav.graph.findStartDestination().id) { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = {
                                if (tab.route == "review" && due > 0) BadgedBox(badge = { Badge { Text(if (due > 99) "99+" else "$due") } }) { Icon(tab.icon, null) }
                                else Icon(tab.icon, null)
                            },
                            label = { Text(tab.label) },
                        )
                    }
                }
                }
            }
        },
    ) { padding ->
        NavHost(nav, startDestination = start, modifier = Modifier) {
            composable("library") { LibraryScreen(padding, onOpen = { nav.navigate("item/$it") }, onSettings = { nav.navigate("settings") }) }
            composable("notes") { NotesScreen(padding, onOpen = { nav.navigate("note/$it") }, onSettings = { nav.navigate("settings") }) }
            composable("review") { ReviewScreen(padding, itemId = "", onBack = null, onSettings = { nav.navigate("settings") }) }
            composable("lessons") { LessonsScreen(padding, onOpen = { nav.navigate("lesson/$it") }, onSettings = { nav.navigate("settings") }) }
            composable("item/{id}") { back ->
                ItemScreen(
                    id = back.arguments?.getString("id").orEmpty(),
                    onBack = { nav.popBackStack() },
                    onReview = { nav.navigate("review/$it") },
                    onLesson = { nav.navigate("lesson/$it") },
                )
            }
            composable("review/{id}") { back ->
                ReviewScreen(androidx.compose.foundation.layout.PaddingValues(), itemId = back.arguments?.getString("id").orEmpty(), onBack = { nav.popBackStack() }, onSettings = {})
            }
            composable("note/{id}") { back ->
                val id = back.arguments?.getString("id").orEmpty()
                NoteEditorScreen(
                    id = id,
                    initialText = if (id == "new") shared.orEmpty() else "",
                    onDone = {
                        onSharedHandled()
                        nav.popBackStack()
                    },
                )
            }
            composable("lesson/{id}") { back ->
                LessonScreen(
                    id = back.arguments?.getString("id").orEmpty(),
                    onBack = { nav.popBackStack() },
                    onOpenLesson = { nav.navigate("lesson/$it") { popUpTo("lessons") } },
                    onOpenItem = { nav.navigate("item/$it") },
                )
            }
            composable("settings") {
                SettingsScreen(
                    onBack = if (start == "settings") null else ({ nav.popBackStack() }),
                    onReady = {
                        nav.navigate("library") {
                            popUpTo(0)
                        }
                    },
                    onAppearance = onAppearance,
                )
            }
        }
    }
    }
}
