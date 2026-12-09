package me.icall.klonidesk.ui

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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import me.icall.klonidesk.Item

/** Un sous-agent (outil Agent / Task) de la conversation */
private fun isAgent(t: Item.Tool) = t.name == "Agent" || t.name == "Task"

/**
 * Vue AGENTS de l'appli (22/11, l’utilisateur : « une vue agents quand des agents travaillent ») — comme les pastilles de la page :
 * au-dessus de la saisie, une pastille par sous-agent du tour en cours (ou encore au travail) : roue = travaille, ✓ fini, ✕ erreur,
 * nombre d'actions. Un toucher ouvre son panneau EN DIRECT : la consigne, ce qu'il fait (ses outils et ses textes), son resultat.
 */
@Composable
fun AgentsBar(items: List<Item>) {
    val lastUser = items.indexOfLast { it is Item.User }
    val agents = items.withIndex().filter { (i, it) -> it is Item.Tool && isAgent(it) && (i > lastUser || !it.done) }.map { it.value as Item.Tool }
    if (agents.isEmpty()) return
    var openId by remember { mutableStateOf<String?>(null) }
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 10.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        val running = agents.count { !it.done }
        Text(if (running > 0) "Agents ($running au travail)" else "Agents", fontSize = 10.5.sp, color = BgBlue, fontWeight = FontWeight.Bold)
        for (a in agents) {
            Row(Modifier.clip(RoundedCornerShape(999.dp)).background(BgBlue.copy(alpha = if (a.done) 0.06f else 0.12f)).border(1.dp, BgBlue.copy(alpha = 0.35f), RoundedCornerShape(999.dp))
                .clickable { openId = a.id }.padding(horizontal = 10.dp, vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                if (!a.done) BgRing(11) else Text(if (a.err) "✕" else "✓", fontSize = 11.sp, color = if (a.err) Kc.err else Kc.ok, fontWeight = FontWeight.Bold)
                Spacer(Modifier.width(5.dp))
                Text(a.sum.ifBlank { "Agent" }, fontSize = 12.sp, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 180.dp))
                if (a.subs.isNotEmpty()) Text(" · " + a.subs.size, fontSize = 11.sp, color = Kc.mute)
            }
        }
    }
    // relu a chaque recomposition : le panneau suit l'agent en direct
    val cur = openId?.let { id -> items.lastOrNull { it is Item.Tool && it.id == id } as? Item.Tool }
    if (cur != null) AgentDialog(cur) { openId = null }
}

@Composable
private fun AgentDialog(a: Item.Tool, close: () -> Unit) {
    AlertDialog(onDismissRequest = close, containerColor = Kc.card,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (!a.done) BgRing(14) else Box(Modifier.size(10.dp).background(if (a.err) Kc.err else Kc.ok, CircleShape))
                Spacer(Modifier.width(8.dp))
                Text(a.sum.ifBlank { "Agent" }, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        },
        text = {
            Column(Modifier.heightIn(max = 520.dp).verticalScroll(rememberScrollState())) {
                Text(if (!a.done) "Travaille…" else if (a.err) "Terminé en erreur" else "Terminé", fontSize = 11.5.sp, color = if (a.err) Kc.err else Kc.mute)
                if (a.subs.isNotEmpty()) {
                    Text("CE QU'IL FAIT", fontSize = 10.sp, letterSpacing = 0.8.sp, color = Kc.mute, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 10.dp, bottom = 4.dp))
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Kc.code).padding(8.dp)) {
                        for (s in a.subs.takeLast(30)) Text("↳ $s", fontSize = 11.sp, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                }
                if (a.out.isNotBlank()) {
                    Text("RÉSULTAT", fontSize = 10.sp, letterSpacing = 0.8.sp, color = Kc.mute, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 10.dp, bottom = 4.dp))
                    SelectionContainer { Text(a.out.take(20000), fontSize = 12.sp, color = Kc.ink, fontFamily = if (a.out.trimStart().startsWith("{")) FontFamily.Monospace else FontFamily.Default) }
                } else if (a.done) Text("(pas de résultat)", fontSize = 12.sp, color = Kc.mute, modifier = Modifier.padding(top = 10.dp))
            }
        },
        confirmButton = { TextButton(onClick = close) { Text("Fermer", color = Kc.clay) } })
}
