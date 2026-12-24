package me.icall.klonidesk.ui

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.speech.RecognizerIntent
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.ui.zIndex
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Forum
import androidx.compose.material3.AlertDialog
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.AddPhotoAlternate
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.Mic
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.PowerSettingsNew
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.isCtrlPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import me.icall.klonidesk.Chat
import me.icall.klonidesk.Item
import me.icall.klonidesk.Net
import me.icall.klonidesk.Op
import me.icall.klonidesk.Outbox
import me.icall.klonidesk.PromptNav
import me.icall.klonidesk.SessionInfo
import me.icall.klonidesk.Sessions
import me.icall.klonidesk.Store
import me.icall.klonidesk.VoiceHub
import org.json.JSONObject

private data class QuotaPillData(val text: String, val effRem: Int)

private val RE_SUITE_BLOCK = Regex("```suite[ \\t]*\\n([\\s\\S]*?)(?:```|$)", RegexOption.IGNORE_CASE)
/** Filet local si le serveur n'a pas renvoye fin.choices : lit le dernier bloc ```suite de la derniere reponse IA. */
private fun detectSuiteChoices(items: List<Item>): List<String> {
    val lastIdx = items.indexOfLast { it is Item.Ai || it is Item.User }
    if (lastIdx < 0) return emptyList()
    val ai = items[lastIdx] as? Item.Ai ?: return emptyList()
    val m = RE_SUITE_BLOCK.findAll(ai.text).lastOrNull() ?: return emptyList()
    val out = ArrayList<String>()
    for (raw in m.groupValues[1].lines()) {
        val l = raw.replace(Regex("^\\s*(?:[-*•]|\\d+[.)])\\s*"), "").replace("**", "").replace("`", "").trim().replace(Regex("[.!\\s]+$"), "")
        if (l.isNotEmpty() && l.length <= 44 && !Regex("^go$|^(fermer|tu peux fermer)$", RegexOption.IGNORE_CASE).matches(l) && l !in out) out.add(l)
    }
    return out.take(5)
}

/** Detecte un choix numerote (1. / 2. / 3.) en fin de derniere reponse IA pour proposer des boutons rapides 1 / 2 / 3. */
private val RE_NUM_OPT = Regex("^\\s*(?:\\*{1,2})?([1-4])[.)](?:\\*{1,2})?\\s+(.+)$")
private val RE_CHOICE_CUE = Regex("\\?|option|choix|préfères|preferes|veux-tu|tu veux|laquelle|lequel|réponds|reponds|dis-moi|choisis", RegexOption.IGNORE_CASE)
private fun detectNumberedChoices(items: List<Item>): List<Pair<String, String>> {
    val lastIdx = items.indexOfLast { it is Item.Ai || it is Item.User }
    if (lastIdx < 0) return emptyList()
    val ai = items[lastIdx] as? Item.Ai ?: return emptyList()
    val txt = ai.text
    if (!RE_CHOICE_CUE.containsMatchIn(txt)) return emptyList()
    val lines = txt.replace("\r", "").lines()
    val found = LinkedHashMap<Int, String>()
    for (l in lines.takeLast(24)) {
        val m = RE_NUM_OPT.find(l) ?: continue
        val num = m.groupValues[1].toIntOrNull() ?: continue
        val clean = m.groupValues[2].replace("**", "").replace("`", "").trim()
        if (clean.isNotEmpty() && num !in found) found[num] = clean
    }
    if (found.size !in 2..4) return emptyList()
    for (k in 1..found.size) if (k !in found) return emptyList()
    return (1..found.size).map { k ->
        val lbl = found[k].orEmpty()
        val short = if (lbl.length > 22) lbl.take(21).trimEnd() + "…" else lbl
        k.toString() to "$k · $short"
    }
}

/** Pourcentage de quota RESTANT (disponible) de l'IA / du compte utilise par cette session (14/12). */
private fun computeQuotaPill(s: SessionInfo?, acc: JSONObject?): QuotaPillData? {
    if (s == null || acc == null) return null
    if (s.opencode) {
        val q = acc.optJSONObject("opencode")?.optJSONObject("quota") ?: return null
        if (q.isNull("pct")) return null
        val pct = q.optInt("pct").coerceIn(0, 100)
        val rem = Math.round(q.optDouble("remainingPct", (100 - pct).toDouble())).toInt().coerceIn(0, 100)
        return QuotaPillData("$rem% libre", rem)
    }
    val (h5Obj, d7Obj) = when {
        s.agy -> {
            val gg = acc.optJSONObject("google") ?: return null
            val gl = gg.optJSONArray("list") ?: return null
            val want = s.account.ifBlank { gg.optString("active") }
            val item = (0 until gl.length()).map { gl.getJSONObject(it) }.firstOrNull { it.optString("alias") == want }
                ?: (0 until gl.length()).map { gl.getJSONObject(it) }.firstOrNull { it.optBoolean("on") }
                ?: return null
            val fam = item.optJSONObject(if (s.model.contains("claude", true)) "cl" else "gem")
            fam?.optJSONObject("h5") to fam?.optJSONObject("d7")
        }
        s.engine == "codex" -> {
            val cx = acc.optJSONObject("codex") ?: return null
            val cl = cx.optJSONArray("list") ?: return null
            val want = s.account.ifBlank { cx.optString("active") }
            val item = (0 until cl.length()).map { cl.getJSONObject(it) }.firstOrNull { it.optString("alias") == want } ?: return null
            item.optJSONObject("h5") to item.optJSONObject("d7")
        }
        else -> {
            val cl = acc.optJSONArray("list") ?: return null
            val want = s.account.ifBlank { acc.optString("active") }
            val item = (0 until cl.length()).map { cl.getJSONObject(it) }.firstOrNull { it.optString("alias") == want } ?: return null
            item.optJSONObject("h5") to item.optJSONObject("d7")
        }
    }
    val r5 = if (h5Obj != null && !h5Obj.isNull("pct")) (100 - h5Obj.optInt("pct")).coerceIn(0, 100) else null
    val r7 = if (d7Obj != null && !d7Obj.isNull("pct")) (100 - d7Obj.optInt("pct")).coerceIn(0, 100) else null
    return when {
        r5 != null && r7 != null -> QuotaPillData("5h:$r5% 7j:$r7%", minOf(r5, r7))
        r7 != null -> QuotaPillData("$r7% libre", r7)
        r5 != null -> QuotaPillData("5h:$r5%", r5)
        else -> null
    }
}

private fun copy(ctx: Context, t: String) {
    (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("KloniDesk", t))
    Toast.makeText(ctx, "Copie", Toast.LENGTH_SHORT).show()
}

/** Image jointe : apercu + contenu JPEG en base64 + bitmap plein format et traits vectoriels pour annotation (reduite a 1600 px). */
internal class Attach(val thumb: Bitmap, val b64: String, val full: Bitmap? = null, val annotated: Boolean = false, val marks: List<AnnMark> = emptyList())
private suspend fun loadImage(ctx: Context, uri: Uri): Attach? = withContext(Dispatchers.IO) {
    try {
        val src = ctx.contentResolver.openInputStream(uri)?.use { android.graphics.BitmapFactory.decodeStream(it) } ?: return@withContext null
        val k = minOf(1f, 1600f / maxOf(src.width, src.height))
        val bmp = if (k < 1f) Bitmap.createScaledBitmap(src, (src.width * k).toInt(), (src.height * k).toInt(), true) else src
        val out = java.io.ByteArrayOutputStream(); bmp.compress(Bitmap.CompressFormat.JPEG, 85, out)
        val t = 160f / maxOf(bmp.width, bmp.height)
        Attach(Bitmap.createScaledBitmap(bmp, maxOf(1, (bmp.width * t).toInt()), maxOf(1, (bmp.height * t).toInt()), true), android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP), full = bmp)
    } catch (e: Exception) { null }
}

/** Ligne d'affichage : un element, ou une suite d'outils regroupee (petit ecran : une ligne au lieu de dix). */
private sealed class Row0(val key: String) { class One(val it: Item) : Row0(it.key); class Tools(val list: List<Item.Tool>) : Row0("g" + list.first().key)
    /** images / fichiers touches par une suite d'outils : visibles meme quand les actions sont repliees (24/11) */
    class Media(key: String, val imgs: List<String>, val files: List<String>) : Row0(key) }
private fun rows(items: List<Item>): List<Row0> {
    val out = ArrayList<Row0>(); var run = ArrayList<Item.Tool>()
    fun flush() {
        if (run.size == 1) out.add(Row0.One(run[0])) else if (run.isNotEmpty()) out.add(Row0.Tools(run))
        if (run.isNotEmpty()) { val im = run.flatMap { it.imgs }.distinct().take(12); val fl = run.flatMap { it.files }.distinct().take(8); if (im.isNotEmpty() || fl.isNotEmpty()) out.add(Row0.Media("m" + run.first().key, im, fl)) }
        run = ArrayList()
    }
    // 23/11 : plus de ligne « historique au-dessus » (comme la page)
    for (i in items) if (i is Item.Tool) run.add(i) else if (i !is Item.Sep) { flush(); out.add(Row0.One(i)) }
    flush(); return out
}

