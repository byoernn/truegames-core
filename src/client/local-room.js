// LocalRoom: Partie nur auf diesem Gerät. Sitze „Hier“ und „KI“, kein Netz.
// Gleiche Schnittstelle wie RemoteRoom (ab M4).
import { createMatch, apply, resume, undoable, activeSeats, viewOf } from '../shared/engine.js';
import { randomSeed } from '../shared/rng.js';
import { emitter } from './emitter.js';

/**
 * Ereignisse:
 * - 'state'   { match, view, active }       nach jeder Änderung und direkt nach on()
 * - 'moved'   { seq, seat, move, events }  ein Zug (auch KI)
 * - 'undone'  { seq, count }
 * - 'resigned'{ seat }
 * - 'ended'   { result }
 * - 'thinking'{ seat }                      KI rechnet
 * - 'error'   { code }
 */
export class LocalRoom {
  constructor(plugin, match, { ai, aiDelay = [400, 800], budgetMs = 300, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
    this.kind = 'local';
    this.plugin = plugin;
    this.match = match;
    this.ai = ai;
    this.aiDelay = aiDelay;
    this.budgetMs = budgetMs;
    // Ohne Bindung wirft der Browser „Illegal invocation“, wenn setTimeout als Methode läuft.
    this.setTimer = (fn, ms) => setTimer(fn, ms);
    this.clearTimer = (id) => clearTimer(id);
    this.now = now;
    this.events = emitter();
    this.timer = null;
    this.busy = false;
    this.aiToken = 0;
    this.closed = false;
    this.paused = false;
  }

  static create(plugin, { options, seats, seed = randomSeed() }, deps) {
    if (seats.some((s) => s.kind === 'invite')) throw Object.assign(new Error('invite_needs_remote'), { code: 'invite_needs_remote' });
    return new LocalRoom(plugin, createMatch(plugin, { options, seats, seed }), deps);
  }

  static restore(plugin, snapshot, deps) {
    if (!snapshot || snapshot.v !== 1) throw Object.assign(new Error('bad_snapshot'), { code: 'bad_snapshot' });
    if (snapshot.plugin?.id !== plugin.id) throw Object.assign(new Error('bad_snapshot'), { code: 'bad_snapshot' });
    return new LocalRoom(plugin, resume(plugin, snapshot), deps);
  }

  /** Speicherbarer Stand: Optionen, Sitze, Startwert, Zugliste und Zustand. Der Zustand übersteht ein Update der Regeln. */
  snapshot() {
    const { v, core, plugin, options, seats, seed, history, seq, state, base } = this.match;
    return { v, core, plugin, options, seats, seed, history, seq, state, ...(base ? { base } : {}) };
  }

  get seats() { return this.match.seats; }
  get state() { return this.match.state; }
  get result() { return this.match.result; }
  get active() { return activeSeats(this.plugin, this.match); }
  /** Sitze, für die Menschen an diesem Gerät ziehen. */
  get mine() { return this.match.seats.map((s, i) => (s.kind === 'here' ? i : -1)).filter((i) => i >= 0); }

  on(type, fn) {
    const off = this.events.on(type, fn);
    if (type === 'state') fn(this.info());
    return off;
  }

  info() {
    // Lokal sitzen alle Menschen am selben Gerät: Sicht des Sitzes am Zug, sonst des ersten eigenen.
    const seat = this.active.find((s) => this.mine.includes(s)) ?? this.mine[0] ?? 0;
    return { match: this.match, view: viewOf(this.plugin, this.match, seat), active: this.active };
  }

  /** Zug für einen eigenen Sitz. Liefert null oder einen Fehlercode. */
  move(seat, move) {
    if (this.closed) return 'closed';
    if (!this.mine.includes(seat)) { this.events.emit('error', { code: 'not_your_seat' }); return 'not_your_seat'; }
    return this.#apply({ type: 'move', seat, move });
  }

  resign(seat) {
    if (!this.mine.includes(seat)) return 'not_your_seat';
    return this.#apply({ type: 'resign', seat });
  }

  undo() {
    return this.#apply({ type: 'undo', own: this.mine, mode: 'local' });
  }

  /** Kann „Rückgängig“ gerade etwas zurücknehmen? */
  canUndo() {
    return undoable(this.plugin, this.match, { own: this.mine, mode: 'local' }) > 0;
  }

  /** KI anhalten (z. B. Ergebnis ansehen) und wieder starten. */
  pause(on = true) {
    this.paused = on;
    if (on) this.#cancelAi();
    else this.#scheduleAi();
  }

  /** Neue Partie mit denselben Sitzen. options überschreibt einzelne Optionen. */
  rematch(options) {
    const m = this.match;
    const seats = m.seats.map((s) => ({ ...s }));
    const next = LocalRoom.create(this.plugin, { options: { ...m.options, ...options }, seats, seed: randomSeed() }, {
      ai: this.ai, aiDelay: this.aiDelay, budgetMs: this.budgetMs, now: this.now, setTimer: this.setTimer, clearTimer: this.clearTimer,
    });
    this.close();
    return next;
  }

  /** KI anstoßen; nach on('state') aufrufen. */
  start() {
    this.#scheduleAi();
    return this;
  }

  close() {
    this.closed = true;
    this.#cancelAi();
  }

  #apply(action) {
    const out = apply(this.plugin, this.match, action);
    if (out.error === 'plugin_crashed') console.error('plugin_crashed', out.cause);
    if (out.error) { this.events.emit('error', { code: out.error }); return out.error; }
    const before = this.match;
    this.match = out.match;
    if (action.type === 'move') this.events.emit('moved', { seq: this.match.seq, seat: action.seat, move: action.move, events: out.events });
    if (action.type === 'resign') this.events.emit('resigned', { seat: action.seat });
    if (action.type === 'undo') { this.#cancelAi(); this.events.emit('undone', { seq: this.match.seq, count: before.history.length - this.match.history.length }); }
    this.events.emit('state', this.info());
    if (this.match.result && !before.result) this.events.emit('ended', { result: this.match.result });
    this.#scheduleAi();
    return null;
  }

  #cancelAi() {
    this.aiToken++;
    this.busy = false;
    if (this.timer) { this.clearTimer(this.timer); this.timer = null; }
  }

  #scheduleAi() {
    if (this.closed || this.paused || this.busy || !this.ai) return;
    const seat = this.active.find((s) => this.match.seats[s].kind === 'ai');
    if (seat === undefined) return;
    const token = ++this.aiToken;
    this.busy = true;
    const [lo, hi] = this.aiDelay;
    const wait = lo + Math.random() * (hi - lo);
    const started = this.now();
    this.events.emit('thinking', { seat });
    const view = typeof this.plugin.view === 'function' ? this.plugin.view(this.match.state, seat) : this.match.state;
    const opts = { seed: this.match.seed, step: this.match.history.length, budgetMs: this.budgetMs };
    this.ai.choose(view, seat, this.match.seats[seat].level, opts).then(
      (move) => {
        if (token !== this.aiToken || this.closed) return;
        const rest = Math.max(0, wait - (this.now() - started));
        this.timer = this.setTimer(() => {
          this.timer = null;
          if (token !== this.aiToken || this.closed) return;
          this.busy = false;
          const err = this.#apply({ type: 'move', seat, move });
          if (err) this.events.emit('error', { code: 'ai_failed', detail: err });
        }, rest);
      },
      (e) => {
        if (token === this.aiToken) this.busy = false;
        this.events.emit('error', { code: 'ai_failed', detail: String(e?.message || e) });
      },
    );
  }
}
