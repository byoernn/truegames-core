// Partien und Spielstände nach einem Update (docs/architektur.md, Kapitel 8.10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import v1 from '../examples/zahlenraten/plugin.js';
import { createCore } from '../src/client/index.js';
import { RoomLogic } from '../src/server/room-logic.js';
import { memoryStore } from '../src/server/memory-store.js';
import { sha256, newSeatKey } from '../src/shared/protocol.js';

const json = (x) => JSON.parse(JSON.stringify(x));
const seats = [{ kind: 'here', name: 'A' }, { kind: 'here', name: 'B' }];
// Zwei falsche Züge; die geheime Zahl ist bei Startwert 11 weder 1 noch 2.
async function played() {
  const room = await createCore({ plugin: v1 }).createRoom({ options: { max: 1000, undo: true }, seats, seed: 11 });
  assert.equal(room.move(0, { guess: 1 }), null);
  assert.equal(room.move(1, { guess: 2 }), null);
  return room;
}
const restore = (plugin, snap) => createCore({ plugin }).restoreRoom(json(snap));

// Regeländerung: Raten beginnt bei 10. Die alten Züge gelten nicht mehr.
const strict = { ...v1, version: '2.0.0', move: (s, seat, m, x) => (m.guess < 10 ? { error: 'too_low' } : v1.move(s, seat, m, x)) };
// Regeländerung: Der Startwert ergibt eine andere geheime Zahl. Die alten Züge gelten noch.
const other = { ...v1, version: '2.0.0', setup: (a) => { const s = v1.setup(a); return { ...s, secret: s.secret === 500 ? 501 : 500 }; } };

test('Ungültig gewordene Züge: Partie geht beim gespeicherten Zustand weiter', async () => {
  const a = await played();
  const b = restore(strict, a.snapshot());
  assert.deepEqual(b.state, a.state);
  assert.equal(b.match.seq, 2);
  assert.equal(b.match.plugin.version, '2.0.0');
  assert.equal(b.canUndo(), false, 'vor den Ausgangspunkt geht es nicht zurück');
  assert.equal(b.undo(), 'undo_not_allowed');
  assert.equal(b.move(0, { guess: 10 }), null);
  assert.equal(b.canUndo(), true);
  // Noch einmal speichern und laden, dann den neuen Zug zurücknehmen.
  const c = restore(strict, b.snapshot());
  assert.deepEqual(c.state, b.state);
  assert.equal(c.undo(), null);
  assert.deepEqual(c.state, a.state);
  assert.equal(c.match.history.length, 2);
  assert.equal(c.rematch().match.base, undefined);
});

test('Anderer Stand nach dem Nachspielen: der gespeicherte gilt', async () => {
  const a = await played();
  assert.equal(restore(other, a.snapshot()).state.secret, a.state.secret);
});

test('Gleiche Regeln oder alter Spielstand ohne Zustand: wie bisher, mit vollem Rückgängig', async () => {
  const a = await played();
  const b = restore({ ...v1, version: '1.0.1' }, a.snapshot());
  assert.equal(b.match.base, undefined);
  b.undo(); b.undo();
  assert.equal(b.match.history.length, 0);
  const { state, ...old } = a.snapshot();
  assert.deepEqual(restore(v1, old).state, state);
  assert.throws(() => restore(strict, old), /replay_failed:too_low/);
});

test('migrate stellt den Zustand um und bekommt die alte Regelversion', async () => {
  const a = await played();
  let from;
  const next = { ...strict, setup: (x) => ({ ...v1.setup(x), lives: 3 }), migrate: ({ state, options }, f) => { from = f; return { state: { ...state, lives: 3 }, options }; } };
  const b = restore(next, a.snapshot());
  assert.equal(from, '1.0.0');
  assert.deepEqual(b.state, { ...a.state, lives: 3 });
  // Kommt beim Nachspielen dasselbe heraus, bleibt das volle Rückgängig.
  const soft = { ...next, move: v1.move };
  const c = restore(soft, a.snapshot());
  assert.equal(c.state.lives, 3);
  assert.equal(c.match.base, undefined);
  // Ohne migrate und mit neuen Feldern gilt das Nachgespielte.
  assert.equal(restore({ ...soft, migrate: undefined }, a.snapshot()).state.lives, 3);
  // Eine fehlerhafte Umstellung nimmt der Person die Partie nicht weg.
  assert.deepEqual(restore({ ...strict, migrate() { throw new Error('x'); } }, a.snapshot()).state, a.state);
});

test('Unbrauchbarer Zustand: Fehler statt kaputter Partie', async () => {
  const a = await played();
  assert.throws(() => restore(strict, { ...a.snapshot(), state: { x: 1 } }), /replay_failed/);
});

test('Online: Partie übersteht ein Update des Servers, auch ohne gespeicherte Regelversion', async () => {
  const store = memoryStore();
  const make = (plugin) => new RoomLogic({ plugin, store, now: () => 1, hash: sha256, setAlarm() {} });
  const key = newSeatKey(), key2 = newSeatKey();
  const socks = [];
  const connect = () => { const s = { attachment: { id: socks.length, seats: [] }, inbox: [], save(a) { this.attachment = a; }, sendText(x) { this.inbox.push(JSON.parse(x)); }, close() {} }; socks.push(s); return s; };
  const send = (r, s, m) => r.onMessage(s, JSON.stringify(m), socks);
  const r1 = make(v1);
  await r1.create({ code: 'ABCDEF', options: { max: 1000, undo: true }, seats, seatKeys: { 0: key, 1: key2 }, seed: 11 });
  const s = connect();
  await send(r1, s, { t: 'hello', seatKeys: [key, key2] });
  if (!r1.match) await send(r1, s, { t: 'start' });
  await send(r1, s, { t: 'move', seq: r1.match.seq, seat: 0, move: { guess: 1 } });
  const before = json(r1.match);
  assert.equal(before.history.length, 1);

  const data = await store.load();
  assert.equal(data.game.pluginVersion, '1.0.0');
  delete data.game.pluginVersion; // Partie von vor v0.9.0
  delete data.game.base;
  await store.saveGame(data.game);
  const r2 = make(strict);
  await r2.load();
  assert.deepEqual(json(r2.match.state), before.state);
  await send(r2, s, { t: 'move', seq: r2.match.seq, seat: 1, move: { guess: 20 } });
  assert.equal(r2.match.history.length, 2);
  const r3 = make(strict);
  await r3.load();
  assert.deepEqual(json(r3.match), json(r2.match));
  await send(r3, s, { t: 'undo', seat: 1 });
  assert.deepEqual(json(r3.match.state), before.state);
});
