// RemoteRoom: Partie über einen GameRoom (WebSocket). Gleiche Ereignisse wie LocalRoom, dazu Lobby und Verbindung.
// Die Wahrheit liegt auf dem Server; der Client zeigt nur die Sicht (view), die der Server schickt.
import { emitter } from './emitter.js';
import { newSeatKey } from '../shared/protocol.js';

/**
 * Ereignisse:
 * - 'state'      { view, active, status, seats, you, host, canUndo, result }  nach jeder Änderung
 * - 'lobby'      { seats, host, status }
 * - 'moved'      { seq, seat, move, events }
 * - 'undone'     { seq, count }
 * - 'resigned'   { seat }
 * - 'ended'      { result }
 * - 'reaction'   { seat, id }
 * - 'connection' { online, attempt }
 * - 'rematch'    { code }                 Gastgeber hat eine Revanche angelegt
 * - 'deleted'    {}
 * - 'error'      { code }
 */
export class RemoteRoom {
  /**
   * @param {object} cfg
   * @param {object} cfg.plugin
   * @param {string} cfg.code
   * @param {string} cfg.base       Basis-URL des Spiels, z. B. https://kaesekaestchen.byoernn.workers.dev
   * @param {object} cfg.keys       Speicher für Sitz-Schlüssel: get(code) → string[], add(code, key)
   */
  constructor({ plugin, code, base, keys, auth = null, WebSocketImpl = globalThis.WebSocket, setTimer = setTimeout, clearTimer = clearTimeout, backoff = [500, 1000, 2000, 5000, 10000] }) {
    this.kind = 'remote';
    this.plugin = plugin;
    this.code = code;
    this.base = base.replace(/\/$/, '');
    this.keys = keys;
    this.auth = auth; // optional: { token() } aus createAuth
    this.WebSocketImpl = WebSocketImpl;
    this.setTimer = (fn, ms) => setTimer(fn, ms);
    this.clearTimer = (id) => clearTimer(id);
    this.backoff = backoff;
    this.events = emitter();
    this.ws = null;
    this.attempt = 0;
    this.closed = false;
    this.online = false;
    this.data = { status: 'connecting', seats: [], you: [], host: -1, view: null, active: [], canUndo: false, result: null, seq: 0, options: null, rematch: null };
    this.ready = new Promise((resolve, reject) => { this.#resolveReady = resolve; this.#rejectReady = reject; });
  }

  #resolveReady;
  #rejectReady;

  /** Neue Online-Partie anlegen. Sitze 'here' bekommen einen Schlüssel auf diesem Gerät. */
  static async create({ plugin, base, keys, options, seats, fetchImpl = globalThis.fetch, auth = null, ...deps }) {
    const seatKeys = {};
    seats.forEach((s, i) => { if (s.kind === 'here') seatKeys[i] = newSeatKey(); });
    const token = auth?.token?.();
    const res = await fetchImpl(`${base.replace(/\/$/, '')}/api/v1/games`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ options, seats, seatKeys }),
    });
    const out = await res.json().catch(() => ({ error: 'server_error' }));
    if (!res.ok || out.error) throw Object.assign(new Error(out.error || 'server_error'), { code: out.error || 'server_error' });
    for (const k of Object.values(seatKeys)) keys.add(out.code, k);
    return new RemoteRoom({ plugin, code: out.code, base, keys, auth, ...deps }).connect();
  }

  /** Vorschau einer Partie ohne Verbindung (für den Einladungslink). */
  static async preview({ base, code, fetchImpl = globalThis.fetch }) {
    const res = await fetchImpl(`${base.replace(/\/$/, '')}/api/v1/games/${encodeURIComponent(code)}`);
    const out = await res.json().catch(() => ({ error: 'server_error' }));
    if (!res.ok) throw Object.assign(new Error(out.error || 'server_error'), { code: out.error || 'server_error' });
    return out;
  }

  connect() {
    if (this.closed) return this;
    const url = `${this.base.replace(/^http/, 'ws')}/api/v1/games/${this.code}/ws`;
    const ws = new this.WebSocketImpl(url);
    this.ws = ws;
    ws.addEventListener('open', () => {
      this.attempt = 0;
      if (this.pinger) clearInterval(this.pinger);
      this.pinger = setInterval(() => { if (ws.readyState === 1) ws.send('{"t":"ping"}'); }, 25000);
      this.#send(this.#hello());
    });
    ws.addEventListener('message', (ev) => this.#onMessage(typeof ev.data === 'string' ? ev.data : ''));
    ws.addEventListener('close', (ev) => this.#onClose(ev.code));
    ws.addEventListener('error', () => { /* close folgt */ });
    return this;
  }

  // ---------- gleiche Schnittstelle wie LocalRoom ----------

  get status() { return this.data.status; }
  get seats() { return this.data.seats; }
  get active() { return this.data.active; }
  get result() { return this.data.result; }
  get view() { return this.data.view; }
  /** Sitze, für die dieses Gerät zieht. */
  get mine() { return this.data.you; }
  get isHost() { return this.data.you.includes(this.data.host); }

  on(type, fn) {
    const off = this.events.on(type, fn);
    if (type === 'state' && this.data.status !== 'connecting') fn(this.info());
    return off;
  }

  info() { return { ...this.data }; }

  move(seat, move) {
    if (!this.mine.includes(seat)) return 'not_your_seat';
    return this.#send({ t: 'move', seq: this.data.seq, seat, move });
  }
  resign(seat) { return this.#send({ t: 'resign', seat }); }
  undo() { return this.#send({ t: 'undo', seat: this.#mySeat() }); }
  canUndo() { return this.data.canUndo; }
  pause() { /* online zieht die KI auf dem Server */ }
  start() { return this; }

  // Lobby
  join(seat, name, color) {
    const seatKey = newSeatKey();
    this.keys.add(this.code, seatKey);
    return this.#send({ t: 'join', seat, name, seatKey, color });
  }
  /** Angemeldet: Gastsitze dieses Geräts an das Konto binden (gilt danach auf allen Geräten). */
  claimAll() {
    if (!this.auth?.token?.()) return 0;
    if (!this.mine.some((s) => !this.data.seats[s]?.account)) return 0;
    let n = 0;
    for (const seatKey of this.keys.get(this.code)) { this.#send({ t: 'claim', seatKey }); n++; }
    return n;
  }
  get account() { return !!this.data.account; }
  leave(seat) { return this.#send({ t: 'leave', seat }); }
  kick(seat) { return this.#send({ t: 'kick', seat }); }
  rename(seat, name) { return this.#send({ t: 'rename', seat, name }); }
  resetName(seat) { return this.#send({ t: 'resetName', seat }); }
  begin() { return this.#send({ t: 'start' }); }
  markResigned(seat) { return this.#send({ t: 'markResigned', seat }); }
  react(id) { return this.#send({ t: 'react', seat: this.#mySeat(), id }); }
  deleteGame() { return this.#send({ t: 'deleteGame' }); }

  /** Gastgeber: Revanche mit denselben Sitzen anlegen. options überschreibt einzelne Optionen. Liefert den neuen Raum. */
  async rematch(options = {}, { fetchImpl = globalThis.fetch } = {}) {
    if (!this.isHost) throw Object.assign(new Error('not_host'), { code: 'not_host' });
    const seats = this.data.seats.map((s) => (s.kind === 'ai' ? { kind: 'ai', level: s.level, name: s.name }
      : this.mine.includes(s.seat) ? { kind: 'here', name: s.name } : { kind: 'invite' }));
    const next = await RemoteRoom.create({
      plugin: this.plugin, base: this.base, keys: this.keys, auth: this.auth, options: { ...this.data.options, ...options }, seats, fetchImpl,
      WebSocketImpl: this.WebSocketImpl, setTimer: this.setTimer, clearTimer: this.clearTimer, backoff: this.backoff,
    });
    await next.ready;
    this.#send({ t: 'rematch', code: next.code });
    return next;
  }

  /** Gast: der Revanche beitreten, auf denselben Sitzen und mit denselben Namen. Liefert den neuen Raum. */
  async followRematch() {
    const code = this.data.rematch;
    if (!code) throw Object.assign(new Error('no_rematch'), { code: 'no_rematch' });
    const mine = this.mine.map((i) => ({ seat: i, name: this.data.seats[i]?.name }));
    const next = await new RemoteRoom({ plugin: this.plugin, code, base: this.base, keys: this.keys, auth: this.auth, WebSocketImpl: this.WebSocketImpl, setTimer: this.setTimer, clearTimer: this.clearTimer, backoff: this.backoff }).connect().ready;
    for (const m of mine) {
      if (next.mine.includes(m.seat) || next.seats[m.seat]?.status !== 'open') continue;
      await new Promise((resolve) => {
        const off = next.on('state', (i) => { if (i.you.includes(m.seat)) { off(); resolve(); } });
        const offErr = next.on('error', () => { offErr(); off(); resolve(); });
        next.join(m.seat, m.name);
      });
    }
    return next;
  }

  close() {
    this.closed = true;
    if (this.retry) this.clearTimer(this.retry);
    if (this.pinger) { clearInterval(this.pinger); this.pinger = null; }
    try { this.ws?.close(1000, 'bye'); } catch { /* egal */ }
  }

  // ---------- intern ----------

  #hello() {
    const token = this.auth?.token?.();
    return { t: 'hello', seatKeys: this.keys.get(this.code), client: { plugin: this.plugin.version }, ...(token ? { token } : {}) };
  }

  #mySeat() {
    return this.data.active.find((s) => this.mine.includes(s)) ?? this.mine[0];
  }

  #send(msg) {
    if (!this.ws || this.ws.readyState !== 1) { this.events.emit('error', { code: 'offline' }); return 'offline'; }
    this.ws.send(JSON.stringify(msg));
    return null;
  }

  #apply(msg) {
    const d = this.data;
    for (const k of ['status', 'seq', 'view', 'active', 'result', 'canUndo', 'seats', 'host', 'options', 'rematch', 'account', 'spontan']) if (k in msg) d[k] = msg[k];
    if ('you' in msg) d.you = msg.you;
  }

  #onMessage(raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    switch (msg.t) {
      case 'welcome':
        this.#apply(msg);
        this.#setOnline(true);
        this.#resolveReady(this);
        this.events.emit('state', this.info());
        break;
      case 'lobby': {
        this.#apply(msg);
        this.events.emit('lobby', { seats: msg.seats, host: msg.host, status: msg.status });
        this.events.emit('state', this.info());
        break;
      }
      case 'started':
        this.#apply(msg);
        this.events.emit('state', this.info());
        break;
      case 'moved':
      case 'resigned':
        this.#apply(msg);
        if (msg.t === 'moved') this.events.emit('moved', { seq: msg.seq, seat: msg.seat, move: msg.move, events: msg.events });
        else this.events.emit('resigned', { seat: msg.seat });
        this.events.emit('state', this.info());
        break;
      case 'undone':
        this.#apply(msg);
        this.events.emit('undone', { seq: msg.seq, count: msg.count });
        this.events.emit('state', this.info());
        break;
      case 'ended':
        this.data.result = msg.result;
        this.data.status = 'ended';
        this.events.emit('ended', { result: msg.result });
        this.events.emit('state', this.info());
        break;
      case 'rematch':
        this.data.rematch = msg.code;
        this.events.emit('rematch', { code: msg.code });
        this.events.emit('state', this.info());
        break;
      case 'reaction':
        this.events.emit('reaction', { seat: msg.seat, id: msg.id });
        break;
      case 'deleted':
        this.closed = true;
        this.events.emit('deleted', {});
        break;
      case 'error':
        if (msg.code === 'stale_seq') this.#send(this.#hello());
        if (msg.code === 'update_required') this.closed = true;
        this.events.emit('error', { code: msg.code, ref: msg.ref });
        break;
      default:
        break;
    }
  }

  #setOnline(on) {
    if (this.online === on) return;
    this.online = on;
    this.events.emit('connection', { online: on, attempt: this.attempt });
  }

  #onClose(code) {
    if (this.pinger) { clearInterval(this.pinger); this.pinger = null; }
    this.#setOnline(false);
    if (code === 4004) { this.closed = true; this.#rejectReady(Object.assign(new Error('not_found'), { code: 'not_found' })); this.events.emit('error', { code: 'not_found' }); return; }
    if (this.closed || code === 4000) return;
    const wait = this.backoff[Math.min(this.attempt, this.backoff.length - 1)];
    this.attempt++;
    this.retry = this.setTimer(() => this.connect(), wait);
  }
}

/** Sitz-Schlüssel im localStorage (Schlüssel truegames.seats.v1). Bei Fehlern nur im Speicher. */
export function seatKeyStore(storage = globalThis.localStorage, name = 'truegames.seats.v1') {
  let mem = {};
  const read = () => { try { return JSON.parse(storage.getItem(name) || '{}'); } catch { return mem; } };
  const write = (all) => { mem = all; try { storage.setItem(name, JSON.stringify(all)); } catch { /* nur Speicher */ } };
  return {
    get(code) { return read()[code]?.keys ?? []; },
    add(code, key) {
      const all = read();
      const e = all[code] ?? { keys: [], at: 0 };
      if (!e.keys.includes(key)) e.keys.push(key);
      e.at = Date.now();
      all[code] = e;
      // Alte Einträge (über 30 Tage ohne Nutzung) entfernen.
      for (const [c, v] of Object.entries(all)) if (Date.now() - v.at > 30 * 24 * 3600 * 1000) delete all[c];
      write(all);
    },
    codes() { return Object.keys(read()); },
    remove(code) { const all = read(); delete all[code]; write(all); },
  };
}