@Composable
fun ChatScreen(id: String, shared: String?, sharedImage: Uri?, onShared: () -> Unit, back: () -> Unit, info: () -> Unit, menu: () -> Unit = back, sharedFile: Uri? = null, openSession: (String) -> Unit = {}) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    // la conversation de CETTE session (memoire par session) : changer de session change toujours ce qui est affiche
    val chat = remember(id) { me.icall.klonidesk.Chats.get(id) }
    val list by Sessions.list.collectAsState()
    val info0 = list.firstOrNull { it.id == id }
    var text by remember(id) { mutableStateOf(Store.draft(id)) }
    val quick = remember { mutableStateListOf<Pair<String, String>>() }
    val attach = remember(id) { mutableStateListOf<Attach>() }
    // 24/12 : un gros collage (2 000 car. et plus) devient une pastille, comme sur le site : a 60 000 car., chaque lettre tapee ensuite figeait l'appli pres d'une seconde
    val pasted = remember(id) { mutableStateListOf<String>().apply { addAll(Store.pastes(id)) } }
    fun setPasted(l: List<String>) { if (l != pasted.toList()) { pasted.clear(); pasted.addAll(l); Store.setPastes(id, l) } }
    fun withPasted(t: String) = (listOf(t.trim()) + pasted).filter { it.isNotBlank() }.joinToString("\n\n")
    var annotateIdx by remember(id) { mutableStateOf(-1) }
    var sending by remember { mutableStateOf(false) }
    val size = Store.textSizeState.intValue
    var tune by remember { mutableStateOf(false) } // feuille « modele, reflexion, taille du texte » (pastille du modele, en haut)
    var sideOpen by remember(id) { mutableStateOf(false) }
    var sidePendingAsk by remember(id) { mutableStateOf("") }
    var sidePendingQuote by remember(id) { mutableStateOf("") }
    var sidePendingSeq by remember(id) { mutableStateOf(0L) }
    var viewFile by remember { mutableStateOf<String?>(null) }
    if (tune) list.firstOrNull { it.id == id }?.let { SessionTuneSheet(it, { tune = false }, { info() }) }
    viewFile?.let { f -> FileViewer(f) { viewFile = null } }
    // 25/11 (« dans une session, changer la taille de la police ») : pincer a deux doigts sur la conversation ; un doigt = defiler comme avant
    var pinch by remember { mutableStateOf(1f) }
    var sizeHint by remember { mutableStateOf(0L) }
    val pinchState = androidx.compose.foundation.gestures.rememberTransformableState { zoom, _, _ ->
        pinch *= zoom
        if (pinch > 1.12f) { pinch = 1f; Store.textSize = Store.textSize + 1; sizeHint = System.currentTimeMillis() }
        else if (pinch < 0.89f) { pinch = 1f; Store.textSize = Store.textSize - 1; sizeHint = System.currentTimeMillis() }
    }
    LaunchedEffect(sizeHint) { if (sizeHint > 0) { kotlinx.coroutines.delay(1200); sizeHint = 0 } }
    val lazy = remember(id) { androidx.compose.foundation.lazy.LazyListState() }
    // Pendant le rechargement de l'historique, on garde la COPIE en memoire (deja en bas) jusqu'a la FIN : avant, des le 1er
    // element recu l'ecran passait sur l'historique en train d'arriver, qui commence par le HAUT (mesure F21 18/11 : ouverture
    // en haut puis saut en bas 3 a 5 s plus tard).
    val display by remember(chat) { derivedStateOf { rows(if (chat.replaying && chat.cached.isNotEmpty()) chat.cached else chat.items) } }
    // 25/11 : toutes les images et tous les fichiers de la conversation, pour passer de l'un a l'autre dans la visionneuse (Media.kt)
    val nItems = chat.items.size
    LaunchedEffect(id, nItems, chat.replaying) {
        val im = LinkedHashSet<String>(); val fl = LinkedHashSet<String>()
        for (it in chat.items.toList()) when (it) {
            is Item.User -> im.addAll(it.imgs)
            is Item.Tool -> { im.addAll(it.imgs); fl.addAll(it.files) }
            is Item.Ai -> for (p in me.icall.klonidesk.Files.find(it.text)) if (isImg(p)) im.add(p) else fl.add(p)
            else -> {}
        }
        MediaCtx.imgs = im.toList(); MediaCtx.files = fl.toList()
    }

    DisposableEffect(id) {
        chat.start(); Sessions.shown = id; Sessions.clearNotif(id)
        onDispose { chat.stop(); if (Sessions.shown == id) Sessions.shown = null; if (!Outbox.isLocal(id) && Sessions.list.value.any { it.id == id }) Sessions.later { Sessions.op("/api/read", id) } }
    }
    // 24/12 : appli partie de l'ecran depuis 1 min = plus de flux de discussion (il restait ouvert dans la poche : batterie, donnees, et le serveur gardait la
    // session en memoire et la croyait lue). Au retour, le fil est deja affiche et le flux se rouvre.
    LaunchedEffect(id) {
        var paused = false
        me.icall.klonidesk.Sessions.fgFlow.collectLatest { shown ->
            if (!shown) { kotlinx.coroutines.delay(60_000); chat.stop(); paused = true } else if (paused) { paused = false; chat.start() }
        }
    }
    LaunchedEffect(shared) { if (shared != null) { if (shared.length >= PASTE_FOLD) setPasted(pasted + shared) else text = if (text.isBlank()) shared else text + "\n" + shared; onShared() } }
    LaunchedEffect(Unit) {
        fun take(o: JSONObject?) {
            val a = o?.optJSONArray("quick")
            if (a != null) { quick.clear(); for (i in 0 until a.length()) { val q = a.getJSONObject(i); if (q.optString("text").isNotBlank()) quick.add((q.optString("label").ifBlank { q.optString("text") }) to q.optString("text")) } }
        }
        take(Net.peek("/api/settings"))
        try { take(Net.getJson("/api/settings")) } catch (e: Exception) { /* la copie du telephone suffit */ }
    }
    // suit le bas tant qu'on y est (comme la page) ; sinon bouton « en bas »
    val atEnd by remember { derivedStateOf { !lazy.canScrollForward } }
    // 22/12 : messages de cette session pas encore arrives au serveur (hors ligne, reseau lent, dictee a transcrire)
    val netOn by me.icall.klonidesk.NetState.online.collectAsState()
    val opsNow by Outbox.ops.collectAsState()
    val pend = remember(opsNow, id) { opsNow.filter { it.path == "/api/send" && !it.awaited && Outbox.real(it.sid) == id } }
    val clipsHere = Outbox.draftClips(opsNow, id).isNotEmpty()
    val n = display.size + pend.size + (if (chat.working && !chat.replaying) 1 else 0)
    // decalage enorme = tout en bas du dernier element (une longue carte de question reste visible en entier)
    // Ouverture : la conversation reste CACHEE pendant son chargement, puis apparait d'un coup deja en bas (aucun defilement
    // visible du debut a la fin). Une memoire (Chats) s'affiche aussitot, elle aussi deja en bas.
    var ready by remember(id) { mutableStateOf(false) }
    LaunchedEffect(chat.replaying, chat.cached.isNotEmpty(), chat.failed, chat.closed) {
        if (!chat.replaying || chat.cached.isNotEmpty() || chat.failed || chat.closed) {
            if (n > 0) lazy.scrollToItem(n - 1, 1_000_000)
            ready = true
            // 08/12 : 2e calage apres mesure des blocs Markdown/cartes pour arriver pile tout en bas (plus de bouton ↓ a l'ouverture)
            if (n > 0) { kotlinx.coroutines.delay(80); if (!lazy.isScrollInProgress) lazy.scrollToItem(n - 1, 1_000_000) }
        }
    }
    // 24/12 : ouverte depuis la recherche : on arrive SUR le dernier message ecrit qui contient les mots (jamais le detail d'une commande), teinte 5 s
    var hitKey by remember(id) { mutableStateOf("") }
    LaunchedEffect(id, ready, chat.replaying, display.size) {
        val f = Sessions.found ?: return@LaunchedEffect
        if (f.first != id || !ready || chat.replaying) return@LaunchedEffect
        if (System.currentTimeMillis() > f.third) { Sessions.found = null; return@LaunchedEffect }
        kotlinx.coroutines.delay(200) // apres le calage en bas
        val words = plain(f.second).split(' ').filter { it.isNotEmpty() }
        fun body(r: Row0) = when (val m = (r as? Row0.One)?.it) { is Item.User -> m.text; is Item.Ai -> m.text; else -> "" }
        val i = display.indexOfLast { r -> val t = plain(body(r)); t.isNotEmpty() && words.all { it in t } }
        if (i < 0) { if (display.any { (it as? Row0.One)?.it is Item.More }) chat.loadAll() else Sessions.found = null; return@LaunchedEffect } // le debut n'etait pas charge : une fois
        Sessions.found = null; hitKey = display[i].key; scope.launch { kotlinx.coroutines.delay(5000); hitKey = "" }
        val at = i + if (!chat.online && chat.failed && !chat.closed && netOn) 1 else 0
        lazy.scrollToItem(at, 0)
        kotlinx.coroutines.delay(60) // message plus haut que l'ecran : descendre jusqu'aux mots
        val h = lazy.layoutInfo.visibleItemsInfo.firstOrNull { it.index == at }?.size ?: 0; val vh = lazy.layoutInfo.viewportEndOffset
        val t = plain(body(display[i])); val part = t.indexOf(words.maxByOrNull { it.length } ?: "").coerceAtLeast(0).toFloat() / t.length.coerceAtLeast(1)
        lazy.scrollToItem(at, (h * part).toInt() - vh / 3)
    }
    // 24/12 (480x640) : apres MON envoi le clavier se ferme, l'en-tete revient et « travaille… » s'ajoute : on reste tout en bas pendant 2,5 s, sauf si je fais defiler
    val follow = remember(id) { longArrayOf(0L) }
    fun following() = System.currentTimeMillis() < follow[0]
    LaunchedEffect(n, chat.items.lastOrNull()) { if (ready && !chat.replaying && (atEnd || following()) && n > 0) lazy.scrollToItem(n - 1, 1_000_000) }
    // 24/12 : bandeau du reseau, clavier, pastille d'un collage : la zone de lecture retrecit ; si on etait tout en bas, on y reste (la derniere bulle etait coupee)
    LaunchedEffect(id) {
        var wasEnd = false; var h = 0
        androidx.compose.runtime.snapshotFlow { lazy.layoutInfo.viewportSize.height to !lazy.canScrollForward }.collect { (vh, end) ->
            val last = lazy.layoutInfo.totalItemsCount - 1
            if ((vh < h && wasEnd || following()) && !end && last >= 0 && !lazy.isScrollInProgress) lazy.scrollToItem(last, 1_000_000) else wasEnd = end
            h = vh
        }
    }
    // un message qui passe « en attente » vient d'etre ecrit ici : toujours montre en entier
    LaunchedEffect(pend.size) { if (ready && pend.isNotEmpty()) { kotlinx.coroutines.delay(60); val last = lazy.layoutInfo.totalItemsCount - 1; if (last >= 0 && !lazy.isScrollInProgress) lazy.scrollToItem(last, 1_000_000) } }

    // Dictee persistante (13/12, VoiceHub) : continue meme en changeant d'ecran ou de session (comme sur le site)
    val dictMine = VoiceHub.activeSid == id
    val dictating = dictMine && VoiceHub.dictating
    val finishing = dictMine && VoiceHub.finishing
    val dictState = if (dictMine) VoiceHub.stateText else ""
    LaunchedEffect(dictMine, VoiceHub.liveText) {
        if (dictMine && (VoiceHub.dictating || VoiceHub.finishing) && VoiceHub.liveText != text) text = VoiceHub.liveText
    }
    LaunchedEffect(VoiceHub.finalTick) {
        val d = Store.draft(id)
        if (!dictating && d != text) text = d
    }
    // 17/12 : « quand j'appuie sur dicter, ca ferme le clavier »
    val focusMgr0 = androidx.compose.ui.platform.LocalFocusManager.current
    val kbd0 = androidx.compose.ui.platform.LocalSoftwareKeyboardController.current
    val micPerm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) { focusMgr0.clearFocus(); kbd0?.hide(); VoiceHub.start(id, info0?.title ?: "Session", text) }
        else Toast.makeText(ctx, "Micro refusé : autorise-le dans les réglages", Toast.LENGTH_LONG).show()
    }
    val startDict: () -> Unit = {
        focusMgr0.clearFocus(); kbd0?.hide()
        if (androidx.core.content.ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED)
            VoiceHub.start(id, info0?.title ?: "Session", text)
        else micPerm.launch(android.Manifest.permission.RECORD_AUDIO)
    }
    var openAgentId by remember(id) { mutableStateOf<String?>(null) }
    // Historique des prompts envoyes (13/12 : Volume Haut/Bas dans la saisie, fleches clavier physique, barre tactile + liste)
    var inputFocused by remember(id) { mutableStateOf(false) }
    var histPos by remember(id) { mutableIntStateOf(-1) }
    var histDraftBackup by remember(id) { mutableStateOf("") }
    var showPromptSheet by remember(id) { mutableStateOf(false) }
    val storedPrompts by Store.sentPromptsState
    val historyList = remember(storedPrompts, display.size) {
        val out = LinkedHashSet<String>()
        for (r in display) { val u = (r as? Row0.One)?.it as? Item.User; if (u != null && u.text.isNotBlank()) { val t = u.text.trim(); out.remove(t); out.add(t) } }
        for (p in storedPrompts) if (p.isNotBlank()) { val t = p.trim(); out.remove(t); out.add(t) }
        out.toList().takeLast(120)
    }
    fun stepHistory(dir: Int): Boolean {
        if (historyList.isEmpty()) return false
        if (dir < 0) {
            if (histPos == -1) {
                histDraftBackup = text
                histPos = historyList.lastIndex
            } else if (histPos > 0) {
                histPos--
            }
            text = historyList[histPos]
            Store.setDraft(id, text)
            return true
        } else {
            if (histPos == -1) return false
            if (histPos < historyList.lastIndex) {
                histPos++
                text = historyList[histPos]
            } else {
                histPos = -1
                text = histDraftBackup
            }
            Store.setDraft(id, text)
            return true
        }
    }
    LaunchedEffect(inputFocused, dictating, historyList) {
        val on = inputFocused && !dictating && historyList.isNotEmpty()
        PromptNav.active = on
        PromptNav.onStep = if (on) { d -> stepHistory(d) } else null
    }
    DisposableEffect(id) {
        onDispose {
            if (PromptNav.chatOwner == id) {
                PromptNav.active = false; PromptNav.onStep = null
                PromptNav.onCenter = null; PromptNav.onUp = null
                PromptNav.editingText = false
            }
        }
    }
    // n'importe quel fichier (PDF, document...) : depose sur le serveur, son chemin est ajoute au message (Claude le lira)
    // 12/12 : envoi PAR MORCEAUX (plus de plafond de 20 Mo, jamais tout en memoire), progression affichee ; aussi pour un fichier PARTAGE vers l'appli
    var upPct by remember { mutableStateOf(-1) }
    var upName by remember { mutableStateOf("") }
    fun uploadUri(uri: Uri) = scope.launch {
        if (upPct >= 0) { Toast.makeText(ctx, "Un envoi est déjà en cours", Toast.LENGTH_SHORT).show(); return@launch }
        upName = me.icall.klonidesk.Upload.nameOf(ctx, uri).first; upPct = 0
        // sans reseau : une copie du fichier reste sur le telephone et partira avec le message
        suspend fun keep() {
            val line = withContext(Dispatchers.IO) { Outbox.keepFile(uri) }
            text = (if (text.isBlank()) "" else text.trimEnd() + "\n") + line; Store.setDraft(id, text)
            Toast.makeText(ctx, "$upName gardé : il partira avec ton message", Toast.LENGTH_LONG).show()
        }
        try {
            if (!netOn) { keep(); upPct = -1; return@launch }
            val pth = me.icall.klonidesk.Upload.send(ctx, uri) { p -> upPct = p }
            text = (if (text.isBlank()) "" else text.trimEnd() + "\n") + "[Fichier joint : " + pth + "]"; Store.setDraft(id, text)
            Toast.makeText(ctx, "✓ $upName envoyé : écris ta demande puis envoie", Toast.LENGTH_SHORT).show()
        } catch (e: me.icall.klonidesk.OfflineException) { try { keep() } catch (x: Exception) { me.icall.klonidesk.toastErr(ctx, x, "⛔ Fichier : ") }
        } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e, "⛔ Envoi impossible : ") }
        upPct = -1
    }
    val pickFile = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri -> if (uri != null) uploadUri(uri) }
    LaunchedEffect(sharedFile) { if (sharedFile != null) { val u = sharedFile; onShared(); uploadUri(u) } }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        scope.launch { for (u in uris.take(6)) loadImage(ctx, u)?.let { attach.add(it) } }
    }

    val isAgy = info0?.agy == true
    val isOc = info0?.opencode == true
    val isAcp = isAgy || isOc
    // 13/12 : seul Google (agy acp) accepte un 2e session/prompt concurrent ; OpenCode passe par la file s.queue pour ne jamais perdre de message
    val canInject = isAgy
    val focusMgr = androidx.compose.ui.platform.LocalFocusManager.current
    val kbd = androidx.compose.ui.platform.LocalSoftwareKeyboardController.current
    fun send(t: String, queue: Boolean, fromInput: Boolean = false) {
        val v = if (fromInput) withPasted(t) else t.trim(); val imgs = if (fromInput) attach.map { it.b64 } else emptyList()
        if (v.isEmpty() && imgs.isEmpty() && !(fromInput && clipsHere)) return
        if (imgs.isEmpty() && Regex("^/side(?:\\s+[\\s\\S]*)?$", RegexOption.IGNORE_CASE).matches(v)) {
            val ask = v.replaceFirst(Regex("^/side\\s*", RegexOption.IGNORE_CASE), "").trim()
            if (fromInput) { focusMgr.clearFocus(); kbd?.hide(); histPos = -1; text = ""; Store.setDraft(id, "") }
            sidePendingAsk = ask
            sidePendingSeq += 1L
            sideOpen = true
            return
        }
        val realQueue = queue && !canInject
        // 05/12 : « j'appuie sur envoyer, le clavier se ferme tout de suite » (un appui sur la saisie le rouvre)
        if (fromInput) { focusMgr.clearFocus(); kbd?.hide() }
        follow[0] = System.currentTimeMillis() + 2500
        val prevText = if (fromInput) text else ""
        val prevAttach = if (fromInput) attach.toList() else emptyList(); val prevPasted = if (fromInput) pasted.toList() else emptyList()
        if (fromInput) { if (v.isNotEmpty()) Store.addSentPrompt(v); histPos = -1; text = ""; Store.setDraft(id, ""); attach.clear(); setPasted(emptyList()) }
        // 08/12 + 14/12 : echo instantane 0 ms quand le message part tout de suite (Claude, Google et Codex app-server turn/steer ; seul OpenCode passe par /api/queue now)
        val clips = if (fromInput) Outbox.takeClips(id) else emptyList() // dictees de cette session encore a transcrire : elles partent avec le message
        val localKey = if (!realQueue && !(chat.working && isOc) && clips.isEmpty() && me.icall.klonidesk.NetState.hasNet && !Outbox.isLocal(id)) chat.echoUser(v, imgs.size) else ""
        if (localKey.isNotEmpty()) scope.launch { kotlinx.coroutines.delay(30); val last = lazy.layoutInfo.totalItemsCount - 1; if (last >= 0) lazy.scrollToItem(last, 1_000_000) }
        // 22/12 : le message est deja ecrit sur le telephone ; on peut enchainer le suivant sans attendre la reponse du serveur (juste de quoi absorber un double appui)
        sending = true
        scope.launch { kotlinx.coroutines.delay(500); sending = false }
        scope.launch {
            try { if (chat.send(v, realQueue, imgs, clips).optBoolean("offline") && localKey.isNotEmpty()) chat.removeLocal(localKey) }
            catch (e: kotlinx.coroutines.CancellationException) { throw e }
            catch (e: Exception) {
                if (localKey.isNotEmpty()) chat.removeLocal(localKey)
                if (fromInput) { text = if (text.isBlank()) prevText else prevText + "\n\n" + text; Store.setDraft(id, text); attach.addAll(prevAttach); setPasted(prevPasted + pasted) }
                me.icall.klonidesk.toastErr(ctx, e, "Message pas parti : ")
            }
        }
    }

    fun sendDirectFromInput() {
        if (attach.isEmpty() && Regex("^/side(?:\\s+[\\s\\S]*)?$", RegexOption.IGNORE_CASE).matches(text.trim())) {
            send(text, false, true); return
        }
        // 14/12 : Codex app-server (turn/steer) et Claude injectent directement ; seul OpenCode interrompt proprement puis lance la file
        if (chat.working && isOc) {
            val v = withPasted(text); val imgs = attach.map { it.b64 }
            if (v.isEmpty() && imgs.isEmpty() && !clipsHere) return
            focusMgr.clearFocus(); kbd?.hide()
            val clips = Outbox.takeClips(id)
            val prevText = text; val prevAttach = attach.toList(); val prevPasted = pasted.toList()
            if (v.isNotEmpty()) Store.addSentPrompt(v)
            histPos = -1; text = ""; Store.setDraft(id, ""); attach.clear(); setPasted(emptyList())
            sending = true
            scope.launch {
                try {
                    chat.send(v, true, imgs, clips)
                    Sessions.op("/api/queue", id, JSONObject().put("op", "now"))
                } catch (e: Exception) {
                    text = prevText; Store.setDraft(id, prevText); attach.addAll(prevAttach); setPasted(prevPasted + pasted)
                    me.icall.klonidesk.toastErr(ctx, e, "Message pas parti : ")
                }
                sending = false
            }
        } else send(text, false, true)
    }

    val accounts by Sessions.accounts.collectAsState()
    LaunchedEffect(id, chat.working) { Sessions.refreshAccounts() }
    val quotaPill = remember(info0, accounts) { computeQuotaPill(info0, accounts) }
    val otherWaiting = remember(list, id) {
        list.filter { it.id != id && it.inNow && (it.status == "waiting" || (it.goLabel.isNotEmpty() && !it.busy)) }
            .sortedByDescending { it.status == "waiting" }
    }
    val cfg = androidx.compose.ui.platform.LocalConfiguration.current
    val isPhone = cfg.screenWidthDp < 600
    val narrow = cfg.screenWidthDp < 380
    var quickTrayOpen by remember(id) { mutableStateOf(false) }
    BackHandler(enabled = isPhone && quickTrayOpen) { quickTrayOpen = false }
    val tint = androidx.compose.ui.graphics.lerp(Kc.bg, modelColor(info0?.model ?: ""), 0.045f) // comme body[data-model] #main
    // 24/12 (ecran 480x640 du F21, ou telephone couche, clavier ouvert : la saisie passait SOUS le clavier, on ecrivait sans rien voir et sans bouton Envoyer) :
    // la saisie est mesuree d'abord, le reste se partage ce qui reste ; 0 = minuscule (une ligne d'en-tete, aucun accessoire), 1 = court, 2 = assez de place
    var room by remember { mutableIntStateOf(2) }
    val dens = androidx.compose.ui.platform.LocalDensity.current
    Box(Modifier.fillMaxSize().background(tint).imePadding().onSizeChanged { z -> val h = with(dens) { z.height.toDp() }; room = if (h < 230.dp) 0 else if (h < 420.dp) 1 else 2 }) {
    Column(Modifier.fillMaxSize()) {
        Column(Modifier.weight(1f).fillMaxWidth().clipToBounds()) { // tout sauf la saisie
        // --- barre du haut compacte (petit ecran M5S) : ligne 1 = menu + titre + actions ; ligne 2 pleine largeur = modele + statut + quota disponible ---
        Column(Modifier.fillMaxWidth().background(Kc.card)) {
            Row(Modifier.fillMaxWidth().padding(start = 2.dp, end = 4.dp, top = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(36.dp).clip(CircleShape).clickable(onClick = menu), contentAlignment = Alignment.Center) {
                    Icon(Icons.Default.Menu, "Sessions", tint = Kc.ink, modifier = Modifier.size(20.dp))
                }
                Text(info0?.title ?: "Session", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f).clickable(onClick = info).padding(horizontal = 4.dp, vertical = 6.dp))
                if (otherWaiting.isNotEmpty()) {
                    val wUrgent = otherWaiting.any { it.status == "waiting" }
                    val wc = if (wUrgent) Kc.err else Kc.ok
                    Row(
                        Modifier.padding(end = 3.dp).clip(RoundedCornerShape(999.dp))
                            .background(wc.copy(alpha = 0.14f))
                            .border(1.dp, wc.copy(alpha = 0.45f), RoundedCornerShape(999.dp))
                            .clickable { openSession(otherWaiting.first().id) }
                            .padding(horizontal = 6.dp, vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(3.dp)
                    ) {
                        Box(Modifier.size(6.dp).background(wc, CircleShape))
                        Text(otherWaiting.size.toString(), fontSize = 10.5.sp, fontWeight = FontWeight.ExtraBold, color = wc,
                            style = androidx.compose.ui.text.TextStyle(fontFeatureSettings = "tnum"))
                    }
                }
                if (chat.working) Box(Modifier.size(32.dp).clip(CircleShape).clickable { scope.launch { try { chat.interrupt() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } }, contentAlignment = Alignment.Center) {
                    Icon(Icons.Default.Stop, "Interrompre", tint = Kc.err, modifier = Modifier.size(19.dp))
                }
                Box(Modifier.size(34.dp).clip(CircleShape).clickable { sideOpen = true }, contentAlignment = Alignment.Center) {
                    Icon(Icons.Default.Forum, "Side Chat (/side)", tint = if (sideOpen || (info0?.sideN ?: 0) > 0) Kc.clay else Kc.mute, modifier = Modifier.size(18.dp))
                    if ((info0?.sideN ?: 0) > 0) {
                        Box(Modifier.align(Alignment.TopEnd).padding(top = 5.dp, end = 5.dp).size(6.dp).background(Kc.clay, CircleShape))
                    }
                }
                Box(Modifier.size(34.dp).clip(CircleShape).clickable(onClick = info), contentAlignment = Alignment.Center) {
                    Icon(Icons.Default.Info, "Infos", tint = Kc.mute, modifier = Modifier.size(19.dp))
                }
            }
            if (room > 0) Row(Modifier.fillMaxWidth().padding(start = 8.dp, end = 8.dp, bottom = 5.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                if (info0 != null) {
                    Box(Modifier.clip(RoundedCornerShape(6.dp)).clickable { tune = true }) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            ModelBadge(info0.model, info0.agy)
                            val mLbl = when (info0.mode) {
                                "bypassPermissions" -> "⚡"
                                "acceptEdits" -> "✎"
                                "auto" -> "◐"
                                "plan" -> "▤"
                                "default" -> "❓"
                                else -> ""
                            }
                            if (mLbl.isNotEmpty() && (info0.engine != "codex" || isAcp)) Text(" $mLbl", fontSize = 10.sp, color = Kc.mute)
                            Text(" ▾", fontSize = 10.sp, color = Kc.mute)
                        }
                    }
                    if (info0.busy && chat.online) Spinner(9) else Box(Modifier.size(7.dp).background(if (!chat.online) Kc.mute else statusColor(info0), CircleShape))
                }
                Text(when { chat.closed -> "session fermée"; Outbox.isLocal(id) -> "nouvelle session · s'ouvrira au retour du réseau"; !netOn -> "hors ligne · dernière version gardée"; !chat.online -> "connexion…"; chat.status.isNotEmpty() -> chat.status; info0 != null -> statusLabel(info0) + " · " + info0.folder; else -> "" },
                    fontSize = 11.sp, color = if (info0?.status == "waiting") Kc.err else Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f).clickable(onClick = info))
                if (quotaPill != null) {
                    val qc = when {
                        quotaPill.effRem <= 10 -> Kc.err
                        quotaPill.effRem <= 30 -> Kc.warn
                        else -> Kc.ok
                    }
                    val qBg = when {
                        quotaPill.effRem <= 10 -> Kc.errBg
                        quotaPill.effRem <= 30 -> Kc.warn.copy(alpha = 0.14f)
                        else -> Kc.ok.copy(alpha = 0.13f)
                    }
                    Row(Modifier.clip(RoundedCornerShape(999.dp)).background(qBg).border(0.75.dp, qc.copy(alpha = 0.35f), RoundedCornerShape(999.dp))
                        .clickable(onClick = info).padding(horizontal = 6.dp, vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Box(Modifier.size(width = 14.dp, height = 5.dp).clip(RoundedCornerShape(999.dp)).background(qc.copy(alpha = 0.22f))) {
                            Box(Modifier.fillMaxWidth((quotaPill.effRem / 100f).coerceIn(0f, 1f)).height(5.dp).clip(RoundedCornerShape(999.dp)).background(qc))
                        }
                        Text(quotaPill.text, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = qc, maxLines = 1,
                            style = androidx.compose.ui.text.TextStyle(fontFeatureSettings = "tnum"))
                    }
                }
            }
        }
        androidx.compose.material3.HorizontalDivider(color = Kc.line)
        // --- conversation ---
        Box(Modifier.weight(1f).fillMaxWidth().transformable(pinchState, canPan = { false })) {
            if (sizeHint > 0) Text("Texte " + size, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.align(Alignment.TopCenter).padding(top = 10.dp).zIndex(2f).clip(RoundedCornerShape(999.dp)).background(Kc.ink.copy(alpha = 0.82f)).padding(horizontal = 14.dp, vertical = 6.dp))
            if (!ready) CircularProgressIndicator(color = Kc.blue, modifier = Modifier.align(Alignment.Center))
            val onOpenFile: (String) -> Unit = remember(id, ctx) {
                { path: String ->
                    if (viewable(path)) viewFile = path
                    else { scope.launch { me.icall.klonidesk.Files.open(ctx, path) }; Unit }
                }
            }
            val onOpenUrl: (String) -> Unit = remember(ctx) { { u: String -> openWebUrl(ctx, u) } }
            val onReloadAcc: () -> Unit = remember(scope) { { scope.launch { Sessions.refreshAccounts(true) }; Unit } }
            LazyColumn(Modifier.fillMaxSize().alpha(if (ready) 1f else 0f), state = lazy, contentPadding = PaddingValues(horizontal = if (narrow) 6.dp else 12.dp, vertical = if (narrow) 8.dp else 12.dp), verticalArrangement = Arrangement.spacedBy(if (narrow) 5.dp else 7.dp)) {
                if (!chat.online && chat.failed && !chat.closed && (netOn || display.isEmpty())) item(key = "offline") {
                    // pas de reseau : le bandeau du haut le dit deja ; ici seulement si la conversation manque, ou si c'est le serveur qui ne repond pas
                    Text(if (display.isEmpty() && !netOn) "Cette conversation n'est pas encore sur ce téléphone. Tu peux quand même écrire ou dicter : ça partira au retour du réseau." else if (display.isEmpty()) "Aucune connexion au serveur : nouvel essai automatique…" else "Dernière version connue, reconnexion au serveur…",
                        color = if (netOn) Kc.err else Kc.ink, fontSize = 12.sp, modifier = Modifier.fillMaxWidth().background(Kc.claySoft, RoundedCornerShape(8.dp)).padding(horizontal = 10.dp, vertical = 6.dp))
                }
                if (chat.replaying && display.isEmpty() && !chat.failed && !chat.closed) item { Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Kc.blue) } }
                if (!chat.replaying && chat.items.isEmpty() && pend.isEmpty() && (chat.online || !chat.failed)) item { Text("Nouvelle conversation. Ecris ton premier message en bas.", color = Kc.mute, fontSize = 13.sp, modifier = Modifier.padding(16.dp)) }
                items(display, key = { it.key }, contentType = { r ->
                    when (r) {
                        is Row0.Tools -> "tools"
                        is Row0.Media -> "media"
                        is Row0.One -> r.it::class.simpleName
                    }
                }) { r -> Box(if (hitKey == r.key) Modifier.fillMaxWidth().background(Kc.claySoft, RoundedCornerShape(12.dp)) else Modifier) {
                    when (r) {
                        is Row0.Tools -> ToolGroup(r.list, id)
                        is Row0.Media -> MediaBlock(r.imgs, r.files)
                        is Row0.One -> when (val it = r.it) {
                            is Item.User -> UserBubble(it, size, id, info0?.engine == "codex", onOpenUrl, openSession)
                            is Item.Ai -> AiBlock(it, size, id, info0?.cwd.orEmpty(), onOpenFile) { q ->
                                sidePendingQuote = q.take(4000)
                                sidePendingSeq += 1L
                                sideOpen = true
                            }
                            is Item.Tool -> ToolLine(it, id)
                            is Item.Note -> if (it.lvl == "agmsg") {
                                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(10.dp)).padding(horizontal = 10.dp, vertical = 7.dp)) {
                                    Box(Modifier.width(3.dp).height(20.dp).background(Kc.clay, RoundedCornerShape(2.dp)))
                                    Spacer(Modifier.width(8.dp))
                                    Text(remember(it.text, Kc.dark) { inlineText(it.text, onOpenUrl) }, fontSize = 12.sp, lineHeight = 17.sp, color = Kc.ink, modifier = Modifier.weight(1f))
                                }
                            } else {
                                Text(remember(it.text, Kc.dark) { linkText(it.text, onOpenUrl) }, fontSize = 11.sp, color = when (it.lvl) { "err" -> Kc.err; "warn" -> Kc.warn; else -> Kc.mute }, modifier = Modifier.padding(horizontal = 6.dp))
                            }
                            is Item.Perm -> PermCard(it, chat, size)
                            is Item.Peer -> PeerCard(it, size, onOpenUrl)
                            is Item.Sep -> Unit
                            is Item.More -> TextButton(onClick = { chat.loadAll() }) { Text("↑ Afficher le debut de la conversation", fontSize = 12.sp) }
                            is Item.Quota -> QuotaCard(it, id, accounts, onReloadAcc, onSnoozed = back)
                        }
                    }
                } }
                if (chat.working && !chat.replaying && !chat.closed) item(key = "work") {
                    // 03/12 : depuis combien de temps (orange 1 min, rouge 3 min) et, apres 90 s, « peut-etre bloque ? » avec Interrompre
                    var nowMs by remember { mutableStateOf(System.currentTimeMillis()) }
                    LaunchedEffect(Unit) { while (true) { kotlinx.coroutines.delay(1000); nowMs = System.currentTimeMillis() } }
                    val since = me.icall.klonidesk.Sessions.workStart(id)
                    val secs = if (since > 0) ((nowMs - since) / 1000).toInt() else -1
                    // 08/12 : l'alerte « peut-etre bloque ? » mesure le SILENCE reel depuis le dernier evenement, pas la duree totale d'un tour actif
                    val silent = if (chat.lastActAt > 0L) ((nowMs - chat.lastActAt) / 1000).toInt().coerceAtLeast(0) else secs
                    val dur = if (secs < 0) "" else if (secs < 60) "$secs s" else "${secs / 60} min " + (secs % 60).toString().padStart(2, '0') + " s"
                    Column(Modifier.padding(6.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Spinner(12); Spacer(Modifier.width(8.dp))
                            Text((if (chat.status.startsWith("Outil")) chat.ai + " travaille" else chat.status.ifEmpty { chat.ai + " travaille…" }) + (if (dur.isNotEmpty()) " · $dur" else ""), fontSize = 12.sp, color = if (silent >= 180) Kc.err else if (silent >= 60) Kc.warn else Kc.mute)
                        }
                        if (silent >= 90) {
                            Text("Ça dure : peut-être bloqué ?", fontSize = 11.5.sp, color = Kc.warn, modifier = Modifier.padding(top = 2.dp))
                            Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (chat.items.any { x -> x is Item.Tool && !x.done && x.name == "Bash" })
                                    OutlinedButton(onClick = { scope.launch { try { me.icall.klonidesk.Sessions.op("/api/kill-tool", id) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } }, modifier = Modifier.weight(1f).height(36.dp), contentPadding = PaddingValues(horizontal = 8.dp)) { Text("Arrêter la commande", fontSize = 12.sp, maxLines = 1) }
                                OutlinedButton(onClick = { scope.launch { try { chat.interrupt() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } }, modifier = Modifier.weight(1f).height(36.dp), contentPadding = PaddingValues(horizontal = 8.dp)) { Text("Interrompre", fontSize = 12.sp, maxLines = 1) }
                            }
                        }
                    }
                }
                items(pend, key = { "op-" + it.id }) { o -> PendBubble(o, o.look, size, openSession) }
            }
            if (ready && !atEnd && n > 0) Box(
                Modifier.align(Alignment.BottomEnd).padding(end = 10.dp, bottom = 8.dp).size(34.dp).clip(CircleShape)
                    .background(Kc.card.copy(alpha = 0.92f)).border(1.dp, Kc.line, CircleShape)
                    .clickable { scope.launch { lazy.animateScrollToItem(n - 1, 1_000_000) } },
                contentAlignment = Alignment.Center
            ) { Icon(Icons.Default.KeyboardArrowDown, "En bas", tint = Kc.clay, modifier = Modifier.size(20.dp)) }
        }
        // --- agents au travail en direct (pastilles + fiche AgentViewSheet, AgentsView.kt) ---
        if (room > 0) AgentBar(chat.agents) { openAgentId = it.id }
        // --- file d'attente ---
        val q = info0?.queue ?: emptyList()
        if (room > 0 && q.isNotEmpty()) Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 3.dp).clip(RoundedCornerShape(12.dp)).background(Kc.card).border(1.dp, Kc.clay.copy(alpha = 0.4f), RoundedCornerShape(12.dp)).padding(horizontal = 10.dp, vertical = 6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Spinner(11, Kc.clay); Spacer(Modifier.width(6.dp))
                Text("${q.size} message${if (q.size > 1) "s" else ""} en attente de la fin du tour", fontSize = 11.sp, color = Kc.mute, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                Text("Envoyer maintenant", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Kc.clay,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).clickable {
                        scope.launch { try { Sessions.op("/api/queue", id, JSONObject().put("op", "now")) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } }
                    }.padding(horizontal = 10.dp, vertical = 4.dp))
            }
            for ((i, m) in q.withIndex()) Row(Modifier.padding(top = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(m, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f), color = Kc.ink)
                IconButton(onClick = { scope.launch { try { Sessions.op("/api/queue", id, JSONObject().put("op", "remove").put("index", i)) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } }, modifier = Modifier.size(26.dp)) { Icon(Icons.Default.Close, "Retirer", tint = Kc.mute, modifier = Modifier.size(15.dp)) }
            }
        }
        // session fermee ailleurs : a la place des boutons et de la saisie, un bandeau clair (18/11 : il etait en haut, hors de vue)
        if (chat.closed) {
            Row(Modifier.fillMaxWidth().padding(10.dp).clip(RoundedCornerShape(16.dp)).background(Kc.claySoft).padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Cette session a été fermée (sur un autre appareil).", color = Kc.ink, fontSize = 13.sp, modifier = Modifier.weight(1f))
                Text("Voir les sessions", color = androidx.compose.ui.graphics.Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.clay).clickable { menu() }.padding(horizontal = 14.dp, vertical = 8.dp))
            }
            return@Column
        }
        // --- reponses proposees par Claude / GO / choix numerotes 1-2-3 / Fermer (ligne dediee bien visible quand present) ---
        val hasGo = chat.goText.isNotEmpty() && !chat.working
        val effChoices = remember(chat.choices, nItems, chat.working, chat.replaying) {
            when {
                chat.working || chat.replaying -> emptyList()
                chat.choices.isNotEmpty() -> chat.choices.toList()
                else -> detectSuiteChoices(chat.items)
            }
        }
        val hasChoices = effChoices.isNotEmpty()
        val numChoices = remember(nItems, chat.working, chat.replaying, hasGo, hasChoices) {
            if (!chat.working && !chat.replaying && !hasGo && !hasChoices) detectNumberedChoices(chat.items) else emptyList()
        }
        val hasClose = chat.canClose && !chat.working && (info0?.bgN ?: 0) == 0
        if (room > 0 && (hasGo || hasChoices || numChoices.isNotEmpty() || hasClose)) {
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 8.dp, vertical = 3.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                if (hasGo) Text(chat.goLabel.ifBlank { "GO" }, fontSize = 13.sp, color = Color.White, fontWeight = FontWeight.ExtraBold,
                    modifier = Modifier.height(31.dp).clip(RoundedCornerShape(999.dp)).background(Kc.ok).clickable { val t = chat.goText; chat.clearFin(); send(t, false) }.padding(horizontal = 16.dp, vertical = 6.dp))
                if (hasChoices) {
                    effChoices.forEachIndexed { idx, c ->
                        val primary = idx == 0
                        Text(c, fontSize = 12.5.sp, color = if (primary) Color.White else Kc.clay, fontWeight = if (primary) FontWeight.Bold else FontWeight.SemiBold,
                            modifier = Modifier.height(31.dp).clip(RoundedCornerShape(999.dp))
                                .background(if (primary) Kc.clay else Kc.claySoft)
                                .border(1.dp, if (primary) Kc.clay else Kc.clay.copy(alpha = 0.35f), RoundedCornerShape(999.dp))
                                .clickable { chat.clearFin(); send(c, false) }.padding(horizontal = 13.dp, vertical = 6.dp))
                    }
                }
                if (numChoices.isNotEmpty()) {
                    for ((num, lbl) in numChoices) {
                        Text(if (narrow) num else lbl, fontSize = 12.5.sp, color = Kc.clay, fontWeight = FontWeight.Bold,
                            modifier = Modifier.height(31.dp).clip(RoundedCornerShape(999.dp))
                                .background(Kc.claySoft)
                                .border(1.dp, Kc.clay.copy(alpha = 0.38f), RoundedCornerShape(999.dp))
                                .clickable { chat.clearFin(); send(num, false) }.padding(horizontal = if (narrow) 14.dp else 11.dp, vertical = 6.dp))
                    }
                }
                if (hasClose) Button(onClick = { scope.launch { try { Sessions.op("/api/close", id); back() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } }, colors = ButtonDefaults.buttonColors(containerColor = Kc.ok), contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp), modifier = Modifier.height(30.dp)) { Text("Fermer la session", fontSize = 12.sp) }
            }
        }
        // --- commandes rapides : sur tablette = 2 lignes permanentes ; sur telephone/petit ecran = poignee discrete a tirer vers le haut (tiroir ~1/3 de l'ecran) ---
        if (room > 0 && (isPhone || display.isNotEmpty() && quick.isNotEmpty())) {
            if (isPhone) {
                var drag by remember { mutableStateOf(0f) }
                Box(Modifier.fillMaxWidth().height(18.dp)
                    .clickable { focusMgr.clearFocus(); kbd?.hide(); quickTrayOpen = !quickTrayOpen }
                    .pointerInput(Unit) {
                        detectVerticalDragGestures(onDragStart = { drag = 0f }, onDragEnd = { drag = 0f }, onDragCancel = { drag = 0f }) { _, dy ->
                            drag += dy
                            if (drag < -24f) { drag = 0f; focusMgr.clearFocus(); kbd?.hide(); quickTrayOpen = true }
                        }
                    },
                    contentAlignment = Alignment.Center) {
                    Box(Modifier.width(40.dp).height(4.dp).clip(RoundedCornerShape(2.dp)).background(Kc.line))
                }
            } else {
                val sortedQuick = quick.sortedBy { quickTheme(it.second).first }
                val splitAt = (sortedQuick.size + 1) / 2
                val qRows = listOf(sortedQuick.take(splitAt), sortedQuick.drop(splitAt)).filter { it.isNotEmpty() }
                Column(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 8.dp, vertical = 3.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    for (qRow in qRows) {
                        Row(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
                            var prevGroup = -1
                            for ((label, t) in qRow) {
                                val (grp, c) = quickTheme(t)
                                if (prevGroup != -1 && grp != prevGroup) Box(Modifier.padding(horizontal = 2.dp).size(width = 1.dp, height = 14.dp).background(Kc.line))
                                prevGroup = grp
                                Row(Modifier.height(36.dp).clip(RoundedCornerShape(999.dp)).background(Kc.card).border(1.dp, Kc.line.copy(alpha = 0.85f), RoundedCornerShape(999.dp)).clickable { chat.clearFin(); send(t, chat.working) }.padding(horizontal = 13.dp),
                                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                    Box(Modifier.size(6.dp).background(c.copy(alpha = 0.85f), CircleShape))
                                    Text(quickName(label, t), fontSize = 14.sp, color = Kc.ink.copy(alpha = 0.88f), fontWeight = FontWeight.Medium, maxLines = 1)
                                }
                            }
                        }
                    }
                }
            }
        }
        // --- images jointes ---
        if (upPct >= 0) Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
            Spinner(12, Kc.clay); Spacer(Modifier.width(8.dp))
            Text("Envoi de $upName… $upPct %", fontSize = 12.sp, color = Kc.ink, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        }
        if (attach.isNotEmpty()) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 8.dp, vertical = 2.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            attach.forEachIndexed { idx, a ->
                Box {
                    Image(
                        a.thumb.asImageBitmap(), null, contentScale = ContentScale.Crop,
                        modifier = Modifier.size(58.dp).clip(RoundedCornerShape(8.dp))
                            .background(Kc.code, RoundedCornerShape(8.dp))
                            .border(if (a.annotated) 1.5.dp else 1.dp, if (a.annotated) Kc.clay else Kc.line, RoundedCornerShape(8.dp))
                            .clickable { annotateIdx = idx },
                    )
                    Box(
                        Modifier.align(Alignment.BottomStart).padding(3.dp).size(18.dp)
                            .clip(CircleShape)
                            .background(if (a.annotated) Kc.clay else Color(0xCC12141A))
                            .clickable { annotateIdx = idx },
                        contentAlignment = Alignment.Center,
                    ) { Text("✎", color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold) }
                    Box(Modifier.align(Alignment.TopEnd).size(20.dp).background(Kc.ink, CircleShape).clickable { attach.remove(a) }, contentAlignment = Alignment.Center) { Icon(Icons.Default.Close, "Retirer", tint = Kc.bg, modifier = Modifier.size(14.dp)) }
                }
            }
        }
        if (dictMine && VoiceHub.deaf.isNotEmpty()) DeafRow(VoiceHub.deaf)
        if (pasted.isNotEmpty()) PastedRow(pasted, { setPasted(it) }) { text = if (text.isBlank()) it else text.trimEnd() + "\n\n" + it; Store.setDraft(id, text) }
        if (annotateIdx in attach.indices) {
            val target = attach[annotateIdx]
            val srcBmp = remember(target) {
                target.full ?: try {
                    val bytes = android.util.Base64.decode(target.b64, android.util.Base64.DEFAULT)
                    android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                } catch (_: Exception) { null }
            }
            if (srcBmp != null) {
                ImageAnnotatorDialog(
                    source = srcBmp,
                    initialMarks = target.marks,
                    onDismiss = { annotateIdx = -1 },
                    onApply = { edited, savedMarks ->
                        val hasMarks = savedMarks.isNotEmpty()
                        val idx0 = annotateIdx
                        annotateIdx = -1
                        if (idx0 in attach.indices) {
                            scope.launch(Dispatchers.IO) {
                                val out = java.io.ByteArrayOutputStream()
                                edited.compress(Bitmap.CompressFormat.JPEG, 88, out)
                                val b64 = android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP)
                                val t = 160f / maxOf(edited.width, edited.height)
                                val th = Bitmap.createScaledBitmap(edited, maxOf(1, (edited.width * t).toInt()), maxOf(1, (edited.height * t).toInt()), true)
                                withContext(Dispatchers.Main) {
                                    if (idx0 in attach.indices) attach[idx0] = Attach(th, b64, full = srcBmp, annotated = hasMarks, marks = savedMarks)
                                    Toast.makeText(ctx, if (hasMarks) "Image annotée prête" else "Annotations retirées", Toast.LENGTH_SHORT).show()
                                }
                            }
                        }
                    },
                )
            } else {
                annotateIdx = -1
            }
        }
        // --- commandes « / » (25/11, « taper un skill avec slash et ca autocomplete ») : liste sous les doigts des le « / »,
        // debut du nom d'abord, puis debut d'un mot, n'importe ou, la description ; un appui pose « /nom » dans la saisie
        val slashHits = remember(text, chat.slash) { slashMatches(text, chat.slash) }
        if (slashHits.isNotEmpty()) androidx.compose.foundation.lazy.LazyColumn(Modifier.fillMaxWidth().heightIn(max = if (room < 2) 130.dp else 260.dp).padding(horizontal = 10.dp, vertical = 2.dp)
            .shadow(4.dp, RoundedCornerShape(16.dp)).clip(RoundedCornerShape(16.dp)).background(Kc.card).border(1.dp, Kc.line.copy(alpha = 0.7f), RoundedCornerShape(16.dp))) {
            items(slashHits.size, key = { slashHits[it].n }) { i ->
                val c = slashHits[i]
                Column(Modifier.fillMaxWidth().clickable { text = "/" + c.n + " "; Store.setDraft(id, text) }.padding(horizontal = 14.dp, vertical = 8.dp)) {
                    Text("/" + c.n, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = if (c.term) Kc.mute else Kc.clay, fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace,
                        textDecoration = if (c.term) androidx.compose.ui.text.style.TextDecoration.LineThrough else null)
                    val d = if (c.term) "Seulement dans le terminal" else c.d
                    if (d.isNotBlank()) Text(d, fontSize = 12.sp, color = Kc.mute, maxLines = 2, overflow = TextOverflow.Ellipsis, style = androidx.compose.ui.text.TextStyle(textDirection = dirOf(d)))
                }
                if (i < slashHits.size - 1) Box(Modifier.fillMaxWidth().padding(horizontal = 14.dp).height(1.dp).background(Kc.line.copy(alpha = 0.5f)))
            }
        }
        // --- barre de rappel d'anciens prompts (13/12 : visible au focus ou en cours de navigation Vol +/- / fleches) ---
        if (room > 0 && !dictating && historyList.isNotEmpty() && (inputFocused || histPos >= 0)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 2.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (histPos >= 0) {
                    val idxFromNewest = historyList.size - histPos
                    Text("‹ Préc.", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (histPos > 0) Kc.ink else Kc.mute,
                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(999.dp))
                            .clickable(enabled = histPos > 0) { stepHistory(-1) }.padding(horizontal = 9.dp, vertical = 3.dp))
                    Text("$idxFromNewest / ${historyList.size}", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Kc.clay,
                        style = androidx.compose.ui.text.TextStyle(fontFeatureSettings = "tnum"))
                    Text("Suiv. ›", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink,
                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(999.dp))
                            .clickable { stepHistory(1) }.padding(horizontal = 9.dp, vertical = 3.dp))
                    Spacer(Modifier.weight(1f))
                    Text("Liste", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = Kc.clay,
                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.claySoft)
                            .clickable { showPromptSheet = true }.padding(horizontal = 9.dp, vertical = 3.dp))
                    Text("✕", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Kc.mute,
                        modifier = Modifier.clip(CircleShape).background(Kc.code)
                            .clickable { histPos = -1; text = histDraftBackup; Store.setDraft(id, text) }.padding(horizontal = 7.dp, vertical = 3.dp))
                } else {
                    Row(Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.card).border(1.dp, Kc.line.copy(alpha = 0.85f), RoundedCornerShape(999.dp))
                        .clickable { stepHistory(-1) }.padding(horizontal = 9.dp, vertical = 3.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Icon(Icons.Default.History, null, tint = Kc.clay, modifier = Modifier.size(13.dp))
                        Text("Ancien prompt", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink)
                    }
                    Text("Liste (${historyList.size})", fontSize = 11.sp, fontWeight = FontWeight.Medium, color = Kc.mute,
                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.card).border(1.dp, Kc.line.copy(alpha = 0.7f), RoundedCornerShape(999.dp))
                            .clickable { showPromptSheet = true }.padding(horizontal = 9.dp, vertical = 3.dp))
                    Spacer(Modifier.weight(1f))
                    Text("Vol +/−", fontSize = 10.sp, color = Kc.mute.copy(alpha = 0.8f))
                }
            }
        }
        }
        if (chat.closed) return@Column
        // --- saisie (14/12 : optimisee petit ecran M5S — 1 ligne = boutons gauche/droite ; >= 2 lignes = tous les boutons a droite, 0 marge blanche a gauche ;
        //     en cours de tour = 2 boutons File + Direct ; en dictee = bouton Stop integre, plus de bandeau au-dessus ni de ligne en dessous) ---
        val activeInput = inputFocused || text.isNotEmpty() || dictating
        val needDualSend = chat.working && !canInject
        val hasContent = text.isNotBlank() || attach.isNotEmpty() || pasted.isNotEmpty() || clipsHere
        // 17/12 + 21/12 : clavier physique :
        //  - MILIEU (DPAD_CENTER) = envoyer la dictee ou le texte ecrit
        //  - HAUT (DPAD_UP) = si dictee -> couper et envoyer ; si texte deja ecrit (meme au clavier virtuel) -> envoyer comme Entree ; sinon -> demarrer la dictee
        //  - chatOwner evite qu'un ancien ChatScreen nettoie les handlers du nouveau (fix double appui)
        androidx.compose.runtime.SideEffect {
            PromptNav.chatOwner = id
            PromptNav.editingText = !sideOpen && inputFocused && text.isNotEmpty()
            PromptNav.onCenter = {
                if (sideOpen) false
                else if (dictating) { VoiceHub.stopAndSend(false); true }
                else if (!sending && !finishing && hasContent) { if (needDualSend) sendDirectFromInput() else send(text, false, true); true }
                else false
            }
            PromptNav.onUp = {
                if (sideOpen) false
                else if (dictating) { VoiceHub.stopAndSend(false); true }
                else if (!sending && !finishing && hasContent) { if (needDualSend) sendDirectFromInput() else send(text, false, true); true }
                else if (!sending && !finishing) { startDict(); true }
                else false
            }
        }
        PendingClips(id, Modifier.padding(horizontal = 10.dp))
        var singleLineFieldW by remember(id) { mutableIntStateOf(0) }
        var multiline by remember(id) { mutableStateOf(text.contains('\n')) }
        var visualLines by remember(id) { mutableIntStateOf(1) }
        LaunchedEffect(text.isEmpty()) {
            if (text.isEmpty()) { multiline = false; visualLines = 1 }
        }
        var attachMenu by remember { mutableStateOf(false) }

        @Composable fun AttachBtn(btnSize: Dp, iconSize: Dp, showMicInMenu: Boolean = false) {
            Box {
                Box(Modifier.size(btnSize).clip(CircleShape).clickable { attachMenu = true }, contentAlignment = Alignment.Center) {
                    Icon(Icons.Default.AddPhotoAlternate, "Joindre", tint = Kc.mute, modifier = Modifier.size(iconSize))
                }
                androidx.compose.material3.DropdownMenu(expanded = attachMenu, onDismissRequest = { attachMenu = false }) {
                    androidx.compose.material3.DropdownMenuItem(text = { Text("Image") }, onClick = { attachMenu = false; pick.launch("image/*") })
                    androidx.compose.material3.DropdownMenuItem(text = { Text("Fichier (PDF, document...)") }, onClick = { attachMenu = false; pickFile.launch("*/*") })
                    if (showMicInMenu) androidx.compose.material3.DropdownMenuItem(text = { Text("Continuer en dictant") }, onClick = { attachMenu = false; startDict() })
                    if (historyList.isNotEmpty()) androidx.compose.material3.DropdownMenuItem(text = { Text("Anciens prompts (Vol +/−)") }, onClick = { attachMenu = false; showPromptSheet = true })
                }
            }
        }
        @Composable fun StopDictBtn(btnSize: Dp, iconSize: Dp) {
            Box(Modifier.size(btnSize).clip(CircleShape).background(Kc.errBg).border(1.dp, Kc.err.copy(alpha = 0.65f), CircleShape)
                .clickable { VoiceHub.stopAndKeep() }, contentAlignment = Alignment.Center) {
                Icon(Icons.Default.Stop, "Arrêter la dictée (garder le texte)", tint = Kc.err, modifier = Modifier.size(iconSize))
            }
        }
        @Composable fun QueueBtn(btnSize: Dp, iconSize: Dp, onClick: () -> Unit) {
            Box(Modifier.size(btnSize).clip(CircleShape).background(Kc.claySoft).border(1.dp, Kc.clay.copy(alpha = 0.55f), CircleShape)
                .clickable(onClick = onClick), contentAlignment = Alignment.Center) {
                Icon(Icons.Default.Schedule, "Mettre dans la file d'attente", tint = Kc.clay, modifier = Modifier.size(iconSize))
            }
        }
        @Composable fun DirectSendBtn(btnSize: Dp, iconSize: Dp, desc: String, onClick: () -> Unit) {
            Box(Modifier.size(btnSize).clip(CircleShape).background(Kc.clay).clickable(onClick = onClick), contentAlignment = Alignment.Center) {
                Icon(Icons.AutoMirrored.Filled.Send, desc, tint = Color.White, modifier = Modifier.size(iconSize))
            }
        }
        @Composable fun MicBtn(btnSize: Dp, iconSize: Dp, desc: String) {
            Box(Modifier.size(btnSize).clip(CircleShape).clickable(onClick = startDict), contentAlignment = Alignment.Center) {
                Icon(Icons.Default.Mic, desc, tint = Kc.clay, modifier = Modifier.size(iconSize))
            }
        }

        val dictColor = if (dictState.startsWith("Écoute") || dictState.isEmpty()) Kc.err else Kc.warn
        val corner = if (narrow) 20.dp else 22.dp
        val borderW = if (dictating) 1.75.dp else if (activeInput) 1.5.dp else 1.dp
        val borderC = when {
            dictating -> dictColor
            activeInput -> Kc.clay.copy(alpha = 0.65f)
            else -> Kc.line.copy(alpha = 0.75f)
        }
        val showMicInWorking1Line = !narrow
        val showMicInWorkingMulti = visualLines >= 4

        var inputUpDrag by remember { mutableStateOf(0f) }
        Row(
            Modifier.fillMaxWidth()
                .pointerInput(isPhone, multiline) {
                    if (isPhone && !multiline) {
                        detectVerticalDragGestures(onDragStart = { inputUpDrag = 0f }, onDragEnd = { inputUpDrag = 0f }, onDragCancel = { inputUpDrag = 0f }) { _, dy ->
                            inputUpDrag += dy
                            if (inputUpDrag < -32f) { inputUpDrag = 0f; focusMgr.clearFocus(); kbd?.hide(); quickTrayOpen = true }
                        }
                    }
                }
                .padding(start = if (narrow) 6.dp else 10.dp, end = if (narrow) 6.dp else 10.dp, top = 3.dp, bottom = if (narrow) 6.dp else 8.dp)
                .shadow(if (activeInput) 8.dp else 4.dp, RoundedCornerShape(corner), ambientColor = Kc.ink.copy(alpha = 0.14f), spotColor = Kc.ink.copy(alpha = 0.14f))
                .clip(RoundedCornerShape(corner)).background(Kc.card)
                .border(borderW, borderC, RoundedCornerShape(corner)),
            verticalAlignment = if (multiline) Alignment.Bottom else Alignment.CenterVertically
        ) {
            // Gauche : present uniquement sur 1 ligne (0 blanc a gauche des 2 lignes)
            if (!multiline) {
                Box(Modifier.padding(start = 4.dp, end = 2.dp)) {
                    if (dictating) StopDictBtn(34.dp, 17.dp)
                    else AttachBtn(36.dp, 20.dp, showMicInMenu = needDualSend && hasContent && !showMicInWorking1Line)
                }
            }
            // 25/11 (« quand je dicte, au bout de quelques lignes le texte disparait, je dois faire defiler ») : curseur a la fin
            var tfv by remember(id) { mutableStateOf(androidx.compose.ui.text.input.TextFieldValue(text, androidx.compose.ui.text.TextRange(text.length))) }
            if (tfv.text != text) tfv = androidx.compose.ui.text.input.TextFieldValue(text, androidx.compose.ui.text.TextRange(text.length))
            androidx.compose.foundation.text.BasicTextField(
                value = tfv,
                onValueChange = { v ->
                    val cut = if (v.text.length - text.length >= PASTE_FOLD) foldPaste(text, v.text) else null
                    val it = if (cut == null) v else { setPasted(pasted + cut.second); androidx.compose.ui.text.input.TextFieldValue(cut.first, androidx.compose.ui.text.TextRange(minOf(v.selection.start, cut.first.length))) }
                    tfv = it; if (it.text != text) { histPos = -1; text = it.text; Store.setDraft(id, it.text); VoiceHub.syncManualEdit(id, it.text) } },
                modifier = Modifier.weight(1f)
                    .align(if (multiline) Alignment.Top else Alignment.CenterVertically)
                    .heightIn(min = 42.dp, max = if (room == 0) 84.dp else if (dictating) 220.dp else 160.dp)
                    .padding(start = if (multiline) 12.dp else 2.dp, end = 4.dp, top = 10.dp, bottom = 10.dp)
                    .onFocusChanged { inputFocused = it.isFocused }
                    .onPreviewKeyEvent { e ->
                        if (e.type == androidx.compose.ui.input.key.KeyEventType.KeyDown) {
                            if (e.isCtrlPressed &&
                                (e.key == androidx.compose.ui.input.key.Key.Enter || e.key == androidx.compose.ui.input.key.Key.NumPadEnter) &&
                                (text.isNotBlank() || attach.isNotEmpty() || pasted.isNotEmpty())) {
                                send(text, chat.working && !canInject, true)
                                val ordered = if (list.any { it.id == id && it.chantier.isNotEmpty() }) chantiersInOrder(list).map { it.id } else Sessions.orderedActiveIds.ifEmpty { list.filter { it.inNow }.map { it.id } }
                                val pos = ordered.indexOf(id)
                                val ring = if (pos >= 0) ordered.drop(pos + 1) + ordered.take(pos) else ordered.filter { it != id }
                                val byId = list.associateBy { it.id }
                                val cand = ring.mapNotNull { byId[it] }.filter { !it.later }
                                val next = cand.firstOrNull { it.status == "waiting" || it.goLabel.isNotEmpty() || it.unread || it.canClose }
                                    ?: cand.firstOrNull { !it.busy }
                                if (next != null) {
                                    openSession(next.id)
                                    Toast.makeText(ctx, "→ " + next.title, Toast.LENGTH_SHORT).show()
                                }
                                true
                            } else if (!e.isCtrlPressed && e.key == androidx.compose.ui.input.key.Key.DirectionDown && histPos >= 0) {
                                stepHistory(1)
                            } else false
                        } else false
                    },
                textStyle = androidx.compose.ui.text.TextStyle(fontSize = 15.sp, color = Kc.ink, textDirection = dirOf(text)),
                cursorBrush = androidx.compose.ui.graphics.SolidColor(if (dictating) dictColor else Kc.clay),
                onTextLayout = { layout ->
                    visualLines = layout.lineCount
                    if (!multiline) {
                        if (layout.size.width > 0) singleLineFieldW = layout.size.width
                        if (layout.lineCount >= 2 || text.contains('\n')) multiline = true
                    } else if (text.isEmpty()) {
                        multiline = false
                    } else if (!text.contains('\n') && layout.lineCount == 1) {
                        val lineW = kotlin.math.abs(layout.getLineRight(0) - layout.getLineLeft(0))
                        val thresh = if (singleLineFieldW > 0) singleLineFieldW - 16f else layout.size.width * 0.55f
                        if (lineW < thresh) multiline = false
                    }
                },
                decorationBox = { inner ->
                    Box(contentAlignment = if (multiline) Alignment.TopStart else Alignment.CenterStart) {
                        if (text.isEmpty()) Text(
                            when {
                                dictating -> "● " + dictState.ifEmpty { "Écoute…" }
                                finishing -> dictState.ifEmpty { "Finalisation…" }
                                chat.working && isAgy -> "Envoyer à Google en cours de route\u2026"
                                else -> "Écrire à ${chat.ai}\u2026"
                            },
                            fontSize = 15.sp,
                            color = if (dictating) dictColor else if (finishing) Kc.clay else Kc.mute,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        inner()
                    }
                }
            )
            // Droite : sur 1 ligne = Rangee horizontale compacte ; >= 2 lignes = Colonne verticale fine avec TOUS les boutons
            if (!multiline) {
                Row(Modifier.padding(end = 5.dp, top = 4.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    when {
                        dictating && needDualSend -> {
                            QueueBtn(32.dp, 16.dp) { VoiceHub.stopAndSend(true) }
                            DirectSendBtn(34.dp, 17.dp, "Envoyer la dictée directement") { VoiceHub.stopAndSend(false) }
                        }
                        dictating -> {
                            DirectSendBtn(34.dp, 17.dp, "Envoyer la dictée") { VoiceHub.stopAndSend(false) }
                        }
                        sending || finishing -> {
                            Box(Modifier.size(36.dp), contentAlignment = Alignment.Center) { Spinner(18, Kc.clay) }
                        }
                        !hasContent -> {
                            MicBtn(36.dp, 21.dp, "Dicter")
                        }
                        needDualSend -> {
                            if (showMicInWorking1Line) MicBtn(32.dp, 19.dp, "Continuer en dictant")
                            QueueBtn(32.dp, 16.dp) { send(text, true, true) }
                            DirectSendBtn(34.dp, 17.dp, "Envoyer directement") { sendDirectFromInput() }
                        }
                        else -> {
                            MicBtn(32.dp, 19.dp, "Continuer en dictant")
                            DirectSendBtn(34.dp, 17.dp, "Envoyer") { send(text, false, true) }
                        }
                    }
                }
            } else {
                Column(Modifier.padding(end = 5.dp, top = 5.dp, bottom = 5.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    when {
                        dictating && needDualSend -> {
                            StopDictBtn(28.dp, 15.dp)
                            QueueBtn(30.dp, 16.dp) { VoiceHub.stopAndSend(true) }
                            DirectSendBtn(32.dp, 16.dp, "Envoyer la dictée directement") { VoiceHub.stopAndSend(false) }
                        }
                        dictating -> {
                            StopDictBtn(30.dp, 16.dp)
                            DirectSendBtn(34.dp, 17.dp, "Envoyer la dictée") { VoiceHub.stopAndSend(false) }
                        }
                        sending || finishing -> {
                            Box(Modifier.size(34.dp), contentAlignment = Alignment.Center) { Spinner(18, Kc.clay) }
                        }
                        !hasContent -> {
                            AttachBtn(28.dp, 18.dp)
                            MicBtn(34.dp, 20.dp, "Dicter")
                        }
                        needDualSend -> {
                            AttachBtn(26.dp, 17.dp, showMicInMenu = !showMicInWorkingMulti)
                            if (showMicInWorkingMulti) MicBtn(26.dp, 17.dp, "Continuer en dictant")
                            QueueBtn(30.dp, 16.dp) { send(text, true, true) }
                            DirectSendBtn(32.dp, 16.dp, "Envoyer directement") { sendDirectFromInput() }
                        }
                        else -> {
                            AttachBtn(28.dp, 18.dp)
                            MicBtn(28.dp, 18.dp, "Continuer en dictant")
                            DirectSendBtn(34.dp, 17.dp, "Envoyer") { send(text, false, true) }
                        }
                    }
                }
            }
        }
    }
    // --- tiroir coulissant des commandes rapides (~1/3 du bas de l'ecran, telephone/petit ecran uniquement, 14/12) ---
    val showQuickTray = isPhone && quickTrayOpen && !chat.closed
    AnimatedVisibility(visible = showQuickTray, enter = fadeIn(tween(160)), exit = fadeOut(tween(140))) {
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.24f))
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { quickTrayOpen = false })
    }
    AnimatedVisibility(
        visible = showQuickTray,
        modifier = Modifier.align(Alignment.BottomCenter),
        enter = slideInVertically(tween(200)) { it },
        exit = slideOutVertically(tween(160)) { it }
    ) {
        val sortedQuick = remember(quick.size) { quick.sortedBy { quickTheme(it.second).first } }
        val maxTrayH = (cfg.screenHeightDp * 0.36f).coerceIn(145f, 260f).dp
        var closeDrag by remember { mutableStateOf(0f) }
        Column(
            Modifier.fillMaxWidth()
                .shadow(14.dp, RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp))
                .clip(RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp))
                .background(Kc.card)
                .border(1.dp, Kc.line.copy(alpha = 0.8f), RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp))
        ) {
            Column(
                Modifier.fillMaxWidth()
                    .pointerInput(Unit) {
                        detectVerticalDragGestures(onDragStart = { closeDrag = 0f }, onDragEnd = { closeDrag = 0f }, onDragCancel = { closeDrag = 0f }) { _, dy ->
                            closeDrag += dy
                            if (closeDrag > 26f) { closeDrag = 0f; quickTrayOpen = false }
                        }
                    }
                    .padding(top = 7.dp, bottom = 5.dp, start = 12.dp, end = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Box(Modifier.width(38.dp).height(4.dp).clip(RoundedCornerShape(2.dp)).background(Kc.line).clickable { quickTrayOpen = false })
                if (info0 != null) SessionQuickRow(info0, Modifier.padding(top = 8.dp, bottom = 4.dp, end = 4.dp), done = { quickTrayOpen = false }, leave = back)
                if (quick.isNotEmpty()) Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Commandes rapides", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.weight(1f))
                    Box(Modifier.size(26.dp).clip(CircleShape).clickable { quickTrayOpen = false }, contentAlignment = Alignment.Center) {
                        Icon(Icons.Default.Close, "Fermer", tint = Kc.mute, modifier = Modifier.size(16.dp))
                    }
                }
            }
            androidx.compose.foundation.layout.FlowRow(
                Modifier.fillMaxWidth().heightIn(max = maxTrayH).verticalScroll(rememberScrollState()).padding(start = 10.dp, end = 10.dp, top = 2.dp, bottom = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                for ((label, t) in sortedQuick) {
                    val (_, c) = quickTheme(t)
                    Row(
                        Modifier.height(40.dp).clip(RoundedCornerShape(999.dp))
                            .background(Kc.bg)
                            .border(1.dp, Kc.line.copy(alpha = 0.85f), RoundedCornerShape(999.dp))
                            .clickable { quickTrayOpen = false; chat.clearFin(); send(t, chat.working) }
                            .padding(horizontal = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(5.dp)
                    ) {
                        Box(Modifier.size(6.dp).background(c.copy(alpha = 0.9f), CircleShape))
                        Text(quickName(label, t), fontSize = 14.5.sp, color = Kc.ink, fontWeight = FontWeight.Medium, maxLines = 1)
                    }
                }
            }
        }
    }
    if (sideOpen) {
        SideChatOverlay(
            sessionId = id,
            sessionTitle = info0?.title ?: "Session",
            textSize = size,
            initialAskSeq = sidePendingSeq,
            initialAsk = sidePendingAsk,
            initialQuote = sidePendingQuote,
            onConsumeInitialAsk = { sidePendingAsk = "" },
            onConsumeInitialQuote = { sidePendingQuote = "" },
            onInsert = { add ->
                text = if (text.isBlank()) add else text.trimEnd() + "\n\n" + add
                Store.setDraft(id, text)
                sideOpen = false
                Toast.makeText(ctx, "Inséré dans la saisie", Toast.LENGTH_SHORT).show()
            },
            onClose = { sideOpen = false },
        )
    }
    }
    openAgentId?.let { aid -> chat.agents.firstOrNull { it.id == aid }?.let { AgentViewSheet(it, sessionId = id) { openAgentId = null } } }
    if (showPromptSheet) PromptHistorySheet(historyList.reversed(), onPick = { chosen ->
        histPos = -1; text = chosen; Store.setDraft(id, chosen); showPromptSheet = false
    }, onDismiss = { showPromptSheet = false })
}

