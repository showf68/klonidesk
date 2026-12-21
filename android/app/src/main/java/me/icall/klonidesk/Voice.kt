package me.icall.klonidesk

import android.annotation.SuppressLint
import android.media.AudioFormat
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

/**
 * Dictee PERSISTANTE par le SERVEUR (13/12 : meme principe que 20-dictee-stt-de-claude.js sur le site).
 * - Vit au niveau de l'application (`VoiceHub`, scope propre) : changer de session, aller dans Mails, Infos ou Accueil
 *   NE coupe JAMAIS le micro ; le texte continue de s'ecrire dans le brouillon de la session d'origine.
 * - Reouverture automatique du flux STT si le serveur ou la connexion coupe au bout de ~5 min (l'audio reste en memoire).
 * - Arret + envoi possible depuis n'importe quel ecran (bandeau flottant dans Home.kt).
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

    const val DRAFT_SID = "__draft__"
    val isDraftDictating: Boolean get() = dictating && activeSid == DRAFT_SID
    @Volatile private var draftSink: ((String) -> Unit)? = null

    fun startDraft(base: String, onText: (String) -> Unit) {
        draftSink = onText
        start(DRAFT_SID, "Brouillon", base)
    }

    @Volatile private var running = false
    @Volatile private var cancelled = false
    @Volatile private var keepManualOnCancel = false
    @Volatile private var sendOnEnd = false
    @Volatile private var sendQueueOnEnd = false
    @Volatile private var currentVid: String? = null
    @Volatile private var accumBase = ""
    @Volatile private var currentSegment = ""
    @Volatile private var runGen = 0L
    private var mainJob: Job? = null
    private var liveJob: Job? = null

    private fun parse(d: String): JSONObject? = try { JSONObject(d) } catch (e: Exception) { null }
    private fun joinText(a: String, b: String): String {
        val aa = a.trimEnd(); val bb = b.trim()
        return when {
            aa.isEmpty() -> bb
            bb.isEmpty() -> aa
            else -> "$aa $bb"
        }
    }

    /** Si l'utilisateur edite manuellement la saisie pendant la dictee sur la meme session : annule la dictee en gardant son texte (20/12). */
    fun syncManualEdit(sid: String, newText: String) {
        if (activeSid != sid || !dictating) return
        liveText = newText
        accumBase = newText
        currentSegment = ""
        keepManualOnCancel = true
        cancelled = true
        sendOnEnd = false
        running = false
        dictating = false
        finishing = false
        stateText = ""
    }

    @SuppressLint("MissingPermission") // permission demandee par ChatScreen avant start()
    fun start(sid: String, title: String, base: String) {
        if (running) {
            if (activeSid == sid) return
            stopAndKeep()
        }
        running = true
        cancelled = false
        keepManualOnCancel = false
        sendOnEnd = false
        sendQueueOnEnd = false
        currentVid = null
        accumBase = base
        currentSegment = ""

        activeSid = sid
        activeTitle = title.ifBlank { "Session" }
        baseText = base
        liveText = base
        dictating = true
        finishing = false
        stateText = "Connexion…"

        val myGen = ++runGen
        mainJob?.cancel()
        mainJob = scope.launch(Dispatchers.IO) {
            var rec: AudioRecord? = null
            val q = Channel<ByteArray>(Channel.UNLIMITED)
            var sender: Job? = null
            try {
                // Demarrer l'enregistrement micro tout de suite : l'audio s'accumule dans `q` pendant la connexion ou une reconnexion
                val min = AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
                rec = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, 16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, 64000))
                rec.startRecording()

                // Envoyeur : vide la file dans l'ordre vers le flux STT courant (attend si reconnexion en cours)
                sender = scope.launch(Dispatchers.IO) {
                    val acc = ByteArrayOutputStream()
                    for (first in q) {
                        acc.reset(); acc.write(first)
                        while (true) { val more = q.tryReceive().getOrNull() ?: break; acc.write(more) }
                        var tries = 0
                        while (currentVid == null && !cancelled && running && tries < 80) { delay(100); tries++ }
                        val vid = currentVid ?: continue
                        if (!cancelled) {
                            try {
                                Net.post("/api/voice/chunk", JSONObject().put("vid", vid).put("data", Base64.encodeToString(acc.toByteArray(), Base64.NO_WRAP)))
                            } catch (e: Exception) { /* flux peut se rouvrir */ }
                        }
                    }
                }

                // Boucle de lecture micro dans une coroutine dediee pour ne jamais bloquer la gestion SSE / reconnexion
                val recRef = rec
                val reader = scope.launch(Dispatchers.IO) {
                    val buf = ByteArray(3200) // 0,1 s
                    while (running && isActive) {
                        val n = recRef.read(buf, 0, buf.size)
                        if (n > 0) q.send(buf.copyOf(n))
                    }
                }

                // Boucle de flux SSE : reouvre automatiquement si le flux serveur coupe pendant qu'on parle encore
                var fails = 0
                var lastEndDef: CompletableDeferred<String?>? = null
                while (running && !cancelled && isActive) {
                    val t0 = System.currentTimeMillis()
                    val v = try { Net.post("/api/voice/start", JSONObject().put("lang", "fr")).optString("vid") } catch (e: Exception) { "" }
                    if (v.isEmpty()) {
                        fails++
                        if (fails >= 5) throw Exception("dictée indisponible")
                        withContext(Dispatchers.Main) { stateText = "Reconnexion…" }
                        delay(1500)
                        continue
                    }
                    currentVid = v
                    currentSegment = ""
                    val endDef = CompletableDeferred<String?>()
                    lastEndDef = endDef
                    withContext(Dispatchers.Main) { stateText = "Écoute…" }

                    liveJob?.cancel()
                    liveJob = scope.launch(Dispatchers.IO) {
                        try {
                            Net.sse("/api/voice/events?vid=$v") { d ->
                                val o = parse(d) ?: return@sse
                                when (o.optString("type")) {
                                    "text" -> {
                                        currentSegment = o.optString("text")
                                        val full = joinText(accumBase, currentSegment)
                                        if (!cancelled) withContext(Dispatchers.Main) {
                                            liveText = full
                                            if (sid == DRAFT_SID) draftSink?.invoke(full) else Store.setDraft(sid, full)
                                        }
                                    }
                                    "end" -> {
                                        val fin = o.optString("text")
                                        if (fin.isNotBlank()) currentSegment = fin
                                        endDef.complete(currentSegment)
                                        throw kotlinx.coroutines.CancellationException("fin")
                                    }
                                    "error" -> {
                                        endDef.complete(null)
                                        if (!cancelled && !running) withContext(Dispatchers.Main) {
                                            errorEvent = System.currentTimeMillis() to o.optString("text")
                                        }
                                    }
                                }
                            }
                        } catch (e: Exception) { /* fin normale ou coupure */ }
                        finally { if (!endDef.isCompleted) endDef.complete(null) }
                    }

                    // Attend la fin du flux SSE (soit coupure 5 min, soit arret demande par l'utilisateur)
                    while (running && !cancelled && !endDef.isCompleted && isActive) delay(150)

                    if (running && !cancelled) {
                        // Flux coupe pendant qu'on dicte encore -> fige le texte acquis et rouvre un nouveau flux
                        currentVid = null
                        val merged = joinText(accumBase, currentSegment)
                        accumBase = merged
                        currentSegment = ""
                        withContext(Dispatchers.Main) {
                            liveText = merged
                            if (sid == DRAFT_SID) draftSink?.invoke(merged) else Store.setDraft(sid, merged)
                        }
                        if (System.currentTimeMillis() - t0 > 60_000) fails = 0 else fails++
                        if (fails >= 6) throw Exception("dictée interrompue")
                        withContext(Dispatchers.Main) { stateText = "Reconnexion…" }
                        delay(1200)
                    } else {
                        break
                    }
                }

                // Arret du micro + vidage de la fin de l'audio
                reader.join()
                try { rec.stop() } catch (e: Exception) { }
                rec.release(); rec = null
                q.close()

                val vidFinal = currentVid
                if (cancelled) {
                    sender.cancel(); liveJob?.cancel()
                    if (vidFinal != null) try { Net.post("/api/voice/stop", JSONObject().put("vid", vidFinal)) } catch (e: Exception) { }
                    val keepText = if (keepManualOnCancel) accumBase else baseText
                    withContext(Dispatchers.Main) {
                        if (sid == DRAFT_SID) { draftSink?.invoke(keepText); draftSink = null } else Store.setDraft(sid, keepText)
                        liveText = keepText
                        dictating = false; finishing = false; stateText = ""; activeSid = null
                    }
                    return@launch
                }

                sender.join()
                withContext(Dispatchers.Main) { stateText = if (sendOnEnd) "Envoi…" else "Finalisation…" }
                if (vidFinal != null) try { Net.post("/api/voice/stop", JSONObject().put("vid", vidFinal)) } catch (e: Exception) { }
                val finSeg = lastEndDef?.let { withTimeoutOrNull(2500) { it.await() } }
                liveJob?.cancel()

                val finalText = joinText(accumBase, (finSeg ?: currentSegment).trim())
                val shouldSend = sendOnEnd && sid != DRAFT_SID
                val queueFlag = sendQueueOnEnd
                withContext(Dispatchers.Main) {
                    liveText = finalText
                    if (sid == DRAFT_SID) { draftSink?.invoke(finalText); draftSink = null } else Store.setDraft(sid, finalText)
                    dictating = false
                    finishing = false
                    stateText = ""
                    activeSid = null
                    finalTick++
                }
                if (finalText.isBlank()) {
                    withContext(Dispatchers.Main) { errorEvent = System.currentTimeMillis() to "rien entendu" }
                } else if (shouldSend) {
                    try {
                        val sInfo = Sessions.list.value.firstOrNull { it.id == sid }
                        val canInject = sInfo?.agy == true
                        val chat = Chats.get(sid)
                        val forceInterrupt = !queueFlag && chat.working && sInfo?.opencode == true
                        val qMode = (queueFlag && !canInject) || forceInterrupt
                        val loc = if (!qMode && !(chat.working && sInfo?.opencode == true)) {
                            withContext(Dispatchers.Main) { chat.echoUser(finalText, 0) }
                        } else ""
                        try {
                            val r = chat.send(finalText, qMode)
                            if (forceInterrupt) Sessions.op("/api/queue", sid, JSONObject().put("op", "now"))
                            withContext(Dispatchers.Main) {
                                Store.addSentPrompt(finalText)
                                Store.setDraft(sid, "")
                                liveText = ""
                                finalTick++ // 14/12 : le champ de saisie relit le brouillon (vide) sinon le texte envoye y reste
                                sentEvent = System.currentTimeMillis() to (if (!forceInterrupt && r.optInt("queued") > 0) "Mis en attente ($activeTitle)" else "Envoyé à $activeTitle")
                            }
                        } catch (e: Exception) {
                            if (loc.isNotEmpty()) withContext(Dispatchers.Main) { chat.removeLocal(loc) }
                            withContext(Dispatchers.Main) { errorEvent = System.currentTimeMillis() to (e.message ?: "envoi impossible") }
                        }
                    } catch (e: Exception) {
                        withContext(Dispatchers.Main) { errorEvent = System.currentTimeMillis() to (e.message ?: "envoi impossible") }
                    }
                }
            } catch (e: Exception) {
                try { rec?.release() } catch (x: Exception) { }
                q.close()
                sender?.cancel()
                liveJob?.cancel()
                if (!cancelled) withContext(Dispatchers.Main) {
                    if (sid == DRAFT_SID) draftSink = null
                    dictating = false; finishing = false; stateText = ""; activeSid = null
                    errorEvent = System.currentTimeMillis() to (e.message ?: "dictée impossible")
                } else withContext(Dispatchers.Main) {
                    if (sid == DRAFT_SID) draftSink = null
                    dictating = false; finishing = false; stateText = ""; activeSid = null
                }
            } finally {
                if (runGen == myGen) {
                    running = false
                    currentVid = null
                }
            }
        }
    }

    /** Arrete le micro et garde le texte dans le brouillon de la session d'origine. */
    fun stopAndKeep() {
        if (!running && !dictating) return
        sendOnEnd = false
        running = false
        dictating = false
        finishing = true
        stateText = "Finalisation…"
    }

    /** Arrete le micro, attend les derniers mots (~2 s max), puis envoie le message a la session d'origine. */
    fun stopAndSend(queueIfBusy: Boolean) {
        if (!running && !dictating) return
        sendOnEnd = true
        sendQueueOnEnd = queueIfBusy
        running = false
        dictating = false
        finishing = true
        stateText = "Envoi…"
    }

    /** Annule la dictee en cours et remet le brouillon d'origine. */
    fun cancel() {
        keepManualOnCancel = false
        cancelled = true
        sendOnEnd = false
        running = false
        dictating = false
        finishing = false
        stateText = ""
        liveJob?.cancel()
    }
}
