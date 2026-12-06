#!/usr/bin/env python3
# Portier « a la demande » pour un serveur MCP stdio (KloniDesk, 23/11/2026, l’auteur : « je veux que les MCP se reveillent
# seulement si j'en ai besoin »). Mesure du 23/11 : chaque session gardait Gmail 84 Mo + MySQL 81 + banque 67 + navigateur ~190 Mo
# en vie, utilises ou non (18 sessions = plusieurs Go).
#
# Ce portier (~10 Mo, Python sans paquet) se fait passer pour le serveur aupres de Claude :
#  - initialize / tools/list : repondus TOUT DE SUITE depuis un cache (liste des outils gardee de la derniere fois) ;
#  - premier vrai appel (tools/call, ou tools/list sans cache) : il lance le vrai serveur, lui fait sa poignee de main, puis relaie ;
#  - apres --idle secondes sans demande en cours, il arrete le vrai serveur (relance au prochain appel).
# Usage : mcp-lazy.py --name <nom> [--idle 600] [--cache DIR] -- <commande du vrai serveur> [args...]
# Securite : aucune entree reseau ; la commande vient de la configuration ; le cache ne contient que la liste publique des outils.
import hashlib, json, os, subprocess, sys, threading, time

WAKE = {'tools/call', 'tools/list', 'resources/read', 'resources/subscribe', 'prompts/get', 'completion/complete'}  # demandes qui reveillent le vrai outil

