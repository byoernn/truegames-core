// Diagnose im Browser (docs/diagnose.md, Kapitel 5 und 7). Standardmäßig aus.
// Bei ausgeschalteter Diagnose tun log() und metric() nichts, und es gibt keine globalen Handler.
import { saveFile, appBridge } from './files.js';
import { makeRecord, makeRequest, newRun, isRun, DIAG_LIMITS } from '../shared/diag.js';
import { CORE_VERSION } from '../shared/engine.js';

const KEY = 'truegames.diag.v1';
const MAX_STORE = 400 * 1024;
const MAX_AGE = 24 * 3600 * 1000;
const FLUSH_MS = 10_000;

/**
 * @param {object} cfg
 * @param {string} cfg.service   Spiel-ID
 * @param {string} cfg.version   Version des Spiels
 * @param {string} [cfg.endpoint] Standard: /api/v1/diag (eigene Origin); null = kein Versand
 * @param {string} [cfg.lang]
 */
export function createDiag({ service, version, endpoint = '/api/v1/diag', lang, storage = globalThis.localStorage, fetchImpl, win = globalThis, now = () => Date.now(), timers = globalThis } = {}) {
  const doFetch = (...a) => (fetchImpl || win.__tgOrigFetch || win.fetch).apply(win, a);
  const listeners = new Set();
  let st = load();
  let remote = endpoint ? 'on' : 'off'; // off nach 404 diag_disabled
  let undo = [];
  let timer = null;
  let sending = false;

  function load() {
    try {
      const v = JSON.parse(storage?.getItem(KEY) || 'null');
      if (v && isRun(v.run) && Array.isArray(v.records)) return { sent: 0, app: 0, ...v };
    } catch { /* kaputt: neu */ }
    return null;
  }
  function save() {
    if (!st) { try { storage?.removeItem(KEY); } catch { /* egal */ } return; }
    let text = JSON.stringify(st);
    // Ringpuffer: älteste Einträge zuerst weg
    while (text.length > MAX_STORE && st.records.length > 1) {
      const drop = Math.max(1, Math.floor(st.records.length / 10));
      st.records.splice(0, drop);
      st.sent = Math.max(0, st.sent - drop); st.app = Math.max(0, st.app - drop);
      text = JSON.stringify(st);
    }
    try { storage?.setItem(KEY, text); } catch { /* voll: Puffer bleibt im Speicher */ }
  }
  const emit = () => { for (const fn of listeners) { try { fn(api.active); } catch { /* egal */ } } };

  function resource() {
    const r = { 'service.name': service, 'service.version': version, 'truegames.run': st.run, 'truegames.core.version': CORE_VERSION };
    const l = lang || win.document?.documentElement?.lang;
    if (l) r['browser.language'] = String(l).slice(0, 8);
    return r;
  }

  function push(level, event, body, attrs) {
    if (!st) return;
    if (now() - st.since > MAX_AGE) { stop(); return; }
    st.records.push(makeRecord(level, event, body, attrs, now()));
    save();
  }

  function install() {
    if (undo.length || !win.addEventListener) return;
    const on = (target, ev, fn, opt) => { target.addEventListener(ev, fn, opt); undo.push(() => target.removeEventListener(ev, fn, opt)); };
    on(win, 'error', (e) => {
      const err = e.error;
      push('ERROR', 'js.error', e.message || String(err || 'error'), {
        'code.filepath': pathOf(e.filename), 'code.lineno': e.lineno || undefined, 'code.column': e.colno || undefined,
        'exception.type': err?.name, 'exception.stacktrace': err?.stack,
      });
    });
    on(win, 'unhandledrejection', (e) => {
      const r = e.reason;
      push('ERROR', 'js.rejection', r?.message || String(r), { 'exception.type': r?.name, 'exception.stacktrace': r?.stack });
    });
    on(win, 'pagehide', () => flush({ keepalive: true }));
    on(win, 'online', () => flush());
    const con = win.console;
    if (con) {
      for (const [m, level] of [['error', 'ERROR'], ['warn', 'WARN']]) {
        const orig = con[m];
        con[m] = function (...args) {
          try { push(level, `console.${m}`, args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === 'string' ? a : safeJson(a))).join(' ')); } catch { /* egal */ }
          return orig.apply(this, args);
        };
        undo.push(() => { con[m] = orig; });
      }
    }
    // Netzfehler der eigenen API-Aufrufe
    if (typeof win.fetch === 'function' && !win.__tgOrigFetch) {
      const orig = win.fetch;
      win.__tgOrigFetch = orig;
      win.fetch = async function (input, init) {
        const u = String(input?.url ?? input);
        const own = /^\/api\//.test(u) || (win.location && u.startsWith(`${win.location.origin}/api/`));
        const mine = own && !u.includes('/api/v1/diag');
        try {
          const res = await orig.call(this, input, init);
          if (mine && res.status >= 500) push('WARN', 'net.error', `HTTP ${res.status}`, { 'url.path': pathOf(u), 'http.request.method': init?.method || 'GET', 'http.response.status_code': res.status });
          return res;
        } catch (e) {
          if (mine) push('WARN', 'net.error', e?.message || 'fetch failed', { 'url.path': pathOf(u), 'http.request.method': init?.method || 'GET' });
          throw e;
        }
      };
      undo.push(() => { win.fetch = orig; delete win.__tgOrigFetch; });
    }
    timer = timers.setInterval?.(() => { if (st && now() - st.since > MAX_AGE) stop(); else flush(); }, FLUSH_MS);
    undo.push(() => { timers.clearInterval?.(timer); timer = null; });
  }
  function uninstall() { for (const u of undo.splice(0).reverse()) { try { u(); } catch { /* egal */ } } }

  function pageMetrics() {
    const nav = win.performance?.getEntriesByType?.('navigation')?.[0];
    if (nav) {
      if (nav.loadEventEnd > 0) push('INFO', 'metric', '', { 'truegames.metric.name': 'page.load', 'truegames.metric.value': Math.round(nav.loadEventEnd), 'truegames.metric.unit': 'ms' });
      if (nav.responseStart > 0) push('INFO', 'metric', '', { 'truegames.metric.name': 'page.ttfb', 'truegames.metric.value': Math.round(nav.responseStart), 'truegames.metric.unit': 'ms' });
    }
  }

  /** Teilt Einträge in Sendungen (höchstens 200 Einträge und 64 KB). */
  function chunks(records) {
    const out = []; let cur = []; let size = 600;
    for (const r of records) {
      const len = JSON.stringify(r).length + 1;
      if (cur.length && (cur.length >= DIAG_LIMITS.records || size + len > DIAG_LIMITS.bytes - 1024)) { out.push(cur); cur = []; size = 600; }
      cur.push(r); size += len;
    }
    if (cur.length) out.push(cur);
    return out;
  }

  const app = () => (win.TrueGames && win.TrueGames.apiVersion >= 1 && typeof win.TrueGames.postMessage === 'function' ? win.TrueGames : null);
  function toApp(records) {
    const tg = app();
    if (!tg || !records.length) return false;
    for (const c of chunks(records)) { try { tg.postMessage(JSON.stringify({ type: 'diag', records: c })); } catch { return false; } }
    return true;
  }

  /** Sendet neue Einträge. Gibt { sent } zurück. */
  async function flush({ keepalive = false } = {}) {
    if (!st || sending) return { sent: 0 };
    // An die App (WebMessageListener), wenn vorhanden
    if (st.app < st.records.length && toApp(st.records.slice(st.app))) { st.app = st.records.length; save(); }
    if (remote !== 'on' || (win.navigator && win.navigator.onLine === false)) return { sent: 0 };
    sending = true;
    let sent = 0;
    try {
      while (st && st.sent < st.records.length) {
        const [batch] = chunks(st.records.slice(st.sent));
        const res = await doFetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(makeRequest(resource(), batch)), keepalive });
        if (res.status === 404) { remote = 'off'; break; }
        if (!res.ok) break;
        st.sent += batch.length; sent += batch.length;
        save();
      }
    } catch { /* offline: später */ }
    sending = false;
    return { sent };
  }

  function start() {
    if (st) return st.run;
    st = { run: newRun(), since: now(), records: [], sent: 0, app: 0 };
    remote = endpoint ? 'on' : 'off';
    install();
    push('INFO', 'diag.start', `${service} ${version}`, { 'user_agent.original': win.navigator?.userAgent?.slice(0, 256) });
    pageMetrics();
    emit();
    flush();
    return st.run;
  }
  function stop() {
    uninstall();
    st = null; save();
    emit();
  }

  function exportRequest() { return st ? makeRequest(resource(), st.records.slice()) : null; }

  const api = {
    get active() { return !!st; },
    get run() { return st?.run ?? null; },
    get count() { return st?.records.length ?? 0; },
    get remote() { return remote; },
    start, stop, flush,
    log(level, event, body, attrs) { push(level, event, body, attrs); },
    metric(name, value, unit) { push('INFO', 'metric', '', { 'truegames.metric.name': name, 'truegames.metric.value': value, 'truegames.metric.unit': unit }); },
    exportRequest,
    /**
     * Datei speichern. Ab App-Version 2 (window.TrueGames.apiVersion >= 2) über saveFile an die App,
     * in App-Version 1 gehen die Einträge als 'diag' an die App. Liefert 'app', 'file' oder null.
     */
    exportFile() {
      const req = exportRequest();
      if (!req) return null;
      const file = { name: `truegames-diag-${service}-${st.run}.json`, mime: 'application/json', data: JSON.stringify(req, null, 1) };
      if (appBridge(win)) { saveFile(file, { win, timers }); return 'file'; }
      if (app()) { toApp(st.records); st.app = st.records.length; save(); return 'app'; }
      if (!win.document || typeof win.Blob === 'undefined') return null;
      saveFile(file, { win, timers });
      return 'file';
    },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };

  // Laufende Diagnose nach Neuladen fortsetzen, abgelaufene beenden
  if (st) {
    if (now() - st.since > MAX_AGE) { st = null; save(); } else { install(); pageMetrics(); }
  }
  return api;
}

function pathOf(u) {
  if (!u) return undefined;
  try { return new URL(u, 'http://x').pathname; } catch { return String(u).split(/[?#]/)[0]; }
}
function safeJson(v) { try { return JSON.stringify(v); } catch { return String(v); } }
