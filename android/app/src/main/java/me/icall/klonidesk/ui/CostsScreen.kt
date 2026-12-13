package me.icall.klonidesk.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import me.icall.klonidesk.Net
import org.json.JSONObject

private fun money(v: Double): String = if (v >= 100) Math.round(v).toString() + " $" else String.format(java.util.Locale.US, "%.2f $", v)

/**
 * Couts (comme la fenetre Couts de la page) : trois chiffres (aujourd'hui, 7 j, 30 j), barres par jour, part par modele,
 * sessions les plus cheres. C'est un EQUIVALENT au tarif API (abonnement), pas une facture.
 */
@Composable
fun CostsScreen(back: () -> Unit, open: (String) -> Unit) {
    var d by remember { mutableStateOf<JSONObject?>(null) }
    var err by remember { mutableStateOf("") }
    var pick by remember { mutableStateOf(-1) }
    LaunchedEffect(Unit) {
        // le serveur repond « pending » quand ccusage n'a pas fini (serveur charge) : on reinterroge toutes les 8 s, jusqu'a 4 min
        try { repeat(30) { val r = Net.getJson("/api/costs", 60_000); if (!r.optBoolean("pending") && r.optBoolean("ok", true)) { d = r; return@LaunchedEffect }; kotlinx.coroutines.delay(8000) }; err = "toujours en calcul, reessaie plus tard" }
        catch (e: Exception) { if (e !is kotlinx.coroutines.CancellationException) err = e.message ?: "erreur" }
    }
    // 04/12 : la part du quota (mesuree par le serveur, instantanee) s'affiche TOUT DE SUITE ; le detail au tarif API (ccusage, 20 a 60 s) arrive apres
    var qs by remember { mutableStateOf<JSONObject?>(null) }
    var qd by remember { mutableStateOf<org.json.JSONArray?>(null) }
    LaunchedEffect(Unit) {
        try { qs = Net.getJson("/api/quota-share") } catch (e: Exception) { }
        try { qd = Net.getArray("/api/conso-days") } catch (e: Exception) { }
    }
    @Composable fun QuotaPart() {
        val t = qs?.optJSONObject("today"); val days7 = qd
        Column(Modifier.fillMaxWidth().padding(bottom = 12.dp).clip(RoundedCornerShape(14.dp)).background(Kc.card).padding(horizontal = 12.dp, vertical = 10.dp)) {
            Text("PART DU QUOTA CLAUDE", fontSize = 10.sp, letterSpacing = 0.8.sp, color = Kc.mute, fontWeight = FontWeight.SemiBold)
            fun f(p: Double) = if (p < 0.1) "< 0,1 %" else if (p < 10) String.format("%.1f", p).replace('.', ',') + " %" else p.toInt().toString() + " %"
            Text(if (t != null && !t.isNull("pct")) "Toi aujourd'hui ≈ " + f(t.optDouble("pct")) else "Mesure en cours…", fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink)
            Text("Les barres ci-dessous ajoutent CLOK (gris) à ta part (orange).", fontSize = 10.5.sp, color = Kc.mute)
            if (days7 != null && days7.length() > 0) {
                val rows = (maxOf(0, days7.length() - 7) until days7.length()).map { days7.getJSONObject(it) }
                val mx = rows.maxOf { (it.optJSONObject("claude")?.optDouble("pct", 0.0) ?: 0.0) + (it.optJSONObject("claude")?.optJSONObject("clok")?.optDouble("pct", 0.0) ?: 0.0) }.coerceAtLeast(1.0)
                for (r in rows.reversed()) {
                    val c = r.optJSONObject("claude"); val me = c?.optDouble("pct", 0.0) ?: 0.0; val ck = c?.optJSONObject("clok")?.optDouble("pct", 0.0) ?: 0.0
                    Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(r.optString("date").takeLast(5).replace('-', '/').split('/').reversed().joinToString("/"), fontSize = 11.sp, color = Kc.mute, modifier = Modifier.width(42.dp))
                        Row(Modifier.weight(1f).height(8.dp).clip(RoundedCornerShape(4.dp)).background(Kc.line)) {
                            if (me > 0) Box(Modifier.weight((me / mx).toFloat().coerceAtLeast(0.001f)).fillMaxSize().background(Kc.clay))
                            if (ck > 0) Box(Modifier.weight((ck / mx).toFloat().coerceAtLeast(0.001f)).fillMaxSize().background(Kc.mute.copy(alpha = 0.6f)))
                            val rest = 1f - ((me + ck) / mx).toFloat(); if (rest > 0.001f) Spacer(Modifier.weight(rest))
                        }
                        Text(f(me + ck), fontSize = 11.5.sp, color = Kc.ink, modifier = Modifier.width(56.dp).padding(start = 8.dp))
                    }
                }
                Text("Orange : toi · gris : CLOK", fontSize = 10.sp, color = Kc.mute, modifier = Modifier.padding(top = 6.dp))
            }
        }
    }
    Column(Modifier.fillMaxSize().background(Kc.bg)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour", tint = Kc.ink) }
            Text("Coûts", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
        }
        val v = d
        if (v == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
            Column(Modifier.widthIn(max = 820.dp).fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp)) {
                QuotaPart()
                Text(if (err.isNotEmpty()) "Détail au tarif API indisponible : $err" else "Détail au tarif API : calcul en cours (jusqu'à une minute)…", color = if (err.isNotEmpty()) Kc.err else Kc.mute, fontSize = 12.5.sp)
            }
            }
            return@Column
        }
        val daily = v.optJSONArray("daily") ?: org.json.JSONArray()
        val days = List(daily.length()) { daily.getJSONObject(it) }.sortedBy { it.optString("date") }
        val costs = days.map { it.optDouble("cost", 0.0) }
        val today = costs.lastOrNull() ?: 0.0
        val d7 = costs.takeLast(7).sum(); val d30 = costs.sum()
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.widthIn(max = 820.dp).fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp)) {
            QuotaPart()
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for ((label, x) in listOf("Aujourd'hui" to today, "7 jours" to d7, "30 jours" to d30))
                    Column(Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(Kc.card).padding(horizontal = 12.dp, vertical = 10.dp)) {
                        Text(label.uppercase(), fontSize = 10.sp, letterSpacing = 0.8.sp, color = Kc.mute, fontWeight = FontWeight.SemiBold)
                        Text(money(x), fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink)
                    }
            }
            Text("Equivalent au tarif API (abonnement) : ce n'est pas une facture.", fontSize = 11.sp, color = Kc.mute, modifier = Modifier.padding(top = 6.dp, bottom = 12.dp))

            // barres par jour (14 derniers jours) ; un toucher = detail du jour
            val last = days.takeLast(14)
            if (last.isNotEmpty()) {
                val mx = (last.maxOf { it.optDouble("cost", 0.0) }).coerceAtLeast(0.01)
                Text("PAR JOUR", fontSize = 10.5.sp, letterSpacing = 0.9.sp, color = Kc.mute, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(bottom = 6.dp))
                Row(Modifier.fillMaxWidth().height(110.dp), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.Bottom) {
                    for ((i, x) in last.withIndex()) {
                        val c = x.optDouble("cost", 0.0)
                        Column(Modifier.weight(1f).fillMaxSize().clickable { pick = if (pick == i) -1 else i }, verticalArrangement = Arrangement.Bottom, horizontalAlignment = Alignment.CenterHorizontally) {
                            Box(Modifier.fillMaxWidth().height((100 * (c / mx)).coerceAtLeast(2.0).dp).clip(RoundedCornerShape(4.dp)).background(if (pick == i) Kc.clay else Kc.clay.copy(alpha = 0.55f)))
                        }
                    }
                }
                Row(Modifier.fillMaxWidth().padding(top = 3.dp)) {
                    Text(last.first().optString("date").takeLast(5), fontSize = 10.sp, color = Kc.mute, modifier = Modifier.weight(1f))
                    Text(last.last().optString("date").takeLast(5), fontSize = 10.sp, color = Kc.mute)
                }
                if (pick in last.indices) {
                    val x = last[pick]
                    val ms = x.optJSONArray("models") ?: org.json.JSONArray()
                    Column(Modifier.fillMaxWidth().padding(top = 8.dp).clip(RoundedCornerShape(12.dp)).background(Kc.card).padding(12.dp)) {
                        Text(x.optString("date") + " : " + money(x.optDouble("cost", 0.0)), fontWeight = FontWeight.Bold, fontSize = 13.sp, color = Kc.ink)
                        for (i in 0 until ms.length()) { val m = ms.getJSONObject(i); Text(shortModel(m.optString("model")) + "  " + money(m.optDouble("cost", 0.0)), fontSize = 12.sp, color = Kc.mute) }
                    }
                }
            }

            // part par modele sur 30 jours
            val share = HashMap<String, Double>()
            for (x in days) { val ms = x.optJSONArray("models") ?: continue; for (i in 0 until ms.length()) { val m = ms.getJSONObject(i); val k = shortModel(m.optString("model")); share[k] = (share[k] ?: 0.0) + m.optDouble("cost", 0.0) } }
            val tot = share.values.sum()
            if (tot > 0) {
                Text("PAR MODELE (30 JOURS)", fontSize = 10.5.sp, letterSpacing = 0.9.sp, color = Kc.mute, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 16.dp, bottom = 6.dp))
                for ((k, c) in share.entries.sortedByDescending { it.value }.take(6)) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 3.dp)) {
                        Box(Modifier.size(9.dp).background(modelColor(k), CircleShape)); Spacer(Modifier.width(7.dp))
                        Text(k, fontSize = 13.sp, color = Kc.ink, modifier = Modifier.weight(1f))
                        Text(money(c) + "  ·  " + Math.round(100 * c / tot) + " %", fontSize = 12.sp, color = Kc.mute)
                    }
                }
            }

            // sessions les plus cheres (7 jours), ouvrables
            val ss = v.optJSONArray("sessions") ?: org.json.JSONArray()
            if (ss.length() > 0) {
                Text("SESSIONS LES PLUS CHERES (7 JOURS)", fontSize = 10.5.sp, letterSpacing = 0.9.sp, color = Kc.mute, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 16.dp, bottom = 6.dp))
                for (i in 0 until minOf(ss.length(), 12)) {
                    val x = ss.getJSONObject(i)
                    Row(Modifier.fillMaxWidth().padding(vertical = 3.dp).clip(RoundedCornerShape(12.dp)).background(Kc.card).clickable { open(x.optString("id")) }.padding(horizontal = 12.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(x.optString("title").ifBlank { x.optString("id").take(8) }, fontSize = 13.5.sp, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(x.optString("repo"), fontSize = 10.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        Text(money(x.optDouble("cost", 0.0)), fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
                    }
                }
            }
            Spacer(Modifier.height(24.dp))
        }
        }
    }
}

/** « claude-opus-4-5-20251101 » -> « opus 4.5 » : lisible sur un telephone */
private fun shortModel(m: String): String {
    val l = m.lowercase()
    val fam = listOf("opus", "sonnet", "haiku", "fable").firstOrNull { l.contains(it) } ?: return m.removePrefix("claude-").take(18)
    val ver = Regex("$fam-(\\d+)(?:-(\\d{1,2}))?(?!\\d)").find(l)
    return if (ver != null) fam + " " + ver.groupValues[1] + (if (ver.groupValues[2].isNotEmpty()) "." + ver.groupValues[2] else "") else fam
}
