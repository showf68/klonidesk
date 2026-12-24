package me.icall.klonidesk.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.widget.Toast
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardBackspace
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.KeyboardReturn
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import me.icall.klonidesk.Net
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream

/**
 * SUPERCHROME (le Chrome du serveur) en natif : image en direct (flux MJPEG /api/sc/stream), onglets, adresse,
 * toucher = clic, glisser = defiler, clavier = texte tape dans la page, Entree / Effacer / Copier.
 * 13/12 : largeur adaptee a l'ecran (400 px sur telephone, 760 px tablette portrait, 1100 px tablette paysage).
 */
private fun scPageW(screenDp: Int): Int = when { screenDp >= 800 -> 1100; screenDp >= 600 -> 760; else -> 400 }

private fun readLineBytes(i: BufferedInputStream): String? {
    val b = ByteArrayOutputStream()
    while (true) { val c = i.read(); if (c < 0) return if (b.size() > 0) b.toString("ISO-8859-1") else null; if (c == '\n'.code) break; if (c != '\r'.code) b.write(c) }
    return b.toString("ISO-8859-1")
}

@Composable
fun SuperChromeScreen(back: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var tabs by remember { mutableStateOf<List<Triple<String, String, String>>>(emptyList()) } // id, titre, adresse
    var up by remember { mutableStateOf<Boolean?>(null) }
    var tab by remember { mutableStateOf<String?>(null) }
    var frame by remember { mutableStateOf<Bitmap?>(null) }
    // taille de la page (pixels CSS) de l'image affichee, envoyee par le serveur avec chaque image (X-Page-W / X-Page-H)
    var page by remember { mutableStateOf(IntSize.Zero) }
    var view by remember { mutableStateOf(IntSize.Zero) }
    var url by remember { mutableStateOf("") }
    var typed by remember { mutableStateOf("") }
    var streamKey by remember { mutableStateOf(0) }

    fun input(b: JSONObject, after: (JSONObject) -> Unit = {}) = scope.launch {
        try { after(Net.post("/api/sc/input", b.put("tab", tab ?: ""))) } catch (e: Exception) { me.icall.klonidesk.toastErr(ctx, e) }
    }
    suspend fun loadTabs() {
        try {
            val o = Net.getJson("/api/sc/tabs"); up = o.optBoolean("up")
            val a = o.optJSONArray("tabs"); tabs = if (a == null) emptyList() else List(a.length()) { val t = a.getJSONObject(it); Triple(t.optString("id"), t.optString("title"), t.optString("url")) }
            if (tab == null || tabs.none { it.first == tab }) tab = tabs.firstOrNull()?.first
            tabs.firstOrNull { it.first == tab }?.let { if (url.isEmpty()) url = it.third }
        } catch (e: Exception) { up = false }
    }
    LaunchedEffect(Unit) { while (true) { loadTabs(); delay(4000); me.icall.klonidesk.Sessions.awaitFg() } }
    val away = rememberAway() // les images du navigateur distant continuaient d'arriver ecran eteint
    val cfgW = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp
    val pageW = scPageW(cfgW)
    val pageH = if (view.width > 0) (pageW * view.height / view.width).coerceIn(300, 1600) else 700
    val streamW = minOf(1440, pageW * 3 / 2)
    val streamH = minOf(1600, pageH * 3 / 2)
    // taille de la page = celle de l'ecran (image sans bandes) ; rendue a la sortie
    LaunchedEffect(tab, view, pageW) { if (tab != null && view.width > 0) try { Net.post("/api/sc/input", JSONObject().put("tab", tab).put("kind", "size").put("w", pageW).put("h", pageH)) } catch (e: Exception) { } }
    DisposableEffect(Unit) { onDispose { val t = tab; if (t != null) scope.launch { try { Net.post("/api/sc/input", JSONObject().put("tab", t).put("kind", "unsize")) } catch (e: Exception) { } } } }
    // flux d'images : relu en continu, reconnecte apres coupure ou changement d'orientation
    LaunchedEffect(tab, streamKey, pageW, away) {
        val t = tab ?: return@LaunchedEffect
        if (away) return@LaunchedEffect
        withContext(Dispatchers.IO) {
            while (isActive) {
                try {
                    val c = Net.openRaw("/api/sc/stream?tab=$t&w=$streamW&h=$streamH&pw=$pageW&ph=$pageH&q=60")
                    try {
                        val i = BufferedInputStream(c.inputStream, 65536)
                        var len = -1; var pw = 0; var ph = 0
                        while (isActive) {
                            val l = readLineBytes(i) ?: break
                            if (l.startsWith("Content-Length:", true)) len = l.substringAfter(':').trim().toIntOrNull() ?: -1
                            else if (l.startsWith("X-Page-W:", true)) pw = l.substringAfter(':').trim().toIntOrNull() ?: 0
                            else if (l.startsWith("X-Page-H:", true)) ph = l.substringAfter(':').trim().toIntOrNull() ?: 0
                            else if (l.isEmpty() && len > 0) {
                                val buf = ByteArray(len); var n = 0
                                while (n < len) { val r = i.read(buf, n, len - n); if (r < 0) break; n += r }
                                BitmapFactory.decodeByteArray(buf, 0, n)?.let { page = if (pw > 0 && ph > 0) IntSize(pw, ph) else IntSize.Zero; frame = it }
                                len = -1
                            }
                        }
                    } finally { c.disconnect() }
                } catch (e: Exception) { }
                delay(1500)
            }
        }
    }

    // Toucher -> position dans la page. L'image est affichee en Fit (bandes noires possibles en haut/bas ou a gauche/droite) :
    // on retire la bande, puis on rapporte a la taille de la page envoyee par le serveur. Hors de l'image = rien.
    // (Avant 1.2.1 : x * PAGE_W / largeur de l'ecran, faux des que l'image ne remplissait pas le cadre — clic decale, F21 17/11.)
    fun toPage(x: Float, y: Float): Pair<Float, Float>? {
        val f = frame ?: return null
        if (view.width <= 0 || view.height <= 0) return null
        val s = minOf(view.width.toFloat() / f.width, view.height.toFloat() / f.height)
        val dw = f.width * s; val dh = f.height * s
        val ox = (view.width - dw) / 2; val oy = (view.height - dh) / 2
        if (x < ox || y < oy || x > ox + dw || y > oy + dh) return null
        val pw = if (page.width > 0) page.width.toFloat() else f.width.toFloat()
        val ph = if (page.height > 0) page.height.toFloat() else f.height.toFloat()
        return Pair((x - ox) / dw * pw, (y - oy) / dh * ph)
    }
    fun pageScale(): Float { val f = frame ?: return 1f; if (view.width <= 0) return 1f
        val s = minOf(view.width.toFloat() / f.width, view.height.toFloat() / f.height)
        return (if (page.width > 0) page.width.toFloat() else f.width.toFloat()) / (f.width * s) }

    Column(Modifier.fillMaxSize().background(Kc.bg).imePadding()) {
        // --- barre : retour, adresse, recharger ---
        Row(Modifier.fillMaxWidth().background(Kc.card).padding(end = 2.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour", tint = Kc.ink) }
            BasicTextField(url, { url = it }, singleLine = true, textStyle = TextStyle(fontSize = 13.sp, color = Kc.ink), cursorBrush = SolidColor(Kc.clay),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { val u = if (url.startsWith("http")) url else "https://$url"; input(JSONObject().put("kind", "nav").put("url", u)) }),
                modifier = Modifier.weight(1f).clip(RoundedCornerShape(18.dp)).background(Kc.code).padding(horizontal = 12.dp, vertical = 8.dp))
            IconButton(onClick = { input(JSONObject().put("kind", "reload")) }) { Icon(Icons.Default.Refresh, "Recharger", tint = Kc.mute) }
        }
        // --- onglets ---
        Row(Modifier.fillMaxWidth().background(Kc.card).horizontalScroll(rememberScrollState()).padding(horizontal = 6.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
            for ((id, title, u) in tabs) {
                val on = id == tab
                Row(Modifier.clip(RoundedCornerShape(8.dp)).background(if (on) Kc.claySoft else Kc.code).clickable { tab = id; url = u; frame = null; page = IntSize.Zero; scope.launch { try { Net.post("/api/sc/tab", JSONObject().put("op", "activate").put("tab", id)) } catch (e: Exception) { } } }.padding(start = 9.dp, end = 2.dp, top = 3.dp, bottom = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(title.ifBlank { u }.take(if (cfgW >= 600) 36 else 22), fontSize = 11.5.sp, color = if (on) Kc.clay else Kc.ink, fontWeight = if (on) FontWeight.Bold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Icon(Icons.Default.Close, "Fermer l'onglet", tint = Kc.mute, modifier = Modifier.size(22.dp).padding(4.dp).clickable { scope.launch { try { Net.post("/api/sc/tab", JSONObject().put("op", "close").put("tab", id)); if (tab == id) tab = null; loadTabs() } catch (e: Exception) { } } })
                }
            }
            Icon(Icons.Default.Add, "Nouvel onglet", tint = Kc.clay, modifier = Modifier.size(28.dp).clip(RoundedCornerShape(8.dp)).background(Kc.code).clickable { scope.launch { try { val r = Net.post("/api/sc/tab", JSONObject().put("op", "new").put("url", "https://www.google.com")); tab = r.optString("id"); url = "https://www.google.com"; loadTabs() } catch (e: Exception) { } } }.padding(5.dp))
        }
        // --- la page en direct ---
        Box(Modifier.weight(1f).fillMaxWidth().background(Color(0xFF111111)).onSizeChanged { view = it }, contentAlignment = Alignment.Center) {
            when {
                up == false -> Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("SUPERCHROME n'est pas lance", color = Color.White, fontSize = 14.sp)
                    Button(onClick = { scope.launch { try { Net.post("/api/sc/start", JSONObject()); delay(3000); loadTabs(); streamKey++ } catch (e: Exception) { } } }, colors = ButtonDefaults.buttonColors(containerColor = Kc.clay)) { Text("Demarrer") }
                }
                frame == null -> Row(verticalAlignment = Alignment.CenterVertically) { Spinner(16, Color.White); Spacer(Modifier.width(8.dp)); Text("Image en direct…", color = Color.White, fontSize = 12.sp) }
                else -> Image(frame!!.asImageBitmap(), "Page", contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize()
                    .pointerInput(tab, view) {
                        detectTapGestures(onTap = { p -> toPage(p.x, p.y)?.let { (x, y) -> input(JSONObject().put("kind", "click").put("x", x).put("y", y)) } },
                            onLongPress = { input(JSONObject().put("kind", "copy")) { r -> val t = r.optString("text"); if (t.isNotEmpty()) { (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("SUPERCHROME", t)); Toast.makeText(ctx, "Copie", Toast.LENGTH_SHORT).show() } } })
                    }
                    .pointerInput(tab, view) {
                        var acc = 0f
                        detectDragGestures(onDragEnd = { acc = 0f }) { ch, d -> ch.consume(); acc += d.y
                            if (kotlin.math.abs(acc) > 40) { val k = pageScale(); val (x, y) = toPage(ch.position.x, ch.position.y) ?: Pair(0f, 0f); input(JSONObject().put("kind", "scroll").put("x", x).put("y", y).put("dy", -acc * k * 1.6f)); acc = 0f } }
                    })
            }
        }
        // --- clavier : texte envoye a la page ---
        Row(Modifier.fillMaxWidth().background(Kc.card).padding(horizontal = 4.dp, vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
            BasicTextField(typed, { typed = it }, singleLine = true, textStyle = TextStyle(fontSize = 14.sp, color = Kc.ink), cursorBrush = SolidColor(Kc.clay),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = { if (typed.isNotEmpty()) { input(JSONObject().put("kind", "text").put("text", typed)); typed = "" } }),
                decorationBox = { inner -> Box { if (typed.isEmpty()) Text("Écrire dans la page…", fontSize = 14.sp, color = Kc.mute); inner() } },
                modifier = Modifier.weight(1f).clip(RoundedCornerShape(18.dp)).background(Kc.code).padding(horizontal = 12.dp, vertical = 9.dp))
            IconButton(onClick = { if (typed.isNotEmpty()) { input(JSONObject().put("kind", "text").put("text", typed)); typed = "" } }, modifier = Modifier.size(38.dp)) { Icon(Icons.AutoMirrored.Filled.Send, "Taper", tint = Kc.clay, modifier = Modifier.size(20.dp)) }
            IconButton(onClick = { input(JSONObject().put("kind", "key").put("key", "Enter")) }, modifier = Modifier.size(38.dp)) { Icon(Icons.Default.KeyboardReturn, "Entree", tint = Kc.mute, modifier = Modifier.size(20.dp)) }
            IconButton(onClick = { input(JSONObject().put("kind", "key").put("key", "Backspace")) }, modifier = Modifier.size(38.dp)) { Icon(Icons.AutoMirrored.Filled.KeyboardBackspace, "Effacer", tint = Kc.mute, modifier = Modifier.size(20.dp)) }
            IconButton(onClick = { input(JSONObject().put("kind", "copy")) { r -> val t = r.optString("text"); if (t.isNotEmpty()) { (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("SUPERCHROME", t)); Toast.makeText(ctx, "Copie", Toast.LENGTH_SHORT).show() } else Toast.makeText(ctx, "Rien de sélectionné", Toast.LENGTH_SHORT).show() } }, modifier = Modifier.size(38.dp)) { Icon(Icons.Default.ContentCopy, "Copier", tint = Kc.mute, modifier = Modifier.size(18.dp)) }
        }
    }
}
