# Hinweise für Claude

- Antworte auf Deutsch.
- Doku nach arc42 auf Deutsch, Schreibregeln in `docs/schreibregeln.md`. Neue Fachbegriffe zuerst ins Glossar (`docs/architektur.md`, Kapitel 12).
- Architektur: `docs/architektur.md`. Spiel Käsekästchen: Repo `byoernn/kaesekaestchen`, `docs/spiel.md`. Offene Punkte: `docs/README.md`.
- Committen, pushen und Cloudflare ändern nur auf ausdrückliche Anweisung des Inhabers. Geheimnisse nie ins Repo.
- Status: v0.1.0 (M2): `src/shared`, `src/client`, `testkit`, `examples/zahlenraten`. Kein Server-Code bis M4.
- Tests: `npm test` muss vor jedem Commit grün sein. Neue Version: `version.txt` und `CHANGELOG.md` anheben (Schema `docs/versionen.md`); die Action legt den Tag an. Keine Tags von Hand.
