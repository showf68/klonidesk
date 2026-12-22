package me.icall.klonidesk

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import java.io.File

/** Dictee compressee avant l'envoi (32 kbit/s : 1 min = 240 Ko au lieu de 1,9 Mo), par l'encodeur d'Android. Echec = l'audio brut partira. */
object Aac {
    fun encode(pcm: File, out: File) {
        val tmp = File(out.path + ".tmp"); var c: MediaCodec? = null
        try {
            c = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
            c.configure(MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, 16000, 1).apply {
                setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC); setInteger(MediaFormat.KEY_BIT_RATE, 32000); setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384)
            }, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            c.start()
            val info = MediaCodec.BufferInfo(); var sent = 0L; var eos = false; var idle = 0
            pcm.inputStream().buffered().use { ins -> tmp.outputStream().buffered().use { os ->
                while (true) {
                    if (!eos) { val i = c.dequeueInputBuffer(10_000); if (i >= 0) {
                        val b = c.getInputBuffer(i)!!; val a = ByteArray(minOf(b.capacity(), 8192) / 2 * 2); var n = 0
                        while (n < a.size) { val r = ins.read(a, n, a.size - n); if (r < 0) break; n += r }
                        val us = sent * 1_000_000L / 32000
                        if (n <= 0) { c.queueInputBuffer(i, 0, 0, us, MediaCodec.BUFFER_FLAG_END_OF_STREAM); eos = true } else { b.clear(); b.put(a, 0, n); c.queueInputBuffer(i, 0, n, us, 0); sent += n }
                    } }
                    val o = c.dequeueOutputBuffer(info, 10_000)
                    if (o >= 0) {
                        idle = 0
                        if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) {
                            val a = ByteArray(info.size); c.getOutputBuffer(o)!!.apply { position(info.offset) }.get(a)
                            os.write(adts(a.size + 7)); os.write(a)
                        }
                        c.releaseOutputBuffer(o, false)
                        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
                    } else if (eos && ++idle > 300) throw Exception("encodeur bloque")
                }
            } }
            if (tmp.length() * 400 < pcm.length()) throw Exception("fichier trop court") // un encodeur qui rend presque rien : on ne lui fait pas confiance
            tmp.renameTo(out)
        } catch (e: Exception) { tmp.delete(); out.delete() } finally { try { c?.stop() } catch (e: Exception) { }; try { c?.release() } catch (e: Exception) { } }
    }
    /** en-tete ADTS : AAC-LC, 16 kHz (indice 8), mono */
    private fun adts(len: Int) = byteArrayOf(0xFF.toByte(), 0xF1.toByte(), (1 shl 6 or (8 shl 2)).toByte(), (1 shl 6 or (len shr 11)).toByte(), (len shr 3 and 0xFF).toByte(), (len and 7 shl 5 or 0x1F).toByte(), 0xFC.toByte())
}
