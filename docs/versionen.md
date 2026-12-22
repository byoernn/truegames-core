# Versionen und Releases

Stand: 22.12.2026

Alle TrueGames-Repos nutzen dasselbe Schema. Vorbild ist `truegames-android`; KumoMe nutzt dieselbe `version.txt`.

## Regeln

1. Die Version steht in `version.txt` im Wurzelordner, in der Form `X.Y.Z` (Semantic Versioning), ohne `v`.
2. `CHANGELOG.md` hat für jede Version einen Abschnitt `## X.Y.Z – TT.MM.JJJJ`. Der Text des Abschnitts wird zum Release-Text.
3. Ein Release entsteht so: neue Version in `version.txt` und neuer Abschnitt in `CHANGELOG.md`, dann Push auf `main`.
4. Die Action `.github/workflows/release.yml` legt dann den Tag `vX.Y.Z` und das GitHub-Release an. Hat die Version schon einen Tag, macht sie nichts.
5. Niemand legt Tags von Hand an. Ein Tag wird nie verschoben oder gelöscht.
6. Andere Stellen mit der Version lesen `version.txt` oder werden geprüft:
   - `package.json`: Feld `version` muss gleich sein.
   - Service Worker (`public/sw.js`): Cache-Name enthält `vX.Y.Z`.
   - Android: `build.gradle.kts` liest `version.txt` als `versionName`.
7. `tools/check-version.mjs` prüft die Regeln 1, 2 und 6. Das npm-Skript `release:check` ruft es auf, bei Bedarf mit den Tests. Die Action führt `release:check` vor dem Release aus.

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
| `package.json` | `"release:check": "node tools/check-version.mjs"`, bei Bedarf `&& npm test` |
