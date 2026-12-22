package me.icall.klonidesk.ui

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import me.icall.klonidesk.Net
import me.icall.klonidesk.NetState
import org.json.JSONObject

/**
 * Remises a zero en reserve (« resets ») d'un compte : les voir ET les utiliser d'un seul endroit (22/12, l'utilisateur : « voir s'il y a
 * des modeles qui ont un reset disponible et pouvoir l'utiliser comme on a fait sur le site »). Partage par l'Accueil et la fiche du compte.
 * Geste IRREVERSIBLE : toujours une confirmation, et le mot « reset » a taper s'il reste du quota (garde serveur aussi). Jamais mis en attente hors ligne.
 */
internal fun grantsOf(x: JSONObject): List<JSONObject> {
    val g = x.optJSONArray("grants") ?: return emptyList()
    return List(g.length()) { g.getJSONObject(it) }.filter { grantEnd(it).let { t -> t == 0L || t > System.currentTimeMillis() } }
}
internal fun grantEnd(g: JSONObject): Long = try { java.time.Instant.parse(g.optString("endsAt")).toEpochMilli() } catch (e: Exception) { 0L }
private fun grantFull(g: JSONObject) = g.optJSONArray("clears")?.toString().orEmpty().contains("\"seven_day\"")
internal fun grantName(g: JSONObject): String = when { g.optBoolean("fable") -> "Reset Fable"; grantFull(g) -> "Reset complet"; else -> "Reset 5 h" }
private fun grantDoes(g: JSONObject): String = when {
    g.optBoolean("fable") -> "Remet à zéro la semaine de Fable seulement"
    grantFull(g) -> "Remet toute la semaine à zéro"
    else -> "Remet la fenêtre de 5 h à zéro"
}
private fun grantLeft(g: JSONObject): String {
    val ms = grantEnd(g) - System.currentTimeMillis()
    if (grantEnd(g) == 0L) return ""
    if (ms <= 0) return "expiré"
    val d = ms / 86_400_000L; val h = ms % 86_400_000L / 3_600_000L; val m = ms % 3_600_000L / 60_000L
    return if (d >= 14) "encore $d j" else if (d > 0) "encore $d j $h h" else if (h > 0) "encore $h h " + m.toString().padStart(2, '0') else "encore $m min"
}
/** Expire dans moins de 4 jours : on le signale, sinon il se perd. */
private fun grantSoon(g: JSONObject): Boolean { val e = grantEnd(g); return e > 0 && e - System.currentTimeMillis() < 4 * 86_400_000L }

/** Un reset : ce qu'il fait, combien de temps il reste, « Utiliser ». [who] = le compte, quand la ligne n'est pas deja sous son nom. */
@Composable
internal fun GrantRow(g: JSONObject, color: Color, who: String = "", onUse: () -> Unit) {
    val usable = g.optBoolean("usable")
    val soon = grantSoon(g)
    Row(Modifier.fillMaxWidth().padding(top = 6.dp).clip(RoundedCornerShape(12.dp)).background(Kc.card)
        .border(1.dp, if (soon && usable) Kc.warn.copy(alpha = 0.6f) else Kc.line, RoundedCornerShape(12.dp)).padding(start = 11.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(grantName(g) + (if (g.optInt("left") > 1) " ×" + g.optInt("left") else "") + (if (who.isNotBlank()) " · $who" else ""), fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
            Text(grantDoes(g), fontSize = 11.sp, lineHeight = 14.sp, color = Kc.mute)
            val left = grantLeft(g)
            if (left.isNotEmpty()) Text(left + if (soon) " avant de le perdre" else "", fontSize = 11.sp, lineHeight = 14.sp, fontWeight = if (soon) FontWeight.Bold else FontWeight.Normal, color = if (soon) Kc.warn else Kc.mute)
            if (!usable) Text(if (g.optString("why") == "blocked_seven_day") "Bloqué tant que la semaine est pleine" else "Pas utilisable maintenant", fontSize = 11.sp, lineHeight = 14.sp, color = Kc.warn)
        }
        Spacer(Modifier.width(8.dp))
        if (usable) Text("Utiliser", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Color.White,
            modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(color).clickable(onClick = onUse).padding(horizontal = 13.dp, vertical = 8.dp))
    }
}

/** En haut de l'Accueil : tous les resets disponibles, tous comptes confondus, celui qui expire le premier d'abord. */
@Composable
internal fun ResetsCard(accounts: List<JSONObject>, scope: CoroutineScope, reload: () -> Unit) {
    val all = accounts.flatMap { a -> grantsOf(a).map { a to it } }.sortedBy { (_, g) -> grantEnd(g).let { if (it == 0L) Long.MAX_VALUE else it } }
    if (all.isEmpty()) return
    var pick by remember { mutableStateOf<Pair<JSONObject, JSONObject>?>(null) }
    val n = all.sumOf { (_, g) -> maxOf(1, g.optInt("left")) }
    Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 5.dp).clip(RoundedCornerShape(18.dp)).background(Kc.claySoft).padding(horizontal = 13.dp, vertical = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(24.dp).clip(CircleShape).background(Kc.clay), contentAlignment = Alignment.Center) { Text("↻", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Color.White) }
            Spacer(Modifier.width(9.dp))
            Text(if (n > 1) "$n resets disponibles" else "1 reset disponible", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
        }
        for ((a, g) in all) GrantRow(g, Kc.clay, a.optString("alias")) { pick = a to g }
    }
    pick?.let { (a, g) -> GrantConfirm(a, g, scope, reload) { pick = null } }
}

