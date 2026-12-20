package me.icall.klonidesk.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Petit moteur Markdown (comme la page) : titres, listes, **gras**, `code`, blocs ```, tableaux, citations ; texte selectionnable. */
private sealed class Blk {
    class P(val t: AnnotatedString) : Blk()
    class Code(val t: String, val lang: String = "") : Blk()
    /** tableau | a | b | (1re ligne = en-tete) et citation > (18/11 : affiches en texte brut avant) */
    class Table(val rows: List<List<AnnotatedString>>) : Blk()
    class Quote(val t: AnnotatedString) : Blk()
    object Hr : Blk()
}

private val RE_SEP = Regex("^:?-{2,}:?$")
private val RE_H = Regex("^(#{1,4})\\s+(.*)")
private val RE_LI = Regex("^\\s*[-*]\\s+")
private val RE_URL = Regex("^https?://[^\\s<>\"'`)\\]]+")
private val RE_MDLINK = Regex("^\\[([^\\]\\n]{1,200})\\]\\((https?://[^\\s)]+)\\)")
private val RE_FILELINK = Regex("^!?\\[([^\\]\\n]{1,300})\\]\\(((?:[^()\\n]|\\([^()\\n]*\\)){1,2000})\\)")
private val RE_DELIVERY = Regex("\\.(?:png|jpe?g|gif|webp|pdf|mp3|wav|m4a|ogg|opus|mp4|webm|mov|zip|apk|docx|xlsx|pptx|csv|md|txt|json|php|js|ts|jsx|tsx|py|html?|css|yml|yaml|xml|sh|log)$", RegexOption.IGNORE_CASE)
private fun resolveFilePath(raw: String, baseDir: String): String {
    var rel = raw.trim().removeSurrounding("<", ">").replace(Regex("^sandbox:(?=/)", RegexOption.IGNORE_CASE), "").replace("\\", "/")
    if (Regex("^(?:file:///|[a-z]:/|~/|/(?:home|tmp|var|srv|mnt|opt)/)", RegexOption.IGNORE_CASE).containsMatchIn(rel)) return cleanFilePath(rel)
    if (Regex("^(?:/|[a-z][\\w+.-]*:)", RegexOption.IGNORE_CASE).containsMatchIn(rel) || rel.any { it in "<>|?" }) return ""
    val name = rel.replace(Regex("(?::|#L)\\d+(?:[-:]L?\\d+)?$", RegexOption.IGNORE_CASE), "")
    if (!RE_DELIVERY.containsMatchIn(name) || baseDir.isBlank()) return ""
    val root = baseDir.replace("\\", "/")
    val drive = Regex("^(?:[a-z]:|~)(?=/)", RegexOption.IGNORE_CASE).find(root)?.value.orEmpty()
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
/** Ligne de verdict (comme la page, 22/11) : un paragraphe qui commence par l'un de ces signes recoit une teinte douce */
private val HL = listOf("✅" to 1, "✔" to 1, "⚠" to 2, "⏳" to 4, "⛔" to 3, "❌" to 3, "🚫" to 3, "💡" to 4, "ℹ" to 4)
private fun hlOf(t: CharSequence): Int { val x = t.trimStart(); for ((e, k) in HL) if (x.startsWith(e)) return k; return 0 }
private fun link(url: String) = androidx.compose.ui.text.LinkAnnotation.Url(url, androidx.compose.ui.text.TextLinkStyles(SpanStyle(color = Kc.clay, textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline)))
private fun cleanFilePath(raw: String): String {
    var p = raw.removePrefix("file://").substringBefore('#')
    if (p.matches(Regex("^/[A-Za-z]:/.*"))) p = p.drop(1)
    p = Regex(":\\d+(?:-\\d+)?$").replace(p, "")
    return try { java.net.URLDecoder.decode(p, "UTF-8") } catch (e: Exception) { p }
}
private fun fileLink(path: String, onFile: ((String) -> Unit)?) = androidx.compose.ui.text.LinkAnnotation.Clickable(
    tag = "file",
    styles = androidx.compose.ui.text.TextLinkStyles(SpanStyle(color = Kc.clay, fontWeight = FontWeight.SemiBold, background = Kc.claySoft)),
    linkInteractionListener = { onFile?.invoke(path) }
)

/** Adresse nue qui commence en i (apres un caractere qui n'est ni lettre ni chiffre), ponctuation finale et ** exclues ; sinon null */
private fun urlAt(s: String, i: Int): String? {
    if (s[i] != 'h' || (i > 0 && s[i - 1].isLetterOrDigit()) || !(s.startsWith("http://", i) || s.startsWith("https://", i))) return null
    val u = (RE_URL.find(s.substring(i, minOf(s.length, i + 2100)))?.value ?: "").trimEnd('.', ',', ';', ':', '!', '?', '*', '_', '\u00bb', '\u201d', '\u2019')
    return if (u.length > 10) u else null
}
/** Texte brut (bulle de l’utilisateur, 26/11) : seules les adresses deviennent des liens cliquables, rien d'autre n'est interprete */
fun linkText(s: String): AnnotatedString = buildAnnotatedString {
    var i = 0
    while (i < s.length) { val u = urlAt(s, i); if (u != null) { pushLink(link(u)); append(u); pop(); i += u.length } else { append(s[i]); i++ } }
}

private data class MdLinkTok(val label: String, val target: String, val isFile: Boolean, val isRaw: Boolean = false)
private val RE_STARS = Regex("\\\\\\*|\\*+|\\n")
private fun mdCodeSpans(s: String, codes: MutableList<String>): String {
    val out = StringBuilder()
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

private fun inline(raw: String, onFile: ((String) -> Unit)? = null, baseDir: String = ""): AnnotatedString {
    val codes = ArrayList<String>()
    val links = ArrayList<MdLinkTok>()
    val s = mdCodeSpans(raw, codes)
    val sb = StringBuilder()
    var i = 0
    while (i < s.length) {
        val sub = if (s[i] == '[' || (s[i] == '!' && i + 1 < s.length && s[i + 1] == '[')) s.substring(i, minOf(s.length, i + 2300)) else null
        val mf = if (sub != null) RE_FILELINK.find(sub) else null
        val fp = if (mf != null && !mf.groupValues[2].startsWith("http://", true) && !mf.groupValues[2].startsWith("https://", true)) resolveFilePath(mf.groupValues[2], baseDir) else ""
        val mw = if (sub != null && s[i] == '[' && fp.isEmpty()) RE_MDLINK.find(sub) else null
        val u = if (mf == null && mw == null) urlAt(s, i) else null
        when {
            fp.isNotEmpty() && mf != null -> {
                val lbl = mf.groupValues[1].trim().ifBlank { fp.substringAfterLast('/').substringAfterLast('\\') }
                links.add(MdLinkTok(lbl, fp, true, false))
                sb.append("\u0001").append(links.size - 1).append("\u0001")
                i += mf.value.length
            }
            mw != null -> {
                links.add(MdLinkTok(mw.groupValues[1], mw.groupValues[2], false, false))
                sb.append("\u0001").append(links.size - 1).append("\u0001")
                i += mw.value.length
            }
            u != null -> {
                links.add(MdLinkTok(u, u, false, true))
                sb.append("\u0001").append(links.size - 1).append("\u0001")
                i += u.length
            }
            else -> { sb.append(s[i]); i++ }
        }
    }
    fun formatInlineTokens(src: String): String {
        var r = mdStars(src)
        r = Regex("__([^_\\n]+)__").replace(r) { "\u0002B\u0002${it.groupValues[1]}\u0002/B\u0002" }
        r = Regex("~~([^~\\n]+)~~").replace(r) { "\u0002S\u0002${it.groupValues[1]}\u0002/S\u0002" }
        return r
    }
    fun AnnotatedString.Builder.emitStyled(t: String) {
        var j = 0
        while (j < t.length) {
            when (t[j]) {
                '\u0002' -> {
                    val e = t.indexOf('\u0002', j + 1)
                    if (e > j) {
                        when (t.substring(j + 1, e)) {
                            "B" -> pushStyle(SpanStyle(fontWeight = FontWeight.Bold))
                            "I" -> pushStyle(SpanStyle(fontStyle = FontStyle.Italic))
                            "S" -> pushStyle(SpanStyle(textDecoration = TextDecoration.LineThrough))
                            "/B", "/I", "/S" -> pop()
                        }
                        j = e + 1
                    } else { append(t[j]); j++ }
                }
                '\u0000' -> {
                    val e = t.indexOf('\u0000', j + 1)
                    val idx = if (e > j) t.substring(j + 1, e).toIntOrNull() else null
                    if (idx != null && idx in codes.indices) {
                        pushStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = Kc.code))
                        append(codes[idx])
                        pop()
                        j = e + 1
                    } else { append(t[j]); j++ }
                }
                '\u0001' -> {
                    val e = t.indexOf('\u0001', j + 1)
                    val idx = if (e > j) t.substring(j + 1, e).toIntOrNull() else null
                    if (idx != null && idx in links.indices) {
                        val lk = links[idx]
                        if (lk.isFile) {
                            if (onFile != null) { pushLink(fileLink(lk.target, onFile)); append(" 📄 "); emitStyled(formatInlineTokens(lk.label)); append(" "); pop() }
                            else { pushStyle(SpanStyle(color = Kc.clay, fontWeight = FontWeight.SemiBold, background = Kc.claySoft)); append(" 📄 "); emitStyled(formatInlineTokens(lk.label)); append(" "); pop() }
                        } else {
                            pushLink(link(lk.target))
                            if (lk.isRaw) append(lk.label) else emitStyled(formatInlineTokens(lk.label))
                            pop()
                        }
                        j = e + 1
                    } else { append(t[j]); j++ }
                }
                else -> { append(t[j]); j++ }
            }
        }
    }
    return buildAnnotatedString { emitStyled(formatInlineTokens(sb.toString())) }
}

