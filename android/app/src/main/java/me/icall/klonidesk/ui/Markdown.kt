package me.icall.klonidesk.ui

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat

/**
 * Moteur Markdown aligne sur le site (web/js/03-markdown-petit-moteur-maison.js) :
 * - Titres #..#### proportionnels a la taille du texte + filet discret sous H1/H2
 * - **gras**, *italique*, ***gras+italique***, __gras__, ~~barre~~, multi-backticks CommonMark, gras dans les liens
 * - Balises HTML simples sans danger (<b>, <i>, <strong>, <em>, <u>, <s>, <br>) hors code
 * - Listes a puces (- * +), numerotees (1. 2)) et sous-listes indentées avec retrait propre
 * - Lignes de verdict/alerte teintees (✅ ⚠️ ⛔ ❌ 💡 ⏳), meme au milieu d'un bloc
 * - Blocs de code (``` et ~~~) + ```draft avec Copier en 1 clic, tableaux, citations, lignes horizontales
 * - Toutes les Regex pre-compilees + cache stable pour un rendu fluide sans re-parse inutile.
 */
private sealed class Blk {
    class Heading(val level: Int, val t: AnnotatedString) : Blk()
    class P(val t: AnnotatedString, val hl: Int = 0) : Blk()
    class ListItem(val marker: String, val indent: Int, val t: AnnotatedString, val hl: Int = 0) : Blk()
    class Code(val t: String, val lang: String = "") : Blk()
    class Table(val rows: List<List<AnnotatedString>>) : Blk()
    class Quote(val t: AnnotatedString) : Blk()
    object Hr : Blk()
}

private val RE_SEP = Regex("^:?-{2,}:?$")
private val RE_H = Regex("^(#{1,4})\\s+(.*)")
private val RE_LI = Regex("^(\\s*)(?:([-*+])|(\\d+[.)]))\\s+(.*)$")
private val RE_HR = Regex("^\\s*([-*_])\\s*\\1\\s*\\1[\\s\\1]*$")
private val RE_FENCE = Regex("^\\s*(```|~~~)\\s*([\\w+-]*)")
private val RE_URL = Regex("^(?:https?://|www\\.[a-z0-9-]+\\.)[^\\s<>\"'`\\]\\u0000\\u0001]+", RegexOption.IGNORE_CASE)
private val RE_ANGLE_URL = Regex("^<((?:https?://|mailto:)[^\\s<>\"'`\\u0000\\u0001]{4,2000})>", RegexOption.IGNORE_CASE)
private val RE_MDLINK = Regex("^\\[([^\\]\\n\\u0001]{1,300})\\]\\(((?:https?://|www\\.|mailto:)(?:[^()\\s<>\"'`\\u0000\\u0001]|\\([^()\\s]*\\)){1,2000})\\)", RegexOption.IGNORE_CASE)
private val RE_FILELINK = Regex("^!?\\[([^\\]\\n\\u0001]{1,300})\\]\\(((?:[^()\\n\\u0000\\u0001]|\\([^()\\n]*\\)){1,2000})\\)")
private val RE_DELIVERY = Regex("\\.(?:png|jpe?g|gif|webp|pdf|mp3|wav|m4a|ogg|opus|mp4|webm|mov|zip|apk|docx|xlsx|pptx|csv|md|txt|json|php|js|ts|jsx|tsx|py|html?|css|yml|yaml|xml|sh|log)$", RegexOption.IGNORE_CASE)
private val RE_SANDBOX = Regex("^sandbox:(?=/)", RegexOption.IGNORE_CASE)
private val RE_ABS_PATH = Regex("^(?:file:///|[a-z]:/|~/|/(?:home|tmp|var|srv|mnt|opt)/)", RegexOption.IGNORE_CASE)
private val RE_SCHEME_OR_SLASH = Regex("^(?:/|[a-z][\\w+.-]*:)", RegexOption.IGNORE_CASE)
private val RE_LINE_SUFFIX = Regex("(?::|#L)\\d+(?:[-:]L?\\d+)?$", RegexOption.IGNORE_CASE)
private val RE_DRIVE = Regex("^(?:[a-z]:|~)(?=/)", RegexOption.IGNORE_CASE)
private val RE_WIN_SLASH = Regex("^/[A-Za-z]:/.*")
private val RE_COLON_LINE = Regex(":\\d+(?:-\\d+)?$")
private val RE_STARS = Regex("\\\\\\*|\\*+|\\n")
private val RE_UNDER_BOLD = Regex("(?<![\\w])__([^_\\n]+)__(?![\\w])")
private val RE_STRIKE = Regex("~~([^~\\n]+)~~")
private val RE_BR = Regex("<br\\s*/?>", RegexOption.IGNORE_CASE)
private val RE_HTML_TAG = Regex("<(/?)(b|i|u|strong|em|s)>", RegexOption.IGNORE_CASE)
private val RE_CODE_TOK = Regex("\\u0000(\\d+)\\u0000")

