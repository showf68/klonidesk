package me.icall.klonidesk.ui

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.focus.focusTarget
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.icall.klonidesk.Net
import me.icall.klonidesk.Sessions
import me.icall.klonidesk.VoiceHub
import org.json.JSONObject

/**
 * Ecran principal, comme la page sur un telephone : cinq panneaux (tablette : cote a cote, voir layoutOf) cote a cote qu'on fait glisser du doigt.
 *   tout a gauche = les mails (label traiting, 22/11)  ·  les sessions  ·  la conversation  ·  les infos de la session  ·  l'ACCUEIL (12/12 : services connectes, quotas, reglages)
 * Glisser vers la droite = panneau de gauche ; glisser vers la gauche = panneau de droite.
 * Retour (12/12, l’utilisateur) : UN appui = le panneau juste a gauche ; DEUX appuis rapides = fermer l'appli.
 * `startPage` et `go()` gardent la numerotation d'origine (0 sessions, 1 conversation, 2 infos, 3 accueil) : les mails sont a -1,
 * le pager decale d'un cran (index 0 = mails) pour que MainActivity et les intents n'aient rien a changer.
 */
/** 12/12 : largeur de l'ecran -> mise en page. Telephone = 5 panneaux ; tablette = panneaux cote a cote (detecte tout seul, suit la rotation). */
enum class Layout { PHONE, MID, WIDE }
@Composable
fun layoutOf(): Layout { val w = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp; return if (w >= 900) Layout.WIDE else if (w >= 600) Layout.MID else Layout.PHONE }

