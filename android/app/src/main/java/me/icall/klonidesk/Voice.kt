package me.icall.klonidesk

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Base64
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/**
 * Dictee par le SERVEUR (le meme STT que la page : voice_stream de Claude, compte du serveur) : marche sur un telephone
 * sans aucun service de dictee (F21 Pro). Micro en PCM 16 bits 16 kHz mono.
 * - L'enregistrement ne depend PAS du reseau : il remplit une file ; un envoyeur vide la file l'un apres l'autre.
 * - 08/12 : fin de dictee RAPIDE : le flux SSE deja ouvert recoit « end » directement (plus de 2e connexion ni 12 s d'attente),
 *   avec un plafond court (2 s) puis repli immediat sur le texte deja recu.
 */
class Voice(private val scope: CoroutineScope, private val onText: (String, Boolean) -> Unit, private val onError: (String) -> Unit, private val onState: (String) -> Unit = {}) {
    @Volatile private var running = false
    @Volatile private var cancelled = false
    @Volatile private var last = ""
    private var live: Job? = null
    val active get() = running

    private fun parse(d: String): JSONObject? = try { JSONObject(d) } catch (e: Exception) { null }

    @SuppressLint("MissingPermission") // permission demandee par l'ecran avant start()
    fun start() {
        if (running) return
        running = true; cancelled = false; last = ""
        scope.launch(Dispatchers.IO) {
            var rec: AudioRecord? = null
            try {
                withContext(Dispatchers.Main) { onState("Connexion…") }
                val v = Net.post("/api/voice/start", JSONObject().put("lang", "fr")).optString("vid")
                if (v.isEmpty()) throw Exception("pas de dictée")
                val endDef = CompletableDeferred<String?>()
                // flux SSE unique : texte en direct + evenement « end » des la fin de transcription (zero reconnexion)
                live = scope.launch(Dispatchers.IO) {
                    try { Net.sse("/api/voice/events?vid=$v") { d -> val o = parse(d) ?: return@sse
                        when (o.optString("type")) {
                            "text" -> { last = o.optString("text"); if (!cancelled) withContext(Dispatchers.Main) { onText(last, false) } }
                            "end" -> { val fin = o.optString("text"); if (fin.isNotBlank()) last = fin; endDef.complete(fin.ifBlank { last }); throw kotlinx.coroutines.CancellationException("fin") }
                            "error" -> { endDef.complete(null); if (!cancelled) withContext(Dispatchers.Main) { onError(o.optString("text")) } }
                        } } } catch (e: Exception) { } finally { if (!endDef.isCompleted) endDef.complete(null) }
                }
                // envoyeur : vide la file dans l'ordre, regroupe ce qui s'est accumule pendant un envoi lent
                val q = Channel<ByteArray>(Channel.UNLIMITED)
                val sender = scope.launch(Dispatchers.IO) {
                    val acc = ByteArrayOutputStream()
                    for (first in q) {
                        acc.reset(); acc.write(first)
                        while (true) { val more = q.tryReceive().getOrNull() ?: break; acc.write(more) }
                        if (!cancelled) try { Net.post("/api/voice/chunk", JSONObject().put("vid", v).put("data", Base64.encodeToString(acc.toByteArray(), Base64.NO_WRAP))) } catch (e: Exception) { }
                    }
                }
                val min = AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
                rec = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, 16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, 64000))
                rec.startRecording()
                withContext(Dispatchers.Main) { onState("Écoute… (appuie sur Envoyer)") }
                val buf = ByteArray(3200) // 0,1 s
                while (running && isActive) { val n = rec.read(buf, 0, buf.size); if (n > 0) q.send(buf.copyOf(n)) }
                try { rec.stop() } catch (e: Exception) { }
                rec.release(); rec = null
                q.close()
                if (cancelled) {
                    sender.cancel(); live?.cancel()
                    try { Net.post("/api/voice/stop", JSONObject().put("vid", v)) } catch (e: Exception) { }
                    withContext(Dispatchers.Main) { onState("") }
                    return@launch
                }
                sender.join() // tout le son est parti
                withContext(Dispatchers.Main) { onState("Envoi…") }
                try { Net.post("/api/voice/stop", JSONObject().put("vid", v)) } catch (e: Exception) { }
                // attente courte sur le flux deja ouvert (2 s max) ; si le flux est deja tombe, on garde le texte deja affiche
                val fin = withTimeoutOrNull(2000) { endDef.await() }
                live?.cancel()
                val t = (fin ?: last).trim()
                withContext(Dispatchers.Main) { onState(""); if (t.isEmpty()) onError("rien entendu") else onText(t, true) }
            } catch (e: Exception) {
                try { rec?.release() } catch (x: Exception) { }
                live?.cancel()
                if (!cancelled) withContext(Dispatchers.Main) { onState(""); onError(e.message ?: "dictée impossible") }
                else withContext(Dispatchers.Main) { onState("") }
            } finally { running = false }
        }
    }

    /** Fin de la dictee : le micro se coupe, le texte final part tout de suite par onText(..., true). */
    fun stop() { running = false }

    /** Annule la dictee en cours sans envoyer le texte. */
    fun cancel() { cancelled = true; running = false; live?.cancel() }
}