private fun cleanFilePath(raw: String): String {
    var p = raw.removePrefix("file://").substringBefore('#')
    if (RE_WIN_SLASH.matches(p)) p = p.drop(1)
    p = RE_COLON_LINE.replace(p, "")
    return try { java.net.URLDecoder.decode(p, "UTF-8") } catch (e: Exception) { p }
}

private fun resolveFilePath(raw: String, baseDir: String): String {
    val rel = raw.trim().removeSurrounding("<", ">").replace(RE_SANDBOX, "").replace("\\", "/")
    if (RE_ABS_PATH.containsMatchIn(rel)) return cleanFilePath(rel)
    if (RE_SCHEME_OR_SLASH.containsMatchIn(rel) || rel.any { it in "<>|?" }) return ""
    val name = RE_LINE_SUFFIX.replace(rel, "")
    if (!RE_DELIVERY.containsMatchIn(name) || baseDir.isBlank()) return ""
    val root = baseDir.replace("\\", "/")
    val drive = RE_DRIVE.find(root)?.value.orEmpty()
    val out = root.drop(drive.length).split("/").filter { it.isNotEmpty() }.toMutableList()
    for (part in rel.split("/")) {
        when (part) {
            ".." -> if (out.isNotEmpty()) out.removeAt(out.lastIndex)
            "", "." -> {}
            else -> out.add(part)
        }
    }
    return cleanFilePath(drive + "/" + out.joinToString("/"))
}

/** Ligne de verdict (comme la page, 22/11) : un paragraphe ou point qui commence par l'un de ces signes recoit une teinte douce */
private val HL = listOf("✅" to 1, "✔" to 1, "⚠" to 2, "⏳" to 4, "⛔" to 3, "❌" to 3, "🚫" to 3, "💡" to 4, "ℹ" to 4)
private fun hlOf(t: CharSequence): Int {
    val x = t.trimStart()
    for ((e, k) in HL) if (x.startsWith(e)) return k
    return 0
}

private fun normalizeWebUrl(raw: String): String {
    val t = raw.trim()
    return if (t.startsWith("www.", ignoreCase = true)) "https://$t" else t
}

/** Ouvre un lien web/mailto de maniere fiable (FLAG_ACTIVITY_NEW_TASK + fallback Toast, fonctionne aussi dans SelectionContainer). */
fun openWebUrl(ctx: Context, raw: String) {
    val u = normalizeWebUrl(raw)
    try {
        ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: Exception) {
        Toast.makeText(ctx, "Impossible d'ouvrir le lien", Toast.LENGTH_SHORT).show()
    }
}

private fun link(url: String, onUrl: ((String) -> Unit)? = null): androidx.compose.ui.text.LinkAnnotation.Url {
    val target = normalizeWebUrl(url)
    return androidx.compose.ui.text.LinkAnnotation.Url(
        url = target,
        styles = androidx.compose.ui.text.TextLinkStyles(SpanStyle(color = Kc.clay, textDecoration = TextDecoration.Underline)),
        linkInteractionListener = if (onUrl != null) androidx.compose.ui.text.LinkInteractionListener { onUrl(target) } else null,
    )
}

private fun fileLink(path: String, onFile: ((String) -> Unit)?) = androidx.compose.ui.text.LinkAnnotation.Clickable(
    tag = "file",
    styles = androidx.compose.ui.text.TextLinkStyles(SpanStyle(color = Kc.clay, fontWeight = FontWeight.SemiBold, background = Kc.claySoft)),
    linkInteractionListener = { onFile?.invoke(path) },
)

private fun isAsciiUrlPrev(c: Char): Boolean =
    (c in 'a'..'z') || (c in 'A'..'Z') || (c in '0'..'9') || c == '/' || c == ':' || c == '@' || c == '.' || c == '-'

/** Adresse nue qui commence en i (http://, https:// ou www., insensible a la casse ; accepte prefixe hebreu et parentheses equilibrees). */
private fun urlAt(s: String, i: Int): String? {
    val ch = s[i]
    if (ch != 'h' && ch != 'H' && ch != 'w' && ch != 'W') return null
    if (i > 0 && isAsciiUrlPrev(s[i - 1])) return null
    val isHttp = s.startsWith("https://", i, ignoreCase = true) || s.startsWith("http://", i, ignoreCase = true)
    val isWww = !isHttp && s.startsWith("www.", i, ignoreCase = true)
    if (!isHttp && !isWww) return null
    var u = RE_URL.find(s.substring(i, minOf(s.length, i + 2100)))?.value ?: return null
    // Equilibre les parentheses : garde Wikipedia_(foo), coupe une ')' fermante externe
    while (u.endsWith(')') && u.count { it == ')' } > u.count { it == '(' }) u = u.dropLast(1)
    u = u.trimEnd('.', ',', ';', ':', '!', '?', '*', '_', '\u00bb', '\u201d', '\u2019', '"', '\'')
    while (u.endsWith(')') && u.count { it == ')' } > u.count { it == '(' }) u = u.dropLast(1)
    val minLen = if (isWww) 7 else 10
    return if (u.length >= minLen && u.contains('.')) u else null
}

