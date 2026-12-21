package me.icall.klonidesk.ui

import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Dns
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import me.icall.klonidesk.Net
import me.icall.klonidesk.ReloginException
import me.icall.klonidesk.Sessions
import org.json.JSONArray
import org.json.JSONObject

private data class FleetSrv(
    val id: String,
    val name: String,
    val role: String,
    val group: String,
    val ok: Boolean,
    val level: String,
    val cpuPct: Int?,
    val ramPct: Int?,
    val ramTxt: String,
    val diskPct: Int?,
    val calls: Int,
    val callsIn: Int,
    val callsOut: Int,
    val load: String,
    val uptime: String,
    val containers: Int,
    val latencyMs: Int?,
    val note: String,
)

private data class FleetSnapshot(
    val at: Long,
    val up: Int,
    val total: Int,
    val warn: Int,
    val down: Int,
    val calls: Int,
    val servers: List<FleetSrv>,
)

private object FleetMem {
    var last: FleetSnapshot? = null
}

private fun parseFleet(j: JSONObject): FleetSnapshot {
    val sum = j.optJSONObject("summary") ?: JSONObject()
    val arr = j.optJSONArray("servers") ?: JSONArray()
    val list = List(arr.length()) { i ->
        val o = arr.getJSONObject(i)
        FleetSrv(
            id = o.optString("id"),
            name = o.optString("name").ifBlank { o.optString("id") },
            role = o.optString("role"),
            group = o.optString("group", "prod"),
            ok = o.optBoolean("ok"),
            level = o.optString("level", if (o.optBoolean("ok")) "ok" else "err"),
            cpuPct = if (o.isNull("cpuPct")) null else o.optInt("cpuPct"),
            ramPct = if (o.isNull("ramPct")) null else o.optInt("ramPct"),
            ramTxt = o.optString("ramTxt"),
            diskPct = if (o.isNull("diskPct")) null else o.optInt("diskPct"),
            calls = o.optInt("calls"),
            callsIn = o.optInt("callsIn"),
            callsOut = o.optInt("callsOut"),
            load = o.optString("load"),
            uptime = o.optString("uptime"),
            containers = o.optInt("containers"),
            latencyMs = if (o.isNull("latencyMs")) null else o.optInt("latencyMs"),
            note = o.optString("note"),
        )
    }
    return FleetSnapshot(
        at = j.optLong("at", System.currentTimeMillis()),
        up = sum.optInt("up"),
        total = sum.optInt("total"),
        warn = sum.optInt("warn"),
        down = sum.optInt("down"),
        calls = sum.optInt("calls"),
        servers = list,
    )
}

private val FleetTnum = TextStyle(fontFeatureSettings = "tnum")

