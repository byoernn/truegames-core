# Dokumentation: Aufbau und Schreibregeln

Stand: 22.12.2026 · Gilt für alle TrueGames-Repos

Diese Regeln legen fest, wie TrueGames-Repos ihre Dokumentation aufbauen und schreiben. Die Gliederung folgt arc42. Die Sprache ist Deutsch. Die Schreibregeln übertragen ASD-STE100 auf das Deutsche. ASD-STE100 („Simplified Technical English“) ist eine Norm für englische Texte. Für Deutsch gibt es keine gleichwertige Norm. Darum gelten hier eigene Regeln nach dem Vorbild von STE100.

## 1. Ablage im Repo

| Datei | Inhalt | Pflicht |
| --- | --- | --- |
| `README.md` | Was das Repo ist, Status, Schnellstart, Verweis auf `docs/` | ja |
| `docs/README.md` | Übersicht der Dokumente, offene Punkte | ja |
| `docs/architektur.md` | Architektur nach arc42, 12 Kapitel | ja, sobald es Code gibt |
| `docs/schreibregeln.md` | Diese Regeln, oder ein Verweis auf `truegames-core/docs/schreibregeln.md` | ja |
| `docs/spiel.md` | Bei Spielen: Regeln, Bildschirme, Bedienung, KI, Inhalte | bei Spielen |
| `docs/betrieb.md` | Deploy, Geheimnisse, Überwachung, Notfälle | sobald es einen Server gibt |
| `version.txt`, `CHANGELOG.md` | Version und Änderungen; Tag und Release legt die Action an, siehe [versionen.md](versionen.md) |

Ein kleines Repo darf alle arc42-Kapitel in `docs/architektur.md` zusammenfassen. Ein leeres Kapitel bleibt als Überschrift mit dem Satz „Noch nicht relevant.“ stehen. So sieht man, dass niemand es vergessen hat.

## 2. Gliederung nach arc42

`docs/architektur.md` hat immer diese 12 Kapitel in dieser Reihenfolge:

| Nr. | Kapitel | Inhalt |
| --- | --- | --- |
| 1 | Einführung und Ziele | Aufgabe, die 3 bis 5 wichtigsten Qualitätsziele, Beteiligte |
| 2 | Randbedingungen | Technische und organisatorische Vorgaben, Konventionen |
| 3 | Kontextabgrenzung | Was zum System gehört und was nicht, Nachbarsysteme, Schnittstellen |
| 4 | Lösungsstrategie | Die wichtigsten Entscheidungen in wenigen Sätzen |
| 5 | Bausteinsicht | Bausteine, ihre Aufgaben und Schnittstellen |
| 6 | Laufzeitsicht | Wichtige Abläufe Schritt für Schritt |
| 7 | Verteilungssicht | Wo was läuft, Konfiguration, Deploy |
| 8 | Querschnittliche Konzepte | Themen, die mehrere Bausteine betreffen: Sicherheit, Datenschutz, Sprachen, Fehler |
| 9 | Architekturentscheidungen | Entscheidungen mit Datum, Begründung und verworfenen Alternativen |
| 10 | Qualitätsanforderungen | Qualitätsszenarien und wie Tests sie prüfen |
| 11 | Risiken und technische Schulden | Bekannte Risiken mit Gegenmaßnahme |
| 12 | Glossar | Alle Fachbegriffe mit genau einer Bedeutung |

Quelle der Gliederung: arc42-Vorlage, https://arc42.org.

## 3. Schreibregeln

### Wörter

1. **Ein Begriff für eine Sache.** Nimm für dieselbe Sache immer dasselbe Wort. Schreibe nicht abwechselnd „Partie“, „Spiel“ und „Runde“.
2. **Ein Wort hat eine Bedeutung.** Nimm ein Wort nicht für zwei Dinge.
3. **Glossar.** Jeder Fachbegriff steht im Glossar (arc42-Kapitel 12). Füge einen neuen Begriff zuerst dort ein.
4. **Englische Fachwörter** nur, wenn sie etabliert sind und kein gängiges deutsches Wort existiert, zum Beispiel Worker, Durable Object, WebSocket, Token. Auch sie stehen im Glossar.
5. **Abkürzungen** beim ersten Vorkommen ausschreiben, zum Beispiel „Durable Object (DO)“. Ausnahmen: allgemein bekannte Abkürzungen wie z. B., HTTP, JSON, URL.
6. **Keine Füllwörter:** nicht „eigentlich“, „ja“, „wohl“, „gewissermaßen“, „im Prinzip“, „relativ“.
7. **Verben statt Hauptwörter.** Schreibe „Der Server prüft den Zug“, nicht „Die Durchführung der Prüfung des Zuges erfolgt durch den Server“.

