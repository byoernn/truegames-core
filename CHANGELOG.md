# Änderungen

## 0.14.4 – 28.12.2026

- Behoben in der Vorlage `templates/sw.js`: Der Cache-Name enthält jetzt auch die Fingerabdrücke der Dateien. Bisher überschrieb eine neue Fassung mit gleicher Versionsnummer die Dateien der laufenden Fassung.
- Für Spiele: Übernimm die Zeile `const CACHE` aus der Vorlage und setze sie hinter `HASHES` (`docs/versionen.md`). Am Kern selbst ändert sich nichts.

## 0.14.3 – 28.12.2026

- `truegames-diag`: Clocksmith (`clocksmith`) in `SERVICES`.

## 0.14.2 – 28.12.2026

- Behoben: Der Worker schreibt die Ursache unerwarteter Fehler ins Protokoll (`server_error`), ohne Adresse und Kopfzeilen der Anfrage. Bisher ging sie verloren.
- Behoben: Eine Anfrage ohne Objekt, zum Beispiel `null`, lehnt der Server beim Anlegen mit `invalid` ab. Bisher galt sie als Serverfehler.
- Neu in `docs/betrieb.md`: So speichert Cloudflare die Fehler eines Spiels.

## 0.14.1 – 28.12.2026

- Behoben: Stürzt ein Spiel-Plugin beim Start einer Online-Partie ab, meldet der Server `plugin_crashed` statt `invalid`. Beim Anlegen lautet der Code `server_error`. Die Ursache steht nur im Protokoll des Servers.
- Behoben: Scheitert der Start, bleibt die Lobby unverändert. Bisher wurden freie Plätze trotzdem zu KI-Plätzen, und Gäste konnten nicht mehr beitreten.
- Fehlerhafte Sitzangaben beim Anlegen sind eine Ablehnung mit Code und Status 400.

## 0.14.0 – 28.12.2026

- Behoben: Stürzt ein Spiel-Plugin mit einem Programmierfehler ab, meldet der Kern jetzt `plugin_crashed` statt `invalid_move`. Die Ursache steht mit `console.error` im Protokoll, im Browser und auf dem Server. Andere Geräte bekommen nur den Code.
- Ausnahmen mit einem Text in `code` bleiben eine Ablehnung mit diesem Code.
- Beim Umstieg: Zeigt ein Spiel Texte je Fehlercode, braucht es einen Text für `plugin_crashed`.

## 0.13.1 – 26.12.2026

- Behoben: `CORE_VERSION` nannte seit 0.11.0 noch 0.10.0. Die Diagnose zeigte darum eine alte Kernversion. Ein Test vergleicht den Wert jetzt mit `version.txt`.
- Doku: `docs/standard.md` zeigt den Stand der Spiele je Baustein.

## 0.13.0 – 26.12.2026

Navigation wie in einer Android-App (E28, `docs/architektur.md`, Kapitel 8.12).
- Neu: `createNavigation()` in `truegames-core/navigation`. Ansichten und Fenster liegen als Stapel übereinander, „Zurück“ nimmt das oberste weg.
- Das Modul geht für Spiele mit und ohne Hash-Routen. Es braucht keine anderen Teile des Kerns.
- Es ersetzt die Vorlage `templates/back.js` aus 0.12.0.

## 0.12.0 – 26.12.2026

Zurück-Taste für alle Spiele (E27, `docs/architektur.md`, Kapitel 8.12).
- Neue Regel: „Zurück“ führt eine Ebene höher. Im Menü ist der Verlauf leer, und die TrueGames-App zeigt „Weiterspielen oder beenden“.
- Neu: `templates/back.js`, Vorlage für Spiele mit Hash-Routen.
- Der Kern selbst ändert sich nicht. Spiele übernehmen die Datei als Kopie.

## 0.11.0 – 25.12.2026

Update nur mit passenden Dateien (E26, `docs/versionen.md`).
- Neue Regel für alle Spiele: Der Service Worker übernimmt eine Version erst, wenn jede Datei zu ihrem Fingerabdruck passt. Kurz nach einem Deploy liefert Cloudflare einzelne Dateien noch in der alten Fassung.
- Neu: `tools/sw-hashes.mjs` schreibt die Fingerabdrücke, prüft sie vor dem Release und vergleicht nach dem Deploy die Live-Adresse.
- Neu: `templates/sw.js`, Vorlage für den Service Worker eines Spiels.
- Der Kern selbst ändert sich nicht. Spiele übernehmen beide Dateien als Kopie.

