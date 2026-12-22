package me.icall.klonidesk.ui

import android.widget.Toast
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.icall.klonidesk.Net
import me.icall.klonidesk.ReloginException
import me.icall.klonidesk.Sessions
import org.json.JSONArray
import org.json.JSONObject

/**
 * Ecran Serveurs (tout a droite), refait le 22/12/2026 (1.57) : TOUTES les machines, clients compris et jamais repliees ; une ligne par
 * machine, trois anneaux alignes en colonnes (processeur, memoire, disque) pour comparer d'un coup d'oeil ; en haut, le verdict et la
 * raison de chaque alerte en mots simples (`why` du serveur). ⛔ Aucun sigle : « DD », « RAM » et « CPU » n'etaient pas compris.
 * Les seuils des anneaux sont ceux de fleetLevel (src/58) : la couleur d'un anneau ne contredit jamais l'etat de la machine.
 */
private data class FleetSrv(
    val id: String,
    val name: String,
    val role: String,
    val group: String,
    val ok: Boolean,
    val level: String,
    val why: String,
    val cpuPct: Int?,
    val cores: Int,
    val ramPct: Int?,
    val ramTxt: String,
    val diskPct: Int?,
    val diskTxt: String,
    val tempC: Int?,
    val calls: Int,
    val callsIn: Int,
    val callsOut: Int,
    val uptime: String,
    val containers: Int,
    val note: String,
    val local: Boolean,
) {
    val standby get() = level == "off"
    val down get() = !standby && !ok
    val alert get() = !standby && (!ok || level == "err" || level == "warn")
    val gauges get() = cpuPct != null || ramPct != null || diskPct != null
    /** L'alerte en clair ; « A surveiller » seulement si le serveur n'a rien dit (ancienne version). */
    val reason get() = if (down) note.ifBlank { "Ne répond pas" } else why.ifBlank { note.ifBlank { "À surveiller" } }
}

private class FleetSnapshot(val at: Long, val more: Boolean, val servers: List<FleetSrv>) {
    val seen = servers.filter { !it.standby }
    val up = seen.count { it.ok }
    val alerts = seen.filter { it.alert }.sortedBy { if (it.down) 0 else if (it.level == "err") 1 else 2 }
    val calls = servers.sumOf { it.calls }
}

private object FleetMem { var last: FleetSnapshot? = null }

private fun JSONObject.intOrNull(k: String): Int? = if (isNull(k)) null else optInt(k)

private fun parseFleet(j: JSONObject): FleetSnapshot {
    val arr = j.optJSONArray("servers") ?: JSONArray()
    return FleetSnapshot(j.optLong("at", System.currentTimeMillis()), j.optBoolean("refreshing"), List(arr.length()) { i ->
        val o = arr.getJSONObject(i)
        FleetSrv(
            id = o.optString("id").ifBlank { "s$i" },
            name = o.optString("name").ifBlank { o.optString("id") },
            role = o.optString("role"),
            group = o.optString("group", "prod"),
            ok = o.optBoolean("ok"),
            level = o.optString("level", if (o.optBoolean("ok")) "ok" else "err"),
            why = o.optString("why").replace(" %", "\u00a0%"),
            cpuPct = o.intOrNull("cpuPct"),
            cores = o.optInt("cores"),
            ramPct = o.intOrNull("ramPct"),
            ramTxt = o.optString("ramTxt"),
            diskPct = o.intOrNull("diskPct"),
            diskTxt = o.optString("diskTxt"),
            tempC = o.intOrNull("tempC"),
            calls = o.optInt("calls"),
            callsIn = o.optInt("callsIn"),
            callsOut = o.optInt("callsOut"),
            uptime = o.optString("uptime").trim(),
            containers = o.optInt("containers"),
            note = o.optString("note"),
            local = o.optBoolean("local"),
        )
    })
}

private fun sur(t: String) = t.replace(" / ", " sur ")
private fun measuredAgo(at: Long): String {
    val m = maxOf(0L, System.currentTimeMillis() - at) / 60_000L
    return when { m < 1 -> "à l'instant"; m < 60 -> "il y a $m min"; m < 48 * 60 -> "il y a ${m / 60} h"; else -> "il y a ${m / 1440} jours" }
}

