package com.lucasjorge.sinapse.data

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject

data class SyncStatus(
    val running: Boolean = false,
    val message: String = "",
    val last: SyncResult = SyncResult(),
    val pending: Int = 0,
)

/** De quanto em quanto tempo a sincronização confere no GitHub o último push dos projetos. */
private const val PUSHED_MAX_AGE = 60L * 60 * 1000

/** O ponto único do app: a biblioteca em memória, as edições (que vão para a cópia local) e a sincronização. */
class Repository(context: Context) {
    private val app = context.applicationContext
    val settings = Settings(context)
    private val store = LocalStore(context.filesDir)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val syncLock = Mutex()

    private val _library = MutableStateFlow(Library.from(store.snapshot(), settings.pushed, settings.contributions))
    val library: StateFlow<Library> = _library.asStateFlow()

    private val _sync = MutableStateFlow(SyncStatus(last = store.last, pending = store.dirtyCount()))
    val sync: StateFlow<SyncStatus> = _sync.asStateFlow()

    val isConfigured get() = settings.config.isComplete && settings.hasToken

    init {
        moveToDataRepository()
    }

    /**
     * Os dados saíram do Meu-Workspace (docs/estudoteca) para um repositório só deles (sinapse-dados, na raiz), com o
     * mesmo conteúdo e os mesmos caminhos dentro da pasta de dados. O id de blob do Git só depende do conteúdo: a cópia
     * local e o que falta enviar continuam valendo, e a próxima sincronização já fala com o repositório novo.
     */
    private fun moveToDataRepository() {
        val config = settings.config
        if (config.owner == "LucasDiasJorge" && config.repo == "Meu-Workspace" && config.dataDir == "docs/estudoteca") {
            settings.config = config.copy(repo = "sinapse-dados", dataDir = "")
        }
    }

    private fun reload() {
        _library.value = Library.from(store.snapshot(), settings.pushed, settings.contributions)
        _sync.update { it.copy(pending = store.dirtyCount()) }
    }

    // ---------- sincronização ----------

    private fun engine() = SyncEngine(store, settings.config, settings.token)

    /** Sincroniza (uma por vez). Devolve o resultado, com error preenchido se falhou. */
    suspend fun syncNow(push: Boolean = true): SyncResult {
        if (!isConfigured) return SyncResult(error = "Configure o repositório e o token do GitHub.")
        return syncLock.withLock {
            _sync.update { it.copy(running = true, message = "Sincronizando…") }
            val result = try {
                engine().run(push) { message -> _sync.update { it.copy(message = message) } }
            } catch (error: Exception) {
                SyncResult(at = System.currentTimeMillis(), error = error.message ?: error.javaClass.simpleName).also { store.finish(it) }
            }
            if (result.error.isEmpty() && System.currentTimeMillis() - settings.pushedReadAt > PUSHED_MAX_AGE) readPushed()
            reload()
            _sync.update { it.copy(running = false, message = "", last = result, pending = store.dirtyCount()) }
            result
        }
    }

    fun syncInBackground(push: Boolean = true) {
        if (syncLock.isLocked) return
        scope.launch { syncNow(push) }
    }

    /**
     * Rede sem cobrança por volume (Wi-Fi, cabo): a única em que a sincronização automática roda. Nos dados móveis (ou
     * num Wi-Fi roteado do celular, que o Android marca como medido) só o botão da nuvem sincroniza.
     */
    fun onUnmeteredNetwork(): Boolean {
        val connectivity = app.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
        val caps = connectivity.getNetworkCapabilities(connectivity.activeNetwork ?: return false) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
    }

    /** A sincronização automática pode rodar agora: ligada, configurada e no Wi-Fi. */
    val canAutoSync get() = settings.config.autoSync && isConfigured && onUnmeteredNetwork()

    /** Sincroniza sozinho só no Wi-Fi; nos dados móveis, o que mudou fica esperando o botão da nuvem (ou o Wi-Fi). */
    fun autoSync(push: Boolean = true) {
        if (canAutoSync) syncInBackground(push)
    }

    /** Ao sair do app: só envia se houver o que enviar (e no Wi-Fi). */
    fun pushIfPending() {
        if (store.dirtyCount() > 0) autoSync()
    }

    /** Confere o token e o repositório: o nome completo e a branch principal dele. */
    fun checkConnection(): Pair<String, String> = engine().check()

    /** Troca de repositório ou de pasta: a cópia local é de outro lugar e sai. */
    fun resetLocal() {
        store.reset()
        reload()
        _sync.update { SyncStatus() }
    }

    suspend fun content(itemId: String): JsonObject? {
        val path = Paths.content(itemId)
        val text = runCatching { engine().content(path) }.getOrNull() ?: return null
        return StableJson.parseObject(text)?.obj("content")
    }

