package me.icall.klonidesk.ui

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import me.icall.klonidesk.Net
import me.icall.klonidesk.Sessions
import org.json.JSONObject

/**
 * Demandes qui attendent l’utilisateur dans l'appli (26/11/2026), comme dans la page :
 *  - « Commande a autoriser » (serveur src/39-commande-autorisee.js) : explication d'abord, commande exacte dessous, rouge si elle
 *    supprime ou publie ; RIEN ne tourne sans « Autoriser ». Le resultat arrive tout seul dans la session (pas besoin d'ecrire « fait »).
 *  - Phrase d'un coffre R2 / GPG (serveur src/30-saisie-secrete.js) : tapee ICI, jamais dans la conversation ; champ masque,
 *    sans suggestions du clavier ; la phrase part au serveur et n'est gardee qu'en memoire (lue une seule fois).
 * Prevenu par un flux tant que l'appli est affichee (la notification FCM fait ouvrir l'appli quand elle est fermee).
 */
@Composable
fun Approvals() {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var cmd by remember { mutableStateOf<JSONObject?>(null) }
    var pin by remember { mutableStateOf<JSONObject?>(null) }
    var busy by remember { mutableStateOf(false) }
    suspend fun pull() {
        if (busy) return
        cmd = try { Net.getJson("/api/cmdok/pending").optJSONArray("list")?.optJSONObject(0) } catch (e: CancellationException) { throw e } catch (e: Exception) { cmd }
        pin = try { Net.getJson("/api/pin/pending").optJSONArray("list")?.optJSONObject(0) } catch (e: CancellationException) { throw e } catch (e: Exception) { pin }
    }
    LaunchedEffect(Unit) {
        // 24/12 : un seul flux, comme la page, qui ne parle qu'au changement (avant : 2 requetes toutes les 2,5 s, meme ecran eteint) ; coupe des que l'appli quitte l'ecran
        Sessions.fgFlow.collectLatest { shown ->
            while (shown) {
                try { Net.sse("/api/pend") { withContext(Dispatchers.Main) { pull() } } } catch (e: CancellationException) { throw e } catch (e: Exception) { /* coupure : on reessaie */ }
                delay(4000); pull()
            }
        }
    }
    fun answer(path: String, body: JSONObject, ok: String) {
        if (busy) return
        busy = true
        scope.launch {
            try { Net.post(path, body); if (ok.isNotEmpty()) Toast.makeText(ctx, ok, Toast.LENGTH_SHORT).show() }
            catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e, "Échec : ") }
            cmd = null; pin = null; busy = false; pull() // la demande suivante, arrivee pendant l'envoi de celle-ci
        }
    }

    val p = pin
    if (p != null) {
        var value by remember(p.optString("id")) { mutableStateOf("") }
        val id = p.optString("id")
        AlertDialog(onDismissRequest = {}, containerColor = Kc.card,
            title = { Text("🔒  Mot de passe", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Kc.ink) },
            text = {
                Column {
                    Text("Veuillez entrer le mot de passe.", fontSize = 14.sp, color = Kc.mute)
                    if (p.optString("error").isNotBlank()) Text("Mot de passe incorrect, réessayez.", fontSize = 13.sp, color = Kc.err, modifier = Modifier.padding(top = 6.dp))
                    OutlinedTextField(value, { value = it }, singleLine = true, visualTransformation = PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
                        modifier = Modifier.fillMaxWidth().padding(top = 10.dp))
                }
            },
            confirmButton = { TextButton(onClick = { if (value.isNotEmpty()) answer("/api/pin/answer", JSONObject().put("id", id).put("value", value), "Mot de passe envoyé"); value = "" }) { Text("Valider", color = Kc.clay, fontWeight = FontWeight.Bold) } },
            dismissButton = { TextButton(onClick = { answer("/api/pin/answer", JSONObject().put("id", id).put("cancel", true), ""); value = "" }) { Text("Annuler", color = Kc.mute) } })
        return
    }
    val c = cmd ?: return
    val id = c.optString("id")
    AlertDialog(onDismissRequest = {}, containerColor = Kc.card,
        title = { Text("🛡️  Commande à autoriser", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Kc.ink) },
        text = {
            Column(Modifier.heightIn(max = 460.dp).verticalScroll(rememberScrollState())) {
                if (c.optString("stitle").isNotBlank()) Text("Session « " + c.optString("stitle") + " »", fontSize = 12.sp, color = Kc.mute, modifier = Modifier.padding(bottom = 6.dp))
                Text(c.optString("why"), fontSize = 15.sp, color = Kc.ink, lineHeight = 21.sp)
                if (c.optBoolean("danger")) Text("⛔ Attention : cette commande supprime ou publie quelque chose.", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Kc.err, modifier = Modifier.padding(top = 8.dp))
                Text(c.optString("cmd"), fontSize = 11.5.sp, fontFamily = FontFamily.Monospace, color = Kc.mute, lineHeight = 16.sp,
                    modifier = Modifier.padding(top = 10.dp).fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(10.dp)).padding(10.dp))
            }
        },
        confirmButton = { TextButton(onClick = { answer("/api/cmdok/answer", JSONObject().put("id", id).put("ok", true), "Commande lancée") }) { Text("Autoriser", color = Kc.clay, fontWeight = FontWeight.Bold) } },
        dismissButton = { TextButton(onClick = { answer("/api/cmdok/answer", JSONObject().put("id", id).put("ok", false), "Commande refusée") }) { Text("Refuser", color = Kc.mute) } })
}
