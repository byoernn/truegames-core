// Zurück-Taste wie in einer App. Vorlage aus truegames-core (docs/architektur.md, Kapitel 8.12).
// Der Verlauf enthält immer genau den Weg vom Menü zur aktuellen Ansicht, zum Beispiel Menü → Neu → Form.
// So führt „Zurück“ eine Ebene höher. Im Menü ist der Verlauf leer, und die TrueGames-App zeigt „Weiterspielen oder beenden“.
//
//   const nav = createBack({ parent: (hash) => (hash === '#/form' ? '#/neu' : '#/') });
//   addEventListener('hashchange', route);   // go() löst hashchange aus, wie location.hash = …
//   nav.go('#/info');                        // statt location.hash = '#/info'
//
// Links mit href="#/…" laufen von selbst über go(). Setze location.hash und location.replace() nicht mehr direkt.
// Wer die Adresse mit replaceState ändert, übergibt history.state weiter und ruft danach nav.sync() auf.
export function createBack({ home = '#/', parent = () => home, links = 'a[href^="#/"]' } = {}) {
  const norm = (h) => (!h || h === '#' ? home : h);
  const here = () => norm(location.hash);
  // Die Adresse kann seit dem Eintrag ersetzt worden sein, darum zählt am Ende immer here().
  const known = () => (history.state?.nav ? [...history.state.nav.slice(0, -1), here()] : null);
  const put = (how, path) => history[how]({ nav: path }, '', location.pathname + location.search + path.at(-1));
  let moving = null; // läuft gerade history.go(): danach aufrufen
  let queued = null; // Ziel, das währenddessen verlangt wurde

  /** Weg vom Menü bis zur Ansicht */
  const pathTo = (hash) => {
    const path = [hash];
    while (path[0] !== home) {
      const up = norm(parent(path[0]));
      path.unshift(path.includes(up) ? home : up);
    }
    return path;
  };

  /** Baut den Verlauf von have nach want um. then() läuft, wenn kein hashchange vom Browser kommt. */
  function change(have, want, then) {
    let same = 0;
    while (same < have.length && same < want.length && have[same] === want[same]) same++;
    const rest = () => {
      if (same < have.length) put('replaceState', want.slice(0, same + 1)); else same--;
      for (let i = same + 2; i <= want.length; i++) put('pushState', want.slice(0, i));
    };
    const steps = have.length - (same === want.length ? same : Math.min(have.length, same + 1));
    if (!steps) { if (same < want.length) rest(); then(); return; }
    moving = same === want.length ? () => {} : rest;
    history.go(-steps); // popstate, danach hashchange vom Browser
  }

  addEventListener('popstate', () => {
    if (!moving) return;
    const done = moving, next = queued;
    moving = queued = null;
    done();
    if (next !== null) go(next);
  });

  function go(hash) {
    const target = norm(hash);
    if (moving) { queued = target; return; }
    if (target === here()) return;
    change(known() ?? [here()], pathTo(target), () => setTimeout(() => dispatchEvent(new HashChangeEvent('hashchange'))));
  }

  /** Passt den Verlauf an die Adresse an: beim Start (Neuladen, Direktlink) und nach replaceState. Zeichnet nicht. */
  function sync() {
    const want = pathTo(here()), have = known();
    if (moving || have?.join() === want.join()) return;
    if (have) { change(have, want, () => {}); return; }
    put('replaceState', want.slice(0, 1));
    for (let i = 2; i <= want.length; i++) put('pushState', want.slice(0, i));
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest?.(links);
    if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(a.getAttribute('href'));
  });
  sync();
  return { go, up: () => go(parent(here())), sync };
}
