package com.lucasjorge.sinapse.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.OpenInFull
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.lerp
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextMotion
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalDensity
import com.lucasjorge.sinapse.data.Area
import com.lucasjorge.sinapse.data.Pt
import com.lucasjorge.sinapse.data.bool
import com.lucasjorge.sinapse.data.double
import com.lucasjorge.sinapse.data.obj
import com.lucasjorge.sinapse.data.objects
import com.lucasjorge.sinapse.data.sampleLink
import com.lucasjorge.sinapse.data.str
import kotlinx.serialization.json.JsonObject
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

// O palco das aulas, como na versão de PC (extension/app/course/scene.js): nós, ligações, pedidos andando (os pontinhos)
// e as figuras (gráfico, linha do tempo, células, áreas). Ao trocar de passo, os nós que continuam deslizam até a nova
// posição, os novos aparecem e os que saem somem. O palco das aulas tem 760 × 400; no celular ele é aproximado (fit) e
// aparece inteiro, na largura da tela. Um toque abre em tela cheia, deitado.

private const val STAGE_W = 760f
private const val STAGE_H = 400f
private const val MIN_NODE_W = 132f
private const val MAX_NODE_W = 224f
private const val NODE_H = 54f

private val ICONS = mapOf(
    "user" to "👤", "phone" to "📱", "server" to "🖥", "db" to "🛢", "cache" to "⚡", "queue" to "☰", "lb" to "⇉",
    "worker" to "⚙", "service" to "⬡", "cdn" to "🌐", "table" to "▦", "index" to "🌳", "box" to "▢", "mail" to "✉", "disk" to "💾",
)

private data class SNode(
    val id: String, val kind: String, val x: Float, val y: Float, val label: String, val sub: String, val tone: String,
    val badge: String, val load: Float, val down: Boolean, val dim: Boolean, val hot: Boolean, val w: Float,
)

private data class SLink(val id: String, val from: String, val to: String, val label: String, val style: String, val bend: Float)
private data class SFlow(val link: String, val back: Boolean, val tone: String, val n: Int, val dur: Float)

/** labels: onde fica o meio do rótulo de cada ligação, a partir do meio dela; plot: as figuras, já montadas. */
private class Parsed(
    val nodes: Map<String, SNode>, val links: Map<String, SLink>, val flows: List<SFlow>, val raw: JsonObject?,
    val view: Rect = Rect(0f, 0f, STAGE_W, STAGE_H), val labels: Map<String, Offset> = emptyMap(), val plot: Plot? = null, val tall: Boolean = false,
)

private val SNode.slim get() = w > 0f && w < 100f

private fun nodeWidth(ink: Ink, n: SNode): Float {
    val text = max(ink.width(n.label, 15f, true), ink.width(n.sub, 11.5f))
    if (n.slim) return max(n.w, min(ink.width(n.label, 15f, true) + 14f, 120f))
    return max(n.w, (text + 44f + 14f).coerceIn(MIN_NODE_W, MAX_NODE_W))
}

/** Os tamanhos de palco de uma figura sozinha na tela, do mais estreito (texto maior no celular) ao mais largo. */
private val FIGURE_SIZES = listOf(500f to 330f, 600f to 350f, 740f to 380f)

/**
 * Monta o passo para uma tela estreita. Um gráfico ou uma linha do tempo sem mais nada usa o palco mais estreito em que
 * os textos cabem. O resto é aproximado (ou afastado) na horizontal até onde nada se encosta, e, com turnable, um fluxo
 * largo demais fica em pé. Por fim, os rótulos vão para lugares livres e as margens vazias são cortadas.
 */
