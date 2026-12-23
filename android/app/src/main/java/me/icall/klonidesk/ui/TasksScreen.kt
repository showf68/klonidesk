package me.icall.klonidesk.ui

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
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
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.icall.klonidesk.Net
import me.icall.klonidesk.ReloginException
import me.icall.klonidesk.Sessions
import org.json.JSONObject
import java.util.Calendar

/*
 * Taches planifiees (25/11, Yossef Haim : « un truc ou je peux voir les taches en attente et ou elles en sont ») : le panneau de la
 * page (menu ⋯ > Vue), sur le telephone. A l'heure dite le serveur ouvre une vraie session avec le prompt (src/35-taches-planifiees.js).
 * Ici : ce qui attend, ce qui tourne, ce qui t'attend, ce qui est fini (avec la derniere phrase), Lancer / Annuler / Supprimer,
 * ouvrir la session, et poser une nouvelle tache (heure de Paris, celle du telephone).
 */
private class Task(val id: String, val title: String, val whenMs: Long, val model: String, val repeat: String, val state: String, val live: String,
                   val sessionId: String, val last: String, val prompt: String, val error: String)

private fun taskOf(o: JSONObject) = Task(o.optString("id"), o.optString("title"), o.optLong("when"), o.optString("model"), o.optString("repeat"), o.optString("state"), o.optString("live"),
    o.optString("sessionId"), o.optString("last"), o.optString("prompt"), o.optString("error"))

