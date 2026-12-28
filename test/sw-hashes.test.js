// Update nur mit passenden Dateien: Werkzeug tools/sw-hashes.mjs und Vorlage templates/sw.js
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareLive, files, hash, stamp } from '../tools/sw-hashes.mjs';

const TEMPLATE = readFileSync(new URL('../templates/sw.js', import.meta.url), 'utf8');
const TOOL = fileURLToPath(new URL('../tools/sw-hashes.mjs', import.meta.url));
const SW = TEMPLATE.replace("  './'\n", "  './',\n  // 'alt.js',\n  'game.js',\n  \"style.css\"\n");
const NEW = { 'index.html': '<p>neu</p>', 'game.js': 'neu', 'style.css': 'p{}' };
const stamped = stamp(SW, (f) => NEW[f]);

/** Startet sw.js in einer nachgebauten Umgebung. serve(datei, abruf) liefert Text oder null für 404. */
function worker(source, serve, stores = new Map()) {
  const on = {}, asked = {};
  const caches = {
    open: async (n) => { if (!stores.has(n)) stores.set(n, new Map()); const m = stores.get(n); return { put: async (k, r) => { m.set(k, await r.text()); } }; },
  };
  vm.runInNewContext(source, {
    self: { addEventListener: (n, f) => { on[n] = f; } }, caches, crypto, Uint8Array, URL,
    Request: class { constructor(url, o) { this.url = url; this.cache = o.cache; } },
    setTimeout: (f) => setImmediate(f),
    fetch: async (q) => {
      assert.equal(q.cache, 'reload');
      asked[q.url] = (asked[q.url] ?? 0) + 1;
      const text = serve(q.url === './' ? 'index.html' : q.url, asked[q.url]);
      return new Response(text ?? '', { status: text === null ? 404 : 200 });
    },
  });
  return { asked, stores, install: () => { let p; on.install({ waitUntil: (x) => { p = x; } }); return p; } };
}

/** Der einzige Cache. Sein Name beginnt mit Präfix und Version. */
function only(stores) {
  assert.equal(stores.size, 1);
  const [[name, files]] = stores;
  assert.match(name, /^spiel-v0\.1\.0-/);
  return files;
}

test('Dateiliste: beide Anführungszeichen, ohne auskommentierte Zeilen', () => {
  assert.deepEqual(files(SW), ['./', 'game.js', 'style.css']);
  assert.throws(() => files('const FILES = [];'), /leer/);
  assert.throws(() => stamp("const FILES = ['a'];", () => ''), /HASHES/);
});

test('Stempeln ist wiederholbar und bemerkt jede Änderung', () => {
  assert.ok(stamped.includes(`"./": '${hash(NEW['index.html'])}'`));
  assert.equal(stamp(stamped, (f) => NEW[f]), stamped);
  assert.notEqual(stamp(stamped, (f) => NEW[f] + ' '), stamped);
});

test('Alle Dateien passen: Version wird gespeichert', async () => {
  const w = worker(stamped, (f) => NEW[f]);
  await w.install();
  assert.deepEqual(Object.fromEntries(only(w.stores)), { './': NEW['index.html'], 'game.js': 'neu', 'style.css': 'p{}' });
});

test('Neue Fassung mit gleicher Versionsnummer lässt den Cache der laufenden Fassung unberührt', async () => {
  for (const name of Object.keys(NEW)) {
    const later = { ...NEW, [name]: 'später' }, first = worker(stamped, (f) => NEW[f]);
    await first.install();
    const running = only(first.stores), before = Object.fromEntries(running);
    await worker(stamp(stamped, (f) => later[f]), (f) => later[f], first.stores).install();
    assert.deepEqual(Object.fromEntries(running), before, name);
    assert.equal(first.stores.size, 2, name);
  }
});

test('Halb verteilter Deploy: Installation scheitert, nichts wird gespeichert', async () => {
  const w = worker(stamped, (f) => (f === 'game.js' ? 'alt' : NEW[f]));
  await assert.rejects(w.install(), /game\.js/);
  assert.equal(w.asked['game.js'], 3);
  assert.equal(w.stores.size, 0);
});

test('Neue Fassung oder Datei kommt beim zweiten Versuch an', async () => {
  for (const first of ['alt', null]) {
    const w = worker(stamped, (f, n) => (f === 'game.js' && n === 1 ? first : NEW[f]));
    await w.install();
    assert.equal(only(w.stores).get('game.js'), 'neu');
  }
});

test('Ohne Fingerabdrücke installiert sich nichts', async () => {
  await assert.rejects(worker(SW, (f) => NEW[f]).install(), /Falsche Fassung/);
});

test('Live-Vergleich nennt abweichende und fehlende Dateien', async () => {
  const load = (map) => async (u) => { const f = u.pathname.slice(3) || 'index.html'; return new Response(map[f] ?? '', { status: f in map ? 200 : 404 }); };
  assert.deepEqual(await compareLive(stamped, 'https://x.test/a/', load(NEW)), []);
  assert.deepEqual(await compareLive(stamped, 'https://x.test/a/', load({ 'index.html': 'alt', 'game.js': 'neu' })), ['./', 'style.css']);
});

test('Aufruf: schreiben, prüfen, veraltet', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sw-'));
  const run = (...a) => execFileSync(process.execPath, [TOOL, ...a], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
  try {
    for (const [f, text] of Object.entries({ ...NEW, 'sw.js': SW })) writeFileSync(join(dir, f), text);
    assert.throws(() => run('--check'), /veraltet/);
    assert.match(run(), /3 Dateien ok/);
    assert.match(run('--check'), /ok/);
    writeFileSync(join(dir, 'game.js'), 'neuer');
    assert.throws(() => run('--check'), /veraltet/);
    assert.throws(() => run('--falsch'), /unbekannt/);
  } finally { rmSync(dir, { recursive: true }); }
});