private fun fit(p: Parsed, ink: Ink, turnable: Boolean): Parsed {
    val scene = p.raw ?: return p
    val chart = scene.obj("chart")
    val timeline = scene.obj("timeline")
    val alone = p.nodes.isEmpty() && groups(scene, "cells").isEmpty() && groups(scene, "zones").isEmpty() && (chart == null) != (timeline == null)
    if (alone && (chart ?: timeline)?.obj("box") == null) {
        var best: Plot? = null
        var least = Int.MAX_VALUE
        for ((w, h) in FIGURE_SIZES) {
            val plot = Plot(ink)
            val whole = Area(0f, 0f, w, h)
            chart?.let { plot.chart(it, whole) }
            timeline?.let { plot.timeline(it, whole) }
            plot.settle(view = whole)
            val clashes = plot.clashes()
            if (clashes < least) { best = plot; least = clashes }
            if (clashes == 0) break
        }
        return Parsed(p.nodes, p.links, p.flows, p.raw, crop(emptyList(), best!!), plot = best)
    }

    val widths = p.nodes.mapValues { nodeWidth(ink, it.value) }
    val flat = build(p, ink, widths, turn = false)
    // Células e gráficos só se leem deitados; um fluxo de caixas pode ficar em pé, se assim o texto crescer bastante.
    if (!turnable || p.nodes.size < 3 || chart != null || timeline != null || groups(scene, "cells").isNotEmpty()) return flat
    val tall = build(p, ink, widths, turn = true)
    val crowded = tall.nodes.values.toList().let { list -> list.indices.any { a -> (a + 1 until list.size).any { b -> area(list[a], widths).grow(3f).common(area(list[b], widths)) > 0f } } }
    // O nome de uma área cortado ou embaixo de um nó: melhor deitado.
    val lost = tall.plot?.words.orEmpty().any { word -> word.cut || tall.nodes.values.any { area(it, widths).common(word.area) > 4f } }
    return if (!crowded && !lost && tall.zoom() > flat.zoom() * 1.2f) tall else flat
}

/** Quantos dp vale uma unidade do desenho na largura de um celular. */
private fun Parsed.zoom() = min(370f / view.width, maxHeight() / view.height)

/** A altura máxima do diagrama na página: o que foi posto em pé pode ser mais alto. */
private fun Parsed.maxHeight() = if (tall) 440f else 300f

private fun area(n: SNode, widths: Map<String, Float>) = widths.getValue(n.id).let { Area(n.x - it / 2, n.y - NODE_H / 2, it, NODE_H) }

/** Monta nós, ligações e figuras. turn: troca x por y, e o que ia da esquerda para a direita vai de cima para baixo. */
private fun build(p: Parsed, ink: Ink, widths: Map<String, Float>, turn: Boolean): Parsed {
    val scene = p.raw
    val chart = scene?.obj("chart")
    val timeline = scene?.obj("timeline")
    val spots = p.nodes.mapValues { (_, n) -> if (turn) n.copy(x = n.y, y = n.x) else n }
    val links = if (turn) p.links.mapValues { it.value.copy(bend = -it.value.bend) } else p.links
    val sy = if (turn) stretch(spots.values.toList(), links, scene) else 1f
    val sx = if (chart != null || timeline != null) 1f else squeeze(spots.values.toList(), links, scene, widths, ink, sy, turn)
    val nodes = spots.mapValues { it.value.copy(x = it.value.x * sx, y = it.value.y * sy) }
    val plot = Plot(ink)
    plot.zones(scene, sx, sy, turn)
    plot.cells(scene, sx)
    val whole = Area(10f, 10f, STAGE_W - 20f, STAGE_H - 20f)
    timeline?.let { plot.timeline(it, whole) }
    chart?.let { plot.chart(it, whole) }
    val places = ArrayList<Area>()
    nodes.values.forEach { n ->
        places += area(n, widths)
        if (n.badge.isNotEmpty()) (ink.width(n.badge, 11f, true) + 14f).let { bw -> places += Area(n.x + widths.getValue(n.id) / 2 - 2f - bw, n.y - NODE_H / 2 - 14f, bw, 20f) }
    }
    plot.solid += places
    val paths = links.values.mapNotNull { l ->
        val a = nodes[l.from] ?: return@mapNotNull null
        val b = nodes[l.to] ?: return@mapNotNull null
        val geo = geometry(a, widths.getValue(a.id), b, widths.getValue(b.id), l.bend)
        l to sampleLink(Pt(geo.a.x, geo.a.y), geo.ctrl?.let { Pt(it.x, it.y) }, Pt(geo.b.x, geo.b.y))
    }
    plot.lines += paths.map { it.second }
    val named = paths.filter { it.first.label.isNotEmpty() }
    val tags = plot.settle(named.map { (l, path) -> linkTag(ink, l.label, path) })
    val labels = named.mapIndexed { i, (l, path) -> l.id to path[path.size / 2].let { m -> Offset(tags[i].x + tags[i].w / 2 - m.x, tags[i].y + tags[i].h / 2 - m.y) } }.toMap()
    places += tags
    paths.forEach { (_, path) -> path.forEach { places += Area(it.x, it.y, 0f, 0f) } }
    return Parsed(nodes, links, p.flows, p.raw, crop(places, plot), labels, plot, turn)
}

/**
 * O recorte em volta do desenho. Com um ou dois nós, sem a largura mínima eles ficariam enormes. Se algo cairia embaixo
 * do ícone de ampliar, no canto, sobra uma faixa para ele.
 */
