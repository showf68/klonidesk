package me.icall.klonidesk

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/** Dictee enregistree : l'audio brut reste sur le telephone jusqu'a ce que son TEXTE soit revenu. */
class Clip(val file: String, val ms: Long, val preview: String = "", @Volatile var text: String? = null, val quiet: Boolean = false) {
    fun json(): JSONObject = JSONObject().put("file", file).put("ms", ms).put("preview", preview).put("quiet", quiet).apply { text?.let { put("text", it) } }
    val label: String get() { val s = ms / 1000; return "${s / 60}:" + (s % 60).toString().padStart(2, '0') }
    companion object { fun of(o: JSONObject) = Clip(o.optString("file"), o.optLong("ms"), o.optString("preview"), if (o.has("text")) o.optString("text") else null, o.optBoolean("quiet")) }
}

/** Un geste en attente. `body` est exactement ce que le serveur recevra ; `clips` = dictees a transcrire avant, dans le champ `field`. */
class Op(
    val id: String, val seq: Long, val at: Long, val server: String, val machine: String, val email: String,
    val path: String, val direct: Boolean, @Volatile var body: JSONObject, val lane: String, val label: String,
    @Volatile var clips: List<Clip> = emptyList(), val field: String = "text",
) {
    @Volatile var failed = false
    @Volatile var err = ""
    @Volatile var unsure = false
    @Volatile var confirm = false
    @Volatile var tries = 0
    @Volatile var next = 0L
    /** quelqu'un attend la reponse a l'ecran : pas encore « en attente » aux yeux de l'utilisateur */
    @Volatile var awaited = false
    @Volatile var running = false
    /** parti, reponse recue : garde un instant pour l'affichage */
    @Volatile var sentAt = 0L
    /** marques « lu » : gardees et envoyees comme le reste, mais jamais comptees ni montrees (personne ne les a « ecrites ») */
    val silent get() = path == "/api/read" || path == "/api/mail/read"
    fun json(): JSONObject = JSONObject().put("id", id).put("seq", seq).put("at", at).put("server", server).put("machine", machine).put("email", email).put("path", path)
        .put("direct", direct).put("body", body).put("lane", lane).put("label", label).put("clips", JSONArray(clips.map { it.json() })).put("field", field)
        .put("failed", failed).put("err", err).put("unsure", unsure).put("tries", tries).put("next", next)
    val sid: String get() = if (lane.startsWith("s:")) lane.substring(2) else ""
    /** a passer aux composants qui dessinent un envoi : l'objet est le meme quand son etat change, ils ne se redessineraient pas */
    val look: String get() = "$failed|$running|$sentAt|$unsure|$err|" + clips.joinToString { it.text.orEmpty() }
    companion object {
        fun of(o: JSONObject): Op {
            val c = o.optJSONArray("clips") ?: JSONArray()
            return Op(o.getString("id"), o.optLong("seq"), o.optLong("at"), o.optString("server"), o.optString("machine"), o.optString("email"), o.getString("path"), o.optBoolean("direct"),
                o.optJSONObject("body") ?: JSONObject(), o.optString("lane"), o.optString("label"), List(c.length()) { Clip.of(c.getJSONObject(it)) }, o.optString("field", "text")).apply {
                failed = o.optBoolean("failed"); err = o.optString("err"); unsure = o.optBoolean("unsure"); tries = o.optInt("tries"); next = minOf(o.optLong("next"), System.currentTimeMillis() + 60_000)
            }
        }
    }
}

/**
 * BOITE D'ENVOI (22/12, « tout faire hors ligne, et que ca se synchronise sans que rien ne se perde »).
 *  1. Chaque geste est ecrit sur le telephone AVANT la premiere tentative : appli tuee, batterie vide, avion = il est toujours la.
 *  2. Il porte un numero (`_idem`) que le serveur retient (src/61-hors-ligne.js) : renvoye dix fois, il s'execute une fois.
 *  3. Ordre garde a l'interieur d'une session ou d'un mail ; les autres n'attendent pas derriere une longue dictee.
 *  4. Un refus definitif n'efface rien : le geste reste, avec Reessayer / Copier / Supprimer.
 */
