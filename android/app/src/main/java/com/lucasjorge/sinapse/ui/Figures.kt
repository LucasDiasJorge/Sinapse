package com.lucasjorge.sinapse.ui

import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.style.TextAlign
import com.lucasjorge.sinapse.data.Area
import com.lucasjorge.sinapse.data.Pt
import com.lucasjorge.sinapse.data.Tag
import com.lucasjorge.sinapse.data.arr
import com.lucasjorge.sinapse.data.bool
import com.lucasjorge.sinapse.data.double
import com.lucasjorge.sinapse.data.obj
import com.lucasjorge.sinapse.data.objects
import com.lucasjorge.sinapse.data.placeLabels
import com.lucasjorge.sinapse.data.sampleLink
import com.lucasjorge.sinapse.data.samplePath
import com.lucasjorge.sinapse.data.str
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import java.math.RoundingMode
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sign
import kotlin.math.sin

// As figuras do palco além dos nós: áreas, fileiras de células, linha do tempo e gráfico. É o desenho de
// extension/app/course/figures.js, com uma diferença: sozinhas na tela, elas ganham um palco mais estreito, para o texto
// ficar legível no celular. Cada figura vira formas soltas (Plot), montadas uma vez por passo; os rótulos que podem andar
// (setas, curvas, marcas) são colocados por placeLabels, onde não cobrem nada.

/** De onde até onde vão as letras na altura do texto medido, do acento da primeira linha à perna da última. */
internal fun inkOf(layout: TextLayoutResult): ClosedFloatingPointRange<Float> {
    val size = with(layout.layoutInput.density) { layout.layoutInput.style.fontSize.toPx() }
    return (layout.firstBaseline - size * 0.9f)..(layout.lastBaseline + size * 0.25f)
}

/** Um texto já medido, no lugar. role: a cor (um tom da aula, "text", "muted" ou "faint"). */
internal class Word(val layout: TextLayoutResult, val role: String, val alpha: Float, var x: Float, var y: Float, val free: Boolean) {
    private val ink = inkOf(layout)
    val w = layout.size.width.toFloat()
    val h = ink.endInclusive - ink.start

    /** O que as letras ocupam de verdade: a linha da fonte é bem mais alta. */
    val area get() = Area(x, y + ink.start, w, h)

    fun moveTo(place: Area) {
        x = place.x
        y = place.y - ink.start
    }
    val cut get() = layout.hasVisualOverflow
}

private sealed interface Shape
private class Box(val area: Area, val radius: Float, val role: String, val fill: Float, val stroke: Float, val width: Float, val dash: Float, val alpha: Float, val base: Boolean) : Shape
private class Line(val points: List<Pt>, val role: String, val width: Float, val dash: Float, val arrow: Boolean, val alpha: Float) : Shape
private class Dot(val x: Float, val y: Float, val radius: Float, val role: String) : Shape
private class Tip(val x: Float, val y: Float, val up: Boolean, val role: String) : Shape

/** As formas e os textos das figuras de um passo, com o que os outros rótulos não podem cobrir. */
internal class Plot(private val ink: Ink) {
    /** A largura de um texto de uma linha. */
    fun ink(s: String, size: Float, bold: Boolean) = ink.width(s, size, bold)

    private val back = ArrayList<Shape>()
    private val front = ArrayList<Shape>()
    val words = ArrayList<Word>()
    private val waiting = ArrayList<Pair<Word, Tag>>()
    val solid = ArrayList<Area>()
    val lines = ArrayList<List<Pt>>()

    fun zone(area: Area, role: String, dash: Boolean, alpha: Float) {
        back += Box(area, 16f, role, 0.07f, 0.6f, 1.6f, if (dash) 9f else 0f, alpha, base = false)
    }

    fun box(area: Area, role: String, radius: Float = 7f, fill: Float = 0.2f, stroke: Float = 1f, width: Float = 1.6f, dash: Float = 0f, alpha: Float = 1f, base: Boolean = true) {
        front += Box(area, radius, role, fill, stroke, width, dash, alpha, base)
        solid += area
    }

    /** Uma linha; solid = false para grades e eixos, que podem passar por baixo de um rótulo. */
    fun line(points: List<Pt>, role: String, width: Float = 1.5f, dash: Float = 0f, arrow: Boolean = false, alpha: Float = 1f, solid: Boolean = true, behind: Boolean = false) {
        (if (behind) back else front) += Line(points, role, width, dash, arrow, alpha)
        if (solid) lines += points
    }