private fun crop(places: List<Area>, plot: Plot): Rect {
    val all = (places + listOfNotNull(plot.bounds())).reduceOrNull { a, b -> min(a.x, b.x).let { x -> min(a.y, b.y).let { y -> Area(x, y, max(a.right, b.right) - x, max(a.bottom, b.bottom) - y) } } }
        ?: return Rect(0f, 0f, STAGE_W, STAGE_H)
    val grow = max(0f, 360f - all.w - 24f) / 2
    val view = Rect(all.x - 12f - grow, all.y - 12f, all.right + 12f + grow, all.bottom + 12f)
    val unit = view.width / 370f
    val corner = Area(view.right - 32f * unit, view.bottom - 30f * unit, 32f * unit, 30f * unit)
    val taken = (places + plot.words.map { it.area }).filter { it.common(corner) > 0f }.maxOfOrNull { it.bottom } ?: return view
    return Rect(view.left, view.top, view.right, max(view.bottom, taken + 28f * unit))
}

/** Em pé: o quanto esticar ou encolher a altura para sobrar espaço entre uma fileira e outra. */
private fun stretch(list: List<SNode>, links: Map<String, SLink>, scene: JsonObject?): Float {
    var scale = 0.3f
    for (i in list.indices) for (j in i + 1 until list.size) {
        val (a, b) = list[i] to list[j]
        val dy = abs(a.y - b.y)
        if (dy < 40f) continue // a mesma fileira
        val link = links.values.firstOrNull { (it.from == a.id && it.to == b.id) || (it.from == b.id && it.to == a.id) }
        val badge = (if (a.y > b.y) a else b).badge.isNotEmpty()
        scale = max(scale, (NODE_H + (if (link == null) 18f else if (link.label.isEmpty() || abs(a.x - b.x) < 8f) 42f else 54f) + (if (badge) 14f else 0f)) / dy)
    }
    // Dentro de uma área, o primeiro nó deixa espaço para o nome dela.
    groups(scene, "zones").forEach { z ->
        val top = z.f("x", 380f) - z.f("w", 300f) / 2
        val bottom = top + z.f("w", 300f)
        list.filter { it.y > top && it.y < bottom }.forEach { n ->
            scale = max(scale, max((NODE_H / 2 + 34f + (if (n.badge.isNotEmpty()) 12f else 0f)) / (n.y - top), (NODE_H / 2 + 10f) / (bottom - n.y)))
        }
    }
    return min(scale, 1.5f)
}

/** O quanto dá para aproximar tudo na horizontal (ou é preciso afastar) sem que nós, áreas e células se encostem. */
private fun squeeze(list: List<SNode>, links: Map<String, SLink>, scene: JsonObject?, widths: Map<String, Float>, ink: Ink, sy: Float, turn: Boolean): Float {
    var scale = 0.35f
    fun need(distance: Float, wanted: Float) {
        if (distance > 0f) scale = max(scale, wanted / distance)
    }
    // Uma distância que hoje já é curta não precisa crescer.
    fun keep(distance: Float, wanted: Float) = need(distance, min(distance, wanted))
    for (i in list.indices) for (j in i + 1 until list.size) {
        val (a, b) = list[i] to list[j]
        val dx = abs(a.x - b.x)
        if (abs(a.y - b.y) * sy >= NODE_H + 8f || dx < 1f) continue
        val link = links.values.firstOrNull { (it.from == a.id && it.to == b.id) || (it.from == b.id && it.to == a.id) }
        // O rótulo que não couber entre os dois sobe; a distância não precisa ser toda dele.
        val gap = if (link == null) 14f else max(if (turn) 28f else 34f, min(ink.width(link.label, 12f) + 20f, 90f).coerceAtMost(dx - (widths.getValue(a.id) + widths.getValue(b.id)) / 2))
        need(dx, (widths.getValue(a.id) + widths.getValue(b.id)) / 2 + gap)
    }
    val rows = groups(scene, "cells")
    rows.forEach { row ->
        val size = CellSize(row, 1f)
        need(size.w, max(30f, cellNeed(ink, row)).coerceAtMost(size.w * 1.15f))
        row.objects("pointers").zipWithNext { a, b ->
            val gap = abs(a.double("at") - b.double("at")).toFloat() * (size.w + size.gap)
            if ((a.str("side") == "above") == (b.str("side") == "above")) keep(gap, (ink.width(a.str("label"), 13f, true) + ink.width(b.str("label"), 13f, true)) / 2 + 10f)
        }
    }
    // Uma faixa (área ou fileira) e os nós: o de dentro continua dentro, o de fora continua fora.
    fun apart(x: Float, w: Float, top: Float, bottom: Float) = list.forEach { n ->
        if ((n.y - top) * sy + NODE_H / 2 < 0 || (n.y - bottom) * sy - NODE_H / 2 > 0) return@forEach
        val away = abs(n.x - x)
        val inside = away <= w / 2
        need(abs(away - w / 2), min(widths.getValue(n.id) / 2 + 9f, abs(away - w / 2) * (if (inside) 2f else 1.4f)))
    }
    groups(scene, "zones").forEach { z ->
        val (x, y) = (z.f("x", 380f) to z.f("y", 200f)).let { if (turn) it.second to it.first else it }
        val (w, h) = (z.f("w", 300f) to z.f("h", 200f)).let { if (turn) it.second to it.first else it }
        apart(x, w, y - h / 2, y + h / 2)
        need(w, min(w * 1.5f, ink.width(z.str("label").uppercase(), 12.5f, true) + 30f))
    }
    rows.forEach { row -> CellSize(row, 1f).let { apart(it.left + it.total / 2, it.total, row.f("y", 200f) - row.f("ch", 40f) / 2 - 24f, row.f("y", 200f) + row.f("ch", 40f) / 2) } }
    // Duas fileiras lado a lado.
    for (i in rows.indices) for (j in i + 1 until rows.size) {
        val (a, b) = CellSize(rows[i], 1f) to CellSize(rows[j], 1f)
        if (abs(rows[i].f("y", 200f) - rows[j].f("y", 200f)) <= 60f) keep(max(a.left, b.left) - min(a.left + a.total, b.left + b.total), 14f)
    }
    return min(scale, 1.9f)
}