### Verbindlichkeit

8. **Feste Modalwörter:**

| Wort | Bedeutung |
| --- | --- |
| muss | Pflicht. Ohne das ist die Lösung falsch. |
| darf nicht | Verbot. |
| kann | Erlaubt, aber nicht Pflicht. |
| Vorschlag: | Noch nicht entschieden. Steht dann auch unter „Offene Punkte“. |

„Soll“, „sollte“ und „möglichst“ nicht verwenden. Sie lassen offen, ob etwas Pflicht ist.

### Sätze

9. **Ein Satz, eine Aussage.**
10. **Kurze Sätze:** Beschreibungen höchstens 25 Wörter, Anweisungen höchstens 20 Wörter.
11. **Aktiv.** Nenne, wer handelt: „Das Gate zählt die Anfragen“, nicht „Die Anfragen werden gezählt“. Passiv nur, wenn der Handelnde unwichtig ist.
12. **Bedingung zuerst:** „Wenn die Verbindung abbricht, verbindet sich das Gerät neu.“
13. **Keine doppelte Verneinung.** Schreibe „erlaubt“, nicht „nicht unzulässig“.
14. **Gegenwart.** Beschreibe das System im Präsens, auch geplante Teile. Ob ein Teil schon gebaut ist, steht im Status, nicht in der Zeitform.

### Anweisungen

15. **Du-Form im Imperativ**, wie im Spiel: „Führe `npm test` aus.“
16. **Ein Schritt, eine Handlung.** Schritte nummerieren.
17. **Warnungen vor dem Schritt**, nicht danach. Beginne mit „Achtung:“ und nenne die Folge.

### Absätze und Form

18. **Absätze** behandeln ein Thema und haben höchstens 6 Sätze.
19. **Listen** für Aufzählungen, **nummerierte Listen** für Abläufe, **Tabellen** für Vergleiche und Werte.
20. **Zahlen** als Ziffern mit Einheit: 5 GB, 300 ms, 16 Zeichen. Datum als TT.MM.JJJJ, Zeit in UTC mit Zusatz „UTC“.
21. **Code, Dateien, Befehle, Schlüssel** in Backticks: `wrangler.toml`, `kk.v1.settings`.
22. **Quellen** für externe Fakten mit Link und Abrufdatum. Unbestätigte Angaben mit „(prüfen)“ kennzeichnen.
23. **Stand** in jeder Datei oben: Datum und Status (Entwurf, abgenommen, veraltet).

## 4. Beispiele

| Nicht so | Sondern so |
| --- | --- |
| Die Validierung der Züge wird serverseitig vorgenommen. | Der Server prüft jeden Zug. |
| Der Client sollte nach einem Verbindungsabbruch möglichst schnell reconnecten. | Wenn die Verbindung abbricht, verbindet sich das Gerät nach 0,5 s neu. |
| Spieler, Teilnehmer und User können einer Runde beitreten. | Personen können einer Partie beitreten. |
| Es ist nicht unmöglich, ohne Anmeldung lokal zu spielen. | Lokal spielt man ohne Anmeldung. |

## 5. Commits und Code

- Commit-Nachrichten auf Deutsch, erste Zeile höchstens 72 Zeichen, im Imperativ oder als Ergebnis: „Füge Gate hinzu“ oder „Gate begrenzt neue Partien“.
- Kommentare im Code auf Deutsch und nach denselben Regeln. Bezeichner im Code auf Englisch.
- Texte, die Spielende sehen, stehen nie im Code, sondern in den Sprachkatalogen (`de.json`, `en.json`).
