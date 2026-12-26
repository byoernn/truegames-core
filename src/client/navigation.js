// Navigation wie in einer Android-App: Ansichten und Fenster liegen als Stapel übereinander (docs/architektur.md, 8.12).
// Der Verlauf des Browsers ist immer genau dieser Stapel: Menü → Ansicht → Fenster. „Zurück“ nimmt das oberste weg.
// Im Menü ist der Verlauf leer. Dann fragt die TrueGames-App „Weiterspielen oder beenden“.
// Das Modul zeichnet nichts. Es braucht keine anderen Teile des Kerns.
//
//   const nav = createNavigation({ parent: (hash) => (hash === '#/form' ? '#/neu' : '#/') });
//   addEventListener('hashchange', route);      // go() löst hashchange aus, wie location.hash = …
//   nav.go('#/info');                           // Ansicht mit eigener Adresse
//   const close = nav.open(() => hideMenu());   // Fenster ohne Adresse; „Zurück“ ruft hideMenu()
//   close();                                    // das Spiel hat das Fenster selbst geschlossen
//   nav.watch(element, { onBack: hideMenu });   // Fenster, das über hidden, open oder class auf- und zugeht

const LAYER = '~'; // Platz eines Fensters im Stapel

/**
 * @param {object} [cfg]
 * @param {string} [cfg.home]  Adresse des Menüs; '' für Spiele ohne Hash-Routen
 * @param {(hash: string) => string} [cfg.parent]  Ansicht darunter
 * @param {string|null} [cfg.links]  Links, die über go() laufen
 */
export function createNavigation({ home = '#/', parent = () => home, links = 'a[href^="#/"]' } = {}) {
  const norm = (h) => (!h || h === '#' ? home : h);
  const here = () => norm(location.hash);
  const layers = []; // offene Fenster, das oberste zuletzt
  let path = []; // gewünschter Weg vom Menü bis zur Ansicht
  let shown; // Ansicht, die das Spiel zuletzt gezeichnet hat
  let moving = null; // läuft gerade history.go(): danach aufrufen
  let planned = false;

  /** Weg vom Menü bis zur Ansicht */
  const pathTo = (hash) => {
    const way = [hash];
    while (way[0] !== home) {
      const up = norm(parent(way[0]));
      way.unshift(way.includes(up) ? home : up);
    }
    return way;
  };

  /** Stapel laut Verlauf. Die Adresse kann ersetzt worden sein, darum zählt am Ende immer here(). */
  function current() {
    const stack = Array.isArray(history.state?.nav) ? [...history.state.nav] : [''];
    let i = stack.length - 1;
    while (i > 0 && stack[i] === LAYER) i--;
    stack[i] = here();
    return stack;
  }
  const put = (how, stack) => history[how]({ ...history.state, nav: stack }, '', location.pathname + location.search + stack.findLast((x) => x !== LAYER));

  /** Bringt den Verlauf auf den gewünschten Stapel. Mehrere Änderungen in einem Zug zählen als eine. */
  function settle() {
    planned = false;
    if (moving) return;
    const have = current();
    const want = [...path, ...layers.map(() => LAYER)];
    let same = 0;
    if (history.state?.nav) while (same < have.length && same < want.length && have[same] === want[same]) same++;
    const rest = () => {
      if (same === want.length) return;
      if (same < have.length) put('replaceState', want.slice(0, same + 1)); else same--;
      for (let i = same + 2; i <= want.length; i++) put('pushState', want.slice(0, i));
    };
    const steps = have.length - Math.min(have.length, same === want.length ? same : same + 1);
    if (steps) { moving = rest; history.go(-steps); return; } // weiter in popstate
    rest();
    if (shown !== here()) setTimeout(announce);
  }
  function plan() { if (!planned) { planned = true; queueMicrotask(settle); } }
  /** Ansicht gewechselt, ohne dass der Browser es meldet */
  function announce() { if (!moving && shown !== here()) dispatchEvent(new HashChangeEvent('hashchange')); }

  /** Schließt Fenster von oben, bis n übrig sind. onBack darf dabei wieder ein Fenster öffnen. */
  function drop(n) { for (const layer of layers.splice(n).reverse()) layer.onBack(); }

  addEventListener('hashchange', () => { shown = here(); }, true);
  addEventListener('popstate', () => {
    if (moving) {
      const done = moving;
      moving = null;
      done();
    } else {
      const stack = history.state?.nav;
      if (Array.isArray(stack)) { path = current().filter((x) => x !== LAYER); drop(stack.filter((x) => x === LAYER).length); }
      else { path = pathTo(here()); drop(0); } // Adresse von Hand geändert
    }
    // Neue Aufgabe: Vorher meldet der Browser hashchange, und das Spiel kann noch etwas öffnen.
    setTimeout(settle);
  });

  /** Öffnet eine Ansicht mit eigener Adresse. Offene Fenster schließen sich. */
  function go(hash) {
    drop(0);
    path = pathTo(norm(hash));
    plan();
  }

  /** Meldet ein geöffnetes Fenster. „Zurück“ ruft onBack. Die Rückgabe meldet, dass das Spiel es selbst geschlossen hat. */
  function open(onBack) {
    const layer = { onBack };
    layers.push(layer);
    plan();
    return () => {
      const i = layers.indexOf(layer);
      if (i >= 0) { layers.splice(i, 1); plan(); }
    };
  }

  /** Beobachtet ein Fenster im Dokument. Bleibt es nach onBack offen, bleibt es auch im Stapel. */
  function watch(element, { onBack, isOpen = () => (element.localName === 'dialog' ? element.open : !element.hidden && !element.classList.contains('hidden')) }) {
    let close = null;
    const check = () => {
      const on = isOpen();
      if (on && !close) close = open(() => { close = null; onBack(); check(); });
      else if (!on && close) { close(); close = null; }
    };
    new MutationObserver(check).observe(element, { attributes: true, attributeFilter: ['hidden', 'open', 'class', 'style'] });
    check();
    return check;
  }

  /** Eine Ebene höher: oberstes Fenster schließen, sonst Ansicht darunter */
  function up() {
    if (layers.length) { drop(layers.length - 1); plan(); } else go(parent(here()));
  }

  /** Nach history.replaceState: Die Adresse gilt, das Spiel hat sie schon gezeichnet. */
  function sync() { shown = here(); path = pathTo(shown); plan(); }

  if (links) document.addEventListener('click', (e) => {
    const a = e.target.closest?.(links);
    if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(a.getAttribute('href'));
  });
  sync();
  return { go, up, open, watch, sync, get layers() { return layers.length; } };
}
