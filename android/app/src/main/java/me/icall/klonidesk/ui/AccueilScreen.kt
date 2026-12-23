package me.icall.klonidesk.ui

import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.imePadding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.icall.klonidesk.Net
import me.icall.klonidesk.Store
import org.json.JSONObject

/*
 * ACCUEIL (12/12/2026, l’utilisateur : « comme l'ecran d'accueil sur l'ordinateur ») = panneau tout a DROITE, apres les infos de la session.
 * Services connectes (Claude, Google, Codex) avec leurs quotas ; en connecter un nouveau, en retirer un, choisir celui qu'on utilise ;
 * puis les reglages (Parametres, Couts, Taches, SUPERCHROME). Meme serveur que la page : /api/accounts et /api/account (op).
 */

private enum class Svc(val label: String, val color: Color, val opAdd: String, val opRemove: String, val opUse: String) {
    CLAUDE("Claude", Kc.opus, "add-login", "remove", "use"),
    GOOGLE("Google (Gemini · Claude)", Kc.gNeon, "gg-add", "gg-remove", "gg-use"),
    CODEX("Codex (ChatGPT)", Kc.codex, "cx-add", "cx-remove", "cx-use"),
}

private fun items(o: JSONObject?): List<JSONObject> { val l = o?.optJSONArray("list") ?: return emptyList(); return List(l.length()) { l.getJSONObject(it) } }

