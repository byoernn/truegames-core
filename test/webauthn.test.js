import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyRegistration, verifyAssertion } from '../id/src/webauthn.js';
import { softAuthenticator } from './helpers/authenticator.js';

const rp = { rpId: 'truegames-id.example', origin: 'https://truegames-id.example' };

test('Passkey: registrieren und anmelden, Fälschungen scheitern', async () => {
  const a = await softAuthenticator(rp);
  const reg = await a.create({ challenge: 'c1', userId: 'acc1' });
  const cred = await verifyRegistration(reg.response, { ...rp, challenge: 'c1' });
  assert.equal(cred.credId, a.credId);
  assert.equal(cred.alg, -7);
  const as = await a.get({ challenge: 'c2' });
  const count = await verifyAssertion(as.response, cred, { ...rp, challenge: 'c2' });
  assert.equal(count, 1);
  await assert.rejects(verifyAssertion(as.response, cred, { ...rp, challenge: 'c3' }), /bad_challenge/);
  await assert.rejects(verifyAssertion((await a.get({ challenge: 'c4', origin: 'https://evil.example' })).response, cred, { ...rp, challenge: 'c4' }), /bad_origin/);
  const other = await softAuthenticator(rp);
  const forged = await other.get({ challenge: 'c5' });
  await assert.rejects(verifyAssertion(forged.response, cred, { ...rp, challenge: 'c5' }), /bad_signature/);
  // Wiederholter Zähler bei Zählern > 0
  const again = await a.get({ challenge: 'c6' });
  await assert.rejects(verifyAssertion(again.response, { ...cred, signCount: 99 }, { ...rp, challenge: 'c6' }), /cloned_key/);
  await assert.rejects(verifyRegistration(reg.response, { ...rp, rpId: 'other.example', challenge: 'c1' }), /bad_rp/);
});
