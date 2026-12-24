package me.icall.klonidesk

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream

/**
 * Dictee PERSISTANTE par le SERVEUR (13/12 : meme principe que 20-dictee-stt-de-claude.js sur le site).
 * - Vit au niveau de l'application (`VoiceHub`, scope propre) : changer de session, aller dans Mails, Infos ou Accueil
 *   NE coupe JAMAIS le micro ; le texte continue de s'ecrire dans le brouillon de la session d'origine.
 * - Reouverture automatique du flux STT si le serveur ou la connexion coupe au bout de ~5 min (l'audio reste en memoire).
 * - Arret + envoi possible depuis n'importe quel ecran (bandeau flottant dans Home.kt).
 * - 22/12 : l'audio est TOUJOURS ecrit sur le telephone en meme temps. Pas de reseau, flux coupe, un seul morceau perdu ou derniers mots
 *   jamais revenus = le direct n'est plus la reference : l'enregistrement entier part dans la file d'attente (Outbox), est transcrit au
 *   retour du reseau, puis envoye ou depose la ou l'on dictait. L'audio ne s'efface qu'une fois le texte revenu.
 */
object VoiceHub {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    var activeSid by mutableStateOf<String?>(null)
        private set
    var activeTitle by mutableStateOf("")
        private set
    var dictating by mutableStateOf(false)
        private set
    var finishing by mutableStateOf(false)
        private set
    var stateText by mutableStateOf("")
        private set
    var liveText by mutableStateOf("")
        private set
    var baseText by mutableStateOf("")
        private set
    var errorEvent by mutableStateOf<Pair<Long, String>?>(null)
        private set
    var sentEvent by mutableStateOf<Pair<Long, String>?>(null)
        private set
    var finalTick by mutableIntStateOf(0)
        private set
    /** texte d'une dictee en attente, arrive pour un champ qui n'est pas une session (consigne de mail, reponse...) */
    var deliverTick by mutableIntStateOf(0)
        private set
    /** la dictee en cours est seulement enregistree (pas de texte en direct) */
    var offline by mutableStateOf(false)
        private set

    /** le micro ne livre rien (24/12, M5S : 3 dictees de suite, 14, 7 et 9 s, parlees dans le vide) : dit tout de suite, plus a la fin */
    var deaf by mutableStateOf("")
        private set
    /** pour le journal d'erreurs : duree et niveau de la derniere prise */
    @Volatile var lastTake = ""
        private set
    // Mesure du 24/12 : le service comprend une voix au pic de 20 (sur 32767). 500 jetait donc, hors ligne, des enregistrements parfaitement lisibles.
    private const val LOW = 500; private const val EMPTY = 40; private const val ZERO = 3
    private fun whyDeaf(rec: AudioRecord): String {
        val am = Outbox.app.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        return when {
            am.mode == AudioManager.MODE_IN_CALL || am.mode == AudioManager.MODE_IN_COMMUNICATION || am.mode == AudioManager.MODE_RINGTONE -> "un appel tient le micro"
            am.isMicrophoneMute -> "le micro est coupé"
            // Android ne refuse pas le micro a une appli qu'il fait taire : il lui livre des zeros
            android.os.Build.VERSION.SDK_INT >= 29 && try { rec.activeRecordingConfiguration?.isClientSilenced == true } catch (e: Exception) { false } -> "une autre appli tient le micro"
            else -> "aucun son du micro"
        }
    }
    private fun nothing(t: Take) { lastTake = "[" + t.ms / 1000 + " s, niveau " + t.peak + "]"; errorEvent = System.currentTimeMillis() to (if (t.deaf.isEmpty()) "rien entendu" else "rien entendu, " + t.deaf) }

    const val DRAFT_SID = "__draft__"
    val isDraftDictating: Boolean get() = dictating && activeSid == DRAFT_SID
    /** champ vise par la dictee de brouillon (« mailnote:<id> », « reply:<id> »...) */
    var draftKey by mutableStateOf("")
        private set
    @Volatile private var draftSink: ((String) -> Unit)? = null

    fun startDraft(key: String, base: String, onText: (String) -> Unit) {
        draftKey = key; draftSink = onText
        start(DRAFT_SID, "Brouillon", base)
    }

