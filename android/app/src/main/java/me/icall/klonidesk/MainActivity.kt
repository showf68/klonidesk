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
import me.icall.klonidesk.ui.Home
import me.icall.klonidesk.ui.KloniTheme
import me.icall.klonidesk.ui.LoginScreen
import me.icall.klonidesk.ui.SettingsScreen
import me.icall.klonidesk.ui.SuperChromeScreen

/** Pont leger pour les touches Volume Haut / Bas quand le champ de saisie du chat a le focus (13/12 : remonter dans les anciens prompts). */
object PromptNav {
    @Volatile var active: Boolean = false
    @Volatile var onStep: ((Int) -> Boolean)? = null // -1 = plus ancien (Vol+), +1 = plus recent (Vol-)
    // 17/12 : bouton du MILIEU du pave directionnel (clavier physique) = envoyer le message / la dictee, comme Entree
    @Volatile var chatShown: Boolean = false // la conversation est le panneau affiche (pose par Home)
    @Volatile var onCenter: (() -> Boolean)? = null // vrai = message envoye (touche consommee)
    @Volatile var centerEaten: Boolean = false
    // 18/12 : touche programmable GAUCHE sous l'ecran (MENU sur M5S/F21, SOFT_LEFT ailleurs) = lancer la dictee ; re-appui = couper et envoyer
    @Volatile var onLeft: (() -> Boolean)? = null
    @Volatile var leftEaten: Boolean = false
}

/** Ecrans : connexion, accueil a trois panneaux (sessions · conversation · infos), parametres, SUPERCHROME. */
enum class Screen { Home, Settings, SuperChrome, Costs, Tasks }

class MainActivity : ComponentActivity() {
    private var screen by mutableStateOf(Screen.Home)
    private var logged by mutableStateOf(false)
    private var current by mutableStateOf<String?>(null)
    private var page by mutableIntStateOf(1)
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
        logged = Store.server.isNotBlank() && Store.token != null
        if (logged && Store.lock) { locked = true; askUnlock() }
        current = Store.last
        if (current == null) page = 0
        handle(intent)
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
                if (!logged) LoginScreen(this@MainActivity) { logged = true; Sessions.relogin.value = false; WatchService.schedule(this@MainActivity); WatchService.sync(this@MainActivity); Push.start(this@MainActivity) }
                else if (locked) me.icall.klonidesk.ui.LockScreen { askUnlock() }
                else {
                    BackHandler(enabled = screen != Screen.Home) { screen = Screen.Home }
                    when (screen) {
                        Screen.Home -> Home(current, page, setCurrent = { current = it; Store.last = it; page = 1 }, onPageChange = { page = it }, shared, sharedImage, onShared = { shared = null; sharedImage = null; sharedFile = null }, sharedFile = sharedFile,
                            settings = { screen = Screen.Settings }, superchrome = { screen = Screen.SuperChrome }, costs = { screen = Screen.Costs }, tasks = { screen = Screen.Tasks })
                        Screen.Settings -> SettingsScreen(back = { screen = Screen.Home }, logout = { Store.logout(); WatchService.sync(this@MainActivity); logged = false })
                        Screen.SuperChrome -> SuperChromeScreen(back = { screen = Screen.Home })
                        Screen.Tasks -> me.icall.klonidesk.ui.TasksScreen(back = { screen = Screen.Home }, open = { current = it; Store.last = it; page = 1; screen = Screen.Home })
                        Screen.Costs -> me.icall.klonidesk.ui.CostsScreen(back = { screen = Screen.Home }, open = { current = it; Store.last = it; page = 1; screen = Screen.Home })
                    }
                }
            }
              }
              }
        }
    }

    override fun onStart() {
        super.onStart(); Sessions.fg = true; Sessions.hold(this); Sessions.shown?.let { Sessions.clearNotif(it) }; WatchService.sync(this); Push.start(this)
        if (!locked && !asking && Store.lock && Store.token != null && leftAt > 0 && System.currentTimeMillis() - leftAt > 60_000L) { locked = true; askUnlock() }
    }
    override fun onResume() { super.onResume(); try { getSystemService(android.app.NotificationManager::class.java).cancel(7011) } catch (e: Exception) { }; RemoteCtl.resumed(this) }
    override fun onPause() { RemoteCtl.paused(this); super.onPause() }
    override fun onStop() { Sessions.fg = false; if (!asking) leftAt = System.currentTimeMillis(); Sessions.release(); super.onStop() }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); handle(intent) }

    override fun dispatchKeyEvent(event: android.view.KeyEvent): Boolean {
        if (event.keyCode == android.view.KeyEvent.KEYCODE_DPAD_CENTER && PromptNav.chatShown) {
            if (event.action == android.view.KeyEvent.ACTION_DOWN && event.repeatCount == 0) { if (PromptNav.onCenter?.invoke() == true) { PromptNav.centerEaten = true; return true } }
            else if (event.action == android.view.KeyEvent.ACTION_UP && PromptNav.centerEaten) { PromptNav.centerEaten = false; return true }
            else if (PromptNav.centerEaten) return true // repetition de la touche tenue
        }
        if ((event.keyCode == android.view.KeyEvent.KEYCODE_DPAD_UP || event.keyCode == android.view.KeyEvent.KEYCODE_MENU || event.keyCode == android.view.KeyEvent.KEYCODE_SOFT_LEFT) && PromptNav.chatShown) {
            if (event.action == android.view.KeyEvent.ACTION_DOWN && event.repeatCount == 0) { if (PromptNav.onLeft?.invoke() == true) { PromptNav.leftEaten = true; return true } }
            else if (event.action == android.view.KeyEvent.ACTION_UP && PromptNav.leftEaten) { PromptNav.leftEaten = false; return true }
            else if (PromptNav.leftEaten) return true // repetition de la touche tenue
        }
        if (PromptNav.active && (event.keyCode == android.view.KeyEvent.KEYCODE_VOLUME_UP || event.keyCode == android.view.KeyEvent.KEYCODE_VOLUME_DOWN)) {
            val handler = PromptNav.onStep
            if (handler != null) {
                if (event.action == android.view.KeyEvent.ACTION_DOWN) {
                    val dir = if (event.keyCode == android.view.KeyEvent.KEYCODE_VOLUME_UP) -1 else 1
                    if (handler(dir)) return true
                } else if (event.action == android.view.KeyEvent.ACTION_UP) {
                    return true // avale aussi le relachement pour ne pas flasher la barre de volume Android
                }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun handle(i: Intent?) {
        i?.getStringExtra("open")?.let { current = it; Store.last = it; screen = Screen.Home; page = if (i.getBooleanExtra("info", false)) 2 else 1 }
        if (i?.getBooleanExtra("sessions", false) == true) { screen = Screen.Home; page = 0 }
        if (i?.getBooleanExtra("settings", false) == true) screen = Screen.Settings
        if (i?.getBooleanExtra("tasks", false) == true) screen = Screen.Tasks
        if (i?.getBooleanExtra("superchrome", false) == true) screen = Screen.SuperChrome
        if (i?.action == Intent.ACTION_SEND) {
            i.getStringExtra(Intent.EXTRA_TEXT)?.let { shared = it }
            @Suppress("DEPRECATION") (i.getParcelableExtra(Intent.EXTRA_STREAM) as? android.net.Uri)?.let { u ->
                val mt = i.type ?: contentResolver.getType(u) ?: ""
                if (mt.startsWith("image/") && !mt.contains("svg")) sharedImage = u else sharedFile = u
            }
            if (current != null) { screen = Screen.Home; page = 1 }
        }
    }
}
