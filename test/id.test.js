// truegames-id und Anmeldung im Spiel, in workerd (Miniflare): OAuth (gefälschter Anbieter), Passkey,
// Kontoseite, Geräte-Code, Service Binding, Sitze an pid, „Meine Partien“, claim.
import { test as nodeTest, before, after } from 'node:test';
import assert from 'node:assert/strict';
const Miniflare = await import('miniflare').then((m) => m.Miniflare, () => null);
const test = Miniflare ? nodeTest : (name, fn) => nodeTest(name, { skip: 'miniflare fehlt (npm install)' }, fn);
import plugin from '../examples/zahlenraten/plugin.js';
import { RemoteRoom } from '../src/client/remote-room.js';
import { createAuth } from '../src/client/auth.js';
import { randomId, pkceChallenge, sign } from '../src/shared/crypto.js';
import { softAuthenticator } from './helpers/authenticator.js';
import { hotp, totpStep } from '../id/src/totp.js';

const ID = 'http://id.test';
const root = new URL('..', import.meta.url).pathname;
const common = { modules: true, modulesRoot: root, modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }], compatibilityDate: '2025-12-01' };
let mf, base;

before(async () => {
  if (!Miniflare) return;
  mf = new Miniflare({
    port: 0,
    workers: [
      {
        ...common, name: 'game', scriptPath: new URL('./fixtures/worker.js', import.meta.url).pathname,
        durableObjects: { ROOM: { className: 'GameRoom', useSQLite: true }, GATE: { className: 'Gate', useSQLite: true } },
        bindings: { SESSION_SECRET: 's'.repeat(32), ID_URL: ID },
        serviceBindings: { ID: { name: 'id', entrypoint: 'IdService' } },
      },
      {
        ...common, name: 'id', scriptPath: new URL('./fixtures/id-worker.js', import.meta.url).pathname, routes: ['id.test/*'],
        durableObjects: {
          ACCOUNT: { className: 'Account', useSQLite: true }, LOGIN_INDEX: { className: 'LoginIndex', useSQLite: true },
          TICKET: { className: 'Ticket', useSQLite: true }, LIMITER: { className: 'Limiter', useSQLite: true },
        },
        bindings: {
          ID_SECRET: 'i'.repeat(32), PEPPER: 'p'.repeat(32), PID_SECRET: 'q'.repeat(32),
          CLIENTS: JSON.stringify({ zahlenraten: 'https://game.test' }),
          GITHUB_ID: 'gh-id', GITHUB_SECRET: 'gh-secret',
          PROVIDER_OVERRIDES: JSON.stringify({ github: { authorize: 'http://provider.test/authorize', token: 'http://provider.test/token', user: 'http://provider.test/user' } }),
          ANDROID_APPS: JSON.stringify([{ package: 'io.github.byoernn.truegames.github', sha256: ['71:CB'] }]),
        },
        outboundService: 'provider',
      },
      { ...common, name: 'provider', scriptPath: new URL('./fixtures/fake-provider.js', import.meta.url).pathname },
    ],
  });
  base = (await mf.ready).toString().replace(/\/$/, '');
});
after(async () => { await mf?.dispose(); });

// Kleiner Browser für truegames-id: Cookies pro Instanz, keine automatischen Weiterleitungen.
function browser(ip) {
  const jar = new Map();
  const go = async (path, init = {}) => {
    const headers = new Headers(init.headers);
    if (ip) headers.set('CF-Connecting-IP', ip); // eigene Adresse: 5 neue Konten pro Adresse und Stunde
    if (jar.size) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    if (init.method === 'POST' && !headers.has('origin')) headers.set('origin', ID);
    const res = await mf.dispatchFetch(path.startsWith('http') ? path : ID + path, { ...init, headers, redirect: 'manual' });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [kv, ...attrs] = c.split(';');
      const [k, v] = kv.split('=');
      if (attrs.some((a) => a.trim() === 'Max-Age=0')) jar.delete(k); else jar.set(k, v);
    }
    return res;
  };
  return { go, jar };
}
const flowOf = (html) => html.match(/data-flow="([^"]+)"/)[1].replace(/&amp;/g, '&');
const csrfOf = (html) => html.match(/name="csrf" value="([^"]+)"/)[1];

