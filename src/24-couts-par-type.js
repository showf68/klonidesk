'use strict';
// ---------- Couts par type de travail (19/11, idee 27 de docs/idees-gui.html) ----------
// Lit les conversations des 7 derniers jours (~/.claude/projects/*/*.jsonl) : chaque reponse de l'assistant est rangee
// selon l'outil qu'elle utilise (aucun outil = discussion) et pesee par ses jetons (entree 1, creation de cache 1,25,
// cache lu 0,1, sortie 5 : proportions du tarif). Resultat en part relative ; cache 10 min.
let kindCache = null;
const KIND_OF = n => /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(n) ? 'code' : /^(Read|Grep|Glob|LS)$/.test(n) ? 'lecture' : /^(Bash|PowerShell|BashOutput|KillShell)$/.test(n) ? 'commandes'
  : /^(Agent|Task)$/.test(n) ? 'agents' : /^(WebFetch|WebSearch)$|chrome|playwright/i.test(n) ? 'web' : 'autre';
let kindBusy = null; // un seul calcul a la fois : les demandes simultanees attendent le meme resultat (/brain 19/11)
function costsByKind() {
  if (kindCache && Date.now() - kindCache.t < 600000) return Promise.resolve(kindCache.v);
  if (!kindBusy) kindBusy = costsByKindRun().finally(() => { kindBusy = null; });
  return kindBusy;
}
async function costsByKindRun() {
  let budget = 400 * 1024 * 1024;
  const since = Date.now() - 7 * 86400000, w = {}; let turns = 0;
  try {
    for (const d of fs.readdirSync(PROJECTS_DIR)) {
      let files = []; try { files = fs.readdirSync(path.join(PROJECTS_DIR, d)).filter(f => f.endsWith('.jsonl')); } catch (e) { continue; }
      for (const f of files) {
        const p = path.join(PROJECTS_DIR, d, f); let st; try { st = fs.statSync(p); } catch (e) { continue; }
        if (st.mtimeMs < since || st.size > 60 * 1024 * 1024) continue;
        if ((budget -= st.size) < 0) break;
        let txt = ''; try { txt = await fs.promises.readFile(p, 'utf8'); } catch (e) { continue; }
        await new Promise(r => setImmediate(r)); // laisse respirer le serveur entre deux fichiers
        let nl = 0;
        for (const line of txt.split('\n')) {
          if (++nl % 3000 === 0) await new Promise(r => setImmediate(r)); // un gros fichier ne bloque pas le serveur
          if (line.indexOf('"type":"assistant"') < 0 || line.indexOf('"usage"') < 0) continue;
          let o; try { o = JSON.parse(line); } catch (e) { continue; }
          if (o.timestamp && Date.parse(o.timestamp) < since) continue;
          const m = o.message || {}, u = m.usage || {}; if (m.model === '<synthetic>') continue;
          const weight = (u.input_tokens || 0) + 1.25 * (u.cache_creation_input_tokens || 0) + 0.1 * (u.cache_read_input_tokens || 0) + 5 * (u.output_tokens || 0);
          const tools = (m.content || []).filter(c => c.type === 'tool_use').map(c => c.name);
          const k = tools.length ? KIND_OF(tools[0]) : 'discussion';
          w[k] = (w[k] || 0) + weight; turns++;
        }
      }
    }
  } catch (e) { log('couts-type', e.message); }
  const v = { turns, kinds: Object.entries(w).map(([k, x]) => ({ k, w: Math.round(x) })).sort((a, b) => b.w - a.w) };
  kindCache = { t: Date.now(), v };
  return v;
}
