package com.lucasjorge.sinapse.data

/** Onde ficam os dados: o repositório do workspace no GitHub, a branch e a pasta de dados dentro dele. */
data class SyncConfig(
    val owner: String = "LucasDiasJorge",
    val repo: String = "Meu-Workspace",
    val branch: String = "main",
    val dataDir: String = "docs/estudoteca",
    val commitMessage: String = "estudoteca: sincroniza a biblioteca (Android)",
    val autoSync: Boolean = true,
) {
    val isComplete get() = owner.isNotBlank() && repo.isNotBlank() && branch.isNotBlank()
}
