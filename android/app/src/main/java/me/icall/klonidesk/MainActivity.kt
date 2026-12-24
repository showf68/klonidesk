package me.icall.klonidesk

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.clickable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.launch
import me.icall.klonidesk.ui.Home
import me.icall.klonidesk.ui.KloniTheme
import me.icall.klonidesk.ui.LoginScreen
import me.icall.klonidesk.ui.SettingsScreen
import me.icall.klonidesk.ui.SuperChromeScreen

/** Pont leger pour les touches physiques (clavier M5S / F21 / tablette) : Volume +/-, DPAD HAUT/MILIEU/GAUCHE/DROITE. */
object PromptNav {
    @Volatile var active: Boolean = false
    @Volatile var onStep: ((Int) -> Boolean)? = null // -1 = plus ancien (Vol+), +1 = plus recent (Vol-)
    @Volatile var chatShown: Boolean = false  // panneau discussion visible (pose immediatement par Home)
    @Volatile var mailsShown: Boolean = false // panneau mails visible (pose immediatement par Home)
    @Volatile var mailOpen: Boolean = false   // un fil mail est ouvert (pour raccourcis DPAD_CENTER / DPAD_UP)
    @Volatile var isPhoneLayout: Boolean = true
    @Volatile var editingText: Boolean = false // vrai uniquement si le champ texte a le focus ET contient du texte
    @Volatile var chatOwner: String = ""      // evite qu'un ancien ChatScreen efface les handlers du nouveau (cause du double appui)
    @Volatile var onCenter: (() -> Boolean)? = null // DPAD_CENTER : envoyer le message / la dictee
    @Volatile var centerEaten: Boolean = false
    // 21/12 : DPAD_UP = si dictee -> envoyer ; si texte deja ecrit -> envoyer ; sinon -> demarrer dictee
    @Volatile var onUp: (() -> Boolean)? = null
    @Volatile var upEaten: Boolean = false
    // 21/12 : DPAD_LEFT / DPAD_RIGHT = session precedente/suivante dans le chat, ou mail precedent/suivant dans Mails
    @Volatile var onSessionStep: ((Int) -> Boolean)? = null
    @Volatile var onMailStep: ((Int) -> Boolean)? = null
    @Volatile var onMailCenter: (() -> Boolean)? = null
    @Volatile var onMailUp: (() -> Boolean)? = null
    @Volatile var lrEaten: Boolean = false
}

/** Ecrans : connexion, accueil a trois panneaux (sessions · conversation · infos), parametres, SUPERCHROME, CLOK live. */
enum class Screen { Home, Settings, SuperChrome, Costs, Tasks, ClokLive }