/** Les resets d'un seul compte (fiche du compte). */
@Composable
internal fun GrantList(x: JSONObject, color: Color, scope: CoroutineScope, reload: () -> Unit) {
    val l = grantsOf(x)
    var pick by remember { mutableStateOf<JSONObject?>(null) }
    if (l.isEmpty()) Text("Aucune.", fontSize = 13.sp, color = Kc.mute)
    for (g in l) GrantRow(g, color) { pick = g }
    pick?.let { g -> GrantConfirm(x, g, scope, reload) { pick = null } }
}

@Composable
private fun GrantConfirm(x: JSONObject, g: JSONObject, scope: CoroutineScope, reload: () -> Unit, close: () -> Unit) {
    val ctx = LocalContext.current
    val online by NetState.online.collectAsState()
    val alias = x.optString("alias")
    val pct7 = x.optJSONObject("d7")?.optInt("pct") ?: 0
    var word by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    AlertDialog(onDismissRequest = { if (!busy) close() }, containerColor = Kc.card,
        title = { Text(grantName(g) + " sur " + alias, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Kc.ink) },
        text = {
            Column {
                Text(grantDoes(g) + ". La semaine est à $pct7 %.", fontSize = 13.5.sp, color = Kc.ink)
                Text("Définitif : une fois utilisé, il ne revient pas.", fontSize = 13.sp, color = Kc.err, modifier = Modifier.padding(top = 6.dp))
                if (pct7 < 90) {
                    Text("Il reste encore du quota. Pour l'utiliser quand même, écris reset :", fontSize = 13.sp, color = Kc.mute, modifier = Modifier.padding(top = 10.dp, bottom = 4.dp))
                    OutlinedTextField(word, { word = it }, singleLine = true, enabled = !busy, placeholder = { Text("reset") })
                }
                if (!online) Text("Pas de connexion : un reset ne se met pas en attente.", fontSize = 13.sp, color = Kc.warn, modifier = Modifier.padding(top = 8.dp))
            }
        },
        confirmButton = {
            TextButton(enabled = online && !busy && (pct7 >= 90 || word.trim().lowercase() == "reset"), onClick = {
                busy = true
                scope.launch {
                    try {
                        val res = Net.post("/api/account", JSONObject().put("op", "reset").put("alias", alias).put("grant", g.optString("id")).put("confirm", if (word.trim().lowercase() == "reset") "reset" else "ok"))
                        if (res.has("error")) throw java.io.IOException(res.optString("error"))
                        Toast.makeText(ctx, "Limites remises à zéro sur $alias", Toast.LENGTH_LONG).show()
                        reload()
                    } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e, "Reset refusé : ") }
                    busy = false; close()
                }
            }) { Text(if (busy) "En cours…" else "Utiliser le reset", color = if (online && !busy && (pct7 >= 90 || word.trim().lowercase() == "reset")) Kc.err else Kc.mute, fontWeight = FontWeight.Bold) }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = close) { Text("Annuler", color = Kc.mute) } })
}
