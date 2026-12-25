// Fingerabdrücke für den Service Worker (docs/versionen.md, „Update nur mit passenden Dateien“). Ohne Abhängigkeiten.
//   node tools/sw-hashes.mjs [sw.js]                schreibt HASHES neu, immer als letzter Schritt vor Commit oder Deploy
//   node tools/sw-hashes.mjs --check [sw.js]        prüft HASHES, für release:check
//   node tools/sw-hashes.mjs --live URL [sw.js]     vergleicht die Live-Adresse mit HASHES, nach dem Deploy
// Ohne Pfad gilt public/sw.js, sonst sw.js. Erzeugt ein Build die Dateien, nenne die gebaute Datei, zum Beispiel dist/sw.js.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BLOCK = /const HASHES = \{[^}]*\};/;
export const hash = (data) => createHash('sha256').update(data).digest('hex').slice(0, 16);

/** Dateien aus "const FILES = [ … ];" in sw.js */
export function files(sw) {
  const list = sw.match(/const FILES = \[([\s\S]*?)\];/)?.[1];
  if (list === undefined) throw new Error('"const FILES = [ … ];" fehlt');
  const names = [...list.replace(/^\s*\/\/.*$/gm, '').matchAll(/'([^']+)'|"([^"]+)"/g)].map((m) => m[1] ?? m[2]);
  if (!names.length) throw new Error('FILES ist leer. Nutze die gebaute Datei, zum Beispiel dist/sw.js');
  return names;
}

/** sw.js mit aktuellen Fingerabdrücken. read(name) liefert den Inhalt einer Datei. */
export function stamp(sw, read) {
  if (!BLOCK.test(sw)) throw new Error('"const HASHES = {};" fehlt (Vorlage: templates/sw.js)');
  const lines = files(sw).map((f) => `  ${JSON.stringify(f)}: '${hash(read(f === './' ? 'index.html' : f))}'`);
  return sw.replace(BLOCK, () => `const HASHES = {\n${lines.join(',\n')}\n};`);
}

/** Dateien, die unter der Adresse base nicht zu HASHES passen */
export async function compareLive(sw, base, load = fetch) {
  const wanted = JSON.parse(sw.match(BLOCK)[0].slice('const HASHES = '.length, -1).replace(/'/g, '"'));
  const bad = [], todo = files(sw);
  const next = async () => {
    for (let f; (f = todo.shift()) !== undefined;) {
      const res = await load(new URL(f, base), { cache: 'no-store' }).catch(() => null);
      if (!res?.ok || hash(Buffer.from(await res.arrayBuffer())) !== wanted[f]) bad.push(f);
    }
  };
  await Promise.all(Array.from({ length: 8 }, next));
  return bad.sort();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), mode = args[0]?.startsWith('--') ? args.shift() : '';
  const fail = (m) => { console.error(`sw-hashes: ${m}`); process.exit(1); };
  if (!['', '--check', '--live'].includes(mode)) fail(`unbekannt: ${mode}`);
  const base = mode === '--live' ? args.shift() : '';
  if (mode === '--live' && !/^https?:\/\//.test(base ?? '')) fail('--live braucht eine Adresse');
  const path = args[0] ?? (existsSync('public/sw.js') ? 'public/sw.js' : 'sw.js');
  try {
    const old = readFileSync(path, 'utf8'), now = stamp(old, (f) => readFileSync(join(dirname(path), f)));
    if (mode && old !== now) fail(`${path}: Fingerabdrücke sind veraltet. Führe "node tools/sw-hashes.mjs ${path}" aus`);
    if (mode === '--live') {
      const bad = await compareLive(now, base.replace(/\/?$/, '/'));
      if (bad.length) fail(`${bad.length} Dateien weichen live ab: ${bad.join(', ')}`);
    }
    if (!mode) writeFileSync(path, now);
    console.log(`sw-hashes: ${path}, ${files(now).length} Dateien ok`);
  } catch (e) { fail(`${path}: ${e.message}`); }
}
