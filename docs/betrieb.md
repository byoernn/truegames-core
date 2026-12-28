# Betrieb

Dieses Dokument beschreibt, wie der Inhaber `truegames-id` und die Anmeldung in einem Spiel einrichtet. Alle Schritte im Cloudflare-Dashboard und bei den Anbietern macht nur der Inhaber.

## 1. `truegames-id` anlegen

1. Cloudflare-Dashboard → Workers & Pages → Create → Import a repository → `byoernn/truegames-core`.
2. Projektname `truegames-id`. Build: Root directory leer lassen. Deploy command: `npx wrangler deploy --config id/wrangler.toml`.
3. Nach dem ersten Deploy läuft der Worker unter `https://truegames-id.byoernn.workers.dev`. `/health` muss `{"ok":true,...}` liefern.
4. Secrets setzen (Worker → Settings → Variables and Secrets, Typ Secret, je ein Zufallswert ab 32 Zeichen):

| Secret | Zweck |
| --- | --- |
| `ID_SECRET` | Signiert Sitzungen, Abläufe und Konto-Verweise |
| `PEPPER` | Login-Hashes und Adress-Hashes |
| `PID_SECRET` | Pseudonym `pid` pro Spiel |

Ohne diese drei Secrets antwortet `truegames-id` mit 503 (`not_configured`). Wer ein Secret später ändert, macht alle Konten unbrauchbar (`PEPPER`, `PID_SECRET`) oder meldet alle ab (`ID_SECRET`).

Zufallswerte erzeugen: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.

## 2. Anbieter einrichten

Jeder Anbieter ist optional. Ohne Client-ID und Secret zeigt die Anmeldeseite ihn nicht. Passkeys gehen immer.

| Anbieter | Wo | Rücksprung-Adresse | Secrets |
| --- | --- | --- | --- |
| GitHub | Einfacher Weg: `https://truegames-id.byoernn.workers.dev/setup/github` öffnen, „GitHub-App anlegen“, auf GitHub bestätigen, den angezeigten Einmal-Code an die Session geben. Die Session löst den Code über `POST /setup/github/convert` ein (Header `x-setup-key` = HMAC-SHA-256 von `setup` mit `ID_SECRET`, base64url) und setzt `GITHUB_ID` und `GITHUB_SECRET`. Die App steht danach unter github.com → Settings → Developer settings → **GitHub Apps** (nicht OAuth Apps). Sonst: github.com → Settings → Developer settings → OAuth Apps → New | `https://truegames-id.byoernn.workers.dev/cb/github` | `GITHUB_ID`, `GITHUB_SECRET` |
| Discord | discord.com/developers → Applications → New → OAuth2 → Redirects | `https://truegames-id.byoernn.workers.dev/cb/discord` | `DISCORD_ID`, `DISCORD_SECRET` |
| Microsoft | entra.microsoft.com → App registrations → New, „Accounts in any organizational directory and personal Microsoft accounts“, Plattform Web | `https://truegames-id.byoernn.workers.dev/cb/microsoft` | `MICROSOFT_ID`, `MICROSOFT_SECRET` |
| Google | console.cloud.google.com → APIs & Services → Credentials → OAuth client ID (Web) | `https://truegames-id.byoernn.workers.dev/cb/google` | `GOOGLE_ID`, `GOOGLE_SECRET` |

Für Google zuerst die Domain prüfen (architektur.md, Kapitel 8.1): In der Search Console die URL-Präfix-Eigenschaft `https://truegames-id.byoernn.workers.dev/` anlegen, Methode „HTML-Datei“. Den Dateinamen ohne `.html` als Variable `GOOGLE_VERIFICATION` setzen (Typ Text). Der Worker liefert die Datei dann aus. Startseite und Datenschutz liegen unter `/` und `/datenschutz`.

## 3. Spiel an `truegames-id` binden

Erst wenn `truegames-id` läuft. Sonst scheitert der Deploy des Spiels an der fehlenden Bindung.

1. In `wrangler.toml` des Spiels ergänzen:

```toml
[vars]
ID_URL = "https://truegames-id.byoernn.workers.dev"

[[services]]
binding = "ID"
service = "truegames-id"
entrypoint = "IdService"
```

2. Secret `SESSION_SECRET` (Zufallswert ab 32 Zeichen) im Worker des Spiels setzen.
3. Das Spiel muss in `CLIENTS` von `id/wrangler.toml` mit seiner Origin stehen.

Ohne `ID`, `ID_URL` oder `SESSION_SECRET` meldet `/api/v1/auth/config` `enabled: false`. Das Spiel zeigt dann keine Anmeldung und läuft wie bisher mit Gast-Partien.

## 4. Prüfen

- `https://truegames-id.byoernn.workers.dev/health` → `ok`.
- `https://<spiel>/api/v1/auth/config` → `enabled: true`.
- Im Spiel „Anmelden“ → Anbieter oder Passkey → zurück im Spiel, angemeldet.

## Logs von truegames-id

`truegames-id` schreibt eigene Zeilen (`id_error`, `passkey_report`) in Workers Logs. Request-Metadaten wie IP-Adresse und Header sind ausgeschaltet (`invocation_logs = false`). Cloudflare speichert 7 Tage. Lesen: `POST /accounts/{id}/workers/observability/telemetry/query` mit Filter `$metadata.service = truegames-id`. `wrangler tail` geht aus Cloud-Sessions nicht, weil der Host `tail.developers.workers.dev` gesperrt ist.

## Fehler im Server eines Spiels

Der Kern schreibt unerwartete Fehler mit Ursache über `console.error`: `server_error` (Worker), `room_error` (GameRoom) und `plugin_crashed` (Spiel-Plugin). Adresse und Kopfzeilen der Anfrage schreibt er nicht mit.

Achtung: Cloudflare speichert diese Zeilen nur, wenn die `wrangler.toml` des Spiels Workers Logs einschaltet. Ohne diesen Abschnitt gehen sie verloren:

```toml
[observability.logs]
enabled = true
head_sampling_rate = 1
invocation_logs = false
```

Cloudflare ergänzt zu jeder Zeile selbst die aufgerufene Adresse mit Pfad. Darin kann der Partie-Code stehen. Die IP-Adresse steht nicht darin (geprüft am 28.12.2026 an `truegames-id`). Der Datenschutztext des Spiels muss das nennen, bevor du Workers Logs einschaltest.

Lesen wie bei `truegames-id`, mit dem Namen des Spiels als `$metadata.service`. Eingeschaltet ist es bei Käsekästchen ab 0.15.3 und bei Seelenriss ab 0.2.2.

## Diagnose-Collector truegames-diag

- Deploy aus dem Repo-Wurzelverzeichnis: `npx wrangler deploy --config diag/wrangler.toml`.
- Geheimnis `DIAG_SALT` (Salz für den Hash der IP-Adresse): `npx wrangler secret put DIAG_SALT --config diag/wrangler.toml`.
- Neue Spiele: Spiel-ID in `SERVICES` eintragen und im Spiel ein Service Binding `DIAG` auf `truegames-diag`, Entrypoint `DiagService`, anlegen.
- Lesen: Workers Observability API wie oben, Filter `$metadata.service = truegames-diag` und Suche nach der Lauf-ID. Jede Zeile ist JSON mit `diag`, `run`, `service`, `version`, `severity`, `event`, `body`, `attrs`, `t`.
