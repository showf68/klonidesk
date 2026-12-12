package me.icall.klonidesk.ui

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import me.icall.klonidesk.Sessions

/**
 * Ecran principal, comme la page sur un telephone : cinq panneaux cote a cote qu'on fait glisser du doigt.
 *   tout a gauche = les mails (label traiting, 22/11)  ·  les sessions  ·  la conversation  ·  les infos de la session  ·  l'ACCUEIL (12/12 : services connectes, quotas, reglages)
 * Glisser vers la droite = panneau de gauche ; glisser vers la gauche = panneau de droite.
 * Retour (12/12, l’utilisateur) : UN appui = le panneau juste a gauche ; DEUX appuis rapides = fermer l'appli.
 * `startPage` et `go()` gardent la numerotation d'origine (0 sessions, 1 conversation, 2 infos, 3 accueil) : les mails sont a -1,
 * le pager decale d'un cran (index 0 = mails) pour que MainActivity et les intents n'aient rien a changer.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun Home(current: String?, startPage: Int, setCurrent: (String) -> Unit, shared: String?, sharedImage: Uri?, onShared: () -> Unit, settings: () -> Unit, superchrome: () -> Unit, costs: () -> Unit = {}, tasks: () -> Unit = {}) {
    val pager = rememberPagerState(initialPage = startPage + 1) { 5 }
    val scope = rememberCoroutineScope()
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val list by Sessions.list.collectAsState()
    fun go(p: Int) = scope.launch { pager.animateScrollToPage(p + 1) } // p : -1 mails, 0 sessions, 1 conversation, 2 infos, 3 accueil
    LaunchedEffect(startPage) { if (pager.currentPage != startPage + 1) pager.scrollToPage(startPage + 1) }
    // 12/12 : retour = panneau de gauche ; 2e appui en moins de 0,6 s = fermer l'appli (tout a gauche : un petit mot le dit)
    var lastBack by androidx.compose.runtime.remember { androidx.compose.runtime.mutableLongStateOf(0L) }
    BackHandler(enabled = true) {
        val now = System.currentTimeMillis()
        if (now - lastBack < 600L) { (ctx as? android.app.Activity)?.finish(); return@BackHandler }
        lastBack = now
        if (pager.currentPage > 0) scope.launch { pager.animateScrollToPage(pager.currentPage - 1) }
        else android.widget.Toast.makeText(ctx, "Appuie encore une fois pour fermer", android.widget.Toast.LENGTH_SHORT).show()
    }
    // 22/11 + 08/12 : la session affichee a ete fermee (ici ou ailleurs) => retour a la liste des sessions (depuis Discussion OU Infos)
    LaunchedEffect(current, list) {
        if (current != null && list.isNotEmpty() && list.none { it.id == current } && pager.currentPage in 2..3) {
            kotlinx.coroutines.delay(900)
            if (Sessions.list.value.none { it.id == current } && pager.currentPage in 2..3) pager.animateScrollToPage(1)
        }
    }

    Box(Modifier.fillMaxSize()) {
        HorizontalPager(pager, Modifier.fillMaxSize(), beyondViewportPageCount = 1, key = { it }) { page ->
            when (page) {
                0 -> MailsPane(active = pager.currentPage == 0, openSession = { setCurrent(it); go(1) }, toSessions = { go(0) }, toHome = { go(3) })
                1 -> SessionsPane(current, open = { setCurrent(it); go(1) }, settings = settings, superchrome = superchrome, costs = costs, tasks = tasks)
                // key : tout l'etat de l'ecran (defilement, saisie, dictee) appartient a UNE session ; en changer repart de zero
                2 -> if (current != null) androidx.compose.runtime.key(current) { ChatScreen(current, shared, sharedImage, onShared, back = { go(0) }, info = { go(2) }, menu = { go(0) }) }
                     else Empty(list.isEmpty()) { go(0) }
                3 -> InfoPane(current, onClosed = { go(0) })
                else -> AccueilPane(active = pager.currentPage == 4, settings = settings, superchrome = superchrome, costs = costs, tasks = tasks)
            }
        }
        // commande a autoriser / phrase d'un coffre demandees par le serveur (26/11, Approvals.kt)
        Approvals()
        // cinq points en haut : ou suis-je (mails · sessions · conversation · infos · accueil)
        Row(Modifier.align(Alignment.TopCenter).padding(top = 3.dp), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            for (i in 0..4) Box(Modifier.size(if (pager.currentPage == i) 14.dp else 5.dp, 3.dp).clip(RoundedCornerShape(2.dp)).background(if (pager.currentPage == i) Kc.clay else Kc.line).clickable { go(i - 1) })
        }
    }
}

@Composable
private fun Empty(none: Boolean, open: () -> Unit) {
    Column(Modifier.fillMaxSize().background(Kc.bg).padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Box(Modifier.size(56.dp).clip(CircleShape).background(Kc.claySoft), contentAlignment = Alignment.Center) { Text("K", color = Kc.clay, fontSize = 26.sp, fontWeight = FontWeight.ExtraBold) }
        Text(if (none) "Aucune session ouverte" else "Choisis une session", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Kc.ink, modifier = Modifier.padding(top = 14.dp))
        Text("Glisse vers la droite pour voir tes sessions,\nvers la gauche pour les infos et les quotas.", fontSize = 13.sp, color = Kc.mute, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 6.dp))
        Text("Voir les sessions", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.sp,
            modifier = Modifier.padding(top = 18.dp).clip(RoundedCornerShape(999.dp)).background(Kc.clay).clickable(onClick = open).padding(horizontal = 20.dp, vertical = 10.dp))
    }
}
