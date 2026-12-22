# Änderungen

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
