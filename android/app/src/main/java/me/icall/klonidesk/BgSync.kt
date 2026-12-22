package me.icall.klonidesk

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.net.URLEncoder

/**
 * MISE A JOUR EN ARRIERE-PLAN (22/12, « qu'ils se mettent a jour tout seuls : si j'ouvre les mails sans internet, il s'est deja mis a jour »).
 * Toutes les 15 min environ des qu'il y a du reseau (rythme minimal d'Android, espace par lui quand le telephone dort), appli fermee comprise :
 * mails des boites avec leur contenu, sessions, conversations recentes, comptes, serveurs, taches. Seul ce qui a change est retelecharge.
 */
object BgSync {
    private const val JOB = 7302
    private const val MAIL_THREADS = 30
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var run: Job? = null
    @Volatile var lastAt = 0L
        private set
    /** ordinateur dont la copie date de `lastAt` : en changer relance tout de suite la copie */
    @Volatile private var lastFor = ""
    private fun target() = Store.server + "|" + Store.machineId

    fun schedule(c: Context) {
        try {
            val js = c.getSystemService(JobScheduler::class.java)
            if (js.getPendingJob(JOB) != null) return
            js.schedule(JobInfo.Builder(JOB, ComponentName(c, BgJob::class.java)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setRequiresBatteryNotLow(true)
                .setPersisted(true).setPeriodic(15 * 60_000L, 5 * 60_000L).build())
        } catch (e: Exception) { ErrLog.note("mise à jour en arrière-plan", e) }
    }

    /** appli ouverte ou reseau revenu : tout de suite, mais pas plus d'une fois toutes les 5 min */
    fun soon(delayMs: Long = 3000) {
        if (run?.isActive == true || lastFor == target() && System.currentTimeMillis() - lastAt < 5 * 60_000) return
        run = scope.launch { delay(delayMs); sync() }
    }

    fun boxParam(email: String) = if (email.isBlank()) "" else "&account=" + URLEncoder.encode(email, "UTF-8")
    fun listPath(label: String, email: String, n: Int = 30) = "/api/mails?n=$n&label=" + URLEncoder.encode(label, "UTF-8") + boxParam(email)
    fun threadPath(id: String, email: String) = "/api/mail?html=1&only=last&id=$id" + boxParam(email)

    /** contenu des fils pas encore sur le telephone, ou plus anciens que leur dernier message. `noimg` : aucune image distante, aucun traceur d'ouverture. */
    suspend fun threads(email: String, rows: List<Pair<String, Long>>, max: Int = MAIL_THREADS) {
        for ((id, date) in rows.take(max)) {
            if (!NetState.online.value) return
            val p = threadPath(id, email)
            if (NetCache.at(p) > date + 60_000) continue
            try { Net.get("$p&noimg=1", 20000) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: OfflineException) { return } catch (e: Exception) { /* ce fil-la seulement ; deja au journal */ }
            if (NetState.weak) delay(500)
        }
    }

    suspend fun sync() {
        if (Store.token == null || !NetState.hasNet) return
        lastAt = System.currentTimeMillis(); lastFor = target()
        Outbox.kick(); ErrLog.flush()
        suspend fun warm(path: String) { try { Net.get(path, 25000) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { /* deja au journal */ } }
        // 1. mails de chaque boite : son libelle habituel, et le dernier choisi dans l'appli
        try {
            val b = JSONObject(Net.get("/api/mail/boxes")).optJSONArray("boxes")
            if (b != null) for (i in 0 until b.length()) {
                val o = b.getJSONObject(i); val email = if (i == 0) "" else o.optString("email")
                val own = o.optString("label").ifBlank { "INBOX" }
                for (l in linkedSetOf(own, Store.mailLabel(email).ifBlank { own })) {
                    val a = try { JSONObject(Net.get(listPath(l, email), 30000)).optJSONArray("mails") } catch (e: OfflineException) { return } catch (e: HttpException) { null } ?: continue
                    threads(email, List(a.length()) { a.getJSONObject(it).let { m -> m.optString("id") to m.optLong("date") } })
                }
            }
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: OfflineException) { return } catch (e: Exception) { /* mails non regles sur ce serveur */ }
        // 2. sessions et conversations recentes (appli ouverte : son flux s'en occupe deja)
        if (!Sessions.online.value) Sessions.snapshot()
        Chats.prefetchNow(Sessions.list.value.filter { !it.later })
        // 3. le reste des ecrans
        for (p in listOf("/api/accounts", "/api/order", "/api/taches", "/api/fleet", "/api/costs", "/api/clok/amp", "/api/clok/sessions", "/api/settings", "/api/meta", "/api/sante")) { if (!NetState.online.value || NetState.weak) return; warm(p) }
    }

    fun runJob(done: () -> Unit): Job = scope.launch { try { withTimeoutOrNull(8 * 60_000L) { sync() } } finally { done() } }
}

/** Android reveille l'appli ici, meme fermee. */
class BgJob : JobService() {
    private var job: Job? = null
    override fun onStartJob(p: JobParameters): Boolean { job = BgSync.runJob { try { jobFinished(p, false) } catch (e: Exception) { } }; return true }
    override fun onStopJob(p: JobParameters): Boolean { job?.cancel(); return false }
}
