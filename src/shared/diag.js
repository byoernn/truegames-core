// Diagnose (docs/diagnose.md): Datenmodell, Schwärzung und Prüfung als reine Funktionen.
// Client (createDiag) und Collector (truegames-diag) nutzen dieselben Regeln.

export const DIAG_SCOPE = { name: 'truegames.diag', version: '1' };
export const DIAG_LIMITS = { bytes: 64 * 1024, records: 200, body: 2048, stack: 4096, attr: 256 };
export const RUN_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const SEVERITY = { DEBUG: 5, INFO: 9, WARN: 13, ERROR: 17, FATAL: 21 };

/** Erlaubte Attribute der LogRecords (3.4). Alle anderen fallen weg. */
export const RECORD_KEYS = new Set([
  'event.name', 'code.filepath', 'code.lineno', 'code.column', 'exception.type', 'exception.stacktrace',
  'url.path', 'http.request.method', 'http.response.status_code',
  'truegames.metric.name', 'truegames.metric.value', 'truegames.metric.unit',
  'truegames.tag', 'truegames.entry_id', 'truegames.room.mode', 'user_agent.original',
]);
/** Erlaubte Attribute der Resource (3.2). */
export const RESOURCE_KEYS = new Set([
  'service.name', 'service.version', 'truegames.run', 'truegames.core.version',
  'os.version', 'device.model.name', 'webview.version', 'browser.language', 'session.id',
]);

export function isRun(v) { return typeof v === 'string' && /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{10}$/.test(v); }

export function newRun(rand = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const b = rand(10);
  let s = '';
  for (let i = 0; i < 10; i++) s += RUN_ALPHABET[b[i] % RUN_ALPHABET.length];
  return s;
}