@Composable
fun AccueilPane(active: Boolean, settings: () -> Unit, superchrome: () -> Unit, costs: () -> Unit, tasks: () -> Unit) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var acc by remember { mutableStateOf<JSONObject?>(null) }
    var err by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf<Svc?>(null) }
    var actionsFor by remember { mutableStateOf<Pair<Svc, JSONObject>?>(null) }
    var detailFor by remember { mutableStateOf<Pair<Svc, String>?>(null) }
    var files by remember { mutableStateOf(false) }
    var engines by remember { mutableStateOf(false) }
    suspend fun load() {
        try { acc = Net.getJson("/api/accounts", 45000); err = "" }
        catch (e: kotlinx.coroutines.CancellationException) { throw e }
        catch (e: Exception) { err = e.message ?: "erreur" }
    }
    LaunchedEffect(active) { if (active) while (true) { load(); delay(30_000); me.icall.klonidesk.Sessions.awaitFg() } }
    fun op(body: JSONObject, ok: String = "", after: () -> Unit = {}) = scope.launch {
        try { Net.post("/api/account", body); if (ok.isNotEmpty()) Toast.makeText(ctx, ok, Toast.LENGTH_SHORT).show(); after(); load() }
        catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
    }

    val a = acc
    val gg = a?.optJSONObject("google"); val cx = a?.optJSONObject("codex")
    Column(Modifier.fillMaxSize().background(Kc.bg).verticalScroll(rememberScrollState()).padding(top = 12.dp, bottom = 28.dp)) {
        // --- en-tete ---
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(40.dp).clip(CircleShape).background(Kc.claySoft), contentAlignment = Alignment.Center) { Text("K", color = Kc.clay, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold) }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text("Accueil", fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink)
                Text(Store.serverName + " · appli " + me.icall.klonidesk.BuildConfig.VERSION_NAME, fontSize = 12.sp, color = Kc.mute)
            }
            Text(if (busy) "…" else "⟳", fontSize = 20.sp, color = Kc.ink, modifier = Modifier.clip(CircleShape).clickable(enabled = !busy) {
                busy = true
                scope.launch {
                    try { if (gg?.optBoolean("available") == true) Net.post("/api/account", JSONObject().put("op", "gg-refresh")) } catch (e: Exception) { }
                    load(); busy = false; Toast.makeText(ctx, "Quotas actualisés", Toast.LENGTH_SHORT).show()
                }
            }.padding(10.dp))
        }
        if (err.isNotEmpty()) Text("⚠ $err", color = Kc.err, fontSize = 12.5.sp, modifier = Modifier.padding(horizontal = 18.dp, vertical = 4.dp))
        if (a == null && err.isEmpty()) Text("Chargement des services…", color = Kc.mute, fontSize = 13.sp, modifier = Modifier.padding(18.dp))

        // 12/12 : SEULEMENT les blocs d'un cote ; sur tablette (>= 900 dp) deux colonnes : services | serveur + reglages
        val twoCols = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp >= 900
        @Composable fun Services() { if (a != null) {
            ResetsCard(items(a), scope) { scope.launch { load() } }
            Title("Services connectés")
            val clAll = items(a)
            val clMain = clAll.filter { it.optString("kind") != "routerlab" }
            val clRl = clAll.filter { it.optString("kind") == "routerlab" }
            ServiceCard(Svc.CLAUDE, clMain, a.optString("active"), canAdd = a.optBoolean("canLogin", true), onAdd = { adding = Svc.CLAUDE }, onTap = { actionsFor = Svc.CLAUDE to it })
            if (clRl.isNotEmpty()) {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(14.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(Modifier.size(10.dp).clip(CircleShape).background(Kc.mute))
                        Text("Secours RouterLab", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.weight(1f))
                        Text("${clRl.size}", fontSize = 12.sp, color = Kc.mute)
                    }
                    for (x in clRl) {
                        val al = x.optString("alias")
                        val act = al == a.optString("active")
                        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(if (act) Kc.claySoft else Kc.bg).clickable { actionsFor = Svc.CLAUDE to x }.padding(horizontal = 10.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(al, fontSize = 13.sp, fontWeight = if (act) FontWeight.Bold else FontWeight.Medium, color = Kc.ink, modifier = Modifier.weight(1f))
                            if (act) Text("actif", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Kc.clay)
                        }
                    }
                }
            }
            if (gg != null && gg.optBoolean("available")) ServiceCard(Svc.GOOGLE, items(gg), gg.optString("active"), canAdd = true, onAdd = { adding = Svc.GOOGLE }, onTap = { actionsFor = Svc.GOOGLE to it })
            if (cx != null && cx.optBoolean("available")) ServiceCard(Svc.CODEX, items(cx), cx.optString("active"), canAdd = true, onAdd = { adding = Svc.CODEX }, onTap = { actionsFor = Svc.CODEX to it })
            // 12/12 : OpenCode (pilote Google AI Ultra + modeles gratuits), comme sur la page
            a.optJSONObject("opencode")?.let { oc -> if (oc.optBoolean("available")) OpenCodeCard(oc, reload = { scope.launch { load() } }) }
        } }
        @Composable fun Rest() {

        // 12/12 : tout ce qu'il faut pour se depanner SANS PC (voyage) : sante, relance, gros processus, mises a jour, appareils
        Title("Serveur " + Store.serverName)
        ServerTools()
        Title("Réglages")
        Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 4.dp).clip(RoundedCornerShape(18.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(18.dp)).animateContentSize(tween(200))) {
            SetLine("⚙", "Paramètres", "Serveur, notifications, verrou, mises à jour", first = true, onClick = settings)
            SetLine("$", "Coûts", "Ce que coûtent les sessions", onClick = costs)
            SetLine("⏱", "Tâches planifiées", "Ce qui se lance tout seul", onClick = tasks)
            SetLine("◎", "SUPERCHROME", "Le Chrome du serveur, à distance", onClick = superchrome)
            SetLine("▤", "Fichiers", "Parcourir les dossiers du serveur, ouvrir un fichier", onClick = { files = true })
            SetLine("◉", "Pilotage à distance", "Klonimus voit et touche KloniDesk 30 min pour tester (bandeau rouge, « Arrêter »)", onClick = { if (me.icall.klonidesk.RemoteCtl.active()) me.icall.klonidesk.RemoteCtl.stop() else { me.icall.klonidesk.RemoteCtl.enable(30); Toast.makeText(ctx, "Pilotage autorisé 30 min", Toast.LENGTH_SHORT).show() } })
            SetLine("✎", "Réglages des moteurs", "Claude, Codex, Google, OpenCode : leur fichier de réglages", onClick = { engines = true })
        }
        }
        if (twoCols) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f)) { Services() }
            Column(Modifier.weight(1f)) { Rest() }
        } else { Services(); Rest() }
    }

    // --- toucher un compte : utiliser / details / retirer ---
    actionsFor?.let { (svc, x) ->
        val alias = x.optString("alias")
        val activeAlias = when (svc) { Svc.CLAUDE -> a?.optString("active"); Svc.GOOGLE -> gg?.optString("active"); Svc.CODEX -> cx?.optString("active") }.orEmpty()
        var confirmRemove by remember(alias) { mutableStateOf(false) }
        var confirmUse by remember(alias) { mutableStateOf(false) }
        AlertDialog(onDismissRequest = { actionsFor = null },
            title = { Text(alias, fontWeight = FontWeight.Bold) },
            text = {
                Column {
                    val sub = listOf(x.optString("email"), x.optString("plan")).filter { it.isNotBlank() }.joinToString(" · ")
                    Text(svc.label + if (sub.isNotBlank()) " · $sub" else "", fontSize = 13.sp, color = Kc.mute)
                    if (x.optBoolean("pending")) Text("Connexion pas terminée.", fontSize = 13.sp, color = Kc.warn, modifier = Modifier.padding(top = 6.dp))
                    if (x.optBoolean("askFirst")) Text("⚠️ Ce compte ne s'utilise qu'avec permission.", fontSize = 13.sp, color = Kc.warn, modifier = Modifier.padding(top = 6.dp))
                    Spacer(Modifier.height(10.dp))
                    if (alias != activeAlias && !x.optBoolean("pending")) Act(if (confirmUse) "Confirmer : utiliser ce compte" else "Utiliser ce compte", svc.color) {
                        if (x.optBoolean("askFirst") && !confirmUse) confirmUse = true
                        else { actionsFor = null; op(JSONObject().put("op", svc.opUse).put("alias", alias), "« $alias » est maintenant le compte actif") }
                    }
                    if (svc != Svc.GOOGLE && !x.optBoolean("pending")) Act("Voir la fiche du compte", Kc.ink) { actionsFor = null; detailFor = svc to alias }
                    Act(if (confirmRemove) "Confirmer : retirer « $alias »" else "Retirer ce compte", Kc.err) {
                        if (!confirmRemove) confirmRemove = true
                        else { actionsFor = null; op(JSONObject().put("op", svc.opRemove).put("alias", alias), "« $alias » retiré") }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { actionsFor = null }) { Text("Fermer") } })
    }
    // fiche detaillee (Claude / Codex) : meme fiche que le panneau Infos
    detailFor?.let { (svc, al) ->
        val src = if (svc == Svc.CODEX) cx else a
        val x = items(src).firstOrNull { it.optString("alias") == al }
        if (x != null) AccountDetail(x, svc == Svc.CODEX, al == src?.optString("active"), svc.color,
            use = { op(JSONObject().put("op", svc.opUse).put("alias", al)) }, reload = { scope.launch { load() } }, close = { detailFor = null })
    }
    adding?.let { svc -> AddAccount(svc, onDone = { adding = null; scope.launch { load() } }) }
    if (files) FilesBrowser { files = false }
    if (engines) EngineSettings { engines = false }
}