    fun dot(x: Float, y: Float, radius: Float, role: String, solid: Boolean = true) {
        front += Dot(x, y, radius, role)
        if (solid) this.solid += Area(x - radius, y - radius, radius * 2, radius * 2)
    }

    fun tip(x: Float, y: Float, up: Boolean, role: String) {
        front += Tip(x, y, up, role)
        solid += Area(x - 7f, if (up) y else y - 11f, 14f, 11f)
    }

    /** Um texto parado: x é o centro (anchor 0), o começo (-1) ou o fim (1); y, o meio da altura (ou o topo, ou a base). */
    fun word(s: String, x: Float, y: Float, size: Float, role: String, bold: Boolean = false, maxW: Float = 330f, anchor: Int = 0, lines: Int = 1, alpha: Float = 1f, inside: Boolean = false, top: Boolean = false, bottom: Boolean = false) {
        if (s.isBlank()) return
        val layout = ink.fitted(s, size, bold, maxW, lines, when (anchor) { 0 -> TextAlign.Center; -1 -> TextAlign.Start; else -> TextAlign.End })
        val w = layout.size.width.toFloat()
        val left = when (anchor) { 0 -> x - w / 2; -1 -> x; else -> x - w }
        val word = Word(layout, role, alpha, left, if (top) y else if (bottom) y - layout.size.height else y - layout.size.height / 2f, free = false)
        words += word
        if (!inside) solid += word.area
    }

    /** Um texto que procura um lugar livre ao longo de um caminho. */
    fun label(s: String, path: List<Pt>, size: Float, role: String, bold: Boolean = false, end: String = "", below: Boolean = false, maxW: Float = 330f, alpha: Float = 1f) {
        if (s.isBlank()) return
        val word = Word(ink.fitted(s, size, bold, maxW, 1, TextAlign.Center), role, alpha, 0f, 0f, free = true)
        words += word
        waiting += word to Tag(word.w, word.h, path, end, below)
    }

    /** Coloca os rótulos livres. extra: os das ligações entre nós, que são desenhados com elas. → o lugar dos extra. */
    fun settle(extra: List<Tag> = emptyList(), view: Area? = null): List<Area> {
        val places = placeLabels(waiting.map { it.second } + extra, solid, lines, view)
        waiting.forEachIndexed { i, (word, _) -> word.moveTo(places[i]) }
        val used = waiting.size
        waiting.clear()
        return places.drop(used)
    }

    /** Quantos textos ficaram cortados, um em cima do outro ou em cima de uma caixa. */
    fun clashes(): Int {
        val free = words.filter { it.free }
        var n = words.count { it.cut }
        words.forEachIndexed { i, a -> for (j in i + 1 until words.size) if (a.area.common(words[j].area) > 12f) n++ }
        val texts = words.map { it.area }.toSet()
        free.forEach { w -> n += solid.count { it !in texts && it.common(w.area) > 12f } }
        return n
    }

    /** O retângulo com tudo dentro. */
    fun bounds(): Area? {
        val all = ArrayList<Area>()
        (back + front).forEach { s ->
            when (s) {
                is Box -> all += s.area
                is Line -> s.points.forEach { all += Area(it.x, it.y, 0f, 0f) }
                is Dot -> all += Area(s.x - s.radius, s.y - s.radius, s.radius * 2, s.radius * 2)
                is Tip -> all += Area(s.x - 7f, s.y - 11f, 14f, 22f)
            }
        }
        words.forEach { all += it.area }
        return all.reduceOrNull { a, b -> min(a.x, b.x).let { x -> min(a.y, b.y).let { y -> Area(x, y, max(a.right, b.right) - x, max(a.bottom, b.bottom) - y) } } }
    }

    fun drawBack(scope: DrawScope, paint: (String) -> Color, alpha: Float) = back.forEach { scope.draw(it, paint, alpha) }

    fun drawFront(scope: DrawScope, paint: (String) -> Color, alpha: Float) {
        front.forEach { scope.draw(it, paint, alpha) }
        words.forEach { w ->
            // Um fundo leve no rótulo solto: a linha que passar por baixo não corta as letras.
            if (w.free) scope.drawRoundRect(paint("bg").copy(alpha = 0.7f * alpha), Offset(w.x - 2f, w.area.y - 1f), Size(w.w + 4f, w.h + 2f), CornerRadius(5f))
            scope.drawText(w.layout, paint(w.role), Offset(w.x, w.y), alpha = alpha * w.alpha)
        }
    }

