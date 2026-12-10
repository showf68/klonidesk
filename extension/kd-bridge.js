// Pont universel KloniDesk <-> Extension Chrome (09/12) : permet a N'IMPORTE QUEL domaine auto-heberge (HTTPS, LAN, Tailscale)
// de relier l'extension sans aucun domaine en dur dans manifest.json. Quitte immediatement sur toute autre page.
(() => {
  if (!document.querySelector('meta[name="kloni-ver"]')) return;
  if (!window.__kdBridgeInstalled) {
    window.__kdBridgeInstalled = true;
    window.addEventListener('message', e => {
      if (e.source !== window || !e.data || e.data.__kdExt !== 1 || !e.data.id) return;
      const id = e.data.id, msg = e.data.msg;
      try {
        // Brain 10/12 : liste blanche d'ordres ET drapeau pose APRES la copie (la page pouvait ecraser __kdBridge:false et atteindre d'autres ordres)
        const op = msg && typeof msg.op === 'string' ? msg.op : '';
        if (!/^(hello|pair|pc|kick)$/.test(op)) { window.postMessage({ __kdExtRes: 1, id, res: { error: 'ordre refuse' } }, location.origin); return; }
        chrome.runtime.sendMessage(Object.assign({}, msg, { __kdBridge: 1 }), res => {
          void chrome.runtime.lastError;
          window.postMessage({ __kdExtRes: 1, id, res: res || null }, location.origin);
        });
      } catch (err) {
        window.postMessage({ __kdExtRes: 1, id, res: null }, location.origin);
      }
    });
  }
  // Signale a la page deja ouverte que l'extension vient d'etre chargee/reinjectee -> liaison immediate sans F5
  try { window.postMessage({ __kdExtReady: 1 }, location.origin); } catch (e) { /* rien */ }
})();
