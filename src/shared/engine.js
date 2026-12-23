// Ablauf einer Partie, unabhängig vom Transport. LocalRoom nutzt ihn im Browser,
// GameRoom (ab M4) im Durable Object. Alle Funktionen sind rein: Sie ändern nichts,
// sie liefern einen neuen Stand. Ein Stand („match“) ist JSON-serialisierbar.
import { stepRng } from './rng.js';
import { checkName, sameName } from './names.js';

export const CORE_VERSION = '0.8.0';
export const API = 1;
export const SEAT_KINDS = ['here', 'ai', 'invite'];

export class PluginError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/** Prüft, ob ein Plugin zur API 1 passt. Wirft PluginError. */
export function validatePlugin(p) {
  if (!p || typeof p !== 'object') throw new PluginError('bad_plugin');
  if (p.api !== API) throw new PluginError('unsupported_api');
  if (p.mode !== 'turn') throw new PluginError('unsupported_mode');
  if (typeof p.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(p.id)) throw new PluginError('bad_plugin_id');
  if (typeof p.version !== 'string') throw new PluginError('bad_plugin_version');
  const { min, max } = p.players || {};
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min) throw new PluginError('bad_players');
  for (const f of ['options', 'setup', 'activeSeats', 'move', 'removeSeat', 'result']) {
    if (typeof p[f] !== 'function') throw new PluginError(`missing_${f}`);
  }
  if (p.ai && (typeof p.ai.choose !== 'function' || !Number.isInteger(p.ai.levels) || p.ai.levels < 1)) throw new PluginError('bad_ai');
  return true;
}

function code(e) {
  return e instanceof PluginError ? e.code : e?.code || 'invalid_move';
}

/**
 * Sitze prüfen und normalisieren.
 * Eingabe: [{ kind: 'here' | 'ai' | 'invite', name?, color?, level? }]
 */
export function normalizeSeats(plugin, seats, { maxSeats } = {}) {
  if (!Array.isArray(seats)) throw new PluginError('bad_seats');
  const max = Math.min(plugin.players.max, maxSeats ?? Infinity);
  if (seats.length < plugin.players.min || seats.length > max) throw new PluginError('bad_seat_count');
  const out = [];
  const colors = new Set();
  seats.forEach((s, i) => {
    if (!s || !SEAT_KINDS.includes(s.kind)) throw new PluginError('bad_seat_kind');
    const seat = { kind: s.kind, color: Number.isInteger(s.color) ? s.color : i };
    if (colors.has(seat.color)) throw new PluginError('color_taken');
    colors.add(seat.color);
    if (s.kind === 'ai') {
      if (!plugin.ai) throw new PluginError('no_ai');
      const level = s.level ?? 1;
      if (!Number.isInteger(level) || level < 1 || level > plugin.ai.levels) throw new PluginError('bad_level');
      seat.level = level;
    }
    if (s.kind !== 'invite' || s.name) {
      const r = checkName(s.name ?? (s.kind === 'ai' ? `AI ${seat.level}` : `Player ${i + 1}`));
      if (r.error) throw new PluginError(r.error);
      if (out.some((o) => o.name && sameName(o.name, r.name))) throw new PluginError('name_taken');
      seat.name = r.name;
    }
    out.push(seat);
  });
  return out;
}

/** Neue Partie. Liefert einen Stand oder wirft PluginError. */
export function createMatch(plugin, { options, seats, seed, maxSeats }) {
  validatePlugin(plugin);
  const normSeats = normalizeSeats(plugin, seats, { maxSeats });
  const opts = plugin.options(options ?? {}, { playerCount: normSeats.length });
  const state = plugin.setup({ options: opts, seats: normSeats.map((s, i) => ({ seat: i, kind: s.kind, name: s.name })), rng: stepRng(seed, 0) });
  return {
    v: 1,
    core: CORE_VERSION,
    plugin: { id: plugin.id, version: plugin.version },
    options: opts,
    seats: normSeats,
    seed: seed >>> 0,
    history: [],
    seq: 0,
    state,
    result: plugin.result(state),
  };
}