@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
private fun PromptHistorySheet(prompts: List<String>, onPick: (String) -> Unit, onDismiss: () -> Unit) {
    val sheetState = androidx.compose.material3.rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var q by remember { mutableStateOf("") }
    val filtered = remember(prompts, q) {
        val qq = q.trim()
        if (qq.isEmpty()) prompts else prompts.filter { it.contains(qq, ignoreCase = true) }
    }
    androidx.compose.material3.ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, containerColor = Kc.card) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.History, null, tint = Kc.clay, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text("Anciens prompts", fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, modifier = Modifier.weight(1f))
                Text("Vol +/− dans la saisie", fontSize = 11.sp, color = Kc.mute)
            }
            OutlinedTextField(
                value = q,
                onValueChange = { q = it },
                singleLine = true,
                placeholder = { Text("Filtrer tes prompts…", fontSize = 13.sp) },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(12.dp),
            )
            if (filtered.isEmpty()) {
                Box(Modifier.fillMaxWidth().padding(vertical = 24.dp), contentAlignment = Alignment.Center) {
                    Text("Aucun prompt trouvé.", fontSize = 13.sp, color = Kc.mute)
                }
            } else {
                LazyColumn(Modifier.fillMaxWidth().heightIn(max = 420.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(filtered.size, key = { it }) { idx ->
                        val p = filtered[idx]
                        Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.bg).border(1.dp, Kc.line.copy(alpha = 0.65f), RoundedCornerShape(12.dp))
                            .clickable { onPick(p) }.padding(horizontal = 12.dp, vertical = 9.dp)) {
                            Text(p, fontSize = 13.sp, lineHeight = 18.sp, color = Kc.ink, maxLines = 3, overflow = TextOverflow.Ellipsis,
                                style = androidx.compose.ui.text.TextStyle(textDirection = dirOf(p)))
                        }
                    }
                }
            }
        }
    }
}