/** Schwärzung eines Strings (Kapitel 4). max: höchste Länge danach. */
export function redact(text, max = DIAG_LIMITS.attr) {
  let s = String(text ?? '');
  // 6. Textprobe der App: text=N "…" → text=N
  s = s.replace(/(text=\d+)\s*"[^"]*"?/g, '$1');
  // 3. Partie-Codes
  s = s.replace(/(#\/spiel\/)[A-Za-z0-9]{6}\b/g, '$1[code]');
  s = s.replace(/([?&]code=)[^&#\s"']*/gi, '$1[code]');
  // 1. URLs: Query und Fragment weg; Hash-Route nur bis zum ersten ?
  s = s.replace(/\b((?:https?|wss?):\/\/[^\s"'<>?#]*)(#[^\s"'<>?]*)?[?#][^\s"'<>]*/gi, (_, base, hash) => base + (hash || ''));
  s = s.replace(/(#\/[^\s"'<>?]*)\?[^\s"'<>]*/g, '$1');
  // 2. Tokens
  s = s.replace(/\bBearer\s+[^\s"',;]+/gi, 'Bearer [redacted]');
  s = s.replace(/\b[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]{8,})?\b/g, '[redacted]');
  s = s.replace(/[A-Za-z0-9_-]{33,}/g, '[redacted]');
  // 4. Länge
  if (s.length > max) s = s.slice(0, max - 1) + '…';
  return s;
}

function attrValue(v) {
  if (!v || typeof v !== 'object') return undefined;
  if (typeof v.stringValue === 'string') return v.stringValue;
  if (v.intValue !== undefined && /^-?\d{1,15}$/.test(String(v.intValue))) return Number(v.intValue);
  if (typeof v.doubleValue === 'number' && Number.isFinite(v.doubleValue)) return v.doubleValue;
  if (typeof v.boolValue === 'boolean') return v.boolValue;
  return undefined;
}

function cleanAttrs(list, allowed) {
  const out = {};
  if (!Array.isArray(list)) return out;
  for (const a of list.slice(0, 40)) {
    if (!a || typeof a.key !== 'string' || !allowed.has(a.key)) continue;
    const v = attrValue(a.value);
    if (v === undefined) continue;
    out[a.key] = typeof v === 'string' ? redact(v, a.key === 'exception.stacktrace' ? DIAG_LIMITS.stack : DIAG_LIMITS.attr) : v;
  }
  return out;
}

function severityOf(r) {
  const t = String(r.severityText || '').toUpperCase();
  if (SEVERITY[t]) return t;
  const n = Number(r.severityNumber) || 9;
  return n >= 21 ? 'FATAL' : n >= 17 ? 'ERROR' : n >= 13 ? 'WARN' : n >= 9 ? 'INFO' : 'DEBUG';
}

/**
 * Prüft eine OTLP-Sendung und liefert flache, geschwärzte Einträge.
 * @param {object} payload  ExportLogsServiceRequest (JSON)
 * @param {object} opts
 * @param {Set<string>} opts.services  erlaubte service.name
 * @param {string} [opts.service]      erzwingt service.name (Spiel-Worker)
 * @param {number} [opts.now]
 * @returns {{ ok: true, run, service, version, resource, records: object[], rejected: number } | { ok: false, error }}
 */
export function normalize(payload, { services, service: forced, now = Date.now() } = {}) {
  const rl = payload?.resourceLogs;
  if (!Array.isArray(rl) || rl.length === 0 || rl.length > 10) return { ok: false, error: 'invalid' };
  let run = null; let service = null; let version = null; let resource = null;
  const records = [];
  let rejected = 0; let total = 0;
  for (const block of rl) {
    const res = cleanAttrs(block?.resource?.attributes, RESOURCE_KEYS);
    if (forced) res['service.name'] = forced;
    if (!isRun(res['truegames.run'])) return { ok: false, error: 'bad_run' };
    if (typeof res['service.name'] !== 'string' || !(services?.has(res['service.name']))) return { ok: false, error: 'bad_service' };
    if (typeof res['service.version'] !== 'string' || !res['service.version']) return { ok: false, error: 'bad_version' };
    if (run && (run !== res['truegames.run'] || service !== res['service.name'])) return { ok: false, error: 'mixed' };
    run = res['truegames.run']; service = res['service.name']; version = res['service.version']; resource = res;
    for (const sl of Array.isArray(block.scopeLogs) ? block.scopeLogs : []) {
      for (const r of Array.isArray(sl?.logRecords) ? sl.logRecords : []) {
        if (++total > DIAG_LIMITS.records) return { ok: false, error: 'too_many' };
        if (!r || typeof r !== 'object') { rejected++; continue; }
        const ns = String(r.timeUnixNano ?? '');
        const t = /^\d{1,20}$/.test(ns) ? Math.floor(Number(ns) / 1e6) : now;
        const attrs = cleanAttrs(r.attributes, RECORD_KEYS);
        const body = typeof r.body?.stringValue === 'string' ? redact(r.body.stringValue, DIAG_LIMITS.body) : '';
        records.push({ t, severity: severityOf(r), event: attrs['event.name'] || null, body, attrs });
      }
    }
  }
  return { ok: true, run, service, version, resource, records, rejected };
}

// ---- Bausteine für Clients ----

const av = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? { intValue: String(v) } : { doubleValue: v })
  : typeof v === 'boolean' ? { boolValue: v } : { stringValue: String(v) });
export const toAttrs = (obj) => Object.entries(obj).filter(([, v]) => v !== undefined && v !== null).map(([key, v]) => ({ key, value: av(v) }));

/** Ein LogRecord (OTLP) aus einfachen Angaben, schon geschwärzt. */
export function makeRecord(level, event, body, attrs = {}, now = Date.now()) {
  const sev = SEVERITY[level] ? level : 'INFO';
  const clean = {};
  for (const [k, v] of Object.entries({ ...attrs, 'event.name': event })) {
    if (!RECORD_KEYS.has(k) || v === undefined || v === null) continue;
    clean[k] = typeof v === 'string' ? redact(v, k === 'exception.stacktrace' ? DIAG_LIMITS.stack : DIAG_LIMITS.attr) : v;
  }
  return {
    timeUnixNano: `${now}000000`, severityNumber: SEVERITY[sev], severityText: sev,
    body: { stringValue: redact(body ?? '', DIAG_LIMITS.body) }, attributes: toAttrs(clean),
  };
}

/** Sendung (ExportLogsServiceRequest) aus Resource-Angaben und LogRecords. */
export function makeRequest(resource, records) {
  return { resourceLogs: [{ resource: { attributes: toAttrs(resource) }, scopeLogs: [{ scope: DIAG_SCOPE, logRecords: records }] }] };
}
