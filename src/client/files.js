// Dateien speichern und öffnen, im Browser und in der TrueGames-App (Android-WebView).
// Die WebView lädt Blob-Links nicht herunter. Darum übergibt saveFile die Datei an die App,
// wenn window.TrueGames die Version 2 meldet (docs/architektur.md, E23).

/** Größte Datei, die saveFile an die App übergibt (Bytes nach Dekodierung, Grenze der App). */
export const FILE_LIMIT = 5 * 1000 * 1000;
/** MIME-Typen, die die App annimmt. Andere Typen gehen als application/octet-stream. */
export const APP_MIMES = ['application/json', 'text/plain', 'application/octet-stream'];
/** So lange wartet saveFile auf die Antwort der App, danach gilt 'sent'. */
export const FILE_REPLY_MS = 10 * 60 * 1000;

/** Objekt der App, wenn es saveFile kann (apiVersion >= 2), sonst null. */
export function appBridge(win = globalThis) {
  const tg = win?.TrueGames;
  return tg && tg.apiVersion >= 2 && typeof tg.postMessage === 'function' ? tg : null;
}

/** Dateiname nur aus A-Z, a-z, 0-9, Punkt, Unterstrich, Leerzeichen und Bindestrich, höchstens 100 Zeichen, ohne führenden Punkt. */
export function safeName(name) {
  const s = String(name || 'datei').replace(/[^A-Za-z0-9._ -]+/g, '-').replace(/^[.\s]+/, '').trim();
  return (s || 'datei').slice(0, 100);
}

function toBase64(bytes, win) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return (win.btoa || globalThis.btoa)(bin);
}

let seq = 0;
const pending = new Map();
let listening = null;

function listen(tg) {
  if (listening === tg) return;
  listening = tg;
  const handle = (event) => {
    let msg;
    try { msg = typeof event?.data === 'string' ? JSON.parse(event.data) : event?.data; } catch { return; }
    if (!msg || msg.type !== 'saveFileResult' || !pending.has(msg.id)) return;
    const p = pending.get(msg.id); pending.delete(msg.id);
    // Vertrag: { ok, error }. Zusätzlich angenommen: { result: 'saved' | 'shared' | 'cancelled' | 'error' }
    const r = typeof msg.result === 'string' ? msg.result : msg.ok === true ? 'saved' : msg.error;
    p.done(['saved', 'shared', 'cancelled', 'busy'].includes(r) ? r : 'error');
  };
  if (typeof tg.addEventListener === 'function') tg.addEventListener('message', handle);
  else { const prev = tg.onmessage; tg.onmessage = (e) => { handle(e); if (typeof prev === 'function') prev(e); }; }
}

/**
 * Speichert eine Datei.
 * data: String (Text) oder Uint8Array/ArrayBuffer (binär).
 * Ergebnis: 'saved' | 'cancelled' | 'busy' | 'error' (App), 'sent' (App ohne Antwort nach 10 Minuten),
 * 'download' (Browser), 'too_large' (über 5 MB in der App).
 */
export function saveFile({ name, mime = 'application/octet-stream', data }, { win = globalThis, timers = globalThis } = {}) {
  const file = safeName(name);
  const tg = appBridge(win);
  if (tg) {
    const binary = typeof data !== 'string';
    const bytes = binary ? (data instanceof Uint8Array ? data : new Uint8Array(data)) : null;
    const size = binary ? bytes.length : new TextEncoder().encode(data).length;
    if (size > FILE_LIMIT) return Promise.resolve('too_large');
    const payload = binary ? toBase64(bytes, win) : data;
    const type = APP_MIMES.includes(mime) ? mime : 'application/octet-stream';
    const id = `f${Date.now().toString(36)}${(++seq).toString(36)}`;
    listen(tg);
    return new Promise((resolve) => {
      const timer = timers.setTimeout?.(() => { if (pending.delete(id)) resolve('sent'); }, FILE_REPLY_MS);
      pending.set(id, { done: (r) => { timers.clearTimeout?.(timer); resolve(r); } });
      try {
        tg.postMessage(JSON.stringify({ type: 'saveFile', id, name: file, mime: type, encoding: binary ? 'base64' : 'utf8', data: payload }));
      } catch {
        pending.delete(id); timers.clearTimeout?.(timer); resolve('error');
      }
    });
  }
  // Browser: Blob-Download
  const doc = win.document;
  if (!doc || typeof win.Blob === 'undefined') return Promise.resolve('error');
  const blob = new win.Blob([data], { type: mime });
  const a = doc.createElement('a');
  a.href = win.URL.createObjectURL(blob);
  a.download = file;
  doc.body.appendChild(a); a.click(); a.remove();
  timers.setTimeout?.(() => win.URL.revokeObjectURL(a.href), 5000);
  return Promise.resolve('download');
}

/**
 * Öffnet eine Datei über die Dateiauswahl (input type=file).
 * In der App braucht das onShowFileChooser im WebChromeClient.
 * Ergebnis: { name, type, size, data } mit data als String (as='text') oder Uint8Array (as='bytes'); null bei Abbruch.
 */
export function openFile({ accept = '', as = 'text' } = {}, { win = globalThis } = {}) {
  const doc = win.document;
  if (!doc) return Promise.resolve(null);
  return new Promise((resolve) => {
    const input = doc.createElement('input');
    input.type = 'file';
    if (accept) input.accept = accept;
    input.style.display = 'none';
    let settled = false;
    const finish = (v) => { if (settled) return; settled = true; input.remove(); resolve(v); };
    input.addEventListener('change', async () => {
      const f = input.files && input.files[0];
      if (!f) return finish(null);
      try {
        const data = as === 'bytes' ? new Uint8Array(await f.arrayBuffer()) : await f.text();
        finish({ name: f.name, type: f.type, size: f.size, data });
      } catch { finish(null); }
    });
    // Abbruch: neuere Browser melden 'cancel'
    input.addEventListener('cancel', () => finish(null));
    doc.body.appendChild(input);
    input.click();
  });
}