## 0.10.0 – 25.12.2026

Speicherdatei im Konto (E25, Kapitel 8.11).
- Neu in `createAuth()`: `loadSave()`, `storeSave(data, rev)` und `deleteSave()`. Der Server legt pro Konto und Spiel eine Datei bis 1 MB ab. Format und Zusammenführen sind Sache des Spiels.
- Neue Route `/api/v1/me/save` (`GET`, `PUT`, `DELETE`). Spiele müssen `wrangler.toml` dafür nicht ändern.
- `truegames-id`: `check` meldet mit `gone`, ob ein Konto gelöscht ist. Der Server eines Spiels löscht die Datei dann innerhalb von etwa einem Tag.

## 0.9.0 – 25.12.2026

Spielstände überstehen ein Update (E24, Kapitel 8.10).
- Laufende Partien: `snapshot()` und der Server speichern den Zustand mit. Lassen sich die alten Züge nach einer Regeländerung nicht mehr nachspielen, oder führen sie zu einem anderen Stand, geht die Partie beim gespeicherten Zustand weiter. „Rückgängig“ geht dann nur bis zu diesem Punkt. Alte Spielstände ohne Zustand funktionieren wie bisher.
- Neu im Plugin, freiwillig: `migrate({ state, options }, from)` stellt den Zustand einer älteren Regelversion um.
- Neu: `createStore(...)` in `truegames-core/client` und `truegames-core/store`: Speicher auf dem Gerät mit Version, Umstellung in einem Schritt, Rückfallkopie, Standardwerten auch bei `null` und einer Meldung bei vollem oder gesperrtem Speicher.

## 0.8.1 – 23.12.2026

- `truegames-diag`: Driftholm (`driftholm`) in `SERVICES`.

## 0.8.0 – 23.12.2026

- Neu: `saveFile({ name, mime, data })` und `openFile({ accept, as })` in `truegames-core/client` und `truegames-core/files` (E23, Kapitel 8.9). Im Browser speichert `saveFile` per Blob-Download. In der TrueGames-App (`window.TrueGames.apiVersion >= 2`) übergibt es die Datei als Nachricht `saveFile` an die App und wartet auf `saveFileResult`. Grenzen wie in der App: 5 MB, drei MIME-Typen, Name nur aus einfachen Zeichen.
- `createDiag().exportFile()` nutzt ab App-Version 2 `saveFile`.

## 0.7.5 – 22.12.2026

- `truegames-diag`: Stack & Siege (`stack-td`) und Polimetris (`polimetris`) in `SERVICES`.

## 0.7.4 – 22.12.2026

- `truegames-id`: Neue Oberfläche, zuerst für das Handy gebaut. Die Kontoseite zeigt jeden Bereich als Karte mit Titel, Status und Hauptaktion. Auf schmalen Bildschirmen stehen die Knöpfe untereinander und nutzen die volle Breite. Tippflächen sind mindestens 48 px hoch.
- `truegames-id`: Gefährliche Aktionen sind rot und fragen vorher nach (Entfernen, neue Wiederherstellungscodes, Konto löschen). Konto löschen steht in einer eigenen Karte am Ende.
- `truegames-id`: Die Seite mit den Wiederherstellungscodes warnt davor, die Codes zu teilen oder Screenshots davon zu verschicken.
- `truegames-id`: Die Anmeldeseite zeigt kein einzelnes „oder“ mehr, wenn nur „Weiter als …“ und „Neues Konto“ übrig sind.

## 0.7.3 – 22.12.2026

- `truegames-diag`: Querschläger (`querschlaeger`) in `SERVICES`. Der Worker des Spiels leitet `POST /api/v1/diag` per Service Binding `DIAG` weiter.

## 0.7.2 – 22.12.2026

- `truegames-id`: Verständliche Meldung, wenn ein Browser keine Passkeys anbietet. Auf Android meldet die Seite vorab einen Hinweis, wenn der Browser keinen Plattform-Authenticator hat (z. B. Ecosia). Scheitert ein Passkey dort, erklärt sie den Grund und nennt Chrome, GitHub und die Authenticator-App als Ausweg.

## 0.7.1 – 22.12.2026

- `truegames-id`, Authenticator-App einrichten: Auf Touch-Geräten steht der Knopf „In der Authenticator-App öffnen“ vor dem QR-Code, am Computer der QR-Code zuerst. Auf Android öffnet der Knopf einen `intent://`-Link mit Ersatzseite `/hilfe/authenticator`, falls keine App den Link annimmt.

