package me.icall.klonidesk.ui

import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Reply
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Menu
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
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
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
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.icall.klonidesk.BgSync
import me.icall.klonidesk.Net
import me.icall.klonidesk.NetState
import me.icall.klonidesk.Outbox
import me.icall.klonidesk.ReloginException
import me.icall.klonidesk.Sessions
import me.icall.klonidesk.Store
import me.icall.klonidesk.VoiceHub
import org.json.JSONArray
import org.json.JSONObject

/*
 * Ecran MAILS v3 — style Gmail Android (21/12/2026) :
 * - Barre de recherche pilule Material 3 en haut (☰ libelles · « Rechercher dans … » · pastille boite y68/icalldev 1 appui).
 * - Liste aeree sur surface unifiee : avatars ronds alignes dans UNE colonne fixe a gauche (meme en boite mixte FR/HE),
 *   hierarchie typographique nette (expediteur gras + date teintee si non lu, objet, extrait, badge « ↩ Repondu »),
 *   glisser droite = Traite, glisser gauche = IA, aucun gros bouton noir flottant sur les mails.
 * - Vue lecture style Gmail : barre du haut epuree (← · ✓ Traite · ⧉ Copier · ‹ › · ⋮), objet complet dans le fil qui defile,
 *   messages plein bord separes par un filet fin (plus de double boite etriquee), details De/A/Cc depliables,
 *   et boutons d'action ergonomiques en bas (↩ Repondre par dictee · ✓ Traite · ✦ Lancer l'IA).
 */

private data class MailItem(
    val id: String,
    val subject: String,
    val from: String,
    val who: String,
    val date: Long,
    val n: Int,
    val snippet: String,
    val unread: Boolean,
    val replied: Boolean,
    val important: Boolean,
)

private class MailMsg(
    val from: String,
    val email: String,
    val me: Boolean,
    val to: String,
    val cc: String,
    val date: String,
    val ts: Long,
    val body: String,
    val mid: String = "",
    val html: String = "",
    val blocked: Int = 0,
    val blockedBy: String = "",
    val unread: Boolean = false,
    val hasHtml: Boolean = false,
    val hasRemoteImgs: Boolean = false,
)

/** geste « traite / archive » qu'on peut annuler : de quoi remettre le mail exactement a sa place */
private class MailUndo(val id: String, val subject: String, val item: MailItem?, val at: Int, val label: String, val word: String)

private fun mailOf(o: JSONObject) = MailItem(
    o.optString("id"),
    o.optString("subject"),
    o.optString("from"),
    o.optString("who"),
    o.optLong("date"),
    o.optInt("n"),
    o.optString("snippet"),
    o.optBoolean("unread"),
    o.optBoolean("replied"),
    o.optBoolean("important"),
)

private fun msgsOf(a: JSONArray?) = if (a == null) emptyList() else List(a.length()) { i ->
    val o = a.getJSONObject(i)
    MailMsg(
        o.optString("from"),
        o.optString("email"),
        o.optBoolean("me"),
        o.optString("to"),
        o.optString("cc"),
        o.optString("date"),
        o.optLong("ts"),
        o.optString("body"),
        o.optString("mid"),
        o.optString("html"),
        o.optInt("blocked"),
        o.optJSONArray("blockedBy")?.let { arr -> List(arr.length()) { arr.optString(it) }.filter { it.isNotBlank() }.joinToString(", ") } ?: "",
        o.optBoolean("unread"),
        o.optBoolean("hasHtml"),
        o.optBoolean("hasRemoteImgs"),
    )
}

/** Detecte si un mail HTML a vraiment besoin d'une WebView (images, tableaux, mise en page CSS).
 *  Sinon (90 % des mails simples/conversationnels) : rendu natif Compose en < 2 ms au lieu de ~500 ms de WebView ! */
private val RICH_HTML_RE = Regex("<(img|table|style|hr|h[1-4]|svg|button)\\b|background(-color)?\\s*:|border(-left|-right|-top|-bottom)?\\s*:", RegexOption.IGNORE_CASE)
private fun isRichHtml(html: String): Boolean = html.isNotBlank() && RICH_HTML_RE.containsMatchIn(html)

/** Fils deja ouverts (memoire de l'appli) : rouvrir un mail = immediat, puis mise a jour discrete */
private object MailMem {
    val threads = object : LinkedHashMap<String, Pair<String, List<MailMsg>>>(48, 0.75f, true) {
        override fun removeEldestEntry(e: MutableMap.MutableEntry<String, Pair<String, List<MailMsg>>>?) = size > 48
    }
    private val at = HashMap<String, Long>()
    fun put(k: String, subject: String, l: List<MailMsg>, time: Long = System.currentTimeMillis()) { threads[k] = subject to l; at[k] = time }
    /** 22/12 : un fil garde plus vieux que son dernier message se relit (avant, la reponse recue entre-temps ne s'affichait pas) */
    fun fresh(k: String, lastDate: Long) = threads.containsKey(k) && (at[k] ?: 0L) > lastDate + 60_000
    val att = HashMap<String, Pair<List<String>, Int>>()
    val heights = HashMap<Int, Int>()
    fun putHeight(key: Int, h: Int) {
        if (h <= 0) return
        if (heights.size > 240) heights.clear()
        heights[key] = h
    }
}

private val MailTnum = TextStyle(fontFeatureSettings = "tnum")

/** Palette Gmail nette : pastille ronde pleine a couleur stable par expediteur */
private val AV_COLORS = listOf(0xFF1A73E8, 0xFFD93025, 0xFF1E8E3E, 0xFFE37400, 0xFF9334E6, 0xFF00897B, 0xFFC2603F, 0xFF5F6368)

@Composable
private fun Avatar(name: String, size: Int = 40, strong: Boolean = true) {
    val clean = name.trim().trimStart('"', '\'', '«', ' ')
    val c = Color(AV_COLORS[Math.floorMod(clean.lowercase().hashCode(), AV_COLORS.size)])
    Box(
        Modifier.size(size.dp).clip(CircleShape).background(if (strong) c else c.copy(alpha = 0.16f)),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            clean.take(1).uppercase().ifBlank { "?" },
            color = if (strong) Color.White else c,
            fontWeight = FontWeight.Bold,
            fontSize = (size * 0.43f).sp,
        )
    }
}

private fun cal(ts: Long) = java.util.Calendar.getInstance().apply { timeInMillis = ts }
private fun dayNo(c: java.util.Calendar) = c.get(java.util.Calendar.YEAR) * 400 + c.get(java.util.Calendar.DAY_OF_YEAR)
private fun fmt(p: String, ts: Long) = java.text.SimpleDateFormat(p, java.util.Locale.FRENCH).format(java.util.Date(ts))

/** Date d'une ligne façon Gmail : « 16:55 », « hier », « lun. », « 21 nov. » */
private fun rowDate(ts: Long): String {
    if (ts <= 0) return ""
    val d = dayNo(java.util.Calendar.getInstance()) - dayNo(cal(ts))
    return when {
        d <= 0 -> fmt("HH:mm", ts)
        d == 1 -> "hier"
        d < 7 -> fmt("EEE", ts)
        else -> fmt("d MMM", ts)
    }
}

/** « Aujourd'hui 16:32 » / « Hier 09:10 » / « dim. 22 nov. 16:32 » */
private fun niceDate(ts: Long): String {
    if (ts <= 0) return ""
    val d = dayNo(java.util.Calendar.getInstance()) - dayNo(cal(ts))
    val hm = fmt("HH:mm", ts)
    return when {
        d <= 0 -> "Aujourd'hui $hm"
        d == 1 -> "Hier $hm"
        cal(ts).get(java.util.Calendar.YEAR) == java.util.Calendar.getInstance().get(java.util.Calendar.YEAR) -> fmt("EEE d MMM", ts) + " " + hm
        else -> fmt("d MMM yyyy", ts) + " " + hm
    }
}

/** Squelette discret style Gmail pendant le 1er chargement */
@Composable
private fun Skeleton(rows: Int = 6) {
    Column(Modifier.fillMaxWidth().background(Kc.card)) {
        repeat(rows) { i ->
            if (i > 0) HorizontalDivider(color = Kc.line.copy(alpha = 0.45f), modifier = Modifier.padding(start = 70.dp))
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 13.dp), verticalAlignment = Alignment.Top) {
                Box(Modifier.size(40.dp).clip(CircleShape).background(Kc.code))
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                    Box(Modifier.fillMaxWidth(0.38f).height(11.dp).clip(RoundedCornerShape(5.dp)).background(Kc.code))
                    Box(Modifier.fillMaxWidth(0.82f).height(12.dp).clip(RoundedCornerShape(6.dp)).background(Kc.code))
                    Box(Modifier.fillMaxWidth(0.62f).height(10.dp).clip(RoundedCornerShape(5.dp)).background(Kc.code.copy(alpha = 0.65f)))
                }
            }
        }
    }
}

/** Squelette d'un message ouvert (pendant le court chargement HTML direct : aucun flash texte brut -> HTML) */
@Composable
private fun MessageSkeleton(compact: Boolean = false) {
    Column(Modifier.fillMaxWidth().background(Kc.card).padding(horizontal = if (compact) 12.dp else 16.dp, vertical = 14.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(if (compact) 34.dp else 40.dp).clip(CircleShape).background(Kc.code))
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Box(Modifier.fillMaxWidth(0.45f).height(12.dp).clip(RoundedCornerShape(6.dp)).background(Kc.code))
                Box(Modifier.fillMaxWidth(0.28f).height(9.dp).clip(RoundedCornerShape(5.dp)).background(Kc.code.copy(alpha = 0.65f)))
            }
        }
        Spacer(Modifier.height(16.dp))
        Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
            Box(Modifier.fillMaxWidth(0.95f).height(11.dp).clip(RoundedCornerShape(5.dp)).background(Kc.code.copy(alpha = 0.7f)))
            Box(Modifier.fillMaxWidth(0.88f).height(11.dp).clip(RoundedCornerShape(5.dp)).background(Kc.code.copy(alpha = 0.65f)))
            Box(Modifier.fillMaxWidth(0.76f).height(11.dp).clip(RoundedCornerShape(5.dp)).background(Kc.code.copy(alpha = 0.55f)))
            Spacer(Modifier.height(4.dp))
            Box(Modifier.fillMaxWidth(0.92f).height(11.dp).clip(RoundedCornerShape(5.dp)).background(Kc.code.copy(alpha = 0.55f)))
            Box(Modifier.fillMaxWidth(0.55f).height(11.dp).clip(RoundedCornerShape(5.dp)).background(Kc.code.copy(alpha = 0.45f)))
        }
    }
}

private fun openInGmail(ctx: android.content.Context, account: String, id: String) {
    try {
        ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://mail.google.com/mail/u/" + account.ifBlank { "0" } + "/#all/" + id)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: Exception) {
        Toast.makeText(ctx, "Gmail introuvable", Toast.LENGTH_SHORT).show()
    }
}

private data class MailBoxOpt(val id: String, val label: String, val email: String, val defaultLabel: String)

private val DEFAULT_MAIL_BOXES = listOf(
    MailBoxOpt("default", "Principal", "", "traiting"),
)