    /** Une prise de dictee : tout son etat lui appartient (avant, une 2e dictee lancee pendant la fin de la 1re en partageait les variables). */
    private class Take(@Volatile var sid: String, val title: String, @Volatile var base: String, val key: String, val sink: ((String) -> Unit)?) {
        val id = java.util.UUID.randomUUID().toString().replace("-", "").take(20)
        @Volatile var running = true
        @Volatile var cancelled = false
        @Volatile var send = false
        @Volatile var queue = false
        @Volatile var vid: String? = null
        @Volatile var accum = base
        @Volatile var seg = ""
        /** le direct n'est pas fiable : c'est l'enregistrement qui fait foi */
        @Volatile var clip = false
        @Volatile var bytes = 0L
        @Volatile var peak = 0
        /** duree enregistree au dernier vrai son, et raison du silence */
        @Volatile var heardAt = 0L
        @Volatile var deaf = ""
        @Volatile var typed = false
        val ms: Long get() = bytes / 32
        val field: String get() = if (sid == DRAFT_SID) key else sid
    }
    @Volatile private var cur: Take? = null

    private fun parse(d: String): JSONObject? = try { JSONObject(d) } catch (e: Exception) { null }
    fun joinText(a: String, b: String): String {
        val aa = a.trimEnd(); val bb = b.trim()
        return when {
            aa.isEmpty() -> bb
            bb.isEmpty() -> aa
            else -> "$aa $bb"
        }
    }
    private fun clock(ms: Long): String { val s = ms / 1000; return "${s / 60}:" + (s % 60).toString().padStart(2, '0') }

    private fun put(t: Take, text: String) { if (t.sid == DRAFT_SID) { if (t.key.isNotBlank()) Store.setDraft(t.key, text); t.sink?.invoke(text) } else Store.setDraft(t.sid, text) }
    private fun idle(t: Take) { if (cur === t) { dictating = false; finishing = false; stateText = ""; activeSid = null; offline = false; deaf = ""; cur = null } }

    /** Si l'utilisateur edite manuellement la saisie pendant la dictee sur la meme session : arrete la dictee en gardant son texte (20/12). */
    fun syncManualEdit(sid: String, newText: String) {
        val t = cur ?: return
        if (activeSid != sid || !dictating) return
        liveText = newText
        t.typed = true
        // enregistrement seul (hors ligne) : il n'a pas encore de texte, le jeter perdrait ses mots -> il attendra dans la file
        if (!t.clip) t.cancelled = true
        t.send = false; t.running = false
        idle(t)
    }

    fun retarget(old: String, new: String) = scope.launch { cur?.let { if (it.sid == old) it.sid = new }; if (activeSid == old) activeSid = new }

    @SuppressLint("MissingPermission") // permission demandee par l'ecran avant start()
    fun start(sid: String, title: String, base: String) {
        cur?.let { if (it.running) { if (activeSid == sid && sid != DRAFT_SID) return; stopAndKeep() } }
        val t = Take(sid, title.ifBlank { "Session" }, base, draftKey, if (sid == DRAFT_SID) draftSink else null)
        cur = t
        activeSid = sid; activeTitle = t.title
        baseText = base; liveText = base
        dictating = true; finishing = false; offline = false
        stateText = "Connexion…"
        scope.launch(Dispatchers.IO) { record(t) }
    }

    private suspend fun ui(f: () -> Unit) = withContext(Dispatchers.Main) { f() }

    @SuppressLint("MissingPermission")
    private suspend fun record(t: Take) {
        var rec: AudioRecord? = null
        val pcm = File(Outbox.audioDir, t.id + ".pcm")
        val q = Channel<ByteArray>(Channel.UNLIMITED)
        var sender: Job? = null; var live: Job? = null; var pump: Job? = null
        var lastEnd: CompletableDeferred<String?>? = null
        try {
            // Demarrer l'enregistrement micro tout de suite : l'audio s'accumule pendant la connexion ou une reconnexion
            val min = AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            rec = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, 16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, 64000))
            if (rec.state != AudioRecord.STATE_INITIALIZED) throw Exception("micro occupé par une autre appli")
            rec.startRecording()
            // appli tuee en pleine dictee : ce mot dit a qui l'enregistrement appartient (recoverOrphans)
            try { File(Outbox.audioDir, t.id + ".json").writeText(JSONObject().put("key", t.field).put("title", t.title).toString()) } catch (e: Exception) { }

