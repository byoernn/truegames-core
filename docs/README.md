# Dokumentation

Stand: 22.12.2026

| Datei | Inhalt |
| --- | --- |
| [architektur.md](architektur.md) | Architektur von Kern und `truegames-id` nach arc42 |
| [spiele/kaesekaestchen.md](spiele/kaesekaestchen.md) | Spielbeschreibung Käsekästchen, zieht später ins Repo `kaesekaestchen` um |
| [schreibregeln.md](schreibregeln.md) | Aufbau und Schreibregeln für die Doku aller TrueGames-Repos |

## Offene Punkte

- [ ] Spontan-Partien (nur Gäste): Ende nach 7 Tagen ohne Zug? Vorschlag ja, weil niemand sie von einem anderen Gerät fortsetzen kann.
- [ ] Apple als Login-Anbieter: kostet 99 USD im Jahr für das Apple Developer Program. Jetzt, später oder nie?
- [ ] Prüfen, ob Google, Microsoft, Discord und GitHub OAuth-Rücksprünge auf `workers.dev`-Hosts ohne Domain-Prüfung erlauben.
- [ ] Host von `truegames-id` endgültig festlegen. Die App braucht ihn für App-Links. Vorschlag: `truegames-id.<konto>.workers.dev`, solange es keine eigene Domain gibt.
- [ ] Fingerprint von `io.github.byoernn.truegames` für `assetlinks.json` eintragen, sobald die App in der Play Console liegt (Play App Signing).
- [ ] App-Änderungen für die Anmeldung (Custom Tab mit App-Link, Passkey in der WebView) freigeben. Die TrueGames-App-Session baut sie erst nach Freigabe.
- [ ] Format-Dateien `truegames.progress` im Repo `truegames-catalog` sind noch nicht gepusht (wartet auf Freigabe des Inhabers).
