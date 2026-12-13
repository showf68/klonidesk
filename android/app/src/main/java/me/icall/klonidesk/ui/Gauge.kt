package me.icall.klonidesk.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Jauge ronde de la page (css .ring) : piste douce, disque interieur, arc en degrade lumineux (vert < 70 %, orange < 90 %,
 * rose au-dela), pourcentage au centre + fenetre (5 H / 7 J), echeance dessous. L'arc se remplit en 1 s a l'ouverture.
 */
private val LOW = listOf(Color(0xFF4ADE80), Color(0xFF16A34A))
private val MED = listOf(Color(0xFFFBBF24), Color(0xFFF97316))
private val HIGH = listOf(Color(0xFFFB7185), Color(0xFFE11D48))
fun gaugeColor(p: Int): Color = if (p >= 90) (if (Kc.dark) Color(0xFFFB7185) else Color(0xFFE11D48))
    else if (p >= 70) (if (Kc.dark) Color(0xFFFB923C) else Color(0xFFEA580C))
    else (if (Kc.dark) Color(0xFF4ADE80) else Color(0xFF16A34A))

@Composable
fun RingGauge(pct: Int?, label: String, sub: String, size: Dp = 96.dp, accent: Boolean = false) {
    val p = (pct ?: 0).coerceIn(0, 100)
    val cols = if (p >= 90) HIGH else if (p >= 70) MED else LOW
    val anim = remember { Animatable(0f) }
    LaunchedEffect(p) { anim.animateTo(p / 100f, tween(900, easing = CubicBezierEasing(.2f, .8f, .2f, 1f))) }
    val track = if (accent) Kc.claySoft else Kc.line.copy(alpha = 0.65f)
    val inner = Kc.card
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(size), contentAlignment = Alignment.Center) {
            Canvas(Modifier.size(size)) {
                val sw = this.size.minDimension * 0.092f
                val r = (this.size.minDimension - sw) / 2f
                val tl = Offset(center.x - r, center.y - r)
                drawCircle(track, r, style = Stroke(sw))
                drawCircle(inner, r - sw * 0.68f)
                if (pct != null && anim.value > 0f) {
                    val brush = Brush.linearGradient(cols, start = Offset(0f, 0f), end = Offset(this.size.width, this.size.height))
                    // halo lumineux discret sous l'arc
                    drawArc(cols[0].copy(alpha = if (Kc.dark) 0.24f else 0.18f), -90f, 360f * anim.value, false, tl, Size(r * 2, r * 2), style = Stroke(sw * 1.95f, cap = StrokeCap.Round))
                    drawArc(brush, -90f, 360f * anim.value, false, tl, Size(r * 2, r * 2), style = Stroke(sw, cap = StrokeCap.Round))
                }
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(if (pct == null) "—" else "$p%", fontSize = (size.value * 0.23f).sp, fontWeight = FontWeight.ExtraBold, color = if (pct == null) Kc.mute else gaugeColor(p), letterSpacing = (-0.5).sp, lineHeight = (size.value * 0.25f).sp, style = androidx.compose.ui.text.TextStyle(fontFeatureSettings = "tnum"))
                Text(label.uppercase(), fontSize = (size.value * 0.098f).sp, fontWeight = FontWeight.SemiBold, color = Kc.mute, letterSpacing = 1.1.sp, lineHeight = (size.value * 0.12f).sp)
            }
        }
        if (sub.isNotBlank()) Text(sub, fontSize = 10.5.sp, color = Kc.mute, maxLines = 1, textAlign = TextAlign.Center, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis, style = androidx.compose.ui.text.TextStyle(fontFeatureSettings = "tnum"), modifier = Modifier.padding(top = 5.dp))
    }
}
