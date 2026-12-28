# Diagnose: Entwurf

Status: vom Inhaber abgenommen am 22.12.2026, mit den Vorschlägen aus Kapitel 12. D1 bis D3 in Kern 0.6.0 umgesetzt, `truegames-diag` live. D5 (App) in TrueGames 0.5.0. D4 (Käsekästchen) folgt.

Dieses Dokument beschreibt einen gemeinsamen Diagnose-Baustein für alle TrueGames-Spiele und die TrueGames-App. Mit ihm können Cloud-Sessions Fehler und Laufzeitverhalten auswerten. Das Datenmodell folgt OpenTelemetry (OTel).

## 1. Ziele und Grenzen

- Ein Format für alle: OTLP/JSON mit LogRecords. Online-Versand und Datei-Download haben denselben Inhalt.
- Diagnose ist standardmäßig aus. Nur die Person selbst schaltet sie ein. Solange sie läuft, zeigt das Spiel oder die App einen sichtbaren Hinweis.
- Kein Tracking: keine IP-Adresse, keine Namen, kein Freitext, keine Bilder, keine Tokens, keine Spielinhalte.
- Kein fremder Host im Browser. Spiele senden nur an die eigene Origin.
- Kein volles OTel-SDK im Browser. Ein kleines Modul im Kern reicht.
- Cloudflare Free-Plan.

Nicht Teil von Version 1: Traces, echte OTel-Metriken, Export an ein externes Backend. Der Export kommt höchstens später und nur nach Freigabe (Kapitel 9).

## 2. Überblick

```
Spiel im Browser ──POST /api/v1/diag──▶ Worker des Spiels ──Service Binding──┐
                                                                             ▼
TrueGames-App ────POST /v1/logs─────────────────────────────────▶ truegames-diag (Mini-Collector)
                                                                             │ console.log(JSON) pro LogRecord
                                                                             ▼
                                                                    Workers Logs (7 Tage)
                                                                             ▲
Cloud-Session ──Workers Observability API (Token)────────────────────────────┘
```

- **`truegames-diag`** ist ein eigener kleiner Worker unter `https://truegames-diag.byoernn.workers.dev`. Er nimmt OTLP/HTTP JSON an (`POST /v1/logs`) und schreibt jeden LogRecord als eine JSON-Zeile in Workers Logs. Nur dieser Worker speichert Diagnose-Einträge. Workers Logs nutzen auch `truegames-id`, Käsekästchen und Seelenriss, aber nur für Fehler des Servers (docs/betrieb.md).
- **Spiele** senden an `/api/v1/diag` beim eigenen Worker. Der Kern leitet die Anfrage per Service Binding an `truegames-diag` weiter. So bleibt der Browser auf der eigenen Origin, und die Worker der Spiele brauchen kein eigenes Logging.
- **Die App** hat keine eigene Origin. Sie sendet direkt an `truegames-diag`.
- **Cloud-Sessions** lesen die Einträge über die Workers Observability REST API (`POST /accounts/{id}/workers/observability/telemetry/query`) und filtern nach der Lauf-ID.

Warum ein eigener Worker: Cloudflare hat keinen OTLP-Collector, der Daten von außen annimmt. Cloudflare exportiert nur die eigenen Logs eines Workers per OTLP (Beta, ohne Protobuf und ohne Metriken). Ein Worker als Mini-Collector schließt diese Lücke. Mit einem zentralen Worker liegen alle Diagnosedaten an einem Ort, und eine Abfrage findet alles.

## 3. Datenmodell

### 3.1 Format

Eine Sendung ist ein OTLP `ExportLogsServiceRequest` als JSON (OTLP/HTTP JSON, Feldnamen in lowerCamelCase):

```json
{
  "resourceLogs": [{
    "resource": { "attributes": [
      { "key": "service.name", "value": { "stringValue": "kaesekaestchen" } },
      { "key": "service.version", "value": { "stringValue": "0.7.0" } },
      { "key": "truegames.run", "value": { "stringValue": "DG7K3MQ9XF" } },
      { "key": "truegames.core.version", "value": { "stringValue": "0.5.0" } },
      { "key": "browser.language", "value": { "stringValue": "de" } }
    ]},
    "scopeLogs": [{
      "scope": { "name": "truegames.diag", "version": "1" },
      "logRecords": [{
        "timeUnixNano": "1797972821610000000",
        "severityNumber": 17,
        "severityText": "ERROR",
        "body": { "stringValue": "TypeError: x is undefined" },
        "attributes": [
          { "key": "event.name", "value": { "stringValue": "js.error" } },
          { "key": "code.filepath", "value": { "stringValue": "/src/ui/board.js" } },
          { "key": "code.lineno", "value": { "intValue": "212" } }
        ]
      }]
    }]
  }]
}
```

