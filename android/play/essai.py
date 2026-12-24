#!/usr/bin/env python3
"""Essai de l'appli sur emulateur contre play/mock.js : ecrans, HORS LIGNE, file d'envoi, dictee, touches, archivage, panneau rapide, reset.
Usage : essai.py <dossier des captures> <largeurxhauteur> <densite>   (emulateur demarre, mock.js lance, appli io.klonidesk.app installee)
Chaque verification ecrit OK / ECHEC ; code retour 1 s'il y a un echec. Le faux serveur note tout ce qu'il recoit (/ctl/journal)."""
import json, os, re, struct, subprocess, sys, time, urllib.request, xml.etree.ElementTree as ET
OUT, SIZE, DPI = sys.argv[1], sys.argv[2], int(sys.argv[3]); os.makedirs(OUT, exist_ok=True)
PKG = 'io.klonidesk.app'; ACT = PKG + '/me.icall.klonidesk.MainActivity'; W, H = map(int, SIZE.split('x')); dp = lambda n: int(n * DPI / 160)
bad = []; n_shot = 0

def adb(*a, out=False, timeout=60):
    r = subprocess.run(['adb', *a], capture_output=True, timeout=timeout)
    return r.stdout if out else r.stdout.decode('utf8', 'replace')
sh = lambda c, **k: adb('shell', c, **k)
def ctl(p): return json.load(urllib.request.urlopen('http://127.0.0.1:8787/ctl/' + p, timeout=10))
def posts(path=None): return [x for x in ctl('journal')['posts'] if path is None or x['path'] == path]
def check(name, ok, detail=''):
    print(('OK     ' if ok else 'ECHEC  ') + name + (' · ' + str(detail)[:300] if detail != '' and not ok else ''), flush=True)
    if not ok: bad.append(name); shot('echec')
    return ok
def shot(name):
    global n_shot; n_shot += 1
    open(f'{OUT}/{n_shot:02d}_{name}.png', 'wb').write(adb('exec-out', 'screencap', '-p', out=True))
def nodes():
    for _ in range(6):
        x = adb('exec-out', 'uiautomator', 'dump', '/dev/tty', out=True).decode('utf8', 'replace')
        i = x.find('<?xml'); j = x.rfind('</hierarchy>')
        if i >= 0 and j > 0:
            r = []
            for n in ET.fromstring(x[i:j + 12]).iter('node'):
                b = list(map(int, re.findall(r'-?\d+', n.get('bounds'))))
                r.append((n.get('text') or '', n.get('content-desc') or '', b, n.get('class') or ''))
            w = [b for t, _, b, _ in r if t == 'Wait']
            if w and any("isn't responding" in t for t, _, _, _ in r): # le telephone simule rame : ce n'est pas l'appli (un plantage de l'appli est vu par crashed())
                if any('KloniDesk' in t for t, _, _, _ in r if 'responding' in t): check('appli figee', False, r)
                # 23/12 : « Attendre » sur le lanceur d'Android = la fenetre revient toutes les 5 s et PREND LE CLAVIER (aucun chiffre n'arrivait, 2 essais rouges sur 2). On ferme ce lanceur.
                c = [b for t, _, b, _ in r if t == 'Close app']; autre = not any('KloniDesk' in t for t, _, _, _ in r if 'responding' in t)
                tapb(c[0] if c and autre else w[0]); time.sleep(1.5); continue
            return r
        time.sleep(.6)
    return []
def texts(): return ' | '.join(t or d for t, d, _, _ in nodes() if t or d)
def find(t, exact=False, ns=None):
    for tx, de, b, _ in (ns if ns is not None else nodes()):
        for v in (tx, de):
            if v and (v == t if exact else t.lower() in v.lower()) and b[2] > b[0] and b[3] > b[1]: return b
def liste_devant(ns=None): return W * 160 / int(DPI) < 600 and bool(find('Nouveau', ns=ns)) # tablette : la liste reste a cote de la discussion, c'est normal
def tapb(b): sh(f'input tap {(b[0] + b[2]) // 2} {(b[1] + b[3]) // 2}')
def wait(t, s=12, exact=False):
    end = time.time() + s
    while time.time() < end:
        b = find(t, exact)
        if b: return b
        time.sleep(.5)
def tap(t, s=10, exact=False):
    b = wait(t, s, exact)
    if b: tapb(b); time.sleep(.7)
    return bool(b)
def until(f, s=20):
    end = time.time() + s
    while time.time() < end:
        v = f()
        if v: return v
        time.sleep(.5)
    return f()
def field(i=0):
    f = [b for _, _, b, c in nodes() if c.endswith('EditText')]
    return f[i] if len(f) > i else None
def typ(t): sh("input text '" + t.replace(' ', '%s') + "'"); time.sleep(.6)
def page(d): # d=1 : ecran suivant a droite
    y = int(H * .30); a, b = (.88, .10) if d > 0 else (.10, .88)
    sh(f'input swipe {int(W * a)} {y} {int(W * b)} {y} 160'); time.sleep(1.1)
def pastille(boite): # bouton de droite dans la barre de recherche : il porte le nom de la boite affichee et passe a l'autre
    if find(boite, True): return True
    b = wait('Dev' if boite == 'Perso' else 'Perso', 6, True)
    if b: tapb(b)
    return bool(wait(boite, 6, True))
def start(*a): sh(f'am start -n {ACT} ' + ' '.join(a)); time.sleep(3)
def air(on): # Android dans un conteneur : le mode avion n'y coupe pas le cable virtuel, c'est alors le faux serveur qui coupe tout
    global sans_avion
    sh('cmd connectivity airplane-mode ' + ('enable' if on else 'disable')); time.sleep(2 if on else 1)
    if on and sans_avion is None:
        sans_avion = 'CONNECTED' in sh("dumpsys connectivity | grep -m1 'NetworkAgentInfo{'"); print('       mode avion', 'sans effet ici : coupure par le serveur' if sans_avion else 'reel', flush=True)
    if sans_avion: ctl('mode?m=' + ('down' if on else 'ok'))
sans_avion = None
def crashed():
    l = sh("logcat -d -b crash | grep -A25 'FATAL EXCEPTION' | head -60"); return l if PKG in l else ''
def alive(where): c = crashed(); check('pas de plantage : ' + where, not c, c); sh('logcat -b crash -c')
def step(f):
    print('--- ' + f.__name__, flush=True); t = time.time()
    try: f()
    except Exception as e: check(f.__name__ + ' est alle au bout', False, repr(e))
    alive(f.__name__); print(f'    {time.time() - t:.0f} s', flush=True)

