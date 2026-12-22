package me.icall.klonidesk.ui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color as AColor
import android.graphics.pdf.PdfRenderer
import android.media.MediaPlayer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.widget.MediaController
import android.widget.Toast
import android.widget.VideoView
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import me.icall.klonidesk.Files
import me.icall.klonidesk.Net

/**
 * Fichier envoye par Claude, lu DANS l'appli (17/11) : PDF page par page, son et video en streaming (on peut avancer),
 * image. En haut : Telecharger (copie dans « Telechargements ») et Ouvrir avec (l'appli du telephone).
 */
private fun kindOf(path: String) = when (path.substringAfterLast('.').lowercase()) {
    "pdf" -> "pdf"; "mp3", "wav", "m4a", "ogg", "opus" -> "audio"; "mp4", "webm", "mov" -> "video"
    "png", "jpg", "jpeg", "gif", "webp" -> "image"; "md" -> "md"; "html", "htm" -> "html"
    "txt", "json", "csv", "log", "js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "php", "sh", "bash", "zsh",
    "kt", "kts", "java", "css", "scss", "sql", "xml", "yml", "yaml", "toml", "ini", "conf", "cfg",
    "gradle", "properties", "c", "h", "cpp", "hpp", "go", "rs", "rb", "pb", "pbi", "bat", "ps1", "cmd",
    "env", "gitignore", "dockerfile" -> "text"
    else -> "doc"
}

/** Peut-on le lire dans l'appli ? (sinon : « Ouvrir avec ») */
fun viewable(path: String) = kindOf(path) != "doc"

@Composable
fun FileViewerBody(path: String, list: List<String> = emptyList(), onChangePath: (String) -> Unit = {}, onClose: () -> Unit = {}, showClose: Boolean = true, modifier: Modifier = Modifier) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val at = list.indexOf(path)
    val kind = remember(path) { kindOf(path) }
    val darkMedia = kind == "image" || kind == "video"
    val bgC = if (darkMedia) Color(0xFF15151A) else Kc.bg
    val topInk = if (darkMedia) Color.White else Kc.ink
    val topMute = if (darkMedia) Color.White.copy(alpha = 0.72f) else Kc.mute
    val pillBg = if (darkMedia) Color.White.copy(alpha = 0.14f) else Kc.card
    Column(modifier.background(bgC)) {
        Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(Files.name(path), color = topInk, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            if (showClose) Box(Modifier.size(34.dp).clip(CircleShape).background(pillBg).clickable { onClose() }, contentAlignment = Alignment.Center) {
                Text("✕", color = topInk, fontSize = 15.sp)
            }
        }
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (list.size > 1 && at >= 0) {
                Pill("‹", darkMedia) { onChangePath(list[(at - 1 + list.size) % list.size]) }
                Text((at + 1).toString() + " / " + list.size, color = topMute, fontSize = 12.5.sp)
                Pill("›", darkMedia) { onChangePath(list[(at + 1) % list.size]) }
            }
            Pill("⬇ Télécharger", darkMedia) {
                scope.launch {
                    val ok = try { Files.download(ctx, path) } catch (e: Exception) { false }
                    Toast.makeText(ctx, if (ok) "Copié dans Téléchargements" else "Téléchargement impossible", Toast.LENGTH_SHORT).show()
                }
            }
            Pill("Ouvrir avec…", darkMedia) { scope.launch { Files.open(ctx, path) } }
        }
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            androidx.compose.runtime.key(path) {
                when (kind) {
                    "pdf" -> PdfPages(path)
                    "image" -> ImageFile(path, onClose = if (showClose) onClose else ({}),
                        onPrev = if (list.size > 1 && at >= 0) ({ onChangePath(list[(at - 1 + list.size) % list.size]) }) else null,
                        onNext = if (list.size > 1 && at >= 0) ({ onChangePath(list[(at + 1) % list.size]) }) else null)
                    "video" -> VideoStream(path)
                    "audio" -> AudioStream(path)
                    "md", "html", "text" -> TextFile(path, kind)
                    else -> Text("Aperçu indisponible pour ce format.\nUtilise « Télécharger » ou « Ouvrir avec… ».", color = topMute, fontSize = 13.sp, modifier = Modifier.padding(24.dp))
                }
            }
        }
    }
}

