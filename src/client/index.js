// Client-Bibliothek des Kerns. Das Spiel ruft nur createCore(...) und dann createRoom(...).
import { validatePlugin, CORE_VERSION } from '../shared/engine.js';
import { LocalRoom } from './local-room.js';
import { RemoteRoom, seatKeyStore } from './remote-room.js';
import { inlineAi, workerAi } from './ai.js';

export { LocalRoom } from './local-room.js';
export { RemoteRoom, seatKeyStore } from './remote-room.js';
export { createAuth, inAppWebView } from './auth.js';
export { createDiag } from './diag.js';
export { createStore } from './store.js';
export { createNavigation } from './navigation.js';
export { saveFile, openFile, appBridge, safeName, FILE_LIMIT } from './files.js';
export { checkName, sameName, MAX_NAME } from '../shared/names.js';
export { CORE_VERSION } from '../shared/engine.js';

/**
 * @param {object} cfg
 * @param {object} cfg.plugin  Plugin-Objekt (API 1)
 * @param {string|URL} [cfg.pluginUrl] URL des Plugin-Moduls; damit rechnet die KI im Web Worker
 * @param {object} [cfg.room]  Einstellungen für LocalRoom (aiDelay, budgetMs, Timer)
 * @param {string} [cfg.base]  Basis-URL des Spiel-Servers; Standard: Herkunft der Seite
 * @param {object} [cfg.keys]  Speicher für Sitz-Schlüssel; Standard: localStorage
 * @param {object} [cfg.auth]  Anmeldung aus createAuth(); ohne sie spielt das Gerät online als Gast
 */
export function createCore({ plugin, pluginUrl, room = {}, base = globalThis.location?.origin, keys, remote = {}, auth = null }) {
  validatePlugin(plugin);
  const canWorker = typeof Worker !== 'undefined' && pluginUrl;
  const ai = plugin.ai ? (canWorker ? workerAi(plugin, pluginUrl) : inlineAi(plugin)) : null;
  const deps = { ai, ...room };
  let store = keys;
  const keyStore = () => (store ??= seatKeyStore());
  return {
    version: CORE_VERSION,
    plugin,
    /** Neue Partie. Mit Einladen-Sitz online (RemoteRoom), sonst lokal (LocalRoom). */
    async createRoom({ options, seats, seed }) {
      if (seats.some((s) => s.kind === 'invite')) {
        const room = await RemoteRoom.create({ plugin, base, keys: keyStore(), auth, options, seats, ...remote });
        return room.ready;
      }
      return LocalRoom.create(plugin, { options, seats, seed }, deps);
    },
    /** Online-Partie über ihren Code öffnen (Einladungslink oder Wiedereinstieg). */
    async joinRoom(code) {
      return new RemoteRoom({ plugin, code, base, keys: keyStore(), auth, ...remote }).connect().ready;
    },
    /** Vorschau einer Online-Partie ohne Verbindung. */
    previewRoom(code) {
      return RemoteRoom.preview({ base, code, ...(remote.fetchImpl ? { fetchImpl: remote.fetchImpl } : {}) });
    },
    /** Codes der Online-Partien, für die dieses Gerät einen Sitz-Schlüssel hat. */
    myRemoteCodes() {
      return keyStore().codes();
    },
    /** Online-Partien des Kontos auf allen Geräten (nur angemeldet). */
    async myAccountGames() {
      return auth ? auth.myGames() : [];
    },
    auth,
    /** Gespeicherte lokale Partie wieder öffnen, auch nach einem Update der Regeln. */
    restoreRoom(snapshot) {
      return LocalRoom.restore(plugin, snapshot, deps);
    },
    close() {
      ai?.close();
    },
  };
}
