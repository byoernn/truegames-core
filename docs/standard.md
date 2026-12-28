# Stand der Spiele

Stand: 28.12.2026 · Status: abgenommen · Schreibregeln: [schreibregeln.md](schreibregeln.md)

Diese Datei zeigt, welches Spiel welchen gemeinsamen Baustein nutzt. Grundlage ist der Code auf `main` am 28.12.2026. Wer ein Spiel ändert, trägt die Zeile hier nach.

Seit dem 28.12.2026 nutzen alle Spiele im Katalog Kern 0.14.0 oder neuer. 0.14.1 und 0.14.2 ändern nur den Server für Online-Partien, darum nutzt sie im Katalog nur Käsekästchen. Die Diagnose nennt damit die richtige Kernversion. Driftholm nutzt seit dem 28.12.2026 Kern 0.14.2 mit Navigation, vom Inhaber auf dem Handy getestet.

Zeichen: ✓ erfüllt · ✗ fehlt · – nicht nötig · Zahl: Anmerkung unter der Tabelle

## 1. Bausteine des Kerns

| Spiel | Version | Kern | Diagnose | Navigation (E28) | Dateien (E23) | Partie nach Neuladen | Fortschritt | Update-Prüfung (E26) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Polimetris | 1.24.2 | 0.14.0, Kopie | ✓ | ✓ | ✓ 1 | ✓ | ✓ | ✓ |
| Polimetris Puzzles | 0.9.4 | 0.14.0, Kopie | ✓ 8 | ✓ | ✓ | ✓ | ✓ | ✓ |
| Käsekästchen | 0.15.3 | 0.14.2 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Bildpuzzelei | 0.16.1 | 0.14.0, Kopie | ✓ | ✓ | 2 | ✓ | ✓ | ✓ |
| Des Würfels Wege | 0.8.2 | 0.14.0 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Querschläger | 0.28.2 | 0.14.0, Kopie | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Seelenriss | 0.2.2 | 0.14.0 | ✓ | ✓ | ✓ | ✓ 3 | ✓ | ✓ |
| Gewächshaus 7 | 0.9.1 | 0.14.0 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Stack & Siege | 1.5.1 | 0.14.0, Kopie | ✓ | ✓ | ✓ | ✓ 4 | ✓ | – 5 |
| Driftholm | 1.0.0 | 0.14.2 | ✓ 6 | ✓ | – | 7 | ✗ | – 5 |

1. Polimetris sichert den Spielstand als eine Datei. Laden ersetzt den ganzen Stand.
2. Bildpuzzelei nutzt `saveFile()` nur für die Diagnose. Ein Export der Puzzle fehlt.
3. Laut Doku des Spiels geprüft: Ein Bot lädt mitten im Abstieg neu. Hier nicht wiederholt.
4. Eine laufende Welle beginnt nach dem Neuladen neu.
5. Stack & Siege lädt zuerst aus dem Netz. Driftholm hat keinen Service Worker.
6. Driftholm steht nicht im Katalog. Die Diagnose lässt sich nur als Datei speichern: Das Secret `TG_SALT` fehlt im Worker.
7. Nicht geprüft.
8. Nur Datei-Export, kein Versand. Der Dienstname fehlt in `truegames-diag`.

## 2. Repo und Release

| Spiel | `version.txt`, `CHANGELOG.md` | Action für Tag und Release | Doku nach arc42 |
| --- | --- | --- | --- |
| Polimetris | ✓ | ✓ | ✓ |
| Polimetris Puzzles | ✓ | ✓ | ✓ |
| Käsekästchen | ✓ | ✓ | ✓ |
| Bildpuzzelei | ✗ | ✗ | ✓ |
| Des Würfels Wege | ✓ | ✓ | ✓ |
| Querschläger | ✓ | ✗ | ✓ |
| Seelenriss | ✗ | ✗ | ✓ |
| Gewächshaus 7 | ✓ | ✓ | ✓ |
| Stack & Siege | ✗ | ✗ | ✓ |
| Driftholm | ✗ | ✗ | ✗ |

## 3. Grenzen der Prüfung

Alle Prüfungen liefen in Chromium mit Handy-Maßen. Die Zurück-Taste in der TrueGames-App prüft nur ein echtes Handy. Safari und Firefox sind nicht geprüft.
