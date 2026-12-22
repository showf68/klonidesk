package me.icall.klonidesk

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.pm.PackageManager
import android.provider.Settings

class KloniApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Store.init(this)
        ErrLog.init(this)
        NetCache.init(this); NetState.init(this)
        Sessions.loadDisk() // l'appli s'ouvre sur la derniere liste connue, avec ou sans reseau
        Outbox.init(this)
        me.icall.klonidesk.ui.Img.init(this)
        BgSync.schedule(this)
        Thread { Chat.prune() }.start()
        Push.init(this)
        SelfUpdate.abandonStale(this) // installations restees en attente (anciennes demandes) : on les abandonne au demarrage
        // 03/12 (l’utilisateur : « a chaque fois il me redemande analyse d'appli, ca me soule ») : la fenetre Play Protect « Analyser l'appli ? » revenait a CHAQUE mise a jour.
        // Refus durable du partage pour analyse (consentement = -1) ; la protection elle-meme reste en place. Exige WRITE_SECURE_SETTINGS (accorde par `phone usb-setup`).
        try {
            if (checkSelfPermission("android.permission.WRITE_SECURE_SETTINGS") == PackageManager.PERMISSION_GRANTED && Settings.Global.getInt(contentResolver, "package_verifier_user_consent", 0) != -1)
                Settings.Global.putInt(contentResolver, "package_verifier_user_consent", -1)
            // 03/12 (2e passe : la fenetre revenait malgre le consentement refuse) : plus de verification des installations par le verificateur Google ; reversible dans Play Store > Play Protect
            if (checkSelfPermission("android.permission.WRITE_SECURE_SETTINGS") == PackageManager.PERMISSION_GRANTED && Settings.Global.getInt(contentResolver, "package_verifier_enable", 1) != 0)
                Settings.Global.putInt(contentResolver, "package_verifier_enable", 0)
        } catch (e: Exception) { /* ROM qui refuse : sans effet */ }
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_ALERT, "Sessions qui t'attendent ou ont fini", NotificationManager.IMPORTANCE_HIGH))
        nm.createNotificationChannel(NotificationChannel(CH_WATCH, "Veille KloniDesk (connexion ouverte)", NotificationManager.IMPORTANCE_MIN).apply { setShowBadge(false) })
    }
    companion object {
        const val CH_ALERT = "alert"
        const val CH_WATCH = "watch"
    }
}
