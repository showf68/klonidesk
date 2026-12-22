package me.icall.klonidesk.ui

import android.graphics.Bitmap
import android.graphics.Canvas as AndroidCanvas
import android.graphics.Paint
import android.graphics.Path as AndroidPath
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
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
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.sin

private enum class AnnTool(val label: String) {
    ARROW("Flèche"),
    RECT("Cadre"),
    DRAW("Crayon"),
    TEXT("Texte"),
    ERASE("Gomme"),
}

internal sealed class AnnMark(val color: Color, val strokeFrac: Float) {
    class Arrow(val x1: Float, val y1: Float, val x2: Float, val y2: Float, color: Color, w: Float) : AnnMark(color, w)
    class Rect(val x1: Float, val y1: Float, val x2: Float, val y2: Float, color: Color, w: Float) : AnnMark(color, w)
    class Free(val pts: List<Pair<Float, Float>>, color: Color, w: Float) : AnnMark(color, w)
    class Label(val x: Float, val y: Float, val text: String, color: Color, w: Float) : AnnMark(color, w)
}

private val ANN_COLORS = listOf(
    Color(0xFFEF4444),
    Color(0xFFF59E0B),
    Color(0xFF22C55E),
    Color(0xFF3B82F6),
    Color(0xFFFFFFFF),
)

private fun distSegNorm(px: Float, py: Float, x1: Float, y1: Float, x2: Float, y2: Float): Float {
    val dx = x2 - x1; val dy = y2 - y1; val l2 = dx * dx + dy * dy
    if (l2 <= 1e-8f) return hypot(px - x1, py - y1)
    val t = (((px - x1) * dx + (py - y1) * dy) / l2).coerceIn(0f, 1f)
    return hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

private fun hitAnnMark(m: AnnMark, nx: Float, ny: Float): Boolean {
    val tol = 0.045f
    return when (m) {
        is AnnMark.Arrow -> distSegNorm(nx, ny, m.x1, m.y1, m.x2, m.y2) <= tol
        is AnnMark.Rect -> {
            val l = minOf(m.x1, m.x2); val r = maxOf(m.x1, m.x2)
            val t = minOf(m.y1, m.y2); val b = maxOf(m.y1, m.y2)
            if (nx < l - tol || nx > r + tol || ny < t - tol || ny > b + tol) false
            else minOf(abs(nx - l), abs(nx - r), abs(ny - t), abs(ny - b)) <= tol
        }
        is AnnMark.Free -> {
            if (m.pts.size <= 1) m.pts.firstOrNull()?.let { hypot(nx - it.first, ny - it.second) <= tol } ?: false
            else (1 until m.pts.size).any { i ->
                distSegNorm(nx, ny, m.pts[i - 1].first, m.pts[i - 1].second, m.pts[i].first, m.pts[i].second) <= tol
            }
        }
        is AnnMark.Label -> hypot(nx - m.x, ny - m.y) <= 0.09f
    }
}

private fun flattenAnnotatedBitmap(src: Bitmap, marks: List<AnnMark>): Bitmap {
    val out = src.copy(Bitmap.Config.ARGB_8888, true)
    val c = AndroidCanvas(out)
    val w = out.width.toFloat(); val h = out.height.toFloat()
    val ref = maxOf(w, h)
    for (m in marks) {
        val sw = maxOf(3f, m.strokeFrac * ref)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = m.color.toArgb()
            strokeWidth = sw
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        when (m) {
            is AnnMark.Arrow -> {
                val x1 = m.x1 * w; val y1 = m.y1 * h; val x2 = m.x2 * w; val y2 = m.y2 * h
                val len = hypot(x2 - x1, y2 - y1)
                if (len >= 2f) {
                    val ang = atan2(y2 - y1, x2 - x1)
                    val head = maxOf(sw * 3.4f, min(len * 0.42f, sw * 5.2f))
                    c.drawLine(x1, y1, x2 - cos(ang) * head * 0.72f, y2 - sin(ang) * head * 0.72f, p)
                    val tri = AndroidPath().apply {
                        moveTo(x2, y2)
                        lineTo(x2 - head * cos(ang - 0.46f), y2 - head * sin(ang - 0.46f))
                        lineTo(x2 - head * cos(ang + 0.46f), y2 - head * sin(ang + 0.46f))
                        close()
                    }
                    p.style = Paint.Style.FILL
                    c.drawPath(tri, p)
                }
            }
            is AnnMark.Rect -> {
                c.drawRect(minOf(m.x1, m.x2) * w, minOf(m.y1, m.y2) * h, maxOf(m.x1, m.x2) * w, maxOf(m.y1, m.y2) * h, p)
            }
            is AnnMark.Free -> {
                if (m.pts.isNotEmpty()) {
                    val path = AndroidPath().apply {
                        moveTo(m.pts[0].first * w, m.pts[0].second * h)
                        for (i in 1 until m.pts.size) lineTo(m.pts[i].first * w, m.pts[i].second * h)
                    }
                    c.drawPath(path, p)
                }
            }
            is AnnMark.Label -> {
                val fs = maxOf(26f, ref * 0.036f)
                val outline = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = android.graphics.Color.argb(225, 10, 12, 18)
                    textSize = fs
                    isFakeBoldText = true
                    style = Paint.Style.STROKE
                    strokeWidth = maxOf(4f, fs * 0.16f)
                    strokeJoin = Paint.Join.ROUND
                }
                val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = m.color.toArgb()
                    textSize = fs
                    isFakeBoldText = true
                    style = Paint.Style.FILL
                }
                val tw = fill.measureText(m.text)
                val x = (m.x * w).coerceIn(8f, maxOf(8f, w - tw - 8f))
                val baselineY = (m.y * h - fill.fontMetrics.ascent).coerceIn(fs, maxOf(fs, h - 8f))
                c.drawText(m.text, x, baselineY, outline)
                c.drawText(m.text, x, baselineY, fill)
            }
        }
    }
    return out
}

