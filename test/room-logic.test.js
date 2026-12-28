import { test } from 'node:test';
import assert from 'node:assert/strict';
import plugin from '../examples/zahlenraten/plugin.js';
import { RoomLogic } from '../src/server/room-logic.js';
import { memoryStore } from '../src/server/memory-store.js';
import { sha256, newSeatKey, parseClientMessage, randomCode, isCode } from '../src/shared/protocol.js';

function setup(limits = {}) {
  let t = 1_000_000;
  const clock = { now: () => t, advance: (ms) => { t += ms; } };
  const alarm = { at: null };
  const store = memoryStore();
  const make = () => new RoomLogic({ plugin, store, now: clock.now, hash: sha256, setAlarm: (a) => { alarm.at = a; }, limits });
  const room = make();
  const socks = [];
  const connect = () => {
    const s = { attachment: { id: socks.length, seats: [] }, inbox: [], closed: null,
      save(a) { this.attachment = a; }, sendText(x) { this.inbox.push(JSON.parse(x)); }, close(c) { this.closed = c; } };
    socks.push(s);
    return s;
  };
  const send = (r, s, msg) => r.onMessage(s, JSON.stringify(msg), socks.filter((x) => !x.closed));
  const last = (s, t) => [...s.inbox].reverse().find((m) => !t || m.t === t);
  return { room, make, store, clock, alarm, connect, send, last, socks };
}

const hostKey = newSeatKey();
async function created(env, seats = [{ kind: 'here', name: 'Ana' }, { kind: 'invite' }], options = { max: 1000, undo: true }) {
  await env.room.create({ code: 'ABCDEF', options, seats, seatKeys: { 0: hostKey }, seed: 42 });
}

test('Protokoll: Größe, Typen, Felder, Codes', () => {
  assert.equal(parseClientMessage('x'.repeat(3000)).error, 'too_large');
  assert.equal(parseClientMessage('{"t":"input"}').error, 'unsupported');
  assert.equal(parseClientMessage('{"t":"move","seq":0,"seat":0}').error, 'invalid');
  assert.equal(parseClientMessage('{"t":"move","seq":0,"seat":0,"move":{}}').t, 'move');
  assert.ok(isCode(randomCode()));
  assert.ok(!isCode('ABC0EF'));
});

test('Anlegen: Gastgeber-Sitz braucht Schlüssel; Server speichert nur den Hash', async () => {
  const env = setup();
  await assert.rejects(env.room.create({ code: 'ABCDEF', options: {}, seats: [{ kind: 'invite' }, { kind: 'invite' }], seed: 1 }), /no_host_seat/);
  await created(env);
  const data = await env.store.load();
  assert.equal(data.seats[0].guestHash, await sha256(hostKey));
  assert.ok(!JSON.stringify(data).includes(hostKey));
  assert.equal(data.game.status, 'lobby');
  assert.equal(env.alarm.at, 1_000_000 + 24 * 3600 * 1000, 'Lobby verfällt nach 24 h');
});

test('Ablauf: hello, join als Gast, start, Züge mit seq, Ende', async () => {
  const env = setup();
  await created(env);
  const host = env.connect();
  await env.send(env.room, host, { t: 'hello', seatKeys: [hostKey], client: { plugin: '1.0.0' } });
  assert.deepEqual(env.last(host, 'welcome').you, [0]);
  const guest = env.connect();
  const gKey = newSeatKey();
  await env.send(env.room, guest, { t: 'hello' });
  assert.deepEqual(env.last(guest, 'welcome').you, []);
  await env.send(env.room, guest, { t: 'join', seat: 1, name: 'ana', seatKey: gKey });
  assert.equal(env.last(guest, 'error').code, 'name_taken');
  await env.send(env.room, guest, { t: 'join', seat: 1, name: 'Ben', seatKey: gKey });
  assert.equal(env.last(host, 'lobby').seats[1].name, 'Ben');
  await env.send(env.room, guest, { t: 'start' });
  assert.equal(env.last(guest, 'error').code, 'not_host');
  await env.send(env.room, host, { t: 'start' });
  const started = env.last(host, 'started');
  assert.equal(started.view.secret, null, 'view verbirgt das Geheimnis');
  const first = started.active[0];
  const [mover, other] = first === 0 ? [host, guest] : [guest, host];
  await env.send(env.room, other, { t: 'move', seq: 0, seat: first, move: { guess: 1 } });
  assert.equal(env.last(other, 'error').code, 'not_your_seat');
  await env.send(env.room, other, { t: 'move', seq: 0, seat: 1 - first, move: { guess: 1 } });
  assert.equal(env.last(other, 'error').code, 'not_your_turn');
  await env.send(env.room, mover, { t: 'move', seq: 5, seat: first, move: { guess: 1 } });
  assert.equal(env.last(mover, 'error').code, 'stale_seq');
  const secret = env.room.match.state.secret;
  const wrong = secret === 1 ? 2 : 1;
  await env.send(env.room, mover, { t: 'move', seq: 0, seat: first, move: { guess: wrong } });
  assert.equal(env.last(other, 'moved').seq, 1);
  await env.send(env.room, other, { t: 'move', seq: 1, seat: 1 - first, move: { guess: secret } });
  const ended = env.last(host, 'ended');
  assert.deepEqual(ended.result.ranking[0], [1 - first]);
  assert.equal(env.alarm.at, env.clock.now() + 7 * 24 * 3600 * 1000, 'Löschen 7 Tage nach Ende');
});

