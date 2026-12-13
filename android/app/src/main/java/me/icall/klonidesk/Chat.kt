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
}
/** tableau de textes d'un element JSON (vide s'il manque) */
fun strs(o: JSONObject, k: String): List<String> { val a = o.optJSONArray(k) ?: return emptyList(); return List(a.length()) { a.optString(it) }.filter { it.isNotBlank() } }
class Question(val question: String, val multi: Boolean, val options: List<Pair<String, String>>)
/** Commande « / » proposee pendant la saisie (25/11) : nom, description, t = seulement dans le terminal (serveur : 36-commandes-slash.js) */
class Slash(val n: String, val d: String, val term: Boolean)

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
    @Synchronized fun clear() { for (c in map.values) c.stop(); map.clear() }
}

class Chat(val id: String, private val scope: CoroutineScope) {
    val items = mutableStateListOf<Item>()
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

    fun start() { job?.cancel(); job = scope.launch { loop() } }
    fun stop() { job?.cancel(); saveDisk() }
    fun loadAll() { full = true; start() }

    // ---- memoire sur le telephone (23/11, « ca met du temps a charger, surtout une session avec beaucoup d'echanges ») ----
    // A la fermeture de l'ecran, la conversation est ecrite dans le cache de l'appli ; a la reouverture (meme apres un redemarrage
    // du telephone) elle s'affiche AUSSITOT, deja en bas, pendant que le flux se reconnecte et la remplace.
    private fun diskFile(): java.io.File? = Store.chatDir?.let { java.io.File(it, Integer.toHexString(Store.server.hashCode()) + "_" + id.replace(Regex("[^A-Za-z0-9_-]"), "") + ".json") }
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
        scope.launch(Dispatchers.IO) { try { f.writeText(ItemsDisk.write(snap)) } catch (e: Exception) { } }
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
                Net.sse("/api/app/events?id=$id" + if (full) "&full=1" else "") { d ->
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
                    if (n404 >= 4) { withContext(Dispatchers.Main) { status = "Session fermée"; closed = true }; delay(30000L); continue } // on revérifie quand meme toutes les 30 s
                    delay(n404 * 3000L); continue
                }
            } catch (e: Exception) { /* coupure : on reconnecte */ }
            withContext(Dispatchers.Main) { online = false; failed = true }
            delay(wait); wait = minOf(wait * 2, 15000L)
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

    private fun k() = "i" + (seq++)
    private fun indexOfTool(tid: String) = tgt.indexOfLast { it is Item.Tool && it.id == tid }

    /** tout l'historique d'un coup : une seule mise a jour de l'ecran */
    private fun applyBatch(batch: List<JSONObject>) {
        val tmp = ArrayList<Item>(batch.size)
        tgt = tmp
        try { for (o in batch) if (o.optString("k") != "replay_end") apply(o) } finally { tgt = items }
        items.clear(); items.addAll(tmp)
        batch.lastOrNull()?.let { apply(it) } // replay_end : fin de tour, etat, plus de copie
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
            "reset" -> { clearFin(); val inf = o.optJSONObject("info"); ai = if (inf?.optBoolean("opencode") == true) "OpenCode" else if (inf?.optBoolean("agy") == true) "Google" else if (inf?.optString("engine") == "codex") "Codex" else "Claude"; if (this.items.isNotEmpty()) cached = this.items.toList(); items.clear(); replaying = true; canClose = false; status = "" }
            "replay_end" -> { applyFin(o.optJSONObject("fin")); replaying = false; cached = emptyList(); working = o.optString("status").let { it == "working" || it == "starting" }; if (working) { status = "$ai travaille…"; lastActAt = System.currentTimeMillis() } }
            "sep" -> items.add(Item.Sep(k()))
            "more" -> items.add(Item.More(k()))
            "user" -> {
                val txt = o.optString("text"); val u = Item.User(k(), txt, o.optInt("nimg"), o.optLong("ts"), strs(o, "imgs"), o.optString("uuid"))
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
                    val i = items.indexOfLast { it.key == key }
                    if (i < 0) items.add(Item.Ai(key, o.optString("add")))
                    else if (items !== this.items) items[i] = Item.Ai(key, (items[i] as Item.Ai).text + o.optString("add")) // relecture groupee : hors ecran, direct
                    else { aiPendKey = key; aiPend.append(o.optString("add")); if (aiJob == null) aiJob = scope.launch { delay(70); aiJob = null; flushAi() } }
                } else if (items.none { it.key == key }) items.add(Item.Ai(key, o.optString("text")))
            }
            "tool" -> {
                if (!replaying) lastActAt = System.currentTimeMillis()
                val tid = o.optString("id"); val i = indexOfTool(tid)
                if (i >= 0) { val t = items[i] as Item.Tool; if (o.optString("sum").isNotEmpty()) items[i] = Item.Tool(t.key, tid, t.name, o.optString("sum"), t.out, t.err, t.done, t.subs, (t.imgs + strs(o, "imgs")).distinct(), (t.files + strs(o, "files")).distinct()) }
                else items.add(Item.Tool(k(), tid, o.optString("name"), o.optString("sum"), imgs = strs(o, "imgs"), files = strs(o, "files")))
            }
            "tres" -> {
                if (!replaying) lastActAt = System.currentTimeMillis()
                val i = indexOfTool(o.optString("id"))
                if (i >= 0) { val t = items[i] as Item.Tool; items[i] = Item.Tool(t.key, t.id, t.name, t.sum, o.optString("out") + if (o.optBoolean("more")) "\n[…]" else "", o.optBoolean("err"), true, t.subs, if (o.optBoolean("err")) emptyList() else (t.imgs + strs(o, "imgs")).distinct().take(12), t.files) }
            }
            "sub" -> {
                if (!replaying) lastActAt = System.currentTimeMillis()
                val i = indexOfTool(o.optString("parent"))
                if (i >= 0) { val t = items[i] as Item.Tool; items[i] = Item.Tool(t.key, t.id, t.name, t.sum, t.out, t.err, t.done, (t.subs + o.optString("text")).takeLast(30), t.imgs, t.files) }
            }
            "note" -> items.add(Item.Note(k(), o.optString("text"), o.optString("lvl")))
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
            "result" -> { canClose = o.optBoolean("canClose"); if (o.has("fin")) applyFin(o.optJSONObject("fin")); for (i in items.indices) { val t = items[i]; if (t is Item.Tool && !t.done) items[i] = Item.Tool(t.key, t.id, t.name, t.sum, t.out, t.err, true, t.subs, t.imgs, t.files) } }
            "recap" -> recapTick++
            "slash" -> { val a = o.optJSONArray("list"); if (a != null) slash = List(a.length()) { val x = a.getJSONObject(it); Slash(x.optString("n"), x.optString("d"), x.optInt("t") == 1) }.filter { it.n.isNotBlank() } }
        }
    }

    /** echo local immediat (0 ms) a l'envoi ou clic bouton rapide : remplace en place quand le serveur renvoie le vrai evenement user */
    fun echoUser(text: String, nimg: Int): String {
        val key = "local-" + System.currentTimeMillis() + "-" + (seq++)
        if (!replaying) {
            flushAi()
            items.add(Item.User(key, text, nimg, System.currentTimeMillis()))
            canClose = false; clearFin(); working = true; status = "Envoi à $ai…"; lastActAt = System.currentTimeMillis()
        }
        return key
    }
    fun removeLocal(key: String) {
        val i = items.indexOfLast { it.key == key }
        if (i >= 0) items.removeAt(i)
    }

    // ---- gestes ----
    suspend fun send(text: String, queue: Boolean, images: List<String> = emptyList()): JSONObject {
        val b = JSONObject().put("text", text).put("queue", queue)
        if (images.isNotEmpty()) b.put("images", JSONArray(images.map { JSONObject().put("type", "image/jpeg").put("data", it) }))
        return Sessions.op("/api/send", id, b)
    }
    suspend fun answer(reqId: String, decision: String, message: String? = null, answers: Map<String, String>? = null) {
        val b = JSONObject().put("reqId", reqId).put("decision", decision)
        if (message != null) b.put("message", message)
        if (answers != null) b.put("answers", JSONObject(answers))
        Sessions.op("/api/perm", id, b)
    }
    suspend fun interrupt() = Sessions.op("/api/interrupt", id)
}
