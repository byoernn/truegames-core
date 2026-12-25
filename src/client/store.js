// Speicher auf dem Gerät mit Version und Umstellung (docs/architektur.md, Kapitel 8.10).
// Ein Eintrag im localStorage pro Schlüssel, alle mit demselben Präfix. Die Version gilt für alle zusammen.
// localStorage kann fehlen, voll sein oder werfen (privater Modus, WebView). Der Speicher wirft nie, er meldet.

const VERSION_KEY = '$version';
const BACKUP_KEY = '$backup';

/**
 * @param {object} cfg
 * @param {string} cfg.prefix  Anfang aller Schlüssel, z. B. 'kk.v1.'
 * @param {number} [cfg.version]  Version des Formats, ab 1. Daten ohne Version gelten als 1.
 * @param {Object<number, (data: object) => object>} [cfg.migrate]  migrate[n] stellt alle Daten von n-1 auf n um
 * @param {object} [cfg.defaults]  Standardwerte je Schlüssel; gelten auch bei null und unlesbaren Daten
 * @param {(code: 'full'|'blocked'|'newer'|'migrate_failed') => void} [cfg.onProblem]  je Code höchstens einmal
 * @param {Storage} [cfg.storage]  Standard: localStorage
 */
export function createStore({ prefix, version = 1, migrate = {}, defaults = {}, onProblem = () => {}, storage } = {}) {
  if (typeof prefix !== 'string' || !prefix) throw new TypeError('prefix');
  if (!Number.isInteger(version) || version < 1) throw new TypeError('version');
  for (let n = 2; n <= version; n++) if (typeof migrate[n] !== 'function') throw new TypeError(`migrate[${n}]`);

  const reported = new Set();
  const report = (code) => { if (!reported.has(code)) { reported.add(code); onProblem(code); } };
  let ls = null;
  try { ls = storage ?? globalThis.localStorage ?? null; } catch { /* gesperrt */ }

  const parse = (raw) => { try { return raw == null ? null : JSON.parse(raw); } catch { return null; } };
  const raw = (key) => { try { return ls.getItem(prefix + key); } catch { return null; } };
  const fallbackOf = (key, fallback) => (fallback !== undefined ? fallback : structuredClone(defaults[key]));
  // Alle eigenen Einträge im Rohtext, ohne Version und Rückfallkopie.
  const entries = () => {
    const out = {};
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k?.startsWith(prefix) && k !== prefix + VERSION_KEY && k !== prefix + BACKUP_KEY) out[k.slice(prefix.length)] = ls.getItem(k);
    }
    return out;
  };

  /** 'ok', 'migrated', 'newer' (Daten einer neueren Version), 'failed' (Umstellung gescheitert) oder 'blocked' (kein Speicher). */
  let status = 'ok';
  try {
    if (!ls) throw new Error('no_storage');
    status = open();
  } catch {
    status = 'blocked';
  }
  if (status === 'blocked') report('blocked');
  if (status === 'newer') report('newer');
  if (status === 'failed') report('migrate_failed');
  // Bei 'newer' und 'failed' bleiben die Daten unberührt: nichts lesen, nichts schreiben.
  const usable = status === 'ok' || status === 'migrated';

  function open() {
    const before = entries();
    const mark = parse(ls.getItem(prefix + VERSION_KEY));
    const from = Number.isInteger(mark) ? mark : Object.keys(before).length ? 1 : version;
    if (from > version) return 'newer';
    if (from === version) return 'ok';

    let data = {};
    for (const [k, v] of Object.entries(before)) { const p = parse(v); if (p !== null) data[k] = p; }
    try {
      for (let n = from + 1; n <= version; n++) {
        data = migrate[n](data);
        if (!data || typeof data !== 'object' || Array.isArray(data)) return 'failed';
      }
      data = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined).map(([k, v]) => [k, JSON.stringify(v)]));
    } catch {
      return 'failed';
    }
    // Rückfallkopie. Passt sie nicht in den Speicher, läuft die Umstellung trotzdem: Der Rohtext liegt noch in before.
    const oldBackup = ls.getItem(prefix + BACKUP_KEY);
    try { ls.setItem(prefix + BACKUP_KEY, JSON.stringify({ version: from, entries: before })); } catch { /* voll */ }
    try {
      for (const k of Object.keys(before)) if (!(k in data)) ls.removeItem(prefix + k);
      for (const [k, v] of Object.entries(data)) if (v !== before[k]) ls.setItem(prefix + k, v);
      ls.setItem(prefix + VERSION_KEY, String(version));
      return 'migrated';
    } catch {
      // Alles zurück auf den alten Stand. Zuerst löschen, damit der alte Rohtext sicher wieder passt.
      ls.removeItem(prefix + BACKUP_KEY);
      for (const k of Object.keys(data)) ls.removeItem(prefix + k);
      for (const [k, v] of Object.entries(before)) ls.setItem(prefix + k, v);
      if (oldBackup !== null) try { ls.setItem(prefix + BACKUP_KEY, oldBackup); } catch { /* voll */ }
      return 'failed';
    }
  }

  return {
    get status() { return status; },

    /** Wert lesen. Fehlt er, ist er null oder unlesbar: fallback, sonst der Standardwert. */
    get(key, fallback) {
      return (usable ? parse(raw(key)) : null) ?? fallbackOf(key, fallback);
    },

    /** Wert schreiben. Liefert false, wenn er nicht gespeichert ist. */
    set(key, value) {
      if (!usable) return false;
      try {
        // Ein anderer Tab kann inzwischen eine neuere Version geladen und die Daten umgestellt haben.
        const mark = parse(ls.getItem(prefix + VERSION_KEY));
        if (Number.isInteger(mark) && mark > version) { report('newer'); return false; }
        ls.setItem(prefix + key, JSON.stringify(value));
        if (mark !== version) ls.setItem(prefix + VERSION_KEY, String(version));
        return true;
      } catch (e) {
        report(e?.name === 'QuotaExceededError' || e?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ? 'full' : 'blocked');
        return false;
      }
    },

    remove(key) {
      if (!usable) return;
      try { ls.removeItem(prefix + key); } catch { /* gesperrt */ }
    },

    /** Stand vor der letzten Umstellung: { version, entries } mit den Werten als Rohtext, oder null. */
    backup() {
      return ls ? parse(raw(BACKUP_KEY)) : null;
    },

    /** Alles mit diesem Präfix löschen, auch Version und Rückfallkopie. extra: weitere volle Schlüssel. */
    clearAll(extra = []) {
      try {
        const keys = [];
        for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k?.startsWith(prefix)) keys.push(k); }
        for (const k of [...keys, ...extra]) ls.removeItem(k);
      } catch { /* gesperrt */ }
    },
  };
}
