# Lu par bash (BASH_ENV) au debut de chaque commande d'une session Google (src/44-comptes-google.js, agyEnsureAcp).
# agy tourne avec un HOME a part, qui contient le jeton du compte. Ses commandes heritaient de ce HOME : ~/.config, ~/.gitconfig,
# les verrous de git-safe et les scripts qui cherchent ~/dev visaient un dossier presque vide. On leur rend le vrai HOME.
# Un script qui choisit lui-meme un autre HOME n'est pas touche (comparaison exacte avec celui d'agy).
if [ -n "$KD_REAL_HOME" ] && [ "$HOME" = "$KD_GG_HOME" ]; then
  export HOME="$KD_REAL_HOME"
  unset USERPROFILE XDG_CACHE_HOME
fi