@Composable
fun FileViewer(first: String, list: List<String> = emptyList(), onClose: () -> Unit) {
    // 25/11 : passer d'un fichier a l'autre (tous les fichiers lisibles de la conversation) sans refermer le lecteur
    var path by remember(first) { mutableStateOf(first) }
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        // 25/11 (« cliquer en dehors de la piece referme ») : le lecteur est une carte ; le bord sombre autour la referme d'un appui
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.62f)).pointerInput(Unit) { detectTapGestures { onClose() } }, contentAlignment = Alignment.Center) {
            FileViewerBody(path, list, onChangePath = { path = it }, onClose = onClose, showClose = true,
                modifier = Modifier.widthIn(max = 1040.dp).fillMaxSize().padding(horizontal = 10.dp, vertical = 38.dp).clip(RoundedCornerShape(18.dp)).pointerInput(Unit) { detectTapGestures { } })
        }
    }
}

@Composable
private fun Pill(label: String, darkMedia: Boolean = false, onClick: () -> Unit) {
    Text(label, color = if (darkMedia) Color.White else Kc.ink, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold,
        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (darkMedia) Color.White.copy(alpha = 0.14f) else Kc.card).clickable { onClick() }.padding(horizontal = 12.dp, vertical = 7.dp))
}

@Composable
private fun Loading(msg: String = "Chargement…", darkMedia: Boolean = false) { Text(msg, color = if (darkMedia) Color.White.copy(alpha = 0.7f) else Kc.mute, fontSize = 13.sp) }

/** PDF : PdfRenderer d'Android, pages rendues a la largeur de l'ecran a mesure qu'on defile (un seul rendu a la fois) */
@Composable
private fun PdfPages(path: String) {
    val ctx = LocalContext.current
    val doc by produceState<Pair<PdfRenderer, ParcelFileDescriptor>?>(null, path) {
        value = try { withContext(Dispatchers.IO) { val f = Files.fetch(ctx, path); val fd = ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY); PdfRenderer(fd) to fd } } catch (e: Exception) { null }
    }
    val d = doc ?: return Loading()
    DisposableEffect(d) { onDispose { try { d.first.close(); d.second.close() } catch (e: Exception) { } } }
    val lock = remember(d) { Mutex() }
    val widthPx = ctx.resources.displayMetrics.widthPixels
    LazyColumn(Modifier.fillMaxSize().padding(horizontal = 8.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        items(d.first.pageCount) { i ->
            val bmp by produceState<Bitmap?>(null, i) {
                value = withContext(Dispatchers.IO) {
                    lock.withLock {
                        d.first.openPage(i).use { p ->
                            val b = Bitmap.createBitmap(widthPx, (widthPx.toLong() * p.height / p.width).toInt(), Bitmap.Config.ARGB_8888)
                            b.eraseColor(AColor.WHITE); p.render(b, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY); b
                        }
                    }
                }
            }
            val b = bmp
            if (b == null) Box(Modifier.fillMaxWidth().aspectRatio(0.707f).background(Color.White.copy(alpha = 0.06f)))
            else Image(b.asImageBitmap(), "Page ${i + 1}", Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)), contentScale = ContentScale.FillWidth)
        }
    }
}

