# Stand der Spiele

Stand: 26.12.2026 · Status: abgenommen · Schreibregeln: [schreibregeln.md](schreibregeln.md)

Diese Datei zeigt, welches Spiel welchen gemeinsamen Baustein nutzt. Grundlage ist der Code auf `main` am 26.12.2026. Wer ein Spiel ändert, trägt die Zeile hier nach.

Die Spiele mit Kern 0.13.0 melden in der Diagnose noch die Kernversion 0.10.0. Kern 0.13.1 behebt das mit dem nächsten Release des Spiels.

Zeichen: ✓ erfüllt · ✗ fehlt · – nicht nötig · Zahl: Anmerkung unter der Tabelle

## 1. Bausteine des Kerns

| Spiel | Version | Kern | Diagnose | Navigation (E28) | Dateien (E23) | Partie nach Neuladen | Fortschritt | Update-Prüfung (E26) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Polimetris | 1.24.0 | 0.13.1, Kopie | ✓ | ✓ 1 | ✓ 2 | ✓ | ✓ | ✓ |
| Polimetris Puzzles | 0.9.3 | 0.13.0, Kopie | ✓ 9 | ✓ | ✓ | ✓ | ✓ | ✓ |
| Käsekästchen | 0.15.0 | 0.13.0 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Bildpuzzelei | 0.16.0 | 0.13.0, Kopie | ✓ | ✓ | 3 | ✓ | ✓ | ✓ |
| Des Würfels Wege | 0.8.0 | 0.13.0 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Querschläger | 0.28.0 | 0.8.1, Navigation 0.13.0, Kopie | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Seelenriss | 0.2.0 | 0.13.0 | ✓ | ✓ | ✓ | ✓ 4 | ✓ | ✓ |
| Gewächshaus 7 | 0.9.0 | 0.13.0 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Stack & Siege | 1.5.0 | 0.13.0, Kopie | ✓ | ✓ | ✓ | ✓ 5 | ✓ | – 6 |
| Driftholm | 1.0.0 | 0.8.1 | ✓ | 7 | – | 8 | ✗ | – 6 |

1. In Polimetris pausiert „Zurück“ die Partie und führt sofort ins Menü. Der Standard sieht dafür zwei Schritte vor (Kapitel 8.12).
2. Polimetris sichert den Spielstand als eine Datei. Laden ersetzt den ganzen Stand.
3. Bildpuzzelei nutzt `saveFile()` nur für die Diagnose. Ein Export der Puzzle fehlt.
4. Laut Doku des Spiels geprüft: Ein Bot lädt mitten im Abstieg neu. Hier nicht wiederholt.
5. Eine laufende Welle beginnt nach dem Neuladen neu.
6. Stack & Siege lädt zuerst aus dem Netz. Driftholm hat keinen Service Worker.
7. Driftholm steht nicht im Katalog. Die Navigation liegt im Zweig `claude/navigation`. Der Merge braucht einen Playtest durch den Inhaber.
8. Nicht geprüft.
9. Nur Datei-Export, kein Versand. Der Dienstname fehlt in `truegames-diag`.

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
