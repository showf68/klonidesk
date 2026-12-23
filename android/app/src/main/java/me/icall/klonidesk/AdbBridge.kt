package me.icall.klonidesk

import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import androidx.core.app.NotificationCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.IOException
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URI
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/** Etat du pont ADB, lu par l'ecran Parametres. */
data class AdbState(
    /** le pont est demande (reglage) et son service tourne */
    val enabled: Boolean = false,
    /** le tunnel vers le serveur est ouvert */
    val connected: Boolean = false,
    /** phrase d'etat, en francais, prete a afficher */
    val detail: String = "",
    /** port du debogage (adbd) trouve sur le telephone, 0 = introuvable */
    val port: Int = 0,
)

/**
 * ADB A DISTANCE (20/11/2026) : le telephone ouvre un WebSocket SORTANT vers le serveur (/api/adb-tunnel, memes deux verrous
 * que le reste de l'appli) et relaie des OCTETS entre ce tunnel et le debogage ADB de CE telephone (127.0.0.1:5555 ou port du
 * debogage sans fil). Cote pi6 : `adb connect 127.0.0.1:15555` (src/28-adb-relais.js). L'appli ne parle pas ADB : l'authentification
 * (cle RSA de pi6, « toujours autoriser ») reste entre pi6 et adbd.
 *
 * Trames binaires : [type:1][canal:2 grand-boutiste][donnees] — 1 OPEN, 2 DATA, 3 CLOSE, 4 PAUSE, 5 RESUME (serveur -> tel).
 * Trame texte (tel -> serveur) : {"hello":{app, model, port, adb, detail}}.
 * Aucune bibliotheque : SSLSocket + trames ecrites a la main (client : trames MASQUEES).
 */
object AdbBridge {
    private val _state = MutableStateFlow(AdbState())
    val state: StateFlow<AdbState> = _state

    private const val T_OPEN = 1
    private const val T_DATA = 2
    private const val T_CLOSE = 3
    private const val T_PAUSE = 4
    private const val T_RESUME = 5
    private val END = ByteArray(0)

    private class Chan(val id: Int) {
        val q = LinkedBlockingQueue<ByteArray>()
        val closed = AtomicBoolean(false)
        @Volatile var sock: Socket? = null
        @Volatile var paused = false
    }

    private val lock = Any()
    private val wlock = Any()
    private val rnd = java.security.SecureRandom()
    private val chans = ConcurrentHashMap<Int, Chan>()
    @Volatile private var running = false
    @Volatile private var thread: Thread? = null
    @Volatile private var current: Socket? = null
    @Volatile private var out: OutputStream? = null
    @Volatile private var nsdPort = 0
    @Volatile private var lastPort = 0
    @Volatile private var lastEnable = 0L
    @Volatile private var appCtx: Context? = null
    private val rootBusy = AtomicBoolean(false)
    @Volatile private var rootFailUntil = 0L
    @Volatile private var rootNote = ""
    private var nsd: NsdManager? = null
    private var nsdListener: NsdManager.DiscoveryListener? = null

    private fun set(connected: Boolean, detail: String) {
        _state.value = AdbState(enabled = running, connected = connected, detail = detail, port = lastPort)
    }

    /** Reglage de l'ecran Parametres : active ou coupe le pont (garde le choix dans Store.adbRemote). */
    fun toggle(c: Context, on: Boolean) { Store.adbRemote = on; sync(c) }

