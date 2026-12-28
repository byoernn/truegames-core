import { test } from 'node:test';
import assert from 'node:assert/strict';
import plugin from '../examples/zahlenraten/plugin.js';
import { createCore, LocalRoom } from '../src/client/index.js';
import { checkTransport } from '../testkit/index.js';

const fast = { room: { aiDelay: [0, 0] } };
const until = (room, pred) => new Promise((resolve) => { const off = room.on('state', (i) => { if (pred(i)) { queueMicrotask(() => off?.()); resolve(i); } }); });

test('Gemeinsame Transport-Tests für LocalRoom', async () => {
  const core = createCore({ plugin, ...fast });
  const failures = await checkTransport((seats) => core.createRoom({ options: { max: 1000 }, seats }), { humanMove: () => ({ guess: 1 }) });
  assert.deepEqual(failures, []);
});

test('KI zieht selbst, Partie endet, Ereignisse kommen in Reihenfolge', async () => {
  const core = createCore({ plugin, ...fast });
  const room = (await core.createRoom({ options: { max: 100 }, seats: [{ kind: 'ai', level: 2, name: 'A' }, { kind: 'ai', level: 1, name: 'B' }] })).start();
  const seen = [];
  room.on('moved', (e) => seen.push(e.seq));
  const ended = new Promise((r) => room.on('ended', r));
  const { result } = await ended;
  assert.ok(result.ranking.length >= 1);
  assert.deepEqual(seen, seen.map((_, i) => i + 1));
});

test('Mensch und KI im Wechsel; KI wartet auf den Menschen', async () => {
  const core = createCore({ plugin, ...fast });
  const room = (await core.createRoom({ options: { max: 1000 }, seats: [{ kind: 'here', name: 'Ana' }, { kind: 'ai', level: 2, name: 'Bot' }], seed: 5 })).start();
  assert.equal(room.active[0], 0);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(room.match.history.length, 0, 'KI zieht nicht für den Menschen');
  const wrong = room.match.state.secret === 1 ? 2 : 1;
  assert.equal(room.move(1, { guess: wrong }), 'not_your_seat');
  room.move(0, { guess: wrong });
  const info = await until(room, (i) => i.match.history.length >= 2 || i.match.result);
  assert.ok(info.match.history.length >= 2 || info.match.result);
  room.close();
});

test('Einladen-Sitz legt eine Online-Partie an (POST /api/v1/games)', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ error: 'rate_limited' }), { status: 429 }); };
  const core = createCore({ plugin, base: 'https://spiel.example', keys: { get: () => [], add() {}, codes: () => [] }, remote: { fetchImpl } });
  await assert.rejects(core.createRoom({ options: {}, seats: [{ kind: 'here', name: 'A' }, { kind: 'invite' }] }), /rate_limited/);
  assert.equal(calls[0].url, 'https://spiel.example/api/v1/games');
  assert.equal(typeof calls[0].body.seatKeys[0], 'string');
  assert.equal(calls[0].body.seatKeys[1], undefined);
  assert.throws(() => LocalRoom.create(plugin, { options: {}, seats: [{ kind: 'here', name: 'A' }, { kind: 'invite' }] }), /invite_needs_remote/);
});

test('Programmierfehler im Plugin: Code an das Spiel, Ursache ins Protokoll', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const broken = { ...plugin, move: () => undefined.wert };
  const room = await createCore({ plugin: broken, ...fast }).createRoom({ options: { max: 1000 }, seats: [{ kind: 'here', name: 'A' }, { kind: 'here', name: 'B' }] });
  const codes = [];
  room.on('error', (e) => codes.push(e));
  assert.equal(room.move(0, { guess: 1 }), 'plugin_crashed');
  assert.deepEqual(codes, [{ code: 'plugin_crashed' }]);
  assert.ok(log.mock.calls[0].arguments[1] instanceof TypeError);
  room.close();
});

test('Speichern und Wiederherstellen, Revanche', async () => {
  const core = createCore({ plugin, ...fast });
  const room = await core.createRoom({ options: { max: 1000 }, seats: [{ kind: 'here', name: 'A' }, { kind: 'here', name: 'B' }], seed: 11 });
  room.move(0, { guess: room.match.state.secret === 1 ? 2 : 1 });
  const snap = JSON.parse(JSON.stringify(room.snapshot()));
  const back = core.restoreRoom(snap);
  assert.deepEqual(back.match.state, room.match.state);
  assert.equal(back.match.seq, 1);
  const next = back.rematch();
  assert.equal(next.match.history.length, 0);
  assert.deepEqual(next.seats, back.seats);
  assert.ok(back.closed);
  assert.throws(() => core.restoreRoom({ ...snap, plugin: { id: 'anders' } }), /bad_snapshot/);
});

test('Rückgängig bricht eine wartende KI ab', async () => {
  const core = createCore({ plugin, room: { aiDelay: [50, 50] } });
  const room = (await core.createRoom({ options: { max: 1000, undo: true }, seats: [{ kind: 'here', name: 'A' }, { kind: 'ai', level: 2, name: 'B' }], seed: 9 })).start();
  room.move(0, { guess: room.match.state.secret === 1 ? 2 : 1 });
  assert.ok(room.canUndo());
  room.undo();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(room.match.history.length, 0);
  assert.equal(room.active[0], 0);
  room.close();
});

test('Timer laufen ohne this-Bindung (wie im Browser)', async () => {
  const strictTimer = function (fn, ms) { if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation'); return setTimeout(fn, ms); };
  const core = createCore({ plugin, room: { aiDelay: [0, 0], setTimer: strictTimer } });
  const room = (await core.createRoom({ options: { max: 100 }, seats: [{ kind: 'ai', level: 2, name: 'A' }, { kind: 'ai', level: 2, name: 'B' }] })).start();
  const { result } = await new Promise((r) => room.on('ended', r));
  assert.ok(result);
});
