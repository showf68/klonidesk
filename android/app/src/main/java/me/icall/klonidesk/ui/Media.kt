package me.icall.klonidesk.ui

import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.unit.IntSize
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import me.icall.klonidesk.Files
import me.icall.klonidesk.Net
import java.net.URLEncoder

/*
 * Images et fichiers dans la conversation (24/11, l’utilisateur : « je veux voir les images dans le chat et la previsualisation
 * des fichiers comme sur PC »). Memes regles que la page : images citees par Claude ou touchees par un outil = vignettes (appui =
 * plein ecran, zoom a deux doigts, glisser = image suivante) ; autres fichiers = cartes (icone, nom, type) qui ouvrent le lecteur.
 */

/** Adresse serveur d'une image : chemin du disque (/api/img) ou image envoyee deja servie (/api/app/uimg) */
fun imgApi(p: String): String = if (p.startsWith("/api/")) p else "/api/img?p=" + URLEncoder.encode(p, "UTF-8")
private val IMG_EXT = Regex("""\.(png|jpe?g|gif|webp)$""", RegexOption.IGNORE_CASE)
fun isImg(p: String) = IMG_EXT.containsMatchIn(p)

/** Petit chargeur sans bibliotheque : telechargement avec les deux verrous, image reduite, memoire de 24 Mo */
object Img {
    private val cache = object : LruCache<String, ImageBitmap>(24 * 1024 * 1024) { override fun sizeOf(key: String, value: ImageBitmap) = value.width * value.height * 4 }
    private val missing = java.util.Collections.synchronizedSet(HashSet<String>())
    private var dir: java.io.File? = null
    fun init(c: android.content.Context) { dir = java.io.File(c.cacheDir, "images").apply { mkdirs() } }
    /** l'image du telephone si elle y est (hors ligne, et deja vue = immediate), sinon du serveur ; un chemin de disque peut changer de contenu : 10 min */
    private fun bytes(p: String): ByteArray {
        val h = java.security.MessageDigest.getInstance("SHA-1").digest((me.icall.klonidesk.Store.server + "|" + me.icall.klonidesk.Store.machineId + "|" + p).toByteArray()).joinToString("") { "%02x".format(it) }
        val f = dir?.let { java.io.File(it, h) }
        val have = f != null && f.exists() && f.length() > 0
        if (have && (p.startsWith("/api/") || !me.icall.klonidesk.NetState.online.value || System.currentTimeMillis() - f!!.lastModified() < 600_000)) return f!!.readBytes()
        return try {
            val c = Net.openRaw(imgApi(p))
            val b = try { c.inputStream.use { it.readBytes() } } finally { c.disconnect() }
            if (f != null && b.size < 8_000_000) try {
                val t = java.io.File(f.path + ".tmp" + Thread.currentThread().id); t.writeBytes(b); t.renameTo(f)
                if (++writes % 40 == 0) { var sum = 0L; for (x in dir!!.listFiles().orEmpty().sortedByDescending { it.lastModified() }) { sum += x.length(); if (sum > 120_000_000L) x.delete() } }
            } catch (e: Exception) { /* plus de place */ }
            b
        } catch (e: java.io.IOException) { if (have) f!!.readBytes() else throw e }
    }
    @Volatile private var writes = 0
    suspend fun load(p: String, max: Int): ImageBitmap? {
        val key = "$max|$p"
        cache.get(key)?.let { return it }
        if (key in missing) return null
        return withContext(Dispatchers.IO) {
            try {
                val bytes = bytes(p)
                val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, o)
                var s = 1; while (maxOf(o.outWidth, o.outHeight) / (s * 2) >= max) s *= 2
                val b = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = s }) ?: return@withContext null.also { missing.add(key) }
                b.asImageBitmap().also { cache.put(key, it) }
            } catch (e: kotlinx.coroutines.CancellationException) { throw e
            } catch (e: java.io.IOException) { null // reseau : on reessaiera (22/12 : avant, une coupure cachait l'image jusqu'au redemarrage de l'appli)
            } catch (e: Exception) { missing.add(key); null } // fichier efface, image servie avant une relance : pas de vignette cassee
        }
    }
}