async function githubLogin(b, start, user) {
  // Folgt Weiterleitungen bis zur Anmeldeseite oder zum Anbieter; meldet dort als `user` an.
  let res = await b.go(start);
  for (let i = 0; i < 4; i++) {
    const loc = res.headers.get('location');
    if (res.status !== 302 || !loc) break;
    if (loc.startsWith('http://provider.test/')) {
      const auth = new URL(loc);
      assert.equal(auth.searchParams.get('scope'), null);
      assert.equal(auth.searchParams.get('redirect_uri'), `${ID}/cb/github`);
      return b.go(`/cb/github?code=code-${user}&state=${encodeURIComponent(auth.searchParams.get('state'))}`);
    }
    if (!loc.startsWith('/login') && !loc.startsWith('/start')) return res; // schon angemeldet: Ziel erreicht
    res = await b.go(loc);
  }
  if (res.status === 302) return res;
  const f = flowOf(await res.text());
  return githubLogin(b, `/start/github?f=${encodeURIComponent(f)}`, user);
}

async function continueLogin(b, start) {
  // Mit Sitzung: Die Anmeldeseite zeigt „Weiter als …“ (kein stilles Weiterleiten). Das Formular absenden.
  const html = await (await b.go(start)).text();
  assert.match(html, /action="\/login\/continue"/);
  const f = html.match(/name="f" value="([^"]+)"/)[1].replace(/&amp;/g, '&');
  return b.go('/login/continue', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `csrf=${encodeURIComponent(csrfOf(html))}&f=${encodeURIComponent(f)}` });
}

async function gameLogin(b, user, { cont = false } = {}) {
  const verifier = randomId(48);
  const state = randomId(24);
  const start = `/login?client=zahlenraten&state=${state}&challenge=${await pkceChallenge(verifier)}`;
  const res = cont ? await continueLogin(b, start) : await githubLogin(b, start, user);
  assert.equal(res.status, 302);
  const to = new URL(res.headers.get('location').replace('#/anmeldung?', '?'));
  assert.equal(to.origin, 'https://game.test');
  assert.equal(to.searchParams.get('state'), state);
  return { code: to.searchParams.get('code'), verifier };
}
const exchange = (body) => fetch(`${base}/api/v1/auth/exchange`, { method: 'POST', body: JSON.stringify(body) });

test('Konfiguration und assetlinks', async () => {
  assert.deepEqual(await (await fetch(`${base}/api/v1/auth/config`)).json(), { enabled: true, idUrl: ID, client: 'zahlenraten' });
  const al = await (await mf.dispatchFetch(`${ID}/.well-known/assetlinks.json`)).json();
  assert.equal(al[0].target.package_name, 'io.github.byoernn.truegames.github');
  const lp = await mf.dispatchFetch(`${ID}/login?client=fremd&state=${'x'.repeat(20)}&challenge=${'y'.repeat(43)}`);
  assert.equal(lp.status, 400);
  assert.match(lp.headers.get('content-security-policy'), /frame-ancestors 'none'/);
});

test('App-Rücksprung: Seite mit Knopf auf denselben App-Link und Rückfall im Browser', async () => {
  const r = await mf.dispatchFetch(`${ID}/app/callback?client=zahlenraten&code=abc_DEF-1&state=xyz.9~`);
  const html = await r.text();
  assert.equal(r.status, 200);
  assert.ok(html.includes(`href="${ID}/app/callback?client=zahlenraten&amp;code=abc_DEF-1&amp;state=xyz.9~"`));
  assert.ok(html.includes('href="https://game.test/#/anmeldung?code=abc_DEF-1&amp;state=xyz.9~"'));
  assert.equal((await mf.dispatchFetch(`${ID}/app/callback?client=zahlenraten&code=a%20b&state=x`)).status, 400);
});

