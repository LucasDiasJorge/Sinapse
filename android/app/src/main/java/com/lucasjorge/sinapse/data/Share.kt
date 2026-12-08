package com.lucasjorge.sinapse.data

import android.content.Context
import android.content.Intent
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit

/**
 * O que chegou pelo "Compartilhar" de outro app. Um link (página, vídeo do YouTube, repositório) vira um estudo; um
 * PDF também; texto sem link continua virando uma anotação.
 */
sealed class Shared {
    data class Text(val text: String) : Shared()
    data class Link(val url: String, val subject: String, val extra: String) : Shared()
    data class Pdf(val uri: String, val name: String) : Shared()
}

/** O que a página diz de si (título, descrição, site, autor, imagem). Tudo pode vir vazio. */
data class LinkMeta(val title: String = "", val description: String = "", val siteName: String = "", val author: String = "", val thumbnail: String = "")

object Share {
    private val URL = Regex("""https?://[^\s<>"']+""")

    /** Lê o Intent de compartilhar. Um link com pouco texto em volta é um link; texto longo com link é anotação. */
    fun parse(intent: Intent?): Shared? {
        if (intent?.action != Intent.ACTION_SEND) return null
        val stream = streamOf(intent)
        if (stream != null && (intent.type == "application/pdf" || stream.toString().endsWith(".pdf", ignoreCase = true))) {
            return Shared.Pdf(stream.toString(), "")
        }
        val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT).orEmpty().trim()
        val text = intent.getStringExtra(Intent.EXTRA_TEXT).orEmpty().trim()
        val url = URL.find(text)?.value?.trimEnd('.', ',', ')', ';')
        val rest = if (url != null) text.replace(url, " ").replace(Regex("\\s+"), " ").trim() else text
        if (url != null && rest.length <= 200) return Shared.Link(url, subject, rest)
        val all = listOf(subject, text).filter { it.isNotBlank() }.joinToString("\n")
        return if (all.isBlank()) null else Shared.Text(all)
    }

    private fun streamOf(intent: Intent): Uri? =
        if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else @Suppress("DEPRECATION") intent.getParcelableExtra(Intent.EXTRA_STREAM)

    // ---------- links ----------

    private val YOUTUBE_ID = Regex("""(?:youtube\.com/(?:watch\?(?:.*&)?v=|shorts/|live/|embed/)|youtu\.be/)([\w-]{11})""")
    private val YOUTUBE_LIST = Regex("""youtube\.com/.*[?&]list=([\w-]+)""")
    private val TRACKING = setOf("fbclid", "gclid", "si", "feature", "ref", "ref_src", "igshid", "mc_cid", "mc_eid")
    private val COURSE_HOSTS = listOf("udemy.com", "coursera.org", "alura.com.br", "rocketseat.com.br", "pluralsight.com", "dio.me", "edx.org", "balta.io", "fullcycle.com.br", "educative.io")
    private val BOOK_HOSTS = listOf("learning.oreilly.com", "leanpub.com", "pragprog.com", "casadocodigo.com.br", "goodreads.com", "manning.com")
    private val PAPER_HOSTS = listOf("arxiv.org", "dl.acm.org", "ieeexplore.ieee.org", "openreview.net", "usenix.org")
    private val PODCAST_HOSTS = listOf("podcasts.apple.com", "open.spotify.com", "anchor.fm", "overcast.fm", "pca.st")
    private val REPO_RESERVED = setOf("topics", "orgs", "settings", "marketplace", "features", "explore", "sponsors", "collections", "trending", "login", "about", "search")

    fun youtubeId(url: String): String? = YOUTUBE_ID.find(url)?.groupValues?.get(1)
    private fun youtubeList(url: String): String? = YOUTUBE_LIST.find(url)?.groupValues?.get(1)

    private fun hostOf(url: String): String = runCatching { Uri.parse(url).host.orEmpty().lowercase().removePrefix("www.").removePrefix("m.") }.getOrDefault("")
    private fun hostIs(host: String, list: List<String>) = list.any { host == it || host.endsWith(".$it") }

    /** O tipo do estudo pela URL (o detectType da extensão, nos casos comuns). */
    fun typeOf(url: String): String {
        val host = hostOf(url)
        val path = runCatching { Uri.parse(url).path.orEmpty() }.getOrDefault("").lowercase()
        return when {
            youtubeId(url) != null -> "video"
            youtubeList(url) != null -> "course"
            hostIs(host, listOf("vimeo.com", "twitch.tv", "loom.com")) -> "video"
            hostIs(host, COURSE_HOSTS) -> "course"
            host in setOf("github.com", "gitlab.com", "codeberg.org") && path.split('/').filter { it.isNotEmpty() }.let { it.size >= 2 && it[0] !in REPO_RESERVED } -> "repo"
            path.endsWith(".pdf") || hostIs(host, PAPER_HOSTS) -> "paper"
            hostIs(host, PODCAST_HOSTS) && (host != "open.spotify.com" || path.startsWith("/episode") || path.startsWith("/show")) -> "podcast"
            hostIs(host, BOOK_HOSTS) || (host.contains("amazon.") && path.contains("/dp/")) -> "book"
            Regex("^(docs|developer|developers|learn|api|reference)\\.").containsMatchIn(host) || Regex("/(docs|documentation|reference|manual|guide|guides)(/|$)").containsMatchIn(path) -> "docs"
            else -> "article"
        }
    }

    /** A URL sem rastreio, como a canonicalUrl da extensão (serve para achar o estudo repetido). */
    fun canonical(url: String): String {
        youtubeId(url)?.let { return "https://youtube.com/watch?v=$it" }
        youtubeList(url)?.let { return "https://youtube.com/playlist?list=$it" }
        val uri = runCatching { Uri.parse(url.trim()) }.getOrNull() ?: return url.trim()
        if (uri.scheme !in setOf("http", "https")) return url.trim()
        val host = uri.host.orEmpty().lowercase().removePrefix("www.")
        val query = uri.queryParameterNames
            .filterNot { it.lowercase().startsWith("utm_") || it.lowercase() in TRACKING || (host == "medium.com" && it == "source") }
            .sorted()
            .flatMap { name -> uri.getQueryParameters(name).map { "$name=${Uri.encode(it)}" } }
        val port = if (uri.port > 0) ":${uri.port}" else ""
        val fragment = uri.fragment?.takeIf { it.startsWith("!") || it.startsWith("/") }?.let { "#$it" }.orEmpty()
        return "https://$host$port${uri.path.orEmpty().trimEnd('/')}${if (query.isEmpty()) "" else "?" + query.joinToString("&")}$fragment"
    }

    private val SITE_SUFFIX = Regex("""\s*[-|·•–—]\s*(YouTube|GitHub|Medium|DEV Community|Stack Overflow|LinkedIn|Reddit|Udemy|Coursera|Alura)\s*$""", RegexOption.IGNORE_CASE)

    /** O título sem "(3) " na frente, sem "- YouTube" e sem o nome do site no fim. */
    fun cleanTitle(title: String, siteName: String = ""): String {
        var t = title.replace(Regex("""^\(\d+\)\s*"""), "").replace(SITE_SUFFIX, "").replace(Regex("^GitHub\\s*-\\s*", RegexOption.IGNORE_CASE), "")
        if (siteName.isNotBlank() && siteName.length < 40) t = t.replace(Regex("""\s*[-|·•–—:]\s*${Regex.escape(siteName)}\s*$""", RegexOption.IGNORE_CASE), "")
        return t.trim().ifEmpty { title.trim() }
    }

    private val client by lazy {
        OkHttpClient.Builder().connectTimeout(8, TimeUnit.SECONDS).readTimeout(10, TimeUnit.SECONDS).followRedirects(true).build()
    }

    /** Busca título, descrição e afins: oEmbed para o YouTube, as metatags da página para o resto. Sem rede, vazio. */
    suspend fun fetchMeta(url: String): LinkMeta = withContext(Dispatchers.IO) {
        runCatching {
            if (youtubeId(url) != null || youtubeList(url) != null) {
                val body = get("https://www.youtube.com/oembed?format=json&url=${Uri.encode(url)}") ?: return@runCatching LinkMeta()
                val o = StableJson.parseObject(body) ?: return@runCatching LinkMeta()
                fun s(key: String) = o[key]?.jsonPrimitive?.contentOrNull.orEmpty()
                LinkMeta(title = s("title"), siteName = "YouTube", author = s("author_name"), thumbnail = s("thumbnail_url"))
            } else {
                val html = get(url, limit = 400_000) ?: return@runCatching LinkMeta()
                metaFromHtml(html)
            }
        }.getOrDefault(LinkMeta())
    }

    private fun get(url: String, limit: Int = 200_000): String? {
        val request = Request.Builder().url(url).header("User-Agent", "Mozilla/5.0 (Linux; Android) Sinapse").header("Accept-Language", "pt-BR,pt;q=0.9,en;q=0.8").build()
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return null
            val type = response.header("Content-Type").orEmpty()
            if (type.isNotEmpty() && !type.contains("html") && !type.contains("json")) return null
            val source = response.body?.source() ?: return null
            source.request(limit.toLong())
            return source.buffer.snapshot().utf8().take(limit)
        }
    }

    /** As metatags Open Graph (ou o <title>) de uma página. */
    fun metaFromHtml(html: String): LinkMeta {
        fun meta(vararg names: String): String {
            for (name in names) {
                val escaped = Regex.escape(name)
                val a = Regex("""<meta[^>]+(?:property|name)\s*=\s*["']$escaped["'][^>]*content\s*=\s*["']([^"']*)["']""", RegexOption.IGNORE_CASE).find(html)
                val b = Regex("""<meta[^>]+content\s*=\s*["']([^"']*)["'][^>]*(?:property|name)\s*=\s*["']$escaped["']""", RegexOption.IGNORE_CASE).find(html)
                val value = (a ?: b)?.groupValues?.get(1)?.let(::decodeEntities)?.trim()
                if (!value.isNullOrEmpty()) return value
            }
            return ""
        }
        val title = meta("og:title", "twitter:title").ifEmpty {
            Regex("""<title[^>]*>([\s\S]*?)</title>""", RegexOption.IGNORE_CASE).find(html)?.groupValues?.get(1)?.let(::decodeEntities)?.replace(Regex("\\s+"), " ")?.trim().orEmpty()
        }
        return LinkMeta(
            title = title,
            description = meta("og:description", "description", "twitter:description").take(600),
            siteName = meta("og:site_name"),
            author = meta("author", "article:author"),
            thumbnail = meta("og:image", "twitter:image").takeIf { it.startsWith("http") }.orEmpty(),
        )
    }

    private fun decodeEntities(value: String): String =
        value.replace("&amp;", "&").replace("&quot;", "\"").replace("&#39;", "'").replace("&#x27;", "'").replace("&lt;", "<").replace("&gt;", ">").replace("&nbsp;", " ")
            .replace(Regex("&#(\\d+);")) { m -> m.groupValues[1].toIntOrNull()?.let { String(Character.toChars(it)) } ?: m.value }

    // ---------- PDF ----------

    data class PdfInfo(val name: String, val pages: Int, val bytes: Long)

    /** Nome, páginas e tamanho de um PDF compartilhado (o conteúdo fica no celular; o estudo leva só os dados). */
    suspend fun pdfInfo(context: Context, uri: String): PdfInfo = withContext(Dispatchers.IO) {
        val parsed = Uri.parse(uri)
        var name = ""
        var bytes = 0L
        runCatching {
            context.contentResolver.query(parsed, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    name = cursor.getString(0).orEmpty()
                    bytes = cursor.getLong(1)
                }
            }
        }
        val pages = runCatching {
            context.contentResolver.openFileDescriptor(parsed, "r")?.use { fd -> PdfRenderer(fd).use { it.pageCount } } ?: 0
        }.getOrDefault(0)
        PdfInfo(name.ifEmpty { parsed.lastPathSegment.orEmpty() }, pages, bytes)
    }

    /** "designing_data-intensive_apps.pdf" → "designing data-intensive apps". */
    fun titleFromFile(name: String): String =
        name.substringBeforeLast('.').replace('_', ' ').replace(Regex("\\s+"), " ").trim().ifEmpty { "PDF compartilhado" }
}

