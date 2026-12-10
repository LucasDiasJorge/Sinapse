package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

class GitHubException(message: String, val status: Int = 0) : Exception(message)

/** A ref da branch não avançou porque alguém enviou um commit no meio: puxar de novo e tentar outra vez. */
class NotFastForwardException : Exception("A branch andou durante o envio.")

data class TreeEntry(val path: String, val type: String, val sha: String)

/**
 * O pouco da API REST do GitHub que a sincronização usa: a Git Data API (ref, commit, árvore e blob). Assim o celular
 * trabalha direto no repositório do workspace, sem clone: lê só a pasta de dados e grava só os arquivos que mudou.
 */
class GitHubApi(private val config: SyncConfig, private val token: String) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()
    private val base = "https://api.github.com/repos/${config.owner}/${config.repo}"
    private companion object {
        const val PUSHED_QUERY =
            "query(\$after: String) { viewer { repositories(first: 100, after: \$after, affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], " +
                "ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], orderBy: { field: PUSHED_AT, direction: DESC }) " +
                "{ pageInfo { hasNextPage endCursor } nodes { nameWithOwner pushedAt } } } }"
    }

    private val jsonType = "application/json; charset=utf-8".toMediaType()

    private fun request(method: String, path: String, body: JsonObject? = null): JsonObject {
        val builder = Request.Builder()
            .url(if (path.startsWith("http")) path else "$base$path")
            .header("Accept", "application/vnd.github+json")
            .header("Authorization", "Bearer $token")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .header("User-Agent", "Sinapse-Android")
        builder.method(method, body?.let { StableJson.parser.encodeToString(JsonObject.serializer(), it).toRequestBody(jsonType) })
        client.newCall(builder.build()).execute().use { response ->
            val text = response.body?.string().orEmpty()
            if (response.isSuccessful) return StableJson.parseObject(text) ?: JsonObject(emptyMap())
            val message = StableJson.parseObject(text)?.str("message").orEmpty()
            if (response.code == 422 && method == "PATCH" && path.contains("/git/refs/")) throw NotFastForwardException()
            throw GitHubException(
                when (response.code) {
                    401 -> "O token do GitHub foi recusado (expirou ou foi revogado)."
                    403 -> if (message.contains("rate limit", true)) "Limite de pedidos do GitHub atingido. Tente daqui a pouco." else "O token não tem permissão para isso ($message). Ele precisa de Contents: leitura e escrita."
                    404 -> "Não achei ${config.owner}/${config.repo} (branch ${config.branch}). Confira o repositório e se o token tem acesso a ele."
                    409 -> "O repositório está vazio ou em conflito: $message"
                    else -> "GitHub respondeu ${response.code}: $message"
                },
                response.code,
            )
        }
    }

    /** Confere o token e o repositório: o nome completo e a branch principal dele. */
    fun check(): Pair<String, String> {
        val repo = request("GET", "")
        return repo.str("full_name") to repo.str("default_branch").ifEmpty { "main" }
    }

    private fun query(query: String, variables: Map<String, kotlinx.serialization.json.JsonElement> = emptyMap()): JsonObject {
        val response = request("POST", "https://api.github.com/graphql", JsonObject(mapOf("query" to json(query), "variables" to JsonObject(variables))))
        return response.obj("data")?.obj("viewer") ?: throw GitHubException(response.objects("errors").firstOrNull()?.str("message") ?: "O GitHub não respondeu à consulta.")
    }

    /** As contribuições de cada dia do dono do token, desde a criação da conta (um contributionsCollection por ano). */
    fun contributions(): Map<String, Int> {
        val created = query("query { viewer { createdAt } }").str("createdAt")
        val thisYear = java.time.LocalDate.now().year
        val first = created.take(4).toIntOrNull() ?: thisYear
        val fields = (first..thisYear).joinToString(" ") { year ->
            "y$year: contributionsCollection(from: \"$year-01-01T00:00:00Z\", to: \"$year-12-31T23:59:59Z\") { contributionCalendar { weeks { contributionDays { date contributionCount } } } }"
        }
        val viewer = query("query { viewer { $fields } }")
        val out = HashMap<String, Int>()
        for (year in first..thisYear) {
            for (week in viewer.obj("y$year")?.obj("contributionCalendar")?.objects("weeks").orEmpty()) {
                for (day in week.objects("contributionDays")) {
                    val count = day.long("contributionCount").toInt()
                    if (count > 0) out[day.str("date")] = count
                }
            }
        }
        return out
    }

    /** O último push de cada repositório do dono do token: { "dono/nome": quando }. Só nomes e datas, 100 por página. */
    fun listPushed(): Map<String, Long> {
        val out = HashMap<String, Long>()
        var after: String? = null
        repeat(20) {
            val page = query(PUSHED_QUERY, mapOf("after" to (after?.let { json(it) } ?: JsonNull))).obj("repositories")
                ?: throw GitHubException("O GitHub não devolveu os repositórios.")
            for (node in page.objects("nodes")) {
                val at = runCatching { java.time.Instant.parse(node.str("pushedAt")).toEpochMilli() }.getOrNull() ?: continue
                out[node.str("nameWithOwner")] = at
            }
            val info = page.obj("pageInfo")
            if (info?.bool("hasNextPage") != true) return out
            after = info.str("endCursor")
        }
        return out
    }

    fun headCommit(): String =
        request("GET", "/git/ref/heads/${config.branch}").obj("object")?.str("sha")
            ?: throw GitHubException("A branch ${config.branch} não existe.")

    fun commitTree(commitSha: String): String =
        request("GET", "/git/commits/$commitSha").obj("tree")?.str("sha") ?: throw GitHubException("Commit sem árvore.")

    fun tree(sha: String, recursive: Boolean = false): Pair<List<TreeEntry>, Boolean> {
        val response = request("GET", "/git/trees/$sha${if (recursive) "?recursive=1" else ""}")
        val entries = response.objects("tree").map { TreeEntry(it.str("path"), it.str("type"), it.str("sha")) }
        return entries to response.bool("truncated")
    }

    /** A árvore de uma subpasta ("dados/estudos"; vazia: a raiz), descendo pasta por pasta a partir da raiz. null: não existe. */
    fun subtree(rootTree: String, dir: String): String? {
        var sha = rootTree
        for (segment in dir.split('/').filter { it.isNotEmpty() }) {
            sha = tree(sha).first.firstOrNull { it.path == segment && it.type == "tree" }?.sha ?: return null
        }
        return sha
    }

    fun blob(sha: String): String {
        val response = request("GET", "/git/blobs/$sha")
        val content = response.str("content").replace("\n", "")
        val bytes = if (response.str("encoding") == "base64") java.util.Base64.getDecoder().decode(content) else content.toByteArray()
        return String(bytes, Charsets.UTF_8)
    }

    /** Uma árvore nova a partir de baseTree, com os arquivos dados (caminho a partir da raiz do repositório). */
    fun createTree(baseTree: String, files: Map<String, String>): String {
        val entries = files.map { (path, text) ->
            JsonObject(mapOf("path" to json(path), "mode" to json("100644"), "type" to json("blob"), "content" to json(text)))
        }
        return request("POST", "/git/trees", JsonObject(mapOf("base_tree" to json(baseTree), "tree" to JsonArray(entries)))).str("sha")
    }

    fun createCommit(message: String, tree: String, parent: String): String =
        request(
            "POST",
            "/git/commits",
            JsonObject(mapOf("message" to json(message), "tree" to json(tree), "parents" to JsonArray(listOf(JsonPrimitive(parent))))),
        ).str("sha")

    /** Avança a branch sem forçar: se ela andou, lança NotFastForwardException. */
    fun moveBranch(commit: String) {
        request("PATCH", "/git/refs/heads/${config.branch}", JsonObject(mapOf("sha" to json(commit), "force" to json(false))))
    }
}
