// Logik eines Online-Raums (eine Partie), unabhängig von Cloudflare.
// GameRoom (Durable Object) liefert Speicher, Uhr, Sockets und Alarm; Tests liefern Fakes.
//
// Sitze online:  { seat, kind: 'human' | 'ai', level?, name?, color, guestHash?, pid?, status: 'open' | 'active' | 'resigned' }
// Ein Sitz gilt für ein Gerät mit passendem Sitz-Schlüssel (guestHash) und für jede Sitzung mit passendem pid.
// Partie-Status: 'lobby' → 'running' → 'ended'
import { createMatch, apply, resume, undoable, activeSeats, viewOf, chooseAi, normalizeSeats, PluginError, failure } from '../shared/engine.js';
import { checkName, sameName } from '../shared/names.js';
import { parseClientMessage, REACTIONS, isCode } from '../shared/protocol.js';

export const LIMITS = {
  lobbyMs: 24 * 3600 * 1000, // Lobby verfällt ohne Start
  spontanIdleMs: 7 * 24 * 3600 * 1000, // Spontan-Partie endet nach 7 Tagen ohne Zug
  accountIdleMs: 7 * 24 * 3600 * 1000, // auch Partien nur mit Angemeldeten enden nach 7 Tagen ohne Zug (Entscheidung des Inhabers, 22.12.2026)
  endedKeepMs: 7 * 24 * 3600 * 1000, // Beendete Partie wird nach 7 Tagen gelöscht
  aiDelayMs: 600, // Bedenkzeit der KI online
  maxSeats: 12,
  msgPerSec: 10,
  strikes: 3,
  badMessages: 5,
  reactMs: 1500, // Abstand zwischen zwei Kurzreaktionen eines Geräts
};

/**
 * @param {object} deps
 * @param {object} deps.plugin
 * @param {object} deps.store   load(), saveGame(g), saveSeats(seats), appendMove(row), dropMovesFrom(ply), clear()
 * @param {() => number} deps.now
 * @param {(text: string) => Promise<string>} deps.hash  SHA-256 als Hex
 * @param {(at: number|null) => void} deps.setAlarm
 * @param {(token: string) => Promise<string|null>} [deps.verifyToken]  Sitzungs-Token → pid
 * @param {object} [deps.directory]  link(pid, code, seats), unlink(code, pid?) für „Meine Partien“
 */
export class RoomLogic {
  constructor({ plugin, store, now, hash, setAlarm, limits = {}, verifyToken = async () => null, directory = null }) {
    this.verifyToken = verifyToken;
    this.directory = directory;
    this.plugin = plugin;
    this.store = store;
    this.now = now;
    this.hash = hash;
    this.setAlarm = setAlarm;
    this.limits = { ...LIMITS, ...limits };
    this.game = null; // { code, status, options, seed, hostSeat, createdAt, startedAt, lastMoveAt, endedAt, deleteAt }
    this.seats = [];
    this.match = null; // Stand der Engine, ab Start
    this.loaded = false;
  }

  // ---------- Laden und Speichern ----------

  async load() {
    if (this.loaded) return;
    const data = await this.store.load();
    this.loaded = true;
    if (!data) return;
    this.game = data.game;
    this.seats = data.seats;
    if (data.game.status !== 'lobby') {
      this.match = resume(this.plugin, {
        options: data.game.matchOptions,
        seats: data.game.matchSeats,
        seed: data.game.seed,
        history: data.moves.map((m) => m.entry),
        seq: data.game.seq,
        state: data.game.state,
        base: data.game.base,
        plugin: { version: data.game.pluginVersion },
      });
    }
  }

