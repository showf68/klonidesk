#!/usr/bin/env python3
# Qui a mange le quota ? Par DISCUSSION : « cette discussion = X % du quota 7 j du compte ».
# Usage : python3 tools/quota-qui.py [depuis_UTC] [dossier_compte] [nb]
#   depuis_UTC     ex. 2026-11-29T12 (defaut : debut de la semaine 7 j du compte, lu dans rate.json)
#   dossier_compte ~/.claude (compte principal, defaut) ou ~/.local/share/klonidesk/accounts/<id>
# Methode : poids = cout equivalent API (jetons x tarif du modele) lu dans les transcripts Claude Code (historique complet) ;
# part de chaque discussion = son poids / poids total de la periode, multipliee par le % 7 j REEL du compte (rate.json).
# ⚠ ORDRE DE GRANDEUR : le quota Anthropic n'est pas publie ; les tarifs ci-dessous sont des hypotheses (Opus ~1,7x Sonnet).
import json, glob, os, re, sys, time, collections, datetime
D = os.environ.get('KLONIDESK_DATA') or (os.path.join(os.environ.get('LOCALAPPDATA') or os.path.expanduser('~/AppData/Local'), 'KloniDesk') if os.name == 'nt' else os.path.expanduser('~/.local/share/klonidesk'))  # 11/12 : Windows = %LOCALAPPDATA%/KloniDesk
D = D.rstrip('/' + chr(92)) + os.sep
def load(p, d):
    for _ in range(5):
        try: return json.load(open(p))
        except Exception: time.sleep(0.5)
    return d
a = sys.argv[1:]
cfg = os.path.expanduser(a[1]) if len(a) > 1 else os.path.expanduser('~/.claude')
nb = int(a[2]) if len(a) > 2 else 15
rates = load(D + 'rate.json', {})
alias = '9108488' if cfg.rstrip('/').endswith('.claude') else None
rate = rates.get(alias) if alias else None
d7 = ((rate or {}).get('unifiedWindows') or {}).get('seven_day') or {}
pct = round(d7.get('utilization', 0) * 100) if d7 else None
if a and a[0] and a[0] != '-': start = a[0]
elif d7.get('resetsAt'): start = datetime.datetime.fromtimestamp(d7['resetsAt'] - 7 * 86400, datetime.timezone.utc).strftime('%Y-%m-%dT%H')
else: start = (datetime.datetime.utcnow() - datetime.timedelta(days=7)).strftime('%Y-%m-%dT%H')
t0 = datetime.datetime.fromisoformat(start.ljust(13, '0') + ':00').replace(tzinfo=datetime.timezone.utc).timestamp()
sess = load(D + 'sessions.json', [])
title = {s['resume']: s.get('title') or '' for s in sess if isinstance(s, dict) and s.get('resume')}
for t in load(D + 'taches.json', []):  # sessions de taches : titre de la tache
    for s in sess:
        if isinstance(s, dict) and s.get('id') == t.get('sessionId') and s.get('resume'): title[s['resume']] = '⏰ ' + t['title']
P = {'haiku': (1, 5, 1.25, .10), 'sonnet': (3, 15, 3.75, .30), 'opus': (5, 25, 6.25, .50), 'fable': (10, 50, 12.5, 1)}
seen = set(); W = collections.defaultdict(float); N = collections.Counter(); M = collections.defaultdict(collections.Counter)
DAYS = collections.defaultdict(collections.Counter); FIRST = {}
for f in glob.glob(os.path.join(cfg, 'projects', '**', '*.jsonl'), recursive=True):
    if os.path.getmtime(f) < t0: continue
    mm = re.search(r'projects/([^/]+)/([0-9a-f-]{36})', f)
    if not mm: continue
    key = mm.group(2)
    for l in open(f, errors='ignore'):
        if '"usage"' not in l: continue
        try: d = json.loads(l)
        except Exception: continue
        ts = d.get('timestamp', ''); m = d.get('message') or {}; u = m.get('usage')
        if not u or ts < start: continue
        k = (m.get('id'), d.get('requestId'))
        if k[0] and k in seen: continue
        seen.add(k)
        fam = next((x for x in P if x in (m.get('model') or '')), 'sonnet'); p = P[fam]
        cc = u.get('cache_creation') or {}; c5 = cc.get('ephemeral_5m_input_tokens', 0) if cc else 0  # 06/12 : Claude Code ecrit son cache en 1 h (2x l'entree), pas 5 min (1,25x)
        cw = u.get('cache_creation_input_tokens', 0)
        w = (u.get('input_tokens', 0) * p[0] + u.get('output_tokens', 0) * p[1] + c5 * p[2] + (cw - c5) * 2 * p[0] + u.get('cache_read_input_tokens', 0) * p[3]) / 1e6
        W[key] += w; N[key] += 1; M[key][fam] += w; DAYS[key][ts[:10]] += w
        FIRST.setdefault(key, f)
def first_msg(f):
    try:
        for l in open(f, errors='ignore'):
            d = json.loads(l)
            if d.get('type') == 'user' and not d.get('isSidechain'):
                c = d['message'].get('content'); c = c if isinstance(c, str) else ''.join(x.get('text', '') for x in c if isinstance(x, dict))
                if c.strip() and not c.startswith('<'):
                    mt = re.match(r'\[Tache planifiee KloniDesk « (.+?) »', c)
                    return ('⏰ ' + mt.group(1)[:50]) if mt else c.strip().replace('\n', ' ')[:55]
    except Exception: pass
    return '?'
tot = sum(W.values()) or 1
print('Depuis %s UTC - %d discussions - poids total ~%d $ eq.API - quota 7 j du compte : %s' % (start, len(W), tot, ('%d %%' % pct) if pct is not None else 'inconnu'))
fam_tot = collections.Counter()
for k in M:
    for fm, v in M[k].items(): fam_tot[fm] += v
print('Par modele :', ', '.join('%s %d %%' % (fm, round(100 * v / tot)) for fm, v in fam_tot.most_common()))
NAME = {k: (title.get(k) or first_msg(FIRST[k])) for k in W}
tk = sum(v for k, v in W.items() if NAME[k].startswith('⏰')); tkn = sum(1 for k in W if NAME[k].startswith('⏰'))
print('Taches planifiees : %d sessions = %.1f %% du total (~%.1f %% du quota 7 j)' % (tkn, 100 * tk / tot, (100 * tk / tot * pct / 100) if pct is not None else 0))
print('%-6s %-8s %-9s %-6s %s' % ('% 7j', 'part', 'modele', 'appels', 'discussion'))
for k, v in sorted(W.items(), key=lambda x: -x[1])[:nb]:
    share = v / tot; real = ('%4.1f' % (share * pct)) if pct is not None else '  ? '
    mdl = M[k].most_common(1)[0][0]
    name = NAME[k]
    jours = ' '.join('%s:%d%%' % (dd[5:], round(100 * x / v)) for dd, x in sorted(DAYS[k].items()))
    print('%-6s %-8s %-9s %-6d %s  [%s] (%s)' % (real, '%.1f %%' % (100 * share), mdl, N[k], name, k[:8], jours))
small = sum(v for k, v in W.items() if k not in dict(sorted(W.items(), key=lambda x: -x[1])[:nb]))
print('Autres (%d petites) : %.1f %% du total' % (max(0, len(W) - nb), 100 * small / tot))
