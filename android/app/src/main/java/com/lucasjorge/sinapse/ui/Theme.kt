package com.lucasjorge.sinapse.ui

import android.content.Context
import android.os.Build
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import com.lucasjorge.sinapse.R

// O tema da Sinapse, com os mesmos tokens da versão de PC (extension/styles/base.css e lib/accent.js): neutros do
// macOS sem matiz (ou a sépia), uma cor só de destaque, cores de estado da Apple e o fundo translúcido (mica) opcional.

/** A aparência: tema ("system", "dark", "light", "sepia"), fonte, fundo ("mica" ou "solid") e cor de destaque (#rrggbb, "windows" = a paleta padrão do Windows, vazia = a do celular). */
@Immutable
data class Appearance(
    val theme: String = "system",
    val font: String = "opendyslexic",
    val backdrop: String = "mica",
    val accent: String = "",
)

/** Os tokens da Sinapse para o tema em uso (os nomes seguem as variáveis CSS do PC). */
@Immutable
data class Tokens(
    val dark: Boolean,
    val sepia: Boolean,
    val mica: Boolean,
    val bg: Color,
    val bgSide: Color,
    val bgElev: Color,
    val bgElev2: Color,
    val border: Color,
    val borderStrong: Color,
    val text: Color,
    val textDim: Color,
    val textFaint: Color,
    val accent: Color,
    val accentStrong: Color,
    val accentInk: Color,
    val accent2: Color,
    val onAccent: Color,
    val ok: Color,
    val warn: Color,
    val danger: Color,
    val star: Color,
    val violet: Color,
    val chip: Color,
    val micaBase: Color,
    val micaTint: Color,
) {
    val accentSoft get() = accent.copy(alpha = 0.22f)
    val okSoft get() = ok.copy(alpha = 0.14f)
    val warnSoft get() = warn.copy(alpha = 0.14f)
    val dangerSoft get() = danger.copy(alpha = 0.14f)

    /** A cor de um tom das aulas (accent, ok, warn, danger, violet, ink). */
    fun tone(name: String): Color = when (name) {
        "ok" -> ok
        "warn" -> warn
        "danger" -> danger
        "violet" -> violet
        "ink" -> textDim
        else -> accentInk
    }
}

val LocalTokens = staticCompositionLocalOf { tokensFor(dark = true, sepia = false, mica = false, palette = WINDOWS_PALETTE) }

/** Atalho: Sinapse.tokens.accent, Sinapse.tokens.ok… */
object Sinapse {
    val tokens: Tokens
        @Composable @ReadOnlyComposable get() = LocalTokens.current
}

/** O formato dos botões e campos (--radius-sm do PC). */
val ControlShape = RoundedCornerShape(7.dp)

/** A fonte escolhida, para as views de texto (Markdown e HTML) usarem a mesma. */
val LocalDyslexic = staticCompositionLocalOf { true }
val LocalDark = staticCompositionLocalOf { true }
val LocalSepia = staticCompositionLocalOf { false }

// ---- Cor de destaque (porte de extension/lib/accent.js) ----

/** Paleta padrão do Windows, do tom mais claro ao mais escuro; a cor base fica no meio (índice 3). */
val WINDOWS_PALETTE = listOf(0xFF99EBFF, 0xFF4CC2FF, 0xFF0091F8, 0xFF0078D4, 0xFF0067C0, 0xFF003E92, 0xFF001A68).map { Color(it) }
private const val BASE = 3

private fun contrast(a: Color, b: Color): Float {
    val (high, low) = listOf(a.luminance(), b.luminance()).sortedDescending()
    return (high + 0.05f) / (low + 0.05f)
}

private fun mix(a: Color, b: Color, t: Float) = Color(a.red + (b.red - a.red) * t, a.green + (b.green - a.green) * t, a.blue + (b.blue - a.blue) * t)

/** Paleta de 7 tons a partir de uma cor só. */
fun paletteFrom(accent: Color): List<Color> =
    listOf(0.6f, 0.4f, 0.2f).map { mix(accent, Color.White, it) } + accent + listOf(0.15f, 0.4f, 0.65f).map { mix(accent, Color.Black, it) }