/** Indique rapidement si un texte brut contient au moins une URL cliquable. */
fun containsUrl(s: String): Boolean {
    var i = 0
    while (i < s.length) {
        if (urlAt(s, i) != null) return true
        i++
    }
    return false
}

/** Texte brut (bulle de l'utilisateur, notes, brouillon) : les adresses web deviennent des liens cliquables, rien d'autre n'est interprete */
fun linkText(s: String, onUrl: ((String) -> Unit)? = null): AnnotatedString = buildAnnotatedString {
    var i = 0
    while (i < s.length) {
        val u = urlAt(s, i)
        if (u != null) { pushLink(link(u, onUrl)); append(u); pop(); i += u.length }
        else { append(s[i]); i++ }
    }
}

private data class MdLinkTok(val label: String, val target: String, val isFile: Boolean, val isRaw: Boolean = false)

/** Code spans CommonMark multi-backticks (``code `dedans` ``) */
private fun mdCodeSpans(s: String, codes: MutableList<String>): String {
    val out = StringBuilder(s.length)
    var i = 0
    while (i < s.length) {
        if (s[i] != '`') { out.append(s[i++]); continue }
        var n = 0; while (i + n < s.length && s[i + n] == '`') n++
        var j = i + n; var found = -1
        while (j < s.length && s[j] != '\n') {
            if (s[j] != '`') { j++; continue }
            var m = 0; while (j + m < s.length && s[j + m] == '`') m++
            if (m == n) { found = j; break }
            j += m
        }
        if (found < 0) { repeat(n) { out.append('`') }; i += n; continue }
        var c = s.substring(i + n, found)
        if (c.length >= 2 && c[0] == ' ' && c[c.length - 1] == ' ' && c.any { !it.isWhitespace() }) c = c.substring(1, c.length - 1)
        codes.add(c)
        out.append('\u0000').append(codes.size - 1).append('\u0000')
        i = found + n
    }
    return out.toString()
}

private fun mdStars(s: String): String {
    val parts = ArrayList<String>()
    val stack = ArrayList<Pair<Int, Int>>()
    var pos = 0
    for (m in RE_STARS.findAll(s)) {
        val i = m.range.first
        parts.add(s.substring(pos, i))
        pos = m.range.last + 1
        val v = m.value
        if (v == "\n") { stack.clear(); parts.add("\n"); continue }
        if (v == "\\*") { parts.add("*"); continue }
        var n = v.length
        if (n > 3) { parts.add(v); continue }
        if (i > 0 && !s[i - 1].isWhitespace()) {
            while (stack.isNotEmpty() && stack.last().second <= n) {
                val (idx, sz) = stack.removeAt(stack.lastIndex)
                parts[idx] = if (sz == 2) "\u0002B\u0002" else "\u0002I\u0002"
                parts.add(if (sz == 2) "\u0002/B\u0002" else "\u0002/I\u0002")
                n -= sz
            }
        }
        val prevWord = i > 0 && (s[i - 1].isLetterOrDigit() || s[i - 1] == '_')
        if (n > 0 && pos < s.length && !s[pos].isWhitespace() && !(n == 1 && prevWord)) {
            while (n > 0) {
                val sz = minOf(n, 2)
                stack.add(parts.size to sz)
                parts.add("*".repeat(sz))
                n -= sz
            }
        } else if (n > 0) parts.add("*".repeat(n))
    }
    parts.add(s.substring(pos))
    return parts.joinToString("")
}

private fun formatInlineMarkup(raw: String): String {
    var t = RE_BR.replace(raw, "\n")
    t = RE_HTML_TAG.replace(t) { m ->
        val close = m.groupValues[1].isNotEmpty()
        val code = when (m.groupValues[2].lowercase()) {
            "b", "strong" -> "B"
            "i", "em" -> "I"
            "u" -> "U"
            "s" -> "S"
            else -> ""
        }
        if (code.isEmpty()) m.value else "\u0002${if (close) "/" else ""}$code\u0002"
    }
    t = mdStars(t)
    t = RE_UNDER_BOLD.replace(t) { "\u0002B\u0002${it.groupValues[1]}\u0002/B\u0002" }
    t = RE_STRIKE.replace(t) { "\u0002S\u0002${it.groupValues[1]}\u0002/S\u0002" }
    return t
}

