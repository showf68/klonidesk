package me.icall.klonidesk.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.icall.klonidesk.Net
import me.icall.klonidesk.ReloginException
import me.icall.klonidesk.Sessions
import me.icall.klonidesk.Store
import org.json.JSONArray
import org.json.JSONObject

data class ClokRun(
    val id: String,
    val kind: String,
    val tickId: String,
    val jobId: String,
    val threadId: String,
    val title: String,
    val from: String,
    val mode: String,
    val engine: String,
    val model: String,
    val status: String,
    val active: Boolean,
    val startedAt: Long,
    val updatedAt: Long,
    val durationSec: Int,
    val summary: String,
    val currentAction: String,
    val logFile: String,
)

data class ClokAmpOption(val key: String, val label: String, val recommended: Boolean)

data class ClokAmpItem(
    val id: String,
    val token: String,
    val subject: String,
    val threadId: String,
    val agentEmail: String,
    val summary: String,
    val question: String,
    val createdAt: Long,
    val options: List<ClokAmpOption>,
)

data class ClokBestLaunch(
    val engine: String,
    val model: String,
    val account: String,
    val label: String,
    val load: Int?,
)

fun parseClokRun(o: JSONObject): ClokRun = ClokRun(
    id = o.optString("id"),
    kind = o.optString("kind", "tick"),
    tickId = o.optString("tickId"),
    jobId = o.optString("jobId"),
    threadId = o.optString("threadId"),
    title = o.optString("title").ifBlank { o.optString("id") },
    from = o.optString("from"),
    mode = o.optString("mode"),
    engine = o.optString("engine"),
    model = o.optString("model"),
    status = o.optString("status"),
    active = o.optBoolean("active"),
    startedAt = o.optLong("startedAt"),
    updatedAt = o.optLong("updatedAt"),
    durationSec = o.optInt("durationSec"),
    summary = o.optString("summary"),
    currentAction = o.optString("currentAction"),
    logFile = o.optString("logFile"),
)

fun parseClokAmp(o: JSONObject): ClokAmpItem {
    val optsArr = o.optJSONArray("options") ?: JSONArray()
    val opts = List(optsArr.length()) { i ->
        val x = optsArr.getJSONObject(i)
        ClokAmpOption(x.optString("key"), x.optString("label"), x.optBoolean("recommended"))
    }
    return ClokAmpItem(
        id = o.optString("id"),
        token = o.optString("token"),
        subject = o.optString("subject").ifBlank { "Décision #${o.optString("id")}" },
        threadId = o.optString("threadId"),
        agentEmail = o.optString("agentEmail"),
        summary = o.optString("summary"),
        question = o.optString("question"),
        createdAt = o.optLong("createdAt"),
        options = opts,
    )
}

fun parseClokBestLaunch(o: JSONObject?): ClokBestLaunch? {
    if (o == null || o.optString("model").isBlank()) return null
    return ClokBestLaunch(
        engine = o.optString("engine"),
        model = o.optString("model"),
        account = o.optString("account"),
        label = o.optString("label").ifBlank { o.optString("model") },
        load = if (o.isNull("load")) null else o.optInt("load"),
    )
}

fun clokFmtDur(secRaw: Int): String {
    val sec = maxOf(0, secRaw)
    if (sec < 60) return "${sec} s"
    val m = sec / 60; val s = sec % 60
    if (m < 60) return "$m min ${s.toString().padStart(2, '0')}"
    val h = m / 60; val rm = m % 60
    return "$h h ${rm.toString().padStart(2, '0')}"
}

fun clokShortModel(model: String, engine: String): String {
    val raw = model.ifBlank { engine }.ifBlank { "codex" }
    val cleaned = raw
        .replace(Regex("^gpt-[\\d.]+-", RegexOption.IGNORE_CASE), "")
        .replace(Regex("^claude-", RegexOption.IGNORE_CASE), "")
        .replace(Regex("^gemini-[\\d.]+-", RegexOption.IGNORE_CASE), "")
        .replace(Regex("-(low|medium|high|xhigh)$", RegexOption.IGNORE_CASE), "")
        .take(14)
    return cleaned.replaceFirstChar { it.uppercase() }
}

