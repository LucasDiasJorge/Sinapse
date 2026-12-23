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
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalDensity
import com.lucasjorge.sinapse.data.arr
import com.lucasjorge.sinapse.data.bool
import com.lucasjorge.sinapse.data.double
import com.lucasjorge.sinapse.data.obj
import com.lucasjorge.sinapse.data.objects
import com.lucasjorge.sinapse.data.str
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlin.math.abs
import kotlin.math.atan2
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

private class Parsed(val nodes: Map<String, SNode>, val links: Map<String, SLink>, val flows: List<SFlow>, val raw: JsonObject?, val view: Rect = Rect(0f, 0f, STAGE_W, STAGE_H))

private fun nodeWidth(ink: Ink, n: SNode): Float =
    if (n.w > 0) n.w else (max(ink.width(n.label, 15f, true), ink.width(n.sub, 11.5f)) + 44f + 14f).coerceIn(MIN_NODE_W, MAX_NODE_W)

/**
 * O palco do passo para uma tela estreita: aproxima os nós na horizontal até onde não se encostam (e os textos das
 * ligações continuam cabendo) e corta as margens vazias. Com figuras ou áreas, que dependem do palco, fica inteiro.
 */
private fun fit(p: Parsed, ink: Ink): Parsed {
    val figure = listOf("chart", "timeline", "cells").any { p.raw?.obj(it) != null } || zonesOf(p.raw).isNotEmpty()
    if (figure || p.nodes.isEmpty()) return p
    val widths = p.nodes.mapValues { nodeWidth(ink, it.value) }
    val list = p.nodes.values.toList()
    var squeeze = 0.4f
    for (i in list.indices) for (j in i + 1 until list.size) {
        val (a, b) = list[i] to list[j]
        val dx = abs(a.x - b.x)
        if (abs(a.y - b.y) >= NODE_H + 10f || dx < 1f) continue
        val half = (widths.getValue(a.id) + widths.getValue(b.id)) / 2
        val link = p.links.values.firstOrNull { (it.from == a.id && it.to == b.id) || (it.from == b.id && it.to == a.id) }
        val wanted = if (link == null) 14f else max(40f, ink.width(link.label, 12f) + 24f)
        squeeze = max(squeeze, min(1f, (half + min(dx - half, wanted)) / dx))
    }
    val nodes = p.nodes.mapValues { it.value.copy(x = it.value.x * squeeze) }
    var box: Rect? = null
    fun add(left: Float, top: Float, right: Float, bottom: Float) {
        val b = box
        box = if (b == null) Rect(left, top, right, bottom) else Rect(min(b.left, left), min(b.top, top), max(b.right, right), max(b.bottom, bottom))
    }
    nodes.values.forEach { n ->
        val w = widths.getValue(n.id)
        add(n.x - w / 2, n.y - NODE_H / 2 - (if (n.badge.isEmpty()) 0f else 14f), n.x + w / 2, n.y + NODE_H / 2)
        if (n.badge.isNotEmpty()) add(n.x + w / 2 - 16f - ink.width(n.badge, 11f, true), n.y, n.x, n.y)
    }
    p.links.values.forEach { l ->
        val a = nodes[l.from] ?: return@forEach
        val b = nodes[l.to] ?: return@forEach
        val geo = geometry(a, widths.getValue(a.id), b, widths.getValue(b.id), l.bend)
        for (s in 0..4) geo.at(s / 4f).let { add(it.x, it.y, it.x, it.y) }
        if (l.label.isNotEmpty()) geo.at(0.5f).let { m -> (ink.width(l.label, 12f) / 2 + 7f).let { add(m.x - it, m.y - 24f, m.x + it, m.y) } }
    }
    // Com um ou dois nós, sem esta largura mínima eles ficariam enormes.
    val tight = box!!.inflate(16f)
    val grow = max(0f, 380f - tight.width) / 2
    return Parsed(nodes, p.links, p.flows, p.raw, Rect(tight.left - grow, tight.top, tight.right + grow, tight.bottom))
}

