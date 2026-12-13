package me.icall.klonidesk

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.PixelCopy
import android.view.View
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.lang.ref.WeakReference
import kotlin.coroutines.resume

/**
 * Pilotage de l'appli a distance (12/12/2026, « tu pourras passer les ecrans et cliquer pour tester ? ») : Klonimus voit et touche
 * SEULEMENT KloniDesk (jamais le reste de l'appareil), sans adb, en Wi-Fi comme en reseau mobile.
 * - Autorise par l'utilisateur, pour une duree limitee (30 min par defaut), bandeau rouge visible pendant tout le pilotage, « Arrêter » a tout moment.
 * - Tant qu'il est autorise ET que l'appli est au premier plan : attente longue des ordres (/api/app/remote-next), resultat renvoye (/api/app/remote-result).
 * - Ordres : shot (capture, fenetres de dialogue comprises), tap x y, swipe x1 y1 x2 y2 ms, back, text "abc" (clavier latin), page n.
 * Coordonnees = pixels de la DERNIERE capture (l'appli la reduit a 1080 px de large au plus et garde l'echelle).
 */
object RemoteCtl {
    val until = MutableStateFlow(0L)
    private var act: WeakReference<Activity>? = null
    private var appCtx: android.content.Context? = null
    private var job: Job? = null
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    @Volatile private var scale = 1f
    /** page demandee par un ordre « page n » (Home.kt l'observe) */
    val page = MutableStateFlow(-99)

    private fun saveUntil(v: Long, c: android.content.Context? = null) {
        val ctx = (c ?: appCtx)?.applicationContext ?: return
        try { ctx.getSharedPreferences("kd_self", 0).edit().putLong("remote_until", v).apply() } catch (e: Exception) { }
    }

    fun active() = until.value > System.currentTimeMillis()

    fun enable(minutes: Int, c: android.content.Context? = null) {
        if (c != null) appCtx = c.applicationContext
        val t = System.currentTimeMillis() + minutes.coerceIn(1, 120) * 60000L
        until.value = t; saveUntil(t, c); loop()
    }
    fun stop() { until.value = 0; saveUntil(0L); job?.cancel(); job = null; scope.launch { try { Net.post("/api/app/remote-off", JSONObject()) } catch (e: Exception) { } } }

    fun resumed(a: Activity) {
        act = WeakReference(a); appCtx = a.applicationContext
        // 13/12 : si le pilotage etait encore actif avant une mise a jour / redemarrage, il reprend tout seul
        if (until.value == 0L) {
            val saved = try { a.applicationContext.getSharedPreferences("kd_self", 0).getLong("remote_until", 0L) } catch (e: Exception) { 0L }
            if (saved > System.currentTimeMillis()) until.value = saved
        }
        loop()
    }
    fun paused(a: Activity) { if (act?.get() === a) act = null }

    private fun loop() {
        if (job?.isActive == true || !active()) return
        job = scope.launch {
            while (isActive && active()) {
                if (act?.get() == null) { delay(1500); continue }
                val o = try { Net.getJson("/api/app/remote-next", 22000) } catch (e: Throwable) { delay(2000); continue }
                val id = o.optString("id"); if (id.isEmpty()) continue
                val res = try { withTimeout(15000) { run(o) } } catch (e: Throwable) { JSONObject().put("ok", false).put("error", e.message ?: e.toString()) }
                try { Net.post("/api/app/remote-result", res.put("id", id)) } catch (e: Throwable) { }
            }
            if (!active()) until.value = 0
        }
    }

    private suspend fun run(o: JSONObject): JSONObject {
        val a = act?.get() ?: return JSONObject().put("ok", false).put("error", "appli pas au premier plan")
        return when (o.optString("type")) {
            "shot" -> shot(a)
            "tap" -> { touch(a, listOf(pt(o, "x", "y")), 60); delay(400); JSONObject().put("ok", true) }
            "swipe" -> { val p1 = pt(o, "x", "y"); val p2 = pt(o, "x2", "y2"); val n = 12; touch(a, (0..n).map { k -> Pair(p1.first + (p2.first - p1.first) * k / n, p1.second + (p2.second - p1.second) * k / n) }, o.optLong("ms", 350)); delay(500); JSONObject().put("ok", true) }
            "back" -> { key(a, KeyEvent.KEYCODE_BACK); delay(400); JSONObject().put("ok", true) }
            "text" -> { text(a, o.optString("text")); delay(300); JSONObject().put("ok", true) }
            "page" -> { page.value = o.optInt("n"); delay(600); JSONObject().put("ok", true) }
            else -> JSONObject().put("ok", false).put("error", "ordre inconnu")
        }
    }

    private fun pt(o: JSONObject, kx: String, ky: String) = Pair(o.optDouble(kx).toFloat() * scale, o.optDouble(ky).toFloat() * scale)

    /** Fenetres de l'appli (activite + dialogues), de la plus basse a la plus haute. WindowManagerGlobal.mViews (comme Espresso) ; repli = l'activite seule. */
    private fun roots(a: Activity): List<View> {
        val base = a.window.decorView
        val all = try {
            val c = Class.forName("android.view.WindowManagerGlobal")
            val g = c.getMethod("getInstance").invoke(null)
            val f = c.getDeclaredField("mViews").apply { isAccessible = true }
            @Suppress("UNCHECKED_CAST") (f.get(g) as List<View>).filter { it.isShown && it.width > 0 && it.windowToken != null }
        } catch (e: Throwable) { emptyList() }
        return if (all.contains(base)) all.subList(all.indexOf(base), all.size).toList() else listOf(base)
    }

