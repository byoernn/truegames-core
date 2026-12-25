// Worker truegames-id: Anmeldeseiten, OAuth-Rückrufe, Passkeys, Kontoseite, Geräte-Code.
// Spiele sprechen nur über das Service Binding (Klasse IdService, RPC) mit truegames-id.
import { checkName } from '../../src/shared/names.js';
import { WorkerEntrypoint } from 'cloudflare:workers';
import { sign, verify, hmacB64, randomId, pkceChallenge, b64url, utf8, fromB64url, fromUtf8, safeEqual } from '../../src/shared/crypto.js';
import { enabledProviders, authorizeUrl, fetchSubject } from './providers.js';
import { verifyRegistration, verifyAssertion } from './webauthn.js';
import { loginPage, accountPage, codePage, messagePage, appCallbackPage, githubSetupPage, githubSetupDone, secondPage, confirmPage, totpSetupPage, recoveryPage, CSP, ID_CSS, ID_JS } from './pages.js';
import { newTotpSecret, verifyTotp, otpauthUri, qrSvg } from './totp.js';
import { pickLang, tr } from './texts.js';
import { seal, unseal } from './seal.js';


export const ID_VERSION = '0.10.0';
const SESSION_MS = 30 * 864e5;
const FLOW_MS = 15 * 60e3;
const CODE_MS = 60e3;
const DEVICE_MS = 10 * 60e3;
const USER_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ23456789';
const NEW_ACCOUNTS_PER_HOUR = 10;
const FRESH_MS = 10 * 60e3; // Bestätigung für heikle Aktionen gilt 10 Minuten
const SECOND_MS = 10 * 60e3; // Zeit für den zweiten Schritt nach der Anmeldung
const RECOVERY_COUNT = 10;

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
  return { acc: data.acc, ep, f: data.f || 0, l: data.l || 0 };
}
// f: Zeitpunkt der letzten Prüfung mit Passkey, Authenticator-Code oder Wiederherstellungscode.
// l: Zeitpunkt der letzten Anmeldung über einen Anbieter.
async function sessionCookie(c, acc, ep, { f = 0, l = 0 } = {}) {
  return cookie('tg_sid', await sign(c.secret, 'sid', { acc, ep, f, l, exp: Date.now() + SESSION_MS }), SESSION_MS / 1000);
}

// ---------- Zweiter Schritt und Bestätigung (E22) ----------
const hasFactor = (sum) => sum.passkeys.length > 0 || sum.security.totp;
const needsSecond = (sum) => sum.security.require2 && hasFactor(sum);
/** Heikle Aktionen: mit zweitem Faktor muss er in den letzten 10 Minuten geprüft sein, sonst eine frische Anmeldung. */
const isFresh = (s, sum, now = Date.now()) => (hasFactor(sum) ? now - s.f < FRESH_MS : now - Math.max(s.f, s.l) < FRESH_MS);
async function pendingCookie(c, acc, ep, flow) {
  return cookie('tg_2fa', await sign(c.secret, '2fa', { acc, ep, flow, exp: Date.now() + SECOND_MS }), SECOND_MS / 1000);
}
async function pending(req, env, c) {
  const p = await verify(c.secret, '2fa', readCookie(req, 'tg_2fa'));
  if (!p || (await acct(env, p.acc).epoch()) !== p.ep) return null;
  return p;
}
const clearPending = () => cookie('tg_2fa', '', 0);
const recoveryHash = (env, acc, code) => hmacB64(env.PEPPER, `rc:${acc}:${code}`);
const normRecovery = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{4})(.{4})$/, '$1-$2');
async function newRecoveryCodes(env, acc) {
  const codes = Array.from({ length: RECOVERY_COUNT }, () => userCode());
  await acct(env, acc).setRecovery(await Promise.all(codes.map((x) => recoveryHash(env, acc, x))));
  return codes;
}
/** Prüft einen Authenticator-Code (6 Ziffern) oder einen Wiederherstellungscode. Begrenzt auf 10 Versuche in 15 Minuten. */
async function checkCode(env, c, acc, raw) {
  const lim = env.LIMITER.get(env.LIMITER.idFromName(`2fa:${acc}`));
  if (!(await lim.hit(10, 15 * 60e3))) return 'rate';
  const a = acct(env, acc);
  const code = String(raw || '').replace(/\s/g, '');
  if (/^\d{6}$/.test(code)) {
    const sec = await a.security();
    const secret = sec?.totp ? (await unseal(c.secret, sec.totp))?.s : null;
    if (!secret) return null;
    const step = await verifyTotp(secret, code, { lastStep: sec.totpLast });
    return step !== null && (await a.totpUsed(step)) ? 'totp' : null;
  }
  const rc = normRecovery(code);
  if (/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(rc) && (await a.useRecovery(await recoveryHash(env, acc, rc)))) return 'recovery';
  return null;
}
/** Nach dem ersten Schritt: entweder Sitzung oder zuerst der zweite Schritt. */
async function afterLogin(req, env, c, flow, acc, cookies, { f = 0, l = Date.now() } = {}) {
  const a = acct(env, acc);
  const sum = await a.summary();
  const ep = sum.epoch;
  if (needsSecond(sum) && Date.now() - f >= FRESH_MS) return redirect('/login/zweiter-schritt', [...cookies, await pendingCookie(c, acc, ep, flow)]);
  return redirect(await finish(req, env, c, flow, acc), [...cookies, await sessionCookie(c, acc, ep, { f, l })]);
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
  if (flow.k === 'konto') {
    const s = await session(req, env, c);
    if (s && !isFresh(s, await acct(env, s.acc).summary())) return redirect('/konto/bestaetigen');
  }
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
  if (s && st.flow.k === 'confirm') {
    // Bestätigung ohne zweiten Faktor: erneut mit einem Anbieter des eigenen Kontos anmelden
    if (acc !== s.acc) return redirect('/konto/bestaetigen?e=other', [clear]);
    return redirect('/konto?ok=confirmed', [clear, await sessionCookie(c, s.acc, s.ep, { f: s.f, l: Date.now() })]);
  }
  if (s && st.flow.k === 'konto') {
    // Anmeldung zum angemeldeten Konto hinzufügen (heikle Aktion: nur frisch bestätigt)
    if (!isFresh(s, await acct(env, s.acc).summary())) return redirect('/konto/bestaetigen', [clear]);
    if (acc && acc !== s.acc) return redirect('/konto?e=login_in_use', [clear]);
    if (!acc) await idx.claim(s.acc);
    await acct(env, s.acc).addLogin(login, name);
    acc = s.acc;
    return redirect('/konto', [clear, await sessionCookie(c, s.acc, s.ep, { f: s.f, l: s.l })]);
  } else if (!acc) {
    if (!(await mayCreateAccount(req, env))) return back('rate');
    const fresh = await newAccount(env);
    acc = await idx.claim(fresh);
    await acct(env, acc).addLogin(login, name);
  }
  // Gleiches Konto wie die bestehende Sitzung: die letzte Faktor-Prüfung bleibt gültig
  const f = s && s.acc === acc ? s.f : 0;
  return afterLogin(req, env, c, st.flow, acc, [clear], { f });
}

