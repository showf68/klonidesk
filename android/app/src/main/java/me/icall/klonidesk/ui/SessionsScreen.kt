package me.icall.klonidesk.ui

import android.widget.Toast
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.ui.zIndex
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.ui.focus.focusRequester
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Paid
import androidx.compose.material.icons.filled.Public
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.material3.OutlinedButton
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import me.icall.klonidesk.Store
import me.icall.klonidesk.SelfUpdate
import me.icall.klonidesk.Authz
import me.icall.klonidesk.AuthzReq
import me.icall.klonidesk.Net
import me.icall.klonidesk.SessionInfo
import me.icall.klonidesk.Sessions
import org.json.JSONObject

/** Couleur d'etat comme la barre laterale de la page : vert fini, orange en cours, rouge attend. */
fun statusColor(s: SessionInfo): Color = when {
    s.status == "waiting" -> Kc.err
    s.busy -> Kc.work
    s.bgN > 0 -> BgBlue
    s.goLabel.isNotEmpty() -> Kc.ok
    s.later -> Kc.mute
    s.canClose -> Kc.ok
    else -> Kc.mute
}
/** Bleu des agents et taches de fond (anneau pointille de la page) */
val BgBlue = Color(0xFF2563EB)
fun bgText(s: SessionInfo): String = if (s.bgAgents > 0) (if (s.bgAgents > 1) s.bgAgents.toString() + " agents en fond" else "Agent en fond") else (if (s.bgN > 1) s.bgN.toString() + " tâches de fond" else "Tâche de fond")
fun statusLabel(s: SessionInfo): String = if (s.quotaAt > System.currentTimeMillis()) "quota plein : reprend " + java.text.SimpleDateFormat("EEE HH:mm", java.util.Locale.FRENCH).format(java.util.Date(s.quotaAt)) else when (s.status) {
    "waiting" -> "attend ta réponse"; "working" -> "travaille"; "starting" -> "demarre"; "stopped" -> "en pause"
    else -> if (s.bgN > 0) bgText(s).lowercase() else if (s.goLabel.isNotEmpty()) "attend ton " + s.goLabel else if (s.canClose) "fini : tu peux fermer" else "au repos"
}
fun ago(t: Long): String {
    if (t <= 0) return ""
    val m = (System.currentTimeMillis() - t) / 60000
    return when { m < 1 -> "a l'instant"; m < 60 -> "$m min"; m < 1440 -> (m / 60).toString() + " h"; else -> (m / 1440).toString() + " j" }
}
/** Ordre d'urgence : t'attend, travaille, fini (tu peux fermer), puis le reste du plus recent au plus ancien. */
private fun rank(s: SessionInfo) = when { s.status == "waiting" || s.goLabel.isNotEmpty() -> 0; s.busy || s.bgN > 0 -> 1; s.canClose -> 2; else -> 3 }

/** Roue orange de la barre laterale (session qui travaille) */
@Composable
fun Spinner(size: Int = 12, color: Color = Kc.work) {
    val t = rememberInfiniteTransition(label = "rot")
    val a by t.animateFloat(0f, 360f, infiniteRepeatable(tween(800, easing = LinearEasing), RepeatMode.Restart), label = "a")
    Canvas(Modifier.size(size.dp)) { drawArc(color, a, 270f, false, style = Stroke(this.size.minDimension * 0.18f, cap = StrokeCap.Round)) }
}

/** Anneau BLEU pointille qui tourne : un agent ou une tache de fond travaille encore apres la fin du tour */
@Composable
fun BgRing(size: Int = 13) {
    val t = rememberInfiniteTransition(label = "bg")
    val a by t.animateFloat(0f, 360f, infiniteRepeatable(tween(2600, easing = LinearEasing), RepeatMode.Restart), label = "bga")
    Canvas(Modifier.size(size.dp)) {
        val sw = this.size.minDimension * 0.17f
        val r = (this.size.minDimension - sw) / 2f
        rotate(a) { drawCircle(BgBlue, r, style = Stroke(sw, cap = StrokeCap.Round, pathEffect = PathEffect.dashPathEffect(floatArrayOf(sw * 1.2f, sw * 1.9f)))) }
    }
}

/** Petite etiquette du modele (comme .mb de la page : opus terre cuite, sonnet bleu, gemini/codex par famille) */
@Composable
fun ModelBadge(m: String, agy: Boolean = false) {
    if (m.isBlank()) return
    val name = when {
        m.contains("neon", true) -> "Neon"
        m.contains("carbon", true) -> "Carbon"
        m.contains("orchestrator", true) -> "Orch"
        m.contains("hydrogen", true) -> "Hydrogen"
        m.contains("helium", true) -> "Helium"
        agy && m.contains("opus", true) -> "Opus G"
        agy && m.contains("sonnet", true) -> "Sonnet G"
        m.contains("astra", true) -> "Astra"
        m.contains("terra", true) -> "Terra"
        m.contains("luna", true) -> "Luna"
        m.contains("sol", true) -> "Sol"
        m.contains("savant", true) -> "Savant"
        m.contains("deepseek", true) -> "DeepSeek"
        m.contains("mimo", true) -> "MiMo"
        m.contains("codex", true) || m.contains("gpt", true) -> "Codex"
        m.contains("sonnet", true) -> "Sonnet"
        m.contains("haiku", true) -> "Haiku"
        m.contains("fable", true) -> "Fable"
        m.contains("opus", true) -> "Opus"
        else -> m.take(10)
    }
    Text(name, fontSize = 9.5.sp, fontWeight = FontWeight.Bold, color = Color.White, modifier = Modifier.clip(RoundedCornerShape(5.dp)).background(modelColor(m)).padding(horizontal = 5.dp, vertical = 0.5.dp))
}