### 3.2 Resource

| Attribut | Pflicht | Inhalt |
|---|---|---|
| `service.name` | ja | Spiel-ID (`kaesekaestchen`) oder `truegames-app` |
| `service.version` | ja | Version aus `version.txt` |
| `truegames.run` | ja | Lauf-ID, zufällig pro Einschalten (Kapitel 5.2) |
| `truegames.core.version` | Spiele | Version des Kerns |
| `os.version`, `device.model.name`, `webview.version` | App | wie heute im App-Protokoll |
| `browser.language` | nein | Sprache der Oberfläche (`de`, `en`) |

`session.id` aus den OTel-Konventionen ist nicht nötig: Die Lauf-ID erfüllt diesen Zweck. Die App kann `session.id` zusätzlich pro Spielsitzung setzen.

### 3.3 LogRecord

| Feld | Inhalt |
|---|---|
| `timeUnixNano` | Zeitpunkt beim Client, als String |
| `severityNumber`, `severityText` | DEBUG 5, INFO 9, WARN 13, ERROR 17, FATAL 21 |
| `body.stringValue` | kurzer Text, höchstens 2 KB nach Schwärzung |
| `attributes` | nur Schlüssel aus der Liste in 3.4 |

### 3.4 Erlaubte Attribute

Der Collector verwirft alle anderen Schlüssel. So kann kein Spiel aus Versehen persönliche Daten senden.

| Schlüssel | Bedeutung |
|---|---|
| `event.name` | Art des Eintrags, z. B. `js.error`, `js.rejection`, `page.load`, `perf.fps`, `net.error`, `room.reconnect`, `ai.slow` |
| `code.filepath`, `code.lineno`, `code.column`, `exception.type`, `exception.stacktrace` | Fehlerort; Stacktrace höchstens 4 KB, URLs ohne Query |
| `url.path` | Pfad ohne Query und Fragment; die Hash-Route nur bis zum ersten `?` |
| `http.request.method`, `http.response.status_code` | bei Netzfehlern |
| `truegames.metric.name`, `truegames.metric.value`, `truegames.metric.unit` | einfache Messwerte (3.5) |
| `truegames.tag`, `truegames.entry_id` | App: Tag aus dem App-Protokoll und Bibliotheks-ID des Spiels (z. B. `cat-kaesekaestchen`), damit ein Eintrag einem Spiel zugeordnet werden kann |
| `truegames.room.mode` | `local` oder `remote`; nie der Partie-Code |
| `user_agent.original` | nur einmal pro Lauf, im Eintrag `diag.start` |

Neue Schlüssel kommen nur mit einer neuen Kernversion dazu.

### 3.5 Messwerte

Cloudflare exportiert keine OTel-Metriken. Darum ist ein Messwert ein LogRecord mit `event.name = "metric"` und den Attributen `truegames.metric.*`. Beispiele:

| Name | Einheit | Quelle |
|---|---|---|
| `page.load` | ms | `PerformanceNavigationTiming` (`loadEventEnd`) |
| `page.ttfb` | ms | `responseStart` |
| `perf.fps` | 1/s | Mittelwert über 5 s, nur wenn das Spiel misst |
| `perf.longtask` | ms | `PerformanceObserver('longtask')`, wo vorhanden |
| `ws.rtt` | ms | Antwortzeit `ping`/`pong` des RemoteRoom |
| `ai.think` | ms | Rechenzeit der KI im Web Worker |

## 4. Schwärzung

Eine gemeinsame Funktion `redact()` im Kern läuft zweimal: im Client vor dem Speichern und im Collector vor dem Schreiben. App und Spiele schwärzen nach denselben Regeln.