test('Wiedereinstieg: neuer Raum lädt aus dem Speicher, Gast erkennt seinen Sitz am Schlüssel', async () => {
  const env = setup();
  await created(env, [{ kind: 'here', name: 'Ana' }, { kind: 'ai', level: 2, name: 'Bot' }]);
  const host = env.connect();
  await env.send(env.room, host, { t: 'hello', seatKeys: [hostKey] });
  await env.send(env.room, host, { t: 'start' });
  const room2 = env.make();
  const again = env.connect();
  await env.send(room2, again, { t: 'hello', seatKeys: [hostKey] });
  const w = env.last(again, 'welcome');
  assert.deepEqual(w.you, [0]);
  assert.equal(w.status, 'running');
  const stranger = env.connect();
  await env.send(room2, stranger, { t: 'hello', seatKeys: [newSeatKey()] });
  assert.deepEqual(env.last(stranger, 'welcome').you, []);
});

test('KI zieht im Alarm; leere Einladen-Sitze werden beim Start KI', async () => {
  const env = setup();
  await created(env);
  const host = env.connect();
  await env.send(env.room, host, { t: 'hello', seatKeys: [hostKey] });
  await env.send(env.room, host, { t: 'start' });
  assert.equal(env.room.seats[1].kind, 'ai');
  assert.equal((await env.store.load()).seats[1].kind, 'ai');
  let guard = 0;
  while (!env.room.match.result && guard++ < 50) {
    const active = env.room.match.state.order[env.room.match.state.turn];
    if (active === 1) {
      assert.equal(env.alarm.at, env.clock.now() + 600, 'KI-Zug per Alarm nach 600 ms');
      env.clock.advance(600);
      await env.room.onAlarm(env.socks);
    } else {
      const lo = Math.min(...[1, ...env.room.match.state.guesses.filter((g) => g.hint === 1).map((g) => g.g + 1)]);
      await env.send(env.room, host, { t: 'move', seq: env.room.match.seq, seat: 0, move: { guess: lo } });
    }
  }
  assert.ok(env.room.match.result);
});

test('Rückgängig online: nur eigener letzter Zug', async () => {
  const env = setup();
  await created(env, [{ kind: 'here', name: 'Ana' }, { kind: 'invite' }]);
  const host = env.connect();
  await env.send(env.room, host, { t: 'hello', seatKeys: [hostKey] });
  const guest = env.connect();
  await env.send(env.room, guest, { t: 'hello' });
  await env.send(env.room, guest, { t: 'join', seat: 1, name: 'Ben', seatKey: newSeatKey() });
  await env.send(env.room, host, { t: 'start' });
  const first = env.room.match.state.order[env.room.match.state.turn];
  const [mover, other] = first === 0 ? [host, guest] : [guest, host];
  const wrong = env.room.match.state.secret === 1 ? 2 : 1;
  await env.send(env.room, mover, { t: 'move', seq: 0, seat: first, move: { guess: wrong } });
  assert.equal(env.last(mover, 'moved').canUndo, true);
  assert.equal(env.last(other, 'moved').canUndo, false);
  await env.send(env.room, other, { t: 'undo', seat: 1 - first });
  assert.equal(env.last(other, 'error').code, 'undo_not_allowed');
  await env.send(env.room, mover, { t: 'undo', seat: first });
  assert.equal(env.last(other, 'undone').seq, 2);
  assert.equal((await env.store.load()).moves.length, 0);
});

