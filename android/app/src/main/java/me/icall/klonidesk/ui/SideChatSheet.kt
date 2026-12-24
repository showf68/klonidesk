package me.icall.klonidesk.ui

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.pm.PackageManager
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import me.icall.klonidesk.Net
import me.icall.klonidesk.VoiceHub
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

private data class SideMsg(
    val id: String,
    val role: String,
    val text: String,
    val quote: String = "",
    val model: String = "",
    val ms: Long = 0L,
    val stopped: Boolean = false,
)

private data class SideModelOpt(val id: String, val name: String)

private val SIDE_DEFAULT_MODELS = listOf(
    SideModelOpt("haiku", "Haiku"),
    SideModelOpt("sonnet", "Sonnet"),
)

private val SIDE_STARTERS = listOf(
    "Résume où on en est en 3 points",
    "Explique la dernière erreur ou le dernier blocage",
    "Quels risques avant de valider ?",
)

private fun sideModelLabel(id: String): String = when (id.lowercase()) {
    "sonnet" -> "Sonnet"
    "gemini" -> "Gemini"
    "codex" -> "Codex"
    "haiku" -> "Haiku"
    else -> id.ifBlank { "Haiku" }
}

private fun parseSideModels(arr: JSONArray?): List<SideModelOpt> {
    if (arr == null || arr.length() == 0) return SIDE_DEFAULT_MODELS
    val out = ArrayList<SideModelOpt>(arr.length())
    for (i in 0 until arr.length()) {
        val o = arr.optJSONObject(i) ?: continue
        val mid = o.optString("id", "").trim()
        if (mid.isNotEmpty()) out.add(SideModelOpt(mid, o.optString("name", sideModelLabel(mid)).ifBlank { sideModelLabel(mid) }))
    }
    return if (out.isEmpty()) SIDE_DEFAULT_MODELS else out
}

private fun parseSideMsgs(arr: JSONArray?): List<SideMsg> {
    if (arr == null) return emptyList()
    val out = ArrayList<SideMsg>(arr.length())
    for (i in 0 until arr.length()) {
        val o = arr.optJSONObject(i) ?: continue
        out.add(
            SideMsg(
                id = o.optString("id", "m_$i"),
                role = o.optString("role", "assistant"),
                text = o.optString("text", ""),
                quote = o.optString("quote", ""),
                model = o.optString("model", ""),
                ms = o.optLong("ms", 0L),
                stopped = o.optBoolean("stopped", false),
            )
        )
    }
    return out
}

private fun sideCopyText(ctx: Context, txt: String) {
    val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
    cm.setPrimaryClip(ClipData.newPlainText("Side Chat", txt))
    Toast.makeText(ctx, "Réponse copiée", Toast.LENGTH_SHORT).show()
}