/** As áreas da cena, escritas como objeto (por id, como no PC) ou como lista. */
private fun zonesOf(scene: JsonObject?): List<JsonObject> = when (val zones = scene?.get("zones")) {
    is JsonObject -> zones.values.filterIsInstance<JsonObject>()
    is JsonArray -> zones.filterIsInstance<JsonObject>()
    else -> emptyList()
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

private class Ink(val measurer: TextMeasurer, val family: FontFamily?, val density: Density) {
    fun style(size: Float, color: Color, bold: Boolean) = TextStyle(
        fontFamily = family,
        fontSize = with(density) { size.toSp() },
        color = color,
        fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal,
        letterSpacing = TextUnit.Unspecified,
    )

    fun width(s: String, size: Float, bold: Boolean = false): Float =
        measurer.measure(s, style(size, Color.Black, bold), softWrap = false, maxLines = 1).size.width.toFloat()
}

/** Escreve um texto de uma linha; anchor: 0 centro, -1 começa em x, 1 termina em x. */
private fun DrawScope.txt(ink: Ink, s: String, x: Float, y: Float, size: Float, color: Color, bold: Boolean = false, maxW: Float = 330f, anchor: Int = 0, alpha: Float = 1f) {
    if (s.isEmpty()) return
    val r = ink.measurer.measure(s, ink.style(size, color, bold), overflow = TextOverflow.Ellipsis, softWrap = false, maxLines = 1, constraints = Constraints(maxWidth = maxW.toInt().coerceAtLeast(8)))
    val w = r.size.width.toFloat()
    val left = when (anchor) { 0 -> x - w / 2; -1 -> x; else -> x - w }
    drawText(r, color = color, topLeft = Offset(left, y - r.size.height / 2f), alpha = alpha)
}

@Composable
fun SceneStage(scene: JsonObject?, modifier: Modifier = Modifier, animate: Boolean = true) {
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

    val measurer = rememberTextMeasurer()
    val family = MaterialTheme.typography.bodyMedium.fontFamily
    val density = LocalDensity.current
    val ink = remember(measurer, family, density) { Ink(measurer, family, density) }
    val cur = remember(shown, ink) { fit(parse(shown), ink) }
    val prev = remember(before, ink) { fit(parse(before), ink) }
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
        // Um diagrama em pé (poucos nós, um embaixo do outro) não passa de 300 dp de altura.
        Canvas(Modifier.fillMaxWidth().height(min(300f, maxWidth.value * view.height / view.width).dp)) { frame(view, turn = false) }
        Icon(Icons.Outlined.OpenInFull, "Ampliar o diagrama", tint = Sinapse.tokens.textDim, modifier = Modifier.align(Alignment.BottomEnd).padding(8.dp).size(18.dp))
    }

    if (full) {
        Dialog(onDismissRequest = { full = false }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
            Surface(color = Sinapse.tokens.bg, modifier = Modifier.fillMaxSize()) {
                BoxWithConstraints(Modifier.fillMaxSize().clickable(onClickLabel = "Fechar") { full = false }) {
                    val portrait = maxHeight > maxWidth
                    Canvas(Modifier.fillMaxSize().padding(if (portrait) 16.dp else 8.dp)) { frame(cur.view, turn = portrait) }
                    IconButton(onClick = { full = false }, modifier = Modifier.align(Alignment.TopEnd)) { Icon(Icons.Outlined.Close, "Fechar") }
                }
            }
        }
    }
}

private class SceneColors(val surface: Color, val text: Color, val muted: Color, val line: Color, val accent: Color, val bg: Color)

private fun tone(tones: Map<String, Color>, name: String, fallback: Color) = tones[name] ?: fallback

