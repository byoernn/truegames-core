// Durable Objects von truegames-id. Aufruf per RPC (stub.methode()).
import { DurableObject } from 'cloudflare:workers';

/** Ein Konto: Login-Hashes, Passkeys, Zeitpunkte, Epoche für „überall abmelden“, optional ein Benutzername. Sonst nichts. */
export class Account extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
  }
  // Tabellen entstehen erst beim Anlegen; ein unbekanntes Konto hinterlässt keinen Speicher.
  #ensure() {
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY CHECK (id = 1), created INTEGER, last_used INTEGER, epoch INTEGER)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS logins (login TEXT PRIMARY KEY, provider TEXT, added INTEGER)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS passkeys (cred_id TEXT PRIMARY KEY, alg INTEGER, jwk TEXT, sign_count INTEGER, added INTEGER, last_used INTEGER)');
  }
  #meta() {
    if (!this.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'").toArray().length) return null;
    return this.sql.exec('SELECT created, last_used, epoch FROM meta WHERE id = 1').toArray()[0] || null;
  }
  async exists() { return !!this.#meta(); }
  async init() {
    if (this.#meta()) return false;
    this.#ensure();
    const now = Date.now();
    this.sql.exec('INSERT INTO meta (id, created, last_used, epoch) VALUES (1, ?, ?, 0)', now, now);
    return true;
  }
  async touch() { if (!this.#meta()) return null; this.sql.exec('UPDATE meta SET last_used = ? WHERE id = 1', Date.now()); }
  async epoch() { return this.#meta()?.epoch ?? -1; }
  async bumpEpoch() { if (!this.#meta()) return null; this.sql.exec('UPDATE meta SET epoch = epoch + 1 WHERE id = 1'); return this.#meta().epoch; }
  async addLogin(login, provider) { if (!this.#meta()) return null; this.sql.exec('INSERT OR IGNORE INTO logins (login, provider, added) VALUES (?, ?, ?)', login, provider, Date.now()); }
  async removeLogin(login) { if (!this.#meta()) return null; this.sql.exec('DELETE FROM logins WHERE login = ?', login); }
  async addPasskey(c) { if (!this.#meta()) return null; this.sql.exec('INSERT OR REPLACE INTO passkeys (cred_id, alg, jwk, sign_count, added, last_used) VALUES (?, ?, ?, ?, ?, ?)', c.credId, c.alg, JSON.stringify(c.jwk), c.signCount, Date.now(), Date.now()); }
  async passkey(credId) {
    if (!this.#meta()) return null;
    const r = this.sql.exec('SELECT alg, jwk, sign_count FROM passkeys WHERE cred_id = ?', credId).toArray()[0];
    return r ? { alg: r.alg, jwk: JSON.parse(r.jwk), signCount: r.sign_count } : null;
  }
  async usedPasskey(credId, signCount) { if (!this.#meta()) return null; this.sql.exec('UPDATE passkeys SET sign_count = ?, last_used = ? WHERE cred_id = ?', signCount, Date.now(), credId); }
  async removePasskey(credId) { if (!this.#meta()) return null; this.sql.exec('DELETE FROM passkeys WHERE cred_id = ?', credId); }
  #name() {
    if (!this.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'profile'").toArray().length) return null;
    return this.sql.exec('SELECT name FROM profile WHERE id = 1').toArray()[0]?.name ?? null;
  }
  /** Benutzername oder null. */
  async userName() { return this.#meta() ? this.#name() : null; } // nicht „name“: Stubs haben schon eine Eigenschaft name
  /** Benutzername setzen (geprüft vom Aufrufer); null löscht ihn. */
  async setName(name) {
    if (!this.#meta()) return null;
    this.sql.exec('CREATE TABLE IF NOT EXISTS profile (id INTEGER PRIMARY KEY CHECK (id = 1), name TEXT)');
    this.sql.exec('INSERT OR REPLACE INTO profile (id, name) VALUES (1, ?)', name);
    return true;
  }
  // ---- Sicherheit: zweiter Schritt, TOTP, Wiederherstellungscodes ----
  #hasSec() { return !!this.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'security'").toArray().length; }
  #ensureSec() {
    this.sql.exec('CREATE TABLE IF NOT EXISTS security (id INTEGER PRIMARY KEY CHECK (id = 1), require2 INTEGER DEFAULT 0, totp TEXT, totp_last INTEGER DEFAULT 0, totp_added INTEGER)');
    this.sql.exec('INSERT OR IGNORE INTO security (id) VALUES (1)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS recovery (hash TEXT PRIMARY KEY)');
  }
  #sec() {
    if (!this.#hasSec()) return { require2: false, totp: null, totpLast: 0, totpAdded: null, recoveryLeft: 0 };
    const r = this.sql.exec('SELECT require2, totp, totp_last, totp_added FROM security WHERE id = 1').toArray()[0] || {};
    const left = this.sql.exec('SELECT COUNT(*) AS n FROM recovery').toArray()[0]?.n ?? 0;
    return { require2: !!r.require2, totp: r.totp ?? null, totpLast: r.totp_last ?? 0, totpAdded: r.totp_added ?? null, recoveryLeft: left };
  }
  /** Interne Sicherheitsdaten (mit versiegeltem TOTP-Geheimnis); nur für den Worker. */
  async security() { return this.#meta() ? this.#sec() : null; }
  async setRequire2(on) { if (!this.#meta()) return null; this.#ensureSec(); this.sql.exec('UPDATE security SET require2 = ? WHERE id = 1', on ? 1 : 0); return true; }
  /** TOTP-Geheimnis (versiegelt) setzen; null entfernt es. */
  async setTotp(sealed) {
    if (!this.#meta()) return null;
    this.#ensureSec();
    this.sql.exec('UPDATE security SET totp = ?, totp_last = 0, totp_added = ? WHERE id = 1', sealed, sealed ? Date.now() : null);
    return true;
  }
  /** Verbraucht einen Zeitschritt. false, wenn er (oder ein späterer) schon benutzt wurde. */
  async totpUsed(step) {
    if (!this.#meta() || !this.#hasSec()) return false;
    const last = this.sql.exec('SELECT totp_last FROM security WHERE id = 1').toArray()[0]?.totp_last ?? 0;
    if (step <= last) return false;
    this.sql.exec('UPDATE security SET totp_last = ? WHERE id = 1', step);
    return true;
  }
  async setRecovery(hashes) {
    if (!this.#meta()) return null;
    this.#ensureSec();
    this.sql.exec('DELETE FROM recovery');
    for (const h of hashes) this.sql.exec('INSERT OR IGNORE INTO recovery (hash) VALUES (?)', h);
    return true;
  }
  async useRecovery(hash) {
    if (!this.#meta() || !this.#hasSec()) return false;
    const n = this.sql.exec('SELECT hash FROM recovery WHERE hash = ?', hash).toArray().length;
    if (!n) return false;
    this.sql.exec('DELETE FROM recovery WHERE hash = ?', hash);
    return true;
  }
  async summary() {
    const m = this.#meta();
    if (!m) return null;
    const sec = this.#sec();
    return {
      created: m.created, lastUsed: m.last_used, epoch: m.epoch, name: this.#name(),
      security: { require2: sec.require2, totp: !!sec.totp, totpAdded: sec.totpAdded, recoveryLeft: sec.recoveryLeft },
      logins: this.sql.exec('SELECT login, provider, added FROM logins ORDER BY added').toArray().map((r) => ({ ...r })),
      passkeys: this.sql.exec('SELECT cred_id, added, last_used FROM passkeys ORDER BY added').toArray().map((r) => ({ credId: r.cred_id, added: r.added, lastUsed: r.last_used })),
    };
  }
  /** Löscht alles und liefert die Login-Hashes, damit der Aufrufer die LoginIndex-Einträge löscht. */
  async destroy() {
    if (!this.#meta()) return [];
    const logins = this.sql.exec('SELECT login FROM logins').toArray().map((r) => r.login);
    await this.ctx.storage.deleteAll();
    return logins;
  }
}

/** Ein Login-Hash: Verweis auf das Konto. */
export class LoginIndex extends DurableObject {
  async get() { return (await this.ctx.storage.get('account')) ?? null; }
  async claim(account) {
    const cur = await this.ctx.storage.get('account');
    if (cur) return cur;
    await this.ctx.storage.put('account', account);
    return account;
  }
  async clear() { await this.ctx.storage.deleteAll(); }
}

/** Kurzlebiger Eintrag (Einmal-Code, Geräte-Code). Löscht sich per Alarm nach Ablauf. */
export class Ticket extends DurableObject {
  async put(data, ttlMs) {
    const exp = Date.now() + ttlMs;
    await this.ctx.storage.put('t', { data, exp });
    await this.ctx.storage.setAlarm(exp);
  }
  async get() {
    const t = await this.ctx.storage.get('t');
    if (!t || t.exp < Date.now()) return null;
    return t.data;
  }
  async update(patch) {
    const t = await this.ctx.storage.get('t');
    if (!t || t.exp < Date.now()) return false;
    await this.ctx.storage.put('t', { ...t, data: { ...t.data, ...patch } });
    return true;
  }
  /** Lesen und löschen: Einmal-Codes gelten nur einmal. */
  async take() {
    const t = await this.ctx.storage.get('t');
    await this.ctx.storage.deleteAll();
    if (!t || t.exp < Date.now()) return null;
    return t.data;
  }
  async alarm() { await this.ctx.storage.deleteAll(); }
}

/** Zähler pro Schlüssel und Zeitfenster, für neue Konten pro Adress-Hash. */
export class Limiter extends DurableObject {
  /** Zählt n Einheiten im Fenster. false, wenn die Grenze damit überschritten wäre. */
  async hit(limit, windowMs, n = 1) {
    const now = Date.now();
    const w = (await this.ctx.storage.get('w')) || { start: now, n: 0 };
    if (now - w.start > windowMs) { w.start = now; w.n = 0; }
    if (w.n + n > limit) return false;
    w.n += n;
    await this.ctx.storage.put('w', w);
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(w.start + windowMs * 2);
    return true;
  }
  async alarm() { await this.ctx.storage.deleteAll(); }
}
