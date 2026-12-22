// Client-Bibliothek des Kerns. Das Spiel ruft nur createCore(...) und dann createRoom(...).
import { validatePlugin, CORE_VERSION } from '../shared/engine.js';
import { LocalRoom } from './local-room.js';
import { inlineAi, workerAi } from './ai.js';

export { LocalRoom } from './local-room.js';
export { checkName, sameName, MAX_NAME } from '../shared/names.js';
export { CORE_VERSION } from '../shared/engine.js';

/**
 * @param {object} cfg
 * @param {object} cfg.plugin  Plugin-Objekt (API 1)
 * @param {string|URL} [cfg.pluginUrl] URL des Plugin-Moduls; damit rechnet die KI im Web Worker
 * @param {object} [cfg.room]  Einstellungen für LocalRoom (aiDelay, budgetMs, Timer)
 */
export function createCore({ plugin, pluginUrl, room = {} }) {
  validatePlugin(plugin);
  const canWorker = typeof Worker !== 'undefined' && pluginUrl;
  const ai = plugin.ai ? (canWorker ? workerAi(plugin, pluginUrl) : inlineAi(plugin)) : null;
  const deps = { ai, ...room };
  return {
    version: CORE_VERSION,
    plugin,
    /** Neue Partie. Mit Einladen-Sitz online (ab M4, bis dahin Fehler invite_needs_remote). */
    async createRoom({ options, seats, seed }) {
      return LocalRoom.create(plugin, { options, seats, seed }, deps);
    },
    /** Gespeicherte lokale Partie wieder öffnen. */
    restoreRoom(snapshot) {
      return LocalRoom.restore(plugin, snapshot, deps);
    },
    close() {
      ai?.close();
    },
  };
}