/** A paleta da cor de destaque do Android (Material You, Android 12+), como a do Windows no PC; null antes do 12. */
fun systemPalette(context: Context): List<Color>? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null
    val ids = listOf(
        android.R.color.system_accent1_100, android.R.color.system_accent1_200, android.R.color.system_accent1_300,
        android.R.color.system_accent1_500, android.R.color.system_accent1_600, android.R.color.system_accent1_700,
        android.R.color.system_accent1_800,
    )
    return runCatching { ids.map { Color(context.getColor(it)) } }.getOrNull()
}

fun parseHex(hex: String): Color? =
    if (Regex("^#[0-9a-fA-F]{6}$").matches(hex)) runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrNull() else null

private data class AccentSet(val fill: Color, val strong: Color, val ink: Color, val second: Color, val on: Color)

/** --accent preenche; --accent-ink é o tom legível como texto (4,5:1) sobre o fundo; --on-accent, o texto sobre o preenchimento. */
private fun accentVars(palette: List<Color>, dark: Boolean): AccentSet {
    val bg = if (dark) Color(0xFF1C1C1E) else Color.White
    val toward = if (dark) -1 else 1
    var fill = BASE
    while (dark && fill > 0 && contrast(palette[fill], bg) < 2.5f) fill--
    var ink = BASE
    while (contrast(palette[ink], bg) < 4.5f && palette.getOrNull(ink + toward) != null) ink += toward
    val white = contrast(Color.White, palette[fill])
    return AccentSet(
        fill = palette[fill],
        strong = palette.getOrNull(fill + toward) ?: palette[fill],
        ink = palette[ink],
        second = if (dark) palette[1] else palette[5],
        on = if (white >= 4.5f || white >= contrast(Color.Black, palette[fill])) Color.White else Color.Black,
    )
}

// ---- Tokens de cada tema ----

private fun rgba(r: Int, g: Int, b: Int, a: Float) = Color(r, g, b, (a * 255).toInt())

fun tokensFor(dark: Boolean, sepia: Boolean, mica: Boolean, palette: List<Color>): Tokens {
    val a = accentVars(palette, dark)
    return when {
        dark -> Tokens(
            dark = true, sepia = false, mica = mica,
            bg = Color(0xFF1C1C1E), bgSide = Color(0xFF252527),
            bgElev = if (mica) rgba(255, 255, 255, 0.05f) else Color(0xFF262628),
            bgElev2 = if (mica) rgba(255, 255, 255, 0.08f) else Color(0xFF313134),
            border = rgba(255, 255, 255, 0.08f), borderStrong = rgba(255, 255, 255, 0.16f),
            text = Color(0xFFDCDCE1), textDim = Color(0xFFA1A1A6), textFaint = Color(0xFF7D7D82),
            accent = a.fill, accentStrong = a.strong, accentInk = a.ink, accent2 = a.second, onAccent = a.on,
            ok = Color(0xFF30D158), warn = Color(0xFFFF9F0A), danger = Color(0xFFFF453A), star = Color(0xFFFFD60A),
            violet = Color(0xFFBF5AF2), chip = rgba(255, 255, 255, 0.07f),
            micaBase = Color(0xFF23262D), micaTint = rgba(30, 30, 33, 0.72f),
        )
        sepia -> Tokens(
            dark = false, sepia = true, mica = mica,
            bg = Color(0xFFF2E8D0), bgSide = Color(0xFFE8DCC0),
            bgElev = if (mica) rgba(255, 250, 235, 0.62f) else Color(0xFFF9F1DE),
            bgElev2 = if (mica) rgba(255, 250, 235, 0.45f) else Color(0xFFEADFC4),
            border = rgba(90, 60, 20, if (mica) 0.12f else 0.14f), borderStrong = rgba(90, 60, 20, 0.26f),
            text = Color(0xFF3F3122), textDim = Color(0xFF6B5A44), textFaint = Color(0xFF8F7E66),
            accent = a.fill, accentStrong = a.strong, accentInk = a.ink, accent2 = a.second, onAccent = a.on,
            ok = Color(0xFF3D7A2E), warn = Color(0xFFA35A00), danger = Color(0xFFB3261E), star = Color(0xFFD19A00),
            violet = Color(0xFF8944AB), chip = rgba(90, 60, 20, 0.08f),
            micaBase = Color(0xFFEADFC2), micaTint = rgba(246, 237, 216, 0.72f),
        )
        else -> Tokens(
            dark = false, sepia = false, mica = mica,
            bg = Color(0xFFF5F5F7), bgSide = Color(0xFFEAEAED),
            bgElev = if (mica) rgba(255, 255, 255, 0.6f) else Color.White,
            bgElev2 = if (mica) rgba(255, 255, 255, 0.45f) else Color(0xFFECECEF),
            border = rgba(0, 0, 0, if (mica) 0.07f else 0.08f), borderStrong = rgba(0, 0, 0, 0.16f),
            text = Color(0xFF1D1D1F), textDim = Color(0xFF5E5E63), textFaint = Color(0xFF848489),
            accent = a.fill, accentStrong = a.strong, accentInk = a.ink, accent2 = a.second, onAccent = a.on,
            ok = Color(0xFF248A3D), warn = Color(0xFFB25000), danger = Color(0xFFD70015), star = Color(0xFFE6A700),
            violet = Color(0xFF8944AB), chip = rgba(0, 0, 0, 0.05f),
            micaBase = Color(0xFFDDE3EC), micaTint = rgba(243, 243, 246, 0.7f),
        )
    }
}