object Outbox {
    const val DRAFT = "draft" // transcription a deposer dans un champ, rien a envoyer
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    internal lateinit var app: Context
        private set
    private lateinit var dir: File
    lateinit var audioDir: File
        private set
    private lateinit var filesDir: File
    private val lock = Any()
    private val list = ArrayList<Op>()
    private val jobs = HashMap<String, Job>()
    private val waiters = HashMap<String, CompletableDeferred<JSONObject>>()
    private var seq = 0L
    private var timer: Job? = null
    private var ready = false
    private val _ops = MutableStateFlow<List<Op>>(emptyList())
    /** tout ce qui n'est pas encore confirme par le serveur (nouvelle liste a chaque changement) */
    val ops: StateFlow<List<Op>> = _ops
    /** identifiant provisoire d'une session creee hors ligne -> le vrai */
    val remap = MutableStateFlow<Map<String, String>>(emptyMap())
    /** mails traites / deplaces a l'instant : le serveur peut encore les rendre pendant quelques secondes */
    private val recentMail = HashMap<String, Long>()

    private val PATHS = setOf("/api/send", "/api/mail/label", "/api/mail/read", "/api/mail/move", "/api/mail/reply", "/api/mail/ai", "/api/later", "/api/close", "/api/read",
        "/api/rename", "/api/perm", "/api/order", "/api/new", "/api/clok/amp/decide", "/api/taches", "/api/queue", "/api/side/ask")
    fun takes(path: String, b: JSONObject): Boolean = ready && path in PATHS && when (path) {
        "/api/queue" -> b.optString("op") == "now"
        "/api/taches" -> b.optString("op") != "run" // « lancer maintenant » n'a de sens que maintenant
        "/api/new" -> !b.has("resume") || b.isNull("resume")
        else -> true
    }

    fun init(c: Context) {
        if (ready) return
        app = c.applicationContext
        dir = File(app.filesDir, "outbox").apply { mkdirs() }
        audioDir = File(app.filesDir, "dictees").apply { mkdirs() }
        filesDir = File(app.filesDir, "a-envoyer").apply { mkdirs() }
        remap.value = try { val o = JSONObject(File(app.filesDir, "remap.json").readText()); o.keys().asSequence().associateWith { o.getString(it) } } catch (e: Exception) { emptyMap() }
        for (f in dir.listFiles().orEmpty().sortedBy { it.name }) {
            if (!f.name.endsWith(".json")) { f.delete(); continue }
            // fichier illisible (coupure pendant l'ecriture) : mis de cote, jamais efface
            try { list.add(Op.of(JSONObject(f.readText()))) } catch (e: Exception) { f.renameTo(File(dir, f.name + ".illisible")) }
        }
        list.sortBy { it.seq }; seq = (list.maxOfOrNull { it.seq } ?: 0L)
        ready = true
        publish()
        VoiceHub.recoverOrphans()
        if (list.isNotEmpty()) { schedule(); kick() }
    }

    // ---- disque ----
    private fun fileOf(op: Op) = File(dir, op.seq.toString().padStart(12, '0') + "-" + op.id + ".json")
    private fun save(op: Op) {
        val f = fileOf(op); val tmp = File(dir, f.name + ".tmp")
        FileOutputStream(tmp).use { it.write(op.json().toString().toByteArray()); it.fd.sync() } // vraiment sur le disque avant de dire « garde »
        if (!tmp.renameTo(f)) throw java.io.IOException("écriture impossible sur le téléphone")
    }
    /**
     * ⛔ 24/12 : une liste ordinaire des MEMES envois est « egale » a la precedente, et un StateFlow ne previent personne quand la valeur est egale :
     * « en attente », « pas parti », « envoye » n'arrivaient jamais a l'ecran (reseau faible : le message disparaissait 40 s). Ici, egal = le meme objet.
     */
    private class Snap(l: List<Op>) : List<Op> by l
    private fun publish() { _ops.value = Snap(synchronized(lock) { list.toList() }); Sessions.overlayChanged() }

