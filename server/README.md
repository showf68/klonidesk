# KloniDesk Cloud — serveur (serveur SERVEUR) : recréer de zéro

Accès : **https://desk.example.com** → Cloudflare Access (connexion Google, `vous@example.com` seulement) → tunnel
sortant `cloudflared` (tunnel `klonidesk`) → KloniDesk sur `127.0.0.1:47999`. Rien d'ouvert sur la box hormis SSH.
Récit complet, mesures et pièges : PROJET `DOCS/discussions/meta/2026-11-16_KloniDesk_Sur_Serveur.md` ; fiche :
PROJET `DOCS/kb/klonidesk.md` § « Sur serveur ».

## 0. Ce qu'il faut avant
- Un PC Windows de l’auteur (coffres `C:/var/conf`, clés `~/.ssh` + `C:/intel/coffee`, `gh` connecté à OWNER).
- La machine flashée avec **Raspberry Pi Imager** : Raspberry Pi OS Lite 64 bits, utilisateur `yhe` (mot de passe de
  `/install-pi`), SSH activé avec la clé publique `coffee`. ⚠️ Système sur **SSD** conseillé (la SD rame, leçon pi4).

## 1. Une commande (depuis le PC, Git Bash)
```bash
bash C:/dev/SOFTWARES/KloniDesk/server/provision.sh <ip-du-serveur>     # ex. 192.168.1.10
```
Idempotent (relançable). Il fait, dans l'ordre :
1. sudo sans mot de passe pour `yhe` ;
2. système (nom SERVEUR, fuseau Paris, mise à jour), paquets du PC (git, PHP 8.4 + extensions, composer, Chromium + Xvfb,
   ffmpeg, imagemagick, poppler, rclone, client MariaDB, polices Noto…), Node 24 officiel, `gh`, Codex 0.165.0,
   utilisateur `klonidesk`, Claude Code natif ;
3. **une clé GitHub écriture PAR dépôt** (clé de déploiement, une clé = un dépôt), alias SSH `github-<dépôt>` —
   la liste = tous les dépôts git de `C:/dev` (même arborescence) ;
4. clones (`PROJET` depth 1500, autres depth 300) ;
5. coffres : **tout `C:/var/conf` sauf `bitlocker`** (enablebanking inclus depuis le 16/11 : MCP bank en lecture seule) (propriétaire klonidesk, lecture ET écriture : une session crée un coffre comme sur le PC), toutes les clés SSH
   privées, la config SSH du PC (chemins réécrits), askpass ; liens `/c/var → /var` et `/mnt/remoteAsterisk → ~/dev/projet` ;
6. vendor PHP de la prod (conteneur `data` d'projet-web), MCP du dépôt (`npm ci`), lanceur `mcp-server-mysql.cmd` ;
7. KloniDesk : `config.json`, MCP navigateur Playwright (version figée), services `xvfb`, `klonidesk`,
   `klonidesk-update.timer` (mise à jour auto toutes les 5 min) ;
8. sécurité : ufw (SSH seulement), `PermitRootLogin no`, mDNS coupé, mises à jour de sécurité auto ;
9. paquet `cloudflared`.

## 2. Gestes à la main (l’auteur, quelques clics)
1. **Compte Claude** (indispensable pour Claude in Chrome ; le jeton `setup-token` ne suffit pas) :
   `sudo -iu klonidesk claude auth login --claudeai` (compte principal) → lien → Autoriser → coller le code.
   **Comptes de plus** (2e abonnement, jeton `setup-token`) : depuis la page, bouton « compte » à côté du choix
   de modèle → « + Connecter un compte claude.ai » (lien + code collé dans la page) ou « + Ajouter un jeton ».
   Rangés dans `~/.local/share/klonidesk/accounts.json` + `accounts/<id>/` (CLAUDE_CONFIG_DIR à part, liens vers
   `~/.claude` sauf identifiants/limites/Chrome) ou `accounts/<id>.token` (600). Un clic sur un compte = actif ;
   les sessions au repos repartent dessus au message suivant.
2. **Codex** (pour `/brain`) : `sudo -iu klonidesk codex login --device-auth` → https://auth.openai.com/codex/device + code.
3. **Tunnel Cloudflare** (si `/etc/cloudflared/config.yml` absent) :
   - `sudo cloudflared tunnel login` → lien → zone **example.com** → Autoriser (le certificat arrive sur le serveur) ;
   - tunnel existant : `sudo cloudflared tunnel token klonidesk` OU nouveau : `sudo cloudflared tunnel create klonidesk` ;
   - `/etc/cloudflared/config.yml` : `tunnel: <id>`, `credentials-file: /etc/cloudflared/klonidesk.json`, ingress
     `desk.example.com → http://127.0.0.1:47999` puis `http_status:404` ; `cloudflared service install` ;
   - DNS : `cloudflared tunnel route dns klonidesk desk.example.com` (⛔ l'appli Access doit exister AVANT).
4. **Cloudflare Access** (déjà en place sur le compte, à refaire seulement si supprimé) : Zero Trust équipe `projet`
   (offre gratuite) ; fournisseur Google (client OAuth « KloniDesk Cloudflare Access », projet Google `projet`,
   coffre `C:/var/conf/klonidesk/google_oauth_client.json`, redirection
   `https://projet.cloudflareaccess.com/cdn-cgi/access/callback`) ; appli auto-hébergée `desk.example.com`, politique
   « l’auteur seulement » (e-mail `vous@example.com`). ⛔ Chrome remplit tout seul les champs « ID client » et
   « secret » avec l'e-mail et le mot de passe Cloudflare : vérifier chaque champ juste avant Enregistrer, puis « Tester ».
5. `config.json` : `accessTeam` / `accessAud` (AUD de l'appli Access) / `allowedEmails` — repris de `config.example.json`.
6. Chrome de chaque PC : la 1re fois, cliquer « Connect » dans l'extension et la nommer PC-A / PC-B / PC-C.

## 3. Preuves
- `systemctl is-active xvfb klonidesk klonidesk-update.timer cloudflared` ;
- `curl -H "Host: desk.example.com" http://127.0.0.1:47999/` = **403** (jeton Access exigé) ;
- `sudo -iu klonidesk bash -c 'cd ~/dev/SOFTWARES/KloniDesk && set -a && . ~/.config/klonidesk/claude.env && node test/e2e.js ~/dev/projet'` ;
- https://desk.example.com depuis un navigateur : page Google → KloniDesk Cloud (logo bleu à nuage, bouton « Installer »).

## Organisation du code (17/11/2026)
- `kloni.js` : petit chargeur ; le serveur est dans `src/NN-sujet.js` (config, sessions, comptes, quotas, dictee, historique,
  SUPERCHROME, acces Cloudflare, routes HTTP, arret et taches, demarrage), charges dans l'ordre dans la meme portee.
- `web/` : la page (`index.html` + `css/` + `js/`, un fichier par sujet).
- `tools/check-page.js <dossier>` : verifie qu'aucun fichier n'appelle au chargement une fonction d'un fichier suivant.
- `node test/e2e.js` : 27 tests de bout en bout (≈ 0,01 $).