    // ---------- estudos ----------

    private fun writeItem(item: JsonObject) {
        store.edit(Paths.item(item.str("id")), StableJson.write(item))
        reload()
    }

    /** touch: conta como edição (updatedAt). Revisar cartões e abrir não contam, como na extensão. */
    fun updateItem(id: String, touch: Boolean = true, change: (JsonObject) -> JsonObject) {
        val current = library.value.item(id)?.json ?: return
        val next = change(current)
        writeItem(if (touch) next.with("updatedAt" to json(System.currentTimeMillis())) else next)
    }

    /** withStatus da extensão: estudado agenda a revisão e completa o progresso; outro status tira a revisão. */
    fun setStatus(id: String, status: String) = updateItem(id) { item ->
        val now = System.currentTimeMillis()
        var next = item.with("status" to json(status))
        if (status == "done" && item.str("status") != "done") {
            val settings = library.value.meta?.obj("settings")
            val enabled = settings?.get("reviewEnabled")?.let { (it as? kotlinx.serialization.json.JsonPrimitive)?.content != "false" } ?: true
            val intervals = settings?.arr("reviewIntervals")?.mapNotNull { (it as? kotlinx.serialization.json.JsonPrimitive)?.content?.toDoubleOrNull() }
                ?.takeIf { it.isNotEmpty() } ?: listOf(3.0, 7.0, 21.0, 60.0)
            val progress = (item.obj("progress") ?: JsonObject(emptyMap())).with("percent" to json(100))
            val review = if (enabled) JsonObject(mapOf("stage" to json(0), "nextAt" to json(now + (intervals[0] * DAY_MS).toLong()))) else JsonNull
            next = next.with("studiedAt" to json(now), "progress" to progress, "review" to review)
        }
        if (status != "done") next = next.with("review" to JsonNull)
        next
    }

    /** O estudo que já tem este link (mesma URL sem rastreio), se houver. */
    fun itemByUrl(url: String): Item? {
        val key = Share.canonical(url)
        return library.value.items.firstOrNull { it.json.str("canonicalUrl").ifEmpty { Share.canonical(it.url) } == key && it.url.isNotEmpty() }
    }

    /**
     * Cria um estudo (vindo do Compartilhar). A área sai do classificador (título, descrição e caminho da URL), salvo
     * quando a pessoa escolheu uma. → o id do estudo.
     */
    fun createStudy(title: String, url: String, type: String, meta: LinkMeta = LinkMeta(), notes: String = "", category: String? = null, pages: Int = 0): String {
        val path = runCatching { android.net.Uri.parse(url).path.orEmpty() }.getOrDefault("").replace(Regex("[/_\\-+]+"), " ")
        val (auto, subs) = Classifier.classify(listOf(title, meta.description, if (Share.youtubeId(url) == null) path else "", notes).filter { it.isNotBlank() }.joinToString("\n"), library.value.categories)
        var item = newItem(title, url, type, category ?: auto, if (category == null || category == auto) subs else emptyList(), meta.description, notes, meta, pages)
        if (category != null) item = item.with("categorySource" to json("user"))
        writeItem(item)
        return item.str("id")
    }

    fun toggleImportant(id: String) = updateItem(id) { it.with("important" to json(!it.bool("important"))) }

    fun setNotes(id: String, notes: String) = updateItem(id) { it.with("notes" to json(notes)) }

    fun setPercent(id: String, percent: Int) = updateItem(id) {
        val progress = (it.obj("progress") ?: JsonObject(emptyMap())).with("percent" to json(percent.coerceIn(0, 100)))
        it.with("progress" to progress)
    }

    fun setCategory(id: String, category: String) =
        updateItem(id) { it.with("category" to json(category), "categorySource" to json("user")) }

    fun markOpened(id: String) = updateItem(id, touch = false) { it.with("openedAt" to json(System.currentTimeMillis())) }

    fun toggleLesson(itemId: String, lessonId: String) = updateItem(itemId) { item ->
        item.with("lessons" to JsonArray(item.objects("lessons").map { if (it.str("id") == lessonId) it.with("done" to json(!it.bool("done"))) else it }))
    }

    /** Revisou um cartão: o cartão leva o próprio reviewedAt para a mesclagem; o estudo não conta como editado. */
    fun gradeCard(itemId: String, deckId: String, cardId: String, grade: String) = updateItem(itemId, touch = false) { item ->
        item.with(
            "materials" to JsonArray(
                item.objects("materials").map { material ->
                    if (material.str("id") != deckId) material
                    else material.with("cards" to JsonArray(material.objects("cards").map { if (it.str("id") == cardId) Leitner.grade(it, grade) else it }))
                },
            ),
        )
    }

    // ---------- anotações ----------