private fun AnnotatedString.Builder.appendFormatted(t: String, codes: List<String>, links: List<MdLinkTok>, onFile: ((String) -> Unit)?, onUrl: ((String) -> Unit)?) {
    var depth = 0
    var j = 0
    while (j < t.length) {
        when (t[j]) {
            '\u0002' -> {
                val e = t.indexOf('\u0002', j + 1)
                if (e > j) {
                    when (t.substring(j + 1, e)) {
                        "B" -> { pushStyle(SpanStyle(fontWeight = FontWeight.Bold)); depth++ }
                        "I" -> { pushStyle(SpanStyle(fontStyle = FontStyle.Italic)); depth++ }
                        "U" -> { pushStyle(SpanStyle(textDecoration = TextDecoration.Underline)); depth++ }
                        "S" -> { pushStyle(SpanStyle(textDecoration = TextDecoration.LineThrough)); depth++ }
                        "/B", "/I", "/U", "/S" -> if (depth > 0) { pop(); depth-- }
                    }
                    j = e + 1
                } else { append(t[j]); j++ }
            }
            '\u0000' -> {
                val e = t.indexOf('\u0000', j + 1)
                val idx = if (e > j) t.substring(j + 1, e).toIntOrNull() else null
                if (idx != null && idx in codes.indices) {
                    val codeTxt = codes[idx]
                    val trimCode = codeTxt.trim()
                    val codeUrl = if (trimCode.isNotEmpty() && !trimCode.any { it.isWhitespace() }) urlAt(trimCode, 0)?.takeIf { it == trimCode } else null
                    if (codeUrl != null) {
                        pushLink(link(codeUrl, onUrl))
                        pushStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = Kc.code))
                        append(codeTxt)
                        pop()
                        pop()
                    } else {
                        pushStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = Kc.code))
                        append(codeTxt)
                        pop()
                    }
                    j = e + 1
                } else { append(t[j]); j++ }
            }
            '\u0001' -> {
                val e = t.indexOf('\u0001', j + 1)
                val idx = if (e > j) t.substring(j + 1, e).toIntOrNull() else null
                if (idx != null && idx in links.indices) {
                    val lk = links[idx]
                    val lblFmt = if (lk.isRaw) lk.label else formatInlineMarkup(lk.label)
                    if (lk.isFile) {
                        if (onFile != null) {
                            pushLink(fileLink(lk.target, onFile))
                            append(" 📄 ")
                            appendFormatted(lblFmt, codes, emptyList(), null, null)
                            append(" ")
                            pop()
                        } else {
                            pushStyle(SpanStyle(color = Kc.clay, fontWeight = FontWeight.SemiBold, background = Kc.claySoft))
                            append(" 📄 ")
                            appendFormatted(lblFmt, codes, emptyList(), null, null)
                            append(" ")
                            pop()
                        }
                    } else {
                        pushLink(link(lk.target, onUrl))
                        appendFormatted(lblFmt, codes, emptyList(), null, null)
                        pop()
                    }
                    j = e + 1
                } else { append(t[j]); j++ }
            }
            else -> { append(t[j]); j++ }
        }
    }
    while (depth > 0) { pop(); depth-- }
}

private fun inline(raw: String, onFile: ((String) -> Unit)? = null, baseDir: String = "", onUrl: ((String) -> Unit)? = null): AnnotatedString {
    val codes = ArrayList<String>()
    val links = ArrayList<MdLinkTok>()
    val s = mdCodeSpans(raw, codes)
    val sb = StringBuilder(s.length)
    var i = 0
    while (i < s.length) {
        if (s[i] == '<') {
            val ma = RE_ANGLE_URL.find(s.substring(i, minOf(s.length, i + 2100)))
            if (ma != null) {
                val target = ma.groupValues[1]
                links.add(MdLinkTok(target, target, isFile = false, isRaw = true))
                sb.append('\u0001').append(links.size - 1).append('\u0001')
                i += ma.value.length
                continue
            }
        }
        val sub = if (s[i] == '[' || (s[i] == '!' && i + 1 < s.length && s[i + 1] == '[')) s.substring(i, minOf(s.length, i + 2300)) else null
        val mw = if (sub != null && s[i] == '[') RE_MDLINK.find(sub) else null
        val mf = if (sub != null && mw == null) RE_FILELINK.find(sub) else null
        val fp = if (mf != null && !mf.groupValues[2].startsWith("http://", true) && !mf.groupValues[2].startsWith("https://", true) && !mf.groupValues[2].startsWith("www.", true)) resolveFilePath(mf.groupValues[2], baseDir) else ""
        val u = if (mw == null && fp.isEmpty()) urlAt(s, i) else null
        when {
            mw != null -> {
                links.add(MdLinkTok(mw.groupValues[1], mw.groupValues[2], isFile = false, isRaw = false))
                sb.append('\u0001').append(links.size - 1).append('\u0001')
                i += mw.value.length
            }
            fp.isNotEmpty() && mf != null -> {
                val rawLbl = mf.groupValues[1]
                val plainLbl = RE_CODE_TOK.replace(rawLbl) { codes[it.groupValues[1].toInt()] }.trim()
                val lbl = if (plainLbl.isBlank()) fp.substringAfterLast('/').substringAfterLast('\\') else rawLbl.trim()
                links.add(MdLinkTok(lbl, fp, isFile = true, isRaw = plainLbl.isBlank()))
                sb.append('\u0001').append(links.size - 1).append('\u0001')
                i += mf.value.length
            }
            u != null -> {
                links.add(MdLinkTok(u, u, isFile = false, isRaw = true))
                sb.append('\u0001').append(links.size - 1).append('\u0001')
                i += u.length
            }
            else -> { sb.append(s[i]); i++ }
        }
    }
    val t = formatInlineMarkup(sb.toString())
    return buildAnnotatedString { appendFormatted(t, codes, links, onFile, onUrl) }
}