1. URLs in allen Strings: Query und Fragment fallen weg. Das gilt auch für den Hash nach `?` (Einmal-Code beim Anmelde-Rücksprung).
2. Tokens: Zeichenfolgen aus Base64url mit mehr als 32 Zeichen, Muster `xxx.yyy` signierter Tokens und `Bearer …` werden zu `[redacted]`.
3. Partie-Codes (6 Großbuchstaben nach `#/spiel/` oder `?code=`) werden zu `[code]`.
4. Länge: `body` höchstens 2 KB, Stacktrace höchstens 4 KB, jeder andere String höchstens 256 Zeichen.
5. Attribute außerhalb der Liste in 3.4 fallen weg.
6. App: Die Textprobe der Spielseite (`[probe]`) fällt beim Senden und beim Export weg. Sie kann Spielernamen enthalten.

Regeln für Entwickler, die der Kern nicht erzwingen kann. Ein Spiel darf an `diag.log()` nie übergeben:
- Namen aus Sitzen, Benutzernamen, `pid`,
- Partie-Codes, Sitz-Schlüssel, Tokens,
- Freitext aus Eingabefeldern, Bilder, Spielstände.

Konsolenmeldungen erfasst das Modul nur mit `console.error` und `console.warn`, und auch diese laufen durch `redact()`.

## 5. Client-Modul im Kern

### 5.1 Schnittstelle

`truegames-core/client` exportiert `createDiag()`:

```js
const diag = createDiag({ service: 'kaesekaestchen', version: '0.7.0', endpoint: '/api/v1/diag' });
diag.active            // true, solange die Diagnose läuft
diag.run               // Lauf-ID oder null
diag.start()           // einschalten: neue Lauf-ID, Hinweis anzeigen
diag.stop()            // ausschalten, Puffer leeren
diag.log('INFO', 'room.reconnect', 'WebSocket neu verbunden', { 'truegames.room.mode': 'remote' })
diag.metric('ai.think', 84, 'ms')
diag.exportFile()      // Datei speichern (Kapitel 7); in der App gehen die Einträge an window.TrueGames
diag.on(fn)            // Änderungen von active melden (für den Hinweis in der Oberfläche)
```

Bei ausgeschalteter Diagnose tun `log()` und `metric()` nichts. Sie kosten fast keine Zeit, und das Modul registriert keine globalen Handler.

### 5.2 Ein- und Ausschalten

- Schalter in den Einstellungen des Spiels: „Diagnose“. Zusätzlich `?diag=1` in der Adresse; das Spiel fragt dann einmal nach.
- Beim Einschalten entsteht eine Lauf-ID: 10 Zeichen aus dem Alphabet ohne verwechselbare Zeichen, z. B. `DG7K3MQ9XF`.
- Solange die Diagnose läuft, zeigt das Spiel oben ein kleines Band „Diagnose aktiv · DG7K3MQ9XF“ mit den Knöpfen „Datei speichern“ und „Beenden“.
- Nach 24 Stunden schaltet sich die Diagnose von selbst aus.
- Beim Einschalten erfasst das Modul: `window.onerror`, `unhandledrejection`, `console.error`, `console.warn`, Ladezeiten, Netzfehler von `fetch` in den eigenen API-Aufrufen, Wiederverbindungen des RemoteRoom.

### 5.3 Puffer und Versand

- Ringpuffer in `localStorage` unter `truegames.diag.v1`, höchstens 400 KB, wie das App-Protokoll. Ältere Einträge fallen zuerst weg.
- Versand alle 10 s und beim Verlassen der Seite (`pagehide`, `fetch` mit `keepalive`), höchstens 64 KB und 200 LogRecords pro Sendung.
- Versand nur online und nur bei laufender Diagnose. Offline bleibt alles im Puffer, bis die Verbindung zurück ist.
- Der Puffer bleibt auch nach dem Versand bis zum Beenden erhalten. So enthält die Datei immer alle Einträge des Laufs.

## 6. Server

### 6.1 Route im Worker des Spiels

`createGameWorker()` bekommt die Route `POST /api/v1/diag`:
- Sie nimmt nur `application/json` bis 64 KB an.
- Sie setzt `service.name` selbst auf die Spiel-ID. Ein Client kann sich so nicht als anderes Spiel ausgeben.
- Sie leitet per Service Binding `DIAG` an `truegames-diag` weiter (RPC `DiagService.ingest(payload, { source })`).
- Ohne Binding antwortet sie mit `404 diag_disabled`. Das Spiel zeigt dann nur den Datei-Export an.
- Spiele ohne Online-Teil (ohne GameRoom und Gate) nutzen `handleDiag(request, env, { service })` aus `truegames-core/server` in ihrem eigenen Worker. Vertrag und Prüfung sind dieselben.