    // ---- identifiants ----
    fun isLocal(id: String?) = id != null && id.startsWith("off-")
    fun real(id: String): String = remap.value[id] ?: id
    private fun newId() = java.util.UUID.randomUUID().toString().replace("-", "").take(24)
    private fun laneOf(path: String, b: JSONObject): String = when {
        path.startsWith("/api/mail/") -> "m:" + b.optString("id")
        path == "/api/new" -> "s:" + b.optString("_off")
        path == "/api/order" -> "order"
        path == "/api/clok/amp/decide" -> "amp:" + b.optString("token")
        path == "/api/taches" -> "tasks"
        path == "/api/side/ask" -> "side:" + b.optString("id") // sa reponse peut durer : ne retient pas les messages de la session
        else -> "s:" + b.optString("id")
    }
    private fun canon(lane: String) = if (lane.startsWith("s:")) "s:" + real(lane.substring(2)) else lane
    private fun labelOf(path: String, b: JSONObject): String = when (path) {
        "/api/send" -> b.optString("text").replace(Regex("\\s+"), " ").take(90).ifBlank { "Image" }
        "/api/mail/label" -> if (b.optBoolean("done")) "Mail traité" else "Mail remis dans la liste"
        "/api/mail/read" -> "Mail lu"; "/api/mail/move" -> "Mail déplacé"
        "/api/mail/reply" -> (if (b.optBoolean("draft")) "Brouillon : " else "Réponse à ") + b.optString("to")
        "/api/mail/ai" -> "Mail confié à l'IA"; "/api/later" -> if (b.optBoolean("on")) "Mise en « Plus tard »" else "Session réactivée"
        "/api/close" -> "Fermeture de session"; "/api/read" -> "Session lue"; "/api/rename" -> "Renommée : " + b.optString("title"); "/api/perm" -> "Réponse à une demande"
        "/api/order" -> "Favoris et ordre"; "/api/new" -> "Nouvelle session"; "/api/clok/amp/decide" -> "Décision CLOK"; "/api/queue" -> "Envoyer maintenant"
        "/api/side/ask" -> "Side Chat : " + b.optString("text").replace(Regex("\\s+"), " ").take(80)
        DRAFT -> "Dictée à transcrire"; else -> "Tâche"
    }

    // ---- depot ----
    /** libelle retirable automatiquement apres envoi a l'IA : libelle perso (ex. traiting) ou INBOX (archiver) */
    fun isAutoCleanLabel(label: String): Boolean = label.isNotBlank() && (label == "INBOX" || label !in setOf("STARRED", "UNREAD", "IMPORTANT"))