/** Une vignette : se masque toute seule si l'image n'existe plus */
@Composable
fun Thumb(p: String, h: Int = 132, onClick: () -> Unit) {
    val net by me.icall.klonidesk.NetState.online.collectAsState()
    val st by produceState<Pair<Boolean, ImageBitmap?>>(false to null, p, net) { if (value.second == null) value = true to Img.load(p, 640) }
    val (done, bmp) = st
    if (done && bmp == null) return
    Box(Modifier.height(h.dp).widthIn(min = 60.dp, max = (h * 1.8f).dp).clip(RoundedCornerShape(12.dp)).background(Kc.code).border(1.dp, Kc.line, RoundedCornerShape(12.dp)).clickable(onClick = onClick),
        contentAlignment = Alignment.Center) {
        if (bmp == null) Spinner(14, Kc.mute)
        else Image(bmp, null, contentScale = ContentScale.Crop, modifier = Modifier.height(h.dp).width((h * bmp.width.toFloat() / bmp.height).coerceIn(60f, h * 1.8f).dp))
    }
}

/**
 * Images et fichiers de la conversation OUVERTE (25/11, l’utilisateur : « ameliorer la previsualisation d'image, et qu'on puisse
 * passer de l'une a l'autre ») : la visionneuse ne s'arrete plus aux images d'UN message, elle parcourt toute la conversation.
 * Rempli par ChatScreen (une seule conversation a l'ecran a la fois).
 */
object MediaCtx {
    var imgs by mutableStateOf<List<String>>(emptyList())
    var files by mutableStateOf<List<String>>(emptyList())
}

/** Rangee de vignettes (defile de cote) + visionneuse plein ecran */
@Composable
fun Thumbs(paths: List<String>, h: Int = 132, modifier: Modifier = Modifier) {
    if (paths.isEmpty()) return
    var open by remember { mutableStateOf<Pair<List<String>, Int>?>(null) }
    Row(modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        paths.forEachIndexed { i, p ->
            Thumb(p, h) { val all = MediaCtx.imgs; val g = all.indexOf(p); open = if (g >= 0) all to g else paths.distinct() to paths.distinct().indexOf(p) }
        }
    }
    open?.let { (list, i) -> ImageViewer(list, i) { open = null } }
}

