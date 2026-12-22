// Web Worker für KI-Züge. Lädt das Plugin über die URL aus der init-Nachricht.
import { chooseAi } from '../shared/engine.js';

let pluginPromise = null;

self.onmessage = async (ev) => {
  const msg = ev.data;
  if (msg.t === 'init') {
    pluginPromise = import(msg.pluginUrl).then((m) => m.default);
    return;
  }
  if (msg.t === 'choose') {
    try {
      const plugin = await pluginPromise;
      const move = chooseAi(plugin, msg.state, msg.seat, msg.level, msg.opts);
      self.postMessage({ id: msg.id, move });
    } catch (e) {
      self.postMessage({ id: msg.id, error: String(e?.message || e) });
    }
  }
};