/** commandes « / » qui correspondent a la saisie (meme regle que la page, 29-demandes-de-permission-comme.js) */
internal fun slashMatches(text: String, all: List<me.icall.klonidesk.Slash>): List<me.icall.klonidesk.Slash> {
    if (all.isEmpty() || !Regex("^/[\\w:-]*$").matches(text)) return emptyList()
    val q = text.substring(1).lowercase()
    fun rank(c: me.icall.klonidesk.Slash): Int { val l = c.n.lowercase(); return when {
        l.startsWith(q) -> 0; l.split('-', ':', '_').any { it.startsWith(q) } -> 1; l.contains(q) -> 2
        q.isNotEmpty() && c.d.lowercase().contains(q) -> 3; else -> 9 } }
    return all.map { rank(it) to it }.filter { it.first < 9 }.sortedWith(compareBy({ it.first }, { it.second.n })).map { it.second }.take(40)
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun UserBubble(it: Item.User, size: Int, sid: String, forkable: Boolean, onUrl: (String) -> Unit, openSession: (String) -> Unit) {
    val ctx = LocalContext.current
    val hasUrl = remember(it.text) { containsUrl(it.text) }
    Column(Modifier.fillMaxWidth()) {
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
        Column(Modifier.padding(start = 44.dp, top = 6.dp).clip(RoundedCornerShape(14.dp, 14.dp, 4.dp, 14.dp)).background(Kc.user)
            .combinedClickable(onClick = { if (!hasUrl) copy(ctx, it.text) }, onLongClick = { copy(ctx, it.text) })
            .padding(horizontal = 13.dp, vertical = 9.dp)) {
            if (it.imgs.isNotEmpty()) Thumbs(it.imgs, 110, Modifier.padding(bottom = 6.dp)) // images envoyees : vraies vignettes (24/11)
            else if (it.nimg > 0) Text("🖼 " + it.nimg + " image(s)", fontSize = 11.sp, color = Kc.mute)
            // long message : 3 lignes puis « Afficher tout » (comme sur PC) ; si lien present, appui = ouvrir lien, appui long = copier
            var full by remember(it.text) { mutableStateOf(false) }
            var over by remember(it.text) { mutableStateOf(false) }
            val ann = remember(it.text, full, Kc.dark) { linkText(if (full) it.text else it.text.take(4000), onUrl) }
            if (it.text.isNotBlank()) Text(ann, fontSize = size.sp, lineHeight = (size * 1.4).sp, color = Kc.userInk, style = androidx.compose.ui.text.TextStyle(textDirection = dirOf(it.text)),
                maxLines = if (full) Int.MAX_VALUE else 3, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                onTextLayout = { r -> if (!full && r.hasVisualOverflow) over = true })
            if (over) Text(if (full) "Réduire ▴" else "Afficher tout ▾", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Kc.clay,
                modifier = Modifier.padding(top = 4.dp).clip(RoundedCornerShape(999.dp)).clickable { full = !full }.padding(horizontal = 6.dp, vertical = 3.dp))
        }
    }
    // heure d'envoi sous la bulle (23/11, comme la page) : « 19:42 », « hier 19:42 », « 21/11 19:42 »
    val tm = remember(it.ts) { msgTime(it.ts) }
    Row(Modifier.fillMaxWidth().padding(top = 2.dp, end = 4.dp), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
        if (forkable) { if (it.ts > 0 && !it.key.startsWith("local-")) ForkLink(it, sid, openSession) } else if (it.uuid.isNotEmpty()) RewindLink(it.uuid, sid) // fichiers sauvegardes : Claude seulement
        if (tm.isNotEmpty()) Text(tm, fontSize = 10.5.sp, color = Kc.mute.copy(alpha = 0.8f))
    }
    }
}

