// Dateien: saveFile (App ab apiVersion 2, sonst Blob-Download), openFile, Diagnose-Export.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveFile, openFile, appBridge, safeName, FILE_LIMIT } from '../src/client/files.js';
import { createDiag } from '../src/client/diag.js';

function fakeDoc() {
  const doc = { clicked: [], body: { appendChild() {} } };
  doc.createElement = (tag) => {
    const el = { tag, style: {}, listeners: {}, remove() {}, addEventListener(t, f) { this.listeners[t] = f; } };
    el.click = () => doc.clicked.push(el);
    return el;
  };
  return doc;
}
function browserWin() {
  return { document: fakeDoc(), Blob: class { constructor(parts, o) { this.parts = parts; this.type = o.type; } }, URL: { createObjectURL: (b) => { browserWin.last = b; return 'blob:x'; }, revokeObjectURL() {} } };
}
function appWin(reply) {
  const listeners = []; const sent = [];
  const tg = {
    apiVersion: 2,
    postMessage(m) { const msg = JSON.parse(m); sent.push(msg); if (reply) queueMicrotask(() => listeners.forEach((f) => f({ data: JSON.stringify(reply === 'saved' ? { type: 'saveFileResult', id: msg.id, ok: true } : { type: 'saveFileResult', id: msg.id, ok: false, error: reply }) }))); },
    addEventListener(t, f) { if (t === 'message') listeners.push(f); },
  };
  return { win: { TrueGames: tg, btoa: globalThis.btoa }, sent };
}
const timers = { setTimeout: () => 0, clearTimeout() {} };

test('safeName: ohne Pfad und Sonderzeichen', () => {
  assert.equal(safeName('../a/b:c?.json'), '-a-b-c-.json');
  assert.equal(safeName('Sicherung März.json'), 'Sicherung M-rz.json');
  assert.equal(safeName('.versteckt'), 'versteckt');
  assert.equal(safeName(''), 'datei');
  assert.equal(safeName('x'.repeat(200)).length, 100);
});

test('appBridge: erst ab apiVersion 2', () => {
  assert.equal(appBridge({ TrueGames: { apiVersion: 1, postMessage() {} } }), null);
  assert.ok(appBridge({ TrueGames: { apiVersion: 2, postMessage() {} } }));
  assert.equal(appBridge({}), null);
});

test('saveFile im Browser: Blob-Download mit Namen und Typ', async () => {
  const win = browserWin();
  assert.equal(await saveFile({ name: 'sicherung.json', mime: 'application/json', data: '{"a":1}' }, { win, timers }), 'download');
  const a = win.document.clicked[0];
  assert.equal(a.download, 'sicherung.json');
  assert.equal(browserWin.last.type, 'application/json');
});

test('saveFile in der App: Nachricht saveFile und Antwort der App', async () => {
  const { win, sent } = appWin('saved');
  assert.equal(await saveFile({ name: 'export.json', mime: 'application/json', data: '{"a":1}' }, { win, timers }), 'saved');
  assert.deepEqual({ ...sent[0], id: 'x' }, { type: 'saveFile', id: 'x', name: 'export.json', mime: 'application/json', encoding: 'utf8', data: '{"a":1}' });
  const b = appWin('cancelled');
  assert.equal(await saveFile({ name: 'bild.png', mime: 'image/png', data: new Uint8Array([1, 2, 255]) }, { win: b.win, timers }), 'cancelled');
  assert.equal(b.sent[0].encoding, 'base64');
  assert.equal(b.sent[0].data, 'AQL/');
  assert.equal(b.sent[0].mime, 'application/octet-stream');
  assert.equal(await saveFile({ name: 'x', data: 'a' }, { win: appWin('busy').win, timers }), 'busy');
  assert.equal(await saveFile({ name: 'x', data: 'a' }, { win: appWin('write_failed').win, timers }), 'error');
  // Antwort mit result statt ok wird auch verstanden
  const alt = appWin(null); let id;
  const handlers = []; alt.win.TrueGames.addEventListener = (t, f) => handlers.push(f);
  alt.win.TrueGames.postMessage = (m) => { id = JSON.parse(m).id; queueMicrotask(() => handlers.forEach((f) => f({ data: JSON.stringify({ type: 'saveFileResult', id, result: 'cancelled' }) }))); };
  assert.equal(await saveFile({ name: 'x', data: 'a' }, { win: alt.win, timers }), 'cancelled');
});

test('saveFile in der App: zu groß, Fehler beim Senden, ohne Antwort', async () => {
  const { win } = appWin(null);
  assert.equal(await saveFile({ name: 'x', data: 'a'.repeat(FILE_LIMIT + 1) }, { win, timers }), 'too_large');
  const broken = { TrueGames: { apiVersion: 2, postMessage() { throw new Error('x'); }, addEventListener() {} } };
  assert.equal(await saveFile({ name: 'x', data: 'a' }, { win: broken, timers }), 'error');
  let fire;
  const r = saveFile({ name: 'x', data: 'a' }, { win, timers: { setTimeout: (f) => { fire = f; return 1; }, clearTimeout() {} } });
  fire();
  assert.equal(await r, 'sent');
});

test('openFile: Text aus der Dateiauswahl, Abbruch gibt null', async () => {
  const win = { document: fakeDoc() };
  const p = openFile({ accept: '.json' }, { win });
  const input = win.document.clicked[0];
  assert.equal(input.type, 'file'); assert.equal(input.accept, '.json');
  input.files = [{ name: 'a.json', type: 'application/json', size: 7, text: async () => '{"a":1}' }];
  await input.listeners.change();
  assert.deepEqual(await p, { name: 'a.json', type: 'application/json', size: 7, data: '{"a":1}' });
  const q = openFile({}, { win });
  win.document.clicked[1].listeners.cancel();
  assert.equal(await q, null);
});

test('createDiag.exportFile: ab App-Version 2 als Datei über saveFile', () => {
  const { win, sent } = appWin('saved');
  const mem = new Map(); const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  win.addEventListener = () => {}; win.removeEventListener = () => {};
  const diag = createDiag({ service: 'kaesekaestchen', version: '0.8.0', endpoint: null, storage, win, timers });
  diag.start(); diag.log('WARN', 'x', 'y');
  assert.equal(diag.exportFile(), 'file');
  const msg = sent.find((m) => m.type === 'saveFile');
  assert.match(msg.name, /^truegames-diag-kaesekaestchen-[A-Z0-9]{10}\.json$/);
  assert.equal(JSON.parse(msg.data).resourceLogs.length, 1);
});
