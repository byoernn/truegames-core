// Worker eines Spiels: API unter /api/, alles andere aus den statischen Dateien (ASSETS).
//   POST /api/v1/games            Partie anlegen → 201 { code, seats }
//   GET  /api/v1/games/:code      Vorschau (Lobby) → { status, options, seats, pluginVersion }
//   GET  /api/v1/games/:code/ws   WebSocket zum GameRoom
//   GET  /api/v1/health           { ok, core, plugin }
//   GET  /api/v1/auth/config      { enabled, idUrl, client }
//   POST /api/v1/auth/exchange    { code, verifier } → { token, pid, exp }
//   POST /api/v1/auth/device      → { deviceCode, userCode, url, interval, expiresIn }
//   POST /api/v1/auth/device/poll { deviceCode } → { status } oder { status: 'ok', token, pid, exp }
//   POST /api/v1/auth/refresh     { token, fresh? } → { token, pid, exp, name? } (fresh: Konto sofort bei truegames-id prüfen, liefert den Benutzernamen)
//   POST /api/v1/diag             OTLP/HTTP JSON → weiter an truegames-diag (Service Binding DIAG) → { run, accepted, rejected }
//   GET, PUT, DELETE /api/v1/me/save (Bearer-Token) → Speicherdatei des Spiels im Konto (Kapitel 8.11)
//   GET  /api/v1/me/games         (Bearer-Token) → { games: [{ code, seats, at }] }
import { isCode, randomCode, sha256 } from '../shared/protocol.js';
import { CORE_VERSION } from '../shared/engine.js';
import { sign, verify } from '../shared/crypto.js';

export const SESSION_MS = 30 * 24 * 3600 * 1000;
const CHECK_MS = 24 * 3600 * 1000; // höchstens einmal am Tag bei truegames-id nachfragen

const JSON_LIMIT = 16 * 1024;
export const SAVE_LIMIT = 1024 * 1024; // eine Zeile in SQLite fasst höchstens 2 MB

export function createGameWorker({ plugin, salt = 'truegames', client = plugin.id } = {}) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/')) {
        return env.ASSETS ? env.ASSETS.fetch(request) : new Response('not_found', { status: 404 });
      }
      try {
        return await api(request, env, url, plugin, env.TG_SALT || salt, client);
      } catch (e) {
        // Ursache nur ins Protokoll, ohne Adresse und Kopfzeilen der Anfrage
        console.error('server_error', e?.stack || e);
        return json({ error: 'server_error' }, 500);
      }
    },
  };
}

// Das Salz muss geheim sein (Secret TG_SALT), sonst ließe sich der Hash einer IPv4-Adresse durchprobieren.
async function who(request, salt) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const day = new Date().toISOString().slice(0, 10);
  return (await sha256(`${salt}:${day}:${ip}`)).slice(0, 32);
}