### 6.2 Mini-Collector `truegames-diag`

| Punkt | Festlegung |
|---|---|
| Endpunkte | `POST /v1/logs` (OTLP/HTTP JSON, für die App), RPC `DiagService.ingest` (für Spiele), `GET /health` |
| Format | nur JSON (`application/json`); Protobuf antwortet mit `415` |
| Größe | höchstens 64 KB pro Anfrage, höchstens 200 LogRecords |
| Prüfung | Struktur nach 3.1, Pflichtattribute nach 3.2, `service.name` aus einer festen Liste (Spiele aus `wrangler.toml`, dazu `truegames-app`) |
| Schwärzung | `redact()` aus dem Kern, noch einmal auf dem Server |
| Schreiben | pro LogRecord ein `console.log(JSON.stringify({ diag: 1, run, service, version, severity, event, body, attrs, t }))`; Workers Logs indiziert die Felder |
| Antwort | `200 { "run": "DG7K3MQ9XF", "accepted": 42, "rejected": 0 }`; `run` ist die Referenz für die Cloud-Session |
| Missbrauchsschutz | keine Anmeldung. Begrenzung pro Hash der IP-Adresse (Limiter-DO wie in `truegames-id`, Salz täglich neu): 60 Anfragen pro Stunde und 2.000 LogRecords pro Lauf und Tag. Darüber `429` |
| CORS | `POST /v1/logs` erlaubt keine Browser-Origins. Die App sendet aus nativem Code, nicht aus der WebView |
| IP-Adresse | wird nie geschrieben. `invocation_logs = false`, damit Cloudflare keine Request-Metadaten zu jeder Anfrage speichert |

Konfiguration:

```toml
name = "truegames-diag"
main = "src/index.js"
workers_dev = true

[observability.logs]
enabled = true
head_sampling_rate = 1
invocation_logs = false
```

### 6.3 Aufbewahrung und Grenzen von Cloudflare

Stand der Cloudflare-Dokumentation vom 22.12.2026:
- Workers Logs speichert 7 Tage. Eine kürzere Frist lässt sich nicht einstellen. Darum steht im Datenschutztext „höchstens 7 Tage“.
- Free-Plan: 0,5 GB Aufnahme pro Tag für das ganze Konto. Danach nimmt Cloudflare bis 00:00 UTC nichts mehr an. Ein Diagnoselauf mit 2.000 Einträgen hat etwa 1 MB. Das reicht für viele Läufe pro Tag.
- Ein einzelner Log-Eintrag darf höchstens 256 KB groß sein.
- Die Abfrage-API erlaubt 1.200 Anfragen pro 5 Minuten.

### 6.4 Liste der Spiele (`SERVICES`)

`truegames-diag` ist ein eigenständiger Dienst. Jedes Spiel spricht ihn selbst an, über ein eigenes Service Binding `DIAG`. Der Collector nimmt nur Einträge von Spielen an, die in `SERVICES` in `diag/wrangler.toml` stehen. Für die App gilt zusätzlich `truegames-app`.

- Die Liste gilt für beide Wege: `POST /v1/logs` (App) und RPC `DiagService.ingest` (Spiele).
- Ein neues Spiel schaltet der Inhaber bewusst frei. Dafür kommt die Spiel-ID in `SERVICES`, und `truegames-diag` wird neu deployt (eine neue Patch-Version des Kerns).
- Das Spiel richtet seine Seite selbst ein: Route `POST /api/v1/diag` mit `handleDiag()` aus `truegames-core/server`, Service Binding `DIAG` auf `truegames-diag` (Entrypoint `DiagService`) und das Secret `TG_SALT`.
- Ein Spiel, das nicht in der Liste steht, bekommt `400 bad_service`.

## 7. Datei-Export (offline)

- Der Inhalt ist derselbe wie beim Versand: ein `ExportLogsServiceRequest` mit allen LogRecords des Puffers, nach der Schwärzung.
- Dateiname: `truegames-diag-<service>-<run>.json`.
- Eine Cloud-Session kann die Datei direkt lesen. Die Datei lässt sich auch später an `POST /v1/logs` senden.