    /** Lance ou arrete le service selon le reglage et la connexion de l'appareil. Sans danger a appeler souvent. */
    fun sync(c: Context) {
        val i = Intent(c, AdbService::class.java)
        if (Store.adbRemote && Store.token != null) {
            try { if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i) else c.startService(i) } catch (e: Exception) { /* demarrage refuse en arriere-plan */ }
        } else {
            c.stopService(i)
            _state.value = AdbState(enabled = false, connected = false, detail = if (Store.adbRemote) "Connecte-toi pour activer" else "Desactive")
        }
    }

    internal fun start(c: Context) {
        val app = c.applicationContext
        appCtx = app
        synchronized(lock) {
            if (running) return
            running = true
            startNsd(app)
            val t = Thread({ loop(app) }, "adb-bridge")
            t.isDaemon = true
            thread = t
            t.start()
        }
        set(false, "Demarrage…")
    }

    internal fun stop() {
        synchronized(lock) {
            running = false
            stopNsd()
            try { current?.close() } catch (e: Exception) { }
            thread?.interrupt(); thread = null
        }
        closeAll(false)
        _state.value = AdbState(enabled = false, connected = false, detail = "Arrete", port = 0)
    }

    // ---------------------------------------------------------------- tunnel

    private fun loop(app: Context) {
        var wait = 1000L
        while (running) {
            if (Store.token == null) { set(false, "Connecte-toi pour activer"); sleepMs(3000); continue }
            var sock: Socket? = null
            var why = ""
            try {
                set(false, "Connexion au serveur…")
                val s = openSocket()
                sock = s; current = s
                val inp = DataInputStream(BufferedInputStream(s.getInputStream(), 65536))
                handshake(s, inp)
                out = BufferedOutputStream(s.getOutputStream(), 32768)
                wait = 1000L
                applyDebug(app)
                sendHello(app)
                val me = s
                val hb = Thread({ while (running && current === me) { sleepMs(if (Store.debugUntil > System.currentTimeMillis()) 15_000L else 60_000L); if (running && current === me) { try { applyDebug(app); sendHello(app) } catch (e: Exception) { } } } }, "adb-hello")
                hb.isDaemon = true; hb.start()
                readFrames(inp)
            } catch (e: Exception) {
                why = e.message ?: e.javaClass.simpleName
            } finally {
                closeAll(false)
                out = null; current = null
                try { sock?.close() } catch (e: Exception) { }
            }
            if (!running) break
            applyDebug(app)
            set(false, "Hors ligne (" + why.take(80) + ") · nouvel essai dans " + (wait / 1000) + " s")
            sleepMs(wait); wait = minOf(wait * 2, 30_000L)
        }
    }

    private fun sleepMs(ms: Long) { try { Thread.sleep(ms) } catch (e: InterruptedException) { /* arret demande : la boucle relit running */ } }

    private fun openSocket(): Socket {
        val u = URI(Store.server)
        val tls = u.scheme != "http"
        val host = u.host ?: throw IOException("serveur illisible")
        val port = if (u.port > 0) u.port else if (tls) 443 else 80
        val plain = Socket()
        plain.connect(InetSocketAddress(host, port), 15_000)
        plain.keepAlive = true; plain.tcpNoDelay = true
        if (!tls) { plain.soTimeout = 70_000; return plain }
        val ssl = (SSLSocketFactory.getDefault() as SSLSocketFactory).createSocket(plain, host, port, true) as SSLSocket
        val p = ssl.sslParameters
        p.endpointIdentificationAlgorithm = "HTTPS" // verification du nom du serveur (pas faite par defaut sur une SSLSocket)
        ssl.sslParameters = p
        ssl.soTimeout = 15_000
        ssl.startHandshake()
        ssl.soTimeout = 70_000 // le serveur bat toutes les 20 s : 70 s sans rien = tunnel mort
        return ssl
    }

    private fun handshake(s: Socket, inp: DataInputStream) {
        val u = URI(Store.server)
        val tls = u.scheme != "http"
        val port = if (u.port > 0) u.port else if (tls) 443 else 80
        val hostHdr = u.host + (if ((tls && port == 443) || (!tls && port == 80)) "" else ":$port")
        val keyBytes = ByteArray(16); rnd.nextBytes(keyBytes)
        val key = android.util.Base64.encodeToString(keyBytes, android.util.Base64.NO_WRAP)
        val sb = StringBuilder()
        sb.append("GET /api/adb-tunnel HTTP/1.1\r\nHost: ").append(hostHdr).append("\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n")
        sb.append("Sec-WebSocket-Key: ").append(key).append("\r\nSec-WebSocket-Version: 13\r\nUser-Agent: KloniDesk-Android\r\n")
        for ((k, v) in Net.authHeaders()) sb.append(k).append(": ").append(v).append("\r\n")
        sb.append("\r\n")
        val o = s.getOutputStream()
        o.write(sb.toString().toByteArray(Charsets.UTF_8)); o.flush()
        val head = StringBuilder()
        while (head.length < 8192 && !head.endsWith("\r\n\r\n")) {
            val b = inp.read()
            if (b < 0) throw IOException("serveur ferme pendant la poignee de main")
            head.append(b.toChar())
        }
        val first = head.lineSequence().firstOrNull() ?: ""
        if (!first.contains(" 101")) throw IOException(if (first.contains(" 401")) "appareil inconnu : reconnecte-toi" else "refuse : " + first.take(40))
    }

    // ---------------------------------------------------------------- trames WebSocket (client)

    private fun sendFrame(op: Int, p: ByteArray) {
        val o = out ?: throw IOException("pas de tunnel")
        synchronized(wlock) {
            val mask = ByteArray(4); rnd.nextBytes(mask)
            val head = ByteArrayOutputStream(14)
            head.write(0x80 or op)
            if (p.size < 126) head.write(0x80 or p.size)
            else if (p.size < 65536) { head.write(0x80 or 126); head.write(p.size shr 8); head.write(p.size and 0xff) }
            else { head.write(0x80 or 127); for (i in 7 downTo 0) head.write(((p.size.toLong() shr (8 * i)) and 0xffL).toInt()) }
            head.write(mask, 0, 4)
            val m = ByteArray(p.size)
            for (i in p.indices) m[i] = (p[i].toInt() xor mask[i and 3].toInt()).toByte()
            o.write(head.toByteArray()); o.write(m); o.flush()
        }
    }

    private fun sendBin(type: Int, ch: Int, data: ByteArray?, len: Int = data?.size ?: 0) {
        val b = ByteArray(3 + len)
        b[0] = type.toByte(); b[1] = (ch shr 8).toByte(); b[2] = (ch and 0xff).toByte()
        if (data != null && len > 0) System.arraycopy(data, 0, b, 3, len)
        sendFrame(2, b)
    }

    private fun sendHello(app: Context) {
        val adbOn = try { Settings.Global.getInt(app.contentResolver, Settings.Global.ADB_ENABLED, 0) == 1 } catch (e: Exception) { false }
        val port = findPort()
        lastPort = port
        val detail = when {
            port == 5555 && Store.debugRootOurs -> "Débogage trouvé (port 5555 · root)"
            port > 0 -> "Débogage trouvé (port $port)"
            rootNote.isNotBlank() -> "Débogage introuvable · $rootNote"
            else -> "Débogage introuvable sur le téléphone"
        }
        val h = JSONObject().put("app", BuildConfig.VERSION_NAME).put("model", Build.MANUFACTURER + " " + Build.MODEL).put("sdk", Build.VERSION.SDK_INT)
            .put("port", port).put("adb", adbOn).put("until", Store.debugUntil).put("detail", detail)
        sendFrame(1, JSONObject().put("hello", h).toString().toByteArray(Charsets.UTF_8))
        set(true, "Tunnel ouvert · " + detail.replaceFirstChar { it.lowercase() })
    }

    private fun readFrames(inp: DataInputStream) {
        var fragOp = 0
        var frag = ByteArrayOutputStream()
        while (running) {
            val b0 = inp.readUnsignedByte(); val b1 = inp.readUnsignedByte()
            val fin = (b0 and 0x80) != 0
            val op = b0 and 0x0f
            var len = (b1 and 0x7f).toLong()
            if (len == 126L) len = inp.readUnsignedShort().toLong() else if (len == 127L) len = inp.readLong()
            val masked = (b1 and 0x80) != 0
            val mask = ByteArray(4)
            if (masked) inp.readFully(mask)
            if (len < 0 || len > 8_000_000L) throw IOException("trame trop grande")
            val pl = ByteArray(len.toInt())
            inp.readFully(pl)
            if (masked) for (i in pl.indices) pl[i] = (pl[i].toInt() xor mask[i and 3].toInt()).toByte()
            when (op) {
                8 -> throw IOException("ferme par le serveur")
                9 -> sendFrame(10, pl)
                10 -> { }
                1, 2, 0 -> {
                    if (op != 0) { fragOp = op; frag = ByteArrayOutputStream() }
                    frag.write(pl, 0, pl.size)
                    if (fin) { if (fragOp == 2) onBinary(frag.toByteArray()) else if (fragOp == 1) onText(String(frag.toByteArray(), Charsets.UTF_8)); frag = ByteArrayOutputStream() }
                }
            }
        }
    }

    // ---------------------------------------------------------------- canaux : un canal = une connexion TCP vers adbd

    private fun onBinary(b: ByteArray) {
        if (b.size < 3) return
        val type = b[0].toInt() and 0xff
        val ch = ((b[1].toInt() and 0xff) shl 8) or (b[2].toInt() and 0xff)
        when (type) {
            T_OPEN -> openChan(ch)
            T_DATA -> { val c = chans[ch]; if (c != null && b.size > 3) c.q.offer(b.copyOfRange(3, b.size)) }
            T_CLOSE -> chans[ch]?.let { close(it, false) }
            T_PAUSE -> chans[ch]?.paused = true
            T_RESUME -> chans[ch]?.paused = false
        }
    }

    private fun openChan(ch: Int) {
        chans[ch]?.let { close(it, false) }
        val c = Chan(ch)
        chans[ch] = c
        val t = Thread({ runChan(c) }, "adb-ch$ch")
        t.isDaemon = true; t.start()
    }

    private fun close(c: Chan, tell: Boolean) {
        if (!c.closed.compareAndSet(false, true)) return
        chans.remove(c.id, c)
        c.q.offer(END)
        try { c.sock?.close() } catch (e: Exception) { }
        if (tell) { try { sendBin(T_CLOSE, c.id, null) } catch (e: Exception) { /* tunnel deja coupe */ } }
    }

    private fun closeAll(tell: Boolean) { for (c in chans.values.toList()) close(c, tell) }

    private fun probe(p: Int): Boolean = try { Socket().use { it.connect(InetSocketAddress("127.0.0.1", p), 300) }; true } catch (e: Exception) { false }

    /** Port du debogage : 5555 (apres `adb tcpip 5555`), sinon celui annonce par mDNS (debogage sans fil), sinon 0. */
    private fun findPort(): Int {
        if (probe(5555)) return 5555
        val n = nsdPort
        if (n > 0 && probe(n)) return n
        return 0
    }

    private fun runChan(c: Chan) {
        val port = findPort()
        val s = Socket()
        try {
            if (port == 0) throw IOException("débogage introuvable")
            s.connect(InetSocketAddress("127.0.0.1", port), 3000)
            s.tcpNoDelay = true
        } catch (e: Exception) {
            try { s.close() } catch (e2: Exception) { }
            lastPort = 0
            close(c, true)
            return
        }
        c.sock = s
        if (c.closed.get()) { try { s.close() } catch (e: Exception) { }; return }
        val reader = Thread({
            val buf = ByteArray(16384)
            try {
                val ins = s.getInputStream()
                while (!c.closed.get()) {
                    while (c.paused && !c.closed.get()) sleepMs(20)
                    val n = ins.read(buf)
                    if (n < 0) break
                    if (n > 0) sendBin(T_DATA, c.id, buf, n)
                }
            } catch (e: Exception) { /* coupure */ } finally { close(c, true) }
        }, "adb-rd${c.id}")
        reader.isDaemon = true; reader.start()
        try {
            val o = s.getOutputStream()
            while (true) {
                val d = c.q.take()
                if (d === END) break
                o.write(d); o.flush()
            }
        } catch (e: Exception) { /* coupure */ } finally { close(c, true) }
    }

    /** Execute une commande via `su -c` avec timeout court (jamais sur le thread principal). */
    private fun runSu(cmd: String, timeoutMs: Long = 5000L): Pair<Boolean, String> {
        var proc: Process? = null
        return try {
            proc = ProcessBuilder("su", "-c", cmd).redirectErrorStream(true).start()
            val p = proc
            val outBuf = StringBuilder()
            val rd = Thread({
                try {
                    p.inputStream.bufferedReader().use { br ->
                        val ch = CharArray(512)
                        while (outBuf.length < 2048) {
                            val n = br.read(ch)
                            if (n < 0) break
                            outBuf.append(ch, 0, n)
                        }
                    }
                } catch (_: Exception) { }
            }, "adb-su-rd")
            rd.isDaemon = true
            rd.start()
            val done = p.waitFor(timeoutMs, java.util.concurrent.TimeUnit.MILLISECONDS)
            if (!done) {
                try { p.destroyForcibly() } catch (_: Exception) { }
                return false to "su expiré (> ${timeoutMs / 1000} s)"
            }
            try { rd.join(300) } catch (_: Exception) { }
            val code = p.exitValue()
            val txt = outBuf.toString().trim().lineSequence().firstOrNull()?.take(90).orEmpty()
            if (code == 0) true to txt
            else false to when {
                code == 13 || code == 126 || code == 255 || txt.contains("denied", true) || txt.contains("permission", true) ->
                    "root refusé par Magisk"
                txt.isNotBlank() -> "su échoué ($code) : $txt"
                else -> "su refusé (code $code)"
            }
        } catch (e: IOException) {
            false to "su introuvable (téléphone non rooté)"
        } catch (e: Exception) {
            false to ("su erreur : " + (e.message ?: e.javaClass.simpleName).take(60))
        } finally {
            try { if (proc?.isAlive == true) proc.destroyForcibly() } catch (_: Exception) { }
        }
    }

    /** Teste l'acces root (declenche aussi la fenetre Magisk la 1re fois depuis Parametres). */
    fun testRoot(onResult: (Boolean, String) -> Unit) {
        val t = Thread({
            rootFailUntil = 0L
            val (ok, msg) = runSu("id", 8000L)
            val granted = ok && msg.contains("uid=0")
            val text = if (granted) {
                rootNote = ""
                "Root OK (uid=0) · prêt pour ADB sans Wi-Fi"
            } else {
                val reason = if (ok) "su n'est pas uid=0 ($msg)" else msg
                rootNote = reason
                reason
            }
            android.os.Handler(android.os.Looper.getMainLooper()).post { onResult(granted, text) }
        }, "adb-root-test")
        t.isDaemon = true
        t.start()
    }

    /** Reinitialise le cooldown root (ex. quand l'utilisateur active l'option dans Parametres). */
    fun resetRootCooldown() {
        rootFailUntil = 0L
        rootNote = ""
    }

    // ---------------------------------------------------------------- debogage : activation et decouverte

    /**
     * Debogage A LA DEMANDE (22/11) : eteint par defaut, donc plus de notification « debogage » permanente.
     * Demande en cours (Store.debugUntil dans le futur) : on l'allume via WRITE_SECURE_SETTINGS (si accorde), puis si le port reste
     * introuvable (ex. 4G sans Wi-Fi, apres reboot) et que l'option root (su) est activee, on ouvre TCP 5555 via su en arriere-plan.
     * Demande finie : on eteint ce que l'appli a ouvert (WRITE_SECURE_SETTINGS et/ou port 5555 via su -> -1).
     */
    private fun applyDebug(app: Context) {
        val now = System.currentTimeMillis()
        if (now - lastEnable < 8_000L) return
        lastEnable = now
        val until = Store.debugUntil
        val hasSecure = try {
            app.checkSelfPermission("android.permission.WRITE_SECURE_SETTINGS") == PackageManager.PERMISSION_GRANTED
        } catch (_: Exception) { false }
        var turnedOn = false
        if (hasSecure) {
            try {
                val cr = app.contentResolver
                val wifi = Build.VERSION.SDK_INT >= 30
                if (until > now) {
                    if (Settings.Global.getInt(cr, Settings.Global.ADB_ENABLED, 0) != 1) { Settings.Global.putInt(cr, Settings.Global.ADB_ENABLED, 1); Store.debugOurs = true; turnedOn = true }
                    if (wifi && Settings.Global.getInt(cr, "adb_wifi_enabled", 0) != 1) { Settings.Global.putInt(cr, "adb_wifi_enabled", 1); Store.debugOurs = true; turnedOn = true }
                    // 08/12 : relancer la decouverte mDNS du port ADB sans fil des qu'on vient d'activer adb_wifi_enabled (ou si port=0)
                    if (turnedOn || findPort() == 0) {
                        val t = Thread({
                            sleepMs(900)
                            if (running) { restartNsd(app); sleepMs(1800); try { sendHello(app) } catch (e: Exception) { } }
                        }, "adb-nsd-refresh")
                        t.isDaemon = true; t.start()
                    }
                } else if (Store.debugOurs) {
                    // Ne jamais couper Settings.Global.ADB_ENABLED (debogage USB) :
                    // couper uniquement l'exposition reseau (ADB Wi-Fi ici, port TCP 5555 plus bas).
                    if (wifi) Settings.Global.putInt(cr, "adb_wifi_enabled", 0)
                }
            } catch (e: Exception) { /* refuse (proprietaire d'appareil, ROM) : repli root possible */ }
        }
        if (until > now) {
            if (Store.adbRoot && findPort() == 0 && System.currentTimeMillis() >= rootFailUntil) {
                if (rootBusy.compareAndSet(false, true)) {
                    val waitFirst = turnedOn
                    val t = Thread({
                        try {
                            if (waitFirst) sleepMs(900)
                            if (Store.debugUntil <= System.currentTimeMillis()) return@Thread
                            if (findPort() > 0) return@Thread
                            val (ok, msg) = runSu("setprop service.adb.tcp.port 5555 && stop adbd && start adbd", 5000L)
                            if (!ok) {
                                rootFailUntil = System.currentTimeMillis() + 120_000L
                                rootNote = msg
                                try { sendHello(app) } catch (_: Exception) { }
                                return@Thread
                            }
                            sleepMs(1000)
                            var p = findPort()
                            if (p != 5555) { sleepMs(700); p = findPort() }
                            if (p == 5555) {
                                Store.debugOurs = true
                                Store.debugRootOurs = true
                                rootNote = ""
                            } else {
                                rootFailUntil = System.currentTimeMillis() + 120_000L
                                rootNote = "port 5555 non ouvert après su"
                            }
                            try { sendHello(app) } catch (_: Exception) { }
                        } finally {
                            rootBusy.set(false)
                        }
                    }, "adb-root-on")
                    t.isDaemon = true; t.start()
                }
            }
        } else {
            val needRootClose = Store.debugRootOurs
            if (needRootClose) {
                Store.debugUntil = 0L
                if (System.currentTimeMillis() >= rootFailUntil && rootBusy.compareAndSet(false, true)) {
                    val t = Thread({
                        try {
                            val (ok, msg) = runSu("setprop service.adb.tcp.port -1 && stop adbd && start adbd", 5000L)
                            sleepMs(700)
                            if (ok || !probe(5555)) {
                                Store.debugRootOurs = false
                                Store.debugOurs = false
                                rootNote = ""
                            } else {
                                rootFailUntil = System.currentTimeMillis() + 60_000L
                                rootNote = "fermeture port 5555 : $msg"
                            }
                            try { sendHello(app) } catch (_: Exception) { }
                        } finally {
                            rootBusy.set(false)
                        }
                    }, "adb-root-off")
                    t.isDaemon = true; t.start()
                }
            } else if (Store.debugOurs) {
                Store.debugOurs = false
                Store.debugUntil = 0L
            }
        }
    }

    /** Allume (minutes) ou eteint le debogage tout de suite. Appele par l'ecran Parametres et par la commande du serveur. */
    fun debug(c: Context, on: Boolean, minutes: Int) {
        val app = c.applicationContext
        Store.debugUntil = if (on) System.currentTimeMillis() + minutes.coerceIn(1, 240) * 60_000L else 0L
        if (on) {
            rootFailUntil = 0L
            rootNote = ""
        } else {
            Store.debugOurs = true // eteindre = on coupe, meme si c'est l'utilisateur qui l'avait allume a la main
        }
        lastEnable = 0L
        val t = Thread({
            if (!on && Store.adbRoot && probe(5555)) Store.debugRootOurs = true
            applyDebug(app)
            try { appCtx?.let { sendHello(it) } } catch (e: Exception) { }
        }, "adb-debug-cmd")
        t.isDaemon = true
        t.start()
    }

    /** Commande texte du serveur : { debug: { on, minutes } } ou { ask: { minutes } } */
    private fun onText(t: String) {
        try {
            val j = JSONObject(t)
            val app = appCtx ?: return
            val a = j.optJSONObject("ask")
            if (a != null) {
                val m = a.optInt("minutes", 60)
                if (Store.autoDebug) debug(app, true, m)
                else Authz.ask(app, AuthzReq("debug", m, 0, "Le serveur demande le débogage", "Autoriser le débogage du téléphone pendant $m minutes (mise à jour, dépannage à distance) ?"))
                return
            }
            val d = j.optJSONObject("debug") ?: return
            val on = d.optBoolean("on", false)
            val m = d.optInt("minutes", 60)
            if (on && !Store.autoDebug) {
                Authz.ask(app, AuthzReq("debug", m, 0, "Le serveur demande le débogage", "Autoriser le débogage du téléphone pendant $m minutes (mise à jour, dépannage à distance) ?"))
                return
            }
            debug(app, on, m)
        } catch (e: Exception) { /* texte illisible */ }
    }

    private fun restartNsd(app: Context) {
        synchronized(lock) {
            if (!running) return
            stopNsd()
            startNsd(app)
        }
    }

    @Suppress("DEPRECATION")
    private fun startNsd(app: Context) {
        try {
            val m = app.getSystemService(Context.NSD_SERVICE) as NsdManager
            val l = object : NsdManager.DiscoveryListener {
                override fun onDiscoveryStarted(serviceType: String?) { }
                override fun onServiceFound(serviceInfo: NsdServiceInfo?) {
                    if (serviceInfo == null) return
                    try {
                        m.resolveService(serviceInfo, object : NsdManager.ResolveListener {
                            override fun onResolveFailed(serviceInfo: NsdServiceInfo?, errorCode: Int) { }
                            override fun onServiceResolved(serviceInfo: NsdServiceInfo?) {
                                val p = serviceInfo?.port ?: 0
                                if (p > 0) {
                                    nsdPort = p
                                    if (p != lastPort) {
                                        val th = Thread({ try { appCtx?.let { sendHello(it) } } catch (e: Exception) { } }, "adb-nsd-hello")
                                        th.isDaemon = true; th.start()
                                    }
                                }
                            }
                        })
                    } catch (e: Exception) { }
                }
                override fun onServiceLost(serviceInfo: NsdServiceInfo?) { nsdPort = 0 }
                override fun onDiscoveryStopped(serviceType: String?) { }
                override fun onStartDiscoveryFailed(serviceType: String?, errorCode: Int) { }
                override fun onStopDiscoveryFailed(serviceType: String?, errorCode: Int) { }
            }
            m.discoverServices("_adb-tls-connect._tcp", NsdManager.PROTOCOL_DNS_SD, l)
            nsd = m; nsdListener = l
        } catch (e: Exception) { /* pas de mDNS : seul 5555 sera essaye */ }
    }

    private fun stopNsd() {
        try { val l = nsdListener; if (l != null) nsd?.stopServiceDiscovery(l) } catch (e: Exception) { }
        nsd = null; nsdListener = null; nsdPort = 0
    }
}

/** Service au premier plan qui porte le tunnel (independant de la veille : le reglage est Store.adbRemote). */
class AdbService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val pi = PendingIntent.getActivity(this, 2, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(this, KloniApp.CH_WATCH)
            .setSmallIcon(R.drawable.ic_notif).setContentTitle("KloniDesk : acces a distance").setContentText("Le serveur peut piloter ce téléphone")
            .setContentIntent(pi).setOngoing(true).setPriority(NotificationCompat.PRIORITY_MIN).build()
        if (Build.VERSION.SDK_INT >= 34) startForeground(2, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(2, n)
        AdbBridge.start(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

    override fun onDestroy() { AdbBridge.stop(); super.onDestroy() }
}
