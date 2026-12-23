package me.icall.klonidesk.ui

import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import android.widget.Toast
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.icall.klonidesk.AgentInfo
import me.icall.klonidesk.Net
import org.json.JSONObject
import java.net.URLEncoder

private val AgBlue = Color(0xFF3C6DB0)
private val AgTnum = TextStyle(fontFeatureSettings = "tnum")

private fun agLabel(status: String) = when (status) {
    "run" -> "travaille"
    "bg" -> "en arrière-plan"
    "ok" -> "fini"
    "err" -> "échec"
    "stop" -> "arrêté"
    "unk" -> "lancé en fond"
    else -> status
}

private fun agColor(status: String): Color = when (status) {
    "bg" -> AgBlue
    "run" -> Kc.clay
    "ok" -> Kc.ok
    "err" -> Kc.err
    else -> Kc.mute
}

private fun agMeta(a: AgentInfo, nowMs: Long): String {
    val n = a.toolCount
    val d = a.durationLabel(nowMs)
    return listOf(if (n > 0) "$n ${if (n > 1) "outils" else "outil"}" else "", d).filter { it.isNotBlank() }.joinToString(" · ")
}

/** 2 mots (18 car. max), comme agentShort sur le site (17/12). */
private fun agShort(a: AgentInfo): String {
    val w = a.desc.ifBlank { a.type.ifBlank { "Agent" } }.trim().split(Regex("\\s+")).take(2).joinToString(" ")
    return if (w.length > 18) w.take(17) + "…" else w
}

