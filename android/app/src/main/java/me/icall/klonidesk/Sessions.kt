package me.icall.klonidesk

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

data class SessionInfo(
    val id: String, val title: String, val status: String, val cwd: String, val model: String,
    val unread: Boolean, val later: Boolean, val canClose: Boolean, val queue: List<String>, val cost: Double, val created: Long, val idleSince: Long,
    /** demande en cours (accord ou question a choix unique) : on y repond depuis la notification */
    val ask: JSONObject? = null,
    /** quota atteint : heure de la reprise automatique (ms), 0 sinon */
    val quotaAt: Long = 0,
    /** moteur : "claude" ou "codex" (textes d'etat : « Codex travaille… ») */
    val engine: String = "claude",
    /** « Attend ton GO » : libelle du bouton (vide = rien ne t'est demande) */
    val goLabel: String = "",
    /** agents / taches de fond qui travaillent apres la fin du tour (anneau bleu) */
    val bgN: Int = 0, val bgAgents: Int = 0, val bgDesc: String = "",
    /** contexte utilise / fenetre (jetons), RAM du processus de la session (Mo) */
    val ctxUsed: Long = 0, val ctxWin: Long = 0, val ramMB: Int = 0,
    /** session vide (rien echange) : on peut la fermer sans rien perdre */
    val empty: Boolean = false, val rc: Boolean = false,
    /** cle de l'ordre manuel et des epinglees (= pinKey de la page) */
    val claudeSession: String = "",
    /** mise au repos (pause auto apres 60 min de silence, ou « Mettre au repos ») : reprend au prochain message (23/11) */
    val napped: Boolean = false,
    /** compte Claude de la session (03/12) */
    val account: String = "",
    /** session Google (agy acp) ou OpenCode (opencode acp), mode de permission et niveau de reflexion (08/12 + 13/12) */
    val agy: Boolean = false,
    val opencode: Boolean = false,
    val mode: String = "",
    val effort: String = "",
    /** nombre de messages dans le Side Chat de cette session */
    val sideN: Int = 0,
) {
    val busy get() = status == "working" || status == "starting"
    val folder get() = cwd.trimEnd('/', '\\').substringAfterLast('/').substringAfterLast('\\')
    val aiName get() = if (opencode) "OpenCode" else if (agy) "Google" else if (engine == "codex") "Codex" else "Claude"
    companion object {
        fun of(o: JSONObject): SessionInfo {
            val q = o.optJSONArray("queue") ?: JSONArray()
            val bg = o.optJSONObject("bg"); val cx = o.optJSONObject("ctx")
            return SessionInfo(
                o.optString("id"), o.optString("title").ifBlank { "Nouvelle session" }, o.optString("status"), o.optString("cwd"),
                o.optString("model"), o.optBoolean("unread"), o.optBoolean("later"), o.optBoolean("canClose"),
                List(q.length()) { q.optString(it) }, o.optDouble("cost", 0.0), o.optLong("created"), o.optLong("idleSince"), o.optJSONObject("ask"), o.optLong("quotaAt"), o.optString("engine", "claude"),
                goLabel = if (o.optString("askGo").isBlank()) "" else (o.optJSONObject("fin")?.optJSONObject("go")?.optString("label").orEmpty().ifBlank { "GO" }),
                bgN = bg?.optInt("n") ?: 0, bgAgents = bg?.optInt("agents") ?: 0, bgDesc = bg?.optString("desc").orEmpty(),
                ctxUsed = cx?.optLong("used") ?: 0L, ctxWin = cx?.optLong("win") ?: 0L, ramMB = o.optInt("ramMB"),
                account = o.optString("account"), empty = o.optBoolean("empty"), rc = o.optJSONObject("rc") != null, claudeSession = if (o.isNull("claudeSession")) "" else o.optString("claudeSession") /* 26/11 : JSON null -> optString rendait "null" : 3 sessions avec la meme cle => crash a l appui long */, napped = o.optBoolean("napped"),
                agy = o.optBoolean("agy"), opencode = o.optBoolean("opencode"), mode = o.optString("mode"), effort = o.optString("effort"),
                sideN = o.optInt("sideN"),
            )
        }
    }
}

/**
 * Liste des sessions en direct (/api/list, flux SSE) partagee par l'ecran et la veille.
 * Un seul flux ouvert tant qu'au moins un « porteur » (ecran visible, veille) le demande.
 * C'est aussi ici que naissent les notifications : session qui passe en attente, ou qui finit un long tour.
 */