async function api(request, env, url, plugin, salt, client) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // ['v1', 'games', code?, 'ws'?]
  if (parts[0] !== 'v1') return json({ error: 'not_found' }, 404);
  parts[0] = 'api';
  if (parts[1] === 'health' && parts.length === 2) return json({ ok: true, core: CORE_VERSION, plugin: plugin.version });
  if (parts[1] === 'diag' && parts.length === 2) return handleDiag(request, env, { service: plugin.id, salt });
  const gate = env.GATE.get(env.GATE.idFromName('gate'));
  if (parts[1] === 'auth') return auth(request, env, parts.slice(2), gate, salt, client);
  if (parts[1] === 'me' && parts[2] === 'games' && parts.length === 3) {
    const s = await sessionFrom(request, env);
    if (!s) return json({ error: 'login_required' }, 401);
    return json({ games: await gate.list(s.pid) });
  }
  if (parts[1] === 'me' && parts[2] === 'save' && parts.length === 3) return save(request, env, gate, client);
  if (parts[1] !== 'games') return json({ error: 'not_found' }, 404);

  if (parts.length === 2 && request.method === 'POST') {
    const len = Number(request.headers.get('content-length') || 0);
    if (len > JSON_LIMIT) return json({ error: 'too_large' }, 413);
    const text = await request.text();
    if (text.length > JSON_LIMIT) return json({ error: 'too_large' }, 413);
    let body;
    try { body = JSON.parse(text); } catch { return json({ error: 'invalid' }, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'invalid' }, 400);
    const s = await sessionFrom(request, env);
    const allowed = s
      ? (await gate.hit('account', s.pid)) && (await gate.hit('accountDay', s.pid))
      : await gate.hit('spontan', await who(request, salt));
    if (!allowed) return json({ error: 'rate_limited' }, 429);
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = randomCode();
      const stub = env.ROOM.get(env.ROOM.idFromName(code));
      const res = await stub.fetch('https://room/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-room-code': code },
        body: JSON.stringify({ options: body.options, seats: body.seats, seatKeys: body.seatKeys, seed, hostPid: s?.pid ?? null }),
      });
      const out = await res.json();
      if (out.error === 'code_taken') continue;
      if (res.ok) await gate.count('created');
      return json(out, res.ok ? 201 : res.status);
    }
    console.error('server_error', 'code_taken'); // fünfmal kein freier Code
    return json({ error: 'server_error' }, 500);
  }

  const code = (parts[2] || '').toUpperCase();
  if (!isCode(code)) return json({ error: 'not_found' }, 404);
  const stub = env.ROOM.get(env.ROOM.idFromName(code));

  if (parts.length === 4 && parts[3] === 'ws') {
    if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'upgrade_required' }, 426);
    const res = await stub.fetch(request);
    if (res.status === 404 && !(await gate.hit('unknown', await who(request, salt)))) return json({ error: 'rate_limited' }, 429);
    return res;
  }
  if (parts.length === 3 && request.method === 'GET') {
    const res = await stub.fetch(`https://room/${code}`, { headers: { 'x-room-code': code } });
    if (res.status === 404 && !(await gate.hit('unknown', await who(request, salt)))) return json({ error: 'rate_limited' }, 429);
    return new Response(res.body, { status: res.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  }
  return json({ error: 'not_found' }, 404);
}

// ---------- Speicherdatei ----------

/** Eine Datei pro Konto und Spiel. Der Kern liest den Inhalt nicht. `x-save-rev` schützt vor dem Überschreiben eines neueren Stands. */
async function save(request, env, gate, client) {
  const s = await sessionFrom(request, env);
  if (!s) return json({ error: 'login_required' }, 401);
  if (request.method === 'GET') {
    const r = await gate.loadSave(s.pid);
    if (!r) return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
    // Immer als Download: Der Inhalt kommt vom Gerät und darf nie als Seite laufen.
    return new Response(r.data, { headers: { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'x-save-rev': String(r.rev), 'x-save-at': String(r.at) } });
  }
  if (request.method === 'DELETE') { await gate.deleteSave(s.pid); return json({ ok: true }); }
  if (request.method !== 'PUT') return json({ error: 'not_found' }, 404);
  const rev = Number(request.headers.get('x-save-rev') ?? NaN);
  if (!Number.isSafeInteger(rev) || rev < 0) return json({ error: 'invalid' }, 400);
  if (Number(request.headers.get('content-length') || 0) > SAVE_LIMIT) return json({ error: 'too_large' }, 413);
  const data = await request.arrayBuffer();
  if (data.byteLength > SAVE_LIMIT) return json({ error: 'too_large' }, 413);
  if (!data.byteLength) return json({ error: 'invalid' }, 400);
  if (!(await gate.hit('save', s.pid))) return json({ error: 'rate_limited' }, 429);
  const r = await gate.storeSave({ pid: s.pid, ref: s.ref, client, rev, data });
  return r.ok ? json({ rev: r.rev, at: r.at }) : json({ error: 'conflict', rev: r.rev }, 409);
}

// ---------- Anmeldung ----------

async function sessionFrom(request, env) {
  const h = request.headers.get('authorization') || '';
  if (!env.SESSION_SECRET || !h.startsWith('Bearer ')) return null;
  return verify(env.SESSION_SECRET, 'session', h.slice(7));
}

async function issue(env, grant, now = Date.now(), chk = now) {
  const exp = now + SESSION_MS;
  const token = await sign(env.SESSION_SECRET, 'session', { pid: grant.pid, ref: grant.ref, chk, exp });
  const out = { token, pid: grant.pid, exp };
  if (grant.name !== undefined) out.name = grant.name; // Benutzername von truegames-id (null = keiner)
  return out;
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > 4096) return null;
  try { return JSON.parse(text); } catch { return null; }
}

