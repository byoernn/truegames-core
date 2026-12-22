// Konformitätstests für Plugins (API 1). Läuft in Node ohne Abhängigkeiten.
//   import { checkPlugin } from 'truegames-core/testkit';
//   const r = checkPlugin(plugin, { options: {...} }); assert.deepEqual(r.failures, []);
import { validatePlugin, createMatch, apply, replay, viewOf, chooseAi, activeSeats } from '../src/shared/engine.js';
import { mulberry32 } from '../src/shared/rng.js';

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

function isJson(v) {
  try { return JSON.stringify(JSON.parse(JSON.stringify(v))) === JSON.stringify(v); } catch { return false; }
}

/**
 * Prüft ein Plugin mit Zufallspartien, in denen die KI aller Stufen zieht.
 * @param {object} plugin
 * @param {object} [cfg]
 * @param {object|(n:number, rng)=>object} [cfg.options] Optionen oder Funktion (Personenzahl, rng) → Optionen
 * @param {number[]} [cfg.playerCounts] Standard: min und min+1 (höchstens max)
 * @param {number} [cfg.games] Partien je Personenzahl, Standard 10
 * @param {number} [cfg.maxSteps] Abbruch, Standard 5000
 * @param {number} [cfg.seed]
 * @returns {{ failures: string[], games: number, steps: number }}
 */
export function checkPlugin(plugin, cfg = {}) {
  const failures = [];
  const fail = (m) => { if (failures.length < 50) failures.push(m); };
  try { validatePlugin(plugin); } catch (e) { return { failures: [`validatePlugin: ${e.code || e.message}`], games: 0, steps: 0 }; }
  if (!plugin.ai) fail('kein ai: Testkit braucht ai.choose als Zugquelle');
  const { min, max } = plugin.players;
  const counts = cfg.playerCounts ?? [...new Set([min, Math.min(max, min + 1)])];
  const games = cfg.games ?? 10;
  const maxSteps = cfg.maxSteps ?? 5000;
  const rng = mulberry32(cfg.seed ?? 1);
  let total = 0;
  let steps = 0;

  for (const n of counts) {
    for (let g = 0; g < games && plugin.ai; g++) {
      const seed = Math.floor(rng() * 2 ** 32);
      const options = typeof cfg.options === 'function' ? cfg.options(n, rng) : cfg.options ?? {};
      const seats = Array.from({ length: n }, (_, i) => ({ kind: 'ai', level: 1 + ((i + g) % plugin.ai.levels), name: `AI ${i + 1}` }));
      let m;
      try { m = createMatch(plugin, { options, seats, seed }); } catch (e) { fail(`setup(${n}): ${e.code || e.message}`); continue; }
      total++;
      if (!isJson(m.state)) fail('setup: Zustand nicht JSON-serialisierbar');
      const again = createMatch(plugin, { options, seats, seed });
      if (JSON.stringify(again.state) !== JSON.stringify(m.state)) fail('setup: nicht deterministisch bei gleichem Startwert');
      const resignAt = g % 4 === 3 ? 3 : -1;
      let i = 0;
      while (!m.result && i < maxSteps) {
        const active = activeSeats(plugin, m);
        if (!Array.isArray(active) || active.length === 0) { fail('activeSeats leer, aber kein Ergebnis'); break; }
        const seat = active[0];
        if (i === resignAt) {
          const out = apply(plugin, m, { type: 'resign', seat });
          if (out.error) { fail(`removeSeat: ${out.error}`); break; }
          m = out.match;
          i++;
          continue;
        }
        for (const s of m.seats.keys()) {
          if (!isJson(viewOf(plugin, m, s))) { fail('view: nicht JSON-serialisierbar'); break; }
        }
        const frozen = deepFreeze(structuredClone(m.state));
        let move;
        try {
          move = chooseAi(plugin, viewOf(plugin, { ...m, state: frozen }, seat), seat, m.seats[seat].level, { seed, step: i, budgetMs: 50 });
        } catch (e) { fail(`ai.choose: ${e.message}`); break; }
        if (!isJson(move)) { fail('ai.choose: Zug nicht JSON-serialisierbar'); break; }
        let out;
        try {
          out = plugin.move(frozen, seat, move, { rng: mulberry32(i) });
        } catch (e) { fail(`move ändert den Eingabezustand oder wirft: ${e.message}`); break; }
        if (!out || out.error) { fail(`ai.choose lieferte ungültigen Zug: ${out?.error}`); break; }
        const step = apply(plugin, m, { type: 'move', seat, move, seq: m.seq });
        if (step.error) { fail(`apply: ${step.error}`); break; }
        if (!isJson(step.match.state)) { fail('move: Zustand nicht JSON-serialisierbar'); break; }
        m = step.match;
        i++;
      }
      steps += i;
      if (!m.result) { fail(`Partie endet nicht nach ${maxSteps} Schritten`); continue; }
      const r = m.result;
      if (!Array.isArray(r.ranking) || r.ranking.flat().length < 1) fail('result: ranking fehlt');
      if (!isJson(r)) fail('result: nicht JSON-serialisierbar');
      try {
        const re = replay(plugin, m);
        if (JSON.stringify(re.state) !== JSON.stringify(m.state)) fail('replay: anderer Endstand');
      } catch (e) { fail(`replay: ${e.message}`); }
      const late = apply(plugin, m, { type: 'move', seat: 0, move: null });
      if (late.error !== 'game_over') fail('Zug nach dem Ende wurde nicht abgelehnt');
    }
  }
  return { failures, games: total, steps };
}

/**
 * Gemeinsame Tests für Transporte (LocalRoom jetzt, RemoteRoom ab M4).
 * makeRoom(seats) muss einen Raum mit der Client-Schnittstelle liefern.
 * Liefert Fehlertexte.
 */
export async function checkTransport(makeRoom, { humanMove }) {
  const failures = [];
  const room = await makeRoom([{ kind: 'here', name: 'A' }, { kind: 'here', name: 'B' }]);
  let states = 0;
  room.on('state', () => states++);
  if (states !== 1) failures.push('on(state) liefert den Stand nicht sofort');
  const seat = room.active[0];
  const err = room.move(seat, humanMove(room.state, seat));
  if (err) failures.push(`move: ${err}`);
  if (states !== 2) failures.push('state nach move fehlt');
  const other = room.active[0] === 0 ? 1 : 0;
  const err2 = room.move(other, humanMove(room.state, other));
  if (!err2) failures.push('Zug außer der Reihe wurde angenommen');
  const snap = JSON.parse(JSON.stringify(room.snapshot()));
  if (snap.history.length !== 1) failures.push('snapshot: Zugliste falsch');
  room.close();
  return failures;
}