/** Barre horizontale des sous-agents au-dessus des boutons rapides dans le chat (comme #agentbar sur le site, 13/12). */
@Composable
fun AgentBar(agents: List<AgentInfo>, onOpen: (AgentInfo) -> Unit) {
    if (agents.isEmpty()) return
    var showAll by remember { mutableStateOf(false) }
    val hasBusy = agents.any { it.busy }
    var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(hasBusy) {
        if (!hasBusy) return@LaunchedEffect
        while (true) { delay(1000); nowMs = System.currentTimeMillis() }
    }
    val busy = agents.filter { it.busy }
    val done = agents.filter { !it.busy }.reversed()
    val shown = busy + if (showAll) done else emptyList()

    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 8.dp, vertical = 3.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        for (a in shown) {
            val col = agColor(a.status)
            val meta = a.durationLabel(nowMs)
            Row(
                Modifier.height(26.dp).clip(RoundedCornerShape(999.dp))
                    .background(if (a.busy) col.copy(alpha = 0.12f) else Kc.card)
                    .border(1.dp, if (a.busy) col.copy(alpha = 0.5f) else Kc.line.copy(alpha = 0.85f), RoundedCornerShape(999.dp))
                    .clickable { onOpen(a) }
                    .padding(horizontal = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                when {
                    a.busy -> Spinner(11, col)
                    a.status == "ok" -> Icon(Icons.Default.Check, null, tint = Kc.ok, modifier = Modifier.size(12.dp))
                    a.status == "unk" -> Text("↗", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
                    else -> Icon(Icons.Default.Close, null, tint = Kc.err, modifier = Modifier.size(12.dp))
                }
                Text(
                    agShort(a),
                    fontSize = 11.sp,
                    fontWeight = if (a.busy) FontWeight.Bold else FontWeight.Medium,
                    color = Kc.ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (meta.isNotBlank()) {
                    Text(meta, fontSize = 10.sp, color = Kc.mute, style = AgTnum, maxLines = 1)
                }
            }
        }
        if (done.isNotEmpty()) {
            Text(
                "✓ ${done.size} terminé${if (done.size > 1) "s" else ""} ${if (showAll) "▴" else "▾"}",
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                color = Kc.mute,
                modifier = Modifier.height(26.dp).clip(RoundedCornerShape(999.dp)).border(1.dp, Kc.line, RoundedCornerShape(999.dp)).clickable { showAll = !showAll }.padding(horizontal = 9.dp, vertical = 4.dp),
            )
        }
    }
}

/** Carte concise des agents pour le panneau Infos (clic = ouvre AgentViewSheet). */
@Composable
fun InfoAgentsList(agents: List<AgentInfo>, onOpen: (AgentInfo) -> Unit) {
    val hasBusy = agents.any { it.busy }
    var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(hasBusy) {
        if (!hasBusy) return@LaunchedEffect
        while (true) { delay(1000); nowMs = System.currentTimeMillis() }
    }
    val ordered = agents.filter { it.busy } + agents.filter { !it.busy }.reversed()
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.55f), RoundedCornerShape(12.dp))) {
        ordered.take(8).forEachIndexed { idx, a ->
            if (idx > 0) HorizontalDivider(color = Kc.line.copy(alpha = 0.45f), modifier = Modifier.padding(start = 42.dp))
            val col = agColor(a.status)
            val meta = agMeta(a, nowMs)
            Row(
                Modifier.fillMaxWidth().clickable { onOpen(a) }.padding(horizontal = 10.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(26.dp).clip(CircleShape).background(col.copy(alpha = 0.13f)), contentAlignment = Alignment.Center) {
                    when {
                        a.busy -> Spinner(12, col)
                        a.status == "ok" -> Icon(Icons.Default.Check, null, tint = Kc.ok, modifier = Modifier.size(13.dp))
                        a.status == "unk" -> Text("↗", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
                        else -> Icon(Icons.Default.Close, null, tint = Kc.err, modifier = Modifier.size(13.dp))
                    }
                }
                Spacer(Modifier.width(9.dp))
                Column(Modifier.weight(1f)) {
                    Text(a.desc.ifBlank { "Sous-agent" }, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    val sub = listOf(agLabel(a.status), a.type, meta).filter { it.isNotBlank() }.joinToString(" · ")
                    Text(sub, fontSize = 10.sp, color = if (a.busy) col else Kc.mute, style = AgTnum, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = Kc.mute.copy(alpha = 0.7f), modifier = Modifier.size(16.dp))
            }
        }
    }
}

private fun agAgo(sec: Int): String = when {
    sec < 90 -> "$sec s"
    sec < 5400 -> "${(sec + 30) / 60} min"
    else -> String.format(java.util.Locale.US, "%.1f h", sec / 3600.0)
}

private data class AgLiveRow(val k: String, val name: String, val text: String)
private data class AgLiveDetail(
    val id: String,
    val finished: Boolean,
    val stopped: Boolean,
    val failed: Boolean,
    val done: Boolean,
    val silent: Boolean,
    val ageS: Int,
    val tools: Int,
    val cut: Boolean,
    val written: List<String>,
    val rows: List<AgLiveRow>,
)

/** Vue detaillee d'un sous-agent en direct (comme #agentview sur le site : journal reel /api/agents, alerte silence, consigne et arret via le principal). */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
fun AgentViewSheet(agent: AgentInfo, sessionId: String = "", onDismiss: () -> Unit) {
    val sheetState = androidx.compose.material3.rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var live by remember(agent.id) { mutableStateOf<AgLiveDetail?>(null) }
    var nudgeText by remember(agent.id) { mutableStateOf("") }
    var stopArmed by remember(agent.id) { mutableStateOf(false) }
    var sending by remember(agent.id) { mutableStateOf(false) }

    LaunchedEffect(agent.busy) {
        if (!agent.busy) return@LaunchedEffect
        while (true) { delay(1000); nowMs = System.currentTimeMillis() }
    }
    LaunchedEffect(sessionId, agent.id, agent.status) {
        if (sessionId.isBlank()) return@LaunchedEffect
        val qId = URLEncoder.encode(sessionId, "UTF-8")
        val qAg = URLEncoder.encode(agent.id, "UTF-8")
        while (true) {
            try {
                val r = Net.getJson("/api/agents?id=$qId&agent=$qAg")
                val d = r.optJSONObject("detail")
                if (d != null) {
                    val ag = d.optJSONObject("agent") ?: JSONObject()
                    val wArr = d.optJSONArray("written")
                    val written = if (wArr == null) emptyList() else List(wArr.length()) { wArr.optString(it) }.filter { it.isNotBlank() }
                    val rArr = d.optJSONArray("rows")
                    val rows = if (rArr == null) emptyList() else List(rArr.length()) {
                        val x = rArr.optJSONObject(it) ?: JSONObject()
                        AgLiveRow(x.optString("k"), x.optString("name"), x.optString("text"))
                    }
                    val fin = ag.optBoolean("finished")
                    val stp = ag.optBoolean("stopped")
                    val fld = ag.optBoolean("failed")
                    val dn = ag.optBoolean("done", fin || stp || fld)
                    live = AgLiveDetail(
                        id = ag.optString("id"), finished = fin, stopped = stp, failed = fld, done = dn,
                        silent = d.optBoolean("silent") && !dn, ageS = ag.optInt("ageS"),
                        tools = d.optInt("tools"), cut = d.optBoolean("cut"),
                        written = written, rows = rows,
                    )
                    if (dn || !agent.busy) break
                } else if (!agent.busy) break
            } catch (_: Exception) {
                if (!agent.busy) break
            }
            delay(5000); me.icall.klonidesk.Sessions.awaitFg()
        }
    }
    LaunchedEffect(stopArmed) {
        if (stopArmed) { delay(4000); stopArmed = false }
    }

    var promptOpen by remember(agent.id) { mutableStateOf(false) }
    val col = agColor(agent.status)
    val meta = agMeta(agent, nowMs)
    val scroll = rememberScrollState()
    LaunchedEffect(agent.steps.size) {
        if (agent.busy && scroll.maxValue > 0) scroll.animateScrollTo(scroll.maxValue)
    }

    val isStopped = (live?.stopped == true) || agent.status == "stop"
    val isFailed = !isStopped && ((live?.failed == true) || agent.status == "err")
    val isFinished = !isStopped && !isFailed && ((live?.finished == true) || agent.status == "ok")
    val isDone = isStopped || isFailed || isFinished || (live?.done == true)
    val isSilent = !isDone && (live?.silent == true)

    fun relayMain(kind: String, msg: String = "") {
        if (sessionId.isBlank() || sending) return
        val realId = live?.id?.ifBlank { agent.id } ?: agent.id
        val who = agent.desc.ifBlank { agent.type.ifBlank { "agent" } } + if (realId.isNotBlank()) " (id $realId)" else ""
        val body = if (kind == "stop") {
            "Arrête le sous-agent « $who » maintenant avec TaskStop (id de la tâche = $realId), puis dis-moi ce qu’il avait fait."
        } else {
            "Consigne pour le sous-agent « $who » : $msg\nTransmets-la lui tout de suite avec SendMessage {to: \"$realId\"} (sans attendre la fin de ton tour), puis confirme-moi."
        }
        sending = true
        scope.launch {
            try {
                Net.post("/api/send", JSONObject().put("id", sessionId).put("text", body))
                if (kind == "nudge") {
                    nudgeText = ""
                    Toast.makeText(ctx, "Consigne transmise au principal", Toast.LENGTH_SHORT).show()
                } else {
                    Toast.makeText(ctx, "Arrêt demandé au principal", Toast.LENGTH_SHORT).show()
                }
            } catch (e: Exception) {
                me.icall.klonidesk.toastErr(ctx, e, "Envoi impossible : ")
            } finally {
                sending = false
            }
        }
    }

    androidx.compose.material3.ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, containerColor = Kc.card) {
        Column(Modifier.fillMaxWidth().verticalScroll(scroll).padding(horizontal = 16.dp).padding(bottom = 28.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            // En-tete : statut vivant, titre, type, compteur d'outils et duree
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(34.dp).clip(CircleShape).background(col.copy(alpha = 0.14f)), contentAlignment = Alignment.Center) {
                    when {
                        agent.busy -> Spinner(16, col)
                        agent.status == "ok" -> Icon(Icons.Default.Check, null, tint = Kc.ok, modifier = Modifier.size(18.dp))
                        agent.status == "unk" -> Text("↗", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
                        else -> Icon(Icons.Default.Close, null, tint = Kc.err, modifier = Modifier.size(18.dp))
                    }
                }
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(agent.desc.ifBlank { "Sous-agent" }, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Row(Modifier.padding(top = 3.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(agLabel(agent.status).replaceFirstChar { it.uppercase() }, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = col,
                            modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(col.copy(alpha = 0.13f)).padding(horizontal = 8.dp, vertical = 2.dp))
                        if (agent.type.isNotBlank()) Text(agent.type, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = Kc.mute,
                            modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(999.dp)).padding(horizontal = 7.dp, vertical = 2.dp))
                        if (meta.isNotBlank()) Text(meta, fontSize = 11.sp, color = Kc.mute, style = AgTnum)
                    }
                }
            }
            // Journal reel serveur (/api/agents) + alerte silence + derniers evenements
            live?.let { d ->
                val liveLbl = when {
                    isStopped -> "Journal : arrêté"
                    isFailed -> "Journal : échec"
                    isFinished -> "Journal : fini"
                    isSilent -> "⚠ Aucune activité depuis ${agAgo(d.ageS)} (bloqué ?)"
                    else -> "Journal : écriture il y a ${agAgo(d.ageS)}"
                } + " · ${if (d.cut) "≥ " else ""}${d.tools} ${if (d.tools > 1) "outils" else "outil"}"
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                        .background(if (isSilent) Kc.warn.copy(alpha = 0.10f) else Kc.bg)
                        .border(1.dp, if (isSilent) Kc.warn.copy(alpha = 0.55f) else Kc.line.copy(alpha = 0.65f), RoundedCornerShape(12.dp))
                        .padding(horizontal = 11.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(liveLbl, fontSize = 11.5.sp, fontWeight = if (isSilent) FontWeight.Bold else FontWeight.SemiBold, color = if (isSilent) Kc.warn else Kc.mute, style = AgTnum)
                    if (d.written.isNotEmpty()) {
                        Text(d.written.joinToString(", ") { it.substringAfterLast('/') }, fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = Kc.mute, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    for (r in d.rows.takeLast(6)) {
                        Text(
                            if (r.k == "tool") "${r.name}  ${r.text}" else "dit : ${r.text}",
                            fontSize = 11.5.sp, lineHeight = 16.sp, fontFamily = FontFamily.Monospace, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
            // Consigne & arret via le principal (uniquement tant que l'agent travaille)
            if (agent.busy && !isDone && sessionId.isNotBlank()) {
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.65f), RoundedCornerShape(12.dp)).padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OutlinedTextField(
                        value = nudgeText,
                        onValueChange = { nudgeText = it },
                        placeholder = { Text("Consigne pour cet agent (relayée par le principal)…", fontSize = 12.sp) },
                        modifier = Modifier.fillMaxWidth(),
                        maxLines = 3,
                        textStyle = TextStyle(fontSize = 13.sp, color = Kc.ink),
                    )
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = { val t = nudgeText.trim(); if (t.isNotEmpty()) relayMain("nudge", t) },
                            enabled = nudgeText.isNotBlank() && !sending,
                            modifier = Modifier.weight(1f),
                            colors = ButtonDefaults.buttonColors(containerColor = Kc.clay),
                        ) { Text("Envoyer", fontSize = 12.sp) }
                        OutlinedButton(
                            onClick = {
                                if (!stopArmed) stopArmed = true
                                else { stopArmed = false; relayMain("stop") }
                            },
                            enabled = !sending,
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = Kc.err),
                        ) { Text(if (stopArmed) "Confirmer l’arrêt" else "Arrêter", fontSize = 12.sp) }
                    }
                }
            }
            if (agent.busy && agent.lastTool.isNotBlank()) {
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(col.copy(alpha = 0.08f)).border(1.dp, col.copy(alpha = 0.28f), RoundedCornerShape(10.dp)).padding(horizontal = 10.dp, vertical = 7.dp), verticalAlignment = Alignment.CenterVertically) {
                    Spinner(11, col); Spacer(Modifier.width(8.dp))
                    Text("Dernier outil : ${agent.lastTool}", fontSize = 12.sp, fontWeight = FontWeight.Medium, color = Kc.ink)
                }
            }
            // Consigne recue (repliable)
            if (agent.prompt.isNotBlank()) {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.65f), RoundedCornerShape(12.dp)).animateContentSize(tween(180))) {
                    Row(Modifier.fillMaxWidth().clickable { promptOpen = !promptOpen }.padding(horizontal = 12.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("Consigne reçue", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.weight(1f))
                        Icon(if (promptOpen) Icons.Default.KeyboardArrowDown else Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = Kc.mute, modifier = Modifier.size(18.dp))
                    }
                    if (promptOpen) {
                        HorizontalDivider(color = Kc.line.copy(alpha = 0.5f))
                        Text(agent.prompt.take(4000), fontSize = 12.sp, lineHeight = 18.sp, color = Kc.ink, modifier = Modifier.padding(12.dp))
                    }
                }
            }
            // Fil des actions en direct
            if (agent.steps.isEmpty() && agent.summary.isBlank()) {
                Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.bg).padding(vertical = 18.dp, horizontal = 12.dp), contentAlignment = Alignment.Center) {
                    Text(if (agent.busy) "L'agent travaille… ses outils s'afficheront ici en direct." else "Aucun détail enregistré pour cet agent.", fontSize = 12.5.sp, color = Kc.mute)
                }
            }
            for (step in agent.steps) {
                when (step.kind) {
                    "tool" -> Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.55f), RoundedCornerShape(10.dp)).padding(horizontal = 10.dp, vertical = 7.dp), verticalAlignment = Alignment.Top) {
                        Box(Modifier.padding(top = 5.dp).size(6.dp).background(Kc.clay, CircleShape))
                        Spacer(Modifier.width(8.dp))
                        Text(step.text, fontSize = 12.sp, lineHeight = 17.sp, fontFamily = FontFamily.Monospace, color = Kc.ink, modifier = Modifier.weight(1f))
                    }
                    "text" -> Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.bg).padding(horizontal = 11.dp, vertical = 8.dp)) {
                        Markdown(step.text, 13)
                    }
                    "res" -> Text(
                        step.text.take(1200),
                        fontSize = 11.sp,
                        lineHeight = 15.sp,
                        fontFamily = FontFamily.Monospace,
                        color = if (step.err) Kc.err else Kc.mute,
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(9.dp)).background(Kc.code).padding(horizontal = 10.dp, vertical = 7.dp),
                    )
                    "launch", "final" -> Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(if (step.err) Kc.errBg else Kc.ok.copy(alpha = 0.08f)).border(1.dp, if (step.err) Kc.err.copy(alpha = 0.35f) else Kc.ok.copy(alpha = 0.35f), RoundedCornerShape(12.dp)).padding(11.dp)) {
                        Text(if (step.kind == "launch") "Lancement" else if (step.err) "Échec" else "Résultat", fontSize = 10.5.sp, letterSpacing = 0.8.sp, fontWeight = FontWeight.Bold, color = if (step.err) Kc.err else Kc.ok)
                        Spacer(Modifier.height(4.dp))
                        Markdown(step.text.take(3000), 13)
                    }
                }
            }
            if (agent.summary.isNotBlank() && !agent.busy) {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.bg).border(1.dp, col.copy(alpha = 0.4f), RoundedCornerShape(12.dp)).padding(11.dp)) {
                    Text("RÉSUMÉ FINAL", fontSize = 10.sp, letterSpacing = 0.9.sp, fontWeight = FontWeight.Bold, color = col)
                    Spacer(Modifier.height(4.dp))
                    Text(agent.summary, fontSize = 12.5.sp, lineHeight = 18.sp, color = Kc.ink)
                }
            }
        }
    }
}
