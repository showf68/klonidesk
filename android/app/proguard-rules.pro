# Credential Manager / Google ID (regles recommandees par Google)
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }
# Journal d'erreurs (ErrLog) : traces lisibles sans fichier de correspondance (le code est public, rien a cacher)
-keepattributes SourceFile,LineNumberTable
-keepnames class me.icall.klonidesk.** { *; }
