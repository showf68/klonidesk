package me.icall.klonidesk

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Notifications poussees par le serveur (Firebase Cloud Messaging, projet Google icall).
 * Le serveur envoie un message DATA (kind = wait | done | hello | test) ; l'appli fabrique la notification avec ses boutons.
 * Des qu'un premier message est REELLEMENT arrive (« hello » envoye a l'enregistrement), la veille (connexion ouverte en
 * permanence) n'est plus necessaire : WatchService s'arrete. Rien recu = la veille reste le canal.
 */
class Push : FirebaseMessagingService() {
    override fun onNewToken(token: String) { Store.init(this); Push.register(this, token) }

    override fun onMessageReceived(m: RemoteMessage) {
        Store.init(this)
        val d = m.data
        val wasLive = Store.fcmLive
        Store.fcmAt = System.currentTimeMillis()
        // 1er message (ou retour apres un silence de 8 h) : la veille n'est plus necessaire
        if (!wasLive) WatchService.sync(this)
        when (d["kind"]) {
            "hello" -> {}
            // 12/12 : Klonimus demande a piloter l'appli (tester un ecran) : meme petite demande que la mise a jour, rien sans « Autoriser »
            "remote" -> if (Store.token != null) Authz.ask(this, AuthzReq("remote", d["minutes"]?.toIntOrNull() ?: 30, 0, "Pilotage à distance", "Klonimus veut voir et toucher KloniDesk (et rien d'autre) pendant " + (d["minutes"] ?: "30") + " min pour tester. " + d["why"].orEmpty() + " Autoriser ?"))
            "update" -> if (Store.token != null) Authz.ask(this, AuthzReq("update", 0, d["code"]?.toIntOrNull() ?: 0, "Nouvelle version de KloniDesk " + d["name"].orEmpty(), "Autoriser la mise à jour maintenant ? Elle se télécharge et s'installe toute seule (environ une minute)."))
            else -> if (Store.watch && Store.token != null) Sessions.pushed(this, d)
        }
    }

    companion object {
        private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

        /** Firebase initialise a la main (pas de google-services.json dans l'appli) ; false = pas de cle, pas de FCM */
        fun init(c: Context): Boolean {
            if (BuildConfig.FB_API_KEY.isBlank()) return false
            return try {
                if (FirebaseApp.getApps(c).isEmpty()) FirebaseApp.initializeApp(c, FirebaseOptions.Builder()
                    .setApplicationId(BuildConfig.FB_APP_ID).setApiKey(BuildConfig.FB_API_KEY)
                    .setProjectId(BuildConfig.FB_PROJECT_ID).setGcmSenderId(BuildConfig.FB_SENDER_ID).build())
                true
            } catch (e: Exception) { false }
        }

        /** Apres connexion et a chaque demarrage : donne le jeton FCM au serveur */
        fun start(c: Context) {
            if (Store.token == null || !init(c)) return
            try { FirebaseMessaging.getInstance().token.addOnSuccessListener { t -> if (!t.isNullOrBlank()) register(c, t) } } catch (e: Exception) { /* pas de services Google */ }
        }

        fun register(c: Context, token: String) {
            if (Store.token == null) return
            scope.launch {
                try {
                    Net.post("/api/app/fcm", JSONObject().put("token", token))
                    // preuve de bout en bout : le serveur renvoie un « hello » silencieux par Google
                    if (!Store.fcmLive) Net.post("/api/app/fcm-test", JSONObject().put("silent", true))
                } catch (e: Exception) { /* hors ligne : on reessaiera au prochain demarrage */ }
            }
        }
    }
}