    private fun writeNote(note: JsonObject) {
        store.edit(Paths.note(note.str("id")), StableJson.write(note))
        reload()
    }

    fun createNote(text: String, source: String, category: String? = null): String {
        val (auto, subs) = Classifier.classify(text, library.value.categories)
        val note = newNote(text.trim(), category ?: auto, if (category != null) "user" else "auto", if (category == null || category == auto) subs else emptyList(), source)
        writeNote(note)
        return note.str("id")
    }

    fun updateNote(id: String, text: String, category: String? = null) {
        val current = library.value.note(id)?.json ?: return
        val now = System.currentTimeMillis()
        var next = current.with("text" to json(text.trim()), "updatedAt" to json(now))
        if (category != null && category != current.str("category")) {
            next = next.with("category" to json(category), "categorySource" to json("user"), "subcategories" to JsonArray(emptyList()))
        } else if (current.str("categorySource") != "user") {
            val (auto, subs) = Classifier.classify(text, library.value.categories)
            next = next.with("category" to json(auto), "subcategories" to jsonArray(subs))
        }
        writeNote(next)
    }

    /** Excluir vira uma lápide, que leva a exclusão para o computador. */
    fun deleteNote(id: String) = writeNote(tombstone(id))

    fun restoreNote(json: JsonObject) = writeNote(json.with("updatedAt" to json(System.currentTimeMillis())))

    // ---------- projetos ----------

    private fun updateProject(id: String, change: (JsonObject) -> JsonObject) {
        val current = library.value.project(id)?.json ?: return
        val next = change(current).with("updatedAt" to json(System.currentTimeMillis()))
        store.edit(Paths.project(id), StableJson.write(next))
        reload()
    }

    fun toggleTask(projectId: String, taskId: String) = updateProject(projectId) { project ->
        project.with("tasks" to JsonArray(project.objects("tasks").map { if (it.str("id") == taskId) it.with("done" to json(!it.bool("done"))) else it }))
    }

    fun addTask(projectId: String, text: String) {
        val clean = text.trim().take(500)
        if (clean.isEmpty()) return
        updateProject(projectId) { project ->
            val task = JsonObject(mapOf("id" to json(uid("tsk")), "text" to json(clean), "done" to json(false)))
            project.with("tasks" to JsonArray(project.objects("tasks") + task))
        }
    }

    /** Várias tarefas de uma vez (os passos de uma ideia). */
    fun addTasks(projectId: String, texts: List<String>) {
        texts.forEach { addTask(projectId, it) }
        pushIfPending()
    }

    /** 💡 Guarda a ideia de uma aula como um projeto novo. */
    fun saveIdea(idea: Idea, lesson: Lesson) {
        val project = Ideas.project(idea, lesson, lesson.sourceItemId.takeIf { library.value.item(it) != null }.orEmpty())
        store.edit(Paths.project(project.str("id")), StableJson.write(project))
        reload()
        pushIfPending()
    }

    fun deleteTask(projectId: String, taskId: String) = updateProject(projectId) { project ->
        project.with("tasks" to JsonArray(project.objects("tasks").filter { it.str("id") != taskId }))
    }

    fun setProjectStatus(projectId: String, status: String) = updateProject(projectId) { it.with("status" to json(status)) }

    /** ★ projeto importante (referência): liga e desliga. */
    fun toggleProjectImportant(projectId: String) = updateProject(projectId) { project ->
        if (project.bool("important")) project.without("important") else project.with("important" to json(true))
    }

    /**
     * Pede ao PC (reanalisar o código, puxar o repositório ou a análise do Claude Code): grava o pedido no projeto e
     * envia. A Sinapse aberta no PC acha o pedido na sincronização dela, roda e devolve o resultado no mesmo lugar.
     */
    fun requestProject(projectId: String, kind: String) {
        if (kind !in ProjectRequests.KINDS) return
        updateProject(projectId) { project ->
            val requests = project.obj("requests") ?: JsonObject(emptyMap())
            project.with("requests" to requests.with(kind to ProjectRequests.new().toJson()))
        }
        // Um pedido é pequeno, mas a sincronização também puxa: nos dados móveis ele espera o Wi-Fi ou o botão da nuvem.
        autoSync()
    }

    private val _projectsUpdate = MutableStateFlow("")

    /** "" ou o que o celular está fazendo (ou por que não conseguiu) no "atualizar todos" os projetos. */
    val projectsUpdate: StateFlow<String> = _projectsUpdate.asStateFlow()

    /** Lê do GitHub o último push de cada repositório. → o erro, ou "". */
    private suspend fun readPushed(): String = withContext(Dispatchers.IO) {
        try {
            settings.pushed = engine().listPushed()
            ""
        } catch (error: Exception) {
            error.message ?: error.javaClass.simpleName
        }
    }

