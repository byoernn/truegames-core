// Kleine Krypto-Bausteine auf Web Crypto (Browser, Node, Workers). Keine Abhängigkeiten.
const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromB64url(text) {
  const s = atob(String(text).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(text).length + 3) % 4));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export const utf8 = (s) => enc.encode(s);
export const fromUtf8 = (b) => dec.decode(b);

export function randomBytes(n) { return crypto.getRandomValues(new Uint8Array(n)); }
export function randomId(n = 16) { return b64url(randomBytes(n)); }

export async function sha256Bytes(data) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? enc.encode(data) : data));
}

const keyCache = new Map();
async function hmacKey(secret) {
  if (!keyCache.has(secret)) keyCache.set(secret, crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']));
  return keyCache.get(secret);
}
export async function hmac(secret, text) {
  return new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(text)));
}
export async function hmacB64(secret, text) { return b64url(await hmac(secret, text)); }

/** Vergleich in konstanter Zeit. */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Signierter Wert: base64url(JSON).signatur. exp in ms. purpose trennt Verwendungen. */
export async function sign(secret, purpose, data) {
  const body = b64url(enc.encode(JSON.stringify(data)));
  return `${body}.${await hmacB64(secret, `${purpose}.${body}`)}`;
}
export async function verify(secret, purpose, token, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig || !safeEqual(sig, await hmacB64(secret, `${purpose}.${body}`))) return null;
  let data;
  try { data = JSON.parse(dec.decode(fromB64url(body))); } catch { return null; }
  if (!data || (typeof data.exp === 'number' && data.exp < now)) return null;
  return data;
}

/** PKCE S256: challenge = base64url(sha256(verifier)). */
export async function pkceChallenge(verifier) { return b64url(await sha256Bytes(verifier)); }