private const val PASTE_FOLD = 2000
private val ACCENTS = Regex("\\p{M}+")
/** minuscules, sans accents, espaces simples : meme regle que la recherche du serveur */
internal fun plain(t: String): String = ACCENTS.replace(java.text.Normalizer.normalize(t, java.text.Normalizer.Form.NFD), "").lowercase().replace('\u00a0', ' ').replace('\n', ' ')
/** Le morceau ajoute d'un coup entre deux etats de la saisie : (ce qui reste dans la saisie, le collage) */
internal fun foldPaste(old: String, new: String): Pair<String, String> {
    val p = old.commonPrefixWith(new).length
    val s = old.substring(p).commonSuffixWith(new.substring(p)).length
    return (new.substring(0, p) + new.substring(new.length - s)) to new.substring(p, new.length - s)
}

/** Collages replies : une pastille chacun ; appui = apercu, retirer, ou remettre dans la saisie pour le corriger */
@Composable
private fun PastedRow(l: List<String>, set: (List<String>) -> Unit, unfold: (String) -> Unit) {
    var open by remember { mutableIntStateOf(-1) }
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 10.dp, vertical = 3.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        l.forEachIndexed { i, t ->
            val head = remember(t) { t.take(200).replace(Regex("\\s+"), " ").trim().take(14) }
            val n = remember(t) { String.format(java.util.Locale.FRANCE, "%,d", t.length) }
            Row(Modifier.clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).border(1.dp, Kc.clay.copy(alpha = 0.45f), RoundedCornerShape(999.dp)).clickable { open = i }.padding(start = 11.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("📋 \u2068$head…\u2069", fontSize = 12.5.sp, color = Kc.ink, maxLines = 1)
                Text("  $n car.", fontSize = 11.5.sp, color = Kc.mute, maxLines = 1)
                Box(Modifier.size(32.dp).clip(CircleShape).clickable { set(l.filterIndexed { k, _ -> k != i }) }, contentAlignment = Alignment.Center) { Icon(Icons.Default.Close, "Retirer le collage", tint = Kc.mute, modifier = Modifier.size(15.dp)) }
            }
        }
    }
    val t = l.getOrNull(open) ?: return
    AlertDialog(onDismissRequest = { open = -1 }, containerColor = Kc.card, title = { Text("Texte collé", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Kc.ink) },
        text = { Text(if (t.length > 3000) t.take(3000) + "…" else t, fontSize = 13.sp, lineHeight = 18.sp, color = Kc.ink, style = androidx.compose.ui.text.TextStyle(textDirection = dirOf(t)), modifier = Modifier.heightIn(max = 380.dp).verticalScroll(rememberScrollState())) },
        confirmButton = { TextButton(onClick = { open = -1 }) { Text("Garder", color = Kc.clay, fontWeight = FontWeight.Bold) } },
        dismissButton = { Row {
            TextButton(onClick = { val k = open; open = -1; set(l.filterIndexed { i, _ -> i != k }) }) { Text("Retirer", color = Kc.err) }
            TextButton(onClick = { val k = open; open = -1; set(l.filterIndexed { i, _ -> i != k }); unfold(t) }) { Text("Modifier", color = Kc.mute) }
        } })
}

