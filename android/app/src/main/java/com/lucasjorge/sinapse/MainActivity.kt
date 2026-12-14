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
import androidx.compose.material.icons.outlined.RocketLaunch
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
import androidx.navigation.NavType
import androidx.navigation.navArgument
import com.lucasjorge.sinapse.ui.QuestionScreen
import com.lucasjorge.sinapse.ui.QuestionsScreen
import com.lucasjorge.sinapse.ui.GlassBackdrop
import com.lucasjorge.sinapse.ui.sideFill
import com.lucasjorge.sinapse.ui.Appearance
import com.lucasjorge.sinapse.data.Settings
import com.lucasjorge.sinapse.data.obj
import com.lucasjorge.sinapse.data.str
import kotlinx.serialization.json.JsonObject
import androidx.compose.runtime.mutableIntStateOf
import com.lucasjorge.sinapse.ui.ItemScreen
import com.lucasjorge.sinapse.ui.LessonScreen
import com.lucasjorge.sinapse.ui.LessonsScreen
import com.lucasjorge.sinapse.ui.LibraryScreen
import com.lucasjorge.sinapse.ui.NoteEditorScreen
import com.lucasjorge.sinapse.ui.NotesScreen
import com.lucasjorge.sinapse.ui.ProjectScreen
import com.lucasjorge.sinapse.ui.ProjectsScreen
import com.lucasjorge.sinapse.ui.ReviewScreen
import com.lucasjorge.sinapse.ui.SettingsScreen
import com.lucasjorge.sinapse.ui.SinapseTheme
import com.lucasjorge.sinapse.ui.ShareScreen
import com.lucasjorge.sinapse.data.Share
import com.lucasjorge.sinapse.data.Shared

private data class Tab(val route: String, val label: String, val icon: ImageVector)

private val TABS = listOf(
    Tab("library", "Biblioteca", Icons.AutoMirrored.Outlined.MenuBook),
    Tab("notes", "Anotações", Icons.Outlined.Mic),
    Tab("lessons", "Aulas", Icons.Outlined.Explore),
    Tab("projects", "Projetos", Icons.Outlined.RocketLaunch),
)