@Composable
private fun ImageFile(path: String, onClose: () -> Unit = {}, onPrev: (() -> Unit)? = null, onNext: (() -> Unit)? = null) {
    val ctx = LocalContext.current
    val bmp by produceState<Bitmap?>(null, path) { value = try { withContext(Dispatchers.IO) { BitmapFactory.decodeFile(Files.fetch(ctx, path).path) } } catch (e: Exception) { null } }
    val b = bmp ?: return Loading()
    // 26/11 (l’utilisateur) : l'image suit le doigt ; lachee : vers le haut / le bas = fermer, a gauche / a droite = fichier suivant / precedent
    var d by remember(path) { mutableStateOf(androidx.compose.ui.geometry.Offset.Zero) }
    var sz by remember { mutableStateOf(androidx.compose.ui.unit.IntSize.Zero) }
    Image(b.asImageBitmap(), Files.name(path), Modifier.fillMaxSize().padding(8.dp).onSizeChanged { sz = it }
        .pointerInput(path) {
            detectDragGestures(
                onDrag = { ch, a -> ch.consume(); d += a },
                onDragEnd = {
                    val ax = kotlin.math.abs(d.x); val ay = kotlin.math.abs(d.y)
                    when {
                        ay > ax && ay > sz.height * 0.15f -> onClose()
                        ax > ay && ax > sz.width * 0.2f && d.x < 0 && onNext != null -> onNext()
                        ax > ay && ax > sz.width * 0.2f && d.x > 0 && onPrev != null -> onPrev()
                        else -> d = androidx.compose.ui.geometry.Offset.Zero
                    }
                },
                onDragCancel = { d = androidx.compose.ui.geometry.Offset.Zero })
        }
        .graphicsLayer { translationX = d.x; translationY = d.y; alpha = 1f - (kotlin.math.abs(d.y) / maxOf(1f, sz.height.toFloat())).coerceIn(0f, 0.6f) },
        contentScale = ContentScale.Fit)
}

/** Video en streaming (avancer = requete partielle au serveur) ; commandes d'Android au toucher */
@Composable
private fun VideoStream(path: String) {
    AndroidView(factory = { c ->
        VideoView(c).apply {
            val mc = MediaController(c); mc.setAnchorView(this); setMediaController(mc)
            // copie du telephone d'abord (hors ligne, ou deja ouverte) ; sinon lecture directe depuis le serveur
            val f = Files.local(c, path)
            if (f != null) setVideoPath(f.absolutePath) else setVideoURI(Uri.parse(Net.url(Files.api(path))), Net.authHeaders())
            setOnPreparedListener { start(); mc.show(3000) }
        }
    }, modifier = Modifier.fillMaxWidth(), onRelease = { it.stopPlayback() })
}

