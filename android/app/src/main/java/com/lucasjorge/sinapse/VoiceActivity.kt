package com.lucasjorge.sinapse

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.speech.RecognizerIntent
import android.speech.tts.Voice
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.lifecycleScope
import com.lucasjorge.sinapse.data.CommitAnswer
import com.lucasjorge.sinapse.data.CommitReply
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/**
 * O comando de voz "já commitei hoje?" no celular: um cartão por cima do que estiver na tela. Aberto pelo microfone do
 * widget ou pelo atalho "Ouvir" do ícone, ouve a pergunta (o reconhecimento de voz do Android); pelo atalho
 * "Já commitei hoje?" ou pela pílula dos commits do widget, responde direto. Lê as contribuições no GitHub na hora e
 * fala a resposta com as frases do PC (data/CommitAnswer.kt).
 */
class VoiceActivity : ComponentActivity() {
    private sealed interface Step {
        data object Listening : Step
        data class Checking(val heard: String) : Step
        data class Answer(val heard: String, val reply: CommitReply, val note: String) : Step
        data class NotUnderstood(val heard: String) : Step
    }

    private var step by mutableStateOf<Step>(Step.Listening)
    private lateinit var speaker: Speaker
    private var voices by mutableStateOf<List<Voice>>(emptyList())
    private var voiceName by mutableStateOf("")
    private var showVoices by mutableStateOf(false)

