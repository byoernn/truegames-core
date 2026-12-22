// Diagnose: Schwärzung, Prüfung, Client-Modul, Collector truegames-diag und Route im Spiel-Worker.
import { test as nodeTest, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { redact, normalize, makeRecord, makeRequest, newRun, isRun } from '../src/shared/diag.js';
import { createDiag } from '../src/client/diag.js';
const Miniflare = await import('miniflare').then((m) => m.Miniflare, () => null);
const mfTest = Miniflare ? nodeTest : (name, fn) => nodeTest(name, { skip: 'miniflare fehlt (npm install)' }, fn);
const test = nodeTest;

test('redact: URLs, Tokens, Codes, Textprobe, Länge', () => {
  assert.equal(redact('GET https://kk.example/app/callback?code=abc&state=x#frag'), 'GET https://kk.example/app/callback');
  assert.equal(redact('https://kk.example/#/anmeldung?code=abc'), 'https://kk.example/#/anmeldung');
  assert.equal(redact('ging zu #/spiel/ABCDEF'), 'ging zu #/spiel/[code]');
  assert.equal(redact('Authorization: Bearer eyJhbGciOi.x.y'), 'Authorization: Bearer [redacted]');
  assert.equal(redact('tok eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0'), 'tok [redacted]');
  assert.equal(redact('k=' + 'a'.repeat(40)), 'k=[redacted]');
  assert.equal(redact('[probe] text=42 "Spieler Max hat gewonnen"'), '[probe] text=42');
  assert.equal(redact('ab '.repeat(100)).length, 256);
  assert.equal(redact('TypeError: x is undefined at board.js:12'), 'TypeError: x is undefined at board.js:12');
});

test('Lauf-ID: 10 Zeichen, ohne verwechselbare Zeichen', () => {
  for (let i = 0; i < 50; i++) assert.ok(isRun(newRun()));
  assert.ok(!isRun('DG7K3MQ9X0'));
});

const services = new Set(['kaesekaestchen', 'truegames-app']);
const resource = { 'service.name': 'kaesekaestchen', 'service.version': '0.8.0', 'truegames.run': 'DG7K3MQ9XF' };

test('normalize: Pflichtattribute, Liste der Schlüssel, Grenzen', () => {
  const rec = makeRecord('ERROR', 'js.error', 'Fehler bei https://a.b/c?x=1', { 'code.lineno': 12, 'seat.name': 'Max' });
  rec.attributes.push({ key: 'user.name', value: { stringValue: 'Max' } });
  const n = normalize(makeRequest(resource, [rec]), { services });
  assert.equal(n.ok, true);
  assert.equal(n.run, 'DG7K3MQ9XF');
  assert.deepEqual(n.records[0].attrs, { 'code.lineno': 12, 'event.name': 'js.error' });
  assert.equal(n.records[0].body, 'Fehler bei https://a.b/c');
  assert.equal(n.records[0].severity, 'ERROR');
  assert.equal(normalize(makeRequest({ ...resource, 'truegames.run': 'kurz' }, [rec]), { services }).error, 'bad_run');
  assert.equal(normalize(makeRequest({ ...resource, 'service.name': 'fremd' }, [rec]), { services }).error, 'bad_service');
  assert.equal(normalize(makeRequest({ ...resource, 'service.name': 'fremd' }, [rec]), { services, service: 'kaesekaestchen' }).service, 'kaesekaestchen');
  assert.equal(normalize(makeRequest(resource, Array(201).fill(rec)), { services }).error, 'too_many');
  assert.equal(normalize({}, { services }).error, 'invalid');
});

function memStorage() { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; }
function fakeWin() {
  const ls = {};
  return {
    addEventListener: (e, f) => { (ls[e] ||= []).push(f); }, removeEventListener: (e, f) => { ls[e] = (ls[e] || []).filter((x) => x !== f); },
    fire: (e, ev) => (ls[e] || []).forEach((f) => f(ev)), ls,
    console: { error() {}, warn() {} }, navigator: { userAgent: 'Test/1.0', onLine: true },
  };
}

test('createDiag: aus, an, Fehler erfassen, senden, beenden', async () => {
  const storage = memStorage(); const win = fakeWin(); const posts = [];
  const fetchImpl = async (url, init) => { posts.push(JSON.parse(init.body)); return { ok: true, status: 200 }; };
  let t = 1_000_000;
  const diag = createDiag({ service: 'kaesekaestchen', version: '0.8.0', storage, win, fetchImpl, now: () => t, timers: {} });
  diag.log('ERROR', 'x', 'aus');
  assert.equal(diag.active, false); assert.equal(diag.count, 0); assert.equal(win.ls.error, undefined);
  const changes = []; diag.on((a) => changes.push(a));
  const run = diag.start();
  assert.ok(isRun(run)); assert.deepEqual(changes, [true]);
  win.fire('error', { message: 'Boom', filename: 'https://kk/src/a.js?v=1', lineno: 3, error: { name: 'TypeError', stack: 'at a.js' } });
  win.console.error('kaputt', new Error('nein'));
  diag.metric('ai.think', 84, 'ms');
  assert.equal(diag.count, 4);
  await diag.flush();
  const recs = posts.flatMap((p) => p.resourceLogs[0].scopeLogs[0].logRecords);
  assert.equal(recs.length, 4);
  const err = recs.find((r) => r.attributes.some((a) => a.value.stringValue === 'js.error'));
  assert.ok(err.attributes.some((a) => a.key === 'code.filepath' && a.value.stringValue === '/src/a.js'));
  assert.equal(posts.at(-1).resourceLogs[0].resource.attributes.find((a) => a.key === 'truegames.run').value.stringValue, run);
  const before = posts.length; await diag.flush(); assert.equal(posts.length, before, 'nichts doppelt senden');
  // Neuladen setzt den Lauf fort
  const again = createDiag({ service: 'kaesekaestchen', version: '0.8.0', storage, win: fakeWin(), fetchImpl, now: () => t, timers: {} });
  assert.equal(again.run, run); assert.equal(again.count, 4);
  // nach 24 Stunden aus
  t += 25 * 3600 * 1000;
  const late = createDiag({ service: 'kaesekaestchen', version: '0.8.0', storage, win: fakeWin(), fetchImpl, now: () => t, timers: {} });
  assert.equal(late.active, false);
  diag.stop(); assert.equal(storage.getItem('truegames.diag.v1'), null); assert.equal(win.ls.error.length, 0);
});

test('createDiag: Übergabe an die TrueGames-App (window.TrueGames)', async () => {
  const win = fakeWin(); const msgs = [];
  win.TrueGames = { apiVersion: 1, postMessage: (m) => msgs.push(JSON.parse(m)) };
  const diag = createDiag({ service: 'kaesekaestchen', version: '0.8.0', endpoint: null, storage: memStorage(), win, timers: {} });
  diag.start(); diag.log('WARN', 'room.reconnect', 'neu verbunden');
  await diag.flush();
  assert.equal(msgs[0].type, 'diag');
  assert.equal(msgs.flatMap((m) => m.records).length, 2);
  assert.equal(diag.exportFile(), 'app');
});

// ---- Collector und Spiel-Route in workerd ----
let mf, base;
const common = { modules: true, modulesRoot: new URL('..', import.meta.url).pathname, modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }], compatibilityDate: '2025-12-01' };
const lines = [];
before(async () => {
  if (!Miniflare) return;
  mf = new Miniflare({
    port: 0,
    handleRuntimeStdio(stdout) { stdout.on('data', (d) => lines.push(...String(d).split('\n').filter(Boolean))); },
    workers: [
      {
        ...common, name: 'game', scriptPath: new URL('./fixtures/worker.js', import.meta.url).pathname,
        durableObjects: { ROOM: { className: 'GameRoom', useSQLite: true }, GATE: { className: 'Gate', useSQLite: true } },
        bindings: { SESSION_SECRET: 's'.repeat(32) },
        serviceBindings: { DIAG: { name: 'diag', entrypoint: 'DiagService' } },
      },
      {
        ...common, name: 'static', scriptPath: new URL('./fixtures/static-worker.js', import.meta.url).pathname, routes: ['static.test/*'],
        bindings: { TG_SALT: 't'.repeat(32) },
        serviceBindings: { DIAG: { name: 'diag', entrypoint: 'DiagService' } },
      },
      {
        ...common, name: 'diag', scriptPath: new URL('./fixtures/diag-worker.js', import.meta.url).pathname, routes: ['diag.test/*'],
        durableObjects: { LIMITER: { className: 'Limiter', useSQLite: true } },
        bindings: { SERVICES: 'zahlenraten,kaesekaestchen,bildpuzzelei', DIAG_SALT: 'd'.repeat(32) },
      },
    ],
  });
  base = (await mf.ready).toString().replace(/\/$/, '');
});
after(async () => { await mf?.dispose(); });

