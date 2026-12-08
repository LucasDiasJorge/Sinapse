package com.lucasjorge.sinapse.data

/**
 * Estudo ↔ prática (cópia do extension/lib/practice.js — mudou lá, mude aqui). Os achados da análise de código caem em
 * temas; cada tema puxa estudos e aulas da biblioteca. Uma aula concluída sugere tarefas (as lições do resumo) nos
 * projetos ligados a ela.
 */
data class PracticeTheme(val id: String, val label: String, val finding: Regex, val dims: List<String>, val terms: List<String>)

data class ThemeGroup(val theme: PracticeTheme, val findings: List<Finding>)

/** Um estudo ou aula sugerido para um tema. */
data class StudySuggestion(val lessonId: String?, val itemId: String?, val title: String, val score: Double)

data class ProjectSuggestion(val project: Project, val why: String)

object Practice {
    val THEMES = listOf(
        PracticeTheme("testes", "Testes automatizados", Regex("teste"), listOf("tests"), listOf("teste", "tdd", "xunit", "jest", "mock")),
        PracticeTheme("segredos", "Segredos e credenciais", Regex("senha|chave|segredo|\\.env\\b|connection string|token"), emptyList(), listOf("segredo", "secret", "credencia", "appsec", "owasp", "seguranca de aplica")),
        PracticeTheme("sql", "SQL seguro (injeção)", Regex("sql montado|injec"), emptyList(), listOf("injecao", "injection", "owasp", "appsec", "sql e bancos", "dapper", "orm")),
        PracticeTheme("tls", "TLS e HTTPS", Regex("tls|certificado|https"), emptyList(), listOf("tls", "https", "redes")),
        PracticeTheme("erros", "Tratamento de erros e resiliência", Regex("erro engolido|captura|catch|except"), listOf("errors"), listOf("tratamento de erro", "excec", "resiliencia", "tolerancia a falha", "retry", "validacao")),
        PracticeTheme("complexidade", "Complexidade e código limpo", Regex("complexidade"), listOf("complexity"), listOf("complexidade ciclomatica", "clean code", "refatora", "codigo legado")),
        PracticeTheme("funcoes", "Funções e arquivos enxutos", Regex("(funcao|arquivo) .* com \\d+ linhas"), listOf("functions"), listOf("clean code", "refatora", "solid", "responsabilidade", "shotgun")),
        PracticeTheme("duplicacao", "Duplicação", Regex("repetido|duplica"), listOf("duplication"), listOf("duplica", "refatora", "padroes de projeto", "design pattern", "desacopl")),
        PracticeTheme("arquitetura", "Organização e arquitetura", Regex("acoplad|camada|dependencia circular"), listOf("design"), listOf("arquitetura", "hexagonal", "ports and adapters", "ddd", "domain-driven", "solid", "desacopl")),
        PracticeTheme("legibilidade", "Legibilidade", Regex("legib|nome|comentario"), listOf("readability"), listOf("clean code", "legib", "code review", "documentacao")),
        PracticeTheme("seguranca", "Segurança de aplicações", Regex("eval|hash|cors|xss"), listOf("security"), listOf("appsec", "owasp", "seguranca", "autenticacao")),
    )
    private val byId = THEMES.associateBy { it.id }
    private val WEIGHT = mapOf("alta" to 3, "media" to 2, "baixa" to 1)
    private val STATUS_BONUS = mapOf("doing" to 0.5, "todo" to 0.25)

    fun themeOf(finding: Finding): String? {
        val text = normalizeText("${finding.text} ${finding.fix}")
        return (THEMES.firstOrNull { it.finding.containsMatchIn(text) } ?: THEMES.firstOrNull { finding.dim in it.dims })?.id
    }

    /** Projeto para estudar: achados em pelo menos STUDY_PROJECT_MIN_THEMES temas (isStudyProject da extensão). */
    const val STUDY_PROJECT_MIN_THEMES = 4

    fun projectThemes(project: Project) = themesOf(project.allFindings)

    fun isStudyProject(project: Project) = projectThemes(project).size >= STUDY_PROJECT_MIN_THEMES