private fun JsonObject.f(key: String, fallback: Float = 0f) = double(key, fallback.toDouble()).toFloat()

private fun parse(scene: JsonObject?): Parsed {
    if (scene == null) return Parsed(emptyMap(), emptyMap(), emptyList(), null)
    val nodes = scene.obj("nodes")?.mapNotNull { (id, value) ->
        val n = value as? JsonObject ?: return@mapNotNull null
        id to SNode(
            id, n.str("kind", "box"), n.f("x", 380f), n.f("y", 200f), n.str("label"), n.str("sub"), n.str("tone"), n.str("badge"),
            n.f("load", -1f), n.bool("down"), n.bool("dim"), n.bool("hot"), n.f("w", 0f),
        )
    }?.toMap().orEmpty()
    val links = scene.obj("links")?.mapNotNull { (id, value) ->
        val l = value as? JsonObject ?: return@mapNotNull null
        id to SLink(id, l.str("from"), l.str("to"), l.str("label"), l.str("style"), l.f("bend"))
    }?.toMap().orEmpty()
    val flows = scene.objects("flows").map { SFlow(it.str("link"), it.bool("back"), it.str("tone", "accent"), it.double("n", 3.0).toInt().coerceIn(1, 12), it.f("dur", 2.4f)) }
    return Parsed(nodes, links, flows, scene)
}

@Composable
private fun toneColor(tone: String): Color = when (tone) {
    "ok" -> Sinapse.tokens.ok
    "warn" -> Sinapse.tokens.warn
    "danger" -> Sinapse.tokens.danger
    "violet" -> Sinapse.tokens.violet
    "ink" -> MaterialTheme.colorScheme.onSurfaceVariant
    else -> MaterialTheme.colorScheme.primary
}

private const val LINE = 1.25f

internal class Ink(val measurer: TextMeasurer, val family: FontFamily?, val density: Density) {
    fun style(size: Float, color: Color, bold: Boolean) = TextStyle(
        fontFamily = family,
        fontSize = with(density) { size.toSp() },
        color = color,
        fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal,
        letterSpacing = TextUnit.Unspecified,
        // O desenho é ampliado depois de medido: sem isto, a largura das letras seria arredondada no tamanho pequeno.
        textMotion = TextMotion.Animated,
        // A OpenDyslexic tem linhas muito altas; aqui a altura é a mesma para qualquer fonte.
        lineHeight = with(density) { (size * LINE).toSp() },
        lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None),
    )

    fun width(s: String, size: Float, bold: Boolean = false): Float =
        if (s.isEmpty()) 0f else measurer.measure(s, style(size, Color.Black, bold), softWrap = false, maxLines = 1).size.width.toFloat()

    /** O texto medido para caber em maxW: diminui a letra até 72% e só então corta. */
    fun fitted(s: String, size: Float, bold: Boolean, maxW: Float, lines: Int, align: TextAlign): TextLayoutResult {
        val room = maxW.coerceAtLeast(8f)
        val whole = width(s, size, bold)
        // Em mais de uma linha, quem manda é a palavra mais comprida.
        val need = if (lines == 1 || whole <= room) whole else max(s.split(' ').maxOf { width(it, size, bold) }, whole / lines * 1.12f)
        val fit = if (need <= room) size else size * max(0.72f, room / need * 0.99f)
        val wrap = lines > 1 && whole > room
        return measurer.measure(s, style(fit, Color.Unspecified, bold).copy(textAlign = align), TextOverflow.Ellipsis, softWrap = wrap, maxLines = if (wrap) lines else 1, constraints = Constraints(maxWidth = ceil(room).toInt()))
    }
}

