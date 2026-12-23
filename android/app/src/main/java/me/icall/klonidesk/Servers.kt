package me.icall.klonidesk

import android.app.Activity
import android.content.Context
import android.content.Intent
import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONArray

data class BridgedMachine(val id: String, val name: String, val os: String, val sessions: Int, val working: Int, val waiting: Int)

/** Gestion multi-machines (Option A) : serveurs directs (LAN/Tailscale/Cloud) + PC locaux relies par pont WebSocket au Cloud. */
object Servers {
    /** Autres serveurs directs connus (savedServers + peers du serveur courant), sans le courant. */
    fun list(): List<Pair<String, String>> {
        val seen = LinkedHashMap<String, String>()
        val cur = Store.server.trimEnd('/')
        for (raw in listOf(Store.savedServers, Store.peers)) {
            try {
                val a = JSONArray(raw)
                for (i in 0 until a.length()) {
                    val o = a.optJSONObject(i) ?: continue
                    val u = o.optString("url").trim().trimEnd('/')
                    if ((u.startsWith("https://") || u.startsWith("http://")) && u != cur && !seen.containsKey(u)) {
                        seen[u] = o.optString("name").ifBlank { u.removePrefix("https://").removePrefix("http://") }
                    }
                }
            } catch (e: Exception) { /* ignore */ }
        }
        // le serveur par defaut reste toujours proposable, meme absent de la liste enregistree
        val def = me.icall.klonidesk.BuildConfig.SERVER_URL.trimEnd('/')
        if (def.isNotBlank() && def != cur && !seen.containsKey(def)) seen[def] = "Serveur principal"
        return seen.entries.map { it.value to it.key }
    }

    /** Liste les PC locaux connectes en pont WebSocket sur le serveur Cloud courant (GET /api/machines). */
    suspend fun fetchBridged(): List<BridgedMachine> = try {
        val j = Net.getJsonDirect("/api/machines")
        val arr = j.optJSONArray("machines") ?: JSONArray()
        (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val sum = o.optJSONObject("summary")
            BridgedMachine(
                id = o.optString("id"),
                name = o.optString("name", "PC"),
                os = o.optString("os", ""),
                sessions = sum?.optInt("sessions", 0) ?: 0,
                working = sum?.optInt("working", 0) ?: 0,
                waiting = sum?.optInt("waiting", 0) ?: 0,
            )
        }.filter { it.id.isNotBlank() }
    } catch (e: Exception) { emptyList() }

    private fun restart(c: Context) {
        adding.value = false
        Chats.clear()
        Sessions.reset()
        WatchService.sync(c)
        val i = Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        c.startActivity(i)
        (c as? Activity)?.finish()
    }

    fun switchTo(c: Context, url: String, name: String) {
        Store.server = url
        Store.machineId = ""
        Store.machineName = ""
        if (name.isNotBlank()) Store.serverName = name
        restart(c)
    }

    /** Bascule sur un PC local relie par pont WebSocket (ou machineId="" pour revenir sur le serveur Cloud). */
    fun switchToMachine(c: Context, machineId: String, machineName: String) {
        Store.machineId = machineId
        Store.machineName = machineName
        restart(c)
    }

    /** Ecran « Ajouter une machine » ouvert par-dessus la connexion en cours (en memoire seulement : Retour ou relance = on retrouve son serveur). */
    val adding = MutableStateFlow(false)
    /** ⛔ Ne jamais vider Store.server ici : la connexion en cours reste intacte tant que la nouvelle machine n'a pas repondu. */
    fun addMachine() {
        if (Store.server.isNotBlank()) Store.addSavedServer(Store.serverName, Store.server)
        adding.value = true
    }
}
