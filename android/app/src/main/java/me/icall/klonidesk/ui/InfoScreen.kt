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
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Tag
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.icall.klonidesk.Net
import me.icall.klonidesk.Sessions
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** « dans 2 h 30 » / « dans 3 j (ven. 14:00) » : echeance d'une jauge, comme la page */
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
        if (right.isNotEmpty()) Text(right, fontSize = 10.5.sp, fontWeight = FontWeight.Medium, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.6f), RoundedCornerShape(999.dp)).padding(horizontal = 8.dp, vertical = 2.dp))
    }
}
/** Une section = une carte arrondie soignee avec transition douce sur les accordeons */
@Composable private fun Sec(content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 5.dp).clip(RoundedCornerShape(18.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(18.dp)).animateContentSize(tween(200)).padding(horizontal = 14.dp, vertical = 13.dp)) { content() }
}

/** Panneau de droite (comme le panneau d'infos de la page) : la session, les jauges rondes des comptes (en premier : visibles sans defiler), puis « ou on en est » (Haiku). */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun InfoPane(id: String?, onClosed: () -> Unit = {}) {
    var recap by remember { mutableStateOf<JSONObject?>(null) }
    var acc by remember { mutableStateOf<JSONObject?>(null) }
    var st by remember { mutableStateOf<JSONObject?>(null) }     // /api/status : contexte, 5 h, 7 j, modele, MCP
    var mem by remember { mutableStateOf<JSONObject?>(null) }    // /api/mem : RAM du serveur
    var chg by remember { mutableStateOf<org.json.JSONArray?>(null) } // /api/changes : fichiers modifies
    var renameDlg by remember { mutableStateOf(false) }
    var openAcc by remember { mutableStateOf<Pair<String, Boolean>?>(null) } // fiche d'un compte : (alias, codex)
    var closeArm by remember { mutableStateOf(false) }
    var viewFile by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    val list by Sessions.list.collectAsState()
    val s = list.firstOrNull { it.id == id }
    suspend fun load() {
        if (id != null) try { recap = Net.getJson("/api/recap?id=$id") } catch (e: Exception) { }
        try { acc = Net.getJson("/api/accounts") } catch (e: Exception) { }
        try { st = Net.getJson("/api/status" + if (id != null) "?id=$id" else "") } catch (e: Exception) { }
        try { mem = Net.getJson("/api/mem") } catch (e: Exception) { }
        if (id != null) try { chg = Net.getJson("/api/changes?id=$id").optJSONArray("files") } catch (e: Exception) { }
    }
    LaunchedEffect(id) { recap = null; st = null; chg = null; closeArm = false; while (true) { load(); delay(30_000) } }
    LaunchedEffect(closeArm) { if (closeArm) { delay(4000); closeArm = false } }

    Column(Modifier.fillMaxSize().background(Kc.bg).verticalScroll(rememberScrollState()).padding(top = 10.dp)) {
        // ---- Carte 1 : identite de la session (degrade discret du modele, statut, actions symetriques) ----
        val mc = if (s != null) modelColor(s.model) else Kc.clay
        Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 5.dp).clip(RoundedCornerShape(18.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(18.dp))) {
            Column(Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(mc.copy(alpha = if (Kc.dark) 0.16f else 0.10f), Color.Transparent))).padding(start = 14.dp, end = 14.dp, top = 13.dp, bottom = 10.dp)) {
                Text(s?.title ?: "Infos", fontSize = 15.5.sp, lineHeight = 20.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (s != null) {
                    Spacer(Modifier.height(7.dp))
                    // pastille d'etat vivante + modele + cout + part du quota
                    androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(5.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                        val stc = statusColor(s)
                        Row(Modifier.clip(RoundedCornerShape(999.dp)).background(stc.copy(alpha = 0.13f)).border(1.dp, stc.copy(alpha = 0.35f), RoundedCornerShape(999.dp)).padding(horizontal = 8.dp, vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                            if (s.busy) Spinner(10) else if (s.bgN > 0) BgRing(10) else Box(Modifier.size(7.dp).background(stc, CircleShape))
                            Spacer(Modifier.width(5.dp))
                            Text(statusLabel(s), fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (s.status == "waiting") Kc.err else if (s.goLabel.isNotEmpty() || s.canClose) Kc.ok else Kc.ink)
                        }
                        ModelBadge(s.model, s.agy)
                        val full = st?.optString("model").orEmpty()
                        if (full.isNotBlank()) Text(full, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink.copy(alpha = 0.85f))
                        val cost = if (s.cost > 0) s.cost else (st?.optDouble("cost", 0.0) ?: 0.0)
                        if (cost > 0) Text(String.format(java.util.Locale.US, if (cost < 0.05) "%.3f $" else "%.2f $", cost), fontSize = 11.sp, fontWeight = FontWeight.Medium, color = Kc.mute,
                            modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(Kc.bg).padding(horizontal = 6.dp, vertical = 2.dp))
                        val qs by androidx.compose.runtime.produceState<Double?>(null, id) {
                            value = try { val o = Net.getJson("/api/quota-share").optJSONObject("sessions")?.optJSONObject(id.orEmpty()); if (o == null || o.isNull("pct")) null else o.optDouble("pct") } catch (e: Exception) { null }
                        }
                        qs?.let { p -> Text("≈ " + (if (p < 0.1) "< 0,1" else if (p < 10) String.format("%.1f", p).replace('.', ',') else p.toInt().toString()) + " %", fontSize = 11.sp, color = Kc.mute) }
                        if (!s.opencode && !s.agy && s.engine != "codex") Text(if (s.rc) "Remote Control ✓" else "Remote Control", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = if (s.rc) Kc.ok else Kc.mute, modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (s.rc) Kc.ok.copy(alpha = 0.12f) else Kc.bg).border(1.dp, if (s.rc) Kc.ok else Kc.line, RoundedCornerShape(999.dp))
                            .clickable { scope.launch { try { Sessions.op("/api/rc", s.id, JSONObject().put("enabled", !s.rc)); Toast.makeText(ctx, if (s.rc) "Remote Control coupé" else "Remote Control allumé", Toast.LENGTH_SHORT).show() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } }.padding(horizontal = 7.dp, vertical = 2.dp))
                    }
                }
            }
            if (s != null) {
                Column(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    // 3 actions primaires en grille equilibree
                    val ready = (s.canClose || (s.empty && s.status != "waiting")) && !s.busy && s.bgN == 0
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                        @Composable fun PriBtn(icon: ImageVector, label: String, tint: Color, fill: Boolean, onClick: () -> Unit) =
                            Row(Modifier.weight(1f).height(34.dp).clip(RoundedCornerShape(10.dp)).background(if (fill) tint else tint.copy(alpha = 0.09f)).border(1.dp, if (fill) tint else tint.copy(alpha = 0.30f), RoundedCornerShape(10.dp)).clickable(onClick = onClick).padding(horizontal = 4.dp),
                                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
                                Icon(icon, null, tint = if (fill) Color.White else tint, modifier = Modifier.size(12.dp))
                                Spacer(Modifier.width(3.dp))
                                Text(label, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (fill) Color.White else tint, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        PriBtn(Icons.Default.Edit, "Renommer", Kc.ink.copy(alpha = 0.85f), false) { renameDlg = true }
                        PriBtn(Icons.Default.Schedule, if (s.later) "Réactiver" else "Plus tard", Kc.ink.copy(alpha = 0.85f), false) { scope.launch { try { Sessions.op("/api/later", s.id, JSONObject().put("on", !s.later)) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } }
                        PriBtn(Icons.Default.Close, if (closeArm) "Confirmer" else "Fermer", Kc.err, ready || closeArm) {
                            if (closeArm) scope.launch {
                                try { Sessions.op("/api/close", s.id); onClosed() }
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
                        } catch (e: Exception) { Toast.makeText(ctx, e.message ?: "erreur", Toast.LENGTH_SHORT).show() }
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
                                } catch (e: Exception) { Toast.makeText(ctx, "Partage : " + (e.message ?: "erreur"), Toast.LENGTH_LONG).show() }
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
        // ---- Carte 2 : jauges en tuiles individuelles (Contexte, RAM, 5 h, 7 j) ----
        if (s != null) {
            val cx0 = st?.optJSONObject("ctx")
            val used = cx0?.optLong("used") ?: s.ctxUsed
            val win = cx0?.optLong("win") ?: s.ctxWin
            val ctxPct = if (win > 0) (100 * used / win).toInt() else 0
            val m = mem; val tot = m?.optLong("totalMB") ?: 0L; val avail = m?.optLong("availMB") ?: 0L
            val ramPct = if (m != null && tot > 0) m.optInt("pct", (100 * (tot - avail) / tot).toInt()) else null
            // Repli direct sur /api/accounts si /api/status n'a pas encore rempli h5/d7 (ex: Gemini / Codex juste ouvert)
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
            val ocPct = if (ocQ != null && !ocQ.isNull("pct")) ocQ.optInt("pct") else null
            val ocSub = if (ocQ != null && ocPct != null) {
                val rst = resetInSec(ocQ.optLong("resetsAt"))
                val rem = Math.round(ocQ.optDouble("remainingPct", (100 - ocPct).toDouble()))
                rst.ifBlank { "$rem % libre" }
            } else ""
            fun win2(w: JSONObject?): Pair<Int?, String> = if (w == null) null to "" else w.optInt("pct") to resetOf(w)
            val h5 = win2(h5Obj); val d7 = win2(d7Obj)
            val showH5 = (!s.opencode && s.engine == "codex") || s.agy || h5.first != null
            val famLabel = when {
                s.opencode -> "OpenCode"
                s.agy -> if (s.model.contains("claude", true)) "Claude+GPT" else "Gemini"
                s.engine == "codex" -> "Codex"
                else -> ""
            }
            val rightBadge = listOf(acct, famLabel).filter { it.isNotBlank() }.joinToString(" · ")
            val ctxSub = if (win > 0) (used / 1000).toString() + "k / " + (win / 1000) + "k" else "nouvelle"
            val ramSub = if (m != null && tot > 0) String.format(java.util.Locale.US, "%.1f / %d Go", (tot - avail) / 1024.0, Math.round(tot / 1024.0)) else "mesure…"
            Sec {
                H5("Jauges", rightBadge, mc)
                @Composable fun Tile(mod: Modifier, content: @Composable () -> Unit) =
                    Box(mod.clip(RoundedCornerShape(14.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.65f), RoundedCornerShape(14.dp)).padding(horizontal = 6.dp, vertical = 10.dp), contentAlignment = Alignment.Center) { content() }
                if (showH5) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Tile(Modifier.weight(1f)) { RingGauge(ctxPct, "Contexte", ctxSub, 68.dp) }
                        Tile(Modifier.weight(1f)) { RingGauge(ramPct, "RAM", ramSub, 68.dp) }
                    }
                    Spacer(Modifier.height(8.dp))
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Tile(Modifier.weight(1f)) { RingGauge(h5.first, "5 h", h5.second.ifBlank { if (h5.first == null) "mesure…" else "" }, 68.dp) }
                        Tile(Modifier.weight(1f)) { RingGauge(d7.first, "7 j", d7.second.ifBlank { if (d7.first == null) "mesure…" else "" }, 68.dp) }
                    }
                } else if (s.opencode && ocPct != null) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Tile(Modifier.weight(1f)) { RingGauge(ctxPct, "Contexte", ctxSub, 62.dp) }
                        Tile(Modifier.weight(1f)) { RingGauge(ramPct, "RAM", ramSub, 62.dp) }
                        Tile(Modifier.weight(1f)) { RingGauge(ocPct, "Mois", ocSub, 62.dp) }
                    }
                } else if (s.opencode && d7.first == null) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Tile(Modifier.weight(1f)) { RingGauge(ctxPct, "Contexte", ctxSub, 74.dp) }
                        Tile(Modifier.weight(1f)) { RingGauge(ramPct, "RAM", ramSub, 74.dp) }
                    }
                } else {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Tile(Modifier.weight(1f)) { RingGauge(ctxPct, "Contexte", ctxSub, 62.dp) }
                        Tile(Modifier.weight(1f)) { RingGauge(ramPct, "RAM", ramSub, 62.dp) }
                        Tile(Modifier.weight(1f)) { RingGauge(d7.first, "7 j", d7.second.ifBlank { if (d7.first == null) "mesure…" else "" }, 62.dp) }
                    }
                }
                // RAM presque pleine : mettre au repos les sessions inactives qui gardent un processus
                val warn = m?.optInt("warn", 70) ?: 70
                if (ramPct != null && ramPct >= warn) {
                    Spacer(Modifier.height(9.dp))
                    Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Kc.claySoft).border(1.dp, Kc.clay.copy(alpha = 0.45f), RoundedCornerShape(10.dp)).clickable {
                        scope.launch {
                            val idle = list.filter { !it.later && it.status != "working" && it.status != "waiting" && (it.engine != "codex" || it.agy || it.opencode) && it.ramMB > 0 }
                            if (idle.isEmpty()) Toast.makeText(ctx, "Aucune session inactive avec un processus ouvert", Toast.LENGTH_SHORT).show()
                            else { var n = 0; for (x in idle) try { Sessions.op("/api/nap", x.id); n++ } catch (e: Exception) { }; Toast.makeText(ctx, "$n session(s) au repos (toujours dans « En cours »)", Toast.LENGTH_SHORT).show(); load() }
                        }
                    }.padding(horizontal = 12.dp, vertical = 8.dp), contentAlignment = Alignment.Center) {
                        Text("Libérer la RAM (sessions inactives au repos)", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Kc.clay)
                    }
                }
            }
        }
        if (s != null) Sec { H5("Réglages de la session"); SessionTune(s) }
        openAcc?.let { (al, isCx) ->
            val src = if (isCx) acc?.optJSONObject("codex") else acc
            val arr = src?.optJSONArray("list")
            val x = arr?.let { l -> (0 until l.length()).map { l.getJSONObject(it) }.firstOrNull { it.optString("alias") == al } }
            if (x != null) AccountDetail(x, isCx, al == src?.optString("active"), if (isCx) Kc.codex else Kc.clay,
                use = { scope.launch { try { Net.post("/api/account", JSONObject().put("op", if (isCx) "cx-use" else "use").put("alias", al)); load() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } },
                reload = { scope.launch { load() } }, close = { openAcc = null })
        }
        if (id != null) Sec {
            H5("Où on en est")
            val r = recap
            val ou = r?.optString("ou").orEmpty()
            if (r == null) Text("Chargement…", color = Kc.mute, fontSize = 12.sp)
            else if (ou.isBlank()) Text("Le résumé arrive après le premier tour (Haiku).", color = Kc.mute, fontSize = 12.5.sp)
            else Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                for (part in ou.split(Regex("(?=(But|Fait|Reste) ?:)")).map { it.trim() }.filter { it.isNotEmpty() }) {
                    val k = Regex("^(But|Fait|Reste) ?:").find(part)?.groupValues?.get(1)
                    val kc = when (k) { "Fait" -> Kc.ok; "Reste" -> Kc.clay; else -> Kc.ink }
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                        if (k != null) Box(Modifier.padding(top = 1.dp).width(44.dp).clip(RoundedCornerShape(6.dp)).background(if (k == "But") Kc.code else kc.copy(alpha = 0.14f)).padding(vertical = 2.dp), contentAlignment = Alignment.Center) {
                            Text(k, fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = kc, maxLines = 1)
                        }
                        if (k != null) Spacer(Modifier.width(8.dp))
                        Text(if (k != null) part.substringAfter(':').trim() else part, fontSize = 12.5.sp, lineHeight = 18.sp, color = Kc.ink, modifier = Modifier.weight(1f))
                    }
                }
            }
            val stSteps = r?.optJSONArray("steps")
            if (stSteps != null && stSteps.length() > 0) {
                Spacer(Modifier.height(14.dp)); H5("Étapes", stSteps.length().toString())
                var allSt by remember(id) { mutableStateOf(false) }
                val lim = if (allSt) 25 else 4
                val stop = maxOf(0, stSteps.length() - lim)
                for (i in stSteps.length() - 1 downTo stop) {
                    val latest = i == stSteps.length() - 1
                    Row(Modifier.fillMaxWidth().padding(bottom = if (latest) 8.dp else 5.dp), verticalAlignment = Alignment.Top) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.width(14.dp)) {
                            Box(Modifier.padding(top = 6.dp).size(if (latest) 8.dp else 6.dp).background(if (latest) Kc.clay else Kc.line, CircleShape))
                            if (i > stop) Box(Modifier.padding(top = 2.dp).width(1.5.dp).height(18.dp).background(Kc.line.copy(alpha = 0.7f)))
                        }
                        Spacer(Modifier.width(8.dp))
                        val tx = stSteps.getJSONObject(i).optString("etape")
                        if (latest) Text(tx, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Medium, color = Kc.ink,
                            modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.6f), RoundedCornerShape(10.dp)).padding(horizontal = 9.dp, vertical = 6.dp))
                        else Text(tx, fontSize = 12.sp, lineHeight = 17.sp, color = Kc.mute, modifier = Modifier.weight(1f).padding(top = 1.dp))
                    }
                }
                if (stSteps.length() > 4) Box(Modifier.fillMaxWidth().padding(top = 4.dp), contentAlignment = Alignment.Center) {
                    Text(if (allSt) "Réduire" else "Voir les " + (minOf(stSteps.length(), 25) - 4) + " étapes précédentes", fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.clay,
                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).clickable { allSt = !allSt }.padding(horizontal = 12.dp, vertical = 5.dp))
                }
            }
        }
        // fichiers modifies par la session (git) : icone, nom monospace, chemin discret
        val files = chg
        if (files != null && files.length() > 0) Sec {
            H5("Fichiers modifiés", files.length().toString())
            val maxF = minOf(files.length(), 40)
            for (i in 0 until maxF) {
                val f = files.optJSONObject(i) ?: continue
                val p = f.optString("file").replace('\\', '/'); val k = p.lastIndexOf('/')
                val full = if (p.startsWith("/") || p.getOrNull(1) == ':') p else (s?.cwd.orEmpty().replace('\\', '/').trimEnd('/') + "/" + p)
                val canView = viewable(full)
                if (i > 0) HorizontalDivider(color = Kc.line.copy(alpha = 0.45f), modifier = Modifier.padding(vertical = 3.dp))
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable(enabled = canView) { viewFile = full }.padding(vertical = 4.dp, horizontal = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Description, null, tint = if (canView) Kc.clay else Kc.mute, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(8.dp))
                    Column(Modifier.weight(1f)) {
                        Text(p.substring(k + 1), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.Monospace, color = if (canView) Kc.ink else Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        val sub = (if (k > 0) p.substring(0, k) else "") + (if (f.optString("note").isNotBlank()) "  ·  " + f.optString("note") else if (f.optBoolean("clean")) "  ·  commité" else "")
                        if (sub.isNotBlank()) Text(sub, fontSize = 10.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
        // demande initiale (1er message de la session, d'apres le fil)
        val first = recap?.optJSONArray("steps")?.optJSONObject(0)?.optString("user").orEmpty()
        if (first.isNotBlank()) Sec {
            var open by remember(id) { mutableStateOf(false) }
            H5("Demande initiale")
            Text(if (open) first.take(3000) else first.take(220), fontSize = 12.5.sp, color = Kc.ink, modifier = Modifier.clickable { open = !open })
        }
        // outils connectes (MCP)
        val mcp = st?.optJSONArray("mcp")
        if (mcp != null && mcp.length() > 0) Sec {
            H5("Outils connectés (MCP)")
            androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for (i in 0 until mcp.length()) {
                    val x = mcp.optJSONObject(i) ?: continue
                    Row(Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.7f), RoundedCornerShape(999.dp)).padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(6.dp).background(if (x.optBoolean("ok")) Kc.ok else Kc.err, CircleShape)); Spacer(Modifier.width(5.dp))
                        Text(x.optString("name"), fontSize = 11.sp, fontWeight = FontWeight.Medium, color = Kc.ink)
                    }
                }
            }
        }
        // Comptes : Claude, Google, puis Codex en dessous, cartes COMPACTES (08/12)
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
            Row(Modifier.fillMaxWidth().clickable { accOpen = !accOpen }.padding(bottom = if (accOpen) 8.dp else 0.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.width(3.dp).height(11.dp).clip(RoundedCornerShape(2.dp)).background(Kc.clay))
                Spacer(Modifier.width(7.dp))
                Text("COMPTES", fontSize = 10.5.sp, letterSpacing = 1.sp, color = Kc.mute, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                Text(if (accOpen) "▾" else "▸ " + activeLbl, fontSize = 10.5.sp, fontWeight = FontWeight.Medium, color = Kc.mute,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.6f), RoundedCornerShape(999.dp)).padding(horizontal = 8.dp, vertical = 2.dp))
            }
            if (accOpen) {
            H5("Comptes Claude")
            val a = acc
            val l = a?.optJSONArray("list")
            if (a == null || l == null) Text("Chargement…", color = Kc.mute, fontSize = 12.sp)
            else for (i in 0 until l.length()) {
                val x = l.getJSONObject(i); val alias = x.optString("alias")
                AccRow(x, alias == a.optString("active"), Kc.clay, x.optString("email"), false, open = { openAcc = alias to false }) {
                    scope.launch { try { Net.post("/api/account", JSONObject().put("op", "use").put("alias", alias)); load() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
                }
            }
            if (gg != null && gg.optBoolean("available") && gl != null && gl.length() > 0) {
                Spacer(Modifier.height(8.dp)); H5("Comptes Google (Gemini / Claude)")
                for (i in 0 until gl.length()) {
                    val x = gl.getJSONObject(i); val alias = x.optString("alias")
                    GoogleAccRow(x, alias == gg.optString("active")) {
                        scope.launch { try { Net.post("/api/account", JSONObject().put("op", "gg-use").put("alias", alias)); load() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
                    }
                }
            }
            if (cx != null && cx.optBoolean("available") && cl != null && cl.length() > 0) {
                Spacer(Modifier.height(8.dp)); H5("Comptes Codex")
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
                Spacer(Modifier.height(8.dp)); H5("OpenCode (Google AI Ultra)", "", oCol)
                Column(Modifier.fillMaxWidth().padding(bottom = 6.dp).clip(RoundedCornerShape(12.dp)).background(if (oc.optBoolean("ultra")) oCol.copy(alpha = 0.10f) else Kc.bg)
                    .border(if (oc.optBoolean("ultra")) 1.5.dp else 1.dp, if (oc.optBoolean("ultra")) oCol else Kc.line, RoundedCornerShape(12.dp)).padding(horizontal = 12.dp, vertical = 8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(if (oc.optBoolean("ultra")) "Google AI Ultra" else "OpenCode gratuit", fontWeight = FontWeight.Bold, fontSize = 13.5.sp, color = Kc.ink)
                            if (oc.optString("email").isNotBlank()) Text(oc.optString("email"), fontSize = 10.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        if (oc.optBoolean("ultra")) Text("ACTIF", fontSize = 10.sp, letterSpacing = 1.sp, fontWeight = FontWeight.Bold, color = oCol)
                    }
                    if (oq != null && !oq.isNull("pct")) {
                        val p = oq.optInt("pct").coerceIn(0, 100)
                        val exact = oq.optDouble("pctExact", p.toDouble())
                        val pStr = String.format(java.util.Locale.FRENCH, "%.1f", exact).removeSuffix(",0") + " %"
                        val rst = resetInSec(oq.optLong("resetsAt"))
                        Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text("Mois", fontSize = 10.sp, color = Kc.mute, modifier = Modifier.width(30.dp))
                            Box(Modifier.weight(1f).height(5.dp).clip(RoundedCornerShape(3.dp)).background(Kc.line)) {
                                Box(Modifier.fillMaxWidth(p / 100f).fillMaxHeight().background(if (p >= 90) Kc.err else if (p >= 70) Kc.warn else oCol))
                            }
                            Text(pStr + if (rst.isNotBlank()) " · $rst" else "", fontSize = 10.sp, color = Kc.ink, modifier = Modifier.padding(start = 7.dp))
                        }
                    }
                }
            }
            }
        }
        Spacer(Modifier.height(24.dp))
    }
    viewFile?.let { f -> FileViewer(f) { viewFile = null } }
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


/** Carte de compte compacte : nom + detail a gauche, « actif » / « Utiliser », deux petites jauges a droite */
@Composable
internal fun AccRow(x: JSONObject, on: Boolean, color: androidx.compose.ui.graphics.Color, detail: String, codex: Boolean, open: () -> Unit = {}, use: () -> Unit) {
    val h5 = x.optJSONObject("h5"); val d7 = x.optJSONObject("d7")
    // 04/12 : ligne compacte (nom, detail, barre fine + « 34 % · dans 6 j ») au lieu de deux grosses jauges rondes : moins brouillon
    Column(Modifier.fillMaxWidth().padding(bottom = 6.dp).clip(RoundedCornerShape(12.dp)).background(if (on) color.copy(alpha = 0.10f) else Kc.bg)
        .border(if (on) 1.5.dp else 1.dp, if (on) color else Kc.line, RoundedCornerShape(12.dp)).clickable { open() }.padding(horizontal = 12.dp, vertical = 8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(x.optString("alias"), fontWeight = FontWeight.Bold, fontSize = 14.sp, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (detail.isNotBlank()) Text(detail, fontSize = 10.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (on) Text("ACTIF", fontSize = 10.sp, letterSpacing = 1.sp, fontWeight = FontWeight.Bold, color = color)
            else if (!x.optBoolean("pending")) Text("Utiliser", fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = color,
                modifier = Modifier.clip(RoundedCornerShape(999.dp)).border(1.dp, color, RoundedCornerShape(999.dp)).clickable { use() }.padding(horizontal = 10.dp, vertical = 3.dp))
        }
        @Composable fun Bar(w: JSONObject?, lbl: String) {
            if (w == null) return
            val pct = w.optInt("pct").coerceIn(0, 100)
            Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(lbl, fontSize = 10.sp, color = Kc.mute, modifier = Modifier.width(26.dp))
                Box(Modifier.weight(1f).height(5.dp).clip(RoundedCornerShape(3.dp)).background(Kc.line)) {
                    Box(Modifier.fillMaxWidth(pct / 100f).fillMaxHeight().background(if (pct >= 90) Kc.err else if (pct >= 70) Kc.warn else color))
                }
                Text("$pct %" + resetOf(w).let { if (it.isNotBlank()) " · $it" else "" }, fontSize = 10.5.sp, color = Kc.ink, modifier = Modifier.padding(start = 8.dp))
            }
        }
        // Claude n'a plus de fenetre de 5 h (04/12) ; Codex seulement s'il en a une
        if (codex) Bar(h5, "5 h")
        Bar(d7, "7 j")
    }
}

/** Carte de compte Google (Gemini + Claude/GPT, 5 h et 7 j) */
@Composable
internal fun GoogleAccRow(x: JSONObject, on: Boolean, use: () -> Unit) {
    val col = Kc.gNeon
    val detail = listOf(x.optString("plan"), x.optString("email")).filter { it.isNotBlank() }.joinToString(" · ")
    val gem = x.optJSONObject("gem"); val cl = x.optJSONObject("cl")
    Column(Modifier.fillMaxWidth().padding(bottom = 6.dp).clip(RoundedCornerShape(12.dp)).background(if (on) col.copy(alpha = 0.10f) else Kc.bg)
        .border(if (on) 1.5.dp else 1.dp, if (on) col else Kc.line, RoundedCornerShape(12.dp)).padding(horizontal = 12.dp, vertical = 8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(x.optString("alias"), fontWeight = FontWeight.Bold, fontSize = 14.sp, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (detail.isNotBlank()) Text(detail, fontSize = 10.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (on) Text("ACTIF", fontSize = 10.sp, letterSpacing = 1.sp, fontWeight = FontWeight.Bold, color = col)
            else if (!x.optBoolean("pending")) Text("Utiliser", fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = col,
                modifier = Modifier.clip(RoundedCornerShape(999.dp)).border(1.dp, col, RoundedCornerShape(999.dp)).clickable { use() }.padding(horizontal = 10.dp, vertical = 3.dp))
        }
        @Composable fun Bar(w: JSONObject?, lbl: String, c: androidx.compose.ui.graphics.Color) {
            if (w == null) return
            val pct = w.optInt("pct").coerceIn(0, 100)
            Row(Modifier.fillMaxWidth().padding(top = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(lbl, fontSize = 10.sp, color = Kc.mute, modifier = Modifier.width(68.dp), maxLines = 1)
                Box(Modifier.weight(1f).height(5.dp).clip(RoundedCornerShape(3.dp)).background(Kc.line)) {
                    Box(Modifier.fillMaxWidth(pct / 100f).fillMaxHeight().background(if (pct >= 90) Kc.err else if (pct >= 70) Kc.warn else c))
                }
                Text("$pct %" + resetOf(w).let { if (it.isNotBlank()) " · $it" else "" }, fontSize = 10.sp, color = Kc.ink, modifier = Modifier.padding(start = 7.dp))
            }
        }
        Bar(gem?.optJSONObject("h5"), "Gemini 5 h", Kc.gNeon)
        Bar(gem?.optJSONObject("d7"), "Gemini 7 j", Kc.gNeon)
        Bar(cl?.optJSONObject("h5"), "Claude 5 h", Kc.opus)
        Bar(cl?.optJSONObject("d7"), "Claude 7 j", Kc.opus)
    }
}

/**
 * Reglages d'UNE session (25/11 + 08/12 Google/Codex/Permissions) : modele du plus puissant a gauche, permissions (Claude + Google),
 * compte (avec passage « via Google »), reflexion adaptee au modele, taille du texte.
 */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun SessionTune(s: me.icall.klonidesk.SessionInfo) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    @Composable fun Opt(label: String, on: Boolean, c: Color = Kc.clay, dot: Color? = null, onClick: () -> Unit) =
        Row(Modifier.clip(RoundedCornerShape(999.dp)).background(if (on) c else Kc.card).border(1.dp, if (on) c else Kc.line.copy(alpha = 0.8f), RoundedCornerShape(999.dp)).clickable(onClick = onClick).padding(horizontal = 11.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            if (dot != null && !on) Box(Modifier.size(7.dp).background(dot, CircleShape))
            Text(label, fontSize = 12.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Medium, color = if (on) Color.White else Kc.ink, maxLines = 1)
        }
    @Composable fun Lbl(t: String) = Text(t.uppercase(), fontSize = 10.sp, letterSpacing = 0.9.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.padding(bottom = 7.dp))
    @Composable fun Block(label: String, content: @Composable () -> Unit) = Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.55f), RoundedCornerShape(14.dp)).padding(horizontal = 11.dp, vertical = 10.dp)) {
        Lbl(label)
        androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { content() }
    }
    var effort by remember(s.id, s.effort) { mutableStateOf(s.effort) }
    var modelSet by remember(s.id, s.model) { mutableStateOf("") }
    var modeSet by remember(s.id, s.mode) { mutableStateOf(s.mode) }
    val meta by androidx.compose.runtime.produceState<JSONObject?>(null) { value = try { Net.getJson("/api/meta") } catch (e: Exception) { null } }
    val accAll by androidx.compose.runtime.produceState<JSONObject?>(null) { value = try { Net.getJson("/api/accounts") } catch (e: Exception) { null } }
    fun ctl(o: JSONObject, ok: String) = scope.launch { try { Sessions.op("/api/control", s.id, o); Toast.makeText(ctx, ok, Toast.LENGTH_SHORT).show() } catch (e: Exception) { Toast.makeText(ctx, e.message ?: "erreur", Toast.LENGTH_SHORT).show() } }
    fun handoff(engine: String, model: String, label: String, account: String? = null) = scope.launch {
        try {
            val txt = try { Net.getJson("/api/session-text?id=" + s.id).optString("text") } catch (e: Exception) { "" }
            val body = JSONObject().put("engine", engine).put("model", model).put("cwd", s.cwd)
            if (!account.isNullOrBlank()) body.put("account", account)
            val r = Net.post("/api/new", body)
            val nid = r.optString("id")
            if (nid.isNotBlank() && txt.isNotBlank()) Net.post("/api/send", JSONObject().put("id", nid).put("text", "Je reprends avec toi une discussion commencée avec un autre modèle (« " + s.title + " »). Voici la conversation jusqu'ici. Lis-la, résume en deux lignes où on en est et attends ma demande, sans rien modifier.\n\n" + txt.takeLast(60000)))
            Toast.makeText(ctx, "Nouvelle discussion sur $label (voir la liste des sessions)", Toast.LENGTH_LONG).show()
        } catch (e: Exception) { Toast.makeText(ctx, e.message ?: "erreur", Toast.LENGTH_LONG).show() }
    }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        // ---- Modele (toujours le plus puissant a gauche) ----
        if (s.opencode) {
            val ocArr = meta?.optJSONArray("opencodeModels")
            val ocModels = if (ocArr != null) (0 until ocArr.length()).map { i ->
                val o = ocArr.getJSONObject(i)
                val mid = o.optString("id")
                val lbl = o.optString("label").ifBlank { mid.substringAfterLast('/') }
                Triple(mid, lbl, o.optBoolean("isFree"))
            } else emptyList()
            if (ocModels.isNotEmpty()) Block("Modèle OpenCode") {
                for (m in ocModels) {
                    val cur = if (modelSet.isNotEmpty()) modelSet == m.first else s.model.equals(m.first, true)
                    val col = modelColor(m.first)
                    Opt(m.second, cur, col, dot = col) { modelSet = m.first; ctl(JSONObject().put("model", m.first), "Modèle : " + m.second) }
                }
            }
        } else if (s.agy) {
            val isClG = s.model.contains("claude", true)
            val gModels = if (isClG) listOf(
                Triple("opus-g", "Opus G", "claude-opus-5-5-medium"),
                Triple("sonnet-g", "Sonnet G", "claude-sonnet-5-5-medium"),
            ) else listOf(
                Triple("neon", "Neon", "gemini-4-neon-high"),
                Triple("carbon", "Carbon", "gemini-3-carbon-high"),
                Triple("orchestrator", "Orchestrator", "gemini-orchestrator"),
                Triple("hydrogen", "Hydrogen", "gemini-4-hydrogen-medium"),
            )
            Block("Modèle") {
                for (m in gModels) {
                    val cur = if (modelSet.isNotEmpty()) modelSet == m.first else s.model.contains(m.first.removeSuffix("-g"), true)
                    val col = modelColor(m.third)
                    Opt(m.second, cur, col, dot = col) { modelSet = m.first; ctl(JSONObject().put("model", m.third), "Modèle : " + m.second) }
                }
            }
        } else if (s.engine == "codex") {
            val cxArr = meta?.optJSONArray("codexModels")
            val slugs = if (cxArr != null) (0 until cxArr.length()).map { cxArr.getJSONObject(it).optString("slug") } else emptyList()
            val fams = listOf("astra" to "Astra", "sol" to "Sol", "terra" to "Terra", "luna" to "Luna").mapNotNull { (k, nm) ->
                val sl = slugs.filter { it.endsWith("-$k", true) }.maxByOrNull { Regex("(\\d+(?:\\.\\d+)?)").find(it)?.value?.toDoubleOrNull() ?: 0.0 }
                if (sl != null) Triple(k, nm, sl) else null
            }
            if (fams.isNotEmpty()) Block("Modèle") {
                for (m in fams) {
                    val cur = if (modelSet.isNotEmpty()) modelSet == m.first else s.model.contains(m.first, true)
                    val col = modelColor(m.third)
                    Opt(m.second, cur, col, dot = col) { modelSet = m.first; ctl(JSONObject().put("model", m.third), "Modèle : " + m.second) }
                }
            }
        } else {
            val a = meta?.optJSONArray("models")
            val rank = mapOf("fable" to 0, "opus" to 1, "sonnet" to 2, "haiku" to 3)
            val models = if (a != null) List(a.length()) { i -> val o = a.getJSONObject(i); Triple(o.optString("key"), o.optString("name"), o.optString("id")) }
                .sortedBy { rank[it.first.lowercase()] ?: 9 } else emptyList()
            if (models.isNotEmpty()) Block("Modèle") {
                for (m in models) {
                    val col = modelColor(m.first)
                    Opt(m.second.substringBefore(' '), if (modelSet.isNotEmpty()) modelSet == m.first else s.model.contains(m.first, true), col, dot = col) { modelSet = m.first; ctl(JSONObject().put("model", m.third.ifBlank { m.first }), "Modèle : " + m.second) }
                }
            }
        }
        // ---- Permissions (Claude + Google ACP + OpenCode ACP) ----
        if (s.engine != "codex" || s.agy || s.opencode) {
            Block("Permissions") {
                for ((k, lbl) in listOf(
                    "bypassPermissions" to "⚡ Tout autoriser",
                    "acceptEdits" to "✎ Modifs auto",
                    "auto" to "◐ Auto",
                    "default" to "❓ Demander",
                    "plan" to "▤ Plan",
                )) Opt(lbl, modeSet == k, if (k == "bypassPermissions") Kc.ok else Kc.clay) {
                    modeSet = k; ctl(JSONObject().put("mode", k), "Permissions : $lbl")
                }
            }
        }
        // ---- Compte (Claude : comptes Anthropic + passage en 1 clic « via Google ») ----
        if (s.engine != "codex") {
            val l = accAll?.optJSONArray("list")
            val accounts = if (l != null) List(l.length()) { i -> val o = l.getJSONObject(i); Triple(o.optString("alias"), o.optJSONObject("d7")?.optInt("pct", -1) ?: -1, o.optBoolean("askFirst")) } else emptyList()
            val gl = accAll?.optJSONObject("google")?.optJSONArray("list")
            val gAccounts = if (gl != null) (0 until gl.length()).map { gl.getJSONObject(it) }.filter { !it.optBoolean("pending") }.map { o ->
                val clPct = o.optJSONObject("cl")?.optJSONObject("d7")?.optInt("pct", -1) ?: o.optJSONObject("cl")?.optJSONObject("h5")?.optInt("pct", -1) ?: -1
                o.optString("alias") to clPct
            } else emptyList()
            if (accounts.size > 1 || gAccounts.isNotEmpty()) Block("Compte") {
                for (a in accounts) Opt(a.first + (if (a.second >= 0) " " + a.second + " %" else "") + (if (a.third) " 🔒" else ""), s.account == a.first) {
                    scope.launch { try { val r = Net.post("/api/session-account", JSONObject().put("id", s.id).put("account", a.first)); Toast.makeText(ctx, if (r.optBoolean("later")) "Compte " + a.first + " : pris à la fin du tour en cours" else "Compte " + a.first + " : au prochain message", Toast.LENGTH_SHORT).show() } catch (e: Exception) { Toast.makeText(ctx, e.message ?: "erreur", Toast.LENGTH_LONG).show() } }
                }
                for ((alias, pct) in gAccounts) {
                    val tgtModel = if (s.model.contains("sonnet", true)) "claude-sonnet-5-5-medium" else "claude-opus-5-5-medium"
                    Opt(alias + " · via Google" + (if (pct >= 0) " $pct %" else ""), false, Kc.gNeon) {
                        handoff("agy", tgtModel, "$alias (via Google)", alias)
                    }
                }
            }
        }
        // ---- Continuer chez un autre fournisseur ----
        run {
            val m = meta
            val cx = m?.optJSONArray("codexModels")
            val sol = if (cx != null) (0 until cx.length()).map { cx.getJSONObject(it).optString("slug") }.firstOrNull { it.endsWith("-sol") } else null
            val canClaude = s.engine == "codex"
            val canCodex = sol != null && (s.engine != "codex" || s.agy || s.opencode)
            val canGoogle = m?.optBoolean("google") == true && !s.agy
            val canOc = m?.optBoolean("opencode") == true && !s.opencode
            if (canClaude || canCodex || canGoogle || canOc) Block("Continuer ailleurs") {
                if (canClaude) Opt("Claude · Opus", false, Kc.opus) {
                    scope.launch { try { Sessions.op("/api/handoff", s.id, JSONObject().put("to", "opus")); Toast.makeText(ctx, "Nouvelle discussion sur Claude Opus (voir les sessions)", Toast.LENGTH_LONG).show() } catch (e: Exception) { Toast.makeText(ctx, e.message ?: "erreur", Toast.LENGTH_LONG).show() } }
                }
                if (canOc) Opt("OpenCode · Neon", false, Color(0xFF8A5CC2), dot = Color(0xFF8A5CC2)) { handoff("opencode", "google-ai-plan/gemini-4-neon", "OpenCode Neon") }
                if (canGoogle) Opt("Gemini · Neon", false, Kc.gNeon, dot = Kc.gNeon) { handoff("agy", "gemini-4-neon-high", "Gemini Neon") }
                if (canCodex && sol != null) Opt("OpenAI · Sol", false, Kc.codex, dot = Kc.codex) { handoff("codex", sol, "OpenAI Sol") }
            }
        }
        // ---- Reflexion (adaptee au modele) ----
        val curModel = modelSet.ifBlank { s.model }
        if (s.agy && curModel.contains("orchestrator", true)) {
            Block("Réflexion") { Text("Gérée automatiquement par Orchestrator", fontSize = 12.sp, color = Kc.mute) }
        } else {
            val effOpts = when {
                s.opencode ->
                    listOf("auto" to "Auto", "low" to "Légère", "medium" to "Moyenne", "high" to "Haute", "xhigh" to "Très haute")
                s.agy && (curModel.contains("carbon", true) || curModel.contains("claude", true)) ->
                    listOf("low" to "Légère", "medium" to "Moyenne", "high" to "Haute")
                s.agy ->
                    listOf("low" to "Légère", "medium" to "Moyenne", "high" to "Haute", "xhigh" to "Très haute")
                s.engine == "codex" ->
                    listOf("auto" to "Auto", "low" to "Légère", "medium" to "Moyenne", "high" to "Haute", "xhigh" to "Très haute", "ultra" to "Ultra")
                else ->
                    listOf("auto" to "Auto", "low" to "Légère", "medium" to "Moyenne", "high" to "Haute", "xhigh" to "Très haute", "max" to "Max")
            }
            Block("Réflexion") {
                for ((v, l) in effOpts) Opt(l, effort == v) { effort = v; ctl(JSONObject().put("effort", v), "Réflexion : $l") }
            }
        }
        // controle de texte compact en une seule ligne (capsule segmentee A- | 14 | A+)
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.55f), RoundedCornerShape(14.dp)).padding(horizontal = 11.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("TEXTE", fontSize = 10.sp, letterSpacing = 0.9.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
                Text("ou pince le fil", fontSize = 10.5.sp, color = Kc.mute.copy(alpha = 0.8f))
            }
            Row(Modifier.height(32.dp).clip(RoundedCornerShape(999.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(999.dp)), verticalAlignment = Alignment.CenterVertically) {
                Text("A−", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.clickable { me.icall.klonidesk.Store.textSize = me.icall.klonidesk.Store.textSize - 1 }.padding(horizontal = 11.dp, vertical = 6.dp))
                Box(Modifier.width(1.dp).height(16.dp).background(Kc.line))
                Text(me.icall.klonidesk.Store.textSizeState.intValue.toString(), fontSize = 12.5.sp, fontWeight = FontWeight.ExtraBold, color = Kc.clay, modifier = Modifier.padding(horizontal = 10.dp))
                Box(Modifier.width(1.dp).height(16.dp).background(Kc.line))
                Text("A+", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.clickable { me.icall.klonidesk.Store.textSize = me.icall.klonidesk.Store.textSize + 1 }.padding(horizontal = 11.dp, vertical = 6.dp))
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
                    fontSize = 12.sp, color = Kc.mute, modifier = Modifier.padding(top = 2.dp))
            }
            // jauges utiles d'un coup d'oeil : contexte, 5 h (Gemini / Codex), 7 j (Claude / Gemini / Codex), Mois (OpenCode)
            val cx0 = status?.optJSONObject("ctx")
            val used = cx0?.optLong("used") ?: s.ctxUsed
            val win = cx0?.optLong("win") ?: s.ctxWin
            val h5 = status?.optJSONObject("h5")
            val d7 = status?.optJSONObject("d7")
            if (status != null) Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.bg).padding(vertical = 10.dp), horizontalArrangement = Arrangement.SpaceEvenly) {
                RingGauge(if (win > 0) (100 * used / win).toInt() else 0, "Contexte", if (win > 0) (used / 1000).toString() + "k / " + (win / 1000) + "k" else "nouvelle", 60.dp)
                if (h5 != null) RingGauge(h5.optInt("pct"), "5 h", resetOf(h5), 60.dp)
                if (d7 != null) RingGauge(d7.optInt("pct"), "7 j", resetOf(d7), 60.dp)
                if (ocQuota != null && !ocQuota!!.isNull("pct")) RingGauge(ocQuota!!.optInt("pct"), "Mois", resetInSec(ocQuota!!.optLong("resetsAt")), 60.dp)
            }
            SessionTune(s)
            androidx.compose.material3.OutlinedButton(onClick = { onDismiss(); onInfo() }, modifier = Modifier.fillMaxWidth()) { Text("Toutes les infos de la session") }
        }
    }
}