@Composable
internal fun ImageAnnotatorDialog(
    source: Bitmap,
    initialMarks: List<AnnMark> = emptyList(),
    onDismiss: () -> Unit,
    onApply: (Bitmap, List<AnnMark>) -> Unit,
) {
    var tool by remember { mutableStateOf(AnnTool.ARROW) }
    var color by remember { mutableStateOf(ANN_COLORS[0]) }
    val marks = remember(source) { mutableStateListOf<AnnMark>().apply { addAll(initialMarks) } }
    val undoStack = remember { mutableStateListOf<List<AnnMark>>() }
    var draft by remember { mutableStateOf<AnnMark?>(null) }
    var pendingTextAt by remember { mutableStateOf<Pair<Float, Float>?>(null) }
    var textDraft by remember { mutableStateOf("") }

    fun pushUndo() {
        undoStack.add(marks.toList())
        if (undoStack.size > 40) undoStack.removeAt(0)
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Column(
            Modifier.fillMaxSize().background(Color(0xEE0D0F14)).padding(horizontal = 10.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            // Barre superieure : outils + validation
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    "Fermer", color = Color(0xFFD8DAE3), fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.clip(RoundedCornerShape(10.dp)).border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(10.dp))
                        .clickable { onDismiss() }.padding(horizontal = 12.dp, vertical = 7.dp),
                )
                Spacer(Modifier.weight(1f))
                Text(
                    "Annuler", color = if (undoStack.isNotEmpty()) Color.White else Color(0x55FFFFFF), fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(Color(0x22FFFFFF))
                        .clickable(enabled = undoStack.isNotEmpty()) {
                            val prev = undoStack.removeAt(undoStack.lastIndex)
                            marks.clear(); marks.addAll(prev)
                        }.padding(horizontal = 10.dp, vertical = 7.dp),
                )
                Text(
                    "Effacer", color = if (marks.isNotEmpty()) Color.White else Color(0x55FFFFFF), fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(Color(0x22FFFFFF))
                        .clickable(enabled = marks.isNotEmpty()) { pushUndo(); marks.clear() }
                        .padding(horizontal = 10.dp, vertical = 7.dp),
                )
                Text(
                    "Appliquer", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(Kc.clay)
                        .clickable {
                            val listNow = marks.toList()
                            val res = if (listNow.isEmpty()) source else flattenAnnotatedBitmap(source, listNow)
                            onApply(res, listNow)
                        }.padding(horizontal = 14.dp, vertical = 7.dp),
                )
            }

            // Outils + couleurs
            Row(
                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                for (t in AnnTool.entries) {
                    val on = tool == t
                    Text(
                        t.label,
                        color = if (on) Color.White else Color(0xFFD0D3DC),
                        fontSize = 12.5.sp,
                        fontWeight = if (on) FontWeight.Bold else FontWeight.Medium,
                        modifier = Modifier.clip(RoundedCornerShape(9.dp))
                            .background(if (on) Kc.clay else Color(0x22FFFFFF))
                            .clickable { tool = t }
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                    )
                }
                Spacer(Modifier.width(4.dp))
                for (c in ANN_COLORS) {
                    val on = color == c
                    Box(
                        Modifier.size(if (on) 26.dp else 22.dp)
                            .clip(CircleShape)
                            .background(c)
                            .border(if (on) 2.5.dp else 1.5.dp, if (on) Color.White else Color(0x55FFFFFF), CircleShape)
                            .clickable { color = c },
                    )
                }
            }

            // Zone image + dessin tactile
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                val ratio = source.width.toFloat() / maxOf(1, source.height).toFloat()
                val boxRatio = maxWidth.value / maxOf(1f, maxHeight.value)
                val imgW = if (ratio >= boxRatio) maxWidth else maxHeight * ratio
                val imgH = if (ratio >= boxRatio) maxWidth / ratio else maxHeight
                Box(
                    Modifier.size(imgW, imgH).clip(RoundedCornerShape(10.dp)).border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(10.dp))
                        .pointerInput(tool, color) {
                            detectTapGestures { pos ->
                                val nx = (pos.x / size.width.coerceAtLeast(1)).coerceIn(0f, 1f)
                                val ny = (pos.y / size.height.coerceAtLeast(1)).coerceIn(0f, 1f)
                                when (tool) {
                                    AnnTool.TEXT -> { textDraft = ""; pendingTextAt = nx to ny }
                                    AnnTool.ERASE -> {
                                        val idx = marks.indexOfLast { hitAnnMark(it, nx, ny) }
                                        if (idx >= 0) { pushUndo(); marks.removeAt(idx) }
                                    }
                                    else -> {}
                                }
                            }
                        }
                        .pointerInput(tool, color) {
                            detectDragGestures(
                                onDragStart = { pos ->
                                    val nx = (pos.x / size.width.coerceAtLeast(1)).coerceIn(0f, 1f)
                                    val ny = (pos.y / size.height.coerceAtLeast(1)).coerceIn(0f, 1f)
                                    val wFrac = 0.007f
                                    draft = when (tool) {
                                        AnnTool.ARROW -> AnnMark.Arrow(nx, ny, nx, ny, color, wFrac)
                                        AnnTool.RECT -> AnnMark.Rect(nx, ny, nx, ny, color, wFrac)
                                        AnnTool.DRAW -> AnnMark.Free(listOf(nx to ny), color, wFrac)
                                        AnnTool.ERASE -> {
                                            val idx = marks.indexOfLast { hitAnnMark(it, nx, ny) }
                                            if (idx >= 0) { pushUndo(); marks.removeAt(idx) }
                                            null
                                        }
                                        AnnTool.TEXT -> null
                                    }
                                },
                                onDrag = { change, _ ->
                                    val nx = (change.position.x / size.width.coerceAtLeast(1)).coerceIn(0f, 1f)
                                    val ny = (change.position.y / size.height.coerceAtLeast(1)).coerceIn(0f, 1f)
                                    if (tool == AnnTool.ERASE) {
                                        val idx = marks.indexOfLast { hitAnnMark(it, nx, ny) }
                                        if (idx >= 0) marks.removeAt(idx)
                                        return@detectDragGestures
                                    }
                                    val d = draft ?: return@detectDragGestures
                                    draft = when (d) {
                                        is AnnMark.Arrow -> AnnMark.Arrow(d.x1, d.y1, nx, ny, d.color, d.strokeFrac)
                                        is AnnMark.Rect -> AnnMark.Rect(d.x1, d.y1, nx, ny, d.color, d.strokeFrac)
                                        is AnnMark.Free -> AnnMark.Free(d.pts + (nx to ny), d.color, d.strokeFrac)
                                        is AnnMark.Label -> d
                                    }
                                },
                                onDragEnd = {
                                    val d = draft; draft = null
                                    if (d != null) {
                                        val keep = when (d) {
                                            is AnnMark.Arrow -> hypot(d.x2 - d.x1, d.y2 - d.y1) > 0.01f
                                            is AnnMark.Rect -> hypot(d.x2 - d.x1, d.y2 - d.y1) > 0.01f
                                            is AnnMark.Free -> d.pts.isNotEmpty()
                                            is AnnMark.Label -> true
                                        }
                                        if (keep) { pushUndo(); marks.add(d) }
                                    }
                                },
                                onDragCancel = { draft = null },
                            )
                        },
                ) {
                    Image(source.asImageBitmap(), null, contentScale = ContentScale.FillBounds, modifier = Modifier.fillMaxSize())
                    Canvas(Modifier.fillMaxSize()) {
                        val all = if (draft != null) marks + listOfNotNull(draft) else marks.toList()
                        val ref = maxOf(size.width, size.height)
                        for (m in all) {
                            val sw = maxOf(3f, m.strokeFrac * ref)
                            when (m) {
                                is AnnMark.Arrow -> {
                                    val x1 = m.x1 * size.width; val y1 = m.y1 * size.height
                                    val x2 = m.x2 * size.width; val y2 = m.y2 * size.height
                                    val len = hypot(x2 - x1, y2 - y1)
                                    if (len >= 2f) {
                                        val ang = atan2(y2 - y1, x2 - x1)
                                        val head = maxOf(sw * 3.4f, min(len * 0.42f, sw * 5.2f))
                                        drawLine(m.color, Offset(x1, y1), Offset(x2 - cos(ang) * head * 0.72f, y2 - sin(ang) * head * 0.72f), sw, StrokeCap.Round)
                                        val p = Path().apply {
                                            moveTo(x2, y2)
                                            lineTo(x2 - head * cos(ang - 0.46f), y2 - head * sin(ang - 0.46f))
                                            lineTo(x2 - head * cos(ang + 0.46f), y2 - head * sin(ang + 0.46f))
                                            close()
                                        }
                                        drawPath(p, m.color)
                                    }
                                }
                                is AnnMark.Rect -> {
                                    val l = minOf(m.x1, m.x2) * size.width; val t = minOf(m.y1, m.y2) * size.height
                                    val rw = abs(m.x2 - m.x1) * size.width; val rh = abs(m.y2 - m.y1) * size.height
                                    drawRect(m.color, Offset(l, t), Size(rw, rh), style = Stroke(sw, join = StrokeJoin.Round))
                                }
                                is AnnMark.Free -> {
                                    if (m.pts.size >= 2) {
                                        val p = Path().apply {
                                            moveTo(m.pts[0].first * size.width, m.pts[0].second * size.height)
                                            for (i in 1 until m.pts.size) lineTo(m.pts[i].first * size.width, m.pts[i].second * size.height)
                                        }
                                        drawPath(p, m.color, style = Stroke(sw, cap = StrokeCap.Round, join = StrokeJoin.Round))
                                    }
                                }
                                is AnnMark.Label -> {
                                    drawCircle(m.color, radius = sw * 1.1f, center = Offset(m.x * size.width, m.y * size.height))
                                }
                            }
                        }
                    }
                    // Etiquettes texte affichees par-dessus en temps reel
                    for (m in marks) if (m is AnnMark.Label) {
                        Box(Modifier.fillMaxSize()) {
                            Text(
                                m.text,
                                color = m.color,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.ExtraBold,
                                modifier = Modifier
                                    .padding(start = (imgW * m.x).coerceAtMost(imgW - 40.dp), top = (imgH * m.y).coerceAtMost(imgH - 24.dp))
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(Color(0xBB0A0C12))
                                    .padding(horizontal = 6.dp, vertical = 2.dp),
                            )
                        }
                    }
                }
            }
        }
    }

    pendingTextAt?.let { (nx, ny) ->
        AlertDialog(
            onDismissRequest = { pendingTextAt = null },
            title = { Text("Ajouter un texte") },
            text = {
                OutlinedTextField(
                    value = textDraft,
                    onValueChange = { textDraft = it },
                    singleLine = true,
                    placeholder = { Text("Ex. : Décaler ce bouton ici") },
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    val t = textDraft.trim()
                    if (t.isNotEmpty()) { pushUndo(); marks.add(AnnMark.Label(nx, ny, t, color, 0.007f)) }
                    pendingTextAt = null
                }) { Text("Ajouter", fontWeight = FontWeight.Bold, color = Kc.clay) }
            },
            dismissButton = { TextButton(onClick = { pendingTextAt = null }) { Text("Annuler") } },
        )
    }
}
