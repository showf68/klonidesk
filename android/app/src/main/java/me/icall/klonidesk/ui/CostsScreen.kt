package me.icall.klonidesk.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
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
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.icall.klonidesk.Net
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val CostsTnum = TextStyle(fontFeatureSettings = "tnum")
private val ClokViolet = Color(0xFF7C5CBF)
private val GoogleBlue = Color(0xFF4285F4)
private val CodexGreen = Color(0xFF10A37F)

private fun money(v: Double): String = when {
    v >= 1000.0 -> String.format(Locale.FRENCH, "%,d $", Math.round(v)).replace('\u00A0', ' ')
    v >= 100.0 -> "${Math.round(v)} $"
    else -> String.format(Locale.US, "%.2f $", v)
}

private fun moneyShort(v: Double): String = when {
    v >= 1000.0 -> String.format(Locale.FRENCH, "%,d$", Math.round(v)).replace('\u00A0', ' ')
    v >= 10.0 -> "${Math.round(v)}$"
    v >= 0.05 -> String.format(Locale.US, "%.1f$", v)
    else -> "0$"
}

private fun pctOf(part: Double, tot: Double): Int = if (tot > 0.0) Math.round(100.0 * part / tot).toInt().coerceIn(0, 100) else 0
private fun ymdLocal(ms: Long): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(ms))
private fun dayShortFr(ymd: String): String = try {
    val d = SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(ymd)
    if (d != null) SimpleDateFormat("EEE d", Locale.FRENCH).format(d).replace(".", "") else ymd.takeLast(5)
} catch (_: Exception) { ymd.takeLast(5) }

private fun famOf(model: String): String {
    val m = model.lowercase()
    return when {
        "fable" in m -> "fable"
        "opus" in m -> "opus"
        "sonnet" in m -> "sonnet"
        "haiku" in m -> "haiku"
        "codex" in m || "gpt" in m || "astra" in m || "sol" in m || "terra" in m -> "codex"
        else -> "other"
    }
}

private fun famCol(f: String): Color = when (f) {
    "opus" -> Color(0xFFC2603F)
    "sonnet" -> Color(0xFF3C6DB0)
    "haiku" -> Color(0xFF7A8794)
    "fable" -> Color(0xFF8A5CC2)
    "codex" -> CodexGreen
    else -> Color(0xFFB9A37A)
}

/**
 * Ecran Couts (aligne sur la refonte web 21/12/2026 — 17-couts.js + correctifs /brain 1.52.0) :
 * - 3 tuiles unifiees (Aujourd'hui · 7 j · 30 j) : total + part KloniDesk / CLOK en $ ET %,
 *   calculee par fournisseur max(conso.claude, ccusage) + codex + google sur 30 j (n'ecrase jamais Codex/Google).
 * - Carte repartition 7 j (barre KD vs CLOK + 3 cartes fournisseurs coherentes meme si /api/clok/costs echoue + detail CLOK par modele).
 * - Tableau simple par jour sur 14 jours (Claude · Codex · Google · Total · % CLOK).
 * - Par type de travail (/api/costs-kind) charge en parallele et affiche immediatement sans attendre ccusage.
 * - Detail Claude Code (ccusage) charge en douceur sans clignotement + accordeon technique des quotas en bas.
 */