test('Einrichtung GitHub: Manifest-Formular, Code-Seite', async () => {
  const r = await mf.dispatchFetch(`${ID}/setup/github`);
  const html = await r.text();
  assert.match(r.headers.get('content-security-policy'), /form-action https:\/\/github\.com/);
  const manifest = JSON.parse(html.match(/name="manifest" value="([^"]+)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  assert.deepEqual(manifest.callback_urls, [`${ID}/cb/github`]);
  assert.deepEqual(manifest.default_permissions, {});
  assert.match(await (await mf.dispatchFetch(`${ID}/setup/github/done?code=abc12345`)).text(), /abc12345/);
  assert.equal((await mf.dispatchFetch(`${ID}/setup/github/done?code=<x>`)).status, 404);
});

test('OAuth: Code mit PKCE einlösen, nur einmal, pid stabil und pro Person verschieden', async () => {
  const a = browser();
  const { code, verifier } = await gameLogin(a, 'u1');
  assert.equal((await exchange({ code, verifier: randomId(48) })).status, 400); // falscher Verifier verbraucht den Code
  const again = await gameLogin(a, 'u1', { cont: true }); // Sitzung auf truegames-id: „Weiter als …“
  // Die Seite mit Sitzung zeigt auch alle anderen Wege; „Weiter“ ohne gültiges CSRF-Feld führt zurück zur Seite
  const withSession = await (await a.go(`/login?client=zahlenraten&state=${randomId(24)}&challenge=${'y'.repeat(43)}`)).text();
  assert.match(withSession, /data-passkey="register"/);
  assert.doesNotMatch(withSession, /href="\/start\/github/); // GitHub nutzt das Konto schon
  assert.match(withSession, /data-passkey="login"/); // noch kein Passkey im Konto
  const bad = await a.go('/login/continue', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `csrf=x&f=${encodeURIComponent(withSession.match(/name="f" value="([^"]+)"/)[1].replace(/&amp;/g, '&'))}` });
  assert.match(bad.headers.get('location'), /^\/login\?f=/);
  const r = await exchange(again);
  assert.equal(r.status, 200);
  const t1 = await r.json();
  assert.match(t1.pid, /^[\w-]{43}$/);
  assert.equal((await exchange(again)).status, 400); // Einmal-Code
  const t1b = await (await exchange(await gameLogin(browser(), 'u1'))).json();
  assert.equal(t1b.pid, t1.pid);
  const t2 = await (await exchange(await gameLogin(browser(), 'u2'))).json();
  assert.notEqual(t2.pid, t1.pid);
  assert.ok(!JSON.stringify(t1).includes('42u1'));
});

