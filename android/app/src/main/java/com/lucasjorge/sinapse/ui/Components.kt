package com.lucasjorge.sinapse.ui

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Typeface
import android.net.Uri
import android.text.SpannableStringBuilder
import android.text.method.LinkMovementMethod
import android.text.style.BulletSpan
import android.text.style.LeadingMarginSpan
import android.util.TypedValue
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.height
import androidx.compose.ui.draw.drawBehind
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.res.ResourcesCompat
import androidx.core.text.HtmlCompat
import com.lucasjorge.sinapse.R
import com.lucasjorge.sinapse.data.Category
import com.lucasjorge.sinapse.data.LessonText
import io.noties.markwon.Markwon
import io.noties.markwon.ext.strikethrough.StrikethroughPlugin
import io.noties.markwon.ext.tables.TablePlugin
import io.noties.markwon.linkify.LinkifyPlugin

private var markwon: Markwon? = null

private fun markwon(context: Context): Markwon = markwon ?: Markwon.builder(context.applicationContext)
    .usePlugin(TablePlugin.create(context.applicationContext))
    .usePlugin(StrikethroughPlugin.create())
    .usePlugin(LinkifyPlugin.create())
    .build()
    .also { markwon = it }

/** read: texto de leitura (o passo da aula, o texto do estudo), em Literata e com linhas mais altas, como a .prose do PC. */
private fun TextView.style(color: Color, sizeSp: Float, dyslexic: Boolean, accent: Color, selectable: Boolean = true, read: Boolean = false) {
    setTextColor(color.toArgb())
    setLinkTextColor(accent.toArgb())
    setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
    typeface = when {
        dyslexic -> ResourcesCompat.getFont(context, R.font.opendyslexic)
        read -> ResourcesCompat.getFont(context, R.font.literata)
        else -> Typeface.DEFAULT
    }
    // A altura da linha vem do tamanho da letra, como no PC, e não da altura da fonte: a da OpenDyslexic já é 1,8 vez o tamanho.
    setLineSpacing(textSize * (if (read) 1.75f else 1.55f) - paint.getFontMetricsInt(null), 1f)
    // Sem seleção nem links, o toque passa para quem está por trás (o cartão de flashcard, por exemplo).
    if (selectable) {
        movementMethod = LinkMovementMethod.getInstance()
        setTextIsSelectable(true)
    } else {
        movementMethod = null
        setTextIsSelectable(false)
        isClickable = false
        isFocusable = false
        isLongClickable = false
    }
}

/** Markdown (notas, resumos, respostas da IA), com tabelas, links e código, pelo Markwon. */
@Composable
fun MarkdownText(markdown: String, modifier: Modifier = Modifier, sizeSp: Float = 15f, selectable: Boolean = true, read: Boolean = false) {
    val color = MaterialTheme.colorScheme.onSurface
    val accent = MaterialTheme.colorScheme.primary
    val dyslexic = LocalDyslexic.current
    // [[id|título]] (ligações entre estudos da extensão) vira só o título.
    val text = remember(markdown) { markdown.replace(Regex("\\[\\[[^|\\]]+\\|([^\\]]+)]]"), "$1") }
    AndroidView(
        modifier = modifier,
        factory = { TextView(it) },
        update = { view ->
            view.style(color, sizeSp, dyslexic, accent, selectable, read)
            // Refazer o Markdown só quando o texto muda: o update roda a cada recomposição da tela.
            if (view.tag != text) {
                markwon(view.context).setMarkdown(view, text)
                view.tag = text
            }
        },
    )
}

/** A barra de progresso do PC: trilho de --chip, preenchimento em degradê (do rosa à cor de destaque, como a .progress da aurora) ou na cor dada, cantos redondos. */
@Composable
fun SinapseProgress(progress: Float, modifier: Modifier = Modifier, color: Color? = null, height: androidx.compose.ui.unit.Dp = 4.dp) {
    val track = Sinapse.tokens.chip
    val brush = auroraBrush()
    val value = progress.coerceIn(0f, 1f)
    Box(
        modifier.height(height).drawBehind {
            val r = androidx.compose.ui.geometry.CornerRadius(size.height / 2)
            drawRoundRect(track, cornerRadius = r)
            if (value <= 0f) return@drawBehind
            val filled = size.copy(width = size.width * value)
            if (color != null) drawRoundRect(color, size = filled, cornerRadius = r)
            else drawRoundRect(brush, size = filled, cornerRadius = r)
        },
    )
}