/**
 * Plein ecran. Glisser = image suivante / precedente (dans toute la conversation) ; deux doigts ou double appui = zoom (jusqu'a x6),
 * un doigt deplace l'image zoomee ; appui = montrer / cacher les barres. En bas : la bande de vignettes (appui = y aller),
 * Telecharger et Ouvrir avec. Les voisines sont chargees d'avance : passer a la suivante est immediat.
 * ⚠️ 25/11 : l'ancien `detectTransformGestures` avalait TOUS les glissements => on ne pouvait pas passer d'une image a l'autre.
 *    `transformable(canPan = zoom > 1)` laisse le glissement a un doigt au carrousel tant que l'image n'est pas zoomee.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ImageViewer(paths: List<String>, start: Int, onClose: () -> Unit) {
    if (paths.isEmpty()) { onClose(); return }
    val pager = rememberPagerState(initialPage = start.coerceIn(0, paths.size - 1)) { paths.size }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var zoomed by remember { mutableStateOf(false) }
    var bars by remember { mutableStateOf(true) }
    val strip = rememberLazyListState()
    var pull by remember { mutableFloatStateOf(0f) } // 0..1 : part de l'ecran tiree vers le haut / le bas (fond qui s'eclaircit)
    LaunchedEffect(pager.currentPage) {
        zoomed = false
        if (paths.size > 1) strip.animateScrollToItem(maxOf(0, pager.currentPage - 2))
        for (j in listOf(pager.currentPage + 1, pager.currentPage - 1)) if (j in paths.indices) launch { Img.load(paths[j], 2048) }
    }
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 1f - 0.7f * pull.coerceIn(0f, 1f)))) {
            HorizontalPager(pager, Modifier.fillMaxSize().noZeroWidth(), key = { paths[it] }, userScrollEnabled = !zoomed, pageSpacing = 14.dp) { i ->
                ZoomImage(paths[i], active = pager.currentPage == i, onZoom = { if (pager.currentPage == i) zoomed = it }, onTap = { bars = !bars }, onOutside = onClose, onPull = { pull = it })
            }
            if (bars && pull < 0.02f) {
                val cur = paths[pager.currentPage.coerceIn(0, paths.size - 1)]
                Row(Modifier.fillMaxWidth().background(Color.Black.copy(alpha = 0.55f)).padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (paths.size > 1) Text((pager.currentPage + 1).toString() + " / " + paths.size, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold,
                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color.White.copy(alpha = 0.16f)).padding(horizontal = 9.dp, vertical = 3.dp))
                    Text(nameOf(cur), color = Color.White, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(horizontal = 10.dp))
                    Box(Modifier.size(36.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.16f)).clickable { onClose() }, contentAlignment = Alignment.Center) { Text("✕", color = Color.White, fontSize = 15.sp) }
                }
                Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().background(Color.Black.copy(alpha = 0.55f)).padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (paths.size > 1) LazyRow(state = strip, contentPadding = PaddingValues(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(paths.size, key = { paths[it] }) { j ->
                            val on = j == pager.currentPage
                            val t by produceState<ImageBitmap?>(null, paths[j]) { value = Img.load(paths[j], 640) }
                            Box(Modifier.size(46.dp).clip(RoundedCornerShape(8.dp)).background(Color.White.copy(alpha = 0.10f))
                                .border(if (on) 2.dp else 1.dp, if (on) Color.White else Color.White.copy(alpha = 0.25f), RoundedCornerShape(8.dp))
                                .clickable { scope.launch { pager.animateScrollToPage(j) } }, contentAlignment = Alignment.Center) {
                                t?.let { Image(it, null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize().graphicsLayer { alpha = if (on) 1f else 0.6f }) }
                            }
                        }
                    }
                    if (!cur.startsWith("/api/")) Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        ViewerPill("⬇ Télécharger") { scope.launch { val ok = try { Files.download(ctx, cur) } catch (e: Exception) { false }; android.widget.Toast.makeText(ctx, if (ok) "Copié dans Téléchargements" else "Téléchargement impossible", android.widget.Toast.LENGTH_SHORT).show() } }
                        ViewerPill("Ouvrir avec…") { scope.launch { Files.open(ctx, cur) } }
                    }
                }
            }
        }
    }
}

@Composable
private fun ViewerPill(label: String, onClick: () -> Unit) {
    Text(label, color = Color.White, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold,
        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color.White.copy(alpha = 0.16f)).clickable { onClick() }.padding(horizontal = 13.dp, vertical = 8.dp))
}

/** Une image de la visionneuse : zoom borne (1 a 6), deplacement borne aux bords, remise a zero quand on la quitte */
@Composable
private fun ZoomImage(p: String, active: Boolean, onZoom: (Boolean) -> Unit, onTap: () -> Unit, onOutside: () -> Unit, onPull: (Float) -> Unit = {}) {
    var scale by remember { mutableFloatStateOf(1f) }
    // 26/11 (l’utilisateur : « tirer l'image vers le bas ou vers le haut pour la fermer ; a droite, a gauche = image suivante ») :
    // glisser VERTICAL (image non zoomee) = l'image suit le doigt ; lachee au-dela de 15 % de l'ecran (ou lancee) = fermer, sinon elle revient.
    // Le glisser HORIZONTAL reste au carrousel (axes differents : le pager et ce detecteur ne se volent pas le geste).
    var dragY by remember { mutableFloatStateOf(0f) }
    var off by remember { mutableStateOf(Offset.Zero) }
    var box by remember { mutableStateOf(IntSize.Zero) }
    val bmp by produceState<ImageBitmap?>(null, p) { value = Img.load(p, 640); value = Img.load(p, 2048) ?: value }
    LaunchedEffect(active) { if (!active) { scale = 1f; off = Offset.Zero; dragY = 0f } }
    fun clamp(o: Offset, s: Float): Offset { val mx = box.width * (s - 1f) / 2f; val my = box.height * (s - 1f) / 2f; return Offset(o.x.coerceIn(-mx, mx), o.y.coerceIn(-my, my)) }
    val tf = rememberTransformableState { zoom, pan, _ ->
        val s = (scale * zoom).coerceIn(1f, 6f); scale = s
        off = if (s > 1f) clamp(off + pan, s) else Offset.Zero
        onZoom(s > 1.02f)
    }
    Box(Modifier.fillMaxSize().onSizeChanged { box = it }
        .pointerInput(Unit) {
            detectTapGestures(onDoubleTap = { at ->
                if (scale > 1f) { scale = 1f; off = Offset.Zero; onZoom(false) }
                else { scale = 2.5f; off = clamp(Offset((box.width / 2f - at.x) * 1.5f, (box.height / 2f - at.y) * 1.5f), 2.5f); onZoom(true) }
            }, onTap = { at ->
                // 25/11 (« cliquer en dehors de la piece referme ») : appui sur le noir autour de l'image = fermer ; sur l'image = barres
                val b = bmp
                if (b == null || scale > 1f || box.width == 0) onTap()
                else {
                    val k = minOf(box.width.toFloat() / b.width, box.height.toFloat() / b.height); val w = b.width * k; val h = b.height * k
                    val inX = at.x >= (box.width - w) / 2f && at.x <= (box.width + w) / 2f; val inY = at.y >= (box.height - h) / 2f && at.y <= (box.height + h) / 2f
                    if (inX && inY) onTap() else onOutside()
                }
            })
        }
        .then(if (scale > 1.02f) Modifier else Modifier.pointerInput(p) {
            var vel = 0f
            detectVerticalDragGestures(
                onDragStart = { vel = 0f },
                onVerticalDrag = { ch, d -> ch.consume(); dragY += d; vel = d; onPull(kotlin.math.abs(dragY) / maxOf(1f, box.height.toFloat()) * 2f) },
                onDragEnd = { if (kotlin.math.abs(dragY) > box.height * 0.15f || kotlin.math.abs(vel) > 40f) onOutside() else { dragY = 0f; onPull(0f) } },
                onDragCancel = { dragY = 0f; onPull(0f) })
        })
        .transformable(tf, canPan = { scale > 1f }),
        contentAlignment = Alignment.Center) {
        val b = bmp
        if (b == null) Spinner(22, Color.White)
        else Image(b, null, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize().graphicsLayer { scaleX = scale; scaleY = scale; translationX = off.x; translationY = off.y + dragY })
    }
}
private fun nameOf(p: String) = if (p.startsWith("/api/")) "image envoyée" else Files.name(p)

