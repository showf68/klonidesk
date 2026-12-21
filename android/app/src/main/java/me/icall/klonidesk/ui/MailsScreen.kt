package me.icall.klonidesk.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.core.content.ContextCompat
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.icall.klonidesk.Net
import me.icall.klonidesk.ReloginException
import me.icall.klonidesk.Sessions
import org.json.JSONArray
import org.json.JSONObject

/*
 * Ecran MAILS v2 (23/11, l’utilisateur : « refais tres bien l'ecran du gmail, c'est pas assez agreable, ameliore-le a fond »).
 * Liste : groupee par jour (Aujourd'hui, Hier, Cette semaine...), lignes compactes dans des cartes (6-7 mails par ecran au lieu de 3),
 * non lus en gras + point, « Répondu » quand le dernier message est de nous, participants (« Menachem, moi »), recherche instantanee,
 * tirer pour actualiser, appui long = actions (IA, Traite, Gmail), sens hebreu = toute la ligne en miroir.
 * Fil : ordre chronologique (comme Gmail), anciens messages replies, le dernier ouvert et deja a l'ecran ; liens cliquables ;
 * mes messages teintes ; choix du modele dans une feuille du bas. La derniere liste est gardee : l'ecran s'ouvre plein.
 * Serveur : src/29-mails.js (unread, replied, who, cache des fils + lecture d'avance des 8 premiers).
 */

private class MailItem(val id: String, val subject: String, val from: String, val who: String, val date: Long, val n: Int, val snippet: String,
                       val unread: Boolean, val replied: Boolean, val important: Boolean)
private class MailMsg(val from: String, val email: String, val me: Boolean, val to: String, val cc: String, val date: String, val ts: Long, val body: String, val mid: String = "",
                      val html: String = "", val blocked: Int = 0, val blockedBy: String = "", val unread: Boolean = false)

private fun mailOf(o: JSONObject) = MailItem(o.optString("id"), o.optString("subject"), o.optString("from"), o.optString("who"), o.optLong("date"), o.optInt("n"),
    o.optString("snippet"), o.optBoolean("unread"), o.optBoolean("replied"), o.optBoolean("important"))
private fun msgsOf(a: JSONArray?) = if (a == null) emptyList() else List(a.length()) { i -> val o = a.getJSONObject(i)
    MailMsg(o.optString("from"), o.optString("email"), o.optBoolean("me"), o.optString("to"), o.optString("cc"), o.optString("date"), o.optLong("ts"), o.optString("body"), o.optString("mid"),
        o.optString("html"), o.optInt("blocked"), o.optJSONArray("blockedBy")?.let { a -> List(a.length()) { a.optString(it) }.filter { it.isNotBlank() }.joinToString(", ") } ?: "", o.optBoolean("unread")) }

/** Fils deja ouverts (memoire de l'appli) : rouvrir un mail = immediat, puis mise a jour discrete */
private object MailMem { val threads = HashMap<String, Pair<String, List<MailMsg>>>()
    /** pieces jointes deja demandees : message -> (fichiers sur le serveur, nombre de pieces trop lourdes) */
    val att = HashMap<String, Pair<List<String>, Int>>() }

/** Pastille ronde avec l'initiale de l'expediteur, couleur stable par nom (on repere un expediteur d'un coup d'oeil) */
private val AV_COLORS = listOf(0xFFC2603F, 0xFF3C6DB0, 0xFF8A5CC2, 0xFF10A37F, 0xFFB7791F, 0xFFD64545, 0xFF2A9D8F, 0xFF6B7A8F)
@Composable
private fun Avatar(name: String, size: Int = 40, strong: Boolean = false) {
    val clean = name.trim().trimStart('"', '\'', '«', ' ')
    val c = Color(AV_COLORS[Math.floorMod(clean.lowercase().hashCode(), AV_COLORS.size)])
    Box(Modifier.size(size.dp).clip(CircleShape).background(if (strong) c else c.copy(alpha = 0.15f)), contentAlignment = Alignment.Center) {
        Text(clean.take(1).uppercase().ifBlank { "?" }, color = if (strong) Color.White else c, fontWeight = FontWeight.ExtraBold, fontSize = (size * 0.42f).sp)
    }
}

private fun cal(ts: Long) = java.util.Calendar.getInstance().apply { timeInMillis = ts }
private fun dayNo(c: java.util.Calendar) = c.get(java.util.Calendar.YEAR) * 400 + c.get(java.util.Calendar.DAY_OF_YEAR)
private fun fmt(p: String, ts: Long) = java.text.SimpleDateFormat(p, java.util.Locale.FRENCH).format(java.util.Date(ts))
/** Rubrique de la liste : Aujourd'hui, Hier, Cette semaine, puis le mois (« Octobre 2026 ») */
private fun section(ts: Long): String {
    if (ts <= 0) return "Plus ancien"
    val now = java.util.Calendar.getInstance(); val d = dayNo(now) - dayNo(cal(ts))
    return when { d <= 0 -> "Aujourd'hui"; d == 1 -> "Hier"; d < 7 -> "Cette semaine"; else -> fmt(if (cal(ts).get(java.util.Calendar.YEAR) == now.get(java.util.Calendar.YEAR)) "MMMM" else "MMMM yyyy", ts).replaceFirstChar { it.uppercase() } }
}
/** Date d'une ligne : « 16:55 », « hier », « lun. », « 21 nov. » */
private fun rowDate(ts: Long): String {
    if (ts <= 0) return ""
    val d = dayNo(java.util.Calendar.getInstance()) - dayNo(cal(ts))
    return when { d <= 0 -> fmt("HH:mm", ts); d == 1 -> "hier"; d < 7 -> fmt("EEE", ts); else -> fmt("d MMM", ts) }
}
/** « Aujourd'hui 16:32 » / « Hier 09:10 » / « dim. 22 nov. 16:32 » */
private fun niceDate(ts: Long): String {
    if (ts <= 0) return ""
    val d = dayNo(java.util.Calendar.getInstance()) - dayNo(cal(ts)); val hm = fmt("HH:mm", ts)
    return when { d <= 0 -> "Aujourd'hui $hm"; d == 1 -> "Hier $hm"; cal(ts).get(java.util.Calendar.YEAR) == java.util.Calendar.getInstance().get(java.util.Calendar.YEAR) -> fmt("EEE d MMM", ts) + " " + hm; else -> fmt("d MMM yyyy", ts) + " " + hm }
}
private fun rtl(t: String) = dirOf(t) == TextDirection.Rtl

/** Squelette pendant le premier chargement : la forme de la liste apparait tout de suite */
@Composable
private fun Skeleton(rows: Int = 5) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp).clip(RoundedCornerShape(18.dp)).background(Kc.card)) {
        repeat(rows) { i ->
            if (i > 0) HorizontalDivider(color = Kc.line.copy(alpha = 0.6f), modifier = Modifier.padding(start = 66.dp))
            Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(40.dp).clip(CircleShape).background(Kc.line))
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Box(Modifier.fillMaxWidth(0.35f).height(10.dp).clip(RoundedCornerShape(5.dp)).background(Kc.line))
                    Spacer(Modifier.height(7.dp))
                    Box(Modifier.fillMaxWidth(0.8f).height(12.dp).clip(RoundedCornerShape(6.dp)).background(Kc.line))
                    Spacer(Modifier.height(6.dp))
                    Box(Modifier.fillMaxWidth(0.6f).height(9.dp).clip(RoundedCornerShape(5.dp)).background(Kc.line.copy(alpha = 0.6f)))
                }
            }
        }
    }
}

