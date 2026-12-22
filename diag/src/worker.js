// Worker truegames-diag: Mini-Collector für Diagnose-Einträge (docs/diagnose.md, Kapitel 6.2).
//   POST /v1/logs     OTLP/HTTP JSON (TrueGames-App) → { run, accepted, rejected }
//   GET  /health      { ok, version }
//   RPC  DiagService.ingest(payload, { service })  für Spiel-Worker per Service Binding
// Jeder Eintrag wird eine JSON-Zeile in Workers Logs. IP-Adressen werden nie geschrieben.
import { WorkerEntrypoint } from 'cloudflare:workers';
import { normalize, DIAG_LIMITS } from '../../src/shared/diag.js';
import { hmacB64 } from '../../src/shared/crypto.js';

export const DIAG_VERSION = '0.6.1';
const PER_IP_HOUR = 60;
const PER_RUN_DAY = 2000;

function services(env) {
  const list = String(env.SERVICES || '').split(',').map((s) => s.trim()).filter(Boolean);
  return new Set([...list, 'truegames-app']);
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function limit(env, key, max, windowMs, n = 1) {
  const stub = env.LIMITER.get(env.LIMITER.idFromName(key));
  return stub.hit(max, windowMs, n);
}

/** Prüft, begrenzt und schreibt. Gemeinsam für HTTP und RPC. */
async function ingest(env, payload, { service, ipKey } = {}, log = console.log) {
  const n = normalize(payload, { services: services(env), service });
  if (!n.ok) return { status: 400, body: { error: n.error } };
  if (ipKey && !(await limit(env, `ip:${ipKey}`, PER_IP_HOUR, 3600_000))) return { status: 429, body: { error: 'rate_limited' } };
  const day = new Date().toISOString().slice(0, 10);
  // Lauf-Grenze: höchstens 2.000 Einträge pro Lauf und Tag
  if (!(await limit(env, `run:${n.service}:${n.run}:${day}`, PER_RUN_DAY, 24 * 3600_000, Math.max(1, n.records.length)))) return { status: 429, body: { error: 'run_limit' } };
  const res = { ...n.resource };
  delete res['service.name']; delete res['service.version']; delete res['truegames.run'];
  log(JSON.stringify({ diag: 1, kind: 'batch', run: n.run, service: n.service, version: n.version, resource: res, count: n.records.length }));
  for (const r of n.records) {
    log(JSON.stringify({ diag: 1, run: n.run, service: n.service, version: n.version, severity: r.severity, event: r.event, body: r.body, attrs: r.attrs, t: r.t }));
  }
  return { status: 200, body: { run: n.run, accepted: n.records.length, rejected: n.rejected } };
}

export class DiagService extends WorkerEntrypoint {
  /** Für Spiel-Worker. service ist die Spiel-ID, die der Worker erzwingt. ipKey: Hash der IP vom Spiel-Worker. */
  async ingest(payload, { service, ipKey } = {}) {
    return ingest(this.env, payload, { service, ipKey });
  }
}

export function createDiagWorker() {
  return {
    async fetch(req, env) {
      const url = new URL(req.url);
      try {
        if (url.pathname === '/health') return json({ ok: true, version: DIAG_VERSION });
        if (url.pathname !== '/v1/logs') return json({ error: 'not_found' }, 404);
        if (req.method !== 'POST') return json({ error: 'method' }, 405);
        // Keine Browser-Origins: die App sendet aus nativem Code.
        if (req.headers.get('origin')) return json({ error: 'forbidden' }, 403);
        const type = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (type !== 'application/json') return json({ error: 'unsupported' }, 415);
        if (Number(req.headers.get('content-length') || 0) > DIAG_LIMITS.bytes) return json({ error: 'too_large' }, 413);
        const text = await req.text();
        if (text.length > DIAG_LIMITS.bytes) return json({ error: 'too_large' }, 413);
        let payload;
        try { payload = JSON.parse(text); } catch { return json({ error: 'invalid' }, 400); }
        const ip = req.headers.get('cf-connecting-ip') || 'local';
        const ipKey = await hmacB64(env.DIAG_SALT || 'truegames-diag', `${new Date().toISOString().slice(0, 10)}:${ip}`);
        const r = await ingest(env, payload, { ipKey });
        return json(r.body, r.status);
      } catch {
        return json({ error: 'server_error' }, 500);
      }
    },
  };
}
