// Gate: ein Durable Object pro Spiel. Begrenzt Anfragen pro Adress-Hash (docs/architektur.md, Kapitel 8.7)
// und zählt anonym pro Tag. Speichert keine IP-Adressen, nur Hashes mit Tages-Salz.
import { DurableObject } from 'cloudflare:workers';

export const GATE_LIMITS = {
  spontan: { max: 5, windowMs: 3600 * 1000 }, // neue Spontan-Partien pro Adress-Hash und Stunde
  account: { max: 10, windowMs: 3600 * 1000 }, // neue Partien pro pid und Stunde
  accountDay: { max: 50, windowMs: 24 * 3600 * 1000 }, // neue Partien pro pid und Tag
  exchange: { max: 30, windowMs: 3600 * 1000 }, // Anmeldungen und Geräte-Codes pro Adress-Hash und Stunde
  unknown: { max: 30, windowMs: 3600 * 1000 }, // Abfragen unbekannter Codes pro Adress-Hash und Stunde
};

export class Gate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS buckets (key TEXT PRIMARY KEY, count INTEGER NOT NULL, window_start INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS players (pid TEXT NOT NULL, code TEXT NOT NULL, seats TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (pid, code))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS daily (day TEXT NOT NULL, kind TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, kind))');
  }

  /** Zählt einen Versuch. Liefert true, wenn er erlaubt ist. */
  async hit(kind, who, limits = GATE_LIMITS) {
    const lim = limits[kind];
    if (!lim) return true;
    const now = Date.now();
    const key = `${kind}:${who}`;
    const row = this.sql.exec('SELECT count, window_start FROM buckets WHERE key = ?', key).toArray()[0];
    if (!row || now - row.window_start >= lim.windowMs) {
      this.sql.exec('INSERT OR REPLACE INTO buckets (key, count, window_start) VALUES (?, 1, ?)', key, now);
      this.#cleanup(now);
      return true;
    }
    if (row.count >= lim.max) return false;
    this.sql.exec('UPDATE buckets SET count = count + 1 WHERE key = ?', key);
    return true;
  }

  /** Anonymer Tageszähler (created, started, ended). 90 Tage. */
  async count(kind) {
    const day = new Date().toISOString().slice(0, 10);
    this.sql.exec('INSERT INTO daily (day, kind, count) VALUES (?, ?, 1) ON CONFLICT(day, kind) DO UPDATE SET count = count + 1', day, kind);
  }

  // ---------- Verzeichnis für „Meine Partien“ (pid → Codes) ----------
  async link(pid, code, seats) {
    this.sql.exec('INSERT INTO players (pid, code, seats, at) VALUES (?, ?, ?, ?) ON CONFLICT(pid, code) DO UPDATE SET seats = excluded.seats, at = excluded.at', pid, code, JSON.stringify(seats), Date.now());
  }
  async unlink(code, pid) {
    if (pid) this.sql.exec('DELETE FROM players WHERE code = ? AND pid = ?', code, pid);
    else this.sql.exec('DELETE FROM players WHERE code = ?', code);
  }
  async list(pid) {
    return this.sql.exec('SELECT code, seats, at FROM players WHERE pid = ? ORDER BY at DESC LIMIT 100', pid).toArray().map((r) => ({ code: r.code, seats: JSON.parse(r.seats), at: r.at }));
  }

  #cleanup(now) {
    // Höchstens einmal pro Stunde; löscht Zähler, deren Fenster länger als 24 h zurückliegt.
    if (this.lastCleanup && now - this.lastCleanup < 3600 * 1000) return;
    this.lastCleanup = now;
    this.sql.exec('DELETE FROM buckets WHERE window_start < ?', now - 24 * 3600 * 1000);
    const old = new Date(now - 90 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    this.sql.exec('DELETE FROM daily WHERE day < ?', old);
  }
}