    private fun DrawScope.draw(s: Shape, paint: (String) -> Color, alphaIn: Float) {
        when (s) {
            is Box -> {
                val color = paint(s.role)
                val alpha = alphaIn * s.alpha
                val at = Offset(s.area.x, s.area.y)
                val size = Size(s.area.w, s.area.h)
                val corner = CornerRadius(s.radius)
                if (s.base) drawRoundRect(paint("bg").copy(alpha = alpha), at, size, corner)
                if (s.fill > 0f) drawRoundRect(color.copy(alpha = s.fill * alpha), at, size, corner)
                if (s.width > 0f) drawRoundRect(color.copy(alpha = s.stroke * alpha), at, size, corner, style = Stroke(s.width, pathEffect = dash(s.dash)))
            }
            is Line -> {
                val color = paint(s.role).copy(alpha = s.alpha * alphaIn)
                val path = Path().apply { s.points.forEachIndexed { i, p -> if (i == 0) moveTo(p.x, p.y) else lineTo(p.x, p.y) } }
                drawPath(path, color, style = Stroke(s.width, cap = StrokeCap.Round, join = StrokeJoin.Round, pathEffect = dash(s.dash)))
                if (s.arrow) {
                    val tip = s.points.last()
                    val from = s.points[s.points.size - 2]
                    val angle = atan2(tip.y - from.y, tip.x - from.x)
                    drawPath(Path().apply {
                        moveTo(tip.x, tip.y)
                        lineTo(tip.x - 10f * cos(angle - 0.45f), tip.y - 10f * sin(angle - 0.45f))
                        lineTo(tip.x - 10f * cos(angle + 0.45f), tip.y - 10f * sin(angle + 0.45f))
                        close()
                    }, color)
                }
            }
            is Dot -> drawCircle(paint(s.role).copy(alpha = alphaIn), s.radius, Offset(s.x, s.y))
            is Tip -> {
                val dir = if (s.up) 1f else -1f
                drawPath(Path().apply { moveTo(s.x, s.y); lineTo(s.x - 7f, s.y + dir * 11f); lineTo(s.x + 7f, s.y + dir * 11f); close() }, paint(s.role).copy(alpha = alphaIn))
            }
        }
    }

    private fun dash(size: Float) = if (size > 0f) PathEffect.dashPathEffect(floatArrayOf(size, size * 0.8f)) else null
}

private val NUMBER: NumberFormat = NumberFormat.getNumberInstance(Locale("pt", "BR")).apply { maximumFractionDigits = 1; roundingMode = RoundingMode.HALF_UP }

/** Um número como a tela mostra: vírgula decimal, uma casa no máximo, e a unidade (%, /s grudados; o resto com espaço). */
internal fun formatValue(value: Double, unit: String = ""): String {
    if (value.isNaN()) return "—"
    if (unit == "ms" && abs(value) >= 1000) return "${NUMBER.format(value / 1000)} s"
    val n = NUMBER.format(value)
    return if (unit.isEmpty()) n else if (unit == "%" || unit.startsWith("/")) "$n$unit" else "$n $unit"
}

/** Um passo "redondo" para dividir range em cerca de count partes (1, 2, 2,5, 5 × 10^k). */
internal fun niceStep(range: Double, count: Int = 4): Double {
    if (range <= 0) return 1.0
    val raw = range / count
    val mag = 10.0.pow(floor(log10(raw)))
    val norm = raw / mag
    return (if (norm <= 1) 1.0 else if (norm <= 2) 2.0 else if (norm <= 2.5) 2.5 else if (norm <= 5) 5.0 else 10.0) * mag
}

private fun JsonObject.f(key: String, fallback: Float = 0f) = double(key, fallback.toDouble()).toFloat()
private fun JsonObject.number(key: String): Double? = (this[key] as? JsonPrimitive)?.doubleOrNull
private fun JsonObject.any(key: String): String = (this[key] as? JsonPrimitive)?.let { if (it.isString) it.content else it.doubleOrNull?.let(::formatValue) }.orEmpty()
private fun JsonObject.role(fallback: String) = str("tone").ifEmpty { fallback }

