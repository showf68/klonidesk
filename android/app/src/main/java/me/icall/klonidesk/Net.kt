package me.icall.klonidesk

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL

/** Le serveur a oublie cet appareil (retire dans Parametres, ou jeton perdu) : retour a l'ecran de connexion. */
class ReloginException : Exception("reconnexion necessaire")
class HttpException(val code: Int, msg: String, /** refus ecrit par KloniDesk (JSON), pas par un intermediaire */ val ours: Boolean = true, val unsure: Boolean = false) : Exception(msg)

/**
 * Flux compresse lu EN DIRECT. ⛔ GZIPInputStream.available() rend toujours 1 (« il reste des donnees ») : InputStreamReader attendait alors
 * de remplir ses 8 Ko avant de livrer la derniere ligne -> la fin d'une reponse restait invisible jusqu'au message suivant (1.57.0 et 1.57.1).
 */
private class LiveGzip(s: java.io.InputStream) : java.util.zip.GZIPInputStream(s, 8192) { override fun available() = 0 }

/**
 * Acces au serveur KloniDesk (local LAN/Tailscale ou Cloud) sans bibliotheque : HttpURLConnection + org.json.
 * Supporte l'appairage natif X-Kloni-App (open source), les en-tetes Cloudflare Access optionnels, et le pont Option A (/api/m/<id>/...).
 */
object Net {
    private val DIRECT_APP_PATHS = setOf("/api/app/me", "/api/app/login", "/api/app/pair-claim", "/api/app/fcm", "/api/app/fcm-test", "/api/app/update", "/api/app/apk", "/api/app/devices")
    private fun resolvePath(path: String, direct: Boolean = false): String {
        val mid = if (direct) "" else Store.machineId
        if (mid.isBlank() || !path.startsWith("/api/") || path.startsWith("/api/m/")) return path
        val base = path.substringBefore('?')
        if (base in DIRECT_APP_PATHS || base.endsWith("-token")) return path
        return "/api/m/$mid$path"
    }
    private fun open(path: String, method: String, timeoutMs: Int, direct: Boolean = false): HttpURLConnection {
        val c = URL(Store.server + resolvePath(path, direct)).openConnection() as HttpURLConnection
        c.requestMethod = method
        c.connectTimeout = 10000
        c.readTimeout = timeoutMs
        if (BuildConfig.CF_CLIENT_ID.isNotEmpty() && BuildConfig.CF_CLIENT_SECRET.isNotEmpty()) {
            c.setRequestProperty("CF-Access-Client-Id", BuildConfig.CF_CLIENT_ID)
            c.setRequestProperty("CF-Access-Client-Secret", BuildConfig.CF_CLIENT_SECRET)
        }
        Store.token?.let { c.setRequestProperty("X-Kloni-App", it) }
        c.setRequestProperty("Accept-Charset", "utf-8")
        return c
    }

    private fun read(c: HttpURLConnection): String {
        val code = c.responseCode
        val s = (if (code >= 400) c.errorStream else c.inputStream)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
        val ours = s.startsWith("{") || s.startsWith("[")
        if (ours) NetState.ok()
        if (code == 401 && s.contains("relogin")) throw ReloginException()
        if (code >= 400) {
            val j = try { JSONObject(s) } catch (e: Exception) { null }
            val msg = if (j != null) j.optString("error", s) else "Serveur injoignable pour le moment (erreur $code)"
            throw HttpException(code, if (msg.isBlank()) "erreur $code" else msg, ours, j?.optBoolean("unsure") == true)
        }
        return s
    }

    /** Une panne de reseau devient un message lisible ; l'annulation d'un ecran quitte reste une annulation. */
    private inline fun <T> wire(f: () -> T): T = try { f() } catch (e: OfflineException) { throw e } catch (e: java.io.IOException) {
        NetState.fail()
        throw OfflineException(if (e is java.net.SocketTimeoutException) "Le réseau est trop lent" else "Pas de réseau")
    }

    /** toute requete qui echoue laisse une trace (ErrLog) : quel service, quel code, combien de fois. Jamais les parametres (identifiants, recherches). */
    private fun journal(verb: String, path: String, e: Exception) {
        val p = path.substringBefore('?'); if (p == "/api/errlog") return
        if (e is OfflineException && !NetState.hasNet) return // avion : prevu, pas une erreur
        ErrLog.note("$verb $p", e)
    }