async function auth(request, env, parts, gate, salt, client) {
  const enabled = !!(env.ID && env.SESSION_SECRET && env.ID_URL);
  if (parts[0] === 'config' && parts.length === 1) return json({ enabled, idUrl: enabled ? env.ID_URL : null, client });
  if (!enabled) return json({ error: 'auth_disabled' }, 404);
  if (request.method !== 'POST') return json({ error: 'not_found' }, 404);
  const body = (await readJson(request)) || {};
  const route = parts.join('/');
  if (route === 'exchange' || route === 'device') {
    if (!(await gate.hit('exchange', await who(request, salt)))) return json({ error: 'rate_limited' }, 429);
  }
  if (route === 'exchange') {
    const g = await env.ID.token({ code: String(body.code || ''), verifier: String(body.verifier || ''), client });
    return g ? json(await issue(env, g)) : json({ error: 'invalid_code' }, 400);
  }
  if (route === 'device') {
    const d = await env.ID.device({ client });
    return d ? json({ ...d, url: `${env.ID_URL.replace(/\/$/, '')}/code` }) : json({ error: 'server_error' }, 500);
  }
  if (route === 'device/poll') {
    if (typeof body.deviceCode !== 'string' || body.deviceCode.length > 64) return json({ error: 'invalid' }, 400);
    const r = await env.ID.poll({ deviceCode: body.deviceCode, client });
    return r.status === 'ok' ? json({ status: 'ok', ...(await issue(env, r)) }) : json({ status: r.status });
  }
  if (route === 'refresh') {
    const s = await verify(env.SESSION_SECRET, 'session', body.token);
    if (!s) return json({ error: 'login_required' }, 401);
    const now = Date.now();
    if (body.fresh === true || now - s.chk > CHECK_MS) {
      const c = await env.ID.check({ ref: s.ref, client });
      if (!c.ok) return json({ error: 'login_required' }, 401);
      return json(await issue(env, { ...s, name: c.name ?? null }, now));
    }
    return json(await issue(env, s, now, s.chk));
  }
  return json({ error: 'not_found' }, 404);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

const DIAG_LIMIT = 64 * 1024;

/**
 * Diagnose-Route POST /api/v1/diag (docs/diagnose.md 6.1), auch für Worker ohne Online-Teil (ohne GameRoom und Gate).
 * Erzwingt service.name = service und leitet per Service Binding DIAG an truegames-diag weiter.
 * @param {Request} request
 * @param {object} env  braucht DIAG; TG_SALT (geheim) für den Hash der IP-Adresse
 * @param {{ service: string, salt?: string }} opts
 */
export async function handleDiag(request, env, { service, salt = env.TG_SALT || 'truegames' }) {
  if (!env.DIAG) return json({ error: 'diag_disabled' }, 404);
  if (request.method !== 'POST') return json({ error: 'method' }, 405);
  const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') return json({ error: 'unsupported' }, 415);
  if (Number(request.headers.get('content-length') || 0) > DIAG_LIMIT) return json({ error: 'too_large' }, 413);
  const text = await request.text();
  if (text.length > DIAG_LIMIT) return json({ error: 'too_large' }, 413);
  let payload;
  try { payload = JSON.parse(text); } catch { return json({ error: 'invalid' }, 400); }
  const r = await env.DIAG.ingest(payload, { service, ipKey: await who(request, salt) });
  return json(r.body, r.status);
}
