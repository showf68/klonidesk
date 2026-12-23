package me.icall.klonidesk

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.io.File
import java.security.MessageDigest

/** Aucune reponse du serveur (avion, tunnel, portail wifi...) : jamais un refus du serveur. Message lisible a la place de « Unable to resolve host ». */
class OfflineException(msg: String = "Pas de réseau") : java.io.IOException(msg)

/**
 * Etat du reseau (22/12). Deux sources : Android (y a-t-il un reseau ?) et nos propres requetes (le serveur repond-il vraiment ?).
 * Un wifi d'avion ou d'hotel est « connecte » sans rien laisser passer : seules les requetes le disent.
 */
object NetState {
    private var cm: ConnectivityManager? = null
    @Volatile private var fails = 0
    @Volatile private var lastFail = 0L
    private val _online = MutableStateFlow(true)
    /** faux = on travaille sur la copie du telephone */
    val online: StateFlow<Boolean> = _online
    val hasNet: Boolean get() = try { cm?.activeNetwork != null } catch (e: Exception) { true }
    /** le reseau existe mais repond mal : on n'attend pas 30 s avant de montrer la copie gardee */
    val weak: Boolean get() {
        if (lastFail > 0 && System.currentTimeMillis() - lastFail < 60_000) return true
        val c = try { cm?.getNetworkCapabilities(cm?.activeNetwork) } catch (e: Exception) { null } ?: return false
        return c.linkDownstreamBandwidthKbps in 1..200
    }

    fun init(ctx: Context) {
        val m = ctx.applicationContext.getSystemService(ConnectivityManager::class.java) ?: return
        cm = m
        try {
            val req = NetworkRequest.Builder().removeCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN).build()
            m.registerNetworkCallback(req, object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) { fails = 0; lastFail = 0; publish(); wake() }
                override fun onLost(network: Network) { publish() }
            })
        } catch (e: Exception) { /* ROM qui refuse : les requetes suffisent */ }
        publish()
    }
    private fun publish() { _online.value = hasNet && fails < 2 }
    fun ok() { if (fails > 0 || !_online.value) { fails = 0; lastFail = 0; _online.value = true; wake() } }
    fun fail() { fails++; lastFail = System.currentTimeMillis(); publish() }
    /** le reseau revient : les flux se rouvrent et la file repart TOUT DE SUITE, sans attendre la fin de leur pause (jusqu'a 30 s avant) */
    fun wake() { Sessions.wake(); Chats.wake(); Outbox.kick(); ErrLog.flush(1500); BgSync.soon() }
}

/**
 * Derniere reponse connue de chaque lecture, sur le telephone. Sans reseau, tous les ecrans se remplissent avec elle.
 * Dossier prive de l'appli (filesDir : Android ne le vide pas quand la place manque, contrairement au cache).
 */
object NetCache {
    private const val MAX_FILE = 4_000_000
    private const val MAX_TOTAL = 90_000_000L
    private var dir: File? = null
    @Volatile private var writes = 0
    /** lectures utiles hors ligne. Absent d'ici = jamais garde (demandes d'accord, codes, pilotage, mises a jour, recherches...) */
    private val KEEP = setOf(
        "/api/mails", "/api/mail", "/api/mail/att", "/api/mail/boxes", "/api/mail/copy", "/api/accounts", "/api/status", "/api/recap", "/api/mem", "/api/mem/procs",
        "/api/order", "/api/meta", "/api/settings", "/api/taches", "/api/costs", "/api/costs-kind", "/api/conso-days", "/api/clok/costs",
        "/api/clok/sessions", "/api/clok/amp", "/api/fleet", "/api/side", "/api/changes", "/api/sante", "/api/history", "/api/live",
        "/api/session-text", "/api/quota-share", "/api/app/me", "/api/machines", "/api/agents", "/api/dirs", "/api/dir", "/api/reglages/get", "/api/codex-usage",
    )
    private val DROP = Regex("[?&](fresh|force|noimg|only|html)=[^&]*")
    fun init(c: Context) { dir = File(c.filesDir, "netcache").apply { mkdirs() } }
    fun keeps(path: String) = path.substringBefore('?') in KEEP
    private fun key(path: String): String {
        val q = path.substringAfter('?', "")
        val p = if (q.isEmpty()) path else path.substringBefore('?') + ("&$q").replace(DROP, "")
        val d = MessageDigest.getInstance("SHA-1").digest((Store.server + "|" + Store.machineId + "|" + p).toByteArray())
        return d.joinToString("") { "%02x".format(it) }
    }
    private fun light(path: String) = path.contains("noimg=1")
    fun put(path: String, body: String) {
        val d = dir ?: return
        if (body.length > MAX_FILE) return
        try {
            val f = File(d, key(path) + if (light(path)) "-l" else ""); val tmp = File(d, f.name + ".tmp" + Thread.currentThread().id)
            tmp.writeText(body); if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f) }
            if (++writes % 60 == 0) prune()
        } catch (e: Exception) { /* plus de place : on garde l'ancienne */ }
    }
    /** un mail existe en deux copies (complete, ou prechargee sans images) : la plus recente gagne, elle seule a les derniers messages */
    private fun file(path: String): File? {
        val d = dir ?: return null; val k = key(path)
        return listOf(File(d, k), File(d, "$k-l")).filter { it.exists() }.maxByOrNull { it.lastModified() }
    }
    fun get(path: String): String? = try { file(path)?.readText() } catch (e: Exception) { null }
    fun at(path: String): Long = file(path)?.lastModified() ?: 0L
    private fun prune() {
        val l = dir?.listFiles()?.sortedByDescending { it.lastModified() } ?: return
        var sum = 0L
        for (f in l) { sum += f.length(); if (sum > MAX_TOTAL) f.delete() }
    }
    /** deconnexion volontaire : les mails et conversations gardes s'effacent (la file d'attente, elle, reste) */
    fun clear() { dir?.listFiles()?.forEach { it.delete() } }
}