    /**
     * Verifie qu'un fil IA a VRAIMENT demarre sur le serveur apres /api/mail/ai :
     * 1) existence reelle de la session `sid` (pas le faux positif de /api/status qui rend un modele par defaut),
     * 2) message du mail bien pris en compte (`user` dans le fil, ou session non vide / en file d'attente RAM),
     * 3) aucun echec immediat au lancement (erreur + session arretee sans reponse).
     */
    suspend fun verifyMailThreadStarted(sid: String, machine: String = Store.machineId): Boolean {
        if (sid.isBlank()) return false
        val sameMachine = machine == Store.machineId

        suspend fun peekServer(): Boolean? {
            val path = (if (machine.isNotBlank()) "/api/m/$machine" else "") +
                "/api/app/events?peek=1&id=" + java.net.URLEncoder.encode(sid, "UTF-8") +
                if (machine.isBlank()) "&gz=2" else ""
            var hasReset = false
            var notEmpty = false
            var hasQueued = false
            var hasUser = false
            var hasAiOrTool = false
            var hasErr = false
            var status = ""
            return try {
                withTimeoutOrNull(12_000L) {
                    Net.sse(path, direct = machine.isBlank()) { d ->
                        val o = try { JSONObject(d) } catch (_: Exception) { return@sse }
                        when (o.optString("k")) {
                            "reset" -> {
                                val info = o.optJSONObject("info")
                                if (info != null && info.optString("id") == sid) {
                                    hasReset = true
                                    notEmpty = !info.optBoolean("empty", true)
                                    hasQueued = (info.optJSONArray("queue")?.length() ?: 0) > 0
                                    status = info.optString("status")
                                }
                            }
                            "user" -> if (o.optString("text").isNotBlank()) hasUser = true
                            "ai", "tool", "think" -> hasAiOrTool = true
                            "note" -> if (o.optString("lvl") == "err") hasErr = true
                            "replay_end" -> {
                                val st = o.optString("status")
                                if (st.isNotBlank()) status = st
                            }
                        }
                    }
                } ?: return null
                val launchCrash = hasErr && !hasAiOrTool && status == "stopped"
                hasReset && (hasUser || hasQueued || notEmpty) && !launchCrash
            } catch (e: HttpException) {
                if (e.code == 404) false else null
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (_: Exception) {
                null
            }
        }

        // 1. Attendre que le fil apparaisse dans la liste en direct (ou rafraichir une photo si le flux retarde)
        var seenInList = false
        if (sameMachine) {
            for (i in 0 until 12) {
                val s = Sessions.list.value.firstOrNull { it.id == sid }
                if (s != null && (!s.empty || s.queue.isNotEmpty())) { seenInList = true; break }
                if (i == 4) Sessions.snapshot()
                delay(350)
            }
        }

        // 2. Sonde directe du fil sur le serveur : preuve reelle (session existante + message present + pas de crash)
        for (attempt in 0 until 3) {
            when (peekServer()) {
                true -> return true
                false -> return false
                null -> delay(600)
            }
        }

        // 3. Repli si la sonde a expire mais que le flux SSE en direct a deja confirme la session vivante et non vide
        if (seenInList) {
            val s = Sessions.list.value.firstOrNull { it.id == sid }
            if (s != null && (!s.empty || s.queue.isNotEmpty()) && s.status != "stopped") return true
        }
        return false
    }

    /** combien de temps l'ecran attend la vraie reponse avant de se contenter de « garde, partira tout seul » */
    private fun patience(path: String) = when (path) { "/api/mail/ai" -> 15_000L; "/api/new", "/api/mail/reply" -> 9_000L; "/api/clok/amp/decide" -> 8_000L; else -> 4_500L }

    suspend fun submit(path: String, body0: JSONObject, direct: Boolean = false, clips: List<Clip> = emptyList(), field: String = "text", waitMs: Long = -1, delayMs: Long = 0, machine: String? = null): JSONObject {
        val b = JSONObject(body0.toString())
        if (path == "/api/new" && !b.has("_off")) b.put("_off", "off-" + newId().take(12))
        val lane = laneOf(path, b)
        // session creee hors ligne et pas encore partie : la fermer = oublier le tout, rien n'a jamais existe sur le serveur
        if (path == "/api/close" && isLocal(b.optString("id")) && !remap.value.containsKey(b.optString("id")) && synchronized(lock) { list.none { it.lane == lane && it.running } }) { dropWhere { it.lane == lane }; return JSONObject().put("ok", true) }
        if (path == "/api/mail/label" && !b.optBoolean("done") && dropWhere { it.path == path && it.body.optBoolean("done") && it.lane == lane && !it.running && it.tries == 0 }) return JSONObject().put("ok", true)
        // le dernier etat seul compte : une seule ligne en attente
        if (path == "/api/order" || path == "/api/read" || path == "/api/mail/read" || path == "/api/rename" || path == "/api/later") dropWhere { it.path == path && it.lane == lane && !it.running }
        val op: Op; val def = CompletableDeferred<JSONObject>()
        synchronized(lock) {
            val targetMachine = machine ?: if (direct) "" else Store.machineId
            op = Op(newId(), ++seq, System.currentTimeMillis(), Store.server, targetMachine, Store.email, path, direct, b, lane, labelOf(path, b), clips, field)
            op.next = if (delayMs > 0) op.at + delayMs else 0L
            save(op)
            op.awaited = delayMs == 0L && clips.isEmpty() && NetState.hasNet; if (op.awaited) waiters[op.id] = def
            list.add(op)
        }
        if (path == "/api/mail/label" || path == "/api/mail/move") noteMail(op)
        publish(); schedule(); pump()
        if (op.awaited) {
            val r = try { withTimeoutOrNull(if (waitMs >= 0) waitMs else patience(path)) { def.await() } } finally { synchronized(lock) { op.awaited = false; waiters.remove(op.id) } }
            // la reponse a pu tomber juste a l'instant ou l'on renoncait
            val late = if (r == null && def.isCompleted) def.await() else r
            if (late != null) return late
            publish()
        }
        return JSONObject().put("ok", true).put("offline", true).put("op", op.id).apply { if (path == "/api/new") put("id", b.optString("_off")) }
    }

    /** dictee finie sans texte : elle attend ici, puis sera envoyee (`sid`) ou deposee dans le champ `key` */
    fun addDraftClip(key: String, clip: Clip, title: String) {
        val b = JSONObject().put("key", key)
        synchronized(lock) {
            val op = Op(newId(), ++seq, System.currentTimeMillis(), Store.server, Store.machineId, Store.email, DRAFT, false, b, "d:$key", if (title.isBlank()) "Dictée à transcrire" else "Dictée · $title", listOf(clip))
            save(op); list.add(op)
        }
        publish(); schedule(); pump()
    }
    /** les dictees encore en attente pour ce champ partent AVEC le message qu'on envoie maintenant */
    fun takeClips(key: String): List<Clip> {
        val mine = synchronized(lock) { list.filter { it.path == DRAFT && it.body.optString("key") == key } }
        for (o in mine) drop(o, keepAudio = true)
        return mine.flatMap { it.clips }
    }
    fun draftClips(ops: List<Op>, key: String) = ops.filter { it.path == DRAFT && it.body.optString("key") == key }

    private fun dropWhere(f: (Op) -> Boolean): Boolean { val l = synchronized(lock) { list.filter(f) }; for (o in l) drop(o); return l.isNotEmpty() }
    fun drop(op: Op, keepAudio: Boolean = false) {
        synchronized(lock) { list.remove(op); jobs.remove(op.id)?.cancel(); fileOf(op).delete(); waiters.remove(op.id)?.complete(JSONObject().put("ok", true)) }
        if (!keepAudio) for (c in op.clips) wipe(c)
        if (op.path == "/api/mail/label" || op.path == "/api/mail/move") synchronized(recentMail) { recentMail.remove(mailKey(op)) }
        publish(); pump()
    }
    fun dropIds(ids: Collection<String>) = dropWhere { it.id in ids && !it.running }
    private fun wipe(c: Clip) { File(c.file).delete(); File(c.file.removeSuffix(".pcm") + ".aac").delete(); File(c.file.removeSuffix(".pcm") + ".json").delete() }

    fun retry(op: Op) { op.confirm = op.unsure; op.failed = false; op.err = ""; op.unsure = false; op.tries = 0; op.next = 0; persist(op); publish(); pump() }
    /** la session de ce message n'existe plus : il part dans une nouvelle, avec les suivants de la meme session */
    suspend fun toNewSession(op: Op): String {
        val old = canon(op.lane)
        val r = submit("/api/new", JSONObject().apply { if (Store.newCwd.isNotBlank()) put("cwd", Store.newCwd) }, waitMs = 0)
        val nid = r.optString("id")
        val move = synchronized(lock) { list.filter { it.path == "/api/send" && it.failed && canon(it.lane) == old } }
        for (m in move) { drop(m, keepAudio = true); submit(m.path, JSONObject(m.body.toString()).put("id", nid).put("queue", false), clips = m.clips, waitMs = 0) }
        return nid
    }
    private fun persist(op: Op) { try { synchronized(lock) { if (op in list) save(op) } } catch (e: Exception) { /* la version d'avant reste sur le disque */ } }

    // ---- mails caches de la liste ----
    private fun mailKey(op: Op) = op.machine + "|" + op.body.optString("account").lowercase() + "|" + op.body.optString(if (op.path == "/api/mail/move") "from" else "label") + "|" + op.body.optString("id")
    private fun noteMail(op: Op) = synchronized(recentMail) {
        if (op.path == "/api/mail/label" && !op.body.optBoolean("done")) recentMail.remove(mailKey(op)) else recentMail[mailKey(op)] = System.currentTimeMillis()
        recentMail.values.removeAll { it < System.currentTimeMillis() - 600_000 }
    }
    fun mailHidden(account: String, label: String, id: String): Boolean {
        val k = Store.machineId + "|" + account.lowercase() + "|" + label + "|" + id
        val last = synchronized(lock) { list.lastOrNull { !it.failed && it.sentAt == 0L && (it.path == "/api/mail/move" || it.path == "/api/mail/label") && mailKey(it) == k } }
        if (last != null) return last.path == "/api/mail/move" || last.body.optBoolean("done")
        return (synchronized(recentMail) { recentMail[k] } ?: 0L) > System.currentTimeMillis() - 60_000
    }
    /** le geste est fait : la liste gardee sur le telephone ne doit plus montrer ce mail, meme si le reseau repart avant sa relecture */
    private fun forgetMail(op: Op) {
        if (op.machine != Store.machineId || op.path == "/api/mail/label" && !op.body.optBoolean("done")) return
        val p = BgSync.listPath(op.body.optString(if (op.path == "/api/mail/move") "from" else "label"), op.body.optString("account")); val id = op.body.optString("id")
        try {
            val o = JSONObject(NetCache.get(p) ?: return); val a = o.optJSONArray("mails") ?: return
            val left = (0 until a.length()).map { a.getJSONObject(it) }.filter { it.optString("id") != id }
            if (left.size < a.length()) NetCache.put(p, o.put("mails", JSONArray(left)).toString())
        } catch (e: Exception) { /* la prochaine relecture s'en charge */ }
    }
    fun mailRead(id: String) = synchronized(lock) { list.any { it.path == "/api/mail/read" && it.body.optString("id") == id } }

    // ---- envoi ----
    fun kick() { if (!ready) return; synchronized(lock) { for (o in list) if (!o.failed && o.tries > 0) o.next = 0 }; pump() }
    private fun weight(o: Op) = if (o.clips.any { it.text == null } || o.body.optString("text").contains(FILE_MARK)) 1 else 0

    private fun pump() {
        if (!ready || Store.token == null) return
        val start = ArrayList<Op>(); var soon = Long.MAX_VALUE; val now = System.currentTimeMillis()
        synchronized(lock) {
            val seen = HashSet<String>(); val cand = ArrayList<Op>()
            for (o in list) {
                if (o.sentAt > 0 || o.server != Store.server || (o.email.isNotBlank() && Store.email.isNotBlank() && !o.email.equals(Store.email, true))) continue
                val l = canon(o.lane)
                if (o.failed) { if (o.path == "/api/new") seen.add(l); continue } // sans la session, ses messages attendent
                if (!seen.add(l) || o.running) continue
                if (o.next > now) { soon = minOf(soon, o.next); continue }
                cand.add(o)
            }
            cand.sortWith(compareBy({ weight(it) }, { it.seq }))
            for (o in cand) { if (jobs.size + start.size >= 3) break; o.running = true; start.add(o) }
            for (o in start) jobs[o.id] = scope.launch { run(o) }
            timer?.cancel(); timer = if (soon == Long.MAX_VALUE) null else scope.launch { delay((soon - now).coerceIn(200, 300_000)); timer = null; pump() }
        }
        if (start.isNotEmpty()) publish()
    }

    private suspend fun run(op: Op) {
        try {
            if (op.path == DRAFT) {
                val t = transcribe(op)
                if (t.isNotBlank()) VoiceHub.deliver(op.body.optString("key"), t)
                finish(op, JSONObject().put("ok", true)); return
            }
            val b = JSONObject(op.body.toString())
            if ((op.lane.startsWith("s:") || op.lane.startsWith("side:")) && b.has("id")) b.put("id", real(b.optString("id")))
            if (op.path == "/api/new") b.remove("_off")
            if (op.path == "/api/mail/ai") b.remove("_cleanLabel")
            if (op.clips.isNotEmpty()) {
                val t = transcribe(op); val cur = b.optString(op.field)
                val full = if (t.isBlank()) cur else if (cur.isBlank()) t else cur.trimEnd() + (if (cur.length > 160) "\n\n" else " ") + t
                if (full.isBlank() && op.path == "/api/send" && !b.has("images")) throw HttpException(422, "Rien entendu dans l'enregistrement")
                b.put(op.field, full)
            }
            if (b.optString("text").contains(FILE_MARK)) b.put("text", sendFiles(op, b.optString("text")))
            b.put("_idem", op.id); if (op.confirm) b.put("confirm", true)
            val heavy = b.length() > 0 && b.has("images")
            val r = Net.postWire(op.path, b, op.direct, if (heavy || op.path == "/api/side/ask") 120_000 else if (op.path == "/api/mail/ai") 60_000 else 30_000, op.machine)
            if (op.path == "/api/new") {
                val rid = r.optString("id"); if (rid.isBlank()) throw HttpException(500, "le serveur n'a pas créé la session")
                adopt(op.body.optString("_off"), rid)
            }
            finish(op, r)
        } catch (e: kotlinx.coroutines.CancellationException) { op.running = false; synchronized(lock) { jobs.remove(op.id) }; throw e
        } catch (e: Exception) { trouble(op, e) }
    }

    private fun finish(op: Op, r: JSONObject) {
        val shown = !op.awaited && op.path == "/api/send"
        val def = synchronized(lock) { jobs.remove(op.id); op.running = false; fileOf(op).delete(); if (shown) op.sentAt = System.currentTimeMillis() else list.remove(op); waiters.remove(op.id) }
        for (c in op.clips) wipe(c)
        if (op.path == "/api/mail/label" || op.path == "/api/mail/move") { noteMail(op); forgetMail(op) }
        def?.complete(r)
        // le message reste affiche « envoye » le temps que la conversation le rende
        if (shown) scope.launch { delay(6000); synchronized(lock) { list.remove(op) }; publish() }
        if (op.clips.isNotEmpty() && op.path == "/api/mail/reply") Notif.show(app, "Ta réponse dictée est prête", "Relis le brouillon dans Gmail puis envoie-le : " + op.body.optString("to"))
        // 23/12 : mail envoye a l'IA en arriere-plan (hors ligne / dictee / lent) -> verifier d'abord que le fil a bien demarre, puis retirer le libelle de la boite (traiting / INBOX)
        if (def == null && op.path == "/api/mail/ai") {
            val sid = r.optString("id")
            val cleanLab = op.body.optString("_cleanLabel")
            val mailId = op.body.optString("id")
            val acct = op.body.optString("account")
            if (sid.isNotBlank() && mailId.isNotBlank() && isAutoCleanLabel(cleanLab)) {
                scope.launch {
                    if (verifyMailThreadStarted(sid, op.machine)) {
                        val lb = JSONObject().put("id", mailId).put("done", true).put("label", cleanLab)
                        if (acct.isNotBlank()) lb.put("account", acct)
                        try { submit("/api/mail/label", lb, direct = op.direct, waitMs = 0, machine = op.machine) }
                        catch (e: Exception) { ErrLog.note("mail/label après IA", e) }
                    }
                }
            }
        }
        publish(); pump()
    }

    private fun trouble(op: Op, e: Exception) {
        if (e is HttpException && e.ours && e.code == 404 && op.path in setOf("/api/close", "/api/later", "/api/read", "/api/rename", "/api/queue", "/api/perm") && !op.awaited) { finish(op, JSONObject().put("ok", true)); return } // la session n'existe plus : rien a faire
        val refus = when {
            e is ReloginException -> { Sessions.relogin.value = true; false } // rien n'est perdu : tout repart apres la reconnexion
            e is HttpException && e.ours -> when {
                e.code == 408 || e.code == 429 -> false
                e.code >= 500 -> op.path == "/api/mail/reply" || op.tries >= 5 // un mail vers un tiers ne repart jamais tout seul apres une erreur
                else -> true
            }
            // PC relie par le pont, peut-etre plus ancien (sans memoire des envois) : pas de 2e essai automatique d'un mail
            e is OfflineException -> op.path == "/api/mail/reply" && op.machine.isNotBlank() && op.tries > 0
            e is HttpException -> false
            else -> true
        }
        val def = synchronized(lock) {
            jobs.remove(op.id); op.running = false
            val w = waiters[op.id]
            if (refus && w != null) { waiters.remove(op.id); list.remove(op); fileOf(op).delete(); w } else null
        }
        if (def != null) { if (op.path.startsWith("/api/mail/")) synchronized(recentMail) { recentMail.remove(mailKey(op)) }; def.completeExceptionally(e); publish(); pump(); return } // l'ecran est encore la : il montre l'erreur et rend le texte
        op.err = e.message ?: "erreur"
        op.tries++
        if (refus) {
            ErrLog.note("file d'attente · ${op.path}", e)
            if (op.silent) { finish(op, JSONObject()); return } // une marque « lu » refusee ne vaut pas une alerte
            op.failed = true; op.unsure = (e as? HttpException)?.unsure == true
            if (op.path.startsWith("/api/mail/")) synchronized(recentMail) { recentMail.remove(mailKey(op)) }
            if (!Sessions.fg) Notif.show(app, "Une action n'a pas pu partir", op.label.take(80) + " : " + op.err)
        } else {
            val base = longArrayOf(2, 4, 8, 15, 30, 60, 120, 300)[minOf(op.tries - 1, 7)] * 1000
            op.next = System.currentTimeMillis() + if (NetState.hasNet) base else maxOf(base, 30_000)
        }
        persist(op); publish(); schedule(); pump()
    }

    /** la vraie session existe : brouillon, dictee en cours et messages suivants la rejoignent */
    private fun adopt(off: String, rid: String) {
        val m = remap.value.entries.toList().takeLast(200).associate { it.key to it.value } + (off to rid)
        try { val f = File(app.filesDir, "remap.json"); val t = File(app.filesDir, "remap.tmp"); t.writeText(JSONObject(m).toString()); t.renameTo(f) } catch (e: Exception) { }
        val d = Store.draft(off); if (d.isNotBlank()) { Store.setDraft(rid, d); Store.setDraft(off, "") }
        if (Store.last == off) Store.last = rid
        remap.value = m
        VoiceHub.retarget(off, rid)
    }

    // ---- dictees ----
    private suspend fun transcribe(op: Op): String {
        for (c in op.clips) if (c.text == null) {
            val pcm = File(c.file)
            if (!pcm.exists() || pcm.length() < 3200) { c.text = ""; continue }
            val aac = File(c.file.removeSuffix(".pcm") + ".aac")
            if (!aac.exists() || aac.length() == 0L) Aac.encode(pcm, aac)
            val src = if (aac.exists() && aac.length() > 0) aac else pcm
            val id = pcm.nameWithoutExtension
            var r: JSONObject? = null
            for (round in 0..1) {
                val remote = Upload.sendFile(src, "dictee-" + id + "." + src.extension, op.machine)
                try { r = Net.postWire("/api/voice/file", JSONObject().put("path", remote).put("lang", "fr").put("_idem", "clip-$id"), false, 95_000, op.machine); break }
                catch (e: HttpException) { if (e.code != 410 || round == 1) throw e }
            }
            val t = r!!.optString("text").trim()
            if (t.isBlank() && !c.quiet) throw HttpException(422, "Rien entendu dans l'enregistrement (${c.label})")
            c.text = t; persist(op) // une coupure juste apres ne refait pas la transcription
        }
        return op.clips.mapNotNull { it.text?.takeIf { t -> t.isNotBlank() } }.joinToString(" ")
    }

    // ---- fichiers joints ----
    private const val FILE_MARK = "[Fichier à envoyer : "
    /** copie privee du fichier choisi (l'autorisation d'Android sur l'original ne dure pas) ; rend la ligne a mettre dans le message */
    fun keepFile(uri: android.net.Uri): String {
        val (name0, _) = Upload.nameOf(app, uri); val name = name0.replace(Regex("[\\[\\]/\\\\\\n]"), "_"); val id = newId().take(10)
        val f = File(filesDir, id)
        app.contentResolver.openInputStream(uri)?.use { i -> f.outputStream().use { o -> i.copyTo(o) } } ?: throw Exception("fichier illisible")
        if (f.length() == 0L) { f.delete(); throw Exception("fichier vide ou illisible") }
        return "$FILE_MARK$id · $name]"
    }
    private suspend fun sendFiles(op: Op, text: String): String {
        var t = text
        for (m in Regex(Regex.escape(FILE_MARK) + "([a-z0-9]+) · ([^\\]]+)\\]").findAll(text).toList()) {
            val f = File(filesDir, m.groupValues[1]); if (!f.exists()) continue
            val remote = Upload.sendFile(f, m.groupValues[2], op.machine)
            t = t.replace(m.value, "[Fichier joint : $remote]")
            op.body = JSONObject(op.body.toString()).put("text", op.body.optString("text").replace(m.value, "[Fichier joint : $remote]")); persist(op); f.delete()
        }
        return t
    }

    // ---- appli fermee : Android nous reveille quand le reseau est la ----
    private fun schedule() {
        try {
            val js = app.getSystemService(JobScheduler::class.java)
            if (synchronized(lock) { list.none { !it.failed && it.sentAt == 0L } }) { js.cancel(JOB); return }
            if (js.getPendingJob(JOB) != null) return
            js.schedule(JobInfo.Builder(JOB, ComponentName(app, SyncJob::class.java)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).setMinimumLatency(5_000).setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).build())
        } catch (e: Exception) { /* la file repart de toute facon a l'ouverture de l'appli */ }
    }
    private const val JOB = 7301
    fun pendingCount() = synchronized(lock) { list.count { !it.failed && it.sentAt == 0L } }
}

