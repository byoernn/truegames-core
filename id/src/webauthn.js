// WebAuthn für Passkeys ohne Bibliothek: CBOR lesen, authData zerlegen, Signaturen prüfen (ES256, RS256).
// Attestation „none“: truegames-id prüft nicht, welches Gerät den Schlüssel hält. Das reicht für Anmeldungen.
import { b64url, fromB64url, sha256Bytes, utf8, fromUtf8, safeEqual } from '../../src/shared/crypto.js';

// ---------- CBOR (RFC 8949), nur was WebAuthn braucht ----------
export function cborDecode(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;
  const uint = (info) => {
    if (info < 24) return info;
    if (info === 24) return view.getUint8(pos++);
    if (info === 25) { const v = view.getUint16(pos); pos += 2; return v; }
    if (info === 26) { const v = view.getUint32(pos); pos += 4; return v; }
    if (info === 27) { const v = Number(view.getBigUint64(pos)); pos += 8; return v; }
    throw new Error('cbor_length');
  };
  const item = () => {
    const first = view.getUint8(pos++);
    const major = first >> 5;
    const info = first & 31;
    switch (major) {
      case 0: return uint(info);
      case 1: return -1 - uint(info);
      case 2: { const n = uint(info); const b = bytes.slice(pos, pos + n); pos += n; return b; }
      case 3: { const n = uint(info); const s = fromUtf8(bytes.slice(pos, pos + n)); pos += n; return s; }
      case 4: { const n = uint(info); const a = []; for (let i = 0; i < n; i++) a.push(item()); return a; }
      case 5: { const n = uint(info); const m = new Map(); for (let i = 0; i < n; i++) { const k = item(); m.set(k, item()); } return m; }
      case 7: if (info === 20) return false; if (info === 21) return true; if (info === 22) return null; throw new Error('cbor_simple');
      default: throw new Error('cbor_type');
    }
  };
  const value = item();
  return { value, length: pos };
}

// ---------- authData ----------
export function parseAuthData(ad) {
  if (ad.length < 37) throw new Error('auth_data');
  const flags = ad[32];
  const out = {
    rpIdHash: ad.slice(0, 32),
    up: !!(flags & 1),
    uv: !!(flags & 4),
    signCount: new DataView(ad.buffer, ad.byteOffset + 33, 4).getUint32(0),
  };
  if (flags & 64) {
    const idLen = (ad[53] << 8) | ad[54];
    out.credId = ad.slice(55, 55 + idLen);
    const { value } = cborDecode(ad.slice(55 + idLen));
    out.cose = value;
  }
  return out;
}

// COSE-Schlüssel → JWK und Algorithmus
export function coseToJwk(cose) {
  const kty = cose.get(1);
  const alg = cose.get(3);
  if (kty === 2 && alg === -7 && cose.get(-1) === 1) return { alg: -7, jwk: { kty: 'EC', crv: 'P-256', x: b64url(cose.get(-2)), y: b64url(cose.get(-3)) } };
  if (kty === 3 && alg === -257) return { alg: -257, jwk: { kty: 'RSA', n: b64url(cose.get(-1)), e: b64url(cose.get(-2)) } };
  throw new Error('unsupported_alg');
}

// ES256-Signaturen kommen als DER; Web Crypto will r||s mit je 32 Byte.
export function derToRaw(der) {
  let p = 2;
  if (der[0] !== 0x30) throw new Error('der');
  if (der[1] & 0x80) p = 2 + (der[1] & 0x7f);
  const read = () => {
    if (der[p++] !== 0x02) throw new Error('der');
    const len = der[p++];
    let v = der.slice(p, p + len);
    p += len;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    const out = new Uint8Array(32);
    out.set(v, 32 - v.length);
    return out;
  };
  const r = read();
  const s = read();
  const raw = new Uint8Array(64);
  raw.set(r, 0);
  raw.set(s, 32);
  return raw;
}

async function verifySig(alg, jwk, sig, data) {
  if (alg === -7) {
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRaw(sig), data);
  }
  if (alg === -257) {
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, data);
  }
  return false;
}

function checkClientData(clientDataJSON, { type, challenge, origin }) {
  const cd = JSON.parse(fromUtf8(clientDataJSON));
  if (cd.type !== type) throw new Error('bad_type');
  if (!safeEqual(cd.challenge, challenge)) throw new Error('bad_challenge');
  if (cd.origin !== origin) throw new Error('bad_origin');
}

/**
 * Registrierung prüfen. response: { clientDataJSON, attestationObject } als base64url.
 * Liefert { credId, alg, jwk, signCount }.
 */
export async function verifyRegistration(response, { challenge, origin, rpId }) {
  const clientData = fromB64url(response.clientDataJSON);
  checkClientData(clientData, { type: 'webauthn.create', challenge, origin });
  const att = cborDecode(fromB64url(response.attestationObject)).value;
  const ad = parseAuthData(att.get('authData'));
  if (!safeEqual(b64url(ad.rpIdHash), b64url(await sha256Bytes(rpId)))) throw new Error('bad_rp');
  if (!ad.up) throw new Error('no_user_presence');
  if (!ad.credId || !ad.cose) throw new Error('no_credential');
  const { alg, jwk } = coseToJwk(ad.cose);
  return { credId: b64url(ad.credId), alg, jwk, signCount: ad.signCount };
}

/**
 * Anmeldung prüfen. response: { clientDataJSON, authenticatorData, signature, userHandle } als base64url.
 * cred: gespeicherter Schlüssel { alg, jwk, signCount }. Liefert den neuen signCount.
 */
export async function verifyAssertion(response, cred, { challenge, origin, rpId }) {
  const clientData = fromB64url(response.clientDataJSON);
  checkClientData(clientData, { type: 'webauthn.get', challenge, origin });
  const adBytes = fromB64url(response.authenticatorData);
  const ad = parseAuthData(adBytes);
  if (!safeEqual(b64url(ad.rpIdHash), b64url(await sha256Bytes(rpId)))) throw new Error('bad_rp');
  if (!ad.up) throw new Error('no_user_presence');
  const hash = await sha256Bytes(clientData);
  const data = new Uint8Array(adBytes.length + hash.length);
  data.set(adBytes, 0);
  data.set(hash, adBytes.length);
  if (!(await verifySig(cred.alg, cred.jwk, fromB64url(response.signature), data))) throw new Error('bad_signature');
  // Zähler: Passkeys melden oft 0. Nur wenn beide > 0 sind, muss er steigen.
  if (ad.signCount > 0 && cred.signCount > 0 && ad.signCount <= cred.signCount) throw new Error('cloned_key');
  return ad.signCount;
}

export { utf8 };
