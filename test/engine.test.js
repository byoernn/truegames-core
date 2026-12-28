import { test } from 'node:test';
import assert from 'node:assert/strict';
import plugin from '../examples/zahlenraten/plugin.js';
import { createMatch, apply, replay, validatePlugin, viewOf, PluginError } from '../src/shared/engine.js';
import { checkName } from '../src/shared/names.js';
import { checkPlugin } from '../testkit/index.js';

const seats2 = [{ kind: 'here', name: 'Ana' }, { kind: 'ai', level: 2, name: 'Bot' }];

test('Beispiel-Plugin besteht das Testkit', () => {
  const r = checkPlugin(plugin, { games: 20, playerCounts: [1, 2, 5] });
  assert.deepEqual(r.failures, []);
  assert.ok(r.games >= 60);
});

test('Testkit findet Fehler: Plugin ändert den Eingabezustand', () => {
  const bad = { ...plugin, move(s, seat, m) { s.turn = s.turn; s.guesses.push(1); return plugin.move(s, seat, m); } };
  assert.ok(checkPlugin(bad, { games: 2 }).failures.length > 0);
});

test('Testkit findet Fehler: Partie endet nie', () => {
  const bad = { ...plugin, result: () => null, id: 'endlos' };
  assert.ok(checkPlugin(bad, { games: 1, maxSteps: 200 }).failures.some((f) => f.includes('endet nicht')));
});

test('Plugin-Prüfung lehnt Echtzeit und falsche API ab', () => {
  assert.throws(() => validatePlugin({ ...plugin, mode: 'realtime' }), PluginError);
  assert.throws(() => validatePlugin({ ...plugin, api: 2 }), PluginError);
});

test('seq, Reihenfolge, Ende', () => {
  let m = createMatch(plugin, { options: { max: 10 }, seats: seats2, seed: 7 });
  assert.equal(apply(plugin, m, { type: 'move', seat: 1, move: { guess: 5 } }).error, 'not_your_turn');
  assert.equal(apply(plugin, m, { type: 'move', seat: 0, move: { guess: 5 }, seq: 3 }).error, 'stale_seq');
  m = apply(plugin, m, { type: 'move', seat: 0, move: { guess: m.state.secret }, seq: 0 }).match;
  assert.equal(m.seq, 1);
  assert.deepEqual(m.result.ranking[0], [0]);
  assert.equal(apply(plugin, m, { type: 'move', seat: 1, move: { guess: 1 } }).error, 'game_over');
});

test('Startwert macht die Partie nachspielbar; view verbirgt das Geheimnis', () => {
  const a = createMatch(plugin, { options: {}, seats: seats2, seed: 42 });
  const b = createMatch(plugin, { options: {}, seats: seats2, seed: 42 });
  assert.equal(a.state.secret, b.state.secret);
  assert.equal(viewOf(plugin, a, 0).secret, null);
  const m = apply(plugin, a, { type: 'move', seat: 0, move: { guess: 1 } }).match;
  assert.deepEqual(replay(plugin, JSON.parse(JSON.stringify(m))).state, m.state);
});

test('Rückgängig lokal: bis vor den eigenen letzten Zug, nur mit Option', () => {
  let m = createMatch(plugin, { options: { max: 1000, undo: true }, seats: seats2, seed: 3 });
  const s = m.state.secret;
  const wrong = s === 1 ? 2 : 1;
  m = apply(plugin, m, { type: 'move', seat: 0, move: { guess: wrong } }).match;
  m = apply(plugin, m, { type: 'move', seat: 1, move: { guess: wrong } }).match;
  const u = apply(plugin, m, { type: 'undo', own: [0], mode: 'local' });
  assert.equal(u.match.history.length, 0);
  assert.equal(u.match.seq, 3, 'seq steigt auch beim Zurücknehmen');
  const no = createMatch(plugin, { options: { undo: false }, seats: seats2, seed: 3 });
  assert.equal(apply(plugin, apply(plugin, no, { type: 'move', seat: 0, move: { guess: 1 } }).match, { type: 'undo', own: [0] }).error, 'undo_not_allowed');
});

test('Sitze: Namen geprüft, doppelte Namen und Farben abgelehnt, Einladen ohne Namen erlaubt', () => {
  assert.throws(() => createMatch(plugin, { seats: [{ kind: 'here', name: 'Ana' }, { kind: 'here', name: 'ana' }], seed: 1 }), /name_taken/);
  assert.throws(() => createMatch(plugin, { seats: [{ kind: 'here', name: 'A', color: 1 }, { kind: 'here', name: 'B', color: 1 }], seed: 1 }), /color_taken/);
  assert.throws(() => createMatch(plugin, { seats: [{ kind: 'ai', level: 9 }], seed: 1 }), /bad_level/);
  const m = createMatch(plugin, { seats: [{ kind: 'here', name: 'A' }, { kind: 'invite' }], seed: 1 });
  assert.equal(m.seats[1].name, undefined);
});

test('Namensprüfung', () => {
  assert.equal(checkName('  Anna   Lena ').name, 'Anna Lena');
  assert.equal(checkName('').error, 'bad_name');
  assert.equal(checkName('x'.repeat(17)).error, 'bad_name');
  assert.equal(checkName('Adm1n').error, 'bad_name');
  assert.equal(checkName('Jörg').name, 'Jörg');
  assert.equal(checkName('\u200b\u200b').error, 'bad_name');
});

test('apply: Programmierfehler im Plugin heißt plugin_crashed und behält die Ursache', () => {
  const bug = () => undefined.wert;
  const cases = [['move', { type: 'move', seat: 0, move: { guess: 1 } }], ['activeSeats', { type: 'move', seat: 0, move: { guess: 1 } }],
    ['result', { type: 'move', seat: 0, move: { guess: 1 } }], ['removeSeat', { type: 'resign', seat: 0 }], ['undo', { type: 'undo', own: [0] }]];
  const m = createMatch(plugin, { options: { max: 1000, undo: true }, seats: seats2, seed: 3 });
  const before = structuredClone(m);
  for (const [name, action] of cases) {
    const out = apply({ ...plugin, [name]: bug }, m, action);
    assert.equal(out.error, 'plugin_crashed', name);
    assert.ok(out.cause instanceof TypeError, name);
  }
  assert.deepEqual(m, before);
});

test('apply: Ausnahme mit Code bleibt eine Ablehnung, ohne brauchbaren Code ist sie ein Programmierfehler', () => {
  const m = createMatch(plugin, { options: { max: 1000 }, seats: seats2, seed: 3 });
  const thrown = (e) => apply({ ...plugin, move() { throw e; } }, m, { type: 'move', seat: 0, move: {} });
  assert.deepEqual(thrown(Object.assign(new Error('x'), { code: 'zu_hoch' })), { error: 'zu_hoch' });
  assert.deepEqual(thrown(new PluginError('eigener')), { error: 'eigener' });
  for (const e of [new Error('x'), Object.assign(new Error('x'), { code: '' }), Object.assign(new Error('x'), { code: 25 }), null, undefined, 'text']) {
    assert.deepEqual(thrown(e), { error: 'plugin_crashed', cause: e });
  }
  assert.deepEqual(apply(plugin, m, { type: 'move', seat: 0, move: { guess: -1 } }), { error: 'invalid_move' });
});
