// Worker truegames-id: Anmeldeseiten, OAuth-Rückrufe, Passkeys, Kontoseite, Geräte-Code.
// Spiele sprechen nur über das Service Binding (Klasse IdService, RPC) mit truegames-id.
import { checkName } from '../../src/shared/names.js';
import { WorkerEntrypoint } from 'cloudflare:workers';
import { sign, verify, hmacB64, randomId, pkceChallenge, b64url, utf8, fromB64url, fromUtf8, safeEqual } from '../../src/shared/crypto.js';
import { enabledProviders, authorizeUrl, fetchSubject } from './providers.js';
import { verifyRegistration, verifyAssertion } from './webauthn.js';
import { loginPage, accountPage, codePage, messagePage, appCallbackPage, githubSetupPage, githubSetupDone, CSP, ID_CSS, ID_JS } from './pages.js';
import { pickLang, tr } from './texts.js';
import { seal, unseal } from './seal.js';


export const ID_VERSION = '0.6.0';
const SESSION_MS = 30 * 864e5;
const FLOW_MS = 15 * 60e3;
const CODE_MS = 60e3;
const DEVICE_MS = 10 * 60e3;
const USER_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ23456789';
const NEW_ACCOUNTS_PER_HOUR = 10;

// ---------- Konfiguration ----------
function config(env) {
  const secret = env.ID_SECRET;
  if (!secret || !env.PEPPER || !env.PID_SECRET) throw new Error('missing_secrets');
  const clients = JSON.parse(env.CLIENTS || '{}'); // { spiel: "https://spiel.example" }
  return { secret, clients, providers: enabledProviders(env) };
}
const origin = (req) => new URL(req.url).origin;
const rpId = (req) => new URL(req.url).hostname;