/** Les faits d'une machine, libelle puis valeur : carte ouverte et resume copie disent la meme chose. */
private fun facts(s: FleetSrv): List<Pair<String, String>> = buildList {
    s.cpuPct?.let { add("Processeur" to "$it %" + if (s.cores > 0) " de ${s.cores} cœurs" else "") }
    if (s.ramPct != null) add("Mémoire" to if (s.ramTxt.isNotBlank()) sur(s.ramTxt) + " (${s.ramPct} %)" else "${s.ramPct} %")
    if (s.diskPct != null) add("Disque" to if (s.diskTxt.isNotBlank()) sur(s.diskTxt) + " (${s.diskPct} %)" else "${s.diskPct} %")
    s.tempC?.let { add("Température" to "$it °C") }
    if (s.calls > 0) add("Appels en cours" to "${s.calls}" + if (s.callsIn + s.callsOut > 0) " (${s.callsIn} reçus, ${s.callsOut} émis)" else "")
    if (s.containers > 0) add("Programmes" to "${s.containers} en marche")
    if (s.uptime.isNotBlank()) add("Allumé depuis" to s.uptime)
    if (s.note.isNotBlank() && !s.note.contains("conteneur") && s.note != s.reason) add("État" to s.note.replaceFirstChar { it.uppercase() })
}

private val FleetTnum = TextStyle(fontFeatureSettings = "tnum")
private const val F_BODY = 13
private const val F_SMALL = 12

