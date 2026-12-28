import { readFileSync } from 'node:fs';
// Test des Servers in workerd (Miniflare): Worker, GameRoom mit SQLite und Hibernation, Gate, RemoteRoom.
// Ohne installiertes miniflare (z. B. in der Release-Action ohne npm ci) werden diese Tests übersprungen.
import { test as nodeTest, before, after } from 'node:test';
import assert from 'node:assert/strict';
const Miniflare = await import('miniflare').then((m) => m.Miniflare, () => null);
const test = Miniflare ? nodeTest : (name, fn) => nodeTest(name, { skip: 'miniflare fehlt (npm install)' }, fn);
import plugin from '../examples/zahlenraten/plugin.js';
import { RemoteRoom } from '../src/client/remote-room.js';

let mf, base;
before(async () => {
  if (!Miniflare) return;
  mf = new Miniflare({
    modules: true,
    scriptPath: new URL('./fixtures/worker.js', import.meta.url).pathname,
    modulesRoot: new URL('..', import.meta.url).pathname,
    modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
    compatibilityDate: '2025-12-01',
    durableObjects: { ROOM: { className: 'GameRoom', useSQLite: true }, GATE: { className: 'Gate', useSQLite: true } },
    port: 0,
  });
  base = (await mf.ready).toString().replace(/\/$/, '');
});
after(async () => { await mf?.dispose(); });

const memKeys = () => { const m = {}; return { get: (c) => m[c] ?? [], add: (c, k) => { (m[c] ??= []).push(k); }, codes: () => Object.keys(m) }; };
const until = (room, pred, ms = 5000) => new Promise((resolve, reject) => {
  if (pred(room.info())) return resolve(room.info());
  const t = setTimeout(() => { off(); reject(new Error('timeout ' + JSON.stringify({ seq: room.info().seq, active: room.info().active, status: room.info().status, n: room.info().view?.guesses?.length, last: room.info().view?.guesses?.at(-1) }))); }, ms);
  let off = () => {};
  off = room.on('state', (i) => { if (pred(i)) { clearTimeout(t); off(); resolve(i); } });
});

test('Unbekannter Code: 404, kein Speicher', async () => {
  const r = await fetch(`${base}/api/v1/games/ABCDEF`);
  assert.equal(r.status, 404);
  assert.equal((await fetch(`${base}/api/v1/games/xx`)).status, 404);
});

test('Ungültige Partie wird abgelehnt', async () => {
  const r = await fetch(`${base}/api/v1/games`, { method: 'POST', body: JSON.stringify({ options: { max: 5 }, seats: [{ kind: 'here', name: 'A' }, { kind: 'invite' }], seatKeys: { 0: 'k'.repeat(32) } }) });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, 'bad_max');
});

test('Anlegen: Programmierfehler im Plugin ist server_error, ohne Einzelheiten für das Gerät', async () => {
  // Eigene Adresse, damit das Limit für neue Partien die anderen Tests nicht trifft
  const create = (body) => fetch(`${base}/api/v1/games`, { method: 'POST', headers: { 'cf-connecting-ip': '203.0.113.7' }, body: JSON.stringify({ seatKeys: { 0: 'k'.repeat(32) }, ...body }) });
  const crash = await create({ options: { crash: true }, seats: [{ kind: 'here', name: 'A' }, { kind: 'invite' }] });
  assert.equal(crash.status, 500);
  assert.deepEqual(await crash.json(), { error: 'server_error' });
  const bad = await create({ options: { max: 100 }, seats: [{ kind: 'here', name: 'A' }, null] });
  assert.equal(bad.status, 400);
  assert.deepEqual(await bad.json(), { error: 'bad_seat_kind' });
});

