package me.icall.klonidesk

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** Un element de la conversation, deja mis en forme par le serveur (src/19-appli-android.js, appItems). */
sealed class Item(val key: String) {
    /** ts = heure d'envoi (ms, 0 = inconnue) affichee sous la bulle, comme la page (23/11) */
    class User(key: String, val text: String, val nimg: Int, val ts: Long = 0, val imgs: List<String> = emptyList(), val uuid: String = "") : Item(key)
    /** Message d'une AUTRE session (outil SendMessage) : « en attente » dans sa file puis « lu » (meme pkey), 23/11 */
    class Peer(key: String, val pkey: String, val from: String, val text: String, val lu: Boolean, val ts: Long) : Item(key)
    class Ai(key: String, val text: String) : Item(key)
    /** imgs = images lues / ecrites / citees par l'outil, files = fichiers envoyes (SendUserFile) : vignettes et cartes (24/11) */
    class Tool(key: String, val id: String, val name: String, val sum: String, val out: String = "", val err: Boolean = false, val done: Boolean = false, val subs: List<String> = emptyList(),
               val imgs: List<String> = emptyList(), val files: List<String> = emptyList()) : Item(key)
    class Note(key: String, val text: String, val lvl: String) : Item(key)
    class Perm(key: String, val reqId: String, val tool: String, val title: String, val desc: String, val body: String, val always: Boolean, val questions: List<Question>, val done: String? = null) : Item(key)
    class Sep(key: String) : Item(key)
    class More(key: String) : Item(key)
    class Quota(key: String, val at: Long, val engine: String, val account: String, val model: String, val msg: String, val recovered: Boolean, val state: String = "") : Item(key)
}
/** tableau de textes d'un element JSON (vide s'il manque) */
fun strs(o: JSONObject, k: String): List<String> { val a = o.optJSONArray(k) ?: return emptyList(); return List(a.length()) { a.optString(it) }.filter { it.isNotBlank() } }
class Question(val question: String, val multi: Boolean, val options: List<Pair<String, String>>)
/** Commande « / » proposee pendant la saisie (25/11) : nom, description, t = seulement dans le terminal (serveur : 36-commandes-slash.js) */
class Slash(val n: String, val d: String, val term: Boolean)

/** Une etape du travail d'un sous-agent (13/12 : meme modele que 05-sous-agents-outil-agent.js sur le site) */
data class AgentStep(val kind: String, val text: String, val name: String = "", val err: Boolean = false) // "text" | "tool" | "res" | "launch" | "final"
/** Un sous-agent lance dans la session (Agent / Task / subagent) : suivi en direct + fiche detaillee */
data class AgentInfo(
    val id: String,
    val desc: String,
    val type: String = "",
    val prompt: String = "",
    val status: String = "run", // "run" | "bg" | "ok" | "err" | "stop" | "unk"
    val tools: Int = 0,
    val ms: Long = 0,
    val msAt: Long = 0,
    val startedAt: Long = System.currentTimeMillis(),
    val lastTool: String = "",
    val summary: String = "",
    val seenTask: Boolean = false,
    val live: Boolean = false,
    val steps: List<AgentStep> = emptyList(),
) {
    val busy get() = status == "run" || status == "bg"
    val toolCount get() = maxOf(tools, steps.count { it.kind == "tool" })
    fun durationLabel(nowMs: Long = System.currentTimeMillis()): String {
        val dur = when {
            busy && msAt > 0 -> ms + maxOf(0L, nowMs - msAt)
            busy && live -> maxOf(ms, nowMs - startedAt)
            else -> ms
        }
        if (dur < 1000L) return ""
        val s = (dur / 1000L).toInt()
        return when {
            s < 60 -> "$s s"
            s < 3600 -> "${s / 60} min ${(s % 60).toString().padStart(2, '0')}"
            else -> "${s / 3600} h ${((s % 3600) / 60).toString().padStart(2, '0')}"
        }
    }
}

/** Conversation d'une session : flux /api/app/events, reconnexion automatique, etat pret pour Compose. */
/**
 * Conversations gardees en memoire (les 8 dernieres) : revenir sur une session affiche AUSSITOT son dernier etat connu,
 * meme sans reseau, pendant que le flux se reconnecte. Chaque Chat porte son propre id : jamais l'ancienne a la place.
 */
