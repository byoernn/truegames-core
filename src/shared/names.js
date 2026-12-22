// Namensprüfung, gleich auf Gerät und Server. Namen sind frei eintippbar (1 bis 16 Zeichen).
// Die Sperrliste ist bewusst klein und wächst mit dem Betrieb; der Server prüft immer selbst.
export const MAX_NAME = 16;

const BLOCKED = ['admin', 'moderator', 'truegames', 'system', 'hitler', 'nazi'];

/** Für den Vergleich: klein, ohne Akzente, Ziffern wie Buchstaben (0→o, 1→i, 3→e, 4→a, 5→s, 7→t). */
export function foldName(s) {
  return String(s)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[013457@$]/g, (c) => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' })[c])
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Name bereinigen und prüfen. Liefert { name } oder { error: 'bad_name' }. */
export function checkName(raw) {
  const name = String(raw ?? '')
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  const len = [...name].length;
  if (len < 1 || len > MAX_NAME) return { error: 'bad_name' };
  const folded = foldName(name);
  if (folded.length === 0) return { error: 'bad_name' };
  if (BLOCKED.some((w) => folded.includes(w))) return { error: 'bad_name' };
  return { name };
}

/** Sind zwei Namen in einer Partie zu ähnlich? */
export function sameName(a, b) {
  return foldName(a) === foldName(b);
}