    /**
     * "Atualizar todos": as datas dos commits vêm do GitHub na hora, e o git pull nos clones fica pedido ao PC (a Sinapse
     * aberta lá acha o pedido na sincronização dela e devolve o resumo).
     */
    fun updateAllProjects() {
        if (!isConfigured) {
            _projectsUpdate.value = "Configure o repositório e o token do GitHub."
            return
        }
        store.edit(Paths.PROJECTS_PHONE, StableJson.write(ProjectActivity.request()))
        reload()
        autoSync()
        _projectsUpdate.value = "Lendo as datas no GitHub…"
        scope.launch {
            val error = readPushed()
            reload()
            _projectsUpdate.value = if (error.isEmpty()) "" else "Não deu para ler as datas no GitHub: $error"
        }
    }

    // ---------- sequência ----------

    private val _streakError = MutableStateFlow("")

    /** Por que a última leitura das contribuições no GitHub falhou, ou "". */
    val streakError: StateFlow<String> = _streakError.asStateFlow()

    private val streakLock = Mutex()

    /**
     * Lê as contribuições do GitHub. Sozinho (force = false): só no Wi-Fi, e de novo depois de 10 min enquanto falta o
     * commit de hoje, senão de hora em hora. Pelo toque no cartão (force): na hora, em qualquer rede.
     */
    fun refreshStreak(force: Boolean = false) {
        if (!isConfigured || streakLock.isLocked) return
        val counted = Streaks.of(library.value.contributions)?.today == true
        val maxAge = if (counted) 60L * 60 * 1000 else 10L * 60 * 1000
        if (!force && (!onUnmeteredNetwork() || System.currentTimeMillis() - settings.contributionsReadAt < maxAge)) return
        scope.launch {
            streakLock.withLock {
                try {
                    settings.contributions = engine().contributions()
                    _streakError.value = ""
                    reload()
                } catch (error: Exception) {
                    _streakError.value = error.message ?: error.javaClass.simpleName
                }
            }
        }
    }

    /** Lê as contribuições na hora, em qualquer rede (o "já commitei hoje?" por voz). Devolve "" ou o erro. */
    suspend fun readStreakNow(): String {
        if (!isConfigured) return "Configure o repositório e o token do GitHub."
        return withContext(Dispatchers.IO) {
            streakLock.withLock {
                try {
                    settings.contributions = engine().contributions()
                    _streakError.value = ""
                    reload()
                    ""
                } catch (error: Exception) {
                    (error.message ?: error.javaClass.simpleName).also { _streakError.value = it }
                }
            }
        }
    }

    // ---------- aulas ----------

    /** Recomeçar a aula: o progresso volta ao zero, e a marca resetAt faz isso valer também no computador. */
    fun resetLesson(lessonId: String) {
        val meta = library.value.meta ?: return
        val course = (meta.obj("course") ?: JsonObject(emptyMap())).with(lessonId to LessonProgress.reset().toJson())
        store.edit(Paths.META, StableJson.write(meta.with("course" to course)))
        reload()
    }

    fun lessonStep(lessonId: String, step: Int, total: Int) {
        val meta = library.value.meta ?: return
        val progress = LessonProgress.advance(library.value.course[lessonId], step, total)
        val course = (meta.obj("course") ?: JsonObject(emptyMap())).with(lessonId to progress.toJson())
        store.edit(Paths.META, StableJson.write(meta.with("course" to course)))
        reload()
    }

    // ---------- plano do dia ----------

    /** Uma resposta das perguntas rápidas: vai para plano/respostas/android.json, que o plano do dia do PC lê. */
    fun answerQuestion(question: Question, choice: Int) {
        val current = store.read(Paths.PLAN_ANSWERS)?.let { StableJson.parseObject(it) }
        store.edit(Paths.PLAN_ANSWERS, StableJson.write(Daily.recordAttempt(current, question, choice)))
        reload()
        autoSync()
    }

    /** Pulou a pergunta. Não envia na hora: vai com a próxima resposta ou sincronização. */
    fun skipQuestion(question: Question) {
        val current = store.read(Paths.PLAN_ANSWERS)?.let { StableJson.parseObject(it) }
        store.edit(Paths.PLAN_ANSWERS, StableJson.write(Daily.skip(current, question.key)))
        reload()
    }

    /** A nota (1 a 3) de uma pergunta: o plano do dia do PC escolhe e cria as próximas por ela. */
    fun rateQuestion(question: Question, value: Int) {
        val current = store.read(Paths.PLAN_ANSWERS)?.let { StableJson.parseObject(it) }
        store.edit(Paths.PLAN_ANSWERS, StableJson.write(Daily.rate(current, question.key, value)))
        reload()
        autoSync()
    }
}
