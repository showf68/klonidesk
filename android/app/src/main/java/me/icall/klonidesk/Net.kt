package me.icall.klonidesk

import kotlinx.coroutines.Dispatchers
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
class HttpException(val code: Int, msg: String) : Exception(msg)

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
        c.connectTimeout = 15000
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
        if (code == 401 && s.contains("relogin")) throw ReloginException()
        if (code >= 400) {
            val msg = try { JSONObject(s).optString("error", s) } catch (e: Exception) { s.take(200) }
            throw HttpException(code, if (msg.isBlank()) "erreur $code" else msg)
        }
        return s
    }

    suspend fun get(path: String, timeoutMs: Int = 30000): String = withContext(Dispatchers.IO) {
        val c = open(path, "GET", timeoutMs)
        try { read(c) } finally { c.disconnect() }
    }

    suspend fun post(path: String, body: JSONObject, direct: Boolean = false): JSONObject = withContext(Dispatchers.IO) {
        val c = open(path, "POST", 30000, direct = direct)
        try {
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val s = read(c)
            if (s.isBlank()) JSONObject() else JSONObject(s)
        } finally { c.disconnect() }
    }

    /** Requete directe au serveur courant (ignore le pont machineId, ex. /api/machines). */
    suspend fun getJsonDirect(path: String, timeoutMs: Int = 15000): JSONObject = withContext(Dispatchers.IO) {
        val c = open(path, "GET", timeoutMs, direct = true)
        try { JSONObject(read(c)) } finally { c.disconnect() }
    }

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
     * Flux SSE (une ligne « data: » par evenement). Rend la main quand le flux se coupe ; l'appelant reconnecte.
     * Le serveur envoie « : ping » toutes les 20 s : sans rien pendant 70 s, on considere le flux mort.
     */
    suspend fun sse(path: String, onData: suspend (String) -> Unit) = withContext(Dispatchers.IO) {
        val c = open(path, "GET", 70000)
        c.setRequestProperty("Accept", "text/event-stream")
        coroutineScope {
            // readLine() bloque : quitter l'ecran (annulation) coupe la connexion, ce qui le debloque
            val guard = launch { try { awaitCancellation() } finally { try { c.disconnect() } catch (e: Exception) { } } }
            try {
                val code = c.responseCode
                if (code != 200) { read(c); return@coroutineScope }
                val r = BufferedReader(InputStreamReader(c.inputStream, Charsets.UTF_8))
                val buf = StringBuilder()
                while (isActive) {
                    val line = r.readLine() ?: break
                    if (line.startsWith("data: ")) buf.append(line, 6, line.length)
                    else if (line.isEmpty() && buf.isNotEmpty()) { val d = buf.toString(); buf.setLength(0); onData(d) }
                }
            } finally { guard.cancel(); c.disconnect() }
        }
    }

    /** POST avec reponse SSE en flux (Side Chat /api/side/ask). */
    suspend fun postSse(path: String, body: JSONObject, onData: suspend (String) -> Unit) = withContext(Dispatchers.IO) {
        val c = open(path, "POST", 95000)
        c.doOutput = true
        c.setRequestProperty("Content-Type", "application/json; charset=utf-8")
        c.setRequestProperty("Accept", "text/event-stream")
        coroutineScope {
            val guard = launch { try { awaitCancellation() } finally { try { c.disconnect() } catch (e: Exception) { } } }
            try {
                c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
                val code = c.responseCode
                if (code != 200) { read(c); return@coroutineScope }
                val r = BufferedReader(InputStreamReader(c.inputStream, Charsets.UTF_8))
                val buf = StringBuilder()
                while (isActive) {
                    val line = r.readLine() ?: break
                    if (line.startsWith("data: ")) buf.append(line, 6, line.length)
                    else if (line.isEmpty() && buf.isNotEmpty()) { val d = buf.toString(); buf.setLength(0); onData(d) }
                }
            } finally { guard.cancel(); c.disconnect() }
        }
    }
}
