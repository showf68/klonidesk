package me.icall.klonidesk

import android.app.AlarmManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.SystemClock
import androidx.core.app.NotificationCompat

/**
 * Veille : garde ouvert le fil des sessions (un flux SSE, un battement toutes les 20 s) pour prevenir quand une
 * session attend ou a fini, meme appli fermee. Notification discrete obligatoire (service de premier plan).
 */
class WatchService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val pi = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(this, KloniApp.CH_WATCH)
            .setSmallIcon(R.drawable.ic_notif).setContentTitle("KloniDesk veille").setContentText("Tu seras prévenu quand une session t'attend")
            .setContentIntent(pi).setOngoing(true).setPriority(NotificationCompat.PRIORITY_MIN).build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(1, n)
        Sessions.hold(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

    // Android 15 : temps limite pour ce type de service ; on s'arrete proprement (l'appli ouverte relance la veille)
    override fun onTimeout(startId: Int) { stopSelf() }

    override fun onDestroy() { Sessions.release(); super.onDestroy() }

    companion object {
        const val CHECK = "me.icall.klonidesk.CHECK"

        /** Controle toutes les 3 h (meme appli jamais rouverte) : Firebase muet depuis 8 h -> la veille reprend */
        fun schedule(c: Context) {
            val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val pi = PendingIntent.getBroadcast(c, 1, Intent(c, BootReceiver::class.java).setAction(CHECK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            am.setInexactRepeating(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 3 * AlarmManager.INTERVAL_HOUR, 3 * AlarmManager.INTERVAL_HOUR, pi)
        }

        fun sync(c: Context) {
            AdbBridge.sync(c) // ADB a distance : meme moments (demarrage, connexion, reglages), reglage propre
            val i = Intent(c, WatchService::class.java)
            // Firebase prouve ET recent (battement serveur 3 h) : plus besoin de connexion ouverte en permanence
            if (Store.watch && Store.server.isNotBlank() && Store.token != null && !Store.fcmLive) {
                try { if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i) else c.startService(i) } catch (e: Exception) { /* demarrage refuse en arriere-plan */ }
            } else c.stopService(i)
        }
    }
}