/** Type d'un fichier pour sa carte : icone, couleur, libelle (comme les cartes .fcard de la page) */
private fun cardKind(p: String): Triple<String, Color, String> = when (p.substringAfterLast('.').lowercase()) {
    "pdf" -> Triple("PDF", Color(0xFFD64545), "Document PDF")
    "mp3", "wav", "m4a", "ogg", "opus" -> Triple("♪", Color(0xFF8A5CC2), "Son")
    "mp4", "webm", "mov" -> Triple("▶", Color(0xFF3C6DB0), "Vidéo")
    "md" -> Triple("MD", Color(0xFF10A37F), "Markdown")
    "html", "htm" -> Triple("</>", Color(0xFFB7791F), "Page web")
    "txt", "log", "json", "csv" -> Triple("TXT", Color(0xFF6B7A8F), "Texte")
    "zip" -> Triple("ZIP", Color(0xFF6B7A8F), "Archive")
    "docx" -> Triple("W", Color(0xFF2B579A), "Word")
    "xlsx" -> Triple("X", Color(0xFF217346), "Excel")
    "pptx" -> Triple("P", Color(0xFFC43E1C), "PowerPoint")
    else -> Triple("•", Color(0xFF6B7A8F), "Fichier")
}

/** Cartes de fichiers : appui = lecteur integre (PDF, son, video, texte, Markdown, page web), sinon « Ouvrir avec » */
@Composable
fun FileCards(paths: List<String>, modifier: Modifier = Modifier) {
    if (paths.isEmpty()) return
    val ctx = LocalContext.current
    val sc = rememberCoroutineScope()
    var shown by remember { mutableStateOf<String?>(null) }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (p in paths) {
            val (ico, c, label) = cardKind(p)
            Row(Modifier.widthIn(max = 420.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(14.dp))
                .clickable { if (viewable(p)) shown = p else sc.launch { Files.open(ctx, p) } }.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(40.dp).clip(RoundedCornerShape(10.dp)).background(c.copy(alpha = 0.13f)), contentAlignment = Alignment.Center) {
                    Text(ico, color = c, fontWeight = FontWeight.ExtraBold, fontSize = if (ico.length > 2) 11.sp else 14.sp)
                }
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(Files.name(p), fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(label + "  ·  " + p.substringBeforeLast('/').substringBeforeLast('\\').substringAfterLast('/').substringAfterLast('\\'), fontSize = 11.sp, color = Kc.mute, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Text(if (viewable(p)) "Voir" else "Ouvrir", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Kc.clay,
                    modifier = Modifier.padding(start = 6.dp).clip(RoundedCornerShape(999.dp)).background(Kc.claySoft).padding(horizontal = 11.dp, vertical = 5.dp))
            }
        }
    }
    shown?.let { f -> val all = MediaCtx.files.filter { viewable(it) }; FileViewer(f, if (f in all) all else paths.filter { viewable(it) }) { shown = null } }
}

/** Images + fichiers d'un texte ou d'une suite d'outils, en un bloc */
@Composable
fun MediaBlock(imgs: List<String>, files: List<String>, modifier: Modifier = Modifier) {
    if (imgs.isEmpty() && files.isEmpty()) return
    Column(modifier.fillMaxWidth().padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Thumbs(imgs)
        FileCards(files)
    }
}