def connexion():
    sh(f'pm clear {PKG}')
    for p in ('POST_NOTIFICATIONS', 'RECORD_AUDIO'): sh(f'pm grant {PKG} android.permission.{p}')
    start(); shot('connexion')
    f = [b for _, _, b, c in nodes() if c.endswith('EditText')]; check('ecran de connexion', len(f) >= 2, texts())
    for essai in range(3): # tape d'un bloc, l'emulateur perdait des chiffres (« 12 ») et tout le reste echouait : un par un, relu, recommence
        # position relue a chaque essai : le clavier ouvert decale la page, l'ancienne position tombait sur sa touche « y » (23/12, grand ecran)
        b = field(1) or f[1]; tapb(b); time.sleep(1.5); sh('input keyevent 123 ' + '67 ' * 8)
        for c in '123456': sh('input text ' + c); time.sleep(.25)
        if wait('123456', 3, True): break
    sh('input keyevent 4'); time.sleep(.6)
    check('appairage par code', tap('Appairer cet appareil') and bool(wait('Corriger le menu vocal', 15)), texts()); shot('sessions')

def connexion_perdue():
    """23/12 : « Ajouter une machine » vidait l'adresse du serveur ; l'appli redemandait un code, meme relancee."""
    vu = lambda: bool(wait('Corriger le menu vocal', 12))
    def ajouter():
        start('--ez', 'sessions', 'true'); b = wait('Essai ▾', 8)
        if b: tapb(b); time.sleep(1)
        return tap('Ajouter une machine') and bool(wait('Annuler', 8))
    check('ecran Ajouter une machine', ajouter(), texts()); shot('ajouter_machine')
    tap('Annuler', exact=True); check('Annuler : toujours connecte', vu(), texts())
    check('ecran Ajouter une machine (2)', ajouter(), texts())
    sh('am force-stop ' + PKG); start('--ez', 'sessions', 'true'); check('appli relancee pendant l ajout : toujours connecte', vu(), texts())
    # telephone deja bloque par 1.57.0 a 1.58.0 : adresse vide sur le disque
    adb('root'); time.sleep(3); adb('wait-for-device'); sh('am force-stop ' + PKG); f = f'/data/data/{PKG}/shared_prefs/kloni.xml'
    # copie puis cat : le fichier garde son proprietaire et ses droits
    sh(f"""sed -e '/<string name="server">/d' -e 's#</map>#<string name="server"></string></map>#' {f} > /data/local/tmp/k.xml && cat /data/local/tmp/k.xml > {f}""")
    check('adresse vide posee', '<string name="server"></string>' in sh(f'cat {f}'), sh(f'ls -l {f}'))
    start('--ez', 'sessions', 'true'); check('telephone deja bloque : reconnecte tout seul', vu(), texts()); shot('repare')

def google():
    """24/12 : session Google (plus d'abonnement Claude) : lire, ecrire, repartir d'un ancien message sans abimer la discussion"""
    ctl('reset'); start('--es', 'open', 'gg1'); check('session Google : discussion lisible', bool(wait('Page contact', 12)), texts()); shot('google_conversation')
    b = [x for t, d, x, _ in nodes() if 'repartir d' in (t + d)]; check('« repartir d’ici » sous chaque message ecrit', len(b) == 2, texts())
    if b:
        tapb(b[-1]); time.sleep(1); shot('google_repartir'); check('explique avant de copier', bool(wait('La discussion d', 5)), texts()); tap("Repartir d'ici", 5, True)
        r = until(lambda: posts('/api/new'), 10); check('copie demandee une fois, a l’heure exacte du message', len(r or []) == 1 and r[0]['body'].get('forkOf') == 'gg1' and str(r[0]['body'].get('before', '')).endswith('Z'), r)
        check('la copie s’ouvre, le texte revient dans la saisie', bool(until(lambda: [1 for t, _, _, c in nodes() if c.endswith('EditText') and 'Ajoute une page contact' in t], 10)), texts())
        t = texts(); check('la copie s’arrete avant ce message', 'Devis pret' in t and 'total 1 450' not in t, t); shot('google_copie')
    start('--es', 'open', 'gg1'); check('la discussion d’origine n’a pas bouge', bool(wait('Page contact', 10)), texts())
    ctl('reset'); check('message Google ecrit', ecrire('et le delai'), texts()); r = until(lambda: posts('/api/send'), 15); check('message Google parti une fois', [x['body'].get('text') for x in (r or [])] == ['et le delai'], r)

def bascule_moteur():
    """24/12 : changer de moteur garde la MEME discussion (avant : 2e session et tout le fil recolle)"""
    ctl('reset'); start('--es', 'open', 's4'); page(1); time.sleep(1.5); g = None
    for _ in range(7):
        g = find('Gemini', True)
        if g and g[3] < H - dp(60): break
        g = None; sh(f'input swipe {W // 2} {int(H * .75)} {W // 2} {int(H * .35)} 300'); time.sleep(.9)
    check('choix Gemini propose', bool(g), texts()); shot('bascule_choix')
    if not g: return
    tapb(g); time.sleep(1.5); shot('bascule'); r = until(lambda: posts('/api/continue-here'), 8)
    check('bascule dans la meme discussion', len(r or []) == 1 and r[0]['body'].get('id') == 's4' and r[0]['body'].get('engine') == 'agy', (r, texts()))
    check('sur le compte Google le moins utilise', bool(r) and r[0]['body'].get('account') == 'gmail-b', r); check('aucune 2e session creee', not posts('/api/new') and not posts('/api/handoff'), posts())

def commande_a_autoriser():
    ctl('reset'); start('--es', 'open', 'gg1'); time.sleep(2); t0 = time.time(); ctl('cmd'); b = wait('Commande à autoriser', 10)
    check('la demande apparait aussitot', bool(b) and time.time() - t0 < 6, (round(time.time() - t0, 1), texts())); t = texts(); shot('commande')
    check('la commande exacte et l’alerte sont lisibles', 'rm -rf ~/essais/tmp' in t and 'supprime ou publie' in t and 'Vider le dossier' in t, t)
    tap('Refuser', 5, True); r = until(lambda: posts('/api/cmdok/answer'), 8); check('refus parti une fois', len(r or []) == 1 and r[0]['body'].get('ok') is False, r)
    time.sleep(1); check('la fenetre se ferme', not find('Commande à autoriser'), texts())

def poche():
    """24/12 : telephone en poche : apres 1 minute l'appli se tait ; au retour elle rouvre et n'a rien rate"""
    start('--es', 'open', 'gg1'); wait('Page contact', 10); f = ctl('journal')['flux']; check('affichee : flux ouverts', f['pend'] == 1 and 'gg1' in f['fils'], f)
    sh('input keyevent 3'); time.sleep(75); ctl('reset'); time.sleep(45); j = ctl('journal'); print('       en 45 s dans la poche :', json.dumps(j['gets']), json.dumps(j['flux']), flush=True)
    check('en poche : discussion et demandes fermees', j['flux']['pend'] == 0 and not j['flux']['fils'], j['flux']); check('en poche : au plus 3 requetes en 45 s', sum(j['gets'].values()) <= 3, j['gets'])
    ctl('cmd'); start(); check('au retour : la demande arrivee entre-temps est la', bool(wait('Commande à autoriser', 12)), texts()); tap('Refuser', 5, True)
    check('au retour : la discussion se rouvre', bool(until(lambda: 'gg1' in ctl('journal')['flux']['fils'], 12)) and bool(wait('Page contact', 10)), (ctl('journal')['flux'], texts()))

