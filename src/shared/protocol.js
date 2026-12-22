// Protokoll zwischen Gerät und GameRoom (docs/architektur.md, Kapitel 8.3).
export const PROTOCOL = 1;
export const MAX_MESSAGE = 2048;
export const REACTIONS = 8;

// Erlaubte Nachrichten Gerät → Server und ihre Pflichtfelder (i = ganze Zahl, s = Text, o = beliebig).
const CLIENT = {
  hello: {},
  join: { seat: 'i', name: 's' },
  claim: { seat: 'i', seatKey: 's' },
  leave: { seat: 'i' },
  kick: { seat: 'i' },
  rename: { seat: 'i', name: 's' },
  resetName: { seat: 'i' },
  start: {},
  move: { seq: 'i', seat: 'i', move: 'o' },
  undo: { seat: 'i' },
  resign: { seat: 'i' },
  markResigned: { seat: 'i' },
  react: { seat: 'i', id: 'i' },
  deleteGame: {},
  rematch: { code: 's' },
  ping: {},
};

/** Nachricht prüfen. Liefert das Objekt oder { error }. */
export function parseClientMessage(raw) {
  if (typeof raw !== 'string') return { error: 'invalid' };
  if (raw.length > MAX_MESSAGE) return { error: 'too_large' };
  let msg;
  try { msg = JSON.parse(raw); } catch { return { error: 'invalid' }; }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return { error: 'invalid' };
  if (msg.t === 'input' || msg.t === 'sync') return { error: 'unsupported' };
  const spec = CLIENT[msg.t];
  if (!spec) return { error: 'unsupported' };
  for (const [k, type] of Object.entries(spec)) {
    const v = msg[k];
    if (type === 'i' && (!Number.isInteger(v) || v < 0 || v > 1e9)) return { error: 'invalid' };
    if (type === 's' && typeof v !== 'string') return { error: 'invalid' };
    if (type === 'o' && (v === null || typeof v !== 'object')) return { error: 'invalid' };
  }
  if (msg.token !== undefined && (typeof msg.token !== 'string' || msg.token.length > 1024)) return { error: 'invalid' };
  if (msg.seatKey !== undefined && typeof msg.seatKey !== 'string') return { error: 'invalid' };
  if (msg.t === 'hello' && msg.seatKeys !== undefined && (!Array.isArray(msg.seatKeys) || msg.seatKeys.length > 16 || msg.seatKeys.some((k) => typeof k !== 'string' || k.length > 64))) {
    return { error: 'invalid' };
  }
  return msg;
}

/** Partie-Code: 6 Zeichen aus 31 (ohne 0, O, 1, I, L). */
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function randomCode(rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) {
  let c = '';
  for (let i = 0; i < 6; i++) c += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return c;
}
export function isCode(s) {
  return typeof s === 'string' && s.length === 6 && [...s].every((ch) => CODE_ALPHABET.includes(ch));
}

/** Sitz-Schlüssel: 128 Bit Zufall als Hex. */
export function newSeatKey() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 als Hex (Web Crypto, läuft im Browser, in Node und in Workers). */
export async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