/** Escreve um texto; anchor: 0 centro, -1 começa em x, 1 termina em x. */
private fun DrawScope.txt(ink: Ink, s: String, x: Float, y: Float, size: Float, color: Color, bold: Boolean = false, maxW: Float = 330f, anchor: Int = 0, alpha: Float = 1f, lines: Int = 1) {
    if (s.isEmpty()) return
    val r = ink.fitted(s, size, bold, maxW, lines, if (anchor == 0) TextAlign.Center else TextAlign.Start)
    val w = r.size.width.toFloat()
    val left = when (anchor) { 0 -> x - w / 2; -1 -> x; else -> x - w }
    drawText(r, color = color, topLeft = Offset(left, y - r.size.height / 2f), alpha = alpha)
}

@Composable
fun SceneStage(scene: JsonObject?, modifier: Modifier = Modifier, animate: Boolean = true, turnable: Boolean = false) {
    var shown by remember { mutableStateOf(scene) }
    var before by remember { mutableStateOf<JsonObject?>(null) }
    val t = remember { Animatable(1f) }
    LaunchedEffect(scene) {
        if (scene != shown) {
            before = shown
            shown = scene
            t.snapTo(0f)
            t.animateTo(1f, tween(520))
        }
    }
    // Parado (no artigo, com muitos diagramas na mesma página), os pedidos viram setas: tempo negativo.
    var time by remember { mutableLongStateOf(if (animate) 0L else -1L) }
    if (animate) LaunchedEffect(Unit) { while (true) withFrameMillis { time = it } }

    val measurer = rememberTextMeasurer(cacheSize = 64)
    val family = MaterialTheme.typography.bodyMedium.fontFamily
    val density = LocalDensity.current
    val ink = remember(measurer, family, density) { Ink(measurer, family, density) }
    val cur = remember(shown, ink, turnable) { fit(parse(shown), ink, turnable) }
    val prev = remember(before, ink, turnable) { fit(parse(before), ink, turnable) }
    var full by remember { mutableStateOf(false) }
    val colors = SceneColors(
        surface = MaterialTheme.colorScheme.surfaceContainerHigh,
        text = MaterialTheme.colorScheme.onSurface,
        muted = MaterialTheme.colorScheme.onSurfaceVariant,
        line = MaterialTheme.colorScheme.outline,
        accent = MaterialTheme.colorScheme.primary,
        bg = MaterialTheme.colorScheme.surfaceContainerHigh,
    )
    val tones = mapOf(
        "accent" to Sinapse.tokens.accentInk, "ok" to Sinapse.tokens.ok, "warn" to Sinapse.tokens.warn,
        "danger" to Sinapse.tokens.danger, "violet" to Sinapse.tokens.violet, "ink" to Sinapse.tokens.textDim,
    )

    // Um quadro do diagrama na área inteira do Canvas; deitado (turn), girado para a esquerda.
    fun DrawScope.frame(view: Rect, turn: Boolean) {
        val (w, h) = if (turn) size.height to size.width else size.width to size.height
        val k = min(w / view.width, h / view.height)
        withTransform({
            if (turn) {
                translate(size.width, 0f)
                rotate(90f, Offset.Zero)
            }
            translate((w - view.width * k) / 2, (h - view.height * k) / 2)
            scale(k, k, Offset.Zero)
            translate(-view.left, -view.top)
        }) { drawStage(ink, colors, tones, prev, cur, t.value, time) }
    }

    val ease = t.value * t.value * (3 - 2 * t.value)
    val view = if (prev.raw == null) cur.view else lerp(prev.view, cur.view, ease)
    BoxWithConstraints(
        modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(glassFill(true)).border(glassBorder(), RoundedCornerShape(14.dp))
            .clickable(onClickLabel = "Ampliar o diagrama", role = Role.Button) { full = true },
    ) {
        Canvas(Modifier.fillMaxWidth().height(min(cur.maxHeight(), maxWidth.value * view.height / view.width).dp)) { frame(view, turn = false) }
        Icon(Icons.Outlined.OpenInFull, "Ampliar o diagrama", tint = Sinapse.tokens.textDim, modifier = Modifier.align(Alignment.BottomEnd).padding(8.dp).size(18.dp))
    }

    if (full) {
        Dialog(onDismissRequest = { full = false }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
            Surface(color = Sinapse.tokens.bg, modifier = Modifier.fillMaxSize()) {
                BoxWithConstraints(Modifier.fillMaxSize().clickable(onClickLabel = "Fechar") { full = false }) {
                    val portrait = maxHeight > maxWidth && cur.view.width > cur.view.height
                    Canvas(Modifier.fillMaxSize().padding(if (portrait) 16.dp else 8.dp)) { frame(cur.view, turn = portrait) }
                    IconButton(onClick = { full = false }, modifier = Modifier.align(Alignment.TopEnd)) { Icon(Icons.Outlined.Close, "Fechar") }
                }
            }
        }
    }
}