class MainActivity : ComponentActivity() {
    private var shared by mutableStateOf<Shared?>(null)
    // A aula aberta por uma notificação (aula do dia ou pergunta rápida).
    private var lessonFromNotification by mutableStateOf<String?>(null)
    // A pergunta aberta por uma notificação: a chave e a opção já escolhida nos botões (-1: ainda não respondeu).
    private var questionFromNotification by mutableStateOf<Pair<String, Int>?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        shared = Share.parse(intent)
        // Só na abertura: ao girar a tela, a navegação já volta sozinha para onde estava.
        if (savedInstanceState == null) readNotification(intent)
        setContent {
            // Muda quando a pessoa mexe na aparência nas Configurações; a do computador vem junto com a biblioteca.
            var appearanceVersion by remember { mutableIntStateOf(0) }
            val library by repository.library.collectAsStateWithLifecycle()
            val desktop = library.meta?.obj("settings")
            val appearance = remember(appearanceVersion, desktop) { appearanceOf(repository.settings, desktop) }
            SinapseTheme(appearance) {
                App(
                    shared = shared,
                    onSharedHandled = { shared = null },
                    openLesson = lessonFromNotification,
                    onLessonHandled = { lessonFromNotification = null },
                    openQuestion = questionFromNotification,
                    onQuestionHandled = { questionFromNotification = null },
                    onAppearance = { appearanceVersion++ },
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        Share.parse(intent)?.let { shared = it }
        readNotification(intent)
    }

    private fun readNotification(intent: Intent) {
        intent.getStringExtra(Notifier.EXTRA_LESSON)?.let { lessonFromNotification = it }
        intent.getStringExtra(Notifier.EXTRA_QUESTION)?.let { questionFromNotification = it to intent.getIntExtra(Notifier.EXTRA_CHOICE, -1) }
    }
}

/** A aparência em uso: a do computador (configurações sincronizadas) ou a escolhida no celular. */
fun appearanceOf(settings: Settings, desktop: JsonObject?): Appearance =
    if (settings.followDesktop && desktop != null) Appearance(
        theme = desktop.str("theme", "system"),
        font = desktop.str("font", "opendyslexic"),
        // No PC, "mica" é a aurora e "wallpaper" o papel de parede do Windows, que o celular não tem: os dois viram a aurora.
        backdrop = if (desktop.str("backdrop", "mica") == "solid") "solid" else "mica",
        // Sem cor escolhida, o PC segue a do Windows; a paleta padrão dele é a mesma da WINDOWS_PALETTE.
        accent = desktop.str("accentColor").ifEmpty { "windows" },
        style = if (desktop.str("style", "mono") == "aurora") "aurora" else "mono",
    )
    else Appearance(theme = settings.theme, font = if (settings.dyslexicFont) "opendyslexic" else "system", backdrop = settings.backdrop, style = settings.style)

private const val QUESTION_ROUTE = "question/{key}?choice={choice}"

/** A chave vai codificada: a das aulas tem "#", que cortaria a rota. */
private fun questionRoute(key: String, choice: Int = -1) = "question/${android.net.Uri.encode(key)}?choice=$choice"

@Composable
private fun App(shared: Shared?, onSharedHandled: () -> Unit, openLesson: String?, onLessonHandled: () -> Unit, openQuestion: Pair<String, Int>?, onQuestionHandled: () -> Unit, onAppearance: () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val repository = context.repository
    val library by repository.library.collectAsStateWithLifecycle()
    val nav = rememberNavController()
    val entry by nav.currentBackStackEntryAsState()
    val route = entry?.destination?.route
    val start = if (repository.isConfigured) "library" else "settings"

    // Texto compartilhado vira anotação; link ou PDF, estudo (tela de confirmação). noteText: o texto da anotação nova.
    var noteText by remember { mutableStateOf("") }
    LaunchedEffect(shared) {
        when (shared) {
            is Shared.Text -> {
                noteText = shared.text
                nav.navigate("note/new")
            }
            is Shared.Link, is Shared.Pdf -> nav.navigate("share")
            null -> {}
        }
    }

    LaunchedEffect(openLesson) {
        if (openLesson != null && repository.isConfigured) nav.navigate("lesson/$openLesson")
        if (openLesson != null) onLessonHandled()
    }
    LaunchedEffect(openQuestion) {
        val (key, choice) = openQuestion ?: return@LaunchedEffect
        if (repository.isConfigured) nav.navigate(questionRoute(key, choice))
        onQuestionHandled()
    }
    // Lembretes ligados e sem permissão de notificar (Android 13+): pede uma vez ao abrir.
    val askNotify = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) {}
    LaunchedEffect(Unit) {
        if (android.os.Build.VERSION.SDK_INT >= 33 && repository.settings.reminders.enabled && !Notifier.canNotify(context)) {
            askNotify.launch(android.Manifest.permission.POST_NOTIFICATIONS)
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
                NavigationBar(containerColor = sideFill(), tonalElevation = androidx.compose.ui.unit.Dp.Hairline) {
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
                            icon = { Icon(tab.icon, null) },
                            label = { Text(tab.label, maxLines = 1, softWrap = false) },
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
            composable("questions") { QuestionsScreen(onBack = { nav.popBackStack() }, onOpen = { nav.navigate(questionRoute(it)) }) }
            composable(
                QUESTION_ROUTE,
                arguments = listOf(navArgument("choice") { type = NavType.IntType; defaultValue = -1 }),
            ) { back ->
                QuestionScreen(
                    key = back.arguments?.getString("key").orEmpty(),
                    initialChoice = back.arguments?.getInt("choice", -1) ?: -1,
                    onBack = { nav.popBackStack() },
                    onLesson = { nav.navigate("lesson/$it") },
                    onNext = { nav.navigate(questionRoute(it)) { popUpTo(QUESTION_ROUTE) { inclusive = true } } },
                    onAll = { nav.navigate("questions") { popUpTo(QUESTION_ROUTE) { inclusive = true }; launchSingleTop = true } },
                    onProject = { nav.navigate("project/$it") },
                )
            }
            composable("lessons") { LessonsScreen(padding, onOpen = { nav.navigate("lesson/$it") }, onQuestions = { nav.navigate("questions") }, onSettings = { nav.navigate("settings") }) }
            composable("projects") { ProjectsScreen(padding, onOpen = { nav.navigate("project/$it") }, onSettings = { nav.navigate("settings") }) }
            composable("project/{id}") { back ->
                ProjectScreen(id = back.arguments?.getString("id").orEmpty(), onBack = { nav.popBackStack() }, onOpenItem = { nav.navigate("item/$it") }, onOpenLesson = { nav.navigate("lesson/$it") })
            }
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
                    initialText = if (id == "new") noteText else "",
                    onDone = {
                        noteText = ""
                        onSharedHandled()
                        nav.popBackStack()
                    },
                )
            }
            composable("share") {
                val current = shared
                if (current == null || current is Shared.Text) {
                    LaunchedEffect(Unit) { nav.popBackStack() }
                } else {
                    ShareScreen(
                        shared = current,
                        // Sai da tela antes de limpar o compartilhamento (sem ele, a rota "share" volta sozinha).
                        onSaved = { id ->
                            nav.navigate("item/$id") { popUpTo("share") { inclusive = true } }
                            onSharedHandled()
                        },
                        onAsNote = { text ->
                            noteText = text
                            nav.navigate("note/new") { popUpTo("share") { inclusive = true } }
                            onSharedHandled()
                        },
                        onCancel = {
                            nav.popBackStack()
                            onSharedHandled()
                        },
                    )
                }
            }
            composable("lesson/{id}") { back ->
                LessonScreen(
                    id = back.arguments?.getString("id").orEmpty(),
                    onBack = { nav.popBackStack() },
                    onOpenLesson = { nav.navigate("lesson/$it") { popUpTo("lessons") } },
                    onOpenItem = { nav.navigate("item/$it") },
                    onOpenProject = { nav.navigate("project/$it") },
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
