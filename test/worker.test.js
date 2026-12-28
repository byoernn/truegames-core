// Test der Worker-Routen ohne workerd: unerwartete Fehler stehen mit Ursache im Protokoll, nie in der Antwort.
import test from 'node:test';
import assert from 'node:assert/strict';
import plugin from '../examples/zahlenraten/plugin.js';
import { createGameWorker } from '../src/server/worker.js';

const ns = (stub) => ({ idFromName: (n) => n, get: () => stub });
const gate = { hit: async () => true, count: async () => {} };
const post = (body) => new Request('https://spiel.test/api/v1/games?geheim=1', { method: 'POST', body, headers: { authorization: 'Bearer geheim' } });
const call = (t, request, room) => {
  const log = t.mock.method(console, 'error', () => {});
  return createGameWorker({ plugin }).fetch(request, { GATE: ns(gate), ROOM: ns(room) }).then(async (r) => ({ status: r.status, body: await r.json(), log: log.mock.calls.map((c) => c.arguments) }));
};

test('Unerwarteter Fehler: server_error für das Gerät, Ursache mit Aufrufstelle im Protokoll', async (t) => {
  const r = await call(t, post('{}'), { fetch: async () => { throw new TypeError('kaputt'); } });
  assert.equal(r.status, 500);
  assert.deepEqual(r.body, { error: 'server_error' });
  assert.equal(r.log.length, 1);
  assert.equal(r.log[0][0], 'server_error');
  assert.match(r.log[0][1], /TypeError: kaputt[\s\S]*worker\.test\.js/);
  assert.doesNotMatch(JSON.stringify(r.log), /geheim/); // weder Adresse noch Kopfzeilen
});

test('Ausnahme ohne Error-Objekt steht auch im Protokoll', async (t) => {
  for (const cause of ['text', undefined]) {
    const r = await call(t, post('{}'), { fetch: () => Promise.reject(cause) });
    assert.deepEqual(r.body, { error: 'server_error' });
    assert.deepEqual(r.log, [['server_error', cause]]);
    t.mock.restoreAll();
  }
});

test('Kein freier Code: server_error mit Grund im Protokoll', async (t) => {
  const r = await call(t, post('{}'), { fetch: async () => Response.json({ error: 'code_taken' }, { status: 400 }) });
  assert.equal(r.status, 500);
  assert.deepEqual(r.body, { error: 'server_error' });
  assert.deepEqual(r.log, [['server_error', 'code_taken']]);
});

test('Anfrage ohne Objekt ist eine Ablehnung und füllt das Protokoll nicht', async (t) => {
  for (const body of ['null', '5', '"x"', '[]', '', '{']) {
    const r = await call(t, post(body), { fetch: async () => { throw new Error('nicht erreicht'); } });
    assert.deepEqual([r.status, r.body, r.log], [400, { error: 'invalid' }, []], body);
    t.mock.restoreAll();
  }
});