// ---------- Passkeys ----------
async function routePasskeyOptions(req, env, c) {
  const body = await req.json().catch(() => ({}));
  const mode = ['login', 'register', 'add', 'second', 'confirm'].includes(body.mode) ? body.mode : null;
  const flow = mode === 'second' || mode === 'confirm' ? { k: 'konto' } : await unpackFlow(c, body.f);
  if (!mode || !flow) return json({ error: 'bad_request' }, 400);
  const challenge = randomId(32);
  let acc = null;
  let exclude = [];
  let allow = [];
  if (mode === 'add' || mode === 'confirm') {
    const s = await session(req, env, c);
    if (!s) return json({ error: 'no_session' }, 401);
    acc = s.acc;
    const sum = await acct(env, acc).summary();
    if (mode === 'add') {
      if (!isFresh(s, sum)) return json({ error: 'confirm', redirect: '/konto/bestaetigen' }, 403);
      exclude = sum.passkeys.map((k) => k.credId);
    } else allow = sum.passkeys.map((k) => k.credId);
  } else if (mode === 'second') {
    const pd = await pending(req, env, c);
    if (!pd) return json({ error: 'expired' }, 401);
    acc = pd.acc;
    allow = (await acct(env, acc).summary()).passkeys.map((k) => k.credId);
  } else if (mode === 'register') acc = randomId(16);
  const token = await sign(c.secret, 'pk', { mode, challenge, acc, exp: Date.now() + 5 * 60e3 });
  return json({ challenge, rpId: rpId(req), token, userId: acc && (mode === 'register' || mode === 'add') ? b64url(utf8(acc)) : null, userName: 'TrueGames', exclude, allow });
}