/** Derniere ouverture exterieure deja faite (voir MainActivity.nav) */
private var navSeen = 0L

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun Home(current: String?, startPage: Int, nav: Pair<Long, Int> = 0L to 1, setCurrent: (String) -> Unit, onPageChange: (Int) -> Unit = {}, shared: String?, sharedImage: Uri?, onShared: () -> Unit, settings: () -> Unit, superchrome: () -> Unit, costs: () -> Unit = {}, tasks: () -> Unit = {}, sharedFile: Uri? = null, openClok: (ClokRun, Boolean, ClokBestLaunch?) -> Unit = { _, _, _ -> }, pendingAmpToken: String? = null, onAmpHandled: () -> Unit = {}) {
    val lay = layoutOf()
    // panneaux logiques : -1 mails (avec bascule de boite en haut), 0 sessions, 1 conversation, 2 infos, 3 accueil, 4 serveurs
    fun pageOf(p: Int): Int = when (lay) {
        Layout.PHONE -> p + 1
        Layout.MID -> when (p) { -1 -> 0; 0, 1 -> 1; 2 -> 2; 3 -> 3; else -> 4 }   // mails · [sessions | conversation] · infos · accueil · serveurs
        Layout.WIDE -> when (p) { -1 -> 0; 0, 1, 2 -> 1; 3 -> 2; else -> 3 }       // mails · [sessions | conversation | infos] · accueil · serveurs
    }
    fun logicalOf(i: Int): Int = when (lay) {
        Layout.PHONE -> i - 1
        Layout.MID -> when (i) { 0 -> -1; 1 -> 1; 2 -> 2; 3 -> 3; else -> 4 }
        Layout.WIDE -> when (i) { 0 -> -1; 1 -> 1; 2 -> 3; else -> 4 }
    }
    val count = when (lay) { Layout.PHONE -> 6; Layout.MID -> 5; Layout.WIDE -> 4 }
    // 24/12 : part TOUJOURS de startPage (gardee par MainActivity quand l'ecran est recree). Avec rememberPagerState, Android rendait la page d'avant la rotation
    val pager = remember(lay) { androidx.compose.foundation.pager.PagerState(currentPage = pageOf(startPage)) { count } }
    val scope = rememberCoroutineScope()
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val focusMgr = LocalFocusManager.current
    val list by Sessions.list.collectAsState()
    val serverMem by Sessions.serverMem.collectAsState()
    // 24/12 (telephones a touches) : changer de session enleve l'element qui avait le focus ; Android le redonne au premier bouton de la liste, et le pager
    // ramene l'ecran dessus. Effacer le focus ne sert a rien (il revient aussitot sur la liste) : chaque page a SA place de focus, et le focus suit la page.
    val keys = androidx.compose.ui.platform.LocalInputModeManager.current
    fun byKeys() = keys.inputMode == androidx.compose.ui.input.InputMode.Keyboard
    val pageFocus = remember { List(6) { androidx.compose.ui.focus.FocusRequester() } }
    val pageHas = remember { BooleanArray(6) }; val pageAllow = remember { BooleanArray(6) } // ouvert le temps de la demande : sinon « Retour » s'arreterait d'abord sur cette place invisible
    fun focusPage(p: Int) { if (byKeys() && !pageHas[p]) { pageAllow[p] = true; runCatching { pageFocus[p].requestFocus() }; pageAllow[p] = false } } // page pas encore dessinee : la regle « page posee » le refera
    var pinChatUntil by remember { mutableLongStateOf(0L) }
    fun holdChat(ms: Long = 800L) { if (lay == Layout.PHONE && byKeys()) { pinChatUntil = System.currentTimeMillis() + ms; focusPage(pageOf(1)) } }
    val winFocus = androidx.compose.ui.platform.LocalWindowInfo.current.isWindowFocused // retour dans l'appli, ecran recree : Android redonne le focus au premier bouton
    LaunchedEffect(winFocus) { if (winFocus) { if (current != null && pager.settledPage == pageOf(1)) holdChat(1500L) else focusPage(pager.settledPage) } }
    LaunchedEffect(pager.settledPage, current) { if (current != null && lay == Layout.PHONE && pager.settledPage == pageOf(1)) holdChat() else focusPage(pager.settledPage) }
    fun go(p: Int) = scope.launch { if (p == 1) holdChat() else pinChatUntil = 0L; pager.animateScrollToPage(pageOf(p)) }
    // 21/12 : surveillance globale sante serveur (RAM critique / I/O disque sature) -> bandeau discret partout
    var memSnoozeUntil by remember { mutableLongStateOf(0L) }
    var reloadArm by remember { mutableStateOf(false) }
    var memBusy by remember { mutableStateOf(false) }
    LaunchedEffect(reloadArm) { if (reloadArm) { delay(4000); reloadArm = false } }
    LaunchedEffect(Unit) {
        while (true) {
            if (Sessions.fg) {
                try { Sessions.serverMem.value = Net.getJson("/api/mem") } catch (_: Exception) { }
            }
            delay(30_000)
        }
    }
    // 13/12 : retenir la page courante sur settledPage ; 21/12 : PromptNav mis a jour IMMEDIATEMENT sur currentPage + anti-rebond focus sur changement de session
    LaunchedEffect(pager.currentPage) {
        if (lay == Layout.PHONE && System.currentTimeMillis() < pinChatUntil && pager.currentPage != pageOf(1)) {
            pager.scrollToPage(pageOf(1))
        }
    }
    val logicalNow = logicalOf(pager.currentPage)
    androidx.compose.runtime.SideEffect {
        me.icall.klonidesk.PromptNav.isPhoneLayout = (lay == Layout.PHONE)
        me.icall.klonidesk.PromptNav.chatShown = (logicalNow == 1 && current != null)
        me.icall.klonidesk.PromptNav.mailsShown = (logicalNow == -1)
        me.icall.klonidesk.PromptNav.onSessionStep = { dir ->
            val curId = current
            val liveAll = Sessions.list.value
            val curObj = liveAll.firstOrNull { it.id == curId }
            val inLater = curObj?.later == true
            val inChantier = !inLater && !curObj?.chantier.isNullOrEmpty()
            val pool = liveAll.filter { it.later == inLater && (inLater || it.chantier.isNotEmpty() == inChantier) }
            val liveMap = pool.associateBy { it.id }
            val ordered = if (inChantier) chantiersInOrder(pool).map { it.id } else if (!inLater) {
                val fromUi = Sessions.orderedActiveIds.filter { it in liveMap }
                val missing = pool.map { it.id }.filter { it !in fromUi }
                fromUi + missing
            } else {
                pool.sortedByDescending { it.idleSince }.map { it.id }
            }
            if (ordered.size <= 1) {
                android.widget.Toast.makeText(ctx, "Une seule session ouverte", android.widget.Toast.LENGTH_SHORT).show()
                true
            } else {
                val idx = ordered.indexOf(curId)
                val targetIdx = if (idx < 0) 0 else (idx + dir).coerceIn(0, ordered.lastIndex)
                if (targetIdx == idx) {
                    android.widget.Toast.makeText(ctx, if (dir > 0) "Dernière session" else "Première session", android.widget.Toast.LENGTH_SHORT).show()
                    true
                } else {
                    val nextId = ordered[targetIdx]
                    focusMgr.clearFocus(force = true)
                    pinChatUntil = System.currentTimeMillis() + 800L
                    setCurrent(nextId)
                    val title = liveMap[nextId]?.title ?: "Session"
                    android.widget.Toast.makeText(ctx, "${targetIdx + 1}/${ordered.size} · $title", android.widget.Toast.LENGTH_SHORT).show()
                    true
                }
            }
        }
    }
    // tablette ou telephone couche : liste et discussion sont sur la MEME page ; garder celle qu'on lisait, pour la retrouver en redressant
    LaunchedEffect(pager.settledPage, lay) { val l = if (pageOf(startPage) == pager.settledPage) startPage else logicalOf(pager.settledPage); onPageChange(l) }
    // 12/12 : ordre « page n » du pilotage a distance (-1 mails, 0 sessions, 1 discussion, 2 infos, 3 accueil)
    val rPage by me.icall.klonidesk.RemoteCtl.page.collectAsState()
    androidx.compose.runtime.LaunchedEffect(rPage) { if (rPage != -99) { go(rPage); me.icall.klonidesk.RemoteCtl.page.value = -99 } }
    // INTERDIT (24/12) : ne jamais remettre ici « startPage change => faire defiler » : la page posee ecrit startPage, qui refaisait defiler, sans fin
    // (liste et discussion alternaient 2 fois par seconde apres une rotation). Tout ordre venu de l'exterieur passe par nav, tout geste par go().
    // 24/12 : notification touchee pendant que l'ecran glisse (juste apres « Retour ») : la page demandee gagne sur le glissement en cours
    LaunchedEffect(nav) {
        if (nav.first == 0L || nav.first == navSeen) return@LaunchedEffect // une fois : revenir des Reglages ne rejoue pas
        if (nav.second == 1) holdChat()
        navSeen = nav.first; pager.scrollToPage(pageOf(nav.second))
    }
    // 12/12 : retour = panneau de gauche ; 2e appui en moins de 0,6 s = fermer l'appli (tout a gauche : un petit mot le dit)
    var activeClok by remember { mutableStateOf<Triple<ClokRun, Boolean, ClokBestLaunch?>?>(null) }
    var lastBack by androidx.compose.runtime.remember { androidx.compose.runtime.mutableLongStateOf(0L) }
    BackHandler(enabled = true) {
        if (activeClok != null) { activeClok = null; return@BackHandler }
        pinChatUntil = 0L
        val now = System.currentTimeMillis()
        if (pager.currentPage < pageOf(0)) { lastBack = 0L; scope.launch { pager.animateScrollToPage(pager.currentPage + 1) }; return@BackHandler }
        if (now - lastBack < 600L) { (ctx as? android.app.Activity)?.finish(); return@BackHandler }
        lastBack = now
        // 17/12 + 21/12 : mails -> retour vers Sessions ; a droite de Sessions -> 1 cran vers la gauche ; Sessions -> double retour ferme
        if (pager.currentPage > pageOf(0)) scope.launch { pager.animateScrollToPage(pager.currentPage - 1) }
        else android.widget.Toast.makeText(ctx, "Appuie encore une fois pour fermer", android.widget.Toast.LENGTH_SHORT).show()
    }
    // 22/11 + 08/12 + 13/12 : la session affichee a ete fermee => telephone : retour liste ; tablette : bascule sur la 1re restante
    LaunchedEffect(current, list) {
        if (current != null && list.isNotEmpty() && list.none { it.id == current }) {
            kotlinx.coroutines.delay(900)
            val nowList = Sessions.list.value
            if (nowList.none { it.id == current }) {
                if (lay == Layout.PHONE && pager.currentPage in pageOf(1)..pageOf(2)) pager.animateScrollToPage(pageOf(0))
                else if (lay != Layout.PHONE) nowList.firstOrNull { it.inNow }?.let { setCurrent(it.id) }
            }
        }
    }
    // 12/12 (tablette) : masquer / remontrer les panneaux de gauche (sessions) et de droite (infos), comme les boutons du site ; garde par appareil
    val uiPrefs = remember { ctx.getSharedPreferences("kd_ui", 0) }
    var hideL by remember { androidx.compose.runtime.mutableStateOf(uiPrefs.getBoolean("hideL", false)) }
    var hideR by remember { androidx.compose.runtime.mutableStateOf(uiPrefs.getBoolean("hideR", false)) }
    @Composable fun Mails() = MailsPane(active = pager.currentPage == pageOf(-1), openSession = { setCurrent(it); go(1) }, toSessions = { go(0) }, toHome = { go(3) }, wide = lay != Layout.PHONE)
    @Composable fun Sess() = SessionsPane(current, shown = lay != Layout.PHONE || pager.currentPage == pageOf(0), open = { activeClok = null; focusMgr.clearFocus(force = true); setCurrent(it); go(1) }, settings = settings, superchrome = superchrome, costs = costs, tasks = tasks, toMails = if (lay != Layout.PHONE) ({ go(-1) }) else null, toHome = if (lay != Layout.PHONE) ({ go(3) }) else null, toServers = if (lay != Layout.PHONE) ({ go(4) }) else null, openClok = { run, canStop, best -> if (lay == Layout.PHONE) openClok(run, canStop, best) else { activeClok = Triple(run, canStop, best); go(1) } }, pendingAmpToken = pendingAmpToken, onAmpHandled = onAmpHandled)
    // key : tout l'etat de l'ecran (defilement, saisie, dictee) appartient a UNE session ; en changer repart de zero
    @Composable fun Chat(menu: () -> Unit = { go(0) }, info: () -> Unit = { go(2) }) = if (current != null) androidx.compose.runtime.key(current) { ChatScreen(current, shared, sharedImage, onShared, back = { go(0) }, info = info, menu = menu, sharedFile = sharedFile, openSession = { setCurrent(it) }) } else Empty(list.isEmpty()) { if (lay != Layout.PHONE) { hideL = false; uiPrefs.edit().putBoolean("hideL", false).apply() } else go(0) }
    val infoActive = when (lay) {
        Layout.WIDE -> pager.currentPage == pageOf(1) && !hideR
        else -> pager.currentPage == pageOf(2)
    }
    @Composable fun Info() = androidx.compose.runtime.key(current) { InfoPane(current, active = infoActive, onClosed = { go(0) }) }
    @Composable fun Home2() = AccueilPane(active = pager.currentPage == pageOf(3), settings = settings, superchrome = superchrome, costs = costs, tasks = tasks)
    @Composable fun Fleet() = ServersPane(active = pager.currentPage == pageOf(4), toSessions = { go(0) }, wide = lay != Layout.PHONE)
    // 13/12 (tablette) : poignees fines dans la bordure (dans la Row, JAMAIS par-dessus le texte de la discussion)
    @Composable fun EdgeRail(txt: String, onClick: () -> Unit) = Box(
        Modifier.fillMaxHeight().width(14.dp).background(Kc.bg).clickable(onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        Box(Modifier.fillMaxHeight().width(1.dp).background(Kc.line))
        Box(Modifier.size(width = 14.dp, height = 44.dp).clip(RoundedCornerShape(7.dp)).background(Kc.card).border(1.dp, Kc.line.copy(alpha = 0.7f), RoundedCornerShape(7.dp)), contentAlignment = Alignment.Center) {
            Text(txt, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
        }
    }
    @Composable fun Tablet(sessW: Int, withInfo: Boolean) = Row(Modifier.fillMaxSize()) {
        AnimatedVisibility(!hideL, enter = expandHorizontally(tween(200), expandFrom = Alignment.Start) + fadeIn(tween(160)), exit = shrinkHorizontally(tween(180), shrinkTowards = Alignment.Start) + fadeOut(tween(120))) {
            Box(Modifier.fillMaxHeight().width(sessW.dp)) { Sess() }
        }
        EdgeRail(if (hideL) "›" else "‹") { hideL = !hideL; uiPrefs.edit().putBoolean("hideL", hideL).apply() }
        Box(Modifier.fillMaxHeight().weight(1f)) {
            val ct = activeClok
            if (ct != null) {
                // 21/12 : mode Tablette Studio — suivi CLOK en direct cote a cote avec la barre laterale Sessions/AMP
                androidx.compose.runtime.key(ct.first.id) {
                    ClokLiveScreen(
                        run = ct.first,
                        canStop = ct.second,
                        bestLaunch = ct.third,
                        back = { activeClok = null },
                        openSession = { activeClok = null; setCurrent(it); go(1) },
                    )
                }
            } else {
                // 12/12 : sur tablette, ☰ et ⓘ de l'en-tete masquent / remontrent les panneaux (comme le site)
                Chat(menu = { hideL = !hideL; uiPrefs.edit().putBoolean("hideL", hideL).apply() }, info = { if (withInfo) { hideR = !hideR; uiPrefs.edit().putBoolean("hideR", hideR).apply() } else go(2) })
            }
        }
        if (withInfo && activeClok == null) {
            EdgeRail(if (hideR) "‹" else "›") { hideR = !hideR; uiPrefs.edit().putBoolean("hideR", hideR).apply() }
            AnimatedVisibility(!hideR, enter = expandHorizontally(tween(200), expandFrom = Alignment.End) + fadeIn(tween(160)), exit = shrinkHorizontally(tween(180), shrinkTowards = Alignment.End) + fadeOut(tween(120))) {
                Box(Modifier.fillMaxHeight().width(300.dp)) { Info() }
            }
        }
    }

    val memTot = serverMem?.optLong("totalMB") ?: 0L
    val memAvail = serverMem?.optLong("availMB") ?: 0L
    val ramPctAlert = if (serverMem != null && memTot > 0) serverMem!!.optInt("pct", (100 * (memTot - memAvail) / memTot).toInt()) else 0
    val ramHoldAlert = serverMem?.optInt("hold", 85) ?: 85
    val ioPctAlert = if (serverMem != null && !serverMem!!.isNull("ioPct")) serverMem!!.optInt("ioPct") else 0
    val ioDAlert = serverMem?.optInt("ioD", 0) ?: 0
    val ramCrit = memTot > 0 && ramPctAlert >= ramHoldAlert
    val ioCrit = ioDAlert >= 2 && ioPctAlert >= 25
    val showServerAlert = (ramCrit || ioCrit) && System.currentTimeMillis() > memSnoozeUntil

    // 22/12 : session creee hors ligne, enfin nee sur le serveur : on continue dedans sans rien faire
    val remap by me.icall.klonidesk.Outbox.remap.collectAsState()
    LaunchedEffect(remap, current) { remap[current]?.let { setCurrent(it) } }
    androidx.compose.runtime.SideEffect { me.icall.klonidesk.ErrLog.screen = when (logicalNow) { -1 -> "Mails"; 0 -> "Sessions"; 1 -> "Conversation"; 2 -> "Infos"; 3 -> "Accueil"; else -> "Serveurs" } }

    Column(Modifier.fillMaxSize()) {
        NetBar(openSession = { setCurrent(it); go(1) })
        if (showServerAlert) {
            val alertColor = if (ramCrit) Kc.err else Kc.warn
            val alertText = buildString {
                append("⚠ ").append(me.icall.klonidesk.Store.serverName)
                if (ramCrit) append(" · mémoire ").append(ramPctAlert).append(" %")
                if (ioCrit) append(" · disque lent (").append(ioPctAlert).append(" %)")
            }
            Row(
                Modifier.fillMaxWidth().background(alertColor.copy(alpha = if (Kc.dark) 0.22f else 0.14f))
                    .border(0.75.dp, alertColor.copy(alpha = 0.45f))
                    .padding(horizontal = 10.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(alertText, fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = alertColor, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Text("Libérer", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Color.White,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.clay).clickable(enabled = !memBusy) {
                        memBusy = true
                        scope.launch {
                            val idle = Sessions.list.value.filter { !it.later && it.status != "working" && it.status != "waiting" && (it.engine != "codex" || it.agy || it.opencode) && it.ramMB > 0 }
                            if (idle.isEmpty()) android.widget.Toast.makeText(ctx, "Aucune session inactive à mettre en pause", android.widget.Toast.LENGTH_SHORT).show()
                            else {
                                var n = 0
                                for (x in idle) try { Sessions.op("/api/nap", x.id); n++ } catch (_: Exception) { }
                                android.widget.Toast.makeText(ctx, "$n session(s) mises en pause", android.widget.Toast.LENGTH_SHORT).show()
                                try { Sessions.serverMem.value = Net.getJson("/api/mem") } catch (_: Exception) { }
                            }
                            memBusy = false
                        }
                    }.padding(horizontal = 8.dp, vertical = 4.dp))
                Text(if (reloadArm) "Confirmer ?" else "Relancer", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = if (reloadArm) Color.White else alertColor,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (reloadArm) Kc.err else Kc.card).border(1.dp, alertColor.copy(alpha = 0.55f), RoundedCornerShape(999.dp)).clickable(enabled = !memBusy) {
                        if (!reloadArm) reloadArm = true
                        else {
                            reloadArm = false; memBusy = true
                            scope.launch {
                                try {
                                    val r = Net.post("/api/reload-server", JSONObject().put("force", false))
                                    val b = r.optInt("busy")
                                    android.widget.Toast.makeText(ctx, if (b == 0) "Serveur en cours de relance…" else "Relance programmée après $b session(s)", android.widget.Toast.LENGTH_LONG).show()
                                } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                                memBusy = false
                            }
                        }
                    }.padding(horizontal = 8.dp, vertical = 4.dp))
                Text("✕", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = alertColor,
                    modifier = Modifier.clip(CircleShape).clickable { memSnoozeUntil = System.currentTimeMillis() + 300_000L }.padding(horizontal = 5.dp, vertical = 3.dp))
            }
        }
    Box(Modifier.weight(1f).fillMaxWidth()) {
        HorizontalPager(pager, Modifier.fillMaxSize().noZeroWidth(), beyondViewportPageCount = 1, key = { it }) { page ->
            Box(Modifier.fillMaxSize().focusRequester(pageFocus[page]).onFocusChanged { pageHas[page] = it.hasFocus }.focusProperties { canFocus = pageAllow[page] }.focusTarget()) { when (lay) {
                Layout.PHONE -> when (page) { 0 -> Mails(); 1 -> Sess(); 2 -> Chat(); 3 -> Info(); 4 -> Home2(); else -> Fleet() }
                Layout.MID -> when (page) { 0 -> Mails(); 1 -> Tablet(270, false); 2 -> Info(); 3 -> Home2(); else -> Fleet() }
                Layout.WIDE -> when (page) { 0 -> Mails(); 1 -> Tablet(280, true); 2 -> Home2(); else -> Fleet() }
            } }
        }
        // commande a autoriser / phrase d'un coffre demandees par le serveur (26/11, Approvals.kt)
        Approvals()
        // Retour de dictee globale (erreurs / envoi depuis un autre ecran, 13/12)
        LaunchedEffect(VoiceHub.errorEvent) { VoiceHub.errorEvent?.let { me.icall.klonidesk.ErrLog.note("dictée", it.second + if (it.second.startsWith("rien entendu")) " " + VoiceHub.lastTake else ""); android.widget.Toast.makeText(ctx, "Dictée : " + it.second, android.widget.Toast.LENGTH_LONG).show() } }
        // on parle souvent sans regarder l'ecran : une vibration des que le micro ne livre rien
        val hv = androidx.compose.ui.platform.LocalView.current
        LaunchedEffect(VoiceHub.deaf.isEmpty()) { if (VoiceHub.deaf.isNotEmpty()) hv.performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS) }
        LaunchedEffect(VoiceHub.sentEvent) { VoiceHub.sentEvent?.let { android.widget.Toast.makeText(ctx, it.second, android.widget.Toast.LENGTH_SHORT).show() } }
        // Bandeau flottant de dictee persistante (13/12, comme #dictfab sur le site) : visible quand on dicte hors de la session d'origine
        val dSid = VoiceHub.activeSid
        val onOriginChat = dSid != null && logicalOf(pager.currentPage) == 1 && current == dSid
        if ((VoiceHub.dictating || VoiceHub.finishing) && dSid != null && dSid != VoiceHub.DRAFT_SID && !onOriginChat) {
            Row(
                Modifier.align(Alignment.BottomCenter).padding(horizontal = 12.dp, vertical = 14.dp)
                    .shadow(10.dp, RoundedCornerShape(18.dp))
                    .clip(RoundedCornerShape(18.dp)).background(Kc.card)
                    .border(1.5.dp, Kc.err.copy(alpha = 0.7f), RoundedCornerShape(18.dp))
                    .padding(horizontal = 12.dp, vertical = 9.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                Box(Modifier.size(9.dp).background(Kc.err, CircleShape))
                Column(Modifier.weight(1f)) {
                    Text(
                        (if (VoiceHub.finishing) "Envoi…" else "Dictée") + " · " + VoiceHub.activeTitle,
                        fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                    val prev = VoiceHub.liveText.trim().takeLast(52)
                    if (VoiceHub.deaf.isNotEmpty()) Text("Je n'entends rien : " + VoiceHub.deaf, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.warn, maxLines = 2)
                    else if (prev.isNotBlank()) Text(prev, fontSize = 11.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Text("Retour", fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(999.dp))
                        .clickable { setCurrent(dSid); go(1) }.padding(horizontal = 10.dp, vertical = 5.dp))
                if (VoiceHub.dictating) {
                    val targetBusy = list.firstOrNull { it.id == dSid }?.busy == true
                    Text("Envoyer", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Color.White,
                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.clay)
                            .clickable { VoiceHub.stopAndSend(targetBusy) }.padding(horizontal = 11.dp, vertical = 5.dp))
                    Text("■", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.err,
                        modifier = Modifier.clip(CircleShape).background(Kc.errBg)
                            .clickable { VoiceHub.stopAndKeep() }.padding(horizontal = 8.dp, vertical = 4.dp))
                }
            }
        }
        // points discrets en haut (0 dp de hauteur perdue) : ou suis-je
        Row(Modifier.align(Alignment.TopCenter).padding(top = 2.dp), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            for (i in 0 until count) Box(Modifier.size(if (pager.currentPage == i) 14.dp else 5.dp, 3.dp).clip(RoundedCornerShape(2.dp)).background(if (pager.currentPage == i) Kc.clay else Kc.line).clickable { scope.launch { pager.animateScrollToPage(i) } })
        }
    }
    }
}

@Composable
private fun Empty(none: Boolean, open: () -> Unit) {
    Column(Modifier.fillMaxSize().background(Kc.bg).padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Box(Modifier.size(56.dp).clip(CircleShape).background(Kc.claySoft), contentAlignment = Alignment.Center) { Text("K", color = Kc.clay, fontSize = 26.sp, fontWeight = FontWeight.ExtraBold) }
        Text(if (none) "Aucune session ouverte" else "Choisis une session", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.padding(top = 14.dp))
        Text("Glisse vers la droite pour voir tes sessions,\nvers la gauche pour les infos et les quotas.", fontSize = 13.sp, color = Kc.mute, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 6.dp))
        Text("Voir les sessions", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.sp,
            modifier = Modifier.padding(top = 18.dp).clip(RoundedCornerShape(999.dp)).background(Kc.clay).clickable(onClick = open).padding(horizontal = 20.dp, vertical = 10.dp))
    }
}