test('Passkey: neues Konto, Anmeldung, Anbieter dazu, Kontoseite, überall abmelden, löschen', async () => {
  const b = browser();
  const auth = await softAuthenticator({ rpId: 'id.test', origin: ID });
  const f = flowOf(await (await b.go((await b.go('/konto')).headers.get('location'))).text());
  // Registrieren
  let o = await (await b.go('/passkey/options', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'register', f }) })).json();
  const reg = await auth.create({ challenge: o.challenge, userId: o.userId });
  let fin = await b.go('/passkey/finish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: o.token, f, credential: reg }) });
  assert.equal(fin.status, 200, await fin.clone().text());
  assert.equal((await fin.json()).redirect, '/konto');
  // Wiederholung derselben Challenge scheitert
  assert.equal((await b.go('/passkey/finish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: o.token, f, credential: reg }) })).status, 400);
  // Fremde Origin scheitert
  assert.equal((await b.go('/passkey/options', { method: 'POST', headers: { origin: 'https://evil.test', 'content-type': 'application/json' }, body: '{}' })).status, 403);
  // Anmelden in neuem Browser
  const b2 = browser();
  o = await (await b2.go('/passkey/options', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'login', f }) })).json();
  const as = await auth.get({ challenge: o.challenge });
  fin = await b2.go('/passkey/finish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: o.token, f, credential: as }) });
  assert.equal(fin.status, 200);
  // GitHub dazunehmen
  let page = await (await b2.go('/konto')).text();
  assert.match(page, /Passkey/);
  const linked = await githubLogin(b2, `/start/github?f=${encodeURIComponent(flowOf(page))}`, 'u3');
  assert.equal(linked.headers.get('location'), '/konto');
  page = await (await b2.go('/konto')).text();
  assert.match(page, /GitHub/);
  // GitHub-Login u3 führt jetzt zu diesem Konto: gleiches pid wie über den Passkey
  const viaGh = await (await exchange(await gameLogin(browser(), 'u3'))).json();
  const viaPk = await (await exchange(await gameLogin(b2, 'egal', { cont: true }))).json(); // Sitzung aus dem Passkey: „Weiter als …“
  assert.equal(viaGh.pid, viaPk.pid);
  // Überall abmelden: alte Sitzung in b ist ungültig
  const csrf = csrfOf(page);
  const out = await b2.go('/konto/logout-all', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `csrf=${encodeURIComponent(csrf)}` });
  assert.equal(out.status, 302);
  assert.equal((await b.go('/konto')).status, 302);
  // Wieder anmelden (GitHub u3) und Konto löschen; danach ist u3 ein neues Konto
  const b3 = browser();
  await githubLogin(b3, '/konto', 'u3');
  page = await (await b3.go('/konto')).text();
  // Konto mit Passkey: Löschen verlangt eine Bestätigung mit dem Passkey (E22)
  const notFresh = await b3.go('/konto/delete', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `csrf=${encodeURIComponent(csrfOf(page))}` });
  assert.equal(notFresh.headers.get('location'), '/konto/bestaetigen');
  assert.match(await (await b3.go('/konto/bestaetigen')).text(), /data-passkey="confirm"/);
  o = await (await b3.go('/passkey/options', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'confirm' }) })).json();
  assert.equal(o.allow.length, 1);
  fin = await b3.go('/passkey/finish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: o.token, credential: await auth.get({ challenge: o.challenge }) }) });
  assert.equal((await fin.json()).redirect, '/konto?ok=confirmed');
  const del = await b3.go('/konto/delete', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `csrf=${encodeURIComponent(csrfOf(page))}` });
  assert.equal(del.headers.get('location'), '/konto?done=deleted');
  const fresh = await (await exchange(await gameLogin(browser(), 'u3'))).json();
  assert.notEqual(fresh.pid, viaGh.pid);
  // Ohne CSRF-Feld passiert nichts
  const b4 = browser();
  await githubLogin(b4, '/konto', 'u4');
  assert.equal((await b4.go('/konto/delete', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'csrf=x' })).headers.get('location'), '/konto?e=csrf');
});

