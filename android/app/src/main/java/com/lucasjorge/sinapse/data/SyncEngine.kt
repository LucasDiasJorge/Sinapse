package com.lucasjorge.sinapse.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext

/**
 * A sincronização com o repositório do workspace, sem clone:
 * 1. lê a ponta da branch e a árvore da pasta de dados;
 * 2. baixa o que mudou lá desde a última vez; um arquivo editado aqui também é mesclado (Merge);
 * 3. envia o que mudou aqui num commit só, por cima da ponta lida no passo 1, e avança a branch sem forçar.
 *    Se alguém enviou um commit no meio, volta ao passo 1 (até 3 vezes).
 *
 * No computador, o 🔄 Sincronizar da extensão faz o git pull, vê os arquivos que o celular mudou e os mescla na base
 * dela com as mesmas regras; o caminho de volta é o mesmo.
 */
class SyncEngine(private val store: LocalStore, private val config: SyncConfig, token: String) {
    private val api = GitHubApi(config, token)

    suspend fun run(push: Boolean = true, report: (String) -> Unit = {}): SyncResult = withContext(Dispatchers.IO) {
        var received = 0
        var merged = 0
        repeat(3) { attempt ->
            report(if (attempt == 0) "Lendo o repositório…" else "A branch andou; puxando de novo…")
            val head = api.headCommit()
            val rootTree = api.commitTree(head)
            val dataTree = api.subtree(rootTree, config.dataDir)
                ?: throw GitHubException("A pasta ${config.dataDir} não existe na branch ${config.branch}.")
            val (entries, truncated) = api.tree(dataTree, recursive = true)
            if (truncated) throw GitHubException("A pasta de dados tem arquivos demais para a API do GitHub ler de uma vez.")
            val blobs = entries.filter { it.type == "blob" }
            val remote = blobs.filter { Paths.isMirrored(it.path) }.associate { it.path to it.sha }
            store.setContents(blobs.filter { it.path.startsWith(Paths.CONTENTS) }.associate { it.path to it.sha })

            // Pull: só os arquivos cujo blob mudou desde a última sincronização.
            val changed = remote.filter { (path, sha) -> store.baseSha(path) != sha }
            if (changed.isNotEmpty()) report("Baixando ${changed.size} arquivo(s)…")
            val downloads = downloadAll(changed)
            for ((path, text) in downloads) {
                val sha = changed.getValue(path)
                if (store.isDirty(path)) {
                    store.merge(path, text, sha)
                    merged++
                } else {
                    store.accept(path, text, sha)
                    received++
                }
            }
            for (path in store.basePaths() - remote.keys) store.drop(path)
            store.setHead(head)

            val pending = store.dirtySnapshot()
            if (!push || pending.isEmpty()) {
                return@withContext finish(SyncResult(System.currentTimeMillis(), received, merged, 0, ""))
            }
            report("Enviando ${pending.size} arquivo(s)…")
            val prefix = config.dataDir.trim('/').let { if (it.isEmpty()) "" else "$it/" }
            val tree = api.createTree(rootTree, pending.mapKeys { prefix + it.key })
            val commit = api.createCommit(config.commitMessage, tree, head)
            try {
                api.moveBranch(commit)
            } catch (_: NotFastForwardException) {
                return@repeat
            }
            store.markSent(pending, commit)
            return@withContext finish(SyncResult(System.currentTimeMillis(), received, merged, pending.size, commit.take(7)))
        }
        throw GitHubException("A branch mudou três vezes seguidas durante o envio. Tente de novo.")
    }

    private fun finish(result: SyncResult): SyncResult {
        store.finish(result)
        return result
    }

    private suspend fun downloadAll(changed: Map<String, String>): Map<String, String> = coroutineScope {
        val gate = Semaphore(6)
        changed.map { (path, sha) -> async(Dispatchers.IO) { gate.withPermit { path to api.blob(sha) } } }.awaitAll().toMap()
    }

    /** O texto capturado de um estudo (artigo, transcrição ou texto do PDF), baixado só quando é aberto. */
    suspend fun content(path: String): String? = withContext(Dispatchers.IO) {
        store.cachedContent(path)?.let { return@withContext it }
        val sha = store.contentSha(path) ?: return@withContext null
        api.blob(sha).also { store.cacheContent(sha, it) }
    }

    fun check(): Pair<String, String> = api.check()

    fun listPushed(): Map<String, Long> = api.listPushed()

    fun contributions(): Map<String, Int> = api.contributions()
}