const post = (url, body, headers = {}) => mf.dispatchFetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

mfTest('truegames-diag: /v1/logs nimmt an, schreibt Zeilen ohne IP, begrenzt', async () => {
  const h = await mf.dispatchFetch('http://diag.test/health');
  assert.equal((await h.json()).ok, true);
  const run = newRun();
  const req = makeRequest({ 'service.name': 'truegames-app', 'service.version': '0.5.0', 'truegames.run': run, 'device.model.name': 'Test' },
    [makeRecord('ERROR', 'app.js-error', 'Fehler https://x.y/a?code=GEHEIM', { 'truegames.entry_id': 'cat-kaesekaestchen' })]);
  const r = await post('http://diag.test/v1/logs', req, { 'cf-connecting-ip': '203.0.113.9' });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { run, accepted: 1, rejected: 0 });
  assert.equal((await post('http://diag.test/v1/logs', req, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await mf.dispatchFetch('http://diag.test/v1/logs', { method: 'POST', headers: { 'content-type': 'application/x-protobuf' }, body: 'x' })).status, 415);
  assert.equal((await post('http://diag.test/v1/logs', makeRequest({ ...resource, 'service.name': 'fremd' }, []))).status, 400);
  await new Promise((res) => setTimeout(res, 300));
  const mine = lines.filter((l) => l.includes(run));
  assert.ok(mine.some((l) => l.includes('"event":"app.js-error"') && l.includes('cat-kaesekaestchen')), mine.join('\n'));
  assert.ok(!mine.some((l) => l.includes('GEHEIM') || l.includes('203.0.113.9')));
});

mfTest('Spiel-Route /api/v1/diag: erzwingt service.name, leitet weiter', async () => {
  const run = newRun();
  const req = makeRequest({ 'service.name': 'truegames-app', 'service.version': '1.0.0', 'truegames.run': run }, [makeRecord('INFO', 'page.load', 'ok')]);
  const r = await post(`${base}/api/v1/diag`, req);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).accepted, 1);
  await new Promise((res) => setTimeout(res, 300));
  assert.ok(lines.some((l) => l.includes(run) && l.includes('"service":"zahlenraten"')));
  assert.equal((await post(`${base}/api/v1/diag`, 'x'.repeat(70 * 1024))).status, 413);
});

mfTest('handleDiag: Worker ohne GameRoom und Gate', async () => {
  const run = newRun();
  const req = makeRequest({ 'service.name': 'kaesekaestchen', 'service.version': '1.0.0', 'truegames.run': run }, [makeRecord('INFO', 'page.load', 'ok')]);
  const r = await post('http://static.test/api/v1/diag', req);
  assert.equal(r.status, 200);
  await new Promise((res) => setTimeout(res, 300));
  assert.ok(lines.some((l) => l.includes(run) && l.includes('"service":"bildpuzzelei"')));
});