/** Synchronisation appli fermee (aucun paquet en plus : JobScheduler d'Android). */
class SyncJob : JobService() {
    private var job: Job? = null
    override fun onStartJob(p: JobParameters): Boolean {
        job = CoroutineScope(Dispatchers.IO).launch {
            Outbox.kick()
            val t0 = System.currentTimeMillis()
            while (Outbox.pendingCount() > 0 && System.currentTimeMillis() - t0 < 8 * 60_000) delay(1000)
            jobFinished(p, Outbox.pendingCount() > 0)
        }
        return true
    }
    override fun onStopJob(p: JobParameters): Boolean { job?.cancel(); return Outbox.pendingCount() > 0 }
}

object Notif {
    fun show(c: Context, title: String, body: String) {
        try {
            val pi = android.app.PendingIntent.getActivity(c, title.hashCode(), android.content.Intent(c, MainActivity::class.java).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP), android.app.PendingIntent.FLAG_IMMUTABLE)
            c.getSystemService(android.app.NotificationManager::class.java).notify(title.hashCode(), androidx.core.app.NotificationCompat.Builder(c, KloniApp.CH_ALERT).setSmallIcon(R.drawable.ic_notif).setColor(0xFFC2603F.toInt())
                .setContentTitle(title).setContentText(body).setStyle(androidx.core.app.NotificationCompat.BigTextStyle().bigText(body)).setContentIntent(pi).setAutoCancel(true).build())
        } catch (e: Exception) { /* notifications refusees */ }
    }
}