@Composable private fun Title(t: String) = Row(Modifier.padding(start = 16.dp, top = 16.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
    Box(Modifier.width(3.dp).height(11.dp).clip(RoundedCornerShape(2.dp)).background(Kc.clay))
    Spacer(Modifier.width(7.dp))
    Text(t.uppercase(), fontSize = 10.5.sp, letterSpacing = 1.sp, fontWeight = FontWeight.Bold, color = Kc.mute)
}

@Composable
private fun Act(text: String, c: Color, onClick: () -> Unit) {
    Text(text, color = c, fontWeight = FontWeight.SemiBold, fontSize = 14.5.sp, modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp).clip(RoundedCornerShape(12.dp)).background(c.copy(alpha = 0.08f)).clickable(onClick = onClick).padding(horizontal = 14.dp, vertical = 11.dp))
}

@Composable
private fun SetLine(icon: String, title: String, sub: String, first: Boolean = false, onClick: () -> Unit) {
    if (!first) HorizontalDivider(color = Kc.line.copy(alpha = 0.7f), modifier = Modifier.padding(start = 60.dp))
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(34.dp).clip(CircleShape).background(Kc.code), contentAlignment = Alignment.Center) { Text(icon, fontSize = 15.sp, color = Kc.ink, fontWeight = FontWeight.Bold) }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink)
            Text(sub, fontSize = 12.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Text("›", fontSize = 20.sp, color = Kc.mute)
    }
}

/** Une carte par service : pastille de couleur, nombre de comptes, « + Ajouter », puis les comptes avec leurs quotas */
@Composable
private fun ServiceCard(svc: Svc, list: List<JSONObject>, active: String, canAdd: Boolean, onAdd: () -> Unit, onTap: (JSONObject) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 5.dp).clip(RoundedCornerShape(18.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(18.dp)).animateContentSize(tween(200)).padding(horizontal = 13.dp, vertical = 12.dp)) {
        Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(10.dp).clip(CircleShape).background(svc.color))
            Spacer(Modifier.width(8.dp))
            Text(svc.label, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.weight(1f))
            Text(list.count { !it.optBoolean("pending") }.toString() + if (list.size > 1) " comptes" else " compte", fontSize = 11.5.sp, color = Kc.mute, modifier = Modifier.padding(end = 8.dp))
            if (canAdd) Text("+ Ajouter", fontSize = 12.5.sp, fontWeight = FontWeight.Bold, color = svc.color,
                modifier = Modifier.clip(RoundedCornerShape(999.dp)).border(1.dp, svc.color, RoundedCornerShape(999.dp)).clickable(onClick = onAdd).padding(horizontal = 11.dp, vertical = 4.dp))
        }
        if (list.isEmpty()) Text("Aucun compte connecté.", fontSize = 12.5.sp, color = Kc.mute)
        for (x in list) {
            val on = x.optString("alias") == active
            if (x.optBoolean("pending")) Row(Modifier.fillMaxWidth().padding(bottom = 6.dp).clip(RoundedCornerShape(12.dp)).background(Kc.bg).border(1.dp, Kc.line, RoundedCornerShape(12.dp)).clickable { onTap(x) }.padding(horizontal = 12.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(x.optString("alias"), fontWeight = FontWeight.Bold, fontSize = 14.sp, color = Kc.ink, modifier = Modifier.weight(1f))
                Text("connexion en attente", fontSize = 11.5.sp, color = Kc.warn)
            }
            else if (svc == Svc.GOOGLE) Box(Modifier.clip(RoundedCornerShape(12.dp)).clickable { onTap(x) }) { GoogleAccRow(x, on) { onTap(x) } }
            else AccRow(x, on, svc.color, if (svc == Svc.CODEX) listOf("Codex", x.optString("plan")).filter { it.isNotBlank() }.joinToString(" · ") else x.optString("email"), svc == Svc.CODEX, open = { onTap(x) }) { onTap(x) }
        }
    }
}

/**
 * Connecter un nouveau compte depuis le telephone :
 *  Claude et Google = lien a ouvrir, « Autoriser », puis coller le code rendu ; Codex = lien + code a taper sur la page, connexion toute seule.
 *  Fenetre fermee avant la fin = le compte « en attente » est retire (onlyPending : un compte deja connecte n'est jamais touche).
 */