/** Choisit Sonnet ou Helium avec le plus de quota libre (aligne sur 76-clok-live.js). */
suspend fun clokPickModel(bestFromServer: ClokBestLaunch?): ClokBestLaunch {
    if (bestFromServer != null && bestFromServer.model.isNotBlank()) return bestFromServer
    try {
        val acc = Net.getJson("/api/accounts")
        data class Cand(val launch: ClokBestLaunch, val room: Boolean, val load: Int)
        val cands = mutableListOf<Cand>()
        val list = acc.optJSONArray("list")
        if (list != null) {
            for (i in 0 until list.length()) {
                val a = list.getJSONObject(i)
                if (a.optBoolean("pending") || a.optString("kind") == "routerlab" || a.optBoolean("askFirst")) continue
                val p5 = a.optJSONObject("h5")?.let { if (it.isNull("pct")) null else it.optInt("pct") }
                val p7 = a.optJSONObject("d7")?.let { if (it.isNull("pct")) null else it.optInt("pct") }
                val room = (p5 == null || p5 < 90) && (p7 == null || p7 < 95)
                val load = maxOf(p5 ?: 50, p7 ?: 50)
                cands.add(Cand(ClokBestLaunch("", "sonnet", a.optString("alias"), "Sonnet", load), room, load))
            }
        }
        val gg = acc.optJSONObject("google")
        if (gg != null && gg.optBoolean("available")) {
            val gl = gg.optJSONArray("list")
            if (gl != null) {
                for (i in 0 until gl.length()) {
                    val g = gl.getJSONObject(i)
                    val ge = g.optString("error")
                    if (g.optBoolean("pending") || g.optBoolean("askFirst") || ge.contains("non éligible", true) || ge.contains("connexion expirée", true)) continue
                    val gem = g.optJSONObject("gem")
                    val p5 = gem?.optJSONObject("h5")?.let { if (it.isNull("pct")) null else it.optInt("pct") }
                    val p7 = gem?.optJSONObject("d7")?.let { if (it.isNull("pct")) null else it.optInt("pct") }
                    val room = (p5 == null || p5 < 90) && (p7 == null || p7 < 95)
                    val load = maxOf(p5 ?: 50, p7 ?: 50)
                    cands.add(Cand(ClokBestLaunch("agy", "gemini-helium-medium", g.optString("alias"), "Helium", load), room, load))
                }
            }
        }
        cands.sortWith(compareByDescending<Cand> { it.room }.thenBy { it.load })
        if (cands.isNotEmpty()) return cands.first().launch
    } catch (_: Exception) { }
    return ClokBestLaunch("", "sonnet", "", "Sonnet", null)
}