def frappe(b): # 6 lettres : temps des images, en ms
    tapb(b); time.sleep(1); sh(f'dumpsys gfxinfo {PKG} reset')
    for c in 'abcdef': sh('input text ' + c)
    g = sh(f'dumpsys gfxinfo {PKG}'); v = [re.search(k + r' percentile: (\d+)ms', g) for k in ('50th', '90th')]; return [int(m.group(1)) if m else 0 for m in v]
def clavier():
    """24/12 (480x640, le F21) : clavier ouvert, la saisie passait dessous : on ecrivait sans rien voir et sans bouton Envoyer. Chaque champ doit rester au-dessus du clavier"""
    def haut(): # haut du clavier, en pixels (0 = pas de clavier a l'ecran)
        if 'mInputShown=true' not in sh('dumpsys input_method'): return 0
        r = re.search(r'touchable region=SkRegion\(\(\d+,(\d+),', sh('dumpsys window InputMethod')); return int(r.group(1)) if r else 0
    def dernier(): f = [b for _, _, b, c in nodes() if c.endswith('EditText')]; return f[-1] if f else None
    def libre(n, marge=0):
        time.sleep(1); h = haut(); b = dernier(); check(f'{n} : champ visible au-dessus du clavier', bool(b) and (h == 0 or b[3] <= h + 4) and b[3] - b[1] >= dp(16), (b, 'clavier a', h)); shot('clavier_' + n.replace(' ', '_')); return h
    start('--es', 'open', 'gg1'); wait('Page contact', 10); b = field(); b and tapb(b); libre('discussion'); typ('bonjour'); check('discussion : bouton Envoyer visible', bool(find('Envoyer')), texts()[:300])
    typ(' voici un message de plusieurs lignes pour voir si la saisie grandit sans pousser les boutons hors de cet ecran'); check('discussion, texte long : bouton Envoyer visible', bool(find('Envoyer')), texts()[:300]); libre('texte long')
    sh('input keyevent 123 ' + '67 ' * 130); typ('/'); time.sleep(.8); libre('liste des commandes'); sh('input keyevent 67 4'); time.sleep(.8)
    if tap('Side Chat', 5): time.sleep(1); b = dernier(); b and tapb(b); time.sleep(.6); typ('question'); libre('Side Chat'); check('Side Chat : bouton Envoyer visible', bool(find('Envoyer')), texts()[:300]); sh('input keyevent 4 4'); time.sleep(.6)

def couche():
    """24/12 : telephone couche, clavier ouvert : la saisie et le bouton Envoyer restent visibles"""
    if W > H: return
    sh(f'wm size {H}x{W}'); time.sleep(3)
    try:
        start('--es', 'open', 'gg1'); time.sleep(2); b = field(); check('couche : saisie visible sans clavier', bool(b), texts()[:200])
        if b:
            tapb(b); time.sleep(2); typ('bonjour'); ns = nodes(); f = [b for _, _, b, c in ns if c.endswith('EditText')]; e = find('Envoyer', ns=ns)
            check('couche : saisie et bouton Envoyer visibles, clavier ouvert', bool(f and e) and f[-1][3] <= W * .75 and f[-1][3] - f[-1][1] >= dp(16), (f, e)); shot('couche'); sh('input keyevent ' + '67 ' * 7)
    finally: sh(f'wm size {W}x{H}'); time.sleep(3)
    shot('redresse'); check('redresse : la discussion est toujours la', bool(field()) and not find('Nouveau'), texts()[:200])
    im = [len(adb('exec-out', 'screencap', '-p', out=True)) for _ in range(9) if not time.sleep(.5)]; n = sum(a != b for a, b in zip(im, im[1:])); check('l’ecran ne bouge plus tout seul', n <= 1, f'{n} changements en 9 images') # liste et discussion alternaient sans fin
    d = []
    for x in ('s1', 'gg1', 's3', 'gg1'): start('--es', 'open', x); time.sleep(1); d.append((x, bool(field()) and not find('Nouveau')))
    check('redresse : la session demandee s’ouvre', all(v for _, v in d), d); shot('redresse_ouvre')

def ecran_recree():
    """24/12 : ecran tourne, theme change, appli videe de la memoire : Android recree l'ecran avec la demande d'ORIGINE ; elle etait refaite (mail envoye 2 fois a l'IA, retour a l'ancienne session)"""
    def tourne(): sh(f'wm size {H}x{W}'); time.sleep(4); sh(f'wm size {W}x{H}'); time.sleep(5)
    ctl('reset'); sh(f'am force-stop {PKG}'); time.sleep(1); start('--ez', 'newMail', 'true', '--es', 'android.intent.extra.TEXT', 'mail_pour_l_IA')
    until(lambda: posts('/api/send'), 15); sh(f'am start -n {ACT}'); time.sleep(3); tourne(); time.sleep(3); n = [x['body'].get('text') for x in posts('/api/send')]
    check('mail confie a l’IA : envoye une seule fois apres rotation', n == ['mail_pour_l_IA'], n); check('une seule session creee', len(posts('/api/new')) == 1, len(posts('/api/new')))
    sh(f'am force-stop {PKG}'); time.sleep(1); start('--es', 'open', 's1'); wait('Explorer les', 12); start('--es', 'open', 'gg1'); wait('Page contact', 10); tourne()
    check('rotation : la session en cours reste a l’ecran', bool(wait('Page contact', 8)) and bool(field()) and not liste_devant(), texts()[:250]); shot('recree')
    start('--ez', 'sessions', 'true'); time.sleep(1); tourne(); check('rotation : la liste reste la liste', bool(wait('Nouveau', 6)), texts()[:250])
    sh('input keyevent 3'); time.sleep(1); ctl('reset'); sh(f'am kill {PKG}'); time.sleep(1); start(); time.sleep(3); check('appli videe de la memoire : elle rouvre la liste', bool(find('Nouveau')), texts()[:250])

def rotations():
    """24/12 : 1 rotation sur 2 vers le mode debout ouvrait la DERNIERE page (Serveurs) : Android mesure un instant l'ecran avec une largeur de 0"""
    if W > H: return
    d = []; ou = lambda: 'Serveurs' if find('Mesurer maintenant') else 'discussion' if field() else texts()[:60]
    for k in range(10):
        sh(f'am force-stop {PKG}'); time.sleep(1); start('--es', 'open', 'gg1'); time.sleep(1.5); sh(f'wm size {H}x{W}'); time.sleep(3); a = ou(); start('--es', 'open', 'gg1'); time.sleep(1); b = field(); b and tapb(b); time.sleep(1.5)
        sh(f'wm size {W}x{H}'); time.sleep(3); d.append((a, ou()))
    check('10 rotations aller et retour : toujours la discussion', all(x == ('discussion', 'discussion') for x in d), d); shot('rotations')