/**
 * Panneau tout a GAUCHE, avant la liste des sessions : les mails (boite y68 ou icalldev, bascule 1 appui en haut).
 * Style Gmail Android : barre de recherche pilule, liste aeree, lecture plein bord avec reponse par dictee et lancement IA.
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
    val online by me.icall.klonidesk.NetState.online.collectAsState()
    LaunchedEffect(active) {
        if (!active) return@LaunchedEffect
        // 22/12 : le serveur rend `name` (nom affiche) et `label` (libelle de depart) ; l'appli affichait le libelle comme nom de boite
        fun take(j: JSONObject?) {
            val arr = j?.optJSONArray("boxes") ?: return
            if (arr.length() == 0) return
            val parsed = List(arr.length()) { i ->
                val o = arr.getJSONObject(i)
                MailBoxOpt(
                    id = o.optString("id", "box$i"),
                    label = o.optString("name").ifBlank { o.optString("email").substringBefore('@') }.ifBlank { "Boîte ${i + 1}" },
                    email = if (i == 0) "" else o.optString("email"),
                    defaultLabel = o.optString("label").ifBlank { "INBOX" },
                )
            }
            if (parsed != boxes) boxes = parsed
            if (boxIdx !in parsed.indices) boxIdx = 0
        }
        take(Net.peek("/api/mail/boxes"))
        try { take(Net.getJson("/api/mail/boxes")) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { /* la liste gardee suffit ; deja au journal */ }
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
    // ce que l'utilisateur a deja fait (traite, archive, deplace, lu) reste fait a l'ecran, meme si le serveur ne le sait pas encore
    fun seen(l: String, a: JSONArray): List<MailItem> = List(a.length()) { mailOf(a.getJSONObject(it)) }
        .filter { !Outbox.mailHidden(accountEmail, l, it.id) }.map { if (it.unread && Outbox.mailRead(it.id)) it.copy(unread = false) else it }
    fun saved(l: String): List<MailItem> = try {
        // la copie du telephone, tenue a jour en arriere-plan (BgSync) ; avant la 1.57, elle etait dans les reglages
        val disk = me.icall.klonidesk.NetCache.get(BgSync.listPath(l, accountEmail))?.let { JSONObject(it).optJSONArray("mails") }
        seen(l, disk ?: JSONArray(prefs.getString(listPrefKey(l), "[]")))
    } catch (e: Exception) { emptyList() }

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
    var labels by remember(acctKey) { mutableStateOf<List<Triple<String, String, Boolean>>>(emptyList()) }
    var labelMenu by remember { mutableStateOf(false) }
    var query by remember(acctKey) { mutableStateOf("") }
    var onlyUnread by remember(acctKey) { mutableStateOf(false) }
    var onlyUnreplied by remember(acctKey) { mutableStateOf(false) }
    var undo by remember(acctKey) { mutableStateOf<MailUndo?>(null) }
    // un mail remis dans la liste doit revenir avec un balayage neuf (sinon il revenait « deja balaye », donc invisible)
    val back = remember(acctKey) { androidx.compose.runtime.mutableStateMapOf<String, Int>() }
    var actionsFor by remember { mutableStateOf<MailItem?>(null) }
    var aiFor by remember { mutableStateOf<MailItem?>(null) }
    var launching by remember { mutableStateOf(false) }
    var aiNote by remember { mutableStateOf<AiNote?>(null) }
    LaunchedEffect(aiNote) {
        val a = aiNote
        if (a != null && !a.busy) {
            delay(if (a.ok) 6000 else 9000)
            if (aiNote === a) aiNote = null
        }
    }
    var searchOpen by remember(acctKey) { mutableStateOf(false) }
    LaunchedEffect(undo) { if (undo != null) { delay(8000); undo = null } }
    val pull = rememberPullToRefreshState()
    val listState = rememberLazyListState()
    var globalQ by remember(acctKey) { mutableStateOf("") }
    var moveFor by remember { mutableStateOf<MailItem?>(null) }
    var refreshing by remember(acctKey) { mutableStateOf(false) }
    /** heure de la liste affichee (utile hors ligne) */
    var listAt by remember(acctKey) { androidx.compose.runtime.mutableLongStateOf(0L) }
    fun switchBox(targetIdx: Int) {
        if (targetIdx !in boxes.indices || targetIdx == boxIdx) return
        boxIdx = targetIdx
    }

    suspend fun load() {
        loading = true
        try {
            val gq = globalQ; val lab = label
            val path = BgSync.listPath(lab, accountEmail, n) + (if (fresh) "&fresh=1" else "") + if (gq.isNotEmpty()) "&q=" + java.net.URLEncoder.encode(gq, "UTF-8") else ""
            val j = Net.getJson(path)
            fresh = false
            if (gq.isEmpty()) {
                labelName = j.optString("labelName", label)
                sysLabel = j.optBoolean("sys")
            }
            account = j.optString("account", account)
            j.optJSONArray("labels")?.let { la ->
                labels = List(la.length()) { i ->
                    val o = la.getJSONObject(i)
                    Triple(o.optString("id"), o.optString("name"), o.optBoolean("sys"))
                }
            }
            mails = seen(lab, j.optJSONArray("mails") ?: JSONArray())
            more = j.optBoolean("more")
            if (gq.isEmpty()) { prefs.edit().putString(prefLabNameKey, labelName).remove(listPrefKey(lab)).apply(); listAt = me.icall.klonidesk.NetCache.at(path) }
            error = ""
        } catch (e: ReloginException) {
            Sessions.relogin.value = true
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: me.icall.klonidesk.OfflineException) {
            // rien a dire quand la liste gardee est la : le bandeau « Hors ligne » suffit
            error = if (globalQ.isNotEmpty()) "Pas de réseau : la recherche dans toute la boîte attendra" else if (mails.isEmpty()) "Pas de réseau, et « $labelName » n'a pas encore été ouvert sur ce téléphone" else ""
        } catch (e: Exception) {
            error = e.message ?: "erreur"
        }
        loading = false
    }

    LaunchedEffect(n, tick, label, globalQ, active, acctKey, online) {
        if (!active) return@LaunchedEffect
        while (true) {
            load()
            delay(120000); me.icall.klonidesk.Sessions.awaitFg()
        }
    }
    // 21/12 : prechargement silencieux des premiers fils (noimg=1 = ZERO image distante, ZERO traceur d'ouverture) -> ouverture en 0 ms !
    // 22/12 : les 30 de la liste sur le telephone (lisibles sans reseau), les 12 premiers en memoire ; un fil qui a recu un message est relu
    val topIdsKey = remember(mails) { mails.take(30).joinToString(",") { it.id + it.date } }
    LaunchedEffect(topIdsKey, acctKey, active) {
        if (!active || mails.isEmpty()) return@LaunchedEffect
        delay(250)
        val rows = mails.map { it.id to it.date }
        for ((tid, date) in rows.take(12)) {
            val k = "$acctKey:$tid"
            if (MailMem.fresh(k, date)) continue
            BgSync.threads(accountEmail, listOf(tid to date), 1)
            val p = BgSync.threadPath(tid, accountEmail)
            val j = Net.peek(p) ?: continue
            val l = msgsOf(j.optJSONArray("messages"))
            if (l.isNotEmpty()) MailMem.put(k, j.optString("subject"), l, me.icall.klonidesk.NetCache.at(p))
        }
        BgSync.threads(accountEmail, rows)
    }
    if (refreshing) LaunchedEffect(true) { fresh = true; try { load() } finally { refreshing = false } }

    // INBOX = la boite de reception : l'en sortir, c'est archiver (22/12, boite « Dev » : glisser vers la droite)
    val canDone = !sysLabel || label == "INBOX"
    val doneWord = if (label == "INBOX") "Archivé" else "Traité"
    fun putBack(u: MailUndo) {
        if (u.label != label || u.item == null || mails.any { it.id == u.id }) return
        back[u.id] = (back[u.id] ?: 0) + 1
        mails = mails.toMutableList().apply { add(u.at.coerceIn(0, size), u.item) }
    }
    // Les gestes partent depuis l'appli, pas depuis l'ecran : le quitter juste apres ne les annule plus (22/12)
    fun ui(f: () -> Unit) = android.os.Handler(android.os.Looper.getMainLooper()).post(f)
    fun markDone(id: String, subj: String) {
        val at = mails.indexOfFirst { it.id == id }
        val u = MailUndo(id, subj, mails.getOrNull(at), at, label, doneWord)
        mails = mails.filter { it.id != id }
        undo = u
        Sessions.later {
            try {
                Net.post("/api/mail/label", withAcct(JSONObject().put("id", id).put("done", true).put("label", u.label)))
                if (u.item?.unread == true) Net.post("/api/mail/read", withAcct(JSONObject().put("id", id)))
            } catch (e: Exception) {
                ui { if (undo === u) undo = null; putBack(u); me.icall.klonidesk.toastErr(ctx, e, if (u.word == "Archivé") "Pas archivé : " else "Pas traité : ") }
            }
        }
    }
    fun undoDone(u: MailUndo) {
        undo = null
        putBack(u)
        Sessions.later {
            try {
                Net.post("/api/mail/label", withAcct(JSONObject().put("id", u.id).put("done", false).put("label", u.label)))
                ui { fresh = true; tick++ }
            } catch (e: Exception) { ui { me.icall.klonidesk.toastErr(ctx, e, "Pas annulé : "); tick++ } }
        }
    }

    val curAcctKeyRef = remember { arrayOf("") }
    curAcctKeyRef[0] = acctKey

    /** la consigne (tapee, dictee, ou encore a transcrire) est lue dans le brouillon du mail : rien ne se perd si l'ecran se ferme */
    fun launchAi(id: String, to: String, subject: String = "") {
        if (launching) return
        launching = true
        val model = quickModelCatalog().firstOrNull { it.key == to }?.short ?: to
        val boxAcctEmail = accountEmail
        val boxAcctKey = acctKey
        val cleanLab = curBox.defaultLabel
        aiNote = AiNote(true, false, "Ouverture de la session $model…", "")
        Sessions.later {
            try {
                val res = launchMailAi(id, to, model, subject, boxAcctEmail, cleanLab)
                ui {
                    aiNote = res.note
                    if (res.cleaned && curAcctKeyRef[0] == boxAcctKey && label == res.cleanLabel) {
                        if (openId == id) {
                            val vis = mails.filter { !onlyUnread || it.unread }
                            val at = vis.indexOfFirst { it.id == id }
                            val nxt = if (at >= 0) vis.getOrNull(at + 1) else null
                            if (wide && nxt != null) { openSubject = nxt.subject; openId = nxt.id }
                            else openId = ""
                        }
                        mails = mails.filter { it.id != id }
                    }
                }
            } finally {
                ui { launching = false }
            }
        }
    }

    val outboxOps by Outbox.ops.collectAsState()
    val q = query.trim().lowercase()
    val shown = remember(mails, onlyUnread, onlyUnreplied, q, globalQ, outboxOps, accountEmail, label) {
        mails.filter {
            !Outbox.mailHidden(accountEmail, label, it.id) &&
                (!onlyUnread || it.unread) &&
                (!onlyUnreplied || !it.replied) &&
                (q.isEmpty() || globalQ.isNotEmpty() || (it.from + " " + it.who + " " + it.subject + " " + it.snippet).lowercase().contains(q))
        }
    }
    val unreadN = mails.count { it.unread }
    val unrepliedN = mails.count { !it.replied }
    val narrow = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp < 380

    // Clavier physique dans les mails : GAUCHE/DROITE = mail prec./suiv., MILIEU = IA, HAUT = Traite
    androidx.compose.runtime.SideEffect {
        if (active) {
            me.icall.klonidesk.PromptNav.mailOpen = openId.isNotEmpty()
            me.icall.klonidesk.PromptNav.editingText = searchOpen && query.isNotEmpty()
            me.icall.klonidesk.PromptNav.onMailStep = { dir ->
                val vis = shown
                if (vis.isEmpty()) false
                else if (openId.isEmpty()) {
                    if (dir > 0) {
                        val m = vis.first(); openSubject = m.subject; openId = m.id
                        Toast.makeText(ctx, "1/${vis.size} · ${m.subject.take(32)}", Toast.LENGTH_SHORT).show()
                        true
                    } else false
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
                if (openId.isNotEmpty() && canDone) {
                    val vis = shown
                    val at = vis.indexOfFirst { it.id == openId }
                    val nxt = if (at >= 0) vis.getOrNull(at + 1) ?: vis.getOrNull(at - 1) else null
                    val idDone = openId; val subjDone = openSubject
                    if (nxt != null) { openSubject = nxt.subject; openId = nxt.id } else { openId = "" }
                    markDone(idDone, subjDone)
                    Toast.makeText(ctx, "✓ $doneWord", Toast.LENGTH_SHORT).show()
                    true
                } else false
            }
        }
    }

    @Composable
    fun LabelDropdown() {
        DropdownMenu(expanded = labelMenu, onDismissRequest = { labelMenu = false }) {
            if (boxes.size > 1) {
                Text("BOÎTES MAIL", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Kc.mute, letterSpacing = 0.8.sp, modifier = Modifier.padding(horizontal = 14.dp, vertical = 5.dp))
                boxes.forEachIndexed { idxB, b ->
                    val on = idxB == boxIdx
                    val col = if (idxB == 0) Kc.clay else Color(0xFF1A73E8)
                    DropdownMenuItem(
                        text = {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Box(Modifier.size(8.dp).background(col, CircleShape))
                                Text(b.label, fontWeight = if (on) FontWeight.ExtraBold else FontWeight.Medium, color = if (on) col else Kc.ink)
                                if (on) Text("✓", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = col)
                            }
                        },
                        onClick = { labelMenu = false; switchBox(idxB) },
                    )
                }
                HorizontalDivider(color = Kc.line, modifier = Modifier.padding(vertical = 4.dp))
            }
            if (labels.isNotEmpty()) {
                Text("LIBELLÉS", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Kc.mute, letterSpacing = 0.8.sp, modifier = Modifier.padding(horizontal = 14.dp, vertical = 4.dp))
                for ((lid, lname, lsys) in labels) {
                    val on = lid == label
                    DropdownMenuItem(
                        text = { Text(lname, fontWeight = if (on) FontWeight.ExtraBold else FontWeight.Normal, color = if (on) Kc.clay else if (lsys) Kc.mute else Kc.ink) },
                        onClick = {
                            labelMenu = false
                            if (lid != label) {
                                label = lid; labelName = lname; sysLabel = lsys; mails = saved(lid); n = 30; query = ""; globalQ = ""
                                prefs.edit().putString(prefLabKey, lid).apply()
                            }
                        },
                    )
                }
            }
        }
    }

    @Composable
    fun ListUi() {
        val listBg = Kc.card
        val pillBg = if (Kc.dark) Kc.bg else Color(0xFFF1F4F9)
        val boxAccent = if (boxIdx == 0) Kc.clay else Color(0xFF1A73E8)
        Box(Modifier.fillMaxSize().background(listBg)) {
            Column(Modifier.fillMaxSize()) {
                // --- 1. Barre de recherche pilule style Gmail Android ---
                Box(Modifier.fillMaxWidth().padding(start = if (narrow) 8.dp else 12.dp, end = if (narrow) 8.dp else 12.dp, top = if (narrow) 7.dp else 10.dp, bottom = 4.dp)) {
                    Row(
                        Modifier.fillMaxWidth().height(if (narrow) 42.dp else 48.dp)
                            .clip(RoundedCornerShape(24.dp))
                            .background(pillBg)
                            .border(1.dp, if (searchOpen) Kc.clay.copy(alpha = 0.55f) else Kc.line.copy(alpha = 0.55f), RoundedCornerShape(24.dp))
                            .padding(start = 4.dp, end = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box {
                            Box(
                                Modifier.size(if (narrow) 36.dp else 40.dp).clip(CircleShape).clickable { labelMenu = true },
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(Icons.Default.Menu, "Libellés et boîtes", tint = Kc.ink, modifier = Modifier.size(if (narrow) 20.dp else 22.dp))
                            }
                            LabelDropdown()
                        }
                        if (!searchOpen) {
                            Row(
                                Modifier.weight(1f).fillMaxHeight().clickable { searchOpen = true }.padding(horizontal = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    if (boxes.size > 1) "Rechercher dans ${curBox.label}" else "Rechercher dans les mails",
                                    fontSize = if (narrow) 13.5.sp else 15.sp,
                                    color = Kc.mute,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        } else {
                            val focus = remember { androidx.compose.ui.focus.FocusRequester() }
                            LaunchedEffect(Unit) { try { focus.requestFocus() } catch (_: Exception) { } }
                            BasicTextField(
                                value = query,
                                onValueChange = {
                                    query = it
                                    if (globalQ.isNotEmpty() && it.trim() != globalQ) {
                                        globalQ = ""; mails = saved(label)
                                    }
                                },
                                modifier = Modifier.weight(1f).focusRequester(focus).padding(horizontal = 4.dp),
                                singleLine = true,
                                textStyle = TextStyle(fontSize = if (narrow) 14.sp else 15.sp, color = Kc.ink, textDirection = dirOf(query)),
                                cursorBrush = SolidColor(Kc.clay),
                                decorationBox = { inner ->
                                    Box {
                                        if (query.isEmpty()) Text("Rechercher…", fontSize = if (narrow) 14.sp else 15.sp, color = Kc.mute, maxLines = 1)
                                        inner()
                                    }
                                },
                            )
                            Box(
                                Modifier.size(34.dp).clip(CircleShape).clickable {
                                    query = ""; searchOpen = false
                                    if (globalQ.isNotEmpty()) { globalQ = ""; mails = saved(label) }
                                },
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(Icons.Default.Close, "Fermer", tint = Kc.mute, modifier = Modifier.size(19.dp))
                            }
                        }
                        // Pastille boite mail (comme l'avatar de compte en haut a droite de Gmail : 1 appui bascule y68 <-> icalldev)
                        if (boxes.size > 1 && !searchOpen) {
                            Row(
                                Modifier.height(if (narrow) 30.dp else 32.dp)
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(boxAccent)
                                    .clickable { switchBox((boxIdx + 1) % boxes.size) }
                                    .padding(horizontal = if (narrow) 9.dp else 11.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Text(curBox.label, fontSize = if (narrow) 11.5.sp else 12.sp, fontWeight = FontWeight.Bold, color = Color.White, maxLines = 1)
                                Text("⇄", fontSize = 11.sp, color = Color.White.copy(alpha = 0.85f))
                            }
                        }
                    }
                }

                // --- 2. Barre de filtres legere facon Gmail : Libelle · Non lus · Sans reponse · Actualiser ---
                Row(
                    Modifier.fillMaxWidth().padding(start = if (narrow) 10.dp else 14.dp, end = if (narrow) 6.dp else 10.dp, top = 2.dp, bottom = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Row(
                        Modifier.weight(1f).horizontalScroll(rememberScrollState()),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Row(
                            Modifier.clip(RoundedCornerShape(8.dp)).clickable { labelMenu = true }.padding(vertical = 4.dp, horizontal = 3.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                labelName.uppercase(),
                                fontSize = if (narrow) 11.sp else 11.5.sp,
                                fontWeight = FontWeight.Bold,
                                letterSpacing = 0.6.sp,
                                color = Kc.mute,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.widthIn(max = if (narrow) 120.dp else 180.dp),
                            )
                            if (shown.isNotEmpty()) {
                                Text(" · ${shown.size}", fontSize = 11.sp, color = Kc.mute.copy(alpha = 0.75f), style = MailTnum)
                            }
                            Text(" ▾", fontSize = 10.sp, color = Kc.mute)
                        }
                        if (unreadN > 0 || onlyUnread) {
                            Row(
                                Modifier.clip(RoundedCornerShape(999.dp))
                                    .background(if (onlyUnread) Kc.clay else pillBg)
                                    .border(1.dp, if (onlyUnread) Kc.clay else Kc.line.copy(alpha = 0.7f), RoundedCornerShape(999.dp))
                                    .clickable { onlyUnread = !onlyUnread }
                                    .padding(horizontal = 9.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                if (onlyUnread) Icon(Icons.Default.Check, null, tint = Color.White, modifier = Modifier.size(12.dp))
                                Text(
                                    "Non lus ($unreadN)",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (onlyUnread) Color.White else Kc.ink,
                                    style = MailTnum,
                                )
                            }
                        }
                        if ((unrepliedN in 1 until mails.size) || onlyUnreplied) {
                            Row(
                                Modifier.clip(RoundedCornerShape(999.dp))
                                    .background(if (onlyUnreplied) Color(0xFF1A73E8) else pillBg)
                                    .border(1.dp, if (onlyUnreplied) Color(0xFF1A73E8) else Kc.line.copy(alpha = 0.7f), RoundedCornerShape(999.dp))
                                    .clickable { onlyUnreplied = !onlyUnreplied }
                                    .padding(horizontal = 9.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                if (onlyUnreplied) Icon(Icons.Default.Check, null, tint = Color.White, modifier = Modifier.size(12.dp))
                                Text(
                                    "À répondre ($unrepliedN)",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (onlyUnreplied) Color.White else Kc.ink,
                                    style = MailTnum,
                                )
                            }
                        }
                    }
                    Box(
                        Modifier.size(30.dp).clip(CircleShape).clickable(enabled = !refreshing) { refreshing = true },
                        contentAlignment = Alignment.Center,
                    ) {
                        if (loading && !refreshing) Spinner(13, Kc.clay)
                        else Icon(Icons.Default.Refresh, "Actualiser", tint = Kc.mute, modifier = Modifier.size(17.dp))
                    }
                    if (wide) {
                        Box(
                            Modifier.size(30.dp).clip(CircleShape).clickable(onClick = toSessions),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text("☰", fontSize = 14.sp, color = Kc.mute)
                        }
                    }
                }

                if (error.isNotEmpty()) {
                    Text("⚠ $error", color = if (online) Kc.err else Kc.mute, fontSize = 12.5.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
                } else if (!online && listAt > 0 && globalQ.isEmpty()) {
                    Text("Liste de " + niceDate(listAt).lowercase() + " · tes gestes partiront au retour du réseau", color = Kc.mute, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 3.dp))
                }

                // --- 3. Liste des mails plein ecran (aucun bouton flottant qui cache le bas) ---
                PullToRefreshBox(
                    isRefreshing = refreshing,
                    onRefresh = { refreshing = true },
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    state = pull,
                    indicator = { PullToRefreshDefaults.Indicator(state = pull, isRefreshing = refreshing, modifier = Modifier.align(Alignment.TopCenter), containerColor = Kc.card, color = Kc.clay) },
                ) {
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        state = listState,
                        contentPadding = PaddingValues(bottom = 24.dp),
                    ) {
                        if (query.trim().length >= 2 && globalQ != query.trim()) {
                            item(key = "gq") {
                                Row(
                                    Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 6.dp)
                                        .clip(RoundedCornerShape(14.dp)).background(Kc.claySoft)
                                        .clickable(enabled = online) { globalQ = query.trim(); mails = emptyList(); n = 30 }
                                        .padding(horizontal = 14.dp, vertical = 11.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Icon(Icons.Default.Search, null, tint = Kc.clay, modifier = Modifier.size(18.dp))
                                    Text(
                                        if (online) "Chercher « ${query.trim()} » dans toute la boîte ${curBox.label}" else "Hors ligne : recherche dans les mails gardés",
                                        fontSize = 13.5.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = Kc.clay,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.padding(start = 8.dp),
                                    )
                                }
                            }
                        }
                        if (globalQ.isNotEmpty()) {
                            item(key = "gqh") {
                                Text("Résultats dans toute la boîte", fontSize = 11.5.sp, color = Kc.mute, modifier = Modifier.padding(start = 16.dp, top = 4.dp, bottom = 2.dp))
                            }
                        }
                        if (loading && mails.isEmpty() && error.isEmpty()) item { Skeleton() }
                        if (!loading && error.isEmpty() && shown.isEmpty()) {
                            item {
                                Column(Modifier.fillMaxWidth().padding(top = 72.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                    Box(Modifier.size(64.dp).clip(CircleShape).background(Kc.ok.copy(alpha = 0.12f)), contentAlignment = Alignment.Center) {
                                        Text(if (q.isEmpty()) "✓" else "∅", fontSize = 28.sp, color = Kc.ok, fontWeight = FontWeight.Bold)
                                    }
                                    Text(
                                        if (q.isNotEmpty()) "Aucun mail ne correspond" else if (onlyUnread) "Aucun mail non lu" else "Rien dans « $labelName »",
                                        fontSize = 16.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = Kc.ink,
                                        modifier = Modifier.padding(top = 12.dp),
                                    )
                                    Text(
                                        if (q.isNotEmpty()) "Essaie un autre mot." else "Tout est traité.",
                                        fontSize = 13.sp,
                                        color = Kc.mute,
                                        modifier = Modifier.padding(top = 3.dp),
                                    )
                                }
                            }
                        }
                        itemsIndexed(shown, key = { _, m -> m.id + "#" + (back[m.id] ?: 0) }) { i, m ->
                            val sw = rememberSwipeToDismissBoxState(confirmValueChange = { v ->
                                when (v) {
                                    SwipeToDismissBoxValue.StartToEnd -> if (canDone) { markDone(m.id, m.subject); true } else false
                                    SwipeToDismissBoxValue.EndToStart -> { aiFor = m; false }
                                    else -> false
                                }
                            })
                            SwipeToDismissBox(
                                sw,
                                enableDismissFromStartToEnd = canDone,
                                backgroundContent = {
                                    val right = sw.dismissDirection == SwipeToDismissBoxValue.StartToEnd
                                    Row(
                                        Modifier.fillMaxSize().background(if (right) Color(0xFF1E8E3E) else Kc.clay).padding(horizontal = 22.dp),
                                        horizontalArrangement = if (right) Arrangement.Start else Arrangement.End,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        if (right) {
                                            Icon(Icons.Default.Check, null, tint = Color.White, modifier = Modifier.size(20.dp))
                                            Spacer(Modifier.width(8.dp))
                                            Text(doneWord, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.5.sp)
                                        } else {
                                            Text("✦  IA", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.5.sp)
                                        }
                                    }
                                },
                            ) {
                                Column(Modifier.fillMaxWidth().background(listBg)) {
                                    MailRow(
                                        m = m,
                                        divider = i > 0,
                                        onOpen = { openSubject = m.subject; openId = m.id },
                                        onLong = { actionsFor = m },
                                        selected = wide && m.id == openId,
                                        compact = narrow,
                                    )
                                }
                            }
                        }
                        if (more && mails.isNotEmpty() && q.isEmpty()) {
                            item {
                                Box(Modifier.fillMaxWidth().padding(18.dp), contentAlignment = Alignment.Center) {
                                    Text(
                                        "Charger plus de mails",
                                        color = Kc.clay,
                                        fontWeight = FontWeight.SemiBold,
                                        fontSize = 13.5.sp,
                                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).clickable { n = minOf(100, n + 30) }.padding(horizontal = 20.dp, vertical = 9.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Bouton discret retour en haut UNIQUEMENT quand on a beaucoup defile
            if (listState.firstVisibleItemIndex > 5 && undo == null) {
                Box(
                    Modifier.align(Alignment.BottomEnd).navigationBarsPadding().padding(end = 14.dp, bottom = 14.dp)
                        .size(40.dp).shadow(4.dp, CircleShape).clip(CircleShape).background(Kc.card).border(1.dp, Kc.line, CircleShape)
                        .clickable { scope.launch { listState.animateScrollToItem(0) } },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Default.KeyboardArrowUp, "Haut de liste", tint = Kc.ink, modifier = Modifier.size(22.dp))
                }
            }

            // Snackbar « Traité · ANNULER » style Gmail
            undo?.let { u ->
                Row(
                    Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(horizontal = 12.dp, vertical = 12.dp)
                        .fillMaxWidth().shadow(6.dp, RoundedCornerShape(12.dp)).clip(RoundedCornerShape(12.dp))
                        .background(Color(0xFF202124)).padding(start = 16.dp, end = 6.dp, top = 4.dp, bottom = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("${u.word} · ${u.subject}", color = Color.White, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    Text(
                        "ANNULER",
                        color = Color(0xFF8AB4F8),
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp,
                        modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable { undoDone(u) }.padding(horizontal = 12.dp, vertical = 10.dp),
                    )
                }
            }

            if (!(wide && openId.isNotEmpty())) {
                AiBanner(
                    aiNote,
                    Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = if (undo != null) 68.dp else 12.dp),
                    open = { sid -> aiNote = null; openSession(sid) },
                    dismiss = { aiNote = null },
                )
            }
        }
    }

    @Composable
    fun Detail() {
        val vis = mails.filter { !onlyUnread || it.unread }
        val at = vis.indexOfFirst { it.id == openId }
        val nxt = if (at >= 0) vis.getOrNull(at + 1) else null
        val prv = if (at > 0) vis.getOrNull(at - 1) else null
        Box(Modifier.fillMaxSize()) {
            androidx.compose.runtime.key(acctKey, openId) {
                MailDetail(
                    id = openId,
                    subject = openSubject,
                    doneLabel = if (canDone) doneWord else "",
                    lastDate = mails.firstOrNull { it.id == openId }?.date ?: 0L,
                    labelName = labelName,
                    account = account,
                    accountEmail = accountEmail,
                    back = { openId = "" },
                    onRead = { rid ->
                        mails = mails.map {
                            if (it.id == rid && it.unread) it.copy(unread = false) else it
                        }
                    },
                    launch = { to, subj -> launchAi(openId, to, subj) },
                    sending = launching,
                    onDone = { id, subj ->
                        openId = if (wide && nxt != null) { openSubject = nxt.subject; nxt.id } else ""
                        markDone(id, subj)
                    },
                    next = if (nxt == null) null else ({ openSubject = nxt.subject; openId = nxt.id }),
                    prev = if (prv == null) null else ({ openSubject = prv.subject; openId = prv.id }),
                    place = if (at >= 0) "${at + 1}/${vis.size}" else "",
                    wide = wide,
                    onReplied = { fresh = true; tick++ },
                )
            }
            AiBanner(
                aiNote,
                Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = 66.dp),
                open = { sid -> aiNote = null; openSession(sid) },
                dismiss = { aiNote = null },
            )
        }
    }

    if (wide) {
        if (openId.isNotEmpty()) BackHandler(enabled = active) { openId = "" }
        val listW = if (androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp >= 900) 370.dp else 300.dp
        Row(Modifier.fillMaxSize()) {
            Box(Modifier.fillMaxHeight().width(listW)) { ListUi() }
            Box(Modifier.fillMaxHeight().width(1.dp).background(Kc.line))
            Box(Modifier.fillMaxHeight().weight(1f).background(Kc.card)) {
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
                Text(m.subject, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis, style = TextStyle(textDirection = dirOf(m.subject)))
                Text(m.who.ifBlank { m.from }, fontSize = 12.5.sp, color = Kc.mute, modifier = Modifier.padding(top = 2.dp, bottom = 12.dp))
                SheetAction("✦", "Lancer une discussion avec l'IA", Kc.clay) { actionsFor = null; aiFor = m }
                if (canDone) SheetAction("✓", if (label == "INBOX") "Archiver (retirer de la boîte de réception)" else "Traité (retirer de « $labelName »)", Color(0xFF1E8E3E)) { actionsFor = null; markDone(m.id, m.subject) }
                if (!sysLabel && globalQ.isEmpty()) SheetAction("→", "Déplacer vers un autre libellé…", Kc.fable) { actionsFor = null; moveFor = m }
                SheetAction("↗", "Ouvrir dans Gmail", Color(0xFF1A73E8)) { actionsFor = null; openInGmail(ctx, account, m.id) }
            }
        }
    }
    aiFor?.let { m -> AiPicker(m.id, m.subject, onPick = { to -> aiFor = null; launchAi(m.id, to, m.subject) }, onDismiss = { aiFor = null }) }

    moveFor?.let { m ->
        val st = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(onDismissRequest = { moveFor = null }, sheetState = st, containerColor = Kc.card) {
            Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp).padding(bottom = 18.dp).navigationBarsPadding().verticalScroll(rememberScrollState())) {
                Text("Déplacer vers…", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
                Text(m.subject, fontSize = 12.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp, bottom = 10.dp))
                for ((lid, lname, lsys) in labels) if (!lsys && lid != label) SheetAction("→", lname, Kc.ink) {
                    moveFor = null
                    val u = MailUndo(m.id, m.subject, m, mails.indexOfFirst { it.id == m.id }, label, "Déplacé")
                    mails = mails.filter { it.id != m.id }
                    Sessions.later {
                        try {
                            val r = Net.post("/api/mail/move", withAcct(JSONObject().put("id", m.id).put("from", u.label).put("to", lid)))
                            ui { Toast.makeText(ctx, if (r.optBoolean("offline")) "Sera déplacé vers « $lname » au retour du réseau" else "Déplacé vers « $lname »", Toast.LENGTH_SHORT).show() }
                        } catch (e: Exception) { ui { putBack(u); me.icall.klonidesk.toastErr(ctx, e, "Pas déplacé : ") } }
                    }
                }
            }
        }
    }
}

@Composable
private fun SheetAction(icon: String, text: String, c: Color, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).clickable(onClick = onClick).padding(vertical = 12.dp, horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(36.dp).clip(CircleShape).background(c.copy(alpha = 0.12f)), contentAlignment = Alignment.Center) { Text(icon, color = c, fontSize = 16.sp, fontWeight = FontWeight.Bold) }
        Spacer(Modifier.width(14.dp))
        Text(text, fontSize = 15.sp, color = Kc.ink, fontWeight = FontWeight.Medium)
    }
}

/**
 * Ligne de mail style Gmail Android :
 * - Colonne d'avatars fixe a gauche (plus de saut gauche/droite entre mails FR et HE : scan ultra fluide)
 * - 3 lignes aerees : Expediteur + compteur + Date / Objet / Extrait + badge « ↩ Repondu »
 * - Non lu = gras net + date teintee + discret point ; Lu = normal lisible
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MailRow(
    m: MailItem,
    divider: Boolean,
    onOpen: () -> Unit,
    onLong: () -> Unit,
    selected: Boolean = false,
    compact: Boolean = false,
) {
    val rowBg = when {
        selected -> Kc.clay.copy(alpha = 0.11f)
        m.unread -> Kc.clay.copy(alpha = if (Kc.dark) 0.08f else 0.035f)
        else -> Color.Transparent
    }
    if (divider) {
        HorizontalDivider(
            color = Kc.line.copy(alpha = 0.45f),
            modifier = Modifier.padding(start = if (compact) 58.dp else 72.dp),
        )
    }
    Row(
        Modifier.fillMaxWidth()
            .background(rowBg)
            .combinedClickable(onClick = onOpen, onLongClick = onLong)
            .padding(
                start = if (selected) 0.dp else if (compact) 10.dp else 16.dp,
                end = if (compact) 10.dp else 16.dp,
                top = if (compact) 9.dp else 12.dp,
                bottom = if (compact) 9.dp else 12.dp,
            ),
        verticalAlignment = Alignment.Top,
    ) {
        if (selected) {
            Box(Modifier.width(3.dp).height(46.dp).clip(RoundedCornerShape(topEnd = 3.dp, bottomEnd = 3.dp)).background(Kc.clay))
            Spacer(Modifier.width(if (compact) 7.dp else 13.dp))
        }
        Box(Modifier.padding(top = 2.dp)) {
            Avatar(m.from, size = if (compact) 36 else 42, strong = true)
        }
        Spacer(Modifier.width(if (compact) 11.dp else 14.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            // Ligne 1 : expediteur + nb de messages + date alignee a droite
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                val names = m.who.ifBlank { m.from }
                Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        names,
                        fontSize = if (compact) 14.sp else 15.sp,
                        fontWeight = if (m.unread) FontWeight.Bold else FontWeight.Normal,
                        color = if (m.unread) Kc.ink else Kc.ink.copy(alpha = 0.80f),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                        style = TextStyle(textDirection = dirOf(names)),
                    )
                    if (m.n > 1) {
                        Text(
                            "  ${m.n}",
                            fontSize = if (compact) 11.5.sp else 12.sp,
                            color = Kc.mute,
                            fontWeight = if (m.unread) FontWeight.SemiBold else FontWeight.Normal,
                            style = MailTnum,
                        )
                    }
                }
                Spacer(Modifier.width(8.dp))
                Text(
                    rowDate(m.date),
                    fontSize = if (compact) 11.5.sp else 12.sp,
                    color = if (m.unread) Kc.clay else Kc.mute,
                    fontWeight = if (m.unread) FontWeight.Bold else FontWeight.Normal,
                    style = MailTnum,
                )
            }
            // Ligne 2 : objet
            Text(
                m.subject.ifBlank { "(sans objet)" },
                fontSize = if (compact) 13.5.sp else 14.sp,
                fontWeight = if (m.unread) FontWeight.SemiBold else FontWeight.Normal,
                color = if (m.unread) Kc.ink else Kc.ink.copy(alpha = 0.82f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.fillMaxWidth(),
                style = TextStyle(textDirection = dirOf(m.subject)),
            )
            // Ligne 3 : extrait + badge repondu + point non-lu discret
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                if (m.replied) {
                    Text(
                        "↩ Répondu",
                        fontSize = if (compact) 10.sp else 10.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color(0xFF1E8E3E),
                        modifier = Modifier.padding(end = 6.dp).clip(RoundedCornerShape(5.dp)).background(Color(0xFF1E8E3E).copy(alpha = 0.11f)).padding(horizontal = 5.dp, vertical = 1.dp),
                    )
                }
                if (m.snippet.isNotBlank()) {
                    Text(
                        m.snippet,
                        fontSize = if (compact) 12.5.sp else 13.5.sp,
                        lineHeight = if (compact) 16.sp else 18.sp,
                        color = Kc.mute,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                        style = TextStyle(textDirection = dirOf(m.snippet)),
                    )
                } else {
                    Spacer(Modifier.weight(1f))
                }
                if (m.important) {
                    Text("★", fontSize = 12.sp, color = Color(0xFFF29900), modifier = Modifier.padding(start = 6.dp))
                }
                if (m.unread) {
                    Box(Modifier.padding(start = 6.dp).size(7.dp).clip(CircleShape).background(Kc.clay))
                }
            }
        }
    }
}

private val URL_RE = Regex("""https?://[^\s<>"')\]]+""")
private fun linkify(t: String): AnnotatedString = buildAnnotatedString {
    var i = 0
    for (m in URL_RE.findAll(t)) {
        append(t.substring(i, m.range.first))
        pushStyle(SpanStyle(color = Kc.clay, textDecoration = TextDecoration.Underline))
        append(m.value)
        pop()
        i = m.range.last + 1
    }
    append(t.substring(i))
}

/**
 * Vue lecture d'un fil style Gmail Android :
 * - Barre du haut epuree (← · ✓ Traite · ⧉ Copier · ‹ › · ⋮)
 * - Objet complet dans le flux qui defile (plus d'objet coupe sur 2 lignes en haut)
 * - Messages plein bord separes par un filet fin (plus de cartes etriquees)
 * - Barre d'action ergonomique en bas : ↩ Repondre (dictee) · ✓ Traite · ✦ IA
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MailDetail(
    id: String,
    subject: String,
    doneLabel: String,
    labelName: String,
    account: String,
    accountEmail: String = "",
    lastDate: Long = 0L,
    back: () -> Unit,
    onRead: (String) -> Unit = {},
    launch: (String, String) -> Unit,
    sending: Boolean,
    onDone: (String, String) -> Unit,
    next: (() -> Unit)? = null,
    prev: (() -> Unit)? = null,
    place: String = "",
    wide: Boolean = false,
    onReplied: () -> Unit = {},
) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    val acctKey = remember(accountEmail) { accountEmail.trim().lowercase().ifBlank { "default" } }
    val acctParam = remember(accountEmail) { if (accountEmail.isBlank()) "" else "&account=" + java.net.URLEncoder.encode(accountEmail, "UTF-8") }
    val memKey = "$acctKey:$id"
    val mem = MailMem.threads[memKey]
    var msgs by remember(memKey) { mutableStateOf(mem?.second ?: emptyList()) }
    var title by remember(memKey) { mutableStateOf(mem?.first?.ifBlank { subject } ?: subject) }
    var loading by remember(memKey) { mutableStateOf(mem == null || mem.second.lastOrNull()?.hasRemoteImgs == true) }
    var error by remember(memKey) { mutableStateOf("") }
    var picker by remember { mutableStateOf(false) }
    var replyOpen by remember(memKey) { mutableStateOf(false) }
    var replyAutoDictate by remember(memKey) { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var open by remember(memKey) { mutableStateOf(if (msgs.isEmpty()) setOf() else setOf(msgs.size - 1)) }
    var showOld by remember(memKey) { mutableStateOf(false) }
    var reload by remember(memKey) { mutableIntStateOf(0) }
    val lazy = rememberLazyListState()

    fun markThreadReadIfNeeded(listM: List<MailMsg>) {
        if (listM.none { it.unread } || Outbox.mailRead(id)) return
        onRead(id)
        Sessions.later { // meme si on quitte le mail aussitot ; un refus va au journal sans deranger
            val body = JSONObject().put("id", id)
            if (accountEmail.isNotBlank()) body.put("account", accountEmail)
            Net.post("/api/mail/read", body)
        }
    }

    fun loadMsgHtml(mid: String) {
        if (mid.isBlank()) return
        scope.launch {
            try {
                val j = Net.getJson("/api/mail?html=1&m=$mid&id=$id$acctParam", 25000)
                val fetched = msgsOf(j.optJSONArray("messages")).firstOrNull { it.mid == mid } ?: return@launch
                val updated = msgs.map { if (it.mid == mid) fetched else it }
                msgs = updated
                MailMem.put(memKey, title, updated)
            } catch (_: Exception) { }
        }
    }

    LaunchedEffect(memKey, reload) {
        val curCached = MailMem.threads[memKey]?.second
        val needFetch = reload > 0 || curCached.isNullOrEmpty() || curCached.lastOrNull()?.hasRemoteImgs == true || !MailMem.fresh(memKey, lastDate)
        if (!needFetch) {
            loading = false
            markThreadReadIfNeeded(curCached ?: emptyList())
            return@LaunchedEffect
        }
        loading = true
        // 22/12 : la copie du telephone d'abord (reseau lent ou absent), la vraie reponse ensuite
        if (msgs.isEmpty()) Net.peek(BgSync.threadPath(id, accountEmail))?.let { j ->
            val l = msgsOf(j.optJSONArray("messages"))
            if (l.isNotEmpty()) { if (j.optString("subject").isNotBlank()) title = j.optString("subject"); open = setOf(l.size - 1); msgs = l }
        }
        try {
            // 21/12 : only=last -> charge uniquement le HTML/images du dernier message (fin des 27 Mo sur les longs fils !)
            val j = try {
                Net.getJson(BgSync.threadPath(id, accountEmail) + if (reload > 0) "&fresh=1" else "", 30000)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: ReloginException) {
                throw e
            } catch (e: me.icall.klonidesk.OfflineException) {
                throw e
            } catch (_: Exception) {
                Net.getJson("/api/mail?id=$id$acctParam" + if (reload > 0) "&fresh=1" else "", 20000)
            }
            val l = msgsOf(j.optJSONArray("messages"))
            markThreadReadIfNeeded(l)
            if (j.optString("subject").isNotBlank()) title = j.optString("subject")
            if (l.size != msgs.size) open = setOf(l.size - 1)
            msgs = l
            MailMem.put(memKey, title, l, if (NetState.online.value) System.currentTimeMillis() else me.icall.klonidesk.NetCache.at(BgSync.threadPath(id, accountEmail)))
            error = ""
        } catch (e: ReloginException) {
            Sessions.relogin.value = true
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: me.icall.klonidesk.OfflineException) {
            error = if (msgs.isEmpty()) "Pas de réseau, et ce mail n'est pas encore sur ce téléphone" else ""
        } catch (e: Exception) {
            error = e.message ?: "erreur"
        }
        loading = false
    }

    fun toAi(to: String) { if (!sending) launch(to, title) }

    val idx: List<Int> = if (showOld || msgs.size <= 5) msgs.indices.toList() else listOf(0, -1) + (msgs.size - 3 until msgs.size).toList()
    LaunchedEffect(msgs.size) { if (msgs.size > 1) lazy.scrollToItem(maxOf(0, idx.size)) }

    var dragX by remember(id) { mutableStateOf(0f) }
    val limit = with(androidx.compose.ui.platform.LocalDensity.current) { 84.dp.toPx() }
    fun copyMail(mid: String) = scope.launch {
        try {
            val r = Net.getJson("/api/mail/copy?id=" + id + acctParam + if (mid.isNotEmpty()) "&m=$mid" else "")
            val cm = ctx.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
            cm.setPrimaryClip(android.content.ClipData.newPlainText("KloniDesk", r.optString("text")))
            Toast.makeText(ctx, if (mid.isEmpty()) "Fil copié (${r.optInt("messages")} messages)" else "Message copié", Toast.LENGTH_SHORT).show()
        } catch (e: me.icall.klonidesk.OfflineException) {
            // sans reseau : le texte affiche suffit
            val part = msgs.filter { mid.isEmpty() || it.mid == mid }
            if (part.isEmpty()) me.icall.klonidesk.toastErr(ctx, e)
            else copyText(ctx, title + "\n\n" + part.joinToString("\n\n---\n\n") { "De : " + it.from + " <" + it.email + ">\nDate : " + it.date + "\n\n" + it.body })
        } catch (e: Exception) {
            me.icall.klonidesk.toastErr(ctx, e, "Pas copié : ")
        }
    }
    val narrow = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp < 380

    Box(Modifier.fillMaxSize().background(Kc.card)) {
        if (kotlin.math.abs(dragX) > 12f) {
            Text(
                if (dragX < 0) (if (next != null) "Mail suivant ›" else "Dernier mail") else (if (prev != null) "‹ Mail précédent" else "Premier mail"),
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                color = if (kotlin.math.abs(dragX) >= limit && ((dragX < 0 && next != null) || (dragX > 0 && prev != null))) Kc.clay else Kc.mute,
                modifier = Modifier.align(if (dragX < 0) Alignment.CenterEnd else Alignment.CenterStart).padding(horizontal = 14.dp),
            )
        }
        Column(
            Modifier.fillMaxSize()
                .graphicsLayer { translationX = dragX * 0.6f }
                .background(Kc.card)
                .pointerInput(id, next != null, prev != null) {
                    detectHorizontalDragGestures(
                        onDragEnd = {
                            val d = dragX; dragX = 0f
                            if (d <= -limit) next?.invoke() else if (d >= limit) prev?.invoke()
                        },
                        onDragCancel = { dragX = 0f },
                    ) { ch, d ->
                        ch.consume()
                        dragX = (dragX + d).coerceIn(-limit * 1.6f, limit * 1.6f)
                    }
                },
        ) {
            // --- Barre du haut epuree style Gmail ---
            Row(
                Modifier.fillMaxWidth().height(if (narrow) 44.dp else 50.dp).background(Kc.card).padding(horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (!wide) {
                    IconButton(onClick = back, modifier = Modifier.size(if (narrow) 38.dp else 44.dp)) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour à la liste", tint = Kc.ink, modifier = Modifier.size(21.dp))
                    }
                } else {
                    Spacer(Modifier.width(8.dp))
                }
                if (place.isNotEmpty()) {
                    Text(place, fontSize = 12.sp, fontWeight = FontWeight.Medium, color = Kc.mute, style = MailTnum)
                }
                if (loading) {
                    Spacer(Modifier.width(8.dp))
                    Spinner(13, Kc.clay)
                }
                Spacer(Modifier.weight(1f))
                if (prev != null || next != null) {
                    Box(
                        Modifier.size(34.dp).clip(CircleShape).clickable(enabled = prev != null) { prev?.invoke() },
                        contentAlignment = Alignment.Center,
                    ) {
                        Text("‹", fontSize = 20.sp, fontWeight = FontWeight.Medium, color = if (prev != null) Kc.ink else Kc.mute.copy(alpha = 0.3f))
                    }
                    Box(
                        Modifier.size(34.dp).clip(CircleShape).clickable(enabled = next != null) { next?.invoke() },
                        contentAlignment = Alignment.Center,
                    ) {
                        Text("›", fontSize = 20.sp, fontWeight = FontWeight.Medium, color = if (next != null) Kc.ink else Kc.mute.copy(alpha = 0.3f))
                    }
                }
                IconButton(onClick = { copyMail("") }, enabled = msgs.isNotEmpty(), modifier = Modifier.size(38.dp)) {
                    Icon(Icons.Default.ContentCopy, "Copier tout le fil", tint = if (msgs.isNotEmpty()) Kc.ink else Kc.mute.copy(alpha = 0.4f), modifier = Modifier.size(18.dp))
                }
                if (doneLabel.isNotEmpty()) {
                    IconButton(onClick = { onDone(id, title) }, modifier = Modifier.size(38.dp)) {
                        Icon(Icons.Default.Check, doneLabel, tint = Color(0xFF1E8E3E), modifier = Modifier.size(21.dp))
                    }
                }
                Box {
                    IconButton(onClick = { menu = true }, modifier = Modifier.size(38.dp)) {
                        Icon(Icons.Default.MoreVert, "Plus", tint = Kc.ink, modifier = Modifier.size(20.dp))
                    }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        DropdownMenuItem(text = { Text("Copier tout le fil") }, onClick = { menu = false; copyMail("") })
                        DropdownMenuItem(text = { Text("Ouvrir dans Gmail") }, onClick = { menu = false; openInGmail(ctx, account, id) })
                        DropdownMenuItem(text = { Text("Actualiser") }, onClick = { menu = false; reload++ })
                        DropdownMenuItem(text = { Text(if (showOld) "Replier les anciens" else "Tout déplier") }, onClick = {
                            menu = false
                            if (showOld) showOld = false else { showOld = true; open = msgs.indices.toSet() }
                        })
                    }
                }
            }
            HorizontalDivider(color = Kc.line.copy(alpha = 0.55f))

            if (error.isNotEmpty()) Text("⚠ $error", color = Kc.err, fontSize = 12.5.sp, modifier = Modifier.padding(16.dp))

            // --- Fil de lecture plein bord style Gmail ---
            LazyColumn(
                Modifier.weight(1f).fillMaxWidth(),
                state = lazy,
                contentPadding = PaddingValues(bottom = 20.dp),
            ) {
                // En-tete sujet complet qui defile avec le mail (comme Gmail Android)
                item(key = "subj") {
                    Column(Modifier.fillMaxWidth().padding(horizontal = if (narrow) 14.dp else 18.dp, vertical = if (narrow) 12.dp else 16.dp)) {
                        Text(
                            title.ifBlank { "(sans objet)" },
                            fontSize = if (narrow) 18.sp else 21.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = Kc.ink,
                            lineHeight = if (narrow) 23.sp else 27.sp,
                            style = TextStyle(textDirection = dirOf(title)),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(
                            Modifier.padding(top = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(
                                labelName,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = Kc.ink.copy(alpha = 0.78f),
                                modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(Kc.code).padding(horizontal = 8.dp, vertical = 3.dp),
                            )
                            if (msgs.size > 1) {
                                Text("${msgs.size} messages", fontSize = 11.5.sp, color = Kc.mute, style = MailTnum)
                            }
                        }
                    }
                    HorizontalDivider(color = Kc.line.copy(alpha = 0.45f))
                }

                if (loading && msgs.isEmpty()) {
                    item(key = "msg_skel") { MessageSkeleton(compact = narrow) }
                }

                itemsIndexed(idx, key = { _, i -> i }) { pos, i ->
                    if (i == -1) {
                        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                            HorizontalDivider(Modifier.weight(1f), color = Kc.line.copy(alpha = 0.6f))
                            Text(
                                "${msgs.size - 4} messages plus anciens",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = Kc.clay,
                                modifier = Modifier.padding(horizontal = 10.dp).clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).clickable { showOld = true }.padding(horizontal = 13.dp, vertical = 6.dp),
                            )
                            HorizontalDivider(Modifier.weight(1f), color = Kc.line.copy(alpha = 0.6f))
                        }
                    } else {
                        if (pos > 0 && idx[pos - 1] != -1) {
                            HorizontalDivider(color = Kc.line.copy(alpha = 0.5f))
                        }
                        MessageBlock(
                            m = msgs[i],
                            expanded = i in open,
                            threadId = id,
                            accountEmail = accountEmail,
                            onReply = { replyAutoDictate = false; replyOpen = true },
                            copy = { copyMail(msgs[i].mid) },
                            compact = narrow,
                            toggle = {
                                val opening = i !in open
                                open = if (opening) open + i else open - i
                                if (opening && msgs[i].hasHtml && msgs[i].html.isBlank()) loadMsgHtml(msgs[i].mid)
                            },
                        )
                    }
                }
            }

            // --- Barre d'actions en bas style Gmail (Repondre · Dicter 1 appui · Traite · IA) ---
            HorizontalDivider(color = Kc.line.copy(alpha = 0.65f))
            val barH = if (narrow) 40.dp else 44.dp
            val tight = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp < 440 // telephone courant (393 dp) : « Répondre » et « Lancer l'IA » etaient coupes
            Row(
                Modifier.fillMaxWidth().background(Kc.card).navigationBarsPadding()
                    .padding(horizontal = if (narrow) 8.dp else 14.dp, vertical = if (narrow) 7.dp else 9.dp),
                horizontalArrangement = Arrangement.spacedBy(if (narrow) 6.dp else 9.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                // Repondre (pilule contour Gmail)
                Row(
                    Modifier.weight(if (tight && !narrow) 1.5f else if (doneLabel.isNotEmpty()) 1f else 1.1f).height(barH)
                        .clip(RoundedCornerShape(999.dp))
                        .background(Kc.card)
                        .border(1.dp, Kc.line, RoundedCornerShape(999.dp))
                        .clickable(enabled = msgs.isNotEmpty()) { replyAutoDictate = false; replyOpen = true }
                        .padding(horizontal = if (narrow) 9.dp else 12.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.AutoMirrored.Filled.Reply, null, tint = Kc.ink, modifier = Modifier.size(17.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(if (narrow) "Rép." else "Répondre", color = Kc.ink, fontWeight = FontWeight.SemiBold, fontSize = if (narrow) 13.sp else 14.sp, maxLines = 1)
                }
                // Micro direct : 1 appui = ouvre la reponse et demarre la dictee tout de suite
                Box(
                    Modifier.size(barH).clip(CircleShape)
                        .background(Color(0xFF1A73E8).copy(alpha = 0.12f))
                        .border(1.dp, Color(0xFF1A73E8).copy(alpha = 0.35f), CircleShape)
                        .clickable(enabled = msgs.isNotEmpty()) { replyAutoDictate = true; replyOpen = true },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Default.Mic, "Dicter une réponse", tint = Color(0xFF1A73E8), modifier = Modifier.size(19.dp))
                }
                // Traite (pilule verte douce si label perso)
                if (doneLabel.isNotEmpty()) {
                    Row(
                        Modifier.height(barH)
                            .clip(RoundedCornerShape(999.dp))
                            .background(Color(0xFF1E8E3E).copy(alpha = 0.11f))
                            .border(1.dp, Color(0xFF1E8E3E).copy(alpha = 0.35f), RoundedCornerShape(999.dp))
                            .clickable { onDone(id, title) }
                            .padding(horizontal = if (narrow) 11.dp else 14.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Default.Check, null, tint = Color(0xFF1E8E3E), modifier = Modifier.size(17.dp))
                        if (!narrow) {
                            Spacer(Modifier.width(5.dp))
                            Text(if (doneLabel == "Archivé") "Archiver" else doneLabel, color = Color(0xFF1E8E3E), fontWeight = FontWeight.Bold, fontSize = 14.sp, maxLines = 1)
                        }
                    }
                }
                // Lancer l'IA (pilule principale terre cuite)
                Row(
                    Modifier.weight(1f).height(barH)
                        .clip(RoundedCornerShape(999.dp))
                        .background(Kc.clay)
                        .clickable(enabled = !sending && msgs.isNotEmpty()) { picker = true }
                        .padding(horizontal = 12.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (sending) { Spinner(13, Color.White); Spacer(Modifier.width(6.dp)) }
                    Text(if (tight) "✦ IA" else "✦  Lancer l'IA", color = Color.White, fontWeight = FontWeight.Bold, fontSize = if (narrow) 13.5.sp else 14.5.sp, maxLines = 1)
                }
            }
        }
    }

    if (picker) AiPicker(id, title, onPick = { to -> picker = false; toAi(to) }, onDismiss = { picker = false })
    if (replyOpen && msgs.isNotEmpty()) {
        MailReplySheet(
            threadId = id,
            subject = title,
            account = account.ifBlank { accountEmail },
            accountEmail = accountEmail,
            msgs = msgs,
            autoDictate = replyAutoDictate,
            onDismiss = { replyOpen = false; replyAutoDictate = false },
            onSent = { isDraft ->
                replyOpen = false
                replyAutoDictate = false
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
    autoDictate: Boolean = false,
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
    val field = rememberDictField("reply:$threadId") // brouillon garde : fermer la feuille ne perd plus ce qui est ecrit
    val body = field.text
    var busy by remember { mutableStateOf(false) }
    val dictating = field.on
    val opsNow by Outbox.ops.collectAsState()
    val waiting = Outbox.draftClips(opsNow, field.key).isNotEmpty()
    val canSend = !busy && (body.isNotBlank() || waiting || dictating)
    val toggleMic = rememberMic(field)
    LaunchedEffect(autoDictate) {
        if (autoDictate && !field.on) {
            delay(180)
            toggleMic()
        }
    }
    DisposableEffect(Unit) {
        onDispose { if (field.on) VoiceHub.stopAndKeep() }
    }

    fun submit(draft0: Boolean) {
        val dest = toField.trim()
        if (dest.isEmpty()) { Toast.makeText(ctx, "Destinataire vide", Toast.LENGTH_SHORT).show(); return }
        busy = true
        scope.launch {
            VoiceHub.settle() // les derniers mots dictes d'abord (avant, ils manquaient a la reponse)
            val txt = Store.draft(field.key).trim()
            val clips = Outbox.takeClips(field.key)
            if (txt.isEmpty() && clips.isEmpty()) { busy = false; Toast.makeText(ctx, "Écris ou dicte ta réponse", Toast.LENGTH_SHORT).show(); return@launch }
            // une dictee pas encore transcrite n'a pas ete relue : jamais d'envoi direct a quelqu'un, un brouillon Gmail a verifier
            val asDraft = draft0 || clips.isNotEmpty()
            try {
                val payload = JSONObject()
                    .put("id", threadId)
                    .put("to", dest)
                    .put("subject", if (subject.startsWith("Re:", true)) subject else "Re: $subject")
                    .put("body", txt)
                    .put("draft", asDraft)
                if (replyAll && extraCc.isNotBlank()) payload.put("cc", extraCc)
                if (accountEmail.isNotBlank()) payload.put("account", accountEmail)
                val r = Outbox.submit("/api/mail/reply", payload, clips = clips, field = "body")
                Store.setDraft(field.key, ""); field.reread()
                val off = r.optBoolean("offline")
                Toast.makeText(ctx, if (clips.isNotEmpty()) "Dictée gardée : la réponse sera en brouillon dans Gmail, à relire" else if (off) "Gardé : " + (if (asDraft) "le brouillon" else "la réponse") + " partira au retour du réseau" else if (asDraft) "✓ Brouillon enregistré dans Gmail" else "✓ Réponse envoyée", if (off) Toast.LENGTH_LONG else Toast.LENGTH_SHORT).show()
                onSent(asDraft || off)
            } catch (e: Exception) {
                me.icall.klonidesk.toastErr(ctx, e, "Réponse pas partie : ")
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
            DictState(field)
            PendingClips(field.key)
            OutlinedTextField(
                value = body,
                onValueChange = { field.edit(it) },
                placeholder = { Text("Dicte avec le micro ou écris ta réponse…", fontSize = 14.sp, color = Kc.mute) },
                textStyle = TextStyle(fontSize = 15.sp, lineHeight = 21.sp, color = Kc.ink, textDirection = dirOf(body)),
                modifier = Modifier.fillMaxWidth().heightIn(min = 140.dp, max = 260.dp),
                shape = RoundedCornerShape(14.dp),
            )
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Row(
                    Modifier.height(44.dp).clip(RoundedCornerShape(999.dp)).background(Kc.code)
                        .clickable(enabled = canSend) { submit(true) }
                        .padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Brouillon", fontSize = 13.5.sp, fontWeight = FontWeight.Bold, color = if (canSend) Kc.ink else Kc.mute)
                }
                Row(
                    Modifier.weight(1f).height(44.dp).clip(RoundedCornerShape(999.dp))
                        .background(if (canSend) Kc.clay else Kc.clay.copy(alpha = 0.45f))
                        .clickable(enabled = canSend) { submit(false) }
                        .padding(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (busy) { Spinner(14, Color.White); Spacer(Modifier.width(8.dp)) }
                    else { Icon(Icons.AutoMirrored.Filled.Send, null, tint = Color.White, modifier = Modifier.size(16.dp)); Spacer(Modifier.width(7.dp)) }
                    Text(if (busy) "Envoi…" else "Envoyer", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Color.White)
                }
            }
        }
    }
}

/**
 * Un message plein bord facon Gmail :
 * - Replie : avatar + expediteur + apercu 1 ligne + date
 * - Ouvert : en-tete aere (avatar · nom · date · « à moi ▾ » depliable · ↩ · ⋮), contenu HTML/texte plein bord
 */
@Composable
private fun MessageBlock(
    m: MailMsg,
    expanded: Boolean,
    threadId: String = "",
    accountEmail: String = "",
    onReply: () -> Unit = {},
    copy: (() -> Unit)? = null,
    compact: Boolean = false,
    toggle: () -> Unit,
) {
    val ctx = LocalContext.current
    val name = if (m.me) m.from.ifBlank { "moi" } else m.from.ifBlank { m.email }
    val body = m.body.ifBlank { "(message vide)" }
    var detailsOpen by remember(m.mid, m.ts) { mutableStateOf(false) }
    var msgMenu by remember { mutableStateOf(false) }
    val attKey = (accountEmail.trim().lowercase().ifBlank { "default" }) + ":" + m.mid
    val acctParam = if (accountEmail.isBlank()) "" else "&account=" + java.net.URLEncoder.encode(accountEmail, "UTF-8")
    var att by remember(attKey) { mutableStateOf(MailMem.att[attKey]) }
    var attBusy by remember(attKey) { mutableStateOf(false) }
    val sc = rememberCoroutineScope()
    fun loadAtt() {
        if (attBusy || threadId.isEmpty() || m.mid.isEmpty()) return
        attBusy = true
        sc.launch {
            try {
                val j = Net.getJson("/api/mail/att?id=$threadId&m=${m.mid}$acctParam")
                val r = me.icall.klonidesk.strs(j, "files") to me.icall.klonidesk.strs(j, "skipped").size
                MailMem.att[attKey] = r
                att = r
            } catch (e: Exception) {
                me.icall.klonidesk.toastErr(ctx, e, "Pièces jointes : ")
            }
            attBusy = false
        }
    }

    Column(Modifier.fillMaxWidth().background(if (m.me && !expanded) Kc.bg.copy(alpha = 0.55f) else Kc.card)) {
        // En-tete du message
        Row(
            Modifier.fillMaxWidth().clickable(onClick = toggle)
                .padding(
                    start = if (compact) 12.dp else 16.dp,
                    end = if (compact) 6.dp else 10.dp,
                    top = if (compact) 10.dp else 13.dp,
                    bottom = if (expanded) 6.dp else if (compact) 10.dp else 13.dp,
                ),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Avatar(name, size = if (compact) (if (expanded) 34 else 30) else (if (expanded) 40 else 34), strong = true)
            Spacer(Modifier.width(if (compact) 10.dp else 12.dp))
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        name,
                        fontSize = if (compact) 13.5.sp else 14.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = Kc.ink,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                        style = TextStyle(textDirection = dirOf(name)),
                    )
                    if (m.me) {
                        Text(
                            "moi",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = Kc.clay,
                            modifier = Modifier.padding(start = 6.dp).clip(RoundedCornerShape(5.dp)).background(Kc.claySoft).padding(horizontal = 5.dp, vertical = 1.dp),
                        )
                    }
                    Spacer(Modifier.width(6.dp))
                    Text(
                        if (expanded) rowDate(m.ts).ifBlank { m.date.take(12) } else rowDate(m.ts),
                        fontSize = 11.5.sp,
                        color = Kc.mute,
                        maxLines = 1,
                        style = MailTnum,
                    )
                }
                if (expanded) {
                    Row(
                        Modifier.clip(RoundedCornerShape(6.dp)).clickable { detailsOpen = !detailsOpen }.padding(top = 1.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        val sub = if (m.me) "à " + m.to.substringBefore('<').trim().ifBlank { m.to } else "à moi"
                        Text(sub, fontSize = 12.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Icon(
                            if (detailsOpen) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown,
                            "Détails",
                            tint = Kc.mute,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                } else {
                    Text(
                        body.replace('\n', ' '),
                        fontSize = if (compact) 12.5.sp else 13.sp,
                        color = Kc.mute,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 1.dp),
                        style = TextStyle(textDirection = dirOf(body)),
                    )
                }
            }
            if (expanded) {
                IconButton(onClick = onReply, modifier = Modifier.size(34.dp)) {
                    Icon(Icons.AutoMirrored.Filled.Reply, "Répondre", tint = Kc.mute, modifier = Modifier.size(19.dp))
                }
                Box {
                    IconButton(onClick = { msgMenu = true }, modifier = Modifier.size(34.dp)) {
                        Icon(Icons.Default.MoreVert, "Actions du message", tint = Kc.mute, modifier = Modifier.size(18.dp))
                    }
                    DropdownMenu(expanded = msgMenu, onDismissRequest = { msgMenu = false }) {
                        if (copy != null) DropdownMenuItem(text = { Text("Copier ce message") }, onClick = { msgMenu = false; copy() })
                        if (threadId.isNotEmpty() && m.mid.isNotEmpty()) {
                            DropdownMenuItem(text = { Text("Pièces jointes") }, onClick = { msgMenu = false; loadAtt() })
                        }
                        DropdownMenuItem(text = { Text(if (detailsOpen) "Masquer les détails" else "Afficher les détails") }, onClick = { msgMenu = false; detailsOpen = !detailsOpen })
                    }
                }
            }
        }

        if (expanded) {
            if (detailsOpen) {
                Column(
                    Modifier.fillMaxWidth().padding(horizontal = if (compact) 12.dp else 16.dp, vertical = 4.dp)
                        .clip(RoundedCornerShape(10.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.7f), RoundedCornerShape(10.dp))
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    if (m.email.isNotBlank()) Text("De : ${m.from} <${m.email}>", fontSize = 11.5.sp, color = Kc.ink)
                    if (m.to.isNotBlank()) Text("À : ${m.to}", fontSize = 11.5.sp, color = Kc.mute)
                    if (m.cc.isNotBlank()) Text("Cc : ${m.cc}", fontSize = 11.5.sp, color = Kc.mute)
                    Text("Date : ${niceDate(m.ts).ifBlank { m.date }}", fontSize = 11.5.sp, color = Kc.mute)
                }
            }

            val useWebView = remember(m.html) { isRichHtml(m.html) }
            if (useWebView) {
                HtmlMail(
                    m.html,
                    Modifier.fillMaxWidth().padding(horizontal = if (compact) 2.dp else 6.dp, vertical = 4.dp),
                )
            } else {
                val ann = remember(body) { linkify(body) }
                SelectionContainer {
                    Text(
                        ann,
                        fontSize = if (compact) 14.5.sp else 15.5.sp,
                        lineHeight = if (compact) 21.sp else 23.5.sp,
                        color = Kc.ink,
                        style = TextStyle(textDirection = dirOf(body)),
                        modifier = Modifier.fillMaxWidth().padding(horizontal = if (compact) 14.dp else 18.dp, vertical = 8.dp),
                    )
                }
            }

            // Pastilles discretes sous le message (traceurs bloques, liens, pieces jointes)
            val links = remember(body, useWebView) { if (useWebView) emptyList() else URL_RE.findAll(body).map { it.value.trimEnd('.', ',', ';', ':') }.distinct().take(4).toList() }
            if (links.isNotEmpty()) {
                Row(
                    Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    for (u in links) {
                        Text(
                            "↗ " + (Uri.parse(u).host ?: u).removePrefix("www."),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = Kc.clay,
                            maxLines = 1,
                            modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).clickable {
                                try { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                                catch (_: Exception) { Toast.makeText(ctx, "Lien impossible à ouvrir", Toast.LENGTH_SHORT).show() }
                            }.padding(horizontal = 11.dp, vertical = 5.dp),
                        )
                    }
                }
            }

            Row(
                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())
                    .padding(horizontal = if (compact) 12.dp else 16.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (m.blocked > 0) {
                    Text(
                        "🛡 ${m.blocked} traceur" + (if (m.blocked > 1) "s bloqués" else " bloqué"),
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        color = Color(0xFF1E8E3E),
                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color(0xFF1E8E3E).copy(alpha = 0.09f)).padding(horizontal = 9.dp, vertical = 4.dp),
                    )
                }
                if (threadId.isNotEmpty() && m.mid.isNotEmpty() && att == null) {
                    Row(
                        Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(999.dp))
                            .clickable(enabled = !attBusy) { loadAtt() }
                            .padding(horizontal = 10.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Icon(Icons.Default.AttachFile, null, tint = Kc.mute, modifier = Modifier.size(13.dp))
                        Text(if (attBusy) "Chargement…" else "Pièces jointes", fontSize = 11.5.sp, fontWeight = FontWeight.Medium, color = Kc.ink)
                    }
                }
            }

            val a = att
            if (a != null) {
                if (a.first.isNotEmpty()) MediaBlock(a.first.filter { isImg(it) }, a.first.filter { !isImg(it) }, Modifier.padding(start = 16.dp, end = 16.dp, bottom = 10.dp))
                if (a.first.isEmpty() || a.second > 0) {
                    Text(
                        if (a.second > 0) "${a.second} pièce(s) trop lourde(s) : à ouvrir dans Gmail" else "Aucune pièce jointe",
                        fontSize = 12.sp,
                        color = Kc.mute,
                        modifier = Modifier.padding(start = 16.dp, bottom = 10.dp),
                    )
                }
            }
        }
    }
}

/** Choix du modele : feuille du bas, acces rapide personnalise en haut + tous les modeles */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AiPicker(mailId: String, subject: String, onPick: (String) -> Unit, onDismiss: () -> Unit) {
    // 22/12 : la consigne se dicte aussi, avec ou sans reseau ; elle reste attachee a ce mail tant qu'aucune session n'est lancee
    val note = rememberDictField("mailnote:$mailId")
    DisposableEffect(mailId) { onDispose { if (note.on) VoiceHub.stopAndKeep() } }
    var editQuick by remember { mutableStateOf(false) }
    var showAll by remember { mutableStateOf(false) }
    val all = remember { quickModelCatalog() }
    val quickKeys = me.icall.klonidesk.Store.quickModelsState.value
    val pinned = quickKeys.mapNotNull { k -> all.firstOrNull { it.key == k } }
    val others = all.filter { it.key !in quickKeys }
    val narrow = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp < 380
    val st = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    @Composable
    fun ModelGrid(row: List<QuickModel>) {
        val compact = row.size >= 4 || narrow
        Row(horizontalArrangement = Arrangement.spacedBy(if (narrow) 5.dp else 7.dp)) {
            for (m in row) Column(
                Modifier.weight(1f).heightIn(min = if (narrow) 64.dp else if (compact) 80.dp else 86.dp)
                    .clip(RoundedCornerShape(if (narrow) 12.dp else 16.dp))
                    .background(m.color.copy(alpha = 0.09f))
                    .border(1.dp, m.color.copy(alpha = 0.38f), RoundedCornerShape(if (narrow) 12.dp else 16.dp))
                    .clickable { onPick(m.key) }
                    .padding(horizontal = 3.dp, vertical = if (narrow) 6.dp else 10.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Box(Modifier.size(if (narrow) 24.dp else if (compact) 28.dp else 32.dp).clip(CircleShape).background(m.color), contentAlignment = Alignment.Center) {
                    Text(m.short.take(1), color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = if (narrow) 11.5.sp else if (compact) 13.sp else 14.5.sp)
                }
                Text(m.short, fontSize = if (narrow) 11.5.sp else if (compact) 12.5.sp else 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.padding(top = if (narrow) 3.dp else 5.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(m.sub, fontSize = if (narrow) 9.sp else 10.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = st, containerColor = Kc.card) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = if (narrow) 10.dp else 16.dp).padding(bottom = if (narrow) 14.dp else 20.dp).navigationBarsPadding()) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("Lancer une discussion", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, modifier = Modifier.weight(1f))
                Text(
                    "✎ Modifier",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = Kc.clay,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).clickable { editQuick = true }.padding(horizontal = 10.dp, vertical = 5.dp),
                )
            }
            Text(subject, fontSize = 12.5.sp, color = Kc.mute, maxLines = 2, overflow = TextOverflow.Ellipsis, style = TextStyle(textDirection = dirOf(subject)), modifier = Modifier.padding(top = 3.dp, bottom = 10.dp))
            DictBox(note, "Dicte ou écris ta consigne (facultatif), puis choisis le modèle", Modifier.padding(bottom = 12.dp))
            if (pinned.isNotEmpty()) {
                Text("ACCÈS RAPIDE", fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = Kc.mute, letterSpacing = 0.8.sp, modifier = Modifier.padding(start = 4.dp, bottom = 6.dp))
                val chunks = if (pinned.size <= 3) listOf(pinned) else pinned.chunked(4)
                for ((ci, row) in chunks.withIndex()) {
                    if (ci > 0) Spacer(Modifier.height(7.dp))
                    ModelGrid(row)
                }
            }
            if (others.isNotEmpty()) {
                Text(
                    if (showAll || pinned.isEmpty()) "▾  Autres modèles" else "▸  Tous les autres modèles (${others.size})",
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = Kc.clay,
                    modifier = Modifier.padding(top = 12.dp, bottom = 6.dp, start = 4.dp).clickable { showAll = !showAll },
                )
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

private class AiNote(val busy: Boolean, val ok: Boolean, val text: String, val sid: String)
private class AiLaunchResult(val note: AiNote, val cleaned: Boolean = false, val cleanLabel: String = "")

private suspend fun launchMailAi(
    id: String,
    to: String,
    model: String,
    subject: String,
    accountEmail: String = "",
    cleanLabel: String = "",
): AiLaunchResult = try {
    val key = "mailnote:$id"
    VoiceHub.settle()
    val note = Store.draft(key).trim(); val clips = Outbox.takeClips(key)
    val body = JSONObject().put("id", id).put("to", to).put("note", note)
    if (accountEmail.isNotBlank()) body.put("account", accountEmail)
    if (Outbox.isAutoCleanLabel(cleanLabel)) body.put("_cleanLabel", cleanLabel)
    val r = Outbox.submit("/api/mail/ai", body, clips = clips, field = "note")
    Store.setDraft(key, "")
    val sid = r.optString("id")
    if (r.optBoolean("offline")) {
        // Hors ligne / dictee en cours : rien n'est encore parti, on ne touche PAS au libelle (Outbox verifiera puis nettoiera au retour)
        AiLaunchResult(
            AiNote(false, true, (if (clips.isNotEmpty() && NetState.online.value) "Dictée en cours de transcription : " else "Gardé : ") + "la session $model s'ouvrira toute seule" + (if (NetState.online.value) "" else " au retour du réseau"), ""),
        )
    } else if (sid.isEmpty()) {
        AiLaunchResult(AiNote(false, false, "⛔ Session NON ouverte : le serveur n'a rien créé", ""))
    } else {
        // 1. Verifier d'abord que le fil est bien parti et reellement demarre sur le serveur avant tout retrait de libelle
        val started = Outbox.verifyMailThreadStarted(sid)
        if (!started) {
            AiLaunchResult(AiNote(false, false, "⚠️ Session $model non confirmée : mail gardé", sid))
        } else if (Outbox.isAutoCleanLabel(cleanLabel)) {
            // 2. Fil confirme -> retirer le libelle de la boite (traiting sur y68, INBOX = archiver sur icalldev)
            val doneWord = if (cleanLabel == "INBOX") "Archivé" else "Traité"
            val lb = JSONObject().put("id", id).put("done", true).put("label", cleanLabel)
            if (accountEmail.isNotBlank()) lb.put("account", accountEmail)
            try {
                Outbox.submit("/api/mail/label", lb)
                AiLaunchResult(
                    AiNote(false, true, "✓ Session $model · $doneWord" + (if (subject.isNotBlank()) " · $subject" else ""), sid),
                    cleaned = true,
                    cleanLabel = cleanLabel,
                )
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                me.icall.klonidesk.ErrLog.note("mail/label après IA", e)
                val warn = if (cleanLabel == "INBOX") "non archivé" else "label $cleanLabel gardé"
                AiLaunchResult(AiNote(false, true, "✓ Session $model ouverte (⚠️ $warn)", sid))
            }
        } else {
            AiLaunchResult(AiNote(false, true, "✓ Session $model ouverte" + (if (subject.isNotBlank()) " · $subject" else ""), sid))
        }
    }
} catch (e: ReloginException) {
    Sessions.relogin.value = true
    AiLaunchResult(AiNote(false, false, "⛔ Session NON ouverte : reconnexion nécessaire", ""))
} catch (e: kotlinx.coroutines.CancellationException) {
    throw e
} catch (e: Exception) {
    me.icall.klonidesk.ErrLog.note("mail/ai", e)
    AiLaunchResult(AiNote(false, false, "⛔ Session NON ouverte : " + (e.message ?: "erreur"), ""))
}

@Composable
private fun AiBanner(n: AiNote?, modifier: Modifier, open: (String) -> Unit, dismiss: () -> Unit) {
    if (n == null) return
    val bg = if (n.busy) Color(0xFF202124) else if (n.ok) Color(0xFF1E8E3E) else Kc.err
    Row(
        modifier.padding(horizontal = 14.dp).fillMaxWidth().shadow(6.dp, RoundedCornerShape(12.dp)).clip(RoundedCornerShape(12.dp)).background(bg)
            .clickable(enabled = !n.busy) { dismiss() }.padding(start = 14.dp, end = 6.dp, top = 4.dp, bottom = 4.dp).heightIn(min = 44.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (n.busy) { Spinner(14, Color.White); Spacer(Modifier.width(10.dp)) }
        Text(n.text, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        if (!n.busy && n.sid.isNotEmpty()) {
            Text(
                "OUVRIR",
                color = Color.White,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 13.sp,
                modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable { open(n.sid) }.padding(horizontal = 12.dp, vertical = 10.dp),
            )
        }
    }
}

/** Page HTML d'un message : ajustement instantane AVANT premier affichage (zero saut de zoom / 160 dp), CSP fermee */
private fun mailPage(html: String): String {
    val styles = Regex("(?is)<style\\b[^>]*>.*?</style>").findAll(html).joinToString("\n") { it.value }
    val bodyM = Regex("(?is)<body\\b[^>]*>(.*)</body>").find(html)
    var body = bodyM?.groupValues?.get(1) ?: html
    body = body.replace(Regex("(?is)<style\\b[^>]*>.*?</style>"), "").replace(Regex("(?is)<head\\b[^>]*>.*?</head>"), "").replace(Regex("(?is)</?(html|body)\\b[^>]*>"), "")
    return """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'nonce-kd1'">
<style>html,body{margin:0;padding:0;background:#fff;color:#202124;font-family:Roboto,Arial,sans-serif;font-size:15px;line-height:1.5;overflow-wrap:break-word;-webkit-text-size-adjust:100%}
html:not(.kd-r) #kd{visibility:hidden}
#kd{padding:6px 14px 12px;box-sizing:border-box} a{color:#1a73e8} img{max-width:100%;height:auto} pre{white-space:pre-wrap}
.kq-hide{display:none!important} a.kq{display:inline-block;margin:8px 0 4px;padding:0 12px;border-radius:10px;background:#e8eaed;color:#5f6368;font:bold 15px/22px sans-serif;text-decoration:none;letter-spacing:2px}</style>
$styles</head><body><div id="kd" dir="auto">$body</div>
<script nonce="kd1">
(function(){var sel='.gmail_quote,blockquote[type=cite],.yahoo_quoted,#appendonsend,div[id^=divRplyFwdMsg],#divRplyFwdMsg';
var all=[].slice.call(document.querySelectorAll('#kd '+sel.split(',').join(',#kd ')));
all.forEach(function(q){for(var p=q.parentElement;p;p=p.parentElement){if(all.indexOf(p)>=0)return;}var a=document.createElement('a');a.className='kq';a.href='kloni:q';a.textContent='•••';q.parentNode.insertBefore(a,q);q.classList.add('kq-hide');q.setAttribute('data-kq','1');});
window.kFit=function(){var b=document.body,d=document.getElementById('kd');b.style.zoom='';var w=d.scrollWidth,vw=document.documentElement.clientWidth||window.innerWidth;var z=1;if(vw>0&&w>vw+2){z=Math.max(0.35,vw/w);b.style.zoom=z;}document.documentElement.classList.add('kd-r');var r=d.getBoundingClientRect().height;var h=Math.ceil(Math.max(r,d.offsetHeight*z))+8;if(window.Kd&&window.Kd.setHeight){try{window.Kd.setHeight(h);}catch(e){}}return h;};
window.kToggle=function(){[].forEach.call(document.querySelectorAll('[data-kq]'),function(q){q.classList.toggle('kq-hide');});return kFit();};
kFit();
window.addEventListener('load',function(){kFit();setTimeout(kFit,120);});
if(window.ResizeObserver){try{new ResizeObserver(function(){kFit();}).observe(document.getElementById('kd'));}catch(e){}}
})();
</script></body></html>"""
}

private class KdHeightBridge(private val onHeight: (Int) -> Unit) {
    @android.webkit.JavascriptInterface
    fun setHeight(h: Int) {
        if (h > 0) android.os.Handler(android.os.Looper.getMainLooper()).post { onHeight(h) }
    }
}

/** Message HTML dans une WebView SANS reseau : invisible tant que kFit() n'a pas donne la vraie hauteur, puis fondu doux sans aucun saut */
@Composable
private fun HtmlMail(html: String, modifier: Modifier) {
    val ctx = LocalContext.current
    val hKey = remember(html) { html.hashCode() }
    val cachedH = remember(hKey) { MailMem.heights[hKey] ?: 0 }
    var hDp by remember(hKey) { mutableIntStateOf(cachedH) }
    var ready by remember(hKey) { mutableStateOf(cachedH > 0) }
    val alpha by animateFloatAsState(if (ready) 1f else 0f, tween(130), label = "htmlFade")
    val page = remember(hKey) { mailPage(html) }
    val onHeightRef = remember { arrayOf<(Int) -> Unit>({}) }
    onHeightRef[0] = { h ->
        val clamped = h.coerceIn(40, 24000)
        MailMem.putHeight(hKey, clamped)
        if (kotlin.math.abs(hDp - clamped) >= 2 || !ready) hDp = clamped
        if (!ready) ready = true
    }
    val bridge = remember { KdHeightBridge { h -> onHeightRef[0](h) } }
    Box(modifier.fillMaxWidth().height(if (hDp > 0) hDp.dp else 180.dp)) {
        if (!ready) {
            Column(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                Box(Modifier.fillMaxWidth(0.92f).height(11.dp).clip(RoundedCornerShape(5.dp)).background(Kc.code.copy(alpha = 0.65f)))
                Box(Modifier.fillMaxWidth(0.84f).height(11.dp).clip(RoundedCornerShape(5.dp)).background(Kc.code.copy(alpha = 0.55f)))
                Box(Modifier.fillMaxWidth(0.68f).height(11.dp).clip(RoundedCornerShape(5.dp)).background(Kc.code.copy(alpha = 0.45f)))
            }
        }
        androidx.compose.ui.viewinterop.AndroidView(
            factory = { c ->
                android.webkit.WebView(c).apply {
                    settings.javaScriptEnabled = true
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
                    addJavascriptInterface(bridge, "Kd")
                    fun measure(v: android.webkit.WebView) = v.evaluateJavascript("window.kFit?kFit():document.documentElement.scrollHeight") { r ->
                        r?.trim('"')?.toFloatOrNull()?.toInt()?.let { h -> if (h > 0) onHeightRef[0](h) }
                    }
                    webViewClient = object : android.webkit.WebViewClient() {
                        override fun shouldOverrideUrlLoading(v: android.webkit.WebView, r: android.webkit.WebResourceRequest): Boolean {
                            val u = r.url
                            if (u.scheme == "kloni") {
                                v.evaluateJavascript("kToggle()") { x -> x?.trim('"')?.toFloatOrNull()?.toInt()?.let { if (it > 0) onHeightRef[0](it) } }
                                return true
                            }
                            if (u.scheme == "http" || u.scheme == "https" || u.scheme == "mailto" || u.scheme == "tel") {
                                try { ctx.startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                                catch (_: Exception) { Toast.makeText(ctx, "Lien impossible à ouvrir", Toast.LENGTH_SHORT).show() }
                            }
                            return true
                        }
                        override fun shouldInterceptRequest(v: android.webkit.WebView, r: android.webkit.WebResourceRequest): android.webkit.WebResourceResponse? =
                            if (r.url.scheme == "data" || r.url.toString() == "about:blank") null
                            else android.webkit.WebResourceResponse("text/plain", "utf-8", java.io.ByteArrayInputStream(ByteArray(0)))
                        override fun onPageFinished(v: android.webkit.WebView, url: String?) {
                            measure(v)
                            v.postDelayed({ measure(v) }, 220)
                        }
                    }
                }
            },
            update = { w ->
                if (w.tag != page) {
                    w.tag = page
                    w.loadDataWithBaseURL("about:blank", page, "text/html", "utf-8", null)
                }
            },
            modifier = Modifier.fillMaxSize().graphicsLayer { this.alpha = alpha }.let { m -> if (Kc.dark) m.clip(RoundedCornerShape(10.dp)) else m },
        )
    }
}