/** 24/12 : « ↶ repartir d'ici » (Google, Codex, OpenCode), comme le menu de la page : copie arretee avant ce message, son texte pret a corriger dans la saisie */
@Composable
private fun ForkLink(m: Item.User, sid: String, openSession: (String) -> Unit) {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    var ask by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    Text(if (busy) "copie…" else "↶ repartir d'ici", fontSize = 10.5.sp, color = Kc.mute, modifier = Modifier.padding(end = 8.dp).clip(RoundedCornerShape(999.dp)).clickable(enabled = !busy) { ask = true }.padding(horizontal = 6.dp, vertical = 2.dp))
    if (ask) AlertDialog(onDismissRequest = { ask = false }, containerColor = Kc.card, text = { Text("Ouvrir une copie de la discussion, arrêtée juste avant ce message ? Son texte sera remis dans la saisie pour le corriger. La discussion d'origine ne change pas.", fontSize = 14.sp) },
        confirmButton = { TextButton(onClick = { ask = false; busy = true; scope.launch {
            try { val n = Sessions.forkBefore(sid, m.ts); if (n.isNotBlank()) { if (m.text.length >= 8000) me.icall.klonidesk.Store.setPastes(n, listOf(m.text)) else me.icall.klonidesk.Store.setDraft(n, m.text); openSession(n) } } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
            busy = false
        } }) { Text("Repartir d'ici") } },
        dismissButton = { TextButton(onClick = { ask = false }) { Text("Annuler") } })
}

/** « ↶ » sous un message : remettre les FICHIERS comme avant ce message (/api/rewind, essai a blanc d'abord, comme le menu de la page) */
@Composable
private fun RewindLink(uuid: String, sid: String) {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    var ask by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    Text("↶ revenir ici", fontSize = 10.5.sp, color = Kc.mute, modifier = Modifier.padding(end = 8.dp).clip(RoundedCornerShape(999.dp)).clickable(enabled = !busy) {
        busy = true
        scope.launch {
            ask = try {
                val r = Sessions.op("/api/rewind", sid, JSONObject().put("uuid", uuid).put("dry", true))
                val n = r.optJSONArray("filesChanged")?.length() ?: -1
                if (r.optString("error").isNotEmpty()) "⛔ " + r.optString("error")
                else if (!r.optBoolean("canRewind", true)) "Aucun point de sauvegarde pour ce message."
                else "Remettre les fichiers comme avant ce message" + (if (n > 0) " ($n fichier(s)" + (if (r.has("insertions")) ", +" + r.optInt("insertions") + " / −" + r.optInt("deletions") else "") + ")" else "") + " ?\n\nLa conversation, elle, continue."
            } catch (e: Exception) { "⛔ " + (e.message ?: "erreur") }
            busy = false
        }
    }.padding(horizontal = 6.dp, vertical = 2.dp))
    ask?.let { msg ->
        val ok = !msg.startsWith("⛔") && !msg.startsWith("Aucun")
        AlertDialog(onDismissRequest = { ask = null }, text = { Text(msg, fontSize = 14.sp) },
            confirmButton = { if (ok) TextButton(onClick = { ask = null; scope.launch { try { Sessions.op("/api/rewind", sid, JSONObject().put("uuid", uuid)) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } }) { Text("Remettre") } },
            dismissButton = { TextButton(onClick = { ask = null }) { Text(if (ok) "Annuler" else "OK") } })
    }
}

/** « 19:42 », « hier 19:42 » ou « 21/11 19:42 » (meme regle que msgTime de la page) */
fun msgTime(ts: Long): String {
    if (ts <= 0) return ""
    val c = java.util.Calendar.getInstance(); val now = java.util.Calendar.getInstance(); c.timeInMillis = ts
    fun day(x: java.util.Calendar) = x.get(java.util.Calendar.YEAR) * 400 + x.get(java.util.Calendar.DAY_OF_YEAR)
    val hm = java.text.SimpleDateFormat("HH:mm", java.util.Locale.FRENCH).format(java.util.Date(ts))
    val y = (now.clone() as java.util.Calendar).apply { add(java.util.Calendar.DAY_OF_YEAR, -1) }
    return when (day(c)) { day(now) -> hm; day(y) -> "hier $hm"; else -> java.text.SimpleDateFormat("dd/MM", java.util.Locale.FRENCH).format(java.util.Date(ts)) + " " + hm }
}

/** Message d'une autre session Claude (23/11) : enveloppe, « Message de la session X », etat en attente / lu, texte replie au-dela de 6 lignes */
@Composable
private fun PeerCard(p: Item.Peer, size: Int, onUrl: (String) -> Unit) {
    var open by remember(p.key) { mutableStateOf(false) }
    val c = if (p.lu) Kc.mute else Kc.sonnet
    Column(Modifier.fillMaxWidth().padding(vertical = 2.dp).clip(RoundedCornerShape(12.dp)).background(c.copy(alpha = 0.07f)).border(1.dp, c.copy(alpha = 0.3f), RoundedCornerShape(12.dp)).clickable { open = !open }.padding(horizontal = 12.dp, vertical = 9.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("📨", fontSize = 13.sp); Spacer(Modifier.width(6.dp))
            Text("Message de la session " + p.from.ifBlank { "?" }, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Text(if (p.lu) "lu" else "en attente", fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, color = if (p.lu) Kc.ok else Kc.warn,
                modifier = Modifier.padding(start = 6.dp).clip(RoundedCornerShape(999.dp)).background((if (p.lu) Kc.ok else Kc.warn).copy(alpha = 0.12f)).padding(horizontal = 7.dp, vertical = 1.dp))
            val t = remember(p.ts) { msgTime(p.ts) }
            if (t.isNotEmpty()) Text(t, fontSize = 10.5.sp, color = Kc.mute, modifier = Modifier.padding(start = 6.dp))
        }
        Text(remember(p.text, Kc.dark) { inlineText(p.text, onUrl) }, fontSize = (size - 1).sp, lineHeight = ((size - 1) * 1.4).sp, color = Kc.ink, maxLines = if (open) Int.MAX_VALUE else 6, overflow = TextOverflow.Ellipsis,
            style = androidx.compose.ui.text.TextStyle(textDirection = dirOf(p.text)), modifier = Modifier.padding(top = 5.dp))
    }
}

@Composable
private fun AiBlock(it: Item.Ai, size: Int, sid: String, baseDir: String = "", onFile: ((String) -> Unit)? = null, onSideQuote: ((String) -> Unit)? = null) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var editing by remember { mutableStateOf(false) }
    var draft by remember { mutableStateOf("") }
    if (editing) AlertDialog(
        onDismissRequest = { editing = false },
        title = { Text("Modifier ce texte") },
        text = { OutlinedTextField(draft, { v -> draft = v }, modifier = Modifier.fillMaxWidth().heightIn(max = 320.dp)) },
        confirmButton = { TextButton(onClick = {
            val t = draft.trim(); editing = false
            if (t.isNotEmpty()) scope.launch { runCatching { Net.post("/api/send", org.json.JSONObject().put("id", sid).put("text", "✏️ Voici ma version MODIFIÉE du texte, utilise celle-ci :\n\n" + t)) } }
        }) { Text("Renvoyer") } },
        dismissButton = { TextButton(onClick = { editing = false }) { Text("Annuler l'édition") } })
    Column(Modifier.fillMaxWidth().padding(start = 2.dp, top = 2.dp)) { // comme .msg-ai : pas de carte, le texte sur le fond
        val onSendDraft: (String) -> Unit = remember(sid) {
            { edited: String ->
                scope.launch { runCatching { Net.post("/api/send", org.json.JSONObject().put("id", sid).put("text", "Envoyer cette version exactement :\n\n" + edited)) } }
                Unit
            }
        }
        Markdown(it.text, size, baseDir = baseDir, onFile = onFile, onSendDraft = onSendDraft)
        // fichiers cites (24/11, comme sur PC) : images = vignettes (appui = plein ecran), autres = cartes qui ouvrent le lecteur
        val files = remember(it.text) { me.icall.klonidesk.Files.find(it.text) }
        if (files.isNotEmpty()) MediaBlock(files.filter { f -> isImg(f) }, files.filter { f -> !isImg(f) })
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            if (onSideQuote != null) {
                IconButton(onClick = { onSideQuote(it.text) }, modifier = Modifier.size(26.dp)) { Icon(Icons.Default.Forum, "Questionner dans Side Chat", tint = Kc.mute.copy(alpha = 0.7f), modifier = Modifier.size(14.dp)) }
            }
            IconButton(onClick = {
                val q = it.text.lines().filter { l -> l.trimStart().startsWith(">") }.joinToString("\n") { l -> l.trimStart().removePrefix(">").trim() }
                draft = q.ifBlank { it.text }; editing = true }, modifier = Modifier.size(26.dp)) { Icon(Icons.Default.Edit, "Modifier", tint = Kc.mute.copy(alpha = 0.7f), modifier = Modifier.size(14.dp)) }
            IconButton(onClick = { copy(ctx, it.text) }, modifier = Modifier.size(26.dp)) { Icon(Icons.Default.ContentCopy, "Copier", tint = Kc.mute.copy(alpha = 0.7f), modifier = Modifier.size(14.dp)) }
        }
    }
}

private fun toolMark(t: Item.Tool) = if (!t.done) "…" else if (t.err) "✗" else "✓"
@Composable private fun toolColor(t: Item.Tool) = if (t.err) Kc.err else if (t.done) Kc.ok else Kc.warn

@Composable
private fun ToolLine(it: Item.Tool, sid: String) {
    var open by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Kc.tool).border(1.dp, Kc.line, RoundedCornerShape(8.dp)).clickable { open = !open }.padding(horizontal = 9.dp, vertical = 6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) { // comme .tool de la page
            Box(Modifier.width(16.dp)) { if (!it.done) Spinner(10) else Text(toolMark(it), fontSize = 11.sp, color = toolColor(it)) }
            Text(it.name, fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
            Spacer(Modifier.width(6.dp))
            Text(it.sum, fontSize = 11.sp, color = Kc.mute, maxLines = if (open) 6 else 1, overflow = TextOverflow.Ellipsis)
        }
        if (open) {
            for (s in it.subs) Text("  ↳ $s", fontSize = 10.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (it.out.isNotEmpty()) Text(it.out, fontSize = 10.sp, fontFamily = FontFamily.Monospace, color = Kc.ink,
                modifier = Modifier.fillMaxWidth().padding(top = 5.dp).clip(RoundedCornerShape(6.dp)).background(Kc.code).padding(7.dp))
        }
        if (it.err && it.out.contains("auto mode classifier")) AllowRetry(it, sid)
    }
}

