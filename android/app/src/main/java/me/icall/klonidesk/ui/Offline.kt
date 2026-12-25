package me.icall.klonidesk.ui

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.pm.PackageManager
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import kotlinx.coroutines.flow.collectLatest
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.icall.klonidesk.NetState
import me.icall.klonidesk.Op
import me.icall.klonidesk.Outbox
import me.icall.klonidesk.Store
import me.icall.klonidesk.VoiceHub

/*
 * Pieces communes du mode hors ligne (22/12) :
 *  - DictField / DictBox : un champ de texte qui se dicte, dont le brouillon survit a la fermeture de l'ecran, et ou le texte d'une dictee
 *    faite sans reseau vient se poser tout seul plus tard (cle : « mailnote:<id> », « reply:<id> », « side:<session> »...) ;
 *  - PendingClips : les dictees de ce champ qui attendent le reseau ;
 *  - NetBar : le bandeau fin « Hors ligne · 3 en attente » et sa feuille de detail.
 */

class DictField(val key: String) {
    var text by mutableStateOf(Store.draft(key))
        private set
    /** la dictee en cours ecrit dans CE champ */
    val on: Boolean get() = VoiceHub.isDraftDictating && VoiceHub.draftKey == key
    /** saisie au clavier : pendant une dictee, le texte tape gagne (la dictee s'arrete en gardant le sien) */
    fun edit(v: String) { if (on) VoiceHub.syncManualEdit(VoiceHub.DRAFT_SID, v); show(v); Store.setDraft(key, v) }
    fun show(v: String) { text = v }
    fun reread() { text = Store.draft(key) }
}

@Composable
fun rememberDictField(key: String): DictField {
    val f = remember(key) { DictField(key) }
    val tick = VoiceHub.deliverTick
    LaunchedEffect(tick, key) { f.reread() }
    return f
}

/** bouton micro d'un DictField : demande l'autorisation la premiere fois, puis marche / arret */
@Composable
fun rememberMic(f: DictField): () -> Unit {
    val ctx = LocalContext.current
    fun go() = VoiceHub.startDraft(f.key, f.text) { f.show(it) }
    val perm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) go() else Toast.makeText(ctx, "Micro refusé : autorise-le dans les réglages", Toast.LENGTH_LONG).show()
    }
    return {
        if (f.on) VoiceHub.stopAndKeep()
        else if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) go()
        else perm.launch(Manifest.permission.RECORD_AUDIO)
    }
}

/** champ de texte avec micro a droite, etat de la dictee et dictees en attente dessous */
@Composable
fun DictBox(f: DictField, hint: String, modifier: Modifier = Modifier, maxLines: Int = 6, max: Int = 4000) {
    val mic = rememberMic(f)
    Column(modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.bg).border(1.dp, if (f.on) Kc.err.copy(alpha = 0.6f) else Kc.line, RoundedCornerShape(14.dp)).padding(start = 12.dp, end = 5.dp, top = 5.dp, bottom = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            BasicTextField(
                f.text, { f.edit(it.take(max)) },
                Modifier.weight(1f).padding(vertical = 5.dp).heightIn(min = 34.dp),
                textStyle = TextStyle(fontSize = 14.sp, lineHeight = 19.sp, color = Kc.ink, textDirection = dirOf(f.text)),
                cursorBrush = SolidColor(Kc.clay), maxLines = maxLines,
                decorationBox = { inner -> Box(contentAlignment = Alignment.CenterStart) { if (f.text.isEmpty()) Text(hint, fontSize = 13.5.sp, color = Kc.mute); inner() } },
            )
            Box(Modifier.padding(start = 6.dp).size(42.dp).clip(CircleShape).background(if (f.on) Kc.err else Kc.clay).clickable(onClick = mic), contentAlignment = Alignment.Center) {
                Icon(if (f.on) Icons.Default.Stop else Icons.Default.Mic, if (f.on) "Arrêter la dictée" else "Dicter", tint = Color.White, modifier = Modifier.size(20.dp))
            }
        }
        DictState(f)
        PendingClips(f.key)
    }
}

@Composable
fun DictState(f: DictField) {
    if (!f.on) return
    Row(Modifier.padding(top = 6.dp, start = 2.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Box(Modifier.size(8.dp).background(Kc.err, CircleShape))
        Text(VoiceHub.stateText.ifBlank { "Écoute… parle maintenant" }, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Kc.err)
    }
}

/** 24/12 : le micro ne livre aucun son : une ligne a part, l'indication dans la saisie est cachee des qu'un brouillon y est ecrit */
@Composable
fun DeafRow(why: String) = Row(
    Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 3.dp).clip(RoundedCornerShape(12.dp)).background(Kc.warn.copy(alpha = 0.13f)).border(1.dp, Kc.warn.copy(alpha = 0.45f), RoundedCornerShape(12.dp)).padding(horizontal = 11.dp, vertical = 8.dp),
    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp),
) {
    Icon(Icons.Default.Mic, null, tint = Kc.warn, modifier = Modifier.size(16.dp))
    Text("Je n'entends rien : $why", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink, maxLines = 2)
}