/** Panneau tout a droite (21/12/2026) : surveillance compacte et soignee de tous les serveurs (Prod ICALL · Maison/Pi · Clients). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ServersPane(active: Boolean, toSessions: () -> Unit = {}, wide: Boolean = false) {
    var snap by remember { mutableStateOf(FleetMem.last) }
    var loading by remember { mutableStateOf(snap == null) }
    var refreshing by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf("") }
    var tick by remember { mutableIntStateOf(0) }
    var clientsOpen by remember { mutableStateOf(false) }
    var expandedId by remember { mutableStateOf("") }
    val pull = rememberPullToRefreshState()

    suspend fun load(fresh: Boolean) {
        if (snap == null) loading = true
        try {
            val j = Net.getJson("/api/fleet" + if (fresh) "?fresh=1" else "", 20000)
            val parsed = parseFleet(j)
            FleetMem.last = parsed
            snap = parsed
            if (parsed.servers.any { it.group == "clients" && (!it.ok || it.level == "err") }) clientsOpen = true
            err = ""
        } catch (e: ReloginException) {
            Sessions.relogin.value = true
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            err = e.message ?: "erreur"
        }
        loading = false
    }

    LaunchedEffect(active, tick) {
        if (!active) return@LaunchedEffect
        while (true) {
            load(tick > 0)
            delay(60_000)
        }
    }
    if (refreshing) LaunchedEffect(true) {
        try { load(true) } finally { refreshing = false }
    }

    val narrow = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp < 380
    val data = snap
    val prod = remember(data) { data?.servers?.filter { it.group == "prod" }.orEmpty() }
    val home = remember(data) { data?.servers?.filter { it.group == "home" }.orEmpty() }
    val clients = remember(data) { data?.servers?.filter { it.group == "clients" }.orEmpty() }

    Column(Modifier.fillMaxSize().background(Kc.bg)) {
        // --- En-tete compact + resume global ---
        Row(
            Modifier.fillMaxWidth().background(Kc.card)
                .padding(horizontal = if (narrow) 10.dp else 14.dp, vertical = if (narrow) 8.dp else 11.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(Modifier.size(32.dp).clip(CircleShape).background(Kc.claySoft), contentAlignment = Alignment.Center) {
                Icon(Icons.Default.Dns, null, tint = Kc.clay, modifier = Modifier.size(18.dp))
            }
            Column(Modifier.weight(1f)) {
                Text("Serveurs", fontSize = if (narrow) 15.sp else 16.5.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink)
                val sub = when {
                    data == null && loading -> "Vérification en cours…"
                    data == null -> "Aucune donnée"
                    else -> {
                        val ageS = maxOf(0L, (System.currentTimeMillis() - data.at) / 1000L)
                        val ageTxt = if (ageS < 60) "à l'instant" else "il y a ${ageS / 60} min"
                        "${data.up}/${data.total} en ligne · $ageTxt"
                    }
                }
                Text(sub, fontSize = 11.sp, color = Kc.mute, style = FleetTnum)
            }
            if (data != null && data.calls > 0) {
                Row(
                    Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.ok.copy(alpha = 0.13f))
                        .border(1.dp, Kc.ok.copy(alpha = 0.35f), RoundedCornerShape(999.dp))
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Box(Modifier.size(6.dp).background(Kc.ok, CircleShape))
                    Text("${data.calls} appels", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Kc.ok, style = FleetTnum)
                }
            }
            Box(
                Modifier.size(34.dp).clip(CircleShape).background(Kc.bg).border(1.dp, Kc.line, CircleShape)
                    .clickable(enabled = !refreshing) { refreshing = true },
                contentAlignment = Alignment.Center,
            ) {
                if (refreshing || loading) Spinner(14, Kc.clay)
                else Icon(Icons.Default.Refresh, "Actualiser", tint = Kc.ink, modifier = Modifier.size(18.dp))
            }
            Box(
                Modifier.size(34.dp).clip(CircleShape).background(Kc.bg).border(1.dp, Kc.line, CircleShape)
                    .clickable(onClick = toSessions),
                contentAlignment = Alignment.Center,
            ) {
                Text("☰", fontSize = 14.sp, color = Kc.ink)
            }
        }
        HorizontalDivider(color = Kc.line)

        if (err.isNotEmpty()) {
            Text("⚠ $err", color = Kc.err, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp))
        }

        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = { refreshing = true },
            modifier = Modifier.weight(1f).fillMaxWidth(),
            state = pull,
            indicator = { PullToRefreshDefaults.Indicator(state = pull, isRefreshing = refreshing, modifier = Modifier.align(Alignment.TopCenter), containerColor = Kc.card, color = Kc.clay) },
        ) {
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(horizontal = if (narrow) 8.dp else 12.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (data != null && data.total > 0) {
                    item(key = "summary") {
                        val allOk = data.down == 0 && data.warn == 0
                        val sumColor = if (data.down > 0) Kc.err else if (data.warn > 0) Kc.warn else Kc.ok
                        val sumMsg = when {
                            data.down > 0 -> "${data.down} serveur(s) en alerte critique · ${data.up}/${data.total} actifs"
                            data.warn > 0 -> "Tous en ligne (${data.up}/${data.total}) · ${data.warn} charge élevée"
                            else -> "Tout est au vert · ${data.up}/${data.total} serveurs en ligne"
                        }
                        Row(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                                .background(sumColor.copy(alpha = if (Kc.dark) 0.16f else 0.10f))
                                .border(1.dp, sumColor.copy(alpha = 0.35f), RoundedCornerShape(12.dp))
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Box(Modifier.size(8.dp).background(sumColor, CircleShape))
                            Text(sumMsg, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (allOk) Kc.ok else sumColor, modifier = Modifier.weight(1f))
                        }
                    }
                }
                if (data == null && loading) {
                    item(key = "load") {
                        Row(Modifier.fillMaxWidth().padding(vertical = 36.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                            Spinner(18, Kc.clay); Spacer(Modifier.width(10.dp))
                            Text("Sonde des serveurs en cours…", fontSize = 13.sp, color = Kc.mute)
                        }
                    }
                }
                if (data != null && data.servers.isEmpty()) {
                    item(key = "empty") {
                        Text("Aucun serveur configuré dans personal.json (clé fleet).", fontSize = 13.sp, color = Kc.mute, modifier = Modifier.padding(16.dp))
                    }
                }
                if (prod.isNotEmpty()) {
                    item(key = "h_prod") { FleetSecHeader("Prod ICALL", "${prod.count { it.ok }}/${prod.size}") }
                    item(key = "g_prod") { FleetGrid(prod, wide, expandedId) { expandedId = if (expandedId == it) "" else it } }
                }
                if (home.isNotEmpty()) {
                    item(key = "h_home") { FleetSecHeader("Maison · Pi", "${home.count { it.ok }}/${home.size}") }
                    item(key = "g_home") { FleetGrid(home, wide, expandedId) { expandedId = if (expandedId == it) "" else it } }
                }
                if (clients.isNotEmpty()) {
                    item(key = "h_cli") {
                        val cDown = clients.count { !it.ok }
                        Row(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                                .clickable { clientsOpen = !clientsOpen }
                                .padding(horizontal = 4.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Box(Modifier.width(3.dp).height(11.dp).clip(RoundedCornerShape(2.dp)).background(if (cDown > 0) Kc.err else Kc.mute))
                            Spacer(Modifier.width(7.dp))
                            Text("SERVEURS CLIENTS (${clients.size})", fontSize = 10.5.sp, letterSpacing = 1.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.weight(1f))
                            Text("${clients.count { it.ok }}/${clients.size}", fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = if (cDown > 0) Kc.err else Kc.ok, style = FleetTnum)
                            Spacer(Modifier.width(4.dp))
                            Icon(if (clientsOpen) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown, null, tint = Kc.mute, modifier = Modifier.size(18.dp))
                        }
                    }
                    if (clientsOpen) {
                        item(key = "g_cli") { FleetGrid(clients, wide, expandedId) { expandedId = if (expandedId == it) "" else it } }
                    }
                }
            }
        }
    }
}

@Composable
private fun FleetSecHeader(title: String, right: String) {
    Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.width(3.dp).height(11.dp).clip(RoundedCornerShape(2.dp)).background(Kc.clay))
        Spacer(Modifier.width(7.dp))
        Text(title.uppercase(), fontSize = 10.5.sp, letterSpacing = 1.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.weight(1f))
        Text(right, fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = Kc.mute, style = FleetTnum)
    }
}

@Composable
private fun FleetGrid(items: List<FleetSrv>, wide: Boolean, expandedId: String, onToggle: (String) -> Unit) {
    if (!wide) {
        Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
            for (s in items) FleetCard(s, expandedId == s.id, Modifier.fillMaxWidth()) { onToggle(s.id) }
        }
    } else {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (row in items.chunked(2)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (s in row) FleetCard(s, expandedId == s.id, Modifier.weight(1f)) { onToggle(s.id) }
                    if (row.size == 1) Spacer(Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
private fun FleetCard(s: FleetSrv, expanded: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val dotColor = when {
        !s.ok || s.level == "err" -> Kc.err
        s.level == "warn" -> Kc.warn
        else -> Kc.ok
    }
    Column(
        modifier.clip(RoundedCornerShape(14.dp)).background(Kc.card)
            .border(1.dp, if (!s.ok) Kc.err.copy(alpha = 0.55f) else if (s.level == "warn") Kc.warn.copy(alpha = 0.45f) else Kc.line, RoundedCornerShape(14.dp))
            .animateContentSize(tween(180))
            .clickable(onClick = onClick)
            .padding(horizontal = 11.dp, vertical = 9.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            Box(Modifier.size(8.dp).background(dotColor, CircleShape))
            Column(Modifier.weight(1f)) {
                Text(s.name, fontSize = 13.5.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (s.role.isNotBlank()) Text(s.role, fontSize = 10.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            when {
                !s.ok -> Text("HORS LIGNE", fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, color = Kc.err,
                    modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(Kc.errBg).padding(horizontal = 6.dp, vertical = 2.dp))
                s.calls > 0 -> Text("📞 ${s.calls}", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Kc.ok, style = FleetTnum,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.ok.copy(alpha = 0.12f)).padding(horizontal = 7.dp, vertical = 2.dp))
                s.containers > 0 -> Text("${s.containers} Docker", fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.mute, style = FleetTnum,
                    modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(Kc.bg).padding(horizontal = 6.dp, vertical = 2.dp))
                s.latencyMs != null -> Text("${s.latencyMs} ms", fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.ok, style = FleetTnum,
                    modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(Kc.bg).padding(horizontal = 6.dp, vertical = 2.dp))
            }
        }
        if (s.ok && (s.cpuPct != null || s.ramPct != null || s.diskPct != null)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                s.cpuPct?.let { FleetMiniBar("CPU", it, 95, 100, Modifier.weight(1f)) }
                s.ramPct?.let { FleetMiniBar("RAM", it, 80, 90, Modifier.weight(1f)) }
                s.diskPct?.let { FleetMiniBar("DD", it, 85, 92, Modifier.weight(1f)) }
            }
        } else if (s.note.isNotBlank()) {
            Text(s.note, fontSize = 11.sp, color = if (!s.ok) Kc.err else Kc.mute, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (expanded) {
            HorizontalDivider(color = Kc.line.copy(alpha = 0.6f))
            val parts = buildList {
                if (s.ramTxt.isNotBlank()) add("RAM ${s.ramTxt}")
                if (s.calls > 0) add("Entrants ${s.callsIn} · Sortants ${s.callsOut}")
                if (s.load.isNotBlank()) add("Charge ${s.load}")
                if (s.uptime.isNotBlank()) add("Actif ${s.uptime}")
                if (s.latencyMs != null && s.latencyMs > 0) add("Ping ${s.latencyMs} ms")
                if (s.note.isNotBlank()) add(s.note)
            }
            if (parts.isNotEmpty()) {
                Text(parts.joinToString("  ·  "), fontSize = 11.sp, lineHeight = 16.sp, color = Kc.mute, style = FleetTnum)
            }
        }
    }
}

@Composable
private fun FleetMiniBar(label: String, pct: Int, warnAt: Int, errAt: Int, modifier: Modifier) {
    val p = pct.coerceIn(0, 100)
    val c = when {
        p >= errAt -> Kc.err
        p >= warnAt -> Kc.warn
        else -> Kc.ok
    }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text(label, fontSize = 9.5.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
            Text("$p%", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = if (p >= warnAt) c else Kc.ink, style = FleetTnum)
        }
        Box(Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(999.dp)).background(Kc.line.copy(alpha = 0.7f))) {
            Box(Modifier.fillMaxWidth(p / 100f).fillMaxHeight().clip(RoundedCornerShape(999.dp)).background(c))
        }
    }
}