## 0.7.0 – 22.12.2026

`truegames-id`: zweiter Faktor und Bestätigung für heikle Aktionen (E22).
- Authenticator-App (TOTP nach RFC 6238, 6 Ziffern, 30 s): Einrichten auf der Kontoseite mit QR-Code (SVG, Bibliothek `qrcode-generator` 1.4.4, MIT, in `id/src/vendor/`), Link `otpauth://` und Schlüssel zum Abtippen. Das Geheimnis liegt verschlüsselt im Konto; jeder Zeitschritt gilt nur einmal.
- 10 Wiederherstellungscodes (einmal gültig, nur als Hash gespeichert), beim Einrichten der App oder beim Einschalten des zweiten Schritts.
- Einstellung „Zweiter Schritt bei jeder Anmeldung“ (nur mit Passkey oder Authenticator-App): Nach einer Anmeldung über einen Anbieter und bei „Weiter als …“ folgt die Seite `/login/zweiter-schritt` mit Passkey, Code oder Wiederherstellungscode. Die Anmeldung mit Passkey selbst zählt schon als zwei Faktoren.
- Heikle Aktionen (Konto löschen, Anmeldungen und Passkeys hinzufügen oder entfernen, Benutzername, Einstellungen zum zweiten Faktor) verlangen eine Bestätigung in den letzten 10 Minuten: mit Passkey, Code oder Wiederherstellungscode. Konten ohne zweiten Faktor bestätigen mit einer erneuten Anmeldung beim eigenen Anbieter.
- Begrenzung: 10 Code-Versuche pro Konto in 15 Minuten.

## 0.6.1 – 22.12.2026

- Neuer Export `handleDiag(request, env, { service, salt? })` aus `truegames-core/server`: Diagnose-Route für Worker ohne Online-Teil (ohne GameRoom und Gate). `createGameWorker` prüft die Route jetzt vor dem Gate.
- `truegames-diag`: `SERVICES` um `bildpuzzelei`, `deswuerfelswege`, `seelenriss` und `gewaechshaus-7` erweitert.
- docs/diagnose.md: `handleDiag`, App-Abschnittszeilen als `app.section`.

## 0.6.0 – 22.12.2026

Diagnose (docs/diagnose.md, Schritte D1 bis D3):
- `src/shared/diag.js` (Export `truegames-core/diag`): Datenmodell OTLP/JSON, `redact()`, `normalize()`, `makeRecord()`, `makeRequest()`, Lauf-ID.
- Neuer Worker `truegames-diag` in `diag/`: `POST /v1/logs` (OTLP/HTTP JSON für die TrueGames-App), RPC `DiagService.ingest` für Spiel-Worker, `GET /health`. Prüft, schwärzt noch einmal, schreibt pro Eintrag eine JSON-Zeile in Workers Logs. Grenzen: 64 KB und 200 Einträge pro Anfrage, 60 Anfragen pro Stunde pro IP-Hash, 2.000 Einträge pro Lauf und Tag. Keine Browser-Origins, keine IP-Adressen.
- Spiel-Worker: Route `POST /api/v1/diag` mit Service Binding `DIAG`; `service.name` ist immer die Spiel-ID. Ohne Binding `404 diag_disabled`.
- Client: `createDiag()` mit Ringpuffer in `localStorage` (`truegames.diag.v1`, 400 KB), Versand alle 10 s und bei `pagehide`, Erfassen von `error`, `unhandledrejection`, `console.error`/`warn`, Ladezeiten und Netzfehlern der eigenen API, Datei-Export oder Übergabe an `window.TrueGames` in der App, Ende nach 24 Stunden.
- `Limiter.hit()` zählt jetzt optional mehrere Einheiten auf einmal.

## 0.5.6 – 22.12.2026

- `truegames-id`: Scheitert ein Passkey, meldet die Seite technische Angaben an `POST /passkey/report` (Fehlername, Meldung, ob das Gerät einen Plattform-Authenticator hat, Fähigkeiten des Browsers, User-Agent). Der Worker schreibt sie nur in die Logausgabe für `wrangler tail`, ohne Konto- oder IP-Bezug. Zur Fehlersuche bei Passkeys auf Android. Workers Logs für `truegames-id` eingeschaltet (`invocation_logs = false`, also ohne IP und Header); eine Session liest sie über die Workers Observability API, 7 Tage Aufbewahrung.

## 0.5.5 – 22.12.2026