/** O esquema do Material a partir dos tokens: assim todo componente do Material já sai com as cores da Sinapse. */
private fun Tokens.colorScheme(): ColorScheme {
    // O Material quer cores opacas nos fundos: as translúcidas (mica) viram a mistura sobre o fundo.
    fun solid(c: Color) = c.compositeOver(bg)
    val base = if (dark) darkColorScheme() else lightColorScheme()
    return base.copy(
        primary = accent, onPrimary = onAccent,
        primaryContainer = solid(accentSoft), onPrimaryContainer = text,
        inversePrimary = accent2,
        secondary = accentInk, onSecondary = onAccent,
        secondaryContainer = solid(accentSoft), onSecondaryContainer = text,
        tertiary = accent2, onTertiary = onAccent,
        tertiaryContainer = solid(accentSoft), onTertiaryContainer = text,
        background = bg, onBackground = text,
        surface = bg, onSurface = text,
        surfaceVariant = solid(bgElev2), onSurfaceVariant = textDim,
        surfaceTint = Color.Transparent,
        inverseSurface = text, inverseOnSurface = bg,
        error = danger, onError = Color.White, errorContainer = solid(dangerSoft), onErrorContainer = text,
        outline = solid(borderStrong), outlineVariant = solid(border),
        surfaceBright = solid(bgElev), surfaceDim = bg,
        surfaceContainerLowest = solid(bgElev), surfaceContainerLow = solid(bgElev),
        surfaceContainer = solid(bgElev), surfaceContainerHigh = solid(bgElev2), surfaceContainerHighest = solid(bgElev2),
    )
}

// ---- Superfícies ----

/** O fundo de um cartão ou painel (--bg-elev); strong: um degrau acima (--bg-elev-2 no mica). */
@Composable
@ReadOnlyComposable
fun glassFill(strong: Boolean = false): Color {
    val t = LocalTokens.current
    return if (strong && t.mica) t.bgElev2 else t.bgElev
}

/** A borda fina dos painéis (--border). */
@Composable
@ReadOnlyComposable
fun glassBorder(): BorderStroke = BorderStroke(1.dp, LocalTokens.current.border)

/** O fundo das barras (topo e abas), como a barra lateral do PC (--bg-side), ou translúcido no mica. */
@Composable
@ReadOnlyComposable
fun sideFill(): Color {
    val t = LocalTokens.current
    return if (t.mica) t.bgElev2 else t.bgSide
}

/**
 * O fundo da tela. Sólido (--bg) ou o mica do PC sem o papel de parede: a base do mica com dois brilhos, da cor de
 * destaque no canto de cima e do tom complementar no de baixo, sob a camada da cor do tema.
 */
@Composable
fun GlassBackdrop(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val t = LocalTokens.current
    Box(
        modifier.fillMaxSize().drawBehind {
            if (!t.mica) {
                drawRect(t.bg)
                return@drawBehind
            }
            val reach = size.maxDimension * 0.8f
            drawRect(t.micaBase)
            drawRect(Brush.radialGradient(listOf(t.accent.copy(alpha = 0.55f), Color.Transparent), center = Offset(size.width * 0.06f, 0f), radius = reach))
            drawRect(Brush.radialGradient(listOf(t.accent2.copy(alpha = 0.40f), Color.Transparent), center = Offset(size.width, size.height), radius = reach))
            drawRect(t.micaTint)
        },
    ) {
        // Sem isso, o texto sem cor própria sobre o fundo cai no preto padrão e some no tema escuro.
        CompositionLocalProvider(LocalContentColor provides t.text) { content() }
    }
}