**Im Browser:** Download über einen Blob-Link (`<a download>`).

**In der TrueGames-App:** Die Android-WebView lädt Blob-Links nicht ohne Hilfe herunter. Ein `DownloadListener` erhält nur die Blob-URL, nicht den Inhalt. Darum übergibt das Spiel seine Einträge an die App (Spezifikation der App, Abschnitt 19.4, abgestimmt mit der App-Session):
- Transport: `WebViewCompat.addWebMessageListener`. Kein `addJavascriptInterface`, denn das gilt in jedem Frame und für jede Origin. Beim WebMessageListener lässt die WebView nur freigegebene Origins zu, und jede Nachricht trägt die geprüfte Origin des Absenders.
- Freigegebene Origins: genau die `allowedHosts` des Katalog-Eintrags, kein Platzhalter.
- Die App stellt das Objekt `window.TrueGames` bereit, mit `window.TrueGames.apiVersion`. Es gibt das Objekt nur, solange der Diagnosemodus in der App eingeschaltet ist.
- Das Spiel sendet `window.TrueGames.postMessage(JSON.stringify({ type: 'diag', records: [/* OTLP LogRecords */] }))`. Fire-and-forget, ohne Rückgabewert. Später kommen `{ type: 'achievement' }` und `{ type: 'progress' }` dazu.
- Grenzen in der App: höchstens 64 KB je Nachricht und 10 Nachrichten pro Sekunde. Die App nimmt nur Attribute aus der Liste in 3.4. Die Resource setzt die App selbst (`service.name` = Spiel-ID, `session.id`) und überschreibt Angaben des Spiels zu Gerät und App.
- Die App hängt die Einträge an ihr eigenes Protokoll an. So enthält eine App-Datei beides: App und Spiel.

Ab apiVersion 2 speichert `diag.exportFile()` die Datei über `saveFile` (docs/architektur.md, Kapitel 8.9). `diag.exportFile()` und das laufende Protokoll prüfen `window.TrueGames?.apiVersion`. Gibt es das Objekt, sendet das Modul seine LogRecords zusätzlich an die App. Ohne Objekt nutzt das Modul den Blob-Download.

## 8. TrueGames-App

Was die Session der App aus diesem Entwurf braucht:

| Frage | Antwort |
|---|---|
| URL | `https://truegames-diag.byoernn.workers.dev/v1/logs` |
| Format | OTLP/HTTP JSON (`application/json`), wie 3.1 |
| Anmeldung | keine. Schutz durch Ratenbegrenzung pro IP-Hash (6.2) |
| Größe | höchstens 64 KB und 200 LogRecords pro Anfrage. Die App teilt größere Protokolle in mehrere Anfragen mit derselben Lauf-ID |
| Aufbewahrung | höchstens 7 Tage (Workers Logs) |
| Referenz | die Lauf-ID `truegames.run` (10 Zeichen). Die App erzeugt sie selbst und zeigt sie nach dem Senden an |
| Abbildung | eine Zeile des App-Protokolls = ein LogRecord. Severity aus dem Tag: `js-error` = ERROR, `absturz` = FATAL, `netz` und `http` = WARN, sonst INFO. Attribute `truegames.tag`, `event.name` (`app.<tag>`, Abschnittszeilen `[----]` ab App 0.5.1 als `app.section`), `truegames.entry_id` (Bibliotheks-ID des Spiels) |
| Schwärzung | Kapitel 4, vor allem: `[probe]` entfernen, Query und Fragment aller URLs entfernen |
| Versand | nur von Hand: Knopf „An Diagnose senden“ mit Vorschau. Lokal bleibt alles wie bisher |

## 9. Später, nur nach Freigabe

- OTLP-Export von `truegames-diag` an ein Backend wie Grafana Cloud. Cloudflare unterstützt das als Beta über Destinations in `wrangler.toml` (nur Logs und Traces, kein Protobuf). Das ist ein fremder Empfänger und braucht eine eigene Entscheidung und einen neuen Datenschutztext.
- Traces für den GameRoom (Zug, KI, Speicherzugriffe).

## 10. Datenschutz

Text für die Info-Seite jedes Spiels und für die App. Deutsch:

