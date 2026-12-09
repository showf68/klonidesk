package me.icall.klonidesk

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Telephone redemarre, ou controle des 3 h : la veille repart toute seule si Firebase est muet
 *  (si elle est activee et l'appareil connecte). */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> { Store.init(context); WatchService.schedule(context); WatchService.sync(context); if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) AtelierLock.relockIfNeeded(context.applicationContext) }
            WatchService.CHECK -> { Store.init(context); WatchService.sync(context) }
        }
    }
}