object Chats {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val map = object : LinkedHashMap<String, Chat>(8, 0.75f, true) {
        override fun removeEldestEntry(e: MutableMap.MutableEntry<String, Chat>?): Boolean { if (size > 8) { e?.value?.stop(); return true }; return false }
    }
    @Synchronized fun get(id: String): Chat = map.getOrPut(id) { Chat(id, scope).also { it.loadDisk() } }
    /** changement de serveur : les conversations en memoire appartiennent a l'ancien */
    /** le reseau revient : reconnexion immediate de la conversation ouverte */
    @Synchronized fun wake() { for (c in map.values) c.wake() }
    @Synchronized private fun known(id: String) = map[id]
    private var pre: Job? = null
    /**
     * Garder d'avance les conversations des sessions en cours (22/12) : dans l'avion, on relit aussi celles qu'on n'avait pas ouvertes.
     * `peek` : le serveur ne les marque pas comme lues. Une par une, seulement celles qui ont bouge, jamais sur un reseau faible.
     */
    fun prefetch(list: List<SessionInfo>) {
        if (pre?.isActive == true || !NetState.online.value || NetState.weak) return
        pre = scope.launch(Dispatchers.IO) { delay(4000); prefetchNow(list) }
    }
    suspend fun prefetchNow(list: List<SessionInfo>) {
        // Priorite : sessions en cours, puis chantiers, puis « Plus tard », le tout par activite recente
        val ordered = list.filter { !it.busy && !it.empty && !Outbox.isLocal(it.id) }
            .sortedWith(compareBy<SessionInfo>({ if (it.inNow) 0 else if (it.chantier.isNotEmpty()) 1 else 2 }).thenByDescending { maxOf(it.idleSince, it.created) })
            .take(60)
        for (s in ordered) {
            val c = known(s.id); if (c != null && c.online) continue
            val f = Chat.fileOf(s.id) ?: return
            if (f.exists() && f.lastModified() > maxOf(s.idleSince, s.created)) continue
            if (!NetState.online.value || NetState.weak) return
            try { Chat(s.id, scope).peekToDisk() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { ErrLog.note("copie de conversation", e) }
            delay(300)
        }
    }
    @Synchronized fun clear() { for (c in map.values) c.stop(); map.clear() }
}

class Chat(val id: String, private val scope: CoroutineScope) {
    val items = mutableStateListOf<Item>()
    /** Sous-agents de la session (Agent / Task / subagent) : barre en direct + vue detaillee (13/12) */
    val agents = mutableStateListOf<AgentInfo>()
    /** dernier etat connu, affiche pendant la relecture qui suit une reconnexion (plus d'ecran vide ni d'ancienne session) */
    var cached by mutableStateOf<List<Item>>(emptyList())
    var status by mutableStateOf("")
    var working by mutableStateOf(false)
    /** dernier signe d'activite recu en direct (texte, outil, statut) : pour ne pas alerter « bloque ? » sur un tour long mais actif */
    var lastActAt by mutableStateOf(0L)
    var replaying by mutableStateOf(true)
    var canClose by mutableStateOf(false)
    /** Bouton GO : Claude attend un accord. goLabel = « GO », « GO ici »... ; goText = ce que le bouton envoie vraiment (meme regle que la page) */
    var goLabel by mutableStateOf("")
    var goText by mutableStateOf("")
    /** Reponses proposees par Claude (« reponds « go nuit » ») : boutons sous la derniere reponse */
    var choices by mutableStateOf<List<String>>(emptyList())
    var online by mutableStateOf(false)
    /** une tentative de connexion a echoue (et rien recu depuis) : on affiche « deconnecte » */
    var failed by mutableStateOf(false)
    /** Session fermee ailleurs (le serveur ne la connait plus : 404) : on le DIT, au lieu de « connexion… » sans fin (18/11) */
    var closed by mutableStateOf(false)
    /** « Claude » ou « Codex » selon la session (19/11) */
    var ai by mutableStateOf("Claude")
    var recapTick by mutableStateOf(0)
    /** commandes « / » de la session (skills, commandes du projet, integrees) : liste proposee quand on tape « / » */
    var slash by mutableStateOf<List<Slash>>(emptyList())
    private var seq = 0
    private var job: Job? = null
    private var full = false
    /** liste que apply() remplit : `items` en direct, une liste a part pendant une relecture (appliquee d'un coup a la fin) */
    private var tgt: MutableList<Item> = items
    private var tgtAgents: MutableList<AgentInfo> = agents