- `truegames-id`: `/id.js` und `/id.css` tragen eine Kennung aus ihrem Inhalt (`?v=…`). Neue Versionen kommen sofort an; vorher hielt der Browser die alten bis zu einer Stunde.

## 0.5.4 – 22.12.2026

- `truegames-id`, Anmeldeseite mit Sitzung: Wege, die das angemeldete Konto schon nutzt, stehen nicht noch einmal da (z. B. GitHub; „Mit Passkey anmelden“, wenn das Konto einen Passkey hat). Überschrift „Oder mit einem anderen Konto anmelden“.
- Kontoseite: eigene Fehlermeldung für „Passkey hinzufügen“. Passkeys verlangen jetzt die Prüfung am Gerät (`userVerification: 'required'`, dazu `requireResidentKey: true`).
- Datum auf der Kontoseite als TT.MM.JJJJ (Deutsch).

## 0.5.3 – 22.12.2026

- `truegames-id`: Die Anmeldeseite leitet bei bestehender Sitzung nicht mehr still weiter (Entscheidung des Inhabers). Sie zeigt oben „Weiter als {Benutzername}“ und darunter alle anderen Wege, auch „Neues Konto mit Passkey“. „Weiter“ ist ein Formular mit CSRF-Feld (`POST /login/continue`).

## 0.5.2 – 22.12.2026

- Client: `auth.login()` erkennt die Android-WebView (`; wv)` oder Marke `TrueGames/` im User-Agent) und setzt dann `app=1`. truegames-id springt dann per App-Link zurück in die TrueGames-App. Vorher landete das Spiel nach der Anmeldung im Browser-Tab, und die Anmeldung galt dort statt in der App. Neu exportiert: `inAppWebView()`.
- `truegames-id`: Passkey-Fehler zeigen zusätzlich den Fehlernamen des Browsers (für die Fehlersuche).

## 0.5.1 – 22.12.2026

- `truegames-id`: `/app/callback` ist eine Seite mit dem Knopf „Zurück zur App“. Er verlinkt auf denselben App-Link, denn Chrome übergibt ihn aus dem Custom Tab zuverlässig erst nach einem Tipp (Hinweis der App-Session). Zweiter Knopf: im Browser weiterspielen. `code` und `state` müssen aus `[A-Za-z0-9._~-]` bestehen.

## 0.5.0 – 22.12.2026

- Benutzername (Entscheidung des Inhabers, E19): `truegames-id` speichert optional einen selbst gewählten Namen (Kontoseite, 1 bis 16 Zeichen, Namensfilter des Kerns). `IdService` liefert ihn als `name`.
- Spiel-Worker: `exchange`, `device/poll` und `refresh` geben `name` weiter. `refresh` mit `fresh: true` prüft sofort bei `truegames-id`.
- Client: `auth.user()` liefert `{ pid, name }`. `auth.refresh({ force: true })` holt den aktuellen Namen.
- Datenschutztext von `truegames-id` angepasst. Doppelte Nummern der Entscheidungen korrigiert (jetzt E17, E18).

## 0.4.4 – 22.12.2026

- `truegames-id`: Genauere Passkey-Fehler. Abbruch oder kein Passkey auf dem Gerät, Passkey schon vorhanden und Serverfehler mit Code haben je eine eigene Meldung.
- Test: Nach dem Löschen bekommt dieselbe GitHub-Person ein neues Konto mit neuer `pid`.

## 0.4.3 – 22.12.2026

- Frist: Auch Partien nur mit Angemeldeten enden nach 7 Tagen ohne Zug (Entscheidung des Inhabers). Auslagern entfällt für Version 1.
- `truegames-id`: Einrichtungsseite `/setup/github`. Sie legt mit einem Klick eine GitHub App aus einem Manifest an (ohne Rechte, nur Nutzer-ID). `/setup/github/done` zeigt den Einmal-Code; `/setup/github/convert` (geschützt mit einem Schlüssel aus `ID_SECRET`) löst ihn bei GitHub ein, weil die Session GitHub dafür nicht direkt erreicht. GitHub-Anmeldung live.

## 0.4.2 – 22.12.2026

- `truegames-id`: Referrer-Policy `same-origin` statt `no-referrer`. Mit `no-referrer` sendeten Browser bei Formularen „Origin: null“; Kontoseite und Geräte-Code scheiterten mit `bad_origin`. Gefunden beim ersten Live-Test.
- `truegames-id` läuft seit 22.12.2026 unter `https://truegames-id.byoernn.workers.dev` (Deploy mit Wrangler, Secrets gesetzt).

