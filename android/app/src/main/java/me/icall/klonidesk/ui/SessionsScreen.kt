package me.icall.klonidesk.ui

import android.widget.Toast
import kotlinx.coroutines.async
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
import androidx.compose.material.icons.filled.ArrowDownward
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Paid
import androidx.compose.material.icons.filled.PowerSettingsNew
import androidx.compose.material.icons.filled.Public
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Stop
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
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
        m.contains("helium", true) -> "Helium"
        m.contains("carbon", true) -> "Carbon"
        m.contains("orchestrator", true) -> "Orch"
        m.contains("hydrogen", true) -> "Hydrogen"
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

/** Panneau de gauche (barre laterale de la page) : 4 onglets (En cours + dock AMP · CLOK · Plus tard · Fermees), appui long = menu contextuel tactile, lancer, SUPERCHROME. */
@Composable
fun SessionsPane(selected: String?, shown: Boolean = true, open: (String) -> Unit, settings: () -> Unit, superchrome: () -> Unit, costs: () -> Unit = {}, tasks: () -> Unit = {}, toMails: (() -> Unit)? = null, toHome: (() -> Unit)? = null, toServers: (() -> Unit)? = null, openClok: (ClokRun, Boolean, ClokBestLaunch?) -> Unit = { _, _, _ -> }, pendingAmpToken: String? = null, onAmpHandled: () -> Unit = {}) {
    val list by Sessions.list.collectAsState()
    val online by Sessions.online.collectAsState()
    var searchMode by remember { mutableStateOf(0) } // 0 ferme, 1 anciennes sessions, 2 recherche
    var catTab by remember { mutableStateOf(0) } // 0 = En cours, 1 = CLOK, 2 = Plus tard, 3 = Fermees, 4 = Chantiers (visible seulement s'il y en a)
    var clokEnabled by remember { mutableStateOf(false) }
    var clokCanStop by remember { mutableStateOf(false) }
    var clokActive by remember { mutableStateOf<List<ClokRun>>(emptyList()) }
    var clokRecent by remember { mutableStateOf<List<ClokRun>>(emptyList()) }
    var clokQuery by remember { mutableStateOf("") }
    var ampPending by remember { mutableStateOf<List<ClokAmpItem>>(emptyList()) }
    var ampBestLaunch by remember { mutableStateOf<ClokBestLaunch?>(null) }
    var ampDockOpen by remember { mutableStateOf(true) }
    var ampOpening by remember { mutableStateOf<Set<String>>(emptySet()) }
    var ampArmClose by remember { mutableStateOf("") }
    var clokTick by remember { mutableStateOf(0) }
    LaunchedEffect(ampArmClose) { if (ampArmClose.isNotEmpty()) { kotlinx.coroutines.delay(3000); ampArmClose = "" } }
    var actionSession by remember { mutableStateOf<SessionInfo?>(null) }
    var renameSession by remember { mutableStateOf<SessionInfo?>(null) }
    val pickedIds = remember { androidx.compose.runtime.mutableStateListOf<String>() }
    // 22/11 : MEME ORDRE QUE LA PAGE : epinglees d'abord, puis nouvelles en haut, puis ordre manuel (/api/order)
    // 22/12 : partage avec le panneau rapide de la conversation (Sessions.order / pins), et garde hors ligne
    val order by Sessions.order.collectAsState()
    val pins by Sessions.pins.collectAsState()
    LaunchedEffect(Unit) { while (true) { try { Sessions.refreshOrder() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { /* le dernier connu */ }; kotlinx.coroutines.delay(25_000); me.icall.klonidesk.Sessions.awaitFg() } }
    fun keyOf(s: SessionInfo) = Sessions.keyOf(s)
    val idx = remember(order) { order.withIndex().associate { it.value to it.index } }
    val active = remember(list, pins, idx) {
        list.filter { it.inNow }.distinctBy { it.id }.sortedWith(compareByDescending<SessionInfo> { pins.contains(keyOf(it)) }.thenBy { idx[keyOf(it)] ?: -1 }.thenByDescending { it.created })
    }
    val later = remember(list) { list.filter { it.later }.distinctBy { it.id }.sortedByDescending { it.idleSince } }
    val chantiers = remember(list) { chantiersInOrder(list) }
    LaunchedEffect(chantiers.isEmpty()) { if (chantiers.isEmpty() && catTab == 4) catTab = 0 } // dernier chantier ferme : l'onglet disparait
    androidx.compose.runtime.SideEffect { Sessions.orderedActiveIds = active.map { it.id } }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    fun saveOrder(keys: List<String>, p: Set<String>) {
        scope.launch { try { Sessions.saveOrder(keys, p) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e, "Ordre : ") } }
    }
    val lazy = androidx.compose.foundation.lazy.rememberLazyListState()
    fun togglePin(s: SessionInfo) { val p = pins.toMutableSet(); val k = keyOf(s); if (!p.remove(k)) p.add(k); saveOrder(active.map { keyOf(it) }.distinct(), p) }
    fun moveSession(s: SessionInfo, delta: Int) {
        val ks = active.map { keyOf(it) }.distinct().toMutableList()
        val k = keyOf(s); val i = ks.indexOf(k); val j = i + delta
        if (i < 0 || j !in ks.indices) return
        ks.add(j, ks.removeAt(i))
        saveOrder(ks, pins)
    }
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

    LaunchedEffect(catTab, clokTick, shown) { // 24/12 : la liste reste dessinee derriere la discussion : relue toutes les 8 s pour personne
        while (true) {
            Sessions.awaitFg(); run {
                try {
                    val cs = Net.getJson("/api/clok/sessions")
                    clokEnabled = cs.optBoolean("enabled")
                    clokCanStop = cs.optBoolean("canStop")
                    val aArr = cs.optJSONArray("active") ?: org.json.JSONArray()
                    val rArr = cs.optJSONArray("recent") ?: org.json.JSONArray()
                    clokActive = List(aArr.length()) { parseClokRun(aArr.getJSONObject(it)) }
                    clokRecent = List(rArr.length()) { parseClokRun(rArr.getJSONObject(it)) }
                } catch (_: Exception) { }
                try {
                    val ca = Net.getJson("/api/clok/amp")
                    if (ca.optBoolean("enabled")) {
                        val pArr = ca.optJSONArray("pending") ?: org.json.JSONArray()
                        ampPending = List(pArr.length()) { parseClokAmp(pArr.getJSONObject(it)) }
                        ampBestLaunch = parseClokBestLaunch(ca.optJSONObject("bestLaunch"))
                    } else {
                        ampPending = emptyList()
                    }
                } catch (_: Exception) { }
            }
            val fast = catTab == 1 || clokActive.isNotEmpty()
            kotlinx.coroutines.delay(if (!shown) 60_000L else if (fast) 8_000L else 20_000L)
        }
    }

    LaunchedEffect(selected) {
        if (selected != null && catTab == 1) catTab = 0
    }

    LaunchedEffect(pendingAmpToken) {
        val tok = pendingAmpToken
        if (tok.isNullOrBlank()) return@LaunchedEffect
        Sessions.clearNotif("amp:$tok", ctx)
        var match = ampPending.firstOrNull { it.token == tok }
        if (match == null) {
            try {
                val ca = Net.getJson("/api/clok/amp?fresh=1")
                if (ca.optBoolean("enabled")) {
                    val pArr = ca.optJSONArray("pending") ?: org.json.JSONArray()
                    val freshList = List(pArr.length()) { parseClokAmp(pArr.getJSONObject(it)) }
                    ampPending = freshList
                    ampBestLaunch = parseClokBestLaunch(ca.optJSONObject("bestLaunch"))
                    match = freshList.firstOrNull { it.token == tok }
                }
            } catch (_: Exception) { }
        }
        onAmpHandled()
        if (match == null) {
            Toast.makeText(ctx, "Décision CLOK déjà traitée ou fermée", Toast.LENGTH_SHORT).show()
            return@LaunchedEffect
        }
        if (tok in ampOpening) return@LaunchedEffect
        ampOpening = ampOpening + tok
        val res = clokStartAmpChat(ctx, match, ampBestLaunch) { nid -> catTab = 0; open(nid) }
        if (res.ampClosed) ampPending = ampPending.filter { it.token != tok }
        ampOpening = ampOpening - tok
        clokTick++
    }

    val cfgW = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp
    val narrow = cfgW < 380
    var newOpen by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().background(Kc.side)) {
        val showLauncher = newOpen || (online && active.isEmpty())
        Row(Modifier.fillMaxWidth().padding(start = if (narrow) 10.dp else 14.dp, end = 2.dp, top = if (narrow) 4.dp else 6.dp, bottom = 3.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("KloniDesk", fontSize = if (narrow) 15.sp else 17.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, letterSpacing = (-0.3).sp)
            Spacer(Modifier.width(if (narrow) 4.dp else 6.dp))
            Box {
                Text(Store.activeLabel() + " ▾", fontSize = if (narrow) 10.5.sp else 12.sp, fontWeight = FontWeight.Bold, color = Kc.blue, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.code).clickable { srvMenu = true }.padding(horizontal = if (narrow) 5.dp else 8.dp, vertical = if (narrow) 2.dp else 3.dp))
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
                    DropdownMenuItem(text = { Text("＋  Ajouter une machine", color = Kc.blue, fontWeight = FontWeight.SemiBold) }, onClick = { srvMenu = false; me.icall.klonidesk.Servers.addMachine() })
                }
            }
            Spacer(Modifier.width(if (narrow) 4.dp else 6.dp))
            Box(Modifier.size(7.dp).background(if (online) Kc.ok else Kc.err, CircleShape))
            Spacer(Modifier.weight(1f))
            // 21/12 : un seul bouton « + Nouveau » directement sur la ligne du titre
            val newBtnOpen = showLauncher && active.isNotEmpty()
            Row(
                Modifier.height(if (narrow) 28.dp else 30.dp).clip(RoundedCornerShape(999.dp))
                    .background(if (newBtnOpen) Kc.claySoft else Kc.clay)
                    .border(1.dp, Kc.clay, RoundedCornerShape(999.dp))
                    .clickable { newOpen = !newOpen }
                    .padding(horizontal = if (narrow) 8.dp else 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    if (newBtnOpen) "✕" else "＋ Nouveau",
                    fontSize = if (narrow) 11.sp else 11.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (newBtnOpen) Kc.clay else Color.White,
                    maxLines = 1,
                )
            }
            Spacer(Modifier.width(2.dp))
            // Mode tablette studio : acces direct Mails, Accueil et Serveurs en 1 tap (0 hauteur perdue)
            if (toMails != null) {
                Box(Modifier.size(30.dp).clip(CircleShape).clickable(onClick = toMails), contentAlignment = Alignment.Center) {
                    Text("✉", fontSize = 14.sp, color = Kc.ink)
                }
            }
            if (toHome != null) {
                Box(Modifier.size(30.dp).clip(CircleShape).clickable(onClick = toHome), contentAlignment = Alignment.Center) {
                    Text("⌂", fontSize = 15.sp, color = Kc.ink)
                }
            }
            if (toServers != null) {
                Box(Modifier.size(30.dp).clip(CircleShape).clickable(onClick = toServers), contentAlignment = Alignment.Center) {
                    Text("⚡", fontSize = 13.5.sp, color = Kc.ok)
                }
            }
            if (narrow) {
                Box(Modifier.size(32.dp).clip(CircleShape).clickable { searchMode = 2 }, contentAlignment = Alignment.Center) { Icon(Icons.Default.Search, "Chercher dans les conversations", tint = Kc.mute, modifier = Modifier.size(18.dp)) }
            } else {
                IconButton(onClick = { searchMode = 2 }, modifier = Modifier.size(34.dp)) { Icon(Icons.Default.Search, "Chercher dans les conversations", tint = Kc.mute, modifier = Modifier.size(19.dp)) }
            }
            // 25/11 : tout est range dans UN menu
            Box {
                if (narrow) {
                    Box(Modifier.size(32.dp).clip(CircleShape).clickable { moreMenu = true }, contentAlignment = Alignment.Center) { Icon(Icons.Default.MoreVert, "Plus : tâches, coûts, SUPERCHROME, paramètres", tint = Kc.ink, modifier = Modifier.size(19.dp)) }
                } else {
                    IconButton(onClick = { moreMenu = true }, modifier = Modifier.size(34.dp)) { Icon(Icons.Default.MoreVert, "Plus : tâches, coûts, SUPERCHROME, paramètres", tint = Kc.ink, modifier = Modifier.size(20.dp)) }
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
                    // telephone garde par un verrou d'installation : sans ce bouton, le Play Store refuse les mises a jour sans rien dire
                    if (me.icall.klonidesk.AtelierLock.present(ctx)) DropdownMenuItem(text = { Text("⬇  Mettre à jour mes applis") }, onClick = { moreMenu = false; scope.launch { Toast.makeText(ctx, me.icall.klonidesk.AtelierLock.openStore(ctx), Toast.LENGTH_LONG).show() } })
                    DropdownMenuItem(text = { Text("⚙  Paramètres") }, onClick = { moreMenu = false; settings() })
                }
            }
        }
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
            kotlinx.coroutines.delay(if (upd?.optBoolean("running") == true) 2500 else 300_000); me.icall.klonidesk.Sessions.awaitFg() } }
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
                        catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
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
        var multiOpen by remember { mutableStateOf(false) }
        var multiInitial by remember { mutableStateOf<List<String>>(emptyList()) }
        val pendingCloseIds by Sessions.pendingCloseIds.collectAsState()
        val undoLabel by Sessions.undoLabel.collectAsState()
        suspend fun createModelSession(m: QuickModel): String {
            val mm = meta ?: Net.getJson("/api/meta").also { meta = it }
            return when (m.kind) {
                "claude" -> {
                    val a = mm.optJSONArray("presets") ?: org.json.JSONArray()
                    val ps = List(a.length()) { a.getJSONObject(it) }
                    val fam = if (m.arg == "fable") "opus" else m.arg
                    val p = ps.firstOrNull { (it.optString("name") + " " + it.optString("model")).contains(fam, true) } ?: ps.firstOrNull()
                    val ms = mm.optJSONArray("models")
                    val model = if (m.arg == "fable" && ms != null) (0 until ms.length()).map { ms.getJSONObject(it) }.firstOrNull { it.optString("key") == "fable" }?.optString("id") else null
                    Sessions.create(p?.optString("id"), model)
                }
                "codex" -> {
                    val cm = mm.optJSONArray("codexModels")
                    val slugs = if (cm == null) emptyList() else (0 until cm.length()).map { cm.getJSONObject(it).optString("slug") }.filter { Regex("-${m.arg}$", RegexOption.IGNORE_CASE).containsMatchIn(it) }
                    val slug = slugs.maxByOrNull { Regex("(\\d+(?:\\.\\d+)?)").find(it)?.value?.toDoubleOrNull() ?: 0.0 }
                    val b = JSONObject().put("engine", "codex"); if (slug != null) b.put("model", slug)
                    if (Store.newCwd.isNotBlank()) b.put("cwd", Store.newCwd)
                    Net.post("/api/new", b).optString("id")
                }
                "google" -> Net.post("/api/new", JSONObject().put("engine", "agy").put("model", m.arg).apply { if (Store.newCwd.isNotBlank()) put("cwd", Store.newCwd) }).optString("id")
                "opencode" -> Net.post("/api/new", JSONObject().put("engine", "opencode").put("model", m.arg).apply { if (Store.newCwd.isNotBlank()) put("cwd", Store.newCwd) }).optString("id")
                else -> ""
            }
        }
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
                        for (m in row) LaunchBtn(
                            m.short, m.color, Modifier.weight(1f), compact = compact,
                            onLongClick = { multiInitial = listOf(m.key); multiOpen = true },
                        ) { newOpen = false; launchItem(m) }
                    }
                    if (isFirst) Box {
                        Box(Modifier.size(if (narrow) 34.dp else 38.dp).clip(RoundedCornerShape(10.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(10.dp)).clickable { moreOpen = true }, contentAlignment = Alignment.Center) {
                            Text("⋯", color = Kc.mute, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                        }
                        androidx.compose.material3.DropdownMenu(expanded = moreOpen, onDismissRequest = { moreOpen = false }) {
                            androidx.compose.material3.DropdownMenuItem(
                                text = { Text("⇄  Comparer plusieurs modèles", fontWeight = FontWeight.Bold, color = Kc.ink) },
                                onClick = { moreOpen = false; multiInitial = pinned.take(2).map { it.key }; multiOpen = true }
                            )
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
        AnimatedVisibility(visible = showLauncher, enter = expandVertically(tween(180)) + fadeIn(tween(140)), exit = shrinkVertically(tween(150)) + fadeOut(tween(120))) {
            Column(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 3.dp).clip(RoundedCornerShape(14.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(14.dp)).padding(vertical = 3.dp)) {
                LaunchPanel()
            }
        }
        if (cwdPick) DirPicker(cwdNow, onPick = { d -> Store.newCwd = d; cwdNow = d; cwdPick = false }, onDismiss = { cwdPick = false })
        if (editQuick) QuickModelsSheet(avail, onDismiss = { editQuick = false })
        if (multiOpen) MultiModelDialog(
            avail = avail,
            initialKeys = multiInitial,
            onDismiss = { multiOpen = false },
            onLaunch = { chosen, prompt ->
                multiOpen = false; newOpen = false
                scope.launch {
                    try {
                        Toast.makeText(ctx, "Lancement de ${chosen.size} sessions…", Toast.LENGTH_SHORT).show()
                        val ids = kotlinx.coroutines.withContext(kotlinx.coroutines.NonCancellable) {
                            val created = kotlinx.coroutines.coroutineScope {
                                chosen.map { m -> async { try { createModelSession(m) } catch (_: Exception) { "" } } }
                                    .map { it.await() }.filter { it.isNotBlank() }
                            }
                            val txt = prompt.trim()
                            if (created.isNotEmpty() && txt.isNotEmpty()) {
                                kotlinx.coroutines.coroutineScope {
                                    created.map { sid -> async { try { Net.post("/api/send", JSONObject().put("id", sid).put("text", txt)) } catch (_: Exception) { } } }
                                        .forEach { it.await() }
                                }
                            }
                            created
                        }
                        if (ids.isEmpty()) { Toast.makeText(ctx, "Échec du lancement", Toast.LENGTH_SHORT).show(); return@launch }
                        open(ids.first())
                        Toast.makeText(ctx, "${ids.size} sessions lancées (${chosen.joinToString(", ") { it.short }})", Toast.LENGTH_SHORT).show()
                    } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                }
            },
        )
        if (pickedIds.isNotEmpty()) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 3.dp)
                    .clip(RoundedCornerShape(11.dp)).background(Kc.claySoft).border(1.dp, Kc.clay.copy(alpha = 0.45f), RoundedCornerShape(11.dp))
                    .padding(horizontal = 10.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text("${pickedIds.size} sél.", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.clay, modifier = Modifier.weight(1f))
                Text("Plus tard", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink,
                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(8.dp))
                        .clickable { val ids = pickedIds.toList(); pickedIds.clear(); Sessions.scheduleBatchLater(ids) }.padding(horizontal = 8.dp, vertical = 4.dp))
                Text("Fermer", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Color.White,
                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(Kc.err)
                        .clickable { val ids = pickedIds.toList(); pickedIds.clear(); Sessions.scheduleBatchClose(ids) }.padding(horizontal = 8.dp, vertical = 4.dp))
                Text("✕", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.mute,
                    modifier = Modifier.clip(CircleShape).clickable { pickedIds.clear() }.padding(horizontal = 5.dp, vertical = 3.dp))
            }
        }
        if (undoLabel.isNotEmpty()) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 3.dp)
                    .clip(RoundedCornerShape(11.dp)).background(Kc.ink).padding(horizontal = 12.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(undoLabel, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Kc.bg, modifier = Modifier.weight(1f))
                Text("Annuler", fontSize = 12.sp, fontWeight = FontWeight.ExtraBold, color = Kc.clay,
                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(Kc.bg.copy(alpha = 0.14f))
                        .clickable { if (Sessions.undoPending()) Toast.makeText(ctx, "Action annulée", Toast.LENGTH_SHORT).show() }.padding(horizontal = 10.dp, vertical = 4.dp))
            }
        }
        // 21/12 : les 4 onglets alignes sur le site : En cours · CLOK · Plus tard · Fermees ; 23/12 : + Chantiers.
        // A cinq, chaque onglet prend la largeur de son texte (a parts egales, « En cours » serait coupe sur 320 dp)
        val five = clokEnabled && chantiers.isNotEmpty()
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp)
                .clip(RoundedCornerShape(12.dp)).background(Kc.code).border(1.dp, Kc.line.copy(alpha = 0.7f), RoundedCornerShape(12.dp)).padding(3.dp),
            horizontalArrangement = if (five) Arrangement.SpaceBetween else Arrangement.spacedBy(2.dp),
        ) {
            @Composable fun CatTabBtn(idxTab: Int, title: String, badge: String? = null, liveDot: Boolean = false) {
                val on = catTab == idxTab
                Row(
                    (if (five) Modifier else Modifier.weight(1f)).height(if (narrow) 30.dp else 32.dp).clip(RoundedCornerShape(9.dp))
                        .background(if (on) Kc.card else Color.Transparent)
                        .clickable { catTab = idxTab }
                        .padding(horizontal = if (!five) 3.dp else if (narrow) 2.dp else 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.Center,
                ) {
                    if (liveDot) {
                        Box(Modifier.size(6.dp).background(Kc.ok, CircleShape))
                        Spacer(Modifier.width(3.dp))
                    }
                    Text(title, fontSize = if (narrow) 10.sp else 11.5.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Medium, color = if (on) Kc.ink else Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (!badge.isNullOrEmpty()) {
                        Spacer(Modifier.width(3.dp))
                        Text(
                            badge,
                            fontSize = if (narrow) 9.sp else 9.5.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (liveDot) Kc.ok else if (on) Kc.clay else Kc.mute,
                            modifier = Modifier.clip(RoundedCornerShape(999.dp))
                                .background(if (liveDot) Kc.ok.copy(alpha = 0.14f) else if (on) Kc.claySoft else Kc.line.copy(alpha = 0.6f))
                                .padding(horizontal = 4.dp, vertical = 0.5.dp),
                        )
                    }
                }
            }
            val clokTotal = clokActive.size + clokRecent.size
            val clokBadge = when {
                clokActive.isNotEmpty() -> "${clokActive.size}/$clokTotal"
                clokTotal > 0 -> clokTotal.toString()
                else -> null
            }
            CatTabBtn(0, "En cours", if (active.isNotEmpty()) active.size.toString() else null)
            if (clokEnabled) CatTabBtn(1, "CLOK", clokBadge, liveDot = clokActive.isNotEmpty())
            if (chantiers.isNotEmpty()) CatTabBtn(4, if (narrow) "Chant." else "Chantiers", chantiers.size.toString())
            CatTabBtn(2, if (narrow) "P. tard" else "Plus tard", if (later.isNotEmpty()) later.size.toString() else null)
            CatTabBtn(3, if (five && narrow) "Ferm." else "Fermées")
        }
        if (ampPending.isNotEmpty() && catTab != 0) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 2.dp)
                    .clip(RoundedCornerShape(11.dp))
                    .background(Color(0xFF7C5CBF).copy(alpha = if (Kc.dark) 0.2f else 0.11f))
                    .border(1.dp, Color(0xFF7C5CBF).copy(alpha = 0.4f), RoundedCornerShape(11.dp))
                    .clickable { catTab = 0; ampDockOpen = true }
                    .padding(horizontal = 10.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Box(Modifier.size(7.dp).background(Color(0xFF7C5CBF), CircleShape))
                Text(
                    if (ampPending.size == 1) "1 décision CLOK en attente" else "${ampPending.size} décisions CLOK en attente",
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color(0xFF7C5CBF),
                    modifier = Modifier.weight(1f),
                )
                Text("Voir ›", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Color(0xFF7C5CBF))
            }
        }
        when (catTab) {
            0 -> LazyColumn(Modifier.fillMaxSize(), state = lazy, contentPadding = PaddingValues(bottom = 16.dp)) {
                if (ampPending.isNotEmpty()) {
                    item(key = "amp_dock", contentType = "amp") {
                        Column(
                            Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp)
                                .clip(RoundedCornerShape(13.dp))
                                .background(Color(0xFF7C5CBF).copy(alpha = if (Kc.dark) 0.14f else 0.08f))
                                .border(1.dp, Color(0xFF7C5CBF).copy(alpha = 0.35f), RoundedCornerShape(13.dp)),
                        ) {
                            Row(
                                Modifier.fillMaxWidth().clickable { ampDockOpen = !ampDockOpen }.padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text(if (ampDockOpen) "▾" else "▸", fontSize = 12.sp, color = Color(0xFF7C5CBF), fontWeight = FontWeight.Bold)
                                Text("Décisions CLOK", fontSize = 12.sp, fontWeight = FontWeight.ExtraBold, color = Color(0xFF7C5CBF), modifier = Modifier.weight(1f))
                                Text(
                                    ampPending.size.toString(),
                                    fontSize = 10.5.sp,
                                    fontWeight = FontWeight.ExtraBold,
                                    color = Color.White,
                                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color(0xFF7C5CBF)).padding(horizontal = 7.dp, vertical = 1.dp),
                                )
                            }
                            if (ampDockOpen) {
                                Column(Modifier.padding(start = 6.dp, end = 6.dp, bottom = 6.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                                    for (d in ampPending) {
                                        val isOpening = d.token in ampOpening
                                        val isArmed = ampArmClose == d.token
                                        Column(
                                            Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Kc.card)
                                                .border(1.dp, Kc.line.copy(alpha = 0.7f), RoundedCornerShape(10.dp))
                                                .clickable(enabled = !isOpening) {
                                                    if (d.token in ampOpening) return@clickable
                                                    ampOpening = ampOpening + d.token
                                                    scope.launch {
                                                        val res = clokStartAmpChat(ctx, d, ampBestLaunch) { nid -> catTab = 0; open(nid) }
                                                        if (res.ampClosed) ampPending = ampPending.filter { it.token != d.token }
                                                        ampOpening = ampOpening - d.token
                                                        clokTick++
                                                    }
                                                }
                                                .padding(horizontal = 10.dp, vertical = 8.dp),
                                            verticalArrangement = Arrangement.spacedBy(3.dp),
                                        ) {
                                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                Text(
                                                    d.subject,
                                                    fontSize = 12.5.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = Kc.ink,
                                                    maxLines = 2,
                                                    overflow = TextOverflow.Ellipsis,
                                                    style = androidx.compose.ui.text.TextStyle(textDirection = dirOf(d.subject)),
                                                    modifier = Modifier.weight(1f),
                                                )
                                                Text(
                                                    if (isArmed) "Fermer ?" else "✕",
                                                    fontSize = if (isArmed) 10.5.sp else 11.5.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = if (isArmed) Color.White else Kc.mute,
                                                    modifier = Modifier.clip(RoundedCornerShape(999.dp))
                                                        .background(if (isArmed) Kc.err else Kc.code)
                                                        .clickable(enabled = !isOpening) {
                                                            if (!isArmed) {
                                                                ampArmClose = d.token
                                                            } else {
                                                                ampArmClose = ""
                                                                ampOpening = ampOpening + d.token
                                                                scope.launch {
                                                                    if (clokCloseAmpSilent(ctx, d)) ampPending = ampPending.filter { it.token != d.token }
                                                                    ampOpening = ampOpening - d.token
                                                                    clokTick++
                                                                }
                                                            }
                                                        }
                                                        .padding(horizontal = if (isArmed) 7.dp else 6.dp, vertical = 2.dp),
                                                )
                                            }
                                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                Text(
                                                    if (isOpening) "Ouverture de la discussion…" else d.question.ifBlank { d.agentEmail },
                                                    fontSize = 11.sp,
                                                    color = if (isOpening) Color(0xFF7C5CBF) else Kc.mute,
                                                    maxLines = 2,
                                                    overflow = TextOverflow.Ellipsis,
                                                    style = androidx.compose.ui.text.TextStyle(textDirection = dirOf(d.question)),
                                                    modifier = Modifier.weight(1f),
                                                )
                                                if (d.createdAt > 0 && !isOpening) {
                                                    Text(ago(d.createdAt), fontSize = 10.sp, color = Kc.mute)
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                if (online && active.isEmpty()) item(key = "empty_active", contentType = "note") {
                    Text("Aucune session en cours. Lance-en une ci-dessus.", color = Kc.mute, fontSize = 12.5.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp))
                }
                if (!online && list.isEmpty()) item(key = "connecting", contentType = "note") {
                    Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) { Spinner(14, Kc.mute); Spacer(Modifier.width(8.dp)); Text("Connexion au serveur…", color = Kc.mute, fontSize = 12.5.sp) }
                }
                items(active.filter { it.id !in pendingCloseIds }, key = { it.id }, contentType = { "sess" }) { s ->
                    val isPicked = s.id in pickedIds
                    SessionRow(
                        s = s,
                        sel = s.id == selected,
                        open = { sid ->
                            if (pickedIds.isNotEmpty()) {
                                if (sid in pickedIds) pickedIds.remove(sid) else pickedIds.add(sid)
                            } else open(sid)
                        },
                        pinned = pins.contains(keyOf(s)),
                        onActions = { actionSession = s },
                        compact = narrow,
                        picked = isPicked,
                    )
                }
            }
            1 -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                val cq = clokQuery.trim().lowercase()
                val actF = clokActive.filter { cq.isEmpty() || (it.title + " " + it.from + " " + it.model + " " + it.threadId + " " + it.currentAction).lowercase().contains(cq) }
                val recF = clokRecent.filter { cq.isEmpty() || (it.title + " " + it.from + " " + it.model + " " + it.threadId + " " + it.summary).lowercase().contains(cq) }
                if (clokActive.size + clokRecent.size > 4) {
                    item(key = "clok_q") {
                        OutlinedTextField(
                            value = clokQuery,
                            onValueChange = { clokQuery = it },
                            singleLine = true,
                            placeholder = { Text("Filtrer CLOK / CLOP…", fontSize = 12.5.sp) },
                            modifier = Modifier.fillMaxWidth().padding(bottom = 2.dp),
                            shape = RoundedCornerShape(12.dp),
                        )
                    }
                }
                if (actF.isEmpty() && recF.isEmpty()) {
                    item(key = "clok_empty") {
                        Text(if (cq.isNotEmpty()) "Aucun résultat." else "Aucune session CLOK récente.", fontSize = 12.5.sp, color = Kc.mute, modifier = Modifier.padding(14.dp))
                    }
                }
                if (actF.isNotEmpty()) {
                    item(key = "clok_h_act") { Text("EN COURS (${actF.size})", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Kc.ok, letterSpacing = 0.8.sp, modifier = Modifier.padding(start = 4.dp, top = 2.dp)) }
                    items(actF, key = { it.id }) { item ->
                        ClokRunRow(item, compact = narrow) { openClok(item, clokCanStop, ampBestLaunch) }
                    }
                }
                if (recF.isNotEmpty()) {
                    item(key = "clok_h_rec") { Text("TERMINÉES (${recF.size})", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Kc.mute, letterSpacing = 0.8.sp, modifier = Modifier.padding(start = 4.dp, top = 6.dp)) }
                    items(recF, key = { it.id }) { item ->
                        ClokRunRow(item, compact = narrow) { openClok(item, clokCanStop, ampBestLaunch) }
                    }
                }
            }
            2 -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
                if (later.isEmpty()) item(key = "empty_later", contentType = "note") {
                    Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 28.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Default.Schedule, null, tint = Kc.mute, modifier = Modifier.size(30.dp))
                        Spacer(Modifier.height(8.dp))
                        Text("Aucune session en « Plus tard »", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
                        Text("Appuie longuement sur une session → « Plus tard » pour la mettre de côté (éteinte, 0 mémoire).", fontSize = 12.sp, color = Kc.mute, textAlign = androidx.compose.ui.text.style.TextAlign.Center, modifier = Modifier.padding(top = 4.dp))
                    }
                }
                items(later, key = { it.id }, contentType = { "later" }) { s ->
                    LaterSessionRow(
                        s = s,
                        onResume = {
                            scope.launch {
                                try {
                                    Sessions.op("/api/later", s.id, JSONObject().put("on", false))
                                    catTab = 0
                                    open(s.id)
                                } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                            }
                        },
                        onActions = { actionSession = s },
                        compact = narrow,
                    )
                }
            }
            4 -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
                item(key = "chantier_sum", contentType = "note") { ChantierSummary(chantiers) }
                items(chantiers.filter { it.id !in pendingCloseIds }, key = { it.id }, contentType = { "chantier" }) { s ->
                    ChantierRow(s, sel = s.id == selected, open = { open(s.id) }, onActions = { actionSession = s }, compact = narrow)
                }
            }
            else -> RecentLists(onDone = { id -> if (id != null) { catTab = 0; open(id) } })
        }
    }
    actionSession?.let { s ->
        val pos = active.indexOfFirst { it.id == s.id }
        SessionActionsSheet(
            s = s,
            pinned = pins.contains(keyOf(s)),
            canMoveUp = !s.later && pos > 0,
            canMoveDown = !s.later && pos >= 0 && pos < active.lastIndex,
            onDismiss = { actionSession = null },
            onPin = { togglePin(s) },
            onMove = { delta -> moveSession(s, delta) },
            onSelectBatch = if (s.inNow) ({ if (s.id !in pickedIds) pickedIds.add(s.id) }) else null,
            onRename = { renameSession = s },
            open = { id -> catTab = if (s.chantier.isNotEmpty()) 4 else 0; open(id) },
        )
    }
    renameSession?.let { s ->
        var t by remember(s.id) { mutableStateOf(s.title) }
        AlertDialog(
            onDismissRequest = { renameSession = null },
            containerColor = Kc.card,
            title = { Text("Renommer", fontWeight = FontWeight.Bold, color = Kc.ink) },
            text = { OutlinedTextField(t, { t = it }, singleLine = true) },
            confirmButton = {
                TextButton(onClick = {
                    renameSession = null
                    scope.launch { try { Sessions.op("/api/rename", s.id, JSONObject().put("title", t)) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
                }) { Text("OK", fontWeight = FontWeight.Bold, color = Kc.clay) }
            },
            dismissButton = { TextButton(onClick = { renameSession = null }) { Text("Annuler", color = Kc.mute) } },
        )
    }
    if (searchMode != 0) SearchDialog(autoFocus = searchMode == 2, onDone = { id -> searchMode = 0; if (id != null) open(id) })
}

/** Lancer une session : surface sobre neutre + point de couleur du modele (appui long = comparer plusieurs modeles) */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun LaunchBtn(label: String, c: Color, m: Modifier, compact: Boolean = false, onLongClick: (() -> Unit)? = null, onClick: () -> Unit) {
    Row(m.height(if (compact) 32.dp else 36.dp).clip(RoundedCornerShape(10.dp)).background(Kc.card).border(1.dp, Kc.line.copy(alpha = 0.8f), RoundedCornerShape(10.dp))
        .combinedClickable(onClick = onClick, onLongClick = onLongClick)
        .padding(horizontal = if (compact) 4.dp else 7.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
        Box(Modifier.size(if (compact) 6.5.dp else 8.dp).background(c, CircleShape)); Spacer(Modifier.width(if (compact) 4.dp else 6.dp))
        Text(label, color = Kc.ink, fontWeight = FontWeight.SemiBold, fontSize = if (compact) 11.5.sp else 13.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** Comparer plusieurs modeles en parallele (#4) : meme consigne envoyee a N modeles d'un coup. */
@Composable
private fun MultiModelDialog(
    avail: List<QuickModel>,
    initialKeys: List<String>,
    onDismiss: () -> Unit,
    onLaunch: (List<QuickModel>, String) -> Unit,
) {
    val picked = remember(initialKeys) { androidx.compose.runtime.mutableStateListOf<String>().apply { addAll(initialKeys.distinct().take(6)) } }
    var prompt by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Comparer plusieurs modèles (${picked.size})", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Choisis 2 à 6 modèles : chacun démarre sa propre session en parallèle.", fontSize = 12.sp, color = Kc.mute)
                for ((grp, listG) in avail.groupBy { it.group }) {
                    Text(grp, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
                    for (row in listG.chunked(3)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                            for (m in row) {
                                val on = m.key in picked
                                Row(
                                    Modifier.weight(1f).clip(RoundedCornerShape(9.dp))
                                        .background(if (on) m.color.copy(alpha = 0.18f) else Kc.card)
                                        .border(if (on) 1.5.dp else 1.dp, if (on) m.color else Kc.line, RoundedCornerShape(9.dp))
                                        .clickable {
                                            if (on) picked.remove(m.key)
                                            else if (picked.size < 6) picked.add(m.key)
                                        }.padding(horizontal = 6.dp, vertical = 7.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.Center,
                                ) {
                                    Box(Modifier.size(7.dp).background(m.color, CircleShape))
                                    Spacer(Modifier.width(4.dp))
                                    Text(m.short, fontSize = 11.5.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Medium, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                            repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                        }
                    }
                }
                OutlinedTextField(
                    value = prompt,
                    onValueChange = { prompt = it },
                    modifier = Modifier.fillMaxWidth(),
                    minLines = 2, maxLines = 4,
                    placeholder = { Text("Consigne envoyée en parallèle (facultatif)…", fontSize = 12.5.sp) },
                )
            }
        },
        confirmButton = {
            TextButton(
                enabled = picked.isNotEmpty(),
                onClick = {
                    val chosen = picked.mapNotNull { k -> avail.firstOrNull { it.key == k } }
                    if (chosen.isNotEmpty()) onLaunch(chosen, prompt)
                },
            ) {
                Text(if (prompt.isBlank()) "Ouvrir ${picked.size}" else "Envoyer à ${picked.size}", fontWeight = FontWeight.Bold, color = Kc.clay)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Annuler", color = Kc.mute) } },
    )
}

/** Catalogue partage des modeles d'acces rapide (Sessions + Mails, 08/12) */
data class QuickModel(val key: String, val name: String, val short: String, val sub: String, val group: String, val kind: String, val arg: String, val color: Color)
fun quickModelCatalog(): List<QuickModel> = listOf(
    QuickModel("fable", "Fable", "Fable", "le + fort", "CLAUDE", "claude", "fable", Kc.fable),
    QuickModel("opus", "Opus", "Opus", "puissant", "CLAUDE", "claude", "opus", Kc.opus),
    QuickModel("sonnet", "Sonnet", "Sonnet", "rapide", "CLAUDE", "claude", "sonnet", Kc.sonnet),
    QuickModel("neon", "Neon", "Neon", "le + fort", "GEMINI", "google", "gemini-4-neon-high", Kc.gNeon),
    QuickModel("carbon", "Carbon", "Carbon", "projets longs", "GEMINI", "google", "gemini-4-carbon-high", Kc.gCarbon),
    QuickModel("orchestrator", "Orchestrator", "Orch.", "planifie puis exécute", "GEMINI", "google", "gemini-pro-orchestrator-neon", Kc.gNeon),
    QuickModel("helium", "Helium", "Helium", "équilibré", "GEMINI", "google", "gemini-helium-medium", Kc.gHelium),
    QuickModel("hydrogen", "Hydrogen", "Hydro", "rapide", "GEMINI", "google", "gemini-4-hydrogen-medium", Kc.gHydrogen),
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
private fun SessionRow(s: SessionInfo, sel: Boolean, open: (String) -> Unit, pinned: Boolean = false, onActions: () -> Unit, compact: Boolean = false, picked: Boolean = false) {
    val waiting = s.status == "waiting"
    val stc = statusColor(s)
    val selC = if (stc == Kc.mute) Kc.clay else stc
    val rowBg = when { picked -> Kc.claySoft; waiting -> Kc.errBg; sel -> Kc.card; else -> Color.Transparent }
    Row(
        Modifier.fillMaxWidth().padding(horizontal = if (compact) 5.dp else 8.dp, vertical = if (compact) 1.5.dp else 2.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(rowBg)
            .then(if (picked || sel || waiting) Modifier.border(1.dp, if (picked) Kc.clay else if (waiting) Kc.err.copy(alpha = 0.45f) else selC.copy(alpha = 0.42f), RoundedCornerShape(12.dp)) else Modifier)
            .combinedClickable(onClick = { open(s.id) }, onLongClick = onActions)
            .padding(start = if (sel) 0.dp else if (compact) 7.dp else 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (sel) {
            Box(Modifier.padding(vertical = if (compact) 5.dp else 8.dp).width(3.dp).height(if (compact) 24.dp else 28.dp).clip(RoundedCornerShape(topEnd = 3.dp, bottomEnd = 3.dp)).background(selC))
            Spacer(Modifier.width(if (compact) 5.dp else 7.dp))
        }
        Box(Modifier.size(14.dp), contentAlignment = Alignment.Center) {
            if (picked) Text("✓", color = Kc.clay, fontWeight = FontWeight.ExtraBold, fontSize = 12.sp)
            else if (s.busy) Spinner(12) else if (s.bgN > 0) BgRing(13) else if (s.later) Box(Modifier.size(9.dp).border(1.5.dp, Kc.mute, CircleShape)) else Box(Modifier.size(8.5.dp).background(stc, CircleShape))
        }
        Spacer(Modifier.width(if (compact) 7.dp else 9.dp))
        Column(Modifier.weight(1f).padding(vertical = if (compact) 5.dp else 8.dp)) {
            Text(s.title, fontSize = if (compact) 13.5.sp else 14.sp, fontWeight = if (sel || s.unread || waiting) FontWeight.Bold else FontWeight.Medium, color = if (sel || s.unread || waiting) Kc.ink else Kc.ink.copy(alpha = 0.88f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                ModelBadge(s.model, s.agy)
                val ctxPct = if (s.ctxWin > 0 && s.ctxUsed > 0) (100 * s.ctxUsed / s.ctxWin).toInt() else -1
                Text(
                    listOf(statusLabel(s), if (s.queue.isNotEmpty()) s.queue.size.toString() + " en attente" else "", s.folder, if (ctxPct >= 0) "ctx $ctxPct %" else "", if (!s.busy && !waiting) ago(s.idleSince) else "").filter { it.isNotBlank() }.joinToString(" · "),
                    fontSize = if (compact) 10.5.sp else 11.sp,
                    color = if (waiting) Kc.err else if (s.goLabel.isNotEmpty() && !s.busy) Kc.ok else if (s.bgN > 0 && !s.busy) BgBlue else Kc.mute,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (s.unread) Box(Modifier.size(7.dp).background(Kc.clay, CircleShape))
        if (pinned) Text("★", fontSize = 12.sp, color = Kc.warn, modifier = Modifier.padding(start = 4.dp))
        IconButton(onClick = onActions, modifier = Modifier.size(if (compact) 30.dp else 34.dp)) { Icon(Icons.Default.MoreVert, "Actions", tint = Kc.mute, modifier = Modifier.size(17.dp)) }
    }
}

/** Etat d'un chantier, comme sur la page (11b-chantiers.js) : rang (au travail, attend, a l'arret, fini), couleur, texte. */
private fun chantierState(s: SessionInfo): Triple<Int, Color, String> = when {
    s.quotaAt > System.currentTimeMillis() -> Triple(2, Kc.warn, "Quota · reprend " + java.text.SimpleDateFormat("EEE HH:mm", java.util.Locale.FRENCH).format(java.util.Date(s.quotaAt)))
    s.memWait -> Triple(2, Kc.warn, "⏳ Attend la RAM du serveur")
    s.busy -> Triple(0, Kc.work, "Travaille…")
    s.bgN > 0 -> Triple(0, Kc.work, bgText(s))
    s.status == "waiting" -> Triple(1, Kc.err, "T’attend")
    s.canClose -> Triple(4, Kc.ok, "Fini")
    else -> Triple(3, Kc.mute, "En pause")
}
fun chantiersInOrder(l: List<SessionInfo>): List<SessionInfo> = l.filter { !it.later && it.chantier.isNotEmpty() }.distinctBy { it.id }
    .sortedWith(compareBy<SessionInfo> { chantierState(it).first }.thenBy { if (it.chantier == "•") "z" else it.chantier }.thenBy { it.created })
private fun chantierDur(ms: Long): String { val m = (ms / 60000).coerceAtLeast(0); return if (m < 60) "$m min" else (m / 60).toString() + " h " + (m % 60).toString().padStart(2, '0') }

/** Haut de l'onglet « Chantiers » : combien au travail, a l'arret, finis, et la barre d'avancement. */
@Composable
private fun ChantierSummary(l: List<SessionInfo>) {
    val r = l.map { chantierState(it).first }
    val work = r.count { it == 0 }; val done = r.count { it == 4 }; val stop = r.size - work - done
    Column(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("$work au travail", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Kc.work)
            if (stop > 0) Text("$stop à l’arrêt", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
            Text(if (done > 1) "$done finis" else "$done fini", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Kc.ok)
        }
        Spacer(Modifier.height(6.dp))
        Row(Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(999.dp)).background(Kc.line), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            for ((n, c) in listOf(done to Kc.ok, work to Kc.work, stop to Kc.mute.copy(alpha = 0.5f))) if (n > 0) Box(Modifier.weight(n.toFloat()).height(5.dp).background(c))
        }
    }
}

/** Ligne d'un chantier : numero, titre, etat, duree. 1 tap = ouvrir, appui long = menu contextuel. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ChantierRow(s: SessionInfo, sel: Boolean, open: () -> Unit, onActions: () -> Unit, compact: Boolean = false) {
    val (rank, c, label) = chantierState(s)
    val end = if (rank == 0 || s.idleSince <= 0) System.currentTimeMillis() else s.idleSince
    Row(
        Modifier.fillMaxWidth().padding(horizontal = if (compact) 5.dp else 8.dp, vertical = 2.dp).clip(RoundedCornerShape(12.dp))
            .background(if (rank == 1) Kc.errBg else if (sel) Kc.card else Color.Transparent)
            .then(if (sel) Modifier.border(1.dp, c.copy(alpha = 0.42f), RoundedCornerShape(12.dp)) else Modifier)
            .combinedClickable(onClick = open, onLongClick = onActions)
            .padding(start = if (compact) 7.dp else 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(s.chantier, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = c, maxLines = 1, textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            modifier = Modifier.width(30.dp).clip(RoundedCornerShape(7.dp)).background(c.copy(alpha = 0.13f)).padding(vertical = 3.dp))
        Spacer(Modifier.width(if (compact) 7.dp else 9.dp))
        Column(Modifier.weight(1f).padding(vertical = if (compact) 5.dp else 8.dp)) {
            Text(s.chantierTitle, fontSize = if (compact) 13.5.sp else 14.sp, fontWeight = if (sel) FontWeight.Bold else FontWeight.Medium, color = if (rank == 4) Kc.mute else Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(label + if (s.created > 0) " · " + chantierDur(end - s.created) else "", fontSize = if (compact) 10.5.sp else 11.sp, color = c, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        IconButton(onClick = onActions, modifier = Modifier.size(if (compact) 30.dp else 34.dp)) { Icon(Icons.Default.MoreVert, "Actions", tint = Kc.mute, modifier = Modifier.size(17.dp)) }
    }
}

/** Ligne dans l'onglet « Plus tard » : 1 tap = reactiver et ouvrir, appui long = menu contextuel. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun LaterSessionRow(s: SessionInfo, onResume: () -> Unit, onActions: () -> Unit, compact: Boolean = false) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = if (compact) 6.dp else 8.dp, vertical = 3.dp)
            .clip(RoundedCornerShape(13.dp)).background(Kc.card).border(1.dp, Kc.line.copy(alpha = 0.8f), RoundedCornerShape(13.dp))
            .combinedClickable(onClick = onResume, onLongClick = onActions)
            .padding(horizontal = 11.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(9.dp).border(1.5.dp, Kc.mute, CircleShape))
        Spacer(Modifier.width(9.dp))
        Column(Modifier.weight(1f)) {
            Text(s.title, fontSize = if (compact) 13.5.sp else 14.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(Modifier.padding(top = 2.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                ModelBadge(s.model, s.agy)
                val qTxt = if (s.quotaAt > System.currentTimeMillis()) "reprend " + java.text.SimpleDateFormat("HH:mm", java.util.Locale.FRENCH).format(java.util.Date(s.quotaAt)) else ""
                Text(listOf("éteinte", qTxt, s.folder, ago(s.idleSince)).filter { it.isNotBlank() }.joinToString(" · "), fontSize = 10.5.sp, color = if (qTxt.isNotEmpty()) Kc.warn else Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Spacer(Modifier.width(6.dp))
        Text("Réactiver", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Kc.clay,
            modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).clickable(onClick = onResume).padding(horizontal = 10.dp, vertical = 5.dp))
        IconButton(onClick = onActions, modifier = Modifier.size(30.dp)) { Icon(Icons.Default.MoreVert, "Actions", tint = Kc.mute, modifier = Modifier.size(17.dp)) }
    }
}

/** Menu contextuel tactile sur appui long (ou bouton ⋮) : gros boutons confortables (Epingler, Tuer/RAM, Plus tard, Fermer + actions secondaires). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SessionActionsSheet(
    s: SessionInfo,
    pinned: Boolean,
    canMoveUp: Boolean,
    canMoveDown: Boolean,
    onDismiss: () -> Unit,
    onPin: () -> Unit,
    onMove: (Int) -> Unit,
    onSelectBatch: (() -> Unit)? = null,
    onRename: () -> Unit,
    open: (String) -> Unit,
) {
    val st = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var closeArmed by remember(s.id) { mutableStateOf(false) }
    var handoffOpen by remember(s.id) { mutableStateOf(false) }
    val paused = s.napped && s.status == "stopped" && s.quotaAt == 0L
    val running = s.status in listOf("working", "waiting", "starting")

    fun act(path: String, b: JSONObject = JSONObject(), msg: String = "") {
        onDismiss()
        scope.launch {
            try {
                Sessions.op(path, s.id, b)
                if (msg.isNotEmpty()) Toast.makeText(ctx, msg, Toast.LENGTH_SHORT).show()
            } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
        }
    }

    @Composable fun BigAction(
        icon: androidx.compose.ui.graphics.vector.ImageVector,
        title: String,
        sub: String,
        tint: Color,
        fill: Boolean = false,
        enabled: Boolean = true,
        onClick: () -> Unit,
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).clip(RoundedCornerShape(14.dp))
                .background(if (fill) tint else tint.copy(alpha = if (enabled) 0.09f else 0.04f))
                .border(1.dp, if (fill) tint else tint.copy(alpha = if (enabled) 0.28f else 0.12f), RoundedCornerShape(14.dp))
                .clickable(enabled = enabled, onClick = onClick)
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.size(38.dp).clip(CircleShape).background(if (fill) Color.White.copy(alpha = 0.22f) else tint.copy(alpha = if (enabled) 0.16f else 0.08f)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, null, tint = if (fill) Color.White else if (enabled) tint else Kc.mute, modifier = Modifier.size(20.dp))
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(title, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = if (fill) Color.White else if (enabled) Kc.ink else Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (sub.isNotBlank()) Text(sub, fontSize = 11.5.sp, color = if (fill) Color.White.copy(alpha = 0.85f) else Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = st, containerColor = Kc.card) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 22.dp).navigationBarsPadding(),
            verticalArrangement = Arrangement.spacedBy(9.dp),
        ) {
            // En-tete session
            Column(Modifier.padding(bottom = 2.dp)) {
                Text(s.title, fontSize = 16.5.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Row(Modifier.padding(top = 5.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    ModelBadge(s.model, s.agy)
                    Text(
                        listOf(statusLabel(s), if (s.ramMB > 0) "${s.ramMB} Mo de mémoire" else "0 Mo (éteinte)", s.folder).filter { it.isNotBlank() }.joinToString(" · "),
                        fontSize = 12.sp,
                        color = Kc.mute,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            // 4 grandes actions demandees : Epingler, Tuer (liberer RAM), Plus tard, Fermer
            if (!s.later) {
                BigAction(
                    Icons.Default.PushPin,
                    if (pinned) "Désépingler" else "Épingler en haut",
                    if (pinned) "Retirer des favoris en haut de la liste" else "Garder cette session tout en haut",
                    Kc.warn,
                ) { onDismiss(); onPin() }
            }
            if (!s.later) {
                BigAction(
                    Icons.Default.PowerSettingsNew,
                    if (paused) "Processus déjà éteint" else "Tuer le processus (libérer la mémoire)",
                    if (paused) "Elle repartira au prochain message"
                    else if (s.ramMB > 0) "Libère ~${s.ramMB} Mo · reste dans « En cours »"
                    else "Coupe le processus sans fermer la session",
                    Kc.sonnet,
                    enabled = !paused,
                ) {
                    act("/api/nap", JSONObject().put("manual", true).put("interrupt", running), "Processus arrêté · mémoire libérée")
                }
            }
            BigAction(
                Icons.Default.Schedule,
                if (s.later) "Réactiver maintenant" else "Mettre en « Plus tard »",
                if (s.later) "Remet dans « En cours » et ouvre la discussion" else "Met de côté et éteint le processus (0 mémoire)",
                Kc.clay,
            ) {
                if (s.later) {
                    onDismiss()
                    scope.launch {
                        try { Sessions.op("/api/later", s.id, JSONObject().put("on", false)); open(s.id) }
                        catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                    }
                } else {
                    act("/api/later", JSONObject().put("on", true), "Mise en « Plus tard »")
                }
            }
            BigAction(
                Icons.Default.Close,
                if (closeArmed) "Confirmer la fermeture" else "Fermer la session",
                if (closeArmed) "Touche encore pour fermer définitivement" else if (running) "Attention : cette session est en cours de travail" else "Ferme la session (retrouvable dans Récentes)",
                Kc.err,
                fill = closeArmed,
            ) {
                if (running && !closeArmed) closeArmed = true
                else act("/api/close", JSONObject().put("force", true), "Session fermée")
            }

            // Actions secondaires compactes en grille
            HorizontalDivider(color = Kc.line.copy(alpha = 0.6f), modifier = Modifier.padding(vertical = 2.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                @Composable fun SmallChip(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, tint: Color = Kc.ink, onClick: () -> Unit) =
                    Row(
                        Modifier.weight(1f).height(42.dp).clip(RoundedCornerShape(11.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(11.dp)).clickable(onClick = onClick).padding(horizontal = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Center,
                    ) {
                        Icon(icon, null, tint = tint, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(5.dp))
                        Text(label, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = tint, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                SmallChip(Icons.Default.Edit, "Renommer") { onDismiss(); onRename() }
                if (onSelectBatch != null) SmallChip(Icons.Default.History, "Lot", Kc.clay) { onDismiss(); onSelectBatch() }
                if (running) SmallChip(Icons.Default.Stop, "Interrompre", Kc.err) { act("/api/interrupt", msg = "Interruption demandée") }
                if (canMoveUp) SmallChip(Icons.Default.ArrowUpward, "Monter") { onMove(-1); onDismiss() }
                if (canMoveDown) SmallChip(Icons.Default.ArrowDownward, "Descendre") { onMove(1); onDismiss() }
            }

            // Relais vers un autre modele (depliable pour ne pas charger le menu)
            Text(
                if (handoffOpen) "▾  Continuer sur un autre modèle" else "▸  Continuer sur un autre modèle…",
                fontSize = 12.5.sp,
                fontWeight = FontWeight.SemiBold,
                color = Kc.clay,
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable { handoffOpen = !handoffOpen }.padding(vertical = 6.dp, horizontal = 4.dp),
            )
            if (handoffOpen) {
                val isCx = s.engine == "codex" && !s.agy && !s.opencode
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for ((to, name) in listOf("codex" to "Codex", "opus" to "Claude Opus", "sonnet" to "Claude Sonnet").filter { (to, _) -> if (to == "codex") !isCx else isCx || s.agy || !s.model.contains(to, true) }) {
                        Text(
                            "Continuer avec $name",
                            fontSize = 13.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = Kc.ink,
                            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(11.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(11.dp))
                                .clickable {
                                    onDismiss()
                                    scope.launch { try { val r = Sessions.op("/api/handoff", s.id, JSONObject().put("to", to)); open(r.optString("id")) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
                                }.padding(horizontal = 12.dp, vertical = 10.dp),
                        )
                    }
                    if (!s.agy) Text(
                        "Continuer avec Gemini Neon",
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Kc.gNeon,
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(11.dp)).background(Kc.bg).border(1.dp, Kc.gNeon.copy(alpha = 0.4f), RoundedCornerShape(11.dp))
                            .clickable {
                                onDismiss()
                                scope.launch {
                                    try {
                                        Sessions.continueHere(s.id, "agy", "gemini-4-neon-high")
                                        open(s.id)
                                    } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                                }
                            }.padding(horizontal = 12.dp, vertical = 10.dp),
                    )
                    if (!s.opencode) Text(
                        "Continuer avec OpenCode Neon",
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Kc.fable,
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(11.dp)).background(Kc.bg).border(1.dp, Kc.fable.copy(alpha = 0.4f), RoundedCornerShape(11.dp))
                            .clickable {
                                onDismiss()
                                scope.launch {
                                    try {
                                        Sessions.continueHere(s.id, "opencode", "google-ai-plan/gemini-4-neon")
                                        open(s.id)
                                    } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                                }
                            }.padding(horizontal = 12.dp, vertical = 10.dp),
                    )
                }
            }
        }
    }
}

/** Chercher un mot dans TOUTES les conversations (90 jours) puis la rouvrir (reprise, comme l'historique de la page). */
@Composable
private fun SearchDialog(autoFocus: Boolean = true, onDone: (String?) -> Unit) {
    var q by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var res by remember { mutableStateOf<org.json.JSONArray?>(null) }
    var opening by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var archive by remember { mutableStateOf<JSONObject?>(null) }
    fun go() {
        val ask = q.trim(); if (ask.length < 2) return; busy = true
        scope.launch {
            try { val r = Net.getArray("/api/search?q=" + java.net.URLEncoder.encode(ask, "UTF-8")); if (q.trim() == ask) res = r } // reponse d'une frappe plus ancienne : ignoree
            catch (e: Exception) { if (q.trim() == ask) me.icall.klonidesk.toastErr(ctx, e) }
            if (q.trim() == ask) busy = false
        }
    }
    val opened by Sessions.list.collectAsState()
    archive?.let { a -> ArchiveReader(a, onBack = { archive = null }, onOpen = { archive = null; onDone(it) }); return }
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
                    val eng = x.optString("engine")
                    // 24/12 : une session deja ouverte s'affiche (avant : une copie s'ouvrait a cote) ; un journal efface se lit (avant : session cassee)
                    val live = x.optString("open").takeIf { o -> o.isNotEmpty() && opened.any { it.id == o } }
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(12.dp)).clickable(enabled = !opening) {
                        if (live != null) { Sessions.markFound(live, q.trim()); onDone(live); return@clickable }
                        opening = true
                        scope.launch {
                            try {
                                if (x.optBoolean("archive")) { archive = Net.getJson("/api/archive?id=" + java.net.URLEncoder.encode(x.optString("id"), "UTF-8")); opening = false; return@launch }
                                val body = if (eng.isNotEmpty()) JSONObject().put("resumeEngine", x.optString("id")).put("title", x.optString("title"))
                                else JSONObject().put("cwd", x.optString("cwd")).put("resume", x.optString("id")).put("title", x.optString("title"))
                                val n = Net.post("/api/new", body)
                                Sessions.markFound(n.optString("id"), q.trim()); onDone(n.optString("id"))
                            } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                            opening = false
                        }
                    }.padding(12.dp)) {
                        Text(x.optString("title"), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text((if (live != null) "ouverte · " else if (x.optBoolean("archive")) "à lire · " else "") + ago(x.optLong("mtime")) + when (eng) { "agy" -> " · Google"; "codex" -> " · Codex"; "opencode" -> " · OpenCode"; else -> "" },
                            fontSize = 11.5.sp, color = if (live != null) Kc.ok else Kc.mute)
                        Text(x.optString("who") + " : " + x.optString("snippet"), fontSize = 12.sp, color = Kc.mute, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 3.dp))
                    }
                }
            }
        }
        }
    }
}


/** Discussion effacee du serveur : ce qu'il en reste (mes messages, la derniere reponse), a lire ou a reprendre dans une session neuve. */
@Composable
private fun ArchiveReader(a: JSONObject, onBack: () -> Unit, onOpen: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var busy by remember { mutableStateOf(false) }
    val mine = remember(a) { a.optJSONArray("mine")?.let { m -> List(m.length()) { m.optString(it).replace(Regex("<command-message>[^<]*</command-message>"), "").replace(Regex("</?command-[a-z]+>"), " ").trim() } }.orEmpty().filter { it.isNotBlank() } }
    val last = a.optString("last"); val title = a.optString("title")
    androidx.compose.ui.window.Dialog(onDismissRequest = onBack, properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Box(Modifier.fillMaxSize().background(Kc.bg).statusBarsPadding().navigationBarsPadding(), contentAlignment = Alignment.TopCenter) {
            Column(Modifier.widthIn(max = 760.dp).fillMaxSize()) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour", tint = Kc.ink) }
                    Column(Modifier.weight(1f).padding(end = 10.dp)) {
                        Text(title, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Text(a.optString("date") + " · la discussion complète a été effacée", fontSize = 11.5.sp, color = Kc.mute)
                    }
                }
                LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    item { Text("TES MESSAGES", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.mute) }
                    items(mine.size) { i -> Text(mine[i], fontSize = 14.sp, color = Kc.ink, modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.card).padding(10.dp)) }
                    if (last.isNotBlank()) { item { Text("DERNIÈRE RÉPONSE", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.padding(top = 6.dp)) }; item { Markdown(last, 14) } }
                }
                // rien n'est envoye tout seul : le texte attend dans la saisie de la nouvelle session
                androidx.compose.material3.Button(enabled = !busy, onClick = {
                    busy = true
                    scope.launch {
                        try {
                            val id = Net.post("/api/new", JSONObject().put("title", title).apply { if (Store.newCwd.isNotBlank()) put("cwd", Store.newCwd) }).optString("id")
                            Store.setDraft(id, "Je reprends une discussion du " + a.optString("date") + " (« " + title + " »). Résumé gardé :\n\nMes messages :\n" + mine.joinToString("\n") { "- $it" } + "\n\nDernière réponse :\n" + last + "\n\nOù en est-on ?")
                            onOpen(id)
                        } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                        busy = false
                    }
                }, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp)) { Text(if (busy) "Ouverture…" else "Reprendre dans une nouvelle session") }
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