test('Online-Partie: Gastgeber und Gast über RemoteRoom bis zum Ende', async () => {
  const hostKeys = memKeys();
  const host = await (await RemoteRoom.create({ plugin, base, keys: hostKeys, options: { max: 1000 }, seats: [{ kind: 'here', name: 'Ana' }, { kind: 'invite' }] })).ready;
  assert.match(host.code, /^[2-9A-Z]{6}$/);
  assert.deepEqual(host.mine, [0]);
  const pv = await RemoteRoom.preview({ base, code: host.code });
  assert.equal(pv.status, 'lobby');
  assert.equal(pv.seats[1].status, 'open');

  const guest = await new RemoteRoom({ plugin, code: host.code, base, keys: memKeys() }).connect().ready;
  assert.deepEqual(guest.mine, []);
  guest.join(1, 'Ben');
  await until(guest, (i) => i.you.includes(1));
  await until(host, (i) => i.seats[1]?.name === 'Ben');
  host.begin();
  const st = await until(guest, (i) => i.status === 'running');
  await until(host, (i) => i.status === 'running');
  assert.equal(st.view.secret, null, 'Sicht ohne Geheimnis');

  // Binäre Suche beider Seiten bis zum Treffer.
  let lo = 1, hi = 1000, guard = 0;
  const onMove = () => {
    const g = host.info().view.guesses.at(-1);
    if (g) { if (g.hint === 1) lo = Math.max(lo, g.g + 1); if (g.hint === -1) hi = Math.min(hi, g.g - 1); }
  };
  host.on('moved', onMove);
  while (host.info().active.length && guard++ < 40) {
    const seat = host.info().active[0];
    const room = seat === 0 ? host : guest;
    const seq = host.info().seq;
    await until(room, (i) => i.seq === seq);
    assert.equal(room.move(seat, { guess: Math.floor((lo + hi) / 2) }), null);
    await until(host, (i) => i.seq > seq || !!i.result);
  }
  const end = await until(guest, (i) => i.status === 'ended');
  assert.ok(end.result.ranking.length === 2);
  host.close();
  guest.close();
});

test('KI zieht im Durable Object; Wiedereinstieg mit Sitz-Schlüssel', async () => {
  const keys = memKeys();
  const host = await (await RemoteRoom.create({ plugin, base, keys, options: { max: 100 }, seats: [{ kind: 'here', name: 'Ana' }, { kind: 'invite' }] })).ready;
  host.begin(); // leerer Einladen-Sitz wird KI
  await until(host, (i) => i.status === 'running');
  assert.equal(host.seats[1].kind, 'ai');
  // Ein Zug von uns, dann muss die KI antworten.
  if (host.info().active[0] === 0) { const s = host.info().seq; host.move(0, { guess: 1 }); await until(host, (i) => i.seq > s); }
  if (!host.info().result) await until(host, (i) => i.active[0] === 0 || !!i.result, 5000);
  const seq = host.info().seq;
  host.close();
  const again = await new RemoteRoom({ plugin, code: host.code, base, keys }).connect().ready;
  assert.deepEqual(again.mine, [0]);
  assert.equal(again.info().seq, seq);
  const stranger = await new RemoteRoom({ plugin, code: host.code, base, keys: memKeys() }).connect().ready;
  assert.deepEqual(stranger.mine, []);
  again.close();
  stranger.close();
});

test('Revanche online: Gastgeber legt an, Gast folgt auf seinen Sitz', async () => {
  const host = await (await RemoteRoom.create({ plugin, base, keys: memKeys(), options: { max: 100 }, seats: [{ kind: 'here', name: 'Ana' }, { kind: 'invite' }] })).ready;
  const guest = await new RemoteRoom({ plugin, code: host.code, base, keys: memKeys() }).connect().ready;
  guest.join(1, 'Ben');
  await until(guest, (i) => i.you.includes(1));
  await until(host, (i) => i.seats[1]?.name === 'Ben');
  host.begin();
  await until(host, (i) => i.status === 'running');
  await until(guest, (i) => i.status === 'running');
  host.resign(0);
  await until(guest, (i) => i.status === 'ended');
  await until(host, (i) => i.status === 'ended');
  const next = await host.rematch();
  assert.notEqual(next.code, host.code);
  assert.deepEqual(next.mine, [0]);
  await until(guest, (i) => i.rematch === next.code);
  const g2 = await guest.followRematch();
  assert.deepEqual(g2.mine, [1]);
  await until(next, (i) => i.seats[1]?.name === 'Ben');
  const pv = await RemoteRoom.preview({ base, code: host.code });
  assert.equal(pv.rematch, next.code);
  for (const r of [host, guest, next, g2]) r.close();
});

test('Gate: höchstens 5 neue Spontan-Partien pro Adresse und Stunde', async () => {
  // Drei Partien legten die Tests oben schon an (gleiche Adresse „local“), dazu die Revanche.
  const body = JSON.stringify({ options: {}, seats: [{ kind: 'here', name: 'A' }, { kind: 'invite' }], seatKeys: { 0: 'k'.repeat(32) } });
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await fetch(`${base}/api/v1/games`, { method: 'POST', body })).status);
  assert.ok(codes.includes(429), codes.join(','));
});

test('Health nennt die Versionen', async () => {
  const h = await (await fetch(`${base}/api/v1/health`)).json();
  assert.deepEqual(h, { ok: true, core: readFileSync(new URL('../version.txt', import.meta.url), 'utf8').trim(), plugin: '1.0.0' });
});