    private val waker = kotlinx.coroutines.channels.Channel<Unit>(kotlinx.coroutines.channels.Channel.CONFLATED)
    fun wake() { if (!online) waker.trySend(Unit) }
    private suspend fun pause(ms: Long) { kotlinx.coroutines.withTimeoutOrNull(ms) { waker.receive() } }
    fun start() {
        job?.cancel()
        if (Outbox.isLocal(id)) { replaying = false; return } // creee hors ligne : le serveur ne la connait pas encore
        job = scope.launch { loop() }
    }
    fun stop() { job?.cancel(); online = false; saveDisk() }
    fun loadAll() { full = true; start() }

    // ---- memoire sur le telephone (23/11, « ca met du temps a charger, surtout une session avec beaucoup d'echanges ») ----
    // A la fermeture de l'ecran, la conversation est ecrite dans le cache de l'appli ; a la reouverture (meme apres un redemarrage
    // du telephone) elle s'affiche AUSSITOT, deja en bas, pendant que le flux se reconnecte et la remplace.
    private fun diskFile(): java.io.File? = fileOf(id)
    companion object {
        fun fileOf(id: String): java.io.File? = Store.chatDir?.let { java.io.File(it, Integer.toHexString(Store.server.hashCode()) + "_" + id.replace(Regex("[^A-Za-z0-9_-]"), "") + ".json") }
        /** 120 conversations au plus sur le telephone (actives + chantiers), les plus anciennes s'effacent */
        fun prune() { Store.chatDir?.listFiles()?.sortedByDescending { it.lastModified() }?.drop(120)?.forEach { it.delete() } }
        private val writeLock = Any()
        private fun write(f: java.io.File, s: String) = synchronized(writeLock) { val t = java.io.File(f.path + ".tmp"); t.writeText(s); if (!t.renameTo(f)) { f.delete(); t.renameTo(f) } }
    }
    /** relecture complete vers le disque, sans suivre le direct ni toucher a l'ecran */
    suspend fun peekToDisk() {
        val f = diskFile() ?: return; val batch = ArrayList<JSONObject>()
        Net.sse("/api/app/events?peek=1&id=$id" + if (Store.machineId.isBlank()) "&gz=2" else "") { batch.add(JSONObject(it)) }
        if (batch.none { it.optString("k") == "replay_end" }) return // coupe en route : on garde l'ancienne copie
        val snap = withContext(Dispatchers.Main) { applyBatch(batch); items.toList() }
        if (snap.isNotEmpty()) write(f, ItemsDisk.write(snap))
    }
    private var saveJob: Job? = null
    /** 22/12 : ecrite aussi en cours de route (avant : seulement en quittant l'ecran -> perdue si Android tuait l'appli) */
    private fun saveSoon() { if (saveJob?.isActive == true) return; saveJob = scope.launch { delay(2500); saveDisk() } }
    fun loadDisk() {
        val f = diskFile() ?: return
        scope.launch {
            val list = withContext(Dispatchers.IO) { try { if (f.exists()) ItemsDisk.read(f.readText()) else null } catch (e: Exception) { null } } ?: return@launch
            if (list.isNotEmpty() && items.isEmpty() && cached.isEmpty() && replaying) cached = list
        }
    }
    private fun saveDisk() {
        val f = diskFile() ?: return
        val snap = (if (replaying && cached.isNotEmpty()) cached else items.toList())
        if (snap.isEmpty()) return
        scope.launch(Dispatchers.IO) { try { write(f, ItemsDisk.write(snap)) } catch (e: Exception) { } }
    }

