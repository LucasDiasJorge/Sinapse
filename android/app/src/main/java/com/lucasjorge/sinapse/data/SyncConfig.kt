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
    val isComplete get() = owner.isNotBlank() && repo.isNotBlank() && branch.isNotBlank()
}