@Composable
fun CostsScreen(back: () -> Unit, open: (String) -> Unit) {
    var refreshTick by remember { mutableIntStateOf(0) }
    var forceNext by remember { mutableStateOf(false) }
    var cdays by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var clokC by remember { mutableStateOf<JSONObject?>(null) }
    var ccData by remember { mutableStateOf<JSONObject?>(null) }
    var ccPending by remember { mutableStateOf(true) }
    var kindData by remember { mutableStateOf<JSONObject?>(null) }
    var loadingTop by remember { mutableStateOf(true) }
    var clokModOpen by remember { mutableStateOf(false) }
    var techOpen by remember { mutableStateOf(false) }
    var showAllSess by remember { mutableStateOf(false) }
    val narrow = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp < 380

    LaunchedEffect(refreshTick) {
        val isForce = forceNext
        forceNext = false
        loadingTop = true
        ccPending = true
        coroutineScope {
            val dJob = async {
                try {
                    val arr = Net.getArray("/api/conso-days?n=30")
                    List(arr.length()) { arr.getJSONObject(it) }
                } catch (_: Exception) { emptyList() }
            }
            val cJob = async {
                try { Net.getJson("/api/clok/costs" + if (isForce) "?force=1" else "", 45_000) }
                catch (_: Exception) { null }
            }
            val kJob = launch {
                try { kindData = Net.getJson("/api/costs-kind", 20_000) } catch (_: Exception) { }
            }
            val ccJob = launch {
                try {
                    var got: JSONObject? = null
                    for (attempt in 0 until 20) {
                        val r = Net.getJson("/api/costs" + if (isForce && attempt == 0) "?force=1" else "", 45_000)
                        if (!r.optBoolean("pending") && r.optBoolean("ok", true)) { got = r; break }
                        delay(8000)
                    }
                    ccData = got
                } catch (e: kotlinx.coroutines.CancellationException) { throw e }
                catch (_: Exception) { }
                ccPending = false
            }
            cdays = dJob.await()
            clokC = cJob.await()
            loadingTop = false
            kJob.join()
            ccJob.join()
        }
    }

    val todayStr = remember(refreshTick) { ymdLocal(System.currentTimeMillis()) }
    val lim7Str = remember(refreshTick) { ymdLocal(System.currentTimeMillis() - 6L * 86400_000L) }
    val lim30Str = remember(refreshTick) { ymdLocal(System.currentTimeMillis() - 29L * 86400_000L) }

    val hasClokApi = clokC != null && clokC!!.optBoolean("enabled") && clokC!!.optBoolean("ok")
    fun kdProvOf(d: JSONObject?, p: String): Double = d?.optJSONObject(p)?.optDouble("w", 0.0) ?: 0.0
    fun ckProvOf(d: JSONObject?, p: String): Double = d?.optJSONObject(p)?.optJSONObject("clok")?.optDouble("w", 0.0) ?: 0.0
    fun ckDayFallback(d: JSONObject?): Double = ckProvOf(d, "claude") + ckProvOf(d, "codex") + ckProvOf(d, "google")

    val cdMap = remember(cdays) { cdays.associateBy { it.optString("date") } }
    val kd7Days = remember(cdays, lim7Str) { cdays.filter { it.optString("date") >= lim7Str } }
    val kd30Days = remember(cdays, lim30Str) { cdays.filter { it.optString("date") >= lim30Str } }

    // Totaux ccusage (Claude uniquement) si disponibles
    val ccDaily = remember(ccData) {
        val arr = ccData?.optJSONArray("daily") ?: JSONArray()
        List(arr.length()) { arr.getJSONObject(it) }.filter { it.optString("date").isNotBlank() }.sortedBy { it.optString("date") }
    }
    val cc1 = ccDaily.firstOrNull { it.optString("date") == todayStr }?.optDouble("cost", 0.0)
    val cc7 = if (ccDaily.isNotEmpty()) ccDaily.filter { it.optString("date") in lim7Str..todayStr }.sumOf { it.optDouble("cost", 0.0) } else null
    val cc30 = if (ccDaily.isNotEmpty()) ccDaily.filter { it.optString("date") in lim30Str..todayStr }.sumOf { it.optDouble("cost", 0.0) } else null

    // Formule coherente : max(conso.claude, ccusage) + codex + google (n'ecrase jamais Codex ni Google)
    val tdObj = cdMap[todayStr]
    val kd1Claude = maxOf(kdProvOf(tdObj, "claude"), cc1 ?: 0.0)
    val kd1 = kd1Claude + kdProvOf(tdObj, "codex") + kdProvOf(tdObj, "google")

    val kd7Claude = maxOf(kd7Days.sumOf { kdProvOf(it, "claude") }, cc7 ?: 0.0)
    val kd7Codex = kd7Days.sumOf { kdProvOf(it, "codex") }
    val kd7Google = kd7Days.sumOf { kdProvOf(it, "google") }
    val kd7 = kd7Claude + kd7Codex + kd7Google

    val kd30Claude = maxOf(kd30Days.sumOf { kdProvOf(it, "claude") }, cc30 ?: 0.0)
    val kd30 = kd30Claude + kd30Days.sumOf { kdProvOf(it, "codex") } + kd30Days.sumOf { kdProvOf(it, "google") }

    // Part CLOK : /api/clok/costs en priorite, sinon fallback coherent depuis conso-days (parts jamais > 100%)
    val ck1Fallback = ckDayFallback(tdObj)
    val ck7Fallback = kd7Days.sumOf { ckDayFallback(it) }
    val ck30Fallback = kd30Days.sumOf { ckDayFallback(it) }
    val ck1 = if (hasClokApi) clokC!!.optJSONObject("today")?.optDouble("cost", 0.0) ?: 0.0 else ck1Fallback
    val ck7 = if (hasClokApi) clokC!!.optJSONObject("d7")?.optDouble("cost", 0.0) ?: 0.0 else ck7Fallback
    val ck30 = if (hasClokApi) clokC!!.optJSONObject("d30")?.optDouble("cost", 0.0) ?: 0.0 else ck30Fallback
    val hasClok = hasClokApi || ck30Fallback > 0.01

    val clokDailyMap = remember(clokC) {
        val m = HashMap<String, JSONObject>()
        val arr = clokC?.optJSONArray("daily") ?: JSONArray()
        for (i in 0 until arr.length()) { val x = arr.getJSONObject(i); m[x.optString("date")] = x }
        m
    }

    Column(Modifier.fillMaxSize().background(Kc.bg)) {
        // --- En-tete ---
        Row(
            Modifier.fillMaxWidth().background(Kc.card).padding(horizontal = 4.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour", tint = Kc.ink) }
            Text("Coûts", fontSize = 16.5.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, modifier = Modifier.weight(1f))
            IconButton(onClick = { forceNext = true; refreshTick++ }) {
                if (loadingTop) Spinner(15, Kc.clay)
                else Icon(Icons.Default.Refresh, "Recalculer", tint = Kc.ink, modifier = Modifier.size(20.dp))
            }
        }
        HorizontalDivider(color = Kc.line)

        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
            Column(
                Modifier.widthIn(max = 820.dp).fillMaxSize().verticalScroll(rememberScrollState())
                    .padding(horizontal = if (narrow) 10.dp else 14.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    "Équivalent tarif API (tes abonnements couvrent tout). Montre la part KloniDesk et la part CLOK.",
                    fontSize = 11.5.sp,
                    color = Kc.mute,
                    lineHeight = 16.sp,
                )

                // --- 1. Trois tuiles unifiees : Aujourd'hui · 7 j · 30 j ($ + %) ---
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(if (narrow) 6.dp else 8.dp)) {
                    CostTile("Aujourd'hui", kd1, ck1, hasClok, main = true, compact = narrow, modifier = Modifier.weight(1f))
                    CostTile("7 jours", kd7, ck7, hasClok, main = false, compact = narrow, modifier = Modifier.weight(1f))
                    CostTile("30 jours", kd30, ck30, hasClok, main = false, compact = narrow, modifier = Modifier.weight(1f))
                }

                // --- 2. Carte repartition 7 jours + 3 cartes fournisseurs ---
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Kc.card)
                        .border(1.dp, Kc.line, RoundedCornerShape(16.dp)).padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    val tot7 = kd7 + ck7
                    val p7Ck = pctOf(ck7, tot7)
                    val p7Kd = if (tot7 > 0) 100 - p7Ck else 0
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text("Répartition sur 7 jours", fontSize = 13.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.weight(1f))
                        if (hasClokApi) {
                            val d7o = clokC!!.optJSONObject("d7")
                            Text("${d7o?.optInt("ticks") ?: 0} ticks · ${d7o?.optInt("clops") ?: 0} CLOP", fontSize = 10.5.sp, color = Kc.mute, style = CostsTnum)
                        }
                    }
                    if (hasClok) {
                        Row(Modifier.fillMaxWidth().height(9.dp).clip(RoundedCornerShape(999.dp)).background(Kc.code)) {
                            if (p7Kd > 0) Box(Modifier.weight(p7Kd.toFloat()).fillMaxHeight().background(Kc.clay))
                            if (p7Ck > 0) Box(Modifier.weight(p7Ck.toFloat()).fillMaxHeight().background(ClokViolet))
                        }
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                Box(Modifier.size(8.dp).background(Kc.clay, CircleShape))
                                Text("KloniDesk $p7Kd % · ${money(kd7)}", fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink, style = CostsTnum)
                            }
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                Text("${money(ck7)} · $p7Ck % CLOK", fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = ClokViolet, style = CostsTnum)
                                Box(Modifier.size(8.dp).background(ClokViolet, CircleShape))
                            }
                        }
                    }

                    // 3 cartes fournisseurs : meme base que kd7 (somme = tot7 exactement)
                    val clokByProv7 = clokC?.optJSONObject("d7")?.optJSONObject("byProv")
                    val provSpecs = listOf(
                        Triple("claude", "Claude", Kc.clay) to kd7Claude,
                        Triple("codex", "Codex", CodexGreen) to kd7Codex,
                        Triple("google", "Google", GoogleBlue) to kd7Google,
                    )
                    Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                        for ((spec, k7) in provSpecs) {
                            val (key, label, col) = spec
                            val c7 = if (hasClokApi) (clokByProv7?.optDouble(key, 0.0) ?: 0.0) else kd7Days.sumOf { ckProvOf(it, key) }
                            val t7 = k7 + c7
                            val pc = pctOf(c7, t7)
                            val pk = if (t7 > 0) 100 - pc else 0
                            val sh = pctOf(t7, tot7)
                            Column(
                                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.bg)
                                    .border(1.dp, Kc.line.copy(alpha = 0.7f), RoundedCornerShape(12.dp))
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalArrangement = Arrangement.spacedBy(5.dp),
                            ) {
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    Box(Modifier.size(8.dp).background(col, CircleShape))
                                    Spacer(Modifier.width(6.dp))
                                    Text(label, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
                                    if (t7 > 0 && sh > 0) {
                                        Spacer(Modifier.width(6.dp))
                                        Text("$sh %", fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = Kc.mute, style = CostsTnum,
                                            modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.code).padding(horizontal = 6.dp, vertical = 1.dp))
                                    }
                                    Spacer(Modifier.weight(1f))
                                    Text(money(t7), fontSize = 13.5.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, style = CostsTnum)
                                }
                                if (t7 > 0.005) {
                                    Row(Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(999.dp)).background(Kc.line.copy(alpha = 0.6f))) {
                                        if (pk > 0) Box(Modifier.weight(pk.toFloat()).fillMaxHeight().background(col))
                                        if (pc > 0) Box(Modifier.weight(pc.toFloat()).fillMaxHeight().background(ClokViolet))
                                    }
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        Text("KD $pk % (${money(k7)})", fontSize = 10.5.sp, color = if (pk < 5) Kc.mute.copy(alpha = 0.6f) else Kc.mute, style = CostsTnum)
                                        Text("$pc % CLOK (${money(c7)})", fontSize = 10.5.sp, color = if (pc < 5) Kc.mute.copy(alpha = 0.6f) else ClokViolet, style = CostsTnum)
                                    }
                                } else {
                                    Text("Aucune dépense sur 7 j", fontSize = 11.sp, color = Kc.mute)
                                }
                            }
                        }
                    }

                    // Accordeon detail CLOK / CLOP par modele (30 j)
                    val ckMods = clokC?.optJSONArray("byModel")
                    if (hasClokApi && ckMods != null && ckMods.length() > 0) {
                        HorizontalDivider(color = Kc.line.copy(alpha = 0.6f))
                        val runs30 = clokC!!.optJSONObject("d30")?.optInt("runs") ?: 0
                        Row(Modifier.fillMaxWidth().clickable { clokModOpen = !clokModOpen }.padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text("Détail CLOK / CLOP par modèle", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.weight(1f))
                            Text("30 j · $runs30 runs", fontSize = 10.5.sp, color = Kc.mute, style = CostsTnum)
                            Icon(if (clokModOpen) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown, null, tint = Kc.mute, modifier = Modifier.size(18.dp))
                        }
                        if (clokModOpen) {
                            val totM = maxOf(0.01, ck30)
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                for (i in 0 until minOf(6, ckMods.length())) {
                                    val x = ckMods.getJSONObject(i)
                                    val mn = x.optString("model")
                                    val mc = x.optDouble("cost", 0.0)
                                    val mr = x.optInt("runs")
                                    val mCol = when {
                                        mn.contains("astra", true) || mn.contains("neon", true) || mn.contains("fable", true) -> Color(0xFF8A5CC2)
                                        mn.contains("sol", true) || mn.contains("opus", true) -> Kc.clay
                                        mn.contains("sonnet", true) || mn.contains("helium", true) || mn.contains("hydrogen", true) -> Color(0xFF3C6DB0)
                                        else -> CodexGreen
                                    }
                                    CostBarRow("$mn ($mr)", mc, pctOf(mc, totM), mCol)
                                }
                            }
                        }
                    }
                }

                // --- 3. Tableau simple par jour (14 derniers jours) ---
                val allDates = remember(cdays, clokDailyMap) {
                    (cdays.map { it.optString("date") } + clokDailyMap.keys).filter { it.isNotBlank() }.distinct().sortedDescending().take(14)
                }
                if (allDates.isNotEmpty()) {
                    Column(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Kc.card)
                            .border(1.dp, Kc.line, RoundedCornerShape(16.dp)).padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(5.dp),
                    ) {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text("Dépense par jour", fontSize = 13.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.weight(1f))
                            Text("14 j · KD + CLOK", fontSize = 10.5.sp, color = Kc.mute)
                        }
                        Row(Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text("Jour", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.width(if (narrow) 52.dp else 66.dp))
                            Text("Claude", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Kc.clay, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
                            Text("Codex", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = CodexGreen, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
                            Text("Google", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = GoogleBlue, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
                            Text("Total", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Kc.ink, textAlign = TextAlign.End, modifier = Modifier.weight(1.1f))
                            Text("CLOK", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = ClokViolet, textAlign = TextAlign.End, modifier = Modifier.width(if (narrow) 38.dp else 44.dp))
                        }
                        HorizontalDivider(color = Kc.line.copy(alpha = 0.7f))
                        for (dt in allDates) {
                            val cd = cdMap[dt]; val cl = clokDailyMap[dt]; val bp = cl?.optJSONObject("byProv")
                            val kCl = kdProvOf(cd, "claude"); val cCl = if (hasClokApi) (bp?.optDouble("claude", 0.0) ?: 0.0) else ckProvOf(cd, "claude")
                            val kCx = kdProvOf(cd, "codex"); val cCx = if (hasClokApi) (bp?.optDouble("codex", 0.0) ?: 0.0) else ckProvOf(cd, "codex")
                            val kGg = kdProvOf(cd, "google"); val cGg = if (hasClokApi) (bp?.optDouble("google", 0.0) ?: 0.0) else ckProvOf(cd, "google")
                            val totCk = cCl + cCx + cGg; val tot = kCl + kCx + kGg + totCk
                            val pCk = pctOf(totCk, tot)
                            val isToday = dt == todayStr
                            fun cell(v: Double) = if (v < 0.05) "—" else if (v >= 10) "${Math.round(v)}$" else String.format(Locale.US, "%.1f$", v)
                            Row(
                                Modifier.fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (isToday) Kc.claySoft.copy(alpha = 0.65f) else Color.Transparent)
                                    .padding(vertical = 5.dp, horizontal = 2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    if (isToday) "Auj." else dayShortFr(dt),
                                    fontSize = if (narrow) 10.5.sp else 11.5.sp,
                                    fontWeight = if (isToday) FontWeight.ExtraBold else FontWeight.Medium,
                                    color = if (isToday) Kc.clay else Kc.ink,
                                    maxLines = 1,
                                    modifier = Modifier.width(if (narrow) 52.dp else 66.dp),
                                )
                                Text(cell(kCl + cCl), fontSize = if (narrow) 10.5.sp else 11.sp, color = if (kCl + cCl < 0.05) Kc.mute.copy(alpha = 0.5f) else Kc.ink, textAlign = TextAlign.End, style = CostsTnum, modifier = Modifier.weight(1f))
                                Text(cell(kCx + cCx), fontSize = if (narrow) 10.5.sp else 11.sp, color = if (kCx + cCx < 0.05) Kc.mute.copy(alpha = 0.5f) else Kc.ink, textAlign = TextAlign.End, style = CostsTnum, modifier = Modifier.weight(1f))
                                Text(cell(kGg + cGg), fontSize = if (narrow) 10.5.sp else 11.sp, color = if (kGg + cGg < 0.05) Kc.mute.copy(alpha = 0.5f) else Kc.ink, textAlign = TextAlign.End, style = CostsTnum, modifier = Modifier.weight(1f))
                                Text(cell(tot), fontSize = if (narrow) 11.sp else 11.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink, textAlign = TextAlign.End, style = CostsTnum, modifier = Modifier.weight(1.1f))
                                Box(Modifier.width(if (narrow) 38.dp else 44.dp), contentAlignment = Alignment.CenterEnd) {
                                    if (totCk >= 0.5) {
                                        Text(
                                            "$pCk%",
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = ClokViolet,
                                            style = CostsTnum,
                                            modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(ClokViolet.copy(alpha = 0.13f)).padding(horizontal = 5.dp, vertical = 1.dp),
                                        )
                                    } else {
                                        Text("—", fontSize = 10.5.sp, color = Kc.mute.copy(alpha = 0.5f))
                                    }
                                }
                            }
                        }
                    }
                }

                // --- 4. Par type de travail (affiche immediatement, independant de ccusage) ---
                val kinds = kindData?.optJSONArray("kinds")
                if (kinds != null && kinds.length() > 0) {
                    val kList = List(kinds.length()) { kinds.getJSONObject(it) }
                    val totW = kList.sumOf { it.optDouble("w", 0.0) }.coerceAtLeast(1.0)
                    Column(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Kc.card)
                            .border(1.dp, Kc.line, RoundedCornerShape(16.dp)).padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(7.dp),
                    ) {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text("Par type de travail", fontSize = 13.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.weight(1f))
                            Text("7 j · ${kindData?.optInt("turns") ?: 0} rép.", fontSize = 10.5.sp, color = Kc.mute, style = CostsTnum)
                        }
                        for (k in kList) {
                            val nm = k.optString("k")
                            val w = k.optDouble("w", 0.0)
                            val col = when (nm) {
                                "discussion" -> Color(0xFFD9A21B)
                                "code" -> Color(0xFF2E9D5B)
                                "lecture" -> Color(0xFF3C6DB0)
                                "commandes" -> Color(0xFF7A8794)
                                "agents" -> Color(0xFF8A5CC2)
                                "web" -> Color(0xFFC2417A)
                                else -> Color(0xFFB9A37A)
                            }
                            CostBarRow(nm.replaceFirstChar { it.uppercase() }, null, pctOf(w, totW), col)
                        }
                    }
                }

                // --- 5. Detail Claude Code (ccusage) : charge en douceur sans clignotement ---
                if (ccPending && ccData == null) {
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(14.dp)).padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Spinner(14, Kc.clay)
                        Text("Détail des sessions Claude en cours de calcul…", fontSize = 12.sp, color = Kc.mute)
                    }
                } else if (ccData != null) {
                    val fams = HashMap<String, Double>()
                    for (x in ccDaily.filter { it.optString("date") in lim30Str..todayStr }) {
                        val ms = x.optJSONArray("models") ?: continue
                        for (i in 0 until ms.length()) {
                            val m = ms.getJSONObject(i)
                            val f = famOf(m.optString("model"))
                            fams[f] = (fams[f] ?: 0.0) + m.optDouble("cost", 0.0)
                        }
                    }
                    val totF = fams.values.sum()
                    if (totF > 0) {
                        Column(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Kc.card)
                                .border(1.dp, Kc.line, RoundedCornerShape(16.dp)).padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(7.dp),
                        ) {
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Text("KloniDesk (Claude) par modèle", fontSize = 13.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.weight(1f))
                                Text("30 j", fontSize = 10.5.sp, color = Kc.mute)
                            }
                            for ((f, c) in fams.entries.sortedByDescending { it.value }) {
                                val lbl = if (f == "other") "Autres" else f.replaceFirstChar { it.uppercase() }
                                CostBarRow(lbl, c, pctOf(c, totF), famCol(f))
                            }
                        }
                    }

                    val ss = ccData!!.optJSONArray("sessions") ?: JSONArray()
                    if (ss.length() > 0) {
                        val count = if (showAllSess) ss.length() else minOf(10, ss.length())
                        Column(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Kc.card)
                                .border(1.dp, Kc.line, RoundedCornerShape(16.dp)).padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Text("Sessions les plus chères", fontSize = 13.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.weight(1f))
                                Text("7 j", fontSize = 10.5.sp, color = Kc.mute)
                            }
                            val liveList = me.icall.klonidesk.Sessions.list.value
                            for (i in 0 until count) {
                                val x = ss.getJSONObject(i)
                                val clId = x.optString("id")
                                val openObj = liveList.firstOrNull { it.claudeSession == clId }
                                val repo = x.optString("repo").replace(Regex("^-home-[^-]+-"), "").replace(Regex("^dev-"), "")
                                val mArr = x.optJSONArray("models")
                                val mFams = if (mArr != null) (0 until mArr.length()).map { famOf(mArr.optString(it)) }.distinct().take(2) else emptyList()
                                Row(
                                    Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Kc.bg)
                                        .clickable(enabled = openObj != null) { openObj?.let { open(it.id) } }
                                        .padding(horizontal = 10.dp, vertical = 8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Text(
                                            x.optString("title").ifBlank { clId.take(10) },
                                            fontSize = 13.sp,
                                            fontWeight = if (openObj != null) FontWeight.Bold else FontWeight.Medium,
                                            color = if (openObj != null) Kc.ink else Kc.ink.copy(alpha = 0.8f),
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            style = TextStyle(textDirection = dirOf(x.optString("title"))),
                                        )
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                            for (mf in mFams) {
                                                Text(
                                                    mf.replaceFirstChar { it.uppercase() },
                                                    fontSize = 9.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = Color.White,
                                                    modifier = Modifier.clip(RoundedCornerShape(4.dp)).background(famCol(mf)).padding(horizontal = 4.dp, vertical = 0.5.dp),
                                                )
                                            }
                                            if (repo.isNotBlank()) Text(repo + if (openObj != null) " · ouverte" else "", fontSize = 10.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        }
                                    }
                                    Spacer(Modifier.width(8.dp))
                                    Text(money(x.optDouble("cost", 0.0)), fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, style = CostsTnum)
                                }
                            }
                            if (ss.length() > 10 && !showAllSess) {
                                Text(
                                    "Voir les ${ss.length()} sessions",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Kc.clay,
                                    modifier = Modifier.padding(top = 4.dp).clickable { showAllSess = true },
                                )
                            }
                        }
                    }
                }

                // --- 6. Accordeon detail technique des quotas par compte (aligne sur 17-couts.js) ---
                if (cdays.isNotEmpty()) {
                    Column(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.card)
                            .border(1.dp, Kc.line, RoundedCornerShape(14.dp)).padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Row(Modifier.fillMaxWidth().clickable { techOpen = !techOpen }, verticalAlignment = Alignment.CenterVertically) {
                            Text("Détail technique des quotas (avancé)", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.weight(1f))
                            Icon(if (techOpen) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown, null, tint = Kc.mute, modifier = Modifier.size(18.dp))
                        }
                        if (techOpen) {
                            Text("% du quota 7 j mesuré par fournisseur (KD · +CLOK · +autres).", fontSize = 10.5.sp, color = Kc.mute)
                            for (d in cdays.takeLast(7).reversed()) {
                                val dt = d.optString("date")
                                fun qTxt(p: String): String {
                                    val o = d.optJSONObject(p) ?: return "—"
                                    val k = if (o.optBoolean("known")) "${Math.round(o.optDouble("pct", 0.0))}%" else "…"
                                    val ck = o.optJSONObject("clok")?.optDouble("pct", 0.0) ?: 0.0
                                    return if (ck >= 0.5) "$k+${Math.round(ck)}c" else k
                                }
                                Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text(if (dt == todayStr) "Auj." else dayShortFr(dt), fontSize = 11.sp, color = Kc.ink, modifier = Modifier.width(56.dp))
                                    Text("Cl ${qTxt("claude")}", fontSize = 10.5.sp, color = Kc.clay, style = CostsTnum, modifier = Modifier.weight(1f))
                                    Text("Cx ${qTxt("codex")}", fontSize = 10.5.sp, color = CodexGreen, style = CostsTnum, modifier = Modifier.weight(1f))
                                    Text("Gg ${qTxt("google")}", fontSize = 10.5.sp, color = GoogleBlue, style = CostsTnum, modifier = Modifier.weight(1f))
                                }
                            }
                        }
                    }
                }
                Spacer(Modifier.height(20.dp))
            }
        }
    }
}

