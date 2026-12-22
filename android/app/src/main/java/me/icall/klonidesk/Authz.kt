package me.icall.klonidesk

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import androidx.core.app.NotificationCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import org.json.JSONObject

/** Petite demande d'autorisation du serveur (03/12/2026) : « pi6 veut allumer le debogage » ou « nouvelle version : autoriser la mise a jour ? ». Notification + fenetre dans l'appli ; rien ne part sans un « Autoriser ». */
data class AuthzReq(val kind: String, val minutes: Int, val code: Int, val title: String, val text: String)

object Authz {
    private val _pending = MutableStateFlow<AuthzReq?>(null)
    val pending: StateFlow<AuthzReq?> = _pending
    private val queue = ArrayDeque<AuthzReq>() // 03/12 : les demandes se METTENT EN FILE (avant : la derniere ecrasait la precedente, la mise a jour disparaissait derriere une demande de debogage)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private const val PREFS = "kd_self"
    /** « Toujours autoriser » (mises a jour seulement, jamais le debogage) : l'appli se met a jour sans demander. Modifiable dans Parametres. */
    fun autoUpdate(c: Context): Boolean = c.applicationContext.getSharedPreferences(PREFS, 0).getBoolean("auto", false)
    fun setAutoUpdate(c: Context, on: Boolean) { c.applicationContext.getSharedPreferences(PREFS, 0).edit().putBoolean("auto", on).apply() }

    @Synchronized fun ask(c: Context, r: AuthzReq) {
        val app = c.applicationContext
        if (r.kind == "update" && r.code in 1..BuildConfig.VERSION_CODE) return // version deja posee : rien a demander (notification rejouee)
        if (r.kind == "update" && autoUpdate(app)) { execute(app, r); return }
        queue.removeAll { it.kind == r.kind } // meme sorte de demande : la plus recente remplace
        queue.addLast(r)
        _pending.value = queue.firstOrNull()
        notifyHead(app)
    }

    private fun notifyHead(app: Context) {
        val r = queue.firstOrNull() ?: return
        val open = PendingIntent.getActivity(app, 7001, Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        fun act(code: Int, what: String): PendingIntent = PendingIntent.getBroadcast(app, code, Intent(app, AuthzReceiver::class.java).putExtra("do", what), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val b = NotificationCompat.Builder(app, KloniApp.CH_ALERT)
            .setSmallIcon(R.drawable.ic_notif).setColor(0xFFC2603F.toInt()).setContentTitle(r.title).setContentText(r.text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(r.text))
            .setContentIntent(open).setAutoCancel(true).setPriority(NotificationCompat.PRIORITY_HIGH)
            .addAction(0, "Autoriser", act(7002, "yes")).addAction(0, "Refuser", act(7003, "no"))
        Sessions.logoIcon(app)?.let { b.setLargeIcon(it) }
        if (r.kind == "update") b.addAction(0, "Toujours", act(7004, "always"))
        try { app.getSystemService(NotificationManager::class.java).notify(7001, b.build()) } catch (e: SecurityException) { /* notifications refusees */ }
    }

    @Synchronized fun answer(c: Context, yes: Boolean) {
        val app = c.applicationContext
        val r = queue.removeFirstOrNull()
        _pending.value = queue.firstOrNull()
        try { app.getSystemService(NotificationManager::class.java).cancel(7001) } catch (e: Exception) { }
        if (queue.isNotEmpty()) notifyHead(app) // la demande suivante prend la place
        if (r == null || !yes) return
        execute(app, r)
    }

    private fun execute(app: Context, r: AuthzReq) {
        when (r.kind) {
            "debug" -> AdbBridge.debug(app, true, r.minutes)
            "remote" -> RemoteCtl.enable(if (r.minutes > 0) r.minutes else 30, app)
            "update" -> scope.launch {
                try {
                    val m = SelfUpdate.run(app, r.code)
                    Handler(Looper.getMainLooper()).post { Toast.makeText(app, m, Toast.LENGTH_LONG).show() }
                } catch (e: Exception) {
                    ErrLog.note("mise à jour demandée par le serveur", e)
                    // repli : le serveur le fait par adb si le canal existe
                    try { Net.post("/api/app/update", JSONObject().put("why", e.message ?: e.toString())) } catch (e2: Exception) { Handler(Looper.getMainLooper()).post { Toast.makeText(app, "Mise à jour impossible : " + (e.message ?: "?"), Toast.LENGTH_LONG).show() } }
                }
            }
        }
    }
}

class AuthzReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val w = i.getStringExtra("do")
        if (w == "always") Authz.setAutoUpdate(c, true)
        Authz.answer(c, w == "yes" || w == "always")
    }
}