/** Os objetos de um campo escrito por id (como no PC) ou como lista. */
internal fun groups(scene: JsonObject?, key: String): List<JsonObject> = when (val value = scene?.get(key)) {
    is JsonObject -> value.values.filterIsInstance<JsonObject>()
    is JsonArray -> value.filterIsInstance<JsonObject>()
    else -> emptyList()
}

private fun boxOf(figure: JsonObject, whole: Area): Area {
    val b = figure.obj("box") ?: return whole
    val w = b.f("w", 740f)
    val h = b.f("h", 380f)
    return Area(b.f("x", 380f) - w / 2, b.f("y", 200f) - h / 2, w, h)
}

/** sx e sy aproximam tudo, como nos nós; turn troca x por y. */
internal fun Plot.zones(scene: JsonObject?, sx: Float, sy: Float, turn: Boolean) = groups(scene, "zones").forEach { z ->
    val (x, y) = (z.f("x", 380f) to z.f("y", 200f)).let { if (turn) it.second to it.first else it }
    val (w, h) = (z.f("w", 300f) to z.f("h", 200f)).let { if (turn) it.second to it.first else it }
    val area = Area((x - w / 2) * sx, (y - h / 2) * sy, w * sx, h * sy)
    val role = z.role("ink")
    zone(area, role, z.str("style") == "dashed", if (z.str("style") == "faint") 0.45f else 1f)
    word(z.str("label").uppercase(), area.x + 14f, if (z.str("labelAt") == "bottom") area.bottom - 15f else area.y + 16f, 12.5f, role, bold = true, maxW = area.w - 28f, anchor = -1)
}

internal class CellSize(row: JsonObject, squeeze: Float) {
    val count = row.arr("items").size
    val w = row.f("cw", 56f) * squeeze
    val gap = row.f("gap", 6f) * squeeze
    val total = count * w + max(0, count - 1) * gap
    val left = row.f("x", 380f) * squeeze - total / 2
}

/** A largura que o maior texto de uma fileira de células pede. */
internal fun cellNeed(ink: Ink, row: JsonObject): Float = row.objects("items").maxOfOrNull { max(ink.width(it.any("t"), 14f, true), ink.width(it.any("sub"), 11f)) + 12f } ?: 0f

internal fun Plot.cells(scene: JsonObject?, squeeze: Float) = groups(scene, "cells").forEach { row ->
    val size = CellSize(row, squeeze)
    val h = row.f("ch", 40f)
    val top = row.f("y", 200f) - h / 2
    val index = row.number("index")
    // O nome fica acima dos ponteiros de cima e não invade a fileira ao lado.
    val next = groups(scene, "cells").filter { it !== row && abs(it.f("y", 200f) - row.f("y", 200f)) < 60f }.map { CellSize(it, squeeze).left }.filter { it > size.left }.minOrNull()
    val raise = (if (index != null) 21f else 7f) + (if (row.objects("pointers").any { it.str("side") == "above" }) 26f else 0f)
    word(row.str("label"), size.left, top - raise, 13f, "muted", bold = true, maxW = min(max(size.total, 260f), next?.let { it - size.left - 10f } ?: 400f), anchor = -1, lines = 2, bottom = true)
    row.arr("items").forEachIndexed { i, value ->
        val item = value as? JsonObject
        val x = size.left + i * (size.w + size.gap)
        val dim = if (item?.bool("dim") == true) 0.45f else 1f
        val area = Area(x, top, size.w, h)
        val tone = item?.str("tone").orEmpty()
        when {
            item?.bool("empty") == true -> box(area, "line", 8f, fill = 0f, width = 1.4f, dash = 4f, base = false)
            tone.isEmpty() -> box(area, if (item?.bool("hot") == true) "danger" else "line", 8f, fill = 0f, width = if (item?.bool("hot") == true) 2.6f else 1.4f, alpha = dim)
            else -> box(area, if (item?.bool("hot") == true) "danger" else tone, 8f, fill = 0.16f, width = if (item?.bool("hot") == true) 2.6f else 1.6f, alpha = dim)
        }
        val sub = item?.any("sub").orEmpty()
        val mid = top + h / 2
        word(item?.any("t") ?: (value as? JsonPrimitive)?.content.orEmpty(), x + size.w / 2, mid - (if (sub.isNotEmpty()) 9f else 0f), 14f, "text", bold = true, maxW = size.w - 6f, alpha = dim, inside = true, lines = if (sub.isEmpty() && h >= 40f) 2 else 1)
        if (sub.isNotEmpty()) word(sub, x + size.w / 2, mid + 11f, 11f, "muted", maxW = size.w - 4f, alpha = dim, inside = true)
        if (index != null) word(formatValue(index + i), x + size.w / 2, top - 11f, 11f, "muted", maxW = size.w)
    }
    // Um ponteiro fica embaixo, a não ser que peça above; dois na mesma célula vão um depois do outro.
    val used = HashMap<Pair<Double, Boolean>, Int>()
    row.objects("pointers").forEach { p ->
        val at = p.double("at").coerceIn(-0.5, size.count - 0.5)
        val above = p.str("side") == "above"
        val x = size.left + at.toFloat() * (size.w + size.gap) + size.w / 2
        val y = if (above) top - (if (index != null) 21f else 5f) else top + h + 5f
        val row2 = used.merge(at to above, 1, Int::plus)!! - 1
        if (row2 == 0) tip(x, y, up = !above, p.role("accent"))
        word(p.str("label"), x, if (above) y - 20f - row2 * 17f else y + 20f + row2 * 17f, 13f, p.role("accent"), bold = true, maxW = 220f)
    }
}

