package me.icall.klonidesk.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import me.icall.klonidesk.Net
import org.json.JSONObject

/** Choisir le dossier de depart des nouvelles sessions (12/12) : /api/dirs?p= (dossiers seulement, depots git marques) */
@Composable
fun DirPicker(current: String, onPick: (String) -> Unit, onDismiss: () -> Unit) {
    var p by remember { mutableStateOf(current) }
    var view by remember { mutableStateOf<JSONObject?>(null) }
    var err by remember { mutableStateOf("") }
    LaunchedEffect(p) { try { view = Net.getJson("/api/dirs" + if (p.isNotBlank()) "?p=" + java.net.URLEncoder.encode(p, "UTF-8") else ""); err = "" } catch (e: Exception) { err = e.message ?: "erreur" } }
    val v = view
    val here = v?.optString("dir").orEmpty()
    AlertDialog(onDismissRequest = onDismiss,
        title = { Column { Text("Dossier des nouvelles sessions", fontWeight = FontWeight.Bold, fontSize = 17.sp); Text(here.ifBlank { "…" }, fontSize = 11.5.sp, color = Kc.mute, maxLines = 2, overflow = TextOverflow.Ellipsis) } },
        text = {
            Column(Modifier.heightIn(max = 420.dp)) {
                if (err.isNotEmpty()) Text("⚠ $err", color = Kc.err, fontSize = 12.5.sp)
                val parent = v?.optString("parent").orEmpty()
                LazyColumn {
                    if (parent.isNotBlank()) item { Line("↑", "Dossier parent", false) { p = parent } }
                    val a = v?.optJSONArray("dirs")
                    val ds = if (a == null) emptyList() else List(a.length()) { a.getJSONObject(it) }
                    items(ds) { d -> Line(if (d.optBoolean("git")) "◆" else "📁", d.optString("name"), d.optBoolean("git")) { p = d.optString("path") } }
                }
            }
        },
        confirmButton = { TextButton(enabled = here.isNotBlank(), onClick = { onPick(here) }) { Text("Choisir ce dossier") } },
        dismissButton = { Row { TextButton(onClick = { onPick("") }) { Text("Par défaut") }; TextButton(onClick = onDismiss) { Text("Annuler") } } })
}

@Composable
private fun Line(icon: String, name: String, strong: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable(onClick = onClick).padding(vertical = 9.dp, horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(icon, fontSize = 14.sp, color = if (strong) Kc.clay else Kc.mute, modifier = Modifier.width(26.dp))
        Text(name, fontSize = 14.5.sp, fontWeight = if (strong) FontWeight.SemiBold else FontWeight.Normal, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

private fun size(b: Long): String = when { b >= 1 shl 30 -> String.format(java.util.Locale.FRENCH, "%.1f Go", b / 1073741824.0); b >= 1 shl 20 -> String.format(java.util.Locale.FRENCH, "%.1f Mo", b / 1048576.0); b >= 1024 -> (b / 1024).toString() + " Ko"; else -> "$b o" }

/** Explorateur des fichiers du serveur (12/12, comme le panneau de droite de la page) : /api/dir?p=, un fichier s'ouvre dans le lecteur de l'appli */
@Composable
fun FilesBrowser(start: String = "", onClose: () -> Unit) {
    var p by remember { mutableStateOf(start) }
    var view by remember { mutableStateOf<JSONObject?>(null) }
    var err by remember { mutableStateOf("") }
    var openFile by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(p) {
        view = null
        try {
            if (p.isBlank()) p = Net.getJson("/api/dirs").optString("root").ifBlank { "/" }
            else { view = Net.getJson("/api/dir?p=" + java.net.URLEncoder.encode(p, "UTF-8")); err = "" }
        } catch (e: Exception) { err = e.message ?: "erreur" }
    }
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(Modifier.fillMaxSize().background(Kc.bg).statusBarsPadding()) {
            Row(Modifier.fillMaxWidth().background(Kc.card).padding(horizontal = 6.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("✕", fontSize = 18.sp, color = Kc.ink, modifier = Modifier.clip(CircleShape).clickable(onClick = onClose).padding(10.dp))
                Column(Modifier.weight(1f)) {
                    Text("Fichiers", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
                    Text(p, fontSize = 11.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                val up = view?.optString("up").orEmpty()
                if (up.isNotBlank()) Text("↑ Parent", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Kc.clay, modifier = Modifier.clip(RoundedCornerShape(999.dp)).clickable { p = up }.padding(horizontal = 12.dp, vertical = 8.dp))
            }
            HorizontalDivider(color = Kc.line)
            if (err.isNotEmpty()) Text("⚠ $err", color = Kc.err, fontSize = 13.sp, modifier = Modifier.padding(16.dp))
            val a = view?.optJSONArray("list")
            val items = if (a == null) emptyList() else List(a.length()) { a.getJSONObject(it) }.sortedWith(compareBy({ !it.optBoolean("d") }, { it.optString("n").lowercase() }))
            if (view == null && err.isEmpty()) Row(Modifier.padding(18.dp), verticalAlignment = Alignment.CenterVertically) { Spinner(14, Kc.clay); Spacer(Modifier.width(8.dp)); Text("Chargement…", color = Kc.mute, fontSize = 13.sp) }
            LazyColumn(Modifier.fillMaxSize()) {
                items(items, key = { it.optString("n") }) { f ->
                    val dir = f.optBoolean("d"); val full = p.trimEnd('/') + "/" + f.optString("n")
                    Row(Modifier.fillMaxWidth().clickable { if (dir) p = full else openFile = full }.padding(horizontal = 16.dp, vertical = 11.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(32.dp).clip(RoundedCornerShape(8.dp)).background(if (dir) Kc.claySoft else Kc.code), contentAlignment = Alignment.Center) { Text(if (dir) "📁" else "📄", fontSize = 14.sp) }
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(f.optString("n"), fontSize = 14.5.sp, color = Kc.ink, fontWeight = if (dir) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            val m = f.optLong("m")
                            Text((if (dir) "" else size(f.optLong("s")) + " · ") + (if (m > 0) java.text.SimpleDateFormat("d MMM HH:mm", java.util.Locale.FRENCH).format(java.util.Date(m)) else ""), fontSize = 11.sp, color = Kc.mute)
                        }
                    }
                    HorizontalDivider(color = Kc.line.copy(alpha = 0.5f), modifier = Modifier.padding(start = 60.dp))
                }
            }
        }
    }
    openFile?.let { f -> FileViewer(f) { openFile = null } }
}