object Sessions {
    val list = MutableStateFlow<List<SessionInfo>>(emptyList())
    val accounts = MutableStateFlow<JSONObject?>(null)
    val serverMem = MutableStateFlow<JSONObject?>(null)
    /** Ordre exact des sessions actives affiche dans SessionsPane (pour navigation DPAD gauche/droite) */
    @Volatile var orderedActiveIds: List<String> = emptyList()
    @Volatile private var accountsAt = 0L
    private val _online = MutableStateFlow(false)
    val online: StateFlow<Boolean> = _online
    val relogin = MutableStateFlow(false)
    /** Session affichee a l'ecran en ce moment : pas de notification pour elle */
    @Volatile var shown: String? = null
    /** 05/12 : l'appli est visible (MainActivity onStart/onStop) : une discussion « ouverte » mais appli en arriere-plan doit quand meme notifier */
    @Volatile var fg = false
    private const val NOTIF_GROUP = "kloni_sessions"
    private const val NOTIF_SUMMARY_ID = 7099
    @Volatile private var cachedLogo: Bitmap? = null
    fun logoIcon(c: Context): Bitmap? {
        cachedLogo?.let { return it }
        return try {
            BitmapFactory.decodeResource(c.applicationContext.resources, R.drawable.logo)?.also { cachedLogo = it }
        } catch (e: Exception) { null }
    }
    /** 05/12 (« quand je rentre dans la discussion, la notification « fini » doit s'effacer ») + nettoyage du resume de groupe */
    fun clearNotif(id: String, c: Context? = null) {
        if (id.isEmpty()) return
        val ctx = c?.applicationContext ?: if (::app.isInitialized) app else return
        try {
            val nm = ctx.getSystemService(NotificationManager::class.java)
            nm.cancel(id.hashCode())
            val remaining = nm.activeNotifications.count { it.id != NOTIF_SUMMARY_ID && it.notification.group == NOTIF_GROUP }
            if (remaining <= 1) nm.cancel(NOTIF_SUMMARY_ID)
        } catch (e: Exception) { }
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var job: Job? = null
    private var holders = 0
    private lateinit var app: Context
    private val workSince = HashMap<String, Long>()
    /** Debut du travail en cours de cette session (ms), 0 si inconnu : chrono « travaille depuis… » de l'ecran de conversation (03/12) */
    fun workStart(id: String): Long = workSince[id] ?: 0L
    private var first = true

    @Synchronized fun hold(c: Context) {
        app = c.applicationContext; holders++
        if (job?.isActive != true) job = scope.launch { loop() }
    }
    /** Changement de serveur : on oublie la liste de l'ancien et on rouvre le flux sur le nouveau */
    @Synchronized fun reset() {
        job?.cancel(); job = null; quotaJob?.cancel(); quotaJob = null
        list.value = emptyList(); _online.value = false; first = true; workSince.clear()
        if (holders > 0) job = scope.launch { loop() }
    }
    @Synchronized fun release() { holders = maxOf(0, holders - 1); if (holders == 0) { job?.cancel(); job = null; quotaJob?.cancel(); quotaJob = null; _online.value = false } }

    // quota pour le widget et l'en-tete des discussions : toutes les 5 min tant que le flux est ouvert, + rafraichissement a la demande
    private var quotaJob: Job? = null
    fun refreshAccounts(force: Boolean = false) {
        val now = System.currentTimeMillis()
        if (!force && accounts.value != null && now - accountsAt < 30_000L) return
        accountsAt = now
        scope.launch {
            try { accounts.value = Net.getJson("/api/accounts") } catch (e: Exception) { }
        }
    }
    private fun quotaLoop() {
        if (quotaJob?.isActive == true) return
        quotaJob = scope.launch {
            while (true) {
                try {
                    val a = Net.getJson("/api/accounts")
                    accounts.value = a; accountsAt = System.currentTimeMillis()
                    fun line(o: org.json.JSONObject?, name: String): String {
                        val l = o?.optJSONArray("list") ?: return ""
                        val act = (0 until l.length()).map { l.getJSONObject(it) }.firstOrNull { it.optString("alias") == o.optString("active") } ?: return ""
                        val h5 = act.optJSONObject("h5"); val d7 = act.optJSONObject("d7")
                        return name + (if (h5 != null && name != "Claude") " 5 h " + h5.optInt("pct") + " %" else "") + (if (d7 != null) " sem. " + d7.optInt("pct") + " %" else "")
                    }
                    KloniWidget.render(app, list.value, listOf(line(a, "Claude"), line(a.optJSONObject("codex"), "Codex")).filter { it.isNotBlank() }.joinToString("   |   "))
                } catch (e: Exception) { }
                delay(300_000)
            }
        }
    }

    private suspend fun loop() {
        quotaLoop()
        var wait = 1000L
        while (true) {
            if (Store.token == null) { delay(2000); continue }
            try {
                Net.sse("/api/list") { d ->
                    _online.value = true; wait = 1000L
                    val a = JSONArray(d)
                    val next = List(a.length()) { SessionInfo.of(a.getJSONObject(it)) }
                    notifyChanges(list.value, next)
                    list.value = next
                    try { KloniWidget.render(app, next) } catch (e: Exception) { /* pas de widget pose */ }
                }
            } catch (e: ReloginException) { relogin.value = true; Store.logout() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { /* coupure reseau */ }
            _online.value = false
            delay(wait); wait = minOf(wait * 2, 30000L)
        }
    }

    private fun notifyChanges(prev: List<SessionInfo>, next: List<SessionInfo>) {
        val now = System.currentTimeMillis()
        val old = prev.associateBy { it.id }
        for (s in next) {
            val o = old[s.id]
            if (s.busy && (o == null || !o.busy)) workSince[s.id] = now
            // notifications par Firebase (serveur) des qu'il a fait ses preuves : pas de doublon depuis le flux
            if (first || o == null || (s.id == shown && fg) || Store.fcmLive) continue
            if (s.status == "waiting" && (o.status != "waiting" || s.ask?.optString("reqId") != o.ask?.optString("reqId"))) notify(s, s.ask?.optString("text")?.ifBlank { null } ?: "${s.aiName} attend ton accord", s.ask)
            else if (o.busy && s.status == "idle") {
                val long = now - (workSince[s.id] ?: now) > 120_000
                if (s.canClose) notify(s, "Fini : tu peux fermer", done = true) else if (long) notify(s, s.aiName + " a fini", done = true)
            }
        }
        first = false
    }

    private fun notify(s: SessionInfo, body: String, ask: JSONObject? = null, done: Boolean = false) {
        val i = Intent(app, MainActivity::class.java).putExtra("open", s.id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val pi = PendingIntent.getActivity(app, s.id.hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val reqId = ask?.optString("reqId").orEmpty()
        val opts = ask?.optJSONArray("options")
        val isPerm = reqId.isNotEmpty()
        val isQuestion = isPerm && (opts != null && opts.length() > 0 || ask?.optString("tool") == "AskUserQuestion")
        val isCloseReady = s.canClose || body.contains("tu peux fermer", ignoreCase = true)
        val isGoReady = s.goLabel.isNotEmpty() || body.contains("attend ton GO", ignoreCase = true)
        val accent = when {
            isPerm -> 0xFFB23B3B.toInt()       // rouge : accord / question
            isCloseReady || isGoReady || done -> 0xFF3F8F5A.toInt() // vert : fini / GO
            else -> 0xFFC2603F.toInt()         // terre cuite KloniDesk
        }
        val sub = when {
            isQuestion -> "Question"
            isPerm -> "Accord demandé"
            isCloseReady -> "Fini · Tu peux fermer"
            isGoReady -> "Attend ton GO"
            done -> "${s.aiName} a terminé"
            else -> s.aiName
        }
        val b = NotificationCompat.Builder(app, KloniApp.CH_ALERT)
            .setSmallIcon(R.drawable.ic_notif)
            .setColor(accent)
            .setSubText(sub)
            .setContentTitle(s.title.take(64))
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body).setSummaryText(sub))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .setShowWhen(true)
            .setWhen(System.currentTimeMillis())
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setGroup(NOTIF_GROUP)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
        logoIcon(app)?.let { b.setLargeIcon(it) }
        // Repondre sans ouvrir l'appli : Oui / Non / Toujours, choix d'une question, reponse rapide directe (RemoteInput), Fermer ou Continue
        var k = 0
        fun act(label: String, extras: android.os.Bundle) {
            val it = Intent(app, ActionReceiver::class.java).putExtras(extras).putExtra("id", s.id)
            b.addAction(0, label, PendingIntent.getBroadcast(app, s.id.hashCode() * 8 + (k++), it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
        }
        if (isPerm && opts != null && opts.length() > 0) {
            for (j in 0 until minOf(3, opts.length())) act(opts.getString(j), android.os.Bundle().apply { putString("kind", "answer"); putString("reqId", reqId); putString("question", ask?.optString("question")); putString("label", opts.getString(j)) })
        } else if (isPerm && !isQuestion) {
            act("Autoriser", android.os.Bundle().apply { putString("kind", "allow"); putString("reqId", reqId) })
            act("Refuser", android.os.Bundle().apply { putString("kind", "deny"); putString("reqId", reqId) })
        } else if (done) {
            // Reponse rapide directe depuis la notification (taper ou dicter sans ouvrir l'appli)
            val replyInput = RemoteInput.Builder(ActionReceiver.KEY_REPLY).setLabel("Répondre à ${s.aiName}…").build()
            val replyIntent = Intent(app, ActionReceiver::class.java).putExtra("kind", "reply").putExtra("id", s.id)
            val replyFlags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            val replyPi = PendingIntent.getBroadcast(app, s.id.hashCode() * 8 + (k++), replyIntent, replyFlags)
            b.addAction(NotificationCompat.Action.Builder(0, "Répondre", replyPi).addRemoteInput(replyInput).setAllowGeneratedReplies(true).build())
            if (isCloseReady) {
                act("Fermer", android.os.Bundle().apply { putString("kind", "close") })
            } else if (isGoReady) {
                act(s.goLabel.ifBlank { "GO" }, android.os.Bundle().apply { putString("kind", "send"); putString("text", "go") })
            } else {
                act("Continue", android.os.Bundle().apply { putString("kind", "send"); putString("text", "continue") })
            }
        }
        try {
            val nm = app.getSystemService(NotificationManager::class.java)
            nm.notify(s.id.hashCode(), b.build())
            // Si >= 2 notifications actives, regrouper proprement sous un resume KloniDesk
            val activeCount = nm.activeNotifications.count { it.id != NOTIF_SUMMARY_ID && it.notification.group == NOTIF_GROUP }
            if (activeCount >= 2) {
                val sumOpen = PendingIntent.getActivity(app, NOTIF_SUMMARY_ID, Intent(app, MainActivity::class.java).putExtra("sessions", true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                val sum = NotificationCompat.Builder(app, KloniApp.CH_ALERT)
                    .setSmallIcon(R.drawable.ic_notif)
                    .setColor(0xFFC2603F.toInt())
                    .setContentTitle("KloniDesk")
                    .setContentText("$activeCount sessions demandent ton attention")
                    .setContentIntent(sumOpen)
                    .setGroup(NOTIF_GROUP)
                    .setGroupSummary(true)
                    .setAutoCancel(true)
                    .build()
                nm.notify(NOTIF_SUMMARY_ID, sum)
            }
        } catch (e: SecurityException) { /* notifications refusees */ }
    }

    /** Message Firebase (serveur) : meme notification et memes boutons que la veille (+ alertes AMP CLOK 21/12) */
    fun pushed(c: Context, d: Map<String, String>) {
        app = c.applicationContext
        val id = d["id"].orEmpty()
        if (id.startsWith("amp:")) {
            val tok = id.removePrefix("amp:")
            val title = d["title"].orEmpty().ifBlank { "❓ Décision CLOK" }
            val body = d["body"].orEmpty().ifBlank { "CLOK attend ta décision" }
            val i = Intent(app, MainActivity::class.java).putExtra("openAmp", tok).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            val pi = PendingIntent.getActivity(app, id.hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val b = NotificationCompat.Builder(app, KloniApp.CH_ALERT)
                .setSmallIcon(R.drawable.ic_notif)
                .setColor(0xFF7C5CBF.toInt())
                .setSubText("Décision CLOK")
                .setContentTitle(title.take(64))
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body).setSummaryText("Décision CLOK · 1 appui pour en parler"))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setShowWhen(true)
                .setWhen(System.currentTimeMillis())
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setGroup(NOTIF_GROUP)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
            logoIcon(app)?.let { b.setLargeIcon(it) }
            // Action directe depuis la notification : fermer l'AMP silencieusement sans ouvrir l'appli
            val closeIntent = Intent(app, ActionReceiver::class.java)
                .putExtra("kind", "amp_close")
                .putExtra("id", id)
                .putExtra("token", tok)
            val closePi = PendingIntent.getBroadcast(app, id.hashCode() * 8 + 1, closeIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            b.addAction(0, "Fermer l'AMP", closePi)
            try {
                val nm = app.getSystemService(NotificationManager::class.java)
                nm.notify(id.hashCode(), b.build())
                val activeCount = nm.activeNotifications.count { it.id != NOTIF_SUMMARY_ID && it.notification.group == NOTIF_GROUP }
                if (activeCount >= 2) {
                    val sumOpen = PendingIntent.getActivity(app, NOTIF_SUMMARY_ID, Intent(app, MainActivity::class.java).putExtra("sessions", true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                    val sum = NotificationCompat.Builder(app, KloniApp.CH_ALERT)
                        .setSmallIcon(R.drawable.ic_notif)
                        .setColor(0xFFC2603F.toInt())
                        .setContentTitle("KloniDesk")
                        .setContentText("$activeCount éléments demandent ton attention")
                        .setContentIntent(sumOpen)
                        .setGroup(NOTIF_GROUP)
                        .setGroupSummary(true)
                        .setAutoCancel(true)
                        .build()
                    nm.notify(NOTIF_SUMMARY_ID, sum)
                }
            } catch (_: SecurityException) { }
            return
        }
        if (id.isNotEmpty() && id == shown && fg) return
        val existing = list.value.firstOrNull { it.id == id }
        val s = existing ?: SessionInfo.of(JSONObject().put("id", id).put("title", d["title"].orEmpty()))
        val ask = d["ask"]?.let { try { JSONObject(it) } catch (e: Exception) { null } }
        notify(s, d["body"].orEmpty().ifBlank { "${s.aiName} attend ton accord" }, ask, done = d["kind"] == "done")
    }

    // ---- gestes sur une session (meme API que la page) ----
    /** Nouvelle session Codex (OpenAI) : compte Codex actif, tout autorise */
    suspend fun createCodex(): String = Net.post("/api/new", JSONObject().put("engine", "codex")).optString("id")
    suspend fun create(preset: String?, model: String?): String {
        val b = JSONObject(); if (preset != null) b.put("preset", preset); if (model != null) b.put("model", model)
        if (Store.newCwd.isNotBlank()) b.put("cwd", Store.newCwd) // 12/12 : dossier de depart choisi dans l'appli
        return Net.post("/api/new", b).optString("id")
    }
    suspend fun op(path: String, id: String, extra: JSONObject = JSONObject()) = Net.post(path, extra.put("id", id))

    // ---- Actions par lot avec annulation 5 s dans le singleton (survit aux rotations / navigation) ----
    val pendingCloseIds = MutableStateFlow<Set<String>>(emptySet())
    val undoLabel = MutableStateFlow("")
    private var undoJob: Job? = null
    private var undoCb: (() -> Unit)? = null

    fun scheduleBatchClose(ids: List<String>) {
        val todo = ids.distinct().filter { it !in pendingCloseIds.value }
        if (todo.isEmpty()) return
        undoJob?.cancel()
        pendingCloseIds.value = pendingCloseIds.value + todo
        undoLabel.value = if (todo.size > 1) "${todo.size} sessions fermées" else "Session fermée"
        undoCb = {
            pendingCloseIds.value = pendingCloseIds.value - todo.toSet()
        }
        undoJob = scope.launch {
            delay(5000L)
            undoLabel.value = ""; undoCb = null; undoJob = null
            for (sid in todo) { try { op("/api/close", sid, JSONObject().put("force", true)) } catch (_: Exception) { } }
            pendingCloseIds.value = pendingCloseIds.value - todo.toSet()
        }
    }

    fun scheduleBatchLater(ids: List<String>) {
        val todo = ids.distinct()
        if (todo.isEmpty()) return
        scope.launch {
            val ok = ArrayList<String>()
            for (sid in todo) { try { op("/api/later", sid, JSONObject().put("on", true)); ok.add(sid) } catch (_: Exception) { } }
            if (ok.isNotEmpty()) {
                undoJob?.cancel()
                undoLabel.value = if (ok.size > 1) "${ok.size} sessions mises en Plus tard" else "Mise en Plus tard"
                undoCb = {
                    scope.launch {
                        for (sid in ok) { try { op("/api/later", sid, JSONObject().put("on", false)) } catch (_: Exception) { } }
                    }
                }
                undoJob = scope.launch {
                    delay(5000L)
                    undoLabel.value = ""; undoCb = null; undoJob = null
                }
            }
        }
    }

    fun undoPending(): Boolean {
        val cb = undoCb ?: return false
        undoJob?.cancel(); undoJob = null
        undoLabel.value = ""; undoCb = null
        cb()
        return true
    }
}