def gros_collage():
    """24/12 : 60 000 caracteres : une pastille dans la saisie, la frappe reste fluide, tout part une seule fois ; pareil avec un vrai « coller »"""
    ctl('reset'); txt = ' '.join(f'ligne{i:05d}' for i in range(5400)) + ' FIN77'; open('/tmp/essai_colle.sh', 'w').write(f"am start -n {ACT} -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT '{txt}'")
    start('--es', 'open', 'gg1'); wait('Page contact', 10); b = field(); check('saisie la', bool(b), texts()[:200]); vide = frappe(b) if b else [0, 0]; sh('input keyevent 123 ' + '67 ' * 6)
    adb('push', '/tmp/essai_colle.sh', '/data/local/tmp/c.sh'); sh('sh /data/local/tmp/c.sh'); check('le collage est une pastille', bool(wait('ligne00000', 10)) and 'car.' in texts(), texts()[:300]); shot('gros_collage')
    b = field(); plein = frappe(b) if b else [9999, 9999]; print('       images en ms (moitie, 90 %) : saisie vide', vide, ', avec 60 000 car.', plein, flush=True)
    check('la frappe reste aussi fluide que saisie vide', 0 < plein[1] <= max(100, 2 * vide[1]), (vide, plein))
    time.sleep(1.5); sh(f'am force-stop {PKG}'); time.sleep(1); start('--es', 'open', 'gg1'); check('appli tuee : le collage est toujours la', bool(wait('ligne00000', 12)), texts()[:300])
    def parti(n):
        s = find('Envoyer'); check('bouton Envoyer la', bool(s), texts()[:200]); s and tapb(s); r = until(lambda: posts('/api/send'), 20); x = (r or [{}])[0].get('body', {}).get('text', '')
        check(n, len(r or []) == 1 and 'ligne00000' in x and 'FIN77' in x and 'abcdef' in x and len(x) > 59000, (len(r or []), len(x), x[-60:])); return x
    parti('tout est parti, une fois'); time.sleep(1); check('la saisie est vide apres l’envoi', not find('Retirer le collage'), texts()[:300])
    m = wait('ligne00000', 10); check('long message replie dans la discussion', bool(m), texts()[:300]); check('apres l’envoi, la discussion est tout en bas', not find('En bas', True), texts()[:300])
    if not m: return
    ns = nodes(); u = [b for t, _, b, _ in ns if t.startswith('abcdef') and b[3] - b[1] > dp(12)]; c = [b for _, d, b, _ in ns if d == 'Copier'] # petit ecran : la reponse (longue aussi) a pu pousser mon message hors de l'ecran
    if u: x, y = (u[0][0] + u[0][2]) // 2, (u[0][1] + u[0][3]) // 2; sh(f'input swipe {x} {y} {x} {y} 900')
    elif c: tapb(c[-1])
    print('       copie depuis', 'mon message' if u else 'la reponse', flush=True); time.sleep(8); ctl('reset') # appui long = copier ; Android 13 pose 6 s une vignette « copie » en bas, sur la saisie des petits ecrans
    b = field(); tapb(b); time.sleep(1); sh('input keyevent 279'); check('vrai « coller » : une pastille aussi', bool(wait('Retirer le collage', 8)), texts()[:300]); shot('gros_collage_colle')
    b = wait('car.', 5); b and tapb(b); check('apercu du collage', bool(wait('Garder', 5, True)), texts()[:300]); shot('gros_collage_apercu'); tap('Garder', 5, True); tap('Retirer le collage', 5); check('retirer enleve la pastille', not find('Retirer le collage'), texts()[:300])

def recherche():
    """24/12 : un resultat de recherche s'ouvre SUR le passage, dans une discussion de 60 messages"""
    ctl('reset'); start('--ez', 'sessions', 'true'); wait('Corriger le menu', 10); b = find('Chercher') or find('Recherche'); check('bouton de recherche', bool(b), texts()[:300])
    if not b: return
    tapb(b); time.sleep(1.2); f = field(); f and tapb(f); time.sleep(.5); typ('cerfeuil frais'); check('resultat trouve', bool(wait('rfeuil frais a la fin', 12)), texts()[:300]); shot('recherche')
    tap('Longue discussion de cuisine', 5); b = wait('hors du feu', 12); check('ouverte sur le passage', bool(b) and H * .08 < b[1] < H * .85, (b, texts()[:300])); shot('recherche_passage')
    time.sleep(3); check('elle y reste', bool(find('hors du feu')), texts()[:300])

def connexion_google():
    """Edition avec Google : le bouton Google seul, aucun champ a remplir."""
    adb('uninstall', PKG); r = adb('install', 'essai-google.apk', timeout=180) # cle d'essai differente : pas de mise a jour possible; check('edition Google installee', 'Success' in r, r)
    sh(f'pm grant {PKG} android.permission.POST_NOTIFICATIONS'); start()
    check('bouton Google', bool(wait('Se connecter avec Google', 12)), texts()); shot('connexion_google')
    n = nodes(); check('aucun champ de code', not [1 for _, _, _, c in n if c.endswith('EditText')] and not find('Code d', ns=n) and not find('Appairer', ns=n), texts()) # pas « code » tout court : « Codex » est dans le slogan

def ecrans(tag):
    ok = tag == 'enligne'
    start('--es', 'open', 's1'); check(f'conversation lisible ({tag})', bool(wait('Explorer les', 10)), texts()); shot(tag + '_conversation')
    if W * 160 // DPI < 900: page(1); time.sleep(1.5) # tablette large : les infos sont deja a cote de la conversation
    shot(tag + '_infos')
    page(1); check(f'accueil : resets affiches ({tag})', bool(wait('reset disponible' if ok else 'Accueil', 10)), texts()); shot(tag + '_accueil')
    page(1); check(f'serveurs : verdict ({tag})', bool(wait('ne répond pas', 10)), texts()); shot(tag + '_serveurs')
    sh(f'input swipe {W // 2} {int(H * .8)} {W // 2} {int(H * .25)} 300'); time.sleep(.8); shot(tag + '_serveurs_bas')
    start('--ez', 'sessions', 'true'); page(-1); check(f'mails : liste ({tag})', bool(wait('Facture de novembre', 10)), texts()); shot(tag + '_mails')
    tap('Facture de novembre'); check(f'mail ouvert, texte visible ({tag})', bool(wait('confirmer le montant', 10)), texts()); shot(tag + '_mail'); sh('input keyevent 4')
def ecrans_en_ligne(): ecrans('enligne')

