# Dokumentation

Stand: 28.12.2026

| Datei | Inhalt |
| --- | --- |
| [architektur.md](architektur.md) | Architektur von Kern und `truegames-id` nach arc42 |
| [betrieb.md](betrieb.md) | `truegames-id` einrichten, Anbieter, Bindung im Spiel |
| [kaesekaestchen/docs/spiel.md](https://github.com/byoernn/kaesekaestchen/blob/main/docs/spiel.md) | Spielbeschreibung Käsekästchen, im Repo `kaesekaestchen` |
| [schreibregeln.md](schreibregeln.md) | Ablage der Doku, Verweis auf die Schreibregeln, Zusätze für TrueGames |
| [standard.md](standard.md) | Welches Spiel nutzt welchen Baustein des Kerns |
| [versionen.md](versionen.md) | Versionen und Releases: `version.txt`, `CHANGELOG.md`, Action legt Tag an, Update nur mit passenden Dateien (für alle Repos) |

## Offene Punkte

- [x] Navigation (E28) in die Spiele des Katalogs übernommen (26.12.2026). Polimetris folgte mit 1.24.0. Driftholm folgte am 28.12.2026 nach dem Spieltest.
- [ ] Eigener Cache je Fassung (Vorlage ab 0.14.4) in die Spiele übernehmen, jeweils mit ihrer nächsten Version: Clocksmith, Querschläger, Gewächshaus 7, Des Würfels Wege, Käsekästchen, Polimetris, Polimetris Puzzles. Stack & Siege hat die Schwachstelle auch, lädt aber zuerst aus dem Netz.
- [x] Update-Prüfung (E26) in alle Spiele mit Service Worker und Cache zuerst übernommen (26.12.2026), siehe [standard.md](standard.md).
- [ ] Lücken aus [standard.md](standard.md) schließen: Export des Spielstands in Bildpuzzelei, Release-Schema in Bildpuzzelei, Seelenriss, Stack & Siege, Querschläger und Driftholm.

- [ ] Deploy eines Spiels mit dem Online-Teil (v0.2.0) auf `workers.dev`: wartet auf Freigabe des Inhabers.
- [ ] Google-Test mit der Search Console: Wird `truegames-id.byoernn.workers.dev` als autorisierte Domain akzeptiert? GitHub, Discord und Microsoft gehen laut Doku (Recherche in `architektur.md`, 8.1). Den Test macht der Inhaber im eigenen Google-Konto, sobald `truegames-id` läuft.
- [ ] Fingerprint von `io.github.byoernn.truegames` für `assetlinks.json` eintragen, sobald die App in der Play Console liegt (Play App Signing).
- [ ] Format-Dateien `truegames.progress` im Repo `truegames-catalog` sind noch nicht gepusht (wartet auf Freigabe des Inhabers).
- [x] `truegames-id` deployt und Secrets gesetzt (22.12.2026, Wrangler mit API-Token). Zum Start nur Passkeys.
- [x] GitHub eingerichtet (22.12.2026): GitHub App `truegames-anmeldung`.
- [ ] Play-Store-Version der App (`io.github.byoernn.truegames`): Fingerprint aus Play App Signing in `ANDROID_APPS` (id/wrangler.toml) eintragen, sobald die App in der Play Console liegt. Die GitHub-Version ist verknüpft (Google meldet `linked: true`).
- [ ] Anbieter Discord, Microsoft, Google einrichten (Inhaber, docs/betrieb.md, Kapitel 2). Danach Google-Test mit der Search Console.
- [ ] `truegames-id` deployt nicht automatisch. Neue Versionen deployt eine Session mit `npx wrangler deploy --config id/wrangler.toml`, oder der Inhaber verbindet den Worker mit Workers Builds.
- [ ] Konto löschen: Laufende Partien zeigen den Sitz noch nicht als aufgegeben. Das Spiel merkt das Löschen erst beim Verlängern des Tokens.
- [x] Frist: Jede Partie endet nach 7 Tagen ohne Zug, auch mit Anmeldung (Entscheidung des Inhabers, 22.12.2026). Auslagern entfällt für Version 1.
- [x] Diagnose-Collector `truegames-diag` gebaut und deployt (22.12.2026, docs/diagnose.md, E21).
- [ ] Eigener API-Token nur zum Lesen von Workers Observability (Inhaber). Bis dahin liest die Session mit dem vorhandenen Token.
- [x] Passkey auf Android: „Passkey hinzufügen“ scheiterte im Custom Tab, weil der Standardbrowser Ecosia keinen Plattform-Authenticator meldet. In Chrome geht es. Vorschlag an die App: Anmeldung bevorzugt in Chrome öffnen.
- [x] Zweiter Faktor (E22): Authenticator-App (TOTP), Wiederherstellungscodes, „Zweiter Schritt bei jeder Anmeldung“, Bestätigung für heikle Aktionen.
- [ ] Später möglich: Push-Bestätigung in der TrueGames-App (Anmeldung auf einem anderen Gerät mit „Zulassen“ bestätigen). Braucht einen Push-Dienst und eine Entscheidung des Inhabers.
- [ ] Entscheidung des Inhabers: Braucht TrueGames die Grenze „ab 13“ noch? Jedes Spiel nennt seine Altersempfehlung jetzt selbst. Die Grenze regelt also keine Inhalte mehr, nur noch Daten. Analyse aus der Session Gewächshaus 7, keine Rechtsberatung:
  - Auch ein Konto ohne Namen und E-Mail verarbeitet personenbezogene Daten: die Kennung von Passkey oder Anbieter und das Pseudonym `pid`, dazu optional den Benutzernamen (E19). Den Benutzernamen wählt die Person selbst, er ist nicht der Name beim Anbieter, und alle Spiele des Kontos erhalten ihn.
  - Bei Einwilligung gilt Art. 8 DSGVO, in Deutschland ab 16. Bei Vertrag als Rechtsgrundlage (Art. 6 Abs. 1 b) gilt Art. 8 nicht. Die 13 kommt eher aus COPPA (USA).
  - Google, Microsoft, Discord und GitHub haben eigene Mindestalter.
  - Die Schutzregeln (kein Chat, 8 Kurzreaktionen, gefilterte Namen) gelten unabhängig vom Alter.
  - Vorschlag: lokal ohne Grenze, Gast-Partie vermutlich ohne Grenze, Konto ohne Grenze, ab 13 oder ab 16, je nach Rechtsgrundlage. Vorher prüft jemand mit Fachwissen zum Datenschutz.
  - Ebenfalls offen beim Inhaber: Darf der Katalog künftig auch Spiele mit USK 16 oder 18 aufnehmen?
- [ ] Passkey-Attestation wird nicht geprüft (Attestation „none“). Das reicht für Anmeldungen.