/** 1 clic sur un AMP : cree la session KloniDesk AVANT de fermer l'AMP en silent_close, puis envoie le briefing complet. */
suspend fun clokStartAmpChat(
    ctx: Context,
    d: ClokAmpItem,
    bestLaunch: ClokBestLaunch?,
    openSession: (String) -> Unit,
): Boolean {
    return try {
        val pick = clokPickModel(bestLaunch)
        val newReq = JSONObject().put("title", d.subject)
        if (Store.newCwd.isNotBlank()) newReq.put("cwd", Store.newCwd)
        if (pick.engine.isNotBlank()) newReq.put("engine", pick.engine)
        if (pick.model.isNotBlank()) newReq.put("model", pick.model)
        if (pick.account.isNotBlank()) newReq.put("account", pick.account)
        val nw = Net.post("/api/new", newReq)
        val nid = nw.optString("id")
        if (nid.isBlank()) {
            Toast.makeText(ctx, "Impossible d'ouvrir la session (AMP conservé)", Toast.LENGTH_LONG).show()
            return false
        }
        val dec = try {
            Net.post("/api/clok/amp/decide", JSONObject().put("token", d.token).put("choice", "silent_close").put("comment", "[Ouvert en discussion dans KloniDesk Android]"))
        } catch (e: Exception) {
            JSONObject().put("ok", false).put("error", e.message ?: "erreur")
        }
        val ampClosed = dec.optBoolean("ok")
        val optsSummary = d.options.filter { it.key != "silent_close" }.joinToString("\n") { o ->
            "- " + (if (o.recommended) "[Recommandé par CLOK] " else "") + o.label
        }
        val prompt = listOfNotNull(
            "CLOK m'a envoyé cette demande de décision (AMP #${d.id}). " +
                if (ampClosed) "L'AMP vient d'être fermé en `silent_close` : CLOK ne touche plus à ce fil, on s'en occupe entièrement ici."
                else "Attention : la fermeture automatique de l'AMP a échoué — vérifie/ferme l'AMP #${d.id} avant d'agir.",
            "",
            "Sujet : ${d.subject}",
            d.threadId.takeIf { it.isNotBlank() }?.let { "Thread Gmail : $it" },
            d.agentEmail.takeIf { it.isNotBlank() }?.let { "Demandeur : $it" },
            d.summary.takeIf { it.isNotBlank() }?.let { "\nInvestigation déjà faite par CLOK :\n$it" },
            d.question.takeIf { it.isNotBlank() }?.let { "\nQuestion que CLOK me posait :\n$it" },
            optsSummary.takeIf { it.isNotBlank() }?.let { "\nPistes que CLOK avait listées :\n$it" },
            "\nExplique-moi clairement et simplement en français où on en est et quelle est la situation exacte (vérifie le fil Gmail, le code ou la base si besoin pour que tout soit clair), quels sont les enjeux/risques, puis donne-moi ton conseil concret sur ce que tu me recommandes de faire. Ne modifie rien et n'envoie aucun email avant mon feu vert.",
        ).joinToString("\n").replace(Regex("\n{3,}"), "\n\n")

        openSession(nid)
        val sr = try { Net.post("/api/send", JSONObject().put("id", nid).put("text", prompt)) } catch (_: Exception) { JSONObject() }
        if (!sr.optBoolean("ok")) Store.setDraft(nid, prompt)
        val freeTxt = pick.load?.let { " · ${maxOf(0, 100 - it)} % libre" }.orEmpty()
        Toast.makeText(
            ctx,
            if (ampClosed) "AMP fermé · ouvert en ${pick.label}$freeTxt"
            else "⚠️ Session ouverte (${pick.label}), fermeture AMP échouée",
            Toast.LENGTH_LONG,
        ).show()
        true
    } catch (e: Exception) {
        me.icall.klonidesk.toastErr(ctx, e)
        false
    }
}

suspend fun clokCloseAmpSilent(ctx: Context, d: ClokAmpItem): Boolean {
    return try {
        val r = Net.post("/api/clok/amp/decide", JSONObject().put("token", d.token).put("choice", "silent_close").put("comment", "[Fermé depuis KloniDesk Android]"))
        if (r.optBoolean("ok")) {
            Toast.makeText(ctx, "AMP fermé (CLOK ne répond pas)", Toast.LENGTH_SHORT).show()
            true
        } else {
            Toast.makeText(ctx, "Erreur fermeture AMP : " + r.optString("error", r.optString("message", "?")), Toast.LENGTH_LONG).show()
            false
        }
    } catch (e: Exception) {
        me.icall.klonidesk.toastErr(ctx, e)
        false
    }
}

suspend fun clokTakeOverRun(
    ctx: Context,
    item: ClokRun,
    stopFirst: Boolean,
    bestLaunch: ClokBestLaunch?,
    openSession: (String) -> Unit,
): Boolean {
    return try {
        var stopNote = ""
        if (stopFirst) {
            val st = Net.post("/api/clok/stop", JSONObject().put("id", item.id).put("threadId", item.threadId))
            if (!st.optBoolean("ok")) {
                Toast.makeText(ctx, "Arrêt CLOK échoué : " + st.optString("error", st.optString("message", "?")), Toast.LENGTH_LONG).show()
                return false
            }
            stopNote = "Le run CLOK actif vient d'être arrêté proprement et verrouillé (statut SKIPPED / cancelled — CLOK ne répondra pas en double)."
        }
        val pick = clokPickModel(bestLaunch)
        val newReq = JSONObject().put("title", item.title)
        if (Store.newCwd.isNotBlank()) newReq.put("cwd", Store.newCwd)
        if (pick.engine.isNotBlank()) newReq.put("engine", pick.engine)
        if (pick.model.isNotBlank()) newReq.put("model", pick.model)
        if (pick.account.isNotBlank()) newReq.put("account", pick.account)
        val r = Net.post("/api/new", newReq)
        val nid = r.optString("id")
        if (nid.isBlank()) {
            Toast.makeText(ctx, "Impossible d'ouvrir une session", Toast.LENGTH_LONG).show()
            return false
        }
        val ctxText = listOfNotNull(
            "Reprise manuelle d'une session ${if (item.kind == "clop") "CLOP" else "CLOK"} : ${item.title}",
            stopNote.takeIf { it.isNotBlank() },
            item.threadId.takeIf { it.isNotBlank() }?.let { "Thread Gmail : $it" },
            item.from.takeIf { it.isNotBlank() }?.let { "Expéditeur / Origine : $it" },
            item.logFile.takeIf { it.isNotBlank() }?.let { "Journal : $it" },
            item.summary.takeIf { it.isNotBlank() }?.let { "Résumé CLOK : $it" },
            "",
            "Ma consigne : ",
        ).joinToString("\n")
        Store.setDraft(nid, ctxText)
        openSession(nid)
        Toast.makeText(ctx, (if (stopFirst) "Tick CLOK stoppé · " else "") + "Contexte prêt en ${pick.label}", Toast.LENGTH_LONG).show()
        true
    } catch (e: Exception) {
        me.icall.klonidesk.toastErr(ctx, e)
        false
    }
}

