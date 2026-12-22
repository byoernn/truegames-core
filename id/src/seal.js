// Verschlüsselter Konto-Verweis für Spiele (AES-GCM). Spiele sehen die Konto-ID nie im Klartext,
// sonst könnten zwei Spiele ihre Personen über die gleiche Konto-ID verknüpfen.
import { b64url, fromB64url, utf8, fromUtf8, sha256Bytes, randomBytes } from '../../src/shared/crypto.js';

const cache = new Map();
async function key(secret) {
  if (!cache.has(secret)) cache.set(secret, sha256Bytes(`seal:${secret}`).then((raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])));
  return cache.get(secret);
}
export async function seal(secret, data) {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(secret), utf8(JSON.stringify(data))));
  return `${b64url(iv)}.${b64url(ct)}`;
}
export async function unseal(secret, text) {
  try {
    const [iv, ct] = String(text).split('.');
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(iv) }, await key(secret), fromB64url(ct));
    return JSON.parse(fromUtf8(new Uint8Array(pt)));
  } catch { return null; }
}
