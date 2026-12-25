// Anmeldung im Spiel über truegames-id (docs/architektur.md, Kapitel 6.1 und 6.2).
// Das Sitzungs-Token liegt in localStorage. PKCE-Verifier und state liegen in sessionStorage.
import { randomId, pkceChallenge } from '../shared/crypto.js';

const TOKEN_KEY = 'truegames.session.v1';
const FLOW_KEY = 'truegames.login.v1';
const REFRESH_MS = 24 * 3600 * 1000;

/**
 * Läuft das Spiel in einer Android-WebView, z. B. im Player der TrueGames-App?
 * Dann muss truegames-id über den App-Link /app/callback zurückspringen (Weg A), nicht ins Spiel im Browser-Tab.
 * Erkennung: Marke „TrueGames/“ im User-Agent (falls die App sie setzt) oder „; wv)“ der Android-WebView.
 */
export function inAppWebView(ua = globalThis.navigator?.userAgent || '') {
  return /\bTrueGames\//.test(ua) || /; wv\)/.test(ua);
}

export function createAuth({
  base = globalThis.location?.origin,
  storage = globalThis.localStorage,
  session = globalThis.sessionStorage,
  fetchImpl = (...a) => globalThis.fetch(...a),
  navigate = (url) => { globalThis.location.href = url; },
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
} = {}) {
  let cfg = null;
  const listeners = new Set();
  const read = () => { try { return JSON.parse(storage?.getItem(TOKEN_KEY) || 'null'); } catch { return null; } };
  const write = (v) => {
    try { if (v) storage?.setItem(TOKEN_KEY, JSON.stringify(v)); else storage?.removeItem(TOKEN_KEY); } catch { /* voll */ }
    for (const fn of listeners) fn(v ? { pid: v.pid, name: v.name ?? null } : null);
  };
  const post = async (path, body) => {
    const r = await fetchImpl(`${base}/api/v1/auth/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || `http_${r.status}`); e.code = j.error; e.status = r.status; throw e; }
    return j;
  };
  // name: Benutzername von truegames-id. Fehlt er in der Antwort, bleibt der bekannte.
  const save = (j) => {
    const name = j.name !== undefined ? j.name : (read()?.pid === j.pid ? read()?.name ?? null : null);
    write({ token: j.token, pid: j.pid, name, exp: j.exp, at: Date.now() });
    return { pid: j.pid, name };
  };

  const fail = (code, status) => { const e = new Error(code); e.code = code; e.status = status; return e; };
  const saveCall = async (method, body, headers = {}) => {
    const t = api.token();
    if (!t) throw fail('login_required', 401);
    const r = await fetchImpl(`${base}/api/v1/me/save`, { method, body, headers: { ...headers, authorization: `Bearer ${t}` } });
    if (r.ok) return r;
    if (r.status === 401 && api.token() === t) write(null);
    throw fail((await r.json().catch(() => ({}))).error || `http_${r.status}`, r.status);
  };

  const api = {
    /** { enabled, idUrl, client }; bei Fehlern { enabled: false }. */
    async config() {
      if (cfg) return cfg;
      try {
        const r = await fetchImpl(`${base}/api/v1/auth/config`);
        cfg = r.ok ? await r.json() : { enabled: false };
      } catch { cfg = { enabled: false }; }
      return cfg;
    },
    /** Aktuelles Token oder null (abgelaufene Tokens zählen nicht). */
    token() { const v = read(); return v && v.exp > Date.now() ? v.token : null; },
    /** { pid, name } oder null. name: Benutzername aus truegames-id oder null. */
    user() { const v = read(); return v && v.exp > Date.now() ? { pid: v.pid, name: v.name ?? null } : null; },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** Zur Anmeldeseite von truegames-id. back: Hash-Route nach der Anmeldung. app: TrueGames-App (Custom Tab, Rücksprung per App-Link); Standard: erkannt. */
    async login({ back = '#/', app = inAppWebView() } = {}) {
      const c = await api.config();
      if (!c.enabled) throw new Error('auth_disabled');
      const state = randomId(24);
      const verifier = randomId(48);
      session?.setItem(FLOW_KEY, JSON.stringify({ state, verifier, back }));
      const u = new URL('/login', c.idUrl);
      u.searchParams.set('client', c.client);
      u.searchParams.set('state', state);
      u.searchParams.set('challenge', await pkceChallenge(verifier));
      if (app) u.searchParams.set('app', '1');
      navigate(u.toString());
    },
    /** Rücksprung #/anmeldung?code=…&state=… einlösen. Liefert { pid, back } oder wirft. */
    async complete(params) {
      const flow = (() => { try { return JSON.parse(session?.getItem(FLOW_KEY) || 'null'); } catch { return null; } })();
      session?.removeItem(FLOW_KEY);
      const code = params.get('code');
      const state = params.get('state');
      if (!flow || !code || state !== flow.state) throw new Error('bad_state');
      const j = await post('exchange', { code, verifier: flow.verifier });
      return { ...save(j), back: flow.back || '#/' };
    },
    /**
     * Geräte-Code (Rückfall für WebViews). Liefert { userCode, url, done }.
     * done ist ein Promise mit { pid } oder wirft 'expired' bzw. 'cancelled'.
     */
    async device() {
      const d = await post('device');
      let stop = false;
      const done = (async () => {
        const until = Date.now() + d.expiresIn * 1000;
        while (!stop && Date.now() < until) {
          await sleep(d.interval * 1000);
          if (stop) break;
          const r = await post('device/poll', { deviceCode: d.deviceCode }).catch((e) => ({ status: e.status === 429 ? 'pending' : 'error' }));
          if (r.status === 'ok') return save(r);
          if (r.status === 'expired') throw new Error('expired');
        }
        throw new Error(stop ? 'cancelled' : 'expired');
      })();
      return { userCode: d.userCode, url: d.url, done, cancel: () => { stop = true; } };
    },
    /** Token verlängern (höchstens einmal am Tag). force: sofort, mit Prüfung bei truegames-id und frischem Benutzernamen. Abgelehnt → abgemeldet. */
    async refresh({ force = false } = {}) {
      const v = read();
      if (!v) return null;
      if (v.exp <= Date.now()) { write(null); return null; }
      const known = { pid: v.pid, name: v.name ?? null };
      if (!force && Date.now() - (v.at || 0) < REFRESH_MS) return known;
      try { return save(await post('refresh', force ? { token: v.token, fresh: true } : { token: v.token })); }
      catch (e) { if (e.status === 401) write(null); return e.status === 401 ? null : known; }
    },
    logout() { write(null); },
    /** Online-Partien des Kontos (alle Geräte): [{ code, seats, at }]. */
    async myGames() {
      const t = api.token();
      if (!t) return [];
      const r = await fetchImpl(`${base}/api/v1/me/games`, { headers: { authorization: `Bearer ${t}` } });
      if (r.status === 401) { write(null); return []; }
      return r.ok ? (await r.json()).games : [];
    },
    // ---- Speicherdatei im Konto (Kapitel 8.11). Eine Datei pro Spiel; Format und Zusammenführen sind Sache des Spiels. ----
    /** { data: Uint8Array, text(), rev, at } oder null, wenn im Konto noch keine liegt. Wirft bei Fehlern (code). */
    async loadSave() {
      const r = await saveCall('GET');
      if (r.status === 204) return null;
      const data = new Uint8Array(await r.arrayBuffer());
      return { data, text: () => new TextDecoder().decode(data), rev: Number(r.headers.get('x-save-rev')), at: Number(r.headers.get('x-save-at')) };
    },
    /**
     * Datei ablegen (String oder Uint8Array, höchstens 1 MB). rev: aus loadSave() oder 0, wenn noch keine da ist.
     * Liefert { rev, at }. Wirft 'conflict', wenn inzwischen ein anderes Gerät gespeichert hat: neu laden, zusammenführen, noch einmal.
     */
    async storeSave(data, rev = 0) { return (await saveCall('PUT', data, { 'x-save-rev': String(rev), 'content-type': 'application/octet-stream' })).json(); },
    async deleteSave() { await saveCall('DELETE'); },
  };
  return api;
}
