package me.icall.klonidesk

import android.content.Context
import android.widget.Toast

/**
 * Message d'erreur affiche ET ecrit au journal (ErrLog), sauf l'annulation normale d'une coroutine (l'ecran a ete quitte :
 * « rememberCoroutineScope left the composition », 04/12). ⛔ Ne plus afficher une erreur autrement : elle ne laisserait aucune trace.
 */
fun toastErr(ctx: Context, e: Throwable, prefix: String = "") {
    if (e is kotlinx.coroutines.CancellationException) return
    ErrLog.note("affiché · " + ErrLog.screen + (if (prefix.isBlank()) "" else " · " + prefix.trim(' ', ':', '⛔')), e)
    val m = prefix + (e.message ?: "Erreur")
    Toast.makeText(ctx, m, if (m.length > 40) Toast.LENGTH_LONG else Toast.LENGTH_SHORT).show()
}
