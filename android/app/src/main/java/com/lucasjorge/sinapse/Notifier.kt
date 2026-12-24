package com.lucasjorge.sinapse

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.lucasjorge.sinapse.data.Daily
import com.lucasjorge.sinapse.data.Question
import com.lucasjorge.sinapse.data.QuestionText
import com.lucasjorge.sinapse.data.dueReminders
import java.time.LocalDate
import java.util.concurrent.TimeUnit

/**
 * A aula do dia e as perguntas rápidas como notificações. Um trabalho periódico (a cada 15 min) confere o que já devia
 * ter saído hoje (dueReminders). Tocar na pergunta abre a tela dela, com as opções (ui/QuestionsScreen.kt); os botões
 * A, B e C respondem ali mesmo (QuizReceiver), e a notificação vira a correção, com o porquê.
 */
object Notifier {
    private const val CHANNEL_LESSON = "lesson"
    private const val CHANNEL_QUIZ = "quiz"
    private const val LESSON_ID = 1001
    const val EXTRA_LESSON = "lesson"
    const val EXTRA_QUESTION = "question"
    const val EXTRA_CHOICE = "choice"
    private val LETTERS = listOf("A", "B", "C", "D", "E")

    fun canNotify(context: Context) =
        (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) &&
            NotificationManagerCompat.from(context).areNotificationsEnabled()