    private suspend fun getWire(path: String, timeoutMs: Int, direct: Boolean): String = try { getWire0(path, timeoutMs, direct) } catch (e: Exception) { journal("GET", path, e); throw e }
    private suspend fun getWire0(path: String, timeoutMs: Int, direct: Boolean): String = withContext(Dispatchers.IO) {
        val keep = NetCache.keeps(path)
        val s = wire { val c = open(path, "GET", timeoutMs, direct); try { read(c) } finally { c.disconnect() } }
        if (keep) {
            // portail wifi (hotel, avion) : une page web a la place de notre reponse = pas de reseau, et surtout ne pas la garder
            if (!s.startsWith("{") && !s.startsWith("[")) { NetState.fail(); throw OfflineException("Le wifi demande une connexion dans le navigateur") }
            NetCache.put(path, s)
        }
        s
    }

    private val bg = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + Dispatchers.IO)
    /**
     * Lecture. Sans reseau : la copie gardee, tout de suite. Reseau qui repond mal : on lui laisse 4 s, puis la copie (la lecture
     * continue derriere et rafraichit la copie pour la fois suivante).
     */
    suspend fun get(path: String, timeoutMs: Int = 30000, direct: Boolean = false): String {
        if (!NetCache.keeps(path)) return getWire(path, timeoutMs, direct)
        if (!NetState.hasNet) withContext(Dispatchers.IO) { NetCache.get(path) }?.let { return it }
        try {
            if (NetState.weak && !path.contains("fresh=1") && !path.contains("force=1") && NetCache.at(path) > 0) {
                val run = bg.async { getWire(path, timeoutMs, direct) }
                return kotlinx.coroutines.withTimeoutOrNull(4000) { run.await() } ?: withContext(Dispatchers.IO) { NetCache.get(path) } ?: run.await()
            }
            return getWire(path, timeoutMs, direct)
        } catch (e: Exception) {
            val dead = e is OfflineException || (e is HttpException && !e.ours)
            if (dead) withContext(Dispatchers.IO) { NetCache.get(path) }?.let { return it }
            throw e
        }
    }

    /** derniere copie connue, sans reseau : a afficher en attendant la vraie reponse */
    suspend fun peek(path: String): JSONObject? = withContext(Dispatchers.IO) { try { NetCache.get(path)?.let { JSONObject(it) } } catch (e: Exception) { null } }

    /**
     * Envoi. Les gestes qui peuvent attendre (message, mail traite, fermeture...) passent par la file d'attente du telephone (Outbox) :
     * ecrits sur le disque d'abord, envoyes ensuite. Reponse { offline: true } = garde, partira tout seul.
     */
    suspend fun post(path: String, body: JSONObject, direct: Boolean = false): JSONObject =
        if (Outbox.takes(path, body)) Outbox.submit(path, body, direct) else postWire(path, body, direct)

    suspend fun postWire(path: String, body: JSONObject, direct: Boolean = false, timeoutMs: Int = 30000, machine: String? = null): JSONObject =
        try { postWire0(path, body, direct, timeoutMs, machine) } catch (e: Exception) { journal("POST", path, e); throw e }
    private suspend fun postWire0(path: String, body: JSONObject, direct: Boolean, timeoutMs: Int, machine: String?): JSONObject = withContext(Dispatchers.IO) {
        wire {
            val c = open(if (machine.isNullOrBlank() || direct) path else "/api/m/$machine$path", "POST", timeoutMs, direct = direct || machine != null)
            try {
                val bytes = body.toString().toByteArray(Charsets.UTF_8)
                c.doOutput = true
                c.setFixedLengthStreamingMode(bytes.size)
                c.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                c.outputStream.use { it.write(bytes) }
                val s = read(c)
                if (s.isBlank()) JSONObject() else try { JSONObject(s) } catch (e: org.json.JSONException) { throw OfflineException("Le wifi demande une connexion dans le navigateur") }
            } finally { c.disconnect() }
        }
    }

    /** Requete directe au serveur courant (ignore le pont machineId, ex. /api/machines). */
    suspend fun getJsonDirect(path: String, timeoutMs: Int = 15000): JSONObject = JSONObject(get(path, timeoutMs, direct = true))

    /** Appairage initial vers une URL arbitraire avant memorisation du serveur. */
    suspend fun postAt(baseUrl: String, path: String, body: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        val c = URL(baseUrl.trimEnd('/') + path).openConnection() as HttpURLConnection
        c.requestMethod = "POST"
        c.connectTimeout = 15000
        c.readTimeout = 20000
        if (BuildConfig.CF_CLIENT_ID.isNotEmpty() && BuildConfig.CF_CLIENT_SECRET.isNotEmpty()) {
            c.setRequestProperty("CF-Access-Client-Id", BuildConfig.CF_CLIENT_ID)
            c.setRequestProperty("CF-Access-Client-Secret", BuildConfig.CF_CLIENT_SECRET)
        }
        c.setRequestProperty("Accept-Charset", "utf-8")
        c.setRequestProperty("Content-Type", "application/json; charset=utf-8")
        c.doOutput = true
        try {
            c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val s = read(c)
            if (s.isBlank()) JSONObject() else JSONObject(s)
        } finally { c.disconnect() }
    }

    /** Lecteurs Android (son, video en streaming) : adresse complete + en-tetes d'authentification */
    fun url(path: String): String = Store.server + resolvePath(path)
    fun authHeaders(): Map<String, String> = buildMap {
        if (BuildConfig.CF_CLIENT_ID.isNotEmpty() && BuildConfig.CF_CLIENT_SECRET.isNotEmpty()) {
            put("CF-Access-Client-Id", BuildConfig.CF_CLIENT_ID); put("CF-Access-Client-Secret", BuildConfig.CF_CLIENT_SECRET)
        }
        Store.token?.let { put("X-Kloni-App", it) }
    }

    /** Flux brut (images MJPEG de SUPERCHROME) : connexion ouverte, a fermer par l'appelant. */
    fun openRaw(path: String): HttpURLConnection {
        val c = open(path, "GET", 70000)
        if (c.responseCode != 200) { read(c); throw HttpException(c.responseCode, "flux refuse") }
        return c
    }

    suspend fun getJson(path: String, timeoutMs: Int = 30000): JSONObject = JSONObject(get(path, timeoutMs))
    suspend fun getArray(path: String): JSONArray = JSONArray(get(path))

    /**
     * Lignes SSE -> evenements. ⛔ Un evenement NOMME (« event: ping ») n'est pas une donnee : jusqu'a la 1.56 le battement du serveur etait lu
     * comme une liste de sessions, echouait, et tout le flux se rouvrait toutes les 20 s (« deconnecte », liste entiere retelechargee).
     */
    private suspend fun kotlinx.coroutines.CoroutineScope.pump(r: BufferedReader, onData: suspend (String) -> Unit) {
        val buf = StringBuilder(); var named = false
        while (isActive) {
            val line = r.readLine() ?: break
            if (line.startsWith("data: ")) { if (!named) buf.append(line, 6, line.length) }
            else if (line.startsWith("event:")) named = line.substring(6).trim() != "message"
            else if (line.isEmpty()) { named = false; if (buf.isNotEmpty()) { val d = buf.toString(); buf.setLength(0); onData(d) } }
        }
    }

    /**
     * Flux SSE (une ligne « data: » par evenement). Rend la main quand le flux se coupe ; l'appelant reconnecte.
     * Le serveur envoie « : ping » toutes les 20 s : sans rien pendant 70 s, on considere le flux mort.
     */
    suspend fun sse(path: String, direct: Boolean = false, onData: suspend (String) -> Unit) = withContext(Dispatchers.IO) {
        val c = open(path, "GET", 70000, direct)
        c.setRequestProperty("Accept", "text/event-stream")
        coroutineScope {
            // readLine() bloque : quitter l'ecran (annulation) coupe la connexion, ce qui le debloque
            val guard = launch { try { awaitCancellation() } finally { try { c.disconnect() } catch (e: Exception) { } } }
            try {
                // sans reseau, c'est souvent ce flux qui le sait le premier (il reessaie tout seul)
                val code = try { c.responseCode } catch (e: java.io.IOException) { if (isActive) NetState.fail(); throw OfflineException() }
                if (code != 200) { read(c); return@coroutineScope }
                NetState.ok()
                // flux compresse par le serveur (~5 fois moins a telecharger a l'ouverture d'une longue session)
                val ins = if (c.getHeaderField("X-Kloni-Gz") == "1") LiveGzip(c.inputStream) else c.inputStream
                val r = BufferedReader(InputStreamReader(ins, Charsets.UTF_8))
                pump(r, onData)
            } finally { guard.cancel(); c.disconnect() }
        }
    }

    /** POST avec reponse SSE en flux (Side Chat /api/side/ask). */
    suspend fun postSse(path: String, body: JSONObject, onData: suspend (String) -> Unit) = withContext(Dispatchers.IO) {
        if (!NetState.hasNet) throw OfflineException()
        val c = open(path, "POST", 95000)
        c.doOutput = true
        c.setRequestProperty("Content-Type", "application/json; charset=utf-8")
        c.setRequestProperty("Accept", "text/event-stream")
        coroutineScope {
            val guard = launch { try { awaitCancellation() } finally { try { c.disconnect() } catch (e: Exception) { } } }
            try {
                val code = wire { c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }; c.responseCode }
                if (code != 200) { read(c); return@coroutineScope }
                val r = BufferedReader(InputStreamReader(c.inputStream, Charsets.UTF_8))
                pump(r, onData)
            } finally { guard.cancel(); c.disconnect() }
        }
    }
}