/** Formate un texte court (resume, message d'agent, note) avec gras/italique/code/liens, sans blocs. */
fun inlineText(raw: String, onUrl: ((String) -> Unit)? = null): AnnotatedString = inline(raw, onUrl = onUrl)

private fun isTableSepRow(line: String): Boolean {
    val t = line.trim()
    if (t.length < 3 || !t.contains("--")) return false
    val cells = t.trim('|').split('|').map { it.trim() }
    return cells.isNotEmpty() && cells.all { RE_SEP.matches(it) }
}

private fun parse(md: String, onFile: ((String) -> Unit)? = null, baseDir: String = "", onUrl: ((String) -> Unit)? = null): List<Blk> {
    val out = ArrayList<Blk>()
    val lines = md.replace("\r", "").split("\n")
    var i = 0
    val para = StringBuilder()
    fun flush() {
        if (para.isNotEmpty()) {
            val raw = para.toString().trimEnd()
            para.setLength(0)
            val parsed = inline(raw, onFile, baseDir, onUrl)
            out.add(Blk.P(parsed, hlOf(parsed)))
        }
    }
    while (i < lines.size) {
        val l = lines[i]
        val fence = RE_FENCE.find(l)
        if (fence != null) {
            flush()
            val marker = fence.groupValues[1]
            val lang = fence.groupValues[2].trim().lowercase()
            val code = StringBuilder(); i++
            while (i < lines.size && !lines[i].trimStart().startsWith(marker)) { code.append(lines[i]).append('\n'); i++ }
            // bloc ```suite : masque (les boutons cliquables suffisent, comme sur la page web)
            if (lang != "suite") out.add(Blk.Code(code.toString().trimEnd(), lang))
            i++; continue
        }
        if (l.contains('|') && i + 1 < lines.size && isTableSepRow(lines[i + 1])) {
            flush()
            val rows = ArrayList<List<AnnotatedString>>()
            rows.add(l.trim().trim('|').split('|').map { inline(it.trim(), onFile, baseDir, onUrl) })
            i += 2
            while (i < lines.size && lines[i].contains('|') && lines[i].isNotBlank()) {
                rows.add(lines[i].trim().trim('|').split('|').map { inline(it.trim(), onFile, baseDir, onUrl) })
                i++
            }
            out.add(Blk.Table(rows)); continue
        }
        if (l.trimStart().startsWith(">")) {
            flush()
            val q = StringBuilder()
            while (i < lines.size && lines[i].trimStart().startsWith(">")) {
                q.append(lines[i].trimStart().removePrefix(">").trimStart()).append('\n')
                i++
            }
            out.add(Blk.Quote(inline(q.toString().trimEnd(), onFile, baseDir, onUrl))); continue
        }
        val h = RE_H.find(l)
        if (h != null) {
            flush()
            out.add(Blk.Heading(h.groupValues[1].length, inline(h.groupValues[2], onFile, baseDir, onUrl)))
            i++; continue
        }
        if (RE_HR.matches(l)) {
            flush(); out.add(Blk.Hr); i++; continue
        }
        val li = RE_LI.find(l)
        if (li != null) {
            flush()
            val indentSpaces = li.groupValues[1].length
            val level = (indentSpaces / 2).coerceIn(0, 2)
            val num = li.groupValues[3]
            val marker = if (num.isNotEmpty()) num else if (level == 0) "•" else "◦"
            val itemBuf = StringBuilder(li.groupValues[4])
            i++
            // Lignes de continuation indentées (recollees pour ne jamais casser un **gras** sur 2 lignes)
            while (i < lines.size) {
                val nx = lines[i]
                if (nx.isBlank() || RE_LI.containsMatchIn(nx) || RE_H.containsMatchIn(nx) || RE_FENCE.containsMatchIn(nx) || RE_HR.matches(nx) || nx.trimStart().startsWith(">") || (nx.contains('|') && i + 1 < lines.size && isTableSepRow(lines[i + 1]))) break
                if (nx.startsWith("  ") || nx.startsWith("\t")) {
                    itemBuf.append(' ').append(nx.trim()); i++
                } else break
            }
            val parsed = inline(itemBuf.toString(), onFile, baseDir, onUrl)
            out.add(Blk.ListItem(marker, level, parsed, hlOf(parsed)))
            continue
        }
        if (l.isBlank()) {
            flush(); i++; continue
        }
        // Une ligne de verdict (✅ ⚠️ ⛔ 💡 ⏳) se detache en bloc propre pour recevoir sa teinte meme sans ligne vide au-dessus
        if (hlOf(l) != 0) {
            flush()
            val parsed = inline(l, onFile, baseDir, onUrl)
            out.add(Blk.P(parsed, hlOf(parsed)))
            i++; continue
        }
        if (para.isNotEmpty()) para.append('\n')
        para.append(l)
        i++
    }
    flush()
    return out
}

