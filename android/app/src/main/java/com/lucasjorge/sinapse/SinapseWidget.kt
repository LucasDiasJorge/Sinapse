package com.lucasjorge.sinapse

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import com.lucasjorge.sinapse.data.Daily
import com.lucasjorge.sinapse.data.Library
import com.lucasjorge.sinapse.data.QuestionText
import com.lucasjorge.sinapse.data.Streaks
import java.time.LocalDate

/**
 * O widget da tela inicial: os commits de hoje e a sequência (o mesmo cartão da Biblioteca), a aula do dia e a próxima
 * pergunta ainda não respondida. Tocar na aula ou na pergunta abre a tela dela, como as notificações (Notifier).
 * Atualiza quando a biblioteca muda (SinapseApp), a cada 15 min com os lembretes (ReminderWorker) e a cada 30 min pelo
 * próprio Android.
 */
class SinapseWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        // Aproveita a visita para ler os commits de novo (só no Wi-Fi e quando o que tem já está velho).
        context.repository.refreshStreak()
        refresh(context)
    }

    companion object {
        private const val CODE_OPEN = 3001
        private const val CODE_LESSON = 3002
        private const val CODE_QUESTION = 3003
        private const val CODE_LISTEN = 3004
        private const val CODE_ASK = 3005

        /** Redesenha todos os widgets da Sinapse na tela inicial (nada a fazer se não houver nenhum). */
        fun refresh(context: Context, library: Library = context.repository.library.value) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, SinapseWidget::class.java))
            if (ids.isEmpty()) return
            manager.updateAppWidget(ids, views(context, library))
        }

        private fun views(context: Context, library: Library): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_sinapse)
            views.setTextViewText(R.id.widget_commits, commitsText(library))
            views.setOnClickPendingIntent(R.id.widget_head, open(context, CODE_OPEN))
            // O microfone ouve a pergunta; a pílula dos commits responde "já commitei hoje?" em voz alta, na hora.
            views.setOnClickPendingIntent(R.id.widget_mic, voice(context, CODE_LISTEN, VoiceActivity.ACTION_LISTEN))
            views.setOnClickPendingIntent(R.id.widget_commits, voice(context, CODE_ASK, VoiceActivity.ACTION_ASK_COMMIT))

            val lesson = Daily.lessonOfDay(library)
            if (lesson != null) {
                views.setTextViewText(R.id.widget_lesson_kicker, "AULA DO DIA · ${lesson.minutes} MIN")
                views.setTextViewText(R.id.widget_lesson_title, lesson.title)
                views.setOnClickPendingIntent(R.id.widget_lesson, open(context, CODE_LESSON) { putExtra(Notifier.EXTRA_LESSON, lesson.id) })
            } else {
                views.setTextViewText(R.id.widget_lesson_kicker, "AULA DO DIA")
                views.setTextViewText(R.id.widget_lesson_title, if (library.lessons.isEmpty()) "Sincronize para ver as aulas" else "Trilha concluída ✓")
                views.setOnClickPendingIntent(R.id.widget_lesson, open(context, CODE_LESSON))
            }

            val today = Daily.questionsToday(library, context.repository.settings.reminders.questions)
            val answered = Daily.answeredToday(library).keys
            val skipped = Daily.skippedToday(library)
            val done = today.count { it.key in answered }
            val next = today.firstOrNull { it.key !in answered && it.key !in skipped }
            views.setTextViewText(R.id.widget_question_kicker, if (today.isEmpty()) "PERGUNTAS" else "PERGUNTAS · $done DE ${today.size} HOJE")
            if (next != null) {
                val label = if (next.isScenario) "🏛 " else "❓ "
                views.setTextViewText(R.id.widget_question_text, label + QuestionText.plain(next.q))
                views.setOnClickPendingIntent(R.id.widget_question, open(context, CODE_QUESTION) {
                    putExtra(Notifier.EXTRA_QUESTION, next.key)
                    putExtra(Notifier.EXTRA_CHOICE, -1)
                })
            } else {
                views.setTextViewText(R.id.widget_question_text, if (today.isEmpty()) "Nenhuma pergunta para hoje" else "Todas as de hoje respondidas ✓")
                views.setOnClickPendingIntent(R.id.widget_question, open(context, CODE_QUESTION))
            }
            return views
        }

        /** "🔥 12 dias · 3 hoje": a sequência (como no perfil do GitHub) e as contribuições de hoje. */
        private fun commitsText(library: Library): String {
            val streak = Streaks.of(library.contributions) ?: return "commits: sem dados"
            val todayCount = library.contributions[LocalDate.now().toString()] ?: 0
            val days = if (streak.current == 1) "1 dia" else "${streak.current} dias"
            val today = if (todayCount > 0) "$todayCount hoje" else "nenhum hoje"
            return "🔥 $days · $today"
        }

        private fun voice(context: Context, code: Int, action: String): PendingIntent =
            PendingIntent.getActivity(context, code, VoiceActivity.intent(context, action), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

        private fun open(context: Context, code: Int, extras: Intent.() -> Unit = {}): PendingIntent {
            val intent = Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .apply(extras)
            return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }
    }
}