/** dictees de ce champ faites sans reseau : leur texte viendra tout seul */
@Composable
fun PendingClips(key: String, modifier: Modifier = Modifier) {
    val ops by Outbox.ops.collectAsState()
    val mine = Outbox.draftClips(ops, key)
    if (mine.isEmpty()) return
    Column(modifier.padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) { for (o in mine) ClipRow(o, o.look) }
}

@Composable
private fun ClipRow(o: Op, look: String) {
    val c = if (look.startsWith("true")) Kc.err else Kc.warn
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(c.copy(alpha = 0.10f)).border(1.dp, c.copy(alpha = 0.35f), RoundedCornerShape(12.dp)).padding(start = 10.dp, end = 3.dp, top = 3.dp, bottom = 3.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(Icons.Default.Mic, null, tint = c, modifier = Modifier.size(15.dp))
        val t = o.clips.joinToString(" + ") { it.label }
        Text(
            if (o.failed) "Dictée $t : ${o.err}" else if (o.running) "Dictée $t · transcription…" else "Dictée $t gardée · le texte arrive avec le réseau",
            fontSize = 12.sp, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
        )
        if (o.failed) Small("Réessayer", Kc.clay) { Outbox.retry(o) }
        DropBtn(o)
    }
}

@Composable
fun Small(t: String, c: Color, onClick: () -> Unit) =
    Text(t, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = c, maxLines = 1, modifier = Modifier.clip(RoundedCornerShape(999.dp)).clickable(onClick = onClick).padding(horizontal = 9.dp, vertical = 8.dp))

/** supprimer = jeter pour de bon ce qui n'est pas parti : toujours en deux appuis */
@Composable
fun DropBtn(o: Op) {
    var arm by remember(o.id) { mutableStateOf(false) }
    LaunchedEffect(arm) { if (arm) { delay(3500); arm = false } }
    Small(if (arm) "Supprimer ?" else "✕", if (arm) Kc.err else Kc.mute) { if (arm) { if (!o.running) Outbox.drop(o) } else arm = true }
}

fun copyText(ctx: Context, t: String) {
    (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("KloniDesk", t))
    Toast.makeText(ctx, "Copié", Toast.LENGTH_SHORT).show()
}

private fun since(at: Long): String {
    val m = (System.currentTimeMillis() - at) / 60_000
    return if (m < 1) "à l'instant" else if (m < 60) "il y a $m min" else if (m < 1440) "il y a ${m / 60} h" else "il y a ${m / 1440} j"
}