/** Sitze, die jetzt ziehen dürfen (leer, wenn die Partie zu Ende ist). */
export function activeSeats(plugin, match) {
  return match.result ? [] : plugin.activeSeats(match.state);
}

function step(plugin, match, entry, index) {
  if (entry.resign) return { state: plugin.removeSeat(match.state, entry.seat), events: [{ resign: entry.seat }] };
  const out = plugin.move(match.state, entry.seat, entry.move, { rng: stepRng(match.seed, index + 1) });
  if (!out || out.error) return { error: out?.error || 'invalid_move' };
  return out;
}

/**
 * Aktion ausführen.
 * - { type: 'move', seat, move, seq? }  seq muss, wenn angegeben, dem aktuellen Stand entsprechen
 * - { type: 'resign', seat }
 * - { type: 'undo', own: [seat], mode: 'local' | 'online' }
 * Liefert { match, events } oder { error }.
 */
export function apply(plugin, match, action) {
  try {
    if (action.type === 'undo') return undo(plugin, match, action);
    if (match.result) return { error: 'game_over' };
    if (!Number.isInteger(action.seat) || action.seat < 0 || action.seat >= match.seats.length) return { error: 'bad_seat' };
    let entry;
    if (action.type === 'move') {
      if (action.seq !== undefined && action.seq !== match.seq) return { error: 'stale_seq' };
      if (!plugin.activeSeats(match.state).includes(action.seat)) return { error: 'not_your_turn' };
      entry = { seat: action.seat, move: action.move };
    } else if (action.type === 'resign') {
      entry = { seat: action.seat, resign: true };
    } else {
      return { error: 'unsupported' };
    }
    const out = step(plugin, match, entry, match.history.length);
    if (out.error) return { error: out.error };
    const next = {
      ...match,
      history: [...match.history, entry],
      seq: match.seq + 1,
      state: out.state,
      result: plugin.result(out.state),
    };
    return { match: next, events: out.events || [] };
  } catch (e) {
    return { error: code(e) };
  }
}

function undo(plugin, match, { own, mode = 'local' }) {
  if (typeof plugin.undo !== 'function') return { error: 'undo_not_allowed' };
  const n = plugin.undo(match.state, match.history, { own: own ?? [], mode });
  if (!Number.isInteger(n) || n < 1 || n > match.history.length) return { error: 'undo_not_allowed' };
  const replayed = replay(plugin, { ...match, history: match.history.slice(0, match.history.length - n) });
  return { match: { ...replayed, seq: match.seq + 1 }, events: [{ undone: n }] };
}

/** Stand aus Startwert und Zugliste neu aufbauen. Wirft, wenn ein Zug nicht mehr gilt. */
export function replay(plugin, snap) {
  let m = createMatch(plugin, { options: snap.options, seats: snap.seats, seed: snap.seed });
  snap.history.forEach((entry, i) => {
    const out = step(plugin, m, entry, i);
    if (out.error) throw new PluginError(`replay_failed:${out.error}`);
    m = { ...m, history: [...m.history, entry], seq: m.seq + 1, state: out.state, result: plugin.result(out.state) };
  });
  if (Number.isInteger(snap.seq) && snap.seq > m.seq) m.seq = snap.seq;
  return m;
}

/** Was eine Person sieht. Ohne view-Funktion: alles. */
export function viewOf(plugin, match, seat) {
  return typeof plugin.view === 'function' ? plugin.view(match.state, seat) : match.state;
}

/** Zug für einen KI-Sitz. Rein bis auf das Zeitbudget. */
export function chooseAi(plugin, state, seat, level, { seed = 0, step: s = 0, budgetMs = 300 } = {}) {
  return plugin.ai.choose(state, seat, level, { budgetMs, rng: stepRng(seed ^ 0x5bd1e995, s) });
}
