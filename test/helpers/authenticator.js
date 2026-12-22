// Software-Authenticator für Tests: erzeugt Passkey-Antworten wie ein Browser (ES256, Attestation „none“).
import { b64url, sha256Bytes, utf8, randomBytes } from '../../src/shared/crypto.js';

function cborEncode(v) {
  const out = [];
  const head = (major, n) => {
    if (n < 24) out.push((major << 5) | n);
    else if (n < 256) out.push((major << 5) | 24, n);
    else out.push((major << 5) | 25, n >> 8, n & 255);
  };
  const enc = (x) => {
    if (typeof x === 'number') { if (x >= 0) head(0, x); else head(1, -1 - x); }
    else if (typeof x === 'string') { const b = utf8(x); head(3, b.length); out.push(...b); }
    else if (x instanceof Uint8Array) { head(2, x.length); out.push(...x); }
    else if (x instanceof Map) { head(5, x.size); for (const [k, val] of x) { enc(k); enc(val); } }
    else throw new Error('cbor');
  };
  enc(v);
  return new Uint8Array(out);
}

function rawToDer(raw) {
  const part = (b) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    let v = b.slice(i);
    if (v[0] & 0x80) v = new Uint8Array([0, ...v]);
    return [0x02, v.length, ...v];
  };
  const body = [...part(raw.slice(0, 32)), ...part(raw.slice(32))];
  return new Uint8Array([0x30, body.length, ...body]);
}

export async function softAuthenticator({ rpId, origin }) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const credId = randomBytes(16);
  let count = 0;
  let userHandle = null;
  const fromB = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
  const authData = async (withCred) => {
    const rpHash = await sha256Bytes(rpId);
    const flags = 0x01 | 0x04 | (withCred ? 0x40 : 0);
    const cnt = [0, 0, 0, count];
    if (!withCred) return new Uint8Array([...rpHash, flags, ...cnt]);
    const cose = cborEncode(new Map([[1, 2], [3, -7], [-1, 1], [-2, fromB(jwk.x)], [-3, fromB(jwk.y)]]));
    return new Uint8Array([...rpHash, flags, ...cnt, ...new Uint8Array(16), 0, credId.length, ...credId, ...cose]);
  };
  const clientData = (type, challenge, o = origin) => utf8(JSON.stringify({ type, challenge, origin: o }));
  return {
    credId: b64url(credId),
    async create({ challenge, userId }) {
      userHandle = userId;
      const ad = await authData(true);
      const att = cborEncode(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', ad]]));
      return { id: b64url(credId), response: { clientDataJSON: b64url(clientData('webauthn.create', challenge)), attestationObject: b64url(att) } };
    },
    async get({ challenge, origin: o }) {
      count++;
      const ad = await authData(false);
      const cd = clientData('webauthn.get', challenge, o);
      const data = new Uint8Array([...ad, ...(await sha256Bytes(cd))]);
      const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, data));
      return { id: b64url(credId), response: { clientDataJSON: b64url(cd), authenticatorData: b64url(ad), signature: b64url(rawToDer(raw)), userHandle } };
    },
  };
}