private fun usageColor(p: Int, warnAt: Int, errAt: Int): Color = if (p >= errAt) Kc.err else if (p >= warnAt) Kc.warn else Kc.ok
private fun stateColor(s: FleetSrv): Color = if (s.standby) Kc.mute else if (!s.ok || s.level == "err") Kc.err else if (s.level == "warn") Kc.warn else Kc.ok

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ServersPane(active: Boolean, toSessions: () -> Unit = {}, wide: Boolean = false) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var snap by remember { mutableStateOf(FleetMem.last) }
    var loading by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf("") }
    var openId by remember { mutableStateOf("") }
    var actionBusy by remember { mutableStateOf(false) }
    var reloadArm by remember { mutableStateOf(false) }
    val pull = rememberPullToRefreshState()
    val list = rememberLazyListState()

    LaunchedEffect(reloadArm) { if (reloadArm) { delay(4000); reloadArm = false } }

    suspend fun load(fresh: Boolean) {
        loading = true
        try {
            val parsed = parseFleet(Net.getJson("/api/fleet" + if (fresh) "?fresh=1" else "", 20000))
            FleetMem.last = parsed; snap = parsed; err = ""
        } catch (e: ReloginException) {
            Sessions.relogin.value = true
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            err = e.message ?: "erreur"
        } finally { loading = false }
    }

    LaunchedEffect(active) {
        while (active) {
            load(false)
            // le serveur a rendu sa derniere mesure et en prepare une neuve : on la prend des qu'elle est prete
            if (snap?.more == true && err.isEmpty()) { delay(5000); load(false) }
            delay(60_000)
        }
    }
    if (refreshing) LaunchedEffect(true) { try { load(true) } finally { refreshing = false } }

    fun freeMemory() {
        if (actionBusy) return
        actionBusy = true
        scope.launch {
            val idle = Sessions.list.value.filter { !it.later && it.status != "working" && it.status != "waiting" && (it.engine != "codex" || it.agy || it.opencode) && it.ramMB > 0 }
            if (idle.isEmpty()) Toast.makeText(ctx, "Aucune session inactive à mettre en pause", Toast.LENGTH_SHORT).show()
            else {
                var n = 0; var last: Exception? = null
                for (x in idle) try { Sessions.op("/api/nap", x.id); n++ } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { last = e }
                if (n > 0) Toast.makeText(ctx, if (n > 1) "$n sessions mises en pause" else "1 session mise en pause", Toast.LENGTH_SHORT).show()
                last?.let { me.icall.klonidesk.toastErr(ctx, it, "Pause impossible : ") }
                refreshing = true
            }
            actionBusy = false
        }
    }
    fun reloadServer() {
        if (actionBusy) return
        if (!reloadArm) { reloadArm = true; return }
        reloadArm = false; actionBusy = true
        scope.launch {
            try {
                val b = Net.post("/api/reload-server", JSONObject().put("force", false)).optInt("busy")
                Toast.makeText(ctx, if (b == 0) "Relance en cours…" else "Relance prévue dès que $b session(s) auront fini", Toast.LENGTH_LONG).show()
            } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
            actionBusy = false
        }
    }

    val width = LocalConfiguration.current.screenWidthDp
    val narrow = width < 380
    val data = snap
    val groups = remember(data) {
        listOf("prod" to "Production", "home" to "Maison", "clients" to "Clients").map { (k, t) -> t to data?.servers.orEmpty().filter { it.group == k } }
            .plus("Autres" to data?.servers.orEmpty().filter { it.group !in setOf("prod", "home", "clients") }).filter { it.second.isNotEmpty() }
    }
    // position de chaque machine dans la liste, pour y aller depuis une alerte du haut
    val rowsOf: (List<FleetSrv>) -> List<List<FleetSrv>> = { if (wide) it.chunked(2) else it.map { s -> listOf(s) } }
    fun goTo(id: String) {
        var i = 1
        for ((_, l) in groups) { i++; for (r in rowsOf(l)) { if (r.any { it.id == id }) { openId = id; scope.launch { list.animateScrollToItem(maxOf(0, i - 1)) }; return }; i++ } }
    }

    Column(Modifier.fillMaxSize().background(Kc.bg)) {
        Row(Modifier.fillMaxWidth().padding(start = if (narrow) 12.dp else 16.dp, end = 8.dp, top = 8.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Serveurs", fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink)
                Text(if (data == null) (if (loading) "Mesure en cours…" else "Aucune mesure") else "Mesuré " + measuredAgo(data.at), fontSize = F_SMALL.sp, color = Kc.mute, maxLines = 1)
            }
            Box(Modifier.size(44.dp).clip(CircleShape).clickable(enabled = !refreshing) { refreshing = true }, contentAlignment = Alignment.Center) {
                if (refreshing || (loading && data == null)) Spinner(16, Kc.clay) else Icon(Icons.Default.Refresh, "Mesurer maintenant", tint = Kc.ink, modifier = Modifier.size(22.dp))
            }
            Box(Modifier.size(44.dp).clip(CircleShape).clickable(onClick = toSessions), contentAlignment = Alignment.Center) { Text("☰", fontSize = 17.sp, color = Kc.ink) }
        }
        if (err.isNotEmpty()) Text(err, color = Kc.err, fontSize = F_BODY.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))

        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = { refreshing = true },
            modifier = Modifier.weight(1f).fillMaxWidth(),
            state = pull,
            indicator = { PullToRefreshDefaults.Indicator(state = pull, isRefreshing = refreshing, modifier = Modifier.align(Alignment.TopCenter), containerColor = Kc.card, color = Kc.clay) },
        ) {
            LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = PaddingValues(start = if (narrow) 8.dp else 12.dp, end = if (narrow) 8.dp else 12.dp, top = 4.dp, bottom = 28.dp)) {
                item(key = "verdict") {
                    if (data == null) Text(if (loading) "Je demande des nouvelles à chaque machine…" else "Rien à afficher pour l'instant. Tire vers le bas pour mesurer.", fontSize = F_BODY.sp, color = Kc.mute, modifier = Modifier.padding(16.dp))
                    else if (data.servers.isEmpty()) Text("Aucun serveur n'est enregistré dans les réglages de l'ordinateur.", fontSize = F_BODY.sp, color = Kc.mute, modifier = Modifier.padding(16.dp))
                    else Verdict(data) { goTo(it) }
                }
                for ((title, l) in groups) {
                    item(key = "h_$title") { GroupHead(title, l, width, wide) }
                    val rows = rowsOf(l)
                    for ((i, r) in rows.withIndex()) item(key = r.first().id) {
                        val top = if (i == 0) 16.dp else 0.dp; val bot = if (i == rows.lastIndex) 16.dp else 0.dp
                        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(top, top, bot, bot)).background(Kc.card)) {
                            if (i > 0) HorizontalDivider(color = Kc.line.copy(alpha = 0.7f), modifier = Modifier.padding(horizontal = 12.dp))
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                                for (s in r) Column(Modifier.weight(1f)) {
                                    SrvRow(s, width, wide, openId == s.id) { openId = if (openId == s.id) "" else s.id }
                                    if (openId == s.id) SrvDetails(s, actionBusy, reloadArm, ::freeMemory, ::reloadServer) {
                                        copyText(ctx, s.name + "\n" + (if (s.alert) s.reason + "\n" else "") + facts(s).joinToString("\n") { (k, v) -> "$k : $v" })
                                    }
                                }
                                if (wide && r.size == 1) Spacer(Modifier.weight(1f))
                            }
                        }
                    }
                }
            }
        }
    }
}