@Composable
internal fun SideChatOverlay(
    sessionId: String,
    sessionTitle: String,
    textSize: Int,
    initialAskSeq: Long,
    initialAsk: String,
    initialQuote: String = "",
    onConsumeInitialAsk: () -> Unit,
    onConsumeInitialQuote: () -> Unit = {},
    onInsert: (String) -> Unit,
    onClose: () -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()
    val msgs = remember(sessionId) { mutableStateListOf<SideMsg>() }
    var models by remember(sessionId) { mutableStateOf(SIDE_DEFAULT_MODELS) }
    var model by remember(sessionId) { mutableStateOf("haiku") }
    var busy by remember(sessionId) { mutableStateOf(false) }
    var liveText by remember(sessionId) { mutableStateOf("") }
    var errorText by remember(sessionId) { mutableStateOf("") }
    val field = rememberDictField("side:$sessionId")
    val draft = field.text
    val opsNow by me.icall.klonidesk.Outbox.ops.collectAsState()
    val kept = opsNow.filter { it.path == "/api/side/ask" && !it.awaited && it.body.optString("id") == sessionId }
    var pendingQuote by remember(sessionId) { mutableStateOf("") }
    var streamJob by remember(sessionId) { mutableStateOf<Job?>(null) }
    val dictating = field.on
    val toggleMic = rememberMic(field)

    BackHandler {
        if (VoiceHub.isDraftDictating) VoiceHub.stopAndKeep()
        onClose()
    }

    DisposableEffect(sessionId) {
        onDispose {
            streamJob?.cancel()
            streamJob = null
            if (VoiceHub.isDraftDictating) VoiceHub.stopAndKeep()
        }
    }

    suspend fun refreshFromServer() {
        try {
            val enc = URLEncoder.encode(sessionId, "UTF-8")
            val j = Net.getJson("/api/side?id=$enc")
            msgs.clear()
            msgs.addAll(parseSideMsgs(j.optJSONArray("msgs")))
            val parsedModels = parseSideModels(j.optJSONArray("models"))
            models = parsedModels
            val m = j.optString("model", "")
            if (parsedModels.any { it.id == m }) model = m
            else if (parsedModels.none { it.id == model }) model = parsedModels.first().id
            busy = j.optBoolean("busy", false)
            liveText = if (busy) j.optString("liveText", "") else ""
            errorText = ""
        } catch (e: CancellationException) {
            throw e
        } catch (e: me.icall.klonidesk.OfflineException) {
            errorText = if (msgs.isEmpty()) "Pas de réseau : tu peux quand même écrire ou dicter ta question, elle partira toute seule" else ""
        } catch (e: Exception) {
            errorText = e.message ?: "Impossible de charger le Side Chat"
        }
    }

    // hors ligne, ou dictee pas encore transcrite : la question attend sur le telephone et part toute seule
    fun keepQuestion(q: String, clips: List<me.icall.klonidesk.Clip>) {
        val body = JSONObject().put("id", sessionId).put("text", q).put("model", model)
        pendingQuote.trim().take(4000).let { if (it.isNotEmpty()) body.put("quote", it) }
        pendingQuote = ""; field.edit("")
        me.icall.klonidesk.Sessions.later { me.icall.klonidesk.Outbox.submit("/api/side/ask", body, clips = clips, waitMs = 0) }
    }
    fun sendQuestion(raw: String) {
        val q = raw.trim()
        if (q.isEmpty() || busy) return
        if (!me.icall.klonidesk.NetState.online.value) { keepQuestion(q, emptyList()); return }
        val qt = pendingQuote.trim().take(4000)
        field.edit("")
        pendingQuote = ""
        errorText = ""
        busy = true
        liveText = ""
        val tmpId = "tmp_" + System.currentTimeMillis()
        msgs.add(SideMsg(id = tmpId, role = "user", text = q, quote = qt))
        streamJob?.cancel()
        streamJob = scope.launch {
            try {
                val body = JSONObject()
                    .put("id", sessionId)
                    .put("text", q)
                    .put("model", model)
                    .put("stream", true)
                if (qt.isNotEmpty()) body.put("quote", qt)
                Net.postSse("/api/side/ask", body) { data ->
                    val o = try { JSONObject(data) } catch (e: Exception) { return@postSse }
                    withContext(Dispatchers.Main) {
                        when {
                            o.has("delta") -> {
                                liveText += o.optString("delta", "")
                            }
                            o.has("error") -> {
                                errorText = o.optString("error", "Erreur Side Chat")
                                busy = false
                                liveText = ""
                            }
                            o.optBoolean("done", false) -> {
                                val arr = o.optJSONArray("msgs")
                                if (arr != null) {
                                    msgs.clear()
                                    msgs.addAll(parseSideMsgs(arr))
                                } else {
                                    val mObj = o.optJSONObject("msg")
                                    if (mObj != null) msgs.addAll(parseSideMsgs(JSONArray().put(mObj)))
                                }
                                busy = false
                                liveText = ""
                            }
                        }
                    }
                }
                if (busy) {
                    busy = false
                    refreshFromServer()
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                errorText = if (e is me.icall.klonidesk.OfflineException) "Pas de réseau : ta question est remise dans la saisie" else e.message ?: "Erreur réseau"
                if (field.text.isBlank()) field.edit(q)
                msgs.removeAll { it.id == tmpId }
                busy = false
                liveText = ""
            }
        }
    }
    /** bouton Envoyer : les derniers mots dictes d'abord, puis le texte et les dictees en attente ensemble */
    fun sendDraft() {
        scope.launch {
            VoiceHub.settle()
            val clips = me.icall.klonidesk.Outbox.takeClips(field.key)
            val q = me.icall.klonidesk.Store.draft(field.key).trim()
            if (clips.isNotEmpty()) keepQuestion(q, clips) else sendQuestion(q)
        }
    }

    LaunchedEffect(sessionId, initialAskSeq) {
        if (initialQuote.isNotBlank()) {
            pendingQuote = initialQuote.trim().take(4000)
            onConsumeInitialQuote()
        }
        refreshFromServer()
        if (initialAsk.isNotBlank()) {
            val q = initialAsk
            onConsumeInitialAsk()
            if (!busy) sendQuestion(q) else field.edit(if (field.text.isBlank()) q else field.text.trimEnd() + "\n" + q)
        }
        while (busy && streamJob?.isActive != true) {
            delay(900)
            refreshFromServer()
        }
    }

    // une question gardee vient de partir : la reponse est chez le serveur
    LaunchedEffect(kept.size) { if (kept.isEmpty() && msgs.isNotEmpty() && !busy) refreshFromServer() }
    LaunchedEffect(msgs.size, liveText.length / 80, busy) {
        val total = msgs.size + (if (busy) 1 else 0) + (if (errorText.isNotEmpty()) 1 else 0)
        if (total > 0) listState.scrollToItem(total - 1)
    }

    // 24/12 : comme dans la discussion, la saisie est mesuree d'abord (480x640, clavier ouvert : elle etait ecrasee sous l'en-tete)
    var tiny by remember { mutableStateOf(false) }
    val dens = androidx.compose.ui.platform.LocalDensity.current
    Box(
        Modifier
            .fillMaxSize()
            .zIndex(30f)
            .background(Kc.bg)
            .onSizeChanged { z -> tiny = with(dens) { z.height.toDp() } < 230.dp }
    ) {
        Column(Modifier.fillMaxSize()) {
            Column(Modifier.weight(1f).fillMaxWidth().clipToBounds()) { // tout sauf la saisie
            // En-tete Side Chat (2 lignes compactes pour accueillir 2 a 4 fournisseurs sur petit ecran)
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(Kc.card)
                    .padding(horizontal = 10.dp, vertical = 7.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Column(Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("Side Chat", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
                            Text(
                                "/side",
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                color = Kc.clay,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(Kc.claySoft)
                                    .padding(horizontal = 6.dp, vertical = 1.dp)
                            )
                        }
                        Text(sessionTitle, fontSize = 11.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    Box(
                        Modifier
                            .size(32.dp)
                            .clip(CircleShape)
                            .clickable {
                                streamJob?.cancel()
                                scope.launch {
                                    runCatching { Net.post("/api/side/clear", JSONObject().put("id", sessionId)) }
                                    msgs.clear(); busy = false; liveText = ""; errorText = ""; pendingQuote = ""
                                }
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(Icons.Default.DeleteOutline, "Effacer", tint = Kc.mute, modifier = Modifier.size(18.dp))
                    }
                    Box(
                        Modifier
                            .size(32.dp)
                            .clip(CircleShape)
                            .clickable {
                                if (VoiceHub.isDraftDictating) VoiceHub.stopAndKeep()
                                onClose()
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(Icons.Default.Close, "Fermer", tint = Kc.ink, modifier = Modifier.size(19.dp))
                    }
                }
                // Selecteur de modele dynamique (Haiku / Sonnet / Gemini / Codex)
                if (!tiny) Row(
                    Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    for (m in models) {
                        val on = model == m.id
                        Text(
                            m.name,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (on) Color.White else Kc.mute,
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(if (on) Kc.clay else Kc.bg)
                                .border(1.dp, if (on) Kc.clay else Kc.line, RoundedCornerShape(999.dp))
                                .clickable(enabled = !busy) { model = m.id }
                                .padding(horizontal = 10.dp, vertical = 4.dp)
                        )
                    }
                }
            }
            Box(Modifier.fillMaxWidth().height(1.dp).background(Kc.line))

            // Fil des echanges Side Chat
            if (msgs.isEmpty() && !busy && errorText.isEmpty()) {
                Box(Modifier.weight(1f).fillMaxWidth().padding(18.dp), contentAlignment = Alignment.Center) {
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(Kc.card)
                            .border(1.dp, Kc.line, RoundedCornerShape(14.dp))
                            .padding(14.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text("Question rapide, zéro pollution", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
                        Text(
                            "Lit cette session en lecture seule sans interrompre le tour en cours ni remplir son contexte.",
                            fontSize = 12.sp,
                            color = Kc.mute,
                            lineHeight = 17.sp
                        )
                        Column(Modifier.fillMaxWidth().padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            for (starter in SIDE_STARTERS) {
                                Text(
                                    starter,
                                    fontSize = 12.5.sp,
                                    fontWeight = FontWeight.Medium,
                                    color = Kc.ink,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(Kc.bg)
                                        .border(1.dp, Kc.line, RoundedCornerShape(10.dp))
                                        .clickable { sendQuestion(starter) }
                                        .padding(horizontal = 11.dp, vertical = 8.dp)
                                )
                            }
                        }
                    }
                }
            } else {
                LazyColumn(
                    state = listState,
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    items(msgs, key = { it.id }) { m ->
                        if (m.role == "user") {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                                Column(
                                    Modifier
                                        .clip(RoundedCornerShape(14.dp, 14.dp, 4.dp, 14.dp))
                                        .background(Kc.claySoft)
                                        .border(1.dp, Kc.clay.copy(alpha = 0.25f), RoundedCornerShape(14.dp, 14.dp, 4.dp, 14.dp))
                                        .padding(horizontal = 11.dp, vertical = 8.dp)
                                ) {
                                    if (m.quote.isNotBlank()) {
                                        Text(
                                            m.quote.take(180),
                                            fontSize = 11.sp,
                                            color = Kc.mute,
                                            maxLines = 3,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.padding(bottom = 4.dp)
                                        )
                                    }
                                    Text(
                                        m.text,
                                        fontSize = textSize.sp,
                                        color = Kc.ink,
                                        style = TextStyle(textDirection = dirOf(m.text))
                                    )
                                }
                            }
                        } else {
                            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Box(
                                    Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(14.dp, 14.dp, 14.dp, 4.dp))
                                        .background(Kc.card)
                                        .border(1.dp, Kc.line, RoundedCornerShape(14.dp, 14.dp, 14.dp, 4.dp))
                                        .padding(horizontal = 11.dp, vertical = 9.dp)
                                ) {
                                    Markdown(m.text, textSize)
                                }
                                Row(
                                    Modifier.fillMaxWidth().padding(horizontal = 2.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    val sec = if (m.ms > 0) String.format("%.1f s", m.ms / 1000.0).replace('.', ',') else ""
                                    val ml = sideModelLabel(m.model)
                                    val meta = listOfNotNull(ml, sec.ifEmpty { null }, if (m.stopped) "interrompu" else null).joinToString(" · ")
                                    Text(meta, fontSize = 11.sp, color = Kc.mute, modifier = Modifier.weight(1f))
                                    Text(
                                        "Copier",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = Kc.ink,
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(Kc.card)
                                            .border(1.dp, Kc.line, RoundedCornerShape(8.dp))
                                            .clickable { sideCopyText(ctx, m.text) }
                                            .padding(horizontal = 8.dp, vertical = 3.dp)
                                    )
                                    Text(
                                        "↳ Saisie",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = Kc.clay,
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(Kc.claySoft)
                                            .clickable { onInsert(m.text.trim()) }
                                            .padding(horizontal = 8.dp, vertical = 3.dp)
                                    )
                                }
                            }
                        }
                    }
                    if (busy) {
                        item(key = "side_live") {
                            Column(
                                Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(14.dp, 14.dp, 14.dp, 4.dp))
                                    .background(Kc.card)
                                    .border(1.dp, Kc.clay.copy(alpha = 0.4f), RoundedCornerShape(14.dp, 14.dp, 14.dp, 4.dp))
                                    .padding(horizontal = 11.dp, vertical = 9.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Spinner(10)
                                    Text(
                                        if (liveText.isEmpty()) "Réflexion (${sideModelLabel(model)})…" else "Réponse en cours…",
                                        fontSize = 11.sp,
                                        color = Kc.mute
                                    )
                                }
                                if (liveText.isNotEmpty()) Markdown(liveText, textSize)
                            }
                        }
                    }
                    if (errorText.isNotEmpty()) {
                        item(key = "side_err") {
                            Text(
                                errorText,
                                fontSize = 12.sp,
                                color = Kc.err,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(Kc.errBg)
                                    .padding(10.dp)
                            )
                        }
                    }
                }
            }

            // Bandeau d'extrait cite (depuis le bouton /side d'un message)
            if (pendingQuote.isNotEmpty()) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .background(Kc.claySoft)
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        "Extrait : " + pendingQuote.replace(Regex("\\s+"), " ").take(120),
                        fontSize = 11.5.sp,
                        color = Kc.ink,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    Box(
                        Modifier
                            .size(24.dp)
                            .clip(CircleShape)
                            .clickable { pendingQuote = "" },
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(Icons.Default.Close, "Retirer l'extrait", tint = Kc.mute, modifier = Modifier.size(15.dp))
                    }
                }
            }

            }
            // Zone de saisie Side Chat + micro dictee
            Box(Modifier.fillMaxWidth().height(1.dp).background(Kc.line))
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(Kc.card)
                    .padding(horizontal = 8.dp, vertical = 8.dp),
                verticalAlignment = Alignment.Bottom,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Box(
                    Modifier
                        .size(38.dp)
                        .clip(CircleShape)
                        .background(if (dictating) Kc.errBg else Kc.bg)
                        .border(1.dp, if (dictating) Kc.err else Kc.line, CircleShape)
                        .clickable { toggleMic() },
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        if (dictating) Icons.Default.Stop else Icons.Default.Mic,
                        if (dictating) "Arrêter la dictée" else "Dicter",
                        tint = if (dictating) Kc.err else Kc.clay,
                        modifier = Modifier.size(19.dp)
                    )
                }
                Box(
                    Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(16.dp))
                        .background(Kc.bg)
                        .border(1.dp, if (dictating) Kc.err else Kc.line, RoundedCornerShape(16.dp))
                        .padding(horizontal = 12.dp, vertical = 9.dp)
                ) {
                    if (draft.isEmpty()) {
                        Text(if (dictating) "Écoute en cours…" else "Question rapide…", fontSize = 14.sp, color = if (dictating) Kc.err else Kc.mute)
                    }
                    BasicTextField(
                        value = draft,
                        onValueChange = { field.edit(it) },
                        textStyle = TextStyle(color = Kc.ink, fontSize = 14.sp, textDirection = dirOf(draft)),
                        cursorBrush = SolidColor(Kc.clay),
                        maxLines = 5,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                if (busy) {
                    Box(
                        Modifier
                            .size(38.dp)
                            .clip(CircleShape)
                            .background(Kc.err)
                            .clickable {
                                scope.launch { runCatching { Net.post("/api/side/stop", JSONObject().put("id", sessionId)) } }
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(Icons.Default.Stop, "Arrêter", tint = Color.White, modifier = Modifier.size(19.dp))
                    }
                } else {
                    val canSend = draft.isNotBlank() || dictating || me.icall.klonidesk.Outbox.draftClips(opsNow, field.key).isNotEmpty()
                    Box(
                        Modifier
                            .size(38.dp)
                            .clip(CircleShape)
                            .background(if (canSend) Kc.clay else Kc.line)
                            .clickable(enabled = canSend) { sendDraft() },
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(Icons.AutoMirrored.Filled.Send, "Envoyer", tint = Color.White, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }
    }
}