/** Action refusee par le classifieur du mode auto : raison + « Autoriser et refaire » (/api/allow-retry, comme la carte de la page) */
@Composable
private fun AllowRetry(t: Item.Tool, sid: String) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var state by remember(t.id) { mutableStateOf("") }
    val why = remember(t.out) { Regex("""Reason:\s*\[?([^\].]+)\]?""").find(t.out)?.groupValues?.get(1)?.trim() ?: "" }
    Column(Modifier.fillMaxWidth().padding(top = 6.dp).clip(RoundedCornerShape(8.dp)).background(Kc.claySoft).padding(8.dp)) {
        Text("⛔ Refusé par le mode auto" + if (why.isNotEmpty()) " : $why" else "", fontSize = 11.5.sp, color = Kc.ink)
        if (state == "ok") Text("✅ Autorisé, Claude refait l'action.", fontSize = 11.5.sp, color = Kc.ok, modifier = Modifier.padding(top = 4.dp))
        else TextButton(enabled = state != "busy", onClick = {
            state = "busy"
            scope.launch {
                state = try { val r = Sessions.op("/api/allow-retry", sid, JSONObject().put("toolUseId", t.id)); if (r.optBoolean("ok")) "ok" else { Toast.makeText(ctx, r.optString("error", "refusé"), Toast.LENGTH_LONG).show(); "" } }
                catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e); "" }
            }
        }, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp)) { Text(if (state == "busy") "…" else "Autoriser et refaire", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Kc.clay) }
    }
}