test('Gastgeber markiert als aufgegeben; Spontan-Partie verfällt nach 7 Tagen ohne Zug', async () => {
  const env = setup();
  await created(env, [{ kind: 'here', name: 'Ana' }, { kind: 'invite' }, { kind: 'invite' }]);
  const host = env.connect();
  await env.send(env.room, host, { t: 'hello', seatKeys: [hostKey] });
  for (const [seat, name] of [[1, 'Ben'], [2, 'Cem']]) {
    const g = env.connect();
    await env.send(env.room, g, { t: 'hello' });
    await env.send(env.room, g, { t: 'join', seat, name, seatKey: newSeatKey() });
  }
  await env.send(env.room, host, { t: 'start' });
  await env.send(env.room, host, { t: 'markResigned', seat: 2 });
  assert.equal(env.room.seats[2].status, 'resigned');
  assert.ok(env.room.match.state.out.includes(2));
  env.clock.advance(7 * 24 * 3600 * 1000);
  await env.room.onAlarm(env.socks);
  assert.equal(env.room.exists, false);
  assert.equal(await env.store.load(), null);
  assert.equal(env.last(host, 'deleted').t, 'deleted');
});

test('Flutschutz und ungültige Nachrichten schließen die Verbindung', async () => {
  const env = setup();
  await created(env);
  const s = env.connect();
  for (let i = 0; i < 40; i++) await env.send(env.room, s, { t: 'ping' });
  assert.equal(s.closed, 4008);
  const b = env.connect();
  env.clock.advance(5000);
  for (let i = 0; i < 5; i++) { env.clock.advance(1000); await env.room.onMessage(b, '{nope', env.socks); }
  assert.equal(b.closed, 4008);
});

test('Höchstens 2 geschriebene Zeilen pro Zug', async () => {
  const env = setup();
  await created(env, [{ kind: 'here', name: 'Ana' }, { kind: 'invite' }]);
  const host = env.connect();
  await env.send(env.room, host, { t: 'hello', seatKeys: [hostKey] });
  const guest = env.connect();
  await env.send(env.room, guest, { t: 'hello' });
  await env.send(env.room, guest, { t: 'join', seat: 1, name: 'Ben', seatKey: newSeatKey() });
  await env.send(env.room, host, { t: 'start' });
  const first = env.room.match.state.order[env.room.match.state.turn];
  const before = env.store.writes;
  const wrong = env.room.match.state.secret === 1 ? 2 : 1;
  await env.send(env.room, first === 0 ? host : guest, { t: 'move', seq: 0, seat: first, move: { guess: wrong } });
  assert.equal(env.store.writes - before, 2);
});

test('Revanche: nur Gastgeber, nur nach dem Ende; Code steht in welcome und Vorschau', async () => {
  const env = setup();
  await created(env, [{ kind: 'here', name: 'Ana' }, { kind: 'ai', level: 1, name: 'Bot' }]);
  const host = env.connect();
  await env.send(env.room, host, { t: 'hello', seatKeys: [hostKey] });
  await env.send(env.room, host, { t: 'rematch', code: 'BCDEFG' });
  assert.equal(env.last(host, 'error').code, 'not_ended');
  await env.send(env.room, host, { t: 'start' });
  await env.send(env.room, host, { t: 'resign', seat: 0 });
  assert.equal(env.room.game.status, 'ended');
  const spectator = env.connect();
  await env.send(env.room, spectator, { t: 'hello' });
  await env.send(env.room, spectator, { t: 'rematch', code: 'BCDEFG' });
  assert.equal(env.last(spectator, 'error').code, 'not_host');
  await env.send(env.room, host, { t: 'rematch', code: 'BCDEFG' });
  assert.equal(env.last(spectator, 'rematch').code, 'BCDEFG');
  const again = env.connect();
  const room2 = env.make();
  await env.send(room2, again, { t: 'hello' });
  assert.equal(env.last(again, 'welcome').rematch, 'BCDEFG');
  assert.equal(room2.preview().rematch, 'BCDEFG');
});

