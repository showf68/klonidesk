package me.icall.klonidesk

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import org.json.JSONObject
import kotlin.coroutines.resume

/**
 * Integrateur optionnel de gestionnaire d'appareil (Device Owner avec no_install_apps).
 * Inactif par defaut en edition open source (`BuildConfig.ATELIER_PKG` vide).
 */
object AtelierLock {
    private const val PREFS = "kd_self"
    private val pkg: String get() = BuildConfig.ATELIER_PKG
    private val route: String get() = BuildConfig.ATELIER_ROUTE

    fun present(ctx: Context): Boolean = pkg.isNotBlank() && try { ctx.packageManager.getPackageInfo(pkg, 0); true } catch (e: Exception) { false }

    suspend fun send(app: Context, action: String, extras: Map<String, String> = emptyMap()): Pair<Int, String> = suspendCancellableCoroutine { cont ->
        if (pkg.isBlank()) { if (cont.isActive) cont.resume(Pair(0, "")); return@suspendCancellableCoroutine }
        val i = Intent("$pkg.action.$action").setComponent(ComponentName(pkg, "$pkg.policy.AtelierReceiver")).addFlags(Intent.FLAG_INCLUDE_STOPPED_PACKAGES)
        for ((k, v) in extras) i.putExtra(k, v)
        val r = object : BroadcastReceiver() {
            override fun onReceive(c: Context, intent: Intent) { if (cont.isActive) cont.resume(Pair(resultCode, resultData ?: "")) }
        }
        try { app.sendOrderedBroadcast(i, null, r, null, 0, null, null) } catch (e: Exception) { if (cont.isActive) cont.resume(Pair(-1, e.message ?: "")) }
    }

    suspend fun open(app: Context, apkCode: Int, applis: Boolean = false): String? {
        if (pkg.isBlank() || route.isBlank()) return null
        if (app.checkSelfPermission(android.Manifest.permission.DUMP) != PackageManager.PERMISSION_GRANTED) {
            return "autorisation système DUMP non accordée"
        }
        var key = ""
        for (n in 1..6) {
            val (_, d) = send(app, "DEVICE_KEY_ID")
            key = d.substringBefore('|').trim()
            if (key.isNotEmpty()) break
            delay(1200)
        }
        if (key.isEmpty()) return "identifiant d'appareil indisponible"
        val t = withContext(Dispatchers.IO) {
            Net.post("/api/app/$route-token", JSONObject().put("k", key).put("code", apkCode).apply { if (applis) put("quoi", "applis") })
        }
        val (code, data) = send(app, "MAJ_OUVRIR", mapOf("g" to t.getString("g"), "k" to key, "sig" to t.getString("sig")))
        return if (code == 74) null else "ouverture refusee ($code) $data"
    }

    /** Menu « Mettre a jour mes applis » (25/12) : le verrou s'ouvre quelques minutes (il se referme SEUL), puis le Play Store s'ouvre sur ses mises a jour. Rend la phrase a afficher. */
    suspend fun openStore(ctx: Context): String {
        val err = try { open(ctx.applicationContext, 0, applis = true) } catch (e: Exception) { e.message ?: "erreur" }
        if (err != null) {
            ErrLog.note("mettre à jour mes applis", err)
            return "Le verrou n'a pas ouvert : $err"
        }
        val store = "com.android.vending"
        for (i in listOf(Intent("com.google.android.finsky.VIEW_MY_DOWNLOADS").setPackage(store), ctx.packageManager.getLaunchIntentForPackage(store))) {
            if (i == null) continue
            try { ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return "Ouvert 5 minutes : appuie sur « Tout mettre à jour »" } catch (e: Exception) { /* page absente de cette version du Play Store : son accueil */ }
        }
        return "Ouvert 5 minutes : ouvre le Play Store"
    }

    fun markRelock(app: Context) { if (pkg.isNotBlank()) app.getSharedPreferences(PREFS, 0).edit().putBoolean("relock", true).apply() }

    fun relockIfNeeded(app: Context) {
        if (pkg.isBlank()) return
        val sp = app.getSharedPreferences(PREFS, 0)
        if (!sp.getBoolean("relock", false)) return
        Thread {
            try {
                runBlocking {
                    for (n in 1..6) {
                        val (c, _) = send(app, "MAJ_FERMER")
                        if (c == 75) { sp.edit().putBoolean("relock", false).apply(); break }
                        delay(2500)
                    }
                }
            } catch (e: Exception) { /* la fenetre se referme seule */ }
        }.start()
    }
}
