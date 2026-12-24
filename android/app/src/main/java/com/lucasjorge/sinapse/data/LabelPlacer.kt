package com.lucasjorge.sinapse.data

import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sign

// Onde pôr os rótulos das setas para nenhum cobrir uma caixa, outro texto ou uma linha. A mesma conta de
// extension/app/course/labels.js, no PC.

data class Pt(val x: Float, val y: Float)

/** Um retângulo: x e y no canto de cima, à esquerda. */
data class Area(val x: Float, val y: Float, val w: Float, val h: Float) {
    val right get() = x + w
    val bottom get() = y + h

    fun common(o: Area): Float {
        val cw = min(right, o.right) - max(x, o.x)
        val ch = min(bottom, o.bottom) - max(y, o.y)
        return if (cw > 0 && ch > 0) cw * ch else 0f
    }

    fun covers(p: Pt) = p.x > x && p.x < right && p.y > y && p.y < bottom

    fun grow(by: Float) = Area(x - by, y - by, w + 2 * by, h + 2 * by)
}

/**
 * Um rótulo a colocar: o tamanho e o caminho (a seta, a curva) em pontos igualmente espaçados. end: "start" ou "end" para
 * ficar perto de uma ponta, e não do meio; below: prefere embaixo.
 */
class Tag(val w: Float, val h: Float, val path: List<Pt>, val end: String = "", val below: Boolean = false)

private val ALONG = floatArrayOf(0f, -0.1f, 0.1f, -0.2f, 0.2f, -0.3f, 0.3f) // onde, no caminho, a partir do lugar preferido
private val AWAY = floatArrayOf(0f, 5f, 11f, 18f, 27f, 38f, 50f, 64f) // quanto a mais longe da linha
private const val GAP = 3f // folga entre o rótulo e a própria linha
private const val PAD = 2f // folga em volta do rótulo ao medir o que ele cobre

private fun length(path: List<Pt>) = (1 until path.size).fold(0f) { sum, i -> sum + hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y) }

/** O quanto um lugar é ruim: cobrir texto ou caixa pesa mais, depois as linhas. */
private fun cost(rect: Area, own: List<Pt>, boxes: List<Area>, placed: List<Area?>, lines: List<List<Pt>>, view: Area?): Float {
    val r = rect.grow(PAD)
    val size = r.w * r.h
    var sum = 0f
    boxes.forEach { sum += r.common(it) / size * 260 }
    placed.forEach { if (it != null) sum += r.common(it) / size * 320 }
    lines.forEach { line -> if (line !== own) sum += line.count(r::covers) * 5 }
    sum += own.count(rect::covers) * 7
    if (view != null) sum += (1 - r.common(view) / size) * 600
    return sum
}

/**
 * O retângulo de cada rótulo, na ordem dada. boxes: o que não pode ser coberto; lines: as linhas da figura, em pontos.
 * Cada um vai para o lugar mais barato; uma segunda volta reposiciona os primeiros, que não conheciam os últimos.
 */
fun placeLabels(tags: List<Tag>, boxes: List<Area> = emptyList(), lines: List<List<Pt>> = emptyList(), view: Area? = null): List<Area> {
    val placed = arrayOfNulls<Area>(tags.size).toMutableList()
    repeat(2) {
        tags.forEachIndexed { index, tag ->
            val (w, h) = tag.w to tag.h
            placed[index] = null
            val inset = min(0.5f, (w / 2 + 4) / length(tag.path).let { if (it == 0f) 1f else it })
            val middle = when (tag.end) { "start" -> inset; "end" -> 1 - inset; else -> 0.5f }
            var best: Area? = null
            var least = Float.MAX_VALUE
            for (step in ALONG) {
                val t = middle + step
                if (t < 0 || t > 1) continue
                val at = t * (tag.path.size - 1)
                val i = min(tag.path.size - 2, floor(at).toInt())
                val a = tag.path[i]
                val b = tag.path[i + 1]
                val len = hypot(b.x - a.x, b.y - a.y).let { if (it == 0f) 1f else it }
                val px = a.x + (b.x - a.x) * (at - i)
                val py = a.y + (b.y - a.y) * (at - i)
                // A normal que aponta para cima (ou para a direita, numa seta em pé).
                var nx = (b.y - a.y) / len
                var ny = -(b.x - a.x) / len
                if (ny > 0.001f || (abs(ny) <= 0.001f && nx < 0)) { nx = -nx; ny = -ny }
                // O mínimo para o retângulo não encostar na linha.
                val clear = (abs(nx) * w + abs(ny) * h) / 2 + GAP
                val ways = arrayListOf(Triple(nx, ny, clear))
                // Numa seta inclinada, também dá para ir só para o lado, na mesma altura.
                if (abs(ny) > 0.05f && abs(nx) > 0.3f) ways += Triple(sign(nx), 0f, clear / abs(nx))
                for ((dx, dy, from) in ways) for (side in intArrayOf(1, -1)) for (away in AWAY) {
                    val rect = Area(px + side * dx * (from + away) - w / 2, py + side * dy * (from + away) - h / 2, w, h)
                    val value = cost(rect, tag.path, boxes, placed, lines, view) + away * 0.9f + abs(step) * 24 + (if ((side < 0) == !tag.below) 4 else 0)
                    if (value < least - 1e-3f) { least = value; best = rect }
                }
            }
            placed[index] = best
        }
    }
    return placed.map { it!! }
}

/** Uma curva (ou reta) em pontos: a, b e, na curva, o ponto de controle. */
fun sampleLink(a: Pt, control: Pt?, b: Pt, count: Int = 24): List<Pt> = List(count + 1) {
    val t = it / count.toFloat()
    val u = 1 - t
    if (control == null) Pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
    else Pt(u * u * a.x + 2 * u * t * control.x + t * t * b.x, u * u * a.y + 2 * u * t * control.y + t * t * b.y)
}

/** Uma linha quebrada em pontos igualmente espaçados. */
fun samplePath(points: List<Pt>, count: Int = 48): List<Pt> {
    val total = length(points)
    if (points.size < 2 || total == 0f) return listOf(points[0], points[0])
    var i = 0
    var before = 0f // o comprimento até o começo do trecho i
    fun part() = hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y)
    return List(count + 1) { k ->
        val want = total * k / count
        while (before + part() < want - 1e-3f && i < points.size - 2) { before += part(); i++ }
        val t = part().let { if (it == 0f) 0f else (want - before) / it }
        Pt(points[i].x + (points[i + 1].x - points[i].x) * t, points[i].y + (points[i + 1].y - points[i].y) * t)
    }
}