@Composable
private fun AddAccount(svc: Svc, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var url by remember { mutableStateOf("") }
    var devCode by remember { mutableStateOf("") }
    var alias by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var err by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var connected by remember { mutableStateOf(false) }
    fun openUrl(u: String) { try { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: Exception) { Toast.makeText(ctx, "Impossible d'ouvrir le lien", Toast.LENGTH_SHORT).show() } }
    LaunchedEffect(Unit) {
        try {
            val r = Net.post("/api/account", JSONObject().put("op", svc.opAdd))
            url = r.optString("url"); devCode = r.optString("code"); alias = r.optString("alias")
            if (url.isEmpty()) err = "Pas de lien de connexion" else openUrl(url)
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { err = e.message ?: "erreur" }
    }
    // Codex (et Claude/Google apres le code) : attendre que le compte ne soit plus « en attente »
    LaunchedEffect(alias, sending) {
        if (alias.isEmpty() || (svc != Svc.CODEX && !sending)) return@LaunchedEffect
        for (i in 0 until 60) {
            delay(2500)
            try {
                val a = Net.getJson("/api/accounts", 45000)
                val src = when (svc) { Svc.CLAUDE -> a; Svc.GOOGLE -> a.optJSONObject("google"); Svc.CODEX -> a.optJSONObject("codex") }
                val l = src?.optJSONArray("list")
                val all = if (l == null) emptyList() else List(l.length()) { l.getJSONObject(it) }
                // renomme d'apres l'e-mail une fois connecte : le nom d'origine disparait = connecte aussi
                val x = all.firstOrNull { it.optString("alias") == alias }
                if ((x != null && !x.optBoolean("pending")) || (x == null && all.isNotEmpty())) { connected = true; break }
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { }
        }
        if (!connected && svc != Svc.CODEX) { sending = false; err = "Le code n'a pas abouti : recommence" }
    }
    fun cancel() {
        if (!connected && alias.isNotEmpty()) scope.launch { try { Net.post("/api/account", JSONObject().put("op", svc.opRemove).put("alias", alias).put("onlyPending", true)) } catch (e: Exception) { } }
        onDone()
    }
    AlertDialog(onDismissRequest = { cancel() },
        title = { Text(if (connected) "✓ Compte connecté" else "Connecter un compte " + svc.label.substringBefore(' '), fontWeight = FontWeight.Bold) },
        text = {
            Column {
                if (connected) Text("Le compte est ajouté. Ses quotas apparaissent dans l'Accueil.", fontSize = 14.sp, color = Kc.ink)
                else if (url.isEmpty() && err.isEmpty()) Row(verticalAlignment = Alignment.CenterVertically) { Spinner(14, svc.color); Spacer(Modifier.width(10.dp)); Text("Préparation du lien…", fontSize = 14.sp, color = Kc.ink) }
                else if (url.isNotEmpty()) {
                    if (svc == Svc.CODEX) {
                        Text("1. Sur la page qui s'est ouverte, connecte-toi.\n2. Tape ce code :", fontSize = 13.5.sp, color = Kc.ink)
                        if (devCode.isNotEmpty()) Text(devCode, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace, color = svc.color,
                            modifier = Modifier.padding(vertical = 10.dp).clip(RoundedCornerShape(10.dp)).background(Kc.code).clickable {
                                val cm = ctx.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                                cm.setPrimaryClip(android.content.ClipData.newPlainText("code", devCode)); Toast.makeText(ctx, "Code copié", Toast.LENGTH_SHORT).show()
                            }.padding(horizontal = 14.dp, vertical = 8.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) { Spinner(12, svc.color); Spacer(Modifier.width(8.dp)); Text("La connexion se fait toute seule après validation.", fontSize = 12.5.sp, color = Kc.mute) }
                    } else {
                        Text("1. Sur la page qui s'est ouverte, choisis le compte et touche « Autoriser ».\n2. Copie le code affiché et colle-le ici :", fontSize = 13.5.sp, color = Kc.ink)
                        if (svc == Svc.GOOGLE) Text("Le lien Google expire en 60 secondes.", fontSize = 12.sp, color = Kc.warn, modifier = Modifier.padding(top = 4.dp))
                        OutlinedTextField(code, { code = it.trim() }, singleLine = true, enabled = !sending, label = { Text("Code") }, modifier = Modifier.fillMaxWidth().padding(top = 8.dp))
                        if (sending) Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) { Spinner(12, svc.color); Spacer(Modifier.width(8.dp)); Text("Vérification…", fontSize = 12.5.sp, color = Kc.mute) }
                    }
                    Text("Rouvrir la page de connexion", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = svc.color, modifier = Modifier.padding(top = 10.dp).clickable { openUrl(url) })
                }
                if (err.isNotEmpty()) Text("⛔ $err", fontSize = 13.sp, color = Kc.err, modifier = Modifier.padding(top = 8.dp))
            }
        },
        confirmButton = {
            if (connected) TextButton(onClick = onDone) { Text("OK") }
            else if (svc != Svc.CODEX && url.isNotEmpty()) TextButton(enabled = code.length >= 8 && !sending, onClick = {
                sending = true; err = ""
                scope.launch {
                    try { Net.post("/api/account", JSONObject().put("op", if (svc == Svc.GOOGLE) "gg-code" else "code").put("alias", alias).put("code", code)) }
                    catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { sending = false; err = e.message ?: "erreur" }
                }
            }) { Text("Valider") }
        },
        dismissButton = { if (!connected) TextButton(onClick = { cancel() }) { Text("Annuler") } })
}

private fun tok(n: Long): String = when { n >= 1_000_000 -> String.format(java.util.Locale.FRENCH, "%.1f M", n / 1e6); n >= 1000 -> (n / 1000).toString() + " k"; else -> n.toString() }

/** Carte OpenCode (12/12) : connexion Google AI Ultra, modeles disponibles, jetons consommes ; connecter = lien Google puis coller l'adresse de retour */
@Composable
private fun OpenCodeCard(oc: JSONObject, reload: () -> Unit) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    val col = Color(0xFF8A5CC2)
    var login by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    val ultra = oc.optBoolean("ultra"); val email = oc.optString("email")
    val models = oc.optJSONArray("models")?.length() ?: 0
    val u = oc.optJSONObject("usage")
    val q = oc.optJSONObject("quota")
    val hasQ = q != null && !q.isNull("pct")
    Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 5.dp).clip(RoundedCornerShape(18.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(18.dp)).animateContentSize(tween(200)).padding(horizontal = 13.dp, vertical = 12.dp)) {
        Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(10.dp).clip(CircleShape).background(col))
            Spacer(Modifier.width(8.dp))
            Text("OpenCode", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.weight(1f))
            Text(if (busy) "…" else "⟳", fontSize = 17.sp, color = Kc.mute, modifier = Modifier.padding(end = 6.dp).clip(CircleShape).clickable(enabled = !busy) {
                busy = true; scope.launch { try { Net.post("/api/account", JSONObject().put("op", "oc-refresh")); reload() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }; busy = false }
            }.padding(6.dp))
            Text(if (ultra) "Reconnecter" else "+ Connecter Ultra", fontSize = 12.5.sp, fontWeight = FontWeight.Bold, color = col,
                modifier = Modifier.clip(RoundedCornerShape(999.dp)).border(1.dp, col, RoundedCornerShape(999.dp)).clickable { login = true }.padding(horizontal = 11.dp, vertical = 4.dp))
        }
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(if (ultra) col.copy(alpha = 0.10f) else Kc.bg).border(if (ultra) 1.5.dp else 1.dp, if (ultra) col else Kc.line, RoundedCornerShape(12.dp)).padding(horizontal = 12.dp, vertical = 9.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(if (ultra) "Google AI Ultra connecté" else "Modèles gratuits seulement", fontWeight = FontWeight.Bold, fontSize = 14.sp, color = Kc.ink)
                    Text(listOf(email, "$models modèles").filter { it.isNotBlank() }.joinToString(" · "), fontSize = 11.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (ultra) Text("ACTIF", fontSize = 10.sp, letterSpacing = 1.sp, fontWeight = FontWeight.Bold, color = col)
            }
            if (hasQ && q != null) {
                val pct = q.optInt("pct").coerceIn(0, 100)
                val exact = q.optDouble("pctExact", pct.toDouble())
                val rem = q.optDouble("remainingPct", (100.0 - exact).coerceAtLeast(0.0))
                val pctStr = String.format(java.util.Locale.FRENCH, "%.1f", exact).removeSuffix(",0") + " %"
                val remStr = String.format(java.util.Locale.FRENCH, "%.1f", rem).removeSuffix(",0") + " % libre"
                val rst = resetInSec(q.optLong("resetsAt"))
                val stale = if (q.optBoolean("stale")) " (cache)" else ""
                Row(Modifier.fillMaxWidth().padding(top = 7.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Mois", fontSize = 10.sp, color = Kc.mute, modifier = Modifier.width(34.dp))
                    Box(Modifier.weight(1f).height(5.dp).clip(RoundedCornerShape(3.dp)).background(Kc.line)) {
                        Box(Modifier.fillMaxWidth(pct / 100f).fillMaxHeight().background(if (pct >= 90) Kc.err else if (pct >= 70) Kc.warn else col))
                    }
                    Text("$pctStr · $remStr$stale", fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink, modifier = Modifier.padding(start = 8.dp))
                }
                val qm = q.optJSONArray("models")
                val parts = if (qm != null) (0 until qm.length()).map { i -> val m = qm.getJSONObject(i); m.optString("label") + " " + String.format(java.util.Locale.FRENCH, "%.1f", m.optDouble("pct")).removeSuffix(",0") + " %" }.filter { it.isNotBlank() }.joinToString(" · ") else ""
                val metaLine = listOf(if (rst.isNotBlank()) "Reset $rst" else "", parts).filter { it.isNotBlank() }.joinToString("  ·  ")
                if (metaLine.isNotBlank()) Text(metaLine, fontSize = 10.5.sp, color = Kc.mute, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
            }
            if (u != null && u.optLong("totalTokens") > 0) Text("Jetons : " + tok(u.optLong("ultraTokens")) + " Ultra · " + tok(u.optLong("freeTokens")) + " gratuits", fontSize = 10.5.sp, color = Kc.mute, modifier = Modifier.padding(top = 3.dp))
        }
    }
    if (login) OpenCodeLogin(col, onDone = { login = false; reload() })
}