/** A barra fina no topo da aula (a .au-meter do PC): o andamento em degradê, com um brilho embaixo. */
@Composable
fun AuroraMeter(progress: Float, modifier: Modifier = Modifier) {
    val brush = auroraBrush()
    val glow = Sinapse.tokens.accent
    val mono = Sinapse.tokens.mono
    val value = progress.coerceIn(0f, 1f)
    Box(
        modifier.fillMaxWidth().height(if (mono) 2.dp else 3.dp).drawBehind {
            if (value <= 0f) return@drawBehind
            val filled = size.copy(width = size.width * value)
            if (!mono) drawRect(glow.copy(alpha = 0.25f), topLeft = androidx.compose.ui.geometry.Offset(0f, size.height), size = filled.copy(height = size.height * 1.5f))
            drawRoundRect(brush, size = filled, cornerRadius = androidx.compose.ui.geometry.CornerRadius(0f, 0f))
        },
    )
}

/** Listas: o marcador afastado do texto e, nas numeradas (LessonText.numbered), as outras linhas alinhadas depois do número. */
private fun spacedLists(text: CharSequence, gap: Int, hang: Int): CharSequence {
    val out = SpannableStringBuilder(text)
    for (span in out.getSpans(0, out.length, BulletSpan::class.java).sortedByDescending { out.getSpanStart(it) }) {
        val start = out.getSpanStart(span)
        val numbered = out.getOrNull(start) == LessonText.NUMBER
        val style: LeadingMarginSpan = if (numbered) LeadingMarginSpan.Standard(0, hang) else BulletSpan(gap)
        out.setSpan(style, start, out.getSpanEnd(span), out.getSpanFlags(span))
        out.removeSpan(span)
        if (numbered) out.delete(start, start + 1)
    }
    return out
}

/** O HTML curto das aulas (<b>, <code>, <span class="term">, listas). */
@Composable
fun HtmlText(html: String, modifier: Modifier = Modifier, sizeSp: Float = 15f, color: Color = MaterialTheme.colorScheme.onSurface, read: Boolean = false) {
    val accent = MaterialTheme.colorScheme.primary
    val dyslexic = LocalDyslexic.current
    val density = LocalDensity.current
    val spanned = remember(html, density, sizeSp) {
        val prepared = LessonText.numbered(html).replace(Regex("<li>\\s*"), "<li>").replace(Regex("\\s*\\n\\s*"), " ")
        spacedLists(HtmlCompat.fromHtml(prepared, HtmlCompat.FROM_HTML_MODE_COMPACT).trimEnd(), with(density) { 10.dp.roundToPx() }, with(density) { (sizeSp * 1.25f).sp.roundToPx() })
    }
    AndroidView(
        modifier = modifier,
        factory = { TextView(it) },
        update = { view ->
            view.style(color, sizeSp, dyslexic, accent, read = read)
            view.text = spanned
        },
    )
}