class MainActivity : ComponentActivity() {
    private var screen by mutableStateOf(Screen.Home)
    private var logged by mutableStateOf(false)
    private var current by mutableStateOf<String?>(null)
    private var page by mutableIntStateOf(1)
    /** Ouverture demandee de l'exterieur (notification, widget, partage) : numero + page. `page` ne suffit pas : l'ecran y ecrit la page ou il s'arrete,
     *  et la fin d'un glissement (« Retour » juste avant) effacait la page demandee */
    private var nav by mutableStateOf(0L to 1)
    private fun goTo(p: Int) { screen = Screen.Home; page = p; nav = System.nanoTime() to p }
    private var clokTarget by mutableStateOf<Triple<me.icall.klonidesk.ui.ClokRun, Boolean, me.icall.klonidesk.ui.ClokBestLaunch?>?>(null)
    private var pendingAmpToken by mutableStateOf<String?>(null)
    /** Texte ou image partages vers l'appli : deposes dans la saisie de la session ouverte */
    var shared by mutableStateOf<String?>(null)
    var sharedImage by mutableStateOf<android.net.Uri?>(null)
    /** 12/12 : n'importe quel fichier partage (PDF, billet, document) : envoye par morceaux puis cite dans la saisie */
    var sharedFile by mutableStateOf<android.net.Uri?>(null)
    private val notifPerm = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }
    // Verrou a l'ouverture (25/11, reglage facultatif) : code / schema / empreinte DU TELEPHONE, demande a l'ouverture et apres 1 min hors de l'appli.
    // Aucune bibliotheque : l'ecran de confirmation d'Android (KeyguardManager). Telephone sans verrouillage = pas de verrou possible.
    private var locked by mutableStateOf(false)
    private var asking = false
    private var leftAt = 0L
    private val unlock = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { asking = false; if (it.resultCode == RESULT_OK) locked = false }
    private fun askUnlock() {
        val km = getSystemService(KEYGUARD_SERVICE) as android.app.KeyguardManager
        if (!km.isDeviceSecure) { locked = false; return }
        @Suppress("DEPRECATION") val i = km.createConfirmDeviceCredentialIntent("KloniDesk", "Déverrouille pour ouvrir KloniDesk")
        if (i == null) { locked = false; return }
        if (!asking) { asking = true; try { unlock.launch(i) } catch (e: Exception) { asking = false; locked = false } }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        logged = Store.token != null
        if (logged && Store.lock) { locked = true; askUnlock() }
        current = Store.last
        if (current == null) page = 0
        // 24/12 : ecran tourne, theme change, appli videe de la memoire puis rouverte : Android rappelle onCreate avec la demande d'ORIGINE.
        // La refaire renvoyait le mail a l'IA (2e session) et ramenait a l'ancienne discussion : on reprend la page et l'ecran, rien d'autre
        if (savedInstanceState == null && (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) handle(intent)
        else if (savedInstanceState != null) {
            if (current != null) page = savedInstanceState.getInt("kd_page", page)
            screen = listOf(Screen.Settings, Screen.Tasks, Screen.Costs).firstOrNull { it.name == savedInstanceState.getString("kd_screen") } ?: Screen.Home
        }
        if (Build.VERSION.SDK_INT >= 33) notifPerm.launch(Manifest.permission.POST_NOTIFICATIONS)
        setContent {
            KloniTheme {
              androidx.compose.foundation.layout.Column(androidx.compose.ui.Modifier.fillMaxSize()) {
                // 12/12 : pilotage a distance en cours = bandeau rouge VISIBLE en permanence, « Arrêter » d'un appui
                val rUntil by RemoteCtl.until.collectAsState()
                // ecran allume pendant le pilotage (« attention que la tablette ne s'eteigne pas », 12/12)
                val rOn = rUntil > System.currentTimeMillis()
                androidx.compose.runtime.LaunchedEffect(rOn) { if (rOn) window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
                if (rUntil > System.currentTimeMillis()) androidx.compose.foundation.layout.Row(androidx.compose.ui.Modifier.fillMaxWidth().background(androidx.compose.ui.graphics.Color(0xFFB42318)).statusBarsPadding().padding(horizontal = 12.dp, vertical = 5.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    androidx.compose.material3.Text("🛰 Klonimus pilote l'appli (jusqu'à " + java.text.SimpleDateFormat("HH:mm", java.util.Locale.FRENCH).format(java.util.Date(rUntil)) + ")", color = androidx.compose.ui.graphics.Color.White, fontSize = 12.sp, modifier = androidx.compose.ui.Modifier.weight(1f))
                    androidx.compose.material3.Text("Arrêter", color = androidx.compose.ui.graphics.Color.White, fontSize = 12.sp, fontWeight = androidx.compose.ui.text.font.FontWeight.Bold, modifier = androidx.compose.ui.Modifier.clickable { RemoteCtl.stop() }.padding(horizontal = 8.dp, vertical = 4.dp))
                }
                androidx.compose.foundation.layout.Box(androidx.compose.ui.Modifier.weight(1f)) {
                val relogin by Sessions.relogin.collectAsState()
                if (relogin) { Sessions.relogin.value = false; logged = false }
                val adding by Servers.adding.collectAsState()
                if (!logged) LoginScreen(this@MainActivity) { logged = true; Sessions.relogin.value = false; WatchService.schedule(this@MainActivity); WatchService.sync(this@MainActivity); Push.start(this@MainActivity) }
                else if (locked) me.icall.klonidesk.ui.LockScreen { askUnlock() }
                else if (adding) LoginScreen(this@MainActivity, adding = true) { Servers.adding.value = false }
                else {
                    BackHandler(enabled = screen != Screen.Home) { screen = Screen.Home }
                    when (screen) {
                        Screen.Home -> Home(current, page, nav = nav, setCurrent = { current = it; Store.last = it; page = 1 }, onPageChange = { page = it }, shared, sharedImage, onShared = { shared = null; sharedImage = null; sharedFile = null }, sharedFile = sharedFile,
                            settings = { screen = Screen.Settings }, superchrome = { screen = Screen.SuperChrome }, costs = { screen = Screen.Costs }, tasks = { screen = Screen.Tasks },
                            openClok = { run, canStop, best -> clokTarget = Triple(run, canStop, best); screen = Screen.ClokLive },
                            pendingAmpToken = pendingAmpToken, onAmpHandled = { pendingAmpToken = null })
                        Screen.Settings -> SettingsScreen(back = { screen = Screen.Home }, logout = { Store.logout(); Store.wipeCopies(); WatchService.sync(this@MainActivity); logged = false })
                        Screen.SuperChrome -> SuperChromeScreen(back = { screen = Screen.Home })
                        Screen.Tasks -> me.icall.klonidesk.ui.TasksScreen(back = { screen = Screen.Home }, open = { current = it; Store.last = it; page = 1; screen = Screen.Home })
                        Screen.Costs -> me.icall.klonidesk.ui.CostsScreen(back = { screen = Screen.Home }, open = { current = it; Store.last = it; page = 1; screen = Screen.Home })
                        Screen.ClokLive -> {
                            val t = clokTarget
                            if (t == null) { screen = Screen.Home }
                            else me.icall.klonidesk.ui.ClokLiveScreen(t.first, t.second, t.third, back = { screen = Screen.Home }, openSession = { current = it; Store.last = it; page = 1; screen = Screen.Home })
                        }
                    }
                }
            }
              }
              }
        }
    }

    override fun onStart() {
        super.onStart(); Sessions.fg = true; Sessions.hold(this); me.icall.klonidesk.BgSync.soon(); Sessions.shown?.let { Sessions.clearNotif(it) }; WatchService.sync(this); Push.start(this)
        if (!locked && !asking && Store.lock && Store.token != null && leftAt > 0 && System.currentTimeMillis() - leftAt > 60_000L) { locked = true; askUnlock() }
    }
    override fun onResume() { super.onResume(); try { getSystemService(android.app.NotificationManager::class.java).cancel(7011) } catch (e: Exception) { }; RemoteCtl.resumed(this) }
    override fun onPause() { RemoteCtl.paused(this); super.onPause() }
    override fun onStop() { Sessions.fg = false; if (!asking) leftAt = System.currentTimeMillis(); Sessions.release(); super.onStop() }
    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); outState.putInt("kd_page", page); outState.putString("kd_screen", screen.name) }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); handle(intent) }

    private fun isImeVisible(): Boolean = try {
        androidx.core.view.ViewCompat.getRootWindowInsets(window.decorView)
            ?.isVisible(androidx.core.view.WindowInsetsCompat.Type.ime()) == true
    } catch (_: Exception) { false }

    // ---- 1er appui des touches physiques (22/12, « j'ai besoin d'appuyer 2 fois ») ----
    // Apres un contact avec l'ecran, Android est en « mode tactile » : il AVALE le premier appui d'une touche de direction (ViewRootImpl,
    // checkForLeavingTouchModeAndConsume) et ne nous remet que le relachement. On rejoue alors l'appui manquant.
    private var downSeen = 0L
    private var downKey = 0
    private var focusAt = 0L
    override fun onWindowFocusChanged(hasFocus: Boolean) { super.onWindowFocusChanged(hasFocus); if (hasFocus) focusAt = android.os.SystemClock.uptimeMillis() }

    override fun dispatchKeyEvent(event: android.view.KeyEvent): Boolean {
        if (event.keyCode in android.view.KeyEvent.KEYCODE_DPAD_UP..android.view.KeyEvent.KEYCODE_DPAD_CENTER) {
            if (event.action == android.view.KeyEvent.ACTION_DOWN) { downSeen = event.downTime; downKey = event.keyCode }
            else if (event.action == android.view.KeyEvent.ACTION_UP) {
                val lost = !(downSeen == event.downTime && downKey == event.keyCode)
                downSeen = 0L; downKey = 0
                // appui commence dans CETTE fenetre (pas le relachement d'une touche enfoncee dans une autre appli ou un dialogue)
                if (lost && !event.isCanceled && event.downTime >= focusAt && !PromptNav.editingText) handleKey(android.view.KeyEvent.changeAction(event, android.view.KeyEvent.ACTION_DOWN))
            }
        }
        return handleKey(event)
    }

    private fun handleKey(event: android.view.KeyEvent): Boolean {
        val kc = event.keyCode
        val act = event.action
        val typingCursor = PromptNav.editingText && (!PromptNav.isPhoneLayout || isImeVisible())
        if (kc == android.view.KeyEvent.KEYCODE_DPAD_CENTER) {
            if (PromptNav.chatShown) {
                if (act == android.view.KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                    if (PromptNav.onCenter?.invoke() == true) { PromptNav.centerEaten = true; return true }
                } else if (act == android.view.KeyEvent.ACTION_UP && PromptNav.centerEaten) {
                    PromptNav.centerEaten = false; return true
                } else if (PromptNav.centerEaten) return true
            } else if (PromptNav.mailsShown && !typingCursor) {
                if (act == android.view.KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                    if (PromptNav.onMailCenter?.invoke() == true) { PromptNav.centerEaten = true; return true }
                } else if (act == android.view.KeyEvent.ACTION_UP && PromptNav.centerEaten) {
                    PromptNav.centerEaten = false; return true
                } else if (PromptNav.centerEaten) return true
            }
        }
        if (kc == android.view.KeyEvent.KEYCODE_DPAD_UP || kc == android.view.KeyEvent.KEYCODE_MENU || kc == android.view.KeyEvent.KEYCODE_SOFT_LEFT) {
            if (PromptNav.chatShown) {
                if (act == android.view.KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                    if (PromptNav.onUp?.invoke() == true) { PromptNav.upEaten = true; return true }
                } else if (act == android.view.KeyEvent.ACTION_UP && PromptNav.upEaten) {
                    PromptNav.upEaten = false; return true
                } else if (PromptNav.upEaten) return true
            } else if (kc == android.view.KeyEvent.KEYCODE_DPAD_UP && PromptNav.mailsShown && PromptNav.mailOpen && !typingCursor) {
                if (act == android.view.KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                    if (PromptNav.onMailUp?.invoke() == true) { PromptNav.upEaten = true; return true }
                } else if (act == android.view.KeyEvent.ACTION_UP && PromptNav.upEaten) {
                    PromptNav.upEaten = false; return true
                } else if (PromptNav.upEaten) return true
            }
        }
        if (kc == android.view.KeyEvent.KEYCODE_DPAD_LEFT || kc == android.view.KeyEvent.KEYCODE_DPAD_RIGHT) {
            val dir = if (kc == android.view.KeyEvent.KEYCODE_DPAD_RIGHT) 1 else -1
            val canNavMail = PromptNav.mailsShown && !typingCursor
            val canNavSess = PromptNav.chatShown && !typingCursor
            if (canNavMail || canNavSess) {
                if (act == android.view.KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                    if (canNavMail) PromptNav.onMailStep?.invoke(dir) else PromptNav.onSessionStep?.invoke(dir)
                    PromptNav.lrEaten = true
                    return true // toujours consommer : ne jamais laisser HorizontalPager revenir aux Sessions
                } else if (act == android.view.KeyEvent.ACTION_UP) {
                    PromptNav.lrEaten = false
                    return true
                } else return true
            }
        }
        if (PromptNav.active && (kc == android.view.KeyEvent.KEYCODE_VOLUME_UP || kc == android.view.KeyEvent.KEYCODE_VOLUME_DOWN)) {
            val handler = PromptNav.onStep
            if (handler != null) {
                if (act == android.view.KeyEvent.ACTION_DOWN) {
                    val dir = if (kc == android.view.KeyEvent.KEYCODE_VOLUME_UP) -1 else 1
                    if (handler(dir)) return true
                } else if (act == android.view.KeyEvent.ACTION_UP) {
                    return true // avale aussi le relachement pour ne pas flasher la barre de volume Android
                }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun handle(i: Intent?) {
        i?.getStringExtra("openAmp")?.takeIf { it.isNotBlank() }?.let {
            i.removeExtra("openAmp")
            if (Store.machineId.isNotBlank()) { Store.machineId = ""; Store.machineName = ""; Sessions.reset() }
            pendingAmpToken = it
            goTo(0)
        }
        i?.getStringExtra("open")?.let { current = it; Store.last = it; goTo(if (i.getBooleanExtra("info", false)) 2 else 1) }
        if (i?.getBooleanExtra("sessions", false) == true) goTo(0)
        if (i?.getBooleanExtra("settings", false) == true) screen = Screen.Settings
        if (i?.getBooleanExtra("tasks", false) == true) screen = Screen.Tasks
        if (i?.getBooleanExtra("superchrome", false) == true) screen = Screen.SuperChrome
        // 18/12 : bouton « KloniDesk » ajoute dans l'appli Gmail Android par le module M5S_MODS (comme l'extension Gmail du PC) :
        // le mail part tout de suite dans une NOUVELLE session (le serveur la cree et recoit le texte), sans toucher a la saisie ouverte.
        if (i?.getBooleanExtra("newMail", false) == true) {
            val mailText = i.getStringExtra(Intent.EXTRA_TEXT).orEmpty().take(120000)
            val mailModel = i.getStringExtra("model")?.takeIf { it.isNotBlank() }
            if (mailText.isNotBlank()) {
                // 1.44.6 : on reste dans Gmail (le module affiche « envoyé »), l appli repart aussitot en arriere-plan
                moveTaskToBack(true)
                overridePendingTransition(0, 0)
                kotlinx.coroutines.MainScope().launch {
                    try {
                        val nid = Sessions.create(null, mailModel)
                        if (nid.isNotBlank()) {
                            Net.post("/api/send", org.json.JSONObject().put("id", nid).put("text", mailText))
                        }
                    } catch (e: Exception) { me.icall.klonidesk.toastErr(this@MainActivity, e) }
                }
            }
            return
        }
        if (i?.action == Intent.ACTION_SEND) {
            i.getStringExtra(Intent.EXTRA_TEXT)?.let { shared = it }
            @Suppress("DEPRECATION") (i.getParcelableExtra(Intent.EXTRA_STREAM) as? android.net.Uri)?.let { u ->
                val mt = i.type ?: contentResolver.getType(u) ?: ""
                if (mt.startsWith("image/") && !mt.contains("svg")) sharedImage = u else sharedFile = u
            }
            if (current != null) goTo(1)
        }
    }
}
