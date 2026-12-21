package me.icall.klonidesk.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Jauges fines et soignees pour le panneau droit (Serveur RAM/IO, Provider quotas restants, Discussion contexte restant).
 * - Mode usage (`remaining = false`) : vert < warnAt, orange < errAt, rouge >= errAt.
 * - Mode restant (`remaining = true`) : vert > 30 %, orange 11..30 %, rouge <= 10 %.
 */
private val G_OK = listOf(Color(0xFF34D399), Color(0xFF16A34A))
private val G_WARN = listOf(Color(0xFFFBBF24), Color(0xFFEA580C))
private val G_ERR = listOf(Color(0xFFFB7185), Color(0xFFE11D48))
private val GaugeTnum = TextStyle(fontFeatureSettings = "tnum")

fun gaugeColor(p: Int, warnAt: Int = 70, errAt: Int = 90, remaining: Boolean = false): Color {
    val level = if (remaining) {
        when { p <= 10 -> 2; p <= 30 -> 1; else -> 0 }
    } else {
        when { p >= errAt -> 2; p >= warnAt -> 1; else -> 0 }
    }
    return when (level) {
        2 -> if (Kc.dark) Color(0xFFFB7185) else Color(0xFFE11D48)
        1 -> if (Kc.dark) Color(0xFFFB923C) else Color(0xFFD97706)
        else -> if (Kc.dark) Color(0xFF4ADE80) else Color(0xFF16A34A)
    }
}

private fun gaugeGradient(p: Int, warnAt: Int, errAt: Int, remaining: Boolean): List<Color> =
    if (remaining) when { p <= 10 -> G_ERR; p <= 30 -> G_WARN; else -> G_OK }
    else when { p >= errAt -> G_ERR; p >= warnAt -> G_WARN; else -> G_OK }

@Composable
fun RingGauge(
    pct: Int?,
    label: String,
    sub: String,
    size: Dp = 64.dp,
    accent: Boolean = false,
    warnAt: Int = 70,
    errAt: Int = 90,
    remaining: Boolean = false,
    valueText: String? = null,
) {
    val p = (pct ?: 0).coerceIn(0, 100)
    val cols = gaugeGradient(p, warnAt, errAt, remaining)
    val anim = remember { Animatable(0f) }
    LaunchedEffect(p) { anim.animateTo(p / 100f, tween(650, easing = CubicBezierEasing(.2f, .8f, .2f, 1f))) }
    val track = if (accent) Kc.claySoft else Kc.line.copy(alpha = 0.65f)
    val inner = Kc.card
    val txtColor = if (pct == null) Kc.mute else gaugeColor(p, warnAt, errAt, remaining)
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(size), contentAlignment = Alignment.Center) {
            Canvas(Modifier.size(size)) {
                val sw = this.size.minDimension * 0.088f
                val r = (this.size.minDimension - sw) / 2f
                val tl = Offset(center.x - r, center.y - r)
                drawCircle(track, r, style = Stroke(sw))
                drawCircle(inner, r - sw * 0.68f)
                if (pct != null && anim.value > 0f) {
                    val brush = Brush.linearGradient(cols, start = Offset(0f, 0f), end = Offset(this.size.width, this.size.height))
                    drawArc(cols[0].copy(alpha = if (Kc.dark) 0.22f else 0.14f), -90f, 360f * anim.value, false, tl, Size(r * 2, r * 2), style = Stroke(sw * 1.8f, cap = StrokeCap.Round))
                    drawArc(brush, -90f, 360f * anim.value, false, tl, Size(r * 2, r * 2), style = Stroke(sw, cap = StrokeCap.Round))
                }
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    if (pct == null) "—" else (valueText ?: "$p%"),
                    fontSize = (size.value * 0.225f).sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = txtColor,
                    letterSpacing = (-0.5).sp,
                    lineHeight = (size.value * 0.24f).sp,
                    style = GaugeTnum,
                    maxLines = 1,
                )
                Text(
                    label.uppercase(),
                    fontSize = (size.value * 0.10f).coerceIn(7.5f, 9.5f).sp,
                    fontWeight = FontWeight.SemiBold,
                    color = Kc.mute,
                    letterSpacing = 0.7.sp,
                    lineHeight = (size.value * 0.12f).sp,
                    maxLines = 1,
                )
            }
        }
        if (sub.isNotBlank()) Text(
            sub,
            fontSize = 10.sp,
            color = Kc.mute,
            maxLines = 1,
            textAlign = TextAlign.Center,
            overflow = TextOverflow.Ellipsis,
            style = GaugeTnum,
            modifier = Modifier.padding(top = 4.dp),
        )
    }
}

/** Barre horizontale fine pour la section Discussion (contexte restant) : compacte, lisible, sans manger de hauteur. */
@Composable
fun LinearMeter(
    pct: Int,
    title: String,
    rightValue: String,
    sub: String = "",
    remaining: Boolean = true,
    warnAt: Int = 70,
    errAt: Int = 90,
) {
    val p = pct.coerceIn(0, 100)
    val c = gaugeColor(p, warnAt, errAt, remaining)
    Column(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(title, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(rightValue, fontSize = 12.sp, fontWeight = FontWeight.ExtraBold, color = c, style = GaugeTnum, maxLines = 1)
        }
        Spacer(Modifier.height(5.dp))
        Box(Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(999.dp)).background(Kc.line.copy(alpha = 0.7f))) {
            Box(Modifier.fillMaxWidth(p / 100f).fillMaxHeight().clip(RoundedCornerShape(999.dp)).background(c))
        }
        if (sub.isNotBlank()) {
            Spacer(Modifier.height(4.dp))
            Text(sub, fontSize = 10.sp, color = Kc.mute, style = GaugeTnum, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