    private suspend fun loop() {
        var wait = 1000L
        var n404 = 0 // 18/11 : un 404 isole arrive pendant une relance du serveur -> « fermee » seulement apres 4 refus de suite (~25 s)
        // Relecture GROUPEE (23/11) : avant, chaque evenement de l'historique (jusqu'a 450 sur une longue session) faisait un aller-retour
        // vers le fil de l'ecran + une mise a jour de la liste => plusieurs secondes sur le F21. Maintenant : decodage hors de l'ecran,
        // puis tout l'historique applique en UNE fois a « replay_end ».
        val pend = ArrayList<JSONObject>()
        var inReplay = false
        while (true) {
            try {
                Net.sse("/api/app/events?id=$id" + (if (full) "&full=1" else "") + if (Store.machineId.isBlank()) "&gz=2" else "") { d ->
                    wait = 1000L; n404 = 0
                    val o = JSONObject(d)
                    val k = o.optString("k")
                    if (k == "reset") { inReplay = true; pend.clear(); withContext(Dispatchers.Main) { online = true; failed = false; if (closed) { closed = false; status = "" } } }
                    if (inReplay) {
                        pend.add(o)
                        if (k == "replay_end") { inReplay = false; val batch = ArrayList(pend); pend.clear(); withContext(Dispatchers.Main) { applyBatch(batch) } }
                    } else withContext(Dispatchers.Main) { online = true; failed = false; if (closed) { closed = false; status = "" }; apply(o) }
                }
            } catch (e: ReloginException) { Sessions.relogin.value = true; return } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: HttpException) {
                if (e.code == 404) {
                    n404++
                    if (n404 >= 4) { withContext(Dispatchers.Main) { status = "Session fermée"; closed = true }; pause(30000L); continue } // on revérifie quand meme toutes les 30 s
                    delay(n404 * 3000L); continue
                }
            } catch (e: Exception) { /* coupure : on reconnecte */ }
            withContext(Dispatchers.Main) { online = false; failed = true }
            pause(wait); wait = minOf(wait * 2, 15000L)
        }
    }

    fun clearFin() { goLabel = ""; goText = ""; choices = emptyList() }
    /** fin de tour calculee par le serveur : { close, go: { label, text }, choices: [..] } */
    private fun applyFin(f: JSONObject?) {
        if (f == null) return
        canClose = f.optBoolean("close")
        val g = f.optJSONObject("go")
        goLabel = g?.optString("label").orEmpty(); goText = g?.optString("text").orEmpty()
        val c = f.optJSONArray("choices")
        choices = if (c == null) emptyList() else List(c.length()) { c.optString(it) }.filter { it.isNotBlank() }
    }

    private var batchToolIdx: HashMap<String, Int>? = null
    private var batchAiIdx: HashMap<String, Int>? = null
    private fun k() = "i" + (seq++)
    private fun indexOfTool(tid: String) = batchToolIdx?.get(tid) ?: tgt.indexOfLast { it is Item.Tool && it.id == tid }
    private fun indexOfAi(key: String) = batchAiIdx?.get(key) ?: tgt.indexOfLast { it.key == key }
    private fun indexOfAgent(aid: String) = tgtAgents.indexOfLast { it.id == aid }
    private fun upsertAgent(aid: String, transform: (AgentInfo?) -> AgentInfo) {
        if (aid.isBlank()) return
        val i = indexOfAgent(aid)
        val next = transform(if (i >= 0) tgtAgents[i] else null)
        if (i >= 0) tgtAgents[i] = next else tgtAgents.add(next)
    }

    /** tout l'historique d'un coup : une seule mise a jour de l'ecran en O(N) */
    private fun applyBatch(batch: List<JSONObject>) {
        val tmp = ArrayList<Item>(batch.size)
        val tmpAg = ArrayList<AgentInfo>()
        tgt = tmp
        tgtAgents = tmpAg
        batchToolIdx = HashMap()
        batchAiIdx = HashMap()
        try { for (o in batch) if (o.optString("k") != "replay_end") apply(o) } finally { tgt = items; tgtAgents = agents; batchToolIdx = null; batchAiIdx = null }
        items.clear(); items.addAll(tmp)
        agents.clear(); agents.addAll(tmpAg)
        batch.lastOrNull()?.let { apply(it) } // replay_end : fin de tour, etat, plus de copie
        if (online) saveSoon()
    }