## 0.4.1 – 22.12.2026

- `claim` braucht nur noch den Sitz-Schlüssel und bindet alle Sitze mit diesem Schlüssel. `RemoteRoom.claimAll()` sendet nur, wenn ein eigener Sitz noch nicht an das Konto gebunden ist.

## 0.4.0 – 22.12.2026

- M3a: Worker `truegames-id` (`id/`): Anmeldung mit Passkey (WebAuthn ohne Bibliothek), GitHub, Discord, Microsoft, Google. Konto ohne Name und E-Mail; Login-Hashes, Passkey-Schlüssel, Zeitpunkte.
- Kontoseite `/konto`: Anmeldungen und Passkeys hinzufügen und entfernen, abmelden, überall abmelden, Konto löschen. Geräte-Code `/code` für WebViews, App-Rücksprung `/app/callback`, `assetlinks.json`, Datenschutzseite.
- Service Binding `IdService` (RPC): Einmal-Code mit PKCE einlösen, Geräte-Code, Konto prüfen. Pseudonym `pid` pro Spiel; der Konto-Verweis ist verschlüsselt.
- Spiel-Worker: `/api/v1/auth/*` (config, exchange, device, device/poll, refresh), `/api/v1/me/games`. Sitzungs-Token 30 Tage, Prüfung bei `truegames-id` höchstens einmal am Tag.
- GameRoom: Sitze an `pid`, `hello` mit Token, Beitritt ohne Sitz-Schlüssel, `claim` bindet Gastsitze ans Konto. Partien nur mit Angemeldeten haben keine 7-Tage-Frist (Sicherheitsfrist 180 Tage bis zum Auslagern). Gate: Verzeichnis `players` für „Meine Partien“, Begrenzungen pro `pid`.
- Client: `createAuth()` (Anmelden, Rücksprung, Geräte-Code, Verlängern, Abmelden, `myGames`), `createCore({ auth })`, `RemoteRoom.claimAll()`.
- Doku: `docs/betrieb.md` (Einrichten von `truegames-id`, Anbieter, Bindung im Spiel).

## 0.3.1 – 22.12.2026

- Worker: Das Salz für den Adress-Hash kommt aus dem Secret `TG_SALT`, falls gesetzt. Ein bekanntes Salz ließe sich bei IPv4 durchprobieren.
- Gate: löscht alte Zähler (älter als 24 h) zuverlässig, höchstens einmal pro Stunde.

## 0.3.0 – 22.12.2026

- Revanche online: `RemoteRoom.rematch(options)` legt beim Gastgeber eine neue Partie mit denselben Sitzen an und meldet ihren Code (`rematch`). Gäste folgen mit `followRematch()` auf ihre alten Sitze.
- Kurzreaktionen: höchstens eine pro 1,5 s und Gerät.
- Vorschau (`GET /api/v1/games/:code`) nennt zusätzlich `active`, `seq` und `rematch`. Damit zeigt „Meine Partien“, wer dran ist.

## 0.2.0 – 22.12.2026

- M4: Online-Teil ohne Anmeldung (Spontan-Partien mit Gast-Sitzen).
- Server: `createGameRoom` (Durable Object mit SQLite, Hibernation, Alarm), `Gate` (Begrenzungen, Tageszähler), `createGameWorker` (API `/api/v1/`).
- Raumlogik `RoomLogic` ohne Cloudflare-Abhängigkeit: Lobby, Beitritt als Gast, Start (leere Sitze werden KI), Züge mit `seq`, Rückgängig online, Aufgeben, Kurzreaktionen, Fristen (Lobby 24 h, 7 Tage ohne Zug, 7 Tage nach Ende).
- Client: `RemoteRoom`, `seatKeyStore`, `createCore` mit `joinRoom`, `previewRoom`, `myRemoteCodes`. Ein Einladen-Sitz legt eine Online-Partie an.
- Tests: Raumlogik in Node, Server in Miniflare (übersprungen ohne `npm install`).

## 0.1.0 – 22.12.2026

- Partie-Ablauf (`src/shared/engine.js`): Züge, Zugnummer, Aufgeben, Rückgängig, Nachspielen aus Startwert und Zugliste.
- Client-Bibliothek: `createCore`, `createRoom`, `restoreRoom` mit `LocalRoom`; KI im Web Worker.
- Testkit für Plugins und Transporte; Beispiel-Plugin Zahlenraten.
- Namensprüfung mit Sperrliste.