/** Son : lecteur maison (lecture / pause, barre pour avancer, -5 s / +5 s, vitesse 1x / 1.5x / 2x) */
@Composable
private fun AudioStream(path: String) {
    val ctx = LocalContext.current
    var ready by remember { mutableStateOf(false) }
    var playing by remember { mutableStateOf(false) }
    var speed by remember { mutableFloatStateOf(1f) }
    var pos by remember { mutableFloatStateOf(0f) }
    var dur by remember { mutableIntStateOf(0) }
    var err by remember { mutableStateOf<String?>(null) }
    val mp = remember(path) { MediaPlayer() }
    fun applySpeed(s: Float) {
        speed = s
        try {
            val wasPlaying = mp.isPlaying
            mp.playbackParams = mp.playbackParams.setSpeed(s)
            if (!wasPlaying && mp.isPlaying) mp.pause()
        } catch (_: Exception) { }
    }
    fun skipBy(deltaMs: Int) {
        try {
            val target = (mp.currentPosition + deltaMs).coerceIn(0, dur.coerceAtLeast(1))
            mp.seekTo(target)
            pos = target.toFloat()
        } catch (_: Exception) { }
    }
    DisposableEffect(mp) {
        try {
            val f = Files.local(ctx, path)
            if (f != null) mp.setDataSource(f.absolutePath) else mp.setDataSource(ctx, Uri.parse(Net.url(Files.api(path))), Net.authHeaders())
            mp.setOnPreparedListener { dur = it.duration; ready = true; it.start(); playing = true }
            mp.setOnCompletionListener { playing = false }
            mp.setOnErrorListener { _, _, _ -> err = "Lecture impossible"; true }
            mp.prepareAsync()
        } catch (e: Exception) { err = e.message ?: "Lecture impossible" }
        onDispose { try { mp.release() } catch (e: Exception) { } }
    }
    LaunchedEffect(ready) { while (ready) { try { if (mp.isPlaying) pos = mp.currentPosition.toFloat() } catch (e: Exception) { }; delay(250) } }
    val t = { ms: Int -> val s = ms / 1000; "%d:%02d".format(s / 60, s % 60) }
    Column(Modifier.fillMaxWidth().padding(24.dp).clip(RoundedCornerShape(20.dp)).background(Kc.card).padding(22.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(84.dp).clip(RoundedCornerShape(22.dp)).background(Kc.fable.copy(alpha = 0.16f)), contentAlignment = Alignment.Center) { Text("🎵", fontSize = 38.sp) }
        Spacer(Modifier.height(14.dp))
        Text(Files.name(path), color = Kc.ink, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
        Spacer(Modifier.height(16.dp))
        if (err != null) { Text(err ?: "", color = Kc.err, fontSize = 13.sp); return@Column }
        if (!ready) { Loading(); return@Column }
        Slider(value = pos, onValueChange = { pos = it }, onValueChangeFinished = { mp.seekTo(pos.toInt()) }, valueRange = 0f..dur.coerceAtLeast(1).toFloat())
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text(t(pos.toInt()), color = Kc.mute, fontSize = 12.sp)
            val spdLabel = if (speed == 1.5f) "1,5×" else "${speed.toInt()}×"
            Text(
                spdLabel, color = if (speed > 1f) Color.White else Kc.clay, fontSize = 12.sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(RoundedCornerShape(999.dp))
                    .background(if (speed > 1f) Kc.clay else Kc.claySoft)
                    .clickable { applySpeed(when { speed < 1.25f -> 1.5f; speed < 1.75f -> 2f; else -> 1f }) }
                    .padding(horizontal = 11.dp, vertical = 4.dp),
            )
            Text(t(dur), color = Kc.mute, fontSize = 12.sp)
        }
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(18.dp)) {
            Box(Modifier.size(48.dp).clip(CircleShape).background(Kc.code).clickable { skipBy(-5000) }, contentAlignment = Alignment.Center) {
                Text("−5 s", color = Kc.ink, fontSize = 12.5.sp, fontWeight = FontWeight.Bold)
            }
            Box(Modifier.size(64.dp).clip(CircleShape).background(Kc.clay).clickable {
                if (mp.isPlaying) { mp.pause(); playing = false } else { mp.start(); playing = true; if (speed != 1f) applySpeed(speed) }
            }, contentAlignment = Alignment.Center) {
                Text(if (playing) "❚❚" else "▶", color = Color.White, fontSize = 22.sp)
            }
            Box(Modifier.size(48.dp).clip(CircleShape).background(Kc.code).clickable { skipBy(5000) }, contentAlignment = Alignment.Center) {
                Text("+5 s", color = Kc.ink, fontSize = 12.5.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}


/** Markdown mis en forme (meme moteur que la conversation), HTML dans une vue web SANS JavaScript ni acces fichiers, texte brut defilant */
@Composable
private fun TextFile(path: String, kind: String) {
    val ctx = LocalContext.current
    val txt by produceState<String?>(null, path) { value = try { withContext(Dispatchers.IO) { Files.fetch(ctx, path).readText().let { if (it.length > 2_000_000) it.take(2_000_000) + "\n[…]" else it } } } catch (e: Exception) { "\u0000" + (e.message ?: "introuvable") } }
    val t = txt ?: return Loading()
    if (t.startsWith("\u0000")) return Loading("Fichier introuvable : " + t.drop(1))
    when (kind) {
        "html" -> AndroidView(factory = { c ->
            android.webkit.WebView(c).apply {
                settings.javaScriptEnabled = false; settings.allowFileAccess = false; settings.allowContentAccess = false
                settings.builtInZoomControls = true; settings.displayZoomControls = false; settings.useWideViewPort = false // largeur du telephone : texte lisible
                loadDataWithBaseURL(null, t, "text/html", "utf-8", null)
            }
        }, modifier = Modifier.fillMaxSize().padding(6.dp).clip(RoundedCornerShape(12.dp)))
        "md" -> Box(Modifier.fillMaxSize().padding(6.dp).clip(RoundedCornerShape(12.dp)).background(Kc.bg)) {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 18.dp, vertical = 16.dp)) { Markdown(t, 15, baseDir = path.replace('\\', '/').substringBeforeLast('/', "")) }
        }
        else -> Box(Modifier.fillMaxSize().padding(6.dp).clip(RoundedCornerShape(12.dp)).background(Kc.bg)) {
            val shown = if (path.endsWith(".json", true)) try { org.json.JSONObject(t).toString(2) } catch (e: Exception) { t } else t
            Text(shown, fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace, fontSize = 12.sp, color = Kc.ink,
                modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp))
        }
    }
}
