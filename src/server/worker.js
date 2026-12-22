// Worker eines Spiels: API unter /api/, alles andere aus den statischen Dateien (ASSETS).
//   POST /api/v1/games            Partie anlegen → 201 { code, seats }
//   GET  /api/v1/games/:code      Vorschau (Lobby) → { status, options, seats, pluginVersion }
//   GET  /api/v1/games/:code/ws   WebSocket zum GameRoom
//   GET  /api/v1/health           { ok, core, plugin }
import { isCode, randomCode, sha256 } from '../shared/protocol.js';
import { CORE_VERSION } from '../shared/engine.js';

const JSON_LIMIT = 16 * 1024;

export function createGameWorker({ plugin, salt = 'truegames' } = {}) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/')) {
        return env.ASSETS ? env.ASSETS.fetch(request) : new Response('not_found', { status: 404 });
      }
      try {
        return await api(request, env, url, plugin, env.TG_SALT || salt);
      } catch {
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

async function api(request, env, url, plugin, salt) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // ['v1', 'games', code?, 'ws'?]
  if (parts[0] !== 'v1') return json({ error: 'not_found' }, 404);
  parts[0] = 'api';
  if (parts[1] === 'health' && parts.length === 2) return json({ ok: true, core: CORE_VERSION, plugin: plugin.version });
  if (parts[1] !== 'games') return json({ error: 'not_found' }, 404);
  const gate = env.GATE.get(env.GATE.idFromName('gate'));

  if (parts.length === 2 && request.method === 'POST') {
    const len = Number(request.headers.get('content-length') || 0);
    if (len > JSON_LIMIT) return json({ error: 'too_large' }, 413);
    const text = await request.text();
    if (text.length > JSON_LIMIT) return json({ error: 'too_large' }, 413);
    let body;
    try { body = JSON.parse(text); } catch { return json({ error: 'invalid' }, 400); }
    if (!(await gate.hit('spontan', await who(request, salt)))) return json({ error: 'rate_limited' }, 429);
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = randomCode();
      const stub = env.ROOM.get(env.ROOM.idFromName(code));
      const res = await stub.fetch('https://room/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-room-code': code },
        body: JSON.stringify({ options: body.options, seats: body.seats, seatKeys: body.seatKeys, seed }),
      });
      const out = await res.json();
      if (out.error === 'code_taken') continue;
      if (res.ok) await gate.count('created');
      return json(out, res.ok ? 201 : res.status);
    }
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

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
