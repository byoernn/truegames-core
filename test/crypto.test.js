import { test } from 'node:test';
import assert from 'node:assert/strict';
import { b64url, fromB64url, sign, verify, pkceChallenge, safeEqual } from '../src/shared/crypto.js';

test('base64url hin und zurück', () => {
  const b = new Uint8Array([0, 255, 62, 63, 1, 2, 3]);
  assert.deepEqual([...fromB64url(b64url(b))], [...b]);
});
test('Signierte Werte: Zweck, Ablauf, Fälschung', async () => {
  const t = await sign('s', 'session', { pid: 'p1', exp: Date.now() + 1000 });
  assert.equal((await verify('s', 'session', t)).pid, 'p1');
  assert.equal(await verify('s', 'flow', t), null);
  assert.equal(await verify('x', 'session', t), null);
  assert.equal(await verify('s', 'session', t, Date.now() + 5000), null);
  assert.equal(await verify('s', 'session', t.slice(0, -2) + 'AA'), null);
});
test('PKCE nach RFC 7636, Anhang B', async () => {
  assert.equal(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  assert.ok(safeEqual('abc', 'abc') && !safeEqual('abc', 'abd'));
});