private fun openInGmail(ctx: android.content.Context, account: String, id: String) {
    try { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://mail.google.com/mail/u/" + account.ifBlank { "0" } + "/#all/" + id)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    catch (e: Exception) { Toast.makeText(ctx, "Gmail introuvable", Toast.LENGTH_SHORT).show() }
}

private data class MailBoxOpt(val id: String, val label: String, val email: String, val defaultLabel: String)

private val DEFAULT_MAIL_BOXES = listOf(
    MailBoxOpt("default", "Principal", "", "traiting"),
)

/**
 * Panneau tout a GAUCHE (22/11, l’utilisateur), avant la liste des sessions : les mails (boite y68 ou icalldev, bascule en 1 appui en haut).
 * Un toucher ouvre le fil, « Lancer l'IA » envoie le fil a un modele (nouvelle session avec le texte du mail, comme la copie Vmail Plus).
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun MailsPane(
    active: Boolean,
    openSession: (String) -> Unit,
    toSessions: () -> Unit = {},
    toHome: () -> Unit = {},
    wide: Boolean = false,
) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    val prefs = remember { ctx.getSharedPreferences("kloni", android.content.Context.MODE_PRIVATE) }
    var boxes by remember { mutableStateOf(DEFAULT_MAIL_BOXES) }
    var boxIdx by remember { mutableIntStateOf(0) }
    LaunchedEffect(active) {
        if (!active) return@LaunchedEffect
        try {
            val j = Net.getJson("/api/mail/boxes")
            val arr = j.optJSONArray("boxes")
            if (arr != null && arr.length() > 0) {
                val parsed = List(arr.length()) { i ->
                    val o = arr.getJSONObject(i)
                    val isDef = o.optBoolean("default") || i == 0
                    MailBoxOpt(
                        id = o.optString("id", "box$i"),
                        label = o.optString("label").ifBlank { o.optString("id", "Boîte ${i + 1}") },
                        email = if (isDef) "" else o.optString("email"),
                        defaultLabel = o.optString("defaultLabel", if (isDef) "traiting" else "INBOX"),
                    )
                }
                boxes = parsed
                if (boxIdx !in parsed.indices) boxIdx = 0
            }
        } catch (_: Exception) { }
    }
    val curBox = boxes.getOrElse(boxIdx) { DEFAULT_MAIL_BOXES.first() }
    val accountEmail = curBox.email
    val defaultLabel = curBox.defaultLabel
    val acctKey = remember(accountEmail) { accountEmail.trim().lowercase().ifBlank { "default" } }
    val acctParam = remember(accountEmail) { if (accountEmail.isBlank()) "" else "&account=" + java.net.URLEncoder.encode(accountEmail, "UTF-8") }
    fun withAcct(o: JSONObject): JSONObject = if (accountEmail.isBlank()) o else o.put("account", accountEmail)
    val prefLabKey = if (acctKey == "default") "mailLabel" else "mailLabel.$acctKey"
    val prefLabNameKey = if (acctKey == "default") "mailLabelName" else "mailLabelName.$acctKey"
    fun listPrefKey(l: String) = if (acctKey == "default") "mailList.$l" else "mailList.$acctKey.$l"
    var label by remember(acctKey) { mutableStateOf(prefs.getString(prefLabKey, defaultLabel) ?: defaultLabel) }
    // derniere liste connue de ce label : l'ecran s'ouvre plein, la mise a jour arrive ensuite
    fun saved(l: String): List<MailItem> = try { val a = JSONArray(prefs.getString(listPrefKey(l), "[]")); List(a.length()) { mailOf(a.getJSONObject(it)) } } catch (e: Exception) { emptyList() }
    var mails by remember(acctKey) { mutableStateOf(saved(label)) }
    var loading by remember(acctKey) { mutableStateOf(true) }
    var error by remember(acctKey) { mutableStateOf("") }
    var more by remember(acctKey) { mutableStateOf(false) }
    var n by remember(acctKey) { mutableIntStateOf(30) }
    var tick by remember(acctKey) { mutableIntStateOf(0) }
    var fresh by remember(acctKey) { mutableStateOf(false) }
    var openId by remember(acctKey) { mutableStateOf("") }
    var openSubject by remember(acctKey) { mutableStateOf("") }
    var account by remember(acctKey) { mutableStateOf(accountEmail.ifBlank { me.icall.klonidesk.Store.email }) }
    var labelName by remember(acctKey) { mutableStateOf(prefs.getString(prefLabNameKey, if (label == "INBOX") "Boîte de réception" else label) ?: label) }
    var sysLabel by remember(acctKey) { mutableStateOf(label in setOf("INBOX", "STARRED", "UNREAD", "IMPORTANT")) }
    var labels by remember(acctKey) { mutableStateOf<List<Triple<String, String, Boolean>>>(emptyList()) } // id, nom, systeme
    var labelMenu by remember { mutableStateOf(false) }
    var query by remember(acctKey) { mutableStateOf("") }
    var onlyUnread by remember(acctKey) { mutableStateOf(false) }
    var undo by remember(acctKey) { mutableStateOf<Pair<String, String>?>(null) } // fil retire du label a l'instant : « Annuler » pendant 8 s
    var actionsFor by remember { mutableStateOf<MailItem?>(null) }
    var aiFor by remember { mutableStateOf<MailItem?>(null) }
    var launching by remember { mutableStateOf(false) }
    // 12/12 : lancer l'IA sur un mail = on RESTE dans les mails ; un bandeau dit si la session est vraiment ouverte (verifiee dans la liste du serveur)
    var aiNote by remember { mutableStateOf<AiNote?>(null) }
    LaunchedEffect(aiNote) { val a = aiNote; if (a != null && !a.busy) { delay(if (a.ok) 6000 else 9000); if (aiNote === a) aiNote = null } }
    var searchOpen by remember(acctKey) { mutableStateOf(false) }
    LaunchedEffect(undo) { if (undo != null) { delay(8000); undo = null } }
    val pull = rememberPullToRefreshState()
    // 25/11 : la position dans la liste est gardee quand on ouvre un mail, qu'on l'envoie a l'IA et qu'on revient
    val listState = rememberLazyListState()
    // 25/11 : recherche dans TOUTE la boite (le champ ne filtrait que les mails charges) ; vide = retour au label
    var globalQ by remember(acctKey) { mutableStateOf("") }
    var moveFor by remember { mutableStateOf<MailItem?>(null) }
    var refreshing by remember(acctKey) { mutableStateOf(false) } // tirer pour actualiser (Material 3 recent : l'etat « en cours » est a nous)
    fun switchBox(targetIdx: Int) {
        if (targetIdx !in boxes.indices || targetIdx == boxIdx) return
        boxIdx = targetIdx
    }

    suspend fun load() {
        loading = true
        try {
            val gq = globalQ
            val j = Net.getJson("/api/mails?n=$n&label=" + java.net.URLEncoder.encode(label, "UTF-8") + acctParam + (if (fresh) "&fresh=1" else "") + if (gq.isNotEmpty()) "&q=" + java.net.URLEncoder.encode(gq, "UTF-8") else "")
            fresh = false
            if (gq.isEmpty()) { labelName = j.optString("labelName", label); sysLabel = j.optBoolean("sys") }; account = j.optString("account", account)
            j.optJSONArray("labels")?.let { la -> labels = List(la.length()) { i -> val o = la.getJSONObject(i); Triple(o.optString("id"), o.optString("name"), o.optBoolean("sys")) } }
            val a = j.optJSONArray("mails") ?: JSONArray()
            mails = List(a.length()) { i -> mailOf(a.getJSONObject(i)) }
            more = j.optBoolean("more")
            if (gq.isEmpty()) prefs.edit().putString(listPrefKey(label), a.toString()).putString(prefLabNameKey, labelName).apply()
            error = ""
        } catch (e: ReloginException) { Sessions.relogin.value = true
        } catch (e: kotlinx.coroutines.CancellationException) { throw e
        } catch (e: Exception) { error = e.message ?: "erreur" }
        loading = false
    }
    // 17/12 : toutes les 2 min SEULEMENT quand le panneau Mails est affiche (batterie/reseau) ; un retour sur le panneau recharge tout de suite
    LaunchedEffect(n, tick, label, globalQ, active, acctKey) { if (!active) return@LaunchedEffect; while (true) { load(); delay(120000) } }
    if (refreshing) LaunchedEffect(true) { fresh = true; try { load() } finally { refreshing = false } }

    fun markDone(id: String, subj: String) {
        val wasUnread = mails.firstOrNull { it.id == id }?.unread == true
        mails = mails.filter { it.id != id }; undo = id to subj
        scope.launch {
            try {
                Net.post("/api/mail/label", withAcct(JSONObject().put("id", id).put("done", true).put("label", label)))
                if (wasUnread) Net.post("/api/mail/read", withAcct(JSONObject().put("id", id)))
            } catch (e: Exception) { Toast.makeText(ctx, e.message ?: "erreur", Toast.LENGTH_LONG).show(); tick++ }
        }
    }
    fun launchAi(id: String, to: String, note: String = "", subject: String = "") {
        if (launching) return
        launching = true
        val model = quickModelCatalog().firstOrNull { it.key == to }?.short ?: to
        aiNote = AiNote(true, false, "Ouverture de la session $model…", "")
        scope.launch {
            aiNote = launchMailAi(id, to, note, model, subject, accountEmail)
            launching = false
        }
    }


    val q = query.trim().lowercase()
    val shown = mails.filter { (!onlyUnread || it.unread) && (q.isEmpty() || globalQ.isNotEmpty() || (it.from + " " + it.who + " " + it.subject + " " + it.snippet).lowercase().contains(q)) }
    val unreadN = mails.count { it.unread }
    val narrow = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp < 380
    // 21/12 : clavier physique dans les mails :
    //  - GAUCHE / DROITE : mail precedent / suivant (ou ouvrir le 1er depuis la liste)
    //  - MILIEU (DPAD_CENTER) : ouvrir « Lancer l'IA » sur le mail ouvert (ou ouvrir le 1er mail depuis la liste)
    //  - HAUT (DPAD_UP) : marquer le mail ouvert « Traité » (avec bandeau Annuler 8 s) et passer au suivant
    androidx.compose.runtime.SideEffect {
        if (active) {
            me.icall.klonidesk.PromptNav.mailOpen = openId.isNotEmpty()
            me.icall.klonidesk.PromptNav.editingText = searchOpen && query.isNotEmpty()
            me.icall.klonidesk.PromptNav.onMailStep = { dir ->
                val vis = shown
                if (vis.isEmpty()) false
                else if (openId.isEmpty()) {
                    if (dir > 0) { val m = vis.first(); openSubject = m.subject; openId = m.id; Toast.makeText(ctx, "1/${vis.size} · ${m.subject.take(32)}", Toast.LENGTH_SHORT).show(); true } else false
                } else {
                    val at = vis.indexOfFirst { it.id == openId }
                    val target = if (at < 0) 0 else (at + dir).coerceIn(0, vis.lastIndex)
                    if (target == at) {
                        Toast.makeText(ctx, if (dir > 0) "Dernier mail" else "Premier mail", Toast.LENGTH_SHORT).show()
                        true
                    } else {
                        val m = vis[target]; openSubject = m.subject; openId = m.id
                        Toast.makeText(ctx, "${target + 1}/${vis.size} · ${m.subject.take(32)}", Toast.LENGTH_SHORT).show()
                        true
                    }
                }
            }
            me.icall.klonidesk.PromptNav.onMailCenter = {
                val vis = shown
                if (openId.isNotEmpty()) {
                    val cur = vis.firstOrNull { it.id == openId } ?: mails.firstOrNull { it.id == openId }
                    if (cur != null) { aiFor = cur; true } else false
                } else if (vis.isNotEmpty()) {
                    val m = vis.first(); openSubject = m.subject; openId = m.id; true
                } else false
            }
            me.icall.klonidesk.PromptNav.onMailUp = {
                if (openId.isNotEmpty() && !sysLabel) {
                    val vis = shown
                    val at = vis.indexOfFirst { it.id == openId }
                    val nxt = if (at >= 0) vis.getOrNull(at + 1) ?: vis.getOrNull(at - 1) else null
                    val idDone = openId; val subjDone = openSubject
                    if (nxt != null) { openSubject = nxt.subject; openId = nxt.id } else { openId = "" }
                    markDone(idDone, subjDone)
                    Toast.makeText(ctx, "✓ Traité", Toast.LENGTH_SHORT).show()
                    true
                } else false
            }
        }
    }

    @Composable fun ListUi() {
    Box(Modifier.fillMaxSize().background(Kc.bg)) {
        Column(Modifier.fillMaxSize()) {
            // --- 12/12 + 14/12 (M5S) : UNE ligne en haut = loupe · label · non lus · (sur tablette ou petit ecran < 380 dp : Sessions + Accueil, 0 bouton flottant sur la liste) ---
            Row(Modifier.fillMaxWidth().padding(start = if (narrow) 6.dp else 10.dp, end = if (narrow) 6.dp else 10.dp, top = if (narrow) 5.dp else 12.dp, bottom = if (narrow) 3.dp else 4.dp).height(if (narrow) 36.dp else 40.dp), horizontalArrangement = Arrangement.spacedBy(if (narrow) 5.dp else 8.dp), verticalAlignment = Alignment.CenterVertically) {
                if (!searchOpen) Box(Modifier.size(if (narrow) 34.dp else 40.dp).clip(CircleShape).background(Kc.card).border(1.dp, Kc.line, CircleShape).clickable { searchOpen = true }, contentAlignment = Alignment.Center) {
                    Icon(Icons.Default.Search, "Rechercher", tint = Kc.ink, modifier = Modifier.size(if (narrow) 18.dp else 20.dp))
                } else {
                    val focus = remember { androidx.compose.ui.focus.FocusRequester() }
                    LaunchedEffect(Unit) { try { focus.requestFocus() } catch (e: Exception) { } }
                    Row(Modifier.weight(1f).height(if (narrow) 34.dp else 40.dp).clip(RoundedCornerShape(20.dp)).background(Kc.card).border(1.dp, Kc.clay.copy(alpha = 0.5f), RoundedCornerShape(20.dp)).padding(horizontal = if (narrow) 8.dp else 11.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.Search, null, tint = Kc.mute, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(5.dp))
                        BasicTextField(query, { query = it; if (globalQ.isNotEmpty() && it.trim() != globalQ) { globalQ = ""; mails = saved(label) } }, Modifier.weight(1f).focusRequester(focus), singleLine = true, textStyle = TextStyle(fontSize = if (narrow) 13.sp else 14.sp, color = Kc.ink, textDirection = dirOf(query)), cursorBrush = SolidColor(Kc.clay),
                            decorationBox = { inner -> Box { if (query.isEmpty()) Text("Rechercher", fontSize = if (narrow) 13.sp else 14.sp, color = Kc.mute, maxLines = 1); inner() } })
                        Icon(Icons.Default.Close, "Fermer la recherche", tint = Kc.mute, modifier = Modifier.size(17.dp).clip(CircleShape).clickable { query = ""; searchOpen = false; if (globalQ.isNotEmpty()) { globalQ = ""; mails = saved(label) } })
                    }
                }
                if (boxes.size > 1 && !searchOpen) {
                    if (narrow) {
                        val isAlt = boxIdx > 0
                        Text(
                            curBox.label + " ⇄",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = if (isAlt) Color.White else Kc.clay,
                            maxLines = 1,
                            modifier = Modifier.height(32.dp).clip(RoundedCornerShape(999.dp))
                                .background(if (isAlt) Kc.sonnet else Kc.claySoft)
                                .border(1.dp, if (isAlt) Kc.sonnet else Kc.clay.copy(alpha = 0.45f), RoundedCornerShape(999.dp))
                                .clickable { switchBox((boxIdx + 1) % boxes.size) }
                                .padding(horizontal = 8.dp, vertical = 7.dp),
                        )
                    } else {
                        Row(
                            Modifier.height(34.dp).clip(RoundedCornerShape(999.dp))
                                .background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(999.dp)).padding(2.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            boxes.forEachIndexed { idxB, b ->
                                val on = idxB == boxIdx
                                val col = if (idxB == 0) Kc.clay else Kc.sonnet
                                Box(
                                    Modifier.fillMaxHeight().clip(RoundedCornerShape(999.dp))
                                        .background(if (on) col else Color.Transparent)
                                        .clickable { switchBox(idxB) }
                                        .padding(horizontal = 9.dp),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(b.label, fontSize = 11.5.sp, fontWeight = if (on) FontWeight.ExtraBold else FontWeight.SemiBold, color = if (on) Color.White else Kc.mute, maxLines = 1)
                                }
                            }
                        }
                    }
                }
                Box(if (searchOpen) Modifier else Modifier.weight(1f, fill = false)) {
                    Row(Modifier.height(if (narrow) 32.dp else 36.dp).clip(RoundedCornerShape(999.dp)).background(Kc.ink).clickable { labelMenu = true }.padding(horizontal = if (narrow) 9.dp else 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(labelName, fontSize = if (narrow) 11.5.sp else 12.5.sp, fontWeight = FontWeight.Bold, color = Kc.bg, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = if (searchOpen) 75.dp else if (narrow) 88.dp else 135.dp))
                        Text(" ▾", fontSize = 10.sp, color = Kc.bg.copy(alpha = 0.8f))
                    }
                    DropdownMenu(expanded = labelMenu, onDismissRequest = { labelMenu = false }) {
                        if (boxes.size > 1) {
                            boxes.forEachIndexed { idxB, b ->
                                if (idxB != boxIdx) {
                                    DropdownMenuItem(
                                        text = { Text("⇄  Passer sur ${b.label}", fontWeight = FontWeight.ExtraBold, color = Kc.clay) },
                                        onClick = { labelMenu = false; switchBox(idxB) }
                                    )
                                }
                            }
                            HorizontalDivider(color = Kc.line)
                        }
                        for ((lid, lname, lsys) in labels) DropdownMenuItem(
                            text = { Text(lname, fontWeight = if (lid == label) FontWeight.Bold else FontWeight.Normal, color = if (lsys) Kc.mute else Kc.ink) },
                            onClick = { labelMenu = false; if (lid != label) { label = lid; labelName = lname; sysLabel = lsys; mails = saved(lid); n = 30; query = ""; prefs.edit().putString(prefLabKey, lid).apply() } })
                    }
                }
                // rond = nombre de non lus ; le toucher n'affiche que les non lus (rempli quand le filtre est mis)
                if (unreadN > 0 || onlyUnread) Box(Modifier.size(if (narrow) 31.dp else 36.dp).clip(CircleShape).background(if (onlyUnread) Kc.clay else Kc.claySoft).border(1.5.dp, Kc.clay, CircleShape).clickable { onlyUnread = !onlyUnread }, contentAlignment = Alignment.Center) {
                    Text(if (unreadN > 99) "99+" else unreadN.toString(), fontSize = if (unreadN > 99) 10.sp else if (narrow) 12.sp else 13.5.sp, fontWeight = FontWeight.ExtraBold, color = if (onlyUnread) Color.White else Kc.clay)
                }
                if (!searchOpen) Spacer(Modifier.weight(1f))
                if (!searchOpen && loading && !refreshing) Spinner(13, Kc.clay)
                // 13/12 (tablette) + 14/12 (M5S < 380 dp) : 2 petites icones dans l'en-tete (0 hauteur perdue, 0 bouton flottant sur les mails)
                if ((wide || narrow) && !searchOpen) {
                    Box(Modifier.size(if (narrow) 31.dp else 34.dp).clip(CircleShape).background(Kc.card).border(1.dp, Kc.line, CircleShape).clickable(onClick = toSessions), contentAlignment = Alignment.Center) {
                        Text("☰", fontSize = if (narrow) 13.sp else 14.sp, color = Kc.ink)
                    }
                    Box(Modifier.size(if (narrow) 31.dp else 34.dp).clip(CircleShape).background(Kc.card).border(1.dp, Kc.line, CircleShape).clickable(onClick = toHome), contentAlignment = Alignment.Center) {
                        Text("⌂", fontSize = if (narrow) 14.sp else 15.sp, color = Kc.ink)
                    }
                }
            }
            if (error.isNotEmpty()) Text("⚠ " + error, color = Kc.err, fontSize = 12.5.sp, modifier = Modifier.padding(horizontal = 18.dp, vertical = 4.dp))
            PullToRefreshBox(isRefreshing = refreshing, onRefresh = { refreshing = true }, modifier = Modifier.weight(1f).fillMaxWidth(), state = pull,
                indicator = { PullToRefreshDefaults.Indicator(state = pull, isRefreshing = refreshing, modifier = Modifier.align(Alignment.TopCenter), containerColor = Kc.card, color = Kc.clay) }) {
                LazyColumn(Modifier.fillMaxSize(), state = listState, contentPadding = PaddingValues(bottom = if (wide || narrow) 18.dp else 110.dp)) {
                    if (query.trim().length >= 2 && globalQ != query.trim()) item(key = "gq") {
                        Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 6.dp).clip(RoundedCornerShape(14.dp)).background(Kc.claySoft).clickable { globalQ = query.trim(); mails = emptyList(); n = 30 }.padding(horizontal = 14.dp, vertical = 11.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.Search, null, tint = Kc.clay, modifier = Modifier.size(18.dp))
                            Text("Chercher « " + query.trim() + " » dans toute la boîte", fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.clay, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 8.dp))
                        }
                    }
                    if (globalQ.isNotEmpty()) item(key = "gqh") { Text("Résultats dans toute la boîte", fontSize = 11.5.sp, color = Kc.mute, modifier = Modifier.padding(start = 22.dp, top = 4.dp)) }
                    if (loading && mails.isEmpty() && error.isEmpty()) item { Skeleton() }
                    if (!loading && error.isEmpty() && shown.isEmpty()) item {
                        Column(Modifier.fillMaxWidth().padding(top = 70.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                            Box(Modifier.size(64.dp).clip(CircleShape).background(Kc.ok.copy(alpha = 0.12f)), contentAlignment = Alignment.Center) { Text(if (q.isEmpty()) "✓" else "∅", fontSize = 30.sp, color = Kc.ok, fontWeight = FontWeight.Bold) }
                            Text(if (q.isNotEmpty()) "Aucun mail ne correspond" else if (onlyUnread) "Aucun mail non lu" else "Rien dans « $labelName »", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.padding(top = 12.dp))
                            Text(if (q.isNotEmpty()) "Essaie un autre mot." else "Tout est traité.", fontSize = 13.sp, color = Kc.mute, modifier = Modifier.padding(top = 2.dp))
                        }
                    }
                    // 12/12 : plus de titres de jour (« Aujourd'hui »...) : la liste directement
                    run {
                        itemsIndexed(shown, key = { _, m -> m.id }) { i, m ->
                            val first = i == 0
                            // 04/12 : balayer vers la droite = « Traité » (avec ANNULER en bas), vers la gauche = lancer une discussion avec l'IA
                            val sw = rememberSwipeToDismissBoxState(confirmValueChange = { v ->
                                when (v) {
                                    SwipeToDismissBoxValue.StartToEnd -> if (!sysLabel) { markDone(m.id, m.subject); true } else false
                                    SwipeToDismissBoxValue.EndToStart -> { aiFor = m; false }
                                    else -> false
                                }
                            })
                            SwipeToDismissBox(sw, enableDismissFromStartToEnd = !sysLabel, backgroundContent = {
                                val right = sw.dismissDirection == SwipeToDismissBoxValue.StartToEnd
                                Box(Modifier.fillMaxSize().background(if (right) Kc.ok else Kc.clay).padding(horizontal = 22.dp), contentAlignment = if (right) Alignment.CenterStart else Alignment.CenterEnd) {
                                    Text(if (right) "✓  Traité" else "✦  IA", color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                                }
                            }) {
                                Column(Modifier.fillMaxWidth().background(if (m.unread) Kc.card else Kc.bg)) {
                                    MailRow(m, divider = !first, onOpen = { openSubject = m.subject; openId = m.id }, onLong = { actionsFor = m }, selected = wide && m.id == openId, compact = narrow)
                                }
                            }
                        }
                    }
                    if (more && mails.isNotEmpty() && q.isEmpty()) item {
                        Box(Modifier.fillMaxWidth().padding(18.dp), contentAlignment = Alignment.Center) {
                            Text("Voir plus de mails", color = Kc.clay, fontWeight = FontWeight.SemiBold, fontSize = 13.5.sp,
                                modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).clickable { n = minOf(100, n + 30) }.padding(horizontal = 20.dp, vertical = 9.dp))
                        }
                    }
                }
            }
        }
        // --- « Traité » avec annulation, en bas comme un vrai toast ---
        undo?.let { (uid, usubj) ->
            Row(Modifier.align(Alignment.BottomCenter).padding(start = 10.dp, end = 10.dp, bottom = if (wide || narrow) 12.dp else 74.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.ink).padding(start = 14.dp, end = 6.dp, top = 4.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("✓ Traité · " + usubj, color = Kc.bg, fontSize = 12.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Text("ANNULER", color = Kc.clay, fontWeight = FontWeight.ExtraBold, fontSize = 12.5.sp, modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable {
                    undo = null
                    scope.launch { try { Net.post("/api/mail/label", withAcct(JSONObject().put("id", uid).put("done", false).put("label", label))); fresh = true; tick++ } catch (e: Exception) { Toast.makeText(ctx, e.message ?: "erreur", Toast.LENGTH_LONG).show() } }
                }.padding(horizontal = 10.dp, vertical = 9.dp))
            }
        }
        // 12/12 + 13/12 + 14/12 : deux boutons flottants en bas sur telephone courant (sur tablette et M5S < 380 dp, les icones sont dans l'en-tete)
        // 17/12 : recharger (a gauche) + haut/bas de liste (a droite) de part et d'autre des boutons flottants ; petit ecran : ces deux-la seuls ; tablette : rien (listes courtes)
        val atTop = listState.firstVisibleItemIndex == 0 && listState.firstVisibleItemScrollOffset < 40
        val reload: () -> Unit = { if (!refreshing) refreshing = true }
        val jump: () -> Unit = { scope.launch { if (atTop) listState.animateScrollToItem(maxOf(0, listState.layoutInfo.totalItemsCount - 1)) else listState.animateScrollToItem(0) } }
        if (!wide) Row(Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = if (narrow) 10.dp else 14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            RoundFloatBtn("↻", "Recharger", reload)
            if (!narrow) {
                FloatBtn("☰", "Sessions", onClick = toSessions)
                FloatBtn("⌂", "Accueil", onClick = toHome)
            }
            RoundFloatBtn(if (atTop) "↓" else "↑", if (atTop) "Aller en bas" else "Revenir en haut", jump)
        }
        if (!(wide && openId.isNotEmpty())) AiBanner(aiNote, Modifier.align(Alignment.BottomCenter).padding(bottom = if (undo != null) (if (wide || narrow) 66.dp else 128.dp) else if (wide || narrow) 12.dp else 74.dp), open = { sid -> aiNote = null; openSession(sid) }, dismiss = { aiNote = null })
    }
    }
    @Composable fun Detail() {
        val vis = mails.filter { !onlyUnread || it.unread }; val at = vis.indexOfFirst { it.id == openId }
        val nxt = if (at >= 0) vis.getOrNull(at + 1) else null
        val prv = if (at > 0) vis.getOrNull(at - 1) else null
        Box(Modifier.fillMaxSize()) {
            MailDetail(openId, openSubject, if (sysLabel) "" else label, labelName, account, accountEmail = accountEmail, back = { openId = "" }, onRead = { rid -> mails = mails.map { if (it.id == rid && it.unread) MailItem(it.id, it.subject, it.from, it.who, it.date, it.n, it.snippet, false, it.replied, it.important) else it } }, launch = { to, note, subj -> launchAi(openId, to, note, subj) }, sending = launching,
                onDone = { id, subj -> openId = if (wide && nxt != null) { openSubject = nxt.subject; nxt.id } else ""; markDone(id, subj) }, next = if (nxt == null) null else ({ openSubject = nxt.subject; openId = nxt.id }),
                prev = if (prv == null) null else ({ openSubject = prv.subject; openId = prv.id }), place = if (at >= 0) (at + 1).toString() + " / " + vis.size else "", wide = wide, onReplied = { fresh = true; tick++ })
            AiBanner(aiNote, Modifier.align(Alignment.BottomCenter).padding(bottom = 64.dp), open = { sid -> aiNote = null; openSession(sid) }, dismiss = { aiNote = null })
        }
    }
    // 12/12 + 13/12 : tablette = toujours 2 colonnes (liste 360 dp a gauche + mail ouvert ou etat d'attente a droite, plus de saut 1080 -> 380 dp) ; telephone = l'un OU l'autre
    if (wide) {
        if (openId.isNotEmpty()) BackHandler(enabled = active) { openId = "" }
        val listW = if (androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp >= 900) 360.dp else 290.dp
        Row(Modifier.fillMaxSize()) {
            Box(Modifier.fillMaxHeight().width(listW)) { ListUi() }
            Box(Modifier.fillMaxHeight().width(1.dp).background(Kc.line))
            Box(Modifier.fillMaxHeight().weight(1f).background(Kc.bg)) {
                if (openId.isNotEmpty()) Detail()
                else Column(Modifier.fillMaxSize().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                    Box(Modifier.size(56.dp).clip(CircleShape).background(Kc.claySoft), contentAlignment = Alignment.Center) { Text("✉", color = Kc.clay, fontSize = 24.sp) }
                    Text(if (shown.isEmpty()) "Aucun mail dans « $labelName »" else "Sélectionne un mail", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.padding(top = 14.dp))
                    if (shown.isNotEmpty()) Text("${shown.size} mails dans « $labelName » · touche une ligne à gauche pour la lire.", fontSize = 13.sp, color = Kc.mute, modifier = Modifier.padding(top = 5.dp))
                }
            }
        }
    } else if (openId.isNotEmpty()) {
        BackHandler(enabled = active) { openId = "" }
        Detail()
    } else ListUi()

    // --- appui long sur un mail : actions rapides ---
    actionsFor?.let { m ->
        val st = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(onDismissRequest = { actionsFor = null }, sheetState = st, containerColor = Kc.card) {
            Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp).padding(bottom = 18.dp).navigationBarsPadding()) {
                Text(m.subject, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis, style = TextStyle(textDirection = dirOf(m.subject)))
                Text(m.who.ifBlank { m.from }, fontSize = 12.5.sp, color = Kc.mute, modifier = Modifier.padding(top = 2.dp, bottom = 12.dp))
                SheetAction("✦", "Lancer une discussion avec l'IA", Kc.clay) { actionsFor = null; aiFor = m }
                if (!sysLabel) SheetAction("✓", "Traité (retirer de « $labelName »)", Kc.ok) { actionsFor = null; markDone(m.id, m.subject) }
                if (!sysLabel && globalQ.isEmpty()) SheetAction("→", "Déplacer vers un autre label…", Kc.fable) { actionsFor = null; moveFor = m }
                SheetAction("↗", "Ouvrir dans Gmail", Kc.sonnet) { actionsFor = null; openInGmail(ctx, account, m.id) }
            }
        }
    }
    aiFor?.let { m -> AiPicker(m.subject, onPick = { to, note -> aiFor = null; launchAi(m.id, to, note, m.subject) }, onDismiss = { aiFor = null }) }
    // --- deplacer vers un autre label (25/11) ---
    moveFor?.let { m ->
        val st = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(onDismissRequest = { moveFor = null }, sheetState = st, containerColor = Kc.card) {
            Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp).padding(bottom = 18.dp).navigationBarsPadding().verticalScroll(rememberScrollState())) {
                Text("Déplacer vers…", fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink)
                Text(m.subject, fontSize = 12.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp, bottom = 10.dp))
                for ((lid, lname, lsys) in labels) if (!lsys && lid != label) SheetAction("→", lname, Kc.ink) {
                    moveFor = null; mails = mails.filter { it.id != m.id }
                    scope.launch {
                        try { Net.post("/api/mail/move", withAcct(JSONObject().put("id", m.id).put("from", label).put("to", lid))); Toast.makeText(ctx, "Déplacé vers « $lname »", Toast.LENGTH_SHORT).show() }
                        catch (e: Exception) { Toast.makeText(ctx, e.message ?: "erreur", Toast.LENGTH_LONG).show(); tick++ }
                    }
                }
            }
        }
    }
}

@Composable
private fun Chip(text: String, on: Boolean, onClick: () -> Unit) {
    Text(text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = if (on) Kc.clay else Kc.ink,
        modifier = Modifier.height(32.dp).clip(RoundedCornerShape(999.dp)).background(if (on) Kc.claySoft else Kc.card).border(1.dp, if (on) Kc.clay.copy(alpha = 0.5f) else Kc.line, RoundedCornerShape(999.dp)).clickable(onClick = onClick).padding(horizontal = 13.dp, vertical = 6.dp))
}

@Composable
private fun SheetAction(icon: String, text: String, c: Color, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).clickable(onClick = onClick).padding(vertical = 12.dp, horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(36.dp).clip(CircleShape).background(c.copy(alpha = 0.12f)), contentAlignment = Alignment.Center) { Text(icon, color = c, fontSize = 16.sp, fontWeight = FontWeight.Bold) }
        Spacer(Modifier.width(14.dp))
        Text(text, fontSize = 15.sp, color = Kc.ink, fontWeight = FontWeight.Medium)
    }
}

/** Une ligne de la liste : avatar, participants + nombre + date, objet, extrait ; non lu = gras + point ; hebreu = ligne en miroir */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MailRow(m: MailItem, divider: Boolean, onOpen: () -> Unit, onLong: () -> Unit, selected: Boolean = false, compact: Boolean = false) {
    val dir = if (rtl(m.subject + " " + m.snippet)) LayoutDirection.Rtl else LayoutDirection.Ltr
    CompositionLocalProvider(LocalLayoutDirection provides dir) {
        if (divider) HorizontalDivider(color = Kc.line.copy(alpha = 0.5f), modifier = Modifier.padding(start = if (compact) 43.dp else 58.dp))
        Row(Modifier.fillMaxWidth().background(if (selected) Kc.clay.copy(alpha = 0.11f) else androidx.compose.ui.graphics.Color.Transparent).combinedClickable(onClick = onOpen, onLongClick = onLong).padding(start = if (selected) 0.dp else if (compact) 8.dp else 12.dp, end = if (compact) 8.dp else 12.dp, top = if (compact) 5.dp else 7.dp, bottom = if (compact) 5.dp else 7.dp), verticalAlignment = Alignment.CenterVertically) { // 13/12 : barre d'accent 3 dp sur le mail ouvert (tablette)
            if (selected) {
                Box(Modifier.width(3.dp).height(44.dp).clip(RoundedCornerShape(topEnd = 3.dp, bottomEnd = 3.dp)).background(Kc.clay))
                Spacer(Modifier.width(9.dp))
            }
            Avatar(m.from, if (compact) 28 else 36, strong = m.unread)
            Spacer(Modifier.width(if (compact) 7.dp else 10.dp))
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val names = m.who.ifBlank { m.from }
                    Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                    Text(names, fontSize = if (compact) 13.sp else 13.5.sp, fontWeight = if (m.unread) FontWeight.ExtraBold else FontWeight.SemiBold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false), style = TextStyle(textDirection = dirOf(names)))
                    if (m.n > 1) Text(" " + m.n, fontSize = if (compact) 11.sp else 12.sp, color = Kc.mute, fontWeight = FontWeight.SemiBold)
                    }
                    Spacer(Modifier.width(6.dp))
                    if (m.unread) Box(Modifier.padding(end = 4.dp).size(6.5.dp).clip(CircleShape).background(Kc.clay))
                    Text(rowDate(m.date), fontSize = if (compact) 10.5.sp else 11.5.sp, color = if (m.unread) Kc.clay else Kc.mute, fontWeight = if (m.unread) FontWeight.Bold else FontWeight.Normal)
                }
                Text(m.subject, fontSize = if (compact) 13.sp else 13.5.sp, fontWeight = if (m.unread) FontWeight.Bold else FontWeight.Normal, color = if (m.unread) Kc.ink else Kc.ink.copy(alpha = 0.86f), maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 0.dp), style = TextStyle(textDirection = dirOf(m.subject)))
                Row(Modifier.padding(top = 0.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (m.replied) Text("↩ Répondu", fontSize = if (compact) 10.sp else 10.5.sp, fontWeight = FontWeight.Bold, color = Kc.ok,
                        modifier = Modifier.padding(end = 5.dp).clip(RoundedCornerShape(6.dp)).background(Kc.ok.copy(alpha = 0.11f)).padding(horizontal = 4.dp, vertical = 1.dp))
                    if (m.snippet.isNotBlank()) Text(m.snippet, fontSize = if (compact) 11.5.sp else 12.5.sp, lineHeight = if (compact) 14.5.sp else 16.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(textDirection = dirOf(m.snippet)))
                }
            }
        }
    }
}

