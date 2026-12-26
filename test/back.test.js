// Zurück-Taste (templates/back.js): Der Verlauf ist nach jedem Schritt genau der Weg vom Menü zur Ansicht.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBack } from '../templates/back.js';

const UP = { '#/c': '#/b', '#/d': '#/c' };
const ALL = ['#/', '#/a', '#/b', '#/c', '#/d'];
const parent = (h) => UP[h] || '#/';
const path = (h) => (h === '#/' ? [h] : [...path(parent(h)), h]);
// Eigene Uhr: wait() führt alle wartenden Aufgaben der Reihe nach aus. So hängt der Test nicht von der Last des Rechners ab.
const tasks = [];
globalThis.setTimeout = (fn) => { tasks.push(fn); };
const wait = () => { while (tasks.length) tasks.shift()(); };

/** Verlauf wie im Browser: go() wirkt später und meldet popstate, danach hashchange */
function browser(hash) {
  const w = new EventTarget();
  tasks.length = 0;
  const list = [{ hash, state: null }];
  let i = 0;
  const hashOf = (url) => (url.includes('#') ? url.slice(url.indexOf('#')) : '');
  const set = {
    location: { pathname: '/', search: '', get hash() { return list[i].hash; } },
    history: {
      get state() { return list[i].state; },
      pushState(state, _, url) { list.splice(++i, Infinity, { state, hash: hashOf(url) }); },
      replaceState(state, _, url) { list[i] = { state, hash: hashOf(url) }; },
      go(n) { setTimeout(() => {
        const old = list[i].hash; i += n;
        assert.ok(i >= 0, 'verlässt nie die Seite');
        w.dispatchEvent(new Event('popstate'));
        if (old !== list[i].hash) w.dispatchEvent(new Event('hashchange'));
      }); },
    },
    document: { addEventListener() {} },
    HashChangeEvent: Event,
  };
  for (const [k, v] of Object.entries(set)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  globalThis.addEventListener = (...a) => w.addEventListener(...a);
  globalThis.dispatchEvent = (e) => w.dispatchEvent(e);
  return { stack: () => list.slice(0, i + 1).map((e) => e.hash) };
}

test('Labor → Menü → Partie → Menü: Der Verlauf ist im Menü leer', () => {
  const b = browser('');
  const nav = createBack();
  for (const h of ['#/labor', '#/', '#/spiel', '#/']) { nav.go(h); wait(); }
  assert.deepEqual(b.stack(), ['#/']);
});

test('Direktlink bekommt das Menü und die Ebenen dazwischen darunter', () => {
  const b = browser('#/d');
  createBack({ parent });
  assert.deepEqual(b.stack(), ['#/', '#/b', '#/c', '#/d']);
});

test('up() führt eine Ebene höher, ein Kreis in parent endet im Menü', () => {
  const b = browser('#/c');
  const nav = createBack({ parent });
  nav.up(); wait();
  assert.deepEqual(b.stack(), ['#/', '#/b']);
  const c = browser('#/x');
  createBack({ parent: () => '#/x' });
  assert.deepEqual(c.stack(), ['#/', '#/x']);
});

test('5000 zufällige Schritte', () => {
  let x = 7;
  const random = (n) => (x = (x * 1103515245 + 12345) % 2147483648) % n;
  const b = browser('');
  let view = '#/';
  let nav = createBack({ parent });
  addEventListener('hashchange', () => { view = location.hash; });
  for (let i = 0; i < 5000; i++) {
    let want = ALL[random(ALL.length)];
    const kind = random(5);
    if (kind === 0) { nav.go(ALL[random(ALL.length)]); nav.go(want); } // zweites Ziel, bevor das erste fertig ist
    else if (kind === 1) { history.replaceState(history.state, '', want); view = want; nav.sync(); }
    else if (kind === 2 && location.hash !== '#/') { want = parent(location.hash); history.go(-1); } // Zurück-Taste
    else nav.go(want);
    wait();
    assert.deepEqual([b.stack(), view], [path(want), want], `Schritt ${i}`);
  }
});
