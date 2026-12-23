package me.icall.klonidesk

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.text.Html
import android.widget.RemoteViews

/**
 * Widget d'ecran d'accueil : les sessions qui t'attendent (rouge) ou travaillent (orange), celles qui ont fini, et le
 * quota du compte actif. Rafraichi par la liste des sessions (Sessions.kt) tant que l'appli ou la veille tourne.
 */
class KloniWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
        Store.init(context)
        if (lastQuota.isBlank()) lastQuota = try { NetCache.get("/api/accounts")?.let { Sessions.quotaLine(org.json.JSONObject(it)) }.orEmpty() } catch (e: Exception) { "" } // appli relancee par Android : la derniere copie connue
        render(context, Sessions.list.value, lastQuota)
    }

    companion object {
        @Volatile var lastQuota: String = ""
        private var lastHtml = ""

        fun render(c: Context, list: List<SessionInfo>, quota: String = lastQuota) {
            lastQuota = quota
            val mgr = AppWidgetManager.getInstance(c)
            val ids = mgr.getAppWidgetIds(ComponentName(c, KloniWidget::class.java))
            if (ids.isEmpty()) return
            val esc = { t: String -> t.replace("&", "&amp;").replace("<", "&lt;").take(38) }
            val wait = list.filter { it.status == "waiting" && it.chantier.isEmpty() }
            val work = list.filter { it.busy && it.chantier.isEmpty() }
            val done = list.filter { it.inNow && it.canClose && !it.busy && it.status != "waiting" }
            val lines = (wait.map { "<font color='#B23B3B'>●</font> " + esc(it.title) } +
                work.map { "<font color='#F59E0B'>●</font> " + esc(it.title) } +
                done.map { "<font color='#3F8F5A'>●</font> " + esc(it.title) }).take(5)
            val html = if (lines.isEmpty()) "Rien en cours" else lines.joinToString("<br>")
            val title = "KloniDesk" + (if (wait.isNotEmpty()) "  ·  " + wait.size + " t'attend" + (if (wait.size > 1) "ent" else "") else "")
            if (html + title + quota == lastHtml) return
            lastHtml = html + title + quota
            val v = RemoteViews(c.packageName, R.layout.widget)
            v.setTextViewText(R.id.w_title, title)
            v.setTextViewText(R.id.w_lines, Html.fromHtml(html, Html.FROM_HTML_MODE_LEGACY))
            v.setTextViewText(R.id.w_quota, quota)
            val i = Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (wait.size == 1) i.putExtra("open", wait[0].id)
            v.setOnClickPendingIntent(R.id.w_root, PendingIntent.getActivity(c, 7, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            mgr.updateAppWidget(ids, v)
        }
    }
}
