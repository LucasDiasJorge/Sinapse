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
import androidx.compose.ui.graphics.SolidColor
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

// O tema da Sinapse, com os mesmos tokens da versão de PC (extension/styles/base.css, styles/aurora.css,
// styles/sinapse-aurora.css e lib/accent.js): a aurora (fundo profundo com os brilhos rosa e ciano do ícone e o da cor de
// destaque), superfícies de vidro, títulos e leitura em Literata (ou na fonte escolhida), uma cor só de destaque e as
// cores de estado da Apple. O fundo sólido continua como opção: o mesmo tom, liso.

/** A aparência: tema ("system", "dark", "light", "sepia"), fonte, fundo ("mica" = a aurora, ou "solid") e cor de destaque (#rrggbb, "windows" = a paleta padrão do Windows, vazia = a do celular). */
@Immutable
data class Appearance(
    val theme: String = "system",
    val font: String = "opendyslexic",
    val backdrop: String = "mica",
    val accent: String = "",
    /** Estilo: "mono" (preto e branco minimalista, o padrão) ou "aurora". */
    val style: String = "mono",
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
    /** A base da aurora (também o fundo sólido), o véu por cima dos brilhos e as duas cores da marca (as do ícone). */
    val aurBase: Color,
    val aurTint: Color,
    val brand1: Color = BRAND_1,
    val brand2: Color = BRAND_2,
    /** Estilo mono (styles/mono.css): preto e branco, linhas finas, sem brilho nem degradê, cantos retos. */
    val mono: Boolean = false,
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
/** As cores do ícone da Sinapse: o rosa e o ciano das pontas do S (o índigo do meio é o destaque de reserva). */
val BRAND_1 = Color(0xFFFF6FC8)
val BRAND_2 = Color(0xFF4FD8FF)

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

/**
 * O estilo mono (styles/mono.css): preto quase puro, superfícies opacas, bordas de 1 px, nenhuma cor (o destaque é o
 * branco, ou o preto no claro); verde e vermelho discretos só para certo e errado. Claro = o inverso; sépia = papel quente.
 */
fun monoTokens(dark: Boolean, sepia: Boolean): Tokens = when {
    dark -> Tokens(
        dark = true, sepia = false, mica = false, mono = true,
        bg = Color(0xFF0A0A0A), bgSide = Color(0xFF0A0A0A), bgElev = Color(0xFF111111), bgElev2 = Color(0xFF181818),
        border = Color(0xFF262626), borderStrong = Color(0xFF3A3A3A),
        text = Color(0xFFF2F2F2), textDim = Color(0xFFA3A3A3), textFaint = Color(0xFF6B6B6B),
        accent = Color(0xFFF2F2F2), accentStrong = Color.White, accentInk = Color.White, accent2 = Color(0xFFD4D4D4), onAccent = Color(0xFF0A0A0A),
        ok = Color(0xFF5FD38D), warn = Color(0xFFD6B25E), danger = Color(0xFFF07171), star = Color(0xFFE5E5E5),
        violet = Color(0xFFA3A3A3), chip = Color(0xFF181818),
        aurBase = Color(0xFF0A0A0A), aurTint = Color.Transparent, brand1 = Color(0xFFF2F2F2), brand2 = Color(0xFFF2F2F2),
    )
    sepia -> Tokens(
        dark = false, sepia = true, mica = false, mono = true,
        bg = Color(0xFFF4EFE4), bgSide = Color(0xFFF4EFE4), bgElev = Color(0xFFF8F4EB), bgElev2 = Color(0xFFECE5D6),
        border = Color(0xFFDDD3BF), borderStrong = Color(0xFFC8BCA4),
        text = Color(0xFF2A2218), textDim = Color(0xFF5E5243), textFaint = Color(0xFF8C7F6C),
        accent = Color(0xFF2A2218), accentStrong = Color(0xFF1A140C), accentInk = Color(0xFF1A140C), accent2 = Color(0xFF5E5243), onAccent = Color(0xFFF8F4EB),
        ok = Color(0xFF3D7A2E), warn = Color(0xFF8A6A1C), danger = Color(0xFFB3261E), star = Color(0xFF5E5243),
        violet = Color(0xFF5E5243), chip = Color(0xFFECE5D6),
        aurBase = Color(0xFFF4EFE4), aurTint = Color.Transparent, brand1 = Color(0xFF2A2218), brand2 = Color(0xFF2A2218),
    )
    else -> Tokens(
        dark = false, sepia = false, mica = false, mono = true,
        bg = Color.White, bgSide = Color.White, bgElev = Color.White, bgElev2 = Color(0xFFF5F5F5),
        border = Color(0xFFE5E5E5), borderStrong = Color(0xFFCFCFCF),
        text = Color(0xFF0A0A0A), textDim = Color(0xFF525252), textFaint = Color(0xFF8A8A8A),
        accent = Color(0xFF0A0A0A), accentStrong = Color.Black, accentInk = Color.Black, accent2 = Color(0xFF262626), onAccent = Color.White,
        ok = Color(0xFF15803D), warn = Color(0xFF8A6A1C), danger = Color(0xFFB91C1C), star = Color(0xFF404040),
        violet = Color(0xFF525252), chip = Color(0xFFF5F5F5),
        aurBase = Color.White, aurTint = Color.Transparent, brand1 = Color(0xFF0A0A0A), brand2 = Color(0xFF0A0A0A),
    )
}

fun tokensFor(dark: Boolean, sepia: Boolean, mica: Boolean, palette: List<Color>): Tokens {
    val a = accentVars(palette, dark)
    // As superfícies são vidro (styles/aurora.css): translúcidas sobre a aurora; no fundo sólido, a mesma mistura já
    // feita sobre a base, opaca.
    fun glass(c: Color, base: Color) = if (mica) c else c.compositeOver(base)
    return when {
        dark -> {
            val base = Color(0xFF0D0D18)
            Tokens(
                dark = true, sepia = false, mica = mica,
                bg = base, bgSide = glass(rgba(255, 255, 255, 0.045f), base),
                bgElev = glass(rgba(255, 255, 255, 0.045f), base),
                bgElev2 = glass(rgba(255, 255, 255, 0.075f), base),
                border = rgba(255, 255, 255, 0.09f), borderStrong = rgba(255, 255, 255, 0.16f),
                text = Color(0xFFECEAF4), textDim = Color(0xFFAEACBD), textFaint = Color(0xFF858397),
                accent = a.fill, accentStrong = a.strong, accentInk = a.ink, accent2 = a.second, onAccent = a.on,
                ok = Color(0xFF30D158), warn = Color(0xFFFF9F0A), danger = Color(0xFFFF453A), star = Color(0xFFFFD60A),
                violet = Color(0xFFBF5AF2), chip = rgba(255, 255, 255, 0.075f),
                aurBase = base, aurTint = rgba(13, 13, 24, 0.28f),
            )
        }
        sepia -> {
            val base = Color(0xFFEADFC4)
            Tokens(
                dark = false, sepia = true, mica = mica,
                bg = base, bgSide = glass(rgba(255, 249, 234, 0.55f), base),
                bgElev = glass(rgba(255, 249, 234, 0.62f), base),
                bgElev2 = glass(rgba(255, 249, 234, 0.45f), base),
                border = rgba(90, 60, 20, 0.12f), borderStrong = rgba(90, 60, 20, 0.26f),
                text = Color(0xFF3A2D1F), textDim = Color(0xFF6B5A44), textFaint = Color(0xFF8F7E66),
                accent = a.fill, accentStrong = a.strong, accentInk = a.ink, accent2 = a.second, onAccent = a.on,
                ok = Color(0xFF3D7A2E), warn = Color(0xFFA35A00), danger = Color(0xFFB3261E), star = Color(0xFFD19A00),
                violet = Color(0xFF8944AB), chip = rgba(90, 60, 20, 0.08f),
                aurBase = base, aurTint = rgba(242, 232, 208, 0.45f),
            )
        }
        else -> {
            val base = Color(0xFFEFF0F8)
            Tokens(
                dark = false, sepia = false, mica = mica,
                bg = base, bgSide = glass(rgba(255, 255, 255, 0.55f), base),
                bgElev = glass(rgba(255, 255, 255, 0.68f), base),
                bgElev2 = glass(rgba(255, 255, 255, 0.5f), base),
                border = rgba(30, 30, 70, 0.08f), borderStrong = rgba(30, 30, 70, 0.16f),
                text = Color(0xFF1B1A26), textDim = Color(0xFF565469), textFaint = Color(0xFF7F7D92),
                accent = a.fill, accentStrong = a.strong, accentInk = a.ink, accent2 = a.second, onAccent = a.on,
                ok = Color(0xFF248A3D), warn = Color(0xFFB25000), danger = Color(0xFFD70015), star = Color(0xFFE6A700),
                violet = Color(0xFF8944AB), chip = rgba(30, 30, 70, 0.06f),
                aurBase = base, aurTint = rgba(247, 247, 252, 0.4f),
            )
        }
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
 * O fundo da tela. Sólido: a base da aurora, lisa. Aurora (styles/aurora.css): a base com três brilhos suaves, o rosa
 * do ícone no canto de cima à esquerda, a cor de destaque no de cima à direita e o ciano embaixo à direita (na sépia,
 * dois brilhos quentes), sob um véu da cor do tema.
 */
@Composable
fun GlassBackdrop(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val t = LocalTokens.current
    Box(
        modifier.fillMaxSize().drawBehind {
            drawRect(t.aurBase)
            if (!t.mica) return@drawBehind
            val w = size.width
            val h = size.height
            // Brilhos circulares; o raio acompanha o lado maior (o celular em pé é alto e estreito).
            fun glow(color: Color, alpha: Float, x: Float, y: Float, reach: Float) =
                drawRect(Brush.radialGradient(listOf(color.copy(alpha = alpha), color.copy(alpha = alpha * 0.35f), Color.Transparent), center = Offset(x, y), radius = size.maxDimension * reach))
            when {
                t.sepia -> {
                    glow(Color(0xFFD6A050), 0.28f, w * 0.08f, -h * 0.05f, 0.6f)
                    glow(Color(0xFFAA6E46), 0.18f, w * 0.85f, h * 1.1f, 0.65f)
                }
                t.dark -> {
                    glow(t.brand1, 0.42f, w * 0.08f, -h * 0.05f, 0.55f)
                    glow(t.accent, 0.42f, w, 0f, 0.5f)
                    glow(t.brand2, 0.38f, w * 0.85f, h * 1.1f, 0.6f)
                }
                else -> {
                    glow(t.brand1, 0.30f, w * 0.08f, -h * 0.05f, 0.55f)
                    glow(t.accent, 0.18f, w, 0f, 0.5f)
                    glow(t.brand2, 0.16f, w * 0.85f, h * 1.1f, 0.6f)
                }
            }
            drawRect(t.aurTint)
        },
    ) {
        // Sem isso, o texto sem cor própria sobre o fundo cai no preto padrão e some no tema escuro.
        CompositionLocalProvider(LocalContentColor provides t.text) { content() }
    }
}

/** O degradê das barras de progresso e dos destaques: do rosa do ícone à cor de destaque. */
@Composable
@ReadOnlyComposable
fun auroraBrush(): Brush {
    val t = LocalTokens.current
    // No mono, sem degradê: a cor de destaque (branco no escuro, preto no claro), lisa.
    return if (t.mono) SolidColor(t.accent) else Brush.horizontalGradient(listOf(t.brand1, t.accent))
}

// ---- Fonte e tipografia ----

val OpenDyslexic = FontFamily(
    Font(R.font.opendyslexic_regular, FontWeight.Normal),
    Font(R.font.opendyslexic_italic, FontWeight.Normal, FontStyle.Italic),
    Font(R.font.opendyslexic_bold, FontWeight.Bold),
    Font(R.font.opendyslexic_bold_italic, FontWeight.Bold, FontStyle.Italic),
)

/** Literata (SIL OFL 1.1, ver android/FONT-LITERATA-OFL.txt): a serifa dos títulos e da leitura, como na aurora do PC. */
val Literata = FontFamily(
    Font(R.font.literata_regular, FontWeight.Normal),
    Font(R.font.literata_italic, FontWeight.Normal, FontStyle.Italic),
    Font(R.font.literata_bold, FontWeight.Bold),
    Font(R.font.literata_bold_italic, FontWeight.Bold, FontStyle.Italic),
)

/**
 * family: a do texto; display: a dos títulos grandes (a Literata, ou a OpenDyslexic quando ela é a escolhida: a serifa
 * cede à fonte de acessibilidade, como no PC).
 */
private fun typography(family: FontFamily, display: FontFamily): Typography {
    val base = Typography()
    // A OpenDyslexic é larga e alta: os tamanhos ficam um pouco menores que os do Material. Títulos em negrito (700),
    // como no PC; a OpenDyslexic só tem Regular e Bold.
    fun TextStyle.f(size: Int, line: Int, bold: Boolean = false, font: FontFamily = family) =
        copy(fontFamily = font, fontSize = size.sp, lineHeight = line.sp, letterSpacing = 0.sp, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal)
    return Typography(
        displaySmall = base.displaySmall.f(30, 40, bold = true, font = display),
        headlineMedium = base.headlineMedium.f(24, 34, bold = true, font = display),
        headlineSmall = base.headlineSmall.f(21, 30, bold = true, font = display),
        titleLarge = base.titleLarge.f(20, 28, bold = true, font = display),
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


/** O estilo do texto longo de leitura (a .prose do PC): Literata, linhas altas; com a OpenDyslexic, ela mesma. */
@Composable
@ReadOnlyComposable
fun readingStyle(): TextStyle {
    val body = MaterialTheme.typography.bodyLarge
    return if (LocalDyslexic.current) body.copy(lineHeight = 26.sp)
    else if (LocalTokens.current.mono) body.copy(fontSize = 16.sp, lineHeight = 26.sp)
    else body.copy(fontFamily = Literata, fontSize = 16.5.sp, lineHeight = 28.sp)
}

// Cantos do PC: 7 nos controles e menus, pílula nos chips, 12 nos cartões, 14 nos diálogos e no palco.
// No mono, cantos retos (4 e 2 px, como --radius e --radius-sm do styles/mono.css); os chips seguem em pílula.
private val MonoShapes = Shapes(
    extraSmall = RoundedCornerShape(2.dp),
    small = RoundedCornerShape(percent = 50),
    medium = RoundedCornerShape(4.dp),
    large = RoundedCornerShape(4.dp),
    extraLarge = RoundedCornerShape(4.dp),
)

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
    val mono = appearance.style != "aurora"
    val tokens = remember(dark, sepia, mica, appearance.accent, mono) {
        if (mono) return@remember monoTokens(dark, sepia)
        val palette = if (appearance.accent == "windows") WINDOWS_PALETTE
            else parseHex(appearance.accent)?.let(::paletteFrom) ?: systemPalette(context) ?: WINDOWS_PALETTE
        tokensFor(dark, sepia, mica, palette)
    }
    val scheme = remember(tokens) { tokens.colorScheme() }
    // No mono, os títulos ficam na sans do sistema (a serifa é da aurora); a fonte de acessibilidade vale sempre.
    val type = remember(dyslexic, mono) { if (dyslexic) typography(OpenDyslexic, OpenDyslexic) else typography(FontFamily.Default, if (mono) FontFamily.Default else Literata) }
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
    MaterialTheme(colorScheme = scheme, typography = type, shapes = if (mono) MonoShapes else SinapseShapes) {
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