test('Geräte-Code und Verlängern; gelöschtes Konto wird beim Verlängern abgemeldet', async () => {
  const fetchImpl = (url, init) => fetch(url, init);
  const auth = createAuth({ base, storage: memStorage(), session: memStorage(), fetchImpl, sleep: (ms) => new Promise((r) => setTimeout(r, 50)) });
  const d = await auth.device();
  assert.match(d.userCode, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.equal(d.url, `${ID}/code`);
  const b = browser();
  const loginHref = (await (await b.go('/code')).text()).match(/href="(\/login\?f=[^"]+)"/)[1].replace(/&amp;/g, '&');
  assert.equal((await githubLogin(b, loginHref, 'u5')).headers.get('location'), '/code');
  const page = await (await b.go('/code')).text();
  const done = await b.go('/code', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `csrf=${encodeURIComponent(csrfOf(page))}&user_code=${d.userCode.toLowerCase().replace('-', '')}` });
  assert.match(await done.text(), /Fertig|Done/);
  const me = await d.done.finally(() => d.cancel());
  assert.match(me.pid, /^[\w-]{43}$/);
  assert.equal(auth.user().pid, me.pid);
  assert.deepEqual(await auth.refresh({ force: true }), { pid: me.pid, name: null });
  // Benutzername auf der Kontoseite setzen; das Spiel bekommt ihn beim nächsten frischen Verlängern
  const pn = await (await b.go('/konto')).text();
  const post = (body) => b.go('/konto/name', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `csrf=${encodeURIComponent(csrfOf(pn))}&${body}` });
  assert.equal((await post('name=Admin')).headers.get('location'), '/konto?e=bad_name');
  assert.equal((await post(`name=${encodeURIComponent('  Käse  Kai ')}`)).headers.get('location'), '/konto?ok=name');
  assert.match(await (await b.go('/konto')).text(), /value="Käse Kai"/);
  assert.deepEqual(await auth.refresh(), { pid: me.pid, name: null }); // ohne force: kein Abruf
  assert.deepEqual(await auth.refresh({ force: true }), { pid: me.pid, name: 'Käse Kai' });
  assert.deepEqual(auth.user(), { pid: me.pid, name: 'Käse Kai' });
  const named = await (await exchange(await gameLogin(browser(), 'u5'))).json();
  assert.equal(named.name, 'Käse Kai');
  // Konto löschen, dann ein Token mit altem Prüfzeitpunkt verlängern: abgelehnt
  const p2 = await (await b.go('/konto')).text();
  await b.go('/konto/delete', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `csrf=${encodeURIComponent(csrfOf(p2))}` });
  const tok = auth.token();
  const data = JSON.parse(Buffer.from(tok.split('.')[0], 'base64url').toString());
  const old = await sign('s'.repeat(32), 'session', { ...data, chk: Date.now() - 2 * 864e5 });
  const r = await fetch(`${base}/api/v1/auth/refresh`, { method: 'POST', body: JSON.stringify({ token: old }) });
  assert.equal(r.status, 401);
  // Nach dem Löschen: dieselbe GitHub-Person bekommt ein neues Konto mit neuer pid
  const fresh = await (await exchange(await gameLogin(browser(), 'u5'))).json();
  assert.match(fresh.pid, /^[\w-]{43}$/);
  assert.notEqual(fresh.pid, me.pid);
});

test('Sitze an pid: Partie auf Gerät A anlegen, auf Gerät B weiterspielen, Meine Partien, claim', async () => {
  const tokA = await (await exchange(await gameLogin(browser(), 'u6'))).json();
  const authA = { token: () => tokA.token };
  const keysA = memKeys();
  const host = await (await RemoteRoom.create({ plugin, base, keys: keysA, auth: authA, options: { max: 100 }, seats: [{ kind: 'here', name: 'Ana' }, { kind: 'invite' }] })).ready;
  assert.deepEqual(host.mine, [0]);
  assert.equal(host.info().account, true);
  // Gast ohne Konto tritt bei
  const gKeys = memKeys();
  const guest = await new RemoteRoom({ plugin, code: host.code, base, keys: gKeys }).connect().ready;
  guest.join(1, 'Ben');
  await until(guest, (i) => i.you.includes(1));
  assert.equal(guest.info().spontan, true);
  // Gerät B desselben Kontos: keine Sitz-Schlüssel, trotzdem Sitz 0
  const hostB = await new RemoteRoom({ plugin, code: host.code, base, keys: memKeys(), auth: authA }).connect().ready;
  assert.deepEqual(hostB.mine, [0]);
  const games = await (await fetch(`${base}/api/v1/me/games`, { headers: { authorization: `Bearer ${tokA.token}` } })).json();
  assert.deepEqual(games.games.map((g) => [g.code, g.seats]), [[host.code, [0]]]);
  assert.equal((await fetch(`${base}/api/v1/me/games`)).status, 401);
  // Gast meldet sich an und bindet seinen Sitz: danach keine Spontan-Partie mehr, Sitz auf jedem Gerät
  const tokG = await (await exchange(await gameLogin(browser(), 'u7'))).json();
  guest.close();
  const guest2 = await new RemoteRoom({ plugin, code: host.code, base, keys: gKeys, auth: { token: () => tokG.token } }).connect().ready;
  assert.equal(guest2.claimAll(), 1);
  await until(guest2, (i) => i.spontan === false);
  const guestB = await new RemoteRoom({ plugin, code: host.code, base, keys: memKeys(), auth: { token: () => tokG.token } }).connect().ready;
  assert.deepEqual(guestB.mine, [1]);
  // Fremdes Token sieht keinen Sitz; gefälschtes Token wird ignoriert
  const other = await new RemoteRoom({ plugin, code: host.code, base, keys: memKeys(), auth: { token: () => tokA.token.slice(0, -3) + 'AAA' } }).connect().ready;
  assert.deepEqual(other.mine, []);
  for (const r of [host, hostB, guest2, guestB, other]) r.close();
});