@Composable
private fun CostTile(label: String, kd: Double, ck: Double, hasClok: Boolean, main: Boolean, compact: Boolean, modifier: Modifier) {
    val tot = kd + ck
    val pCk = pctOf(ck, tot)
    val pKd = if (tot > 0) 100 - pCk else 0
    Column(
        modifier.clip(RoundedCornerShape(14.dp)).background(Kc.card)
            .border(1.dp, if (main) Kc.clay.copy(alpha = 0.55f) else Kc.line, RoundedCornerShape(14.dp))
            .padding(horizontal = if (compact) 7.dp else 10.dp, vertical = 9.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(label.uppercase(), fontSize = 9.5.sp, letterSpacing = 0.5.sp, fontWeight = FontWeight.Bold, color = if (main) Kc.clay else Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(money(tot), fontSize = if (compact) 15.5.sp else 18.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, maxLines = 1, style = CostsTnum)
        if (hasClok) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(5.dp).background(Kc.clay, CircleShape))
                    Spacer(Modifier.width(3.dp))
                    Text(if (compact) moneyShort(kd) else "KD ${moneyShort(kd)}", fontSize = if (compact) 9.sp else 9.5.sp, color = Kc.mute, maxLines = 1, style = CostsTnum, modifier = Modifier.weight(1f))
                    Text("$pKd%", fontSize = if (compact) 9.sp else 10.sp, fontWeight = FontWeight.Bold, color = Kc.ink, style = CostsTnum)
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(5.dp).background(ClokViolet, CircleShape))
                    Spacer(Modifier.width(3.dp))
                    Text(if (compact) moneyShort(ck) else "CK ${moneyShort(ck)}", fontSize = if (compact) 9.sp else 9.5.sp, color = ClokViolet.copy(alpha = 0.85f), maxLines = 1, style = CostsTnum, modifier = Modifier.weight(1f))
                    Text("$pCk%", fontSize = if (compact) 9.sp else 10.sp, fontWeight = FontWeight.Bold, color = ClokViolet, style = CostsTnum)
                }
            }
        }
    }
}

@Composable
private fun CostBarRow(label: String, cost: Double?, pct: Int, col: Color) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
        Box(Modifier.size(8.dp).background(col, CircleShape))
        Text(label, fontSize = 12.sp, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(105.dp))
        Box(Modifier.weight(1f).height(6.dp).clip(RoundedCornerShape(999.dp)).background(Kc.code)) {
            Box(Modifier.fillMaxWidth((pct / 100f).coerceIn(0f, 1f)).fillMaxHeight().clip(RoundedCornerShape(999.dp)).background(col))
        }
        Text(
            if (cost != null) "${money(cost)} · $pct%" else "$pct%",
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            color = Kc.ink,
            style = CostsTnum,
        )
    }
}