@Composable
private fun OpenCodeLogin(col: Color, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var id by remember { mutableStateOf("") }
    var url by remember { mutableStateOf("") }
    var auto by remember { mutableStateOf("") }
    var back by remember { mutableStateOf("") }
    var err by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var ok by remember { mutableStateOf(false) }
    fun openUrl(x: String) { try { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(x)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: Exception) { } }
    LaunchedEffect(Unit) {
        try { val r = Net.post("/api/account", JSONObject().put("op", "oc-add")); id = r.optString("id"); url = r.optString("url")
            if (r.optBoolean("autoChrome")) auto = r.optString("browserName").ifBlank { "le Chrome relié" } else if (url.isNotEmpty()) openUrl(url)
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { err = e.message ?: "erreur" }
    }
    // connexion faite par le Chrome relie (extension) : on attend la fin
    LaunchedEffect(id, auto) {
        if (id.isEmpty() || auto.isEmpty()) return@LaunchedEffect
        for (i in 0 until 90) { delay(2000); try { val st = Net.post("/api/account", JSONObject().put("op", "oc-status").put("id", id)); if (st.optBoolean("done")) { if (st.optBoolean("ok")) ok = true else err = st.optString("tail").ifBlank { "connexion refusée" }; break } } catch (e: Exception) { } }
    }
    fun cancel() { if (!ok && id.isNotEmpty()) scope.launch { try { Net.post("/api/account", JSONObject().put("op", "oc-cancel").put("id", id)) } catch (e: Exception) { } }; onDone() }
    AlertDialog(onDismissRequest = { cancel() },
        title = { Text(if (ok) "✓ OpenCode connecté" else "Connecter Google AI Ultra", fontWeight = FontWeight.Bold) },
        text = {
            Column {
                if (ok) Text("Les modèles Ultra sont disponibles.", fontSize = 14.sp, color = Kc.ink)
                else if (url.isEmpty() && err.isEmpty()) Row(verticalAlignment = Alignment.CenterVertically) { Spinner(14, col); Spacer(Modifier.width(10.dp)); Text("Préparation du lien…", fontSize = 14.sp) }
                else if (auto.isNotEmpty()) Row(verticalAlignment = Alignment.CenterVertically) { Spinner(12, col); Spacer(Modifier.width(8.dp)); Text("La connexion se fait dans $auto…", fontSize = 13.5.sp, color = Kc.ink) }
                else if (url.isNotEmpty()) {
                    Text("1. Choisis le compte Google et autorise.\n2. La page finit sur une adresse « 127.0.0.1… » qui ne s'ouvre pas : copie TOUTE l'adresse et colle-la ici.", fontSize = 13.5.sp, color = Kc.ink)
                    OutlinedTextField(back, { back = it.trim() }, singleLine = true, enabled = !sending, label = { Text("Adresse de retour") }, modifier = Modifier.fillMaxWidth().padding(top = 8.dp))
                    Text("Rouvrir la page Google", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = col, modifier = Modifier.padding(top = 10.dp).clickable { openUrl(url) })
                }
                if (err.isNotEmpty()) Text("⛔ $err", fontSize = 13.sp, color = Kc.err, modifier = Modifier.padding(top = 8.dp))
            }
        },
        confirmButton = {
            if (ok) TextButton(onClick = onDone) { Text("OK") }
            else if (auto.isEmpty() && url.isNotEmpty()) TextButton(enabled = back.startsWith("http") && !sending, onClick = {
                sending = true; err = ""
                scope.launch {
                    try { val r = Net.post("/api/account", JSONObject().put("op", "oc-code").put("id", id).put("code", back)); if (r.optBoolean("pending")) err = "Validation en cours… réessaie dans un instant" else ok = true }
                    catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { err = e.message ?: "erreur" }
                    sending = false
                }
            }) { Text("Valider") }
        },
        dismissButton = { if (!ok) TextButton(onClick = { cancel() }) { Text("Annuler") } })
}

private fun agoTxt(ms: Long): String { if (ms <= 0) return "jamais"; val m = (System.currentTimeMillis() - ms) / 60000; return if (m < 1) "à l'instant" else if (m < 60) "il y a $m min" else if (m < 1440) "il y a " + (m / 60) + " h" else "il y a " + (m / 1440) + " j" }

/** Depannage du serveur depuis le telephone (12/12) : /api/sante, /api/reload-server, /api/mem/hogs|kill|tmp, /api/updates, /api/app/devices */
@Composable
private fun ServerTools() {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var sante by remember { mutableStateOf<JSONObject?>(null) }
    var open by remember { mutableStateOf("") } // "", "hogs", "upd", "dev"
    var hogs by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var upd by remember { mutableStateOf<JSONObject?>(null) }
    var devs by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var arm by remember { mutableStateOf("") } // geste arme (2e touche = confirmer)
    var busy by remember { mutableStateOf("") }
    LaunchedEffect(arm) { if (arm.isNotEmpty()) { delay(5000); arm = "" } }
    LaunchedEffect(Unit) { while (true) { try { sante = Net.getJson("/api/sante") } catch (e: Exception) { }; delay(60_000); me.icall.klonidesk.Sessions.awaitFg() } }
    fun arr(a: org.json.JSONArray?): List<JSONObject> = if (a == null) emptyList() else List(a.length()) { a.getJSONObject(it) }
    fun loadOpen(w: String) = scope.launch {
        try { when (w) { "hogs" -> hogs = arr(Net.getJson("/api/mem/hogs").optJSONArray("hogs")); "upd" -> upd = Net.getJson("/api/updates", 60000); "dev" -> devs = arr(org.json.JSONArray(Net.get("/api/app/devices"))) } }
        catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
    }
    @Composable fun Btn(t: String, c: Color, fill: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) =
        Text(t, fontSize = 12.5.sp, fontWeight = FontWeight.Bold, color = if (fill) Color.White else c, maxLines = 1,
            modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (fill) c else c.copy(alpha = 0.08f)).border(1.dp, c.copy(alpha = 0.5f), RoundedCornerShape(999.dp)).clickable(enabled = enabled, onClick = onClick).padding(horizontal = 11.dp, vertical = 5.dp))
    @Composable fun Head(key: String, icon: String, title: String, sub: String, subColor: Color = Kc.mute) {
        Row(Modifier.fillMaxWidth().clickable { open = if (open == key) "" else key; if (open == key) loadOpen(key) }.padding(horizontal = 14.dp, vertical = 11.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(34.dp).clip(CircleShape).background(Kc.code), contentAlignment = Alignment.Center) { Text(icon, fontSize = 15.sp, color = Kc.ink, fontWeight = FontWeight.Bold) }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) { Text(title, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink); Text(sub, fontSize = 12.sp, color = subColor, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            Text(if (open == key) "▾" else "›", fontSize = 18.sp, color = Kc.mute)
        }
    }
    Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 4.dp).clip(RoundedCornerShape(16.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(16.dp))) {
        // --- sante (gardien) ---
        val checks = arr(sante?.optJSONArray("checks"))
        val bad = checks.filter { !it.optBoolean("ok") }
        Head("sante", if (bad.isEmpty()) "✓" else "!", "Santé", if (sante == null) "mesure…" else if (bad.isEmpty()) "Tout va bien · " + agoTxt(sante?.optLong("at") ?: 0) else bad.size.toString() + " point(s) à regarder", if (bad.isEmpty()) Kc.ok else Kc.warn)
        if (open == "sante") Column(Modifier.padding(start = 16.dp, end = 14.dp, bottom = 10.dp)) {
            for (c in bad + checks.filter { it.optBoolean("ok") }) Row(Modifier.padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(8.dp).clip(CircleShape).background(if (c.optBoolean("ok")) Kc.ok else Kc.warn)); Spacer(Modifier.width(8.dp))
                Text(c.optString("text"), fontSize = 13.sp, color = Kc.ink)
            }
        }
        HorizontalDivider(color = Kc.line.copy(alpha = 0.7f), modifier = Modifier.padding(start = 60.dp))
        // --- relance ---
        Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 11.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(34.dp).clip(CircleShape).background(Kc.code), contentAlignment = Alignment.Center) { Text("↻", fontSize = 16.sp, color = Kc.ink, fontWeight = FontWeight.Bold) }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) { Text("Relancer KloniDesk", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink); Text(if (arm == "reload") "Touche encore : relance IMMÉDIATE" else "Attend la fin des tours en cours", fontSize = 12.sp, color = if (arm == "reload") Kc.err else Kc.mute) }
            Btn(if (arm == "reload") "Forcer" else "Relancer", if (arm == "reload") Kc.err else Kc.clay, fill = arm == "reload", enabled = busy != "reload") {
                val force = arm == "reload"; arm = if (force) "" else "reload"; busy = "reload"
                scope.launch {
                    try { val r = Net.post("/api/reload-server", JSONObject().put("force", force)); val n = r.optInt("busy"); Toast.makeText(ctx, if (force || n == 0) "Relance en cours : l'appli se reconnecte toute seule" else "Relance dès que $n session(s) auront fini (touche Forcer pour tout de suite)", Toast.LENGTH_LONG).show() }
                    catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                    busy = ""
                }
            }
        }
        HorizontalDivider(color = Kc.line.copy(alpha = 0.7f), modifier = Modifier.padding(start = 60.dp))
        // --- gros processus ---
        Head("hogs", "▤", "Mémoire et processus", "Voir ce qui pèse, tuer, vider le temporaire")
        if (open == "hogs") Column(Modifier.padding(start = 14.dp, end = 12.dp, bottom = 10.dp)) {
            if (hogs.isEmpty()) Text("Chargement…", fontSize = 12.5.sp, color = Kc.mute)
            for (h in hogs.take(10)) {
                val key = "k" + h.optLong("pid")
                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(h.optString("session").ifBlank { h.optString("args").substringAfterLast('/').take(60) }, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(h.optInt("mb").toString() + " Mo · " + h.optDouble("cpu").let { String.format(java.util.Locale.FRENCH, "%.0f", it) } + " % processeur · " + h.optString("args").take(50), fontSize = 10.5.sp, color = if (h.optBoolean("cpuHog")) Kc.warn else Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis, fontFamily = FontFamily.Monospace)
                    }
                    if (!h.optBoolean("protect")) Btn(if (arm == key) "Confirmer" else "Tuer", Kc.err, fill = arm == key) {
                        if (arm != key) arm = key else { arm = ""; scope.launch { try { val r = Net.post("/api/mem/kill", JSONObject().put("pid", h.optLong("pid")).put("start", h.optLong("start"))); Toast.makeText(ctx, if (r.optBoolean("ok")) "Processus arrêté" else r.optString("error"), Toast.LENGTH_SHORT).show(); delay(800); loadOpen("hogs") } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } }
                    }
                }
            }
            Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Btn("Vider le temporaire", Kc.clay, enabled = busy != "tmp") { busy = "tmp"; scope.launch { try { val r = Net.post("/api/mem/tmp", JSONObject()); Toast.makeText(ctx, if (r.optBoolean("ok")) r.optInt("freedMB").toString() + " Mo libérés" else r.optString("error"), Toast.LENGTH_SHORT).show() } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }; busy = "" } }
                Btn("Actualiser", Kc.ink) { loadOpen("hogs") }
            }
        }
        HorizontalDivider(color = Kc.line.copy(alpha = 0.7f), modifier = Modifier.padding(start = 60.dp))
        // --- mises a jour des outils ---
        val tools = arr(upd?.optJSONArray("tools")); val old = tools.count { it.optBoolean("outdated") }
        Head("upd", "⬆", "Mises à jour", if (upd == null) "Claude Code, Codex, Google (agy), KloniDesk" else if (old == 0) "Tout est à jour" else "$old outil(s) à mettre à jour", if (upd != null && old > 0) Kc.warn else Kc.mute)
        if (open == "upd") Column(Modifier.padding(start = 14.dp, end = 12.dp, bottom = 10.dp)) {
            if (upd == null) Text("Vérification…", fontSize = 12.5.sp, color = Kc.mute)
            val kl = upd?.optJSONObject("klonidesk")
            val rows = tools.map { Triple(it.optString("id"), it.optString("name"), it) } + (if (kl != null) listOf(Triple("klonidesk", "KloniDesk", kl)) else emptyList())
            for ((id, name, t) in rows) Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(name, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink)
                    val sub = if (id == "klonidesk") (t.optString("head") + if (t.optInt("behind") > 0) " · " + t.optInt("behind") + " modif(s) en attente" else " · à jour") + (if (t.optBoolean("serverPending")) " · relance en attente" else "")
                              else if (!t.optBoolean("installed")) "non installé" else t.optString("current") + if (t.optBoolean("outdated")) " → " + t.optString("latest") else " · à jour"
                    Text(sub, fontSize = 11.sp, color = if (t.optBoolean("outdated") || t.optInt("behind") > 0) Kc.warn else Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                val can = if (id == "klonidesk") t.optBoolean("canUpdate") && t.optInt("behind") > 0 else (t.optBoolean("outdated") && t.optBoolean("canUpdate")) || (!t.optBoolean("installed") && t.optBoolean("canInstall"))
                if (busy == "u:$id") Spinner(14, Kc.clay)
                else if (can) Btn(if (t.optBoolean("installed", true)) "Mettre à jour" else "Installer", Kc.clay, enabled = busy.isEmpty()) {
                    busy = "u:$id"
                    scope.launch {
                        try {
                            val j = Net.post("/api/updates", JSONObject().put("target", id).put("action", if (t.optBoolean("installed", true)) "update" else "install").put("async", true))
                            if (j.has("error") && !j.optBoolean("ok", true)) throw Exception(j.optString("error"))
                            val jid = j.optString("id"); var res: JSONObject? = null
                            for (i in 0 until 120) { delay(2500); val v = Net.getJson("/api/updates?job=$jid"); if (v.optString("status") != "running") { res = v; break } }
                            val ok = res?.optString("status") == "done" || res?.optJSONObject("result")?.optBoolean("ok") == true
                            Toast.makeText(ctx, if (ok) "$name mis à jour" else "$name : " + (res?.optJSONObject("result")?.optString("error")?.ifBlank { null } ?: "échec ou encore en cours"), Toast.LENGTH_LONG).show()
                        } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
                        busy = ""; loadOpen("upd")
                    }
                }
            }
        }
        HorizontalDivider(color = Kc.line.copy(alpha = 0.7f), modifier = Modifier.padding(start = 60.dp))
        // --- appareils connectes ---
        Head("dev", "▣", "Appareils connectés", "Téléphones et tablettes qui ont accès")
        if (open == "dev") Column(Modifier.padding(start = 14.dp, end = 12.dp, bottom = 10.dp)) {
            if (devs.isEmpty()) Text("Chargement…", fontSize = 12.5.sp, color = Kc.mute)
            for (d in devs.sortedByDescending { it.optLong("seen") }) {
                val key = "d" + d.optString("id")
                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(d.optString("name"), fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink)
                        Text("vu " + agoTxt(d.optLong("seen")) + " · id " + d.optString("id").take(6), fontSize = 11.sp, color = Kc.mute)
                    }
                    Btn(if (arm == key) "Confirmer" else "Retirer", Kc.err, fill = arm == key) {
                        if (arm != key) arm = key else { arm = ""; scope.launch { try { Net.post("/api/app/devices", JSONObject().put("op", "revoke").put("id", d.optString("id"))); Toast.makeText(ctx, "Accès retiré", Toast.LENGTH_SHORT).show(); loadOpen("dev") } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) } } }
                    }
                }
            }
            Text("Retirer un appareil perdu lui coupe l'accès tout de suite (il devra se reconnecter avec Google).", fontSize = 11.sp, color = Kc.mute, modifier = Modifier.padding(top = 4.dp))
        }
    }
}