    // 25/11 (mesure sur le F21 : 25,7 % d'images saccadees) : pendant qu'une reponse s'ecrit, chaque petit bout de texte recu remplacait
    // le message ET le faisait re-analyser en entier (Markdown) => des dizaines de passes par seconde. Les bouts sont maintenant
    // accumules et poses d'un coup toutes les 70 ms ; tout autre evenement les pose d'abord (l'ordre est garde).
    private var aiPendKey = ""
    private val aiPend = StringBuilder()
    private var aiJob: Job? = null
    private fun flushAi() {
        aiJob?.cancel(); aiJob = null
        if (aiPend.isEmpty()) return
        val add = aiPend.toString(); aiPend.setLength(0)
        val i = items.indexOfLast { it.key == aiPendKey }
        if (i >= 0) (items[i] as? Item.Ai)?.let { items[i] = Item.Ai(it.key, it.text + add) }
    }

    private fun apply(o: JSONObject) {
        val items = tgt
        if (aiPend.isNotEmpty() && !(o.optString("k") == "ai" && o.has("add") && o.optString("key") == aiPendKey)) flushAi()
        when (o.optString("k")) {
            "reset" -> { clearFin(); val inf = o.optJSONObject("info"); ai = if (inf?.optBoolean("opencode") == true) "OpenCode" else if (inf?.optBoolean("agy") == true) "Google" else if (inf?.optString("engine") == "codex") "Codex" else "Claude"; if (this.items.isNotEmpty()) cached = this.items.toList(); items.clear(); batchToolIdx?.clear(); batchAiIdx?.clear(); tgtAgents.clear(); replaying = true; canClose = false; status = "" }
            "replay_end" -> {
                applyFin(o.optJSONObject("fin")); replaying = false; cached = emptyList()
                working = o.optString("status").let { it == "working" || it == "starting" }
                if (working) { status = "$ai travaille…"; lastActAt = System.currentTimeMillis() }
                // meme regle que 05-sous-agents-outil-agent.js : un agent bg relu sans evenement task_* = fin inconnue
                for (i in agents.indices) { val a = agents[i]; if (a.status == "bg" && !a.seenTask && !a.live) agents[i] = a.copy(status = "unk") }
            }
            "sep" -> items.add(Item.Sep(k()))
            "more" -> items.add(Item.More(k()))
            "user" -> {
                val txt = o.optString("text")
                if (Regex("^\\s*<teammate-message\\b").containsMatchIn(txt)) {
                    fun attr(k: String) = Regex("""$k="([^"]*)"""").find(txt)?.groupValues?.getOrNull(1).orEmpty()
                    val body = (Regex("<teammate-message[^>]*>([\\s\\S]*?)</teammate-message>").find(txt)?.groupValues?.getOrNull(1) ?: txt).trim()
                    val who = listOf(attr("teammate_id"), attr("teammate-id"), attr("from"), attr("sender")).firstOrNull { it.isNotBlank() } ?: "?"
                    val sum = attr("summary")
                    items.add(Item.Note(k(), "Agent $who : ${if (sum.isNotBlank()) "$sum\n" else ""}${body.take(1500)}", "agmsg"))
                    return
                }
                val u = Item.User(k(), txt, o.optInt("nimg"), o.optLong("ts"), strs(o, "imgs"), o.optString("uuid"))
                val loc = if (!replaying) items.indexOfLast { it is Item.User && it.key.startsWith("local-") && it.text.trim() == txt.trim() } else -1
                if (loc >= 0) items[loc] = u else items.add(u)
                canClose = false; clearFin(); if (!replaying) { working = true; status = "Envoi a $ai…"; lastActAt = System.currentTimeMillis() }
            }
            "uuid" -> { // uuid du dernier message envoye : sert au retour en arriere (12/12)
                val i = items.indexOfLast { it is Item.User }
                if (i >= 0) (items[i] as Item.User).let { if (it.uuid.isEmpty()) items[i] = Item.User(it.key, it.text, it.nimg, it.ts, it.imgs, o.optString("uuid")) }
            }
            "peer" -> {
                val pk = o.optString("key"); val i = items.indexOfLast { it is Item.Peer && it.pkey == pk }
                val p = Item.Peer(if (i >= 0) items[i].key else k(), pk, o.optString("from"), o.optString("text"), o.optString("state") == "lu", o.optLong("ts"))
                if (i >= 0) items[i] = p else items.add(p)
            }
            "ai" -> {
                if (!replaying) lastActAt = System.currentTimeMillis()
                val key = o.optString("key")
                if (o.has("add")) {
                    val i = indexOfAi(key)
                    if (i < 0) { batchAiIdx?.put(key, items.size); items.add(Item.Ai(key, o.optString("add"))) }
                    else if (items !== this.items) items[i] = Item.Ai(key, (items[i] as Item.Ai).text + o.optString("add")) // relecture groupee : hors ecran, direct
                    else { aiPendKey = key; aiPend.append(o.optString("add")); if (aiJob == null) aiJob = scope.launch { delay(70); aiJob = null; flushAi() } }
                } else if (indexOfAi(key) < 0) { batchAiIdx?.put(key, items.size); items.add(Item.Ai(key, o.optString("text"))) }
            }
            "tool" -> {
                if (!replaying) lastActAt = System.currentTimeMillis()
                val tid = o.optString("id"); val name = o.optString("name"); val sum = o.optString("sum")
                val i = indexOfTool(tid)
                if (i >= 0) { val t = items[i] as Item.Tool; if (sum.isNotEmpty()) items[i] = Item.Tool(t.key, tid, t.name, sum, t.out, t.err, t.done, t.subs, (t.imgs + strs(o, "imgs")).distinct(), (t.files + strs(o, "files")).distinct()) }
                else { batchToolIdx?.put(tid, items.size); items.add(Item.Tool(k(), tid, name, sum, imgs = strs(o, "imgs"), files = strs(o, "files"))) }
                if (o.optBoolean("agent") || name == "Agent" || name == "Task" || name == "subagent") {
                    val desc = o.optString("desc").ifBlank { sum.take(80) }.ifBlank { "Sous-agent" }
                    val atype = o.optString("atype")
                    val prompt = o.optString("prompt")
                    upsertAgent(tid) { cur ->
                        (cur ?: AgentInfo(tid, desc, live = !replaying)).copy(
                            desc = desc.ifBlank { cur?.desc ?: "Sous-agent" },
                            type = atype.ifBlank { cur?.type ?: "" },
                            prompt = prompt.ifBlank { cur?.prompt ?: "" },
                        )
                    }
                }
            }
            "tres" -> {
                if (!replaying) lastActAt = System.currentTimeMillis()
                val tid = o.optString("id"); val outTxt = o.optString("out") + if (o.optBoolean("more")) "\n[…]" else ""; val isErr = o.optBoolean("err")
                val i = indexOfTool(tid)
                if (i >= 0) { val t = items[i] as Item.Tool; items[i] = Item.Tool(t.key, t.id, t.name, t.sum, outTxt, isErr, true, t.subs, if (isErr) emptyList() else (t.imgs + strs(o, "imgs")).distinct().take(12), t.files) }
                val aiIdx = indexOfAgent(tid)
                if (aiIdx >= 0) {
                    val cur = tgtAgents[aiIdx]
                    val isBgLaunch = !isErr && Regex("Async agent launched|running in the background|backgrounded|run_in_background", RegexOption.IGNORE_CASE).containsMatchIn(outTxt)
                    val nextStatus = when {
                        isErr -> "err"
                        isBgLaunch -> if (cur.status == "ok" || cur.status == "err" || cur.status == "stop") cur.status else "bg"
                        cur.status == "bg" -> cur.status
                        else -> "ok"
                    }
                    val step = if (outTxt.isNotBlank()) AgentStep(if (isBgLaunch) "launch" else "final", outTxt, err = isErr) else null
                    tgtAgents[aiIdx] = cur.copy(
                        status = nextStatus,
                        steps = if (step != null) (cur.steps + step).takeLast(60) else cur.steps,
                    )
                }
            }
            "sub" -> {
                if (!replaying) lastActAt = System.currentTimeMillis()
                val pid = o.optString("parent"); val txt = o.optString("text"); val nm = o.optString("name")
                val i = indexOfTool(pid)
                if (i >= 0) { val t = items[i] as Item.Tool; items[i] = Item.Tool(t.key, t.id, t.name, t.sum, t.out, t.err, t.done, (t.subs + txt).takeLast(30), t.imgs, t.files) }
                val aiIdx = indexOfAgent(pid)
                if (aiIdx >= 0) {
                    val cur = tgtAgents[aiIdx]
                    tgtAgents[aiIdx] = cur.copy(lastTool = nm.ifBlank { cur.lastTool }, steps = (cur.steps + AgentStep("tool", txt, nm)).takeLast(60))
                }
            }
            "subtxt" -> {
                if (!replaying) lastActAt = System.currentTimeMillis()
                val pid = o.optString("parent"); val txt = o.optString("text")
                val aiIdx = indexOfAgent(pid)
                if (aiIdx >= 0 && txt.isNotBlank()) {
                    val cur = tgtAgents[aiIdx]
                    tgtAgents[aiIdx] = cur.copy(steps = (cur.steps + AgentStep("text", txt)).takeLast(60))
                }
            }
            "subres" -> {
                if (!replaying) lastActAt = System.currentTimeMillis()
                val pid = o.optString("parent"); val txt = o.optString("text")
                val aiIdx = indexOfAgent(pid)
                if (aiIdx >= 0 && txt.isNotBlank()) {
                    val cur = tgtAgents[aiIdx]
                    tgtAgents[aiIdx] = cur.copy(steps = (cur.steps + AgentStep("res", txt, err = o.optBoolean("err"))).takeLast(60))
                }
            }
            "agent" -> {
                if (!replaying) lastActAt = System.currentTimeMillis()
                val aid = o.optString("id"); val sub = o.optString("sub")
                val known = indexOfAgent(aid) >= 0
                if (known || o.optBoolean("isAgent") || o.optString("atype").isNotBlank()) {
                    upsertAgent(aid) { cur ->
                        val base = cur ?: AgentInfo(aid, o.optString("desc").ifBlank { "Sous-agent" }, o.optString("atype"), live = !replaying)
                        val stIn = o.optString("status")
                        val endedStatus = when (stIn) {
                            "completed" -> "ok"; "failed" -> "err"; "killed", "stopped" -> "stop"; else -> null
                        }
                        val nextSt = when (sub) {
                            "task_started" -> if (o.optBoolean("bg")) "bg" else if (base.busy) base.status else "run"
                            "task_notification" -> endedStatus ?: "ok"
                            "task_updated" -> endedStatus ?: if (o.optBoolean("bg")) "bg" else base.status
                            else -> base.status
                        }
                        val newMs = o.optLong("ms").takeIf { it > 0 } ?: base.ms
                        val newTools = maxOf(base.tools, o.optInt("tools"))
                        base.copy(
                            desc = o.optString("desc").ifBlank { base.desc },
                            type = o.optString("atype").ifBlank { base.type },
                            status = nextSt,
                            tools = newTools,
                            ms = newMs,
                            msAt = if (sub == "task_progress" && o.optLong("ms") > 0) System.currentTimeMillis() else if (nextSt != "run" && nextSt != "bg") 0L else base.msAt,
                            lastTool = o.optString("last").ifBlank { base.lastTool },
                            summary = o.optString("summary").ifBlank { base.summary },
                            seenTask = true,
                        )
                    }
                }
            }
            "note" -> items.add(Item.Note(k(), o.optString("text"), o.optString("lvl")))
            "quota" -> {
                val at = o.optLong("at")
                val rec = o.optBoolean("recovered")
                val st0 = when { rec && at <= 0L -> "manual"; at > System.currentTimeMillis() -> ""; else -> "" }
                items.add(Item.Quota(k(), at, o.optString("engine"), o.optString("account"), o.optString("model"), o.optString("msg"), rec, st0))
            }
            "quota_state" -> {
                val i = items.indexOfLast { it is Item.Quota }
                if (i >= 0) {
                    val q = items[i] as Item.Quota
                    val st0 = when {
                        o.optBoolean("resumed") -> "resumed"
                        o.optBoolean("canceled") -> "canceled"
                        o.optBoolean("snoozed") -> "snoozed"
                        o.optBoolean("armed") -> ""
                        else -> q.state
                    }
                    items[i] = Item.Quota(q.key, if (o.optBoolean("resumed") || o.optBoolean("canceled")) 0L else o.optLong("at", q.at), q.engine, q.account, q.model, q.msg, q.recovered, st0)
                }
            }
            "perm" -> {
                val qs = o.optJSONArray("questions")?.let { a -> List(a.length()) { qi -> val q = a.getJSONObject(qi); val op = q.optJSONArray("options") ?: JSONArray()
                    Question(q.optString("question"), q.optBoolean("multi"), List(op.length()) { val x = op.getJSONObject(it); x.optString("label") to x.optString("description") }) } } ?: emptyList()
                items.add(Item.Perm(k(), o.optString("reqId"), o.optString("tool"), o.optString("title"), o.optString("desc"), o.optString("body"), o.optBoolean("always"), qs))
                if (!replaying) { status = "$ai attend ta réponse"; lastActAt = System.currentTimeMillis() }
            }
            "pdone" -> {
                val i = items.indexOfLast { it is Item.Perm && it.reqId == o.optString("reqId") }
                if (i >= 0) {
                    val p = items[i] as Item.Perm
                    val ans = o.optJSONObject("answers")
                    val txt = if (ans != null) ans.keys().asSequence().joinToString("\n") { q -> q + " → " + ans.optString(q) }
                        else when (o.optString("decision")) { "allow" -> "Autorise"; "always" -> "Autorise pour la session"; "deny" -> "Refuse"; else -> "Sans réponse" }
                    items[i] = Item.Perm(p.key, p.reqId, p.tool, p.title, p.desc, p.body, p.always, p.questions, txt)
                }
                if (working && !replaying) status = "$ai travaille…"
            }
            "status" -> { if (!replaying) { working = o.optBoolean("working"); status = if (working) o.optString("text", "$ai travaille…") else ""; if (working) lastActAt = System.currentTimeMillis() } }
            "result" -> {
                if (!replaying) saveSoon()
                canClose = o.optBoolean("canClose"); if (o.has("fin")) applyFin(o.optJSONObject("fin"))
                for (i in items.indices) { val t = items[i]; if (t is Item.Tool && !t.done) items[i] = Item.Tool(t.key, t.id, t.name, t.sum, t.out, t.err, true, t.subs, t.imgs, t.files) }
                // Un agent au premier plan ("run") finit avec le tour ; un agent de fond ("bg") continue de tourner
                for (i in tgtAgents.indices) { val a = tgtAgents[i]; if (a.status == "run") tgtAgents[i] = a.copy(status = "ok", msAt = 0L) }
            }
            "recap" -> recapTick++
            "slash" -> { val a = o.optJSONArray("list"); if (a != null) slash = List(a.length()) { val x = a.getJSONObject(it); Slash(x.optString("n"), x.optString("d"), x.optInt("t") == 1) }.filter { it.n.isNotBlank() } }
        }
    }

    /** echo local immediat (0 ms) a l'envoi ou clic bouton rapide : remplace en place quand le serveur renvoie le vrai evenement user */
    fun echoUser(text: String, nimg: Int): String {
        val key = "local-" + System.currentTimeMillis() + "-" + (seq++)
        if (!replaying) {
            before = key to Triple(working, status, canClose)
            flushAi()
            items.add(Item.User(key, text, nimg, System.currentTimeMillis()))
            canClose = false; clearFin(); working = true; status = "Envoi à $ai…"; lastActAt = System.currentTimeMillis()
        }
        return key
    }
    fun removeLocal(key: String) {
        val i = items.indexOfLast { it.key == key }
        if (i >= 0) items.removeAt(i)
        // le message n'est pas parti : la session ne « travaille » pas (22/12 : le sablier restait affiche pour rien)
        before?.let { (k, st) -> if (k == key && status.startsWith("Envoi à")) { working = st.first; status = st.second; canClose = st.third } }
        before = null
    }
    private var before: Pair<String, Triple<Boolean, String, Boolean>>? = null

    // ---- gestes ----
    suspend fun send(text: String, queue: Boolean, images: List<String> = emptyList(), clips: List<Clip> = emptyList()): JSONObject {
        val b = JSONObject().put("text", text).put("queue", queue)
        if (images.isNotEmpty()) b.put("images", JSONArray(images.map { JSONObject().put("type", "image/jpeg").put("data", it) }))
        return if (clips.isEmpty()) Sessions.op("/api/send", id, b) else Outbox.submit("/api/send", b.put("id", id), clips = clips)
    }
    suspend fun answer(reqId: String, decision: String, message: String? = null, answers: Map<String, String>? = null) {
        val b = JSONObject().put("reqId", reqId).put("decision", decision)
        if (message != null) b.put("message", message)
        if (answers != null) b.put("answers", JSONObject(answers))
        Sessions.op("/api/perm", id, b)
    }
    suspend fun interrupt() = Sessions.op("/api/interrupt", id)
}
