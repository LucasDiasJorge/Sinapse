package com.lucasjorge.sinapse.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject

/** 💡 Uma ideia de projeto da aula (extension/lib/ideas.js — mudou lá, mude aqui). */
data class Idea(val title: String, val what: String, val steps: List<String>, val done: String, val hours: Double, val base: String, val terms: List<String>) {
    /** Quanto tempo leva, para decidir se dá para começar hoje. */
    val time get() = when {
        hours <= 0 -> ""
        hours <= 4 -> "uma tarde"
        hours <= 10 -> "um fim de semana"
        else -> "uma semana ou mais"
    }
}

object Ideas {
    /** As ideias da aula; uma sem título ou sem descrição não conta. */
    fun of(lesson: Lesson): List<Idea> = lesson.json.objects("projects").map {
        Idea(it.str("title").trim(), it.str("what").trim(), texts(it, "steps"), it.str("done").trim(), it.double("hours"), it.str("base").trim(), texts(it, "terms"))
    }.filter { it.title.isNotEmpty() && it.what.isNotEmpty() }

    private fun texts(json: JsonObject, key: String) = json.strings(key).map { it.trim() }.filter { it.isNotEmpty() }

    private fun isWord(char: Char?) = char != null && (char in 'a'..'z' || char in '0'..'9')

    /** O termo aparece no começo de uma palavra; um de até 3 letras precisa ser a palavra inteira. Os dois já normalizados. */
    fun hasTerm(text: String, term: String): Boolean {
        if (term.isEmpty()) return false
        var at = text.indexOf(term)
        while (at >= 0) {
            if (!isWord(text.getOrNull(at - 1)) && (term.length > 3 || !isWord(text.getOrNull(at + term.length)))) return true
            at = text.indexOf(term, at + 1)
        }
        return false
    }

    /** A ideia que combina com a pergunta: a que tem mais termos no texto dela; no empate, sempre a mesma. */
    fun forQuestion(lesson: Lesson, question: Question): Idea? {
        val ideas = of(lesson)
        if (ideas.size < 2) return ideas.firstOrNull()
        val source = normalizeText((listOf(question.topic, question.q, question.code) + question.options + question.why).filter { it.isNotEmpty() }.joinToString("\n"))
        val scores = ideas.map { idea -> idea.terms.count { hasTerm(source, normalizeText(it)) } }
        val tied = ideas.filterIndexed { i, _ -> scores[i] == scores.max() }
        return tied[Integer.remainderUnsigned(question.key.hashCode(), tied.size)]
    }

    private fun named(projects: List<Project>, name: String) =
        if (name.isEmpty()) null else projects.firstOrNull { normalizeText(it.name) == normalizeText(name) }

    /** O projeto em que a ideia já foi guardada. */
    fun saved(idea: Idea, projects: List<Project>): Project? = named(projects, idea.title)

    /** O projeto da pessoa em cima do qual a ideia cresce. */
    fun base(idea: Idea, projects: List<Project>): Project? = named(projects, idea.base)

    /** O projeto novo de uma ideia. itemId: o estudo de origem da aula, se ainda existe. */
    fun project(idea: Idea, lesson: Lesson, itemId: String = "", now: Long = System.currentTimeMillis()) = JsonObject(
        mapOf(
            "id" to json(uid("prj")),
            "name" to json(idea.title),
            "description" to json(idea.what),
            "goal" to json(if (idea.done.isEmpty()) "" else "Pronto quando: ${idea.done}"),
            "status" to json("idea"),
            "repoUrl" to json(""),
            "repo" to JsonNull,
            "itemIds" to jsonArray(listOf(itemId).filter { it.isNotEmpty() }),
            "tasks" to JsonArray(idea.steps.map { JsonObject(mapOf("id" to json(uid("tsk")), "text" to json(it), "done" to json(false))) }),
            "notes" to json("Ideia da aula “${lesson.title}”." + if (idea.base.isEmpty()) "" else " Dá para fazer em cima do projeto ${idea.base}."),
            "createdAt" to json(now),
            "updatedAt" to json(now),
        ),
    )

    /** Os passos da ideia que ainda não são tarefas do projeto. */
    fun newTasks(idea: Idea, project: Project): List<String> {
        val known = project.tasks.map { normalizeText(it.text) }.toSet()
        return idea.steps.map { "$it (ideia “${idea.title}”)".take(500) }.filter { normalizeText(it) !in known }
    }
}