private data class ClokHeaderMsg(val num: Int, val fromName: String, val fromEmail: String, val date: String, val body: String)
private data class ClokHeaderData(
    val kind: String,
    val tickId: String,
    val threadId: String,
    val title: String,
    val fromName: String,
    val fromEmail: String,
    val model: String,
    val active: Boolean,
    val status: String,
    val startedAt: Long,
    val messages: List<ClokHeaderMsg>,
    val promptText: String,
    val promptTotalBytes: Int,
    val promptTruncated: Boolean,
)

private sealed class ClokFeedItem(val key: String) {
    class TextBlock(key: String, val text: String) : ClokFeedItem(key)
    class ThinkBlock(key: String, val text: String) : ClokFeedItem(key)
    class ToolBlock(key: String, val toolId: String, val name: String, val input: String, val output: String = "", val isError: Boolean = false, val done: Boolean = false) : ClokFeedItem(key)
    class Notice(key: String, val text: String, val isError: Boolean = false) : ClokFeedItem(key)
}

/** Suivi en direct lecture seule d'un run CLOK / CLOP via SSE /api/clok/feed + Stopper & reprendre ici. */
@Composable
fun ClokLiveScreen(
    run: ClokRun,
    canStop: Boolean,
    bestLaunch: ClokBestLaunch?,
    back: () -> Unit,
    openSession: (String) -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var header by remember(run.id) { mutableStateOf<ClokHeaderData?>(null) }
    val items = remember(run.id) { mutableStateListOf<ClokFeedItem>() }
    var isLive by remember(run.id) { mutableStateOf(run.active) }
    var connecting by remember(run.id) { mutableStateOf(true) }
    var err by remember(run.id) { mutableStateOf("") }
    var tick by remember(run.id) { mutableIntStateOf(0) }
    var stopArm by remember(run.id) { mutableStateOf(false) }
    var busy by remember(run.id) { mutableStateOf(false) }
    val lazy = rememberLazyListState()
    val narrow = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp < 380

    LaunchedEffect(stopArm) { if (stopArm) { delay(4000); stopArm = false } }

    fun copyTxt(txt: String, msg: String) {
        val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText("CLOK", txt))
        Toast.makeText(ctx, msg, Toast.LENGTH_SHORT).show()
    }

    LaunchedEffect(run.id, tick) {
        items.clear()
        connecting = true
        err = ""
        var seq = 0
        try {
            val encoded = java.net.URLEncoder.encode(run.id, "UTF-8")
            Net.sse("/api/clok/feed?id=$encoded") { raw ->
                val o = try { JSONObject(raw) } catch (_: Exception) { return@sse }
                val type = o.optString("type")
                when (type) {
                    "kloni" -> when (o.optString("subtype")) {
                        "clok_header" -> {
                            val mArr = o.optJSONArray("messages") ?: JSONArray()
                            val msgs = List(mArr.length()) { i ->
                                val m = mArr.getJSONObject(i)
                                ClokHeaderMsg(m.optInt("num", i + 1), m.optString("fromName"), m.optString("fromEmail"), m.optString("date"), m.optString("body"))
                            }
                            header = ClokHeaderData(
                                kind = o.optString("kind", run.kind),
                                tickId = o.optString("tickId"),
                                threadId = o.optString("threadId"),
                                title = o.optString("title", run.title),
                                fromName = o.optString("fromName"),
                                fromEmail = o.optString("fromEmail"),
                                model = o.optString("model", run.model),
                                active = o.optBoolean("active"),
                                status = o.optString("status"),
                                startedAt = o.optLong("startedAt"),
                                messages = msgs,
                                promptText = o.optString("promptText"),
                                promptTotalBytes = o.optInt("promptTotalBytes"),
                                promptTruncated = o.optBoolean("promptTruncated"),
                            )
                            isLive = o.optBoolean("active")
                        }
                        "replay_end" -> {
                            connecting = false
                            isLive = o.optString("status") == "working"
                        }
                        "notice" -> {
                            val txt = o.optString("text")
                            if (txt.isNotBlank()) items.add(ClokFeedItem.Notice("n${++seq}", txt))
                        }
                    }
                    "assistant" -> {
                        val content = o.optJSONObject("message")?.optJSONArray("content") ?: return@sse
                        for (i in 0 until content.length()) {
                            val c = content.optJSONObject(i) ?: continue
                            when (c.optString("type")) {
                                "text" -> {
                                    val t = c.optString("text").trim()
                                    if (t.isNotEmpty()) items.add(ClokFeedItem.TextBlock("t${++seq}", t))
                                }
                                "thinking" -> {
                                    val t = c.optString("thinking").trim()
                                    if (t.isNotEmpty()) items.add(ClokFeedItem.ThinkBlock("k${++seq}", t))
                                }
                                "tool_use" -> {
                                    val tid = c.optString("id").ifBlank { "tu${++seq}" }
                                    val name = c.optString("name", "outil")
                                    val inp = c.optJSONObject("input")?.let { j ->
                                        j.optString("command").ifBlank { j.optString("file_path") }.ifBlank { j.optString("pattern") }.ifBlank { j.toString().take(180) }
                                    }.orEmpty()
                                    items.add(ClokFeedItem.ToolBlock("u$tid", tid, name, inp))
                                }
                            }
                        }
                    }
                    "user" -> {
                        val content = o.optJSONObject("message")?.optJSONArray("content") ?: return@sse
                        for (i in 0 until content.length()) {
                            val c = content.optJSONObject(i) ?: continue
                            if (c.optString("type") == "tool_result") {
                                val tid = c.optString("tool_use_id")
                                val out = c.optString("content").take(2500)
                                val isErr = c.optBoolean("is_error")
                                val at = items.indexOfLast { it is ClokFeedItem.ToolBlock && it.toolId == tid }
                                if (at >= 0) {
                                    val old = items[at] as ClokFeedItem.ToolBlock
                                    items[at] = ClokFeedItem.ToolBlock(old.key, old.toolId, old.name, old.input, out, isErr, true)
                                }
                            }
                        }
                    }
                    "result" -> {
                        isLive = false
                        connecting = false
                        val isErr = o.optBoolean("is_error")
                        val rTxt = o.optString("result")
                        items.add(ClokFeedItem.Notice("r${++seq}", if (isErr) "⛔ Terminé en erreur" + (if (rTxt.isNotBlank()) " : $rTxt" else "") else "✓ Run terminé", isError = isErr))
                    }
                }
            }
        } catch (e: ReloginException) {
            Sessions.relogin.value = true
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            err = e.message ?: "flux interrompu"
        }
        connecting = false
    }

    LaunchedEffect(items.size) {
        if (items.isNotEmpty() && isLive) {
            try { lazy.animateScrollToItem(items.size) } catch (_: Exception) { }
        }
    }

    Column(Modifier.fillMaxSize().background(Kc.bg)) {
        // --- En-tete ---
        Row(
            Modifier.fillMaxWidth().background(Kc.card).padding(horizontal = 4.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = back, modifier = Modifier.size(40.dp)) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour", tint = Kc.ink)
            }
            Column(Modifier.weight(1f)) {
                Text(
                    header?.title ?: run.title,
                    fontSize = if (narrow) 14.sp else 15.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = Kc.ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = TextStyle(textDirection = dirOf(header?.title ?: run.title)),
                )
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    Box(Modifier.size(7.dp).background(if (isLive) Kc.ok else if (run.status == "error") Kc.err else Kc.mute, CircleShape))
                    val mdl = clokShortModel(header?.model ?: run.model, run.engine)
                    Text(
                        "${if (run.kind == "clop") "CLOP" else "CLOK"} · lecture seule · $mdl",
                        fontSize = 11.sp,
                        color = Kc.mute,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            IconButton(onClick = { tick++ }, modifier = Modifier.size(38.dp)) {
                if (connecting) Spinner(14, Kc.clay)
                else Icon(Icons.Default.Refresh, "Recharger", tint = Kc.ink, modifier = Modifier.size(19.dp))
            }
        }
        HorizontalDivider(color = Kc.line)

        if (err.isNotEmpty()) {
            Text("⚠ $err", color = Kc.err, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp))
        }

        // --- Fil live ---
        LazyColumn(
            Modifier.weight(1f).fillMaxWidth(),
            state = lazy,
            contentPadding = PaddingValues(horizontal = if (narrow) 8.dp else 12.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            header?.let { h ->
                item(key = "hdr") { ClokHeaderCard(h, onCopy = ::copyTxt) }
            }
            if (connecting && items.isEmpty()) {
                item(key = "load") {
                    Row(Modifier.fillMaxWidth().padding(vertical = 24.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                        Spinner(16, Kc.clay); Spacer(Modifier.width(8.dp))
                        Text("Connexion au flux CLOK…", fontSize = 13.sp, color = Kc.mute)
                    }
                }
            }
            itemsIndexed(items, key = { _, it -> it.key }) { _, it ->
                when (it) {
                    is ClokFeedItem.TextBlock -> {
                        Box(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.card)
                                .border(1.dp, Kc.line, RoundedCornerShape(14.dp))
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                        ) {
                            SelectionContainer { Markdown(it.text, Store.textSizeState.intValue) }
                        }
                    }
                    is ClokFeedItem.ThinkBlock -> {
                        var exp by remember(it.key) { mutableStateOf(false) }
                        Column(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.code.copy(alpha = 0.7f))
                                .clickable { exp = !exp }
                                .padding(horizontal = 11.dp, vertical = 8.dp),
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Réflexion", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.weight(1f))
                                Icon(if (exp) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown, null, tint = Kc.mute, modifier = Modifier.size(16.dp))
                            }
                            if (exp) {
                                Text(it.text, fontSize = 12.sp, lineHeight = 17.sp, color = Kc.mute, modifier = Modifier.padding(top = 6.dp), style = TextStyle(textDirection = dirOf(it.text)))
                            }
                        }
                    }
                    is ClokFeedItem.ToolBlock -> {
                        var exp by remember(it.key) { mutableStateOf(false) }
                        val borderC = if (it.isError) Kc.err.copy(alpha = 0.5f) else Kc.line
                        Column(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.card)
                                .border(1.dp, borderC, RoundedCornerShape(12.dp))
                                .animateContentSize(tween(160))
                                .clickable { exp = !exp }
                                .padding(horizontal = 11.dp, vertical = 8.dp),
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Box(Modifier.size(7.dp).background(if (it.isError) Kc.err else if (it.done) Kc.ok else Kc.work, CircleShape))
                                Text(it.name, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
                                if (it.input.isNotBlank()) {
                                    Text(it.input, fontSize = 11.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                } else {
                                    Spacer(Modifier.weight(1f))
                                }
                                Icon(if (exp) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown, null, tint = Kc.mute, modifier = Modifier.size(16.dp))
                            }
                            if (exp) {
                                if (it.input.isNotBlank()) {
                                    Text(it.input, fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = Kc.ink, modifier = Modifier.padding(top = 6.dp))
                                }
                                if (it.output.isNotBlank()) {
                                    Text(
                                        it.output,
                                        fontSize = 11.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = if (it.isError) Kc.err else Kc.mute,
                                        modifier = Modifier.padding(top = 6.dp).fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Kc.bg).padding(8.dp),
                                    )
                                }
                            }
                        }
                    }
                    is ClokFeedItem.Notice -> {
                        Text(
                            it.text,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (it.isError) Kc.err else Kc.mute,
                            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                                .background(if (it.isError) Kc.errBg else Kc.code.copy(alpha = 0.6f))
                                .padding(horizontal = 11.dp, vertical = 7.dp),
                        )
                    }
                }
            }
        }

        // --- Barre d'action en bas : Stopper & reprendre ici / Reprendre ici ---
        HorizontalDivider(color = Kc.line)
        val canStopNow = isLive && canStop
        Row(
            Modifier.fillMaxWidth().background(Kc.card).navigationBarsPadding().padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Column(Modifier.weight(1f)) {
                Text(if (isLive) "En cours (lecture seule)" else "Run terminé", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
                if (run.threadId.isNotBlank()) Text("Thread ${run.threadId}", fontSize = 10.5.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Row(
                Modifier.height(40.dp).clip(RoundedCornerShape(999.dp))
                    .background(if (stopArm) Kc.err else if (canStopNow) Kc.err.copy(alpha = 0.14f) else Kc.clay)
                    .border(1.dp, if (canStopNow) Kc.err else Kc.clay, RoundedCornerShape(999.dp))
                    .clickable(enabled = !busy) {
                        if (canStopNow && !stopArm) {
                            stopArm = true
                            return@clickable
                        }
                        stopArm = false
                        busy = true
                        scope.launch {
                            clokTakeOverRun(ctx, run, canStopNow, bestLaunch, openSession)
                            busy = false
                        }
                    }
                    .padding(horizontal = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (busy) Spinner(13, if (canStopNow && !stopArm) Kc.err else Color.White)
                Text(
                    when {
                        busy -> if (canStopNow) "Arrêt…" else "Ouverture…"
                        stopArm -> "Confirmer : stopper ?"
                        canStopNow -> "⏹ Stopper & reprendre"
                        else -> "Reprendre ici"
                    },
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (canStopNow && !stopArm) Kc.err else Color.White,
                    maxLines = 1,
                )
            }
        }
    }
}

@Composable
private fun ClokHeaderCard(h: ClokHeaderData, onCopy: (String, String) -> Unit) {
    var msgExp by remember { mutableStateOf(false) }
    var threadExp by remember { mutableStateOf(false) }
    var promptExp by remember { mutableStateOf(false) }
    val stCol = if (h.active) Kc.ok else if (h.status == "error") Kc.err else Kc.mute
    val stLbl = if (h.active) "En cours" else if (h.status == "error") "Erreur" else "Terminée"
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.card)
            .border(1.dp, Kc.line, RoundedCornerShape(14.dp))
            .animateContentSize(tween(160))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(7.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
                if (h.kind == "clop") "CLOP" else "CLOK",
                fontSize = 10.sp,
                fontWeight = FontWeight.ExtraBold,
                color = Color.White,
                modifier = Modifier.clip(RoundedCornerShape(5.dp)).background(Color(0xFF7C5CBF)).padding(horizontal = 6.dp, vertical = 2.dp),
            )
            if (h.model.isNotBlank()) {
                Text(clokShortModel(h.model, ""), fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.clip(RoundedCornerShape(5.dp)).background(Kc.code).padding(horizontal = 6.dp, vertical = 2.dp))
            }
            Text(stLbl, fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = stCol)
            Spacer(Modifier.weight(1f))
            if (h.threadId.isNotBlank()) {
                Row(
                    Modifier.clip(RoundedCornerShape(6.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(6.dp))
                        .clickable { onCopy(h.threadId, "Thread copié : ${h.threadId}") }
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    Icon(Icons.Default.ContentCopy, null, tint = Kc.mute, modifier = Modifier.size(11.dp))
                    Text(h.threadId.take(10), fontSize = 10.sp, color = Kc.mute)
                }
            }
        }
        Text(h.title, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Kc.ink, style = TextStyle(textDirection = dirOf(h.title)))
        if (h.fromName.isNotBlank() || h.fromEmail.isNotBlank()) {
            val fromStr = listOf(h.fromName, h.fromEmail.takeIf { it.isNotBlank() }?.let { "<$it>" }).filterNotNull().filter { it.isNotBlank() }.joinToString(" ")
            Text("De : $fromStr", fontSize = 12.sp, color = Kc.mute, style = TextStyle(textDirection = dirOf(fromStr)))
        }
        val lastMsg = h.messages.lastOrNull()
        if (lastMsg != null && lastMsg.body.isNotBlank()) {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Kc.bg).padding(10.dp)) {
                Text(
                    lastMsg.body,
                    fontSize = 12.5.sp,
                    lineHeight = 18.sp,
                    color = Kc.ink,
                    maxLines = if (msgExp) Int.MAX_VALUE else 4,
                    overflow = TextOverflow.Ellipsis,
                    style = TextStyle(textDirection = dirOf(lastMsg.body)),
                )
                if (lastMsg.body.length > 220) {
                    Text(
                        if (msgExp) "Réduire" else "Lire le message en entier",
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = Kc.clay,
                        modifier = Modifier.padding(top = 5.dp).clickable { msgExp = !msgExp },
                    )
                }
            }
        }
        if (h.messages.size > 1) {
            Row(Modifier.fillMaxWidth().clickable { threadExp = !threadExp }.padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Voir tout le fil (${h.messages.size} messages)", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Kc.clay, modifier = Modifier.weight(1f))
                Icon(if (threadExp) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown, null, tint = Kc.clay, modifier = Modifier.size(16.dp))
            }
            if (threadExp) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (m in h.messages) {
                        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Kc.bg).padding(8.dp)) {
                            Text("#${m.num} · ${m.fromName.ifBlank { m.fromEmail }} ${m.date}".trim(), fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
                            if (m.body.isNotBlank()) Text(m.body, fontSize = 12.sp, color = Kc.ink, style = TextStyle(textDirection = dirOf(m.body)), modifier = Modifier.padding(top = 3.dp))
                        }
                    }
                }
            }
        }
        if (h.promptText.isNotBlank()) {
            val kb = maxOf(1, (h.promptTotalBytes.takeIf { it > 0 } ?: h.promptText.length) / 1024)
            Row(Modifier.fillMaxWidth().clickable { promptExp = !promptExp }.padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Prompt complet ($kb Ko)", fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.mute, modifier = Modifier.weight(1f))
                Text(
                    "Copier",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = Kc.clay,
                    modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(Kc.claySoft).clickable { onCopy(h.promptText, "Prompt copié") }.padding(horizontal = 8.dp, vertical = 3.dp),
                )
                Spacer(Modifier.width(4.dp))
                Icon(if (promptExp) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown, null, tint = Kc.mute, modifier = Modifier.size(16.dp))
            }
            if (promptExp) {
                SelectionContainer {
                    Text(
                        h.promptText.take(24000),
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                        color = Kc.ink,
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Kc.bg).padding(8.dp),
                        style = TextStyle(textDirection = dirOf(h.promptText)),
                    )
                }
            }
        }
    }
}

