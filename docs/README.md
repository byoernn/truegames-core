# Dokumentation

Stand: 22.12.2026

| Datei | Inhalt |
| --- | --- |
| [architektur.md](architektur.md) | Architektur von Kern und `truegames-id` nach arc42 |
| [kaesekaestchen/docs/spiel.md](https://github.com/byoernn/kaesekaestchen/blob/main/docs/spiel.md) | Spielbeschreibung Käsekästchen, im Repo `kaesekaestchen` |
| [schreibregeln.md](schreibregeln.md) | Aufbau und Schreibregeln für die Doku aller TrueGames-Repos |

## Offene Punkte

- [ ] Tag `v0.1.0` auf Commit `99b34b9` anlegen. Aus der Cloud-Session sind Tag-Pushes gesperrt; das muss der Inhaber tun (`git tag v0.1.0 99b34b9 && git push origin v0.1.0`).

- [ ] Google-Test mit der Search Console: Wird `truegames-id.byoernn.workers.dev` als autorisierte Domain akzeptiert? GitHub, Discord und Microsoft gehen laut Doku (Recherche in `architektur.md`, 8.1). Den Test macht der Inhaber im eigenen Google-Konto, sobald `truegames-id` läuft.
- [ ] Fingerprint von `io.github.byoernn.truegames` für `assetlinks.json` eintragen, sobald die App in der Play Console liegt (Play App Signing).
- [ ] Format-Dateien `truegames.progress` im Repo `truegames-catalog` sind noch nicht gepusht (wartet auf Freigabe des Inhabers).
