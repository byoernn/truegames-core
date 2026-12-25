# Hinweise für Claude

- Architektur: `docs/architektur.md`. Spiel Käsekästchen: Repo `byoernn/kaesekaestchen`, `docs/spiel.md`. Offene Punkte: `docs/README.md`.
- Committen, pushen und Cloudflare ändern nur auf ausdrückliche Anweisung des Inhabers. Geheimnisse nie ins Repo.
- Aufbau: `src/shared`, `src/client`, `src/server`, `id/` (Worker truegames-id), `diag/` (Worker truegames-diag), `testkit`, `examples/`. Server-Tests laufen in Miniflare (`npm install` nötig). Einrichten: `docs/betrieb.md`.
- Tests: `npm test` muss vor jedem Commit grün sein. Neue Version: `version.txt` und `CHANGELOG.md` anheben (Schema `docs/versionen.md`); die Action legt den Tag an. Keine Tags von Hand.