/** Panneau de gauche (barre laterale de la page) : sessions par urgence, « Plus tard » repliable, lancer, SUPERCHROME. */
@Composable
fun SessionsPane(selected: String?, open: (String) -> Unit, settings: () -> Unit, superchrome: () -> Unit, costs: () -> Unit = {}, tasks: () -> Unit = {}) {
    val list by Sessions.list.collectAsState()
    val online by Sessions.online.collectAsState()
    var searchMode by remember { mutableStateOf(0) } // 0 ferme, 1 anciennes sessions (sans clavier), 2 recherche (avec clavier)
    var showLater by remember { mutableStateOf(false) }
    // 22/11 : MEME ORDRE QUE LA PAGE (l’utilisateur) : epinglees d'abord, puis les nouvelles (absentes de l'ordre) en haut, puis l'ordre
    // manuel range sur le PC ou ici (serveur /api/order, 31-ordre-sessions.js). Plus d'ordre « par urgence » qui bougeait tout seul.
    var order by remember { mutableStateOf(listOf<String>()) }
    var pins by remember { mutableStateOf(setOf<String>()) }
    LaunchedEffect(Unit) { while (true) { try { val o = Net.getJson("/api/order"); val a = o.optJSONArray("order"); val p = o.optJSONArray("pins")
        order = if (a == null) emptyList() else List(a.length()) { a.optString(it) }; pins = if (p == null) emptySet() else List(p.length()) { p.optString(it) }.toSet() } catch (e: Exception) { }
        kotlinx.coroutines.delay(20_000) } }
    fun keyOf(s: SessionInfo) = s.claudeSession.ifBlank { s.id }
    val idx = order.withIndex().associate { it.value to it.index }
    val active = list.filter { !it.later }.distinctBy { it.id }.sortedWith(compareByDescending<SessionInfo> { pins.contains(keyOf(it)) }.thenBy { idx[keyOf(it)] ?: -1 }.thenByDescending { it.created })
    val later = list.filter { it.later }.distinctBy { it.id }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    fun saveOrder(keys: List<String>, p: Set<String>) {
        order = keys; pins = p
        scope.launch { try { Net.post("/api/order", JSONObject().put("order", org.json.JSONArray(keys)).put("pins", org.json.JSONArray(p.toList()))) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
    }
    // 25/11 (l’utilisateur : « appuyer fort sur une session et la glisser plus haut ou plus bas ; enleve le bouton du haut ») :
    // appui long sur une ligne = on la tient ; on glisse, les voisines s'ecartent ; on lache = l'ordre est enregistre (le meme que la page).
    val lazy = androidx.compose.foundation.lazy.rememberLazyListState()
    var dragId by remember { mutableStateOf<String?>(null) }
    var dragDy by remember { mutableStateOf(0f) }
    var dragKeys by remember { mutableStateOf<List<String>?>(null) }
    var rowH by remember { mutableStateOf(0f) }
    // ⛔ 26/11 (crash a l'appui long, « Key ... was already used ») : dragKeys portait keyOf() = claudeSession ; deux sessions ouvertes
    // sur la MEME conversation Claude avaient la meme cle => associateBy en gardait une, rendue DEUX fois dans la LazyColumn => plantage.
    // On range par id de session (unique) ; keyOf() ne sert qu'a l'enregistrement de l'ordre (distinct).
    val shown = dragKeys?.let { ks -> val by = active.associateBy { it.id }; ks.mapNotNull { by[it] }.distinctBy { it.id } } ?: active
    fun dragStart(s: SessionInfo) { dragKeys = active.map { it.id }; dragId = s.id; dragDy = 0f }
    fun dragMove(dy: Float) {
        val ks = dragKeys?.toMutableList() ?: return; val me = active.firstOrNull { it.id == dragId } ?: return
        dragDy += dy
        val i = ks.indexOf(me.id); if (i < 0 || rowH <= 0f) return
        if (dragDy > rowH * 0.55f && i < ks.size - 1) { ks.add(i + 1, ks.removeAt(i)); dragKeys = ks; dragDy -= rowH }
        else if (dragDy < -rowH * 0.55f && i > 0) { ks.add(i - 1, ks.removeAt(i)); dragKeys = ks; dragDy += rowH }
        // pres d'un bord : la liste defile sous le doigt
        val info = lazy.layoutInfo.visibleItemsInfo.firstOrNull { it.key == dragId } ?: return
        val top = info.offset + dragDy
        if (dy > 0 && top + info.size > lazy.layoutInfo.viewportEndOffset - 24) scope.launch { dragDy += lazy.scrollBy(rowH * 0.6f) }
        else if (dy < 0 && top < 24) scope.launch { dragDy += lazy.scrollBy(-rowH * 0.6f) }
    }
    fun dragEnd() {
        val ids = dragKeys; val me = active.firstOrNull { it.id == dragId }
        dragId = null; dragDy = 0f; dragKeys = null
        if (ids == null || me == null || ids == active.map { it.id }) return
        val byId = active.associateBy { it.id }; val ks = ids.mapNotNull { byId[it] }.map { keyOf(it) }.distinct()
        // epinglee ou non : comme ses nouvelles voisines (au-dessus d'une epinglee = epinglee ; entre deux non epinglees = non epinglee)
        val k = keyOf(me); val i = ks.indexOf(k); val p = pins.toMutableSet()
        val next = ks.getOrNull(i + 1); val prev = ks.getOrNull(i - 1)
        if (next != null && pins.contains(next)) p.add(k) else if (prev == null || !pins.contains(prev)) p.remove(k)
        saveOrder(ks, p)
    }
    fun togglePin(s: SessionInfo) { val p = pins.toMutableSet(); val k = keyOf(s); if (!p.remove(k)) p.add(k); saveOrder(active.map { keyOf(it) }.distinct(), p) }
    // Codex / Google / OpenCode installes sur le serveur ? (menu « ⋯ » a cote de Fable / Opus / Sonnet)
    var codexOn by remember { mutableStateOf(false) }
    var googleOn by remember { mutableStateOf(false) }
    var opencodeOn by remember { mutableStateOf(false) }
    var meta by remember { mutableStateOf<JSONObject?>(null) }
    val adbState by me.icall.klonidesk.AdbBridge.state.collectAsState()
    LaunchedEffect(Unit) { try { val m = Net.getJson("/api/meta"); meta = m; codexOn = m.optBoolean("codex"); googleOn = m.optBoolean("google"); opencodeOn = m.optBoolean("opencode") } catch (e: Exception) { } }
    // Multi-machines (Option A) : ce serveur + PC locaux relies par pont WebSocket (/api/machines) + autres serveurs directs
    var srvMenu by remember { mutableStateOf(false) }
    var moreMenu by remember { mutableStateOf(false) }
    var peers by remember { mutableStateOf(me.icall.klonidesk.Servers.list()) }
    var bridged by remember { mutableStateOf(emptyList<me.icall.klonidesk.BridgedMachine>()) }
    LaunchedEffect(Unit) {
        try {
            val mi = Net.getJsonDirect("/api/app/me")
            if (mi.optString("host").isNotBlank()) { Store.serverName = mi.optString("host"); Store.addSavedServer(Store.serverName, Store.server) }
            Store.peers = (mi.optJSONArray("peers") ?: org.json.JSONArray()).toString()
            peers = me.icall.klonidesk.Servers.list()
        } catch (e: Exception) { }
        bridged = me.icall.klonidesk.Servers.fetchBridged()
    }

    val cfgW = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp
    val isPhone = cfgW < 600
    val narrow = cfgW < 380
    var newOpen by remember { mutableStateOf(false) }
    var filterMode by remember { mutableStateOf(0) } // 0 = Toutes, 1 = En cours, 2 = Attente / Non lues
    val busyCount = active.count { it.busy || it.bgN > 0 }
    val attnCount = active.count { it.status == "waiting" || (it.goLabel.isNotEmpty() && !it.busy) || it.unread }
    LaunchedEffect(filterMode, busyCount, attnCount) {
        if ((filterMode == 1 && busyCount == 0) || (filterMode == 2 && attnCount == 0)) filterMode = 0
    }
    val visibleSessions = when (filterMode) {
        1 -> shown.filter { it.busy || it.bgN > 0 }
        2 -> shown.filter { it.status == "waiting" || (it.goLabel.isNotEmpty() && !it.busy) || it.unread }
        else -> shown
    }

    Column(Modifier.fillMaxSize().background(Kc.side)) {
        Row(Modifier.fillMaxWidth().padding(start = if (narrow) 10.dp else 16.dp, end = 2.dp, top = if (narrow) 3.dp else 6.dp, bottom = 2.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("KloniDesk", fontSize = if (narrow) 15.5.sp else 18.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, letterSpacing = (-0.3).sp)
            Spacer(Modifier.width(if (narrow) 5.dp else 6.dp))
            Box {
                Text(Store.activeLabel() + " ▾", fontSize = if (narrow) 11.sp else 12.sp, fontWeight = FontWeight.Bold, color = Kc.blue, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.code).clickable { srvMenu = true }.padding(horizontal = if (narrow) 6.dp else 8.dp, vertical = if (narrow) 2.dp else 3.dp))
                DropdownMenu(expanded = srvMenu, onDismissRequest = { srvMenu = false }) {
                    if (Store.machineId.isNotBlank()) {
                        DropdownMenuItem(text = { Text("☁  " + Store.serverName + " (principal)", fontWeight = FontWeight.SemiBold) }, onClick = { srvMenu = false; me.icall.klonidesk.Servers.switchToMachine(ctx, "", "") })
                    }
                    for (m in bridged) {
                        val on = Store.machineId == m.id
                        DropdownMenuItem(
                            text = { Text((if (on) "● " else "💻 ") + m.name + if (m.sessions > 0) " (${m.sessions})" else "", fontWeight = if (on) FontWeight.Bold else FontWeight.Normal) },
                            onClick = { srvMenu = false; me.icall.klonidesk.Servers.switchToMachine(ctx, m.id, m.name) }
                        )
                    }
                    for ((name, url) in peers) DropdownMenuItem(text = { Text("⇄  " + name) }, onClick = { srvMenu = false; me.icall.klonidesk.Servers.switchTo(ctx, url, name) })
                    DropdownMenuItem(text = { Text("＋  Ajouter une machine", color = Kc.blue, fontWeight = FontWeight.SemiBold) }, onClick = { srvMenu = false; me.icall.klonidesk.Servers.addMachine(ctx) })
                }
            }
            Spacer(Modifier.width(if (narrow) 5.dp else 7.dp))
            Box(Modifier.size(7.dp).background(if (online) Kc.ok else Kc.err, CircleShape))
            Spacer(Modifier.weight(1f))
            if (narrow) {
                Box(Modifier.size(34.dp).clip(CircleShape).clickable { searchMode = 1 }, contentAlignment = Alignment.Center) { Icon(Icons.Default.History, "Anciennes sessions et terminaux", tint = Kc.mute, modifier = Modifier.size(18.dp)) }
                Box(Modifier.size(34.dp).clip(CircleShape).clickable { searchMode = 2 }, contentAlignment = Alignment.Center) { Icon(Icons.Default.Search, "Chercher dans les conversations", tint = Kc.mute, modifier = Modifier.size(18.dp)) }
            } else {
                IconButton(onClick = { searchMode = 1 }) { Icon(Icons.Default.History, "Anciennes sessions et terminaux", tint = Kc.mute, modifier = Modifier.size(20.dp)) }
                IconButton(onClick = { searchMode = 2 }) { Icon(Icons.Default.Search, "Chercher dans les conversations", tint = Kc.mute, modifier = Modifier.size(20.dp)) }
            }
            // 25/11 : sur le F21 (480 px) la 5e icone, la roue des parametres, sortait de l'ecran : tout est range dans UN menu
            Box {
                if (narrow) {
                    Box(Modifier.size(34.dp).clip(CircleShape).clickable { moreMenu = true }, contentAlignment = Alignment.Center) { Icon(Icons.Default.MoreVert, "Plus : tâches, coûts, SUPERCHROME, paramètres", tint = Kc.ink, modifier = Modifier.size(20.dp)) }
                } else {
                    IconButton(onClick = { moreMenu = true }) { Icon(Icons.Default.MoreVert, "Plus : tâches, coûts, SUPERCHROME, paramètres", tint = Kc.ink, modifier = Modifier.size(22.dp)) }
                }
                DropdownMenu(expanded = moreMenu, onDismissRequest = { moreMenu = false }) {
                    val dbgOn = Store.debugUntil > System.currentTimeMillis() || adbState.port > 0
                    DropdownMenuItem(
                        text = { Text(if (dbgOn) "🔧  Débogage : ON (couper)" else "🔧  Débogage : OFF (allumer)", fontWeight = FontWeight.SemiBold, color = if (dbgOn) Kc.ok else Kc.ink) },
                        onClick = {
                            moreMenu = false
                            me.icall.klonidesk.AdbBridge.debug(ctx, !dbgOn, 60)
                            Toast.makeText(ctx, if (dbgOn) "Débogage coupé" else "Débogage allumé (60 min)", Toast.LENGTH_SHORT).show()
                        }
                    )
                    DropdownMenuItem(text = { Text("⏰  Tâches planifiées") }, onClick = { moreMenu = false; tasks() })
                    DropdownMenuItem(text = { Text("＄  Coûts") }, onClick = { moreMenu = false; costs() })
                    DropdownMenuItem(text = { Text("🌐  SUPERCHROME") }, onClick = { moreMenu = false; superchrome() })
                    DropdownMenuItem(text = { Text("⚙  Paramètres") }, onClick = { moreMenu = false; settings() })
                }
            }
        }
        // 03/12 + 13/12 : part du quota Claude du jour + jauge mensuelle OpenCode Ultra sur une ligne compacte
        val quotaLine by androidx.compose.runtime.produceState<String?>(null) {
            while (true) {
                val cl = try { val t = Net.getJson("/api/quota-share").optJSONObject("today"); if (t == null || t.isNull("pct")) null else t.optDouble("pct") } catch (e: Exception) { null }
                val oc = try { val q = Net.getJson("/api/accounts").optJSONObject("opencode")?.optJSONObject("quota"); if (q == null || q.isNull("pct")) null else q.optInt("pct") } catch (e: Exception) { null }
                val parts = buildList {
                    if (cl != null) add("Claude ≈ " + (if (cl < 0.1) "< 0,1" else if (cl < 10) String.format("%.1f", cl).replace('.', ',') else cl.toInt().toString()) + " %")
                    if (oc != null) add("Ultra $oc %")
                }
                value = if (parts.isEmpty()) null else "Aujourd'hui · " + parts.joinToString("  ·  ")
                kotlinx.coroutines.delay(60_000)
            }
        }
        quotaLine?.let { Text(it, fontSize = if (narrow) 10.sp else 11.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = if (narrow) 10.dp else 16.dp, end = 10.dp, bottom = if (narrow) 2.dp else 4.dp)) }
        // 13/12 : bandeau « Ce qui t'attend » (1 appui saute sur la prochaine session qui attend ta reponse ou ton GO)
        val waitList = active.filter { it.status == "waiting" || (it.goLabel.isNotEmpty() && !it.busy) }
        if (waitList.isNotEmpty()) {
            val hasErr = waitList.any { it.status == "waiting" }
            val wc = if (hasErr) Kc.err else Kc.ok
            Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 3.dp).clip(RoundedCornerShape(12.dp)).background(wc.copy(alpha = 0.12f)).border(1.dp, wc.copy(alpha = 0.42f), RoundedCornerShape(12.dp))
                .clickable {
                    val idxCur = waitList.indexOfFirst { it.id == selected }
                    val target = if (idxCur >= 0 && waitList.size > 1) waitList[(idxCur + 1) % waitList.size] else waitList.first()
                    open(target.id)
                }.padding(horizontal = 12.dp, vertical = 7.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(8.dp).background(wc, CircleShape))
                Spacer(Modifier.width(8.dp))
                Text(if (waitList.size == 1) "1 session t'attend" else "${waitList.size} sessions t'attendent", fontSize = 12.5.sp, fontWeight = FontWeight.Bold, color = wc, modifier = Modifier.weight(1f))
                Text("Voir ›", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = wc)
            }
        }
        // 25/11 (l’utilisateur : « un bouton en haut pour mettre a jour, comme sur l'ordinateur ») : une version plus recente existe => un appui
        // et le serveur fait tout (debogage, verrous leves, installation, verrous reposes) ; l'appli se ferme puis se rouvre a jour.
        var upd by remember { mutableStateOf<JSONObject?>(null) }
        var updTick by remember { mutableStateOf(0) }
        var askedUpd by remember { mutableStateOf(0) }
        // fenetre d'autorisation (debogage demande par le serveur, mise a jour) : « Autoriser » lance, « Refuser » ne fait rien
        val authz by Authz.pending.collectAsState()
        authz?.let { r ->
            AlertDialog(onDismissRequest = { Authz.answer(ctx, false) }, title = { Text(r.title) }, text = { Text(r.text) },
                confirmButton = { Row { if (r.kind == "update") TextButton(onClick = { Authz.setAutoUpdate(ctx, true); Authz.answer(ctx, true) }) { Text("Toujours") }; TextButton(onClick = { Authz.answer(ctx, true) }) { Text("Autoriser") } } },
                dismissButton = { TextButton(onClick = { Authz.answer(ctx, false) }) { Text("Refuser") } })
        }
        LaunchedEffect(updTick) { while (true) { try { upd = Net.getJson("/api/app/update?code=" + me.icall.klonidesk.BuildConfig.VERSION_CODE) } catch (e: Exception) { }
            kotlinx.coroutines.delay(if (upd?.optBoolean("running") == true) 2500 else 300_000) } }
        upd?.let { u ->
            // 03/12 : nouvelle version trouvee a l'ouverture => la meme petite demande que la notification (une fois par version et par lancement)
            run {
                val c0 = u.optJSONObject("latest")?.optInt("code") ?: 0
                LaunchedEffect(c0, u.optBoolean("available")) { if (u.optBoolean("available") && !u.optBoolean("running") && c0 > 0 && askedUpd != c0) { askedUpd = c0; Authz.ask(ctx, AuthzReq("update", 0, c0, "Nouvelle version de KloniDesk " + u.optJSONObject("latest")?.optString("name").orEmpty(), "Autoriser la mise à jour maintenant ? Elle se télécharge et s'installe toute seule (environ une minute).")) } }
            }
            val running = u.optBoolean("running"); val step = u.optString("step"); val name = u.optJSONObject("latest")?.optString("name").orEmpty()
            if (running || u.optBoolean("available")) Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 3.dp).clip(RoundedCornerShape(14.dp)).background(Kc.clay)
                .clickable(enabled = !running) { scope.launch {
                    // 03/12 : d'abord par l'appli elle-meme (marche meme apres un redemarrage du telephone, sans adb) ; refus (telephone arme, ROM) => voie du serveur (adb)
                    try { Toast.makeText(ctx, SelfUpdate.run(ctx, u.optJSONObject("latest")?.optInt("code") ?: 0), Toast.LENGTH_LONG).show() }
                    catch (e0: Exception) {
                        try { Net.post("/api/app/update", JSONObject().put("why", e0.message ?: e0.toString())); Toast.makeText(ctx, "Mise à jour lancée par le serveur : l'appli va se fermer puis se rouvrir", Toast.LENGTH_LONG).show() }
                        catch (e: Exception) { Toast.makeText(ctx, e.message ?: e0.message ?: "erreur", Toast.LENGTH_LONG).show() }
                    }
                    updTick++ } }
                .padding(horizontal = 14.dp, vertical = if (running) 10.dp else 7.dp), verticalAlignment = Alignment.CenterVertically) {
                if (running) { Spinner(14, Color.White); Spacer(Modifier.width(9.dp)) }
                Column(Modifier.weight(1f)) {
                    Text(if (running) "Mise à jour en cours…" else "Nouvelle version $name", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.sp, maxLines = 1)
                    if (running) Text(step.ifBlank { "démarrage" }, color = Color.White.copy(alpha = 0.85f), fontSize = 11.5.sp, maxLines = 2, overflow = TextOverflow.Ellipsis) // 05/12 : bandeau sur une ligne quand il n'y a rien a expliquer
                }
                if (!running) Text("Mettre à jour", color = Kc.clay, fontWeight = FontWeight.ExtraBold, fontSize = 12.5.sp, modifier = Modifier.padding(start = 8.dp).clip(RoundedCornerShape(999.dp)).background(Color.White).padding(horizontal = 12.dp, vertical = 6.dp))
            } else if (u.optBoolean("ok") == false && step.isNotBlank()) Text("⚠ Mise à jour : $step", color = Kc.err, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 3.dp))
        }
        // Lancer : boutons en degrade comme .lbtn de la page
        // 22/11 : les SIX modeles comme sur la page : Fable, Opus, Sonnet (Claude) puis Astra, Sol, Terra (Codex, le plus recent de chaque famille)
        fun claude(want: String) = scope.launch {
            try {
                val m = meta ?: Net.getJson("/api/meta")
                val a = m.optJSONArray("presets") ?: org.json.JSONArray()
                val ps = List(a.length()) { a.getJSONObject(it) }
                val fam = if (want == "fable") "opus" else want // Fable = profil d'Opus + modele Fable (comme le bouton de la page)
                val p = ps.firstOrNull { (it.optString("name") + " " + it.optString("model")).contains(fam, true) } ?: ps.firstOrNull()
                val ms = m.optJSONArray("models")
                val model = if (want == "fable" && ms != null) (0 until ms.length()).map { ms.getJSONObject(it) }.firstOrNull { it.optString("key") == "fable" }?.optString("id") else null
                open(Sessions.create(p?.optString("id"), model))
            } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
        }
        fun codex(fam: String) = scope.launch {
            try {
                val m = meta ?: Net.getJson("/api/meta")
                val cm = m.optJSONArray("codexModels")
                val slugs = if (cm == null) emptyList() else (0 until cm.length()).map { cm.getJSONObject(it).optString("slug") }.filter { Regex("-$fam$", RegexOption.IGNORE_CASE).containsMatchIn(it) }
                val slug = slugs.maxByOrNull { Regex("(\\d+(?:\\.\\d+)?)").find(it)?.value?.toDoubleOrNull() ?: 0.0 }
                val b = JSONObject().put("engine", "codex"); if (slug != null) b.put("model", slug)
                if (Store.newCwd.isNotBlank()) b.put("cwd", Store.newCwd)
                open(Net.post("/api/new", b).optString("id"))
            } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
        }
        fun google(model: String) = scope.launch {
            try {
                open(Net.post("/api/new", JSONObject().put("engine", "agy").put("model", model).apply { if (Store.newCwd.isNotBlank()) put("cwd", Store.newCwd) }).optString("id"))
            } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
        }
        fun opencode(model: String) = scope.launch {
            try {
                open(Net.post("/api/new", JSONObject().put("engine", "opencode").put("model", model).apply { if (Store.newCwd.isNotBlank()) put("cwd", Store.newCwd) }).optString("id"))
            } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
        }
        // 08/12 : modeles d'acces rapide personnalisables (partages avec Mails) + menu « ⋯ » (tous les autres modeles + « ✎ Modifier »)
        var moreOpen by remember { mutableStateOf(false) }
        var editQuick by remember { mutableStateOf(false) }
        val quickKeys = Store.quickModelsState.value
        val catalog = remember { quickModelCatalog() }
        val avail = catalog.filter { m ->
            when (m.group) {
                "CODEX" -> codexOn
                "GEMINI", "CLAUDE · GOOGLE" -> googleOn
                "OPENCODE" -> opencodeOn
                else -> true
            }
        }
        val pinned = quickKeys.mapNotNull { k -> avail.firstOrNull { it.key == k } }
        fun launchItem(m: QuickModel) {
            when (m.kind) {
                "claude" -> claude(m.arg)
                "google" -> google(m.arg)
                "opencode" -> opencode(m.arg)
                "codex" -> codex(m.arg)
            }
        }
        val rows = if (pinned.isEmpty()) listOf(emptyList()) else if (pinned.size <= 3) listOf(pinned) else pinned.chunked(4)
        // 12/12 : dossier ou se lancent les nouvelles sessions + 14/12 : sur telephone/petit ecran, bloc « + Nouveau » repliable + filtres rapides (libere ~95 dp sur M5S)
        var cwdPick by remember { mutableStateOf(false) }
        var cwdNow by remember { mutableStateOf(Store.newCwd) }
        @Composable fun LaunchPanel() {
            Row(Modifier.fillMaxWidth().padding(start = 10.dp, end = 10.dp, top = 2.dp).clip(RoundedCornerShape(8.dp)).clickable { cwdPick = true }.padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.Folder, null, tint = if (cwdNow.isBlank()) Kc.mute else Kc.clay, modifier = Modifier.size(14.dp))
                Spacer(Modifier.width(5.dp))
                Text(if (cwdNow.isBlank()) "Dossier : par défaut" else "Dossier : " + cwdNow.trimEnd('/').substringAfterLast('/'), fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = if (cwdNow.isBlank()) Kc.mute else Kc.clay, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Text("changer ▾", fontSize = 10.5.sp, color = Kc.mute)
            }
            for ((ri, row) in rows.withIndex()) {
                val isFirst = ri == 0
                Row(Modifier.fillMaxWidth().padding(start = 8.dp, end = 8.dp, top = if (isFirst) 3.dp else 2.dp, bottom = if (ri == rows.lastIndex) 4.dp else 2.dp), horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (row.isEmpty()) {
                        Text("Choisis tes modèles d'accès rapide", fontSize = 12.sp, color = Kc.mute, modifier = Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(12.dp)).clickable { editQuick = true }.padding(horizontal = 12.dp, vertical = 8.dp))
                    } else {
                        val compact = row.size >= 4 || !isFirst || narrow
                        for (m in row) LaunchBtn(m.short, m.color, Modifier.weight(1f), compact = compact) { newOpen = false; launchItem(m) }
                    }
                    if (isFirst) Box {
                        Box(Modifier.size(if (narrow) 34.dp else 38.dp).clip(RoundedCornerShape(10.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(10.dp)).clickable { moreOpen = true }, contentAlignment = Alignment.Center) {
                            Text("⋯", color = Kc.mute, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                        }
                        androidx.compose.material3.DropdownMenu(expanded = moreOpen, onDismissRequest = { moreOpen = false }) {
                            androidx.compose.material3.DropdownMenuItem(
                                text = { Text("✎  Modifier l'accès rapide", fontWeight = FontWeight.Bold, color = Kc.clay) },
                                onClick = { moreOpen = false; editQuick = true }
                            )
                            for ((grp, listG) in avail.groupBy { it.group }) {
                                Text(grp, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.padding(horizontal = 14.dp, vertical = 4.dp))
                                for (m in listG) androidx.compose.material3.DropdownMenuItem(
                                    text = { Text(m.name + if (m.key in quickKeys) " ★" else "", fontWeight = FontWeight.SemiBold) },
                                    leadingIcon = { Box(Modifier.size(9.dp).background(m.color, CircleShape)) },
                                    onClick = { moreOpen = false; newOpen = false; launchItem(m) }
                                )
                            }
                        }
                    }
                }
            }
        }
        if (isPhone) {
            val showLauncher = newOpen || (online && active.isEmpty())
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 3.dp).horizontalScroll(rememberScrollState()), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(
                    if (showLauncher && active.isNotEmpty()) "✕ Nouveau" else "＋ Nouveau",
                    fontSize = 11.5.sp, fontWeight = FontWeight.Bold,
                    color = if (showLauncher && active.isNotEmpty()) Kc.clay else Color.White,
                    modifier = Modifier.height(29.dp).clip(RoundedCornerShape(999.dp))
                        .background(if (showLauncher && active.isNotEmpty()) Kc.claySoft else Kc.clay)
                        .border(1.dp, Kc.clay, RoundedCornerShape(999.dp))
                        .clickable { newOpen = !newOpen }
                        .padding(horizontal = 10.dp, vertical = 5.dp)
                )
                @Composable fun FilterChip(label: String, on: Boolean, accent: Color = Kc.clay, onClick: () -> Unit) {
                    Text(
                        label, fontSize = 11.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Medium,
                        color = if (on) Color.White else Kc.ink.copy(alpha = 0.85f), maxLines = 1,
                        modifier = Modifier.height(29.dp).clip(RoundedCornerShape(999.dp))
                            .background(if (on) accent else Kc.card)
                            .border(1.dp, if (on) accent else Kc.line, RoundedCornerShape(999.dp))
                            .clickable(onClick = onClick)
                            .padding(horizontal = 9.dp, vertical = 5.dp)
                    )
                }
                if (busyCount > 0 || attnCount > 0) {
                    FilterChip("Toutes (${active.size})", filterMode == 0) { filterMode = 0 }
                    if (busyCount > 0) FilterChip("En cours ($busyCount)", filterMode == 1, Kc.work) { filterMode = if (filterMode == 1) 0 else 1 }
                    if (attnCount > 0) FilterChip("Attente ($attnCount)", filterMode == 2, Kc.err) { filterMode = if (filterMode == 2) 0 else 2 }
                }
            }
            AnimatedVisibility(visible = showLauncher, enter = expandVertically(tween(180)) + fadeIn(tween(140)), exit = shrinkVertically(tween(150)) + fadeOut(tween(120))) {
                Column(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 2.dp).clip(RoundedCornerShape(14.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(14.dp)).padding(vertical = 3.dp)) {
                    LaunchPanel()
                }
            }
        } else {
            LaunchPanel()
        }
        if (cwdPick) DirPicker(cwdNow, onPick = { d -> Store.newCwd = d; cwdNow = d; cwdPick = false }, onDismiss = { cwdPick = false })
        if (editQuick) QuickModelsSheet(avail, onDismiss = { editQuick = false })
        LazyColumn(Modifier.fillMaxSize(), state = lazy, contentPadding = PaddingValues(bottom = 16.dp)) {
            item { Section(when (filterMode) { 1 -> "En cours"; 2 -> "En attente / non lues"; else -> "Sessions ouvertes" }, visibleSessions.size) }
            if (online && active.isEmpty()) item { Text("Aucune session. Lance-en une ci-dessus.", color = Kc.mute, fontSize = 12.5.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) }
            if (!online && list.isEmpty()) item { Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) { Spinner(14, Kc.mute); Spacer(Modifier.width(8.dp)); Text("Connexion au serveur…", color = Kc.mute, fontSize = 12.5.sp) } }
            items(visibleSessions, key = { it.id }) { s ->
                val held = dragId == s.id
                Box((if (held) Modifier else Modifier.animateItem()).zIndex(if (held) 1f else 0f)
                    .graphicsLayer { if (held) { translationY = dragDy; scaleX = 1.02f; scaleY = 1.02f; shadowElevation = 18f } }
                    .onSizeChanged { if (it.height > 0) rowH = it.height.toFloat() }
                    .then(if (filterMode == 0) Modifier.pointerInput(s.id) { detectDragGesturesAfterLongPress(onDragStart = { dragStart(s) }, onDrag = { ch, d -> ch.consume(); dragMove(d.y) }, onDragEnd = { dragEnd() }, onDragCancel = { dragEnd() }) } else Modifier)) {
                    SessionRow(s, s.id == selected, open, pinned = pins.contains(keyOf(s)), pin = { togglePin(s) }, compact = narrow)
                }
            }
            if (later.isNotEmpty() && filterMode == 0) {
                item { Section((if (showLater) "▾ " else "▸ ") + "Plus tard", later.size) { showLater = !showLater } }
                if (showLater) items(later, key = { it.id }) { s -> SessionRow(s, s.id == selected, open, compact = narrow) }
            }
        }
    }
    if (searchMode != 0) SearchDialog(autoFocus = searchMode == 2, onDone = { id -> searchMode = 0; if (id != null) open(id) })
}