def chantiers(): # 23/12 : travaux de fond dans leur onglet, absents de « En cours »
    start('--ez', 'sessions', 'true'); wait('Corriger le menu', 10); t = texts()
    check('les chantiers ne sont pas dans « En cours »', 'Export des factures' not in t and 'Corriger le menu' in t, t); shot('chantiers_encours')
    o = wait('Chant', 6); check('onglet Chantiers visible', bool(o), t)
    if not o: return
    tapb(o); time.sleep(1); ns = nodes(); t = texts(); shot('chantiers')
    check('resume des chantiers', all(x in t for x in ('1 au travail', '1 à l’arrêt', '1 fini')), t)
    y = [(find(x, True, ns) or (0, 0, 0, 0))[1] for x in ('Export des factures', 'Tarifs des appels', 'Annonces en anglais')]
    check('au travail, puis en pause, puis fini', 0 < y[0] < y[1] < y[2], y)
    b = [find(x, False, ns) for x in ('En cours', 'CLOK', 'Chant', 'tard', 'Ferm')]
    check('les 5 onglets sont la, de gauche a droite, sans se toucher ni sortir', all(b) and all(b[i][2] <= b[i + 1][0] for i in range(4)) and b[4][2] < W, b)
    check('un chantier s’ouvre', tap('Export des factures') and bool(wait('Export des factures', 8)), texts()); sh('input keyevent 4')

def serveur_detail():
    start('--es', 'open', 's1'); [page(1) for _ in range(3)]
    [sh(f'input swipe {W // 2} {int(H * .35)} {W // 2} {int(H * .85)} 250') for _ in range(4)]; time.sleep(1) # la liste garde sa position : revenir en haut
    check('alerte touchee = machine ouverte', tap('Société Test') and bool(wait('Copier', 6)), texts()); shot('serveur_ouvert')

def reset_compte():
    ctl('reset'); start('--es', 'open', 's1'); page(1); page(1)
    check('bouton Utiliser du reset', tap('Utiliser', exact=True), texts()); time.sleep(.8); shot('reset_confirmation')
    b = field(); check('le mot reset est demande', bool(b), texts())
    if b:
        tapb(b); time.sleep(2) # la fenetre remonte avec le clavier
        for c in 'reset': sh('input text ' + c); time.sleep(.25) # tape d'un bloc, l'emulateur melange les lettres
    tap('Utiliser le reset'); r = until(lambda: [x for x in posts('/api/account') if x['body'].get('op') == 'reset'], 8)
    check('reset parti une fois, bien confirme', len(r or []) == 1 and r[0]['body'].get('confirm') == 'reset' and r[0]['body'].get('grant') == 'g1', r)
    time.sleep(1.5); check('le reset utilise disparait', not find('reset disponible'), texts()); shot('reset_fait')

def archiver_dev():
    ctl('reset'); start('--ez', 'sessions', 'true'); page(-1); time.sleep(1); check('selecteur de boite', pastille('Dev'), texts())
    b = wait('Devis pour le site', 10); check('boite Dev affichee', bool(b), texts()); shot('mails_dev')
    if not b: return
    y = (b[1] + b[3]) // 2; sh(f'input swipe {int(W * .12)} {y} {int(W * .93)} {y} 260'); time.sleep(1); shot('dev_archive')
    r = until(lambda: posts('/api/mail/move') + posts('/api/mail/label'), 12)
    check('glisser a droite dans Dev = archive (une fois)', len(r or []) == 1 and r[0]['body'].get('id') == 'd1' and 'INBOX' in json.dumps(r[0]['body']) and r[0]['body'].get('account') == 'dev@example.com', r)
    check('le fil archive a disparu', not find('Devis pour le site vitrine', True), texts()) # le bandeau « Archivé · Devis… » reste, c'est voulu
    sh('input keyevent 4'); start('--ez', 'sessions', 'true'); page(-1); time.sleep(1); check('il ne revient pas', bool(wait('Rapport de panne', 8)) and not find('Devis pour le site'), texts()); pastille('Perso')

def mail_vers_ia():
    # 1. Temoin negatif : /api/mail/ai repond un id fantome (404 sur /api/app/events) -> le label traiting NE DOIT PAS etre retire
    ctl('ai?m=ghost'); ctl('reset')
    start('--ez', 'sessions', 'true'); page(-1); time.sleep(1); pastille('Perso')
    check('mail m3 visible (Perso)', bool(wait('Nouveau numero', 10)), texts())
    tap('Nouveau numero'); check('detail m3 ouvert', bool(wait('✦', 10)), texts())
    tap('✦'); check('choix modele ouvert', tap('Opus', 8, True), texts())
    r_ai = until(lambda: posts('/api/mail/ai'), 15)
    check('mail/ai envoye (temoin negatif)', len(r_ai or []) == 1 and r_ai[0]['body'].get('id') == 'm3', r_ai)
    check('bandeau session non confirmee', bool(wait('non confirm', 15)), texts())
    check('aucun retrait de label si fil non confirme', not posts('/api/mail/label'), posts('/api/mail/label'))
    sh('input keyevent 4'); time.sleep(.8)
    check('m3 toujours dans traiting', bool(wait('Nouveau numero', 8)), texts())

    # 2. Cas nominal Perso (y68) : fil confirme -> retrait automatique du label traiting
    ctl('ai?m=ok'); ctl('reset')
    tap('Nouveau numero'); check('detail m3 reouvert', bool(wait('✦', 10)), texts())
    tap('✦'); check('choix Opus (Perso)', tap('Opus', 8, True), texts())
    r_lab = until(lambda: posts('/api/mail/label'), 20)
    check('Perso : traiting retire apres confirmation du fil', len(r_lab or []) == 1 and r_lab[0]['body'].get('id') == 'm3' and r_lab[0]['body'].get('done') is True and r_lab[0]['body'].get('label') == 'traiting', r_lab)
    check('m3 a disparu de la liste traiting', bool(wait('Facture de novembre', 8)) and not find('Nouveau numero pour le client Exemple', True), texts()); shot('mail_ia_perso')

    # 3. Cas nominal Dev : fil confirme -> archivage (retrait INBOX)
    ctl('reset'); check('passage boite Dev', pastille('Dev'), texts())
    check('mail d3 visible (Dev)', bool(wait('Question sur la facture', 10)), texts())
    tap('Question sur la facture'); check('detail d3 ouvert', bool(wait('✦', 10)), texts())
    tap('✦'); check('choix Opus (Dev)', tap('Opus', 8, True), texts())
    r_dev = until(lambda: posts('/api/mail/label'), 20)
    check('Dev : INBOX archive apres confirmation du fil', len(r_dev or []) == 1 and r_dev[0]['body'].get('id') == 'd3' and r_dev[0]['body'].get('done') is True and r_dev[0]['body'].get('label') == 'INBOX' and r_dev[0]['body'].get('account') == 'dev@example.com', r_dev)
    check('d3 a disparu de Dev INBOX', bool(wait('Rapport de panne', 8)) and not find('Question sur la facture', True), texts()); shot('mail_ia_dev')
    pastille('Perso')

