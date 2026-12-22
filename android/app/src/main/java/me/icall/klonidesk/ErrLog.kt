package me.icall.klonidesk

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * JOURNAL DE TOUTES LES ERREURS (22/12, « je veux que tout ca soit journalise, toutes les erreurs »).
 * Une petite erreur affichee trois secondes ne laissait aucune trace. Chaque requete refusee, message d'erreur affiche, geste non parti et
 * plantage est ecrit ici (sur le telephone, donc aussi sans reseau), puis envoye au serveur : src/62-journal-erreurs.js, lu par
 * tools/erreurs.js. Les repetitions deviennent un compteur. Jamais de contenu : ou, quoi, combien.
 */
object ErrLog {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val list = LinkedHashMap<String, JSONObject>()
    private var file: File? = null
    private var saver: Job? = null
    private var sender: Job? = null
    /** ecran affiche (rempli par MainActivity et Home) */
    @Volatile var screen = ""

    fun init(c: Context) {
        val f = File(c.filesDir, "erreurs.json"); file = f
        try { val a = JSONArray(f.readText()); synchronized(list) { for (i in 0 until a.length()) { val o = a.getJSONObject(i); list[keyOf(o)] = o } } } catch (e: Exception) { /* aucune */ }
        val before = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            try { add("PLANTAGE " + screen, e.toString() + "\n" + e.stackTraceToString().take(1400), 0, true); saveNow() } catch (x: Throwable) { /* rien de plus a faire */ }
            before?.uncaughtException(t, e)
        }
        if (synchronized(list) { list.isNotEmpty() }) flush(8000)
    }
    private fun keyOf(o: JSONObject) = o.optString("where") + "|" + o.optInt("code") + "|" + o.optString("msg").replace(Regex("\\d+"), "#").take(160)

    fun note(where: String, e: Throwable) {
        if (e is kotlinx.coroutines.CancellationException || e is OfflineException && !NetState.hasNet) return // ecran quitte, ou avion : prevu
        val odd = e !is OfflineException && e !is HttpException && e !is ReloginException && e.message?.length ?: 0 < 200
        add(where, (if (odd) e.javaClass.simpleName + " : " else "") + (e.message ?: e.toString()) + (if (odd) " @ " + e.stackTrace.firstOrNull { it.className.startsWith("me.icall") }?.let { (it.fileName ?: it.className) + ":" + it.lineNumber }.orEmpty() else ""), (e as? HttpException)?.code ?: 0)
    }
    fun note(where: String, msg: String, code: Int = 0) = add(where, msg, code)

    private fun add(where: String, msg: String, code: Int, stack: Boolean = false) {
        val o = JSONObject().put("at", System.currentTimeMillis()).put("where", where.take(120)).put("msg", msg.take(if (stack) 1500 else 300)).put("code", code).put("n", 1)
            .put("net", if (!NetState.hasNet) "hors ligne" else if (NetState.weak) "faible" else "")
        if (stack) o.put("stack", true)
        synchronized(list) {
            val k = keyOf(o); val old = list[k]
            if (old != null) old.put("n", old.optInt("n", 1) + 1).put("at", o.getLong("at"))
            else { list[k] = o; while (list.size > 200) list.remove(list.keys.first()) }
        }
        if (saver?.isActive != true) saver = scope.launch { delay(800); saveNow() }
        flush(6000)
    }
    private fun saveNow() {
        val f = file ?: return
        val s = synchronized(list) { JSONArray(list.values.toList()).toString() }
        try { val t = File(f.path + ".tmp"); t.writeText(s); t.renameTo(f) } catch (e: Exception) { /* plus de place */ }
    }

    /** part tout seul ; echec = reste sur le telephone jusqu'au prochain retour du reseau */
    fun flush(waitMs: Long = 0) {
        if (sender?.isActive == true) return
        sender = scope.launch {
            delay(waitMs)
            // le serveur qui repond mal est justement le moment ou l'on a des erreurs : quelques nouveaux essais, de plus en plus espaces
            for (essai in 1..4) { if (send()) return@launch; delay(20_000L * essai) }
        }
    }
    /** faux = a retenter ; vrai = parti, ou rien a faire */
    private suspend fun send(): Boolean {
        if (Store.token == null || !NetState.hasNet) return true // au retour du reseau : NetState.wake
        val batch = synchronized(list) { list.entries.map { it.key to it.value.optInt("n", 1) } }
        if (batch.isEmpty()) return true
        val items = synchronized(list) { JSONArray(batch.mapNotNull { list[it.first]?.let { o -> JSONObject(o.toString()) } }) }
        return try {
            Net.postWire("/api/errlog", JSONObject().put("ver", BuildConfig.VERSION_NAME).put("dev", android.os.Build.MODEL).put("items", items), direct = true, timeoutMs = 15000)
            synchronized(list) { for ((k, n) in batch) { val o = list[k] ?: continue; val left = o.optInt("n", 1) - n; if (left <= 0) list.remove(k) else o.put("n", left) } }
            saveNow()
            true
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { false }
    }
}