private class SceneColors(val surface: Color, val text: Color, val muted: Color, val line: Color, val accent: Color, val bg: Color) {
    /** A cor de um papel do desenho; null para um tom da aula. */
    fun role(name: String): Color? = when (name) { "text" -> text; "muted" -> muted; "line" -> line; "bg" -> bg; else -> null }
}

private fun tone(tones: Map<String, Color>, name: String, fallback: Color) = tones[name] ?: fallback

private fun DrawScope.drawStage(ink: Ink, c: SceneColors, tones: Map<String, Color>, prev: Parsed, cur: Parsed, t: Float, time: Long) {
    val isNew = prev.raw == null
    val e = t * t * (3 - 2 * t)

    // Áreas, grades e eixos ficam atrás de tudo.
    val paint = { role: String -> c.role(role) ?: tone(tones, role, c.accent) }
    cur.plot?.drawBack(this, paint, if (isNew) 1f else e)

    // Nós: os que continuam deslizam; os novos entram; os que saem somem.
    val ids = LinkedHashSet<String>().apply { addAll(prev.nodes.keys); addAll(cur.nodes.keys) }
    class Live(val node: SNode, val w: Float, val alpha: Float)
    val live = HashMap<String, Live>()
    for (id in ids) {
        val a = prev.nodes[id]
        val b = cur.nodes[id]
        val node = when {
            a != null && b != null -> b.copy(x = a.x + (b.x - a.x) * e, y = a.y + (b.y - a.y) * e)
            b != null -> b
            else -> a!!
        }
        val alpha = when { isNew -> 1f; a != null && b != null -> 1f; b != null -> e; else -> 1f - e }
        live[id] = Live(node, nodeWidth(ink, node), alpha)
    }

    // Ligações.
    val linkIds = LinkedHashSet<String>().apply { addAll(prev.links.keys); addAll(cur.links.keys) }
    val geometry = HashMap<String, Geo>()
    for (id in linkIds) {
        val link = cur.links[id] ?: prev.links[id] ?: continue
        val a = live[link.from] ?: continue
        val b = live[link.to] ?: continue
        val inCur = cur.links.containsKey(id)
        val alpha = (if (isNew || (inCur && prev.links.containsKey(id))) 1f else if (inCur) e else 1f - e) * min(a.alpha, b.alpha)
        val geo = geometry(a.node, a.w, b.node, b.w, link.bend)
        geometry[id] = geo
        drawLink(ink, c, tones, link, geo, (if (inCur) cur else prev).labels[id] ?: Offset(0f, -14f), alpha)
    }

    // Parado: a ligação com pedidos fica na cor deles, com a seta no sentido em que andam.
    if (time < 0) cur.flows.forEach { f ->
        val geo = geometry[f.link] ?: return@forEach
        drawStillFlow(geo, tone(tones, f.tone, c.accent), f.back)
    }
    // Pedidos andando pelas ligações (só os do passo atual).
    if (time >= 0) cur.flows.forEach { f ->
        val geo = geometry[f.link] ?: return@forEach
        val color = tone(tones, f.tone, c.accent)
        val period = max(0.6f, f.dur) * 1000f
        for (i in 0 until f.n) {
            var s = ((time % period.toLong()) / period + i.toFloat() / f.n) % 1f
            if (f.back) s = 1f - s
            val p = geo.at(s)
            val fade = min(1f, min(s, 1f - s) * 8f) * (if (isNew) 1f else e)
            drawCircle(color.copy(alpha = 0.28f * fade), 7.5f, p)
            drawCircle(color.copy(alpha = fade), 4.2f, p)
        }
    }

    // Nós por cima das linhas.
    for (id in ids) {
        val l = live[id] ?: continue
        drawNode(ink, c, tones, l.node, l.w, l.alpha)
    }

    // Figuras: aparecem com o passo.
    val alpha = if (isNew) 1f else e
    cur.plot?.drawFront(this, paint, alpha)
}

