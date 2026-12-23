package me.icall.klonidesk.ui

import android.app.Activity
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import me.icall.klonidesk.BuildConfig
import me.icall.klonidesk.GoogleAuth
import me.icall.klonidesk.Net
import me.icall.klonidesk.R
import me.icall.klonidesk.Servers
import me.icall.klonidesk.Store
import org.json.JSONObject

/**
 * Connexion :
 *  - Edition avec Google (BuildConfig.GOOGLE_WEB_CLIENT_ID rempli) : le bouton Google SEUL, aucun champ de code (ordre du 23/12).
 *    Le code ne reapparait que sur demande (« Utiliser un code »), et seulement pour une machine qui n'est pas le serveur par defaut.
 *  - Edition open source (defaut) : adresse du serveur + code d'appairage a usage unique, ou lien klonidesk://pair?... colle directement.
 *  - adding = true : « Ajouter une machine », par-dessus la connexion en cours, avec Annuler / Retour.
 */
@Composable
fun LoginScreen(activity: Activity, adding: Boolean = false, done: () -> Unit) {
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf("") }
    var urlInput by remember { mutableStateOf(if (adding) "" else Store.server) }
    var codeInput by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    val hasGoogle = !adding && BuildConfig.GOOGLE_WEB_CLIENT_ID.isNotBlank() && Store.server.isNotBlank()
    val otherServer = Store.server.trimEnd('/') != BuildConfig.SERVER_URL.trimEnd('/')
    var codeOpen by remember { mutableStateOf(false) }
    val showCode = !hasGoogle || codeOpen
    val saved = remember { Servers.list() }

    suspend fun finishGoogle(idToken: String) {
        try {
            val r = Net.post("/api/app/login", JSONObject().put("idToken", idToken).put("device", GoogleAuth.deviceName()))
            Store.token = r.getString("token"); Store.email = r.optString("email")
            Store.addSavedServer(Store.serverName, Store.server)
            me.icall.klonidesk.BgSync.soon() // tout de suite une copie sur le telephone : au demarrage il n'y avait pas encore de jeton
            done()
        } catch (e: Exception) { err = e.message ?: "erreur" }
        busy = false
    }

    fun applyPairLink(raw: String): Boolean {
        val s = raw.trim()
        if (!s.startsWith("klonidesk://pair")) return false
        return try {
            val u = Uri.parse(s)
            u.getQueryParameter("u")?.let { urlInput = it }
            u.getQueryParameter("c")?.let { codeInput = it }
            true
        } catch (e: Exception) { false }
    }

    fun pairWithCode() {
        applyPairLink(codeInput)
        applyPairLink(urlInput)
        val u = urlInput.trim().trimEnd('/')
        val c = codeInput.trim()
        if (!u.startsWith("http://") && !u.startsWith("https://")) { err = "Adresse invalide (ex. https://... ou http://192.168.1.10:47999)"; return }
        if (c.length < 6) { err = "Saisissez le code d’appairage (KloniDesk > Paramètres > Code téléphone)"; return }
        busy = true; err = ""
        scope.launch {
            try {
                val r = Net.postAt(u, "/api/app/pair-claim", JSONObject().put("code", c).put("device", GoogleAuth.deviceName()).put("kind", "app"))
                val srvName = r.optString("server").ifBlank { u.removePrefix("https://").removePrefix("http://").substringBefore('/') }
                Store.server = u
                Store.serverName = srvName
                Store.machineId = ""
                Store.machineName = ""
                Store.token = r.getString("token")
                Store.email = ""
                Store.addSavedServer(srvName, u)
                me.icall.klonidesk.BgSync.soon()
                if (adding) Servers.switchTo(activity, u, srvName) else done()
            } catch (e: Exception) { err = e.message ?: "échec de l’appairage" }
            busy = false
        }
    }

    BackHandler(enabled = adding) { done() }

    val chooser = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        val acc = GoogleAuth.accountFromResult(res.data)
        if (acc == null) { busy = false; return@rememberLauncherForActivityResult }
        scope.launch { try { finishGoogle(GoogleAuth.accountIdToken(activity, acc)) } catch (e: Exception) { err = "Google : " + (e.message ?: "refus"); busy = false } }
    }
    fun startGoogle(fallback: Boolean) {
        busy = true; err = ""
        if (fallback || !GoogleAuth.hasPlayStore(activity)) { chooser.launch(GoogleAuth.chooseAccountIntent()); return }
        scope.launch {
            try { finishGoogle(GoogleAuth.credentialManagerIdToken(activity)) }
            catch (e: androidx.credentials.exceptions.GetCredentialCancellationException) { busy = false }
            catch (e: Exception) { chooser.launch(GoogleAuth.chooseAccountIntent()) }
        }
    }

    Column(
        Modifier.fillMaxSize().background(Kc.bg).verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        if (!adding) { // « Ajouter une machine » : pas de logo, sinon « Annuler » sort d'un ecran 480x640 (M5S)
            Image(painterResource(R.drawable.logo), null, Modifier.size(84.dp))
            Spacer(Modifier.height(10.dp))
            Text("KloniDesk", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
            Text("Pilotez vos sessions Claude, Codex et Gemini", fontSize = 13.5.sp, color = Kc.mute, textAlign = TextAlign.Center)
            Spacer(Modifier.height(22.dp))
        }

        if (hasGoogle) {
            if (busy) CircularProgressIndicator(color = Kc.blue)
            else {
                Button(onClick = { startGoogle(false) }, modifier = Modifier.fillMaxWidth()) { Text("Se connecter avec Google") }
                TextButton(onClick = { startGoogle(true) }) { Text("Choisir un autre compte du téléphone", fontSize = 12.sp) }
            }
            if (otherServer && !codeOpen) TextButton(onClick = { codeOpen = true }) { Text("Utiliser un code d’appairage", fontSize = 12.sp, color = Kc.mute) }
            if (showCode) { Spacer(Modifier.height(12.dp)); HorizontalDivider(); Spacer(Modifier.height(12.dp)) }
        }

        if (showCode) {
            Text(if (adding) "Ajouter une machine" else "Connexion par code (serveur local ou Cloud)", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink)
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = urlInput,
                onValueChange = { if (!applyPairLink(it)) urlInput = it },
                label = { Text("Adresse du serveur (ou lien klonidesk://pair…)") },
                placeholder = { Text("https://... ou http://192.168.1.x:47999") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = codeInput,
                onValueChange = { if (!applyPairLink(it)) codeInput = it },
                label = { Text("Code d’appairage (Paramètres > Code téléphone)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(12.dp))
            if (busy && !hasGoogle) CircularProgressIndicator(color = Kc.blue)
            else Button(onClick = { pairWithCode() }, modifier = Modifier.fillMaxWidth()) { Text("Appairer cet appareil") }
        }
        if (adding) TextButton(onClick = { done() }) { Text("Annuler") }

        if (err.isNotEmpty()) {
            Spacer(Modifier.height(14.dp))
            Text(err, color = Kc.err, fontSize = 13.sp, textAlign = TextAlign.Center)
        }

        if (saved.isNotEmpty()) {
            Spacer(Modifier.height(18.dp))
            Text("Mes autres serveurs", fontSize = 12.sp, color = Kc.mute)
            Spacer(Modifier.height(6.dp))
            for ((name, url) in saved) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
                    OutlinedButton(onClick = { Servers.switchTo(activity, url, name) }, modifier = Modifier.fillMaxWidth()) {
                        Text(name + " · " + url.removePrefix("https://").removePrefix("http://"), fontSize = 12.sp)
                    }
                }
                Spacer(Modifier.height(6.dp))
            }
        }
    }
}
