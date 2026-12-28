// Service Worker: Offline-Betrieb. Vorlage aus truegames-core (docs/versionen.md, „Update nur mit passenden Dateien“).
const PREFIX = 'spiel-';
// './' statt 'index.html': Cloudflare leitet /index.html auf / um.
const FILES = [
  './'
];
// Fingerabdrücke (SHA-256, gekürzt), erzeugt mit tools/sw-hashes.mjs
const HASHES = {};
// Muss nach HASHES stehen. Die Fingerabdrücke gehören zum Namen: Auch bei gleicher Version bekommt jede Fassung ihren
// eigenen Cache. Sonst überschreibt die Installation die Dateien der laufenden Fassung.
const CACHE = PREFIX + 'v0.1.0' + '-' + Object.values(HASHES).map((x) => x.slice(0, 8)).join('');

// Kurz nach einem Deploy liefert Cloudflare einzelne Dateien noch in der alten Fassung. Darum zählt nur eine Datei mit
// passendem Fingerabdruck. Passt sie nach drei Versuchen nicht, scheitert die Installation, und die bisherige Version bleibt.
// Der Browser versucht es beim nächsten Prüfen auf Updates neu.
async function load(file, tries = 3) {
  // cache: 'reload' umgeht den Browser-Cache
  const res = await fetch(new Request(file, { cache: 'reload' }));
  if (res.ok) {
    const sum = await crypto.subtle.digest('SHA-256', await res.clone().arrayBuffer());
    const hex = [...new Uint8Array(sum)].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (HASHES[file] && hex.startsWith(HASHES[file])) return res;
  }
  if (tries <= 1) throw new Error('Falsche Fassung: ' + file);
  await new Promise((r) => setTimeout(r, 1500));
  return load(file, tries - 1);
}

// Erst alle Dateien prüfen, dann speichern
self.addEventListener('install', (e) => {
  e.waitUntil(Promise.all(FILES.map(async (f) => [f, await load(f)]))
    .then((list) => caches.open(CACHE).then((c) => Promise.all(list.map(([f, res]) => c.put(f, res))))));
});

// Die Seite schickt das, wenn die Person „Aktualisieren“ tippt.
self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Immer zuerst der Cache dieser Version, auch für die Seite selbst
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const start = new URL('./', location.href).pathname;
  const page = e.request.mode === 'navigate' && (url.pathname === start || url.pathname === start + 'index.html');
  e.respondWith(caches.open(CACHE)
    .then((c) => c.match(page ? './' : e.request, { ignoreSearch: true }))
    .then((hit) => hit ?? fetch(e.request)));
});