test('Kurzreaktionen: höchstens eine pro 1,5 s und Gerät', async () => {
  const env = setup();
  await created(env);
  const host = env.connect();
  await env.send(env.room, host, { t: 'hello', seatKeys: [hostKey] });
  await env.send(env.room, host, { t: 'react', seat: 0, id: 3 });
  assert.equal(env.last(host, 'reaction').id, 3);
  await env.send(env.room, host, { t: 'react', seat: 0, id: 4 });
  assert.equal(env.last(host, 'error').code, 'rate_limited');
  env.clock.advance(1600);
  await env.send(env.room, host, { t: 'react', seat: 0, id: 5 });
  assert.equal(env.last(host, 'reaction').id, 5);
  await env.send(env.room, host, { t: 'react', seat: 0, id: 8 });
  assert.equal(env.last(host, 'error').code, 'invalid');
});

test('Programmierfehler im Plugin: Code an das Gerät, Ursache nur ins Protokoll', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const env = setup();
  await created(env);
  const host = env.connect();
  await env.send(env.room, host, { t: 'hello', seatKeys: [hostKey], client: { plugin: '1.0.0' } });
  await env.send(env.room, host, { t: 'start' });
  env.room.plugin = { ...plugin, move: () => undefined.geheim };
  await env.send(env.room, host, { t: 'move', seat: 0, move: { guess: 1 }, seq: 0 });
  assert.equal(env.last(host, 'error').code, 'plugin_crashed');
  assert.doesNotMatch(JSON.stringify(host.inbox), /geheim/);
  assert.match(String(log.mock.calls[0].arguments[1]), /TypeError.*geheim/);
});

/** Lobby mit Ana und einem offenen Platz; startFails tauscht vor dem Start das Plugin. */
async function failedStart(t, broken) {
  const log = t.mock.method(console, 'error', () => {});
  const env = setup();
  await created(env);
  const host = env.connect();
  await env.send(env.room, host, { t: 'hello', seatKeys: [hostKey] });
  const before = { seats: structuredClone(env.room.seats), saved: await env.store.load() };
  env.room.plugin = { ...plugin, ...broken };
  await env.send(env.room, host, { t: 'start' });
  return { env, host, before, log };
}

test('Start: Programmierfehler im Plugin meldet plugin_crashed, Ursache nur ins Protokoll', async (t) => {
  for (const name of ['options', 'setup', 'result']) {
    const { env, host, log } = await failedStart(t, { [name]: () => undefined.geheim });
    assert.equal(env.last(host, 'error').code, 'plugin_crashed', name);
    assert.doesNotMatch(JSON.stringify(host.inbox), /geheim/, name);
    assert.match(String(log.mock.calls.at(-1)?.arguments[1]), /TypeError.*geheim/, name);
    log.mock.restore();
  }
});

test('Start: Ablehnung des Plugins behält ihren Code und steht nicht im Protokoll', async (t) => {
  const { env, host, log } = await failedStart(t, { setup() { throw Object.assign(new Error('x'), { code: 'zu_wenig_karten' }); } });
  assert.equal(env.last(host, 'error').code, 'zu_wenig_karten');
  assert.equal(log.mock.callCount(), 0);
});

test('Start: Nach einem Fehlschlag bleibt die Lobby unverändert und benutzbar', async (t) => {
  const { env, before } = await failedStart(t, { setup: () => undefined.geheim });
  assert.deepEqual(env.room.seats, before.seats);
  assert.deepEqual(await env.store.load(), before.saved);
  assert.equal(env.room.game.status, 'lobby');
  assert.equal(env.room.match, null);
  env.room.plugin = plugin;
  const guest = env.connect();
  await env.send(env.room, guest, { t: 'hello' });
  await env.send(env.room, guest, { t: 'join', seat: 1, name: 'Ben', seatKey: newSeatKey() });
  assert.equal(env.last(guest, 'error'), undefined);
  assert.equal(env.room.seats[1].name, 'Ben');
});

test('Anlegen: kaputte Eingaben sind eine Ablehnung mit Code', async () => {
  const here = { kind: 'here', name: 'Ana' };
  for (const [args, code] of [[{ seats: [here, null] }, 'bad_seat_kind'], [{ seats: [here, 7] }, 'bad_seat_kind'], [{ seats: null }, 'bad_seat_count'],
    [{ seats: [here, { kind: 'invite' }], seatKeys: null }, 'bad_seat_key']]) {
    await assert.rejects(setup().room.create({ code: 'ABCDEF', options: { max: 100 }, seed: 1, ...args }), { code });
  }
});
