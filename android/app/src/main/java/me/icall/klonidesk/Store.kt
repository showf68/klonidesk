package me.icall.klonidesk

import android.content.Context
import android.content.SharedPreferences

/** Reglages de l'appli (prives a l'appli, sauvegarde Android coupee : allowBackup=false). */
object Store {
    private lateinit var p: SharedPreferences
    private lateinit var gros: SharedPreferences // les collages dans LEUR fichier : Android recrit un fichier de reglages en entier a chaque lettre du brouillon
    /** dossier des conversations gardees sur le telephone (ouverture instantanee d'une session deja vue, 23/11) */
    var chatDir: java.io.File? = null
    fun init(c: Context) {
        p = c.getSharedPreferences("kloni", Context.MODE_PRIVATE); gros = c.getSharedPreferences("collages", Context.MODE_PRIVATE); if (chatDir == null) chatDir = java.io.File(c.filesDir, "chats").apply { mkdirs() }
        textSizeState.intValue = p.getInt("textSize", 14)
        // 1.57 : les versions 1.45 a 1.56 ne connaissaient pas les machines reliees ; on repart du serveur lui-meme, pas d'un vieux choix oublie
        if (!p.getBoolean("machinesV157", false)) p.edit().remove("machineId").remove("machineName").putBoolean("machinesV157", true).apply()
        // 21/12 : theme clair par defaut (comme le site). Migration douce 1 fois si jamais choisi manuellement "dark".
        if (!p.getBoolean("themeLightDefaultV1", false)) {
            val prev = p.getString("theme", "light")
            val next = if (prev == "dark") "dark" else "light"
            p.edit().putString("theme", next).putBoolean("themeLightDefaultV1", true).apply()
            themeState.value = next
        } else {
            themeState.value = p.getString("theme", "light") ?: "light"
        }
        quickModelsState.value = loadQuickModels()
        sentPromptsState.value = loadSentPrompts()
    }
    /** Reglages que l'ecran SUIT en direct (25/11) : changer la taille du texte ou le theme s'applique tout de suite, partout */
    val textSizeState = androidx.compose.runtime.mutableIntStateOf(14)
    val themeState = androidx.compose.runtime.mutableStateOf("light")
    /** Historique persistant des 100 derniers prompts envoyes (13/12 : meme role que kloni.sent sur le site, pour Vol+/- et fleches) */
    val sentPromptsState = androidx.compose.runtime.mutableStateOf<List<String>>(emptyList())
    private fun loadSentPrompts(): List<String> = try {
        val a = org.json.JSONArray(p.getString("sentPrompts", "[]") ?: "[]")
        List(a.length()) { a.optString(it) }.filter { it.isNotBlank() }.takeLast(100)
    } catch (e: Exception) { emptyList() }
    fun addSentPrompt(text: String) {
        val clean = text.trim()
        if (clean.isEmpty() || clean.length > 20_000) return // un collage geant reste lisible dans la discussion ; ici il alourdirait chaque reglage enregistre
        val next = (sentPromptsState.value.filter { it != clean } + clean).takeLast(100)
        sentPromptsState.value = next
        p.edit().putString("sentPrompts", org.json.JSONArray(next).toString()).apply()
    }
    /** Modeles d'acces rapide choisis par l'utilisateur (Sessions + Mails, 08/12 + 20/12 Helium) */
    val DEFAULT_QUICK_MODELS = listOf("fable", "opus", "sonnet", "neon", "helium", "hydrogen")
    val quickModelsState = androidx.compose.runtime.mutableStateOf(DEFAULT_QUICK_MODELS)
    private fun loadQuickModels(): List<String> {
        val raw = p.getString("quickModels", null) ?: return DEFAULT_QUICK_MODELS
        val cleaned = raw.split(',').map { it.trim() }.filter { it.isNotEmpty() }
            .map { if (it == "carbon" || it == "orchestrator") "helium" else it }.distinct()
        return cleaned.ifEmpty { DEFAULT_QUICK_MODELS }
    }
    var quickModels: List<String>
        get() = quickModelsState.value
        set(v) { val clean = v.map { it.trim() }.filter { it.isNotEmpty() }.distinct(); quickModelsState.value = clean; p.edit().putString("quickModels", clean.joinToString(",")).apply() }
    /** Modeles visibles par fournisseur dans le panneau Infos (25/12 : par defaut Google = neon, carbon, helium) */
    val DEFAULT_VISIBLE_GOOGLE = listOf("neon", "carbon", "helium")
    val DEFAULT_VISIBLE_CLAUDE = listOf("fable", "opus", "sonnet", "haiku")
    val DEFAULT_VISIBLE_CODEX = listOf("astra", "sol", "terra", "luna")
    fun visibleModels(provider: String): List<String> {
        val def = when (provider) {
            "google" -> DEFAULT_VISIBLE_GOOGLE
            "claude" -> DEFAULT_VISIBLE_CLAUDE
            "codex" -> DEFAULT_VISIBLE_CODEX
            else -> emptyList()
        }
        val raw = p.getString("visModels.$provider", null) ?: return def
        return raw.split(',').map { it.trim() }.filter { it.isNotEmpty() }.distinct().ifEmpty { def }
    }
    fun setVisibleModels(provider: String, keys: List<String>) {
        p.edit().putString("visModels.$provider", keys.map { it.trim() }.filter { it.isNotEmpty() }.distinct().joinToString(",")).apply()
    }
    /** Modele par defaut pour une nouvelle discussion, par fournisseur */
    fun defaultModel(provider: String): String = p.getString("defModel.$provider", null)?.ifBlank { null } ?: when (provider) {
        "google" -> "neon"
        "claude" -> "opus"
        "codex" -> "sol"
        else -> ""
    }
    fun setDefaultModel(provider: String, key: String) {
        p.edit().putString("defModel.$provider", key.trim()).apply()
    }
    /** Apparence : auto (reglage du telephone), light, dark */
    var theme: String
        get() = themeState.value
        set(v) { themeState.value = v; p.edit().putString("theme", v).apply() }
    /** dernier libelle ouvert dans une boite mail (vide = celui de la boite) : la mise a jour en arriere-plan garde aussi celui-la */
    fun mailLabel(email: String): String = p.getString(if (email.isBlank()) "mailLabel" else "mailLabel." + email.trim().lowercase(), "") ?: ""
    /** Verrou a l'ouverture (25/11) : l'appli pilote des serveurs, on peut exiger le code / l'empreinte du telephone pour l'ouvrir */
    var lock: Boolean
        get() = p.getBoolean("lock", false)
        set(v) { p.edit().putBoolean("lock", v).apply() }

