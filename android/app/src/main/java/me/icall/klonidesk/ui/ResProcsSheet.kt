package me.icall.klonidesk.ui

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Memory
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material.icons.filled.Storage
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.icall.klonidesk.Net
import me.icall.klonidesk.Sessions
import org.json.JSONArray
import org.json.JSONObject

private val RpTnum = TextStyle(fontFeatureSettings = "tnum")

private fun rpFmtAge(sec0: Long): String {
    val sec = sec0.coerceAtLeast(0L)
    if (sec < 60) return "${sec} s"
    if (sec < 3600) return "${sec / 60} min"
    val h = sec / 3600; val m = (sec % 3600) / 60
    return if (h < 48) if (m > 0) "${h} h $m" else "${h} h" else "${h / 24} j"
}

private fun rpFmtMb(mb: Double): String =
    if (mb >= 1024.0) String.format(java.util.Locale.FRENCH, "%.1f Go", mb / 1024.0)
    else "${Math.round(mb)} Mo"

private fun rpFmtRate(kbps: Double): String = when {
    kbps >= 1024.0 -> String.format(java.util.Locale.FRENCH, "%.1f Mo/s", kbps / 1024.0)
    kbps >= 10.0 -> "${Math.round(kbps)} Ko/s"
    else -> String.format(java.util.Locale.FRENCH, "%.1f Ko/s", kbps)
}

private fun rpFriendlyName(r: JSONObject): String {
    val a = r.optString("args")
    val n = r.optString("name").ifBlank { "proc" }
    if (Regex("kloni\\.js\\b").containsMatchIn(a)) return "KloniDesk"
    if (Regex("tools/relay\\.js\\b").containsMatchIn(a)) return "Relais session"
    if (a.contains("superchrome", true) && (n + a).contains("chrom", true)) {
        return if (Regex("--type=renderer\\b").containsMatchIn(a)) "SuperChrome (onglet)" else "SuperChrome"
    }
    if (Regex("\\bagy\\b").containsMatchIn(n) || Regex("/agy\\b").containsMatchIn(a)) return "Antigravity"
    if (Regex("\\bclaude\\b").containsMatchIn(n) || Regex("/claude\\b").containsMatchIn(a)) return "Claude Code"
    if (Regex("\\bcodex\\b").containsMatchIn(n) || Regex("/codex\\b").containsMatchIn(a)) return "Codex"
    val m = Regex("/([^/\\s]+\\.(?:py|php|js|sh))\\b").find(a)
    if (m != null && Regex("^(?:python3?|php|node|MainThread|bash|sh)$", RegexOption.IGNORE_CASE).matches(n)) {
        val base = if (n.equals("MainThread", true)) "node" else n
        return "$base · ${m.groupValues[1]}"
    }
    return n
}

private fun rpLevel(pct: Int?, warn: Int, bad: Int): Int = when {
    pct == null -> -1
    pct >= bad -> 2
    pct >= warn -> 1
    else -> 0
}

private fun rpActiveBg(level: Int): Color = when (level) {
    2 -> Color(0xFFB22B2B)
    1 -> Color(0xFFA85C10)
    else -> Color(0xFF1E5638)
}

private fun rpActiveBar(level: Int): Color = when (level) {
    2 -> Color(0xFFFECACA)
    1 -> Color(0xFFFDE08D)
    else -> Color(0xFF74F0A8)
}

private fun rpMetricColor(level: Int): Color = when (level) {
    2 -> Kc.err
    1 -> Kc.warn
    0 -> Kc.ok
    else -> Kc.mute
}

