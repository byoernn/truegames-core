# TrueGames CoreService – Architektur

Stand: 22.12.2026 · Status: v0.4.2 (M3a mit `truegames-id`) umgesetzt, `truegames-id` live · Gliederung: arc42 · Schreibregeln: [schreibregeln.md](schreibregeln.md)

Dieses Dokument beschreibt den Online-Kern für TrueGames-Spiele und den Anmeldedienst `truegames-id`. Das erste Spiel auf dem Kern ist Käsekästchen. Seine Regeln, Bildschirme und KI beschreibt [kaesekaestchen/docs/spiel.md](https://github.com/byoernn/kaesekaestchen/blob/main/docs/spiel.md).

## 1. Einführung und Ziele

### Aufgabe

Der CoreService ist ein wiederverwendbarer Kern für Online-Partien unter Freunden. Jedes Spiel betreibt eine eigene Instanz: Kern plus spielspezifisches Plugin, eigener Worker, eigene Subdomain, auf dem Cloudflare-Konto des Inhabers. Der Kern erledigt Partien, Sitze, Zugbetrieb, Verbindungen, Speichern, Aufräumen und Schutz. Das Spiel liefert nur ein Plugin mit seinen Regeln.

Der Anmeldedienst `truegames-id` bindet Online-Partien an eine Person statt an einen Link. Er speichert keine Namen und keine E-Mail-Adressen.

Lokale Partien laufen ohne Server und ohne Anmeldung. Online-Partien gibt es mit Anmeldung oder spontan als Gast über einen Einladungslink.

### Qualitätsziele

| Priorität | Ziel | Bedeutung |
| --- | --- | --- |
| 1 | Sicher ab 13 | Kein freier Chat, kurze gefilterte Namen, keine Suche nach Fremden |
| 2 | Datensparsam | Kein Tracking, keine Fremd-Hosts, keine Namen oder E-Mails im Konto |
| 3 | Kostenlos betreibbar | Alles läuft im Free-Plan von Cloudflare Workers |
| 4 | Ein Weg für alles | Lokale und Online-Partien nutzen dieselbe Schnittstelle |
| 5 | Unabhängig | Läuft im normalen Browser und in der TrueGames-WebView, ohne die TrueGames-App vorauszusetzen |

### Beteiligte

| Rolle | Erwartung |
| --- | --- |
| Inhaber | Betreibt alle Instanzen kostenlos, entscheidet über Repos, Deploys und Cloudflare-Änderungen |
| Spielende ab 13 | Spielen mit Freunden per Link oder Code, auf jedem Gerät, ohne Werbung und Tracking |
| Spiele-Entwicklung | Schreibt nur ein Plugin, kein Server-Code |
| TrueGames-App | Zeigt Web-Spiele in der WebView und liest optional `truegames.progress` |
| Wichtel-App | Kann später eine neue Version auf Kern und `truegames-id` aufbauen. Der Kern darf darum nichts voraussetzen, was nur für Spiele gilt. |

## 2. Randbedingungen

### Technisch

- Cloudflare Workers Free-Plan: Workers, statische Assets, Durable Objects (DO) nur mit SQLite-Speicher. Limits in Kapitel 7.
- Läuft in aktuellen Browsern und in der Android-WebView der TrueGames-App.
- Keine Fremd-Hosts zur Laufzeit. Schriften liegen als WOFF2 im Spiel. Ausnahme: die Seiten der Login-Anbieter während der Anmeldung.
- Kein npm-Paket, keine Laufzeit-Abhängigkeiten im Kern.

### Organisatorisch

- Repos: `truegames-core` (Kern und `truegames-id`), ein Repo pro Spiel, zum Beispiel `byoernn/kaesekaestchen`.
- Repos anlegen, committen, pushen und Cloudflare ändern nur auf ausdrückliche Anweisung des Inhabers.
- Versionen des Kerns als Git-Tags nach SemVer (`v0.1.0`).

### Konventionen

- Dokumentation nach arc42, Deutsch, Schreibregeln in [schreibregeln.md](schreibregeln.md).
- Alle sichtbaren Texte auf Deutsch und Englisch ab Version 1.

## 3. Kontextabgrenzung

```
 Person ── Browser / TrueGames-WebView
              │  Seite (Assets), /api/v1, WebSocket
              ▼
   ┌────────────────────────┐   Service Binding   ┌─────────────────┐
   │ Spiel-Worker            │ ──────────────────▶ │  truegames-id   │ ──▶ Google, Microsoft,
   │ (Kern + Plugin)         │                     │  (Anmeldung)    │     Discord, GitHub (OAuth)
   │ GameRoom-DOs, Gate-DO   │                     │  Account-DOs    │     Passkey (WebAuthn)
   └────────────────────────┘                     └─────────────────┘
              ▲
  TrueGames-Katalog (Eintrag, erlaubte Hosts) · TrueGames-App (liest truegames.progress)
```

| Nachbar | Schnittstelle | Richtung |
| --- | --- | --- |
| Browser, WebView | HTTPS, WebSocket | Person → Spiel-Worker |
| `truegames-id` | Browser-Weiterleitung zur Anmeldung; Service Binding zum Einlösen von Codes | Spiel-Worker → `truegames-id` |
| Login-Anbieter | OpenID Connect oder OAuth 2.0; WebAuthn für Passkeys | `truegames-id` → Anbieter |
| TrueGames-Katalog | JSON-Eintrag mit `web.allowedHosts` | nur Daten |
| TrueGames-App | liest `localStorage['truegames.progress']` | App → Spiel (nur lesen) |

Nicht Teil des Systems: Zufallsgegner, Ranglisten, Freundeslisten, Push-Benachrichtigungen, Echtzeit-Spiele (nur vorgesehen).

## 4. Lösungsstrategie

| Ziel | Lösung |
| --- | --- |
| Kostenlos | Eine Partie ist ein DO. Der Partie-Code ist der Name des DO. Keine D1-Datenbank. WebSocket-Hibernation. Höchstens 2 geschriebene Zeilen pro Zug. |
| Ein Weg für alles | Die Client-Bibliothek hat zwei Transporte mit derselben Schnittstelle: `LocalRoom` im Browser, `RemoteRoom` über WebSocket. |
| Spiele ohne Server-Code | Plugin-Schnittstelle mit reinen Funktionen. Der Kern kennt keine Spielregeln. |
| Server entscheidet | Der Server prüft jeden Zug mit dem Plugin. KI-Züge rechnet online das DO. |
| Partien an Personen binden | Anmeldung über `truegames-id` mit Login-Anbietern oder Passkey. Jedes Spiel bekommt pro Person ein eigenes Pseudonym. |
| Spontan spielen | Gastsitze mit Sitz-Schlüssel auf dem Gerät, ohne Anmeldung und ohne App, nur für diese eine Partie. |
| Datensparsam | Kein Name, keine E-Mail im Konto. Hash-Routen, damit Codes nicht in Server-Logs landen. Kein Tracking. |

## 5. Bausteinsicht

### Ebene 1

| Baustein | Repo | Aufgabe |
| --- | --- | --- |
| Spiel-Worker | Spiel-Repo, aus `createGameWorker` des Kerns | Liefert die Seite als Assets, betreibt `/api/v1/*`, leitet an DOs weiter, setzt Sicherheits-Header |
| `GameRoom` (DO) | Kern, mit Plugin parametriert | Eine Instanz pro Partie: Lobby, Sitze, Zugbetrieb, KI-Züge, Rückgängig, Speichern, Prüfsummen, Alarme, WebSockets |
| `Gate` (DO) | Kern | Eine Instanz pro Spiel: Begrenzungen pro Adress-Hash, anonyme Tageszähler, Verzeichnis der Partien und Pseudonyme |
| Plugin | Spiel-Repo | Optionen, Startzustand, Zug prüfen und ausführen, Ende, Sicht pro Person, KI |
| Client-Bibliothek | Kern (`truegames-core/client`) | `createRoom`, `LocalRoom`, `RemoteRoom`, Anmeldung, Token-Ablage |
| `truegames-id` | Kern-Repo, eigener Worker | Anmeldung, Konten, Pseudonyme pro Spiel |

### Plugin-Schnittstelle (API 1)

Ein Plugin ist ein ES-Modul ohne Cloudflare-Abhängigkeiten. Alle Funktionen sind rein und synchron. Zustände sind JSON-serialisierbar. Zufall kommt nur aus dem übergebenen Generator.

```js
export default {
  id: 'kaesekaestchen',
  version: '1.0.0',            // Regelversion, muss zum Client passen
  api: 1,                      // Plugin-API des Kerns
  mode: 'turn',                // 'turn' | 'realtime' (reserviert)
  players: { min: 2, max: 12 },

  options(raw, { playerCount }) { return normalized },          // wirft PluginError
  setup({ options, seats, rng }) { return state },
  activeSeats(state) { return [seat] },                         // Liste: später gleichzeitige Züge möglich
  move(state, seat, move, { rng }) { return { state, events } | { error: 'edge_taken' } },
  migrate({ state, options }, from) { return { state, options } }, // optional: Zustand der Regelversion from umstellen (Kapitel 8.10)
  undo(state, history, { own, mode }) { return count },         // optional: wie viele Einträge „Rückgängig“ entfernt (0 = nicht erlaubt)
  removeSeat(state, seat) { return state },                     // Aufgeben
  result(state) { return null | { ranking: [[seat]], scores: {}, reason } },
  view(state, seat) { return publicState },                     // Standard: alles

  ai: { levels: 4, choose(state, seat, level, { budgetMs, rng }) { return move } },

  timeoutMove: undefined,      // für Spiele mit Zeitlimit, in API 1 ungenutzt
  score: undefined,            // für Ranglisten
  realtime: undefined,         // { tickHz, authority: 'host', onInput, reconcile }
};
```

Rückgängig: Der Kern fragt `undo` nach der Zahl der Einträge. `own` sind die Sitze des Geräts, `mode` ist `local` oder `online`. Dann baut der Kern den Stand aus Startwert und gekürzter Zugliste neu auf. Das Plugin muss dafür keinen Zustand zurückrechnen. Nach einem Update der Regeln kann die Partie einen neuen Ausgangspunkt haben. „Rückgängig“ geht dann nur bis dorthin (Kapitel 8.10).

Der Kern erledigt: Sitze mit den Typen Hier, KI und Einladen, Farben, Gastgeber, Start, die fortlaufende Zugnummer `seq`, KI-Züge, Aufgeben und Markieren als aufgegeben, Rückgängig, Speichern nach jedem Zug, `view` pro Person, Ende, Auslagern, Wiederherstellen und Löschen. Wenn das Plugin eine Ausnahme wirft, lehnt der Kern den Zug ab. Eine Ausnahme mit `code` ist eine Ablehnung mit diesem Code. Jede andere ist ein Programmierfehler: Der Kern meldet `plugin_crashed` und schreibt die Ursache mit `console.error` ins Protokoll. Das gilt auch beim Start einer Online-Partie; die Lobby bleibt dann unverändert. Beim Anlegen über HTTP lautet der Code `server_error`.

Echtzeit ist nur vorgesehen: `mode: 'realtime'` und die Nachrichten `input` und `sync` sind reserviert. Der Kern lehnt solche Plugins in API 1 ab. Echtzeit-Spiele bekommen später eine neue API-Version.

### Client-Bibliothek

Das Spiel ruft nur `createRoom({ options, seats })` auf. Der Kern wählt den Transport: online, sobald ein Einladen-Sitz dabei ist. Spielfeld, KI-Anbindung und Revanche gibt es dadurch nur einmal.

```js
import { createCore } from 'truegames-core/client';
const core = createCore({ plugin, pluginUrl: new URL('../plugin/index.js', import.meta.url) });
const room = await core.createRoom({
  options: { shape, zugzwang: true },
  seats: [
    { kind: 'here', name: 'Anna', color: 0 },
    { kind: 'ai', level: 3, color: 1 },
    { kind: 'invite' },
  ],
});
room.on('state', render);
room.move(0, { e: 17 });       // KI-Sitze ziehen selbst: lokal im Web Worker, online im DO
room.start();                  // KI anstoßen
save(room.snapshot());         // Optionen, Sitze, Startwert, Zugliste, Zustand
// später: core.restoreRoom(snapshot), room.undo(), room.resign(seat), room.rematch()
```

Wenn ein Einladen-Sitz dabei ist und die Person nicht angemeldet ist, fragt das Spiel: „Anmelden“ oder „Als Gast spielen“. Als Gast entsteht eine Spontan-Partie (Kapitel 8.1).

Stand v0.1.0 (M2): `createCore`, `createRoom` und `restoreRoom` mit `LocalRoom`. Die KI läuft im Modul-Web-Worker `ai-worker.js`, der das Plugin über `pluginUrl` lädt. Ohne Worker läuft sie im Haupt-Thread. Den Ablauf einer Partie enthält `src/shared/engine.js`. `LocalRoom` und `GameRoom` nutzen ihn beide.

Stand v0.2.0 (M4): Ein Einladen-Sitz legt über `POST /api/v1/games` eine Online-Partie an und liefert einen `RemoteRoom`. `joinRoom(code)` öffnet eine Partie über den Einladungslink, `previewRoom(code)` zeigt die Lobby ohne Verbindung. `seatKeyStore()` hält die Sitz-Schlüssel im `localStorage` (Schlüssel `truegames.seats.v1`, Einträge verfallen nach 30 Tagen ohne Nutzung). `RemoteRoom` sendet dieselben Ereignisse wie `LocalRoom`, dazu `lobby`, `reaction`, `connection` und `deleted`. Er verbindet sich nach einem Abbruch selbst neu (0,5 s bis 10 s) und holt mit `hello` den vollen Stand.

### Server (v0.2.0)

| Modul | Aufgabe |
| --- | --- |
| `server/room-logic.js` | Logik eines Raums ohne Cloudflare: Lobby, Start, Züge, KI, Fristen, Flutschutz. Tests laufen in Node mit einem Speicher im Arbeitsspeicher. |
| `server/game-room.js` | `createGameRoom(plugin)`: Durable Object mit SQLite, WebSocket-Hibernation und Alarm. `ping` beantwortet die Laufzeit selbst. |
| `server/sqlite-store.js` | Tabellen `game`, `seats`, `moves`. Sie entstehen erst beim Anlegen. Ein Zug schreibt 2 Zeilen. |
| `server/gate.js` | `Gate`: Begrenzungen pro Adress-Hash (Tages-Salz) und anonyme Tageszähler. |
| `server/worker.js` | `createGameWorker({ plugin })`: API unter `/api/v1/`, alles andere aus `ASSETS`. |
| `shared/protocol.js` | Prüfung der Nachrichten, Codes, Sitz-Schlüssel, SHA-256. |

Die KI zieht online im Alarm des `GameRoom`, 600 ms nach dem letzten Zug. Ein ungültiger KI-Zug lässt den KI-Sitz aufgeben, damit die Partie nicht hängt.

### `truegames-id`

| Teil | Aufgabe |
| --- | --- |
| Anmeldeseite `/login` | Zeigt die Anbieter und „Mit Passkey anmelden“. Startet OAuth oder WebAuthn. |
| Rückruf `/cb/:anbieter` | Nimmt die Antwort des Anbieters an, ermittelt das Konto, erzeugt einen Einmal-Code. |
| Geräte-Code `/code` | Anmeldung über einen anderen Browser mit einem 8-stelligen Code, Rückfall für WebViews. |
| App-Rücksprung `/app/callback` | Verifizierter App-Link für die TrueGames-App (6.2, Weg A). |
| `/.well-known/assetlinks.json` | Verknüpft `truegames-id` mit der TrueGames-App für App-Links und Passkeys. |
| Kontoseite `/konto` | Verknüpfte Anmeldungen und Passkeys anzeigen, hinzufügen, entfernen, Konto löschen. |
| `Account` (DO) | Ein Objekt pro Konto: Login-Hashes, Passkeys, Zeitpunkte. |
| `LoginIndex` (DO) | Ein Objekt pro Login-Hash: Verweis auf das Konto. |
| `token` (nur Service Binding) | Löst einen Einmal-Code ein und liefert das Pseudonym für das Spiel. |

## 6. Laufzeitsicht

### 6.1 Anmelden

1. Die Person tippt im Spiel „Anmelden“, oder sie legt eine Online-Partie an, oder sie tritt einer bei.
2. Die Seite erzeugt `state` und ein PKCE-Paar und leitet weiter zu `truegames-id/login?client=kaesekaestchen&state=…&challenge=…`.
3. Die Person wählt einen Anbieter oder den Passkey.
4. `truegames-id` erhält vom Anbieter die Nutzer-ID (`sub`) und berechnet `login = HMAC(PEPPER, anbieter + ":" + sub)`. Name und E-Mail fragt `truegames-id` nicht ab. Einen Benutzernamen (1 bis 16 Zeichen, Filter aus `src/shared/names.js`) kann die Person auf der Kontoseite selbst setzen. `IdService.token`, `poll` und `check` liefern ihn als `name` (oder `null`). Das Spiel erhält ihn bei der Anmeldung und mit `refresh({ force: true })`. Das Spiel entscheidet, wie es ihn nutzt (Anzeige oder Vorschlag pro Partie).
5. `LoginIndex(login)` liefert das Konto. Wenn es keines gibt, legt `truegames-id` ein neues Konto mit einer zufälligen ID an.
6. `truegames-id` leitet zurück zu `https://<spiel-host>/#/anmeldung?code=…&state=…`. Der Code gilt 60 s und nur einmal.
7. Die Seite schickt Code und PKCE-Verifier an `POST /api/v1/auth/exchange`.
8. Der Spiel-Worker löst den Code über das Service Binding ein. `truegames-id` liefert `pid = HMAC(PID_SECRET, konto + ":" + spiel)`.
9. Der Spiel-Worker gibt ein Sitzungs-Token zurück: `pid`, Ablauf nach 30 Tagen, signiert mit HMAC-SHA-256. Die Seite legt es in `localStorage` ab.

Jedes Spiel sieht pro Person ein anderes `pid`. Spiele können Personen also nicht über Spiele hinweg verknüpfen.

Umsetzung (v0.4.0):

- Das Service Binding nutzt RPC auf die Klasse `IdService` (`token`, `device`, `poll`, `check`). Diese Klasse ist über das Internet nicht erreichbar.
- `truegames-id` gibt dem Spiel neben `pid` einen verschlüsselten Konto-Verweis `ref` (AES-GCM). Das Spiel legt ihn ins Sitzungs-Token und nutzt ihn nur für `check`. So sieht kein Spiel die Konto-ID.
- Die Seiten von `truegames-id` halten die Anmeldung 30 Tage im Cookie `tg_sid` (HttpOnly, Secure, SameSite=Lax). „Überall abmelden“ erhöht eine Epoche im Konto; ältere Cookies und Tokens gelten dann nicht mehr.
- Schutz: PKCE (S256), Einmal-Codes 60 s, `state` und Nonce-Cookie bei OAuth, Origin-Prüfung und CSRF-Feld bei POST, Einmal-Challenge bei Passkeys, höchstens 10 neue Konten pro Adress-Hash und Stunde.

### 6.2 Anmelden in der TrueGames-App

Google und Microsoft sperren die Anmeldung in eingebetteten WebViews. Der Player der TrueGames-App öffnet Hosts außerhalb von `web.allowedHosts` schon heute in einem Custom Tab. Darauf baut Weg A auf. Weg A und B brauchen Änderungen in der App, die noch nicht gebaut sind.

**Weg A: Custom Tab mit Rücksprung (Hauptweg, alle Anbieter)**

1. Das Spiel navigiert zu `truegames-id/login?client=…&state=…&challenge=…&app=1`. Der Player öffnet die Seite im Custom Tab, weil der Host nicht in `web.allowedHosts` steht.
2. Die Anmeldung läuft im echten Browser. Google und Microsoft erlauben das.
3. Wenn `app=1` gesetzt ist, leitet `truegames-id` am Ende zu `https://<truegames-id-host>/app/callback?client=…&code=…&state=…` weiter. Das ist ein verifizierter App-Link.
4. Die TrueGames-App fängt den Link ab und schließt den Tab. Sie lädt im Player `https://<spiel-host>/#/anmeldung?code=…&state=…`, nur auf der Origin des Eintrags.
5. Das Spiel löst den Code mit PKCE ein, wie in 6.1 ab Schritt 7.

Dafür liefert `truegames-id` die Datei `/.well-known/assetlinks.json` aus. Sie nennt die Paketnamen `io.github.byoernn.truegames` und `io.github.byoernn.truegames.github` mit ihren SHA-256-Zertifikats-Fingerprints. Für `io.github.byoernn.truegames.github` gilt `71CB84C975813B73FA1BAA4DBB839E42CB5CB4220B128EEA2C15D241134643FB`. Den Fingerprint für `io.github.byoernn.truegames` liefert Play App Signing, sobald die App in der Play Console liegt. Debug- und Beta-Builds stehen nicht in der Datei. Die Datei nennt außerdem die Berechtigungen `delegate_permission/common.handle_all_urls` und `delegate_permission/common.get_login_creds`. Wenn `/app/callback` ohne App im Browser öffnet, zeigt die Seite einen Link zurück ins Spiel.

**Weg B: Passkey in der WebView (Ergänzung)**

- Die App schaltet `WebSettingsCompat.setWebAuthenticationSupport(…, WEB_AUTHENTICATION_SUPPORT_FOR_APP)` ein, wenn das Gerät `WebViewFeature.WEB_AUTHENTICATION` unterstützt. WebAuthn läuft dann über den Credential Manager.
- Dieselbe `assetlinks.json` ordnet die Passkeys `truegames-id` zu.
- Weg B deckt nur Passkeys ab.

**Rückfall: Geräte-Code**

1. Die Seite fragt `POST /api/v1/auth/device` an und zeigt einen 8-stelligen Code, zum Beispiel `KQ7M-2XHD`.
2. Die Person öffnet `truegames-id/code` in einem normalen Browser, auf demselben oder einem anderen Gerät, meldet sich an und gibt den Code ein.
3. Die Seite fragt alle 3 s nach, höchstens 10 Minuten lang. Danach erhält sie das Sitzungs-Token wie in 6.1, Schritt 9.

Der Geräte-Code braucht keine App-Änderung.

### 6.3 Partie anlegen und beitreten

1. Die Person stellt mindestens einen Sitz auf „Einladen“ und tippt „Los geht's“. Wenn sie nicht angemeldet ist, wählt sie „Anmelden“ oder „Als Gast spielen“.
2. Die Seite sendet `POST /api/v1/games` mit Optionen und Sitzen. Angemeldet steht das Token im Header `Authorization`. Als Gast erzeugt das Gerät für jeden eigenen Sitz einen Sitz-Schlüssel (128 Bit Zufall) und sendet ihn im Body.
3. Der Worker würfelt einen 6-stelligen Code, höchstens 5 Versuche, und legt `GameRoom(code)` an. Das Gate zählt die Anlage.
4. Die Antwort enthält den Code. Die Lobby zeigt Code, Link und QR-Code.
5. Eine eingeladene Person öffnet den Link im Browser oder in der App. Sie nimmt einen freien Sitz, tippt einen Namen und wählt eine Farbe. Wenn sie nicht angemeldet ist, spielt sie als Gast: Das Gerät erzeugt einen Sitz-Schlüssel und sendet ihn mit `join`. Anmelden kann sie sich, muss aber nicht.
6. Der Gastgeber startet. Leere Sitze werden KI.

### 6.4 Zug

1. Die Seite zeigt den eigenen Strich sofort und sendet `move` mit `seq`.
2. `GameRoom` prüft `seq` und den Sitz und ruft `plugin.move` auf.
3. `GameRoom` schreibt 2 Zeilen (`moves`, `game`) und sendet `moved` an alle Verbindungen.
4. Wenn danach ein KI-Sitz dran ist, rechnet `GameRoom` den KI-Zug mit `plugin.ai.choose` und verfährt ebenso.
5. Der Gastgeber erhält zusätzlich `checkpoint` mit der Prüfsumme.

### 6.5 Verbindung und Wiedereinstieg

1. Wenn die Verbindung abbricht, verbindet sich das Gerät nach 0,5 s neu. Die Wartezeit verdoppelt sich bis 15 s, mit Zufallsanteil.
2. Das Gerät sendet `hello` mit Token oder Sitz-Schlüsseln und `lastSeq`. `GameRoom` liefert fehlende Züge mit `missed`.
3. Auf einem anderen Gerät meldet sich die Person an. „Meine Partien“ holt die Liste mit `GET /api/v1/me/games`.
4. Ein Gastsitz gilt nur auf dem Gerät und im Browser, wo er entstand. Wenn die Person sich später anmeldet, bindet `claim` den Gastsitz an ihr `pid`. Danach gilt er auf allen ihren Geräten.

### 6.6 Auslagern und Wiederherstellen

Entscheidung des Inhabers vom 22.12.2026: Jede laufende Partie endet nach 7 Tagen ohne Zug, auch mit angemeldeten Personen. Eine Partie liegt normalerweise nicht lange offen. Damit entfällt das Auslagern für Version 1. Der folgende Plan bleibt als Option für später:

1. Nach jedem Zug erhält der Gastgeber `checkpoint`: HMAC-SHA-256 über Code, Zugnummer und Stand. Sein Gerät speichert Stand, Zugliste und Prüfsumme.
2. Jede Partie meldet sich höchstens einmal am Tag beim Gate: letzte Aktivität, ungefähre Größe.
3. Wenn der gemeldete Speicher 80 % von 5 GB erreicht, lagert das Gate die am längsten ruhenden Partien aus, die mindestens 90 Tage ohne Zug sind. `GameRoom` löscht dann seinen Speicher. Das Gate merkt sich den Code als „ausgelagert“.
4. Wenn jemand die Partie öffnet, zeigt das Spiel „Partie liegt beim Gastgeber“. Der Gastgeber tippt „Wiederherstellen“. Sein Gerät lädt den Stand hoch. Der Server prüft die Prüfsumme und legt die Partie unter demselben Code wieder an.

Eine Partie belegt wenige KB. Das Auslagern ist ein Notfallweg, der voraussichtlich nie läuft.

### 6.7 Lebenslauf einer Partie

| Zustand | Bedeutung | Ende des Zustands |
| --- | --- | --- |
| Lobby | Beitritte möglich | Start durch Gastgeber, oder Verfall nach 24 h ohne Start |
| Läuft | Züge ohne Zeitdruck | Ende nach den Regeln des Spiels |
| Ruht | Niemand zieht | Ende nach 7 Tagen ohne Zug |
| Beendet | Ergebnis steht fest | Server löscht nach 7 Tagen |
| Gelöscht | Gastgeber hat gelöscht, oder Frist abgelaufen | – |
| Ausgelagert | Stand liegt nur beim Gastgeber | Wiederherstellen |

## 7. Verteilungssicht

### Instanzen

| Worker | Host (vorläufig) | Inhalt |
| --- | --- | --- |
| `kaesekaestchen` | `kaesekaestchen.byoernn.workers.dev` | Spiel-Assets, Kern, Plugin, `GameRoom`, `Gate` |
| `truegames-id` | `truegames-id.byoernn.workers.dev` | Anmeldung, `Account`, `LoginIndex` |
| weitere Spiele | `<spiel>.byoernn.workers.dev` | je ein eigener Worker |
| später: Wichtel-App v2 | eigener Worker | Möglicher weiterer Nutzer von Kern und `truegames-id` |

Jeder Worker bekommt unter `workers.dev` kostenlos eine eigene Subdomain. Eine eigene Domain kostet Geld (bei Cloudflare für .com rund 10 USD im Jahr). Laut Katalog-README ist ein eigener Host pro Spiel Pflicht für die Freigabe. Die `workers.dev`-Subdomain erfüllt das vorläufig.

`truegames-id` läuft unter `truegames-id.byoernn.workers.dev`, solange es keine eigene Domain gibt. App-Links und Passkeys hängen an diesem Host.

### Kostenlose eigene Domain (Recherche vom 22.12.2026)

Ein Worker bekommt eine eigene Domain nur, wenn die Domain als Zone bei Cloudflare liegt. Cloudflare nimmt als Zone nur Domains an, deren übergeordnete Endung auf der Public Suffix List steht. Reine Subdomain-Dienste wie `is-a.dev` oder `js.org` scheiden deshalb aus.

| Angebot | Endungen | Auf der Public Suffix List | Bewertung |
| --- | --- | --- | --- |
| EU.org | `name.eu.org`, auch `name.de.eu.org` | ja | Seit 1996, kostenlos und dauerhaft. Prüfung von Hand, Wartezeit von Tagen bis Monaten. Ein Forenbeitrag von 02/2026 meldet, dass keine neuen Anträge mehr angenommen werden (prüfen auf nic.eu.org). |
| DigitalPlat FreeDomain | `name.dpdns.org`, `name.qzz.io`, `name.us.kg`, `name.xx.kg` | ja | Kostenlos, schnell, Anmeldung mit GitHub-Prüfung, 1 Domain pro Konto. Kleines gemeinnütziges Projekt; `us.kg` wurde laut einer Quelle wegen Missbrauchs zeitweise gesperrt. |
| Bezahlte Domain bei Cloudflare | z. B. `.com` | – | Rund 10 USD im Jahr zum Selbstkostenpreis, dauerhaft unter eigener Kontrolle. |
| `workers.dev` | `<worker>.byoernn.workers.dev` | ja | Kostenlos, gehört Cloudflare, stabil. Kein eigener Name. |

Bewertung: Eine kostenlose Domain kann wegfallen. Dann sind App-Links ungültig, und alle Passkeys müssen neu angelegt werden. Darum bleibt `truegames-id` auf `workers.dev`. Eine eigene Domain kommt nur, falls sie nötig wird (Entscheidung des Inhabers am 22.12.2026).

### Konfiguration eines Spiels

```toml
# wrangler.toml
name = "kaesekaestchen"
main = "src/worker.js"
compatibility_date = "2026-12-01"

[assets]
directory = "./dist"
binding = "ASSETS"
run_worker_first = ["/api/*"]

[[durable_objects.bindings]]
name = "ROOM"
class_name = "GameRoom"

[[durable_objects.bindings]]
name = "GATE"
class_name = "Gate"

[[services]]
binding = "ID"
service = "truegames-id"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["GameRoom", "Gate"]
```

```js
// src/worker.js
import { createGameWorker, createGameRoom, Gate } from 'truegames-core/server';
import plugin from './plugin/index.js';
export class GameRoom extends createGameRoom(plugin) {}
export { Gate };
export default createGameWorker({ plugin });
```

### Geheimnisse

Jedes Spiel setzt das Secret `TG_SALT` (zufällig, mindestens 32 Zeichen) mit `wrangler secret put TG_SALT` oder im Dashboard. Der Worker bildet damit den Hash der Adresse für die Begrenzungen. Ohne Secret nimmt er ein festes Salz; der Hash ist dann bei IPv4 umkehrbar.

| Worker | Geheimnis | Zweck |
| --- | --- | --- |
| Spiel | `SESSION_SECRET` | Sitzungs-Token signieren |
| Spiel | `CHECKPOINT_SECRET` | Prüfsummen für das Auslagern |
| `truegames-id` | `PEPPER` | Login-Hashes |
| `truegames-id` | `PID_SECRET` | Pseudonyme pro Spiel |
| `truegames-id` | Client-ID und Client-Secret je Anbieter | OAuth |

Geheimnisse setzt nur der Inhaber mit `wrangler secret put`. Sie stehen nie im Repo.

### Build und Deploy

- Vite oder esbuild bündelt nach `dist/`. Der Service Worker cacht alle Assets, `/api/*` nie.
- Deploy über Cloudflare Workers Builds aus GitHub mit `npx wrangler deploy`, wie bei der Wichtel-App.
- Das Spiel bindet eine feste Kernversion ein: `"truegames-core": "github:byoernn/truegames-core#v0.1.0"`.
- Achtung: Rollout und Cloudflare-Änderungen nur auf ausdrückliche Anweisung des Inhabers.

### Repo `truegames-core`

```
src/server/   createGameWorker, createGameRoom, Gate, Routen, Protokoll, Sitzungs-Token
src/client/   createRoom, LocalRoom, RemoteRoom, Anmeldung, Token-Ablage, Speicher, Dateien, Navigation
src/i18n/     Texte des Kerns (de.json, en.json)
src/shared/   Nachrichtenschemas, Namensprüfung mit Sperrliste, Reaktionen
id/           Worker truegames-id: Anmeldeseite, Anbieter, Passkeys, Account, LoginIndex
testkit/      Konformitätstests für Plugins, gemeinsame Tests für beide Transporte, Fake-Uhr
examples/     Mini-Plugin (Zahlenraten) als Referenz
templates/    Vorlage für den Service Worker eines Spiels
tools/        Prüfung von Version und Fingerabdrücken, als Kopie für die Spiele
docs/         diese Dokumentation
test/         Tests des Kerns
```

### Limits im Free-Plan

Alle Werte am 22.12.2026 in der Cloudflare-Dokumentation geprüft.

| Limit (Workers Free) | Wert |
| --- | --- |
| Durable Objects | verfügbar, nur mit SQLite-Speicher |
| DO-Anfragen | 100.000 pro Tag. Dazu zählen HTTP-Anfragen, Alarme und eingehende WebSocket-Nachrichten im Verhältnis 20:1. Ausgehende Nachrichten und Protokoll-Pings sind frei. |
| DO-Laufzeit | 13.000 GB-s pro Tag. Objekte, die hibernieren dürfen, zählen nicht. |
| SQLite-Zeilen | 5 Mio. gelesen und 100.000 geschrieben pro Tag. Jedes `setAlarm()` und jedes Löschen zählt als geschriebene Zeile. |
| DO-Speicher | 5 GB pro Konto |
| DO-CPU | 30 s pro eingehender Anfrage oder WebSocket-Nachricht |
| Überschreitung | Weitere Operationen schlagen fehl. Reset um 00:00 UTC. |
| Worker-Anfragen | 100.000 pro Tag. Anfragen an statische Assets sind frei und unbegrenzt. |
| Worker-CPU | 10 ms pro HTTP-Anfrage |
| Worker | 100 pro Konto, je 64 MiB, 128 MB Speicher, 50 Subrequests pro Anfrage |
| Assets | 20.000 Dateien pro Version, 25 MiB pro Datei |

Rechnung: Eine Zweierpartie Käsekästchen mit 24 Kästchen hat etwa 60 Züge und braucht rund 200 geschriebene Zeilen, das spätere Löschen eingeschlossen. 100.000 Zeilen reichen also für rund 500 Partien am Tag. Eine Anmeldung schreibt höchstens 3 Zeilen.

Folgen:

- Höchstens 2 Zeilen pro Zug, keine Zusatzindizes.
- Alarme nur für Lobby-Verfall und Löschen.
- KI online im DO (30 s CPU), nicht im Worker (10 ms).
- Partien melden sich nur einmal am Tag beim Gate.
- Wenn ein Tageslimit erreicht ist, zeigt das Spiel „Online heute ausgelastet, lokal geht immer“.

Quellen, abgerufen am 22.12.2026: [Durable Objects Pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [Durable Objects Limits](https://developers.cloudflare.com/durable-objects/platform/limits/), [Workers Limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers Pricing](https://developers.cloudflare.com/workers/platform/pricing/).

## 8. Querschnittliche Konzepte

### 8.1 Identität und Anmeldung

Lokal spielt man ohne Anmeldung. Online gibt es zwei Arten, an einer Partie teilzunehmen:

| Art | Zugang | Gilt für |
| --- | --- | --- |
| Angemeldet | Sitz an `pid` gebunden | Alle Geräte der Person, „Meine Partien“ überall, Ende nach 7 Tagen ohne Zug |
| Gast | Sitz an einen Sitz-Schlüssel im `localStorage` gebunden | Nur dieses Gerät und dieser Browser, nur diese Partie |

Eine Partie, in der keine angemeldete Person sitzt, heißt Spontan-Partie. So spielt man spontan über die Website des Spiels, ohne Konto und ohne App.

Regeln für Gäste:

- Jeder Einladen-Sitz kann als Gast genommen werden. Auch der Gastgeber kann Gast sein.
- Der Server speichert nur den SHA-256-Hash des Sitz-Schlüssels. Der Schlüssel steht nie in einer URL.
- Wer die Browserdaten löscht oder das Gerät wechselt, verliert den Gastsitz. Der Gastgeber kann ihn dann als aufgegeben markieren.
- Nach einer Anmeldung bindet `claim` den Gastsitz an das `pid`.
- Eine Spontan-Partie endet nach 7 Tagen ohne Zug. Niemand kann sie von einem anderen Gerät fortsetzen, und so bleibt der Speicher frei. Spontan-Partien werden nie ausgelagert.
- Gäste sammeln keinen geräteübergreifenden Fortschritt. `truegames.progress` zählt auf dem Gerät trotzdem mit.

### Rücksprung auf `workers.dev` (Recherche vom 22.12.2026)

Die Rücksprung-Adressen lauten `https://truegames-id.byoernn.workers.dev/cb/<anbieter>`, ohne Query-Parameter. Endgültig zeigt erst das Einrichten bei jedem Anbieter, ob alles funktioniert.

| Anbieter | Ergebnis | Was zu tun ist |
| --- | --- | --- |
| GitHub | geht | Callback-URL exakt eintragen. Wildcard-Abgleich ausschalten. |
| Discord | geht | Rücksprung-Adresse exakt in die Allowlist eintragen, nur HTTPS. Keine Prüfung durch Discord für Login mit `identify`. |
| Microsoft | geht, mit Hinweis „nicht verifiziert“ | Jede HTTPS-Adresse erlaubt. Bei privaten Microsoft-Konten keine Query-Parameter in der Adresse. Ohne Herausgeber-Verifizierung zeigt die Zustimmungsseite „nicht verifiziert“. Die Verifizierung braucht ein Microsoft-Partner-Konto. Das App-Registrieren braucht ein Entra-Verzeichnis (Tenant); mit einem privaten Microsoft-Konto allein klappt es teils nicht (prüfen). |
| Google | wahrscheinlich, nicht bestätigt | `workers.dev` steht auf der Public Suffix List. `byoernn.workers.dev` ist damit eine eigene „top private domain“, die Google als autorisierte Domain verlangt. Bestätigen kann das nur ein Test: In der Google Search Console die URL-Präfix-Eigenschaft `https://truegames-id.byoernn.workers.dev/` mit einer HTML-Datei verifizieren, die der Worker ausliefert. Der Scope `openid` gilt nicht als sensibel; eine App-Prüfung durch Google ist dann nicht nötig, solange kein Logo angezeigt wird. Startseite und Datenschutzhinweis müssen auf der autorisierten Domain liegen. |
| Passkey | geht | Relying Party ist `truegames-id.byoernn.workers.dev`. Keine Anmeldung bei Dritten. |

Wenn Google `workers.dev` ablehnt, gibt es zwei Wege: Google erst einmal weglassen oder eine eigene Domain nehmen.

Anbieter für die Anmeldung:

| Anbieter | Version 1 | Kosten | Hinweis |
| --- | --- | --- | --- |
| Passkey | ja | keine | Funktioniert ohne Konto bei einem Anbieter, auch für Personen unter 16 ohne eigenes Google-Konto |
| Google | ja | keine | Nur Scope `openid` |
| Microsoft | ja | keine | Nur Scope `openid`, privat und Schule/Arbeit |
| Discord | ja | keine | Verbreitet beim Spielen. Scope `identify` liefert auch den Benutzernamen; `truegames-id` verwirft ihn sofort. |
| GitHub | ja | keine | Ohne Scope, nur die Nutzer-ID |
| Apple | nein | 99 USD im Jahr für das Apple Developer Program | Entscheidung des Inhabers am 22.12.2026 |
| Facebook | nein | keine, aber Unternehmensprüfung bei Meta nötig | – |
| BundID | nein | – | Nur für Verwaltungsleistungen gedacht. Die Online-Ausweisfunktion braucht ein kostenpflichtiges Berechtigungszertifikat und liefert die echte Identität. Das widerspricht der Datensparsamkeit. |

Regeln:

- Ein Konto kann mehrere Anmeldungen haben, zum Beispiel Google und einen Passkey. Wer alle Anmeldungen verliert, verliert das Konto. Es gibt keine Wiederherstellung per E-Mail, denn es gibt keine E-Mail.
- Das Konto speichert: Konto-ID (Zufall), Login-Hashes, öffentliche Schlüssel der Passkeys, Erstellt- und Zuletzt-benutzt-Datum. Sonst nichts.
- Spiele kennen nur ihr `pid`. Sitze in einer Partie speichern `pid`, nicht die Konto-ID.
- Das Sitzungs-Token gilt 30 Tage. Bei jedem `hello` verlängert der Worker es, wenn das Konto noch besteht. Der Worker fragt das höchstens einmal am Tag pro `pid` bei `truegames-id` nach.
- „Konto löschen“ löscht `Account` und alle `LoginIndex`-Einträge. Laufende Partien zeigen den Sitz danach als aufgegeben.
- „Abmelden“ löscht das Token auf dem Gerät.

### 8.2 Sprachen

- Alle Texte liegen in Katalogen pro Sprache (`src/i18n/de.json`, `src/i18n/en.json`) mit festen Schlüsseln, zum Beispiel `game.pass`, `error.not_your_turn`. Im Code steht kein sichtbarer Text.
- Mehrzahl und Platzhalter laufen über `Intl.PluralRules` und benannte Platzhalter (`{count} Kästchen`). `Intl` formatiert Zahlen und Datumsangaben.
- Sprache: zuerst die Einstellung im Spiel, sonst `navigator.languages`, sonst Deutsch. Ein Wechsel wirkt sofort.
- Der Server sendet nie Text, nur Codes: Fehlercodes, Reaktions-IDs, Ende-Gründe. Jedes Gerät zeigt sie in seiner Sprache. So spielen Personen mit verschiedenen Sprachen in einer Partie.
- Der Kern liefert Kataloge für seine Fehlercodes. Ein Spiel kann sie überschreiben.
- `truegames-id` zeigt seine Seiten auf Deutsch und Englisch.
- Ein Test prüft, dass beide Kataloge dieselben Schlüssel haben.

### 8.3 Protokoll

HTTP zum Anmelden, Erstellen und Abfragen, danach eine WebSocket-Verbindung pro Gerät und Partie. JSON, höchstens 2 KB pro Nachricht, das Feld `t` nennt den Typ. Die Version steht im Pfad (`/api/v1/`). Jede Antwort nennt `pluginVersion`. Veraltete Clients fordern dann zum Neuladen auf.

**HTTP**

| Methode und Pfad | Zweck | Antwort |
| --- | --- | --- |
| `POST /api/v1/auth/exchange` | Einmal-Code und PKCE-Verifier einlösen | `{ token, expiresAt }` |
| `POST /api/v1/auth/device` | Geräte-Code anfordern | `{ userCode, deviceCode, interval }` |
| `POST /api/v1/auth/device/poll` | Geräte-Code abfragen | `{ token }` oder `428 pending` |
| `POST /api/v1/games` | Partie anlegen. Body: `options`, `seats`, als Gast `seatKeys` | `201 { code, seats }` |
| `GET /api/v1/games/:code` | Lobby-Vorschau ohne Anmeldung | `{ status, options, seats, pluginVersion }` |
| `GET /api/v1/me/games` | Eigene Partien | `{ games: [{ code, seats, status, yourTurn }] }` |
| `GET`, `PUT`, `DELETE /api/v1/me/save` | Speicherdatei des Spiels im Konto (Kapitel 8.11) | Datei oder `204`; `{ rev, at }` oder `409 conflict` |
| `POST /api/v1/games/:code/restore` | Gastgeber lädt eine ausgelagerte Partie hoch | `200` oder `409 bad_checkpoint` |
| `GET /api/v1/games/:code/ws` | WebSocket-Upgrade | `101` |
| `GET /api/v1/health` | Versionen | `{ ok, core, plugin }` |

Das Token steht im Header `Authorization: Bearer …` oder in der ersten WebSocket-Nachricht, nie in einer URL.

**WebSocket: Gerät → Server**

| `t` | Felder | Bedeutung |
| --- | --- | --- |
| `hello` | `token?`, `seatKeys?`, `lastSeq?`, `client` | Erste Nachricht. Ohne Token und Sitz-Schlüssel nur Lobby ansehen. |
| `join` | `seat`, `name`, `color`, `seatKey?` | Einladen-Sitz nehmen; mit `seatKey` als Gast |
| `claim` | `seatKey` | Angemeldet: Gastsitz an das eigene `pid` binden |
| `rename` | `seat`, `name` | Namen ändern, nur in der Lobby |
| `start` | – | Gastgeber startet. Leere Sitze werden KI. |
| `move` | `seq`, `seat`, `move` | Zug für den eigenen Sitz |
| `undo` | `seat` | Eigenen letzten Zug zurücknehmen, nur mit Option |
| `react` | `seat`, `id` (0–7) | Kurzreaktion |
| `resign`, `leave` | `seat` | Aufgeben bzw. Lobby verlassen |
| `kick` | `seat` | Gastgeber entfernt einen Sitz in der Lobby |
| `resetName` | `seat` | Gastgeber setzt einen Namen auf „Spieler N“ zurück |
| `markResigned` | `seat` | Gastgeber markiert einen Sitz als aufgegeben |
| `deleteGame` | – | Gastgeber löscht die Partie |
| `rematch` | – | Revanche |
| `ping` | – | alle 25 s |

**WebSocket: Server → Gerät**

| `t` | Felder | Bedeutung |
| --- | --- | --- |
| `welcome` | `you[]`, `snapshot`, `seq`, `token?` | Vollständiger Stand, bei Bedarf ein verlängertes Token |
| `lobby` | `seats`, `host`, `options` | Lobby geändert |
| `started` | `snapshot`, `seq`, `active` | Partie läuft |
| `moved` | `seq`, `seat`, `move`, `events`, `active` | Zug ausgeführt |
| `undone` | `seq`, `snapshot` | Zug zurückgenommen |
| `checkpoint` | `seq`, `sig` | Nur an den Gastgeber: Prüfsumme |
| `missed` | `from`, `moves[]` | Nachlieferung |
| `seat` | `seat`, `state` (`online`, `offline`, `resigned`) | Anwesenheit |
| `reaction` | `seat`, `id` | Kurzreaktion |
| `ended` | `result`, `reason`, `deleteAt` | Ergebnis |
| `rematch` | `code` | Neue Partie |
| `deleted` | – | Gastgeber hat gelöscht |
| `error` | `code`, `ref?` | `not_your_turn`, `stale_seq`, `invalid_move`, `pass_not_allowed`, `undo_not_allowed`, `archived`, `bad_seat_key`, `bad_name`, `name_taken`, `color_taken`, `game_full`, `already_started`, `rate_limited`, `update_required`, `unsupported`, `plugin_crashed` |

Stand v0.2.0: Umgesetzt sind `hello` (ohne `token`), `join`, `leave`, `kick`, `rename`, `resetName`, `start`, `move`, `undo`, `resign`, `markResigned`, `react`, `deleteGame` und `ping`. Der Server sendet den Stand nicht als `snapshot`, sondern als Felder `view`, `active`, `seq`, `status`, `result` und `canUndo`. Statt `missed` holt der Client nach einem Abbruch mit `hello` den vollen Stand. Anwesenheit steht als `online` in den Sitzen der Nachricht `lobby`. Ab v0.3.0 gibt es `rematch { code }`: Der Gastgeber legt die Revanche über HTTP an und meldet den Code im alten Raum. Der Server verteilt ihn und nennt ihn in `welcome` und in der Vorschau. Die Vorschau nennt außerdem `active` und `seq`. Kurzreaktionen sind auf eine pro 1,5 s und Gerät begrenzt. `claim`, `token`, `checkpoint`, `restore` und `/me/games` folgen mit M3a.

Regeln der Verbindung:

- Dieselbe Person darf mit mehreren Geräten verbunden sein. Alle Geräte bekommen alle Nachrichten.
- Höchstens 10 Nachrichten pro Sekunde. Sonst `rate_limited`, beim dritten Mal schließt der Server die Verbindung (Code 4008). Nach 5 ungültigen Nachrichten ebenfalls.
- WebSocket-Hibernation mit automatischer `ping`/`pong`-Antwort. Wartende Partien kosten so keine Laufzeit.
- Echtzeit, reserviert: `input { tick, data }`, `sync { tick, state | delta }`. In API 1 antwortet der Server mit `error unsupported`.

### 8.4 Datenmodell

Die Wahrheit einer Online-Partie liegt im SQLite-Speicher ihres `GameRoom`. Es gibt keine zentrale Datenbank.

**GameRoom (eines pro Partie)**

| Tabelle | Spalten | Hinweis |
| --- | --- | --- |
| `game` (1 Zeile) | `code`, `status` (`lobby`, `running`, `ended`), `plugin_version`, `options` (JSON), `host_seat`, `seq`, `active`, `state`, `result`, `created_at`, `started_at`, `last_move_at`, `ended_at`, `delete_at` | Nach jedem Zug überschrieben |
| `seats` | `seat` (PK), `kind` (`here`, `ai`, `invite`), `ai_level`, `pid` (angemeldet), `guest_hash` (Gast), `color`, `name`, `status` (`open`, `active`, `resigned`), `joined_at`, `last_seen` | Name 1 bis 16 Zeichen |
| `moves` | `seq` (PK), `seat`, `move` (JSON), `at` | Verlauf für Nachlieferung und Rückgängig |

**Gate (eines pro Spiel)**

| Tabelle | Spalten | Hinweis |
| --- | --- | --- |
| `buckets` | `key` (Hash aus IP und Tages-Salz), `kind`, `count`, `window_start` | Fenster 1 h |
| `daily` | `day`, `created`, `started`, `ended`, `logins` | Anonyme Zähler, 90 Tage |
| `games` | `code`, `host_pid`, `spontan`, `last_active_day`, `approx_bytes`, `status` | Verzeichnis für das Auslagern und die Frist von Spontan-Partien |
| `players` | `pid`, `code` | Für „Meine Partien“ |
| `saves` | `pid` (PK), `rev`, `data`, `at`, `ref`, `client`, `checked` | Eine Speicherdatei pro Konto, höchstens 1 MB (Kapitel 8.11) |

**truegames-id**

| Objekt | Inhalt |
| --- | --- |
| `Account` (eines pro Konto) | `account_id`, Login-Hashes mit Anbieter, Passkeys (`cred_id`, `public_key`, `sign_count`), `created_at`, `last_used_at`, offene Einmal-Codes (60 s) |
| `LoginIndex` (eines pro Login-Hash) | `account_id` |

### 8.5 Datenschutz

- Keine Cookies, keine Analytics, keine Fremd-Hosts außer den Login-Anbietern während der Anmeldung. Content-Security-Policy `default-src 'self'`.
- Lokale Partien: Namen bleiben auf dem Gerät. Online-Partien: Namen liegen nur in der Partie und werden mit ihr gelöscht.
- IP-Adressen speichert niemand. Das Gate nutzt einen Hash aus IP und täglich wechselndem Salz. Er verfällt nach 1 h.
- Die Konten enthalten keine Namen und keine E-Mails. Login-Hashes und `pid` sind trotzdem Pseudonyme und damit personenbezogene Daten nach DSGVO. Die DSGVO gilt also. Die Pflichten sind klein: Datenschutzhinweis, nur nötige Daten, Löschen auf Wunsch.
- Das Token im `localStorage` ist technisch nötig. Dafür braucht es keine Einwilligung (§ 25 Abs. 2 TDDDG).
- Worker-Logs aus, oder nur Fehler ohne Nachrichteninhalt.
- Der Datenschutzhinweis im Spiel und auf `truegames-id` nennt: was gespeichert wird, wie lange, dass Cloudflare und der gewählte Login-Anbieter Daten verarbeiten, wer Betreiber ist.

### 8.6 Ab 13

- Namen sind frei, 1 bis 16 Zeichen, nur Buchstaben, Ziffern, Leerzeichen und einfache Satzzeichen, keine Links oder Steuerzeichen.
- Eine kleine Sperrliste grober Schimpfwörter (Deutsch und Englisch) prüft auf Gerät und Server.
- Doppelte Namen in einer Partie sind gesperrt. Groß- und Kleinschreibung zählt dabei nicht.
- Der Gastgeber kann in der Lobby Sitze entfernen und während der Partie einen Namen auf „Spieler N“ zurücksetzen.
- Nur 8 feste Kurzreaktionen, höchstens eine alle 3 s pro Sitz, stummschaltbar.
- Keine Suche nach Fremden. Beitritt nur mit Link oder Code.
- Das Mindestalter der Login-Anbieter liegt teils über 13. Google erlaubt in Deutschland ein eigenes Konto erst ab 16, darunter nur mit Family Link (prüfen). Der Passkey braucht kein Konto bei einem Anbieter.

### 8.7 Missbrauchsschutz

| Gefahr | Gegenmaßnahme |
| --- | --- |
| Massenhaft Partien anlegen | 10 neue Partien pro `pid` und Stunde, 50 pro Tag; zusätzlich pro Adress-Hash. Spontan-Partien: 5 pro Adress-Hash und Stunde |
| Massenhaft Konten anlegen | 5 neue Konten pro Adress-Hash und Stunde |
| Codes erraten | 31^6 ≈ 887 Mio. Codes. 30 Abfragen unbekannter Codes pro Adress-Hash und Stunde |
| Fremden Sitz übernehmen | Sitze sind an `pid` oder einen Sitz-Schlüssel gebunden. Der Code erlaubt nur den Beitritt in der Lobby. |
| Nachrichten fluten | 2 KB pro Nachricht, 10 pro Sekunde, Schließen bei Wiederholung |
| Störer in der Lobby | Gastgeber entfernt Sitze. Start nur auf Knopfdruck. |
| Anstößige Namen | Zeichen- und Längenregel, Sperrliste, Gastgeber setzt Namen zurück |
| Schummeln | Server prüft jeden Zug. `seq` verhindert Doppelzüge. KI-Züge rechnet der Server. Ausgelagerte Partien tragen eine HMAC-Prüfsumme. |
| Token gestohlen | Token gilt 30 Tage und nur für ein Spiel. „Konto löschen“ oder „Überall abmelden“ macht alle Tokens ungültig. |
| Weiterleitung missbrauchen | `truegames-id` leitet nur zu fest eingetragenen Spiel-Hosts zurück. PKCE bindet den Code an die Seite, die die Anmeldung gestartet hat. |
| Partie blockieren | Aufgeben. Gastgeber markiert abwesende Sitze als aufgegeben. |

### 8.8 Offline

Das Spiel ist eine PWA. Der Service Worker cacht alle Assets. Lokale Partien brauchen nie ein Netz. Die Anmeldung und Online-Partien brauchen Netz.

Eine neue Version übernimmt er erst, wenn jede Datei zu ihrem Fingerabdruck passt (E26). Ablauf und Einbau: [versionen.md](versionen.md), „Update nur mit passenden Dateien“.

### 8.9 Dateien und TrueGames-App

Spiele speichern und öffnen Dateien, zum Beispiel eine Sicherung, einen Export oder eine Diagnose-Datei. In der Android-WebView der TrueGames-App gehen Blob-Downloads (`a[download]` mit `createObjectURL`) nicht. Darum bietet der Kern zwei Funktionen in `truegames-core/client` und `truegames-core/files` (E23):

```js
import { saveFile, openFile } from 'truegames-core/files';
const r = await saveFile({ name: 'sicherung.json', mime: 'application/json', data: text });
// r: 'saved' | 'cancelled' | 'busy' | 'error' | 'sent' | 'too_large' (App), 'download' (Browser)
const f = await openFile({ accept: '.json,application/json', as: 'text' });
// f: { name, type, size, data } oder null
```

- `data` ist ein String (Text) oder ein `Uint8Array` (binär).
- Ohne App gilt der Blob-Download wie bisher.
- `openFile` nutzt `input[type=file]`. Das geht im Browser und in der App.
- `saveFile` bereinigt den Namen: nur `A-Z a-z 0-9 . _ -` und Leerzeichen, höchstens 100 Zeichen, ohne führenden Punkt. Andere Zeichen werden zu `-`.

**Vertrag mit der App (apiVersion 2), abgestimmt mit der App-Session am 22.12.2026:**

| Richtung | Nachricht (JSON-String) | Bedeutung |
| --- | --- | --- |
| Spiel → App | `{ type: 'saveFile', id, name, mime, encoding: 'utf8' \| 'base64', data }` | Datei speichern. `id` hat höchstens 64 Zeichen. |
| App → Spiel | `{ type: 'saveFileResult', id, ok: true }` oder `{ type: 'saveFileResult', id, ok: false, error }` | Antwort über den `replyProxy`. `error` ist `cancelled`, `too_large`, `bad_request`, `busy` oder `write_failed`. Der Kern versteht auch `{ type: 'saveFileResult', id, result: 'saved' \| 'cancelled' \| 'error' }`. |
| Spiel → App | `{ type: 'diag', records }` | Diagnose (docs/diagnose.md). Die App verwirft sie stumm, wenn ihr Diagnosemodus aus ist. |

- Die App stellt `window.TrueGames` mit `apiVersion: 2` immer bereit, nur für ihre eigenen Origins (https) und nur im Hauptframe.
- Die App öffnet für `saveFile` den Dialog „Speichern unter“ (`ACTION_CREATE_DOCUMENT`). Die Person wählt den Ort, die App schreibt die Datei.
- Andere MIME-Typen lehnt die App ab, damit kein Spiel ausführbare Dateien wie `.apk` ablegt.
- Läuft schon ein Speichern-Dialog oder eine Dateiauswahl, lehnt die App ein weiteres `saveFile` sofort ab.
- Grenzen der App: höchstens 5 MB nach Dekodierung (Nachricht bis 7 MB). `mime` nur `application/json`, `text/plain` oder `application/octet-stream`. Höchstens ein Dialog zur selben Zeit, sonst `busy`. Höchstens 10 Nachrichten pro Sekunde, `diag` bis 64 KB.
- Der Kern prüft die Grenzen vorher: über 5 MB gibt `saveFile` sofort `'too_large'` zurück, andere MIME-Typen sendet er als `application/octet-stream`.
- Für `openFile` öffnet die App über `WebChromeClient.onShowFileChooser` den Dialog `ACTION_OPEN_DOCUMENT`. Die Typen kommen aus `accept`, ohne `accept` gilt `*/*`. Nur eine Datei.
- Die App setzt kein Zeitlimit. Der Kern wartet höchstens 10 Minuten und gibt dann `'sent'` zurück, damit kein Promise ewig offen bleibt.
- `diag.exportFile()` nutzt ab apiVersion 2 `saveFile`. In apiVersion 1 gehen die Einträge wie bisher als `diag` an die App.

**Kopf einer Spielstand-Datei (Empfehlung für neue Spiele, E31):**

Das Spiel bestimmt den Inhalt seiner Datei. Der Kern speichert und öffnet sie, er liest und prüft sie nicht. Ein gemeinsames Schema für den Inhalt gibt es nicht, denn die Spiele sichern Verschiedenes: eine Partie, mehrere Speicherplätze oder eine Welt mit Charakteren.

Neue Spiele mit einer JSON-Datei legen nur diesen Kopf um ihren Inhalt:

```json
{
  "app": "gezeiten",
  "format": 1,
  "version": "0.5.3",
  "savedAt": "2027-01-01T12:00:00Z",
  "data": {}
}
```

| Feld | Bedeutung |
| --- | --- |
| `app` | Kennung des Spiels, gleich der `id` im Katalog |
| `format` | Ganze Zahl ab 1. Das Spiel erhöht sie, wenn ältere Versionen die Datei nicht mehr lesen können. |
| `version` | Version des Spiels, nur zur Anzeige und Fehlersuche |
| `savedAt` | Zeitpunkt in UTC nach ISO 8601, nur zur Anzeige |
| `data` | Inhalt, den allein das Spiel festlegt |

So liest das Spiel die Datei:

1. Prüfe `app`. Eine Datei eines anderen Spiels lehnt das Spiel ab.
2. Prüfe `format`, bevor du `data` liest. Bei einer höheren Zahl meldet das Spiel: Die Datei stammt aus einer neueren Version.
3. Prüfe `data` vollständig. Eine beschädigte Datei ändert den vorhandenen Stand nicht.
4. Frage nach, bevor du einen vorhandenen Stand ersetzt. Ob das Spiel ersetzt oder zusammenführt, entscheidet es selbst.

Bestehende Spiele behalten ihr Format. Eine Umstellung bringt Spielenden nichts, und das Spiel müsste alte Dateien trotzdem weiter lesen.

### 8.10 Spielstände und Updates

Ein Update des Spiels löscht den `localStorage` nicht. Zwei Dinge können trotzdem verloren gehen: eine laufende Partie, wenn sich die Regeln ändern, und gespeicherte Daten, wenn sich ihr Format ändert (E24).

**Laufende Partien, lokal und online.** Der Kern speichert zur Zugliste den Zustand mit. `resume` in `src/shared/engine.js` setzt eine Partie so fort:

1. Der Kern spielt die Züge nach. Kommt der gespeicherte Zustand heraus, geht die Partie normal weiter.
2. Sonst gilt der gespeicherte Zustand. Hat das Plugin eine neue `version` und die Funktion `migrate`, stellt `migrate` ihn vorher um. Der Zustand wird zum Ausgangspunkt (`base`). „Rückgängig“ geht nur bis dorthin.
3. Fehlt `migrate` und hat der Zustand andere Felder als der nachgespielte, gilt der nachgespielte.

Regeln für Plugins:

- Ändern sich Regeln oder Zustand, muss `version` steigen.
- Bekommt der Zustand andere Felder oder eine andere Bedeutung, sollte das Plugin `migrate` anbieten. `from` ist die alte Regelversion oder `null`, wenn sie unbekannt ist (Online-Partien vor v0.9.0).

**Gespeicherte Daten auf dem Gerät.** `createStore` hält alle Werte eines Spiels unter einem Präfix und einer gemeinsamen Version:

```js
import { createStore } from 'truegames-core/store';
const store = createStore({
  prefix: 'kk.v1.',
  version: 2,                                   // Daten ohne Version gelten als 1
  migrate: { 2: (d) => ({ ...d, settings: { ...d.settings, sound: true } }) }, // alle Werte von 1 auf 2
  defaults: { settings: { sound: true } },      // gilt auch bei null und unlesbaren Daten
  onProblem: (code) => announce(t(`store.${code}`)), // 'full', 'blocked', 'newer', 'migrate_failed'
});
store.get('settings'); store.set('settings', s); // set liefert false, wenn nichts gespeichert ist
```

- Die Umstellung läuft beim Anlegen und ganz oder gar nicht. Scheitert sie, bleiben die alten Daten unverändert.
- Die Rückfallkopie `$backup` enthält den Stand vor der letzten Umstellung. `store.backup()` liest sie.
- Bei `status` `'failed'` oder `'newer'` liest und schreibt der Speicher nichts. Das Spiel läuft mit Standardwerten. Eine korrigierte Version kann die Daten danach umstellen.
- `'newer'` heißt: Die Daten stammen von einer neueren Version, zum Beispiel aus einem zweiten Tab. Die alte Version überschreibt sie nicht.
- Eine Sicherung als Datei ist nicht Teil davon. Dafür gibt es `saveFile` und `openFile` (Kapitel 8.9).

### 8.11 Speicherdatei im Konto

Ein Spiel kann pro Konto eine Speicherdatei auf seinem Server ablegen (E25). Der Kern nimmt die Datei an und gibt sie unverändert zurück. Er liest den Inhalt nicht. Format, Versionen, Zusammenführen und die Daten auf dem Gerät sind Sache des Spiels.

```js
const f = await auth.loadSave();            // { data, text(), rev, at } oder null
await auth.storeSave(text, f?.rev ?? 0);    // String oder Uint8Array, liefert { rev, at }
await auth.deleteSave();
```

- Die Datei hat höchstens 1 MB. Pro Konto sind 120 Ablagen in der Stunde erlaubt.
- `rev` nennt den Stand, auf dem die neue Datei beruht. Hat inzwischen ein anderes Gerät gespeichert, wirft `storeSave` den Fehler `conflict`. Das Spiel lädt dann neu, führt zusammen und legt noch einmal ab.
- Andere Fehler: `login_required`, `too_large`, `invalid`, `rate_limited`. Ohne Netz wirft `fetch`.
- `deleteSave` löscht sofort. Löscht die Person ihr Konto, löscht das Gate die Datei beim täglichen Lauf: Es fragt `truegames-id` einmal am Tag und löscht nur, wenn das Konto sicher gelöscht ist (`gone`). „Überall abmelden“ behält die Datei.
- Das Spiel nennt die Speicherdatei im Datenschutzhinweis.
- Dasselbe Format taugt für `saveFile` und `openFile` (Kapitel 8.9).
- Die Datei liegt im Gate. Eine neue Bindung oder Migration in `wrangler.toml` ist nicht nötig.

### 8.12 Navigation und Zurück-Taste

Die Navigation ist ein allgemeiner Baustein für jede Web-App. Sie kennt keine Partien und keine Pause. Ansichten und Fenster liegen als Stapel übereinander. „Zurück“ nimmt das oberste weg.

- Ein offenes Fenster schließt sich zuerst, zum Beispiel Einstellungen oder ein Dialog.
- Sonst führt „Zurück“ eine Ebene höher, nie zu einer früher besuchten Seite.
- Jede Ansicht entscheidet selbst, ob sie „Zurück“ abfängt und was dann geschieht. Der Kern gibt dafür nichts vor (E29).
- Im Menü (Startseite der App) ist der Verlauf leer. Dann zeigt die TrueGames-App „Weiterspielen oder beenden“.
- Der Knopf „Zurück“ auf der Seite und die Taste des Geräts führen zum selben Ziel.
- Das gilt auch nach Neuladen und nach einem Direktlink.

Grund: Die App geht bei „Zurück“ eine Seite zurück, solange die WebView einen Verlauf hat. Ein Link mit `href="#/"` legt das Menü als neue Seite auf den Verlauf und führt so in die Irre.

`createNavigation()` aus `truegames-core/navigation` hält den Verlauf des Browsers auf genau diesem Stapel:

```js
import { createNavigation } from 'truegames-core/navigation';
const nav = createNavigation({ parent: (hash) => (hash === '#/form' ? '#/neu' : '#/') });
nav.go('#/info');                          // Ansicht mit Adresse, löst hashchange aus
const close = nav.open(() => hideMenu());  // Fenster ohne Adresse, „Zurück“ ruft hideMenu()
close();                                   // die App hat es selbst geschlossen
nav.watch(element, { onBack: hideMenu });  // Fenster, das über hidden, open oder class auf- und zugeht
```

| Aufruf | Bedeutung |
| --- | --- |
| `createNavigation({ home, parent, links })` | `home` ist die Adresse des Menüs, `''` für Apps ohne Hash-Routen. `parent(hash)` nennt die Ansicht darunter. Links, die zu `links` passen, laufen über `go()`. |
| `go(hash)` | Ansicht wechseln. Offene Fenster schließen sich. Setze `location.hash` nicht mehr direkt. |
| `open(onBack)` | Fenster öffnen. Die Rückgabe meldet, dass die App es selbst geschlossen hat. |
| `watch(element, { onBack, isOpen })` | Beobachtet ein Element. Bleibt es nach `onBack` offen, bleibt es im Stapel. |
| `up()` | Dasselbe wie „Zurück“, für einen Knopf auf der Seite. |
| `sync()` | Nach `history.replaceState(history.state, '', …)` aufrufen. |

- Mehrere Änderungen in einem Zug zählen als eine. Ersetzt ein Fenster ein anderes, wächst der Stapel nicht.
- Fenster überleben ein Neuladen nicht. Die App meldet sie beim Start neu, wenn sie sie wieder öffnet.
- „Zurück“ abfangen: Die Ansicht meldet sich mit `open(onBack)`. Soll sie offen bleiben, ruft sie in `onBack` wieder `open(onBack)` auf. Beispiele: Ein Formular fragt nach, bevor es Eingaben verwirft. Ein Spiel pausiert die Partie. Das Verhalten beschreibt die Doku der App, bei Spielen `docs/spiel.md`.
- Das Modul zeichnet nichts und braucht keine anderen Teile des Kerns. Eine App ohne Module bindet eine Kopie der Datei ein.

Prüfung im Browser-Test: Öffne nacheinander mehrere Ansichten und gehe jedes Mal zurück ins Menü. Danach nennt `Page.getNavigationHistory` (Chrome DevTools Protocol) denselben `currentIndex` wie nach dem Start.

## 9. Architekturentscheidungen

| Nr. | Datum | Entscheidung | Begründung | Verworfen |
| --- | --- | --- | --- | --- |
| E1 | 22.12.2026 | Ein DO pro Partie, Code als DO-Name | Keine Datenbank nötig, passt zum Free-Plan | D1 mit Tabelle aller Partien |
| E2 | 22.12.2026 | Eine Instanz pro Spiel, eigener Worker, eigene Subdomain | Getrennte Limits und Daten, eigener Host für den Katalog | Ein gemeinsamer Server für alle Spiele |
| E3 | 22.12.2026 | Zugmodus jetzt, Echtzeit nur in der Schnittstelle vorgesehen | Käsekästchen braucht keine Echtzeit | Echtzeit sofort bauen |
| E4 | 22.12.2026 | KI online im DO | 30 s CPU pro Nachricht im DO, auch im Free-Plan. KI zieht auch, wenn niemand verbunden ist. Keine gefälschten KI-Züge. | KI auf einem verbundenen Gerät |
| E5 | 22.12.2026 | Hash-Routen | Codes erscheinen nicht in Server-Logs | Pfad-Routen |
| E6 | 22.12.2026 | Keine Frist für ruhende Partien; Auslagern auf das Gerät des Gastgebers nur bei Speichermangel | Wunsch des Inhabers | Löschen nach 30 Tagen |
| E7 | 22.12.2026 | Online mit Anmeldung über `truegames-id`, oder als Gast in einer Spontan-Partie | Angemeldet hängen Partien an der Person und gelten auf jedem Gerät. Als Gast spielt man spontan ohne Konto und ohne App. | Nur mit Anmeldung (zu hohe Hürde für spontane Partien); Spielerschlüssel mit Zugangslink |
| E8 | 22.12.2026 | Eigener Anmeldedienst auf einem Worker | Kostenlos, keine Server-Wartung | Keycloak (braucht einen dauerhaft laufenden Java-Server, nicht kostenlos zu betreiben) |
| E9 | 22.12.2026 | Passkey, Google, Microsoft, Discord, GitHub | Kostenlos; Passkey funktioniert ohne Konto bei einem Anbieter | Apple (99 USD im Jahr), Facebook (Unternehmensprüfung), BundID (nur Verwaltung, echte Identität) |
| E10 | 22.12.2026 | Pseudonym `pid` pro Spiel | Spiele können Personen nicht über Spiele hinweg verknüpfen | Eine Konto-ID für alle Spiele |
| E11 | 22.12.2026 | In der TrueGames-App: Custom Tab mit App-Link, dazu Passkey in der WebView, Geräte-Code als Rückfall | Google und Microsoft sperren die Anmeldung in WebViews | Anmeldung nur in der WebView |
| E12 | 22.12.2026 | Deutsch und Englisch ab Version 1, Server sendet nur Codes | Wunsch des Inhabers; gemischte Sprachen in einer Partie | Erst Deutsch, Englisch später |
| E13 | 22.12.2026 | Vorerst keine eigene Domain | Kostenlos; `workers.dev` gibt jedem Worker einen eigenen Host | Eigene Domain (rund 10 USD im Jahr) |
| E14 | 22.12.2026 | Dokumentation nach arc42 auf Deutsch mit Schreibregeln nach STE100 | Gleiches Format für alle Repos | STE100 auf Englisch |
| E15 | 22.12.2026 | Gastsitze für Spontan-Partien | Spontan mit jemandem spielen, nur über die Website, ohne Konto und ohne App | Anmeldung für alle Online-Partien |
| E16 | 22.12.2026 | `truegames-id` unter `truegames-id.byoernn.workers.dev`, bis eine eigene Domain feststeht | Kostenlos und stabil; App-Links und Passkeys hängen am Host | Kostenlose Domain (kann wegfallen) |
| E17 | 22.12.2026 | Jede Partie endet nach 7 Tagen ohne Zug, auch mit Anmeldung | Partien liegen normalerweise nicht lange offen; kein Auslagern nötig | Keine Frist für Angemeldete mit Auslagern |
| E18 | 22.12.2026 | GitHub-Anmeldung über eine GitHub App aus einem Manifest (`/setup/github`) | Der Inhaber legt die App mit einem Klick an; Zugangsdaten holt die Session über die Manifest-Umwandlung | OAuth App von Hand anlegen |
| E19 | 22.12.2026 | `truegames-id` speichert einen optionalen Benutzernamen und gibt ihn allen Spielen des Kontos | Bequem über alle Spiele; die Person wählt den Namen selbst. Mit Namen können Spiele Pseudonyme verknüpfen, das ist bewusst in Kauf genommen | Name pro Spiel |
| E22 | 22.12.2026 | Zweiter Faktor: Passkey oder Authenticator-App (TOTP), dazu Wiederherstellungscodes. Pro Konto wählbar „Zweiter Schritt bei jeder Anmeldung“; heikle Aktionen verlangen immer eine Bestätigung der letzten 10 Minuten | Wunsch des Inhabers. TOTP geht in jedem Browser, auch ohne Passkey-Unterstützung (z. B. Ecosia auf Android). Push-Bestätigung über eine App braucht eine eigene App und einen Push-Dienst | Nur Passkeys; SMS (unsicher, braucht Telefonnummer); Push-Bestätigung |
| E21 | 22.12.2026 | Diagnose über einen zentralen Mini-Collector `truegames-diag` (OTLP/HTTP JSON → Workers Logs), Spiele per Service Binding, standardmäßig aus (docs/diagnose.md) | Ein Ort für alle Diagnosedaten, kein fremder Host im Browser, Free-Plan | Logs je Spiel-Worker; externes Backend |
| E20 | 22.12.2026 | Anmeldeseite ohne stilles Weiterleiten: mit Sitzung „Weiter als …“ plus alle Wege | Die Person wählt bei jeder Anmeldung selbst; ein anderes Konto bleibt erreichbar | Mit Sitzung direkt zurück zum Spiel |
| E24 | 25.12.2026 | Spielstände überstehen Updates: Der Kern speichert den Zustand einer Partie zur Zugliste, `migrate` im Plugin, `createStore` mit Version (Kapitel 8.10) | Wunsch des Inhabers. Nur aus Zügen aufgebaut, war eine Partie nach einer Regeländerung verloren | Alte Regelversionen im Plugin behalten |
| E25 | 25.12.2026 | Eine Speicherdatei pro Konto und Spiel im Gate, Inhalt für den Kern unlesbar (Kapitel 8.11) | Wunsch des Inhabers: Das Spiel erzeugt die Datei, der Kern legt sie nur ab. Passt für jedes Spiel, ohne neue Bindung | Abgleich einzelner Werte im Kern; ein eigenes Durable Object pro Konto |
| E26 | 25.12.2026 | Der Service Worker übernimmt eine Version nur, wenn alle Dateien zu ihren Fingerabdrücken passen. Werkzeug und Vorlage liegen im Kern, jedes Spiel hat eine Kopie | Cloudflare lieferte nach einem Deploy kurz gemischte Fassungen (Polimetris Puzzles 0.9.0) | Nur `cache: 'reload'`: umgeht nur den Browser-Cache; Dateinamen mit Prüfsumme: braucht in jedem Spiel einen Build |
| E27 | 26.12.2026 | Der Verlauf enthält nur den Weg vom Menü zur Ansicht (Kapitel 8.12). Vorlage im Kern, jedes Spiel hat eine Kopie | Die Zurück-Taste führte in Polimetris, Käsekästchen und Des Würfels Wege vom Menü auf alte Seiten, statt „Weiterspielen oder beenden“ zu zeigen | Zähler im Speicher der Seite (nach Neuladen falsch); eigene Regel in der App (kennt das Menü des Spiels nicht) |
| E28 | 26.12.2026 | Navigation als Modul `truegames-core/navigation` mit Ansichten und Fenstern im selben Stapel (Kapitel 8.12). Ersetzt die Vorlage aus E27 | Wunsch des Inhabers: Web-Apps sollen sich wie gestapelte Ansichten einer Android-App verhalten. Neun von zehn Spielen binden den Kern schon ein | Kopiervorlage in jedem Spiel; Navigation API des Browsers (fehlt in älteren WebViews) |
| E29 | 26.12.2026 | Die Navigation kennt nur Ansichten und Fenster. Ob „Zurück“ zum Beispiel eine Partie pausiert, entscheidet die Ansicht im Spiel (Kapitel 8.12) | Wunsch des Inhabers: Der Kern ist in erster Linie kein Spiele-Kern, eine App muss kein Spiel sein | Pausieren als feste Regel im Kern |
| E30 | 28.12.2026 | Die Schreibregeln stehen nur noch im Skill `schreibregeln-de` (Plugin `doku`). `docs/schreibregeln.md` verweist darauf und nennt die Zusätze für TrueGames. Ergänzt E14 | Eine führende Fassung, die auch Plain Language nach ISO 24495-1 abdeckt | Kopie der Regeln in diesem Repo: muss bei jeder Änderung nachgezogen werden |
| E23 | 22.12.2026 | Dateien speichern und öffnen über `saveFile` und `openFile` im Kern; in der App über `window.TrueGames` (apiVersion 2) und die Dateiauswahl der WebView (Kapitel 8.9) | Wunsch des Inhabers: einheitlich im Kern. Blob-Downloads gehen in der Android-WebView nicht | Lösung pro Spiel; `addJavascriptInterface` |
| E31 | 01.01.2027 | Den Inhalt einer Spielstand-Datei bestimmt das Spiel. Für neue Spiele empfiehlt die Doku nur einen kleinen Kopf, ohne Code im Kern (Kapitel 8.9) | Entscheidung des Inhabers: Laden und Speichern sind unabhängig vom Inhalt. Die Inhalte der Spiele sind zu verschieden | Gemeinsames Schema für den Inhalt; Prüfung des Kopfs im Kern; bestehende Spiele umstellen |

## 10. Qualitätsanforderungen

| Szenario | Erwartung | Test |
| --- | --- | --- |
| Ein Plugin erfüllt die Schnittstelle | Konformitäts-Testkit besteht | `truegames-core/testkit` |
| Dieselbe Partie lokal und online | Gleiche Zustände nach gleichen Zügen | Gemeinsame Testfolge gegen `LocalRoom` und `RemoteRoom` (Vitest) |
| Verbindung bricht während eines Zugs ab | Kein Zug geht verloren, keiner doppelt | Vitest mit Workers-Pool (Miniflare) |
| Person wechselt das Gerät | Nach der Anmeldung zeigt „Meine Partien“ alle Partien | Vitest, Playwright |
| Spontan-Partie ohne Konto | Zwei Browser spielen eine Partie nur über den Link; `claim` übernimmt den Gastsitz nach der Anmeldung | Playwright |
| Anmeldung in der TrueGames-App | App-Link und Geräte-Code führen zum Token | Playwright mit WebView-User-Agent |
| Fremder kennt den Code einer laufenden Partie | Er kann zusehen, aber nicht ziehen | Vitest |
| 100 Partien gleichzeitig | Unter den Free-Limits | Rechnung in Kapitel 7, Lasttest lokal |
| Kein Fremd-Host | Spiel lädt nur vom eigenen Host | Playwright-Netzwerkprüfung |
| Sprachen | Gleiche Schlüssel in `de.json` und `en.json` | `node --test` |
| Offline | Start ohne Netz nach dem ersten Besuch | Playwright |

## 11. Risiken und technische Schulden

| Risiko | Folge | Gegenmaßnahme |
| --- | --- | --- |
| Google lehnt `byoernn.workers.dev` als autorisierte Domain ab (nicht bestätigt) | Kein Google-Login | Test mit der Search Console vor M3a. Passkey, Microsoft, Discord und GitHub funktionieren auch ohne. Sonst eigene Domain. |
| Google und Microsoft sperren WebViews | Anmeldung in der TrueGames-App scheitert | Custom Tab mit App-Link (6.2, Weg A), Passkey in der WebView (Weg B), Geräte-Code als Rückfall. App-Änderung nötig, wartet auf Freigabe. |
| Host von `truegames-id` ändert sich später (eigene Domain) | App-Links und Passkeys hängen am Host | Host vor dem ersten Release festlegen. Passkeys müssten sonst neu angelegt werden. |
| Personen verlieren alle Anmeldungen | Konto und Sitze sind verloren | Auf der Kontoseite zu einer zweiten Anmeldung raten. Partien laufen ohne den Sitz weiter. |
| Free-Limits erreicht | Online fällt bis 00:00 UTC aus | Begrenzungen im Gate, Hinweis im Spiel, lokal geht immer |
| Anbieter ändern Bedingungen | Ein Login fällt weg | Mehrere Anbieter und Passkey |
| Gast verliert Browserdaten | Gastsitz ist verloren | Gastgeber markiert ihn als aufgegeben. Hinweis in der Lobby: „Melde dich an, um auf anderen Geräten weiterzuspielen.“ |
| Abfragen unbekannter Codes wecken je ein Durable Object | Anfragen zählen gegen das Tageslimit | Gate sperrt nach 30 Fehlversuchen pro Adress-Hash und Stunde. Der leere `GameRoom` legt keinen Speicher an. |
| Anwesenheit (`online`) liegt nur im Speicher des Objekts | Nach dem Aufwachen gilt ein Sitz als offline, bis sich das Gerät meldet | Der Client meldet sich bei jedem Neuverbinden mit `hello` |
| Zwei Wege für Sitze (`pid` und Sitz-Schlüssel) | Mehr Code und Tests | Beide Wege nutzen dieselbe Sitzprüfung im Kern; `claim` führt sie zusammen |

## 12. Glossar

| Begriff | Bedeutung |
| --- | --- |
| Fingerabdruck | Gekürzte SHA-256-Prüfsumme einer Datei in `sw.js`. Damit erkennt der Service Worker die richtige Fassung |
| Partie | Ein Spiel von Anfang bis Ende, lokal oder online |
| Lokale Partie | Partie ohne Einladen-Sitz, läuft nur auf einem Gerät |
| Online-Partie | Partie mit mindestens einem Einladen-Sitz |
| Sitz | Platz in einer Partie mit Farbe, Name und Typ |
| Sitztyp | Hier (Person an diesem Gerät), KI, Einladen (Person auf einem anderen Gerät) |
| Gastgeber | Person, die die Online-Partie angelegt hat |
| Code | 6 Zeichen aus `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, benennt eine Online-Partie |
| Plugin | Modul eines Spiels mit seinen Regeln für den Kern |
| Kern | `truegames-core`, der spielunabhängige Teil |
| Instanz | Ein Spiel-Worker mit Kern und Plugin auf Cloudflare |
| Worker | Programm auf Cloudflare Workers |
| Durable Object (DO) | Cloudflare-Objekt mit eigenem Speicher und genau einer laufenden Instanz |
| `GameRoom` | DO einer Partie |
| `Gate` | DO für Begrenzungen und Verzeichnisse eines Spiels |
| `truegames-id` | Anmeldedienst für alle Spiele |
| Konto | Eintrag in `truegames-id` ohne echten Namen und ohne E-Mail, optional mit Benutzername |
| Bestätigung | Prüfung mit dem zweiten Faktor vor einer heiklen Aktion; gilt 10 Minuten. Ohne zweiten Faktor: erneute Anmeldung beim eigenen Anbieter |
| Heikle Aktion | Änderung am Konto: löschen, Anmeldungen oder Passkeys hinzufügen oder entfernen, Benutzername, Einstellungen zum zweiten Faktor |
| TOTP | Zeitbasierter Einmal-Code aus einer Authenticator-App (RFC 6238, 6 Ziffern, 30 Sekunden) |
| Ausgangspunkt (`base`) | Zustand, bei dem eine Partie nach einer Regeländerung weitergeht. Frühere Züge lassen sich nicht zurücknehmen |
| Umstellung | Anpassung gespeicherter Daten an das Format einer neuen Version |
| Rückfallkopie | Stand der gespeicherten Daten vor der letzten Umstellung |
| `saveFile` | Funktion des Kerns zum Speichern einer Datei; im Browser als Download, in der App über `window.TrueGames` |
| Wiederherstellungscode | Einmal gültiger Code für den Fall, dass Passkey und Authenticator-App fehlen; 10 Stück, nur als Hash gespeichert |
| Zweiter Faktor | Passkey oder Authenticator-App (TOTP). Mit „Zweiter Schritt bei jeder Anmeldung“ verlangt das Konto ihn nach jeder Anmeldung über einen Anbieter |
| Benutzername | Selbst gewählter Name im Konto (1 bis 16 Zeichen, gefiltert). Spiele erhalten ihn bei der Anmeldung und entscheiden selbst, wie sie ihn nutzen |
| Anmeldung | Verknüpfung eines Kontos mit einem Login-Anbieter oder Passkey |
| Login-Anbieter | Google, Microsoft, Discord, GitHub |
| Passkey | Anmeldung mit einem Schlüssel auf dem Gerät nach WebAuthn |
| `pid` | Pseudonym einer Person in einem Spiel |
| Gast | Person, die ohne Anmeldung an einer Online-Partie teilnimmt |
| Sitz-Schlüssel | 128 Bit Zufall im `localStorage`, bindet einen Gastsitz an ein Gerät |
| Spontan-Partie | Online-Partie, in der keine angemeldete Person sitzt |
| Sitzungs-Token | Signierter Nachweis der Anmeldung in einem Spiel, 30 Tage gültig |
| Geräte-Code | 8 Zeichen zur Anmeldung über einen anderen Browser |
| App-Link | Verifizierter Link, den die TrueGames-App statt des Browsers öffnet |
| Custom Tab | Browser-Fenster von Chrome innerhalb einer App |
| `seq` | Fortlaufende Zugnummer einer Partie |
| Auslagern | Server löscht eine ruhende Partie; der Stand liegt nur noch beim Gastgeber |
| Prüfsumme | HMAC über den Stand einer Partie, zum Wiederherstellen |
| Kurzreaktion | Einer von 8 festen Sätzen statt Chat |
| Free-Plan | Kostenloser Plan von Cloudflare Workers |
