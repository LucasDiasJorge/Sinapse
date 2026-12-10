package com.lucasjorge.sinapse.data

/** Onde ficam os dados: o repositório de dados no GitHub, a branch e a pasta de dados dentro dele (vazia: a raiz). */
data class SyncConfig(
    val owner: String = "LucasDiasJorge",
    val repo: String = "sinapse-dados",
    val branch: String = "main",
    val dataDir: String = "",
    val commitMessage: String = "estudoteca: sincroniza a biblioteca (Android)",
    val autoSync: Boolean = true,
) {
    val link get() = "https://github.com/$owner/$repo"
    val isComplete get() = owner.isNotBlank() && repo.isNotBlank() && branch.isNotBlank()
}

/** Um repositório do GitHub pelo link dele. branch vazia: a principal do repositório. */
data class RepoLink(val owner: String, val repo: String, val branch: String = "") {
    /** A página do GitHub que cria o token já com o nome, o dono e a permissão certos: falta só escolher o repositório. */
    val tokenUrl get() = "$TOKEN_URL?name=Sinapse&description=Sincroniza+os+estudos+da+Sinapse&target_name=$owner&expires_in=366&contents=write"

    companion object {
        const val TOKEN_URL = "https://github.com/settings/personal-access-tokens/new"
        private val HOST = Regex("""^(?:https?://|ssh://)?(?:[^@/\s]+@)?(?:www\.)?github\.com[/:]""", RegexOption.IGNORE_CASE)
        private val REPO = Regex("""^([a-z\d][a-z\d-]*)/([\w.-]+)(?:/tree/([^?#\s]+))?(?:[/?#]\S*)?$""", RegexOption.IGNORE_CASE)

        /** Os mesmos formatos do parseRepoLink da extensão: https, SSH ou "dono/repo", com /tree/<branch> ou não. */
        fun parse(text: String): RepoLink? {
            val match = REPO.find(text.trim().replace(HOST, "")) ?: return null
            val (owner, name, branch) = match.destructured
            val repo = name.replace(Regex("""\.git$""", RegexOption.IGNORE_CASE), "")
            if (repo.isEmpty() || repo.all { it == '.' }) return null
            // Um "%" solto (o link ainda sendo digitado) não é um link.
            val decoded = runCatching { java.net.URLDecoder.decode(branch.replace("+", "%2B"), "UTF-8") }.getOrNull() ?: return null
            return RepoLink(owner, repo, decoded.trimEnd('/'))
        }
    }
}
