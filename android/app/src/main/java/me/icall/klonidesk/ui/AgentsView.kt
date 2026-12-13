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
import kotlinx.coroutines.delay
import me.icall.klonidesk.AgentInfo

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
    val shown = busy + if (showAll) done else done.take(3)

    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 8.dp, vertical = 3.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        for (a in shown) {
            val col = agColor(a.status)
            val meta = agMeta(a, nowMs)
            Row(
                Modifier.height(30.dp).clip(RoundedCornerShape(999.dp))
                    .background(if (a.busy) col.copy(alpha = 0.12f) else Kc.card)
                    .border(1.dp, if (a.busy) col.copy(alpha = 0.5f) else Kc.line.copy(alpha = 0.85f), RoundedCornerShape(999.dp))
                    .clickable { onOpen(a) }
                    .padding(horizontal = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                when {
                    a.busy -> Spinner(11, col)
                    a.status == "ok" -> Icon(Icons.Default.Check, null, tint = Kc.ok, modifier = Modifier.size(12.dp))
                    a.status == "unk" -> Text("↗", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
                    else -> Icon(Icons.Default.Close, null, tint = Kc.err, modifier = Modifier.size(12.dp))
                }
                Text(
                    a.desc.ifBlank { "Sous-agent" },
                    fontSize = 11.5.sp,
                    fontWeight = if (a.busy) FontWeight.Bold else FontWeight.Medium,
                    color = Kc.ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (a.type.isNotBlank()) {
                    Text(
                        a.type,
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = col,
                        maxLines = 1,
                        modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(col.copy(alpha = 0.12f)).padding(horizontal = 5.dp, vertical = 1.dp),
                    )
                }
                if (meta.isNotBlank()) {
                    Text(meta, fontSize = 10.sp, color = Kc.mute, style = AgTnum, maxLines = 1)
                }
            }
        }
        if (done.size > 3) {
            Text(
                if (showAll) "Moins" else "+${done.size - 3} terminé${if (done.size - 3 > 1) "s" else ""}",
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                color = Kc.clay,
                modifier = Modifier.height(28.dp).clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).clickable { showAll = !showAll }.padding(horizontal = 10.dp, vertical = 5.dp),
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

/** Vue detaillee d'un sous-agent en direct (comme #agentview sur le site : statut, consigne, outils, reflexions, resultat). */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
fun AgentViewSheet(agent: AgentInfo, onDismiss: () -> Unit) {
    val sheetState = androidx.compose.material3.rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(agent.busy) {
        if (!agent.busy) return@LaunchedEffect
        while (true) { delay(1000); nowMs = System.currentTimeMillis() }
    }
    var promptOpen by remember(agent.id) { mutableStateOf(false) }
    val col = agColor(agent.status)
    val meta = agMeta(agent, nowMs)
    val scroll = rememberScrollState()
    LaunchedEffect(agent.steps.size) {
        if (agent.busy && scroll.maxValue > 0) scroll.animateScrollTo(scroll.maxValue)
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
