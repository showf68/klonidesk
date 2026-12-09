package me.icall.klonidesk

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.widget.Toast
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** Boutons des notifications : Oui / Non / un choix / « continue », envoyes au serveur sans ouvrir l'appli. */
class ActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Store.init(context)
        val id = intent.getStringExtra("id") ?: return
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            val msg = try {
                when (intent.getStringExtra("kind")) {
                    "allow", "deny" -> { Sessions.op("/api/perm", id, JSONObject().put("reqId", intent.getStringExtra("reqId")).put("decision", intent.getStringExtra("kind"))); if (intent.getStringExtra("kind") == "allow") "Accorde" else "Refuse" }
                    "answer" -> { val q = intent.getStringExtra("question") ?: ""; val l = intent.getStringExtra("label") ?: ""
                        Sessions.op("/api/perm", id, JSONObject().put("reqId", intent.getStringExtra("reqId")).put("decision", "allow").put("answers", JSONObject().put(q, l))); "Repondu : $l" }
                    "send" -> { Sessions.op("/api/send", id, JSONObject().put("text", intent.getStringExtra("text") ?: "continue").put("queue", true)); "Envoye" }
                    else -> null
                }
            } catch (e: Exception) { "Échec : " + (e.message ?: "reseau") }
            withContext(Dispatchers.Main) {
                context.getSystemService(NotificationManager::class.java).cancel(id.hashCode())
                if (msg != null) Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
            }
            pending.finish()
        }
    }
}