/** Reglages des moteurs (12/12, comme la page) : le fichier de reglages de chaque moteur, lu par /api/reglages/get, enregistre par
 *  /api/reglages/set (le serveur verifie le JSON et garde une copie datee des 5 dernieres versions). */
@Composable
private fun EngineSettings(onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    val engs = listOf("claude" to "Claude", "codex" to "Codex", "google" to "Google", "opencode" to "OpenCode")
    var eng by remember { mutableStateOf("claude") }
    var info by remember { mutableStateOf<JSONObject?>(null) }
    var text by remember { mutableStateOf("") }
    var orig by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf("") }
    androidx.compose.runtime.LaunchedEffect(eng) {
        info = null; err = ""
        try { val r = Net.getJson("/api/reglages/get?engine=" + eng); info = r; text = r.optString("text"); orig = text; if (r.has("error")) err = r.optString("error") }
        catch (e: Exception) { err = e.message ?: "erreur" }
    }
    androidx.compose.ui.window.Dialog(onDismissRequest = onClose, properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Column(Modifier.fillMaxSize().background(Kc.bg).statusBarsPadding().imePadding().padding(horizontal = 12.dp)) {
            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("✕", fontSize = 18.sp, color = Kc.ink, modifier = Modifier.clip(CircleShape).clickable(onClick = onClose).padding(8.dp))
                Text("Réglages des moteurs", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.weight(1f).padding(start = 6.dp))
                val changed = text != orig
                TextButton(enabled = changed && !busy && info != null, onClick = {
                    busy = true
                    scope.launch {
                        try { val r = Net.post("/api/reglages/set", JSONObject().put("engine", eng).put("text", text)); if (r.optBoolean("ok")) { orig = text; err = ""; Toast.makeText(ctx, "Enregistré (copie de l'ancienne version gardée)", Toast.LENGTH_SHORT).show() } else err = r.optString("error", "refusé") }
                        catch (e: Exception) { err = e.message ?: "erreur" }
                        busy = false
                    }
                }) { Text(if (busy) "…" else "Enregistrer", fontWeight = FontWeight.Bold, color = if (changed) Kc.clay else Kc.mute) }
            }
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for ((k, n) in engs) Text(n, fontSize = 13.sp, fontWeight = if (k == eng) FontWeight.Bold else FontWeight.Normal, color = if (k == eng) Color.White else Kc.ink,
                    modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (k == eng) Kc.clay else Kc.card).border(1.dp, if (k == eng) Kc.clay else Kc.line, RoundedCornerShape(999.dp))
                        .clickable { if (text == orig || k == eng) eng = k else Toast.makeText(ctx, "Enregistre ou annule d'abord tes changements", Toast.LENGTH_SHORT).show() }.padding(horizontal = 12.dp, vertical = 6.dp))
            }
            info?.let { Text(it.optString("file") + if (!it.optBoolean("exists")) "  (pas encore créé)" else "", fontSize = 11.sp, color = Kc.mute, modifier = Modifier.padding(top = 6.dp)) }
            if (err.isNotEmpty()) Text("⚠ $err", fontSize = 12.sp, color = Kc.err, modifier = Modifier.padding(top = 4.dp))
            if (info == null && err.isEmpty()) Text("Chargement…", color = Kc.mute, fontSize = 13.sp, modifier = Modifier.padding(top = 12.dp))
            else androidx.compose.foundation.text.BasicTextField(text, { text = it },
                textStyle = androidx.compose.ui.text.TextStyle(fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace, fontSize = 12.sp, color = Kc.ink),
                modifier = Modifier.fillMaxWidth().weight(1f).padding(vertical = 8.dp).clip(RoundedCornerShape(10.dp)).background(Kc.code).verticalScroll(rememberScrollState()).padding(10.dp))
        }
    }
}