    /** Serveur KloniDesk actif (Cloud ou PC local LAN/Tailscale). Une connexion (jeton d'appareil chiffre) par serveur. */
    var server: String
        // 23/12 : une adresse VIDE vaut « serveur par defaut ». « Ajouter une machine » l'ecrivait vide : au retour, plus de bouton Google, un code demande, meme apres relance.
        get() = p.getString("server", null)?.ifBlank { null } ?: BuildConfig.SERVER_URL
        set(v) { p.edit().putString("server", v.trimEnd('/')).apply() }
    /** Machine locale reliee par pont WebSocket (Option A) sur le serveur Cloud actif ; vide = le serveur lui-meme. */
    var machineId: String
        get() = p.getString("machineId", "") ?: ""
        set(v) { p.edit().putString("machineId", v).apply() }
    var machineName: String
        get() = p.getString("machineName", "") ?: ""
        set(v) { p.edit().putString("machineName", v).apply() }
    /** nom affiche du serveur choisi et liste des autres serveurs (rendue par /api/app/me), JSON [{name,url}] */
    var serverName: String
        get() = p.getString("serverName." + server, null) ?: server.removePrefix("https://").removePrefix("http://").substringBefore('/').ifBlank { "Serveur" }
        set(v) { p.edit().putString("serverName." + server, v).apply() }
    fun activeLabel(): String = if (machineId.isNotBlank() && machineName.isNotBlank()) "$serverName · $machineName" else serverName
    var peers: String
        get() = p.getString("peers", "[]") ?: "[]"
        set(v) { p.edit().putString("peers", v).apply() }
    /** Serveurs appaires directement par l'utilisateur (LAN/Tailscale ou plusieurs Cloud), JSON [{name,url}] */
    var savedServers: String
        get() = p.getString("savedServers", "[]") ?: "[]"
        set(v) { p.edit().putString("savedServers", v).apply() }
    fun addSavedServer(name: String, url: String) {
        val clean = url.trim().trimEnd('/')
        if (clean.isBlank()) return
        val arr = try { org.json.JSONArray(savedServers) } catch (e: Exception) { org.json.JSONArray() }
        val out = org.json.JSONArray()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            if (o.optString("url").trimEnd('/') != clean) out.put(o)
        }
        out.put(org.json.JSONObject().put("name", name.ifBlank { clean.removePrefix("https://").removePrefix("http://") }).put("url", clean))
        savedServers = out.toString()
    }
    private fun k(name: String) = if (server == BuildConfig.SERVER_URL && BuildConfig.SERVER_URL.isNotBlank()) name else "$name@$server"

    /**
     * Jeton d'appareil. Audit du 25/11 : il etait ecrit EN CLAIR dans les preferences. Il est maintenant chiffre par une cle du
     * coffre de cles Android (AES-GCM, la cle ne sort jamais du coffre) et garde en memoire pour ne pas dechiffrer a chaque requete.
     * Passage en douceur : un ancien jeton en clair est chiffre a la 1re lecture puis efface. Coffre indisponible sur un telephone
     * = on reste comme avant (en clair) plutot que de deconnecter.
     */
    private val tokMem = HashMap<String, String?>()
    var token: String?
        get() {
            val key = k("token")
            synchronized(tokMem) { if (tokMem.containsKey(key)) return tokMem[key] }
            var v: String? = p.getString("$key.enc", null)?.let { Vault.open(it) }
            if (v == null) {
                val plain = p.getString(key, null)
                if (plain != null) {
                    v = plain
                    val sealed = Vault.seal(plain)
                    if (sealed != null) p.edit().putString("$key.enc", sealed).remove(key).apply()
                }
            }
            synchronized(tokMem) { tokMem[key] = v }
            return v
        }
        set(v) {
            val key = k("token")
            synchronized(tokMem) { tokMem[key] = v }
            val e = p.edit()
            if (v == null) e.remove(key).remove("$key.enc")
            else {
                val sealed = Vault.seal(v)
                if (sealed != null) e.putString("$key.enc", sealed).remove(key) else e.putString(key, v)
            }
            e.apply()
        }
    var email: String
        get() = p.getString(k("email"), "") ?: ""
        set(v) { p.edit().putString(k("email"), v).apply() }
    /** Veille (notifications) : on par defaut */
    var watch: Boolean
        get() = p.getBoolean("watch", true)
        set(v) { p.edit().putBoolean("watch", v).apply() }
    /** ADB a distance (pont vers le serveur, AdbBridge) : on par defaut, coupe depuis Parametres */
    var adbRemote: Boolean
        get() = p.getBoolean("adbRemote", true)
        set(v) { p.edit().putBoolean("adbRemote", v).apply() }
    /** Debogage automatique a la demande du serveur (08/12) : active par defaut, plus besoin d'aller dans Parametres */
    var autoDebug: Boolean
        get() = p.getBoolean("autoDebug", true)
        set(v) { p.edit().putBoolean("autoDebug", v).apply() }
    /** Debogage ADB demande a distance : fin (ms epoch, 0 = pas demande). Le debogage est ETEINT par defaut (22/11) : c'est l'utilisateur qui l'allume. */
    var debugUntil: Long
        get() = p.getLong("debugUntil", 0L)
        set(v) { p.edit().putLong("debugUntil", v).apply() }
    /** Vrai si C'EST L'APPLI qui a allume le debogage (alors, et seulement alors, elle l'eteint a la fin) */
    var debugOurs: Boolean
        get() = p.getBoolean("debugOurs", false)
        set(v) { p.edit().putBoolean("debugOurs", v).apply() }
    /** Debogage ADB automatique via root (su) sur telephone roote (4G ou apres reboot, sans fenetre) */
    var adbRoot: Boolean
        get() = p.getBoolean("adbRoot", false)
        set(v) { p.edit().putBoolean("adbRoot", v).apply() }
    /** Vrai si C'EST L'APPLI qui a ouvert le port TCP 5555 via su (pour le refermer proprement a phone off / expiration) */
    var debugRootOurs: Boolean
        get() = p.getBoolean("debugRootOurs", false)
        set(v) { p.edit().putBoolean("debugRootOurs", v).apply() }
    /** Taille du texte de la conversation (sp) : ecran du F21 = petit */
    var textSize: Int
        get() = textSizeState.intValue
        set(v) { val x = v.coerceIn(11, 24); textSizeState.intValue = x; p.edit().putInt("textSize", x).apply() }
    /** Derniere session ouverte (rouverte au lancement) */
    var last: String?
        get() = p.getString("last", null)
        set(v) { p.edit().putString("last", v).apply() }
    /** 12/12 : dossier de depart des nouvelles sessions (vide = celui du serveur) */
    var newCwd: String
        get() = p.getString("newCwd." + server, "") ?: ""
        set(v) { p.edit().putString("newCwd." + server, v).apply() }
    /** Brouillon par session (comme la page) */
    fun draft(id: String): String = p.getString("draft.$id", "") ?: ""
    fun setDraft(id: String, v: String) { if (v.isEmpty()) p.edit().remove("draft.$id").apply() else p.edit().putString("draft.$id", v).apply() }
    /** Collages replies de la saisie (24/12) : gardes a part du brouillon, jamais reecrits a chaque lettre */
    fun pastes(id: String): List<String> = try { val a = org.json.JSONArray(gros.getString(id, "[]")); List(a.length()) { a.getString(it) } } catch (e: Exception) { emptyList() }
    fun setPastes(id: String, l: List<String>) { if (l.isEmpty()) gros.edit().remove(id).apply() else gros.edit().putString(id, org.json.JSONArray(l).toString()).apply() }

    /** Dernier message Firebase recu (0 = jamais : la veille reste le canal des notifications) */
    var fcmAt: Long
        get() = p.getLong("fcmAt", 0L)
        set(v) { p.edit().putLong("fcmAt", v).apply() }

    /** Firebase « vivant » = un message recu dans les 8 h (le serveur envoie un battement toutes les 3 h).
     *  Sinon la veille reprend : un economiseur constructeur (DuraSpeed sur le F21) peut jeter les messages en silence. */
    val fcmLive: Boolean
        get() { val t = fcmAt; return t > 0L && System.currentTimeMillis() - t < 8 * 3600_000L }

    /** deconnexion voulue : ce qui a ete lu s'efface du telephone, ce qui attend de partir reste */
    fun wipeCopies() { NetCache.clear(); chatDir?.listFiles()?.forEach { it.delete() } }
    fun logout() { token = null; p.edit().remove(k("email")).remove("fcmAt").apply() }
}