internal fun Plot.timeline(tl: JsonObject, whole: Area) {
    val box = boxOf(tl, whole)
    val lanes = tl.objects("lanes")
    val items = tl.objects("items")
    if (lanes.isEmpty()) return
    val times = items.flatMap { item -> listOfNotNull(item.takeIf { it.str("type") == "bar" }?.number("from"), item.number("to"), item.number("at"), item.number("end")) }
    val span = tl.arr("span").mapNotNull { (it as? JsonPrimitive)?.doubleOrNull }.takeIf { it.size == 2 } ?: listOf(min(0.0, times.minOrNull() ?: 0.0), max(1.0, times.maxOrNull() ?: 1.0))
    val nameW = (box.w * 0.2f).coerceIn(92f, 132f)
    val x0 = box.x + nameW + 14f
    val x1 = box.right - 22f
    val top = box.y + 38f
    val bottom = box.bottom - 38f
    val gap = (bottom - top) / lanes.size
    val laneY = lanes.mapIndexed { i, l -> l.str("id") to top + gap * (i + 0.5f) }.toMap()
    fun xOf(t: Double) = x0 + ((t - span[0]) / (span[1] - span[0]).let { if (it == 0.0) 1.0 else it }).toFloat() * (x1 - x0)
    val barH = (gap * 0.42f).coerceIn(20f, 30f)

    lanes.forEach { l ->
        val y = laneY.getValue(l.str("id"))
        line(listOf(Pt(x0 - 6f, y), Pt(x1, y)), "line", 1.1f, dash = 4f, alpha = 0.7f, solid = false, behind = true)
        val sub = l.str("sub")
        word(l.str("label"), x0 - 14f, if (sub.isEmpty()) y else y + 2f, 13.5f, l.role("text"), bold = true, maxW = nameW, anchor = 1, lines = 2, bottom = sub.isNotEmpty())
        word(sub, x0 - 14f, y, 11.5f, "muted", maxW = nameW, anchor = 1, lines = 2, top = true)
    }
    line(listOf(Pt(x0, bottom + 10f), Pt(x1 + 10f, bottom + 10f)), "muted", 1.4f, arrow = true, solid = false, behind = true)
    // À esquerda do ícone de ampliar.
    word(tl.str("axis").ifEmpty { "tempo" }, x1 - 34f, bottom + 43f, 12f, "muted", anchor = 1)
    tl.objects("ticks").forEach { tk ->
        val x = xOf(tk.double("at"))
        line(listOf(Pt(x, bottom + 6f), Pt(x, bottom + 14f)), "muted", 1.4f, solid = false, behind = true)
        word(tk.any("label"), x, bottom + 25f, 12f, "muted")
    }

    items.forEach { item ->
        val style = item.str("style")
        val dash = when (style) { "dashed" -> 6f; "fail" -> 4f; else -> 0f }
        val alpha = if (style == "faint") 0.5f else 1f
        val label = item.str("label")
        when (item.str("type")) {
            "bar" -> {
                val y = laneY[item.str("lane")] ?: return@forEach
                val a = xOf(item.double("from"))
                val b = xOf(item.double("to"))
                box(Area(a, y - barH / 2, b - a, barH), if (style == "fail") "danger" else item.role("accent"), 6f, fill = if (style == "dashed") 0.1f else 0.24f, width = 1.6f, dash = dash, alpha = alpha)
                if (ink(label, 12.5f, true) * 0.86f < b - a - 6f) word(label, (a + b) / 2, y, 12.5f, "text", bold = true, maxW = b - a - 6f, alpha = alpha, inside = true)
                else label(label, sampleLink(Pt(a, y - barH / 2 + 2f), null, Pt(b, y - barH / 2 + 2f)), 12.5f, "text", bold = true, alpha = alpha)
            }
            "dot" -> {
                val y = laneY[item.str("lane")] ?: return@forEach
                val x = xOf(item.double("at"))
                dot(x, y, 6.5f, item.role("accent"))
                val below = item.bool("below")
                val edge = y + if (below) 6f else -6f
                label(label, sampleLink(Pt(x - 30f, edge), null, Pt(x + 30f, edge)), 12.5f, "text", bold = true, below = below)
            }
            "msg" -> {
                val ya = laneY[item.str("from")] ?: return@forEach
                val yb = laneY[item.str("to")] ?: return@forEach
                val dir = sign(yb - ya).let { if (it == 0f) 1f else it }
                val path = sampleLink(Pt(xOf(item.double("at")), ya + dir * 7f), null, Pt(xOf(item.double("end", item.double("at"))), yb - dir * 8f))
                line(path, if (style == "fail") "danger" else item.role("accent"), 1.9f, dash, arrow = true, alpha = alpha)
                label(label, path, 12.5f, "muted", alpha = alpha)
            }
            "mark" -> {
                val x = xOf(item.double("at"))
                line(sampleLink(Pt(x, top - 10f), null, Pt(x, bottom + 4f)), item.role("warn"), 1.6f, dash = 5f, behind = true)
                label(label, sampleLink(Pt(x - 40f, top - 10f), null, Pt(x + 40f, top - 10f)), 12.5f, item.role("warn"), bold = true)
            }
        }
    }
}

