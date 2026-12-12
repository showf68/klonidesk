package me.icall.klonidesk.ui

import android.content.Intent
import android.net.Uri
import android.widget.Toast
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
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
    suspend fun load() {
        try { acc = Net.getJson("/api/accounts", 45000); err = "" }
        catch (e: kotlinx.coroutines.CancellationException) { throw e }
        catch (e: Exception) { err = e.message ?: "erreur" }
    }
    LaunchedEffect(active) { if (active) while (true) { load(); delay(30_000) } }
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

        if (a != null) {
            Title("Services connectés")
            ServiceCard(Svc.CLAUDE, items(a), a.optString("active"), canAdd = a.optBoolean("canLogin", true), onAdd = { adding = Svc.CLAUDE }, onTap = { actionsFor = Svc.CLAUDE to it })
            if (gg != null && gg.optBoolean("available")) ServiceCard(Svc.GOOGLE, items(gg), gg.optString("active"), canAdd = true, onAdd = { adding = Svc.GOOGLE }, onTap = { actionsFor = Svc.GOOGLE to it })
            if (cx != null && cx.optBoolean("available")) ServiceCard(Svc.CODEX, items(cx), cx.optString("active"), canAdd = true, onAdd = { adding = Svc.CODEX }, onTap = { actionsFor = Svc.CODEX to it })
        }

        Title("Réglages")
        Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 4.dp).clip(RoundedCornerShape(16.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(16.dp))) {
            SetLine("⚙", "Paramètres", "Serveur, notifications, verrou, mises à jour", first = true, onClick = settings)
            SetLine("$", "Coûts", "Ce que coûtent les sessions", onClick = costs)
            SetLine("⏱", "Tâches planifiées", "Ce qui se lance tout seul", onClick = tasks)
            SetLine("◎", "SUPERCHROME", "Le Chrome du serveur, à distance", onClick = superchrome)
        }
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
}

@Composable private fun Title(t: String) = Text(t.uppercase(), fontSize = 11.sp, letterSpacing = 0.9.sp, fontWeight = FontWeight.Bold, color = Kc.mute, modifier = Modifier.padding(start = 20.dp, top = 16.dp, bottom = 6.dp))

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
    Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 5.dp).clip(RoundedCornerShape(16.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(16.dp)).padding(horizontal = 12.dp, vertical = 11.dp)) {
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
