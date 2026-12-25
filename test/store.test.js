import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/client/store.js';

function fake(init = {}, limit = Infinity) {
  const m = new Map(Object.entries(init));
  const s = {
    limit,
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem(k, v) {
      let size = k.length + String(v).length;
      for (const [a, b] of m) if (a !== k) size += a.length + b.length;
      if (size > s.limit) throw Object.assign(new Error('voll'), { name: 'QuotaExceededError' });
      m.set(k, String(v));
    },
    removeItem: (k) => { m.delete(k); },
    dump: () => Object.fromEntries(m),
  };
  return s;
}
const problems = () => { const list = []; return { list, onProblem: (c) => list.push(c) }; };

test('Lesen, Schreiben, Standardwerte auch bei null und kaputten Daten', () => {
  const storage = fake({ 'g.a': 'null', 'g.b': '{kaputt', 'fremd': '1' });
  const s = createStore({ prefix: 'g.', storage, defaults: { a: { n: 1 }, b: 2 } });
  assert.deepEqual(s.get('a'), { n: 1 });
  s.get('a').n = 9;
  assert.equal(s.get('a').n, 1, 'Standardwert bleibt unverändert');
  assert.equal(s.get('b'), 2);
  assert.equal(s.get('c', 7), 7);
  assert.equal(s.set('z', 0), true);
  assert.equal(s.get('z', 5), 0);
  s.clearAll(['fremd']);
  assert.deepEqual(storage.dump(), {});
});

test('Umstellung über mehrere Versionen, mit Rückfallkopie, nur einmal', () => {
  const storage = fake({ 'g.punkte': '5', 'g.alt': '"x"', 'fremd': '1' });
  let runs = 0;
  const cfg = { prefix: 'g.', version: 3, storage, migrate: { 2: (d) => { runs++; return { stats: { punkte: d.punkte } }; }, 3: (d) => ({ ...d, neu: true }) } };
  const s = createStore(cfg);
  assert.equal(s.status, 'migrated');
  assert.deepEqual(s.get('stats'), { punkte: 5 });
  assert.equal(s.get('neu'), true);
  assert.equal(s.get('alt', null), null);
  assert.deepEqual(s.backup(), { version: 1, entries: { punkte: '5', alt: '"x"' } });
  assert.equal(storage.getItem('fremd'), '1');
  assert.equal(createStore(cfg).status, 'ok');
  assert.equal(runs, 1);
});

test('Neues Gerät: keine Umstellung', () => {
  const s = createStore({ prefix: 'g.', version: 2, storage: fake(), migrate: { 2() { throw new Error('nie'); } } });
  assert.equal(s.status, 'ok');
  assert.equal(s.set('a', 1), true);
});

test('Gescheiterte Umstellung lässt die Daten unberührt; eine korrigierte Version holt sie', () => {
  const start = { 'g.a': '1', 'g.b': '2' };
  const storage = fake(start);
  const p = problems();
  const s = createStore({ prefix: 'g.', version: 2, storage, migrate: { 2: (d) => d.fehlt.x }, ...p });
  assert.equal(s.status, 'failed');
  assert.deepEqual(p.list, ['migrate_failed']);
  assert.equal(s.get('a', 0), 0);
  assert.equal(s.set('a', 9), false);
  assert.deepEqual(storage.dump(), start);
  assert.equal(createStore({ prefix: 'g.', version: 2, storage, migrate: { 2: (d) => ({ a: d.a + 1 }) } }).get('a'), 2);
});

test('Speicher läuft während der Umstellung voll: alles zurück', () => {
  const start = { 'g.a': '"kurz"', 'g.b': '2' };
  const storage = fake(start, 60);
  const s = createStore({ prefix: 'g.', version: 2, storage, migrate: { 2: () => ({ a: 1, lang: 'x'.repeat(80) }) } });
  assert.equal(s.status, 'failed');
  assert.deepEqual(storage.dump(), start);
});

test('Daten einer neueren Version bleiben unberührt, auch wenn ein anderer Tab umstellt', () => {
  const storage = fake({ 'g.a': '1' });
  const p = problems();
  const old = createStore({ prefix: 'g.', storage, ...p });
  const neu = createStore({ prefix: 'g.', version: 2, storage, migrate: { 2: () => ({ a: { n: 1 } }) } });
  assert.equal(old.set('a', 5), false);
  assert.deepEqual(neu.get('a'), { n: 1 });
  assert.deepEqual(p.list, ['newer']);
  assert.equal(createStore({ prefix: 'g.', storage }).status, 'newer');
});

test('Voller, fehlender und gesperrter Speicher: Meldung statt Absturz', () => {
  const p = problems();
  const s = createStore({ prefix: 'g.', storage: fake({}, 30), ...p });
  assert.equal(s.set('a', 'x'.repeat(50)), false);
  assert.equal(s.set('a', 'x'.repeat(50)), false);
  assert.deepEqual(p.list, ['full'], 'nur einmal gemeldet');
  const q = problems();
  const locked = new Proxy({}, { get() { throw new Error('SecurityError'); } });
  const t = createStore({ prefix: 'g.', storage: locked, defaults: { a: 1 }, ...q });
  assert.equal(t.status, 'blocked');
  assert.equal(t.get('a'), 1);
  assert.equal(t.set('a', 2), false);
  assert.equal(t.backup(), null);
  t.clearAll();
  assert.deepEqual(q.list, ['blocked']);
});

test('Fehlende Umstellung fällt beim Entwickeln auf', () => {
  assert.throws(() => createStore({ prefix: 'g.', version: 3, storage: fake(), migrate: { 3: (d) => d } }), /migrate\[2\]/);
});