/** Le verdict d'abord : combien repondent, puis chaque alerte avec sa raison ; toucher une alerte ouvre la machine plus bas. */
@Composable
private fun Verdict(d: FleetSnapshot, go: (String) -> Unit) {
    val down = d.alerts.count { it.down }
    val c = if (down > 0 || d.alerts.any { it.level == "err" }) Kc.err else if (d.alerts.isNotEmpty()) Kc.warn else Kc.ok
    val total = d.seen.size
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Kc.card).padding(horizontal = 14.dp, vertical = 13.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Ring(if (total > 0) d.up * 100 / total else 0, if (down > 0) Kc.err else Kc.ok, 68.dp, "${d.up}/$total", 16)
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(when {
                    down > 1 -> "$down machines ne répondent pas"
                    down == 1 -> "1 machine ne répond pas"
                    d.alerts.size > 1 -> "${d.alerts.size} machines à surveiller"
                    d.alerts.size == 1 -> "1 machine à surveiller"
                    else -> "Tout va bien"
                }, fontSize = 16.sp, lineHeight = 20.sp, fontWeight = FontWeight.Bold, color = if (d.alerts.isEmpty()) Kc.ink else c)
                Text(if (d.up == total) "Les $total machines répondent" else "${d.up} machines sur $total répondent", fontSize = F_BODY.sp, color = Kc.mute, style = FleetTnum)
                if (d.calls > 0) Text(if (d.calls > 1) "${d.calls} appels en cours" else "1 appel en cours", fontSize = F_BODY.sp, color = Kc.mute, style = FleetTnum)
            }
        }
        if (d.alerts.isNotEmpty()) Spacer(Modifier.height(6.dp))
        for (s in d.alerts) Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable { go(s.id) }.heightIn(min = 44.dp).padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(9.dp).clip(CircleShape).background(stateColor(s)))
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(s.name, fontSize = F_BODY.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(s.reason, fontSize = F_BODY.sp, lineHeight = 16.sp, color = stateColor(s))
            }
            Text("›", fontSize = 18.sp, color = Kc.mute, modifier = Modifier.padding(horizontal = 6.dp))
        }
    }
}

private fun colW(width: Int): Dp = if (width < 380) 52.dp else 62.dp
/** Tres petit ecran : les anneaux passent sous le nom, chacun avec son libelle. */
private fun stacked(width: Int) = width < 340

@Composable
private fun GroupHead(title: String, l: List<FleetSrv>, width: Int, wide: Boolean) {
    val on = l.count { it.ok && !it.standby }; val n = l.count { !it.standby }
    Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 10.dp, top = 18.dp, bottom = 6.dp), verticalAlignment = Alignment.Bottom) {
        Text(title, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 1)
        Text("  $on/$n", fontSize = F_BODY.sp, color = if (on < n) Kc.err else Kc.mute, style = FleetTnum, maxLines = 1, modifier = Modifier.weight(1f))
        if (!stacked(width) && !wide) for (t in listOf(if (width < 380) "Proc." else "Processeur", "Mémoire", "Disque"))
            Text(t, fontSize = if (width < 380) F_SMALL.sp else 11.5.sp, color = Kc.mute, textAlign = TextAlign.Center, maxLines = 1, softWrap = false, modifier = Modifier.width(colW(width)))
    }
}

