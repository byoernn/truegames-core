// Zufall mit Startwert. Plugins bekommen Zufall nur über diesen Generator,
// damit jede Partie aus Startwert und Zugliste genau nachspielbar ist.

/** mulberry32: schneller Generator mit 32-Bit-Zustand, liefert Zahlen in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Generator für Schritt `step` einer Partie (0 = setup, n = n-ter Eintrag der Zugliste). */
export function stepRng(seed, step) {
  return mulberry32((seed ^ Math.imul(step + 1, 0x9e3779b1)) >>> 0);
}

/** Neuer Startwert aus dem Zufall der Plattform. */
export function randomSeed() {
  if (globalThis.crypto?.getRandomValues) return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
  return Math.floor(Math.random() * 2 ** 32) >>> 0;
}
