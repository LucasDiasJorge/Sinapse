package com.lucasjorge.sinapse.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Configurações do app (SharedPreferences) e o token do GitHub, cifrado com uma chave do Android Keystore. */
class Settings(context: Context) {
    private val prefs = context.getSharedPreferences("sinapse", Context.MODE_PRIVATE)

    var config: SyncConfig
        get() = SyncConfig(
            owner = prefs.getString("owner", null) ?: SyncConfig().owner,
            repo = prefs.getString("repo", null) ?: SyncConfig().repo,
            branch = prefs.getString("branch", "main") ?: "main",
            dataDir = prefs.getString("dataDir", null) ?: SyncConfig().dataDir,
            commitMessage = prefs.getString("commitMessage", null) ?: SyncConfig().commitMessage,
            autoSync = prefs.getBoolean("autoSync", true),
        )
        set(value) {
            prefs.edit()
                .putString("owner", value.owner.trim())
                .putString("repo", value.repo.trim())
                .putString("branch", value.branch.trim().ifEmpty { "main" })
                .putString("dataDir", value.dataDir.trim().trim('/'))
                .putString("commitMessage", value.commitMessage.trim().ifEmpty { SyncConfig().commitMessage })
                .putBoolean("autoSync", value.autoSync)
                .apply()
        }

    /** Tema: "system", "dark", "light" ou "sepia". */
    var theme: String
        get() = prefs.getString("theme", "system") ?: "system"
        set(value) = prefs.edit().putString("theme", value).apply()

    /** Fundo: "mica" (a aurora, o padrão) ou "solid". */
    var backdrop: String
        get() = prefs.getString("backdrop", "mica") ?: "mica"
        set(value) = prefs.edit().putString("backdrop", value).apply()

    /** Estilo: "mono" (preto e branco, o padrão) ou "aurora". */
    var style: String
        get() = prefs.getString("style", "mono") ?: "mono"
        set(value) = prefs.edit().putString("style", value).apply()

    /** A aula abre como artigo (o padrão) ou passo a passo: o último jeito escolhido. */
    var lessonArticle: Boolean
        get() = prefs.getBoolean("lessonArticle", true)
        set(value) = prefs.edit().putBoolean("lessonArticle", value).apply()

    var dyslexicFont: Boolean
        get() = prefs.getBoolean("dyslexicFont", true)
        set(value) = prefs.edit().putBoolean("dyslexicFont", value).apply()

    /** Aparência igual à do computador (tema, fonte, fundo e cor de destaque das configurações sincronizadas). */
    var followDesktop: Boolean
        get() = prefs.getBoolean("followDesktop", true)
        set(value) = prefs.edit().putBoolean("followDesktop", value).apply()

    /** Aula do dia e perguntas rápidas deste celular. */
    var reminders: Reminders
        get() = Reminders(
            lesson = prefs.getBoolean("remLesson", true),
            lessonHour = prefs.getInt("remLessonHour", 8),
            questions = prefs.getInt("remQuestions", 3),
            startHour = prefs.getInt("remStart", 9),
            endHour = prefs.getInt("remEnd", 21),
        )
        set(value) {
            val start = value.startHour.coerceIn(0, 23)
            prefs.edit()
                .putBoolean("remLesson", value.lesson)
                .putInt("remLessonHour", value.lessonHour.coerceIn(0, 23))
                .putInt("remQuestions", value.questions.coerceIn(0, Reminders.MAX_QUESTIONS))
                .putInt("remStart", start)
                .putInt("remEnd", value.endHour.coerceIn(start + 1, 24))
                .apply()
        }

    /** O que já saiu hoje (para não repetir a aula do dia nem as perguntas). */
    var reminderState: ReminderState?
        get() = prefs.getString("remDate", null)?.let { ReminderState(it, prefs.getBoolean("remLessonShown", false), prefs.getInt("remAsked", 0)) }
        set(value) {
            if (value == null) prefs.edit().remove("remDate").apply()
            else prefs.edit().putString("remDate", value.date).putBoolean("remLessonShown", value.lesson).putInt("remAsked", value.asked).apply()
        }

    /** O último push de cada repositório, lido do GitHub: { "dono/nome": quando }. Só deste celular, para os projetos. */
    var pushed: Map<String, Long>
        get() = prefs.getString("pushed", null)?.let(StableJson::parseObject)?.let { map -> map.keys.associateWith { map.long(it) } }.orEmpty()
        set(value) = prefs.edit()
            .putString("pushed", StableJson.write(kotlinx.serialization.json.JsonObject(value.mapValues { json(it.value) })))
            .putLong("pushedReadAt", System.currentTimeMillis())
            .apply()

    val pushedReadAt get() = prefs.getLong("pushedReadAt", 0)

    /** As contribuições de cada dia, lidas do GitHub por este celular: { "AAAA-MM-DD": quantas }. */
    var contributions: Map<String, Int>
        get() = prefs.getString("contributions", null)?.let(StableJson::parseObject)?.let { map -> map.keys.associateWith { map.long(it).toInt() } }.orEmpty()
        set(value) = prefs.edit()
            .putString("contributions", StableJson.write(kotlinx.serialization.json.JsonObject(value.mapValues { json(it.value) })))
            .putLong("contributionsReadAt", System.currentTimeMillis())
            .apply()

    val contributionsReadAt get() = prefs.getLong("contributionsReadAt", 0)

    var token: String
        get() = prefs.getString("token", null)?.let { runCatching { decrypt(it) }.getOrNull() } ?: ""
        set(value) {
            if (value.isBlank()) prefs.edit().remove("token").apply()
            else prefs.edit().putString("token", encrypt(value.trim())).apply()
        }

    val hasToken get() = prefs.contains("token")

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build(),
        )
        return generator.generateKey()
    }

    private fun encrypt(text: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        val sealed = cipher.iv + cipher.doFinal(text.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(sealed, Base64.NO_WRAP)
    }

    private fun decrypt(stored: String): String {
        val sealed = Base64.decode(stored, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, 12))
        return String(cipher.doFinal(sealed, 12, sealed.size - 12), Charsets.UTF_8)
    }

    private companion object {
        const val KEY_ALIAS = "sinapse-github-token"
    }
}
