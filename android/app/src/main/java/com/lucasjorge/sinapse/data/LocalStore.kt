package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.io.File

/** O resultado da última sincronização, para a tela. */
data class SyncResult(
    val at: Long = 0,
    val received: Int = 0,
    val merged: Int = 0,
    val sent: Int = 0,
    val commit: String = "",
    val error: String = "",
)

/**
 * A cópia de trabalho do celular: os arquivos da pasta de dados que o app usa (estudos, anotações, meta e aulas),
 * guardados como texto em files/mirror/<caminho>, e o estado da sincronização em files/state.json:
 * - base: o id de blob do Git de cada arquivo na última sincronização (para saber o que mudou lá);
 * - dirty: os arquivos editados aqui e ainda não enviados;
 * - contents: o id de blob dos textos capturados, que só são baixados quando um estudo é aberto.
 * Toda leitura e escrita passa por um lock: a tela edita enquanto a sincronização roda.
 */
class LocalStore(root: File) {
    private val mirror = File(root, "mirror")
    private val stateFile = File(root, "state.json")
    private val contentCache = File(root, "contents")
    private val lock = Any()

    private val files = HashMap<String, String>()
    private val base = HashMap<String, String>()
    private val dirty = LinkedHashSet<String>()
    private val contents = HashMap<String, String>()
    var head: String = ""
        private set
    var last: SyncResult = SyncResult()
        private set

    init {
        mirror.mkdirs()
        contentCache.mkdirs()
        mirror.walkTopDown().filter { it.isFile && it.extension == "json" }.forEach { file ->
            files[file.relativeTo(mirror).invariantSeparatorsPath] = file.readText()
        }
        StableJson.parseObject(runCatching { stateFile.readText() }.getOrDefault(""))?.let { state ->
            head = state.str("head")
            state.obj("base")?.forEach { (path, sha) -> base[path] = (sha as JsonPrimitive).content }
            state.obj("contents")?.forEach { (path, sha) -> contents[path] = (sha as JsonPrimitive).content }
            dirty += state.strings("dirty").filter { it in files }
            state.obj("last")?.let {
                last = SyncResult(it.long("at"), it.long("received").toInt(), it.long("merged").toInt(), it.long("sent").toInt(), it.str("commit"), it.str("error"))
            }
        }
    }

    fun snapshot(): Map<String, String> = synchronized(lock) { HashMap(files) }
    fun read(path: String): String? = synchronized(lock) { files[path] }
    fun baseSha(path: String): String? = synchronized(lock) { base[path] }
    fun basePaths(): Set<String> = synchronized(lock) { HashSet(base.keys) }
    fun isDirty(path: String) = synchronized(lock) { path in dirty }
    fun dirtyCount() = synchronized(lock) { dirty.size }
    fun dirtySnapshot(): Map<String, String> = synchronized(lock) { dirty.associateWith { files.getValue(it) } }

    /** Uma edição feita aqui: grava e marca para enviar. */
    fun edit(path: String, text: String) = synchronized(lock) {
        if (files[path] == text) return@synchronized
        put(path, text)
        dirty += path
        saveState()
    }

    /** O que veio do Git para um arquivo não editado aqui. */
    fun accept(path: String, text: String, sha: String) = synchronized(lock) {
        put(path, text)
        base[path] = sha
    }

    /** Arquivo editado aqui e lá: grava a mescla; se ela ficou igual à de lá, não há o que enviar. */
    fun merge(path: String, remoteText: String, sha: String): Boolean = synchronized(lock) {
        val local = files[path] ?: return@synchronized false.also { accept(path, remoteText, sha) }
        val merged = Merge.file(path, local, remoteText)
        put(path, merged)
        base[path] = sha
        if (merged == remoteText) dirty -= path
        true
    }

    /** O arquivo sumiu do Git (uma aula apagada, por exemplo) e não foi editado aqui. */
    fun drop(path: String) = synchronized(lock) {
        base -= path
        if (path in dirty) return@synchronized
        files -= path
        File(mirror, path).delete()
    }

    /** Depois do push: o que não mudou desde a foto enviada deixa de estar pendente. */
    fun markSent(sent: Map<String, String>, commit: String) = synchronized(lock) {
        for ((path, text) in sent) {
            base[path] = gitBlobSha(text)
            if (files[path] == text) dirty -= path
        }
        head = commit
    }

    fun setHead(commit: String) = synchronized(lock) { head = commit }

    fun setContents(shas: Map<String, String>) = synchronized(lock) {
        contents.clear()
        contents += shas
    }

    fun contentSha(path: String): String? = synchronized(lock) { contents[path] }

    fun cachedContent(path: String): String? {
        val sha = contentSha(path) ?: return null
        val file = File(contentCache, "$sha.json")
        return if (file.exists()) file.readText() else null
    }

    fun cacheContent(sha: String, text: String) {
        contentCache.listFiles()?.let { cached ->
            // Os textos capturados podem ser grandes (o texto de um livro inteiro): guarda os 40 mais recentes.
            if (cached.size > 40) cached.sortedBy { it.lastModified() }.take(cached.size - 40).forEach { it.delete() }
        }
        File(contentCache, "$sha.json").writeText(text)
    }

    fun finish(result: SyncResult) = synchronized(lock) {
        last = result
        saveState()
    }

    /** Apaga a cópia local (ao trocar de repositório). */
    fun reset() = synchronized(lock) {
        files.clear()
        base.clear()
        dirty.clear()
        contents.clear()
        head = ""
        last = SyncResult()
        mirror.deleteRecursively()
        contentCache.deleteRecursively()
        mirror.mkdirs()
        contentCache.mkdirs()
        saveState()
    }

    private fun put(path: String, text: String) {
        files[path] = text
        val file = File(mirror, path)
        file.parentFile?.mkdirs()
        val temp = File(file.parentFile, "${file.name}.tmp")
        temp.writeText(text)
        if (!temp.renameTo(file)) {
            file.delete()
            temp.renameTo(file)
        }
    }

    private fun saveState() {
        val state = JsonObject(
            mapOf(
                "head" to json(head),
                "base" to JsonObject(base.mapValues { json(it.value) }),
                "contents" to JsonObject(contents.mapValues { json(it.value) }),
                "dirty" to JsonArray(dirty.map { json(it) }),
                "last" to JsonObject(
                    mapOf(
                        "at" to json(last.at),
                        "received" to json(last.received),
                        "merged" to json(last.merged),
                        "sent" to json(last.sent),
                        "commit" to json(last.commit),
                        "error" to json(last.error),
                    ),
                ),
            ),
        )
        val temp = File(stateFile.parentFile, "state.json.tmp")
        temp.writeText(StableJson.write(state))
        if (!temp.renameTo(stateFile)) {
            stateFile.delete()
            temp.renameTo(stateFile)
        }
    }

    fun persist() = synchronized(lock) { saveState() }
}