internal fun Plot.chart(chart: JsonObject, whole: Area) {
    val box = boxOf(chart, whole)
    val unit = chart.str("unit")
    val title = chart.str("title")
    val line = chart.str("type") == "line"
    val bars = if (line) emptyList() else chart.objects("bars")
    val series = if (line) chart.objects("series") else emptyList()
    val refs = chart.objects("refs")
    val points = series.map { s -> s.arr("points").mapNotNull { p -> (p as? JsonArray)?.map { (it as? JsonPrimitive)?.doubleOrNull ?: 0.0 }?.takeIf { it.size >= 2 } } }

    // Os rótulos das barras quebram em até duas linhas; o eixo de baixo abre espaço para eles.
    val x0 = box.x + 58f
    val x1 = box.right - 14f
    val band = if (bars.isEmpty()) 0f else (x1 - x0) / bars.size
    val two = bars.any { ink(it.str("label"), 12.5f, false) > band - 6f }
    val y0 = box.y + 8f + (if (title.isEmpty()) 0f else 26f) + (if (chart.str("y").isEmpty()) 8f else 24f)
    val y1 = box.bottom - (if (chart.str("x").isEmpty()) 28f else 46f) - (if (two) 14f else 0f)
    word(title, box.x + 8f, box.y + 14f, 15f, "text", bold = true, maxW = box.w - 16f, anchor = -1)
    word(chart.str("y"), box.x + 8f, y0 - 16f, 12f, "muted", anchor = -1)
    word(chart.str("x"), x1 - 42f, box.bottom - 10f, 12f, "muted", anchor = 1)

    val values = bars.map { it.double("value") } + points.flatten().map { it[1] } + refs.map { it.double("value") }
    val lo = chart.number("min") ?: min(0.0, values.minOrNull() ?: 0.0)
    val top = chart.number("max") ?: (max(values.maxOrNull() ?: 1.0, lo + 1) * 1.04)
    val step = niceStep(top - lo)
    val hi = chart.number("max") ?: (lo + ceil((top - lo) / step) * step)
    fun yOf(v: Double) = y1 - ((v - lo) / (hi - lo).let { if (it == 0.0) 1.0 else it }).toFloat() * (y1 - y0)
    var v = lo
    while (v <= hi + step / 1e6) {
        line(listOf(Pt(x0, yOf(v)), Pt(x1, yOf(v))), if (v == lo) "muted" else "line", 1f, alpha = if (v == lo) 1f else 0.5f, solid = false, behind = true)
        word(formatValue(v, if (chart.containsKey("tickUnit")) chart.str("tickUnit") else unit), x0 - 8f, yOf(v), 12f, "muted", anchor = 1, maxW = 62f)
        v += step
    }

    var xOf: ((Double) -> Float)? = null
    if (bars.isNotEmpty()) {
        val barW = min(band * (if (chart.number("gap") == 0.0) 0.92f else 0.64f), 78f)
        xOf = { x0 + band * (it.toFloat() + 0.5f) }
        bars.forEachIndexed { i, bar ->
            val x = x0 + band * (i + 0.5f)
            val y = yOf(max(lo, bar.double("value")))
            val note = bar.str("note")
            box(Area(x - barW / 2, y, barW, y1 - y), bar.role("accent"), 4f, fill = 0.62f, width = 1.2f, alpha = if (bar.bool("dim")) 0.4f else 1f)
            val value = note.ifEmpty { if (chart.containsKey("values") && !chart.bool("values")) "" else formatValue(bar.double("value"), unit) }
            word(value, x, y, 13f, if (note.isEmpty()) "text" else bar.role("accent"), bold = true, maxW = max(band - 4f, 24f), lines = 2, bottom = true)
            word(bar.str("label"), x, y1 + 6f, 12.5f, "muted", maxW = max(band - 6f, 24f), lines = 2, top = true)
        }
    }
    if (points.any { it.isNotEmpty() }) {
        val xs = points.flatten().map { it[0] }
        val a = chart.number("xmin") ?: xs.min()
        val b = chart.number("xmax") ?: xs.max()
        val at = { value: Double -> x0 + ((value - a) / (b - a).let { if (it == 0.0) 1.0 else it }).toFloat() * (x1 - x0) }
        xOf = at
        if (chart.containsKey("xticks")) chart.arr("xticks").forEach { tick ->
            // Um tique é um número ou { at, label }.
            val value = (tick as? JsonObject)?.number("at") ?: (tick as? JsonPrimitive)?.doubleOrNull ?: return@forEach
            word((tick as? JsonObject)?.any("label")?.ifEmpty { null } ?: formatValue(value, chart.str("xunit")), at(value), y1 + 13f, 12f, "muted")
        } else {
            val s = niceStep(b - a, 5)
            var value = ceil(a / s) * s
            while (value <= b + s / 1e6) {
                word(formatValue(value, chart.str("xunit")), at(value), y1 + 13f, 12f, "muted")
                value += s
            }
        }
        series.forEachIndexed { i, s ->
            if (points[i].isEmpty()) return@forEachIndexed
            val curve = points[i].map { Pt(at(it[0]), yOf(it[1])) }
            val sampled = samplePath(curve)
            line(curve, s.role("accent"), 2.8f, dash = if (s.str("style") == "dashed") 7f else 0f, solid = false)
            lines += sampled
            if (s.bool("dots")) curve.forEach { dot(it.x, it.y, 4f, s.role("accent"), solid = false) }
            label(s.str("label"), sampled, 13f, s.role("accent"), bold = true, end = "end")
        }
    }
    refs.forEach { r ->
        val y = yOf(r.double("value"))
        val path = sampleLink(Pt(x0, y), null, Pt(x1, y), 48)
        line(path, r.role("warn"), 1.6f, dash = 6f, behind = true)
        label(r.str("label"), path, 13f, r.role("warn"), bold = true, end = if (r.str("at") == "left") "start" else "end", below = r.bool("below"))
    }
    val at = xOf ?: return
    chart.objects("marks").forEach { m ->
        val x = at(m.double("at"))
        line(sampleLink(Pt(x, y0 - 4f), null, Pt(x, y1)), m.role("warn"), 1.6f, dash = 5f, behind = true)
        label(m.str("label"), sampleLink(Pt(x, y0 + m.f("row") * 18f), null, Pt(x, y1)), 13f, m.role("warn"), bold = true, end = "start")
    }
}

internal const val LINK_LABEL_H = 15f

/** Um rótulo de ligação entre nós: quem o desenha é o palco, junto com a ligação. */
internal fun linkTag(ink: Ink, label: String, path: List<Pt>) = ink.fitted(label, 12f, false, 220f, 1, TextAlign.Center).let { Tag(it.size.width + 6f, LINK_LABEL_H, path) }