    private suspend fun shot(a: Activity): JSONObject {
        val base = a.window.decorView
        val w = base.width; val h = base.height
        if (w <= 0 || h <= 0) return JSONObject().put("ok", false).put("error", "fenetre vide")
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        // fenetre principale : PixelCopy (WebView et surfaces materielles comprises) avec garde 4 s (sinon repli Canvas, evite le gel de la boucle)
        val ok = withTimeoutOrNull(4000) {
            suspendCancellableCoroutine<Boolean> { cont ->
                try { PixelCopy.request(a.window, bmp, { r -> if (cont.isActive) cont.resume(r == PixelCopy.SUCCESS) }, Handler(Looper.getMainLooper())) }
                catch (e: Throwable) { if (cont.isActive) cont.resume(false) }
            }
        } ?: false
        withContext(Dispatchers.Main) {
            val cv = Canvas(bmp)
            if (!ok) base.draw(cv)
            val bl = IntArray(2); base.getLocationOnScreen(bl)
            for (v in roots(a)) if (v !== base) { // dialogues par-dessus, a leur place
                val l = IntArray(2); v.getLocationOnScreen(l)
                cv.save(); cv.translate((l[0] - bl[0]).toFloat(), (l[1] - bl[1]).toFloat()); v.draw(cv); cv.restore()
            }
        }
        val tw = minOf(w, 1080); scale = w.toFloat() / tw
        val out = if (tw < w) Bitmap.createScaledBitmap(bmp, tw, (h / scale).toInt(), true) else bmp
        val bo = ByteArrayOutputStream(); out.compress(Bitmap.CompressFormat.PNG, 100, bo)
        return JSONObject().put("ok", true).put("w", out.width).put("h", out.height).put("png", Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP))
    }

    /** Touche la fenetre la plus haute qui contient le point (coordonnees ecran de l'activite). */
    private suspend fun touch(a: Activity, pts: List<Pair<Float, Float>>, ms: Long) {
        val base = a.window.decorView
        val bl = IntArray(2); withContext(Dispatchers.Main) { base.getLocationOnScreen(bl) }
        val p0 = pts.first()
        val target = withContext(Dispatchers.Main) {
            roots(a).lastOrNull { v -> val l = IntArray(2); v.getLocationOnScreen(l); val x = p0.first + bl[0] - l[0]; val y = p0.second + bl[1] - l[1]; x >= 0 && y >= 0 && x < v.width && y < v.height } ?: base
        }
        val tl = IntArray(2); withContext(Dispatchers.Main) { target.getLocationOnScreen(tl) }
        val dx = bl[0] - tl[0].toFloat(); val dy = bl[1] - tl[1].toFloat()
        val down = SystemClock.uptimeMillis()
        val step = if (pts.size > 1) ms / (pts.size - 1) else ms
        fun ev(action: Int, p: Pair<Float, Float>, t: Long) = MotionEvent.obtain(down, t, action, p.first + dx, p.second + dy, 0).apply { source = android.view.InputDevice.SOURCE_TOUCHSCREEN }
        fun send(action: Int, p: Pair<Float, Float>, t: Long) { val e = ev(action, p, t); try { target.dispatchTouchEvent(e) } finally { e.recycle() } }
        var downSent = false
        try {
            withContext(Dispatchers.Main) { send(MotionEvent.ACTION_DOWN, p0, down) }
            downSent = true
            var t = down
            for (p in pts.drop(1)) { delay(step); t += step; withContext(Dispatchers.Main) { send(MotionEvent.ACTION_MOVE, p, t) } }
            if (pts.size == 1) { delay(ms); t += ms }
            withContext(Dispatchers.Main) { send(MotionEvent.ACTION_UP, pts.last(), t) }
        } catch (e: kotlinx.coroutines.CancellationException) {
            if (downSent) withContext(kotlinx.coroutines.NonCancellable + Dispatchers.Main) { send(MotionEvent.ACTION_CANCEL, pts.last(), SystemClock.uptimeMillis()) }
            throw e
        }
    }

    private suspend fun key(a: Activity, code: Int) = withContext(Dispatchers.Main) {
        val v = roots(a).last(); val t = SystemClock.uptimeMillis()
        v.dispatchKeyEvent(KeyEvent(t, t, KeyEvent.ACTION_DOWN, code, 0)); v.dispatchKeyEvent(KeyEvent(t, t, KeyEvent.ACTION_UP, code, 0))
    }

    private suspend fun text(a: Activity, s: String) = withContext(Dispatchers.Main) {
        val v = roots(a).last()
        val evs = KeyCharacterMap.load(KeyCharacterMap.VIRTUAL_KEYBOARD).getEvents(s.toCharArray()) ?: throw IllegalArgumentException("caracteres non latins : pas encore")
        for (e in evs) v.dispatchKeyEvent(e)
    }
}
