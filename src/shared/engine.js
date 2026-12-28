// Ablauf einer Partie, unabhängig vom Transport. LocalRoom nutzt ihn im Browser,
// GameRoom (ab M4) im Durable Object. Alle Funktionen sind rein: Sie ändern nichts,
// sie liefern einen neuen Stand. Ein Stand („match“) ist JSON-serialisierbar.
import { stepRng } from './rng.js';
import { checkName, sameName } from './names.js';

export const CORE_VERSION = '0.14.2';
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
  if (p.migrate !== undefined && typeof p.migrate !== 'function') throw new PluginError('bad_migrate');
  if (p.ai && (typeof p.ai.choose !== 'function' || !Number.isInteger(p.ai.levels) || p.ai.levels < 1)) throw new PluginError('bad_ai');
  return true;
}

/**
 * Übersetzt eine Ausnahme aus einem Plugin. Text in code ist eine Ablehnung, alles andere ein Programmierfehler mit Ursache.
 * Der Aufrufer protokolliert cause und sendet es nie an andere Geräte.
 * @returns {{ error: string, cause?: unknown }}
 */
export function failure(e) {
  return typeof e?.code === 'string' && e.code ? { error: e.code } : { error: 'plugin_crashed', cause: e };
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
 * Sichert zu: match bleibt unverändert, der neue Stand hat seq + 1. Wirft nie wegen des Plugins.
 * Scheitert: 'game_over', 'bad_seat', 'stale_seq', 'not_your_turn', 'unsupported', 'undo_not_allowed', 'invalid_move',
 *   'replay_failed:…' oder ein eigener Code des Plugins. 'plugin_crashed' ist ein Programmierfehler im Plugin:
 *   Der Aufrufer protokolliert cause und sendet es nie an andere Geräte.
 * Wirkung: keine.
 * @returns {{ match: object, events: object[], error?: undefined } | { error: string, cause?: unknown }}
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
    return failure(e);
  }
}

function undo(plugin, match, { own, mode = 'local' }) {
  const n = undoable(plugin, match, { own, mode });
  if (!n) return { error: 'undo_not_allowed' };
  const replayed = replay(plugin, { ...match, history: match.history.slice(0, match.history.length - n) });
  return { match: { ...replayed, seq: match.seq + 1 }, events: [{ undone: n }] };
}

/**
 * Stand aus Startwert und Zugliste neu aufbauen. Wirft, wenn ein Zug nicht mehr gilt.
 * Mit base { ply, state } beginnt der Aufbau bei diesem Stand statt am Anfang (siehe resume).
 */
export function replay(plugin, snap) {
  let m = snap.base ? fromState(plugin, snap, snap.base.state, snap.base.ply) : createMatch(plugin, { options: snap.options, seats: snap.seats, seed: snap.seed });
  for (let i = m.history.length; i < snap.history.length; i++) {
    const entry = snap.history[i];
    const out = step(plugin, m, entry, i);
    if (out.error) throw new PluginError(`replay_failed:${out.error}`);
    m = { ...m, history: [...m.history, entry], seq: m.seq + 1, state: out.state, result: plugin.result(out.state) };
  }
  if (Number.isInteger(snap.seq) && snap.seq > m.seq) m.seq = snap.seq;
  return m;
}

/** Partie, die nach ply Einträgen mit dem Zustand state weitergeht. Frühere Züge bleiben in der Liste, zählen aber nicht mehr. */
function fromState(plugin, snap, state, ply) {
  validatePlugin(plugin);
  return {
    v: 1,
    core: CORE_VERSION,
    plugin: { id: plugin.id, version: plugin.version },
    options: snap.options,
    seats: snap.seats,
    seed: snap.seed >>> 0,
    history: snap.history.slice(0, ply),
    seq: ply,
    base: { ply, state },
    state,
    result: plugin.result(state),
  };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fields = (s) => (s && typeof s === 'object' ? Object.keys(s).sort() : null);

/**
 * Gespeicherte Partie fortsetzen, auch nach einem Update der Regeln (docs/architektur.md, Kapitel 8.10).
 * snap: { options, seats, seed, history, seq, state?, base?, plugin? { version } }
 * 1. Züge nachspielen. Kommt der gespeicherte Zustand heraus, ist alles gut.
 * 2. Sonst gilt der gespeicherte Zustand, bei neuer Regelversion durch plugin.migrate umgestellt.
 *    Er wird zum neuen Ausgangspunkt (base); „Rückgängig“ geht nur bis dorthin.
 * 3. Ohne migrate und mit anderen Feldern im Zustand gilt das Nachgespielte: Der alte Zustand passt nicht zum neuen Plugin.
 * Wirft, wenn keiner der Wege geht.
 */
export function resume(plugin, snap) {
  let played = null;
  let error = null;
  try { played = replay(plugin, snap); } catch (e) { error = e; }
  if (snap.state == null) { if (played) return played; throw error; }
  if (played && same(played.state, snap.state)) return played;

  let { state, options } = snap;
  let migrated = false;
  const from = snap.plugin?.version ?? null;
  if (from !== plugin.version && typeof plugin.migrate === 'function') {
    try {
      const out = plugin.migrate({ state: structuredClone(state), options: structuredClone(options) }, from);
      if (out?.state) { state = out.state; options = out.options ?? options; migrated = true; }
    } catch { /* weiter ohne Umstellung */ }
    if (migrated && played && same(played.state, state)) return played;
  }
  if (played && !migrated && !same(fields(played.state), fields(state))) return played;
  try {
    const m = fromState(plugin, { ...snap, options }, state, snap.history.length);
    if (!m.result) plugin.activeSeats(state); // passt der Zustand zum Plugin?
    return Number.isInteger(snap.seq) && snap.seq > m.seq ? { ...m, seq: snap.seq } : m;
  } catch (e) {
    if (played) return played;
    throw error ?? e;
  }
}

/** Wie viele Einträge „Rückgängig“ entfernt; 0, wenn es nicht geht. Nie über den Ausgangspunkt (base) hinaus. */
export function undoable(plugin, match, { own, mode = 'local' }) {
  if (typeof plugin.undo !== 'function') return 0;
  const n = plugin.undo(match.state, match.history, { own: own ?? [], mode });
  return Number.isInteger(n) && n > 0 && n <= match.history.length - (match.base?.ply ?? 0) ? n : 0;
}

/** Was eine Person sieht. Ohne view-Funktion: alles. */
export function viewOf(plugin, match, seat) {
  return typeof plugin.view === 'function' ? plugin.view(match.state, seat) : match.state;
}

/** Zug für einen KI-Sitz. Rein bis auf das Zeitbudget. */
export function chooseAi(plugin, state, seat, level, { seed = 0, step: s = 0, budgetMs = 300 } = {}) {
  return plugin.ai.choose(state, seat, level, { budgetMs, rng: stepRng(seed ^ 0x5bd1e995, s) });
}