def main():
    argv = sys.argv[1:]
    if '--' not in argv:
        sys.stderr.write('usage: mcp-lazy.py --name N [--idle S] -- commande...\n'); sys.exit(2)
    i = argv.index('--'); opts, cmd = argv[:i], argv[i + 1:]
    o = dict(zip(opts[0::2], opts[1::2]))
    name = o.get('--name', 'mcp'); idle = float(o.get('--idle', '600'))
    cdir = o.get('--cache') or os.path.join(os.path.expanduser('~'), '.cache', 'klonidesk', 'mcp-lazy')
    key = hashlib.sha1(json.dumps([name, cmd]).encode()).hexdigest()[:16]
    cfile = os.path.join(cdir, name + '-' + key + '.json')
    out_lock = threading.Lock()

    def emit(msg):
        with out_lock:
            sys.stdout.write(json.dumps(msg, ensure_ascii=False) + '\n'); sys.stdout.flush()

    def load_cache():
        try:
            with open(cfile, encoding='utf-8') as f: return json.load(f)
        except Exception: return None

    def save_cache(**kw):
        c = load_cache() or {}
        c.update(kw)
        try:
            os.makedirs(cdir, exist_ok=True)
            tmp = cfile + '.tmp'
            with open(tmp, 'w', encoding='utf-8') as f: json.dump(c, f, ensure_ascii=False)
            os.replace(tmp, cfile)
        except Exception: pass

    st = {'proc': None, 'init_params': None, 'pending': {}, 'last': time.time(), 'ready': threading.Event(), 'seq': 0}
    lock = threading.Lock()

    def reader(p):
        # reponses du vrai serveur -> Claude ; la reponse a NOTRE initialize (id interne) n'est pas relayee
        for line in p.stdout:
            line = line.strip()
            if not line: continue
            try: m = json.loads(line)
            except Exception: continue
            mid = m.get('id')
            if isinstance(mid, str) and mid.startswith('lazy-init-'):
                if 'result' in m: save_cache(caps=m['result'].get('capabilities'), info=m['result'].get('serverInfo'))
                st['ready'].set(); continue
            if mid is not None and 'method' not in m:
                with lock: meth = st['pending'].pop(json.dumps(mid), None)
                if meth == 'tools/list' and 'result' in m: save_cache(tools=m['result'])
                st['last'] = time.time()
            emit(m)
        # le vrai serveur est parti : les demandes en cours recoivent une erreur (sinon Claude attendrait pour toujours)
        with lock:
            pend = list(st['pending'].keys()); st['pending'].clear()
            if st['proc'] is p: st['proc'] = None
        for k in pend:
            emit({'jsonrpc': '2.0', 'id': json.loads(k), 'error': {'code': -32603, 'message': 'serveur MCP ' + name + ' arrete'}})

    def ensure():
        with lock:
            if st['proc'] and st['proc'].poll() is None: return st['proc']
            st['ready'].clear()
            p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=None, text=True, bufsize=1)
            st['proc'] = p
        threading.Thread(target=reader, args=(p,), daemon=True).start()
        st['seq'] += 1
        params = st['init_params'] or {'protocolVersion': '2024-11-05', 'capabilities': {}, 'clientInfo': {'name': 'mcp-lazy', 'version': '1'}}
        send_real(p, {'jsonrpc': '2.0', 'id': 'lazy-init-%d' % st['seq'], 'method': 'initialize', 'params': params})
        st['ready'].wait(60)
        send_real(p, {'jsonrpc': '2.0', 'method': 'notifications/initialized'})
        return p

    def send_real(p, m):
        try: p.stdin.write(json.dumps(m, ensure_ascii=False) + '\n'); p.stdin.flush()
        except Exception: pass

    def reaper():
        while True:
            time.sleep(15)
            with lock:
                p = st['proc']; busy = bool(st['pending'])
            if p and p.poll() is None and not busy and time.time() - st['last'] > idle:
                try: p.stdin.close()
                except Exception: pass
                try: p.terminate(); p.wait(5)
                except Exception:
                    try: p.kill()
                    except Exception: pass
                with lock:
                    if st['proc'] is p: st['proc'] = None
    threading.Thread(target=reaper, daemon=True).start()

    for line in sys.stdin:
        line = line.strip()
        if not line: continue
        try: m = json.loads(line)
        except Exception: continue
        meth, mid = m.get('method'), m.get('id')
        st['last'] = time.time()
        if meth == 'initialize':
            st['init_params'] = m.get('params')
            c = load_cache() or {}
            caps = {'tools': (c.get('caps') or {}).get('tools') or {}}  # outils seulement : rien qui force un demarrage
            emit({'jsonrpc': '2.0', 'id': mid, 'result': {'protocolVersion': (m.get('params') or {}).get('protocolVersion', '2024-11-05'),
                  'capabilities': caps, 'serverInfo': c.get('info') or {'name': name, 'version': 'lazy'}}})
            continue
        if meth == 'notifications/initialized': continue
        if meth == 'ping' and mid is not None:
            emit({'jsonrpc': '2.0', 'id': mid, 'result': {}}); continue
        if meth == 'tools/list' and mid is not None and not (st['proc'] and st['proc'].poll() is None):
            c = load_cache()
            if c and c.get('tools') is not None:
                emit({'jsonrpc': '2.0', 'id': mid, 'result': c['tools']}); continue
        if meth in ('resources/list', 'prompts/list', 'resources/templates/list') and not (st['proc'] and st['proc'].poll() is None):
            emit({'jsonrpc': '2.0', 'id': mid, 'result': {{'resources/list': 'resources', 'prompts/list': 'prompts'}.get(meth, 'resourceTemplates'): []}}); continue
        # 23/11 : Claude Code envoie aussi « server/discover » au demarrage ; les vrais outils repondent « Method not found ».
        # Seul un VRAI travail reveille l'outil ; le reste, le portier y repond lui-meme (comme l'outil le ferait).
        if mid is not None and meth and meth not in WAKE and not (st['proc'] and st['proc'].poll() is None):
            if meth == 'logging/setLevel': emit({'jsonrpc': '2.0', 'id': mid, 'result': {}})
            else: emit({'jsonrpc': '2.0', 'id': mid, 'error': {'code': -32601, 'message': 'Method not found'}})
            continue
        if meth and meth.startswith('notifications/') and not (st['proc'] and st['proc'].poll() is None):
            continue  # annulation d'une demande d'un serveur arrete : rien a faire
        if not (st['proc'] and st['proc'].poll() is None):
            try:  # journal des reveils : quelle demande a reveille quel outil (diagnostic, une ligne par reveil)
                os.makedirs(cdir, exist_ok=True)
                with open(os.path.join(cdir, 'reveils.log'), 'a', encoding='utf-8') as f: f.write(time.strftime('%Y-%m-%d %H:%M:%S') + ' ' + name + ' ' + str(meth) + ' pid=' + str(os.getpid()) + '\n')
            except Exception: pass
        p = ensure()
        if mid is not None and meth:
            with lock: st['pending'][json.dumps(mid)] = meth
        send_real(p, m)
    # Claude a ferme : on arrete le vrai serveur
    p = st['proc']
    if p and p.poll() is None:
        try: p.terminate()
        except Exception: pass

if __name__ == '__main__':
    main()