private fun DrawScope.drawStage(ink: Ink, c: SceneColors, tones: Map<String, Color>, prev: Parsed, cur: Parsed, t: Float, time: Long) {
    val isNew = prev.raw == null
    val e = t * t * (3 - 2 * t)

    // Áreas ficam atrás de tudo.
    zonesOf(cur.raw).forEach { z -> drawZone(ink, c, tones, z, if (isNew) 1f else e) }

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
        drawLink(ink, c, tones, link, geo, alpha)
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
    cur.raw?.obj("chart")?.let { drawChart(ink, c, tones, it, alpha) }
    cur.raw?.obj("timeline")?.let { drawTimeline(ink, c, tones, it, alpha) }
    cur.raw?.obj("cells")?.let { cells -> cells.values.filterIsInstance<JsonObject>().forEach { drawCells(ink, c, tones, it, alpha) } }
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

private fun DrawScope.drawLink(ink: Ink, c: SceneColors, tones: Map<String, Color>, link: SLink, geo: Geo, alpha: Float) {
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
        val w = ink.width(link.label, 12f) + 14f
        drawRoundRect(c.bg.copy(alpha = 0.92f * alpha), Offset(mid.x - w / 2, mid.y - 24f), Size(w, 20f), CornerRadius(8f))
        txt(ink, link.label, mid.x, mid.y - 14f, 12f, c.muted.copy(alpha = alpha), maxW = 200f)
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
    txt(ink, ICONS[n.kind] ?: "▢", left + 22f, n.y, 22f, c.text, alpha = alpha)
    val textW = w - 44f - 8f
    val dy = if (n.sub.isNotEmpty()) -10f else 0f
    txt(ink, n.label, left + 44f, n.y + dy, 15f, c.text.copy(alpha = alpha), bold = true, maxW = textW, anchor = -1, alpha = alpha)
    if (n.sub.isNotEmpty()) txt(ink, n.sub, left + 44f, n.y + 11f, 11.5f, c.muted.copy(alpha = alpha), maxW = textW, anchor = -1, alpha = alpha)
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
        txt(ink, n.badge, bx, by, 11f, Color.White.copy(alpha = alpha), bold = true, maxW = 190f, alpha = alpha)
    }
}

private fun DrawScope.drawZone(ink: Ink, c: SceneColors, tones: Map<String, Color>, z: JsonObject, alpha: Float) {
    val x = z.f("x", 380f); val y = z.f("y", 200f); val w = z.f("w", 300f); val h = z.f("h", 200f)
    val color = tone(tones, z.str("tone", "ink"), c.muted)
    val tl = Offset(x - w / 2, y - h / 2)
    drawRoundRect(color.copy(alpha = 0.07f * alpha), tl, Size(w, h), CornerRadius(16f))
    val effect = if (z.str("style") == "dashed") PathEffect.dashPathEffect(floatArrayOf(9f, 7f)) else null
    drawRoundRect(color.copy(alpha = 0.6f * alpha), tl, Size(w, h), CornerRadius(16f), style = Stroke(1.6f, pathEffect = effect))
    val bottom = z.str("labelAt") == "bottom"
    txt(ink, z.str("label"), tl.x + 14f, if (bottom) tl.y + h - 14f else tl.y + 15f, 12.5f, color.copy(alpha = alpha), bold = true, maxW = w - 28f, anchor = -1, alpha = alpha)
}

private fun JsonObject.box(): FloatArray {
    val b = obj("box")
    return floatArrayOf(b?.f("x", 380f) ?: 380f, b?.f("y", 200f) ?: 200f, b?.f("w", 740f) ?: 740f, b?.f("h", 380f) ?: 380f)
}

private fun numbers(a: JsonArray): List<Double> = a.map { (it as? JsonPrimitive)?.doubleOrNull ?: 0.0 }

private fun fmt(v: Double): String = if (v == Math.floor(v)) v.toLong().toString() else "%.1f".format(java.util.Locale.US, v)

