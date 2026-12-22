// TOTP nach RFC 6238 (HMAC-SHA1, 30 s, 6 Ziffern), wie es Authenticator-Apps erwarten. Dazu QR-Code als SVG.
import qrcode from './vendor/qrcode.js';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const TOTP_STEP_S = 30;

export function b32encode(bytes) {
  let bits = 0; let value = 0; let out = '';
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function b32decode(text) {
  const clean = String(text).toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0; let value = 0; const out = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('bad_base32');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}

export function newTotpSecret() { return b32encode(crypto.getRandomValues(new Uint8Array(20))); }

/** Code für einen Zeitschritt (HOTP). */
export async function hotp(secretB32, counter, digits = 6) {
  const key = await crypto.subtle.importKey('raw', b32decode(secretB32), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new Uint8Array(8);
  let c = BigInt(counter);
  for (let i = 7; i >= 0; i--) { msg[i] = Number(c & 255n); c >>= 8n; }
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const off = h[h.length - 1] & 15;
  const bin = ((h[off] & 127) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}

export const totpStep = (now = Date.now()) => Math.floor(now / 1000 / TOTP_STEP_S);

/**
 * Prüft einen Code mit ±1 Zeitschritt Toleranz. Liefert den Zeitschritt oder null.
 * Schritte bis einschließlich lastStep sind verbraucht (kein zweites Einlösen).
 */
export async function verifyTotp(secretB32, code, { now = Date.now(), lastStep = 0 } = {}) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const step = totpStep(now);
  for (const s of [step, step - 1, step + 1]) {
    if (s <= lastStep) continue;
    if ((await hotp(secretB32, s)) === c) return s;
  }
  return null;
}

/** otpauth-URI für Authenticator-Apps. label: kurzer Name des Kontos. */
export function otpauthUri(secretB32, label = 'Konto') {
  const l = encodeURIComponent(`TrueGames:${label}`);
  return `otpauth://totp/${l}?secret=${secretB32}&issuer=TrueGames&algorithm=SHA1&digits=6&period=${TOTP_STEP_S}`;
}

/** QR-Code als SVG-Markup (ohne Skript, ohne fremden Host; erlaubt unter der CSP der Seiten). */
export function qrSvg(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const pad = 4; const size = n + pad * 2;
  let path = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) path += `M${c + pad} ${r + pad}h1v1h-1z`;
  return `<svg class="qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="QR-Code"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
