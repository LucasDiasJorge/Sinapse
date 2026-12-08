package com.lucasjorge.sinapse.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.lucasjorge.sinapse.R

// O tema da Sinapse (extension/styles/base.css): neutros do macOS sem matiz, uma cor só de destaque (o azul do
// Windows) e a fonte OpenDyslexic.

val Accent = Color(0xFF0078D4)
val AccentDark = Color(0xFF4CC2FF)

private val Dark = darkColorScheme(
    primary = Color(0xFF0091F8),
    onPrimary = Color.White,
    primaryContainer = Color(0xFF0B3A5E),
    onPrimaryContainer = Color(0xFFD6ECFF),
    secondary = AccentDark,
    background = Color(0xFF1C1C1E),
    onBackground = Color(0xFFF2F2F4),
    surface = Color(0xFF1C1C1E),
    onSurface = Color(0xFFF2F2F4),
    surfaceVariant = Color(0xFF313134),
    onSurfaceVariant = Color(0xFFA1A1A6),
    surfaceContainer = Color(0xFF262628),
    surfaceContainerLow = Color(0xFF232325),
    surfaceContainerHigh = Color(0xFF2C2C2F),
    surfaceContainerHighest = Color(0xFF313134),
    outline = Color(0xFF48484C),
    outlineVariant = Color(0xFF38383B),
    error = Color(0xFFFF6B6B),
)

// Sépia: o meio-termo entre o claro e o escuro, em bege amarelado e marrom, para cansar menos os olhos.
private val Sepia = lightColorScheme(
    primary = Color(0xFF9A5B13),
    onPrimary = Color(0xFFFFF8EA),
    primaryContainer = Color(0xFFEBD3A6),
    onPrimaryContainer = Color(0xFF4A2B05),
    secondary = Color(0xFF7A4A12),
    background = Color(0xFFF2E8D0),
    onBackground = Color(0xFF3F3122),
    surface = Color(0xFFF2E8D0),
    onSurface = Color(0xFF3F3122),
    surfaceVariant = Color(0xFFE4D6B7),
    onSurfaceVariant = Color(0xFF6B5A44),
    surfaceContainer = Color(0xFFF8F0DD),
    surfaceContainerLow = Color(0xFFF5ECD6),
    surfaceContainerHigh = Color(0xFFEFE3C6),
    surfaceContainerHighest = Color(0xFFE8DABB),
    outline = Color(0xFFBFAE8C),
    outlineVariant = Color(0xFFD9CAA6),
    error = Color(0xFFB3261E),
)

private val Light = lightColorScheme(
    primary = Accent,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFD6ECFF),
    onPrimaryContainer = Color(0xFF003E92),
    secondary = Color(0xFF003E92),
    background = Color(0xFFF5F5F7),
    onBackground = Color(0xFF1D1D1F),
    surface = Color(0xFFF5F5F7),
    onSurface = Color(0xFF1D1D1F),
    surfaceVariant = Color(0xFFECECEF),
    onSurfaceVariant = Color(0xFF6E6E73),
    surfaceContainer = Color(0xFFFFFFFF),
    surfaceContainerLow = Color(0xFFFAFAFB),
    surfaceContainerHigh = Color(0xFFF0F0F2),
    surfaceContainerHighest = Color(0xFFECECEF),
    outline = Color(0xFFC7C7CC),
    outlineVariant = Color(0xFFE0E0E4),
    error = Color(0xFFD70015),
)

val OpenDyslexic = FontFamily(
    Font(R.font.opendyslexic_regular, FontWeight.Normal),
    Font(R.font.opendyslexic_italic, FontWeight.Normal, FontStyle.Italic),
    Font(R.font.opendyslexic_bold, FontWeight.Bold),
    Font(R.font.opendyslexic_bold_italic, FontWeight.Bold, FontStyle.Italic),
)

/** A fonte escolhida, para as views de texto (Markdown e HTML) usarem a mesma. */
val LocalDyslexic = staticCompositionLocalOf { true }
val LocalDark = staticCompositionLocalOf { true }
val LocalSepia = staticCompositionLocalOf { false }

// O "vidro" da versão de PC (acrílico do Windows 11): superfícies translúcidas com borda fina sobre um fundo com brilhos.
@Composable
fun glassFill(strong: Boolean = false): Color =
    if (LocalDark.current) Color.White.copy(alpha = if (strong) 0.12f else 0.08f)
    else if (LocalSepia.current) Color(0xFFFFFBF0).copy(alpha = if (strong) 0.8f else 0.55f)
    else Color.White.copy(alpha = if (strong) 0.85f else 0.62f)

