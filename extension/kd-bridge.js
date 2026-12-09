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
        chrome.runtime.sendMessage(Object.assign({ __kdBridge: 1 }, msg || {}), res => {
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
