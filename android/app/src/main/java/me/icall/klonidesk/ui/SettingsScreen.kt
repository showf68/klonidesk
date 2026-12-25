package me.icall.klonidesk.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import me.icall.klonidesk.BuildConfig
import me.icall.klonidesk.Net
import me.icall.klonidesk.Store
import me.icall.klonidesk.WatchService
import org.json.JSONObject

/**
 * Parametres. 25/11 : l'ecran DEFILE (sur le F21, « Se deconnecter » et la version etaient hors de l'ecran), rangement en
 * groupes (Affichage, Notifications, Securite, Ce telephone, Compte), apparence au choix, verrou a l'ouverture.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SettingsScreen(back: () -> Unit, logout: () -> Unit) {
    val ctx = LocalContext.current
    var watch by remember { mutableStateOf(Store.watch) }
    val size = Store.textSizeState.intValue
    val theme = Store.themeState.value
    var adbOn by remember { mutableStateOf(Store.adbRemote) }
    val adb by me.icall.klonidesk.AdbBridge.state.collectAsState()
    var lock by remember { mutableStateOf(Store.lock) }
    val secure = remember { (ctx.getSystemService(android.content.Context.KEYGUARD_SERVICE) as android.app.KeyguardManager).isDeviceSecure }
    var outArm by remember { mutableStateOf(false) }

    val scope = rememberCoroutineScope()
    var dict by remember { mutableStateOf("") }
    var dictSub by remember { mutableStateOf("Lecture du réglage…") }
    fun readDict(o: JSONObject) {
        val d = o.optJSONObject("dict")
        dict = o.optString("dictEngine")
        dictSub = when {
            d == null -> "Le serveur doit être mis à jour"
            d.optString("google").isEmpty() -> "Google : aucun compte connecté"
            !d.optBoolean("claude") -> "Claude : connexion finie, Google écrit tout"
            else -> "Site et appli. Si l'un tombe, l'autre prend le relais"
        }
    }
    LaunchedEffect(Unit) { try { readDict(Net.getJson("/api/settings")) } catch (e: Exception) { dictSub = "Serveur injoignable" } }

    @Composable fun Group(title: String, content: @Composable () -> Unit) {
        Text(title.uppercase(), fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Kc.mute, letterSpacing = 0.8.sp, modifier = Modifier.padding(start = 6.dp, top = 14.dp, bottom = 6.dp))
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(16.dp))) { content() }
    }
    @Composable fun Line(title: String, sub: String = "", subColor: Color = Kc.mute, first: Boolean = false, end: @Composable () -> Unit) {
        if (!first) Box(Modifier.fillMaxWidth().height(1.dp).background(Kc.line.copy(alpha = 0.6f)))
        Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f).padding(end = 10.dp)) {
                Text(title, fontSize = 14.sp, color = Kc.ink)
                if (sub.isNotEmpty()) Text(sub, fontSize = 11.5.sp, color = subColor, modifier = Modifier.padding(top = 1.dp))
            }
            end()
        }
    }
    @Composable fun Pick(label: String, on: Boolean, onClick: () -> Unit) =
        Text(label, fontSize = 12.5.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.SemiBold, color = if (on) Color.White else Kc.ink, maxLines = 1,
            modifier = Modifier.padding(start = 6.dp).clip(RoundedCornerShape(999.dp)).background(if (on) Kc.clay else Kc.code).clickable(onClick = onClick).padding(horizontal = 12.dp, vertical = 7.dp))
    @Composable fun Round(label: String, onClick: () -> Unit) =
        Box(Modifier.padding(start = 6.dp).size(36.dp).clip(CircleShape).background(Kc.code).clickable(onClick = onClick), contentAlignment = Alignment.Center) { Text(label, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink) }
    val swCol = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = Kc.clay, uncheckedThumbColor = Kc.mute, uncheckedTrackColor = Kc.code, uncheckedBorderColor = Kc.line)

    Column(Modifier.fillMaxSize().background(Kc.bg)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour", tint = Kc.ink) }
            Text("Paramètres", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
        }
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.widthIn(max = 760.dp).fillMaxSize().verticalScroll(rememberScrollState()).padding(start = 12.dp, end = 12.dp, bottom = 28.dp)) {
            Group("Affichage") {
                Line("Taille du texte", "aussi : pincer la conversation à deux doigts", first = true) {
                    Round("A−") { Store.textSize = size - 1 }
                    Text(size.toString(), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.padding(start = 8.dp))
                    Round("A+") { Store.textSize = size + 1 }
                }
                Line("Apparence", "Clair par défaut, comme le site") {
                    Pick("Clair", theme == "light") { Store.theme = "light" }
                    Pick("Sombre", theme == "dark") { Store.theme = "dark" }
                    Pick("Auto", theme == "auto") { Store.theme = "auto" }
                }
            }
            // Moteur de la dictee (24/12) : reglage du SERVEUR, commun au site et a l'appli ; l'autre moteur prend le relais s'il tombe
            Group("Dictée") {
                Line("Moteur de la dictée", dictSub, first = true) {
                    for ((k, name) in listOf("claude" to "Claude", "google" to "Google")) Pick(name, dict == k) {
                        val old = dict; dict = k
                        scope.launch { try { readDict(Net.post("/api/settings", JSONObject().put("dictEngine", k))) } catch (e: Exception) { dict = old; dictSub = "Non enregistré : " + (e.message ?: "serveur injoignable") } }
                    }
                }
            }
            Group("Notifications") {
                Line("Me prévenir", if (Store.fcmLive) "Quand une session t'attend ou a fini, même appli fermée (par Google : aucune connexion ouverte)" else "Quand une session t'attend ou a fini, même appli fermée (garde une connexion ouverte)", first = true) {
                    Switch(watch, { watch = it; Store.watch = it; WatchService.sync(ctx) }, colors = swCol)
                }
            }
            Group("Sécurité") {
                Line("Verrou à l'ouverture", if (!secure) "Ce téléphone n'a ni code ni schéma : mets-en un pour activer le verrou" else if (lock) "Code du téléphone demandé à l'ouverture et après 1 min hors de l'appli" else "Demander le code du téléphone pour ouvrir KloniDesk", first = true) {
                    Switch(lock && secure, { lock = it; Store.lock = it }, enabled = secure, colors = swCol)
                }
                Line("Connexion de cet appareil", "Jeton chiffré par le coffre de clés Android · retiré tout seul après 30 jours sans usage", Kc.ok) { }
            }
            Group("Ce téléphone") {
                // Controle a distance : pi6 peut lancer des commandes ADB (installer, capture d'ecran...) sans cable, par le serveur KloniDesk
                Line("Contrôle à distance (ADB)", if (!adbOn) "Désactivé : le serveur ne peut plus piloter ce téléphone" else adb.detail.ifBlank { "Démarrage…" }, if (adbOn && adb.connected) Kc.ok else Kc.mute, first = true) {
                    Switch(adbOn, { adbOn = it; me.icall.klonidesk.AdbBridge.toggle(ctx, it) }, colors = swCol)
                }
                // Mises a jour automatiques (03/12) : par defaut une petite fenetre demande l'autorisation a chaque nouvelle version
                var autoUpd by remember { mutableStateOf(me.icall.klonidesk.Authz.autoUpdate(ctx)) }
                Line("Mises à jour automatiques", if (autoUpd) "Activées : l'appli se met à jour sans demander" else "Désactivées : une petite fenêtre demande l'autorisation à chaque nouvelle version", if (autoUpd) Kc.ok else Kc.mute) {
                    Switch(autoUpd, { autoUpd = it; me.icall.klonidesk.Authz.setAutoUpdate(ctx, it) }, colors = swCol)
                }
                // Debogage automatique (08/12) : le serveur allume le debogage tout seul quand l'IA en a besoin, sans fenetre d'accord
                var autoDbg by remember { mutableStateOf(Store.autoDebug) }
                Line("Débogage automatique", if (autoDbg) "Activé : le serveur peut allumer le débogage tout seul dès qu'il a besoin de joindre le téléphone" else "Désactivé : une fenêtre demande ton accord avant d'allumer le débogage", if (autoDbg) Kc.ok else Kc.mute) {
                    Switch(autoDbg, { autoDbg = it; Store.autoDebug = it }, colors = swCol)
                }
                // Debogage a la demande : aussi accessible en 1 geste dans le menu ⋮ en haut de l'ecran
                var dbgOn by remember(adb.port) { mutableStateOf(Store.debugUntil > System.currentTimeMillis() || adb.port > 0) }
                Line("Débogage (60 min)", if (dbgOn) "Allumé" + (if (adb.port > 0) " (port ${adb.port})" else "") + " : s'éteint seul après 60 min" else "Éteint : aussi accessible dans le menu ⋮", if (dbgOn) Kc.ok else Kc.mute) {
                    Switch(dbgOn, { dbgOn = it; me.icall.klonidesk.AdbBridge.debug(ctx, it, 60) }, colors = swCol)
                }
                // Debogage ADB automatique via root (su) : ouvre le port 5555 tout seul (meme en 4G ou apres redemarrage) et le referme a la fin
                var adbRoot by remember { mutableStateOf(Store.adbRoot) }
                var rootTesting by remember { mutableStateOf(false) }
                var rootTestOk by remember { mutableStateOf<Boolean?>(null) }
                var rootTestMsg by remember { mutableStateOf("") }
                Line(
                    "Débogage ADB auto via root (su)",
                    if (adbRoot) "Activé : ouvre le port 5555 via su (4G / après redémarrage, sans fenêtre) et le referme à la fin" else "Pour téléphone rooté (Magisk) : permet phone on même sans Wi-Fi",
                    if (adbRoot) Kc.ok else Kc.mute,
                ) {
                    Switch(adbRoot, {
                        adbRoot = it
                        Store.adbRoot = it
                        if (it) me.icall.klonidesk.AdbBridge.resetRootCooldown()
                    }, colors = swCol)
                }
                Line(
                    "Accès root (Magisk)",
                    when {
                        rootTesting -> "Demande à Magisk en cours…"
                        rootTestMsg.isNotEmpty() -> rootTestMsg
                        else -> "Teste su une première fois pour afficher et valider la fenêtre Magisk"
                    },
                    when {
                        rootTesting -> Kc.clay
                        rootTestOk == true -> Kc.ok
                        rootTestOk == false -> Kc.err
                        else -> Kc.mute
                    },
                ) {
                    Text(
                        if (rootTesting) "Test…" else "Tester root",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (rootTesting) Kc.mute else Color.White,
                        modifier = Modifier.clip(RoundedCornerShape(999.dp))
                            .background(if (rootTesting) Kc.code else Kc.clay)
                            .clickable(enabled = !rootTesting) {
                                rootTesting = true
                                rootTestOk = null
                                rootTestMsg = ""
                                me.icall.klonidesk.AdbBridge.testRoot { ok, msg ->
                                    rootTesting = false
                                    rootTestOk = ok
                                    rootTestMsg = msg
                                }
                            }
                            .padding(horizontal = 12.dp, vertical = 7.dp),
                    )
                }
            }
            Group("Modèles (affichés et par défaut)") {
                @Composable fun ProviderModels(provider: String, label: String, all: List<Pair<String, String>>, first: Boolean = false) {
                    var vis by remember { mutableStateOf(Store.visibleModels(provider)) }
                    var def by remember { mutableStateOf(Store.defaultModel(provider)) }
                    if (!first) Box(Modifier.fillMaxWidth().height(1.dp).background(Kc.line.copy(alpha = 0.6f)))
                    Column(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                        Text(label, fontSize = 13.5.sp, fontWeight = FontWeight.Bold, color = Kc.ink)
                        Text("Modèles affichés dans Infos", fontSize = 11.sp, color = Kc.mute)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            for ((k, nm) in all) {
                                val on = k in vis
                                Text(
                                    nm, fontSize = 12.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Medium,
                                    color = if (on) Color.White else Kc.ink, maxLines = 1,
                                    modifier = Modifier.clip(RoundedCornerShape(999.dp))
                                        .background(if (on) Kc.clay else Kc.code)
                                        .clickable {
                                            val next = if (on && vis.size > 1) vis - k else if (!on) vis + k else vis
                                            vis = next; Store.setVisibleModels(provider, next)
                                        }.padding(horizontal = 11.dp, vertical = 6.dp),
                                )
                            }
                        }
                        Text("Par défaut pour une nouvelle discussion", fontSize = 11.sp, color = Kc.mute, modifier = Modifier.padding(top = 2.dp))
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            for ((k, nm) in all.filter { it.first in vis }) {
                                val isDef = def == k
                                Text(
                                    nm, fontSize = 12.sp, fontWeight = if (isDef) FontWeight.Bold else FontWeight.Medium,
                                    color = if (isDef) Color.White else Kc.ink, maxLines = 1,
                                    modifier = Modifier.clip(RoundedCornerShape(999.dp))
                                        .background(if (isDef) Kc.ok else Kc.code)
                                        .clickable { def = k; Store.setDefaultModel(provider, k) }
                                        .padding(horizontal = 11.dp, vertical = 6.dp),
                                )
                            }
                        }
                    }
                }
                ProviderModels("google", "Google (Gemini / Claude)", listOf("neon" to "Néon", "carbon" to "Carbone", "helium" to "Hélium", "hydrogen" to "Hydrogène", "orchestrator" to "Orchestrator", "opus-g" to "Opus", "sonnet-g" to "Sonnet"), first = true)
                ProviderModels("claude", "Claude", listOf("fable" to "Fable", "opus" to "Opus", "sonnet" to "Sonnet", "haiku" to "Haiku"))
                ProviderModels("codex", "Codex (OpenAI)", listOf("astra" to "Astra", "sol" to "Sol", "terra" to "Terra", "luna" to "Luna"))
            }
            Group("Compte") {
                Line(Store.email.ifBlank { "Connecté" }, "Serveur : " + Store.serverName + " · " + Store.server.removePrefix("https://"), first = true) { }
                Line(if (outArm) "Touche encore pour confirmer" else "Se déconnecter de cet appareil", "", first = false) {
                    Text(if (outArm) "Confirmer" else "Déconnecter", fontSize = 12.5.sp, fontWeight = FontWeight.Bold, color = if (outArm) Color.White else Kc.err,
                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (outArm) Kc.err else Kc.errBg).clickable { if (outArm) logout() else outArm = true }.padding(horizontal = 13.dp, vertical = 7.dp))
                }
            }
            Spacer(Modifier.height(14.dp))
            Text("KloniDesk " + BuildConfig.VERSION_NAME, fontSize = 11.5.sp, color = Kc.mute, modifier = Modifier.padding(start = 6.dp))
        }
        }
    }
}

/** Ecran de verrou : rien de l'appli n'est visible tant que le code du telephone n'a pas ete donne */
@Composable
fun LockScreen(unlock: () -> Unit) {
    Column(Modifier.fillMaxSize().background(Kc.bg).padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Box(Modifier.size(64.dp).clip(CircleShape).background(Kc.claySoft), contentAlignment = Alignment.Center) { Text("K", color = Kc.clay, fontSize = 30.sp, fontWeight = FontWeight.ExtraBold) }
        Text("KloniDesk est verrouillé", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.padding(top = 16.dp))
        Text("Le code de ton téléphone ouvre l'appli.", fontSize = 13.sp, color = Kc.mute, modifier = Modifier.padding(top = 4.dp))
        Text("Déverrouiller", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 15.sp,
            modifier = Modifier.padding(top = 20.dp).clip(RoundedCornerShape(999.dp)).background(Kc.clay).clickable(onClick = unlock).padding(horizontal = 26.dp, vertical = 12.dp))
    }
}