/** Um artigo capturado (HTML do Readability), num WebView sem JavaScript, nas cores do tema. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun ArticleView(html: String, modifier: Modifier = Modifier) {
    val bg = MaterialTheme.colorScheme.background.toArgb()
    val fg = MaterialTheme.colorScheme.onSurface
    val accent = MaterialTheme.colorScheme.primary
    val code = MaterialTheme.colorScheme.surfaceVariant
    val dyslexic = LocalDyslexic.current
    fun hex(color: Color) = String.format("#%06X", 0xFFFFFF and color.toArgb())
    val page = remember(html, fg, dyslexic) {
        val font = if (dyslexic) "@font-face{font-family:OD;src:url('file:///android_res/font/opendyslexic_regular.otf')}@font-face{font-family:OD;font-weight:bold;src:url('file:///android_res/font/opendyslexic_bold.otf')}body{font-family:OD,sans-serif}" else "@font-face{font-family:LT;src:url('file:///android_res/font/literata_regular.ttf')}@font-face{font-family:LT;font-style:italic;src:url('file:///android_res/font/literata_italic.ttf')}@font-face{font-family:LT;font-weight:bold;src:url('file:///android_res/font/literata_bold.ttf')}body{font-family:LT,serif;line-height:1.75!important}pre,code,table{font-family:monospace}"
        """<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>$font body{color:${hex(fg)};background:transparent;font-size:16px;line-height:1.6;margin:0 16px 48px;word-wrap:break-word}
        a{color:${hex(accent)}} img,video,iframe{max-width:100%;height:auto} pre{background:${hex(code)};padding:12px;border-radius:8px;overflow-x:auto;font-size:13px;line-height:1.45}
        code{background:${hex(code)};border-radius:4px;padding:1px 4px;font-family:monospace;font-size:.9em} pre code{background:none;padding:0}
        table{border-collapse:collapse;display:block;overflow-x:auto} td,th{border:1px solid ${hex(code)};padding:6px}
        blockquote{border-left:3px solid ${hex(accent)};margin:0;padding-left:12px;opacity:.85}</style></head><body>$html</body></html>"""
    }
    AndroidView(
        modifier = modifier,
        factory = { context ->
            WebView(context).apply {
                setBackgroundColor(bg)
                settings.javaScriptEnabled = false
                settings.allowFileAccess = false
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView, request: android.webkit.WebResourceRequest): Boolean {
                        context.startActivity(Intent(Intent.ACTION_VIEW, request.url))
                        return true
                    }
                }
            }
        },
        // Base em android_res para a página achar a fonte; as imagens do artigo têm endereço completo. Só recarrega
        // quando a página muda: recarregar a cada recomposição piscava e voltava a leitura para o topo.
        update = { view ->
            if (view.tag != page) {
                view.setBackgroundColor(bg)
                view.loadDataWithBaseURL("file:///android_res/", page, "text/html", "utf-8", null)
                view.tag = page
            }
        },
    )
}

fun openUrl(context: Context, url: String) {
    if (url.isBlank()) return
    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
}

/** O selo de uma área: ícone e nome, com a cor dela. */
@Composable
fun CategoryChip(category: Category, modifier: Modifier = Modifier) {
    val color = parseColor(category.color)
    Surface(shape = RoundedCornerShape(50), color = color.copy(alpha = 0.16f), modifier = modifier) {
        Row(Modifier.padding(horizontal = 8.dp, vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("${category.icon} ${category.name}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurface, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
fun Tag(text: String, color: Color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f), modifier: Modifier = Modifier) {
    Surface(shape = RoundedCornerShape(6.dp), color = color, modifier = modifier) {
        Text(text, style = MaterialTheme.typography.labelSmall, modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp), maxLines = 1)
    }
}

@Composable
fun Dot(color: Color, modifier: Modifier = Modifier) {
    Box(modifier.size(8.dp).background(color, CircleShape))
}

@Composable
fun EmptyState(icon: String, title: String, text: String, modifier: Modifier = Modifier) {
    Column(
        modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(icon, style = MaterialTheme.typography.displaySmall)
        Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 12.dp))
        Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp).fillMaxWidth(), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
    }
}

/** "há 3 dias", "hoje", "em 2 dias". */
fun relativeDay(at: Long, now: Long = System.currentTimeMillis()): String {
    if (at <= 0) return ""
    val days = Math.floorDiv(startOfDay(at) - startOfDay(now), 86_400_000L).toInt()
    return when {
        days == 0 -> "hoje"
        days == -1 -> "ontem"
        days == 1 -> "amanhã"
        days < 0 -> "há ${-days} dias"
        else -> "em $days dias"
    }
}

private fun startOfDay(at: Long): Long {
    val calendar = java.util.Calendar.getInstance().apply {
        timeInMillis = at
        set(java.util.Calendar.HOUR_OF_DAY, 0)
        set(java.util.Calendar.MINUTE, 0)
        set(java.util.Calendar.SECOND, 0)
        set(java.util.Calendar.MILLISECOND, 0)
    }
    return calendar.timeInMillis
}

fun formatDateTime(at: Long): String =
    if (at <= 0) "" else java.text.SimpleDateFormat("dd/MM/yyyy HH:mm", java.util.Locale("pt", "BR")).format(java.util.Date(at))

/** O degradê do "continuar" do PC (.cs-resume): destaque a 20% no canto de cima, indo para o fundo do cartão. */
@Composable
fun resumeBrush(): androidx.compose.ui.graphics.Brush {
    val t = Sinapse.tokens
    return androidx.compose.ui.graphics.Brush.linearGradient(listOf(t.accent.copy(alpha = 0.2f), t.bgElev))
}
