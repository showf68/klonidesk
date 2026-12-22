package me.icall.klonidesk

import android.content.Context
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Envoi d'un fichier QUELCONQUE par morceaux de 1,5 Mo (12/12, voyage sans PC) : /api/upload-chunk du serveur (meme route que la page).
 * Lu en flux depuis Android (jamais tout en memoire) ; un morceau rejoue ne casse rien (ecrit a sa position). Rend le chemin sur le serveur.
 */
object Upload {
    fun nameOf(ctx: Context, uri: Uri): Pair<String, Long> {
        var n = "fichier"; var size = -1L
        try { ctx.contentResolver.query(uri, null, null, null, null)?.use { c ->
            val i = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME); val j = c.getColumnIndex(android.provider.OpenableColumns.SIZE)
            if (c.moveToFirst()) { if (i >= 0) n = c.getString(i) ?: n; if (j >= 0 && !c.isNull(j)) size = c.getLong(j) }
        } } catch (e: Exception) { }
        return n to size
    }
    suspend fun send(ctx: Context, uri: Uri, progress: (Int) -> Unit = {}): String = withContext(Dispatchers.IO) {
        val (name, size0) = nameOf(ctx, uri)
        val total = if (size0 > 0) size0 else ctx.contentResolver.openInputStream(uri)?.use { s -> var t = 0L; val b = ByteArray(65536); while (true) { val r = s.read(b); if (r < 0) break; t += r }; t } ?: 0L
        if (total <= 0) throw Exception("fichier vide ou illisible")
        val up = "a" + java.util.UUID.randomUUID().toString().replace("-", "").take(20)
        val chunk = 1_500_000
        var off = 0L; var path = ""
        ctx.contentResolver.openInputStream(uri)?.use { ins ->
            val buf = ByteArray(chunk)
            while (off < total) {
                var n = 0
                while (n < chunk) { val r = ins.read(buf, n, chunk - n); if (r < 0) break; n += r }
                if (n == 0) break
                val last = off + n >= total
                val body = JSONObject().put("up", up).put("off", off).put("total", total).put("name", name).put("data", android.util.Base64.encodeToString(buf, 0, n, android.util.Base64.NO_WRAP))
                if (last) body.put("last", true)
                var r: JSONObject? = null; var err: Exception? = null
                for (attempt in 0 until 3) { try { r = Net.postWire("/api/upload-chunk", body); err = null; break } catch (e: Exception) { err = e; kotlinx.coroutines.delay(1500L * (attempt + 1)) } }
                if (r == null) throw err ?: Exception("envoi interrompu")
                off += n
                progress(((off * 100) / total).toInt())
                if (last) path = r.optString("path")
            }
        } ?: throw Exception("fichier illisible")
        if (path.isEmpty()) throw Exception("envoi incomplet")
        path
    }

    /** fichier prive de l'appli (dictee, piece jointe gardee hors ligne) : meme route, reprise geree par la file d'attente */
    suspend fun sendFile(f: java.io.File, name: String, machine: String): String = withContext(Dispatchers.IO) {
        val up = "o" + java.util.UUID.randomUUID().toString().replace("-", "").take(20); val total = f.length(); var off = 0L; var path = ""
        if (total <= 0) throw Exception("fichier vide")
        // petits morceaux : sur un reseau tres faible, un morceau de 1,5 Mo n'arrive jamais au bout du delai
        val buf = ByteArray(if (NetState.weak) 96_000 else 750_000)
        f.inputStream().use { ins ->
            while (off < total) {
                var n = 0
                while (n < buf.size) { val r = ins.read(buf, n, buf.size - n); if (r < 0) break; n += r }
                if (n == 0) break
                val b = JSONObject().put("up", up).put("off", off).put("total", total).put("name", name).put("data", android.util.Base64.encodeToString(buf, 0, n, android.util.Base64.NO_WRAP))
                if (off + n >= total) b.put("last", true)
                var r: JSONObject? = null
                for (k in 0..2) { try { r = Net.postWire("/api/upload-chunk", b, false, 60_000, machine); break } catch (e: OfflineException) { if (k == 2 || !NetState.hasNet) throw e; kotlinx.coroutines.delay(1500L * (k + 1)) } }
                off += n; path = r!!.optString("path")
            }
        }
        if (path.isEmpty()) throw Exception("envoi incomplet")
        path
    }
}
