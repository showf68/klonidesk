package me.icall.klonidesk.ui

import android.widget.Toast
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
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
import androidx.compose.material.icons.automirrored.filled.HelpOutline
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Computer
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.FormatSize
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.PowerSettingsNew
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material.icons.filled.StopCircle
import androidx.compose.material.icons.filled.Tag
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.icall.klonidesk.Chats
import me.icall.klonidesk.Net
import me.icall.klonidesk.Sessions
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private val TnumStyle = TextStyle(fontFeatureSettings = "tnum")

/** « dans 2 h 30 » / « dans 3 j · ven. 14:00 » : echeance d'une jauge, comme la page */
fun resetIn(iso: String): String = try {
    val t = Instant.parse(iso); val m = (t.toEpochMilli() - System.currentTimeMillis()) / 60000
    val at = DateTimeFormatter.ofPattern("EEE HH:mm", java.util.Locale.FRENCH).withZone(ZoneId.systemDefault()).format(t)
    when { m <= 0 -> "maintenant"; m < 60 -> "dans $m min"; m < 24 * 60 -> "dans " + (m / 60) + " h " + (m % 60).toString().padStart(2, '0'); else -> "dans " + (m / 1440) + " j · " + at }
} catch (e: Exception) { "" }

@Composable
private fun H5(t: String, right: String = "", accent: Color = Kc.clay) {
    Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.width(3.dp).height(11.dp).clip(RoundedCornerShape(2.dp)).background(accent))
        Spacer(Modifier.width(7.dp))
        Text(t.uppercase(), fontSize = 10.5.sp, letterSpacing = 1.sp, color = Kc.mute, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
        if (right.isNotEmpty()) Text(right, fontSize = 10.5.sp, fontWeight = FontWeight.Medium, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TnumStyle,
            modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.6f), RoundedCornerShape(999.dp)).padding(horizontal = 8.dp, vertical = 2.dp))
    }
}

/** Une section = une carte arrondie soignee avec transition douce sur les accordeons */
@Composable private fun Sec(content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 5.dp).clip(RoundedCornerShape(18.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(18.dp)).animateContentSize(tween(200)).padding(horizontal = 14.dp, vertical = 13.dp)) { content() }
}