@Composable
fun glassBorder(): androidx.compose.foundation.BorderStroke =
    androidx.compose.foundation.BorderStroke(1.dp, if (LocalDark.current) Color.White.copy(alpha = 0.09f) else (if (LocalSepia.current) Color(0xFF5A4630) else Color.Black).copy(alpha = 0.10f))

/** O fundo: um degradê suave com dois brilhos de cor (azul e violeta) para o vidro ter o que refletir. */
@Composable
fun GlassBackdrop(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val dark = LocalDark.current
    val accent = MaterialTheme.colorScheme.primary
    val base = MaterialTheme.colorScheme.background
    val glow = if (LocalSepia.current) Color(0xFFE0A93B) else Color(0xFF8E4EC6)
    androidx.compose.foundation.layout.Box(
        modifier.fillMaxSize().drawBehind {
            drawRect(base)
            drawRect(
                Brush.radialGradient(
                    listOf(accent.copy(alpha = if (dark) 0.26f else 0.20f), Color.Transparent),
                    center = Offset(size.width * 0.05f, size.height * 0.02f), radius = size.width * 1.1f,
                ),
            )
            drawRect(
                Brush.radialGradient(
                    listOf(glow.copy(alpha = if (dark) 0.20f else 0.14f), Color.Transparent),
                    center = Offset(size.width * 1.0f, size.height * 0.95f), radius = size.width * 1.2f,
                ),
            )
        },
    ) {
        // Sem isso, o texto sem cor própria sobre o vidro cai no preto padrão e some no tema escuro.
        androidx.compose.runtime.CompositionLocalProvider(
            androidx.compose.material3.LocalContentColor provides MaterialTheme.colorScheme.onBackground,
        ) { content() }
    }
}

private fun typography(family: FontFamily): Typography {
    val base = Typography()
    // A OpenDyslexic é larga e alta: os tamanhos ficam um pouco menores que os do Material.
    fun TextStyle.f(size: Int, line: Int) = copy(fontFamily = family, fontSize = size.sp, lineHeight = line.sp, letterSpacing = 0.sp)
    return Typography(
        displaySmall = base.displaySmall.f(30, 40),
        headlineMedium = base.headlineMedium.f(24, 34),
        headlineSmall = base.headlineSmall.f(21, 30),
        titleLarge = base.titleLarge.f(19, 27),
        titleMedium = base.titleMedium.f(16, 24).copy(fontWeight = FontWeight.Bold),
        titleSmall = base.titleSmall.f(14, 21).copy(fontWeight = FontWeight.Bold),
        bodyLarge = base.bodyLarge.f(15, 24),
        bodyMedium = base.bodyMedium.f(14, 22),
        bodySmall = base.bodySmall.f(12, 19),
        labelLarge = base.labelLarge.f(13, 19),
        labelMedium = base.labelMedium.f(12, 17),
        labelSmall = base.labelSmall.f(11, 15),
    )
}

@Composable
fun SinapseTheme(theme: String, dyslexic: Boolean, content: @Composable () -> Unit) {
    val dark = when (theme) {
        "dark" -> true
        "light", "sepia" -> false
        else -> isSystemInDarkTheme()
    }
    val sepia = theme == "sepia"
    // Os ícones da barra de status acompanham o tema do app, não o do sistema.
    val view = androidx.compose.ui.platform.LocalView.current
    androidx.compose.runtime.SideEffect {
        (view.context as? android.app.Activity)?.window?.let {
            androidx.core.view.WindowCompat.getInsetsController(it, view).apply {
                isAppearanceLightStatusBars = !dark
                isAppearanceLightNavigationBars = !dark
            }
        }
    }
    MaterialTheme(
        colorScheme = if (dark) Dark else if (sepia) Sepia else Light,
        typography = typography(if (dyslexic) OpenDyslexic else FontFamily.Default),
    ) {
        androidx.compose.runtime.CompositionLocalProvider(LocalDyslexic provides dyslexic, LocalDark provides dark, LocalSepia provides sepia, content = content)
    }
}

/** A cor de uma área (#rrggbb da meta), com o fallback cinza. */
fun parseColor(hex: String): Color =
    runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrDefault(Color(0xFF64748B))