def panneau_rapide():
    ctl('reset'); start('--es', 'open', 's3'); time.sleep(1.5); f = field()
    y = f[1] - dp(14) if f else int(H * .85)
    sh(f'input swipe {W // 2} {y} {W // 2} {max(10, y - dp(170))} 220'); time.sleep(1); ns = nodes(); shot('panneau_rapide')
    ok = all(find(t, True, ns) for t in ('Fermer', 'Tuer', 'Favori')); check('panneau : Fermer, Tuer, Favori', ok, texts())
    if not ok: return
    tapb(find('Favori', True, ns)); r = until(lambda: ctl('journal')['pins'], 8); check('favori enregistre', r == ['s3'], r); time.sleep(1.5)
    sh(f'input swipe {W // 2} {y} {W // 2} {max(10, y - dp(170))} 220'); check('panneau : Retirer (deja favori)', bool(wait('Retirer', 5)), texts()); shot('panneau_favori')
    tap('Tuer', 4, True); r = until(lambda: posts('/api/nap'), 8); check('Tuer arrete la session', len(r or []) == 1 and r[0]['body'].get('id') == 's3', r)

def touche_1er_appui():
    ctl('reset'); start('--es', 'open', 's4'); time.sleep(2)
    sh(f'input tap {W // 2} {int(H * .35)}'); time.sleep(.6) # contact ecran : Android passe en mode tactile
    sh('input keyevent 19'); time.sleep(2.2); shot('touche_haut'); r = posts('/api/voice/start'); t = texts()
    check('dictee des le PREMIER appui', len(r) >= 1 or 'coute' in t or 'enregistre' in t, t); sh('input keyevent 23'); time.sleep(2.5); shot('touche_centre')
    start('--es', 'open', 's1'); check('apres une touche, la session demandee s’ouvre', bool(wait('Explorer les', 6)) and bool(field()), texts()); shot('touche_puis_session') # le focus sautait sur la liste

def micro_muet():
    """24/12 (M5S : 3 dictees de suite parlees dans le vide) : le micro ne livre rien -> dit en moins de 5 s, plus a la fin"""
    ctl('reset'); ctl('muet'); start('--es', 'open', 's4'); time.sleep(1.5); check('bouton Dicter', tap('Dicter', 6, True), texts()); t0 = time.time(); b = wait("Je n'entends rien", 6); shot('micro_muet'); t = texts()
    if not b and 'coute' in t: print('NOTE   le micro de ce telephone simule donne du bruit : rien a signaler'); sh('input keyevent 4'); return
    check('micro sans aucun son : dit tout de suite', bool(b), (round(time.time() - t0, 1), t)); time.sleep(2); tap('Arrêter la dictée', 4); time.sleep(9)
    sh(f'am force-stop {PKG}'); time.sleep(1); start('--es', 'open', 's1') # une dictee laissee ouverte fausserait la suite
    r = until(lambda: posts('/api/errlog'), 45); check('le journal garde la duree, le niveau et la raison', bool(r) and 'niveau 0' in json.dumps(r[0]['body'], ensure_ascii=False), r)