// ---------- Antworten ----------
// same-origin statt no-referrer: Bei no-referrer senden Browser bei Formularen „Origin: null“, und die Origin-Prüfung scheitert.
// Fremde Seiten erhalten weiterhin keinen Referrer.
const SEC = { 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'cache-control': 'no-store', 'cross-origin-opener-policy': 'same-origin' };
const html = (body, status = 200, extra = {}) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...SEC, ...extra } });
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...SEC, ...extra } });
function redirect(to, cookies = []) {
  const h = new Headers({ location: to, ...SEC });
  for (const c of cookies) h.append('set-cookie', c);
  return new Response(null, { status: 302, headers: h });
}
const cookie = (name, value, maxAgeS, path = '/') => `${name}=${value}; Path=${path}; Max-Age=${maxAgeS}; HttpOnly; Secure; SameSite=Lax`;
function readCookie(req, name) {
  for (const part of (req.headers.get('cookie') || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

// ---------- Konten ----------
const acct = (env, id) => env.ACCOUNT.get(env.ACCOUNT.idFromName(id));
const loginIdx = (env, login) => env.LOGIN_INDEX.get(env.LOGIN_INDEX.idFromName(login));
const ticket = (env, name) => env.TICKET.get(env.TICKET.idFromName(name));

async function session(req, env, c) {
  const data = await verify(c.secret, 'sid', readCookie(req, 'tg_sid'));
  if (!data) return null;
  const a = acct(env, data.acc);
  const ep = await a.epoch();
  if (ep !== data.ep) return null; // Konto gelöscht oder überall abgemeldet
  return { acc: data.acc, ep };
}
async function sessionCookie(c, acc, ep) {
  return cookie('tg_sid', await sign(c.secret, 'sid', { acc, ep, exp: Date.now() + SESSION_MS }), SESSION_MS / 1000);
}
async function ipHash(req, env) {
  return hmacB64(env.PEPPER, `ip:${req.headers.get('cf-connecting-ip') || 'local'}:${new Date().toISOString().slice(0, 10)}`);
}
async function mayCreateAccount(req, env) {
  const lim = env.LIMITER.get(env.LIMITER.idFromName(`new:${await ipHash(req, env)}`));
  return lim.hit(NEW_ACCOUNTS_PER_HOUR, 3600e3);
}
async function newAccount(env) {
  const id = randomId(16);
  await acct(env, id).init();
  return id;
}

// ---------- Ablauf (flow) ----------
// Ein Ablauf beschreibt, wohin es nach der Anmeldung geht: zum Spiel (client), zur Kontoseite oder zum Geräte-Code.
async function flowFromQuery(url, c) {
  const client = url.searchParams.get('client');
  if (client) {
    const state = url.searchParams.get('state') || '';
    const challenge = url.searchParams.get('challenge') || '';
    if (!c.clients[client]) return { error: 'unknown_client' };
    if (!/^[\w-]{16,128}$/.test(state) || !/^[\w-]{43}$/.test(challenge)) return { error: 'bad_request' };
    return { flow: { k: 'game', client, state, challenge, app: url.searchParams.get('app') === '1' } };
  }
  const k = url.searchParams.get('k');
  return { flow: { k: k === 'code' ? 'code' : 'konto' } };
}
const packFlow = (c, flow) => sign(c.secret, 'flow', { ...flow, exp: Date.now() + FLOW_MS });
const unpackFlow = (c, f) => verify(c.secret, 'flow', f);

async function finish(req, env, c, flow, acc) {
  await acct(env, acc).touch();
  if (flow.k === 'game') {
    const code = randomId(24);
    await ticket(env, `code:${code}`).put({ acc, client: flow.client, challenge: flow.challenge }, CODE_MS);
    const q = `code=${encodeURIComponent(code)}&state=${encodeURIComponent(flow.state)}`;
    if (flow.app) return `${origin(req)}/app/callback?client=${encodeURIComponent(flow.client)}&${q}`;
    return `${c.clients[flow.client]}/#/anmeldung?${q}`;
  }
  return flow.k === 'code' ? '/code' : '/konto';
}

// ---------- Seiten-Routen ----------
async function routeLogin(req, env, c, lang) {
  const url = new URL(req.url);
  let flow;
  if (url.searchParams.get('f')) flow = await unpackFlow(c, url.searchParams.get('f'));
  else {
    const r = await flowFromQuery(url, c);
    if (r.error) return html(messagePage(lang, tr(lang, 'title'), tr(lang, 'error', { code: r.error })), 400);
    flow = r.flow;
  }
  if (!flow) return html(messagePage(lang, tr(lang, 'title'), tr(lang, 'error', { code: 'expired' })), 400);
  // Kein stilles Weiterleiten (Entscheidung des Inhabers): Mit Sitzung bietet die Seite „Weiter als …“ und alle anderen Wege an.
  const s = await session(req, env, c);
  let current = null;
  if (s) {
    const sum = await acct(env, s.acc).summary();
    current = { name: sum?.name ?? null, csrf: await csrfFor(c, s), providers: (sum?.logins || []).map((l) => l.provider), hasPasskey: !!sum?.passkeys.length };
  }
  const providers = Object.values(c.providers);
  const err = url.searchParams.get('e');
  const msg = err === 'login_in_use' ? tr(lang, 'errLoginInUse') : err === 'rate' ? tr(lang, 'errRate') : err ? tr(lang, 'error', { code: err }) : '';
  return html(loginPage(lang, { providers, flow: await packFlow(c, flow), error: msg, current }));
}

async function routeStart(req, env, c, name) {
  const url = new URL(req.url);
  const p = c.providers[name];
  const flow = await unpackFlow(c, url.searchParams.get('f'));
  if (!p || !flow) return redirect('/konto');
  const nonce = randomId(16);
  const state = await sign(c.secret, 'oauth', { p: name, flow, nonce, exp: Date.now() + FLOW_MS });
  return redirect(authorizeUrl(p, { redirectUri: `${origin(req)}/cb/${name}`, state }), [cookie('tg_oauth', nonce, FLOW_MS / 1000, `/cb/${name}`)]);
}

async function routeCallback(req, env, c, name, fetchImpl) {
  const url = new URL(req.url);
  const p = c.providers[name];
  const st = await verify(c.secret, 'oauth', url.searchParams.get('state'));
  const clear = cookie('tg_oauth', '', 0, `/cb/${name}`);
  if (!p || !st || st.p !== name || !safeEqual(readCookie(req, 'tg_oauth') || '', st.nonce)) return redirect('/konto?e=state', [clear]);
  const back = async (e) => redirect(`/login?f=${encodeURIComponent(await packFlow(c, st.flow))}&prompt=login&e=${e}`, [clear]);
  if (!url.searchParams.get('code')) return back('cancelled');
  let sub;
  try { sub = await fetchSubject(p, { code: url.searchParams.get('code'), redirectUri: `${origin(req)}/cb/${name}`, fetchImpl }); }
  catch (e) { return back(e.message || 'provider'); }
  const login = await hmacB64(env.PEPPER, `${name}:${sub}`);
  const idx = loginIdx(env, login);
  const s = await session(req, env, c);
  let acc = await idx.get();
  if (acc && !(await acct(env, acc).exists())) { await idx.clear(); acc = null; }
  if (s && st.flow.k === 'konto') {
    // Anmeldung zum angemeldeten Konto hinzufügen
    if (acc && acc !== s.acc) return redirect('/konto?e=login_in_use', [clear]);
    if (!acc) await idx.claim(s.acc);
    await acct(env, s.acc).addLogin(login, name);
    acc = s.acc;
  } else if (!acc) {
    if (!(await mayCreateAccount(req, env))) return back('rate');
    const fresh = await newAccount(env);
    acc = await idx.claim(fresh);
    await acct(env, acc).addLogin(login, name);
  }
  const ep = await acct(env, acc).epoch();
  return redirect(await finish(req, env, c, st.flow, acc), [clear, await sessionCookie(c, acc, ep)]);
}

// ---------- Passkeys ----------
async function routePasskeyOptions(req, env, c) {
  const body = await req.json().catch(() => ({}));
  const mode = ['login', 'register', 'add'].includes(body.mode) ? body.mode : null;
  const flow = await unpackFlow(c, body.f);
  if (!mode || !flow) return json({ error: 'bad_request' }, 400);
  const challenge = randomId(32);
  let acc = null;
  let exclude = [];
  if (mode === 'add') {
    const s = await session(req, env, c);
    if (!s) return json({ error: 'no_session' }, 401);
    acc = s.acc;
    exclude = (await acct(env, acc).summary()).passkeys.map((k) => k.credId);
  } else if (mode === 'register') acc = randomId(16);
  const token = await sign(c.secret, 'pk', { mode, challenge, acc, exp: Date.now() + 5 * 60e3 });
  return json({ challenge, rpId: rpId(req), token, userId: acc ? b64url(utf8(acc)) : null, userName: 'TrueGames', exclude });
}

async function routePasskeyFinish(req, env, c) {
  const body = await req.json().catch(() => ({}));
  const t = await verify(c.secret, 'pk', body.token);
  const flow = await unpackFlow(c, body.f);
  const cred = body.credential;
  if (!t || !flow || !cred || typeof cred.response !== 'object') return json({ error: 'bad_request' }, 400);
  // Einmal-Challenge: ein zweites Einlösen derselben Challenge scheitert.
  const used = ticket(env, `pk:${t.challenge}`);
  if (await used.get()) return json({ error: 'replay' }, 400);
  await used.put({ used: true }, 10 * 60e3);
  const rp = { challenge: t.challenge, origin: origin(req), rpId: rpId(req) };
  let acc;
  try {
    if (t.mode === 'login') {
      const handle = cred.response.userHandle;
      if (typeof handle !== 'string') return json({ error: 'unknown_passkey' }, 400);
      acc = fromUtf8(fromB64url(handle));
      const a = acct(env, acc);
      const stored = await a.passkey(cred.id);
      if (!stored) return json({ error: 'unknown_passkey' }, 400);
      const count = await verifyAssertion(cred.response, stored, rp);
      await a.usedPasskey(cred.id, count);
    } else {
      const reg = await verifyRegistration(cred.response, rp);
      if (t.mode === 'register') {
        if (!(await mayCreateAccount(req, env))) return json({ error: 'rate' }, 429);
        if (!(await acct(env, t.acc).init())) return json({ error: 'bad_request' }, 400);
      } else {
        const s = await session(req, env, c);
        if (!s || s.acc !== t.acc) return json({ error: 'no_session' }, 401);
      }
      acc = t.acc;
      await acct(env, acc).addPasskey(reg);
    }
  } catch (e) {
    return json({ error: e.message || 'passkey' }, 400);
  }
  const ep = await acct(env, acc).epoch();
  return json({ redirect: await finish(req, env, c, flow, acc) }, 200, { 'set-cookie': await sessionCookie(c, acc, ep) });
}

// ---------- Kontoseite ----------
const csrfFor = (c, s) => hmacB64(c.secret, `csrf:${s.acc}:${s.ep}`);

async function routeAccount(req, env, c, lang) {
  const s = await session(req, env, c);
  const url = new URL(req.url);
  if (!s) {
    const done = url.searchParams.get('done');
    if (done === 'deleted' || done === 'logout') return html(messagePage(lang, tr(lang, 'account'), tr(lang, done === 'deleted' ? 'deleted' : 'loggedOut')));
    return redirect(`/login?f=${encodeURIComponent(await packFlow(c, { k: 'konto' }))}`);
  }
  if (req.method === 'GET') {
    const summary = await acct(env, s.acc).summary();
    const note = url.searchParams.get('e') === 'bad_name' ? { error: tr(lang, 'nameBad') } : url.searchParams.get('ok') === 'name' ? { ok: tr(lang, 'nameSaved') } : {};
    return html(accountPage(lang, { summary, providers: Object.values(c.providers), flow: await packFlow(c, { k: 'konto' }), csrf: await csrfFor(c, s), ...note }));
  }
  const form = await req.formData();
  if (!safeEqual(String(form.get('csrf') || ''), await csrfFor(c, s))) return redirect('/konto?e=csrf');
  const a = acct(env, s.acc);
  const sum = await a.summary();
  const total = sum.logins.length + sum.passkeys.length;
  const clear = cookie('tg_sid', '', 0);
  switch (url.pathname) {
    case '/konto/remove-login': {
      const login = String(form.get('login') || '');
      if (total > 1 && sum.logins.some((l) => l.login === login)) { await a.removeLogin(login); await loginIdx(env, login).clear(); }
      return redirect('/konto');
    }
    case '/konto/remove-passkey': {
      const id = String(form.get('cred') || '');
      if (total > 1) await a.removePasskey(id);
      return redirect('/konto');
    }
    case '/konto/name': {
      const raw = String(form.get('name') || '').trim();
      if (!raw) { await a.setName(null); return redirect('/konto?ok=name'); }
      const r = checkName(raw);
      if (r.error) return redirect('/konto?e=bad_name');
      await a.setName(r.name);
      return redirect('/konto?ok=name');
    }
    case '/konto/logout': return redirect('/konto?done=logout', [clear]);
    case '/konto/logout-all': await a.bumpEpoch(); return redirect('/konto?done=logout', [clear]);
    case '/konto/delete': {
      const logins = await a.destroy();
      await Promise.all(logins.map((l) => loginIdx(env, l).clear()));
      return redirect('/konto?done=deleted', [clear]);
    }
    default: return new Response('not found', { status: 404 });
  }
}

// ---------- Geräte-Code ----------
function userCode() {
  const b = crypto.getRandomValues(new Uint8Array(8));
  const s = [...b].map((x) => USER_CODE_ALPHABET[x % USER_CODE_ALPHABET.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}
const normCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{4})(.{4})$/, '$1-$2');

async function routeCode(req, env, c, lang) {
  const s = await session(req, env, c);
  const flow = await packFlow(c, { k: 'code' });
  if (req.method === 'GET' || !s) return html(codePage(lang, { loggedIn: !!s, flow, csrf: s ? await csrfFor(c, s) : '' }));
  const form = await req.formData();
  if (!safeEqual(String(form.get('csrf') || ''), await csrfFor(c, s))) return html(codePage(lang, { loggedIn: true, flow, csrf: await csrfFor(c, s), message: tr(lang, 'codeBad') }), 400);
  const uc = normCode(form.get('user_code'));
  const lim = env.LIMITER.get(env.LIMITER.idFromName(`code:${s.acc}`));
  const entry = (await lim.hit(20, 3600e3)) && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(uc) ? await ticket(env, `user:${uc}`).take() : null;
  if (!entry || !(await ticket(env, `dev:${entry.deviceCode}`).update({ acc: s.acc }))) {
    return html(codePage(lang, { loggedIn: true, flow, csrf: await csrfFor(c, s), message: tr(lang, 'codeBad') }), 400);
  }
  await acct(env, s.acc).touch();
  return html(codePage(lang, { done: true }));
}

// ---------- App-Rücksprung ----------
async function routeAppCallback(req, env, c, lang) {
  const url = new URL(req.url);
  const client = url.searchParams.get('client');
  if (!c.clients[client]) return html(messagePage(lang, tr(lang, 'title'), tr(lang, 'error', { code: 'unknown_client' })), 400);
  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  const safe = /^[A-Za-z0-9._~-]{1,512}$/;
  if (!safe.test(code) || !safe.test(state)) return html(messagePage(lang, tr(lang, 'title'), tr(lang, 'error', { code: 'bad_request' })), 400);
  const q = `code=${code}&state=${state}`;
  // Knopf 1 verlinkt auf genau diese URL: ein Tipp übergibt den App-Link an die TrueGames-App.
  return html(appCallbackPage(lang, { appHref: `${url.origin}/app/callback?client=${encodeURIComponent(client)}&${q}`, webHref: `${c.clients[client]}/#/anmeldung?${q}` }));
}

function assetLinks(env) {
  const apps = JSON.parse(env.ANDROID_APPS || '[]'); // [{ package, sha256: [..] }]
  return apps.map((a) => ({
    relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
    target: { namespace: 'android_app', package_name: a.package, sha256_cert_fingerprints: a.sha256 },
  }));
}

// ---------- Service Binding für Spiele ----------
export class IdService extends WorkerEntrypoint {
  #c() { return config(this.env); }
  async #pidFor(acc, client) { return hmacB64(this.env.PID_SECRET, `${acc}:${client}`); }
  async #grant(acc, client) {
    const c = this.#c();
    const ep = await acct(this.env, acc).epoch();
    if (ep < 0) return null;
    return { pid: await this.#pidFor(acc, client), ref: await seal(c.secret, { acc, client, ep }), name: await acct(this.env, acc).userName() };
  }
  /** Einmal-Code mit PKCE einlösen. Liefert { pid, ref } oder null. */
  async token({ code, verifier, client }) {
    if (typeof code !== 'string' || typeof verifier !== 'string' || verifier.length < 43 || verifier.length > 128) return null;
    const t = await ticket(this.env, `code:${code}`).take();
    if (!t || t.client !== client || !safeEqual(t.challenge, await pkceChallenge(verifier))) return null;
    return this.#grant(t.acc, client);
  }
  /** Geräte-Code anlegen. */
  async device({ client }) {
    const c = this.#c();
    if (!c.clients[client]) return null;
    const deviceCode = randomId(24);
    const uc = userCode();
    await ticket(this.env, `dev:${deviceCode}`).put({ client, acc: null }, DEVICE_MS);
    await ticket(this.env, `user:${uc}`).put({ deviceCode }, DEVICE_MS);
    return { deviceCode, userCode: uc, expiresIn: DEVICE_MS / 1000, interval: 3 };
  }
  /** Geräte-Code abfragen: { status: 'pending' | 'expired' } oder { status: 'ok', pid, ref }. */
  async poll({ deviceCode, client }) {
    const t = ticket(this.env, `dev:${deviceCode}`);
    const d = await t.get();
    if (!d || d.client !== client) return { status: 'expired' };
    if (!d.acc) return { status: 'pending' };
    await t.take();
    const g = await this.#grant(d.acc, client);
    return g ? { status: 'ok', ...g } : { status: 'expired' };
  }
  /** Prüfen, ob das Konto hinter ref noch besteht und nicht überall abgemeldet ist. */
  async check({ ref, client }) {
    const r = await unseal(this.#c().secret, ref);
    if (!r || r.client !== client) return { ok: false };
    const a = acct(this.env, r.acc);
    const ep = await a.epoch();
    const ok = ep >= 0 && ep === r.ep;
    return ok ? { ok, name: await a.userName() } : { ok };
  }
}

// ---------- Einstieg ----------
export function createIdWorker({ fetchImpl } = {}) {
  return {
    async fetch(req, env) {
      const url = new URL(req.url);
      const lang = pickLang(req.headers.get('accept-language'));
      const p = url.pathname;
      if (p === '/id.css') return new Response(ID_CSS, { headers: { 'content-type': 'text/css', 'cache-control': 'public, max-age=3600' } });
      if (p === '/id.js') return new Response(ID_JS, { headers: { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=3600' } });
      if (p === '/.well-known/assetlinks.json') return json(assetLinks(env), 200, { 'cache-control': 'public, max-age=3600' });
      if (p === '/health') return json({ ok: true, version: ID_VERSION });
      if (env.GOOGLE_VERIFICATION && p === `/${env.GOOGLE_VERIFICATION}.html`) return new Response(`google-site-verification: ${env.GOOGLE_VERIFICATION}.html`, { headers: { 'content-type': 'text/html' } });
      let c;
      try { c = config(env); } catch { return json({ error: 'not_configured' }, 503); }
      if (req.method === 'POST') {
        const o = req.headers.get('origin');
        if (o !== url.origin) return json({ error: 'bad_origin' }, 403);
      }
      try {
        if (p === '/' || p === '/login') return await routeLogin(req, env, c, lang);
        if (p === '/login/continue' && req.method === 'POST') {
          // „Weiter als …“: mit der bestehenden Sitzung abschließen. CSRF-Feld wie auf der Kontoseite.
          const s = await session(req, env, c);
          const form = await req.formData();
          const flow = await unpackFlow(c, String(form.get('f') || ''));
          if (!flow) return html(messagePage(lang, tr(lang, 'title'), tr(lang, 'error', { code: 'expired' })), 400);
          if (!s || !safeEqual(String(form.get('csrf') || ''), await csrfFor(c, s))) return redirect(`/login?f=${encodeURIComponent(await packFlow(c, flow))}`);
          return redirect(await finish(req, env, c, flow, s.acc));
        }
        if (p === '/setup/github') {
          // Nur das Formular an GitHub; die CSP erlaubt dafür form-action github.com.
          return html(githubSetupPage(lang, { origin: url.origin, state: randomId(16) }), 200, { 'content-security-policy': CSP.replace("form-action 'self'", "form-action https://github.com") });
        }
        if (p === '/setup/github/convert' && req.method === 'POST') {
          // Nur für den Betrieb: löst den Manifest-Code bei GitHub ein. Schlüssel: HMAC(ID_SECRET, 'setup').
          if (!safeEqual(req.headers.get('x-setup-key') || '', await hmacB64(c.secret, 'setup'))) return json({ error: 'forbidden' }, 403);
          const { code } = await req.json().catch(() => ({}));
          if (!/^[\w-]{8,64}$/.test(code || '')) return json({ error: 'bad_request' }, 400);
          const r = await (fetchImpl || fetch)(`https://api.github.com/app-manifests/${code}/conversions`, { method: 'POST', headers: { accept: 'application/vnd.github+json', 'user-agent': 'truegames-id' } });
          const d = await r.json().catch(() => ({}));
          if (!r.ok || !d.client_id) return json({ error: 'github', status: r.status, message: d.message || null }, 502);
          return json({ slug: d.slug, owner: d.owner?.login, client_id: d.client_id, client_secret: d.client_secret });
        }
        if (p === '/setup/github/done') {
          const code = url.searchParams.get('code') || '';
          return /^[\w-]{8,64}$/.test(code) ? html(githubSetupDone(lang, code)) : new Response('not found', { status: 404 });
        }
        if (p === '/datenschutz') return html(messagePage(lang, tr(lang, 'privacy'), tr(lang, 'privacyText')));
        let m = p.match(/^\/start\/(\w+)$/);
        if (m) return await routeStart(req, env, c, m[1]);
        m = p.match(/^\/cb\/(\w+)$/);
        if (m) return await routeCallback(req, env, c, m[1], fetchImpl || fetch);
        if (p === '/passkey/report' && req.method === 'POST') {
          // Nur Logausgabe für die Fehlersuche (wrangler tail); begrenzt und ohne Konto- oder IP-Bezug.
          const t = (await req.text()).slice(0, 2000);
          console.log('passkey_report', t);
          return new Response(null, { status: 204 });
        }
        if (p === '/passkey/options' && req.method === 'POST') return await routePasskeyOptions(req, env, c);
        if (p === '/passkey/finish' && req.method === 'POST') return await routePasskeyFinish(req, env, c);
        if (p === '/konto' || p.startsWith('/konto/')) return await routeAccount(req, env, c, lang);
        if (p === '/code') return await routeCode(req, env, c, lang);
        if (p === '/app/callback') return await routeAppCallback(req, env, c, lang);
      } catch (e) {
        console.error('id_error', e?.message);
        return html(messagePage(lang, tr(lang, 'title'), tr(lang, 'error', { code: 'server' })), 500);
      }
      return new Response('not found', { status: 404 });
    },
  };
}