private class Geo(val a: Offset, val ctrl: Offset?, val b: Offset) {
    fun at(s: Float): Offset = if (ctrl == null) Offset(a.x + (b.x - a.x) * s, a.y + (b.y - a.y) * s) else {
        val u = 1 - s
        Offset(u * u * a.x + 2 * u * s * ctrl.x + s * s * b.x, u * u * a.y + 2 * u * s * ctrl.y + s * s * b.y)
    }
}

private fun edge(n: SNode, w: Float, dx: Float, dy: Float, gap: Float = 5f): Offset {
    val hw = w / 2 + gap
    val hh = NODE_H / 2 + gap
    val t = min(if (dx != 0f) hw / abs(dx) else Float.MAX_VALUE, if (dy != 0f) hh / abs(dy) else Float.MAX_VALUE)
    return Offset(n.x + dx * t, n.y + dy * t)
}

private fun geometry(a: SNode, aw: Float, b: SNode, bw: Float, bend: Float): Geo {
    val dx = b.x - a.x
    val dy = b.y - a.y
    val len = max(1f, sqrt(dx * dx + dy * dy))
    val ctrl = if (bend != 0f) Offset((a.x + b.x) / 2 - dy / len * bend, (a.y + b.y) / 2 + dx / len * bend) else null
    val toward = ctrl ?: Offset(b.x, b.y)
    val start = edge(a, aw, toward.x - a.x, toward.y - a.y)
    val end = edge(b, bw, (ctrl?.x ?: a.x) - b.x, (ctrl?.y ?: a.y) - b.y)
    return Geo(start, ctrl, end)
}

private fun DrawScope.drawLink(ink: Ink, c: SceneColors, tones: Map<String, Color>, link: SLink, geo: Geo, label: Offset, alpha: Float) {
    val color = when (link.style) {
        "fail" -> tone(tones, "danger", c.accent)
        else -> c.line
    }.copy(alpha = (if (link.style == "faint") 0.35f else 0.9f) * alpha)
    val path = Path().apply {
        moveTo(geo.a.x, geo.a.y)
        if (geo.ctrl != null) quadraticTo(geo.ctrl.x, geo.ctrl.y, geo.b.x, geo.b.y) else lineTo(geo.b.x, geo.b.y)
    }
    val effect = if (link.style == "dashed" || link.style == "fail") PathEffect.dashPathEffect(floatArrayOf(7f, 6f)) else null
    drawPath(path, color, style = Stroke(width = 2f, pathEffect = effect))
    // Ponta da seta.
    val tip = geo.b
    val from = geo.at(0.94f)
    val angle = atan2(tip.y - from.y, tip.x - from.x)
    val arrow = Path().apply {
        moveTo(tip.x, tip.y)
        lineTo(tip.x - 9f * cos(angle - 0.45f), tip.y - 9f * sin(angle - 0.45f))
        lineTo(tip.x - 9f * cos(angle + 0.45f), tip.y - 9f * sin(angle + 0.45f))
        close()
    }
    drawPath(arrow, color)
    val mid = geo.at(0.5f)
    if (link.style == "fail") {
        val r = 8f
        drawLine(color, Offset(mid.x - r, mid.y - r), Offset(mid.x + r, mid.y + r), strokeWidth = 3f)
        drawLine(color, Offset(mid.x + r, mid.y - r), Offset(mid.x - r, mid.y + r), strokeWidth = 3f)
    }
    if (link.label.isNotEmpty()) {
        val w = min(220f, ink.width(link.label, 12f)) + 6f
        drawRoundRect(c.bg.copy(alpha = 0.7f * alpha), Offset(mid.x + label.x - w / 2, mid.y + label.y - LINK_LABEL_H / 2), Size(w, LINK_LABEL_H), CornerRadius(6f))
        txt(ink, link.label, mid.x + label.x, mid.y + label.y, 12f, c.muted.copy(alpha = alpha), maxW = 220f, alpha = alpha)
    }
}