/** Bandeau fin, seulement quand il y a quelque chose a savoir. Un appui ouvre le detail de ce qui attend. */
@Composable
fun NetBar(openSession: (String) -> Unit) {
    val online by NetState.online.collectAsState()
    val all by Outbox.ops.collectAsState()
    val ops = all.filter { !it.silent }
    val bad = ops.count { it.failed }
    val wait = ops.count { !it.failed && !it.awaited && it.sentAt == 0L && it.next < System.currentTimeMillis() + 3_600_000 }
    var sheet by remember { mutableStateOf(false) }
    // une coupure d'une seconde ne fait pas clignoter le haut de l'ecran
    var show by remember { mutableStateOf(false) }
    val on = !online || bad > 0 || wait > 0
    LaunchedEffect(on) { if (on) { if (bad == 0) delay(1500); show = true } else show = false }
    if (show && on) {
        val c = if (bad > 0) Kc.err else if (!online) Kc.mute else Kc.ok
        val t = when {
            bad > 0 -> (if (bad > 1) "$bad actions n'ont pas pu partir" else "1 action n'a pas pu partir") + (if (wait > 0) " · $wait en attente" else "")
            !online -> "Hors ligne" + (if (wait > 0) " · $wait en attente, rien n'est perdu" else " · tout reste utilisable")
            else -> "Envoi… $wait en attente"
        }
        Row(
            Modifier.fillMaxWidth().background(c.copy(alpha = if (Kc.dark) 0.22f else 0.13f)).clickable { sheet = true }.padding(horizontal = 12.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            Box(Modifier.size(7.dp).background(c, CircleShape))
            Text(t, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = if (c == Kc.mute) Kc.ink else c, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            if (bad + wait > 0) Text("Voir", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.clay)
        }
    }
    if (sheet) OutboxSheet(ops, online, openSession) { sheet = false }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun OutboxSheet(ops: List<Op>, online: Boolean, openSession: (String) -> Unit, close: () -> Unit) {
    val st = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val sessions by me.icall.klonidesk.Sessions.list.collectAsState()
    val pending = ops.filter { it.sentAt == 0L }
    val bySession = pending.filter { it.sid.isNotBlank() }.groupBy { Outbox.real(it.sid) }
        .entries.sortedWith(compareByDescending<Map.Entry<String, List<Op>>> { e -> e.value.any { it.failed } }.thenByDescending { e -> e.value.maxOf { it.at } })
    val others = pending.filter { it.sid.isBlank() }.sortedByDescending { it.failed }
    ModalBottomSheet(onDismissRequest = close, sheetState = st, containerColor = Kc.card) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 18.dp).navigationBarsPadding(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(if (online) "En attente d'envoi" else "Hors ligne", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink)
            Text(
                if (pending.isEmpty()) "Rien en attente. Tu peux lire tes mails, sessions et chantiers, écrire et dicter : tout partira au retour du réseau."
                else if (online) "Appuie sur une session pour voir ce qui attend. Ça part tout seul." else "Appuie sur une session pour ouvrir ce qui attend. Tout partira au retour du réseau.",
                fontSize = 13.sp, color = Kc.mute,
            )
            if (bySession.isNotEmpty()) {
                for ((sid, items) in bySession) {
                    val sInfo = sessions.firstOrNull { it.id == sid || it.id == Outbox.real(sid) }
                    val failedN = items.count { it.failed }
                    val imgsN = items.count { it.path == "/api/send" && it.body.has("images") }
                    val clipsN = items.sumOf { it.clips.size }
                    val latest = items.maxByOrNull { it.at }!!
                    val title = sInfo?.title?.ifBlank { null } ?: if (Outbox.isLocal(sid)) "Nouvelle session hors ligne" else "Session ${sid.take(8)}"
                    val c = if (failedN > 0) Kc.err else Kc.line
                    val details = buildList {
                        add(if (items.size > 1) "${items.size} en attente" else "1 en attente")
                        if (failedN > 0) add("$failedN en erreur")
                        if (imgsN > 0) add(if (imgsN > 1) "$imgsN images" else "1 image")
                        if (clipsN > 0) add(if (clipsN > 1) "$clipsN dictées" else "1 dictée")
                        add(since(latest.at))
                    }.joinToString(" · ")
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.bg).border(1.dp, c.copy(alpha = if (failedN > 0) 0.55f else 1f), RoundedCornerShape(14.dp))
                            .clickable { close(); openSession(sid) }.padding(horizontal = 12.dp, vertical = 11.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Box(Modifier.size(8.dp).background(if (failedN > 0) Kc.err else Kc.warn, CircleShape))
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(title, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(textDirection = dirOf(title)))
                            Text(details, fontSize = 12.sp, color = if (failedN > 0) Kc.err else Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            if (failedN > 0) {
                                val firstErr = items.firstOrNull { it.failed }?.err.orEmpty()
                                if (firstErr.isNotBlank()) Text(firstErr, fontSize = 11.5.sp, color = Kc.err, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        if (failedN > 0) {
                            Small("Réessayer", Kc.clay) { items.filter { it.failed }.forEach { Outbox.retry(it) } }
                        } else {
                            Text("Ouvrir ›", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.clay)
                        }
                    }
                }
            }
            if (others.isNotEmpty()) {
                Text("AUTRES ACTIONS", fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = Kc.mute, letterSpacing = 0.8.sp, modifier = Modifier.padding(top = if (bySession.isNotEmpty()) 6.dp else 0.dp))
                for (o in others) {
                    val c = if (o.failed) Kc.err else Kc.line
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.bg).border(1.dp, c.copy(alpha = if (o.failed) 0.5f else 1f), RoundedCornerShape(14.dp)).padding(start = 12.dp, end = 4.dp, top = 9.dp, bottom = 3.dp)) {
                        Text(o.label, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink, maxLines = 2, overflow = TextOverflow.Ellipsis, style = TextStyle(textDirection = dirOf(o.label)))
                        val clip = o.clips.joinToString(" + ") { it.label }
                        Text(
                            since(o.at) + (if (clip.isNotEmpty()) " · dictée $clip" else "") + (if (o.failed) " · " + o.err else if (o.running) " · envoi…" else if (o.tries > 0 && online) " · nouvel essai bientôt" else ""),
                            fontSize = 12.sp, color = if (o.failed) Kc.err else Kc.mute,
                        )
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
                            val txt = o.body.optString("text").ifBlank { o.body.optString("note") }.ifBlank { o.body.optString("body") }
                            if (o.failed) Small("Réessayer", Kc.clay) { Outbox.retry(o) }
                            if (txt.isNotBlank()) Small("Copier", Kc.ink) { copyText(ctx, txt) }
                            DropBtn(o)
                        }
                    }
                }
            }
        }
    }
}

/** 24/12 : vrai quand l'appli a quitte l'ecran depuis 1 minute. A mettre en cle d'un LaunchedEffect qui tient un flux : il se ferme dans la poche, se rouvre au retour. */
@Composable
fun rememberAway(): Boolean {
    var away by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { me.icall.klonidesk.Sessions.fgFlow.collectLatest { shown -> if (!shown) { kotlinx.coroutines.delay(60_000); away = true } else away = false } }
    return away
}
