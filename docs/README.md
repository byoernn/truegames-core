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
- [ ] Eigene Domain: kostenlos (EU.org oder DigitalPlat) oder bezahlt (rund 10 USD im Jahr)? Bis dahin läuft alles unter `workers.dev`. Recherche in `architektur.md`, Kapitel 7.
- [ ] Name der `workers.dev`-Subdomain des Cloudflare-Kontos nennen (`<konto>`). Die App braucht den vollen Host für App-Links.
- [ ] Fingerprint von `io.github.byoernn.truegames` für `assetlinks.json` eintragen, sobald die App in der Play Console liegt (Play App Signing).
- [ ] App-Änderungen für die Anmeldung (Custom Tab mit App-Link, Passkey in der WebView) freigeben. Die TrueGames-App-Session baut sie erst nach Freigabe.
- [ ] Format-Dateien `truegames.progress` im Repo `truegames-catalog` sind noch nicht gepusht (wartet auf Freigabe des Inhabers).
