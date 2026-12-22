package me.icall.klonidesk

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.webkit.MimeTypeMap
import android.widget.Toast
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.net.URLEncoder

/** Fichiers cites par Claude (chemins absolus) : telecharges du serveur (/api/file) puis ouverts par l'appli du telephone. */
object Files {
    // chemin absolu Windows (C:\..., C:/...) ou Linux (/home/...) termine par une extension de document courante
    // 22/11 : « https://x/f.pdf » donnait une carte « s://x/f.pdf » (« s: » pris pour un lecteur) puis « introuvable » : un chemin ne commence jamais au milieu d'un mot ou d'une adresse
    val RE = Regex("""(?<![\w.:/@%-])(?:[A-Za-z]:(?:\\|/(?!/))|/(?:home|tmp|var|srv|mnt)/)[^\s`'"<>|*?()\[\]]+?\.(pdf|png|jpe?g|gif|webp|txt|md|html?|log|csv|json|mp3|wav|m4a|ogg|opus|mp4|webm|mov|zip|docx|xlsx|pptx)\b""", RegexOption.IGNORE_CASE)
    private val RE_MD_FILE = Regex("""\[[^\]]*\]\((?:file://)?[^)\s]+\)""")
    private val RE_NOISE = Regex("""(?:/|^)(?:\.claude|\.gemini|node_modules|\.git|\.user_uploaded)/|/(?:CLAUDE(?:\.cloud)?\.md|AGENTS\.md|anti-patterns\.md|settings\.json|package-lock\.json)$|/tmp/kloni-(?:gg|cx)-""", RegexOption.IGNORE_CASE)

    fun find(text: String): List<String> {
        val clean = RE_MD_FILE.replace(text, " ")
        return RE.findAll(clean).map { it.value }.filter { !RE_NOISE.containsMatchIn(it.replace('\\', '/')) }.distinct().take(6).toList()
    }

    fun name(path: String) = path.substringAfterLast('/').substringAfterLast('\\')
    fun api(path: String) = "/api/file?p=" + URLEncoder.encode(path, "UTF-8")

    /** ou la copie d'un fichier vit sur le telephone (22/12 : un dossier par chemin ; deux « rapport.pdf » ne s'ecrasent plus) */
    private fun slot(ctx: Context, path: String): File {
        val h = java.security.MessageDigest.getInstance("SHA-1").digest((Store.server + "|" + Store.machineId + "|" + path).toByteArray()).joinToString("") { "%02x".format(it) }.take(16)
        return File(File(ctx.cacheDir, "fichiers/$h"), name(path))
    }
    /** copie deja la (hors ligne), ou null */
    fun local(ctx: Context, path: String): File? = slot(ctx, path).takeIf { it.exists() && it.length() > 0 }

    /** Copie locale du fichier du serveur ; sans reseau, la derniere telechargee */
    suspend fun fetch(ctx: Context, path: String): File = withContext(Dispatchers.IO) {
        val out = slot(ctx, path)
        if (!NetState.hasNet) local(ctx, path)?.let { return@withContext it }
        out.parentFile?.mkdirs()
        val tmp = File(out.path + ".part")
        try {
            val c = Net.openRaw(api(path))
            try { c.inputStream.use { i -> tmp.outputStream().use { o -> i.copyTo(o) } } } finally { c.disconnect() }
            if (!tmp.renameTo(out)) { out.delete(); tmp.renameTo(out) } // coupe en route : l'ancienne copie reste entiere
            prune(ctx)
            out
        } catch (e: java.io.IOException) { tmp.delete(); local(ctx, path) ?: throw OfflineException("Pas de réseau, et ce fichier n'a pas encore été ouvert sur ce téléphone") }
    }
    private fun prune(ctx: Context) {
        var sum = 0L
        for (f in File(ctx.cacheDir, "fichiers").walkTopDown().filter { it.isFile }.sortedByDescending { it.lastModified() }) { sum += f.length(); if (sum > 250_000_000L) f.delete() }
    }

    /** Telecharger = une copie dans « Telechargements » du telephone (Android 10+) */
    suspend fun download(ctx: Context, path: String): Boolean {
        if (android.os.Build.VERSION.SDK_INT < 29) return false
        val f = fetch(ctx, path)
        return withContext(Dispatchers.IO) {
            val v = android.content.ContentValues().apply {
                put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, f.name)
                put(android.provider.MediaStore.MediaColumns.MIME_TYPE, MimeTypeMap.getSingleton().getMimeTypeFromExtension(f.extension.lowercase()) ?: "application/octet-stream")
            }
            val uri = ctx.contentResolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: return@withContext false
            ctx.contentResolver.openOutputStream(uri)?.use { o -> f.inputStream().use { it.copyTo(o) } }
            true
        }
    }

    /** « Ouvrir avec » : l'appli du telephone pour ce type de fichier */
    suspend fun open(ctx: Context, path: String) {
        try {
            val name = name(path)
            val out = fetch(ctx, path)
            val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".files", out)
            val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.').lowercase()) ?: "*/*"
            val i = Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            try { ctx.startActivity(i) } catch (e: ActivityNotFoundException) {
                // aucune appli pour ce type : on propose le partage (WhatsApp, Gmail, Fichiers...)
                ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        } catch (e: Exception) { withContext(Dispatchers.Main) { me.icall.klonidesk.toastErr(ctx, e, "Fichier : ") } }
    }
}
