package me.icall.klonidesk

import android.accounts.Account
import android.accounts.AccountManager
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Connexion Google sans navigateur (meme methode que Likta). Le serveur fait verifier le jeton par Google
 * (audience = client web du projet icall, e-mail autorise).
 * 1. CredentialManager : feuille Google native, exige le Play Store.
 * 2. AccountManager : repli pour un telephone avec les services Google mais sans Play Store.
 * ⚠️ Les deux exigent un client OAuth « Android » (me.icall.klonidesk + SHA-1 de la cle) dans le MEME projet que le client web.
 */
object GoogleAuth {
    fun hasPlayStore(context: Context): Boolean = try {
        context.packageManager.getPackageInfo("com.android.vending", 0); true
    } catch (e: PackageManager.NameNotFoundException) { false }

    suspend fun credentialManagerIdToken(activity: Activity): String {
        val option = GetGoogleIdOption.Builder()
            .setServerClientId(BuildConfig.GOOGLE_WEB_CLIENT_ID)
            .setFilterByAuthorizedAccounts(false)
            .setAutoSelectEnabled(true)
            .build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        val cred = CredentialManager.create(activity).getCredential(activity, request).credential
        if (cred is CustomCredential && cred.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
            return GoogleIdTokenCredential.createFrom(cred.data).idToken
        }
        error("type " + cred.type)
    }

    fun chooseAccountIntent(): Intent =
        AccountManager.newChooseAccountIntent(null, null, arrayOf("com.google"), null, null, null, null)

    fun accountFromResult(data: Intent?): Account? =
        data?.getStringExtra(AccountManager.KEY_ACCOUNT_NAME)?.let { Account(it, "com.google") }

    suspend fun accountIdToken(activity: Activity, account: Account): String = withContext(Dispatchers.IO) {
        val am = AccountManager.get(activity)
        val b = am.getAuthToken(account, "audience:server:client_id:" + BuildConfig.GOOGLE_WEB_CLIENT_ID, null, activity, null, null).result
        val tok = b.getString(AccountManager.KEY_AUTHTOKEN) ?: error("pas de jeton")
        am.invalidateAuthToken("com.google", tok) // un jeton d'identite expire : jamais en cache
        tok
    }

    fun deviceName(): String = (Build.MANUFACTURER + " " + Build.MODEL).trim().take(60)
}