/** Feuille modale Ressources PC (miroir web) : 3 onglets RAM / I/O / CPU, temps reel 3 s, Pause sur sessions + Tuer en 2 clics. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ResourcesProcsSheet(initialTab: String, onDismiss: () -> Unit, onChanged: () -> Unit = {}) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var tab by remember(initialTab) { mutableStateOf(if (initialTab in listOf("ram", "io", "cpu")) initialTab else "ram") }
    var live by remember { mutableStateOf(true) }
    var data by remember { mutableStateOf<JSONObject?>(null) }
    var loading by remember { mutableStateOf(false) }
    var errMsg by remember { mutableStateOf("") }
    var armPid by remember { mutableStateOf<Int?>(null) }
    var armUntil by remember { mutableLongStateOf(0L) }
    var killing by remember { mutableStateOf(setOf<Int>()) }
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val sessionsList by Sessions.list.collectAsState()

    suspend fun fetchProcs(manual: Boolean = false) {
        if (!manual && armPid != null && System.currentTimeMillis() <= armUntil) return
        if (manual) loading = true
        try {
            val d = Net.getJson("/api/mem/procs")
            if (d.optBoolean("ok", true)) {
                data = d
                errMsg = ""
                d.optJSONObject("mem")?.let { Sessions.serverMem.value = it }
            }
        } catch (e: Exception) {
            if (data == null) errMsg = e.message ?: "Impossible de lire les processus"
        } finally {
            loading = false
        }
    }

    LaunchedEffect(Unit) { fetchProcs(true) }
    LaunchedEffect(live) {
        if (!live) return@LaunchedEffect
        while (true) {
            val waitMs = if (data != null && !data!!.optBoolean("hasDelta", false)) 1100L else 3000L
            delay(waitMs); me.icall.klonidesk.Sessions.awaitFg()
            fetchProcs(false)
        }
    }
    LaunchedEffect(armPid) {
        if (armPid != null) {
            delay(4500)
            armPid = null
        }
    }

    val mem = data?.optJSONObject("mem") ?: Sessions.serverMem.value
    val tot = mem?.optLong("totalMB") ?: 0L
    val avail = mem?.optLong("availMB") ?: 0L
    val ramPct = if (mem != null && tot > 0) mem.optInt("pct", (100 * (tot - avail) / tot).toInt()) else null
    val ramWarn = mem?.optInt("warn", 70) ?: 70
    val ramHold = mem?.optInt("hold", 85) ?: 85
    val ramSub = if (mem != null && tot > 0) String.format(java.util.Locale.FRENCH, "%.1f / %d Go", (tot - avail) / 1024.0, Math.round(tot / 1024.0)) else "mesure…"
    val ioPct = if (mem != null && !mem.isNull("ioPct")) mem.optInt("ioPct") else null
    val ioD = mem?.optInt("ioD", 0) ?: 0
    val ioSub = "$ioD bloqué" + (if (ioD > 1) "s" else "") + " (D)"
    val cpus = mem?.optInt("cpus", 4)?.coerceAtLeast(1) ?: 4
    val load1 = mem?.optDouble("load1", 0.0) ?: 0.0
    val cpuPct = if (mem != null && !mem.isNull("cpuPct")) mem.optInt("cpuPct") else if (mem != null) Math.round((load1 / cpus) * 100).toInt().coerceIn(0, 100) else null
    val cpuSub = "load " + String.format(java.util.Locale.FRENCH, "%.1f", load1)
    val hostMeta = buildList {
        val h = mem?.optString("host").orEmpty().ifBlank { me.icall.klonidesk.Store.serverName }
        if (h.isNotBlank()) add(h)
        if (cpus > 0) add("$cpus cœurs")
        if (tot > 0) add("${Math.round(tot / 1024.0)} Go")
    }.joinToString(" · ")

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, containerColor = Kc.card) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 14.dp).padding(bottom = 20.dp)) {
            // En-tete
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.width(3.5.dp).height(16.dp).clip(RoundedCornerShape(2.dp)).background(Kc.ok))
                Spacer(Modifier.width(8.dp))
                Column(Modifier.weight(1f)) {
                    Text("Ressources PC", fontSize = 15.5.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink)
                    if (hostMeta.isNotBlank()) Text(hostMeta, fontSize = 10.5.sp, color = Kc.mute, style = RpTnum, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Row(
                    Modifier.clip(RoundedCornerShape(999.dp))
                        .background(if (live) Kc.ok.copy(alpha = 0.11f) else Kc.bg)
                        .border(1.dp, if (live) Kc.ok.copy(alpha = 0.42f) else Kc.line, RoundedCornerShape(999.dp))
                        .clickable { live = !live }.padding(horizontal = 9.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(6.dp).background(if (live) Kc.ok else Kc.mute, CircleShape))
                    Spacer(Modifier.width(5.dp))
                    Text(if (live) "En direct" else "En pause", fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, color = if (live) Kc.ok else Kc.mute)
                }
                Spacer(Modifier.width(6.dp))
                Box(
                    Modifier.size(30.dp).clip(RoundedCornerShape(9.dp)).background(Kc.code).border(1.dp, Kc.line, RoundedCornerShape(9.dp))
                        .clickable { scope.launch { fetchProcs(true) } },
                    contentAlignment = Alignment.Center,
                ) {
                    if (loading) Spinner(13) else Icon(Icons.Default.Refresh, "Actualiser", tint = Kc.mute, modifier = Modifier.size(15.dp))
                }
                Spacer(Modifier.width(5.dp))
                Box(
                    Modifier.size(30.dp).clip(RoundedCornerShape(9.dp)).background(Kc.code).border(1.dp, Kc.line, RoundedCornerShape(9.dp))
                        .clickable(onClick = onDismiss),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Default.Close, "Fermer", tint = Kc.mute, modifier = Modifier.size(15.dp))
                }
            }
            Spacer(Modifier.height(11.dp))

            // Rail segmenté avec 3 onglets hyper lisibles (onglet actif vert foret contraste)
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(14.dp)).padding(4.dp),
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                data class TabSpec(val key: String, val lbl: String, val ico: ImageVector, val pct: Int?, val sub: String, val lvl: Int)
                val specs = listOf(
                    TabSpec("ram", "RAM", Icons.Default.Memory, ramPct, ramSub, rpLevel(ramPct, ramWarn, ramHold)),
                    TabSpec("io", "I/O", Icons.Default.Storage, ioPct, ioSub, rpLevel(ioPct, 15, 40)),
                    TabSpec("cpu", "CPU", Icons.Default.Speed, cpuPct, cpuSub, rpLevel(cpuPct, 65, 85)),
                )
                for (sp in specs) {
                    val on = tab == sp.key
                    val bg = if (on) rpActiveBg(sp.lvl) else Color.Transparent
                    val fg = if (on) Color.White else Kc.mute
                    val valCol = if (on) Color.White else rpMetricColor(sp.lvl)
                    val barCol = if (on) rpActiveBar(sp.lvl) else rpMetricColor(sp.lvl)
                    val barTrack = if (on) Color.White.copy(alpha = 0.22f) else Kc.line.copy(alpha = 0.9f)
                    val wFrac = if (sp.pct == null || sp.pct == 0) 0f else (sp.pct.coerceIn(4, 100) / 100f)
                    Column(
                        Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).background(bg)
                            .clickable { tab = sp.key; armPid = null }.padding(horizontal = 9.dp, vertical = 8.dp),
                    ) {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Icon(sp.ico, null, tint = fg, modifier = Modifier.size(13.dp))
                            Spacer(Modifier.width(4.dp))
                            Text(sp.lbl, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp, color = fg, modifier = Modifier.weight(1f), maxLines = 1)
                            Text(if (sp.pct == null) "…" else "${sp.pct}%", fontSize = 13.5.sp, fontWeight = FontWeight.ExtraBold, color = valCol, style = RpTnum, maxLines = 1)
                        }
                        Spacer(Modifier.height(5.dp))
                        Box(Modifier.fillMaxWidth().height(3.5.dp).clip(RoundedCornerShape(999.dp)).background(barTrack)) {
                            if (wFrac > 0f) Box(Modifier.fillMaxWidth(wFrac).fillMaxHeight().clip(RoundedCornerShape(999.dp)).background(barCol))
                        }
                        Spacer(Modifier.height(4.dp))
                        Text(sp.sub, fontSize = 9.5.sp, color = if (on) Color.White.copy(alpha = 0.84f) else Kc.mute, style = RpTnum, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
            Spacer(Modifier.height(9.dp))

            // Barre contextuelle + actions rapides
            val load5 = mem?.optDouble("load5", 0.0) ?: 0.0
            val load15 = mem?.optDouble("load15", 0.0) ?: 0.0
            val hasDelta = data?.optBoolean("hasDelta", false) == true
            val subInfo = when (tab) {
                "ram" -> "Processus par mémoire occupée" + (if ((mem?.optInt("swapPct", 0) ?: 0) > 0) " · swap ${mem?.optInt("swapPct")} %" else "")
                "io" -> if (hasDelta) "Activité disque en direct et bloqués (D)" else "Mesure du débit disque…"
                else -> String.format(java.util.Locale.FRENCH, "Charge : %.1f (1m) · %.1f (5m) · %.1f (15m)", load1, load5, load15)
            }
            Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(subInfo, fontSize = 11.sp, color = Kc.mute, modifier = Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis, style = RpTnum)
                if (tab == "ram") {
                    Text(
                        "Sessions au repos",
                        fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink,
                        modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(8.dp)).clickable {
                            scope.launch {
                                val idle = sessionsList.filter { !it.later && it.status != "working" && it.status != "waiting" && (it.engine != "codex" || it.agy || it.opencode) && it.ramMB > 0 }
                                if (idle.isEmpty()) Toast.makeText(ctx, "Aucune session inactive avec processus ouvert", Toast.LENGTH_SHORT).show()
                                else {
                                    var n = 0
                                    for (x in idle) try { Sessions.op("/api/nap", x.id); n++ } catch (_: Exception) {}
                                    Toast.makeText(ctx, "$n session(s) mises au repos", Toast.LENGTH_SHORT).show()
                                    delay(1500); fetchProcs(true); onChanged()
                                }
                            }
                        }.padding(horizontal = 8.dp, vertical = 5.dp),
                    )
                }
                if (tab == "ram" || tab == "io") {
                    Text(
                        "Vider /tmp",
                        fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink,
                        modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(8.dp)).clickable {
                            scope.launch {
                                try {
                                    val r = Net.post("/api/mem/tmp", JSONObject())
                                    val dirs = r.optJSONArray("dirs")?.length() ?: 0
                                    val freed = r.optInt("freedMB", 0)
                                    Toast.makeText(ctx, if (dirs > 0) "$dirs dossier(s) supprimé(s) : $freed Mo rendus" else "Rien à vider dans /tmp", Toast.LENGTH_SHORT).show()
                                    delay(1200); fetchProcs(true); onChanged()
                                } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                            }
                        }.padding(horizontal = 8.dp, vertical = 5.dp),
                    )
                }
            }

            HorizontalDivider(color = Kc.line.copy(alpha = 0.7f))

            // Liste des processus
            val rawArr: JSONArray? = data?.optJSONArray(tab)
            val allRows = remember(data, tab) {
                val list0 = mutableListOf<JSONObject>()
                if (rawArr != null) for (i in 0 until rawArr.length()) rawArr.optJSONObject(i)?.let { list0.add(it) }
                if (tab == "cpu" && hasDelta) {
                    val active = list0.filter { it.optDouble("cpuNow", 0.0) >= 0.1 }
                    if (active.isNotEmpty()) active else list0
                } else list0
            }

            Column(Modifier.fillMaxWidth().heightIn(min = 180.dp, max = 430.dp).verticalScroll(rememberScrollState())) {
                when {
                    errMsg.isNotBlank() -> Box(Modifier.fillMaxWidth().padding(vertical = 28.dp), contentAlignment = Alignment.Center) {
                        Text(errMsg, fontSize = 12.5.sp, color = Kc.err)
                    }
                    data == null -> Box(Modifier.fillMaxWidth().padding(vertical = 28.dp), contentAlignment = Alignment.Center) {
                        Text("Chargement des processus…", fontSize = 12.5.sp, color = Kc.mute)
                    }
                    allRows.isEmpty() -> Box(Modifier.fillMaxWidth().padding(vertical = 28.dp), contentAlignment = Alignment.Center) {
                        Text(
                            when (tab) {
                                "io" -> "Aucune activité disque significative pour le moment."
                                "cpu" -> "Processeur au calme — aucun processus actif."
                                else -> "Aucun processus au-dessus de 10 Mo."
                            },
                            fontSize = 12.5.sp, color = Kc.mute,
                        )
                    }
                    else -> {
                        val totMb = if (tot > 0) tot.toDouble() else 16384.0
                        val maxRam = maxOf(1024.0, allRows.maxOfOrNull { it.optDouble("mb", 0.0) } ?: 1024.0)
                        val maxIo = maxOf(50.0, allRows.maxOfOrNull { it.optDouble("ioKBps", 0.0) } ?: 50.0)
                        val maxIoCum = maxOf(10.0, allRows.maxOfOrNull { it.optDouble("ioTotalMB", 0.0) } ?: 10.0)
                        val maxCpu = maxOf(25.0, allRows.maxOfOrNull { it.optDouble("cpuNow", it.optDouble("cpu", 0.0)) } ?: 25.0)
                        allRows.forEachIndexed { idx, r ->
                            if (idx > 0) HorizontalDivider(color = Kc.line.copy(alpha = 0.45f))
                            val pid = r.optInt("pid")
                            val start = r.optLong("start")
                            val mb = r.optDouble("mb", 0.0)
                            val cpuNow = r.optDouble("cpuNow", r.optDouble("cpu", 0.0))
                            val cpuAvg = r.optDouble("cpu", 0.0)
                            val ioKBps = r.optDouble("ioKBps", 0.0)
                            val ioR = r.optDouble("ioRKBps", 0.0)
                            val ioW = r.optDouble("ioWKBps", 0.0)
                            val ioTot = r.optDouble("ioTotalMB", 0.0)
                            val isD = r.optBoolean("isD", false)
                            val prot = r.optBoolean("protect", false)
                            val protWhy = r.optString("protWhy")
                            val sess = r.optString("session")
                            val sessId = r.optString("sessionId")
                            val sessBusy = r.optBoolean("sessionBusy", false)
                            val age = r.optLong("age", 0L)
                            val args = r.optString("args")
                            val armed = armPid == pid && System.currentTimeMillis() <= armUntil
                            val dying = pid in killing

                            val (mainVal, subVal, barFrac, lvl) = when (tab) {
                                "ram" -> {
                                    val l = if (mb >= 2048) 2 else if (mb >= 700) 1 else 0
                                    val f = (mb / maxRam).toFloat().coerceIn(0.04f, 1f)
                                    val s2 = "${Math.round(100 * mb / totMb)} % · CPU ${Math.round(cpuNow)} %"
                                    Quad(rpFmtMb(mb), s2, f, l)
                                }
                                "io" -> {
                                    if (isD) {
                                        Quad(if (ioKBps >= 1) rpFmtRate(ioKBps) else "Bloqué D", "L ${rpFmtRate(ioR)} · E ${rpFmtRate(ioW)}", 1f, 2)
                                    } else if (ioKBps >= 1) {
                                        val l = if (ioKBps >= 5120) 2 else if (ioKBps >= 512) 1 else 0
                                        Quad(rpFmtRate(ioKBps), "L ${rpFmtRate(ioR)} · E ${rpFmtRate(ioW)}", (ioKBps / maxIo).toFloat().coerceIn(0.06f, 1f), l)
                                    } else {
                                        Quad(rpFmtMb(ioTot), "cumul disque · RAM ${rpFmtMb(mb)}", (ioTot / maxIoCum).toFloat().coerceIn(0.04f, 1f), -1)
                                    }
                                }
                                else -> {
                                    val mv = (if (cpuNow >= 10) "${Math.round(cpuNow)}" else String.format(java.util.Locale.FRENCH, "%.1f", cpuNow)) + " %"
                                    val l = if (cpuNow >= 90) 2 else if (cpuNow >= 45) 1 else if (cpuNow >= 0.5) 0 else -1
                                    val f = if (cpuNow <= 0) 0f else (cpuNow / maxCpu).toFloat().coerceIn(0.05f, 1f)
                                    Quad(mv, "RAM ${rpFmtMb(mb)} · moy. ${Math.round(cpuAvg)} %", f, l)
                                }
                            }
                            val mCol = rpMetricColor(lvl)

                            Column(
                                Modifier.fillMaxWidth()
                                    .background(if (isD) Kc.err.copy(alpha = 0.06f) else Color.Transparent)
                                    .padding(vertical = 9.dp, horizontal = 4.dp),
                            ) {
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    Text(rpFriendlyName(r), fontSize = 12.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    if (isD) {
                                        Spacer(Modifier.width(5.dp))
                                        Text("D · bloqué", fontSize = 9.5.sp, fontWeight = FontWeight.Bold, color = Kc.err,
                                            modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.err.copy(alpha = 0.14f)).padding(horizontal = 6.dp, vertical = 1.dp))
                                    }
                                    Spacer(Modifier.width(6.dp))
                                    Text("PID $pid · ${rpFmtAge(age)}", fontSize = 10.sp, color = Kc.mute, fontFamily = FontFamily.Monospace, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(mainVal, fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, color = mCol, style = RpTnum, maxLines = 1)
                                }
                                if (sess.isNotBlank()) {
                                    Spacer(Modifier.height(3.dp))
                                    Text(
                                        sess, fontSize = 10.sp, fontWeight = FontWeight.SemiBold, color = Kc.clay, maxLines = 1, overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).padding(horizontal = 7.dp, vertical = 2.dp),
                                    )
                                }
                                if (args.isNotBlank()) {
                                    Spacer(Modifier.height(3.dp))
                                    Text(args, fontSize = 10.5.sp, color = Kc.mute, fontFamily = FontFamily.Monospace, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                                Spacer(Modifier.height(6.dp))
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Column(Modifier.weight(1f)) {
                                        Box(Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(999.dp)).background(Kc.line.copy(alpha = 0.8f))) {
                                            if (barFrac > 0f) Box(Modifier.fillMaxWidth(barFrac).fillMaxHeight().clip(RoundedCornerShape(999.dp)).background(mCol))
                                        }
                                        Spacer(Modifier.height(2.dp))
                                        Text(subVal, fontSize = 10.sp, color = Kc.mute, style = RpTnum, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                    when {
                                        prot -> Row(
                                            Modifier.clip(RoundedCornerShape(8.dp)).background(if (protWhy == "user") Color.Transparent else Kc.code)
                                                .border(1.dp, Kc.line, RoundedCornerShape(8.dp)).padding(horizontal = 8.dp, vertical = 5.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Icon(Icons.Default.Lock, null, tint = Kc.mute, modifier = Modifier.size(11.dp))
                                            Spacer(Modifier.width(4.dp))
                                            Text(if (protWhy == "user") "Autre" else "Protégé", fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.mute)
                                        }
                                        dying -> Text("Arrêt…", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = Kc.mute)
                                        else -> {
                                            if (sessId.isNotBlank()) {
                                                Text(
                                                    "Pause",
                                                    fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Kc.ok,
                                                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(Kc.ok.copy(alpha = 0.10f))
                                                        .border(1.dp, Kc.ok.copy(alpha = 0.42f), RoundedCornerShape(8.dp)).clickable {
                                                            armPid = null
                                                            killing = killing + pid
                                                            scope.launch {
                                                                try {
                                                                    Sessions.op("/api/nap", sessId, JSONObject().put("manual", true).put("interrupt", sessBusy))
                                                                    Toast.makeText(ctx, "Session mise en pause · reprise au prochain message", Toast.LENGTH_SHORT).show()
                                                                } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                                                                delay(1500); killing = killing - pid; fetchProcs(true); onChanged()
                                                            }
                                                        }.padding(horizontal = 9.dp, vertical = 5.dp),
                                                )
                                            }
                                            Text(
                                                if (armed) "Confirmer ?" else "Tuer",
                                                fontSize = 11.sp, fontWeight = FontWeight.Bold, color = if (armed) Color.White else Kc.err,
                                                modifier = Modifier.clip(RoundedCornerShape(8.dp))
                                                    .background(if (armed) Kc.err else Kc.err.copy(alpha = 0.08f))
                                                    .border(1.dp, if (armed) Kc.err else Kc.err.copy(alpha = 0.45f), RoundedCornerShape(8.dp)).clickable {
                                                        if (!armed) {
                                                            armPid = pid
                                                            armUntil = System.currentTimeMillis() + 4500L
                                                        } else {
                                                            armPid = null
                                                            killing = killing + pid
                                                            scope.launch {
                                                                try {
                                                                    val k = Net.post("/api/mem/kill", JSONObject().put("pid", pid).put("start", start))
                                                                    if (k.optBoolean("ok", false)) Toast.makeText(ctx, "Arrêt demandé (${rpFmtMb(k.optDouble("mb", mb))})", Toast.LENGTH_SHORT).show()
                                                                    else Toast.makeText(ctx, "Refusé : " + k.optString("error", "échec"), Toast.LENGTH_SHORT).show()
                                                                } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                                                                delay(1500); killing = killing - pid; fetchProcs(true); onChanged()
                                                            }
                                                        }
                                                    }.padding(horizontal = 10.dp, vertical = 5.dp),
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

private data class Quad(val a: String, val b: String, val c: Float, val d: Int)