@Composable
private fun SrvRow(s: FleetSrv, width: Int, wide: Boolean, open: Boolean, onClick: () -> Unit) {
    val under = stacked(width) || wide
    val sub = when {
        s.standby -> "En veille"
        s.alert -> s.reason
        s.calls > 0 -> if (s.calls > 1) "${s.calls} appels en cours" else "1 appel en cours"
        !s.gauges && s.note.isNotBlank() -> s.note
        else -> s.role
    }
    val subColor = when { s.alert -> stateColor(s); s.calls > 0 && !s.standby -> Kc.ok; else -> Kc.mute }
    @Composable fun Rings(labels: Boolean) {
        if (s.gauges) for ((v, t, lim) in listOf(Triple(s.cpuPct, "Processeur", 90 to 101), Triple(s.ramPct, "Mémoire", 80 to 90), Triple(s.diskPct, "Disque", 85 to 92))) {
            Column(Modifier.width(if (labels) 72.dp else colW(width)), horizontalAlignment = Alignment.CenterHorizontally) {
                Ring(v, if (v == null) Kc.mute else usageColor(v, lim.first, lim.second), 44.dp, if (v == null) "·" else "$v%", F_SMALL)
                if (labels) Text(t, fontSize = 11.5.sp, color = Kc.mute, maxLines = 1, softWrap = false)
            }
        }
    }
    Column(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(start = 12.dp, end = 10.dp, top = 9.dp, bottom = 9.dp)) {
        Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(9.dp).clip(CircleShape).background(stateColor(s)))
            Spacer(Modifier.width(9.dp))
            Column(Modifier.weight(1f).padding(end = 4.dp)) {
                Text(s.name, fontSize = 15.sp, lineHeight = 18.sp, fontWeight = FontWeight.Bold, color = if (s.standby) Kc.mute else Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (sub.isNotBlank()) Text(sub, fontSize = F_BODY.sp, lineHeight = 16.sp, color = subColor, maxLines = if (open) 4 else 2, overflow = TextOverflow.Ellipsis, style = FleetTnum)
            }
            if (!under) Rings(false)
        }
        if (under && s.gauges) Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.Start)) { Rings(true) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SrvDetails(s: FleetSrv, busy: Boolean, reloadArm: Boolean, free: () -> Unit, reload: () -> Unit, copy: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(start = 30.dp, end = 12.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        if (s.role.isNotBlank()) Text(s.role, fontSize = F_BODY.sp, color = Kc.mute)
        for ((k, v) in facts(s)) Row(Modifier.fillMaxWidth()) {
            Text(k, fontSize = F_BODY.sp, color = Kc.mute, modifier = Modifier.width(116.dp))
            Text(v, fontSize = F_BODY.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink, style = FleetTnum, modifier = Modifier.weight(1f))
        }
        FlowRow(Modifier.padding(top = 5.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (s.local) {
                SrvBtn("Libérer de la mémoire", Kc.clay, true, !busy, free)
                SrvBtn(if (reloadArm) "Confirmer la relance" else "Relancer KloniDesk", Kc.err, reloadArm, !busy, reload)
            }
            SrvBtn("Copier", Kc.ink, false, true, copy)
        }
    }
}

@Composable
private fun SrvBtn(label: String, c: Color, full: Boolean, enabled: Boolean, onClick: () -> Unit) {
    Text(label, fontSize = F_BODY.sp, fontWeight = FontWeight.SemiBold, color = if (full) Color.White else c, maxLines = 1,
        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (full) c else Color.Transparent).border(1.dp, if (full) c else c.copy(alpha = 0.35f), RoundedCornerShape(999.dp))
            .clickable(enabled = enabled, onClick = onClick).padding(horizontal = 14.dp, vertical = 9.dp))
}

/** Anneau sans animation : une soixantaine a l'ecran, l'appli doit rester fluide sur un petit telephone. */
@Composable
private fun Ring(pct: Int?, color: Color, size: Dp, text: String, font: Int) {
    val track = Kc.line.copy(alpha = 0.75f)
    Box(Modifier.size(size), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(size)) {
            val w = this.size.minDimension * 0.105f
            val r = (this.size.minDimension - w) / 2f
            drawCircle(track, r, style = Stroke(w))
            val p = (pct ?: 0).coerceIn(0, 100)
            if (p > 0) drawArc(color, -90f, 360f * p / 100f, false, Offset(center.x - r, center.y - r), Size(r * 2, r * 2), style = Stroke(w, cap = StrokeCap.Round))
        }
        Text(text, fontSize = font.sp, fontWeight = FontWeight.Bold, color = if (pct == null) Kc.mute else if (color == Kc.ok) Kc.ink else color, style = FleetTnum, maxLines = 1, softWrap = false)
    }
}