> Diagnose (freiwillig, standardmäßig aus): Wenn du sie einschaltest, speichert das Spiel technische Einträge in diesem Browser, zum Beispiel Fehlermeldungen und Ladezeiten. Solange sie läuft, sendet es diese Einträge an den Diagnosedienst von TrueGames bei Cloudflare. Gespeichert sind nur eine zufällige Lauf-ID, die Version, der Browsertyp und die technischen Einträge. Keine IP-Adresse, keine Namen, keine Partie-Codes, keine Eingaben. Cloudflare löscht die Einträge nach höchstens 7 Tagen. „Beenden“ schaltet die Diagnose aus und löscht die Einträge in diesem Browser.

Englisch (so in Käsekästchen 0.8.0):

> Diagnostics (optional, off by default): When you turn them on, the game stores technical entries in this browser, for example error messages and load times. While they run, it sends these entries to the TrueGames diagnostics service at Cloudflare. Only a random run ID, the version, the browser type and the technical entries are stored. No IP address, no names, no game codes, no input. Cloudflare deletes the entries after 7 days at most. “Stop” turns diagnostics off and deletes the entries in this browser.

## 11. Umsetzung in Schritten

| Schritt | Inhalt | Repo |
|---|---|---|
| D1 | `redact()`, Format, Prüfung als reine Funktionen mit Tests | truegames-core |
| D2 | Worker `truegames-diag` in `diag/` (wie `id/`), Limiter, Tests mit Miniflare | truegames-core |
| D3 | `createDiag()` im Client, Route `/api/v1/diag`, Service Binding | truegames-core |
| D4 | Käsekästchen: Schalter, Band, Datei, Datenschutztext, e2e-Test | kaesekaestchen |
| D5 | App: Senden, `window.TrueGames` per WebMessageListener | truegames-android (Session der App) |

Deploy von `truegames-diag` mit Wrangler wie bei `truegames-id`.

## 12. Entscheidungen des Inhabers (22.12.2026)

Alle fünf Vorschläge sind angenommen. Zum Lesen nutzt die Session vorerst den vorhandenen API-Token; ein eigener Lese-Token bleibt ein offener Punkt.

Die ursprünglichen Fragen:

1. Ein zentraler Worker `truegames-diag` für alle, und Spiele leiten per Service Binding weiter. Einverstanden?
2. Spiele senden bei eingeschalteter Diagnose automatisch alle 10 s, die App nur von Hand. Oder sollen auch Spiele nur von Hand senden?
3. Aufbewahrung höchstens 7 Tage. Cloudflare lässt keine kürzere Frist zu. Reicht das?
4. Lese-Token: Der vorhandene API-Token darf die Logs schon lesen (geprüft am 22.12.2026). Besser ist ein eigener Token, der nur Workers Observability lesen darf. Legst du ihn an, oder nutzen wir vorerst den vorhandenen?
5. Automatisches Ausschalten nach 24 Stunden. Passt das?

### Entscheidung vom 23.12.2026: Liste der Spiele bleibt

Vorschlag war, die Liste nur noch für die App zu prüfen und Einträge über Service Bindings ohne Liste anzunehmen. Dann bräuchte ein neues Spiel keine Änderung am Kern.

Entscheidung des Inhabers: Die Liste bleibt für beide Wege (Kapitel 6.4). `truegames-diag` ist ein eigenständiger Dienst, den die Spiele selbst ansprechen. Jedes Spiel wird bewusst freigeschaltet. Das passt besser zur Architektur.

## Glossar

| Begriff | Bedeutung |
|---|---|
| Diagnose | Freiwilliges Erfassen technischer Einträge zur Fehlersuche |
| Lauf-ID (`truegames.run`) | Zufällige Kennung eines Diagnoselaufs; Referenz für die Cloud-Session |
| LogRecord | Ein Eintrag nach dem OTel-Log-Datenmodell |
| Mini-Collector | Der Worker `truegames-diag`, der OTLP/HTTP JSON annimmt und in Workers Logs schreibt |
| OTLP/JSON | JSON-Form des OpenTelemetry-Protokolls |
| Schwärzung | Entfernen persönlicher oder geheimer Teile vor dem Speichern |
| Workers Logs | Log-Speicher von Cloudflare für Worker, hier 7 Tage |
| `window.TrueGames` | Objekt der TrueGames-App in der WebView (WebMessageListener) für Nachrichten vom Spiel an die App |
