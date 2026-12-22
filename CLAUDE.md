# Hinweise für Claude

- Antworte auf Deutsch.
- Doku nach arc42 auf Deutsch, Schreibregeln in `docs/schreibregeln.md`. Neue Fachbegriffe zuerst ins Glossar (`docs/architektur.md`, Kapitel 12).
- Architektur: `docs/architektur.md`. Spiel Käsekästchen: Repo `byoernn/kaesekaestchen`, `docs/spiel.md`. Offene Punkte: `docs/README.md`.
- Committen, pushen und Cloudflare ändern nur auf ausdrückliche Anweisung des Inhabers. Geheimnisse nie ins Repo.
- Status: v0.3.0 (M4, Revanche online): `src/shared`, `src/client` (LocalRoom, RemoteRoom), `src/server` (GameRoom, Gate, Worker), `testkit`, `examples/zahlenraten`. Server-Tests laufen in Miniflare (`npm install` nötig). Anmeldung (`truegames-id`) folgt mit M3a.
- Tests: `npm test` muss vor jedem Commit grün sein. Neue Version: `version.txt` und `CHANGELOG.md` anheben (Schema `docs/versionen.md`); die Action legt den Tag an. Keine Tags von Hand.
