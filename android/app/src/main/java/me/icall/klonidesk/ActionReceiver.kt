package me.icall.klonidesk

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.widget.Toast
import androidx.core.app.RemoteInput
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** Boutons des notifications : Autoriser / Refuser / choix / Repondre (RemoteInput) / Fermer / Continue, sans ouvrir l'appli. */
class ActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Store.init(context)
        val id = intent.getStringExtra("id") ?: return
        val replyTxt = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(KEY_REPLY)?.toString()?.trim().orEmpty()
        val kind = intent.getStringExtra("kind")
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            val msg = try {
                when (kind) {
                    "allow", "always", "deny" -> {
                        Sessions.op("/api/perm", id, JSONObject().put("reqId", intent.getStringExtra("reqId")).put("decision", kind))
                        if (kind == "deny") "Refusé" else "Autorisé"
                    }
                    "answer" -> {
                        val q = intent.getStringExtra("question") ?: ""
                        val l = intent.getStringExtra("label") ?: ""
                        Sessions.op("/api/perm", id, JSONObject().put("reqId", intent.getStringExtra("reqId")).put("decision", "allow").put("answers", JSONObject().put(q, l)))
                        "Répondu : $l"
                    }
                    "reply" -> {
                        if (replyTxt.isNotEmpty()) {
                            Sessions.op("/api/send", id, JSONObject().put("text", replyTxt).put("queue", true))
                            Store.addSentPrompt(replyTxt)
                            "Envoyé"
                        } else null
                    }
                    "close" -> {
                        Sessions.op("/api/close", id)
                        "Session fermée"
                    }
                    "send" -> {
                        Sessions.op("/api/send", id, JSONObject().put("text", intent.getStringExtra("text") ?: "continue").put("queue", true))
                        "Envoyé"
                    }
                    else -> null
                }
            } catch (e: Exception) { "Échec : " + (e.message ?: "réseau") }
            withContext(Dispatchers.Main) {
                Sessions.clearNotif(id, context)
                if (msg != null) Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
            }
            pending.finish()
        }
    }
    companion object {
        const val KEY_REPLY = "kloni_reply_text"
    }
}