private fun DrawScope.drawChart(ink: Ink, c: SceneColors, tones: Map<String, Color>, chart: JsonObject, alpha: Float) {
    val (cx, cy, bw, bh) = chart.box().let { listOf(it[0], it[1], it[2], it[3]) }
    val left = cx - bw / 2; val top = cy - bh / 2
    val title = chart.str("title")
    val unit = chart.str("unit")
    val plotL = left + 58f; val plotR = left + bw - 24f
    val plotT = top + (if (title.isNotEmpty()) 44f else 22f); val plotB = top + bh - 50f
    txt(ink, title, left + 8f, top + 16f, 13.5f, c.text.copy(alpha = alpha), bold = true, maxW = bw - 16f, anchor = -1, alpha = alpha)
    val refs = chart.arr("refs").filterIsInstance<JsonObject>()
    val bars = chart.arr("bars").filterIsInstance<JsonObject>()
    val series = chart.arr("series").filterIsInstance<JsonObject>()
    val isLine = chart.str("type") == "line"
    val values = if (isLine) series.flatMap { s -> s.arr("points").map { (it as? JsonArray)?.getOrNull(1)?.let { v -> (v as? JsonPrimitive)?.doubleOrNull } ?: 0.0 } } else bars.map { it.double("value") }
    val maxV = chart.double("max", Double.NaN).takeUnless { it.isNaN() } ?: (max(values.maxOrNull() ?: 1.0, refs.maxOfOrNull { it.double("value") } ?: 0.0) * 1.18)
    val minV = chart.double("min", 0.0)
    val span = max(1e-9, maxV - minV)
    fun yOf(v: Double) = plotB - ((v - minV) / span).toFloat() * (plotB - plotT)

    // Eixos e grade.
    for (i in 0..4) {
        val v = minV + span * i / 4
        val y = yOf(v)
        drawLine(c.line.copy(alpha = 0.25f * alpha), Offset(plotL, y), Offset(plotR, y), strokeWidth = 1f)
        txt(ink, fmt(v), plotL - 8f, y, 11f, c.muted.copy(alpha = alpha), anchor = 1, maxW = 50f, alpha = alpha)
    }
    chart.str("y").takeIf { it.isNotEmpty() }?.let { txt(ink, it, left + 8f, top + bh - 12f, 11f, c.muted.copy(alpha = alpha), anchor = -1, maxW = 120f, alpha = alpha) }
    chart.str("x").takeIf { it.isNotEmpty() }?.let { txt(ink, it, plotR, top + bh - 12f, 11f, c.muted.copy(alpha = alpha), anchor = 1, maxW = 260f, alpha = alpha) }

    if (!isLine && bars.isNotEmpty()) {
        val slot = (plotR - plotL) / bars.size
        val gap = chart.double("gap", 0.28)
        val barW = slot * (1f - gap.toFloat())
        bars.forEachIndexed { i, b ->
            val col = tone(tones, b.str("tone", "accent"), c.accent)
            val x = plotL + slot * i + (slot - barW) / 2
            val y = yOf(b.double("value"))
            drawRoundRect(col.copy(alpha = 0.9f * alpha), Offset(x, y), Size(barW, max(2f, plotB - y)), CornerRadius(6f))
            if (chart.bool("values") || !chart.containsKey("values")) txt(ink, fmt(b.double("value")) + unit, x + barW / 2, y - 11f, 12f, c.text.copy(alpha = alpha), bold = true, maxW = slot + 20f, alpha = alpha)
            txt(ink, b.str("label"), x + barW / 2, plotB + 14f, 11.5f, c.muted.copy(alpha = alpha), maxW = slot + 10f, alpha = alpha)
            b.str("note").takeIf { it.isNotEmpty() }?.let { txt(ink, it, x + barW / 2, plotB + 30f, 10.5f, col.copy(alpha = alpha), maxW = slot + 14f, alpha = alpha) }
        }
    }
    if (isLine) {
        val allX = series.flatMap { s -> s.arr("points").map { ((it as? JsonArray)?.getOrNull(0) as? JsonPrimitive)?.doubleOrNull ?: 0.0 } }
        val minX = allX.minOrNull() ?: 0.0
        val spanX = max(1e-9, (allX.maxOrNull() ?: 1.0) - minX)
        fun xOf(v: Double) = plotL + ((v - minX) / spanX).toFloat() * (plotR - plotL)
        chart.arr("xticks").filterIsInstance<JsonObject>().forEach { tk -> txt(ink, tk.str("label"), xOf(tk.double("at")), plotB + 14f, 11f, c.muted.copy(alpha = alpha), maxW = 80f, alpha = alpha) }
        series.forEach { s ->
            val col = tone(tones, s.str("tone", "accent"), c.accent)
            val pts = s.arr("points").map { p -> val a = p as? JsonArray; Offset(xOf((a?.getOrNull(0) as? JsonPrimitive)?.doubleOrNull ?: 0.0), yOf((a?.getOrNull(1) as? JsonPrimitive)?.doubleOrNull ?: 0.0)) }
            val path = Path()
            pts.forEachIndexed { i, p -> if (i == 0) path.moveTo(p.x, p.y) else path.lineTo(p.x, p.y) }
            drawPath(path, col.copy(alpha = alpha), style = Stroke(3f, cap = androidx.compose.ui.graphics.StrokeCap.Round, join = androidx.compose.ui.graphics.StrokeJoin.Round))
            if (s.bool("dots")) pts.forEach { drawCircle(col.copy(alpha = alpha), 4.5f, it) }
            pts.lastOrNull()?.let { txt(ink, s.str("label"), it.x - 6f, it.y - 14f, 11.5f, col.copy(alpha = alpha), bold = true, anchor = 1, maxW = 160f, alpha = alpha) }
        }
    }
    // Linhas de referência (metas e limites) e marcas.
    refs.forEach { r ->
        val col = tone(tones, r.str("tone", "warn"), c.accent)
        val y = yOf(r.double("value"))
        drawLine(col.copy(alpha = alpha), Offset(plotL, y), Offset(plotR, y), strokeWidth = 2f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 6f)))
        val below = r.bool("below")
        txt(ink, r.str("label"), if (r.str("at") == "left") plotL + 6f else plotR - 6f, y + if (below) 12f else -11f, 11.5f, col.copy(alpha = alpha), bold = true, anchor = if (r.str("at") == "left") -1 else 1, maxW = 260f, alpha = alpha)
    }
    chart.arr("marks").filterIsInstance<JsonObject>().forEach { m ->
        val col = tone(tones, m.str("tone", "ink"), c.muted)
        val x = if (isLine) {
            val xs = series.flatMap { s -> s.arr("points").map { ((it as? JsonArray)?.getOrNull(0) as? JsonPrimitive)?.doubleOrNull ?: 0.0 } }
            val mn = xs.minOrNull() ?: 0.0
            plotL + ((m.double("at") - mn) / max(1e-9, (xs.maxOrNull() ?: 1.0) - mn)).toFloat() * (plotR - plotL)
        } else plotL + (plotR - plotL) / max(1, bars.size) * (m.double("at").toFloat() + 0.5f)
        drawLine(col.copy(alpha = alpha), Offset(x, plotT), Offset(x, plotB), strokeWidth = 2f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(6f, 5f)))
        txt(ink, m.str("label"), x, plotT - 8f + m.double("row").toFloat() * 14f, 11.5f, col.copy(alpha = alpha), bold = true, maxW = 160f, alpha = alpha)
    }
}

