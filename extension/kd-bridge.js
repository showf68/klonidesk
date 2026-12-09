// Pont universel KloniDesk <-> Extension Chrome (09/12) : permet a N'IMPORTE QUEL domaine auto-heberge (HTTPS, LAN, Tailscale)
// de relier l'extension sans aucun domaine en dur dans manifest.json. Quitte immediatement sur toute autre page.
(() => {
  if (!document.querySelector('meta[name="kloni-ver"]')) return;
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
})();
