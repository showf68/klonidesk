package me.icall.klonidesk.ui

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import me.icall.klonidesk.Net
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
    val ctx = LocalContext.current
    val alias = x.optString("alias")
    val h5 = x.optJSONObject("h5"); val d7 = x.optJSONObject("d7"); val sub = x.optJSONObject("sub")
    var confirm by remember { mutableStateOf<JSONObject?>(null) }
    AlertDialog(onDismissRequest = close, containerColor = Kc.card,
        title = {
            Column {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(alias, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, modifier = Modifier.weight(1f, fill = false))
                    Spacer(Modifier.width(8.dp))
                    Text(if (codex) "Codex" else "Claude", fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = Color.White, modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(color).padding(horizontal = 8.dp, vertical = 2.dp))
                    if (active) Text("ACTIF", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = color, modifier = Modifier.padding(start = 8.dp))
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
                Text(measured(x.optLong("at")) + (if (x.optInt("sessions") > 0) " · " + x.optInt("sessions") + " session(s) dessus" else "") + (x.optString("error").let { if (it.isNotBlank()) " · $it" else "" }),
                    fontSize = 11.sp, color = Kc.mute, modifier = Modifier.padding(top = 6.dp))

                // Reinitialisations en reserve (Claude)
                if (!codex) {
                    Sect("RÉINITIALISATIONS EN RÉSERVE")
                    val g = x.optJSONArray("grants")
                    if (g == null || g.length() == 0) Text("Aucune.", fontSize = 13.sp, color = Kc.mute)
                    else for (i in 0 until g.length()) {
                        val r = g.getJSONObject(i)
                        val cl = r.optJSONArray("clears")?.toString().orEmpty()
                        val what = if (r.optBoolean("fable")) "Reset Fable" else if (cl.contains("\"seven_day\"")) "Reset complet (5 h + semaine)" else "Reset 5 h"
                        val ends = try { java.time.Instant.parse(r.optString("endsAt")).toEpochMilli() } catch (e: Exception) { 0L }
                        Column(Modifier.fillMaxWidth().padding(vertical = 4.dp).clip(RoundedCornerShape(12.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(12.dp)).padding(10.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("↻ $what" + if (r.optInt("left") > 1) " ×" + r.optInt("left") else "", fontSize = 13.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.weight(1f))
                                if (r.optBoolean("usable")) Text("Utiliser", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Color.White,
                                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(color).clickable { confirm = r }.padding(horizontal = 12.dp, vertical = 5.dp))
                            }
                            if (ends > 0) Text("Expire le " + day(ends) + " · " + inDays(ends), fontSize = 11.5.sp, color = Kc.mute)
                            if (!r.optBoolean("usable")) Text(if (r.optString("why") == "blocked_seven_day") "Bloquée tant que la semaine est pleine" else "Pas utilisable maintenant", fontSize = 11.5.sp, color = Kc.warn)
                            Text(r.optString("label"), fontSize = 10.5.sp, color = Kc.mute)
                        }
                    }
                }
            }
        },
        confirmButton = {
            Row {
                if (!active && !x.optBoolean("pending")) TextButton(onClick = { use(); close() }) { Text("Utiliser ce compte", color = color, fontWeight = FontWeight.Bold) }
                TextButton(onClick = close) { Text("Fermer", color = Kc.mute) }
            }
        })

    // Utiliser une reinitialisation = IRREVERSIBLE : confirmation, et le mot « reset » a taper s'il reste du quota (comme la page, garde serveur aussi)
    confirm?.let { r ->
        val pct7 = d7?.optInt("pct") ?: 0
        var word by remember { mutableStateOf("") }
        AlertDialog(onDismissRequest = { confirm = null }, containerColor = Kc.card,
            title = { Text("Utiliser maintenant ?", fontWeight = FontWeight.Bold) },
            text = {
                Column {
                    Text(r.optString("label"), fontSize = 13.sp, color = Kc.ink)
                    Text("Irréversible : elle ne reviendra pas.", fontSize = 13.sp, color = Kc.err, modifier = Modifier.padding(top = 6.dp))
                    if (pct7 < 90) {
                        Text("Il reste du quota (semaine à $pct7 %). Tape reset pour confirmer :", fontSize = 12.5.sp, color = Kc.mute, modifier = Modifier.padding(top = 8.dp))
                        OutlinedTextField(word, { word = it }, singleLine = true, placeholder = { Text("reset") })
                    }
                }
            },
            confirmButton = {
                TextButton(enabled = pct7 >= 90 || word.trim().lowercase() == "reset", onClick = {
                    val gid = r.optString("id"); confirm = null
                    scope.launch {
                        try { val res = Net.post("/api/account", JSONObject().put("op", "reset").put("alias", alias).put("grant", gid).put("confirm", if (pct7 >= 90) "ok" else "reset"))
                            Toast.makeText(ctx, if (res.has("error")) "Échec : " + res.optString("error") else "Limites remises à zéro sur $alias", Toast.LENGTH_LONG).show(); reload()
                        } catch (e: Exception) { Toast.makeText(ctx, "Échec : " + e.message, Toast.LENGTH_LONG).show() }
                    }
                }) { Text("Confirmer", color = Kc.err, fontWeight = FontWeight.Bold) }
            },
            dismissButton = { TextButton(onClick = { confirm = null }) { Text("Annuler") } })
    }
}

@Composable private fun Sect(t: String) = Text(t, fontSize = 10.5.sp, letterSpacing = 0.9.sp, color = Kc.mute, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 14.dp, bottom = 4.dp))
@Composable private fun Line(k: String, v: String) = Row(Modifier.padding(vertical = 2.dp)) {
    Text(k, fontSize = 13.sp, color = Kc.mute, modifier = Modifier.width(112.dp))
    Text(v, fontSize = 13.sp, color = Kc.ink, fontWeight = FontWeight.SemiBold)
}