@Composable
fun Markdown(md: String, size: Int, modifier: Modifier = Modifier, baseDir: String = "", onFile: ((String) -> Unit)? = null, onSendDraft: ((String) -> Unit)? = null) {
    val ctx = LocalContext.current
    val onFileRef by rememberUpdatedState(onFile)
    val onUrl = remember(ctx) { { u: String -> openWebUrl(ctx, u) } }
    var pendingDraftDict by remember { mutableStateOf<(() -> Unit)?>(null) }
    val draftMicPerm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        val run = pendingDraftDict; pendingDraftDict = null
        if (ok) run?.invoke()
        else Toast.makeText(ctx, "Micro refusé : autorise-le dans les réglages", Toast.LENGTH_LONG).show()
    }
    val dark = Kc.dark
    val blocks = remember(md, baseDir, dark, onFile != null) {
        parse(md, if (onFile != null) { p -> onFileRef?.invoke(p) } else null, baseDir, onUrl)
    }
    val style = TextStyle(fontSize = size.sp, lineHeight = (size * 1.44f).sp, color = Kc.ink, textDirection = TextDirection.Content)
    SelectionContainer(modifier) {
        Column {
            for (b in blocks) when (b) {
                is Blk.Hr -> Box(Modifier.fillMaxWidth().padding(vertical = 8.dp).height(1.dp).background(Kc.line))
                is Blk.Heading -> {
                    val hSize = when (b.level) { 1 -> size + 5f; 2 -> size + 3f; 3 -> size + 1.5f; else -> size + 0.5f }
                    Column(Modifier.fillMaxWidth().padding(top = if (b.level <= 2) 10.dp else 7.dp, bottom = 4.dp)) {
                        Text(
                            b.t,
                            style = style.copy(fontSize = hSize.sp, lineHeight = (hSize * 1.28f).sp, fontWeight = FontWeight.ExtraBold, color = Kc.ink, textDirection = dirOf(b.t)),
                        )
                        if (b.level <= 2) Box(Modifier.fillMaxWidth().padding(top = 4.dp).height(1.dp).background(Kc.line.copy(alpha = 0.7f)))
                    }
                }
                is Blk.P -> {
                    if (b.hl == 0) Text(b.t, style = style.copy(textDirection = dirOf(b.t)), modifier = Modifier.padding(vertical = 3.5.dp))
                    else {
                        val c = when (b.hl) { 1 -> Kc.ok; 2 -> Kc.warn; 3 -> Kc.err; else -> Kc.sonnet }
                        Text(
                            b.t,
                            style = style.copy(textDirection = dirOf(b.t)),
                            modifier = Modifier.padding(vertical = 3.5.dp).fillMaxWidth()
                                .background(c.copy(alpha = if (dark) 0.14f else 0.10f), RoundedCornerShape(10.dp))
                                .border(1.dp, c.copy(alpha = 0.28f), RoundedCornerShape(10.dp))
                                .padding(horizontal = 10.dp, vertical = 7.dp),
                        )
                    }
                }
                is Blk.ListItem -> {
                    val isRtl = dirOf(b.t) == TextDirection.Rtl
                    val padStart = (b.indent * 14).dp
                    val baseMod = Modifier.fillMaxWidth().padding(start = if (isRtl) 0.dp else padStart, end = if (isRtl) padStart else 0.dp, top = 2.dp, bottom = 2.dp)
                    val rowMod = if (b.hl != 0) {
                        val c = when (b.hl) { 1 -> Kc.ok; 2 -> Kc.warn; 3 -> Kc.err; else -> Kc.sonnet }
                        baseMod.background(c.copy(alpha = if (dark) 0.14f else 0.10f), RoundedCornerShape(9.dp))
                            .border(1.dp, c.copy(alpha = 0.26f), RoundedCornerShape(9.dp))
                            .padding(horizontal = 9.dp, vertical = 5.dp)
                    } else baseMod.padding(horizontal = 2.dp)
                    Row(rowMod, verticalAlignment = Alignment.Top) {
                        if (!isRtl) {
                            Text(b.marker, style = style.copy(fontWeight = FontWeight.Bold, color = if (b.marker == "•" || b.marker == "◦") Kc.clay else Kc.mute), modifier = Modifier.padding(end = 7.dp))
                            Text(b.t, style = style.copy(textDirection = TextDirection.Ltr), modifier = Modifier.weight(1f))
                        } else {
                            Text(b.t, style = style.copy(textDirection = TextDirection.Rtl), modifier = Modifier.weight(1f))
                            Text(b.marker, style = style.copy(fontWeight = FontWeight.Bold, color = if (b.marker == "•" || b.marker == "◦") Kc.clay else Kc.mute), modifier = Modifier.padding(start = 7.dp))
                        }
                    }
                }
                // 08/12 + 13/12 : bloc ```draft et blocs de code avec en-tete discret + bouton Copier en 1 clic
                is Blk.Code -> {
                    val ctx = LocalContext.current
                    @Composable fun CopyChip(raw: String) = DisableSelection {
                        Text(
                            "Copier", fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.mute,
                            modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(6.dp))
                                .clickable {
                                    val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                    cm.setPrimaryClip(ClipData.newPlainText("KloniDesk", raw))
                                    Toast.makeText(ctx, "Copié", Toast.LENGTH_SHORT).show()
                                }.padding(horizontal = 8.dp, vertical = 2.dp),
                        )
                    }
                    if (b.lang == "draft") {
                        var editDraft by remember(b.t) { mutableStateOf(false) }
                        val dk = remember(b.t) { "carte:" + Integer.toHexString(b.t.hashCode()) } // ta version, gardee tant qu'elle n'est pas envoyee (22/12)
                        var draftText by remember(b.t) { mutableStateOf(me.icall.klonidesk.Store.draft(dk).ifBlank { b.t }) }
                        val draftDict = me.icall.klonidesk.VoiceHub.isDraftDictating && me.icall.klonidesk.VoiceHub.draftKey == dk
                        val voiceTick = me.icall.klonidesk.VoiceHub.deliverTick
                        androidx.compose.runtime.LaunchedEffect(voiceTick) { if (voiceTick > 0) me.icall.klonidesk.Store.draft(dk).let { if (it.isNotBlank()) draftText = it } }
                        val opsD by me.icall.klonidesk.Outbox.ops.collectAsState()
                        // une dictee pas encore transcrite manquerait a la version envoyee : on attend son texte
                        val clipWait = me.icall.klonidesk.Outbox.draftClips(opsD, dk).isNotEmpty()
                        fun toggleDraftMic() {
                            if (me.icall.klonidesk.VoiceHub.isDraftDictating) {
                                me.icall.klonidesk.VoiceHub.stopAndKeep()
                            } else if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                                me.icall.klonidesk.VoiceHub.startDraft(dk, draftText) { draftText = it }
                            } else {
                                pendingDraftDict = { me.icall.klonidesk.VoiceHub.startDraft(dk, draftText) { draftText = it } }
                                draftMicPerm.launch(Manifest.permission.RECORD_AUDIO)
                            }
                        }
                        if (editDraft && onSendDraft != null) {
                            DisposableEffect(Unit) {
                                onDispose { if (me.icall.klonidesk.VoiceHub.isDraftDictating) me.icall.klonidesk.VoiceHub.stopAndKeep() }
                            }
                            androidx.compose.material3.AlertDialog(
                                onDismissRequest = {
                                    if (me.icall.klonidesk.VoiceHub.isDraftDictating) me.icall.klonidesk.VoiceHub.stopAndKeep()
                                    editDraft = false
                                },
                                containerColor = Kc.card,
                                title = {
                                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text("Modifier le brouillon", fontWeight = FontWeight.Bold, color = Kc.ink, fontSize = 16.sp, modifier = Modifier.weight(1f))
                                        Row(
                                            Modifier.clip(RoundedCornerShape(999.dp))
                                                .background(if (draftDict) Kc.errBg else Kc.claySoft)
                                                .border(1.dp, if (draftDict) Kc.err else Kc.clay.copy(alpha = 0.45f), RoundedCornerShape(999.dp))
                                                .clickable { toggleDraftMic() }
                                                .padding(horizontal = 10.dp, vertical = 5.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                                        ) {
                                            Icon(if (draftDict) Icons.Default.Stop else Icons.Default.Mic, null, tint = if (draftDict) Kc.err else Kc.clay, modifier = Modifier.size(15.dp))
                                            Text(if (draftDict) "Arrêter" else "Dicter", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (draftDict) Kc.err else Kc.clay)
                                        }
                                    }
                                },
                                text = {
                                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                        if (draftDict) {
                                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                Box(Modifier.size(8.dp).background(Kc.err, CircleShape))
                                                Text(me.icall.klonidesk.VoiceHub.stateText.ifBlank { "Écoute…" }, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.err)
                                            }
                                        }
                                        androidx.compose.material3.OutlinedTextField(
                                            value = draftText,
                                            onValueChange = { if (draftDict) me.icall.klonidesk.VoiceHub.syncManualEdit(me.icall.klonidesk.VoiceHub.DRAFT_SID, it); draftText = it; me.icall.klonidesk.Store.setDraft(dk, it) },
                                            textStyle = style.copy(textDirection = dirOf(draftText)),
                                            modifier = Modifier.fillMaxWidth().height(250.dp),
                                        )
                                        PendingClips(dk)
                                    }
                                },
                                confirmButton = {
                                    // pendant la dictee : 1er appui = l'arreter (ses derniers mots arrivent), puis on relit et on envoie
                                    val talking = draftDict || me.icall.klonidesk.VoiceHub.finishing
                                    androidx.compose.material3.TextButton(enabled = !clipWait && !me.icall.klonidesk.VoiceHub.finishing, onClick = {
                                        if (draftDict) me.icall.klonidesk.VoiceHub.stopAndKeep()
                                        else {
                                            val finalTxt = draftText.trim()
                                            editDraft = false
                                            if (finalTxt.isNotEmpty()) { onSendDraft(finalTxt); me.icall.klonidesk.Store.setDraft(dk, "") }
                                        }
                                    }) { Text(if (clipWait) "Dictée à transcrire…" else if (talking) "Terminer la dictée" else "Envoyer cette version", fontWeight = FontWeight.Bold, color = if (clipWait) Kc.mute else Kc.clay) }
                                },
                                dismissButton = {
                                    androidx.compose.material3.TextButton(onClick = {
                                        if (me.icall.klonidesk.VoiceHub.isDraftDictating) me.icall.klonidesk.VoiceHub.stopAndKeep()
                                        editDraft = false; me.icall.klonidesk.Store.setDraft(dk, "")
                                    }) { Text("Annuler", color = Kc.mute) }
                                },
                            )
                        }
                        val draftAnnotated = remember(b.t, dark) { linkText(b.t, onUrl) }
                        Column(Modifier.padding(vertical = 4.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.card).border(1.dp, Kc.clay.copy(alpha = 0.35f), RoundedCornerShape(12.dp)).padding(12.dp)) {
                            Row(Modifier.fillMaxWidth().padding(bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text("BROUILLON", fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp, color = Kc.clay, modifier = Modifier.weight(1f))
                                if (onSendDraft != null) DisableSelection {
                                    Text(
                                        "Modifier / Envoyer", fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = androidx.compose.ui.graphics.Color.White,
                                        modifier = Modifier.padding(end = 6.dp).clip(RoundedCornerShape(6.dp)).background(Kc.clay)
                                            .clickable { draftText = me.icall.klonidesk.Store.draft(dk).ifBlank { b.t }; editDraft = true }.padding(horizontal = 8.dp, vertical = 2.dp),
                                    )
                                }
                                CopyChip(b.t)
                            }
                            Text(draftAnnotated, style = style.copy(textDirection = dirOf(b.t)))
                        }
                    } else {
                        val isRtl = (b.lang.isEmpty() || b.lang in setOf("text", "txt", "plain", "mail", "he", "hebrew")) && dirOf(b.t) == TextDirection.Rtl
                        Column(Modifier.padding(vertical = 4.dp).fillMaxWidth().clip(RoundedCornerShape(11.dp)).background(Kc.code).border(1.dp, Kc.line, RoundedCornerShape(11.dp))) {
                            Row(Modifier.fillMaxWidth().background(Kc.card.copy(alpha = 0.65f)).padding(horizontal = 10.dp, vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text(b.lang.ifBlank { "code" }.uppercase(), fontSize = 9.5.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.8.sp, color = Kc.mute, modifier = Modifier.weight(1f))
                                CopyChip(b.t)
                            }
                            Box(Modifier.fillMaxWidth().height(1.dp).background(Kc.line.copy(alpha = 0.65f)))
                            if (isRtl) Text(b.t, style = style.copy(textDirection = TextDirection.Rtl), modifier = Modifier.fillMaxWidth().padding(10.dp))
                            else Text(
                                b.t,
                                style = style.copy(fontFamily = FontFamily.Monospace, fontSize = (size - 2).sp, textDirection = TextDirection.Ltr),
                                softWrap = false,
                                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(10.dp),
                            )
                        }
                    }
                }
                is Blk.Quote -> Row(Modifier.padding(vertical = 4.dp).fillMaxWidth().height(IntrinsicSize.Min).clip(RoundedCornerShape(8.dp)).background(Kc.card.copy(alpha = 0.65f)).padding(end = 8.dp)) {
                    Box(Modifier.width(3.dp).fillMaxHeight().background(Kc.clay, RoundedCornerShape(2.dp)))
                    Text(b.t, style = style.copy(color = Kc.ink.copy(alpha = 0.85f), textDirection = dirOf(b.t)), modifier = Modifier.padding(start = 10.dp, top = 5.dp, bottom = 5.dp))
                }
                is Blk.Table -> {
                    val n = b.rows.maxOf { it.size }
                    val w = (0 until n).map { c -> (b.rows.maxOf { r -> r.getOrNull(c)?.length ?: 0 } * (size * 0.62f) + 22f).coerceIn(48f, 260f).dp }
                    Column(Modifier.padding(vertical = 4.dp).horizontalScroll(rememberScrollState()).clip(RoundedCornerShape(10.dp)).border(1.dp, Kc.line, RoundedCornerShape(10.dp))) {
                        b.rows.forEachIndexed { ri, r ->
                            Row(Modifier.background(if (ri == 0) Kc.code else if (ri % 2 == 1) Kc.card else Kc.bg)) {
                                for (c in 0 until n) {
                                    val cell = r.getOrNull(c) ?: AnnotatedString("")
                                    Text(
                                        cell,
                                        style = style.copy(fontSize = (size - 1).sp, fontWeight = if (ri == 0) FontWeight.Bold else FontWeight.Normal, textDirection = dirOf(cell)),
                                        modifier = Modifier.width(w[c]).padding(horizontal = 9.dp, vertical = 6.dp),
                                    )
                                }
                            }
                            if (ri < b.rows.size - 1) Box(Modifier.height(1.dp).width(w.fold(0.dp) { a, x -> a + x }).background(Kc.line))
                        }
                    }
                }
            }
        }
    }
}