    private fun channels(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL_LESSON, "Aula do dia", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "A aula da trilha do objetivo, uma vez por dia" })
        manager.createNotificationChannel(NotificationChannel(CHANNEL_QUIZ, "Perguntas rápidas", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "Perguntas das aulas e cenários de arquitetura" })
    }

    /** Liga ou desliga o trabalho periódico conforme as configurações. */
    fun schedule(context: Context) {
        val work = WorkManager.getInstance(context)
        if (!context.repository.settings.reminders.enabled) {
            work.cancelUniqueWork("reminders")
            return
        }
        channels(context)
        work.enqueueUniquePeriodicWork("reminders", ExistingPeriodicWorkPolicy.UPDATE, PeriodicWorkRequestBuilder<ReminderWorker>(15, TimeUnit.MINUTES).build())
    }

    private fun openLesson(context: Context, lessonId: String, code: Int): PendingIntent {
        val intent = Intent(context, MainActivity::class.java)
            .putExtra(EXTRA_LESSON, lessonId)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    /** Abre a tela da pergunta; choice >= 0 quando ela já foi respondida pelos botões (mostra a correção). */
    private fun openQuestion(context: Context, question: Question, choice: Int = -1): PendingIntent {
        val intent = Intent(context, MainActivity::class.java)
            .putExtra(EXTRA_QUESTION, question.key)
            .putExtra(EXTRA_CHOICE, choice)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return PendingIntent.getActivity(context, idOf(question), intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    /** Respondida dentro do app: a notificação dela sai. */
    fun dismiss(context: Context, question: Question) = NotificationManagerCompat.from(context).cancel(idOf(question))

    private fun post(context: Context, id: Int, notification: android.app.Notification) {
        if (!canNotify(context)) return
        try {
            NotificationManagerCompat.from(context).notify(id, notification)
        } catch (_: SecurityException) {
            // permissão tirada no meio do caminho
        }
    }

    /** O que devia ter saído até agora. force: "lesson" ou "question" mostra já (o "Testar" das configurações). */
    suspend fun check(context: Context, force: String = "") {
        val repository = context.repository
        val settings = repository.settings
        val config = settings.reminders
        val (lessonDue, questionDue, state) = dueReminders(config, settings.reminderState)
        val showLesson = force == "lesson" || (force.isEmpty() && lessonDue)
        val questionIndex = if (force == "question") 0 else if (force.isEmpty()) questionDue else -1
        if (!showLesson && questionIndex < 0) {
            if (settings.reminderState?.date != state.date) settings.reminderState = state
            return
        }
        channels(context)
        // A primeira notificação do dia traz o plano novo do PC (só no Wi-Fi, como a sincronização automática).
        if (settings.reminderState?.date != LocalDate.now().toString() && repository.canAutoSync) repository.syncNow(push = false)
        val library = repository.library.value
        var next = state
        if (showLesson) {
            Daily.lessonOfDay(library)?.let { lesson ->
                val goal = library.plan.goal
                post(
                    context,
                    LESSON_ID,
                    NotificationCompat.Builder(context, CHANNEL_LESSON)
                        .setSmallIcon(R.drawable.ic_notification)
                        .setContentTitle("📚 Aula do dia · ${lesson.minutes} min")
                        .setContentText(lesson.title)
                        .setStyle(NotificationCompat.BigTextStyle().bigText(if (goal.isEmpty()) lesson.title else "${lesson.title}\n🎯 $goal"))
                        .setContentIntent(openLesson(context, lesson.id, LESSON_ID))
                        .addAction(0, "▶ Começar", openLesson(context, lesson.id, LESSON_ID + 1))
                        .setAutoCancel(true)
                        .build(),
                )
            }
            if (force.isEmpty()) next = next.copy(lesson = true)
        }
        if (questionIndex >= 0) {
            val pool = Daily.questions(library)
            val question = pool.getOrNull(questionIndex % maxOf(1, pool.size))
            // Já respondida ou pulada hoje dentro do app: não pergunta de novo.
            if (question != null && (force.isNotEmpty() || (question.key !in Daily.answeredToday(library) && question.key !in Daily.skippedToday(library)))) showQuestion(context, question)
            if (force.isEmpty()) next = next.copy(asked = questionIndex + 1)
        }
        if (force.isEmpty()) settings.reminderState = next
    }

    private fun idOf(question: Question) = 2000 + (question.key.hashCode() and 0xFFFF)

    private fun showQuestion(context: Context, question: Question) {
        val id = idOf(question)
        val options = question.options.mapIndexed { i, option -> "${LETTERS[i]}) ${QuestionText.plain(option)}" }.joinToString("\n")
        val builder = NotificationCompat.Builder(context, CHANNEL_QUIZ)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(if (question.isScenario) "🏛 Arquitetura · ${question.topic}" else "❓ Pergunta rápida")
            .setContentText(QuestionText.plain(question.q))
            .setSubText(question.lessonTitle)
            .setStyle(NotificationCompat.BigTextStyle().bigText("${QuestionText.plain(question.q)}\n\n$options"))
            .setContentIntent(openQuestion(context, question))
            .setAutoCancel(true)
        question.options.take(3).forEachIndexed { i, _ ->
            val intent = Intent(context, QuizReceiver::class.java)
                .putExtra(QuizReceiver.EXTRA_KEY, question.key)
                .putExtra(QuizReceiver.EXTRA_CHOICE, i)
            val pending = PendingIntent.getBroadcast(context, id * 10 + i, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            builder.addAction(0, LETTERS[i], pending)
        }
        post(context, id, builder.build())
    }

    /** A correção, no lugar da pergunta. */
    fun showAnswer(context: Context, question: Question, choice: Int) {
        val right = choice == question.answer
        val correct = QuestionText.plain(question.options.getOrNull(question.answer).orEmpty())
        val why = QuestionText.plain(question.whyOf(choice))
        val title = if (right) "✓ Isso!" else "✗ A certa é a ${LETTERS[question.answer]}"
        val body = (if (right) why else "${LETTERS[question.answer]}) $correct\n\n$why") + "\n\nQuer mais perguntas assim?"
        val id = idOf(question)
        post(
            context,
            id,
            NotificationCompat.Builder(context, CHANNEL_QUIZ)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(title)
                .setContentText(body)
                .setSubText(question.lessonTitle)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setContentIntent(openQuestion(context, question, choice))
                // O Android mostra no máximo três botões: a aula fica na tela da pergunta, que abre com um toque.
                .apply {
                    listOf("1 Menos", "2 Tanto faz", "3 Mais").forEachIndexed { i, label ->
                        val intent = Intent(context, QuizReceiver::class.java)
                            .putExtra(QuizReceiver.EXTRA_KEY, question.key)
                            .putExtra(QuizReceiver.EXTRA_RATING, i + 1)
                        // 0 a 2 são os botões A, B e C da mesma pergunta.
                        addAction(0, label, PendingIntent.getBroadcast(context, id * 10 + 5 + i, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
                    }
                }
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setAutoCancel(true)
                .build(),
        )
    }
}

class ReminderWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        Notifier.check(applicationContext)
        // A virada do dia e os commits novos também chegam ao widget por aqui.
        applicationContext.repository.refreshStreak()
        SinapseWidget.refresh(applicationContext)
        return Result.success()
    }
}

/** Os botões da notificação: A, B e C gravam a resposta e mostram a correção; 1, 2 e 3 dão a nota e a fecham. */
class QuizReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val key = intent.getStringExtra(EXTRA_KEY) ?: return
        val choice = intent.getIntExtra(EXTRA_CHOICE, -1)
        val rating = intent.getIntExtra(EXTRA_RATING, 0)
        val repository = context.repository
        val question = Daily.question(repository.library.value, key) ?: return
        if (rating > 0) {
            repository.rateQuestion(question, rating)
            Notifier.dismiss(context, question)
            return
        }
        repository.answerQuestion(question, choice)
        Notifier.showAnswer(context, question, choice)
    }

    companion object {
        const val EXTRA_KEY = "key"
        const val EXTRA_CHOICE = "choice"
        const val EXTRA_RATING = "rating"
    }
}