private fun parse(md: String, onFile: ((String) -> Unit)? = null, baseDir: String = ""): List<Blk> {
    val out = ArrayList<Blk>()
    val lines = md.replace("\r", "").split("\n")
    var i = 0
    val para = StringBuilder()
    fun flush() { if (para.isNotEmpty()) { out.add(Blk.P(inline(para.toString().trimEnd(), onFile, baseDir))); para.setLength(0) } }
    while (i < lines.size) {
        val l = lines[i]
        if (l.trimStart().startsWith("```")) {
            flush()
            val lang = l.trimStart().removePrefix("```").trim().lowercase()
            val code = StringBuilder(); i++
            while (i < lines.size && !lines[i].trimStart().startsWith("```")) { code.append(lines[i]).append('\n'); i++ }
            // bloc ```suite : masque (les boutons cliquables suffisent, comme sur la page web)
            if (lang != "suite") out.add(Blk.Code(code.toString().trimEnd(), lang))
            i++; continue
        }
        if (l.trimStart().startsWith("|")) {
            flush(); val rows = ArrayList<List<AnnotatedString>>()
            while (i < lines.size && lines[i].trimStart().startsWith("|")) {
                val cells = lines[i].trim().trim('|').split("|").map { it.trim() }
                if (!cells.all { RE_SEP.matches(it) }) rows.add(cells.map { inline(it, onFile, baseDir) })
                i++
            }
            if (rows.isNotEmpty()) out.add(Blk.Table(rows)); continue
        }
        if (l.trimStart().startsWith(">")) {
            flush(); val q = StringBuilder()
            while (i < lines.size && lines[i].trimStart().startsWith(">")) { q.append(lines[i].trimStart().removePrefix(">").trimStart()).append('\n'); i++ }
            out.add(Blk.Quote(inline(q.toString().trimEnd(), onFile, baseDir))); continue
        }
        val h = RE_H.find(l)
        when {
            h != null -> { flush(); out.add(Blk.P(buildAnnotatedString { pushStyle(SpanStyle(fontWeight = FontWeight.Bold, fontSize = (19 - h.groupValues[1].length).sp)); append(inline(h.groupValues[2], onFile, baseDir)); pop() })) }
            RE_LI.containsMatchIn(l) -> { para.append("  • ").append(l.replaceFirst(RE_LI, "")).append('\n') }
            l.isBlank() -> flush()
            l.trim() == "---" -> { flush(); out.add(Blk.Hr) }
            else -> para.append(l).append('\n')
        }
        i++
    }
    flush()
    return out
}