/** Suite d'outils : une ligne « 6 actions · Bash ×3 · Read ×2 », la derniere visible ; un appui deplie. */
@Composable
private fun ToolGroup(list: List<Item.Tool>, sid: String) {
    var open by remember { mutableStateOf(false) }
    val running = list.any { !it.done }
    val errs = list.count { it.err }
    val counts = list.groupingBy { it.name }.eachCount().entries.joinToString(" · ") { it.key + if (it.value > 1) " ×" + it.value else "" }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Kc.tool).border(1.dp, Kc.line, RoundedCornerShape(8.dp)).padding(vertical = 2.dp)) {
        Row(Modifier.fillMaxWidth().clickable { open = !open }.padding(horizontal = 9.dp, vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
            if (running) Spinner(10) else Text(if (errs > 0) "✗" else "✓", fontSize = 11.sp, color = if (errs > 0) Kc.err else Kc.ok)
            Spacer(Modifier.width(6.dp))
            Text(list.size.toString() + " actions", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
            Spacer(Modifier.width(6.dp))
            Text(if (open) counts else counts + "  —  " + list.last().sum, fontSize = 11.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Text(if (open) "▴" else "▾", fontSize = 11.sp, color = Kc.mute)
        }
        if (open) Column(Modifier.padding(horizontal = 6.dp, vertical = 3.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { for (t in list) ToolLine(t, sid) }
    }
}

@Composable
private fun PermCard(p: Item.Perm, chat: Chat, size: Int) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    fun go(f: suspend () -> Unit) = scope.launch { try { f() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e, "Réponse pas partie : ") } }
    val opsP by Outbox.ops.collectAsState()
    if (p.done == null && opsP.any { it.path == "/api/perm" && !it.failed && !it.awaited && it.body.optString("reqId") == p.reqId }) {
        Text("Ta réponse est gardée : elle partira au retour du réseau", fontSize = 12.sp, color = Kc.mute, modifier = Modifier.padding(horizontal = 6.dp)); return
    }
    if (p.done != null) { Text("✓ " + p.done, fontSize = 11.sp, color = Kc.mute, modifier = Modifier.padding(horizontal = 6.dp)); return }
    Column(Modifier.fillMaxWidth().border(1.5.dp, Kc.err, RoundedCornerShape(12.dp)).background(Kc.errBg, RoundedCornerShape(12.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
        Text(if (p.questions.isNotEmpty()) "${chat.ai} te pose une question" else "${chat.ai} demande ton accord", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Kc.err)
        if (p.questions.isNotEmpty()) {
            val picks = remember { p.questions.map { mutableStateListOf<Int>() } }
            val others = remember { p.questions.map { mutableStateOf("") } }
            for ((qi, q) in p.questions.withIndex()) {
                Text(q.question, fontWeight = FontWeight.Bold, fontSize = size.sp, color = Kc.ink, style = androidx.compose.ui.text.TextStyle(textDirection = dirOf(q.question)))
                for ((oi, o) in q.options.withIndex()) {
                    val on = oi in picks[qi]
                    Column(Modifier.fillMaxWidth().background(if (on) Kc.user else Kc.card, RoundedCornerShape(10.dp)).border(1.dp, if (on) Kc.blue else Kc.line, RoundedCornerShape(10.dp)).clickable {
                        if (!q.multi) picks[qi].clear()
                        if (on && q.multi) picks[qi].remove(oi) else if (!on) picks[qi].add(oi)
                        if (p.questions.size == 1 && !q.multi) go { chat.answer(p.reqId, "allow", answers = mapOf(q.question to o.first)) }
                    }.padding(10.dp)) {
                        Text(o.first, fontSize = size.sp, color = Kc.ink, fontWeight = FontWeight.Medium)
                        if (o.second.isNotBlank()) Text(o.second, fontSize = 11.sp, color = Kc.mute)
                    }
                }
                OutlinedTextField(others[qi].value, { others[qi].value = it }, Modifier.fillMaxWidth(), placeholder = { Text("Autre réponse (facultatif)", fontSize = 12.sp) }, textStyle = androidx.compose.ui.text.TextStyle(fontSize = 14.sp, color = Kc.ink))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = {
                    val ans = p.questions.mapIndexed { qi, q -> q.question to (picks[qi].map { q.options[it].first } + listOfNotNull(others[qi].value.trim().ifBlank { null })).joinToString(", ") }.toMap()
                    if (ans.values.any { it.isBlank() }) Toast.makeText(ctx, "Choisis une réponse pour chaque question", Toast.LENGTH_SHORT).show()
                    else go { chat.answer(p.reqId, "allow", answers = ans) }
                }) { Text("Envoyer") }
                TextButton(onClick = { go { chat.answer(p.reqId, "deny", "L'utilisateur prefere ne pas repondre.") } }) { Text("Refuser") }
            }
        } else {
            Text(p.title + if (p.desc.isNotBlank()) " — " + p.desc else "", fontWeight = FontWeight.Bold, fontSize = 13.sp, color = Kc.ink)
            if (p.tool == "ExitPlanMode") Markdown(p.body, size)
            else Text(p.body.take(3000), fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = Kc.ink, modifier = Modifier.fillMaxWidth().heightIn(max = 260.dp).background(Kc.code, RoundedCornerShape(6.dp)).padding(6.dp))
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Button(onClick = { go { chat.answer(p.reqId, "allow") } }, colors = ButtonDefaults.buttonColors(containerColor = Kc.ok)) { Text("Oui") }
                if (p.always) OutlinedButton(onClick = { go { chat.answer(p.reqId, "always") } }) { Text("Oui, toujours", color = Kc.ink) }
                OutlinedButton(onClick = { go { chat.answer(p.reqId, "deny") } }) { Text("Non", color = Kc.err) }
            }
        }
    }
}

/** Nom lisible d'un bouton rapide, sans « / » (memes noms que la page, 18/11) */
private val QNAMES = mapOf("continue" to "Continue", "alors" to "Alors ?", "goafond" to "Go", "ameliore" to "Améliore", "oucaenest" to "Où ça en est", "reexplique" to "Réexplique",
    "jepeuxfermer" to "Fermer ?", "ilarepondu" to "Répondu ?", "chepa" to "Chepa", "brain" to "Brainstorm", "rereflechi" to "Re-réfléchir", "design" to "Design", "doc" to "Documenter", "tonew" to "ToNew", "notifyme" to "Notifie")
private fun quickName(label: String, text: String): String {
    val t = text.trim().lowercase()
    val k = if (t == "continue") "continue" else if (Regex("^alors ?\\??$").matches(t)) "alors" else Regex("^/([\\w-]+)").find(text.trim())?.groupValues?.get(1)?.lowercase() ?: ""
    return QNAMES[k] ?: label.removePrefix("/")
}

/** Theme d'un bouton rapide (groupes de la page) : Avancer vert, Suivre bleu, Comprendre violet, Clore orange */
private fun quickTheme(text: String): Pair<Int, androidx.compose.ui.graphics.Color> {
    val t = text.trim().lowercase()
    val k = if (t == "continue") "continue" else if (t.startsWith("alors")) "alors" else Regex("^/([\\w-]+)").find(t)?.groupValues?.get(1) ?: ""
    return when (k) {
        "continue", "alors", "goafond", "ameliore", "vazy" -> 0 to androidx.compose.ui.graphics.Color(0xFF16A34A)
        "oucaenest", "ilarepondu", "jepeuxfermer", "notifyme", "recap" -> 1 to androidx.compose.ui.graphics.Color(0xFF2563EB)
        "reexplique", "chepa", "brain", "rereflechi", "design" -> 2 to androidx.compose.ui.graphics.Color(0xFF9333EA)
        "doc", "tonew", "tachlis", "jedoispartir" -> 3 to androidx.compose.ui.graphics.Color(0xFFC2603F)
        else -> 4 to Kc.mute
    }
}

private fun fmtQuotaLeft(ms: Long): String {
    val s = maxOf(0L, ms / 1000L)
    val d = s / 86400L; val h = (s % 86400L) / 3600L; val m = (s % 3600L) / 60L; val sec = s % 60L
    return when {
        d > 0 -> "$d j $h h"
        h > 0 -> "$h h ${m.toString().padStart(2, '0')} min"
        m > 0 -> "$m min ${sec.toString().padStart(2, '0')} s"
        else -> "$sec s"
    }
}

private fun fmtQuotaClock(ms: Long): String = try {
    val d = java.util.Date(ms)
    val cal1 = java.util.Calendar.getInstance(); val cal2 = java.util.Calendar.getInstance().apply { time = d }
    val same = cal1.get(java.util.Calendar.YEAR) == cal2.get(java.util.Calendar.YEAR) && cal1.get(java.util.Calendar.DAY_OF_YEAR) == cal2.get(java.util.Calendar.DAY_OF_YEAR)
    java.text.SimpleDateFormat(if (same) "HH:mm" else "EEE d HH:mm", java.util.Locale.FRENCH).format(d)
} catch (_: Exception) { "" }

private data class QAcc(val alias: String, val pct: Int?)

@Composable
private fun QuotaCard(q: Item.Quota, sessionId: String, accounts: JSONObject?, reloadAcc: () -> Unit, onSnoozed: () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var nowMs by remember { mutableStateOf(System.currentTimeMillis()) }
    // Ouvert automatiquement quand le quota est actif ou recupere (comme 66-carte-quota.js sur le site)
    var pickOpen by remember(q.key) { mutableStateOf(q.state != "resumed" && (q.recovered || q.at > System.currentTimeMillis())) }
    var busy by remember { mutableStateOf(false) }
    var chosenProv by remember { mutableStateOf("") }
    val chosenAcc = remember { androidx.compose.runtime.mutableStateMapOf<String, String>() }
    var cxCheck by remember(q.key) { mutableStateOf("") }
    var meta by remember { mutableStateOf<JSONObject?>(null) }

    LaunchedEffect(q.key) {
        if (accounts == null) reloadAcc()
        try { meta = Net.getJson("/api/meta") } catch (_: Exception) { }
    }
    LaunchedEffect(q.key, q.engine, q.state) {
        if (q.engine == "codex" && q.state != "resumed" && q.account.isNotEmpty()) {
            cxCheck = "Vérification…"
            try {
                val data = Net.getJson("/api/codex-usage")
                val arr = data.optJSONArray("list")
                val acc = if (arr != null) (0 until arr.length()).map { arr.getJSONObject(it) }.firstOrNull { it.optString("alias") == q.account } else null
                val info = acc?.optJSONObject("availability")
                val err = acc?.optString("error").orEmpty()
                cxCheck = when {
                    err.isNotEmpty() || info == null -> "Disponibilité à vérifier"
                    info.optBoolean("blocked") || info.optBoolean("allowed", true) == false -> "Limite confirmée"
                    info.optBoolean("allowed") -> "Disponible"
                    else -> "Disponibilité à vérifier"
                }
            } catch (_: Exception) { cxCheck = "" }
        }
    }

    LaunchedEffect(q.at, q.state) {
        if (q.at > System.currentTimeMillis() && q.state.isEmpty()) {
            while (System.currentTimeMillis() < q.at + 2000L) {
                nowMs = System.currentTimeMillis()
                kotlinx.coroutines.delay(1000)
            }
        }
    }

    val isStartup = q.msg.startsWith("agy acp arrete (code -1)", true) || q.msg.startsWith("relais injoignable", true)
    val isCredit = Regex("out of credits|insufficient credits|credit balance is too low", RegexOption.IGNORE_CASE).containsMatchIn(q.msg)
    val engName = when (q.engine) { "claude" -> "Claude"; "codex" -> "Codex"; "agy" -> "Google"; "opencode" -> "OpenCode"; else -> "IA" }
    val title = (if (isStartup) "Échec du démarrage" else if (isCredit) "Crédits épuisés" else "Quota terminé") +
        " · $engName" + if (q.account.isNotEmpty()) " · ${q.account}" else ""
    val curProv = when (q.engine) { "codex" -> "Codex"; "claude" -> "Claude"; "agy" -> "Gemini"; "opencode" -> "OpenCode"; else -> "" }

    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).border(1.5.dp, Kc.warn, RoundedCornerShape(14.dp)).background(Kc.warn.copy(alpha = 0.09f)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(title, fontSize = 13.5.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, modifier = Modifier.weight(1f))
            if (cxCheck.isNotEmpty()) Text(cxCheck, fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = if (cxCheck == "Disponible") Kc.ok else if (cxCheck == "Limite confirmée") Kc.err else Kc.mute)
        }
        if (q.msg.isNotBlank()) Text(q.msg, fontSize = 11.5.sp, color = Kc.mute, maxLines = 3, overflow = TextOverflow.Ellipsis)

        val statusTxt = when {
            q.state == "canceled" -> "Attente annulée — choisis un autre provider ou clique Réessayer."
            q.state == "resumed" -> "Reprise envoyée."
            q.at > nowMs -> "Reprise auto dans ${fmtQuotaLeft(q.at - nowMs)} (${fmtQuotaClock(q.at)})"
            q.at > 0L && q.state.isEmpty() -> "Heure de reprise atteinte : relance en cours…"
            else -> ""
        }
        if (statusTxt.isNotEmpty()) Text(statusTxt, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = if (q.state == "resumed") Kc.ok else Kc.warn)

        if (q.state != "resumed") {
            // Bouton principal tres clair pour reprendre la session sur un autre provider
            Button(
                enabled = !busy,
                onClick = { pickOpen = !pickOpen; if (pickOpen && accounts == null) reloadAcc() },
                colors = ButtonDefaults.buttonColors(containerColor = Kc.clay),
                shape = RoundedCornerShape(11.dp),
                modifier = Modifier.fillMaxWidth().height(40.dp),
                contentPadding = PaddingValues(horizontal = 12.dp),
            ) {
                Text(if (pickOpen) "Masquer les providers" else "Reprendre avec un autre provider", fontSize = 13.sp, fontWeight = FontWeight.Bold, maxLines = 1)
            }
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                val showRetry = !isStartup || (q.engine == "agy" && q.account.isNotEmpty() && q.model.isNotEmpty())
                if (showRetry) OutlinedButton(enabled = !busy, onClick = {
                    busy = true
                    scope.launch {
                        try {
                            if (isStartup) Net.post("/api/continue-here", JSONObject().put("id", sessionId).put("retry", true).put("engine", "agy").put("model", q.model).put("account", q.account))
                            else Net.post("/api/quota-action", JSONObject().put("id", sessionId).put("action", "retry"))
                        } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                        busy = false
                    }
                }, modifier = Modifier.height(34.dp), contentPadding = PaddingValues(horizontal = 11.dp)) { Text("Réessayer", fontSize = 12.sp, maxLines = 1) }

                val isArmed = q.at > nowMs && (q.state.isEmpty() || q.state == "snoozed")
                if (isArmed && q.state != "snoozed") OutlinedButton(enabled = !busy, onClick = {
                    busy = true
                    scope.launch {
                        try {
                            Net.post("/api/quota-action", JSONObject().put("id", sessionId).put("action", "snooze").put("recovered", true))
                            Toast.makeText(ctx, "En veille jusqu'au reset · reprendra seule", Toast.LENGTH_SHORT).show()
                            onSnoozed()
                        } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                        busy = false
                    }
                }, modifier = Modifier.height(34.dp), contentPadding = PaddingValues(horizontal = 11.dp)) { Text("Veille jusqu'au reset", fontSize = 12.sp, maxLines = 1) }

                if (!isStartup && !isArmed) OutlinedButton(enabled = !busy, onClick = {
                    busy = true
                    scope.launch {
                        try {
                            Net.post("/api/quota-action", JSONObject().put("id", sessionId).put("action", "arm").put("recovered", true))
                            Toast.makeText(ctx, "Reprise auto programmée au reset", Toast.LENGTH_SHORT).show()
                        } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                        busy = false
                    }
                }, modifier = Modifier.height(34.dp), contentPadding = PaddingValues(horizontal = 11.dp)) { Text("Reprendre au reset", fontSize = 12.sp, maxLines = 1) }

                if (isArmed) OutlinedButton(enabled = !busy, onClick = {
                    busy = true
                    scope.launch {
                        try { Net.post("/api/quota-action", JSONObject().put("id", sessionId).put("action", "cancel")) }
                        catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                        busy = false
                    }
                }, modifier = Modifier.height(34.dp), contentPadding = PaddingValues(horizontal = 11.dp)) { Text("Annuler l'attente", fontSize = 12.sp, maxLines = 1) }

                OutlinedButton(enabled = !busy, onClick = {
                    scope.launch {
                        try {
                            val r = Net.getJson("/api/session-text?id=" + sessionId)
                            val txt = r.optString("text").trim()
                            val tail = if (txt.length > 16000) "[…]\n" + txt.takeLast(16000) else txt
                            val payload = "Reprends cette discussion KloniDesk interrompue et continue le travail :\nID session : $sessionId" +
                                (if (r.optString("cwd").isNotBlank()) " | Dossier : " + r.optString("cwd") else "") +
                                (if (tail.isNotBlank()) "\n\n--- Contexte récent ---\n$tail" else "")
                            copy(ctx, payload)
                        } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                    }
                }, modifier = Modifier.height(34.dp), contentPadding = PaddingValues(horizontal = 11.dp)) { Text("Copier reprise", fontSize = 12.sp, maxLines = 1) }
            }
        }

        if (pickOpen && q.state != "resumed") {
            fun maxPct(o1: JSONObject?, o2: JSONObject?): Int? {
                val vals = listOfNotNull(o1, o2).filter { !it.isNull("pct") }.map { it.optInt("pct") }
                return if (vals.isEmpty()) null else vals.maxOrNull()
            }
            val usage = remember(accounts) {
                val m = mutableMapOf<String, List<QAcc>>()
                if (accounts != null) {
                    val clArr = accounts.optJSONArray("list")
                    if (clArr != null) m["Claude"] = (0 until clArr.length()).map { clArr.getJSONObject(it) }
                        .filter { !it.optBoolean("pending") && it.optString("kind") != "routerlab" && !it.optBoolean("askFirst") }
                        .map { QAcc(it.optString("alias"), maxPct(it.optJSONObject("h5"), it.optJSONObject("d7"))) }
                    val cxArr = accounts.optJSONObject("codex")?.optJSONArray("list")
                    if (cxArr != null) m["Codex"] = (0 until cxArr.length()).map { cxArr.getJSONObject(it) }
                        .filter { !it.optBoolean("pending") }
                        .map { QAcc(it.optString("alias"), if (it.optString("error").isNotEmpty()) null else maxPct(it.optJSONObject("h5"), it.optJSONObject("d7"))) }
                    val ggArr = accounts.optJSONObject("google")?.optJSONArray("list")
                    if (ggArr != null) {
                        val ggRaw = (0 until ggArr.length()).map { ggArr.getJSONObject(it) }.filter { !it.optBoolean("pending") && it.optBoolean("on", true) }
                        m["Gemini"] = ggRaw.map { val g = it.optJSONObject("gem"); QAcc(it.optString("alias"), maxPct(g?.optJSONObject("h5"), g?.optJSONObject("d7"))) }
                        m["GClaude"] = ggRaw.map { val c = it.optJSONObject("cl"); QAcc(it.optString("alias"), maxPct(c?.optJSONObject("h5"), c?.optJSONObject("d7"))) }
                    }
                    val oc = accounts.optJSONObject("opencode")
                    val ocList = mutableListOf<QAcc>()
                    if (oc != null && oc.optBoolean("ultra")) {
                        val oq = oc.optJSONObject("quota")
                        ocList.add(QAcc(oc.optString("email", "Ultra").ifBlank { "Ultra" }, if (oq != null && !oq.isNull("pct")) oq.optInt("pct") else null))
                    }
                    ocList.add(QAcc("Gratuit", 0))
                    m["OpenCode"] = ocList
                }
                m
            }
            if (accounts == null) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Spinner(12, Kc.clay)
                    Text("Chargement des comptes…", fontSize = 12.sp, color = Kc.mute)
                }
            } else {
                val tabs = listOf("Claude", "Codex", "Gemini", "OpenCode").filter { !usage[it].isNullOrEmpty() }
                if (tabs.isEmpty()) {
                    Text("Aucun compte disponible", fontSize = 11.5.sp, color = Kc.mute)
                } else {
                    val active = if (chosenProv in tabs) chosenProv else tabs.firstOrNull { g ->
                        usage[g]?.any { a -> a.pct != null && a.pct < 100 && !(g == curProv && a.alias == q.account) } == true
                    } ?: tabs.firstOrNull { it != curProv } ?: tabs.first()
                    val accs = usage[active].orEmpty()
                    val best = accs.minByOrNull { a -> if (active == curProv && a.alias == q.account) 101 else (a.pct ?: 50) }?.alias ?: ""
                    val selAcc = chosenAcc[active]?.takeIf { ca -> accs.any { it.alias == ca } } ?: best

                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(12.dp)).padding(9.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                        Text("FOURNISSEUR", fontSize = 9.5.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.8.sp, color = Kc.mute)
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            for (t in tabs) {
                                val on = t == active
                                Box(Modifier.weight(1f).height(34.dp).clip(RoundedCornerShape(9.dp)).background(if (on) Kc.clay else Kc.bg).border(1.dp, if (on) Kc.clay else Kc.line, RoundedCornerShape(9.dp)).clickable { chosenProv = t }, contentAlignment = Alignment.Center) {
                                    Text(t, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (on) Color.White else Kc.ink, maxLines = 1)
                                }
                            }
                        }
                        if (accs.isNotEmpty() && active != "OpenCode") {
                            Text("COMPTE · QUOTA RESTANT", fontSize = 9.5.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.8.sp, color = Kc.mute)
                            for (row in accs.chunked(2)) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                    for (a in row) {
                                        val on = a.alias == selAcc
                                        val remPct = a.pct?.let { (100 - it).coerceIn(0, 100) }
                                        val remTxt = remPct?.let { "$it% libre" } ?: "—"
                                        Box(Modifier.weight(1f).clip(RoundedCornerShape(9.dp)).background(if (on) Kc.claySoft else Kc.bg).border(1.dp, if (on) Kc.clay else Kc.line, RoundedCornerShape(9.dp)).clickable { chosenAcc[active] = a.alias }.padding(horizontal = 8.dp, vertical = 7.dp)) {
                                            Text("${a.alias} · $remTxt", fontSize = 11.5.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Medium, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        }
                                    }
                                    if (row.size == 1) Spacer(Modifier.weight(1f))
                                }
                            }
                        }
                        Text("MODÈLE (1 TAP = REPRENDRE ICI)", fontSize = 9.5.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.8.sp, color = Kc.mute)
                        val models = quickModelCatalog().filter {
                            when (active) {
                                "Claude" -> it.kind == "claude"
                                "Codex" -> it.kind == "codex"
                                "Gemini" -> it.kind == "google"
                                "OpenCode" -> it.kind == "opencode"
                                else -> false
                            }
                        }
                        for (row in models.chunked(3)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                for (m in row) {
                                    Box(Modifier.weight(1f).height(38.dp).clip(RoundedCornerShape(9.dp)).background(m.color.copy(alpha = 0.13f)).border(1.dp, m.color.copy(alpha = 0.48f), RoundedCornerShape(9.dp)).clickable(enabled = !busy) {
                                        busy = true
                                        scope.launch {
                                            try {
                                                val mm = meta ?: try { Net.getJson("/api/meta").also { meta = it } } catch (_: Exception) { null }
                                                val eng = if (m.kind == "google") "agy" else m.kind
                                                val body = JSONObject().put("id", sessionId).put("at", q.at).put("retry", true).put("engine", eng)
                                                when (m.kind) {
                                                    "claude" -> {
                                                        // Resout le vrai preset.id et model depuis /api/meta (fable utilise le preset opus + modele fable)
                                                        val psArr = mm?.optJSONArray("presets")
                                                        val ps = if (psArr != null) List(psArr.length()) { psArr.getJSONObject(it) } else emptyList()
                                                        val fam = if (m.arg == "fable") "opus" else m.arg
                                                        val p = ps.firstOrNull { (it.optString("name") + " " + it.optString("model")).contains(fam, true) } ?: ps.firstOrNull()
                                                        val msArr = mm?.optJSONArray("models")
                                                        val mId = if (m.arg == "fable" && msArr != null) (0 until msArr.length()).map { msArr.getJSONObject(it) }.firstOrNull { it.optString("key") == "fable" }?.optString("id") else null
                                                        body.put("preset", p?.optString("id")?.ifBlank { fam } ?: fam)
                                                        if (!mId.isNullOrBlank()) body.put("model", mId)
                                                    }
                                                    "codex" -> {
                                                        val cm = mm?.optJSONArray("codexModels")
                                                        val slugs = if (cm == null) emptyList() else (0 until cm.length()).map { cm.getJSONObject(it).optString("slug") }.filter { Regex("-${m.arg}$", RegexOption.IGNORE_CASE).containsMatchIn(it) }
                                                        val slug = slugs.maxByOrNull { Regex("(\\d+(?:\\.\\d+)?)").find(it)?.value?.toDoubleOrNull() ?: 0.0 }
                                                        body.put("model", slug ?: m.arg)
                                                    }
                                                    else -> body.put("model", m.arg)
                                                }
                                                if (active != "OpenCode" && selAcc.isNotEmpty()) body.put("account", selAcc)
                                                Net.post("/api/continue-here", body)
                                                pickOpen = false
                                                Toast.makeText(ctx, "Reprise ici avec ${m.short}" + if (active != "OpenCode" && selAcc.isNotEmpty()) " · $selAcc" else "", Toast.LENGTH_SHORT).show()
                                            } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                                            busy = false
                                        }
                                    }.padding(horizontal = 4.dp), contentAlignment = Alignment.Center) {
                                        Text(m.short, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = m.color, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                }
                                repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** Message garde sur le telephone, pas encore arrive au serveur : meme place que les autres, avec son etat. Un refus ne l'efface jamais. */
@Composable
private fun PendBubble(o: Op, look: String, size: Int, openSession: (String) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val txt = o.body.optString("text")
    val c = if (look.startsWith("true")) Kc.err else Kc.mute // lire `look` ici : Compose ignore un parametre dont le corps ne se sert pas
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.End) {
        Column(
            Modifier.padding(start = 36.dp).clip(RoundedCornerShape(14.dp)).background(if (o.failed) Kc.errBg else Kc.user.copy(alpha = 0.6f))
                .border(1.dp, c.copy(alpha = 0.35f), RoundedCornerShape(14.dp)).padding(horizontal = 12.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            if (txt.isNotBlank()) Text(txt, fontSize = size.sp, color = Kc.userInk, style = androidx.compose.ui.text.TextStyle(textDirection = dirOf(txt)))
            for (k in o.clips) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(Icons.Default.Mic, "Dictée", tint = Kc.clay, modifier = Modifier.size(16.dp))
                val seen = k.text ?: k.preview
                Text("Dictée " + k.label + (if (seen.isNotBlank()) " · $seen" else ""), fontSize = 13.sp, color = Kc.userInk, maxLines = 4, overflow = TextOverflow.Ellipsis)
            }
            val nImg = o.body.optJSONArray("images")?.length() ?: 0
            if (nImg > 0) Text(if (nImg > 1) "$nImg images" else "1 image", fontSize = 12.sp, color = Kc.mute)
        }
        Text(
            when {
                o.sentAt > 0 -> "✓ Envoyé"
                o.failed -> "Pas parti : " + o.err
                o.running && o.clips.any { it.text == null } -> "Transcription…"
                o.running -> "Envoi…"
                else -> "Gardé · part tout seul au retour du réseau"
            },
            fontSize = 11.5.sp, color = if (o.sentAt > 0) Kc.ok else c, modifier = Modifier.padding(top = 3.dp, end = 4.dp),
        )
        if (o.unsure && o.failed) Text("Il est peut-être déjà arrivé : regarde plus haut avant de réessayer.", fontSize = 11.5.sp, color = Kc.warn, modifier = Modifier.padding(end = 4.dp))
        if (o.sentAt == 0L) Row(horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
            if (o.failed) Small("Réessayer", Kc.clay) { Outbox.retry(o) }
            if (o.failed) Small("Nouvelle session", Kc.clay) { scope.launch { openSession(Outbox.toNewSession(o)) } }
            if (txt.isNotBlank()) Small("Copier", Kc.ink) { copyText(ctx, txt) }
            DropBtn(o)
        }
    }
}

/** Gestes rapides sur la session, tout en haut du panneau remonte du doigt (22/12) : Fermer · Tuer · Favori. Pleins et colores, pour ne pas les confondre avec les commandes. */
@Composable
private fun SessionQuickRow(s: SessionInfo, modifier: Modifier, done: () -> Unit, leave: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val pins by Sessions.pins.collectAsState()
    LaunchedEffect(Unit) { try { Sessions.refreshOrder() } catch (e: Exception) { /* la derniere connue */ } }
    val fav = Sessions.keyOf(s) in pins
    val running = s.status in listOf("working", "waiting", "starting")
    val off = s.napped && s.status == "stopped" && s.quotaAt == 0L
    var arm by remember(s.id) { mutableStateOf("") }
    LaunchedEffect(arm) { if (arm.isNotEmpty()) { kotlinx.coroutines.delay(3500); arm = "" } }
    @Composable fun Btn(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, c: Color, w: Modifier, enabled: Boolean = true, click: () -> Unit) = Row(
        w.height(46.dp).clip(RoundedCornerShape(14.dp)).background(if (enabled) c else c.copy(alpha = 0.28f)).clickable(enabled = enabled, onClick = click).padding(horizontal = 6.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center,
    ) {
        Icon(icon, null, tint = Color.White, modifier = Modifier.size(18.dp)); Spacer(Modifier.width(5.dp))
        Text(label, color = Color.White, fontSize = 13.5.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
        // au travail ou en attente d'une reponse : deux appuis ; sinon un seul, annulable 5 s dans la liste
        Btn(Icons.Default.Close, if (arm == "close") "Sûr ?" else "Fermer", Color(0xFFB23B3B), Modifier.weight(1f)) {
            if (running && arm != "close") arm = "close"
            else { done(); Sessions.scheduleBatchClose(listOf(s.id)); leave() }
        }
        Btn(Icons.Default.PowerSettingsNew, if (off) "Éteinte" else if (arm == "nap") "Sûr ?" else "Tuer", Color(0xFF3C6DB0), Modifier.weight(1f), enabled = !off) {
            if (running && arm != "nap") arm = "nap"
            else {
                done()
                scope.launch {
                    try { Sessions.op("/api/nap", s.id, JSONObject().put("manual", true).put("interrupt", running)); Toast.makeText(ctx, "Processus arrêté : elle repart au prochain message", Toast.LENGTH_SHORT).show() }
                    catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e, "Pas tuée : ") }
                }
            }
        }
        Btn(if (fav) Icons.Default.StarBorder else Icons.Default.Star, if (fav) "Retirer" else "Favori", Color(0xFFB7791F), Modifier.weight(1f)) {
            done()
            scope.launch {
                try { val on = Sessions.togglePin(s); Toast.makeText(ctx, if (on) "En favori, en haut de la liste" else "Retirée des favoris", Toast.LENGTH_SHORT).show() }
                catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e, "Favori : ") }
            }
        }
    }
}