function memStorage() { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; }
function memKeys() { const m = {}; return { get: (c) => m[c] ?? [], add: (c, k) => { (m[c] ??= []).push(k); }, codes: () => Object.keys(m) }; }
function until(room, pred, ms = 5000) {
  return new Promise((resolve, reject) => {
    if (pred(room.info())) return resolve(room.info());
    let off = () => {};
    const t = setTimeout(() => { off(); reject(new Error('timeout')); }, ms);
    off = room.on('state', (i) => { if (pred(i)) { clearTimeout(t); off(); resolve(i); } });
  });
}

test('Zweiter Faktor: TOTP einrichten, zweiter Schritt bei der Anmeldung, Wiederherstellungscode, Bestätigung (E22)', async () => {
  const form = (b, path, body) => b.go(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
  const b = browser();
  await githubLogin(b, '/konto', 'u7');
  let page = await (await b.go('/konto')).text();
  assert.match(page, /Authenticator/);
  assert.doesNotMatch(page, /name="on" value="1"/); // ohne Faktor kein Schalter
  // Frisch angemeldet (ohne Faktor): Einrichten erlaubt
  const setup = await (await form(b, '/konto/totp-start', `csrf=${encodeURIComponent(csrfOf(page))}`)).text();
  assert.match(setup, /<svg class="qr"/);
  assert.match(setup, /href="otpauth:\/\/totp\/TrueGames%3AKonto\?secret=/);
  assert.match(setup, /data-intent="intent:\/\/totp\/[^"]*scheme=otpauth;S\.browser_fallback_url=http%3A%2F%2Fid\.test%2Fhilfe%2Fauthenticator;end"/);
  assert.match(await (await b.go('/hilfe/authenticator')).text(), /Authenticator/);
  const secret = setup.match(/<p class="code">([A-Z2-7 ]+)<\/p>/)[1].replace(/ /g, '');
  const token = setup.match(/name="token" value="([^"]+)"/)[1];
  const csrf = csrfOf(setup);
  assert.equal((await form(b, '/konto/totp-confirm', `csrf=${encodeURIComponent(csrf)}&token=${encodeURIComponent(token)}&code=000000`)).status, 400);
  const rec = await (await form(b, '/konto/totp-confirm', `csrf=${encodeURIComponent(csrf)}&token=${encodeURIComponent(token)}&code=${await hotp(secret, totpStep())}`)).text();
  const codes = [...rec.matchAll(/<li class="code">([A-Z0-9-]+)<\/li>/g)].map((m) => m[1]);
  assert.equal(codes.length, 10);
  // Zweiten Schritt einschalten
  page = await (await b.go('/konto')).text();
  assert.match(page, /name="on" value="1"/);
  assert.equal((await form(b, '/konto/require2', `csrf=${encodeURIComponent(csrfOf(page))}&on=1`)).headers.get('location'), '/konto?ok=saved');
  // Neue Anmeldung im Spiel: GitHub allein reicht nicht mehr
  const b2 = browser();
  const verifier = randomId(48); const state = randomId(24);
  const res = await githubLogin(b2, `/login?client=zahlenraten&state=${state}&challenge=${await pkceChallenge(verifier)}`, 'u7');
  assert.equal(res.headers.get('location'), '/login/zweiter-schritt');
  assert.equal((await b2.go('/konto')).status, 302); // noch keine Sitzung
  const second = await (await b2.go('/login/zweiter-schritt')).text();
  assert.match(second, /name="code"/);
  assert.equal((await form(b2, '/login/zweiter-schritt', 'code=123456')).status, 400);
  // Wiederherstellungscode: gilt einmal
  const ok = await form(b2, '/login/zweiter-schritt', `code=${codes[0].toLowerCase().replace('-', '')}`);
  const to = new URL(ok.headers.get('location').replace('#/anmeldung?', '?'));
  assert.equal(to.origin, 'https://game.test');
  assert.equal((await exchange({ code: to.searchParams.get('code'), verifier })).status, 200);
  // „Weiter als …“ fragt den zweiten Schritt jedes Mal ab; jetzt mit TOTP (nächster Zeitschritt, der aktuelle ist verbraucht)
  const cont = await continueLogin(b2, `/login?client=zahlenraten&state=${randomId(24)}&challenge=${await pkceChallenge(randomId(48))}`);
  assert.equal(cont.headers.get('location'), '/login/zweiter-schritt');
  const used = await form(b2, '/login/zweiter-schritt', `code=${codes[0]}`);
  assert.equal(used.status, 400); // Code schon verbraucht
  const viaTotp = await form(b2, '/login/zweiter-schritt', `code=${await hotp(secret, totpStep() + 1)}`);
  assert.match(viaTotp.headers.get('location'), /^https:\/\/game\.test\/#\/anmeldung\?/);
  // Dritter Browser: Anmeldung mit GitHub + Code, dann nach Ablauf der Bestätigung … hier: frische Sitzung ohne Faktor-Prüfung gibt es nicht mehr
  page = await (await b2.go('/konto')).text();
  assert.equal((await form(b2, '/konto/name', `csrf=${encodeURIComponent(csrfOf(page))}&name=Kai`)).headers.get('location'), '/konto?ok=name');
  // Zweiten Schritt aus, dann neue Sitzung nur mit GitHub: heikle Aktion verlangt Bestätigung mit Code
  assert.equal((await form(b2, '/konto/require2', `csrf=${encodeURIComponent(csrfOf(page))}&on=0`)).headers.get('location'), '/konto?ok=saved');
  const b3 = browser();
  await githubLogin(b3, '/konto', 'u7');
  page = await (await b3.go('/konto')).text();
  assert.equal((await form(b3, '/konto/delete', `csrf=${encodeURIComponent(csrfOf(page))}`)).headers.get('location'), '/konto/bestaetigen');
  const conf = await (await b3.go('/konto/bestaetigen')).text();
  assert.doesNotMatch(conf, /href="\/start\/github/); // mit Faktor kein erneutes Anmelden als Bestätigung
  assert.equal((await form(b3, '/konto/bestaetigen', `csrf=${encodeURIComponent(csrfOf(conf))}&code=${codes[1]}`)).headers.get('location'), '/konto?ok=confirmed');
  assert.equal((await form(b3, '/konto/delete', `csrf=${encodeURIComponent(csrfOf(page))}`)).headers.get('location'), '/konto?done=deleted');
});

test('Bestätigung ohne zweiten Faktor: erneut mit dem Anbieter anmelden', async () => {
  const b = browser();
  await githubLogin(b, '/konto', 'u8');
  const page = await (await b.go('/konto')).text();
  // Frische Anmeldung zählt 10 Minuten. Die Seite „Bestätigen“ bietet den Anbieter des Kontos an.
  const conf = await (await b.go('/konto/bestaetigen')).text();
  const href = conf.match(/href="(\/start\/github\?f=[^"]+)"/)[1].replace(/&amp;/g, '&');
  const res = await githubLogin(b, href, 'u8');
  assert.equal(res.headers.get('location'), '/konto?ok=confirmed');
  // Ein anderes GitHub-Konto bestätigt nicht
  const conf2 = await (await b.go('/konto/bestaetigen')).text();
  const other = await githubLogin(b, conf2.match(/href="(\/start\/github\?f=[^"]+)"/)[1].replace(/&amp;/g, '&'), 'u9');
  assert.equal(other.headers.get('location'), '/konto/bestaetigen?e=other');
  assert.equal((await b.go('/konto/delete', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `csrf=${encodeURIComponent(csrfOf(page))}` })).headers.get('location'), '/konto?done=deleted');
});

test('Speicherdatei im Konto: ablegen, zweites Gerät, Konflikt, löschen, Kontolöschung (E25)', async () => {
  const device = async (user) => {
    const auth = createAuth({ base, storage: memStorage(), session: memStorage(), fetchImpl: (u, i) => fetch(u, i) });
    const g = await (await exchange(await gameLogin(browser('203.0.113.8'), user))).json();
    const st = memStorage();
    st.setItem('truegames.session.v1', JSON.stringify({ ...g, at: Date.now() }));
    return Object.assign(createAuth({ base, storage: st, session: memStorage(), fetchImpl: (u, i) => fetch(u, i) }), { pid: g.pid, guest: auth });
  };
  const [a, b, other] = [await device('u8'), await device('u8'), await device('u9')];
  const code = (c) => (e) => e.code === c;
  await assert.rejects(a.guest.loadSave(), code('login_required'));
  assert.equal((await fetch(`${base}/api/v1/me/save`)).status, 401);
  assert.equal(await a.loadSave(), null);

  // Text und beliebige Bytes kommen unverändert zurück
  const one = await a.storeSave('{"grüße":"Käse"}');
  assert.equal((await b.loadSave()).text(), '{"grüße":"Käse"}');
  assert.equal((await b.loadSave()).rev, one.rev);
  const bytes = Uint8Array.from({ length: 1024 * 1024 }, (_, i) => i * 7 % 256);
  const two = await b.storeSave(bytes, one.rev);
  assert.deepEqual((await a.loadSave()).data, bytes);
  assert.ok(two.rev > one.rev);

  // Ein veralteter Stand überschreibt nichts; zu große und leere Dateien auch nicht
  await assert.rejects(a.storeSave('alt', one.rev), code('conflict'));
  await assert.rejects(a.storeSave('alt', 0), code('conflict'));
  await assert.rejects(a.storeSave(new Uint8Array(1024 * 1024 + 1), two.rev), code('too_large'));
  await assert.rejects(a.storeSave('', two.rev), code('invalid'));
  assert.equal((await a.loadSave()).rev, two.rev);

  // Nie als Seite ausliefern
  const raw = await fetch(`${base}/api/v1/me/save`, { headers: { authorization: `Bearer ${a.token()}` } });
  assert.equal(raw.headers.get('content-type'), 'application/octet-stream');
  assert.equal(raw.headers.get('x-content-type-options'), 'nosniff');
  await raw.arrayBuffer();

  // Jedes Konto sieht nur seine Datei; Löschen wirkt auf allen Geräten
  assert.equal(await other.loadSave(), null);
  await other.storeSave('anderes Konto');
  await a.deleteSave();
  assert.equal(await b.loadSave(), null);
  await assert.rejects(b.storeSave('x', two.rev), code('conflict'));
  await b.storeSave('neu');

  // Der tägliche Lauf: „Überall abmelden“ behält die Datei, gelöschtes Konto löscht sie
  const ns = await mf.getDurableObjectNamespace('GATE', 'game');
  const gate = ns.get(ns.idFromName('gate'));
  const account = async (user, path) => {
    const w = browser('203.0.113.8');
    await githubLogin(w, '/konto', user);
    const page = await (await w.go('/konto')).text();
    return w.go(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `csrf=${encodeURIComponent(csrfOf(page))}` });
  };
  await account('u8', '/konto/logout-all');
  await gate.checkSaves(Date.now() + 1000);
  assert.equal((await b.loadSave()).text(), 'neu');
  assert.equal((await account('u8', '/konto/delete')).headers.get('location'), '/konto?done=deleted');
  await gate.checkSaves(0); // noch nicht fällig
  assert.equal((await b.loadSave()).text(), 'neu');
  await gate.checkSaves(Date.now() + 1000);
  assert.equal(await b.loadSave(), null);
  assert.equal((await other.loadSave()).text(), 'anderes Konto');
});