private fun DrawScope.drawTimeline(ink: Ink, c: SceneColors, tones: Map<String, Color>, tl: JsonObject, alpha: Float) {
    val (cx, cy, bw, bh) = tl.box().let { listOf(it[0], it[1], it[2], it[3]) }
    val left = cx - bw / 2; val top = cy - bh / 2
    val lanes = tl.arr("lanes").filterIsInstance<JsonObject>()
    if (lanes.isEmpty()) return
    val span = numbers(tl.arr("span")).let { if (it.size >= 2) it[0] to it[1] else 0.0 to 10.0 }
    val trackL = left + 128f; val trackR = left + bw - 18f
    val rowsT = top + 46f; val rowsB = top + bh - 40f
    val laneH = (rowsB - rowsT) / lanes.size
    fun xOf(v: Double) = trackL + ((v - span.first) / max(1e-9, span.second - span.first)).toFloat() * (trackR - trackL)
    val laneY = lanes.mapIndexed { i, l -> l.str("id") to rowsT + laneH * i + laneH / 2 }.toMap()
    lanes.forEachIndexed { i, l ->
        val y = rowsT + laneH * i + laneH / 2
        drawLine(c.line.copy(alpha = 0.3f * alpha), Offset(trackL, y), Offset(trackR, y), strokeWidth = 1f)
        txt(ink, l.str("label"), left + 8f, y - (if (l.str("sub").isNotEmpty()) 7f else 0f), 12.5f, c.text.copy(alpha = alpha), bold = true, maxW = 114f, anchor = -1, alpha = alpha)
        l.str("sub").takeIf { it.isNotEmpty() }?.let { txt(ink, it, left + 8f, y + 9f, 10.5f, c.muted.copy(alpha = alpha), maxW = 114f, anchor = -1, alpha = alpha) }
    }
    // Eixo.
    val axisY = rowsB + 10f
    drawLine(c.line.copy(alpha = alpha), Offset(trackL, axisY), Offset(trackR, axisY), strokeWidth = 1.5f)
    tl.arr("ticks").filterIsInstance<JsonObject>().forEach { tk ->
        val x = xOf(tk.double("at"))
        drawLine(c.line.copy(alpha = alpha), Offset(x, axisY - 4f), Offset(x, axisY + 4f), strokeWidth = 1.5f)
        txt(ink, tk.str("label"), x, axisY + 16f, 11f, c.muted.copy(alpha = alpha), maxW = 70f, alpha = alpha)
    }
    txt(ink, tl.str("axis"), trackR, top + 16f, 11.5f, c.muted.copy(alpha = alpha), anchor = 1, maxW = 300f, alpha = alpha)
    tl.arr("items").filterIsInstance<JsonObject>().forEach { it ->
        val col = tone(tones, it.str("tone", "accent"), c.accent)
        val style = it.str("style")
        val a = alpha * (if (style == "faint") 0.45f else 1f)
        when (it.str("type")) {
            "bar" -> {
                val y = laneY[it.str("lane")] ?: return@forEach
                val x1 = xOf(it.double("from")); val x2 = xOf(it.double("to"))
                val h = 24f
                drawRoundRect(col.copy(alpha = 0.22f * a), Offset(x1, y - h / 2), Size(x2 - x1, h), CornerRadius(7f))
                val eff = if (style == "dashed" || style == "fail") PathEffect.dashPathEffect(floatArrayOf(6f, 4f)) else null
                drawRoundRect(col.copy(alpha = a), Offset(x1, y - h / 2), Size(x2 - x1, h), CornerRadius(7f), style = Stroke(1.8f, pathEffect = eff))
                txt(ink, it.str("label"), (x1 + x2) / 2, y, 11f, c.text.copy(alpha = a), maxW = max(24f, x2 - x1 - 8f), alpha = a)
            }
            "msg" -> {
                val y1 = laneY[it.str("from")] ?: return@forEach
                val y2 = laneY[it.str("to")] ?: return@forEach
                val x1 = xOf(it.double("at")); val x2 = xOf(it.double("end", it.double("at") + 0.4))
                val eff = if (style == "fail") PathEffect.dashPathEffect(floatArrayOf(6f, 5f)) else null
                drawLine(col.copy(alpha = a), Offset(x1, y1), Offset(x2, y2), strokeWidth = 2.2f, pathEffect = eff)
                drawCircle(col.copy(alpha = a), 4f, Offset(x2, y2))
                txt(ink, it.str("label"), (x1 + x2) / 2 + 8f, (y1 + y2) / 2, 11f, col.copy(alpha = a), bold = true, anchor = -1, maxW = 150f, alpha = a)
            }
            "dot" -> {
                val y = laneY[it.str("lane")] ?: return@forEach
                val x = xOf(it.double("at"))
                drawCircle(col.copy(alpha = a), 6f, Offset(x, y))
                txt(ink, it.str("label"), x, y + if (it.bool("below")) 20f else -18f, 11f, col.copy(alpha = a), bold = true, maxW = 150f, alpha = a)
            }
            "mark" -> {
                val x = xOf(it.double("at"))
                drawLine(col.copy(alpha = a), Offset(x, rowsT - 4f), Offset(x, rowsB), strokeWidth = 2f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(6f, 5f)))
                txt(ink, it.str("label"), x, rowsT - 14f, 11.5f, col.copy(alpha = a), bold = true, maxW = 150f, alpha = a)
            }
        }
    }
}