private fun DrawScope.drawStillFlow(geo: Geo, color: Color, back: Boolean) {
    val tip = geo.at(if (back) 0f else 1f)
    val from = geo.at(if (back) 0.06f else 0.94f)
    val angle = atan2(tip.y - from.y, tip.x - from.x)
    val head = Path().apply {
        moveTo(tip.x, tip.y)
        lineTo(tip.x - 11f * cos(angle - 0.45f), tip.y - 11f * sin(angle - 0.45f))
        lineTo(tip.x - 11f * cos(angle + 0.45f), tip.y - 11f * sin(angle + 0.45f))
        close()
    }
    drawPath(head, color)
}

private fun DrawScope.drawNode(ink: Ink, c: SceneColors, tones: Map<String, Color>, n: SNode, w: Float, alphaIn: Float) {
    val alpha = alphaIn * (if (n.dim) 0.45f else 1f)
    val tint = if (n.tone.isEmpty()) c.line else tone(tones, n.tone, c.accent)
    val left = n.x - w / 2
    val top = n.y - NODE_H / 2
    if (n.hot) drawRoundRect(tint.copy(alpha = 0.22f * alpha), Offset(left - 5f, top - 5f), Size(w + 10f, NODE_H + 10f), CornerRadius(17f))
    drawRoundRect(c.surface.copy(alpha = alpha), Offset(left, top), Size(w, NODE_H), CornerRadius(13f))
    if (n.tone.isNotEmpty()) drawRoundRect(tint.copy(alpha = 0.14f * alpha), Offset(left, top), Size(w, NODE_H), CornerRadius(13f))
    drawRoundRect(tint.copy(alpha = (if (n.tone.isEmpty()) 0.7f else 1f) * alpha), Offset(left, top), Size(w, NODE_H), CornerRadius(13f), style = Stroke(if (n.tone.isEmpty()) 1.5f else 2f))
    // Num nó estreito (uma letra ou um número numa árvore), só o texto, no meio.
    if (!n.slim) txt(ink, ICONS[n.kind] ?: "▢", left + 22f, n.y, 22f, c.text, alpha = alpha)
    val (textX, textW, anchor) = if (n.slim) Triple(n.x, w - 10f, 0) else Triple(left + 44f, w - 44f - 8f, -1)
    // Uma descrição comprida quebra em duas linhas, em vez de ficar minúscula.
    val long = ink.width(n.sub, 11.5f) * 0.85f > textW
    val wide = ink.width(n.label, 15f, true) * 0.8f > textW
    val dy = if (n.sub.isEmpty()) 0f else if (long) -15f else -9f
    txt(ink, n.label, textX, n.y + dy, if (wide) 12.5f else 15f, c.text.copy(alpha = alpha), bold = true, maxW = textW, anchor = anchor, alpha = alpha, lines = if (wide && !long) 2 else 1)
    if (n.sub.isNotEmpty()) txt(ink, n.sub, textX, n.y + (if (long) 9f else if (wide) 17f else 11f), if (long) 10.5f else 11.5f, c.muted.copy(alpha = alpha), maxW = textW, anchor = anchor, alpha = alpha, lines = if (long) 2 else 1)
    if (n.load >= 0f) {
        val lw = (w - 24f)
        val col = if (n.load > 0.85f) tone(tones, "danger", c.accent) else if (n.load > 0.6f) tone(tones, "warn", c.accent) else tone(tones, "ok", c.accent)
        drawRoundRect(c.line.copy(alpha = 0.35f * alpha), Offset(left + 12f, top + NODE_H - 8f), Size(lw, 4f), CornerRadius(2f))
        drawRoundRect(col.copy(alpha = alpha), Offset(left + 12f, top + NODE_H - 8f), Size(lw * n.load.coerceIn(0f, 1f), 4f), CornerRadius(2f))
    }
    if (n.down) {
        val red = tone(tones, "danger", c.accent).copy(alpha = alpha)
        val cx = left + 22f
        drawLine(red, Offset(cx - 11f, n.y - 11f), Offset(cx + 11f, n.y + 11f), strokeWidth = 3.5f)
        drawLine(red, Offset(cx + 11f, n.y - 11f), Offset(cx - 11f, n.y + 11f), strokeWidth = 3.5f)
    }
    if (n.badge.isNotEmpty()) {
        val bw = ink.width(n.badge, 11f, true) + 14f
        val bx = n.x + w / 2 - bw / 2 - 2f
        val by = top - 4f
        drawRoundRect(tint.copy(alpha = alpha), Offset(bx - bw / 2, by - 10f), Size(bw, 20f), CornerRadius(10f))
        txt(ink, n.badge, bx, by, 11f, (if (tint.luminance() > 0.45f) Color.Black else Color.White).copy(alpha = alpha), bold = true, maxW = 190f, alpha = alpha)
    }
}