/** Chiffrement par le coffre de cles Android (aucune bibliotheque en plus). Rend null si le coffre ne repond pas. */
private object Vault {
    private const val ALIAS = "kloni.token.v1"
    private const val T = "AES/GCM/NoPadding"
    private fun key(): javax.crypto.SecretKey {
        val ks = java.security.KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? javax.crypto.SecretKey)?.let { return it }
        val g = javax.crypto.KeyGenerator.getInstance(android.security.keystore.KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        g.init(
            android.security.keystore.KeyGenParameterSpec.Builder(ALIAS, android.security.keystore.KeyProperties.PURPOSE_ENCRYPT or android.security.keystore.KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(android.security.keystore.KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(android.security.keystore.KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build()
        )
        return g.generateKey()
    }
    fun seal(v: String): String? = try {
        val c = javax.crypto.Cipher.getInstance(T); c.init(javax.crypto.Cipher.ENCRYPT_MODE, key())
        val iv = c.iv; val ct = c.doFinal(v.toByteArray(Charsets.UTF_8))
        // on relit tout de suite : un coffre qui chiffre sans savoir dechiffrer (vu sur des telephones exotiques) ne doit pas enfermer le jeton
        val out = android.util.Base64.encodeToString(byteArrayOf(iv.size.toByte()) + iv + ct, android.util.Base64.NO_WRAP)
        if (open(out) == v) out else null
    } catch (e: Exception) { null }
    fun open(s: String): String? = try {
        val b = android.util.Base64.decode(s, android.util.Base64.NO_WRAP); val n = b[0].toInt()
        val c = javax.crypto.Cipher.getInstance(T)
        c.init(javax.crypto.Cipher.DECRYPT_MODE, key(), javax.crypto.spec.GCMParameterSpec(128, b, 1, n))
        String(c.doFinal(b, 1 + n, b.size - 1 - n), Charsets.UTF_8)
    } catch (e: Exception) { null }
}