private fun DrawScope.drawCells(ink: Ink, c: SceneColors, tones: Map<String, Color>, cells: JsonObject, alpha: Float) {
    val items = cells.arr("items").filterIsInstance<JsonObject>()
    if (items.isEmpty()) return
    val x = cells.f("x", 380f); val y = cells.f("y", 200f)
    var cw = cells.f("cw", 96f); val ch = cells.f("ch", 46f)
    val gap = 6f
    // A fileira precisa caber nos 760 do palco.
    if (items.size * cw + (items.size - 1) * gap > 720f) cw = (720f - (items.size - 1) * gap) / items.size
    val total = items.size * cw + (items.size - 1) * gap
    val left = x - total / 2
    val index = cells.double("index", Double.NaN)
    txt(ink, cells.str("label"), left, y - ch / 2 - 22f, 12.5f, c.text.copy(alpha = alpha), bold = true, anchor = -1, maxW = total, alpha = alpha)
    items.forEachIndexed { i, item ->
        val cx = left + i * (cw + gap)
        val col = if (item.str("tone").isEmpty()) c.line else tone(tones, item.str("tone"), c.accent)
        val empty = item.bool("empty")
        val tl = Offset(cx, y - ch / 2)
        if (empty) {
            drawRoundRect(c.line.copy(alpha = 0.6f * alpha), tl, Size(cw, ch), CornerRadius(9f), style = Stroke(1.5f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(5f, 4f))))
        } else {
            drawRoundRect(c.surface.copy(alpha = alpha), tl, Size(cw, ch), CornerRadius(9f))
            if (item.str("tone").isNotEmpty()) drawRoundRect(col.copy(alpha = 0.16f * alpha), tl, Size(cw, ch), CornerRadius(9f))
            drawRoundRect(col.copy(alpha = alpha), tl, Size(cw, ch), CornerRadius(9f), style = Stroke(if (item.bool("hot")) 3f else 1.6f))
            val sub = item.str("sub")
            txt(ink, item.str("t"), cx + cw / 2, y - if (sub.isNotEmpty()) 8f else 0f, 13.5f, c.text.copy(alpha = alpha * (if (item.bool("dim")) 0.45f else 1f)), bold = true, maxW = cw - 8f, alpha = alpha)
            if (sub.isNotEmpty()) txt(ink, sub, cx + cw / 2, y + 11f, 10.5f, c.muted.copy(alpha = alpha), maxW = cw - 8f, alpha = alpha)
        }
        if (!index.isNaN()) txt(ink, fmt(index + i), cx + cw / 2, y + ch / 2 + 12f, 10.5f, c.muted.copy(alpha = alpha), maxW = cw, alpha = alpha)
    }
    cells.arr("pointers").filterIsInstance<JsonObject>().forEach { p ->
        val at = p.double("at").toFloat()
        val col = tone(tones, p.str("tone", "accent"), c.accent)
        val px = left + at * (cw + gap) + cw / 2
        val above = p.str("side") != "below"
        val ty = if (above) y - ch / 2 - 4f else y + ch / 2 + 4f
        val dir = if (above) -1f else 1f
        val path = Path().apply { moveTo(px, ty); lineTo(px - 7f, ty + dir * 11f); lineTo(px + 7f, ty + dir * 11f); close() }
        drawPath(path, col.copy(alpha = alpha))
        txt(ink, p.str("label"), px, ty + dir * 24f, 11.5f, col.copy(alpha = alpha), bold = true, maxW = 120f, alpha = alpha)
    }
}