            val recRef = rec
            val reader = scope.launch(Dispatchers.IO) {
                val buf = ByteArray(3200) // 0,1 s
                var bad = 0
                FileOutputStream(pcm).use { out ->
                    while (t.running && isActive) {
                        val n = recRef.read(buf, 0, buf.size)
                        if (n > 0) {
                            bad = 0
                            out.write(buf, 0, n); t.bytes += n
                            var i = 0; var top = 0; while (i + 1 < n) { val v = Math.abs(((buf[i + 1].toInt() shl 8) or (buf[i].toInt() and 0xFF)).toShort().toInt()); if (v > top) top = v; i += 32 }
                            if (top > t.peak) t.peak = top; if (top > ZERO) t.heardAt = t.bytes / 32
                            if (!t.clip) q.trySend(buf.copyOf(n))
                        } else if (n < 0 && ++bad > 20) { t.running = false; break }
                    }
                }
            }

            fun toClip() { t.clip = true; while (q.tryReceive().isSuccess) { /* l'audio est sur le disque */ } }
            if (!NetState.hasNet) toClip()

            // Envoyeur : vide la file dans l'ordre vers le flux STT courant (attend si reconnexion en cours)
            sender = scope.launch(Dispatchers.IO) {
                val acc = ByteArrayOutputStream()
                for (first in q) {
                    if (t.clip) continue
                    acc.reset(); acc.write(first)
                    while (true) { val more = q.tryReceive().getOrNull() ?: break; acc.write(more) }
                    var tries = 0
                    while (t.vid == null && !t.cancelled && !t.clip && tries < 80) { delay(100); tries++ }
                    val vid = t.vid
                    if (t.cancelled || t.clip) continue
                    if (vid == null) { toClip(); continue }
                    try {
                        Net.postWire("/api/voice/chunk", JSONObject().put("vid", vid).put("data", Base64.encodeToString(acc.toByteArray(), Base64.NO_WRAP)), timeoutMs = 9000)
                    } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; toClip() } // un trou dans l'audio : le direct ne fait plus foi
                }
            }

            pump = scope.launch(Dispatchers.IO) {
                var fails = 0
                while (t.running && !t.cancelled && !t.clip && isActive) {
                    val t0 = System.currentTimeMillis()
                    val v = try { Net.postWire("/api/voice/start", JSONObject().put("lang", "fr"), timeoutMs = 9000).optString("vid") } catch (e: Exception) { "" }
                    if (v.isEmpty()) {
                        if (++fails >= 2 || !NetState.hasNet) { toClip(); break }
                        ui { if (cur === t) stateText = "Reconnexion…" }
                        delay(1000); continue
                    }
                    t.seg = ""
                    val end = CompletableDeferred<String?>(); lastEnd = end
                    t.vid = v
                    ui { if (cur === t && t.running) stateText = "Écoute…" }
                    live?.cancel()
                    live = scope.launch(Dispatchers.IO) {
                        try {
                            Net.sse("/api/voice/events?vid=$v") { d ->
                                val o = parse(d) ?: return@sse
                                when (o.optString("type")) {
                                    "text" -> {
                                        t.seg = o.optString("text")
                                        val full = joinText(t.accum, t.seg)
                                        if (!t.cancelled) ui { if (!t.typed) { if (cur === t) liveText = full; put(t, full) } }
                                    }
                                    "end" -> {
                                        val fin = o.optString("text")
                                        if (fin.isNotBlank()) t.seg = fin
                                        end.complete(t.seg)
                                        throw kotlinx.coroutines.CancellationException("fin")
                                    }
                                    "error" -> { t.clip = true; end.complete(null) }
                                }
                            }
                        } catch (e: Exception) { /* fin normale ou coupure */ }
                        finally { if (!end.isCompleted) end.complete(null) }
                    }
                    while (t.running && !t.cancelled && !t.clip && !end.isCompleted && isActive) delay(150)
                    if (t.running && !t.cancelled && !t.clip) {
                        // Flux ferme pendant qu'on parle encore. Fin annoncee par le serveur (duree maximale) : on fige le texte et on rouvre.
                        // Coupure seche : des mots peuvent manquer -> l'enregistrement fera foi.
                        if (end.await() == null) { toClip(); break }
                        t.vid = null
                        t.accum = joinText(t.accum, t.seg); t.seg = ""
                        if (System.currentTimeMillis() - t0 > 60_000) fails = 0 else if (++fails >= 4) { toClip(); break }
                        ui { if (cur === t) stateText = "Reconnexion…" }
                    }
                }
            }

            while (t.running) {
                val why = if (t.ms - t.heardAt >= 1500) whyDeaf(recRef) else ""
                if (why.isNotEmpty() || t.deaf.isNotEmpty()) {
                    val back = why.isEmpty(); t.deaf = why
                    ui { if (cur === t && t.running) { deaf = why; stateText = if (back) "Écoute…" else "Je n'entends rien" } }
                }
                if (t.clip) ui { if (cur === t && t.running) { offline = true; if (why.isEmpty()) stateText = "J'enregistre " + clock(t.ms) + " · texte plus tard" } }
                delay(if (t.clip) 500 else 150)
            }

            // Arret du micro
            reader.join()
            try { rec.stop() } catch (e: Exception) { }
            rec.release(); rec = null
            q.close()

            if (t.cancelled) {
                sender.cancel(); live?.cancel(); pump.cancel()
                stopRemote(t); erase(t)
                ui { idle(t) }
                return
            }
            // vidage de la fin de l'audio : au-dela de 6 s le reseau ne suit pas, l'enregistrement prend le relais
            if (!t.clip && withTimeoutOrNull(6000) { sender.join(); true } == null) t.clip = true
            var fin: String? = null
            if (!t.clip) {
                val ok = stopRemote(t)
                fin = if (ok) lastEnd?.let { withTimeoutOrNull(5000) { it.await() } } else null
                if (fin == null) t.clip = true
            }
            sender.cancel(); live?.cancel(); pump.cancel()
            if (t.cancelled) { erase(t); ui { idle(t) }; return }

            val text = if (t.clip) "" else joinText(t.accum, fin.orEmpty())
            val mute = t.peak < LOW || t.ms < 500; val empty = t.peak < EMPTY || t.ms < 500
            if (!t.clip && joinText("", text) == joinText("", t.base)) {
                // rien reconnu : silence = on oublie ; de la voix = une 2e chance par l'enregistrement
                if (mute || t.ms < 1500) { erase(t); ui { idle(t); finalTick++; nothing(t) }; return }
                t.clip = true
            }
            if (t.clip && empty) { erase(t); ui { if (!t.typed) { liveText = t.base; put(t, t.base) }; idle(t); finalTick++; nothing(t) }; return }
            if (t.clip) toOutbox(t, pcm) else {
                ui {
                    if (cur === t) liveText = text
                    put(t, text)
                    idle(t); finalTick++
                }
                erase(t)
                if (t.send && t.sid != DRAFT_SID) sendText(t.sid, t.title, text, t.queue, emptyList())
            }
        } catch (e: Exception) {
            try { rec?.release() } catch (x: Exception) { }
            t.running = false; q.close(); sender?.cancel(); live?.cancel(); pump?.cancel()
            // une panne en route ne jette pas ce qui a deja ete dit
            if (!t.cancelled && t.peak >= EMPTY && pcm.length() > 32000) try { toOutbox(t, pcm); return } catch (x: Exception) { }
            ui { idle(t); if (!t.cancelled) errorEvent = System.currentTimeMillis() to (e.message ?: "dictée impossible") }
        }
    }
    private suspend fun stopRemote(t: Take): Boolean { val v = t.vid ?: return false; return try { Net.postWire("/api/voice/stop", JSONObject().put("vid", v), timeoutMs = 8000); true } catch (e: Exception) { false } }
    private fun erase(t: Take) { File(Outbox.audioDir, t.id + ".pcm").delete(); File(Outbox.audioDir, t.id + ".json").delete() }

    /** l'enregistrement entier devient une dictee en attente ; le champ retrouve son texte d'avant (le bout deja lu en direct reste en apercu) */
    private suspend fun toOutbox(t: Take, pcm: File) {
        val seen = joinText(t.accum, t.seg).removePrefix(t.base.trimEnd()).trim()
        val clip = Clip(pcm.path, t.ms, seen.take(400))
        // tape a la main pendant l'enregistrement : c'est ce texte-la qui compte, pas celui d'avant la dictee
        val base = if (t.typed) null else t.base
        if (t.send && t.sid != DRAFT_SID) {
            ui { put(t, ""); if (cur === t) liveText = ""; idle(t); finalTick++ }
            sendText(t.sid, t.title, base.orEmpty(), t.queue, listOf(clip))
        } else {
            Outbox.addDraftClip(t.field, clip, if (t.sid == DRAFT_SID) "" else t.title)
            ui { if (base != null) { if (cur === t) liveText = base; put(t, base) }; idle(t); finalTick++; sentEvent = System.currentTimeMillis() to "Dictée gardée (${clip.label}) : le texte arrive dès que le réseau revient" }
        }
    }

    private suspend fun sendText(sid0: String, title: String, text: String, queueFlag: Boolean, clips: List<Clip>) {
        val sid = Outbox.real(sid0)
        try {
            val info = Sessions.list.value.firstOrNull { it.id == sid }
            val chat = Chats.get(sid)
            val forceInterrupt = !queueFlag && chat.working && info?.opencode == true
            val qMode = (queueFlag && info?.agy != true) || forceInterrupt
            val all = Outbox.takeClips(sid) + clips
            val loc = if (all.isEmpty() && !qMode) withContext(Dispatchers.Main) { chat.echoUser(text, 0) } else ""
            try {
                val r = chat.send(text, qMode, clips = all)
                val off = r.optBoolean("offline")
                if (off && loc.isNotEmpty()) ui { chat.removeLocal(loc) }
                if (forceInterrupt) Sessions.op("/api/queue", sid, JSONObject().put("op", "now"))
                ui {
                    if (text.isNotBlank()) Store.addSentPrompt(text)
                    Store.setDraft(sid, "")
                    liveText = ""
                    finalTick++ // 14/12 : le champ de saisie relit le brouillon (vide) sinon le texte envoye y reste
                    sentEvent = System.currentTimeMillis() to (if (off) "Gardé : partira tout seul vers $title" else if (!forceInterrupt && r.optInt("queued") > 0) "Mis en attente ($title)" else "Envoyé à $title")
                }
            } catch (e: Exception) {
                ui { if (loc.isNotEmpty()) chat.removeLocal(loc); Store.setDraft(sid, text); finalTick++; errorEvent = System.currentTimeMillis() to (e.message ?: "envoi impossible") }
            }
        } catch (e: Exception) {
            ui { errorEvent = System.currentTimeMillis() to (e.message ?: "envoi impossible") }
        }
    }

    // ---- dictees en attente ----
    /** le texte d'une dictee gardee est arrive : a la suite de ce qui est ecrit maintenant dans le champ */
    fun deliver(key: String, text: String) {
        val k = Outbox.real(key)
        synchronized(this) { val c = cur; if (c != null && c.field == k) { c.accum = joinText(c.accum, text); c.base = joinText(c.base, text) }; Store.setDraft(k, joinText(Store.draft(k), text)) }
        scope.launch { finalTick++; deliverTick++ }
    }
    /** appli tuee ou telephone eteint en pleine dictee : l'enregistrement rejoint la file au demarrage suivant */
    fun recoverOrphans() {
        val used = Outbox.ops.value.flatMap { it.clips }.map { File(it.file).name }.toSet()
        for (f in Outbox.audioDir.listFiles().orEmpty()) {
            if (!f.name.endsWith(".pcm") || f.name in used) continue
            val meta = File(f.path.removeSuffix(".pcm") + ".json"); val o = try { JSONObject(meta.readText()) } catch (e: Exception) { null }
            if (o == null || f.length() < 48_000) { f.delete(); meta.delete(); continue }
            Outbox.addDraftClip(o.optString("key"), Clip(f.path, f.length() / 32, quiet = true), o.optString("title"))
        }
    }

    /** Arrete le micro et garde le texte dans le brouillon de la session d'origine. */
    fun stopAndKeep() {
        val t = cur ?: return
        if (!t.running) return
        t.send = false; t.running = false
        dictating = false; finishing = true; stateText = "Finalisation…"
    }

    /** arrete la dictee en cours et attend ses derniers mots (ou sa mise en attente) avant d'utiliser le texte du champ */
    suspend fun settle(maxMs: Long = 14_000) {
        withContext(Dispatchers.Main) { if (dictating) stopAndKeep() }
        withTimeoutOrNull(maxMs) { while (dictating || finishing) delay(80) }
    }

    /** Arrete le micro, attend les derniers mots (~2 s max), puis envoie le message a la session d'origine. */
    fun stopAndSend(queueIfBusy: Boolean) {
        val t = cur ?: return
        if (!t.running) return
        t.send = true; t.queue = queueIfBusy; t.running = false
        dictating = false; finishing = true; stateText = "Envoi…"
    }
}