  async #saveGame() {
    const g = { ...this.game, seq: this.match?.seq ?? 0, state: this.match?.state ?? null, result: this.match?.result ?? null, base: this.match?.base ?? null, pluginVersion: this.plugin.version };
    await this.store.saveGame(g);
  }

  get exists() { return !!this.game; }

  // ---------- Anlegen (über HTTP vom Worker) ----------

  /**
   * Partie anlegen. seats: [{ kind: 'here' | 'ai' | 'invite', name?, level?, color? }],
   * seatKeys: { [seat]: key } für die Sitze des Gastgebers (kind 'here').
   * Liefert { code, seats }.
   * Scheitert: wirft eine Ausnahme mit code, wenn Eingabe oder Plugin die Partie ablehnt.
   *   Eine Ausnahme ohne code ist ein Programmierfehler; der Aufrufer protokolliert sie.
   */
  async create({ code, options, seats, seatKeys = {}, seed, hostPid = null }) {
    await this.load();
    if (this.game) throw new PluginError('code_taken');
    if (!Array.isArray(seats) || seats.length > this.limits.maxSeats) throw new PluginError('bad_seat_count');
    // Prüfen wie lokal: Namen, Farben, Stufen; Optionen über das Plugin.
    const norm = normalizeSeats(this.plugin, seats, { maxSeats: this.limits.maxSeats });
    const opts = this.plugin.options(options ?? {}, { playerCount: norm.length });
    const now = this.now();
    let host = -1;
    const list = [];
    for (let i = 0; i < norm.length; i++) {
      const s = norm[i];
      if (s.kind === 'ai') { list.push({ seat: i, kind: 'ai', level: s.level, name: s.name, color: s.color, status: 'active' }); continue; }
      if (s.kind === 'here') {
        const key = seatKeys?.[i];
        const validKey = typeof key === 'string' && key.length >= 16 && key.length <= 64;
        if (!validKey && !hostPid) throw new PluginError('bad_seat_key');
        const seat = { seat: i, kind: 'human', name: s.name, color: s.color, status: 'active' };
        if (validKey) seat.guestHash = await this.hash(key);
        if (hostPid) seat.pid = hostPid;
        list.push(seat);
        if (host < 0) host = i;
        continue;
      }
      list.push({ seat: i, kind: 'human', color: s.color, status: 'open' });
    }
    if (host < 0) throw new PluginError('no_host_seat');
    this.seats = list;
    this.game = {
      code, status: 'lobby', options: opts, seed: seed >>> 0, hostSeat: host,
      createdAt: now, startedAt: null, lastMoveAt: null, endedAt: null, deleteAt: now + this.limits.lobbyMs,
      pluginVersion: this.plugin.version, spontan: true, seq: 0,
    };
    this.#updateSpontan();
    await this.store.saveSeats(this.seats);
    await this.#saveGame();
    if (hostPid) await this.#link(hostPid);
    this.#schedule();
    return { code, seats: this.publicSeats() };
  }

  /** Vorschau ohne Anmeldung (GET /games/:code). */
  preview() {
    if (!this.game) return null;
    const active = this.match ? activeSeats(this.plugin, this.match) : [];
    return { status: this.game.status, options: this.game.options, seats: this.publicSeats(), active, seq: this.match?.seq ?? 0, rematch: this.game.rematch ?? null, pluginVersion: this.plugin.version };
  }

  publicSeats() {
    return this.seats.map(({ seat, kind, level, name, color, status, pid }) => ({ seat, kind, level, name, color, status, account: !!pid, online: this.onlineSeats?.has(seat) ?? false }));
  }

  // ---------- Verbindungen ----------
  // Ein Socket hat ein Attachment { id, seats: [Sitze], hello: bool, rate: { t, n }, strikes, bad }.

  async onMessage(sock, raw, all) {
    await this.load();
    const att = sock.attachment;
    const now = this.now();
    // Flutschutz: höchstens msgPerSec Nachrichten pro Sekunde.
    if (!att.rate || now - att.rate.t >= 1000) att.rate = { t: now, n: 0 };
    if (++att.rate.n > this.limits.msgPerSec) {
      att.strikes = (att.strikes || 0) + 1;
      this.#send(sock, { t: 'error', code: 'rate_limited' });
      if (att.strikes >= this.limits.strikes) sock.close(4008, 'rate_limited');
      sock.save(att);
      return;
    }
    const msg = parseClientMessage(raw);
    if (msg.error) {
      att.bad = (att.bad || 0) + 1;
      this.#send(sock, { t: 'error', code: msg.error });
      if (att.bad >= this.limits.badMessages) sock.close(4008, 'bad_messages');
      sock.save(att);
      return;
    }
    if (!this.game) { this.#send(sock, { t: 'error', code: 'not_found' }); sock.close(4004, 'not_found'); return; }
    if (msg.t === 'ping') return this.#send(sock, { t: 'pong' });
    if (msg.t !== 'hello' && !att.hello) return this.#send(sock, { t: 'error', code: 'hello_first' });
    const ref = msg.seq;
    const err = await this.#handle(sock, att, msg, all);
    sock.save(att);
    if (err) this.#send(sock, { t: 'error', code: err, ref });
  }

  async #handle(sock, att, msg, all) {
    const g = this.game;
    const mine = (seat) => att.seats.includes(seat);
    switch (msg.t) {
      case 'hello': {
        if (msg.client?.plugin && msg.client.plugin !== this.plugin.version) {
          this.#send(sock, { t: 'error', code: 'update_required' });
          return null;
        }
        att.hello = true;
        att.seats = [];
        att.pid = msg.token ? await this.verifyToken(msg.token) : null;
        for (const key of msg.seatKeys ?? []) {
          const h = await this.hash(key);
          for (const s of this.seats) if (s.guestHash && s.guestHash === h && !att.seats.includes(s.seat)) att.seats.push(s.seat);
        }
        if (att.pid) for (const s of this.seats) if (s.pid === att.pid && !att.seats.includes(s.seat)) att.seats.push(s.seat);
        att.seats.sort((a, b) => a - b);
        sock.save(att);
        this.#send(sock, this.#welcome(att));
        this.#presence(all);
        return null;
      }
      case 'join': {
        if (g.status !== 'lobby') return 'already_started';
        const s = this.seats[msg.seat];
        if (!s || s.kind !== 'human' || s.status !== 'open') return 'seat_taken';
        const n = checkName(msg.name);
        if (n.error) return 'bad_name';
        if (this.seats.some((o) => o.name && sameName(o.name, n.name))) return 'name_taken';
        const validKey = typeof msg.seatKey === 'string' && msg.seatKey.length >= 16 && msg.seatKey.length <= 64;
        if (!validKey && !att.pid) return 'bad_seat_key';
        if (Number.isInteger(msg.color) && this.seats.some((o) => o.seat !== s.seat && o.color === msg.color)) return 'color_taken';
        s.name = n.name;
        if (Number.isInteger(msg.color)) s.color = msg.color;
        if (validKey) s.guestHash = await this.hash(msg.seatKey);
        if (att.pid) s.pid = att.pid;
        s.status = 'active';
        att.seats.push(s.seat);
        sock.save(att);
        this.#updateSpontan();
        await this.store.saveSeats(this.seats);
        await this.#saveGame();
        if (att.pid) await this.#link(att.pid);
        this.#send(sock, this.#welcome(att));
        this.#lobby(all);
        return null;
      }
      case 'leave': {
        if (g.status !== 'lobby') return 'already_started';
        if (!mine(msg.seat) || msg.seat === g.hostSeat) return 'not_your_seat';
        this.#openSeat(msg.seat, all);
        await this.store.saveSeats(this.seats);
        this.#lobby(all);
        return null;
      }
      case 'kick': {
        if (!mine(g.hostSeat)) return 'not_host';
        if (g.status !== 'lobby') return 'already_started';
        const s = this.seats[msg.seat];
        if (!s || s.kind !== 'human' || msg.seat === g.hostSeat) return 'invalid_seat';
        this.#openSeat(msg.seat, all);
        await this.store.saveSeats(this.seats);
        this.#lobby(all);
        return null;
      }
      case 'rename': {
        if (g.status !== 'lobby') return 'already_started';
        if (!mine(msg.seat)) return 'not_your_seat';
        const n = checkName(msg.name);
        if (n.error) return 'bad_name';
        if (this.seats.some((o) => o.seat !== msg.seat && o.name && sameName(o.name, n.name))) return 'name_taken';
        this.seats[msg.seat].name = n.name;
        await this.store.saveSeats(this.seats);
        this.#lobby(all);
        return null;
      }
      case 'resetName': {
        if (!mine(g.hostSeat)) return 'not_host';
        const s = this.seats[msg.seat];
        if (!s || s.kind !== 'human' || !s.name) return 'invalid_seat';
        s.name = `Player ${msg.seat + 1}`;
        await this.store.saveSeats(this.seats);
        if (this.match) this.match = { ...this.match, seats: this.match.seats.map((m, i) => (i === msg.seat ? { ...m, name: s.name } : m)) };
        this.#lobby(all);
        return null;
      }
      case 'start': {
        if (!mine(g.hostSeat)) return 'not_host';
        if (g.status !== 'lobby') return 'already_started';
        return this.#start(all);
      }
      case 'move': {
        if (g.status !== 'running') return g.status === 'lobby' ? 'not_started' : 'game_over';
        if (!mine(msg.seat)) return 'not_your_seat';
        return this.#apply({ type: 'move', seat: msg.seat, move: msg.move, seq: msg.seq }, all);
      }
      case 'undo': {
        if (g.status !== 'running') return 'undo_not_allowed';
        if (!mine(msg.seat)) return 'not_your_seat';
        return this.#apply({ type: 'undo', own: [msg.seat], mode: 'online' }, all);
      }
      case 'resign': {
        if (g.status !== 'running') return 'not_started';
        if (!mine(msg.seat)) return 'not_your_seat';
        return this.#resign(msg.seat, all);
      }
      case 'markResigned': {
        if (!mine(g.hostSeat)) return 'not_host';
        if (g.status !== 'running') return 'not_started';
        if (this.seats[msg.seat]?.kind !== 'human') return 'invalid_seat';
        return this.#resign(msg.seat, all);
      }
      case 'react': {
        if (!mine(msg.seat)) return 'not_your_seat';
        if (!Number.isInteger(msg.id) || msg.id < 0 || msg.id >= REACTIONS) return 'invalid';
        if (att.lastReact && this.now() - att.lastReact < this.limits.reactMs) return 'rate_limited';
        att.lastReact = this.now();
        this.#broadcast(all, { t: 'reaction', seat: msg.seat, id: msg.id });
        return null;
      }
      case 'claim': {
        // Angemeldet: einen Gastsitz an das eigene pid binden. Danach gilt er auf allen Geräten der Person.
        // Alle Sitze mit diesem Schlüssel; schon gebundene Sitze bleiben unverändert.
        if (!att.pid) return 'login_required';
        const h = await this.hash(msg.seatKey);
        const hits = this.seats.filter((s) => s.kind === 'human' && s.guestHash && s.guestHash === h && (!s.pid || s.pid === att.pid));
        if (!hits.length) return null;
        for (const s of hits) {
          s.pid = att.pid;
          if (!att.seats.includes(s.seat)) att.seats.push(s.seat);
        }
        att.seats.sort((a, b) => a - b);
        sock.save(att);
        const wasSpontan = g.spontan;
        this.#updateSpontan();
        if (wasSpontan && !g.spontan && g.status === 'running' && !this.match.result) g.deleteAt = this.now() + this.#idleMs();
        await this.store.saveSeats(this.seats);
        await this.#saveGame();
        await this.#link(att.pid);
        this.#send(sock, this.#welcome(att));
        this.#lobby(all);
        this.#schedule();
        return null;
      }
      case 'rematch': {
        // Der Gastgeber hat die neue Partie schon über HTTP angelegt und meldet hier nur ihren Code.
        if (!mine(g.hostSeat)) return 'not_host';
        if (g.status !== 'ended') return 'not_ended';
        if (!isCode(msg.code) || msg.code === g.code) return 'invalid';
        g.rematch = msg.code;
        await this.#saveGame();
        this.#broadcast(all, { t: 'rematch', code: msg.code });
        return null;
      }
      case 'deleteGame': {
        if (!mine(g.hostSeat)) return 'not_host';
        this.#broadcast(all, { t: 'deleted' });
        await this.#destroy();
        for (const s of all) s.close(4000, 'deleted');
        return null;
      }
      default:
        return 'unsupported';
    }
  }

  #openSeat(seat, all) {
    const s = this.seats[seat];
    const pid = s.pid;
    delete s.name;
    delete s.guestHash;
    delete s.pid;
    s.status = 'open';
    if (pid && !this.seats.some((o) => o.pid === pid)) this.directory?.unlink(this.game.code, pid)?.catch?.(() => {});
    for (const sock of all) {
      const a = sock.attachment;
      if (a.seats.includes(seat)) { a.seats = a.seats.filter((x) => x !== seat); sock.save(a); this.#send(sock, this.#welcome(a)); }
    }
  }

  /**
   * Partie starten. Leere Einladen-Sitze werden KI.
   * Sichert zu: Scheitert der Start, bleibt die Lobby unverändert.
   * Scheitert: 'seats_open', ein Code aus createMatch oder des Plugins, 'plugin_crashed' bei einem Programmierfehler im Plugin.
   * Liefert null oder den Fehlercode.
   */
  async #start(all) {
    const g = this.game;
    // Leere Einladen-Sitze werden KI (Stufe 2, oder die höchste, wenn es weniger gibt).
    const level = Math.min(2, this.plugin.ai?.levels ?? 0);
    const engineSeats = [];
    const seats = this.seats.map((s) => ({ ...s }));
    for (const s of seats) {
      if (s.kind === 'human' && s.status === 'open') {
        if (!level) return 'seats_open';
        s.kind = 'ai';
        s.level = level;
        s.name = `AI ${s.seat + 1}`;
        s.status = 'active';
      }
      engineSeats.push(s.kind === 'ai' ? { kind: 'ai', level: s.level, name: s.name, color: s.color } : { kind: 'invite', name: s.name, color: s.color });
    }
    try {
      this.match = createMatch(this.plugin, { options: g.options, seats: engineSeats, seed: g.seed, maxSeats: this.limits.maxSeats });
    } catch (e) {
      const { error, cause } = failure(e);
      if (error === 'plugin_crashed') console.error('plugin_crashed', cause?.stack || cause);
      return error;
    }
    this.seats = seats;
    const now = this.now();
    g.status = 'running';
    g.startedAt = now;
    g.lastMoveAt = now;
    g.matchOptions = this.match.options;
    g.matchSeats = this.match.seats;
    g.deleteAt = now + this.#idleMs();
    await this.store.saveSeats(this.seats);
    await this.#saveGame();
    for (const sock of all) this.#send(sock, { t: 'started', seats: this.publicSeats(), ...this.#snapshot(sock.attachment) });
    this.#lobby(all);
    this.#schedule();
    return null;
  }

  async #apply(action, all) {
    const before = this.match;
    const out = apply(this.plugin, this.match, action);
    if (out.error === 'plugin_crashed') console.error('plugin_crashed', out.cause?.stack || out.cause);
    if (out.error) return out.error;
    this.match = out.match;
    const now = this.now();
    this.game.lastMoveAt = now;
    if (action.type === 'undo') {
      const n = before.history.length - this.match.history.length;
      await this.store.dropMovesFrom(this.match.history.length);
      await this.#saveGame();
      for (const sock of all) this.#send(sock, { t: 'undone', count: n, ...this.#snapshot(sock.attachment) });
    } else {
      const entry = this.match.history[this.match.history.length - 1];
      await this.store.appendMove({ ply: this.match.history.length - 1, seq: this.match.seq, entry, at: now });
      await this.#afterChange(before);
      for (const sock of all) {
        this.#send(sock, {
          t: action.type === 'resign' ? 'resigned' : 'moved',
          seat: action.seat, move: action.move, events: out.events, ...this.#snapshot(sock.attachment),
        });
      }
    }
    if (this.match.result && !before.result) await this.#end(all);
    this.#schedule();
    return null;
  }

  async #afterChange() {
    const g = this.game;
    g.deleteAt = this.match.result ? g.deleteAt : this.now() + this.#idleMs();
    await this.#saveGame();
  }

  async #resign(seat, all) {
    if (this.seats[seat].status === 'resigned') return 'already_resigned';
    const err = await this.#apply({ type: 'resign', seat }, all);
    if (err) return err;
    this.seats[seat].status = 'resigned';
    await this.store.saveSeats(this.seats);
    this.#presence(all);
    return null;
  }

  async #end(all) {
    const g = this.game;
    const now = this.now();
    g.status = 'ended';
    g.endedAt = now;
    g.deleteAt = now + this.limits.endedKeepMs;
    await this.#saveGame();
    this.#broadcast(all, { t: 'ended', result: this.match.result, reason: this.match.result.reason, deleteAt: g.deleteAt });
  }

  /** Spontan-Partie, solange ein menschlicher Sitz ohne pid aktiv ist. */
  #updateSpontan() {
    const humans = this.seats.filter((s) => s.kind === 'human' && s.status !== 'open');
    this.game.spontan = !(humans.length && humans.every((s) => s.pid));
  }

  #idleMs() {
    return this.game.spontan ? this.limits.spontanIdleMs : this.limits.accountIdleMs;
  }

  async #link(pid) {
    if (!this.directory) return;
    const seats = this.seats.filter((s) => s.pid === pid).map((s) => s.seat);
    try { await this.directory.link(pid, this.game.code, seats); } catch { /* Verzeichnis ist Komfort */ }
  }

  async #destroy() {
    if (this.directory && this.game) {
      try { await this.directory.unlink(this.game.code); } catch { /* egal */ }
    }
    await this.store.clear();
    this.game = null;
    this.seats = [];
    this.match = null;
    this.setAlarm(null);
  }

  // ---------- Alarm: KI-Züge und Fristen ----------

  #aiSeat() {
    if (!this.match || this.game.status !== 'running') return undefined;
    return activeSeats(this.plugin, this.match).find((s) => this.seats[s].kind === 'ai');
  }

  #schedule() {
    if (!this.game) return this.setAlarm(null);
    if (this.#aiSeat() !== undefined) return this.setAlarm(this.now() + this.limits.aiDelayMs);
    this.setAlarm(this.game.deleteAt);
  }

  /** Alarm: einen KI-Zug ausführen oder abgelaufene Partien löschen. */
  async onAlarm(all) {
    await this.load();
    if (!this.game) return;
    const seat = this.#aiSeat();
    if (seat !== undefined) {
      const s = this.seats[seat];
      const move = chooseAi(this.plugin, viewOf(this.plugin, this.match, seat), seat, s.level, { seed: this.match.seed, step: this.match.history.length, budgetMs: 300 });
      const err = await this.#apply({ type: 'move', seat, move }, all);
      if (err) {
        // Ungültiger KI-Zug: Sitz gibt auf, damit die Partie nicht hängt.
        await this.#resign(seat, all);
      }
      return;
    }
    if (this.now() >= this.game.deleteAt) {
      this.#broadcast(all, { t: 'deleted' });
      await this.#destroy();
      for (const sock of all) sock.close(4000, 'expired');
      return;
    }
    this.#schedule();
  }

  onClose(all) {
    this.#presence(all);
  }

  // ---------- Nachrichten ----------

  #snapshot(att) {
    const g = this.game;
    const own = att?.seats ?? [];
    if (!this.match) return { status: g.status, seq: 0 };
    const viewer = own[0] ?? -1;
    const canUndo = g.status === 'running' && own.length > 0 && undoable(this.plugin, this.match, { own, mode: 'online' }) > 0;
    return {
      status: g.status,
      seq: this.match.seq,
      view: viewOf(this.plugin, this.match, viewer),
      active: activeSeats(this.plugin, this.match),
      result: this.match.result,
      canUndo,
    };
  }

  #welcome(att) {
    return {
      t: 'welcome',
      code: this.game.code,
      you: att.seats,
      host: this.game.hostSeat,
      options: this.game.options,
      seats: this.publicSeats(),
      pluginVersion: this.plugin.version,
      rematch: this.game.rematch ?? null,
      account: !!att.pid,
      spontan: this.game.spontan,
      ...this.#snapshot(att),
    };
  }

  #lobby(all) {
    this.#broadcast(all, { t: 'lobby', seats: this.publicSeats(), host: this.game.hostSeat, options: this.game.options, status: this.game.status });
  }

  #presence(all) {
    this.onlineSeats = new Set();
    for (const sock of all) for (const s of sock.attachment?.seats ?? []) this.onlineSeats.add(s);
    if (this.game) this.#lobby(all);
  }

  #broadcast(all, msg) {
    const text = JSON.stringify(msg);
    for (const sock of all) sock.sendText(text);
  }

  #send(sock, msg) {
    sock.sendText(JSON.stringify(msg));
  }
}
