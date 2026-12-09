package me.icall.klonidesk

import android.content.Context
import android.widget.Toast

/** Message d'erreur en toast, sauf l'annulation normale d'une coroutine (l'ecran a ete quitte : « rememberCoroutineScope left the composition », 04/12). */
fun toastErr(ctx: Context, e: Throwable) {
    if (e is kotlinx.coroutines.CancellationException) return
    Toast.makeText(ctx, e.message ?: "Erreur", Toast.LENGTH_SHORT).show()
}