async function routePasskeyFinish(req, env, c) {
  const body = await req.json().catch(() => ({}));
  const t = await verify(c.secret, 'pk', body.token);
  const flow = t && (t.mode === 'second' || t.mode === 'confirm') ? { k: 'konto' } : await unpackFlow(c, body.f);
  const cred = body.credential;
  if (!t || !flow || !cred || typeof cred.response !== 'object') return json({ error: 'bad_request' }, 400);
  // Einmal-Challenge: ein zweites Einlösen derselben Challenge scheitert.
  const used = ticket(env, `pk:${t.challenge}`);
  if (await used.get()) return json({ error: 'replay' }, 400);
  await used.put({ used: true }, 10 * 60e3);
  const rp = { challenge: t.challenge, origin: origin(req), rpId: rpId(req) };
  let acc;
  try {
    if (t.mode === 'login' || t.mode === 'second' || t.mode === 'confirm') {
      const handle = cred.response.userHandle;
      if (typeof handle !== 'string') return json({ error: 'unknown_passkey' }, 400);
      acc = fromUtf8(fromB64url(handle));
      if (t.mode !== 'login' && acc !== t.acc) return json({ error: 'other_account' }, 400);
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
  const now = Date.now();
  // Ein Passkey mit Prüfung am Gerät zählt als zweiter Faktor: frisch bestätigt
  if (t.mode === 'confirm') {
    const s = await session(req, env, c);
    return json({ redirect: '/konto?ok=confirmed' }, 200, { 'set-cookie': await sessionCookie(c, acc, ep, { f: now, l: s?.l || 0 }) });
  }
  if (t.mode === 'second') {
    const pd = await pending(req, env, c);
    if (!pd || pd.acc !== acc) return json({ error: 'expired' }, 401);
    const h = new Headers({ 'content-type': 'application/json', ...SEC });
    h.append('set-cookie', await sessionCookie(c, acc, ep, { f: now, l: now }));
    h.append('set-cookie', clearPending());
    return new Response(JSON.stringify({ redirect: await finish(req, env, c, pd.flow, acc) }), { status: 200, headers: h });
  }
  const s = t.mode === 'add' ? await session(req, env, c) : null;
  return json({ redirect: await finish(req, env, c, flow, acc) }, 200, { 'set-cookie': await sessionCookie(c, acc, ep, { f: now, l: s?.l || now }) });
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
  const a = acct(env, s.acc);
  if (url.pathname === '/konto/bestaetigen') return routeConfirm(req, env, c, lang, s, a);
  if (req.method === 'GET') {
    const summary = await a.summary();
    const e = url.searchParams.get('e'); const ok = url.searchParams.get('ok');
    const note = e === 'bad_name' ? { error: tr(lang, 'nameBad') } : e === 'no_factor' ? { error: tr(lang, 'needFactor') }
      : ok === 'name' ? { ok: tr(lang, 'nameSaved') } : ok === 'confirmed' ? { ok: tr(lang, 'confirmed') } : ok === 'saved' ? { ok: tr(lang, 'saved') } : {};
    return html(accountPage(lang, { summary, providers: Object.values(c.providers), flow: await packFlow(c, { k: 'konto' }), csrf: await csrfFor(c, s), fresh: isFresh(s, summary), ...note }));
  }
  const form = await req.formData();
  if (!safeEqual(String(form.get('csrf') || ''), await csrfFor(c, s))) return redirect('/konto?e=csrf');
  const sum = await a.summary();
  const total = sum.logins.length + sum.passkeys.length;
  const clear = cookie('tg_sid', '', 0);
  // Heikle Aktionen nur frisch bestätigt (E22). Abmelden bleibt immer möglich.
  const SENSITIVE = ['/konto/remove-login', '/konto/remove-passkey', '/konto/name', '/konto/delete', '/konto/totp-start', '/konto/totp-confirm', '/konto/totp-remove', '/konto/require2', '/konto/recovery-new'];
  if (SENSITIVE.includes(url.pathname) && !isFresh(s, sum)) return redirect('/konto/bestaetigen');
  // Ohne zweiten Faktor kann der zweite Schritt nicht verlangt bleiben
  const dropRequire2 = async () => { const now = await a.summary(); if (!hasFactor(now) && now.security.require2) await a.setRequire2(false); };
  switch (url.pathname) {
    case '/konto/remove-login': {
      const login = String(form.get('login') || '');
      if (total > 1 && sum.logins.some((l) => l.login === login)) { await a.removeLogin(login); await loginIdx(env, login).clear(); }
      return redirect('/konto');
    }
    case '/konto/remove-passkey': {
      const id = String(form.get('cred') || '');
      if (total > 1) { await a.removePasskey(id); await dropRequire2(); }
      return redirect('/konto');
    }
    case '/konto/totp-start': {
      const secret = newTotpSecret();
      const token = await sign(c.secret, 'totp-setup', { acc: s.acc, secret, exp: Date.now() + 15 * 60e3 });
      const uri = otpauthUri(secret, sum.name || 'Konto');
      return html(totpSetupPage(lang, { csrf: await csrfFor(c, s), token, secret, uri, qr: qrSvg(uri), origin: origin(req) }));
    }
    case '/konto/totp-confirm': {
      const t = await verify(c.secret, 'totp-setup', String(form.get('token') || ''));
      if (!t || t.acc !== s.acc) return redirect('/konto');
      const step = await verifyTotp(t.secret, form.get('code'));
      if (step === null) {
        const uri = otpauthUri(t.secret, sum.name || 'Konto');
        return html(totpSetupPage(lang, { csrf: await csrfFor(c, s), token: String(form.get('token')), secret: t.secret, uri, qr: qrSvg(uri), error: tr(lang, 'codeWrong'), origin: origin(req) }), 400);
      }
      await a.setTotp(await seal(c.secret, { s: t.secret }));
      await a.totpUsed(step);
      const cookies = [await sessionCookie(c, s.acc, s.ep, { f: Date.now(), l: s.l })];
      if (sum.security.recoveryLeft > 0) return redirect('/konto?ok=saved', cookies);
      return html(recoveryPage(lang, await newRecoveryCodes(env, s.acc)), 200, { 'set-cookie': cookies[0] });
    }
    case '/konto/totp-remove': await a.setTotp(null); await dropRequire2(); return redirect('/konto?ok=saved');
    case '/konto/require2': {
      const on = form.get('on') === '1';
      if (on && !hasFactor(sum)) return redirect('/konto?e=no_factor');
      await a.setRequire2(on);
      if (on && sum.security.recoveryLeft === 0) return html(recoveryPage(lang, await newRecoveryCodes(env, s.acc)));
      return redirect('/konto?ok=saved');
    }
    case '/konto/recovery-new': return html(recoveryPage(lang, await newRecoveryCodes(env, s.acc)));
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

/** Bestätigung für heikle Aktionen: Passkey, Authenticator-Code, Wiederherstellungscode oder (ohne Faktor) erneut anmelden. */
async function routeConfirm(req, env, c, lang, s, a) {
  const sum = await a.summary();
  const view = async (error) => html(confirmPage(lang, {
    csrf: await csrfFor(c, s), passkeys: sum.passkeys.length > 0, codes: sum.security.totp || sum.security.recoveryLeft > 0,
    providers: hasFactor(sum) ? [] : Object.values(c.providers).filter((p) => sum.logins.some((l) => l.provider === p.name)),
    flow: await packFlow(c, { k: 'confirm' }), error,
  }), error ? 400 : 200);
  if (req.method === 'GET') return view(new URL(req.url).searchParams.get('e') === 'other' ? tr(lang, 'confirmOther') : '');
  const form = await req.formData();
  if (!safeEqual(String(form.get('csrf') || ''), await csrfFor(c, s))) return redirect('/konto?e=csrf');
  const r = await checkCode(env, c, s.acc, form.get('code'));
  if (r === 'rate') return view(tr(lang, 'errRate'));
  if (!r) return view(tr(lang, 'codeWrong'));
  return redirect('/konto?ok=confirmed', [await sessionCookie(c, s.acc, s.ep, { f: Date.now(), l: s.l })]);
}

/** Zweiter Schritt nach der Anmeldung (Konto verlangt ihn). */
async function routeSecond(req, env, c, lang) {
  const pd = await pending(req, env, c);
  if (!pd) return redirect(`/login?f=${encodeURIComponent(await packFlow(c, { k: 'konto' }))}&e=expired`);
  const sum = await acct(env, pd.acc).summary();
  const view = (error) => html(secondPage(lang, { passkeys: sum.passkeys.length > 0, codes: sum.security.totp || sum.security.recoveryLeft > 0, error }), error ? 400 : 200);
  if (req.method === 'GET') return view('');
  const form = await req.formData();
  const r = await checkCode(env, c, pd.acc, form.get('code'));
  if (r === 'rate') return view(tr(lang, 'errRate'));
  if (!r) return view(tr(lang, 'codeWrong'));
  const now = Date.now();
  return redirect(await finish(req, env, c, pd.flow, pd.acc), [clearPending(), await sessionCookie(c, pd.acc, pd.ep, { f: now, l: now })]);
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
  /** Prüfen, ob das Konto hinter ref noch besteht und nicht überall abgemeldet ist. gone: Das Konto ist gelöscht. */
  async check({ ref, client }) {
    const r = await unseal(this.#c().secret, ref);
    if (!r || r.client !== client) return { ok: false };
    const a = acct(this.env, r.acc);
    const ep = await a.epoch();
    const ok = ep >= 0 && ep === r.ep;
    return ok ? { ok, name: await a.userName() } : { ok, gone: ep < 0 };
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
          // Verlangt das Konto den zweiten Schritt, fragt „Weiter als …“ ihn jedes Mal ab
          const sum = await acct(env, s.acc).summary();
          if (needsSecond(sum)) return redirect('/login/zweiter-schritt', [await pendingCookie(c, s.acc, s.ep, flow)]);
          return redirect(await finish(req, env, c, flow, s.acc));
        }
        if (p === '/login/zweiter-schritt') return await routeSecond(req, env, c, lang);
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
        if (p === '/hilfe/authenticator') return html(messagePage(lang, tr(lang, 'totpHelpTitle'), tr(lang, 'totpHelp')));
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