/** Lancer une session : surface sobre neutre + point de couleur du modele (13/12 : fini les 7 blocs pastel qui volent la vedette aux sessions) */
@Composable
private fun LaunchBtn(label: String, c: Color, m: Modifier, compact: Boolean = false, onClick: () -> Unit) {
    Row(m.height(if (compact) 32.dp else 36.dp).clip(RoundedCornerShape(10.dp)).background(Kc.card).border(1.dp, Kc.line.copy(alpha = 0.8f), RoundedCornerShape(10.dp)).clickable(onClick = onClick).padding(horizontal = if (compact) 4.dp else 7.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
        Box(Modifier.size(if (compact) 6.5.dp else 8.dp).background(c, CircleShape)); Spacer(Modifier.width(if (compact) 4.dp else 6.dp))
        Text(label, color = Kc.ink, fontWeight = FontWeight.SemiBold, fontSize = if (compact) 11.5.sp else 13.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** Catalogue partage des modeles d'acces rapide (Sessions + Mails, 08/12) */
data class QuickModel(val key: String, val name: String, val short: String, val sub: String, val group: String, val kind: String, val arg: String, val color: Color)
fun quickModelCatalog(): List<QuickModel> = listOf(
    QuickModel("fable", "Fable", "Fable", "le + fort", "CLAUDE", "claude", "fable", Kc.fable),
    QuickModel("opus", "Opus", "Opus", "puissant", "CLAUDE", "claude", "opus", Kc.opus),
    QuickModel("sonnet", "Sonnet", "Sonnet", "rapide", "CLAUDE", "claude", "sonnet", Kc.sonnet),
    QuickModel("neon", "Neon", "Neon", "le + fort", "GEMINI", "google", "gemini-4-neon-high", Kc.gNeon),
    QuickModel("carbon", "Carbon", "Carbon", "équilibré", "GEMINI", "google", "gemini-4-carbon-high", Kc.gCarbon),
    QuickModel("orchestrator", "Orchestrator", "Orch", "routeur", "GEMINI", "google", "gemini-pro-orchestrator-neon", Kc.gOrch),
    QuickModel("hydrogen", "Hydrogen", "Hydro", "rapide", "GEMINI", "google", "gemini-4-hydrogen-medium", Kc.gHydrogen),
    QuickModel("helium", "Helium", "Helium", "rapide", "GEMINI", "google", "gemini-helium-medium", Kc.gHydrogen),
    QuickModel("opus-g", "Opus G", "Opus G", "via Google", "CLAUDE · GOOGLE", "google", "claude-opus-5-5-medium", Kc.opus),
    QuickModel("sonnet-g", "Sonnet G", "Sonnet G", "via Google", "CLAUDE · GOOGLE", "google", "claude-sonnet-5-5-medium", Kc.sonnet),
    QuickModel("astra", "Astra", "Astra", "le + fort", "CODEX", "codex", "astra", Kc.cxAstra),
    QuickModel("sol", "Sol", "Sol", "équilibré", "CODEX", "codex", "sol", Kc.codex),
    QuickModel("terra", "Terra", "Terra", "rapide", "CODEX", "codex", "terra", Kc.cxTerra),
    QuickModel("oc-neon", "Neon · OpenCode", "OC Neon", "Ultra", "OPENCODE", "opencode", "google-ai-plan/gemini-4-neon", Kc.gNeon),
    QuickModel("oc-carbon", "Carbon · OpenCode", "OC Carb", "Ultra", "OPENCODE", "opencode", "google-ai-plan/gemini-4-carbon", Kc.gCarbon),
    QuickModel("oc-hydrogen", "Hydrogen · OpenCode", "OC Hydro", "Ultra", "OPENCODE", "opencode", "google-ai-plan/gemini-4-hydrogen", Kc.gHydrogen),
    QuickModel("oc-savant", "Savant 1.4", "Savant", "gratuit", "OPENCODE", "opencode", "opencode/subq-savant-1.4-free", Kc.fable),
    QuickModel("oc-deepseek", "DeepSeek 4.1", "DeepSeek", "gratuit", "OPENCODE", "opencode", "opencode/deepseek-v4.1-flash-free", Kc.sonnet),
    QuickModel("oc-mimo", "MiMo 2.6", "MiMo", "gratuit", "OPENCODE", "opencode", "opencode/mimo-v2.6-flash-free", Kc.codex),
)

/** Feuille de choix et d'ordre des modeles d'acces rapide (partagee entre Sessions et Mails) */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun QuickModelsSheet(available: List<QuickModel> = quickModelCatalog(), onDismiss: () -> Unit) {
    val st = androidx.compose.material3.rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val keys = Store.quickModelsState.value
    val pinned = keys.mapNotNull { k -> available.firstOrNull { it.key == k } }
    fun setKeys(next: List<String>) { Store.quickModels = next }
    fun move(k: String, delta: Int) {
        val list = pinned.map { it.key }.toMutableList()
        val i = list.indexOf(k); val j = i + delta
        if (i >= 0 && j in list.indices) { list.add(j, list.removeAt(i)); setKeys(list) }
    }
    androidx.compose.material3.ModalBottomSheet(onDismissRequest = onDismiss, sheetState = st, containerColor = Kc.card) {
        Column(Modifier.fillMaxWidth().verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 22.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("Modèles en accès rapide", fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, modifier = Modifier.weight(1f))
                Text("Terminé", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Color.White,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.clay).clickable { onDismiss() }.padding(horizontal = 14.dp, vertical = 6.dp))
            }
            Text("Utilisés sur la page Sessions ET dans « Lancer l'IA » des Mails. Touche un modèle ci-dessous pour l'ajouter ou le retirer.", fontSize = 12.sp, color = Kc.mute)
            // Selection actuelle avec ordre ← / → et retrait ✕
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.bg).padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("EN ACCÈS RAPIDE (${pinned.size})", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Kc.mute, letterSpacing = 0.8.sp)
                if (pinned.isEmpty()) Text("Aucun modèle sélectionné.", fontSize = 12.sp, color = Kc.mute)
                else androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    pinned.forEachIndexed { idx, m ->
                        Row(Modifier.clip(RoundedCornerShape(999.dp)).background(m.color.copy(alpha = 0.14f)).border(1.dp, m.color.copy(alpha = 0.45f), RoundedCornerShape(999.dp)).padding(start = 9.dp, end = 5.dp, top = 5.dp, bottom = 5.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                            if (idx > 0) Text("‹", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.clickable { move(m.key, -1) }.padding(horizontal = 2.dp))
                            Box(Modifier.size(7.dp).background(m.color, CircleShape))
                            Text(m.short, fontSize = 12.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
                            if (idx < pinned.lastIndex) Text("›", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.clickable { move(m.key, 1) }.padding(horizontal = 2.dp))
                            Text("✕", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Color.White,
                                modifier = Modifier.size(18.dp).clip(CircleShape).background(Kc.err.copy(alpha = 0.85f)).clickable { setKeys(keys.filter { it != m.key }) }.padding(top = 1.dp), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                        }
                    }
                }
            }
            // Tous les modeles par famille : un appui ajoute ou retire
            for ((grp, listG) in available.groupBy { it.group }) {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.bg).padding(horizontal = 10.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(grp, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Kc.mute, letterSpacing = 0.8.sp)
                    androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(7.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                        for (m in listG) {
                            val on = m.key in keys
                            Row(Modifier.clip(RoundedCornerShape(999.dp)).background(if (on) m.color else Kc.card).border(1.dp, if (on) m.color else Kc.line, RoundedCornerShape(999.dp))
                                .clickable { if (on) setKeys(keys.filter { it != m.key }) else setKeys(keys + m.key) }
                                .padding(horizontal = 11.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                Text(if (on) "✓" else "+", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (on) Color.White else m.color)
                                Text(m.name, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = if (on) Color.White else Kc.ink)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Section(title: String, n: Int, onClick: (() -> Unit)? = null) {
    Row(Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).padding(start = 16.dp, end = 14.dp, top = 12.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title.uppercase(), fontSize = 10.5.sp, letterSpacing = 0.8.sp, color = Kc.mute, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
        Text(n.toString(), fontSize = 10.5.sp, color = Kc.ink, modifier = Modifier.clip(RoundedCornerShape(9.dp)).background(Kc.line).padding(horizontal = 7.dp))
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun SessionRow(s: SessionInfo, sel: Boolean, open: (String) -> Unit, pinned: Boolean = false, pin: (() -> Unit)? = null, compact: Boolean = false) {
    var menu by remember { mutableStateOf(false) }
    var rename by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    fun act(path: String, b: JSONObject = JSONObject()) = scope.launch { try { Sessions.op(path, s.id, b) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
    val waiting = s.status == "waiting"
    val stc = statusColor(s)
    Box {
        // 13/12 (design flagship) : lignes epurees sans cadre lourd ; seule la session ouverte a une carte + barre verticale d'accent 3 dp a gauche
        val selC = if (stc == Kc.mute) Kc.clay else stc
        val rowBg = when { waiting -> Kc.errBg; sel -> Kc.card; else -> Color.Transparent }
        Row(Modifier.fillMaxWidth().padding(horizontal = if (compact) 5.dp else 8.dp, vertical = if (compact) 1.5.dp else 2.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(rowBg)
            .then(if (sel || waiting) Modifier.border(1.dp, if (waiting) Kc.err.copy(alpha = 0.45f) else selC.copy(alpha = 0.42f), RoundedCornerShape(12.dp)) else Modifier)
            .clickable { open(s.id) } // appui long = tenir la ligne pour la ranger (SessionsPane) ; le menu reste sur ⋮
            .padding(start = if (sel) 0.dp else if (compact) 7.dp else 10.dp),
            verticalAlignment = Alignment.CenterVertically) {
            if (sel) {
                Box(Modifier.padding(vertical = if (compact) 5.dp else 8.dp).width(3.dp).height(if (compact) 24.dp else 28.dp).clip(RoundedCornerShape(topEnd = 3.dp, bottomEnd = 3.dp)).background(selC))
                Spacer(Modifier.width(if (compact) 5.dp else 7.dp))
            }
            Box(Modifier.size(14.dp), contentAlignment = Alignment.Center) {
                if (s.busy) Spinner(12) else if (s.bgN > 0) BgRing(13) else if (s.later) Box(Modifier.size(9.dp).border(1.5.dp, Kc.mute, CircleShape)) else Box(Modifier.size(8.5.dp).background(stc, CircleShape))
            }
            Spacer(Modifier.width(if (compact) 7.dp else 9.dp))
            Column(Modifier.weight(1f).padding(vertical = if (compact) 5.dp else 8.dp)) {
                Text(s.title, fontSize = if (compact) 13.5.sp else 14.sp, fontWeight = if (sel || s.unread || waiting) FontWeight.Bold else FontWeight.Medium, color = if (sel || s.unread || waiting) Kc.ink else Kc.ink.copy(alpha = 0.88f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    ModelBadge(s.model, s.agy)
                    val ctxPct = if (s.ctxWin > 0 && s.ctxUsed > 0) (100 * s.ctxUsed / s.ctxWin).toInt() else -1
                    Text(listOf(statusLabel(s), if (s.queue.isNotEmpty()) s.queue.size.toString() + " en attente" else "", s.folder, if (ctxPct >= 0) "ctx $ctxPct %" else "", if (!s.busy && !waiting) ago(s.idleSince) else "").filter { it.isNotBlank() }.joinToString(" · "),
                        fontSize = if (compact) 10.5.sp else 11.sp, color = if (waiting) Kc.err else if (s.goLabel.isNotEmpty() && !s.busy) Kc.ok else if (s.bgN > 0 && !s.busy) BgBlue else Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            if (s.unread) Box(Modifier.size(7.dp).background(Kc.clay, CircleShape))
            if (pinned) Text("★", fontSize = 12.sp, color = Kc.warn, modifier = Modifier.padding(start = 4.dp))
            IconButton(onClick = { menu = true }, modifier = Modifier.size(if (compact) 30.dp else 34.dp)) { Icon(Icons.Default.MoreVert, "Actions", tint = Kc.mute, modifier = Modifier.size(17.dp)) }
        }
        // 04/12 : le menu s ouvrait en haut a gauche de la ligne ; il est maintenant accroche au bouton ⋮ (a droite)
        Box(Modifier.align(Alignment.CenterEnd).padding(end = 14.dp)) { DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            if (pin != null) DropdownMenuItem(text = { Text(if (pinned) "Désépingler" else "Épingler en haut") }, onClick = { menu = false; pin() })
            DropdownMenuItem(text = { Text(if (s.later) "Reactiver" else "Plus tard") }, onClick = { menu = false; act("/api/later", JSONObject().put("on", !s.later)) })
            DropdownMenuItem(text = { Text("Renommer") }, onClick = { menu = false; rename = true })
            // passer le relais a un autre moteur : nouvelle session, meme dossier, contexte transmis
            val isCx = s.engine == "codex" && !s.agy && !s.opencode
            for ((to, name) in listOf("codex" to "Codex", "opus" to "Opus", "sonnet" to "Sonnet").filter { (to, _) -> if (to == "codex") !isCx else isCx || s.agy || !s.model.contains(to, true) })
                DropdownMenuItem(text = { Text("Continuer avec $name") }, onClick = { menu = false
                    scope.launch { try { val r = Sessions.op("/api/handoff", s.id, JSONObject().put("to", to)); open(r.optString("id")) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } })
            if (!s.agy) DropdownMenuItem(text = { Text("Continuer avec Gemini Neon") }, onClick = { menu = false
                scope.launch {
                    try {
                        val txt = try { Net.getJson("/api/session-text?id=" + s.id).optString("text") } catch (e: Exception) { "" }
                        val r = Net.post("/api/new", JSONObject().put("engine", "agy").put("model", "gemini-4-neon-high").put("cwd", s.cwd))
                        val nid = r.optString("id")
                        if (nid.isNotBlank()) {
                            if (txt.isNotBlank()) Net.post("/api/send", JSONObject().put("id", nid).put("text", "Je reprends avec toi une discussion commencée avec un autre modèle (« " + s.title + " »). Voici la conversation jusqu'ici. Lis-la, résume en deux lignes où on en est et attends ma demande, sans rien modifier.\n\n" + txt.takeLast(60000)))
                            open(nid)
                        }
                    } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                }
            })
            if (!s.opencode) DropdownMenuItem(text = { Text("Continuer avec OpenCode Neon") }, onClick = { menu = false
                scope.launch {
                    try {
                        val txt = try { Net.getJson("/api/session-text?id=" + s.id).optString("text") } catch (e: Exception) { "" }
                        val r = Net.post("/api/new", JSONObject().put("engine", "opencode").put("model", "google-ai-plan/gemini-4-neon").put("cwd", s.cwd))
                        val nid = r.optString("id")
                        if (nid.isNotBlank()) {
                            if (txt.isNotBlank()) Net.post("/api/send", JSONObject().put("id", nid).put("text", "Je reprends avec toi une discussion commencée avec un autre modèle (« " + s.title + " »). Voici la conversation jusqu'ici. Lis-la, résume en deux lignes où on en est et attends ma demande, sans rien modifier.\n\n" + txt.takeLast(60000)))
                            open(nid)
                        }
                    } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                }
            })
            if (s.busy || waiting) DropdownMenuItem(text = { Text("Interrompre") }, onClick = { menu = false; act("/api/interrupt") })
            DropdownMenuItem(text = { Text("Fermer la session", color = Kc.err) }, onClick = { menu = false; act("/api/close") })
        } }
    }
    if (rename) {
        var t by remember { mutableStateOf(s.title) }
        AlertDialog(onDismissRequest = { rename = false }, title = { Text("Renommer") },
            text = { OutlinedTextField(t, { t = it }, singleLine = true) },
            confirmButton = { TextButton(onClick = { rename = false; act("/api/rename", JSONObject().put("title", t)) }) { Text("OK") } },
            dismissButton = { TextButton(onClick = { rename = false }) { Text("Annuler") } })
    }
}

/** Chercher un mot dans TOUTES les conversations (90 jours) puis la rouvrir (reprise, comme l'historique de la page). */
@Composable
private fun SearchDialog(autoFocus: Boolean = true, onDone: (String?) -> Unit) {
    var q by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var res by remember { mutableStateOf<org.json.JSONArray?>(null) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    fun go() { if (q.trim().length < 2) return; busy = true; scope.launch { try { res = Net.getArray("/api/search?q=" + java.net.URLEncoder.encode(q.trim(), "UTF-8")) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }; busy = false } }
    // 04/12 : plein ecran (avant : une petite fenetre que le clavier ecrasait : un seul resultat visible), recherche des 2 lettres tapees (0,5 s)
    androidx.compose.runtime.LaunchedEffect(q) { if (q.trim().length >= 2) { kotlinx.coroutines.delay(500); go() } else res = null }
    androidx.compose.ui.window.Dialog(onDismissRequest = { onDone(null) }, properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Box(Modifier.fillMaxSize().background(Kc.bg).statusBarsPadding().imePadding(), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.widthIn(max = 760.dp).fillMaxSize()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = { onDone(null) }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Fermer", tint = Kc.ink) }
                val fr = remember { androidx.compose.ui.focus.FocusRequester() }
                OutlinedTextField(q, { q = it }, singleLine = true, placeholder = { Text("Chercher, ou choisir ci-dessous") },
                    keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(imeAction = androidx.compose.ui.text.input.ImeAction.Search),
                    keyboardActions = androidx.compose.foundation.text.KeyboardActions(onSearch = { go() }), modifier = Modifier.weight(1f).padding(end = 10.dp).focusRequester(fr))
                androidx.compose.runtime.LaunchedEffect(Unit) { if (autoFocus) fr.requestFocus() }
            }
            if (busy) Row(Modifier.padding(horizontal = 16.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) { Spinner(14, Kc.clay); Spacer(Modifier.width(8.dp)); Text("Recherche…", color = Kc.mute, fontSize = 12.sp) }
            val r = res
            if (r == null && q.isBlank()) { RecentLists(onDone); return@Column }
            if (r != null && r.length() == 0 && !busy) Text("Rien trouvé.", color = Kc.mute, fontSize = 13.sp, modifier = Modifier.padding(16.dp))
            if (r != null) LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(r.length()) { i -> val x = r.getJSONObject(i)
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(12.dp)).clickable {
                        scope.launch { try { val n = Net.post("/api/new", JSONObject().put("cwd", x.optString("cwd")).put("resume", x.optString("id")).put("title", x.optString("title"))); onDone(n.optString("id")) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
                    }.padding(12.dp)) {
                        Text(x.optString("title"), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(x.optString("who") + " : " + x.optString("snippet"), fontSize = 12.sp, color = Kc.mute, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 3.dp))
                    }
                }
            }
        }
        }
    }
}


/** Recherche vide (12/12, voyage sans PC) : sessions EN DIRECT dans un terminal (/api/live : « Continuer ici » = copie, « Déplacer ici »
 *  = ferme le terminal et reprend, 2 appuis) puis ANCIENNES sessions (/api/history du dossier de depart choisi), comme la barre de la page. */
@Composable
private fun RecentLists(onDone: (String?) -> Unit) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    val open by Sessions.list.collectAsState()
    var live by remember { mutableStateOf<org.json.JSONArray?>(null) }
    var hist by remember { mutableStateOf<org.json.JSONArray?>(null) }
    var armed by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf("") }
    androidx.compose.runtime.LaunchedEffect(Unit) {
        try { live = Net.getArray("/api/live") } catch (e: Exception) { live = org.json.JSONArray() }
        try { hist = Net.getArray("/api/history?limit=120" + if (Store.newCwd.isNotBlank()) "&cwd=" + java.net.URLEncoder.encode(Store.newCwd, "UTF-8") else "") } catch (e: Exception) { hist = org.json.JSONArray(); me.icall.klonidesk.toastErr(ctx, e) }
    }
    fun post(key: String, body: JSONObject, path: String = "/api/new") {
        if (busy.isNotEmpty()) return
        busy = key
        scope.launch {
            try { val n = Net.post(path, body); val id = n.optString("id"); if (id.isNotEmpty()) onDone(id) else Toast.makeText(ctx, n.optString("error", "échec"), Toast.LENGTH_LONG).show() }
            catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
            busy = ""
        }
    }
    @Composable
    fun Head(t: String) = Text(t, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.padding(start = 4.dp, top = 10.dp, bottom = 2.dp))
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        val l = live; val h = hist
        if (l == null || h == null) item { Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) { Spinner(14, Kc.clay); Spacer(Modifier.width(8.dp)); Text("Chargement…", color = Kc.mute, fontSize = 12.sp) } }
        if (l != null && l.length() > 0) {
            item { Head("EN DIRECT DANS UN TERMINAL") }
            items(l.length()) { i -> val x = l.getJSONObject(i); val sid = x.optString("sessionId"); val idle = x.optString("status") == "idle"
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(12.dp)).padding(12.dp)) {
                    Text(x.optString("title"), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text((if (idle) "en pause" else "travaille") + " · " + ago(x.optLong("mtime")) + " · " + x.optString("cwd").substringAfterLast('/'), fontSize = 11.5.sp, color = Kc.mute)
                    Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { post("c$sid", JSONObject().put("cwd", x.optString("cwd")).put("resume", sid).put("title", x.optString("title"))) }, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp), modifier = Modifier.height(32.dp)) { Text(if (busy == "c$sid") "…" else "Continuer ici", fontSize = 12.sp) }
                        if (idle) OutlinedButton(onClick = {
                            if (armed != sid) { armed = sid; scope.launch { kotlinx.coroutines.delay(4000); if (armed == sid) armed = "" } }
                            else { armed = ""; post("m$sid", JSONObject().put("sid", sid), "/api/move") }
                        }, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp), modifier = Modifier.height(32.dp)) { Text(if (busy == "m$sid") "…" else if (armed == sid) "Confirmer : fermer le terminal" else "Déplacer ici", fontSize = 12.sp, color = if (armed == sid) Kc.err else Kc.ink) }
                    }
                }
            }
        }
        if (h != null) {
            item { Head("ANCIENNES SESSIONS" + if (Store.newCwd.isNotBlank()) " · " + Store.newCwd.substringAfterLast('/') else "") }
            if (h.length() == 0) item { Text("Aucune.", color = Kc.mute, fontSize = 13.sp, modifier = Modifier.padding(8.dp)) }
            items(h.length()) { i -> val x = h.getJSONObject(i); val id = x.optString("id"); val eng = x.optString("engine")
                val already = open.firstOrNull { it.claudeSession == id }
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(12.dp)).clickable {
                    if (already != null) onDone(already.id)
                    else post("h$id", if (eng.isNotEmpty()) JSONObject().put("resumeEngine", id).put("title", x.optString("title"))
                        else JSONObject().put("resume", id).put("title", x.optString("title")).apply { if (Store.newCwd.isNotBlank()) put("cwd", Store.newCwd) })
                }.padding(12.dp)) {
                    Text(x.optString("title"), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    val kb = x.optLong("size") / 1024
                    val sz = if (kb >= 1024) String.format(java.util.Locale.FRENCH, "%.1f Mo", kb / 1024.0) else "$kb Ko"
                    Text((if (busy == "h$id") "Ouverture… · " else if (already != null) "déjà ouverte · " else "") + ago(x.optLong("mtime")) + " · " +
                        when (eng) { "agy" -> "Google"; "codex" -> "Codex"; "opencode" -> "OpenCode"; else -> sz }, fontSize = 11.5.sp, color = Kc.mute)
                }
            }
        }
    }
}
