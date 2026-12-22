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
            var clearNotif = true
            val msg = try {
                when (kind) {
                    "allow", "always", "deny" -> {
                        said(Sessions.op("/api/perm", id, JSONObject().put("reqId", intent.getStringExtra("reqId")).put("decision", kind)), if (kind == "deny") "Refusé" else "Autorisé")
                    }
                    "answer" -> {
                        val q = intent.getStringExtra("question") ?: ""
                        val l = intent.getStringExtra("label") ?: ""
                        said(Sessions.op("/api/perm", id, JSONObject().put("reqId", intent.getStringExtra("reqId")).put("decision", "allow").put("answers", JSONObject().put(q, l))), "Répondu : $l")
                    }
                    "reply" -> {
                        if (replyTxt.isNotEmpty()) {
                            Store.addSentPrompt(replyTxt)
                            said(Sessions.op("/api/send", id, JSONObject().put("text", replyTxt).put("queue", true)), "Envoyé")
                        } else null
                    }
                    "close" -> {
                        said(Sessions.op("/api/close", id), "Session fermée")
                    }
                    "send" -> {
                        said(Sessions.op("/api/send", id, JSONObject().put("text", intent.getStringExtra("text") ?: "continue").put("queue", true)), "Envoyé")
                    }
                    "amp_close" -> {
                        val tok = intent.getStringExtra("token").orEmpty()
                        if (tok.isNotBlank()) {
                            val r = Net.post("/api/clok/amp/decide", JSONObject().put("token", tok).put("choice", "silent_close").put("comment", "[Fermé depuis notification Android]"), direct = true)
                            if (r.optBoolean("ok")) "AMP fermé (CLOK ne répond pas)"
                            else { clearNotif = false; "Erreur fermeture AMP : " + r.optString("error", r.optString("message", "?")) }
                        } else null
                    }
                    else -> null
                }
            } catch (e: Exception) {
                ErrLog.note("notification · $kind", e)
                if (kind == "amp_close") clearNotif = false
                // refuse par le serveur : le texte n'est pas perdu, il attend dans la saisie de la session
                if (kind == "reply" && replyTxt.isNotEmpty()) Store.setDraft(id, VoiceHub.joinText(Store.draft(id), replyTxt))
                "Échec : " + (e.message ?: "réseau")
            }
            withContext(Dispatchers.Main) {
                if (clearNotif) Sessions.clearNotif(id, context)
                if (msg != null) Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
            }
            pending.finish()
        }
    }
    private fun said(r: JSONObject, done: String) = if (r.optBoolean("offline")) "Gardé : ça partira au retour du réseau" else done
    companion object {
        const val KEY_REPLY = "kloni_reply_text"
    }
}
