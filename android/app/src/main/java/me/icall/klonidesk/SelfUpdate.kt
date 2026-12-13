package me.icall.klonidesk

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.security.MessageDigest

/**
 * Mise a jour de l'appli PAR ELLE-MEME, sans adb (03/12/2026). Pourquoi : apres un redemarrage du telephone `adb tcpip 5555` est perdu et le serveur
 * ne peut plus pousser l'APK (mesure 03/12 sur le TIQ M5S). Ici l'appli telecharge l'APK sur le serveur (/api/app/apk, empreinte SHA-256 verifiee)
 * et l'installe par PackageInstaller. 1re fois : Android demande « Installer des applis inconnues » pour KloniDesk puis un appui sur « Installer » ;
 * ensuite, l'appli etant l'installateur d'origine, Android 12+ installe les mises a jour sans rien demander (USER_ACTION_NOT_REQUIRED).
 * Telephone verrouille (Device Owner optionnel) : AtelierLock.open() leve les verrous avant l'installation ; la version installee les repose.
 */
object SelfUpdate {
    @Volatile var step: String = ""

    /** 12/12 : chaque etape / echec est ecrit dans le journal du SERVEUR (/api/app/update-log) : sans adb (reseau mobile, voyage), c'est le seul moyen
     *  de savoir ce qui bloque. Jamais bloquant. */
    fun report(msg: String) {
        Thread { try { kotlinx.coroutines.runBlocking { Net.post("/api/app/update-log", org.json.JSONObject().put("msg", "v" + BuildConfig.VERSION_NAME + " : " + msg)) } } catch (e: Exception) { } }.start()
    }

    /** Rend une phrase d'etat pour l'ecran ; leve une exception si l'appelant doit se rabattre sur la voie du serveur. */
    private val busy = java.util.concurrent.atomic.AtomicBoolean(false)

    /** 12/12 : une seule mise a jour a la fois (mesure : la notification ET le bandeau de l'appli lancaient chacun la leur ; la 2e abandonnait
     *  la 1re => « Session was abandoned » puis repli adb inutile) */
    suspend fun run(ctx: Context, apkCode: Int = 0): String {
        if (!busy.compareAndSet(false, true)) return "Mise à jour déjà en cours…"
        try { return runOnce(ctx, apkCode) } finally { busy.set(false) }
    }

    private suspend fun runOnce(ctx: Context, apkCode: Int): String = withContext(Dispatchers.IO) {
        val app = ctx.applicationContext
        // 03/12 : jamais reinstaller la meme version (ou une plus ancienne) : une notification « update » rejouee par Firebase relançait une installation de la version DEJA posee,
        // d'ou la fenetre « Voulez-vous mettre a jour ? » puis « Analyse d'appli » de Play Protect qui revenaient sans raison
        if (apkCode in 1..BuildConfig.VERSION_CODE) return@withContext "Déjà à jour (version " + BuildConfig.VERSION_NAME + ")"
        val armed = AtelierLock.present(app)
        if (armed && apkCode > 0) {
            step = "Autorisation d'installation…"
            // 12/12 : un refus ici n'arrete plus tout (avant : exception => voie adb, qui exige le Wi-Fi) ; on le note et on essaie quand meme
            // l'installation : si les verrous sont vraiment poses, Android refusera et InstallResult le dira (puis repli serveur)
            val err = try { AtelierLock.open(app, apkCode) } catch (e: Exception) { e.message ?: "erreur" }
            if (err != null) report("Le verrou n'a pas ouvert l'installation : $err (on essaie quand meme)") else AtelierLock.markRelock(app)
        }
        if (!app.packageManager.canRequestPackageInstalls()) {
            val i = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + app.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            report("autorisation « applis inconnues » absente : reglage ouvert")
            app.startActivity(i)
            return@withContext "Autorise « Installer des applis inconnues » pour KloniDesk, puis rappuie sur Mettre à jour"
        }
        step = "Téléchargement…"
        val f = File(app.cacheDir, "update.apk")
        val c = Net.openRaw("/api/app/apk")
        val want = c.getHeaderField("X-Apk-Sha256") ?: ""
        val md = MessageDigest.getInstance("SHA-256")
        try {
            c.inputStream.use { inp -> f.outputStream().use { out ->
                val buf = ByteArray(65536)
                while (true) { val n = inp.read(buf); if (n < 0) break; out.write(buf, 0, n); md.update(buf, 0, n) }
            } }
        } finally { c.disconnect() }
        val got = md.digest().joinToString("") { "%02x".format(it) }
        if (want.isBlank() || want != got) { f.delete(); report("empreinte differente"); throw IllegalStateException("empreinte differente : mise a jour refusee") }
        step = "Installation…"
        try { install(app, f) } catch (e: Exception) { report("installation refusee au depart : " + e.message); throw e }
        report("APK " + (f.length() / 1024) + " Ko telecharge, installation envoyee a Android")
        "Installation lancée : l'appli va se rouvrir à jour"
    }

