package me.icall.klonidesk

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat

/** Telephone redemarre, mise a jour installee, ou controle des 3 h : la veille repart toute seule,
 *  et apres une mise a jour (MY_PACKAGE_REPLACED) l'appli tente de se rouvrir automatiquement (+ notif de secours si Android 14 bloque). */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> {
                Store.init(context); WatchService.schedule(context); WatchService.sync(context)
                if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
                    val app = context.applicationContext
                    AtelierLock.relockIfNeeded(app)
                    SelfUpdate.report("installee")
                    val open = Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    try { app.startActivity(open) } catch (e: Exception) { }
                    try {
                        val pi = PendingIntent.getActivity(app, 7011, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                        val n = NotificationCompat.Builder(app, KloniApp.CH_ALERT).setSmallIcon(R.drawable.ic_notif).setColor(0xFFC2603F.toInt())
                            .setLargeIcon(Sessions.logoIcon(app))
                            .setContentTitle("KloniDesk ${BuildConfig.VERSION_NAME} installé").setContentText("Appuie pour rouvrir l'appli")
                            .setContentIntent(pi).setAutoCancel(true).setPriority(NotificationCompat.PRIORITY_HIGH).build()
                        app.getSystemService(NotificationManager::class.java).notify(7011, n)
                    } catch (e: Exception) { }
                }
            }
            WatchService.CHECK -> { Store.init(context); WatchService.sync(context) }
        }
    }
}
