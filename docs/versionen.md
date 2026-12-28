# Versionen und Releases

Stand: 25.12.2026

Alle TrueGames-Repos nutzen dasselbe Schema. Vorbild ist `truegames-android`; KumoMe nutzt dieselbe `version.txt`.

## Regeln

1. Die Version steht in `version.txt` im Wurzelordner, in der Form `X.Y.Z` (Semantic Versioning), ohne `v`.
2. `CHANGELOG.md` hat für jede Version einen Abschnitt `## X.Y.Z – TT.MM.JJJJ`. Der Text des Abschnitts wird zum Release-Text.
3. Ein Release entsteht so: neue Version in `version.txt` und neuer Abschnitt in `CHANGELOG.md`, dann Push auf `main`.
4. Die Action `.github/workflows/release.yml` legt dann den Tag `vX.Y.Z` und das GitHub-Release an. Hat die Version schon einen Tag, macht sie nichts.
5. Niemand legt Tags von Hand an. Ein Tag wird nie verschoben oder gelöscht.
6. Andere Stellen mit der Version lesen `version.txt` oder werden geprüft:
   - `package.json`: Feld `version` muss gleich sein.
   - Service Worker (`public/sw.js`): Cache-Name enthält `vX.Y.Z` und die Fingerabdrücke der Dateien.
   - Service Worker: Die Fingerabdrücke passen zu den Dateien. Das prüft `tools/sw-hashes.mjs --check`.
   - Android: `build.gradle.kts` liest `version.txt` als `versionName`.
7. `tools/check-version.mjs` prüft die Regeln 1, 2 und 6. Das npm-Skript `release:check` ruft es auf, bei Bedarf mit den Tests. Die Action führt `release:check` vor dem Release aus.

## Update nur mit passenden Dateien

Nach einem Deploy verteilt Cloudflare die Dateien nicht überall gleichzeitig. Für kurze Zeit kann eine Adresse neue und alte Dateien liefern. Ein Service Worker ohne Prüfung speichert dann eine Mischung, und sie bleibt bis zur nächsten Version. Beobachtet haben wir gemischte Antworten bei Polimetris Puzzles 0.9.0. Die Option `cache: 'reload'` hilft dagegen nicht, denn sie umgeht nur den Speicher des Browsers.

Regel: Der Service Worker übernimmt eine Version erst, wenn jede Datei zu ihrem Fingerabdruck passt (SHA-256, gekürzt). Sonst bleibt die bisherige Version, und der Browser versucht es später neu. Die Regel gilt für jedes Spiel, dessen Service Worker Dateien vorab speichert.

Jede Fassung hat ihren eigenen Cache. Darum enthält der Cache-Name neben der Version auch die Fingerabdrücke. Enthält er nur die Version und ändert sich eine Datei ohne neue Versionsnummer, überschreibt die Installation die Dateien der laufenden Fassung. Dann laden alte und neue Teile gemischt.

### Einbau in ein Spiel

1. Kopiere `tools/sw-hashes.mjs`.
2. Übernimm aus `templates/sw.js` die Konstante `HASHES`, die Funktion `load` und den Handler für `install`. Die Dateiliste heißt `FILES`. Übernimm auch die Zeile `const CACHE` und setze sie hinter `HASHES`. `PREFIX` und Version bleiben die des Spiels. Ruft das Spiel im Handler `skipWaiting()` auf, bleibt der Aufruf am Ende der Kette stehen.
3. Schreibe die Fingerabdrücke mit `node tools/sw-hashes.mjs`. Das ist nach jeder Änderung an einer ausgelieferten Datei der letzte Schritt.
4. Erzeugt ein Build die Dateien, rufe das Werkzeug am Ende des Builds mit der gebauten Datei auf: `node tools/sw-hashes.mjs dist/sw.js`.
5. Ergänze `release:check` um `node tools/sw-hashes.mjs --check`. Mit Build prüft der Test des Spiels die gebaute Datei.
6. Stelle im Browser-Test einen halb verteilten Deploy nach: neue `sw.js`, alte Skriptdatei. Die bisherige Version muss weiterlaufen.
7. Stelle auch eine geänderte Datei bei gleicher Versionsnummer nach. Der Cache der laufenden Fassung muss gleich bleiben.

### Nach dem Deploy

`node tools/sw-hashes.mjs --live https://<adresse>/` vergleicht die Live-Adresse mit dem Repo. Nenne eine Version erst live, wenn der Vergleich mehrmals nacheinander ohne Abweichung endet.

Achtung: Der Server muss jede Datei unverändert ausliefern. Fügt Cloudflare etwas in die Seite ein, zum Beispiel Web Analytics, passt der Fingerabdruck nie, und kein Gerät erhält das Update. Der Live-Vergleich zeigt das.

## Wann welche Stelle steigt

| Änderung | Stelle | Beispiel |
| --- | --- | --- |
| Inkompatibel (Plugin-API, Speicherformat ohne Migration, Protokoll) | X | 1.4.2 → 2.0.0 |
| Neue Funktion, kompatibel; ein Meilenstein | Y | 0.1.0 → 0.2.0 |
| Fehlerbehebung | Z | 0.2.0 → 0.2.1 |

Vor 1.0.0 darf auch Y inkompatibel steigen.

## Abhängigkeiten zwischen Repos

Ein Spiel bindet den Kern über den Tag ein: `"truegames-core": "github:byoernn/truegames-core#v0.1.0"`. Nie über einen Branch.

## Dateien für ein neues Repo

| Datei | Inhalt |
| --- | --- |
| `version.txt` | `0.1.0` |
| `CHANGELOG.md` | `# Änderungen` und ein Abschnitt pro Version |
| `.github/workflows/release.yml` | Kopie aus `truegames-core` (Web) oder `truegames-android` (App mit signierter APK) |
| `tools/check-version.mjs` | Kopie aus `truegames-core` |
| `tools/sw-hashes.mjs` | Kopie aus `truegames-core`, wenn das Spiel einen Service Worker hat |
| `public/sw.js` | nach `templates/sw.js` aus `truegames-core` |
| `package.json` | `"release:check": "node tools/check-version.mjs && node tools/sw-hashes.mjs --check"`, bei Bedarf `&& npm test` |