@Composable
fun Markdown(md: String, size: Int, modifier: Modifier = Modifier, baseDir: String = "", onFile: ((String) -> Unit)? = null) {
    val blocks = remember(md, onFile, baseDir) { parse(md, onFile, baseDir) }
    val style = TextStyle(fontSize = size.sp, lineHeight = (size * 1.42).sp, color = Kc.ink, textDirection = TextDirection.Content)
    SelectionContainer(modifier) {
        Column {
            for (b in blocks) when (b) {
                is Blk.Hr -> Box(Modifier.fillMaxWidth().padding(vertical = 8.dp).height(1.dp).background(Kc.line))
                is Blk.P -> {
                    val hl = hlOf(b.t)
                    if (hl == 0) Text(b.t, style = style.copy(textDirection = dirOf(b.t)), modifier = Modifier.padding(vertical = 4.dp))
                    else { val c = when (hl) { 1 -> Kc.ok; 2 -> Kc.warn; 3 -> Kc.err; else -> Kc.sonnet }
                        Text(b.t, style = style.copy(textDirection = dirOf(b.t)), modifier = Modifier.padding(vertical = 3.dp).fillMaxWidth().background(c.copy(alpha = 0.10f), RoundedCornerShape(10.dp)).border(1.dp, c.copy(alpha = 0.24f), RoundedCornerShape(10.dp)).padding(horizontal = 10.dp, vertical = 7.dp)) }
                }
                // 08/12 + 13/12 : bloc ```draft et blocs de code avec en-tete discret + bouton Copier en 1 clic
                is Blk.Code -> {
                    val ctx = LocalContext.current
                    @Composable fun CopyChip(raw: String) = DisableSelection {
                        Text("Copier", fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, color = Kc.mute,
                            modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(Kc.card).border(1.dp, Kc.line, RoundedCornerShape(6.dp))
                                .clickable {
                                    val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                    cm.setPrimaryClip(ClipData.newPlainText("KloniDesk", raw))
                                    Toast.makeText(ctx, "Copié", Toast.LENGTH_SHORT).show()
                                }.padding(horizontal = 8.dp, vertical = 2.dp))
                    }
                    if (b.lang == "draft") {
                        Column(Modifier.padding(vertical = 4.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Kc.card).border(1.dp, Kc.clay.copy(alpha = 0.35f), RoundedCornerShape(12.dp)).padding(12.dp)) {
                            Row(Modifier.fillMaxWidth().padding(bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text("BROUILLON", fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp, color = Kc.clay, modifier = Modifier.weight(1f))
                                CopyChip(b.t)
                            }
                            Text(b.t, style = style.copy(textDirection = dirOf(b.t)))
                        }
                    } else {
                        val isRtl = dirOf(b.t) == TextDirection.Rtl
                        Column(Modifier.padding(vertical = 4.dp).fillMaxWidth().clip(RoundedCornerShape(11.dp)).background(Kc.code).border(1.dp, Kc.line, RoundedCornerShape(11.dp))) {
                            Row(Modifier.fillMaxWidth().background(Kc.card.copy(alpha = 0.55f)).padding(horizontal = 10.dp, vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text(b.lang.ifBlank { "code" }.uppercase(), fontSize = 9.5.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.8.sp, color = Kc.mute, modifier = Modifier.weight(1f))
                                CopyChip(b.t)
                            }
                            Box(Modifier.fillMaxWidth().height(1.dp).background(Kc.line.copy(alpha = 0.65f)))
                            if (isRtl) Text(b.t, style = style.copy(textDirection = TextDirection.Rtl), modifier = Modifier.fillMaxWidth().padding(10.dp))
                            else Text(b.t, style = style.copy(fontFamily = FontFamily.Monospace, fontSize = (size - 2).sp, textDirection = TextDirection.Ltr),
                                softWrap = false, modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(10.dp))
                        }
                    }
                }
                is Blk.Quote -> Row(Modifier.padding(vertical = 4.dp).height(IntrinsicSize.Min)) {
                    Box(Modifier.width(3.dp).fillMaxHeight().background(Kc.clay, RoundedCornerShape(2.dp)))
                    Text(b.t, style = style.copy(color = Kc.mute, textDirection = dirOf(b.t)), modifier = Modifier.padding(start = 10.dp))
                }
                is Blk.Table -> {
                    // largeur de colonne d'apres le texte le plus long (la table defile de cote si elle est large)
                    val n = b.rows.maxOf { it.size }
                    val w = (0 until n).map { c -> (b.rows.maxOf { r -> r.getOrNull(c)?.length ?: 0 } * (size * 0.62f) + 22f).coerceIn(48f, 260f).dp }
                    Column(Modifier.padding(vertical = 4.dp).horizontalScroll(rememberScrollState()).border(1.dp, Kc.line, RoundedCornerShape(10.dp))) {
                        b.rows.forEachIndexed { ri, r ->
                            Row(Modifier.background(if (ri == 0) Kc.code else androidx.compose.ui.graphics.Color.Transparent)) {
                                for (c in 0 until n) Text(r.getOrNull(c) ?: AnnotatedString(""), style = style.copy(fontSize = (size - 1).sp, fontWeight = if (ri == 0) FontWeight.Bold else FontWeight.Normal),
                                    modifier = Modifier.width(w[c]).padding(horizontal = 9.dp, vertical = 6.dp))
                            }
                            if (ri < b.rows.size - 1) Box(Modifier.height(1.dp).width(w.fold(0.dp) { a, x -> a + x }).background(Kc.line))
                        }
                    }
                }
            }
        }
    }
}