    /** Abandonne les installations de l'appli restees en attente (03/12 : trois fenetres « Voulez-vous mettre a jour ? » empilees revenaient l'une apres l'autre). */
    fun abandonStale(app: Context) {
        try { val pi = app.packageManager.packageInstaller; for (si in pi.mySessions) { try { pi.abandonSession(si.sessionId) } catch (e: Exception) { } } } catch (e: Exception) { }
    }

    @Volatile var loudTried = false
    /** 12/12 : Xiaomi (HyperOS) refuse l'installation SILENCIEUSE (« Permission denied ») quand l'appli n'est pas l'installateur d'origine :
     *  on reessaie la meme APK en demandant l'appui « Installer » (notification), au lieu d'abandonner */
    fun retryLoud(c: Context): Boolean {
        val app = c.applicationContext; val f = File(app.cacheDir, "update.apk")
        if (loudTried || !f.exists()) return false
        loudTried = true
        return try { install(app, f, quiet = false); report("installation silencieuse refusee : nouvel essai avec appui « Installer »"); true } catch (e: Exception) { report("nouvel essai impossible : " + e.message); false }
    }

    private fun install(app: Context, f: File, quiet: Boolean = true) {
        if (quiet) loudTried = false
        val pi = app.packageManager.packageInstaller
        abandonStale(app) // pas d'empilement : une seule installation en attente a la fois
        val p = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        p.setAppPackageName(app.packageName)
        if (Build.VERSION.SDK_INT >= 31 && quiet) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        val id = pi.createSession(p)
        pi.openSession(id).use { s ->
            f.inputStream().use { inp -> s.openWrite("klonidesk.apk", 0, f.length()).use { out -> inp.copyTo(out); s.fsync(out) } }
            val pending = PendingIntent.getBroadcast(app, id, Intent(app, InstallResult::class.java).setPackage(app.packageName), PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            s.commit(pending.intentSender)
        }
    }
}

/** Resultat de l'installation : un appui demande par Android (1re fois), sinon l'etat est garde pour l'ecran. */
class InstallResult : BroadcastReceiver() {
    @Suppress("DEPRECATION")
    override fun onReceive(c: Context, i: Intent) {
        when (i.getIntExtra(PackageInstaller.EXTRA_STATUS, -1)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val a: Intent? = if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java) else i.getParcelableExtra(Intent.EXTRA_INTENT)
                if (a != null) {
                    a.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    // 12/12 : depuis l'arriere-plan Android bloque souvent l'ouverture directe de la fenetre « Installer » (sans erreur) :
                    // on pose AUSSI une notification qui l'ouvre d'un appui
                    try { c.startActivity(a) } catch (e: Exception) { SelfUpdate.step = "Appui sur Installer impossible : " + e.message }
                    try {
                        val pi = PendingIntent.getActivity(c, 7010, a, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                        val n = androidx.core.app.NotificationCompat.Builder(c, KloniApp.CH_ALERT).setSmallIcon(R.drawable.ic_notif)
                            .setContentTitle("Mise à jour de KloniDesk prête").setContentText("Appuie ici puis sur « Installer »")
                            .setContentIntent(pi).setAutoCancel(true).setPriority(androidx.core.app.NotificationCompat.PRIORITY_HIGH).build()
                        c.getSystemService(android.app.NotificationManager::class.java).notify(7010, n)
                    } catch (e: Exception) { }
                    SelfUpdate.report("Android demande un appui sur « Installer » (notification posee)")
                }
            }
            PackageInstaller.STATUS_SUCCESS -> { SelfUpdate.step = "Installée"; SelfUpdate.report("installee") }
            else -> {
                val m = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "?"
                if (m.contains("Permission denied") && SelfUpdate.retryLoud(c)) return
                if (m.contains("abandoned")) { SelfUpdate.report("ancienne demande d'installation abandonnee (normal)"); return } // remplacee par une plus recente : pas d'echec
                SelfUpdate.step = "Échec : $m"
                SelfUpdate.report("Android a refuse l'installation (statut " + i.getIntExtra(PackageInstaller.EXTRA_STATUS, -1) + ") : $m ; repli par le serveur")
                Thread { try { kotlinx.coroutines.runBlocking { Net.post("/api/app/update", org.json.JSONObject().put("why", "installation refusee : $m")) } } catch (e: Exception) { } }.start()
            }
        }
    }
}
