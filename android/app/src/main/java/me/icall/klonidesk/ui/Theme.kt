package me.icall.klonidesk.ui

import android.app.Activity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.em
import androidx.core.view.WindowCompat

/**
 * Couleurs EXACTES de la page KloniDesk (web/css/01-base.css : --bg, --panel, --side, --accent...), clair et sombre.
 * Theme clair par defaut (comme le site), basculable en sombre dans Parametres.
 */
object Kc {
    var dark by mutableStateOf(false)
    private fun c(l: Long, d: Long) = Color(if (dark) d else l)
    val bg get() = c(0xFFF7F6F3, 0xFF1B1A18)
    val card get() = c(0xFFFFFFFF, 0xFF232220)      // --panel
    val side get() = c(0xFFEFEDE8, 0xFF161514)      // --side (barre des sessions)
    val line get() = c(0xFFE2DFD8, 0xFF34322E)
    val ink get() = c(0xFF24221F, 0xFFE9E6E0)       // --text
    val mute get() = c(0xFF77726A, 0xFF9A958C)
    val clay get() = c(0xFFC2603F, 0xFFE08463)      // --accent
    val claySoft get() = c(0xFFF6E4DC, 0xFF3A2A23)  // --accent-soft
    val blue get() = clay                            // bouton principal = l'accent de la page
    val userInk get() = c(0xFF2D4A6B, 0xFFCFE0F3)   // --user
    val user get() = c(0xFFE6EDF5, 0xFF263445)      // --user-bg
    val code get() = c(0xFFF1EFEA, 0xFF2B2A27)      // --code-bg
    val tool get() = c(0xFFFAF9F6, 0xFF1F1E1C)
    val ok get() = c(0xFF3F8F5A, 0xFF6CC08A)
    val warn get() = c(0xFFB7791F, 0xFFE0A84A)
    val work get() = Color(0xFFF59E0B)              // roue « travaille » de la barre laterale
    val err get() = c(0xFFB23B3B, 0xFFEC7A7A)
    val errBg get() = c(0xFFFBEDED, 0xFF3A2224)
    val opus = Color(0xFFC2603F)
    val sonnet = Color(0xFF3C6DB0)
    val haiku = Color(0xFF7A7A7A)
    val fable = Color(0xFF8A5CC2)
    val codex = Color(0xFF10A37F) // Codex (OpenAI), comme --codex de la page
    val gNeon = Color(0xFF4285F4)
    val gHelium = Color(0xFF0EA5E9)
    val gCarbon = Color(0xFF7C3AED)
    val gOrch = Color(0xFFD97706)
    val gHydrogen = Color(0xFF1EA362)
    val cxAstra = Color(0xFF0D9488)
    val cxTerra = Color(0xFF65A30D)
    val cxLuna = Color(0xFF475569)
}
fun modelColor(m: String): Color = when {
    m.contains("neon", true) -> Kc.gNeon
    m.contains("helium", true) -> Kc.gHelium
    m.contains("carbon", true) -> Kc.gCarbon
    m.contains("orchestrator", true) -> Kc.gOrch
    m.contains("hydrogen", true) || m.contains("gemini", true) -> Kc.gHydrogen
    m.contains("astra", true) -> Kc.cxAstra
    m.contains("terra", true) -> Kc.cxTerra
    m.contains("luna", true) -> Kc.cxLuna
    m.contains("codex", true) || m.contains("gpt", true) || m.contains("sol", true) || m.contains("mimo", true) -> Kc.codex
    m.contains("sonnet", true) || m.contains("deepseek", true) -> Kc.sonnet
    m.contains("haiku", true) -> Kc.haiku
    m.contains("fable", true) || m.contains("savant", true) -> Kc.fable
    else -> Kc.opus
}

@Composable
fun KloniTheme(content: @Composable () -> Unit) {
    val t = me.icall.klonidesk.Store.themeState.value
    val isDark = if (t == "dark") true else if (t == "auto") isSystemInDarkTheme() else false
    Kc.dark = isDark
    val view = LocalView.current
    if (!view.isInEditMode) {
        val statusC = Kc.card.toArgb()
        val navC = Kc.bg.toArgb()
        SideEffect {
            val win = (view.context as? Activity)?.window ?: return@SideEffect
            @Suppress("DEPRECATION")
            win.statusBarColor = statusC
            @Suppress("DEPRECATION")
            win.navigationBarColor = navC
            val ctrl = WindowCompat.getInsetsController(win, view)
            ctrl.isAppearanceLightStatusBars = !isDark
            ctrl.isAppearanceLightNavigationBars = !isDark
        }
    }
    val cs = if (isDark) darkColorScheme(primary = Kc.clay, secondary = Kc.clay, background = Kc.bg, surface = Kc.card, onSurface = Kc.ink, onBackground = Kc.ink, surfaceVariant = Kc.code, outline = Kc.line)
    else lightColorScheme(primary = Kc.clay, secondary = Kc.clay, background = Kc.bg, surface = Kc.card, onSurface = Kc.ink, onBackground = Kc.ink, surfaceVariant = Kc.code, outline = Kc.line)
    // Interligne proportionnel (le defaut Material = 24 sp fixe : petit texte « double interligne » sur le F21)
    MaterialTheme(colorScheme = cs) {
        CompositionLocalProvider(LocalTextStyle provides LocalTextStyle.current.copy(lineHeight = 1.35.em), content = content)
    }
}

/** Sens d'un texte d'apres la MAJORITE de ses lettres (hebreu contre latin), comme la page (18/11) ; TextDirection.Content
 *  ne regardait que la 1re lettre : un paragraphe francais qui commence par un mot hebreu partait a droite. */
fun dirOf(t: CharSequence): androidx.compose.ui.text.style.TextDirection {
    var he = 0; var la = 0
    for (c in t) { if (c in '\u0590'..'\u05FF') he++ else if (c in 'A'..'Z' || c in 'a'..'z' || c in '\u00C0'..'\u024F') la++ }
    return if (he > la) androidx.compose.ui.text.style.TextDirection.Rtl else if (la > 0) androidx.compose.ui.text.style.TextDirection.Ltr else androidx.compose.ui.text.style.TextDirection.Content
}

/** 24/12 : a poser sur tout HorizontalPager. Pendant une rotation, Android mesure parfois l'ecran avec une largeur de 0 : toutes les pages y « tiennent »
 *  et le pager s'arrete sur la DERNIERE (l'appli s'ouvrait sur Serveurs, 5 rotations sur 10). Cette mesure-la ne va plus jusqu'a lui. */
fun androidx.compose.ui.Modifier.noZeroWidth() = layout { m, c -> if (c.maxWidth == 0) layout(0, 0) { } else { val r = m.measure(c); layout(r.width, r.height) { r.place(0, 0) } } }