    fun themesOf(findings: List<Finding>): List<ThemeGroup> =
        findings.groupBy { themeOf(it) }.filterKeys { it != null }
            .map { (id, list) -> ThemeGroup(byId.getValue(id!!), list) }
            .sortedByDescending { group -> group.findings.sumOf { WEIGHT[it.severity] ?: 1 } }

    private fun relevance(theme: PracticeTheme, title: String, tags: String, rest: String): Int {
        val (t, g, r) = listOf(title, tags, rest).map(::normalizeText)
        return theme.terms.sumOf { term ->
            val hit = (if (t.contains(term)) 3 else 0) + (if (g.contains(term)) 2 else 0)
            if (hit > 0) hit else if (r.contains(term)) 1 else 0
        }
    }

    fun studiesFor(themeId: String, library: Library, limit: Int = 3): List<StudySuggestion> {
        val theme = byId[themeId] ?: return emptyList()
        val withLesson = library.lessons.map { it.sourceItemId }.filter { it.isNotEmpty() }.toSet()
        val out = mutableListOf<StudySuggestion>()
        for (lesson in library.lessons) {
            val score = relevance(theme, lesson.title, lesson.topic, lesson.summary)
            if (score > 0) out += StudySuggestion(lesson.id, null, lesson.title, score + 1.0)
        }
        for (item in library.items) {
            if (item.status == "discarded" || item.id in withLesson) continue
            val score = relevance(theme, item.title, item.subcategories.joinToString(" "), item.description)
            if (score > 0) out += StudySuggestion(null, item.id, item.title, score + (STATUS_BONUS[item.status] ?: 0.0))
        }
        return out.sortedWith(compareByDescending<StudySuggestion> { it.score }.thenBy { it.title }).take(limit)
    }

    fun themesOfLesson(lesson: Lesson): Set<String> =
        THEMES.filter { relevance(it, lesson.title, lesson.topic, lesson.summary) >= 2 }.map { it.id }.toSet()

    private fun stripTags(value: String) = value.replace(Regex("<[^>]+>"), "")
        .replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&amp;", "&")
        .replace(Regex("\\s+"), " ").trim()

    /** As lições: os itens de <ul class="takeaways"> do resumo; sem eles, os objetivos. */
    fun takeaways(lesson: Lesson): List<String> {
        val recap = lesson.steps.lastOrNull { it.str("chapter") == "recap" }
        val out = mutableListOf<String>()
        for (part in recap?.strings("body").orEmpty()) {
            val list = Regex("<ul class=\"takeaways\">([\\s\\S]*?)</ul>").find(part) ?: continue
            Regex("<li>([\\s\\S]*?)</li>").findAll(list.groupValues[1]).forEach { out += stripTags(it.groupValues[1]) }
        }
        if (out.isEmpty()) lesson.goals.forEach { out += stripTags(it.str("text")) }
        return out.filter { it.isNotEmpty() }
    }

    fun taskText(lesson: Lesson, takeaway: String) = "Aplicar: $takeaway (aula “${lesson.title}”)".take(500)

    fun projectsFor(lesson: Lesson, projects: List<Project>): List<ProjectSuggestion> {
        val themes = themesOfLesson(lesson)
        return projects.filter { it.status != "done" }.mapNotNull { project ->
            val linked = lesson.sourceItemId.isNotEmpty() && lesson.sourceItemId in project.itemIds
            val hits = (project.analysis?.findings.orEmpty() + project.review?.findings.orEmpty()).filter { themeOf(it) in themes }
            if (!linked && hits.isEmpty()) return@mapNotNull null
            val labels = hits.mapNotNull { themeOf(it)?.let(byId::get)?.label?.lowercase() }.distinct().joinToString(", ")
            val why = listOfNotNull("ligado ao estudo da aula".takeIf { linked }, "${hits.size} achado(s) de $labels".takeIf { hits.isNotEmpty() }).joinToString(" · ")
            Triple(project, why, (if (linked) 100 else 0) + hits.size)
        }.sortedWith(compareByDescending<Triple<Project, String, Int>> { it.third }.thenByDescending { it.first.updatedAt }).map { ProjectSuggestion(it.first, it.second) }
    }
}