/** Um estudo novo no formato do normalizeItem da extensão (o computador completa o resto ao importar). */
fun newItem(
    title: String,
    url: String,
    type: String,
    category: String,
    subcategories: List<String>,
    description: String = "",
    notes: String = "",
    meta: LinkMeta = LinkMeta(),
    pages: Int = 0,
    now: Long = System.currentTimeMillis(),
): JsonObject {
    val videoId = Share.youtubeId(url)
    val domain = runCatching { Uri.parse(url).host.orEmpty().lowercase().removePrefix("www.") }.getOrDefault("")
    return JsonObject(
        mapOf(
            "id" to json(uid("itm")),
            "title" to json(title.take(300)),
            "url" to json(url),
            "canonicalUrl" to json(if (url.isEmpty()) "" else Share.canonical(url)),
            "type" to json(type),
            "status" to json("todo"),
            "category" to json(category),
            "categorySource" to json("auto"),
            "subcategories" to jsonArray(subcategories),
            "description" to json(description.take(600)),
            "notes" to json(notes),
            "summary" to json(""),
            "important" to kotlinx.serialization.json.JsonPrimitive(false),
            "progress" to JsonObject(mapOf("percent" to json(0), "page" to json(0), "position" to json(0), "scroll" to json(0))),
            "source" to JsonObject(mapOf("domain" to json(domain), "siteName" to json(meta.siteName), "author" to json(meta.author))),
            "thumbnail" to json(meta.thumbnail),
            "video" to (videoId?.let { JsonObject(mapOf("platform" to json("youtube"), "id" to json(it), "playlistId" to kotlinx.serialization.json.JsonNull, "durationSec" to json(0))) } ?: kotlinx.serialization.json.JsonNull),
            "estimatedMinutes" to (if (pages > 0) json(pages * 3) else kotlinx.serialization.json.JsonNull),
            "hasArticle" to kotlinx.serialization.json.JsonPrimitive(false),
            "hasPdfText" to kotlinx.serialization.json.JsonPrimitive(false),
            "hasTranscript" to kotlinx.serialization.json.JsonPrimitive(false),
            "createdAt" to json(now),
            "updatedAt" to json(now),
        ),
    )
}