/** Ligne d'une session CLOK / CLOP dans l'onglet « CLOK » de SessionsScreen. */
@Composable
fun ClokRunRow(item: ClokRun, compact: Boolean = false, onClick: () -> Unit) {
    val isAct = item.active
    val isErr = item.status == "error"
    val dotCol = if (isAct) Kc.ok else if (isErr) Kc.err else Kc.mute
    val mdl = clokShortModel(item.model, item.engine)
    val mdlCol = modelColor(item.model.ifBlank { item.engine })
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.card)
            .border(1.dp, if (isAct) Kc.ok.copy(alpha = 0.4f) else if (isErr) Kc.err.copy(alpha = 0.4f) else Kc.line, RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = if (compact) 9.dp else 11.dp, vertical = if (compact) 7.dp else 9.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Box(Modifier.size(7.dp).background(dotCol, CircleShape))
            Text(
                item.title,
                fontSize = if (compact) 12.5.sp else 13.5.sp,
                fontWeight = if (isAct) FontWeight.Bold else FontWeight.SemiBold,
                color = Kc.ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                style = TextStyle(textDirection = dirOf(item.title)),
                modifier = Modifier.weight(1f),
            )
            Text(clokFmtDur(item.durationSec), fontSize = 10.5.sp, color = Kc.mute)
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            Text(
                mdl,
                fontSize = 9.5.sp,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                modifier = Modifier.clip(RoundedCornerShape(5.dp)).background(mdlCol).padding(horizontal = 5.dp, vertical = 0.5.dp),
            )
            if (item.kind == "clop") {
                Text(
                    "CLOP",
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color(0xFF7C5CBF),
                    modifier = Modifier.clip(RoundedCornerShape(5.dp)).background(Color(0xFF7C5CBF).copy(alpha = 0.14f)).padding(horizontal = 5.dp, vertical = 0.5.dp),
                )
            }
            val stTxt = when {
                isAct -> "Travaille…"
                isErr -> "Erreur"
                item.updatedAt > 0 -> ago(item.updatedAt)
                else -> "Terminé"
            }
            Text("· $stTxt", fontSize = 10.5.sp, color = if (isAct) Kc.ok else if (isErr) Kc.err else Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (isAct && item.currentAction.isNotBlank()) {
            Text(
                item.currentAction,
                fontSize = 11.sp,
                color = Kc.mute,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                style = TextStyle(textDirection = dirOf(item.currentAction)),
            )
        }
    }
}