/** Etat lisible + couleur : en attente, en cours, t'attend, finie, annulee, manquee, echec */
private fun stateOf(t: Task): Pair<String, Color> = when {
    t.state == "attente" -> "en attente" to Kc.sonnet
    t.state == "lancee" && t.live == "attend" -> "t'attend" to Kc.err
    t.state == "lancee" && t.live == "en_cours" -> "en cours" to Kc.work
    t.state == "lancee" && t.live == "fermee" -> "session fermée" to Kc.mute
    t.state == "lancee" -> "finie" to Kc.ok
    t.state == "annulee" -> "annulée" to Kc.mute
    t.state == "manquee" -> "manquée" to Kc.warn
    else -> "échec" to Kc.err
}
private fun whenText(ms: Long): String {
    val c = Calendar.getInstance().apply { timeInMillis = ms }; val now = Calendar.getInstance()
    val d0 = c.get(Calendar.YEAR) * 400 + c.get(Calendar.DAY_OF_YEAR); val n0 = now.get(Calendar.YEAR) * 400 + now.get(Calendar.DAY_OF_YEAR)
    val hm = String.format(java.util.Locale.FRENCH, "%02d:%02d", c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE))
    return when (d0 - n0) { 0 -> "aujourd'hui $hm"; 1 -> "demain $hm"; -1 -> "hier $hm"
        else -> java.text.SimpleDateFormat("EEE d MMM", java.util.Locale.FRENCH).format(java.util.Date(ms)) + " $hm" }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TasksScreen(back: () -> Unit, open: (String) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var tasks by remember { mutableStateOf<List<Task>?>(null) }
    var error by remember { mutableStateOf("") }
    var tick by remember { mutableIntStateOf(0) }
    var adding by remember { mutableStateOf(false) }
    var expanded by remember { mutableStateOf("") }
    LaunchedEffect(tick) {
        while (true) {
            try { val a = Net.getJson("/api/taches").optJSONArray("tasks") ?: org.json.JSONArray(); tasks = List(a.length()) { taskOf(a.getJSONObject(it)) }; error = "" }
            catch (e: ReloginException) { Sessions.relogin.value = true } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "erreur" }
            delay(20000); me.icall.klonidesk.Sessions.awaitFg()
        }
    }
    fun op(o: JSONObject, ok: String) = scope.launch {
        try { Net.post("/api/taches", o); if (ok.isNotEmpty()) Toast.makeText(ctx, ok, Toast.LENGTH_SHORT).show() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
        tick++
    }
    // 04/12 : un appui par megarde ne lance ni n'annule ni ne supprime plus une tache : confirmation d'abord
    var ask by remember { mutableStateOf<Triple<String, JSONObject, String>?>(null) }
    ask?.let { (q, o, okMsg) ->
        androidx.compose.material3.AlertDialog(onDismissRequest = { ask = null }, title = { Text(q) },
            confirmButton = { androidx.compose.material3.TextButton(onClick = { ask = null; op(o, okMsg) }) { Text("Oui") } },
            dismissButton = { androidx.compose.material3.TextButton(onClick = { ask = null }) { Text("Non") } })
    }
    Box(Modifier.fillMaxSize().background(Kc.bg)) {
        Column(Modifier.fillMaxSize()) {
            Row(Modifier.fillMaxWidth().padding(end = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour", tint = Kc.ink) }
                Column(Modifier.weight(1f)) {
                    Text("Tâches planifiées", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
                    Text("elles se lancent seules, dans une vraie session", fontSize = 11.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                IconButton(onClick = { adding = true }) { Icon(Icons.Default.Add, "Nouvelle tâche", tint = Kc.clay) }
            }
            if (error.isNotEmpty()) Text("⚠ $error", color = Kc.err, fontSize = 12.5.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
            val list = tasks
            if (list == null && error.isEmpty()) Box(Modifier.fillMaxWidth().padding(top = 60.dp), contentAlignment = Alignment.Center) { Spinner(20, Kc.clay) }
            else if (list != null && list.isEmpty()) Column(Modifier.fillMaxWidth().padding(top = 70.dp, start = 30.dp, end = 30.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Box(Modifier.size(64.dp).clip(CircleShape).background(Kc.claySoft), contentAlignment = Alignment.Center) { Text("⏰", fontSize = 28.sp) }
                Text("Aucune tâche planifiée", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.padding(top = 12.dp))
                Text("Touche ＋ : « demain à 10 h, vérifie les réponses sur Alibaba ». La session s'ouvre toute seule à l'heure dite.", fontSize = 13.sp, color = Kc.mute, modifier = Modifier.padding(top = 4.dp))
            }
            else if (list != null) {
                val twoCols = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp >= 800
                @Composable fun TaskCard(t: Task, mod: Modifier) {
                    val (lbl, c) = stateOf(t); val isOpen = expanded == t.id
                    Column(mod.clip(RoundedCornerShape(16.dp)).background(Kc.card).border(1.dp, if (t.live == "attend" && t.state == "lancee") Kc.err.copy(alpha = 0.5f) else Kc.line, RoundedCornerShape(16.dp))
                        .clickable { expanded = if (isOpen) "" else t.id }.padding(horizontal = 14.dp, vertical = 11.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(t.title, fontSize = 14.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink, maxLines = if (isOpen) 4 else 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f), style = TextStyle(textDirection = dirOf(t.title)))
                            Text(lbl, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = c, modifier = Modifier.padding(start = 8.dp).clip(RoundedCornerShape(999.dp)).background(c.copy(alpha = 0.12f)).padding(horizontal = 9.dp, vertical = 3.dp))
                        }
                        Row(Modifier.padding(top = 3.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            ModelBadge(t.model)
                            Text(whenText(t.whenMs) + if (t.repeat == "jour") "  ·  chaque jour" else "", fontSize = 12.sp, color = Kc.mute)
                        }
                        val detail = if (t.error.isNotEmpty()) t.error else if (t.state == "lancee") t.last else t.prompt
                        if (detail.isNotBlank()) Text(detail.trim(), fontSize = 12.5.sp, color = if (t.error.isNotEmpty()) Kc.err else Kc.ink.copy(alpha = 0.82f), maxLines = if (isOpen) 30 else 2, overflow = TextOverflow.Ellipsis,
                            style = TextStyle(textDirection = dirOf(detail), lineHeight = 18.sp), modifier = Modifier.padding(top = 7.dp))
                        if (isOpen && t.state == "lancee" && t.prompt.isNotBlank()) Text("Demande : " + t.prompt.trim(), fontSize = 11.5.sp, color = Kc.mute, maxLines = 12, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp))
                        Row(Modifier.padding(top = 9.dp).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                            if (t.sessionId.isNotEmpty()) TaskBtn("Ouvrir la session", Kc.clay, true) { open(t.sessionId) }
                            if (t.state == "attente") { TaskBtn("Lancer maintenant", Kc.ok, false) { ask = Triple("Lancer « " + t.title.take(40) + " » maintenant ?", JSONObject().put("op", "run").put("id", t.id), "Lancée") }; TaskBtn("Annuler", Kc.err, false) { ask = Triple("Annuler « " + t.title.take(40) + " » ?", JSONObject().put("op", "cancel").put("id", t.id), "Annulée") } }
                            else { if (!(t.state == "lancee" && t.live == "en_cours")) TaskBtn("Relancer", Kc.sonnet, false) { op(JSONObject().put("op", "run").put("id", t.id), "Relancée") }
                                TaskBtn("Supprimer", Kc.mute, false) { ask = Triple("Supprimer « " + t.title.take(40) + " » ?", JSONObject().put("op", "delete").put("id", t.id), "") } }
                        }
                    }
                }
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(start = 12.dp, end = 12.dp, top = 6.dp, bottom = 90.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (twoCols) items(list.chunked(2), key = { it.first().id }) { pair ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Top) {
                            TaskCard(pair[0], Modifier.weight(1f))
                            if (pair.size > 1) TaskCard(pair[1], Modifier.weight(1f)) else Spacer(Modifier.weight(1f))
                        }
                    } else items(list, key = { it.id }) { t -> TaskCard(t, Modifier.fillMaxWidth()) }
                }
            }
        }
    }
    if (adding) NewTask(onDismiss = { adding = false }) { o -> adding = false; op(o.put("op", "add").put("by", "appli Android"), "Tâche planifiée") }
}

@Composable
private fun TaskBtn(label: String, c: Color, fill: Boolean, onClick: () -> Unit) {
    Text(label, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = if (fill) Color.White else c, maxLines = 1,
        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (fill) c else c.copy(alpha = 0.09f)).border(1.dp, c.copy(alpha = 0.35f), RoundedCornerShape(999.dp)).clickable(onClick = onClick).padding(horizontal = 13.dp, vertical = 7.dp))
}

/** Nouvelle tache : quoi, quand (raccourcis + reglage fin), quel modele. L'heure est celle du telephone (Paris). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun NewTask(onDismiss: () -> Unit, onAdd: (JSONObject) -> Unit) {
    var title by remember { mutableStateOf("") }
    var prompt by remember { mutableStateOf("") }
    var model by remember { mutableStateOf("auto") }
    var daily by remember { mutableStateOf(false) }
    fun at(dayOffset: Int, h: Int, m: Int = 0) = Calendar.getInstance().apply { add(Calendar.DAY_OF_YEAR, dayOffset); set(Calendar.HOUR_OF_DAY, h); set(Calendar.MINUTE, m); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
    var whenMs by remember { mutableLongStateOf(System.currentTimeMillis() + 3600_000L) }
    val st = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    @Composable fun Field(v: String, set: (String) -> Unit, hint: String, min: Int, lines: Int) =
        BasicTextField(v, set, Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(14.dp)).padding(horizontal = 12.dp, vertical = 10.dp).heightIn(min = min.dp),
            textStyle = TextStyle(fontSize = 14.sp, color = Kc.ink, textDirection = dirOf(v)), cursorBrush = SolidColor(Kc.clay), maxLines = lines,
            decorationBox = { inner -> Box { if (v.isEmpty()) Text(hint, fontSize = 13.5.sp, color = Kc.mute); inner() } })
    @Composable fun Pick(label: String, on: Boolean, c: Color = Kc.clay, onClick: () -> Unit) =
        Text(label, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = if (on) Color.White else Kc.ink, maxLines = 1,
            modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (on) c else Kc.code).clickable(onClick = onClick).padding(horizontal = 12.dp, vertical = 7.dp))
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = st, containerColor = Kc.card) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 18.dp).navigationBarsPadding().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Nouvelle tâche", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink)
            Field(title, { title = it.take(120) }, "Titre (ex. Alibaba : réponses des vendeurs)", 20, 2)
            Field(prompt, { prompt = it.take(20000) }, "Ce que la session doit faire, comme si tu lui écrivais", 96, 10)
            Text("QUAND", fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = Kc.mute, letterSpacing = 0.8.sp)
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                Pick("Dans 1 h", false) { whenMs = System.currentTimeMillis() + 3600_000L }
                Pick("Ce soir 20:00", false) { whenMs = at(0, 20) }
                Pick("Demain 8:00", false) { whenMs = at(1, 8) }
                Pick("Demain 10:00", false) { whenMs = at(1, 10) }
                Pick("Demain 14:00", false) { whenMs = at(1, 14) }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                Pick("−1 h", false) { whenMs -= 3600_000L }; Pick("−15 min", false) { whenMs -= 900_000L }
                Text(whenText(whenMs), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = if (whenMs < System.currentTimeMillis()) Kc.err else Kc.ink, modifier = Modifier.weight(1f), maxLines = 1)
                Pick("+15 min", false) { whenMs += 900_000L }; Pick("+1 h", false) { whenMs += 3600_000L }
            }
            Row(Modifier.horizontalScroll(rememberScrollState()), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                Pick("Auto", model == "auto", Kc.clay) { model = "auto" }
                Pick("Neon", model == "neon", Kc.gNeon) { model = "neon" }
                Pick("Helium", model == "helium", Kc.gHelium) { model = "helium" }
                Pick("Sonnet", model == "sonnet", Kc.sonnet) { model = "sonnet" }
                Pick("Opus G", model == "opus-g", Kc.opus) { model = "opus-g" }
                Pick("Codex", model == "codex", Kc.codex) { model = "codex" }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                Pick(if (daily) "✓ Chaque jour" else "Chaque jour", daily, Kc.ok) { daily = !daily }
            }
            val ok = title.isNotBlank() && prompt.isNotBlank() && whenMs > System.currentTimeMillis()
            Text(if (ok) "Planifier" else if (whenMs <= System.currentTimeMillis()) "Heure déjà passée" else "Titre et demande obligatoires", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 15.sp,
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(if (ok) Kc.clay else Kc.mute.copy(alpha = 0.5f)).clickable(enabled = ok) {
                    onAdd(JSONObject().put("title", title.trim()).put("prompt", prompt.trim()).put("when", whenMs).put("model", model).put("repeat", if (daily) "jour" else ""))
                }.padding(vertical = 13.dp), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        }
    }
}
