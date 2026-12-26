// Navigation (src/client/navigation.js): Der Verlauf ist nach jedem Schritt genau der Stapel aus Ansichten und Fenstern.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createNavigation } from '../src/client/navigation.js';

const UP = { '#/c': '#/b', '#/d': '#/c' };
const ALL = ['#/', '#/a', '#/b', '#/c', '#/d'];
const parent = (h) => UP[h] || '#/';
const path = (h) => (h === '#/' ? [h] : [...path(parent(h)), h]);
// Eigene Uhr: wait() führt alle wartenden Aufgaben der Reihe nach aus. So hängt der Test nicht von der Last des Rechners ab.
const tasks = [];
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn) => { tasks.push(fn); };
const wait = async () => { await null; await null; while (tasks.length) { tasks.shift()(); await null; await null; } };

/** Verlauf wie im Browser: go() wirkt später und meldet popstate, danach hashchange */
function browser(hash = '') {
  tasks.length = 0;
  const w = new EventTarget();
  const list = [{ hash, state: null }];
  let i = 0;
  const hashOf = (url) => (url.includes('#') ? url.slice(url.indexOf('#')) : '');
  const observers = [];
  const env = {
    location: { pathname: '/', search: '', get hash() { return list[i].hash; } },
    history: {
      get state() { return list[i].state; },
      pushState(state, _, url) { list.splice(++i, Infinity, { state, hash: hashOf(url) }); },
      replaceState(state, _, url) { list[i] = { state, hash: hashOf(url) }; },
      go(n) { setTimeout(() => {
        const old = list[i].hash;
        i += n;
        assert.ok(i >= 0, 'verlässt nie die Seite');
        w.dispatchEvent(new Event('popstate'));
        if (old !== list[i].hash) w.dispatchEvent(new Event('hashchange'));
      }); },
    },
    document: new EventTarget(),
    HashChangeEvent: Event,
    MutationObserver: class { constructor(fn) { this.fn = fn; } observe() { observers.push(this.fn); } },
    addEventListener: (...a) => w.addEventListener(...a),
    dispatchEvent: (e) => w.dispatchEvent(e),
  };
  for (const [k, value] of Object.entries(env)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  return { stack: () => list.slice(0, i + 1).map((e) => e.hash), mutate: () => observers.forEach((f) => f()) };
}

test('Labor → Menü → Partie → Menü: Der Verlauf ist im Menü leer', async () => {
  const b = browser();
  const nav = createNavigation();
  for (const h of ['#/labor', '#/', '#/spiel', '#/']) { nav.go(h); await wait(); }
  assert.deepEqual(b.stack(), ['#/']);
});

test('Direktlink bekommt das Menü und die Ebenen dazwischen darunter, ein Kreis in parent endet im Menü', async () => {
  const b = browser('#/d');
  createNavigation({ parent });
  await wait();
  assert.deepEqual(b.stack(), ['#/', '#/b', '#/c', '#/d']);
  const c = browser('#/x');
  createNavigation({ parent: () => '#/x' });
  await wait();
  assert.deepEqual(c.stack(), ['#/', '#/x']);
});

test('Fenster: Zurück schließt nur das oberste, dann die Ansicht', async () => {
  const b = browser('#/a');
  const nav = createNavigation({ parent });
  await wait();
  const log = [];
  nav.open(() => log.push('eins'));
  nav.open(() => log.push('zwei'));
  await wait();
  assert.deepEqual(b.stack(), ['#/', '#/a', '#/a', '#/a']);
  history.go(-1); await wait();
  assert.deepEqual([log, nav.layers], [['zwei'], 1]);
  nav.up(); await wait();
  assert.deepEqual([log, b.stack()], [['zwei', 'eins'], ['#/', '#/a']]);
  nav.up(); await wait();
  assert.deepEqual(b.stack(), ['#/']);
});

test('Selbst geschlossenes Fenster ruft onBack nicht auf, ein ersetztes lässt den Stapel gleich', async () => {
  const b = browser();
  const nav = createNavigation({ home: '' });
  const never = () => assert.fail('onBack');
  const close = nav.open(never);
  await wait();
  close(); const last = nav.open(never);
  await wait();
  assert.deepEqual(b.stack(), ['', '']);
  last(); last(); await wait();
  assert.deepEqual(b.stack(), ['']);
});

test('Partie: Zurück pausiert, Weiterspielen legt sie wieder auf den Stapel', async () => {
  const b = browser();
  const nav = createNavigation({ home: '' });
  let paused = false;
  const play = () => { paused = false; nav.open(() => { paused = true; }); };
  play(); await wait();
  history.go(-1); await wait();
  assert.deepEqual([paused, b.stack()], [true, ['']]);
  play(); await wait();
  assert.deepEqual([paused, b.stack()], [false, ['', '']]);
});

test('watch() folgt dem Element; ein Fenster, das offen bleibt, bleibt im Stapel', async () => {
  const b = browser();
  const nav = createNavigation({ home: '' });
  const el = { hidden: true, localName: 'div', classList: { contains: () => false } };
  let sticky = true;
  nav.watch(el, { onBack: () => { el.hidden = !sticky; } });
  el.hidden = false; b.mutate(); await wait();
  assert.equal(b.stack().length, 2);
  history.go(-1); await wait();
  assert.deepEqual([el.hidden, b.stack().length, nav.layers], [false, 2, 1]);
  sticky = false; history.go(-1); await wait();
  b.mutate(); await wait();
  assert.deepEqual([el.hidden, b.stack().length, nav.layers], [true, 1, 0]);
  el.hidden = false; b.mutate(); el.hidden = true; b.mutate(); await wait();
  assert.equal(b.stack().length, 1);
});

test('5000 zufällige Schritte', async () => {
  let x = 7;
  const random = (n) => (x = (x * 1103515245 + 12345) % 2147483648) % n;
  const b = browser();
  let view = '#/';
  const nav = createNavigation({ parent });
  addEventListener('hashchange', () => { view = location.hash; });
  await wait();
  const open = [];
  const add = () => { const o = {}; o.close = nav.open(() => open.splice(open.indexOf(o), 1)); open.push(o); };
  for (let i = 0; i < 5000; i++) {
    let want = location.hash;
    let count = open.length;
    const target = ALL[random(ALL.length)];
    const kind = random(8);
    if (kind === 0) { nav.go(ALL[random(ALL.length)]); nav.go(want = target); count = 0; } // zweites Ziel, bevor das erste fertig ist
    else if (kind === 1) { history.replaceState(history.state, '', want = target); view = want; nav.sync(); }
    else if (kind === 2 && (count || want !== '#/')) { if (count) count--; else want = parent(want); history.go(-1); } // Zurück-Taste
    else if (kind === 3 || kind === 4) { add(); count++; }
    else if (kind === 5 && count) { open.splice(random(count), 1)[0].close(); count--; }
    else if (kind === 6 && count) { open.pop().close(); add(); }
    else { nav.go(want = target); count = 0; }
    await wait();
    assert.deepEqual([b.stack(), view, open.length, nav.layers], [[...path(want), ...Array(count).fill(want)], want, count, count], `Schritt ${i}`);
  }
});

test.after(() => { globalThis.setTimeout = realTimeout; });