/** Liens du texte : adresses web soulignees + petites pastilles cliquables sous le message (le texte reste selectionnable) */
private val URL_RE = Regex("""https?://[^\s<>"')\]]+""")
private fun linkify(t: String): AnnotatedString = buildAnnotatedString {
    var i = 0
    for (m in URL_RE.findAll(t)) {
        append(t.substring(i, m.range.first))
        pushStyle(SpanStyle(color = Kc.clay, textDecoration = TextDecoration.Underline)); append(m.value); pop()
        i = m.range.last + 1
    }
    append(t.substring(i))
}

/** Un fil ouvert : messages dans l'ordre (le dernier ouvert, deja a l'ecran), anciens replies, barre d'actions en bas (Copier, Repondre par dictee, Traite, IA) */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MailDetail(id: String, subject: String, doneLabel: String, labelName: String, account: String, accountEmail: String = "", back: () -> Unit, onRead: (String) -> Unit = {}, launch: (String, String, String) -> Unit, sending: Boolean, onDone: (String, String) -> Unit, next: (() -> Unit)? = null, prev: (() -> Unit)? = null, place: String = "", wide: Boolean = false, onReplied: () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    val acctKey = remember(accountEmail) { accountEmail.trim().lowercase().ifBlank { "default" } }
    val acctParam = remember(accountEmail) { if (accountEmail.isBlank()) "" else "&account=" + java.net.URLEncoder.encode(accountEmail, "UTF-8") }
    val memKey = "$acctKey:$id"
    val mem = MailMem.threads[memKey]
    var msgs by remember(memKey) { mutableStateOf(mem?.second ?: emptyList()) }
    var title by remember(memKey) { mutableStateOf(mem?.first?.ifBlank { subject } ?: subject) }
    var loading by remember(memKey) { mutableStateOf(true) }
    var error by remember(memKey) { mutableStateOf("") }
    var picker by remember { mutableStateOf(false) }
    var replyOpen by remember(memKey) { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var open by remember(memKey) { mutableStateOf(if (msgs.isEmpty()) setOf() else setOf(msgs.size - 1)) }
    var showOld by remember(memKey) { mutableStateOf(false) }
    var reload by remember(memKey) { mutableIntStateOf(0) }
    val lazy = rememberLazyListState()

    LaunchedEffect(memKey, reload) {
        loading = true
        // 12/12 (essai tablette : 30 s de squelette) : le TEXTE du fil d'abord (rapide), la version mise en page ensuite la remplace
        if (msgs.isEmpty() && reload == 0) try {
            val t = Net.getJson("/api/mail?id=$id$acctParam", 20000); val tl = msgsOf(t.optJSONArray("messages"))
            if (tl.isNotEmpty() && msgs.isEmpty()) { if (t.optString("subject").isNotBlank()) title = t.optString("subject"); open = setOf(tl.size - 1); msgs = tl }
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { }
        try {
            val j = Net.getJson("/api/mail?html=1&id=$id$acctParam" + if (reload > 0) "&fresh=1" else "", 60000)
            val l = msgsOf(j.optJSONArray("messages"))
            // 12/12 : ouvrir un mail = « lu » aussi dans Gmail (seulement s'il ne l'etait pas)
            if (l.any { it.unread }) scope.launch {
                try {
                    val body = JSONObject().put("id", id)
                    if (accountEmail.isNotBlank()) body.put("account", accountEmail)
                    Net.post("/api/mail/read", body); onRead(id)
                } catch (e: Exception) { Toast.makeText(ctx, "Pas marqué lu dans Gmail : " + (e.message ?: "erreur"), Toast.LENGTH_SHORT).show() }
            }
            if (j.optString("subject").isNotBlank()) title = j.optString("subject")
            if (l.size != msgs.size) open = setOf(l.size - 1)
            msgs = l; MailMem.threads[memKey] = title to l
            error = ""
        } catch (e: ReloginException) { Sessions.relogin.value = true
        } catch (e: kotlinx.coroutines.CancellationException) { throw e
        } catch (e: Exception) { error = e.message ?: "erreur" }
        loading = false
    }

    fun toAi(to: String, note: String = "") { if (!sending) launch(to, note, title) } // 12/12 : on reste sur le mail, le bandeau dit si la session est ouverte

    // Lignes a afficher : fil long = 1er message, « N messages plus anciens », puis les 3 derniers (comme Gmail)
    val idx: List<Int> = if (showOld || msgs.size <= 5) msgs.indices.toList() else listOf(0, -1) + (msgs.size - 3 until msgs.size).toList()
    val people = remember(msgs) { msgs.map { if (it.me) "moi" else it.from.split(' ').first() }.distinct().takeLast(4).joinToString(", ") }
    LaunchedEffect(msgs.size) { if (msgs.isNotEmpty()) lazy.scrollToItem(maxOf(0, idx.size - 1)) } // le dernier message est deja a l'ecran

    // 12/12 (l’utilisateur) : mail ouvert, glisser vers la GAUCHE = mail suivant, vers la DROITE = mail precedent (plus de retour a la liste par glissement). Le glissement est pris ici
    // (sinon il ferait tourner les panneaux de l'appli). L'ecran suit le doigt ; un mot dit ce qui va se passer.
    var dragX by remember(id) { mutableStateOf(0f) }
    val limit = with(androidx.compose.ui.platform.LocalDensity.current) { 84.dp.toPx() }
    fun copyMail(mid: String) = scope.launch {
        try {
            val r = Net.getJson("/api/mail/copy?id=" + id + acctParam + if (mid.isNotEmpty()) "&m=$mid" else "")
            val cm = ctx.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
            cm.setPrimaryClip(android.content.ClipData.newPlainText("KloniDesk", r.optString("text")))
            Toast.makeText(ctx, if (mid.isEmpty()) "Fil copié (" + r.optInt("messages") + " messages) : colle-le dans une discussion" else "Message copié : colle-le dans une discussion", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) { Toast.makeText(ctx, e.message ?: "erreur", Toast.LENGTH_LONG).show() }
    }
    val narrow = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp < 380
    Box(Modifier.fillMaxSize().background(Kc.bg)) {
    if (kotlin.math.abs(dragX) > 12f) Text(if (dragX < 0) (if (next != null) "Mail suivant ›" else "Dernier mail") else (if (prev != null) "‹ Mail précédent" else "Premier mail"), fontSize = 13.sp, fontWeight = FontWeight.Bold,
        color = if (kotlin.math.abs(dragX) >= limit && ((dragX < 0 && next != null) || (dragX > 0 && prev != null))) Kc.clay else Kc.mute, modifier = Modifier.align(if (dragX < 0) Alignment.CenterEnd else Alignment.CenterStart).padding(horizontal = 14.dp))
    Column(Modifier.fillMaxSize().graphicsLayer { translationX = dragX * 0.6f }.background(Kc.bg)
        .pointerInput(id, next != null, prev != null) { detectHorizontalDragGestures(onDragEnd = { val d = dragX; dragX = 0f; if (d <= -limit) next?.invoke() else if (d >= limit) prev?.invoke() }, onDragCancel = { dragX = 0f }) { ch, d -> ch.consume(); dragX = (dragX + d).coerceIn(-limit * 1.6f, limit * 1.6f) } }) {
        // --- barre du haut (serree, encore plus compacte sur M5S < 380 dp) ---
        Row(Modifier.fillMaxWidth().background(Kc.card).padding(start = if (wide) 14.dp else 2.dp, end = 2.dp, top = if (narrow) 4.dp else 10.dp, bottom = if (narrow) 4.dp else 6.dp), verticalAlignment = Alignment.CenterVertically) {
            if (!wide) {
                if (narrow) Box(Modifier.size(34.dp).clip(CircleShape).clickable(onClick = back), contentAlignment = Alignment.Center) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour a la liste", tint = Kc.ink, modifier = Modifier.size(20.dp)) }
                else IconButton(onClick = back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour a la liste", tint = Kc.ink) }
            }
            Column(Modifier.weight(1f).padding(horizontal = if (narrow) 2.dp else 0.dp)) {
                Text(title, fontSize = if (narrow) 14.sp else 15.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis, lineHeight = if (narrow) 17.5.sp else 19.sp, style = TextStyle(textDirection = dirOf(title)))
                Row(Modifier.padding(top = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(labelName, fontSize = if (narrow) 10.sp else 10.5.sp, fontWeight = FontWeight.Bold, color = Kc.clay, modifier = Modifier.clip(RoundedCornerShape(5.dp)).background(Kc.claySoft).padding(horizontal = 5.dp, vertical = 1.dp))
                    if (msgs.isNotEmpty()) Text("  " + (if (place.isNotEmpty()) "$place · " else "") + msgs.size + (if (msgs.size > 1) " messages" else " message") + " · " + people, fontSize = if (narrow) 10.5.sp else 11.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            if (loading) Spinner(13, Kc.clay)
            if (wide) {
                Row(Modifier.padding(start = 6.dp), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(32.dp).clip(CircleShape).background(Kc.code).clickable(enabled = prev != null) { prev?.invoke() }, contentAlignment = Alignment.Center) {
                        Text("‹", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = if (prev != null) Kc.ink else Kc.mute.copy(alpha = 0.35f))
                    }
                    Box(Modifier.size(32.dp).clip(CircleShape).background(Kc.code).clickable(enabled = next != null) { next?.invoke() }, contentAlignment = Alignment.Center) {
                        Text("›", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = if (next != null) Kc.ink else Kc.mute.copy(alpha = 0.35f))
                    }
                }
            }
            Box {
                if (narrow) Box(Modifier.size(32.dp).clip(CircleShape).clickable { menu = true }, contentAlignment = Alignment.Center) { Icon(Icons.Default.MoreVert, "Plus", tint = Kc.mute, modifier = Modifier.size(19.dp)) }
                else IconButton(onClick = { menu = true }) { Icon(Icons.Default.MoreVert, "Plus", tint = Kc.mute) }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    DropdownMenuItem(text = { Text("Copier tout le fil") }, onClick = { menu = false; copyMail("") })
                    DropdownMenuItem(text = { Text("Ouvrir dans Gmail") }, onClick = { menu = false; openInGmail(ctx, account, id) })
                    DropdownMenuItem(text = { Text("Actualiser") }, onClick = { menu = false; reload++ })
                    DropdownMenuItem(text = { Text(if (showOld) "Replier les anciens" else "Tout déplier") }, onClick = { menu = false; if (showOld) showOld = false else { showOld = true; open = msgs.indices.toSet() } })
                }
            }
        }
        HorizontalDivider(color = Kc.line)
        if (error.isNotEmpty()) Text("⚠ " + error, color = Kc.err, fontSize = 12.5.sp, modifier = Modifier.padding(16.dp))
        if (loading && msgs.isEmpty()) Skeleton(3)
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = lazy, contentPadding = PaddingValues(top = if (narrow) 4.dp else 8.dp, bottom = 18.dp)) {
            itemsIndexed(idx, key = { _, i -> i }) { _, i ->
                if (i == -1) {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        HorizontalDivider(Modifier.weight(1f), color = Kc.line)
                        Text((msgs.size - 4).toString() + " messages plus anciens", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.clay,
                            modifier = Modifier.padding(horizontal = 8.dp).clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).clickable { showOld = true }.padding(horizontal = 12.dp, vertical = 6.dp))
                        HorizontalDivider(Modifier.weight(1f), color = Kc.line)
                    }
                } else MessageCard(msgs[i], i in open, id, accountEmail = accountEmail, copy = { copyMail(msgs[i].mid) }, compact = narrow) { open = if (i in open) open - i else open + i }
            }
        }
        // --- barre d'actions en bas, a portee du pouce (Copier, Repondre par dictee, Traite, Lancer l'IA) ---
        HorizontalDivider(color = Kc.line.copy(alpha = 0.75f))
        val barH = if (narrow) 38.dp else 44.dp
        Row(Modifier.fillMaxWidth().background(Kc.card).padding(horizontal = if (narrow) 6.dp else 12.dp, vertical = if (narrow) 5.dp else 7.dp), horizontalArrangement = Arrangement.spacedBy(if (narrow) 5.dp else 8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (narrow) {
                Box(Modifier.size(barH).clip(RoundedCornerShape(12.dp)).background(Kc.code).clickable(enabled = msgs.isNotEmpty()) { copyMail("") }, contentAlignment = Alignment.Center) {
                    Text("⧉", color = Kc.ink, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                }
            } else {
                Row(Modifier.height(barH).clip(RoundedCornerShape(14.dp)).background(Kc.code).clickable(enabled = msgs.isNotEmpty()) { copyMail("") }.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("⧉  Copier", color = Kc.ink, fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1)
                }
            }
            Row(
                Modifier.height(barH).clip(RoundedCornerShape(if (narrow) 12.dp else 14.dp))
                    .background(Kc.sonnet.copy(alpha = 0.12f))
                    .border(1.dp, Kc.sonnet.copy(alpha = 0.45f), RoundedCornerShape(if (narrow) 12.dp else 14.dp))
                    .clickable(enabled = msgs.isNotEmpty()) { replyOpen = true }
                    .padding(horizontal = if (narrow) 9.dp else 13.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(if (narrow) "↩ Rép." else "↩  Répondre", color = Kc.sonnet, fontWeight = FontWeight.Bold, fontSize = if (narrow) 12.5.sp else 13.5.sp, maxLines = 1)
            }
            if (doneLabel.isNotEmpty()) Row(Modifier.height(barH).clip(RoundedCornerShape(if (narrow) 12.dp else 14.dp)).background(Kc.ok.copy(alpha = 0.10f)).border(1.dp, Kc.ok.copy(alpha = 0.45f), RoundedCornerShape(if (narrow) 12.dp else 16.dp)).clickable { onDone(id, title) }.padding(horizontal = if (narrow) 8.dp else 12.dp),
                verticalAlignment = Alignment.CenterVertically) {
                Text(if (narrow) "✓" else "✓  Traité", color = Kc.ok, fontWeight = FontWeight.Bold, fontSize = if (narrow) 14.sp else 13.5.sp, maxLines = 1)
            }
            if (wide) Spacer(Modifier.weight(1f))
            Row((if (wide) Modifier.widthIn(min = 170.dp, max = 240.dp) else Modifier.weight(1f)).height(barH).clip(RoundedCornerShape(if (narrow) 12.dp else 14.dp)).background(Kc.clay).clickable(enabled = !sending && msgs.isNotEmpty()) { picker = true }.padding(horizontal = if (narrow) 8.dp else 16.dp),
                horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                if (sending) { Spinner(13, Color.White); Spacer(Modifier.width(6.dp)) }
                Text(if (narrow) "✦ IA" else "✦  Lancer l'IA", color = Color.White, fontWeight = FontWeight.Bold, fontSize = if (narrow) 13.5.sp else 15.sp, maxLines = 1)
            }
        }
    }
    }
    if (picker) AiPicker(title, onPick = { to, note -> picker = false; toAi(to, note) }, onDismiss = { picker = false })
    if (replyOpen && msgs.isNotEmpty()) {
        MailReplySheet(
            threadId = id,
            subject = title,
            account = account.ifBlank { accountEmail },
            accountEmail = accountEmail,
            msgs = msgs,
            onDismiss = { replyOpen = false },
            onSent = { isDraft ->
                replyOpen = false
                if (!isDraft) {
                    reload++
                    onReplied()
                }
            },
        )
    }
}

private val RE_EMAIL_ADDR = Regex("[A-Za-z0-9._%+\\-]+@[A-Za-z0-9.\\-]+\\.[A-Za-z]{2,}")

/** Feuille de reponse directe a un mail avec dictee vocale serveur (VoiceHub.startDraft) + Brouillon ou Envoyer. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MailReplySheet(
    threadId: String,
    subject: String,
    account: String,
    accountEmail: String,
    msgs: List<MailMsg>,
    onDismiss: () -> Unit,
    onSent: (Boolean) -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val lastExt = remember(msgs) { msgs.lastOrNull { !it.me } ?: msgs.last() }
    val primaryTo = remember(lastExt, account) {
        if (!lastExt.me && lastExt.email.isNotBlank()) lastExt.email
        else RE_EMAIL_ADDR.find(lastExt.to)?.value ?: lastExt.email
    }
    val extraCc = remember(msgs, primaryTo, account) {
        val own = setOf(account.lowercase(), accountEmail.lowercase(), primaryTo.lowercase()).filter { it.isNotBlank() }.toSet()
        val found = LinkedHashSet<String>()
        for (raw in listOf(lastExt.to, lastExt.cc)) {
            for (m in RE_EMAIL_ADDR.findAll(raw)) {
                val a = m.value.trim()
                if (a.lowercase() !in own) found.add(a)
            }
        }
        found.joinToString(", ")
    }
    var toField by remember(threadId) { mutableStateOf(primaryTo) }
    var replyAll by remember(threadId) { mutableStateOf(false) }
    var body by remember(threadId) { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val dictating = me.icall.klonidesk.VoiceHub.isDraftDictating

    val micPerm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) me.icall.klonidesk.VoiceHub.startDraft(body) { body = it }
        else Toast.makeText(ctx, "Micro refusé : autorise-le dans les réglages", Toast.LENGTH_LONG).show()
    }
    fun toggleMic() {
        if (me.icall.klonidesk.VoiceHub.isDraftDictating) {
            me.icall.klonidesk.VoiceHub.stopAndKeep()
        } else if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            me.icall.klonidesk.VoiceHub.startDraft(body) { body = it }
        } else {
            micPerm.launch(Manifest.permission.RECORD_AUDIO)
        }
    }
    DisposableEffect(Unit) {
        onDispose { if (me.icall.klonidesk.VoiceHub.isDraftDictating) me.icall.klonidesk.VoiceHub.stopAndKeep() }
    }

    fun submit(asDraft: Boolean) {
        if (me.icall.klonidesk.VoiceHub.isDraftDictating) me.icall.klonidesk.VoiceHub.stopAndKeep()
        val txt = body.trim()
        val dest = toField.trim()
        if (dest.isEmpty()) { Toast.makeText(ctx, "Destinataire vide", Toast.LENGTH_SHORT).show(); return }
        if (txt.isEmpty()) { Toast.makeText(ctx, "Écris ou dicte ta réponse", Toast.LENGTH_SHORT).show(); return }
        busy = true
        scope.launch {
            try {
                val payload = JSONObject()
                    .put("id", threadId)
                    .put("to", dest)
                    .put("subject", if (subject.startsWith("Re:", true)) subject else "Re: $subject")
                    .put("body", txt)
                    .put("draft", asDraft)
                if (replyAll && extraCc.isNotBlank()) payload.put("cc", extraCc)
                if (accountEmail.isNotBlank()) payload.put("account", accountEmail)
                Net.post("/api/mail/reply", payload)
                Toast.makeText(ctx, if (asDraft) "✓ Brouillon enregistré dans Gmail" else "✓ Réponse envoyée", Toast.LENGTH_SHORT).show()
                onSent(asDraft)
            } catch (e: Exception) {
                Toast.makeText(ctx, "⛔ " + (e.message ?: "envoi impossible"), Toast.LENGTH_LONG).show()
            }
            busy = false
        }
    }

    val st = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(
        onDismissRequest = { if (!busy) onDismiss() },
        sheetState = st,
        containerColor = Kc.card,
    ) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp).padding(bottom = 18.dp).navigationBarsPadding(),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Column(Modifier.weight(1f)) {
                    Text("Répondre au mail", fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink)
                    if (account.isNotBlank()) Text("Depuis : $account", fontSize = 11.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Row(
                    Modifier.clip(RoundedCornerShape(999.dp))
                        .background(if (dictating) Kc.err else Kc.clay)
                        .clickable(enabled = !busy) { toggleMic() }
                        .padding(horizontal = 13.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Icon(if (dictating) Icons.Default.Stop else Icons.Default.Mic, null, tint = Color.White, modifier = Modifier.size(16.dp))
                    Text(if (dictating) "Arrêter" else "Dicter", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Color.White)
                }
            }
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(12.dp))
                    .padding(horizontal = 10.dp, vertical = 7.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("À :", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
                    BasicTextField(
                        value = toField,
                        onValueChange = { toField = it },
                        singleLine = true,
                        textStyle = TextStyle(fontSize = 13.sp, color = Kc.ink),
                        cursorBrush = SolidColor(Kc.clay),
                        modifier = Modifier.weight(1f),
                    )
                }
                if (extraCc.isNotBlank()) {
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { replyAll = !replyAll }.padding(vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(if (replyAll) "☑ Répondre à tous" else "☐ Répondre à tous", fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = if (replyAll) Kc.clay else Kc.mute)
                        if (replyAll) Text("Cc : $extraCc", fontSize = 11.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    }
                }
                Text("Objet : Re: $subject", fontSize = 11.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(textDirection = dirOf(subject)))
            }
            if (dictating) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Box(Modifier.size(8.dp).background(Kc.err, CircleShape))
                    Text(me.icall.klonidesk.VoiceHub.stateText.ifBlank { "Écoute en cours… parle maintenant" }, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Kc.err)
                }
            }
            OutlinedTextField(
                value = body,
                onValueChange = { body = it },
                placeholder = { Text("Dicte avec le micro ou écris ta réponse…", fontSize = 14.sp, color = Kc.mute) },
                textStyle = TextStyle(fontSize = 15.sp, lineHeight = 21.sp, color = Kc.ink, textDirection = dirOf(body)),
                modifier = Modifier.fillMaxWidth().heightIn(min = 140.dp, max = 260.dp),
                shape = RoundedCornerShape(14.dp),
            )
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Row(
                    Modifier.height(44.dp).clip(RoundedCornerShape(13.dp)).background(Kc.code)
                        .clickable(enabled = !busy && body.isNotBlank()) { submit(asDraft = true) }
                        .padding(horizontal = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Brouillon", fontSize = 13.5.sp, fontWeight = FontWeight.Bold, color = if (!busy && body.isNotBlank()) Kc.ink else Kc.mute)
                }
                Row(
                    Modifier.weight(1f).height(44.dp).clip(RoundedCornerShape(13.dp))
                        .background(if (!busy && body.isNotBlank()) Kc.clay else Kc.clay.copy(alpha = 0.45f))
                        .clickable(enabled = !busy && body.isNotBlank()) { submit(asDraft = false) }
                        .padding(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (busy) { Spinner(14, Color.White); Spacer(Modifier.width(8.dp)) }
                    else { Icon(Icons.AutoMirrored.Filled.Send, null, tint = Color.White, modifier = Modifier.size(16.dp)); Spacer(Modifier.width(7.dp)) }
                    Text(if (busy) "Envoi…" else "Envoyer", fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
                }
            }
        }
    }
}

/** Un message : replie = une ligne (nom, date, debut du texte) ; ouvert = en-tete complet, texte selectionnable, liens */
@Composable
private fun MessageCard(m: MailMsg, expanded: Boolean, threadId: String = "", accountEmail: String = "", copy: (() -> Unit)? = null, compact: Boolean = false, toggle: () -> Unit) {
    val ctx = LocalContext.current
    val name = if (m.me) m.from.ifBlank { "moi" } else m.from.ifBlank { m.email }
    val bg = if (m.me) Kc.user else Kc.card
    val body = m.body.ifBlank { "(message vide)" }
    Column(Modifier.fillMaxWidth().padding(horizontal = if (compact) 5.dp else 10.dp, vertical = if (compact) 3.dp else 4.dp).clip(RoundedCornerShape(if (compact) 14.dp else 18.dp)).background(bg)
        .border(1.dp, if (expanded) Kc.line else Kc.line.copy(alpha = 0.45f), RoundedCornerShape(if (compact) 14.dp else 18.dp))) {
        Row(Modifier.fillMaxWidth().clickable(onClick = toggle).padding(start = if (compact) 8.dp else 12.dp, end = if (compact) 8.dp else 12.dp, top = if (compact) 8.dp else 11.dp, bottom = if (expanded) 4.dp else if (compact) 8.dp else 11.dp), verticalAlignment = Alignment.CenterVertically) {
            Avatar(name, if (compact) (if (expanded) 30 else 26) else (if (expanded) 38 else 32))
            Spacer(Modifier.width(if (compact) 7.dp else 10.dp))
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                    Text(name, fontSize = if (compact) 13.sp else 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false), style = TextStyle(textDirection = dirOf(name)))
                    if (m.me) Text("moi", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Kc.userInk, modifier = Modifier.padding(start = 5.dp).clip(RoundedCornerShape(5.dp)).background(Kc.userInk.copy(alpha = 0.12f)).padding(horizontal = 5.dp))
                    }
                    Spacer(Modifier.width(6.dp))
                    if (!expanded) Text(rowDate(m.ts), fontSize = if (compact) 10.5.sp else 11.sp, color = Kc.mute, maxLines = 1)
                }
                // ouvert : la date passe sous le nom (le nom n'est plus coupe en grand texte)
                if (expanded) Text((if (m.me) "à " + m.to.substringBefore('<').trim().ifBlank { m.to } else m.email) + " · " + niceDate(m.ts).ifBlank { m.date }, fontSize = if (compact) 10.5.sp else 11.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                else Text(body.replace('\n', ' '), fontSize = if (compact) 12.sp else 12.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(textDirection = dirOf(body)))
            }
        }
        if (expanded) {
            // 12/12 : le mail tel qu'il a ete ecrit (HTML, comme Gmail), nettoye par le serveur (traceurs retires, aucune connexion depuis le telephone)
            if (m.html.isNotBlank()) HtmlMail(m.html, Modifier.fillMaxWidth().padding(start = if (compact) 2.dp else 6.dp, end = if (compact) 2.dp else 6.dp, top = 4.dp, bottom = 6.dp).clip(RoundedCornerShape(10.dp)))
            else {
            val ann = remember(body) { linkify(body) }
            SelectionContainer {
                Text(ann, fontSize = if (compact) 14.sp else 15.sp, lineHeight = if (compact) 20.sp else 22.5.sp, color = Kc.ink, style = TextStyle(textDirection = dirOf(body)), modifier = Modifier.fillMaxWidth().padding(start = if (compact) 10.dp else 16.dp, end = if (compact) 10.dp else 16.dp, top = 6.dp, bottom = 10.dp))
            }
            }
            if (m.blocked > 0) Text("🛡 " + m.blocked + (if (m.blocked > 1) " traceurs bloqués" else " traceur bloqué") + if (m.blockedBy.isNotBlank()) " · " + m.blockedBy else "", fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.ok,
                modifier = Modifier.padding(start = 14.dp, bottom = 8.dp).clip(RoundedCornerShape(999.dp)).background(Kc.ok.copy(alpha = 0.10f)).padding(horizontal = 10.dp, vertical = 4.dp))
            val links = remember(body) { if (m.html.isNotBlank()) emptyList() else URL_RE.findAll(body).map { it.value.trimEnd('.', ',', ';', ':') }.distinct().take(4).toList() }
            if (links.isNotEmpty()) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(start = 14.dp, end = 14.dp, bottom = 12.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (u in links) Text("↗ " + (Uri.parse(u).host ?: u).removePrefix("www."), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Kc.clay, maxLines = 1,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).clickable {
                        try { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: Exception) { Toast.makeText(ctx, "Lien impossible a ouvrir", Toast.LENGTH_SHORT).show() }
                    }.padding(horizontal = 11.dp, vertical = 5.dp))
            }
            if (copy != null) Text("⧉ Copier ce message", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink,
                modifier = Modifier.padding(start = 14.dp, bottom = 8.dp).clip(RoundedCornerShape(999.dp)).background(Kc.code).clickable { copy() }.padding(horizontal = 12.dp, vertical = 6.dp))
            // 25/11 : pieces jointes du message, a la demande (images dans la visionneuse, PDF et autres dans le lecteur)
            if (threadId.isNotEmpty() && m.mid.isNotEmpty()) {
                val attKey = (accountEmail.trim().lowercase().ifBlank { "default" }) + ":" + m.mid
                val acctParam = if (accountEmail.isBlank()) "" else "&account=" + java.net.URLEncoder.encode(accountEmail, "UTF-8")
                var att by remember(attKey) { mutableStateOf(MailMem.att[attKey]) }
                var busy by remember(attKey) { mutableStateOf(false) }
                val sc = rememberCoroutineScope()
                val a = att
                if (a == null) Text(if (busy) "Recherche des pièces jointes…" else "📎 Pièces jointes", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = if (busy) Kc.mute else Kc.clay,
                    modifier = Modifier.padding(start = 14.dp, bottom = 12.dp).clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).clickable(enabled = !busy) {
                        busy = true
                        sc.launch {
                            try { val j = Net.getJson("/api/mail/att?id=" + threadId + "&m=" + m.mid + acctParam); val r = me.icall.klonidesk.strs(j, "files") to me.icall.klonidesk.strs(j, "skipped").size; MailMem.att[attKey] = r; att = r }
                            catch (e: Exception) { Toast.makeText(ctx, e.message ?: "erreur", Toast.LENGTH_LONG).show() }
                            busy = false
                        }
                    }.padding(horizontal = 12.dp, vertical = 6.dp))
                else {
                    if (a.first.isNotEmpty()) MediaBlock(a.first.filter { isImg(it) }, a.first.filter { !isImg(it) }, Modifier.padding(start = 14.dp, end = 14.dp, bottom = 10.dp))
                    if (a.first.isEmpty() || a.second > 0) Text(if (a.second > 0) a.second.toString() + " pièce(s) trop lourde(s) : à ouvrir dans Gmail" else "Aucune pièce jointe", fontSize = 12.sp, color = Kc.mute, modifier = Modifier.padding(start = 16.dp, bottom = 12.dp))
                }
            }
        }
    }
}

/** Choix du modele : feuille du bas, acces rapide personnalise en haut + tous les modeles (Claude, Gemini, Claude·Google, Codex) */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AiPicker(subject: String, onPick: (String, String) -> Unit, onDismiss: () -> Unit) {
    var note by remember { mutableStateOf("") }
    var editQuick by remember { mutableStateOf(false) }
    var showAll by remember { mutableStateOf(false) }
    val all = remember { quickModelCatalog() }
    val quickKeys = me.icall.klonidesk.Store.quickModelsState.value
    val pinned = quickKeys.mapNotNull { k -> all.firstOrNull { it.key == k } }
    val others = all.filter { it.key !in quickKeys }
    val narrow = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp < 380
    val st = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    @Composable fun ModelGrid(row: List<QuickModel>) {
        val compact = row.size >= 4 || narrow
        Row(horizontalArrangement = Arrangement.spacedBy(if (narrow) 5.dp else 7.dp)) {
            for (m in row) Column(Modifier.weight(1f).heightIn(min = if (narrow) 64.dp else if (compact) 80.dp else 86.dp).clip(RoundedCornerShape(if (narrow) 12.dp else 16.dp)).background(m.color.copy(alpha = 0.09f)).border(1.dp, m.color.copy(alpha = 0.38f), RoundedCornerShape(if (narrow) 12.dp else 16.dp))
                .clickable { onPick(m.key, note.trim()) }.padding(horizontal = 3.dp, vertical = if (narrow) 6.dp else 10.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                Box(Modifier.size(if (narrow) 24.dp else if (compact) 28.dp else 32.dp).clip(CircleShape).background(m.color), contentAlignment = Alignment.Center) { Text(m.short.take(1), color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = if (narrow) 11.5.sp else if (compact) 13.sp else 14.5.sp) }
                Text(m.short, fontSize = if (narrow) 11.5.sp else if (compact) 12.5.sp else 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.padding(top = if (narrow) 3.dp else 5.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(m.sub, fontSize = if (narrow) 9.sp else 10.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = st, containerColor = Kc.card) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = if (narrow) 10.dp else 16.dp).padding(bottom = if (narrow) 14.dp else 20.dp).navigationBarsPadding()) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("Lancer une discussion", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, modifier = Modifier.weight(1f))
                Text("✎ Modifier", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Kc.clay,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).clickable { editQuick = true }.padding(horizontal = 10.dp, vertical = 5.dp))
            }
            Text(subject, fontSize = 12.5.sp, color = Kc.mute, maxLines = 2, overflow = TextOverflow.Ellipsis, style = TextStyle(textDirection = dirOf(subject)), modifier = Modifier.padding(top = 3.dp, bottom = 10.dp))
            // 25/11 : ta consigne part avec le mail (« réponds que c'est réglé », « fais un brouillon en hébreu »…) ; vide = le mail seul
            BasicTextField(note, { note = it.take(4000) }, Modifier.fillMaxWidth().padding(bottom = 12.dp).clip(RoundedCornerShape(14.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(14.dp)).padding(horizontal = 12.dp, vertical = 10.dp).heightIn(min = 44.dp),
                textStyle = TextStyle(fontSize = 14.sp, color = Kc.ink, textDirection = dirOf(note)), cursorBrush = SolidColor(Kc.clay), maxLines = 5,
                decorationBox = { inner -> Box { if (note.isEmpty()) Text("Ta consigne (facultatif), puis choisis le modèle", fontSize = 13.5.sp, color = Kc.mute); inner() } })
            if (pinned.isNotEmpty()) {
                Text("ACCÈS RAPIDE", fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = Kc.mute, letterSpacing = 0.8.sp, modifier = Modifier.padding(start = 4.dp, bottom = 6.dp))
                val chunks = if (pinned.size <= 3) listOf(pinned) else pinned.chunked(4)
                for ((ci, row) in chunks.withIndex()) {
                    if (ci > 0) Spacer(Modifier.height(7.dp))
                    ModelGrid(row)
                }
            }
            if (others.isNotEmpty()) {
                Text(if (showAll || pinned.isEmpty()) "▾  Autres modèles" else "▸  Tous les autres modèles (${others.size})", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Kc.clay,
                    modifier = Modifier.padding(top = 12.dp, bottom = 6.dp, start = 4.dp).clickable { showAll = !showAll })
                if (showAll || pinned.isEmpty()) {
                    for ((grp, listG) in others.groupBy { it.group }) {
                        Text(grp, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Kc.mute, letterSpacing = 0.8.sp, modifier = Modifier.padding(start = 4.dp, bottom = 5.dp, top = 6.dp))
                        for ((ri, row) in listG.chunked(4).withIndex()) {
                            if (ri > 0) Spacer(Modifier.height(6.dp))
                            ModelGrid(row)
                        }
                    }
                }
            }
        }
    }
    if (editQuick) QuickModelsSheet(all, onDismiss = { editQuick = false })
}

/** Bandeau du lancement de l'IA sur un mail (12/12) : en cours, ouverte (avec « Ouvrir »), ou erreur */
private class AiNote(val busy: Boolean, val ok: Boolean, val text: String, val sid: String)

/** Lance l'IA sur un fil SANS quitter les mails, puis verifie que la session est bien dans la liste du serveur (10 s max) */
private suspend fun launchMailAi(id: String, to: String, note: String, model: String, subject: String, accountEmail: String = ""): AiNote = try {
    val body = JSONObject().put("id", id).put("to", to).put("note", note)
    if (accountEmail.isNotBlank()) body.put("account", accountEmail)
    val r = Net.post("/api/mail/ai", body)
    val sid = r.optString("id")
    if (sid.isEmpty()) AiNote(false, false, "⛔ Session NON ouverte : le serveur n'a rien créé", "")
    else {
        var seen = false
        for (i in 0 until 20) { if (Sessions.list.value.any { it.id == sid }) { seen = true; break }; delay(500) }
        if (!seen) seen = try { Net.getJson("/api/status?id=$sid").optString("model").isNotBlank() || Sessions.list.value.any { it.id == sid } } catch (e: Exception) { false }
        if (seen) AiNote(false, true, "✓ Session $model ouverte" + if (subject.isNotBlank()) " · " + subject else "", sid)
        else AiNote(false, false, "⚠️ Session $model créée mais pas encore visible : vérifie dans Sessions", sid)
    }
} catch (e: ReloginException) { Sessions.relogin.value = true; AiNote(false, false, "⛔ Session NON ouverte : reconnexion nécessaire", "")
} catch (e: kotlinx.coroutines.CancellationException) { throw e
} catch (e: Exception) { AiNote(false, false, "⛔ Session NON ouverte : " + (e.message ?: "erreur"), "") }

@Composable
private fun AiBanner(n: AiNote?, modifier: Modifier, open: (String) -> Unit, dismiss: () -> Unit) {
    if (n == null) return
    val bg = if (n.busy) Kc.ink else if (n.ok) Kc.ok else Kc.err
    Row(modifier.padding(horizontal = 14.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(bg).clickable(enabled = !n.busy) { dismiss() }.padding(start = 14.dp, end = 6.dp, top = 4.dp, bottom = 4.dp).heightIn(min = 44.dp),
        verticalAlignment = Alignment.CenterVertically) {
        if (n.busy) { Spinner(14, Color.White); Spacer(Modifier.width(10.dp)) }
        Text(n.text, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        if (!n.busy && n.sid.isNotEmpty()) Text("OUVRIR", color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp,
            modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable { open(n.sid) }.padding(horizontal = 12.dp, vertical = 10.dp))
    }
}

/** 17/12 : bouton rond flottant (recharger, haut/bas de la liste) */
@Composable
private fun RoundFloatBtn(icon: String, label: String, onClick: () -> Unit) {
    Box(Modifier.size(44.dp).shadow(8.dp, CircleShape).clip(CircleShape).background(Kc.ink).clickable(onClickLabel = label, onClick = onClick), contentAlignment = Alignment.Center) {
        Text(icon, color = Kc.bg, fontSize = 20.sp, fontWeight = FontWeight.Bold)
    }
}

/** Bouton flottant des mails (12/12) : aller aux Sessions / a l'Accueil sans glisser */
@Composable
private fun FloatBtn(icon: String, label: String, onClick: () -> Unit) {
    Row(Modifier.height(44.dp).shadow(8.dp, RoundedCornerShape(999.dp)).clip(RoundedCornerShape(999.dp)).background(Kc.ink).clickable(onClick = onClick).padding(horizontal = 18.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(icon, color = Kc.bg, fontSize = 16.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.width(8.dp))
        Text(label, color = Kc.bg, fontSize = 14.sp, fontWeight = FontWeight.Bold)
    }
}

/** Page HTML d'un message : styles du mail en tete, CSP = aucune connexion (images deja incluses par le serveur), aucun script du mail */
private fun mailPage(html: String): String {
    val styles = Regex("(?is)<style\\b[^>]*>.*?</style>").findAll(html).joinToString("\n") { it.value }
    val bodyM = Regex("(?is)<body\\b[^>]*>(.*)</body>").find(html)
    var body = bodyM?.groupValues?.get(1) ?: html
    body = body.replace(Regex("(?is)<style\\b[^>]*>.*?</style>"), "").replace(Regex("(?is)<head\\b[^>]*>.*?</head>"), "").replace(Regex("(?is)</?(html|body)\\b[^>]*>"), "")
    return """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'nonce-kd1'">
<style>html,body{margin:0;padding:0;background:#fff;color:#202124;font-family:Roboto,Arial,sans-serif;font-size:15px;line-height:1.45;overflow-wrap:break-word}
#kd{padding:6px 12px 10px} img{max-width:100%;height:auto} pre{white-space:pre-wrap}
.kq-hide{display:none!important} a.kq{display:inline-block;margin:8px 0 4px;padding:0 12px;border-radius:10px;background:#e8eaed;color:#5f6368;font:bold 15px/22px sans-serif;text-decoration:none;letter-spacing:2px}</style>
$styles</head><body><div id="kd" dir="auto">$body</div>
<script nonce="kd1">
(function(){var sel='.gmail_quote,blockquote[type=cite],.yahoo_quoted,#appendonsend,div[id^=divRplyFwdMsg],#divRplyFwdMsg';
var all=[].slice.call(document.querySelectorAll('#kd '+sel.split(',').join(',#kd ')));
all.forEach(function(q){for(var p=q.parentElement;p;p=p.parentElement){if(all.indexOf(p)>=0)return;}var a=document.createElement('a');a.className='kq';a.href='kloni:q';a.textContent='•••';q.parentNode.insertBefore(a,q);q.classList.add('kq-hide');q.setAttribute('data-kq','1');});
window.kFit=function(){var b=document.body,d=document.getElementById('kd');b.style.zoom='';var w=d.scrollWidth,vw=document.documentElement.clientWidth||window.innerWidth;var z=1;if(w>vw+2){z=vw/w;b.style.zoom=z;}var r=d.getBoundingClientRect().height;return Math.ceil(Math.max(r,d.offsetHeight*z))+4;};
window.kToggle=function(){[].forEach.call(document.querySelectorAll('[data-kq]'),function(q){q.classList.toggle('kq-hide');});return kFit();};})();
</script></body></html>"""
}

/** Message HTML dans une WebView SANS reseau : hauteur = celle du contenu (la liste defile, pas la WebView), liens ouverts hors de l'appli */
@Composable
private fun HtmlMail(html: String, modifier: Modifier) {
    val ctx = LocalContext.current
    var hDp by remember(html) { mutableIntStateOf(0) }
    val page = remember(html) { mailPage(html) }
    androidx.compose.ui.viewinterop.AndroidView(factory = { c ->
        android.webkit.WebView(c).apply {
            settings.javaScriptEnabled = true // seulement le petit script ci-dessus (nonce) : la CSP refuse tout script du mail
            settings.blockNetworkLoads = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.domStorageEnabled = false
            settings.setSupportZoom(false)
            settings.textZoom = 100
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = android.view.View.OVER_SCROLL_NEVER
            setBackgroundColor(android.graphics.Color.WHITE)
            fun measure(v: android.webkit.WebView) = v.evaluateJavascript("window.kFit?kFit():document.documentElement.scrollHeight") { r -> r?.trim('"')?.toFloatOrNull()?.let { if (it > 0) hDp = it.toInt() } }
            webViewClient = object : android.webkit.WebViewClient() {
                override fun shouldOverrideUrlLoading(v: android.webkit.WebView, r: android.webkit.WebResourceRequest): Boolean {
                    val u = r.url
                    if (u.scheme == "kloni") { v.evaluateJavascript("kToggle()") { x -> x?.trim('"')?.toFloatOrNull()?.let { if (it > 0) hDp = it.toInt() } }; return true }
                    if (u.scheme == "http" || u.scheme == "https" || u.scheme == "mailto" || u.scheme == "tel") try { ctx.startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: Exception) { Toast.makeText(ctx, "Lien impossible à ouvrir", Toast.LENGTH_SHORT).show() }
                    return true
                }
                // filet : rien ne sort du telephone, meme si une adresse echappait au nettoyage du serveur
                override fun shouldInterceptRequest(v: android.webkit.WebView, r: android.webkit.WebResourceRequest): android.webkit.WebResourceResponse? =
                    if (r.url.scheme == "data" || r.url.toString() == "about:blank") null else android.webkit.WebResourceResponse("text/plain", "utf-8", java.io.ByteArrayInputStream(ByteArray(0)))
                override fun onPageFinished(v: android.webkit.WebView, url: String?) { measure(v); v.postDelayed({ measure(v) }, 350); v.postDelayed({ measure(v) }, 1200) }
            }
        }
    }, update = { w -> if (w.tag != page) { w.tag = page; w.loadDataWithBaseURL("about:blank", page, "text/html", "utf-8", null) } },
        modifier = modifier.height(if (hDp > 0) hDp.dp else 160.dp))
}