// ---- Fonte e tipografia ----

val OpenDyslexic = FontFamily(
    Font(R.font.opendyslexic_regular, FontWeight.Normal),
    Font(R.font.opendyslexic_italic, FontWeight.Normal, FontStyle.Italic),
    Font(R.font.opendyslexic_bold, FontWeight.Bold),
    Font(R.font.opendyslexic_bold_italic, FontWeight.Bold, FontStyle.Italic),
)

private fun typography(family: FontFamily): Typography {
    val base = Typography()
    // A OpenDyslexic é larga e alta: os tamanhos ficam um pouco menores que os do Material. Títulos em negrito (700),
    // como no PC; a OpenDyslexic só tem Regular e Bold.
    fun TextStyle.f(size: Int, line: Int, bold: Boolean = false) =
        copy(fontFamily = family, fontSize = size.sp, lineHeight = line.sp, letterSpacing = 0.sp, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal)
    return Typography(
        displaySmall = base.displaySmall.f(30, 40, bold = true),
        headlineMedium = base.headlineMedium.f(24, 34, bold = true),
        headlineSmall = base.headlineSmall.f(21, 30, bold = true),
        titleLarge = base.titleLarge.f(20, 28, bold = true),
        titleMedium = base.titleMedium.f(16, 24, bold = true),
        titleSmall = base.titleSmall.f(14, 21, bold = true),
        bodyLarge = base.bodyLarge.f(15, 24),
        bodyMedium = base.bodyMedium.f(14, 22),
        bodySmall = base.bodySmall.f(12, 19),
        labelLarge = base.labelLarge.f(13, 19, bold = true),
        labelMedium = base.labelMedium.f(12, 17),
        labelSmall = base.labelSmall.f(12, 16),
    )
}


// Cantos do PC: 7 nos controles e menus, pílula nos chips, 12 nos cartões, 14 nos diálogos e no palco.
private val SinapseShapes = Shapes(
    extraSmall = RoundedCornerShape(7.dp),
    small = RoundedCornerShape(percent = 50),
    medium = RoundedCornerShape(12.dp),
    large = RoundedCornerShape(14.dp),
    extraLarge = RoundedCornerShape(14.dp),
)

@Composable
fun SinapseTheme(appearance: Appearance, content: @Composable () -> Unit) {
    val dark = when (appearance.theme) {
        "dark" -> true
        "light", "sepia" -> false
        else -> isSystemInDarkTheme()
    }
    val sepia = !dark && appearance.theme == "sepia"
    val mica = appearance.backdrop == "mica"
    val dyslexic = appearance.font == "opendyslexic"
    val context = LocalContext.current
    val tokens = remember(dark, sepia, mica, appearance.accent) {
        val palette = if (appearance.accent == "windows") WINDOWS_PALETTE
            else parseHex(appearance.accent)?.let(::paletteFrom) ?: systemPalette(context) ?: WINDOWS_PALETTE
        tokensFor(dark, sepia, mica, palette)
    }
    val scheme = remember(tokens) { tokens.colorScheme() }
    val type = remember(dyslexic) { typography(if (dyslexic) OpenDyslexic else FontFamily.Default) }
    // Os ícones da barra de status acompanham o tema do app, não o do sistema.
    val view = LocalView.current
    SideEffect {
        (view.context as? android.app.Activity)?.window?.let {
            WindowCompat.getInsetsController(it, view).apply {
                isAppearanceLightStatusBars = !dark
                isAppearanceLightNavigationBars = !dark
            }
        }
    }
    MaterialTheme(colorScheme = scheme, typography = type, shapes = SinapseShapes) {
        CompositionLocalProvider(
            LocalTokens provides tokens,
            LocalDyslexic provides dyslexic,
            LocalDark provides dark,
            LocalSepia provides sepia,
            content = content,
        )
    }
}

/** A cor de uma área (#rrggbb da meta), com o fallback cinza. */
fun parseColor(hex: String): Color =
    runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrDefault(Color(0xFF64748B))
