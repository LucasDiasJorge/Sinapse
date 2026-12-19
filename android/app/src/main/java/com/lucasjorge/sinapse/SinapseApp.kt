package com.lucasjorge.sinapse

import android.app.Application
import android.content.Context
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.lucasjorge.sinapse.data.Repository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.util.concurrent.TimeUnit

class SinapseApp : Application() {
    lateinit var repository: Repository
        private set

    override fun onCreate() {
        super.onCreate()
        repository = Repository(this)
        // Ao abrir o app, puxa o que mudou no computador; ao sair, envia o que mudou aqui.
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onStart(owner: LifecycleOwner) {
                repository.autoSync()
            }

            override fun onStop(owner: LifecycleOwner) = repository.pushIfPending()
        })
        scheduleSync(this)
        Notifier.schedule(this)
        // O widget acompanha a biblioteca: uma sincronização, uma resposta ou os commits lidos de novo o redesenham.
        CoroutineScope(SupervisorJob() + Dispatchers.Default).launch {
            repository.library.collect { SinapseWidget.refresh(this@SinapseApp, it) }
        }
    }

    companion object {
        /** Sincronização periódica em segundo plano (a cada 2 h, só no Wi-Fi), se a automática estiver ligada. */
        fun scheduleSync(context: Context) {
            val work = WorkManager.getInstance(context)
            val app = context.applicationContext as SinapseApp
            if (!app.repository.settings.config.autoSync) {
                work.cancelUniqueWork("sync")
                return
            }
            val request = PeriodicWorkRequestBuilder<SyncWorker>(2, TimeUnit.HOURS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.UNMETERED).build())
                .build()
            work.enqueueUniquePeriodicWork("sync", ExistingPeriodicWorkPolicy.UPDATE, request)
        }
    }
}

class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val repository = (applicationContext as SinapseApp).repository
        // Confere de novo: o Wi-Fi pode ter caído entre o agendamento e a hora de rodar.
        if (!repository.canAutoSync) return Result.success()
        val result = repository.syncNow()
        return if (result.error.isEmpty()) Result.success() else Result.retry()
    }
}

val Context.repository get() = (applicationContext as SinapseApp).repository