    private val listen = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        // O reconhecimento devolve as transcrições mais prováveis: basta uma delas ser a pergunta do commit
        // ("já commitei hoje?" costuma vir como "já comentei hoje", com "commitei" mais abaixo na lista).
        val results = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS).orEmpty().filter { it.isNotBlank() }
        val heard = results.firstOrNull().orEmpty()
        when {
            heard.isBlank() -> finish() // cancelou ou não falou nada
            results.any(CommitAnswer::asksCommit) -> answer(heard)
            else -> step = Step.NotUnderstood(heard)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        speaker = Speaker(this) {
            voices = speaker.voices
            voiceName = speaker.current?.name.orEmpty()
        }
        setContent { Card() }
        if (savedInstanceState == null) start(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        start(intent)
    }

    private fun start(intent: Intent) {
        if (intent.action == ACTION_ASK_COMMIT) answer("") else startListening()
    }

    private fun startListening() {
        speaker.stop()
        showVoices = false
        step = Step.Listening
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "pt-BR")
            .putExtra(RecognizerIntent.EXTRA_PROMPT, "Pergunte: já commitei hoje?")
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
            // Puxa o reconhecimento para os termos do Git (Android 13+, quando o reconhecedor aceita).
            .putExtra(RecognizerIntent.EXTRA_BIASING_STRINGS, arrayListOf("commitei", "commit", "já commitei hoje", "fiz commit hoje", "comitei"))
        try {
            listen.launch(intent)
        } catch (_: ActivityNotFoundException) {
            // Sem reconhecimento de voz no aparelho: responde a única pergunta que sabe.
            answer("")
        }
    }

    /** Lê o GitHub (até 10 s) e responde; sem rede, responde com o que já estava guardado e avisa. */
    private fun answer(heard: String) {
        step = Step.Checking(heard)
        lifecycleScope.launch {
            val error = withTimeoutOrNull(10_000) { repository.readStreakNow() } ?: "o GitHub demorou para responder"
            val days = repository.library.value.contributions
            val reply = CommitAnswer.of(days)
            val note = when {
                error.isEmpty() -> ""
                days.isEmpty() -> "Não consegui ler o GitHub: $error"
                else -> "Não consegui ler o GitHub agora ($error): esta é a contagem guardada."
            }
            step = Step.Answer(heard, reply, note)
            SinapseWidget.refresh(this@VoiceActivity)
            speak(if (days.isEmpty() && error.isNotEmpty()) "Não consegui ler o GitHub agora." else reply.speech)
        }
    }

    private fun speak(text: String) = speaker.speak(text)

    override fun onDestroy() {
        speaker.shutdown()
        super.onDestroy()
    }

    // ---------- o cartão (as cores do widget: vidro escuro e o traço da marca) ----------

    private val ink = Color(0xFFF2F2F2)
    private val dim = Color(0xFFA3A3A3)
    private val ok = Color(0xFF5FD38D)
    private val warn = Color(0xFFF0B45E)

    @androidx.compose.runtime.Composable
    private fun Card() {
        val none = remember { MutableInteractionSource() }
        val inside = remember { MutableInteractionSource() }
        Box(
            Modifier
                .fillMaxSize()
                .clickable(interactionSource = none, indication = null) { finish() }, // tocar fora fecha
            contentAlignment = Alignment.BottomCenter,
        ) {
            Column(
                Modifier
                    .navigationBarsPadding()
                    .padding(12.dp)
                    .fillMaxWidth()
                    .background(Color(0xF20E0E10), RoundedCornerShape(24.dp))
                    .border(1.dp, Color(0x26FFFFFF), RoundedCornerShape(24.dp))
                    .clickable(interactionSource = inside, indication = null) {}
                    .padding(20.dp),
            ) {
                Text("Sinapse", color = ink, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                Spacer(Modifier.height(10.dp))
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(2.dp)
                        .background(Brush.horizontalGradient(listOf(Color(0xFFFF6FC8), Color(0xFF4FD8FF))), RoundedCornerShape(1.dp)),
                )
                Spacer(Modifier.height(14.dp))
                when (val s = step) {
                    Step.Listening -> Text("🎙 Ouvindo… pergunte \"já commitei hoje?\"", color = dim, fontSize = 15.sp)
                    is Step.Checking -> Row(verticalAlignment = Alignment.CenterVertically) {
                        CircularProgressIndicator(Modifier.height(20.dp), color = ink, strokeWidth = 2.dp)
                        Text("  Consultando o GitHub…", color = dim, fontSize = 15.sp)
                    }
                    is Step.Answer -> {
                        Heard(s.heard)
                        Text(s.reply.title, color = if (s.reply.done) ok else warn, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
                        Spacer(Modifier.height(6.dp))
                        Text(s.reply.message, color = ink, fontSize = 15.sp, lineHeight = 21.sp)
                        if (s.note.isNotEmpty()) {
                            Spacer(Modifier.height(8.dp))
                            Text(s.note, color = dim, fontSize = 12.sp)
                        }
                    }
                    is Step.NotUnderstood -> {
                        Heard(s.heard)
                        Text("Não entendi. Por enquanto eu respondo \"já commitei hoje?\".", color = ink, fontSize = 15.sp)
                    }
                }
                if (showVoices) VoiceList()
                Spacer(Modifier.height(12.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    if (voices.size > 1 && step !is Step.Listening) TextButton(onClick = { showVoices = !showVoices }) { Text("🔊 Voz", color = dim) }
                    if (step !is Step.Listening && step !is Step.Checking) TextButton(onClick = ::startListening) { Text("🎙 Perguntar de novo", color = ink) }
                    TextButton(onClick = ::finish) { Text("Fechar", color = dim) }
                }
            }
        }
    }

    /** As vozes em português do celular: tocar numa ela fala um exemplo e passa a ser a das respostas. */
    @androidx.compose.runtime.Composable
    private fun VoiceList() {
        Spacer(Modifier.height(14.dp))
        Text("Escolha a voz (toque para ouvir)", color = dim, fontSize = 12.sp)
        Column(Modifier.heightIn(max = 260.dp).verticalScroll(rememberScrollState())) {
            voices.forEach { voice ->
                val chosen = voice.name == voiceName
                Text(
                    (if (chosen) "✓ " else "   ") + speaker.label(voice),
                    color = if (chosen) ink else dim,
                    fontSize = 15.sp,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable {
                            speaker.choose(voice)
                            voiceName = voice.name
                        }
                        .padding(vertical = 9.dp),
                )
            }
        }
    }

    @androidx.compose.runtime.Composable
    private fun Heard(heard: String) {
        if (heard.isEmpty()) return
        Text("“$heard”", color = dim, fontSize = 13.sp)
        Spacer(Modifier.height(8.dp))
    }

    companion object {
        /** Responde direto, sem ouvir (atalho "Já commitei hoje?" e a pílula dos commits do widget). */
        const val ACTION_ASK_COMMIT = "com.lucasjorge.sinapse.ASK_COMMIT"
        const val ACTION_LISTEN = "com.lucasjorge.sinapse.LISTEN"

        fun intent(context: Context, action: String) =
            Intent(context, VoiceActivity::class.java).setAction(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
}
