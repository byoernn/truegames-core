// KI-Anbindung im Browser: Web Worker, wenn möglich, sonst im Haupt-Thread.
import { chooseAi } from '../shared/engine.js';

/** KI im selben Thread (Node, Tests, alte Browser). */
export function inlineAi(plugin) {
  return {
    choose: async (state, seat, level, opts) => chooseAi(plugin, state, seat, level, opts),
    close() {},
  };
}

/**
 * KI in einem Modul-Web-Worker. Der Worker lädt das Plugin selbst über `pluginUrl`.
 * Fällt auf inlineAi zurück, wenn der Worker nicht startet.
 */
export function workerAi(plugin, pluginUrl) {
  let worker = null;
  let failed = false;
  let next = 1;
  const pending = new Map();
  const fallback = inlineAi(plugin);
  const start = () => {
    if (worker || failed) return;
    try {
      worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (ev) => {
        const p = pending.get(ev.data.id);
        if (!p) return;
        pending.delete(ev.data.id);
        if (ev.data.error) p.reject(new Error(ev.data.error));
        else p.resolve(ev.data.move);
      };
      worker.onerror = () => {
        failed = true;
        worker?.terminate();
        worker = null;
        for (const [, p] of pending) p.retry();
        pending.clear();
      };
      worker.postMessage({ t: 'init', pluginUrl: String(pluginUrl) });
    } catch {
      failed = true;
      worker = null;
    }
  };
  return {
    choose(state, seat, level, opts) {
      start();
      if (!worker) return fallback.choose(state, seat, level, opts);
      return new Promise((resolve, reject) => {
        const id = next++;
        pending.set(id, { resolve, reject, retry: () => fallback.choose(state, seat, level, opts).then(resolve, reject) });
        worker.postMessage({ t: 'choose', id, state, seat, level, opts });
      });
    },
    close() {
      worker?.terminate();
      worker = null;
    },
  };
}