/** Barre de quota pleine largeur bord-a-bord : libelle a gauche, % + echeance a droite au-dessus d'une barre propre (13/12) */
@Composable
private fun QuotaBar(label: String, pct: Int, reset: String, color: Color, exactText: String? = null) {
    val p = pct.coerceIn(0, 100)
    val barColor = if (p >= 90) Kc.err else if (p >= 70) Kc.warn else color
    Column(Modifier.fillMaxWidth().padding(top = 7.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(label, fontSize = 10.5.sp, fontWeight = FontWeight.Medium, color = Kc.mute, maxLines = 1)
            Spacer(Modifier.width(6.dp))
            Spacer(Modifier.weight(1f))
            Text(exactText ?: "$p %", fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = if (p >= 90) Kc.err else Kc.ink, style = TnumStyle, maxLines = 1)
            if (reset.isNotBlank()) Text(" · $reset", fontSize = 10.sp, color = Kc.mute, style = TnumStyle, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Spacer(Modifier.height(4.dp))
        Box(Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(999.dp)).background(Kc.line.copy(alpha = 0.75f))) {
            Box(Modifier.fillMaxWidth(p / 100f).fillMaxHeight().clip(RoundedCornerShape(999.dp)).background(barColor))
        }
    }
}

/** Panneau de droite (comme le panneau d'infos de la page) : session, 3 sections de jauges (Serveur RAM/IO · Provider quotas restants · Discussion contexte restant), reglages, etapes, fichiers, comptes. */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun InfoPane(id: String?, active: Boolean = true, onClosed: () -> Unit = {}) {
    var recap by remember { mutableStateOf<JSONObject?>(null) }
    val accShared by Sessions.accounts.collectAsState()
    var accLocal by remember { mutableStateOf<JSONObject?>(null) }
    val acc = accLocal ?: accShared
    var st by remember { mutableStateOf<JSONObject?>(null) }     // /api/status : contexte, 5 h, 7 j, modele, MCP
    val memShared by Sessions.serverMem.collectAsState()
    var memLocal by remember { mutableStateOf<JSONObject?>(null) } // /api/mem : RAM + I/O + load du serveur
    val mem = memLocal ?: memShared
    var chg by remember { mutableStateOf<org.json.JSONArray?>(null) } // /api/changes : fichiers modifies
    var renameDlg by remember { mutableStateOf(false) }
    var openAcc by remember { mutableStateOf<Pair<String, Boolean>?>(null) } // fiche d'un compte : (alias, codex)
    var closeArm by remember { mutableStateOf(false) }
    var viewFile by remember { mutableStateOf<String?>(null) }
    var openAgentId by remember(id) { mutableStateOf<String?>(null) }
    var resSheetTab by remember { mutableStateOf<String?>(null) }
    val chatObj = remember(id) { if (id != null) Chats.get(id) else null }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    val list by Sessions.list.collectAsState()
    val s = list.firstOrNull { it.id == id }
    // Chargement EN PARALLELE (3-5x plus rapide) et uniquement quand le panneau Infos est visible
    suspend fun load(forceAcc: Boolean = false) = coroutineScope {
        if (id != null) launch { try { recap = Net.getJson("/api/recap?id=$id") } catch (e: Exception) { } }
        if (forceAcc || accShared == null) launch { try { val a = Net.getJson("/api/accounts"); accLocal = a; Sessions.accounts.value = a } catch (e: Exception) { } }
        launch { try { st = Net.getJson("/api/status" + if (id != null) "?id=$id" else "") } catch (e: Exception) { } }
        launch { try { val m = Net.getJson("/api/mem"); memLocal = m; Sessions.serverMem.value = m } catch (e: Exception) { } }
        if (id != null) launch { try { chg = Net.getJson("/api/changes?id=$id").optJSONArray("files") } catch (e: Exception) { } }
    }
    LaunchedEffect(id, active) {
        if (!active) return@LaunchedEffect
        recap = null; st = null; chg = null; closeArm = false
        while (true) { load(); delay(25_000); me.icall.klonidesk.Sessions.awaitFg() }
    }
    LaunchedEffect(closeArm) { if (closeArm) { delay(4000); closeArm = false } }

    Column(Modifier.fillMaxSize().background(Kc.bg).verticalScroll(rememberScrollState()).padding(top = 10.dp)) {
        // ---- Carte 1 : identite de la session (degrade discret du modele, statut, actions symetriques) ----
        val mc = if (s != null) modelColor(s.model) else Kc.clay
        Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 5.dp).clip(RoundedCornerShape(18.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(18.dp))) {
            Column(Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(mc.copy(alpha = if (Kc.dark) 0.16f else 0.10f), Color.Transparent))).padding(start = 14.dp, end = 14.dp, top = 13.dp, bottom = 10.dp)) {
                Text(s?.title ?: "Infos", fontSize = 15.5.sp, lineHeight = 20.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (s != null) {
                    Spacer(Modifier.height(7.dp))
                    // compagnie + modele + compte utilise + pastille d'etat + cout + part du quota
                    val acctTop = st?.optString("account").orEmpty().ifBlank { s.account }
                    val provTop = when {
                        s.opencode -> "OpenCode"
                        s.agy -> if (s.model.contains("claude", true)) "Claude · Google" else "Gemini"
                        s.engine == "codex" -> "Codex"
                        else -> "Claude"
                    }
                    val provTopCol = when {
                        s.opencode -> Color(0xFF7C3AED)
                        s.agy && !s.model.contains("claude", true) -> Color(0xFF3B5BDB)
                        s.engine == "codex" && !s.agy -> Kc.codex
                        else -> Color(0xFFC25938)
                    }
                    androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(5.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                        val stc = statusColor(s)
                        Row(Modifier.clip(RoundedCornerShape(999.dp)).background(stc.copy(alpha = 0.13f)).border(1.dp, stc.copy(alpha = 0.35f), RoundedCornerShape(999.dp)).padding(horizontal = 8.dp, vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                            if (s.busy) Spinner(10) else if (s.bgN > 0) BgRing(10) else Box(Modifier.size(7.dp).background(stc, CircleShape))
                            Spacer(Modifier.width(5.dp))
                            Text(statusLabel(s), fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (s.status == "waiting") Kc.err else if (s.goLabel.isNotEmpty() || s.canClose) Kc.ok else Kc.ink)
                        }
                        Row(Modifier.clip(RoundedCornerShape(999.dp)).background(provTopCol.copy(alpha = 0.12f)).border(1.dp, provTopCol.copy(alpha = 0.28f), RoundedCornerShape(999.dp)).padding(horizontal = 8.dp, vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(6.dp).background(provTopCol, CircleShape))
                            Spacer(Modifier.width(4.dp))
                            Text(provTop, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = provTopCol, maxLines = 1)
                        }
                        ModelBadge(s.model, s.agy)
                        if (acctTop.isNotBlank()) {
                            Row(Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.7f), RoundedCornerShape(999.dp)).padding(horizontal = 7.dp, vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Default.Person, null, tint = Kc.mute, modifier = Modifier.size(11.dp))
                                Spacer(Modifier.width(3.dp))
                                Text(acctTop, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        val full = st?.optString("model").orEmpty()
                        if (full.isNotBlank()) Text(full, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink.copy(alpha = 0.85f))
                        val cost = if (s.cost > 0) s.cost else (st?.optDouble("cost", 0.0) ?: 0.0)
                        if (cost > 0) Text(String.format(java.util.Locale.US, if (cost < 0.05) "%.3f $" else "%.2f $", cost), fontSize = 11.sp, fontWeight = FontWeight.Medium, color = Kc.mute, style = TnumStyle,
                            modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(Kc.bg).padding(horizontal = 6.dp, vertical = 2.dp))
                        val qs by androidx.compose.runtime.produceState<Double?>(null, id) {
                            value = try { val o = Net.getJson("/api/quota-share").optJSONObject("sessions")?.optJSONObject(id.orEmpty()); if (o == null || o.isNull("pct")) null else o.optDouble("pct") } catch (e: Exception) { null }
                        }
                        qs?.let { p -> Text("≈ " + (if (p < 0.1) "< 0,1" else if (p < 10) String.format("%.1f", p).replace('.', ',') else p.toInt().toString()) + " %", fontSize = 11.sp, color = Kc.mute, style = TnumStyle) }
                        if (!s.opencode && !s.agy && s.engine != "codex") Text(if (s.rc) "Remote Control ✓" else "Remote Control", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = if (s.rc) Kc.ok else Kc.mute, modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (s.rc) Kc.ok.copy(alpha = 0.12f) else Kc.bg).border(1.dp, if (s.rc) Kc.ok else Kc.line, RoundedCornerShape(999.dp))
                            .clickable { scope.launch { try { Sessions.op("/api/rc", s.id, JSONObject().put("enabled", !s.rc)); Toast.makeText(ctx, if (s.rc) "Remote Control coupé" else "Remote Control allumé", Toast.LENGTH_SHORT).show() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } }.padding(horizontal = 7.dp, vertical = 2.dp))
                    }
                }
            }
            if (s != null) {
                Column(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    // 6 actions sur UNE SEULE ligne : Favori · Renommer · Plus tard · Pause · Tuer · Fermer
                    val ready = (s.canClose || (s.empty && s.status != "waiting")) && !s.busy && s.bgN == 0
                    val paused = s.napped && s.status == "stopped" && s.quotaAt == 0L
                    val running = s.status in listOf("working", "waiting", "starting")
                    val pins by Sessions.pins.collectAsState()
                    val isFav = Sessions.keyOf(s) in pins
                    @Composable fun RowScope.OneLineBtn(icon: ImageVector, label: String, tint: Color, fill: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) =
                        Column(Modifier.weight(1f).height(44.dp).clip(RoundedCornerShape(10.dp))
                            .background(if (fill) tint else tint.copy(alpha = if (enabled) 0.08f else 0.03f))
                            .border(1.dp, if (fill) tint else tint.copy(alpha = if (enabled) 0.25f else 0.12f), RoundedCornerShape(10.dp))
                            .clickable(enabled = enabled, onClick = onClick).padding(horizontal = 2.dp),
                            verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                            Icon(icon, label, tint = if (fill) Color.White else if (enabled) tint else Kc.mute, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.height(2.dp))
                            Text(label, fontSize = 8.5.sp, fontWeight = FontWeight.SemiBold, color = if (fill) Color.White else if (enabled) tint else Kc.mute, maxLines = 1, overflow = TextOverflow.Clip)
                        }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                        OneLineBtn(if (isFav) Icons.Default.Star else Icons.Default.StarBorder, if (isFav) "Retirer" else "Favori", if (isFav) Kc.warn else Kc.ink.copy(alpha = 0.85f), fill = isFav) {
                            scope.launch { try { val on = Sessions.togglePin(s); Toast.makeText(ctx, if (on) "Ajoutée aux favoris" else "Retirée des favoris", Toast.LENGTH_SHORT).show() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
                        }
                        OneLineBtn(Icons.Default.Edit, "Nom", Kc.ink.copy(alpha = 0.85f)) { renameDlg = true }
                        OneLineBtn(Icons.Default.Schedule, if (s.later) "Activer" else "Tard", Kc.ink.copy(alpha = 0.85f)) {
                            scope.launch { try { Sessions.op("/api/later", s.id, JSONObject().put("on", !s.later)) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
                        }
                        OneLineBtn(Icons.Default.PowerSettingsNew, "Pause", Kc.ink.copy(alpha = 0.85f), enabled = !paused) {
                            scope.launch {
                                try {
                                    Sessions.op("/api/nap", s.id, JSONObject().put("manual", true).put("interrupt", false))
                                    Toast.makeText(ctx, "Session en pause · reprise au prochain message", Toast.LENGTH_SHORT).show()
                                } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                            }
                        }
                        OneLineBtn(Icons.Default.StopCircle, "Tuer", Kc.warn, enabled = running || !paused) {
                            scope.launch {
                                try {
                                    Sessions.op("/api/nap", s.id, JSONObject().put("manual", true).put("interrupt", true))
                                    Toast.makeText(ctx, "Ressources coupées · session gardée en cours", Toast.LENGTH_SHORT).show()
                                } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                            }
                        }
                        OneLineBtn(Icons.Default.Close, if (closeArm) "OK ?" else "Fermer", Kc.err, fill = ready || closeArm) {
                            if (closeArm) scope.launch {
                                try { Sessions.op("/api/close", s.id, JSONObject().put("force", true)); onClosed() }
                                catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                            } else closeArm = true
                        }
                    }
                    // barre segmentee secondaire : ID · Copier · Partager (symetrique, jamais coupee)
                    fun copyAction(only: Boolean) = scope.launch {
                        try {
                            val r = Net.getJson("/api/session-text?id=" + s.id + if (only) "&only=id" else "")
                            val sid = r.optString("sid"); val tx = r.optString("text")
                            val cm = ctx.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                            if (only) { if (sid.isEmpty()) Toast.makeText(ctx, "Session pas encore demarree : pas d'identifiant", Toast.LENGTH_SHORT).show() else { cm.setPrimaryClip(android.content.ClipData.newPlainText("KloniDesk", "Session " + s.aiName + " " + sid + "\nFichier : " + r.optString("file"))); Toast.makeText(ctx, "Identifiant copie", Toast.LENGTH_SHORT).show() } }
                            else { if (tx.isEmpty()) Toast.makeText(ctx, "Rien a copier", Toast.LENGTH_SHORT).show() else { cm.setPrimaryClip(android.content.ClipData.newPlainText("KloniDesk", "Conversation « " + s.title + " » (session " + s.aiName + " " + sid + ")\n\n" + tx)); Toast.makeText(ctx, "Texte copie (" + (tx.length / 1000) + " k caracteres)", Toast.LENGTH_SHORT).show() } }
                        } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                    }
                    Row(Modifier.fillMaxWidth().height(34.dp).clip(RoundedCornerShape(10.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.7f), RoundedCornerShape(10.dp)), verticalAlignment = Alignment.CenterVertically) {
                        @Composable fun SegBtn(icon: ImageVector, label: String, onClick: () -> Unit) =
                            Row(Modifier.weight(1f).fillMaxHeight().clickable(onClick = onClick).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
                                Icon(icon, null, tint = Kc.mute, modifier = Modifier.size(13.dp))
                                Spacer(Modifier.width(4.dp))
                                Text(label, fontSize = 11.5.sp, fontWeight = FontWeight.Medium, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        SegBtn(Icons.Default.Tag, "ID") { copyAction(true) }
                        Box(Modifier.width(1.dp).height(18.dp).background(Kc.line))
                        SegBtn(Icons.Default.ContentCopy, "Copier") { copyAction(false) }
                        Box(Modifier.width(1.dp).height(18.dp).background(Kc.line))
                        SegBtn(Icons.Default.Share, "Partager") {
                            scope.launch {
                                try {
                                    val f = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                                        val name = (s.title.replace(Regex("[^\\p{L}\\p{N} _-]+"), "").trim().take(60).ifEmpty { "session" }) + " (lecture seule).html"
                                        val out = java.io.File(java.io.File(ctx.cacheDir, "fichiers").apply { mkdirs() }, name)
                                        val c = Net.openRaw("/api/share?id=" + s.id)
                                        try { if (c.responseCode != 200) throw Exception("session vide ou inconnue"); c.inputStream.use { i -> out.outputStream().use { o -> i.copyTo(o) } } } finally { c.disconnect() }
                                        out
                                    }
                                    val uri = androidx.core.content.FileProvider.getUriForFile(ctx, ctx.packageName + ".files", f)
                                    ctx.startActivity(android.content.Intent.createChooser(android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/html").putExtra(android.content.Intent.EXTRA_STREAM, uri).addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION), "Partager en lecture seule").addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
                                } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e, "Partage : ") }
                            }
                        }
                    }
                }
            } else if (id != null) {
                Row(Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Session fermée ou introuvable.", fontSize = 12.5.sp, color = Kc.mute, modifier = Modifier.weight(1f))
                    Text("Voir les sessions", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Color.White,
                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.clay).clickable { onClosed() }.padding(horizontal = 12.dp, vertical = 6.dp))
                }
            }
        }
        // ---- Carte 2 : Panneau Ressources Mix V2 (bandeau PC RAM/IO/CPU cliquable + fournisseur gauche / compte droite + 2 blocs demi-cercles Quota | Contexte) ----
        run {
            val m = mem
            val tot = m?.optLong("totalMB") ?: 0L
            val avail = m?.optLong("availMB") ?: 0L
            val ramPct = if (m != null && tot > 0) m.optInt("pct", (100 * (tot - avail) / tot).toInt()) else null
            val ramWarn = m?.optInt("warn", 70) ?: 70
            val ramHold = m?.optInt("hold", 85) ?: 85
            val ramSub = if (m != null && tot > 0) String.format(java.util.Locale.FRENCH, "%.1f / %d Go", (tot - avail) / 1024.0, Math.round(tot / 1024.0)) else "mesure…"
            val hasIo = m != null && !m.isNull("ioPct")
            val ioPct = if (hasIo) m!!.optInt("ioPct") else null
            val ioD = m?.optInt("ioD", 0) ?: 0
            val load1 = m?.optDouble("load1", 0.0) ?: 0.0
            val cpus = m?.optInt("cpus", 4)?.coerceAtLeast(1) ?: 4
            val cpuPct = if (m != null && !m.isNull("cpuPct")) m.optInt("cpuPct") else if (m != null) Math.round((load1 / cpus) * 100).toInt().coerceIn(0, 100) else null
            val ioSub = if (hasIo) "$ioD D" + (if (ioD == 0 && (ioPct ?: 0) < 10) " · calme" else "") else "mesure…"
            val cpuSub = "load " + String.format(java.util.Locale.FRENCH, "%.1f", load1)
            val ioSaturated = hasIo && ioSaturated0(ioD, ioPct)
            val ramHigh = ramPct != null && ramPct >= ramWarn
            val hostLabel = "PC · " + (m?.optString("host").orEmpty().ifBlank { me.icall.klonidesk.Store.serverName })

            @Composable fun RowScope.PcCell(tabKey: String, lbl: String, pct: Int?, sub: String, warnAt: Int, errAt: Int) {
                val c = if (pct == null) Kc.mute else gaugeColor(pct, warnAt, errAt, remaining = false)
                val wFrac = if (pct == null || pct == 0) 0f else (pct.coerceIn(3, 100) / 100f)
                Column(
                    Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).clickable { resSheetTab = tabKey }.padding(horizontal = 7.dp, vertical = 4.dp),
                ) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(lbl, fontSize = 9.5.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp, color = Kc.mute, modifier = Modifier.weight(1f), maxLines = 1)
                        Text(if (pct == null) "…" else "$pct%", fontSize = 11.5.sp, fontWeight = FontWeight.ExtraBold, color = c, style = TnumStyle, maxLines = 1)
                    }
                    Spacer(Modifier.height(4.dp))
                    Box(Modifier.fillMaxWidth().height(3.5.dp).clip(RoundedCornerShape(999.dp)).background(Kc.line.copy(alpha = 0.85f))) {
                        if (wFrac > 0f) Box(Modifier.fillMaxWidth(wFrac).fillMaxHeight().clip(RoundedCornerShape(999.dp)).background(c))
                    }
                    Spacer(Modifier.height(4.dp))
                    Text(sub, fontSize = 9.5.sp, color = Kc.mute, style = TnumStyle, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }

            Sec {
                // En-tete RESSOURCES + pastille machine
                Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.width(3.dp).height(12.dp).clip(RoundedCornerShape(2.dp)).background(Kc.ok))
                    Spacer(Modifier.width(7.dp))
                    Text("RESSOURCES", fontSize = 10.5.sp, letterSpacing = 1.sp, color = Kc.ink, fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f))
                    Row(
                        Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.7f), RoundedCornerShape(999.dp))
                            .clickable { resSheetTab = "ram" }.padding(horizontal = 8.dp, vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Default.Computer, null, tint = Kc.mute, modifier = Modifier.size(11.dp))
                        Spacer(Modifier.width(4.dp))
                        Text(hostLabel, fontSize = 10.sp, fontWeight = FontWeight.SemiBold, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                // 1) Bandeau PC compact 3 colonnes cliquables (RAM | I/O | CPU)
                Row(
                    Modifier.fillMaxWidth().height(IntrinsicSize.Min).clip(RoundedCornerShape(11.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.75f), RoundedCornerShape(11.dp)).padding(horizontal = 3.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    PcCell("ram", "RAM", ramPct, ramSub, ramWarn, ramHold)
                    Box(Modifier.width(1.dp).fillMaxHeight().padding(vertical = 4.dp).background(Kc.line))
                    PcCell("io", "I/O", ioPct, ioSub, 15, 40)
                    Box(Modifier.width(1.dp).fillMaxHeight().padding(vertical = 4.dp).background(Kc.line))
                    PcCell("cpu", "CPU", cpuPct, cpuSub, 65, 85)
                }
                if (ioSaturated) {
                    Spacer(Modifier.height(7.dp))
                    Text("⚠ Disque chargé ($ioD bloqués · load ${String.format(java.util.Locale.FRENCH, "%.1f", load1)}) — toucher pour voir", fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.warn,
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(9.dp)).background(Kc.warn.copy(alpha = 0.11f)).clickable { resSheetTab = "io" }.padding(horizontal = 9.dp, vertical = 5.dp))
                }
                if (ramHigh) {
                    Spacer(Modifier.height(7.dp))
                    Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(9.dp)).background(Kc.claySoft).border(1.dp, Kc.clay.copy(alpha = 0.4f), RoundedCornerShape(9.dp)).clickable {
                        scope.launch {
                            val idle = list.filter { !it.later && it.status != "working" && it.status != "waiting" && (it.engine != "codex" || it.agy || it.opencode) && it.ramMB > 0 }
                            if (idle.isEmpty()) Toast.makeText(ctx, "Aucune session inactive avec un processus ouvert", Toast.LENGTH_SHORT).show()
                            else { var n = 0; for (x in idle) try { Sessions.op("/api/nap", x.id); n++ } catch (e: Exception) { }; Toast.makeText(ctx, "$n session(s) mises en pause", Toast.LENGTH_SHORT).show(); load() }
                        }
                    }.padding(horizontal = 10.dp, vertical = 6.dp), contentAlignment = Alignment.Center) {
                        Text("Libérer la mémoire (sessions inactives en pause)", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Kc.clay, textAlign = TextAlign.Center)
                    }
                }

                // 2) Compte IA : fournisseur a gauche, compte a droite + 2 blocs demi-cercles sur la meme ligne (Quota | Contexte)
                if (s != null) {
                    HorizontalDivider(color = Kc.line.copy(alpha = 0.65f), modifier = Modifier.padding(vertical = 10.dp))
                    val acct = st?.optString("account").orEmpty().ifBlank { s.account }
                    fun accQuotaObj(): Pair<JSONObject?, JSONObject?> {
                        val a = acc ?: return null to null
                        if (s.opencode) return null to null
                        if (s.agy) {
                            val gg = a.optJSONObject("google") ?: return null to null
                            val gl = gg.optJSONArray("list") ?: return null to null
                            val want = acct.ifBlank { gg.optString("active") }
                            val item = (0 until gl.length()).map { gl.getJSONObject(it) }.firstOrNull { it.optString("alias") == want }
                                ?: (0 until gl.length()).map { gl.getJSONObject(it) }.firstOrNull { it.optBoolean("on") }
                                ?: return null to null
                            val fam = item.optJSONObject(if (s.model.contains("claude", true)) "cl" else "gem")
                            return fam?.optJSONObject("h5") to fam?.optJSONObject("d7")
                        }
                        if (s.engine == "codex") {
                            val cxAcc = a.optJSONObject("codex") ?: return null to null
                            val clArr = cxAcc.optJSONArray("list") ?: return null to null
                            val want = acct.ifBlank { cxAcc.optString("active") }
                            val item = (0 until clArr.length()).map { clArr.getJSONObject(it) }.firstOrNull { it.optString("alias") == want } ?: return null to null
                            return item.optJSONObject("h5") to item.optJSONObject("d7")
                        }
                        val clList = a.optJSONArray("list") ?: return null to null
                        val want = acct.ifBlank { a.optString("active") }
                        val item = (0 until clList.length()).map { clList.getJSONObject(it) }.firstOrNull { it.optString("alias") == want } ?: return null to null
                        return item.optJSONObject("h5") to item.optJSONObject("d7")
                    }
                    val (fbH5, fbD7) = accQuotaObj()
                    val h5Obj = st?.optJSONObject("h5") ?: fbH5
                    val d7Obj = st?.optJSONObject("d7") ?: fbD7
                    val ocQ = if (s.opencode) acc?.optJSONObject("opencode")?.optJSONObject("quota") else null
                    val ocUsed: Int? = if (ocQ != null && !ocQ.isNull("pct")) ocQ.optInt("pct").coerceIn(0, 100) else null
                    val ocSub = if (ocQ != null) resetInSec(ocQ.optLong("resetsAt")).ifBlank { "mensuel" } else ""
                    val h5Used = if (h5Obj != null && !h5Obj.isNull("pct")) h5Obj.optInt("pct").coerceIn(0, 100) else null
                    val d7Used = if (d7Obj != null && !d7Obj.isNull("pct")) d7Obj.optInt("pct").coerceIn(0, 100) else null
                    val h5Reset = resetOf(h5Obj).ifBlank { if (h5Used == null) "mesure…" else "5 h" }
                    val d7Reset = resetOf(d7Obj).ifBlank { if (d7Used == null) "mesure…" else "7 j" }
                    // 2 blocs distincts sur la meme ligne : Quota (sable) | Contexte (encadre vert) — la compagnie et le compte sont deja en haut
                    val cx0 = st?.optJSONObject("ctx")
                    val used = cx0?.optLong("used") ?: s.ctxUsed
                    val win = cx0?.optLong("win") ?: s.ctxWin
                    val ctxUsedPct = if (win > 0) (100 * used / win).toInt().coerceIn(0, 100) else 0
                    val ctxSub = if (win > 0) "${used / 1000}k / ${win / 1000}k" else "nouvelle"

                    data class QDial(val lbl: String, val pct: Int?, val sub: String, val warn: Int = 70, val err: Int = 90)
                    val qDials = buildList {
                        if (s.opencode) {
                            if (ocUsed != null) add(QDial("Mois", ocUsed, ocSub, 80, 95))
                        } else {
                            if (h5Used != null || ((s.agy || s.engine == "codex") && d7Used == null)) add(QDial("5 heures", h5Used, h5Reset))
                            if (d7Used != null || h5Used == null) add(QDial("7 jours", d7Used, d7Reset))
                        }
                    }
                    val hasTwoQ = qDials.size >= 2
                    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (qDials.isNotEmpty()) {
                            Row(
                                Modifier.weight(if (hasTwoQ) 1.92f else 1f).fillMaxHeight()
                                    .clip(RoundedCornerShape(12.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(12.dp))
                                    .padding(horizontal = 4.dp, vertical = 9.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceEvenly,
                            ) {
                                qDials.forEachIndexed { idx, q ->
                                    if (idx > 0) Box(Modifier.width(1.dp).height(46.dp).background(Kc.line))
                                    Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                                        SemiDialGauge(q.pct, q.lbl, q.sub, width = if (hasTwoQ) 62.dp else 72.dp, warnAt = q.warn, errAt = q.err, remaining = false)
                                    }
                                }
                            }
                        }
                        Box(
                            Modifier.weight(1f).fillMaxHeight()
                                .clip(RoundedCornerShape(12.dp)).background(Kc.card).border(1.5.dp, Kc.ok.copy(alpha = 0.34f), RoundedCornerShape(12.dp))
                                .padding(horizontal = 4.dp, vertical = 9.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            SemiDialGauge(
                                ctxUsedPct, "Contexte", ctxSub,
                                width = if (hasTwoQ) 62.dp else 72.dp,
                                warnAt = 50, errAt = 75, remaining = false,
                                trackTint = Kc.ok.copy(alpha = 0.16f),
                                labelColor = Kc.ok,
                            )
                        }
                    }
                }
            }
        }
        resSheetTab?.let { t ->
            ResourcesProcsSheet(initialTab = t, onDismiss = { resSheetTab = null }, onChanged = { scope.launch { load() } })
        }
        // ---- Carte 3 : Reglages de la session (provider + compte en badge) ----
        if (s != null) Sec {
            val accBadge = st?.optString("account").orEmpty().ifBlank { s.account }
            val rightLbl = if (accBadge.isNotBlank()) "${s.aiName} · $accBadge" else s.aiName
            H5("Réglages de la session", rightLbl, mc)
            SessionTune(s)
        }
        // ---- Carte 3b : Agents en cours / recents (comme sur le site, clic = vue en direct) ----
        if (chatObj != null && chatObj.agents.isNotEmpty()) Sec {
            val busyN = chatObj.agents.count { it.busy }
            H5("Agents", if (busyN > 0) "$busyN actif${if (busyN > 1) "s" else ""}" else chatObj.agents.size.toString(), if (busyN > 0) Color(0xFF3C6DB0) else Kc.clay)
            InfoAgentsList(chatObj.agents) { openAgentId = it.id }
        }
        openAcc?.let { (al, isCx) ->
            val src = if (isCx) acc?.optJSONObject("codex") else acc
            val arr = src?.optJSONArray("list")
            val x = arr?.let { l -> (0 until l.length()).map { l.getJSONObject(it) }.firstOrNull { it.optString("alias") == al } }
            if (x != null) AccountDetail(x, isCx, al == src?.optString("active"), if (isCx) Kc.codex else Kc.clay,
                use = { scope.launch { try { Net.post("/api/account", JSONObject().put("op", if (isCx) "cx-use" else "use").put("alias", al)); load(true) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } },
                reload = { scope.launch { load(true) } }, close = { openAcc = null })
        }
        // ---- Carte 4 : Ou on en est + Etapes (timeline continue IntrinsicSize.Min) ----
        if (id != null) Sec {
            H5("Où on en est")
            val r = recap
            val ou = r?.optString("ou").orEmpty()
            if (r == null) Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.bg).padding(vertical = 12.dp, horizontal = 10.dp), contentAlignment = Alignment.Center) {
                Text("Chargement…", color = Kc.mute, fontSize = 12.sp, textAlign = TextAlign.Center)
            } else if (ou.isBlank()) Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.bg).padding(vertical = 12.dp, horizontal = 10.dp), contentAlignment = Alignment.Center) {
                Text("Le résumé arrive après le premier tour (Haiku).", color = Kc.mute, fontSize = 12.sp, textAlign = TextAlign.Center)
            } else Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for (part in ou.split(Regex("(?=(But|Fait|Reste) ?:)")).map { it.trim() }.filter { it.isNotEmpty() }) {
                    val k = Regex("^(But|Fait|Reste) ?:").find(part)?.groupValues?.get(1)
                    val kc = when (k) { "Fait" -> Kc.ok; "Reste" -> Kc.clay; else -> Kc.ink }
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.5f), RoundedCornerShape(12.dp)).padding(horizontal = 10.dp, vertical = 8.dp), verticalAlignment = Alignment.Top) {
                        if (k != null) {
                            Box(Modifier.padding(top = 1.dp).width(48.dp).clip(RoundedCornerShape(6.dp)).background(if (k == "But") Kc.code else kc.copy(alpha = 0.14f)).padding(vertical = 2.dp), contentAlignment = Alignment.Center) {
                                Text(k, fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = kc, maxLines = 1)
                            }
                            Spacer(Modifier.width(9.dp))
                        }
                        val rawPart = if (k != null) part.substringAfter(':').trim() else part
                        Text(remember(rawPart) { inlineText(rawPart) }, fontSize = 12.5.sp, lineHeight = 18.sp, color = Kc.ink, modifier = Modifier.weight(1f))
                    }
                }
            }
            val stSteps = r?.optJSONArray("steps")
            if (stSteps != null && stSteps.length() > 0) {
                HorizontalDivider(color = Kc.line.copy(alpha = 0.55f), modifier = Modifier.padding(vertical = 12.dp))
                H5("Étapes", stSteps.length().toString())
                var allSt by remember(id) { mutableStateOf(false) }
                val lim = if (allSt) 25 else 4
                val stop = maxOf(0, stSteps.length() - lim)
                for (i in stSteps.length() - 1 downTo stop) {
                    val latest = i == stSteps.length() - 1
                    val hasNext = i > stop
                    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), verticalAlignment = Alignment.Top) {
                        // rail vertical continu : relie les points sans jamais couper meme sur 3 lignes
                        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.width(16.dp).fillMaxHeight()) {
                            Box(Modifier.padding(top = if (latest) 9.dp else 5.dp).size(if (latest) 11.dp else 6.dp)
                                .background(if (latest) Kc.clay.copy(alpha = 0.22f) else Kc.line, CircleShape), contentAlignment = Alignment.Center) {
                                if (latest) Box(Modifier.size(6.dp).background(Kc.clay, CircleShape))
                            }
                            if (hasNext) Box(Modifier.padding(top = 2.dp).width(1.5.dp).weight(1f).background(Kc.line.copy(alpha = 0.65f)))
                        }
                        Spacer(Modifier.width(8.dp))
                        val tx = stSteps.getJSONObject(i).optString("etape")
                        val txFmt = remember(tx) { inlineText(tx) }
                        Box(Modifier.weight(1f).padding(bottom = if (hasNext) 9.dp else 2.dp)) {
                            if (latest) Text(txFmt, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Medium, color = Kc.ink,
                                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(11.dp)).background(Kc.bg).border(1.dp, Kc.clay.copy(alpha = 0.28f), RoundedCornerShape(11.dp)).padding(horizontal = 10.dp, vertical = 7.dp))
                            else Text(txFmt, fontSize = 12.sp, lineHeight = 17.sp, color = Kc.mute, modifier = Modifier.fillMaxWidth())
                        }
                    }
                }
                if (stSteps.length() > 4) Box(Modifier.fillMaxWidth().padding(top = 8.dp), contentAlignment = Alignment.Center) {
                    Text(if (allSt) "Réduire" else "Voir les " + (minOf(stSteps.length(), 25) - 4) + " étapes précédentes", fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.clay,
                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).border(1.dp, Kc.clay.copy(alpha = 0.25f), RoundedCornerShape(999.dp)).clickable { allSt = !allSt }.padding(horizontal = 14.dp, vertical = 5.dp))
                }
            }
        }
        // ---- Carte 5 : Fichiers modifies par la session (git) ----
        val files = chg
        if (files != null && files.length() > 0) Sec {
            H5("Fichiers modifiés", files.length().toString())
            val maxF = minOf(files.length(), 40)
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.55f), RoundedCornerShape(12.dp))) {
                for (i in 0 until maxF) {
                    val f = files.optJSONObject(i) ?: continue
                    val p = f.optString("file").replace('\\', '/'); val k = p.lastIndexOf('/')
                    val full = if (p.startsWith("/") || p.getOrNull(1) == ':') p else (s?.cwd.orEmpty().replace('\\', '/').trimEnd('/') + "/" + p)
                    val canView = viewable(full)
                    val note = f.optString("note")
                    val clean = f.optBoolean("clean")
                    if (i > 0) HorizontalDivider(color = Kc.line.copy(alpha = 0.45f), modifier = Modifier.padding(start = 46.dp))
                    Row(Modifier.fillMaxWidth().clickable(enabled = canView) { viewFile = full }.padding(horizontal = 10.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(28.dp).clip(RoundedCornerShape(8.dp)).background(if (canView) Kc.clay.copy(alpha = 0.11f) else Kc.code), contentAlignment = Alignment.Center) {
                            Icon(Icons.Default.Description, null, tint = if (canView) Kc.clay else Kc.mute, modifier = Modifier.size(15.dp))
                        }
                        Spacer(Modifier.width(9.dp))
                        Column(Modifier.weight(1f)) {
                            Text(p.substring(k + 1), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.Monospace, color = if (canView) Kc.ink else Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            if (k > 0) Text(p.substring(0, k), fontSize = 10.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        if (note.isNotBlank() || clean) {
                            Spacer(Modifier.width(6.dp))
                            val pillC = if (clean && note.isBlank()) Kc.ok else Kc.mute
                            Text(if (note.isNotBlank()) note else "commité", fontSize = 9.5.sp, fontWeight = FontWeight.SemiBold, color = pillC, maxLines = 1,
                                modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(pillC.copy(alpha = 0.12f)).padding(horizontal = 6.dp, vertical = 2.dp))
                        }
                        if (canView) {
                            Spacer(Modifier.width(2.dp))
                            Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = Kc.mute.copy(alpha = 0.7f), modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }
        }
        // ---- Carte 6 : Demande initiale (bloc citation propre + bouton Voir tout / Reduire) ----
        val first = recap?.optJSONArray("steps")?.optJSONObject(0)?.optString("user").orEmpty()
        if (first.isNotBlank()) Sec {
            var open by remember(id) { mutableStateOf(false) }
            val truncated = first.length > 220
            H5("Demande initiale")
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).clip(RoundedCornerShape(12.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.55f), RoundedCornerShape(12.dp)).clickable(enabled = truncated) { open = !open }) {
                Box(Modifier.width(3.dp).fillMaxHeight().background(Kc.clay.copy(alpha = 0.55f)))
                Text(if (open) first.take(3000) else first.take(220) + if (truncated) "…" else "", fontSize = 12.5.sp, lineHeight = 18.sp, color = Kc.ink,
                    modifier = Modifier.weight(1f).padding(horizontal = 11.dp, vertical = 9.dp))
            }
            if (truncated) Box(Modifier.fillMaxWidth().padding(top = 8.dp), contentAlignment = Alignment.Center) {
                Text(if (open) "Réduire" else "Voir tout", fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.clay,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).border(1.dp, Kc.clay.copy(alpha = 0.25f), RoundedCornerShape(999.dp)).clickable { open = !open }.padding(horizontal = 14.dp, vertical = 4.dp))
            }
        }
        // ---- Carte 7 : Outils connectes (MCP) en grille symetrique 2 colonnes ----
        val mcp = st?.optJSONArray("mcp")
        if (mcp != null && mcp.length() > 0) Sec {
            val items = (0 until mcp.length()).mapNotNull { mcp.optJSONObject(it) }
            val okN = items.count { it.optBoolean("ok") }
            H5("Outils connectés (MCP)", "$okN / ${items.size}", if (okN == items.size) Kc.ok else Kc.warn)
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for (row in items.chunked(2)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        for (x in row) {
                            val ok = x.optBoolean("ok")
                            Row(Modifier.weight(1f).height(34.dp).clip(RoundedCornerShape(10.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.6f), RoundedCornerShape(10.dp)).padding(horizontal = 10.dp),
                                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
                                Box(Modifier.size(6.5.dp).background(if (ok) Kc.ok else Kc.err, CircleShape))
                                Spacer(Modifier.width(6.dp))
                                Text(x.optString("name"), fontSize = 11.5.sp, fontWeight = FontWeight.Medium, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        if (row.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            }
        }
        // ---- Carte 8 : Comptes (accordeon propre, micro-separateurs, barres pleine largeur) ----
        val cx = acc?.optJSONObject("codex")
        val cl = cx?.optJSONArray("list")
        val gg = acc?.optJSONObject("google")
        val gl = gg?.optJSONArray("list")
        var accOpen by remember { mutableStateOf(false) }
        Sec {
            val activeLbl = when {
                s?.opencode == true -> "OpenCode"
                s?.agy == true -> gg?.optString("active").orEmpty()
                s?.engine == "codex" -> cx?.optString("active").orEmpty()
                else -> acc?.optString("active").orEmpty()
            }
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { accOpen = !accOpen }.padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.width(3.dp).height(11.dp).clip(RoundedCornerShape(2.dp)).background(Kc.clay))
                Spacer(Modifier.width(7.dp))
                Text("COMPTES", fontSize = 10.5.sp, letterSpacing = 1.sp, color = Kc.mute, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                if (activeLbl.isNotBlank() && !accOpen) {
                    Text(activeLbl, fontSize = 10.5.sp, fontWeight = FontWeight.Medium, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.6f), RoundedCornerShape(999.dp)).padding(horizontal = 8.dp, vertical = 2.dp))
                    Spacer(Modifier.width(4.dp))
                }
                Icon(if (accOpen) Icons.Default.KeyboardArrowDown else Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = Kc.mute, modifier = Modifier.size(18.dp))
            }
            if (accOpen) {
                @Composable fun GroupLbl(t: String, c: Color, topSpace: Boolean = true) {
                    if (topSpace) Spacer(Modifier.height(10.dp)) else Spacer(Modifier.height(8.dp))
                    Row(Modifier.fillMaxWidth().padding(bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(6.5.dp).background(c, CircleShape))
                        Spacer(Modifier.width(6.dp))
                        Text(t.uppercase(), fontSize = 10.sp, letterSpacing = 0.9.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
                        Spacer(Modifier.width(8.dp))
                        HorizontalDivider(color = Kc.line.copy(alpha = 0.55f), modifier = Modifier.weight(1f))
                    }
                }
                GroupLbl("Claude", Kc.clay, topSpace = false)
                val a = acc
                val l = a?.optJSONArray("list")
                if (a == null || l == null) Text("Chargement…", color = Kc.mute, fontSize = 12.sp, modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp), textAlign = TextAlign.Center)
                else for (i in 0 until l.length()) {
                    val x = l.getJSONObject(i); val alias = x.optString("alias")
                    AccRow(x, alias == a.optString("active"), Kc.clay, x.optString("email"), false, open = { openAcc = alias to false }) {
                        scope.launch { try { Net.post("/api/account", JSONObject().put("op", "use").put("alias", alias)); load(true) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
                    }
                }
                if (gg != null && gg.optBoolean("available") && gl != null && gl.length() > 0) {
                    GroupLbl("Google (Gemini / Claude)", Kc.gNeon)
                    for (i in 0 until gl.length()) {
                        val x = gl.getJSONObject(i); val alias = x.optString("alias")
                        GoogleAccRow(x, alias == gg.optString("active")) {
                            scope.launch { try { Net.post("/api/account", JSONObject().put("op", "gg-use").put("alias", alias)); load() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
                        }
                    }
                }
                if (cx != null && cx.optBoolean("available") && cl != null && cl.length() > 0) {
                    GroupLbl("Codex", Kc.codex)
                    for (i in 0 until cl.length()) {
                        val x = cl.getJSONObject(i); val alias = x.optString("alias")
                        AccRow(x, alias == cx.optString("active"), Kc.codex, if (x.optString("plan").isNotBlank()) "Codex · " + x.optString("plan") else "", true, open = { openAcc = alias to true }) {
                            scope.launch { try { Net.post("/api/account", JSONObject().put("op", "cx-use").put("alias", alias)); load() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
                        }
                    }
                }
                val oc = acc?.optJSONObject("opencode")
                if (oc != null && oc.optBoolean("available")) {
                    val oq = oc.optJSONObject("quota")
                    val oCol = Color(0xFF8A5CC2)
                    GroupLbl("OpenCode", oCol)
                    Column(Modifier.fillMaxWidth().padding(bottom = 4.dp).clip(RoundedCornerShape(12.dp)).background(if (oc.optBoolean("ultra")) oCol.copy(alpha = 0.09f) else Kc.bg)
                        .border(if (oc.optBoolean("ultra")) 1.5.dp else 1.dp, if (oc.optBoolean("ultra")) oCol.copy(alpha = 0.75f) else Kc.line, RoundedCornerShape(12.dp)).padding(horizontal = 12.dp, vertical = 9.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(if (oc.optBoolean("ultra")) "Google AI Ultra" else "OpenCode gratuit", fontWeight = FontWeight.Bold, fontSize = 13.5.sp, color = Kc.ink)
                                if (oc.optString("email").isNotBlank()) Text(oc.optString("email"), fontSize = 10.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            if (oc.optBoolean("ultra")) Text("ACTIF", fontSize = 9.5.sp, letterSpacing = 0.9.sp, fontWeight = FontWeight.Bold, color = oCol,
                                modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(oCol.copy(alpha = 0.14f)).padding(horizontal = 8.dp, vertical = 3.dp))
                        }
                        if (oq != null && !oq.isNull("pct")) {
                            val p = oq.optInt("pct").coerceIn(0, 100)
                            val exact = oq.optDouble("pctExact", p.toDouble())
                            val pStr = String.format(java.util.Locale.FRENCH, "%.1f", exact).removeSuffix(",0") + " %"
                            QuotaBar("Mois", p, resetInSec(oq.optLong("resetsAt")), oCol, exactText = pStr)
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(24.dp))
    }
    viewFile?.let { f -> FileViewer(f) { viewFile = null } }
    openAgentId?.let { aid -> chatObj?.agents?.firstOrNull { it.id == aid }?.let { AgentViewSheet(it, sessionId = chatObj?.id.orEmpty()) { openAgentId = null } } }
    if (renameDlg && s != null) {
        var t by remember { mutableStateOf(s.title) }
        androidx.compose.material3.AlertDialog(onDismissRequest = { renameDlg = false }, title = { Text("Renommer") },
            text = { androidx.compose.material3.OutlinedTextField(t, { t = it }, singleLine = true) },
            confirmButton = { androidx.compose.material3.TextButton(onClick = { renameDlg = false; scope.launch { try { Sessions.op("/api/rename", s.id, JSONObject().put("title", t)) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } }) { Text("OK") } },
            dismissButton = { androidx.compose.material3.TextButton(onClick = { renameDlg = false }) { Text("Annuler") } })
    }
}

/** Echeance donnee en secondes (Codex) -> meme texte que resetIn */
fun resetInSec(sec: Long): String = if (sec <= 0) "" else resetIn(java.time.Instant.ofEpochSecond(sec).toString())

/** Carte de compte compacte : nom + detail + badge ACTIF/Utiliser + barres pleine largeur alignees bord-a-bord (13/12) */
@Composable
internal fun AccRow(x: JSONObject, on: Boolean, color: Color, detail: String, codex: Boolean, open: () -> Unit = {}, use: () -> Unit) {
    val h5 = x.optJSONObject("h5"); val d7 = x.optJSONObject("d7")
    val frozen = x.optBoolean("frozen")
    Column(Modifier.fillMaxWidth().padding(bottom = 6.dp).clip(RoundedCornerShape(12.dp)).background(if (on) color.copy(alpha = 0.09f) else Kc.bg)
        .border(if (on) 1.5.dp else 1.dp, if (on) color.copy(alpha = 0.75f) else Kc.line, RoundedCornerShape(12.dp)).clickable { open() }.padding(horizontal = 12.dp, vertical = 9.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(x.optString("alias"), fontWeight = FontWeight.Bold, fontSize = 13.5.sp, color = if (frozen) Kc.mute else Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (detail.isNotBlank()) Text(detail, fontSize = 10.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Spacer(Modifier.width(8.dp))
            if (frozen) Text("GELÉ", fontSize = 9.5.sp, letterSpacing = 0.9.sp, fontWeight = FontWeight.Bold, color = Kc.warn,
                modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.warn.copy(alpha = 0.14f)).padding(horizontal = 8.dp, vertical = 3.dp))
            else if (on) Text("ACTIF", fontSize = 9.5.sp, letterSpacing = 0.9.sp, fontWeight = FontWeight.Bold, color = color,
                modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(color.copy(alpha = 0.14f)).padding(horizontal = 8.dp, vertical = 3.dp))
            else if (!x.optBoolean("pending")) Text("Utiliser", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = color,
                modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.card).border(1.dp, color.copy(alpha = 0.65f), RoundedCornerShape(999.dp)).clickable { use() }.padding(horizontal = 10.dp, vertical = 3.dp))
        }
        // Claude n'a plus de fenetre de 5 h (04/12) ; Codex seulement s'il en a une
        if (codex && h5 != null) QuotaBar("5 h", h5.optInt("pct"), resetOf(h5), color)
        if (d7 != null) QuotaBar("7 j", d7.optInt("pct"), resetOf(d7), color)
    }
}

/** Carte de compte Google (Gemini + Claude/GPT, barres pleine largeur alignees bord-a-bord) */
@Composable
internal fun GoogleAccRow(x: JSONObject, on: Boolean, use: () -> Unit) {
    val col = Kc.gNeon
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    val alias = x.optString("alias")
    val frozen = x.optBoolean("frozen")
    val detail = listOf(x.optString("plan"), x.optString("email")).filter { it.isNotBlank() }.joinToString(" · ")
    val gem = x.optJSONObject("gem"); val cl = x.optJSONObject("cl")
    Column(Modifier.fillMaxWidth().padding(bottom = 6.dp).clip(RoundedCornerShape(12.dp)).background(if (on) col.copy(alpha = 0.09f) else Kc.bg)
        .border(if (on) 1.5.dp else 1.dp, if (on) col.copy(alpha = 0.75f) else Kc.line, RoundedCornerShape(12.dp)).padding(horizontal = 12.dp, vertical = 9.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(alias, fontWeight = FontWeight.Bold, fontSize = 13.5.sp, color = if (frozen) Kc.mute else Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (detail.isNotBlank()) Text(detail, fontSize = 10.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Spacer(Modifier.width(6.dp))
            if (!x.optBoolean("pending")) Text(if (frozen) "Dégeler" else "Congeler", fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.warn,
                modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.warn.copy(alpha = 0.12f)).clickable {
                    scope.launch {
                        try {
                            val r = Net.post("/api/account", JSONObject().put("op", "gg-freeze").put("alias", alias).put("on", !frozen))
                            Toast.makeText(ctx, if (!frozen) "Compte congelé : $alias" else "Compte dégelé : $alias", Toast.LENGTH_SHORT).show()
                            Sessions.accounts.value = Net.getJson("/api/accounts")
                        } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                    }
                }.padding(horizontal = 8.dp, vertical = 3.dp))
            Spacer(Modifier.width(5.dp))
            if (frozen) Text("GELÉ", fontSize = 9.5.sp, letterSpacing = 0.9.sp, fontWeight = FontWeight.Bold, color = Kc.warn,
                modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.warn.copy(alpha = 0.14f)).padding(horizontal = 8.dp, vertical = 3.dp))
            else if (on) Text("ACTIF", fontSize = 9.5.sp, letterSpacing = 0.9.sp, fontWeight = FontWeight.Bold, color = col,
                modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(col.copy(alpha = 0.14f)).padding(horizontal = 8.dp, vertical = 3.dp))
            else if (!x.optBoolean("pending")) Text("Utiliser", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = col,
                modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.card).border(1.dp, col.copy(alpha = 0.65f), RoundedCornerShape(999.dp)).clickable { use() }.padding(horizontal = 10.dp, vertical = 3.dp))
        }
        gem?.optJSONObject("h5")?.let { QuotaBar("Gemini 5 h", it.optInt("pct"), resetOf(it), Kc.gNeon) }
        gem?.optJSONObject("d7")?.let { QuotaBar("Gemini 7 j", it.optInt("pct"), resetOf(it), Kc.gNeon) }
        cl?.optJSONObject("h5")?.let { QuotaBar("Claude 5 h", it.optInt("pct"), resetOf(it), Kc.opus) }
        cl?.optJSONObject("d7")?.let { QuotaBar("Claude 7 j", it.optInt("pct"), resetOf(it), Kc.opus) }
    }
}

private data class TuneModelOpt(val key: String, val label: String, val payload: String, val color: Color, val active: Boolean, val tag: String = "")
private data class PermOpt(val key: String, val label: String, val hint: String, val icon: ImageVector, val color: Color)
private data class HandoffOpt(val provider: String, val model: String, val color: Color, val onClick: () -> Unit)

/**
 * Reglages d'UNE session (refonte 13/12 v1.38) : grilles symetriques centrees, icones vectorielles propres sur les permissions,
 * comptes alignes avec mini-jauge, boutons de relais 2 colonnes, reflexion segmentee, taille de texte de precision.
 */
@Composable
fun SessionTune(s: me.icall.klonidesk.SessionInfo) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    @Composable fun SubCard(label: String, badge: String = "", content: @Composable () -> Unit) =
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.55f), RoundedCornerShape(14.dp)).padding(horizontal = 11.dp, vertical = 10.dp)) {
            Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(label.uppercase(), fontSize = 10.sp, letterSpacing = 0.9.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.weight(1f))
                if (badge.isNotBlank()) Text(badge, fontSize = 10.sp, fontWeight = FontWeight.SemiBold, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            content()
        }
    @Composable fun SegTile(label: String, on: Boolean, c: Color, modifier: Modifier, dot: Color? = null, icon: ImageVector? = null, tag: String = "", compact: Boolean = false, onClick: () -> Unit) {
        Row(modifier.height(36.dp).clip(RoundedCornerShape(10.dp))
            .background(if (on) c else Kc.card)
            .border(1.dp, if (on) c else Kc.line.copy(alpha = 0.78f), RoundedCornerShape(10.dp))
            .clickable(onClick = onClick).padding(horizontal = if (compact) 4.dp else 7.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
            if (icon != null) {
                Icon(icon, null, tint = if (on) Color.White else c, modifier = Modifier.size(if (compact) 11.5.dp else 13.dp))
                Spacer(Modifier.width(if (compact) 3.dp else 4.dp))
            } else if (dot != null) {
                if (on) Icon(Icons.Default.Check, null, tint = Color.White, modifier = Modifier.size(12.dp))
                else Box(Modifier.size(7.dp).background(dot, CircleShape))
                Spacer(Modifier.width(5.dp))
            }
            Text(label, fontSize = if (compact) 11.sp else 11.5.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.SemiBold, color = if (on) Color.White else Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (tag.isNotBlank()) {
                Spacer(Modifier.width(4.dp))
                Text(tag, fontSize = 9.sp, fontWeight = FontWeight.SemiBold, color = if (on) Color.White.copy(alpha = 0.85f) else Kc.ok, maxLines = 1)
            }
        }
    }
    var effort by remember(s.id, s.effort) { mutableStateOf(s.effort) }
    var modelSet by remember(s.id, s.model) { mutableStateOf("") }
    var modeSet by remember(s.id, s.mode) { mutableStateOf(s.mode) }
    val meta by androidx.compose.runtime.produceState<JSONObject?>(null) { value = try { Net.getJson("/api/meta") } catch (e: Exception) { null } }
    val accAll by androidx.compose.runtime.produceState<JSONObject?>(null) { value = try { Net.getJson("/api/accounts") } catch (e: Exception) { null } }
    fun ctl(o: JSONObject, ok: String) = scope.launch { try { Sessions.op("/api/control", s.id, o); Toast.makeText(ctx, ok, Toast.LENGTH_SHORT).show() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
    fun handoff(engine: String, model: String, label: String, account: String? = null) = scope.launch {
        try {
            val acc = Sessions.continueHere(s.id, engine, model, account)
            Toast.makeText(ctx, "Même discussion · $label" + (if (acc.isNotEmpty() && acc !in label) " · $acc" else "") + " · au prochain message", Toast.LENGTH_LONG).show()
        } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
    }
    Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
        // ---- 1. Modele : compact, sans coche/point ni badge redondant, filtre selon les reglages ----
        val modelTitle = if (s.opencode) "Modèle OpenCode" else "Modèle"
        val modelOpts: List<TuneModelOpt> = when {
            s.opencode -> {
                val ocArr = meta?.optJSONArray("opencodeModels")
                if (ocArr != null) (0 until ocArr.length()).map { i ->
                    val o = ocArr.getJSONObject(i)
                    val mid = o.optString("id")
                    val lbl = o.optString("label").ifBlank { mid.substringAfterLast('/') }
                    val cur = if (modelSet.isNotEmpty()) modelSet == mid else s.model.equals(mid, true)
                    TuneModelOpt(mid, lbl, mid, modelColor(mid), cur, if (o.optBoolean("isFree")) "libre" else "")
                } else emptyList()
            }
            s.agy -> {
                val vis = me.icall.klonidesk.Store.visibleModels("google")
                val now = s.model.lowercase().let { m -> when { "orchestrator" in m -> "orchestrator"; "opus" in m -> "opus-g"; "sonnet" in m -> "sonnet-g"; else -> listOf("neon", "carbon", "helium", "hydrogen").firstOrNull { it in m }.orEmpty() } }
                val allG = quickModelCatalog().filter { it.kind == "google" }
                val filtered = allG.filter { it.key in vis || it.key == now }.ifEmpty { allG }
                filtered.map { m -> TuneModelOpt(m.key, m.name, m.arg, m.color, if (modelSet.isNotEmpty()) modelSet == m.key else now == m.key) }
            }
            s.engine == "codex" -> {
                val vis = me.icall.klonidesk.Store.visibleModels("codex")
                val cxArr = meta?.optJSONArray("codexModels")
                val slugs = if (cxArr != null) (0 until cxArr.length()).map { cxArr.getJSONObject(it).optString("slug") } else emptyList()
                listOf("astra" to "Astra", "sol" to "Sol", "terra" to "Terra", "luna" to "Luna").mapNotNull { (k, nm) ->
                    val sl = slugs.filter { it.endsWith("-$k", true) }.maxByOrNull { Regex("(\\d+(?:\\.\\d+)?)").find(it)?.value?.toDoubleOrNull() ?: 0.0 }
                    val cur = if (modelSet.isNotEmpty()) modelSet == k else s.model.contains(k, true)
                    if (sl != null && (k in vis || cur)) TuneModelOpt(k, nm, sl, modelColor(sl), cur) else null
                }
            }
            else -> {
                val vis = me.icall.klonidesk.Store.visibleModels("claude")
                val a = meta?.optJSONArray("models")
                val rank = mapOf("fable" to 0, "opus" to 1, "sonnet" to 2, "haiku" to 3)
                if (a != null) List(a.length()) { i -> val o = a.getJSONObject(i); Triple(o.optString("key"), o.optString("name"), o.optString("id")) }
                    .sortedBy { rank[it.first.lowercase()] ?: 9 }
                    .filter { val cur = if (modelSet.isNotEmpty()) modelSet == it.first else s.model.contains(it.first, true); it.first.lowercase() in vis || cur }
                    .map { m ->
                        val cur = if (modelSet.isNotEmpty()) modelSet == m.first else s.model.contains(m.first, true)
                        TuneModelOpt(m.first, m.second.substringBefore(' '), m.third.ifBlank { m.first }, modelColor(m.first), cur)
                    } else emptyList()
            }
        }
        if (modelOpts.isNotEmpty()) {
            SubCard(modelTitle, "") {
                val cols = if (modelOpts.size == 3) 3 else 2
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    for (row in modelOpts.chunked(cols)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                            for (m in row) {
                                SegTile(m.label, m.active, m.color, Modifier.weight(1f), dot = null, tag = m.tag, compact = true) {
                                    modelSet = m.key; ctl(JSONObject().put("model", m.payload), "Modèle : " + m.label)
                                }
                            }
                        }
                    }
                }
            }
        }
        // ---- 2. Permissions retiree (demande 25/12 : toujours tout autorise) ----
        // ---- 3. Compte (Claude : lignes alignees + section separee « Passer via Google ») ----
        if (s.engine != "codex" && !s.agy && !s.opencode) {
            val l = accAll?.optJSONArray("list")
            val accounts = if (l != null) List(l.length()) { i -> val o = l.getJSONObject(i); Triple(o.optString("alias"), o.optJSONObject("d7")?.optInt("pct", -1) ?: -1, o.optBoolean("askFirst")) } else emptyList()
            val gl = accAll?.optJSONObject("google")?.optJSONArray("list")
            val gAccounts = if (gl != null) (0 until gl.length()).map { gl.getJSONObject(it) }.filter { !it.optBoolean("pending") }.map { o ->
                val clPct = o.optJSONObject("cl")?.optJSONObject("d7")?.optInt("pct", -1) ?: o.optJSONObject("cl")?.optJSONObject("h5")?.optInt("pct", -1) ?: -1
                o.optString("alias") to clPct
            } else emptyList()
            if (accounts.size > 1 || gAccounts.isNotEmpty()) SubCard("Compte", s.account) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (a in accounts) {
                        val on = s.account == a.first
                        Row(Modifier.fillMaxWidth().height(38.dp).clip(RoundedCornerShape(10.dp))
                            .background(if (on) Kc.clay.copy(alpha = 0.11f) else Kc.card)
                            .border(if (on) 1.5.dp else 1.dp, if (on) Kc.clay else Kc.line.copy(alpha = 0.75f), RoundedCornerShape(10.dp))
                            .clickable {
                                scope.launch { try { val r = Net.post("/api/session-account", JSONObject().put("id", s.id).put("account", a.first)); Toast.makeText(ctx, if (r.optBoolean("later")) "Compte " + a.first + " : pris à la fin du tour en cours" else "Compte " + a.first + " : au prochain message", Toast.LENGTH_SHORT).show() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
                            }.padding(horizontal = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                            if (on) Icon(Icons.Default.Check, null, tint = Kc.clay, modifier = Modifier.size(14.dp))
                            else Box(Modifier.size(7.dp).background(Kc.line, CircleShape))
                            Spacer(Modifier.width(7.dp))
                            Text(a.first, fontSize = 12.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.SemiBold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                            if (a.third) {
                                Icon(Icons.Default.Lock, null, tint = Kc.mute, modifier = Modifier.size(12.dp))
                                Spacer(Modifier.width(6.dp))
                            }
                            if (a.second >= 0) {
                                val pct = a.second.coerceIn(0, 100)
                                val bc = if (pct >= 90) Kc.err else if (pct >= 70) Kc.warn else Kc.clay
                                Box(Modifier.width(38.dp).height(4.dp).clip(RoundedCornerShape(999.dp)).background(Kc.line.copy(alpha = 0.75f))) {
                                    Box(Modifier.fillMaxWidth(pct / 100f).fillMaxHeight().clip(RoundedCornerShape(999.dp)).background(bc))
                                }
                                Spacer(Modifier.width(6.dp))
                                Text("$pct %", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (pct >= 90) Kc.err else Kc.mute, style = TnumStyle)
                            }
                        }
                    }
                    if (gAccounts.isNotEmpty()) {
                        Row(Modifier.fillMaxWidth().padding(top = 3.dp, bottom = 1.dp), verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(6.dp).background(Kc.gNeon, CircleShape))
                            Spacer(Modifier.width(6.dp))
                            Text("PASSER VIA GOOGLE", fontSize = 9.5.sp, letterSpacing = 0.8.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
                            Spacer(Modifier.width(6.dp))
                            HorizontalDivider(color = Kc.line.copy(alpha = 0.55f), modifier = Modifier.weight(1f))
                        }
                        for ((alias, pct) in gAccounts) {
                            val tgtModel = if (s.model.contains("sonnet", true)) "claude-sonnet-5-5-medium" else "claude-opus-5-5-medium"
                            Row(Modifier.fillMaxWidth().height(36.dp).clip(RoundedCornerShape(10.dp)).background(Kc.card).border(1.dp, Kc.gNeon.copy(alpha = 0.45f), RoundedCornerShape(10.dp))
                                .clickable { handoff("agy", tgtModel, "$alias (via Google)", alias) }.padding(horizontal = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.size(7.dp).background(Kc.gNeon, CircleShape))
                                Spacer(Modifier.width(7.dp))
                                Text(alias, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                if (pct >= 0) {
                                    Text("$pct %", fontSize = 11.sp, fontWeight = FontWeight.Medium, color = Kc.mute, style = TnumStyle)
                                    Spacer(Modifier.width(6.dp))
                                }
                                Icon(Icons.AutoMirrored.Filled.OpenInNew, null, tint = Kc.gNeon, modifier = Modifier.size(13.dp))
                            }
                        }
                    }
                }
            }
        }
        // ---- 4. Autre moteur (meme discussion ; Claude = nouvelle session) : grille symetrique 2 colonnes de tuiles relais ----
        run {
            val m = meta
            val cx = m?.optJSONArray("codexModels")
            val sol = if (cx != null) (0 until cx.length()).map { cx.getJSONObject(it).optString("slug") }.firstOrNull { it.endsWith("-sol") } else null
            val opts = buildList {
                if (s.engine == "codex") add(HandoffOpt("Claude", "Opus · nouvelle", Kc.opus) {
                    scope.launch { try { Sessions.op("/api/handoff", s.id, JSONObject().put("to", "opus")); Toast.makeText(ctx, "Nouvelle discussion sur Claude Opus (voir les sessions)", Toast.LENGTH_LONG).show() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
                })
                if (m?.optBoolean("opencode") == true && !s.opencode) add(HandoffOpt("OpenCode", "Neon", Color(0xFF8A5CC2)) { handoff("opencode", "google-ai-plan/gemini-4-neon", "OpenCode Neon") })
                if (m?.optBoolean("google") == true && !s.agy) add(HandoffOpt("Gemini", "Neon", Kc.gNeon) { handoff("agy", "gemini-4-neon-high", "Gemini Neon") })
                if (sol != null && (s.engine != "codex" || s.agy || s.opencode)) add(HandoffOpt("OpenAI", "Sol", Kc.codex) { handoff("codex", sol, "OpenAI Sol") })
            }
            if (opts.isNotEmpty()) SubCard("Continuer avec un autre moteur", if (opts.size > 1 || s.engine != "codex") "même discussion" else "") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (row in opts.chunked(2)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            for (o in row) {
                                Row(Modifier.weight(1f).height(44.dp).clip(RoundedCornerShape(10.dp)).background(Kc.card).border(1.dp, Kc.line.copy(alpha = 0.78f), RoundedCornerShape(10.dp))
                                    .clickable(onClick = o.onClick).padding(horizontal = 9.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Box(Modifier.size(8.dp).background(o.color, CircleShape))
                                    Spacer(Modifier.width(7.dp))
                                    Column(Modifier.weight(1f)) {
                                        Text(o.provider, fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text(o.model, fontSize = 10.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                    Icon(Icons.AutoMirrored.Filled.OpenInNew, null, tint = Kc.mute.copy(alpha = 0.75f), modifier = Modifier.size(13.dp))
                                }
                            }
                        }
                    }
                }
            }
        }
        // ---- 5. Reflexion : 2 lignes seulement (titre + mode actif en haut, curseur glissable en bas) ----
        val curModel = modelSet.ifBlank { s.model }
        if (s.agy && curModel.contains("orchestrator", true)) {
            SubCard("Réflexion", "auto") {
                Text("Gérée automatiquement par Orchestrator", fontSize = 11.5.sp, color = Kc.mute, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp))
            }
        } else {
            val effOpts = when {
                s.opencode ->
                    listOf("auto" to "Auto", "low" to "Légère", "medium" to "Moyenne", "high" to "Haute", "xhigh" to "Très haute")
                s.agy && (curModel.contains("carbon", true) || curModel.contains("claude", true) || curModel.endsWith("-g")) ->
                    listOf("low" to "Légère", "medium" to "Moyenne", "high" to "Haute")
                s.agy ->
                    listOf("low" to "Légère", "medium" to "Moyenne", "high" to "Haute", "xhigh" to "Très haute")
                s.engine == "codex" ->
                    listOf("auto" to "Auto", "low" to "Légère", "medium" to "Moyenne", "high" to "Haute", "xhigh" to "Très haute", "ultra" to "Ultra")
                else ->
                    listOf("auto" to "Auto", "low" to "Légère", "medium" to "Moyenne", "high" to "Haute", "xhigh" to "Très haute", "max" to "Max")
            }
            val curIdx = effOpts.indexOfFirst { it.first == effort }.let { if (it >= 0) it else 0 }
            var dragIdx by remember(s.id, effOpts.size, effort) { mutableStateOf(curIdx.toFloat()) }
            val activeEff = effOpts.getOrNull(Math.round(dragIdx).coerceIn(0, effOpts.lastIndex))?.second.orEmpty()
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.55f), RoundedCornerShape(14.dp)).padding(horizontal = 12.dp, vertical = 9.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("RÉFLEXION", fontSize = 10.sp, letterSpacing = 0.9.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.weight(1f))
                    Text(activeEff, fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Kc.clay, maxLines = 1)
                }
                Slider(
                    value = dragIdx,
                    onValueChange = { dragIdx = it },
                    onValueChangeFinished = {
                        val idx = Math.round(dragIdx).coerceIn(0, effOpts.lastIndex)
                        dragIdx = idx.toFloat()
                        val (v, l) = effOpts[idx]
                        if (v != effort) { effort = v; ctl(JSONObject().put("effort", v), "Réflexion : $l") }
                    },
                    valueRange = 0f..effOpts.lastIndex.coerceAtLeast(1).toFloat(),
                    steps = (effOpts.size - 2).coerceAtLeast(0),
                    colors = SliderDefaults.colors(
                        thumbColor = Kc.clay,
                        activeTrackColor = Kc.clay,
                        inactiveTrackColor = Kc.line,
                        activeTickColor = Color.White.copy(alpha = 0.7f),
                        inactiveTickColor = Kc.mute.copy(alpha = 0.4f),
                    ),
                    modifier = Modifier.fillMaxWidth().height(32.dp),
                )
            }
        }
        // ---- 6. Taille du texte : boutons A- / A+ larges et faciles a toucher ----
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.55f), RoundedCornerShape(14.dp)).padding(horizontal = 11.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(30.dp).clip(RoundedCornerShape(9.dp)).background(Kc.clay.copy(alpha = 0.11f)), contentAlignment = Alignment.Center) {
                Icon(Icons.Default.FormatSize, null, tint = Kc.clay, modifier = Modifier.size(16.dp))
            }
            Spacer(Modifier.width(9.dp))
            Column(Modifier.weight(1f)) {
                Text("TAILLE DU TEXTE", fontSize = 10.sp, letterSpacing = 0.9.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
                Text("ou pince le fil", fontSize = 10.5.sp, color = Kc.mute.copy(alpha = 0.8f))
            }
            Row(Modifier.height(44.dp).clip(RoundedCornerShape(999.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(999.dp)), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.width(56.dp).fillMaxHeight().clickable { me.icall.klonidesk.Store.textSize = me.icall.klonidesk.Store.textSize - 1 }, contentAlignment = Alignment.Center) {
                    Text("A−", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
                }
                Box(Modifier.width(1.dp).height(20.dp).background(Kc.line))
                Box(Modifier.width(42.dp).fillMaxHeight(), contentAlignment = Alignment.Center) {
                    Text(me.icall.klonidesk.Store.textSizeState.intValue.toString(), fontSize = 14.sp, fontWeight = FontWeight.ExtraBold, color = Kc.clay, style = TnumStyle)
                }
                Box(Modifier.width(1.dp).height(20.dp).background(Kc.line))
                Box(Modifier.width(56.dp).fillMaxHeight().clickable { me.icall.klonidesk.Store.textSize = me.icall.klonidesk.Store.textSize + 1 }, contentAlignment = Alignment.Center) {
                    Text("A+", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
                }
            }
        }
    }
}

@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
fun SessionTuneSheet(s: me.icall.klonidesk.SessionInfo, onDismiss: () -> Unit, onInfo: () -> Unit = {}) {
    val st = androidx.compose.material3.rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val status by androidx.compose.runtime.produceState<JSONObject?>(null, s.id) { value = try { Net.getJson("/api/status?id=" + s.id) } catch (e: Exception) { null } }
    val ocQuota by androidx.compose.runtime.produceState<JSONObject?>(null, s.id) {
        value = if (s.opencode) try { Net.getJson("/api/accounts").optJSONObject("opencode")?.optJSONObject("quota") } catch (e: Exception) { null } else null
    }
    val share by androidx.compose.runtime.produceState<Double?>(null, s.id) {
        value = try { val o = Net.getJson("/api/quota-share").optJSONObject("sessions")?.optJSONObject(s.id); if (o == null || o.isNull("pct")) null else o.optDouble("pct") } catch (e: Exception) { null }
    }
    androidx.compose.material3.ModalBottomSheet(onDismissRequest = onDismiss, sheetState = st, containerColor = Kc.card) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Column {
                Text(s.title, fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                val full = status?.optString("model").orEmpty()
                val cost = if (s.cost > 0) s.cost else (status?.optDouble("cost", 0.0) ?: 0.0)
                Text(listOf(full, if (cost > 0) String.format(java.util.Locale.US, if (cost < 0.05) "%.3f $" else "%.2f $", cost) else "", share?.let { p -> "≈ " + (if (p < 0.1) "< 0,1" else if (p < 10) String.format("%.1f", p).replace('.', ',') else p.toInt().toString()) + " % du quota" } ?: "").filter { it.isNotBlank() }.joinToString("  ·  "),
                    fontSize = 12.sp, color = Kc.mute, style = TnumStyle, modifier = Modifier.padding(top = 2.dp))
            }
            // jauges utiles en tuiles symetriques : contexte, 5 h, 7 j, Mois (OpenCode)
            val cx0 = status?.optJSONObject("ctx")
            val used = cx0?.optLong("used") ?: s.ctxUsed
            val win = cx0?.optLong("win") ?: s.ctxWin
            val h5 = status?.optJSONObject("h5")
            val d7 = status?.optJSONObject("d7")
            if (status != null) {
                @Composable fun SheetTile(mod: Modifier, content: @Composable () -> Unit) =
                    Box(mod.clip(RoundedCornerShape(14.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.6f), RoundedCornerShape(14.dp)).padding(horizontal = 6.dp, vertical = 9.dp), contentAlignment = Alignment.Center) { content() }
                val ctxRem = if (win > 0) (100 - (100 * used / win).toInt()).coerceIn(0, 100) else 100
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    SheetTile(Modifier.weight(1f)) { RingGauge(ctxRem, "Ctx libre", if (win > 0) "${(win - used).coerceAtLeast(0L) / 1000}k / ${win / 1000}k" else "complet", 58.dp, remaining = true) }
                    if (h5 != null) SheetTile(Modifier.weight(1f)) { RingGauge((100 - h5.optInt("pct")).coerceIn(0, 100), "5 h libre", resetOf(h5), 58.dp, remaining = true) }
                    if (d7 != null) SheetTile(Modifier.weight(1f)) { RingGauge((100 - d7.optInt("pct")).coerceIn(0, 100), "7 j libre", resetOf(d7), 58.dp, remaining = true) }
                    if (ocQuota != null && !ocQuota!!.isNull("pct")) {
                        val rem = Math.round(ocQuota!!.optDouble("remainingPct", (100 - ocQuota!!.optInt("pct")).toDouble())).toInt().coerceIn(0, 100)
                        SheetTile(Modifier.weight(1f)) { RingGauge(rem, "Mois libre", resetInSec(ocQuota!!.optLong("resetsAt")), 58.dp, remaining = true) }
                    }
                }
            }
            SessionTune(s)
            androidx.compose.material3.OutlinedButton(onClick = { onDismiss(); onInfo() }, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) { Text("Toutes les infos de la session") }
        }
    }
}

/** des travaux attendent vraiment le disque (meme seuil que l'alerte) */
private fun ioSaturated0(waiting: Int, pct: Int?) = waiting >= 2 && (pct ?: 0) >= 25
