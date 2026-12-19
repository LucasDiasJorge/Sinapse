package com.lucasjorge.sinapse

import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import android.util.Log
import java.util.Locale

/**
 * A voz das respostas faladas. Usa o motor do Google (o padrão, se ele não estiver instalado) e, entre as vozes em
 * português do Brasil, a mais natural: as "online" do Google (neurais, bem mais humanas que as do aparelho) quando há
 * internet, senão a de melhor qualidade instalada. A escolhida no cartão (choose) fica guardada e vale dali em diante.
 */
class Speaker(context: Context, private val onReady: () -> Unit = {}) : TextToSpeech.OnInitListener {
    private val app = context.applicationContext
    private val prefs = app.getSharedPreferences("voice", Context.MODE_PRIVATE)
    private val tts: TextToSpeech = if (hasGoogle()) TextToSpeech(app, this, GOOGLE) else TextToSpeech(app, this)
    private var ready = false
    private var pending: String? = null

    /** As vozes em pt-BR que dá para usar agora, da mais natural para a menos. */
    var voices: List<Voice> = emptyList()
        private set

    val current: Voice? get() = if (ready) tts.voice else null

    override fun onInit(status: Int) {
        if (status != TextToSpeech.SUCCESS) return
        val brazil = Locale.forLanguageTag("pt-BR")
        tts.language = brazil
        val online = online()
        voices = tts.voices.orEmpty()
            .filter { it.locale.language == "pt" && it.locale.country.equals("BR", ignoreCase = true) }
            .filter { TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features.orEmpty() }
            .filter { online || !it.isNetworkConnectionRequired }
            .sortedWith(compareByDescending<Voice> { score(it, online) }.thenBy { it.name })
        val saved = prefs.getString(KEY, null)?.let { name -> voices.firstOrNull { it.name == name } }
        (saved ?: voices.firstOrNull())?.let { tts.voice = it }
        tts.setSpeechRate(1.0f)
        tts.setPitch(1.0f)
        Log.i(TAG, "engine=${tts.defaultEngine} online=$online voz=${tts.voice?.name} opções=${voices.joinToString { "${it.name}(${it.quality})" }}")
        ready = true
        pending?.let { speak(it) }
        pending = null
        onReady()
    }

    /** Mais natural primeiro: a qualidade declarada e, com internet, as neurais do Google. */
    private fun score(voice: Voice, online: Boolean): Int =
        voice.quality + (if (voice.isNetworkConnectionRequired && online) 150 else 0) + (if (voice.name.contains("language")) -50 else 0)

    fun speak(text: String) {
        if (!ready) {
            pending = text
            return
        }
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "sinapse")
    }

    /** Troca de voz (e guarda) e fala uma frase de exemplo com ela. */
    fun choose(voice: Voice) {
        tts.voice = voice
        prefs.edit().putString(KEY, voice.name).apply()
        speak(SAMPLE)
    }

    /** "Voz 2 · online, muito natural" para a lista do cartão. */
    fun label(voice: Voice): String {
        val index = voices.indexOf(voice) + 1
        val quality = when {
            voice.quality >= Voice.QUALITY_VERY_HIGH -> "muito natural"
            voice.quality >= Voice.QUALITY_HIGH -> "natural"
            else -> "simples"
        }
        return "Voz $index · ${if (voice.isNetworkConnectionRequired) "online" else "no aparelho"}, $quality"
    }

    fun stop() = tts.stop()

    fun shutdown() = tts.shutdown()

    private fun hasGoogle() = try {
        app.packageManager.getPackageInfo(GOOGLE, 0)
        true
    } catch (_: PackageManager.NameNotFoundException) {
        false
    }

    private fun online(): Boolean {
        val connectivity = app.getSystemService(ConnectivityManager::class.java) ?: return false
        val caps = connectivity.getNetworkCapabilities(connectivity.activeNetwork ?: return false) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    companion object {
        private const val TAG = "SinapseVoice"
        private const val GOOGLE = "com.google.android.tts"
        private const val KEY = "name"
        const val SAMPLE = "Oi! É assim que eu vou te responder se você já fez commit hoje."
    }
}
