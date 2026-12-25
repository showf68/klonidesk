package me.icall.klonidesk.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.launch
import me.icall.klonidesk.Net
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject

/** Echeance d'une jauge : secondes (nombre) ou date ISO (texte) */
fun resetOf(w: JSONObject?): String {
    if (w == null) return ""
    val v = w.opt("resetsAt")
    return if (v is Number) resetInSec(v.toLong()) else resetIn(w.optString("resetsAt"))
}
private fun day(ms: Long) = java.text.SimpleDateFormat("EEEE d MMMM yyyy", java.util.Locale.FRENCH).format(java.util.Date(ms))
private fun inDays(ms: Long): String { val d = ((ms - System.currentTimeMillis()) / 86400000L).toInt(); return if (d < 0) "passé" else if (d == 0) "aujourd'hui" else if (d == 1) "demain" else "dans $d j" }
private fun planName(p: String) = when (p.lowercase()) { "claude_pro", "pro" -> "Pro"; "claude_max", "max" -> "Max"; "plus" -> "Plus"; "free" -> "Gratuit"; else -> p.replace("_", " ").replaceFirstChar { it.uppercase() } }
private fun measured(t: Long): String { if (t <= 0) return "jamais mesuré"; val m = (System.currentTimeMillis() - t) / 60000; return "mesuré " + if (m < 1) "à l'instant" else if (m < 60) "il y a $m min" else "il y a " + (m / 60) + " h" }

/**
 * Fiche d'un compte (22/11, l’utilisateur : « appuyer sur un compte Claude ou Codex et voir ses details comme sur le PC, les
 * reinitialisations, quand la facturation se finit ») : grandes jauges 5 h / 7 j avec leur echeance, abonnement (formule, date de
 * renouvellement ou de fin), reinitialisations en reserve (utilisables ici, avec la meme double confirmation que la page).
 */
@Composable
fun AccountDetail(x: JSONObject, codex: Boolean, active: Boolean, color: Color, use: () -> Unit, reload: () -> Unit, close: () -> Unit) {
    val scope = rememberCoroutineScope()
    val alias = x.optString("alias")
    val h5 = x.optJSONObject("h5"); val d7 = x.optJSONObject("d7"); val sub = x.optJSONObject("sub")
    val frozen = x.optBoolean("frozen")
    val stale = x.optBoolean("stale")
    AlertDialog(onDismissRequest = close, containerColor = Kc.card,
        title = {
            Column {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(alias, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, modifier = Modifier.weight(1f, fill = false))
                    Spacer(Modifier.width(8.dp))
                    Text(if (codex) "Codex" else "Claude", fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = Color.White, modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(color).padding(horizontal = 8.dp, vertical = 2.dp))
                    if (frozen) Text("GELÉ", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Kc.warn, modifier = Modifier.padding(start = 8.dp))
                    else if (active) Text("ACTIF", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = color, modifier = Modifier.padding(start = 8.dp))
                }
                val mail = x.optString("email")
                Text(listOf(mail, if (!codex) when (x.optString("kind")) { "main" -> "compte principal"; "login" -> "connexion claude.ai"; "token" -> "jeton"; else -> "" } else "").filter { it.isNotBlank() }.joinToString(" · "), fontSize = 12.sp, color = Kc.mute)
            }
        },
        text = {
            Column(Modifier.heightIn(max = 540.dp).verticalScroll(rememberScrollState())) {
                // Abonnement / facturation
                Column(Modifier.fillMaxWidth().padding(bottom = 10.dp).clip(RoundedCornerShape(12.dp)).background(Kc.bg).padding(horizontal = 12.dp, vertical = 8.dp)) {
                Text("ABONNEMENT", fontSize = 10.sp, letterSpacing = 0.9.sp, color = Kc.mute, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(bottom = 2.dp))
                if (sub == null || sub.has("error") && !sub.has("plan")) Text(if (!codex && x.optString("kind") == "token") "Illisible pour un compte « jeton »." else "Pas encore lu.", fontSize = 13.sp, color = Kc.mute)
                else {
                    val plan = sub.optString("plan")
                    if (plan.isNotBlank()) Line("Formule", planName(plan) + (sub.optString("status").let { if (it.isNotBlank() && it != "active") " ($it)" else "" }))
                    val renew = sub.optLong("renewAt"); val until = sub.optLong("until")
                    if (renew > 0) Line("Renouvellement", day(renew) + " · " + inDays(renew))
                    if (until > 0) Line("Payé jusqu'au", day(until) + " · " + inDays(until))
                    if (renew <= 0 && until <= 0) Text("Date de facturation non communiquée par " + (if (codex) "OpenAI" else "Anthropic") + ".", fontSize = 12.sp, color = Kc.mute)
                }
                }

                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                    if (codex && h5 != null) RingGauge(h5.optInt("pct"), "5 heures", resetOf(h5), 84.dp, active)
                    RingGauge(d7?.optInt("pct"), "7 jours", resetOf(d7), 84.dp, active)
                }
                Text(measured(x.optLong("at")) + (if (stale) " · ⚠ mesure ancienne" else "") + (if (x.optInt("sessions") > 0) " · " + x.optInt("sessions") + " session(s) dessus" else "") + (x.optString("error").let { if (it.isNotBlank()) " · $it" else "" }),
                    fontSize = 11.sp, color = if (stale) Kc.warn else Kc.mute, modifier = Modifier.padding(top = 6.dp))

                // Reinitialisations en reserve (Claude)
                if (!codex) {
                    Sect("RÉINITIALISATIONS EN RÉSERVE")
                    GrantList(x, color, scope, reload)
                }
            }
        },
        confirmButton = {
            Row {
                if (!x.optBoolean("pending")) TextButton(onClick = {
                    scope.launch {
                        val op = if (codex) "cx-freeze" else "freeze"
                        try { Net.post("/api/account", JSONObject().put("op", op).put("alias", alias).put("on", !frozen)); reload(); close() } catch (_: Exception) { }
                    }
                }) { Text(if (frozen) "Dégeler" else "Congeler", color = Kc.warn, fontWeight = FontWeight.Bold) }
                if (!active && !frozen && !x.optBoolean("pending")) TextButton(onClick = { use(); close() }) { Text("Utiliser ce compte", color = color, fontWeight = FontWeight.Bold) }
                TextButton(onClick = close) { Text("Fermer", color = Kc.mute) }
            }
        })
}

@Composable private fun Sect(t: String) = Text(t, fontSize = 10.5.sp, letterSpacing = 0.9.sp, color = Kc.mute, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 14.dp, bottom = 4.dp))
@Composable private fun Line(k: String, v: String) = Row(Modifier.padding(vertical = 2.dp)) {
    Text(k, fontSize = 13.sp, color = Kc.mute, modifier = Modifier.width(112.dp))
    Text(v, fontSize = 13.sp, color = Kc.ink, fontWeight = FontWeight.SemiBold)
}