def lecture():
    """24/12 : on lit une discussion : combien de requetes par minute ? (CLOK etait relu toutes les 8 s derriere l'ecran)"""
    ctl('reset'); start('--es', 'open', 's1'); check('la discussion est a l’ecran', bool(wait('Explorer les', 10)) and bool(field()), texts()); time.sleep(10); ctl('reset'); time.sleep(60); shot('lecture'); g = ctl('journal')['gets']; print('       en 60 s de lecture :', json.dumps(g), flush=True)
    check('CLOK relu au plus 1 fois par minute derriere une discussion', g.get('/api/clok/sessions', 0) <= (2 if W * 160 // DPI < 600 else 9), g) # tablette : la liste reste a l'ecran, CLOK continue

def notification_apres_retour():
    """24/12 : notification touchee juste apres « Retour » : l'ecran glissait vers la liste et y restait"""
    ctl('reset'); start('--es', 'open', 's1'); wait('Explorer les', 10); sh(f'input tap {W // 2} {int(H * .3)}'); notif14('au doigt')
def notif14(n):
    d = []
    for a in (0, .1, .15, .2, .25, .3, .35, .4, .45, .5, .55, .6, .7, .8): # la fin du glissement tombe vers 0,3 a 0,5 s : c'est la que ca cassait encore une fois sur 15
        sh(f'am start -n {ACT} --es open s1'); time.sleep(2); sh(f'input keyevent 4 & sleep {a}; am start -n {ACT} --es open gg1'); time.sleep(2.5); b = field(); d.append(bool(b) and bool(find('Devis du site vitrine')))
    check(f'la session s’ouvre a chaque fois ({n})', all(d), d)

def touches():
    """24/12 (F21, M5S) : telephone utilise aux touches : le « focus » sautait sur la liste et ramenait l'ecran dessus a chaque changement de session"""
    def vu(t, n): # titre de la discussion en tete, encore la 2 s plus tard
        time.sleep(2); ns = nodes(); check(n, bool(find(t, ns=ns)) and not liste_devant(ns), ' | '.join(a or b for a, b, _, _ in ns)[:300])
    def cible(): # element qui a le focus
        x = adb('exec-out', 'uiautomator', 'dump', '/dev/tty', out=True).decode('utf8', 'replace'); m = re.search(r'<node[^>]*focused="true"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x); return list(map(int, m.groups())) if m else None
    ctl('reset'); start('--ez', 'sessions', 'true'); wait('Corriger le menu', 10); ok = False; tel = W * 160 / int(DPI) < 600
    for _ in range(30 if tel else 0):
        sh('input keyevent 61'); time.sleep(.25); f = cible(); b = find('Devis du site vitrine', True)
        if f and b and f[1] <= b[1] and b[3] <= f[3] and f[2] - f[0] > W * .5: ok = True; break
    if tel: check('la touche « suivant » descend dans la liste', ok, (f, b)); shot('touches_liste')
    if ok: sh('input keyevent 66'); vu('Devis du site vitrine', 'touche OK : la session s’ouvre et reste ouverte'); shot('touches_ouverte')
    start('--es', 'open', 's1'); vu('Corriger le menu', 'autre session demandee : elle s’ouvre et reste ouverte')
    sh('input keyevent 4'); time.sleep(1.5); check('un seul « Retour » ramene a la liste', bool(find('Nouveau')), texts()[:200]); time.sleep(1.5); check('la liste reste', bool(find('Nouveau')), texts()[:200])
    start('--es', 'open', 's1'); sh('input keyevent 61 61'); time.sleep(.5); sh('input keyevent 4'); time.sleep(1.5); check('« Retour » avec le focus sur un bouton : un seul suffit', bool(find('Nouveau')), texts()[:200])
    sh('input keyevent 61'); notif14('aux touches')

def ecrire(t):
    b = field(); tapb(b); time.sleep(.6); typ(t); ns = nodes(); s = find('Envoyer', ns=ns)
    if s: tapb(s)
    time.sleep(.9); return bool(s)

def hors_ligne():
    start('--es', 'open', 's3'); time.sleep(20); print('       lu avant la coupure :', json.dumps(ctl('journal')['gets']), flush=True); air(True) # 20 s : le temps que l'appli garde tout ce qu'il faut
    check('bandeau Hors ligne', bool(wait('Hors ligne', 12)), texts()); ctl('reset'); ecrans('horsligne'); check('lire ne compte pas comme un geste en attente', not find('en attente, rien'), texts())
    start('--es', 'open', 's3'); time.sleep(1); check('1er message ecrit', ecrire('premier message'), texts()); check('2e message ecrit', ecrire('second message'), texts())
    check('les deux attendent dans la conversation', bool(wait('Gardé', 6)) and bool(find('second message')), texts()); shot('horsligne_messages')
    start('--ez', 'sessions', 'true'); page(-1); time.sleep(1.2); pastille('Dev'); b = wait('Rapport de panne', 6)
    check('boite Dev lisible hors ligne', bool(b), texts())
    if b: y = (b[1] + b[3]) // 2; sh(f'input swipe {int(W * .12)} {y} {int(W * .93)} {y} 260'); time.sleep(1.2); check('fil archive hors ligne', not find('Rapport de panne du formulaire', True), texts()); shot('horsligne_archive')
    check('rien n’est parti pendant la coupure', not posts(), posts()); check('le bandeau compte les gestes', bool(find('rien n\'est perdu')) and bool(find('en attente, rien')), texts())
    if tap('en attente', 4): shot('horsligne_file'); sh('input keyevent 4')

def coupures(): # 23/12 : mobile puis wifi perdus en 0,4 s : l'appli doit le voir A CHAQUE FOIS (1 essai sur 2 au hasard ne prouve rien : 8 coupures de suite)
    start('--es', 'open', 's3'); time.sleep(8); d = []
    for _ in range(8):
        air(True); t = time.time(); b = wait('Hors ligne', 12); d.append(round(time.time() - t + 2, 1) if b else None)
        air(False); until(lambda: not find('Hors ligne'), 25); time.sleep(3)
    print('       delai du bandeau, en s :', d, flush=True); check('le bandeau « Hors ligne » vient a chaque coupure', all(d), d)

def appli_tuee_puis_reseau():
    sh(f'am force-stop {PKG}'); time.sleep(1); start(); check('appli relancee hors ligne', bool(wait('Hors ligne', 15)), texts()); start('--ez', 'sessions', 'true'); check('liste des sessions relue sans reseau', bool(wait('Corriger le menu vocal', 12)), texts()); shot('horsligne_relance')
    check('tout est encore la apres l’arret', bool(find('en attente, rien')), texts()); air(False)
    r = until(lambda: len(posts('/api/send')) >= 2 and (posts('/api/mail/move') or posts('/api/mail/label')), 60); p = posts()
    s = [x['body'].get('text') for x in p if x['path'] == '/api/send' and not x['dup']]
    check('les 2 messages arrivent, dans l’ordre, une seule fois', s == ['premier message', 'second message'], s)
    a = [x for x in p if x['path'] in ('/api/mail/move', '/api/mail/label') and not x['dup']]; check('l’archivage arrive une seule fois', len(a) == 1 and a[0]['body'].get('id') == 'd2', a)
    check('chaque geste porte son numero', all(x['body'].get('_idem') for x in p if x['path'] in ('/api/send', '/api/mail/move', '/api/mail/label')), p)
    time.sleep(7); check('plus rien en attente', not find('en attente, rien') and not find('Envoi…'), texts()) # « 1 en attente » d'une session n'est pas un envoi bloque; start('--es', 'open', 's3'); check('la reponse est la', bool(wait('Bien reçu : second', 12)), texts()); shot('retour_reseau')

def dictee_hors_ligne():
    ctl('reset'); start('--es', 'open', 's4'); time.sleep(1.5); air(True); wait('Hors ligne', 10)
    ok = tap('Dicter', 6, True); time.sleep(4); shot('dictee_horsligne'); t = texts(); check('dictee sans reseau : elle enregistre', ok and ('enregistre' in t or 'plus tard' in t or 'entends rien' in t), t)
    n = nodes(); b = find('Envoyer', ns=n) or find('Arrêter la dictée', ns=n)
    if b: tapb(b)
    time.sleep(2); shot('dictee_gardee'); t = texts(); silence = 'Dictée' not in t and 'en attente' not in t
    if silence: print('NOTE   micro muet dans cet emulateur : enregistrement vide, rien a garder (normal). Suite testee par dictee_interrompue'); air(False); return
    air(False); r = until(lambda: posts('/api/voice/file'), 45); check('transcrite au retour du reseau', bool(r), posts())
    s = until(lambda: posts('/api/send'), 20); check('puis envoyee dans la conversation', bool(s) and 'dictée sans réseau' in s[0]['body'].get('text', ''), s); shot('dictee_envoyee')

def dictee_interrompue():
    """un enregistrement laisse sur le telephone (appli tuee en pleine dictee) : retrouve, transcrit, remis dans la saisie"""
    if 'root' not in adb('root') : print('NOTE   pas d’acces root : etape sautee'); return
    time.sleep(3); adb('wait-for-device'); ctl('reset'); sh(f'am force-stop {PKG}'); d = f'/data/data/{PKG}/files/dictees'
    import math
    open('/tmp/essai1.pcm', 'wb').write(b''.join(struct.pack('<h', int(9000 * math.sin(i * .09))) for i in range(16000 * 5)))
    json.dump({'key': 's4', 'title': 'Nettoyage'}, open('/tmp/essai1.json', 'w'))
    for e in ('pcm', 'json'): adb('push', f'/tmp/essai1.{e}', f'{d}/essai1.{e}')
    u = sh(f'stat -c %u:%g /data/data/{PKG}/files').strip(); sh(f'chown {u} {d}/essai1.*; restorecon -R {d}')
    air(True); start('--es', 'open', 's4'); check('dictee retrouvee apres un arret brutal', bool(wait('0:05', 10) or wait('dictée', 3)), texts()); shot('dictee_retrouvee'); air(False)
    r = until(lambda: posts('/api/voice/file'), 45); check('l’audio est monte puis transcrit', bool(r) and bool(posts('/api/upload-chunk')), posts()); check('le texte revient dans la saisie', bool(wait('phrase dictée sans réseau', 12)), texts()); shot('dictee_rendue')

def serveur_injoignable():
    ctl('mode?m=down'); time.sleep(1); start('--es', 'open', 's5'); time.sleep(6); check('serveur eteint : bandeau', bool(wait('Hors ligne', 25)), texts()); ctl('reset')
    check('message ecrit', ecrire('serveur eteint'), texts()); ctl('mode?m=ok'); r = until(lambda: posts('/api/send'), 70)
    check('part tout seul quand le serveur revient', [x['body'].get('text') for x in (r or [])] == ['serveur eteint'], r)
    ctl('mode?m=slow'); ctl('reset'); check('message sur reseau lent', ecrire('reseau lent'), texts()); r = until(lambda: posts('/api/send'), 40); time.sleep(8); r = posts('/api/send'); ctl('mode?m=ok')
    check('reseau lent : une seule execution', len([x for x in r if not x['dup']]) == 1, r); shot('reseau_lent')

def trou():
    """24/12 : tunnel, ascenseur : le reseau est « la » mais rien ne revient ; le serveur a deja execute. Rien de perdu, rien en double."""
    ctl('reset'); start('--es', 'open', 'gg1'); wait('Page contact', 12); time.sleep(2); ctl('mode?m=trou'); t0 = time.time(); b = field(); tapb(b); time.sleep(.6); typ('dans le tunnel'); s = find('Envoyer'); check('message ecrit dans le tunnel', bool(s)); s and tapb(s)
    vu = [] # photos rapprochees : le message ne doit jamais disparaitre de l'ecran (bulle normale, puis « Gardé »)
    for i in range(7): time.sleep(.6); shot(f'trou{i}'); vu.append((round(time.time() - t0, 1), bool(find('dans le tunnel'))))
    x = find('✕', True); s = field(); print('       visible ?', vu, flush=True); check('il reste affiche', all(v for _, v in vu), vu); check('la bulle en attente est montree en entier', bool(x and s) and x[3] <= s[1], (x, s)); b = wait('Hors ligne', 60); print('       bandeau apres', round(time.time() - t0), 's', flush=True); check('l’appli finit par dire « Hors ligne »', bool(b), texts()); shot('trou_bandeau')
    ctl('mode?m=ok'); r = until(lambda: len(posts('/api/send')) > 1 and posts('/api/send'), 60); time.sleep(8); r = posts('/api/send'); print('       envois recus :', [(x['body'].get('text'), 'double ignore' if x['dup'] else 'execute') for x in r], flush=True)
    check('execute une seule fois', [x['body'].get('text') for x in r if not x['dup']] == ['dans le tunnel'], r); check('plus rien en attente', bool(until(lambda: not find('en attente, rien') and not find('Hors ligne'), 30)), texts())

def mesures():
    """demarrage a froid, memoire, images pendant un defilement"""
    ctl('reset'); start('--ez', 'sessions', 'true'); wait('Corriger le menu', 10); v = []
    for _ in range(5): sh(f'am force-stop {PKG}'); time.sleep(1.5); m = re.search(r'TotalTime: (\d+)', sh(f'am start -W -n {ACT} --es open gg2')); v.append(int(m.group(1)) if m else 0); time.sleep(2)
    ref = [] # la machine d'essai est lente : on se compare a une appli d'Android, pas a un chiffre fixe ; 24/12 : meme APK = 2,06 puis 2,02 puis 0,95 fois, d'ou 2,5
    for _ in range(3): sh('am force-stop com.android.settings'); time.sleep(1); m = re.search(r'TotalTime: (\d+)', sh('am start -W -n com.android.settings/.Settings')); ref.append(int(m.group(1)) if m else 0); time.sleep(1)
    start('--es', 'open', 'gg2'); v.sort(); ref.sort(); print('       demarrage a froid, ms :', v, '; Reglages d’Android :', ref, flush=True); check('demarrage : au plus 2,5 fois celui des Reglages', 0 < v[2] < 2.5 * ref[1], (v, ref)); wait('Message', 5); sh(f'dumpsys gfxinfo {PKG} reset')
    for i in range(8): a, z = (.35, .75) if i < 5 else (.75, .35); sh(f'input swipe {W // 2} {int(H * a)} {W // 2} {int(H * z)} 200')
    g = sh(f'dumpsys gfxinfo {PKG}'); print('       defilement :', ', '.join(re.findall(r'(?:Janky frames|Total frames rendered|50th percentile|90th percentile): [^\n]+', g)[:4]), flush=True)
    m = re.search(r'TOTAL PSS:\s+(\d+)', sh(f'dumpsys meminfo {PKG}')); print('       memoire :', int(m.group(1)) // 1024 if m else '?', 'Mo', flush=True)

def arriere_plan():
    sh('input keyevent 3'); time.sleep(2); ctl('reset'); g = sh(f'cmd jobscheduler run -f {PKG} 7302')
    r = until(lambda: ctl('journal')['gets'].get('/api/mails', 0) >= 2, 45); j = ctl('journal')['gets']
    check('mise a jour en arriere-plan : mails des 2 boites, comptes, serveurs', bool(r) and bool(until(lambda: ctl('journal')['gets'].get('/api/fleet'), 40)), (g, j)); print('       lu en arriere-plan :', json.dumps(ctl('journal')['gets']))

def moteur_dictee(): # 24/12 : Claude ou Google, reglage du serveur
    ctl('reset'); start('--es', 'open', 's1'); page(1); page(1); wait('Accueil', 8)
    for _ in range(8):
        if find('Paramètres'): break
        sh(f'input swipe {W // 2} {int(H * .8)} {W // 2} {int(H * .3)} 300'); time.sleep(.6)
    check('Paramètres ouverts', tap('Paramètres') and bool(wait('Moteur de la dictée', 8)), texts())
    check('réglage lu sur le serveur', bool(wait('prend le relais', 8)), texts()); shot('moteur_dictee')
    tap('Google', exact=True); r = until(lambda: posts('/api/settings'), 8)
    check('Google enregistré sur le serveur', bool(r) and r[-1]['body'].get('dictEngine') == 'google', r); time.sleep(1); shot('moteur_dictee_google'); sh('input keyevent 4')

def journal_erreurs():
    ctl('reset'); start('--es', 'open', 's1'); ctl('mode?m=e500'); [page(1) for _ in range(3)]; time.sleep(3); ctl('mode?m=ok'); start('--ez', 'sessions', 'true')
    r = until(lambda: posts('/api/errlog'), 45); check('les erreurs arrivent au journal du serveur', bool(r), posts())
    if r: print('       exemple :', json.dumps(r[0]['body'], ensure_ascii=False)[:400])

sh(f'wm size {SIZE}'); sh(f'wm density {DPI}'); time.sleep(2)
W, H = struct.unpack('>II', adb('exec-out', 'screencap', '-p', out=True)[16:24]); print(f'ecran reel {W}x{H}, demande {SIZE}', flush=True) # un geste calcule sur un faux ecran part de la barre du bas = retour a l'accueil
for k in ('window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'): sh(f'settings put global {k} 0')
sh('logcat -b crash -c')
STEPS = [connexion, connexion_perdue, ecrans_en_ligne, chantiers, google, bascule_moteur, commande_a_autoriser, poche, clavier, couche, ecran_recree, rotations, gros_collage, recherche, serveur_detail, reset_compte, archiver_dev, mail_vers_ia, panneau_rapide, touche_1er_appui, touches, lecture, notification_apres_retour, micro_muet, hors_ligne, appli_tuee_puis_reseau, coupures, dictee_hors_ligne, dictee_interrompue, moteur_dictee, serveur_injoignable, trou, mesures, arriere_plan, journal_erreurs, connexion_google]
only = sys.argv[4].split(',') if len(sys.argv) > 4 and sys.argv[4] else None
for s in STEPS:
    if only is None or s.__name__ in only or s is connexion: step(s)
air(False)
print(('ESSAI OK' if not bad else f'ESSAI : {len(bad)} ECHEC(S) : ' + ' ; '.join(bad)), flush=True); sys.exit(1 if bad else 0)
