# TrueGames CoreService

Gemeinsamer Online-Kern für die TrueGames-Spiele. Jedes Spiel betreibt eine eigene Instanz auf Cloudflare Workers: Kern plus spielspezifisches Plugin, eigener Worker, eigene Subdomain. Spiele und Kern hängen nicht von der TrueGames-App ab und laufen im normalen Browser.

- Ein Durable Object pro Partie, WebSocket mit Hibernation, Zugmodus. Echtzeit ist vorgesehen.
- Anmeldedienst `truegames-id`: Passkey, Google, Microsoft, Discord, GitHub. Keine Namen, keine E-Mails.
- Spontan-Partien: Gäste spielen ohne Konto und ohne App, nur über den Einladungslink.
- Kein Tracking, keine Fremd-Hosts, Deutsch und Englisch.

Status: v0.1.0: Partie-Ablauf, Client-Bibliothek mit `LocalRoom`, KI im Web Worker, Testkit, Beispiel-Plugin. Server (`GameRoom`, `Gate`) und `truegames-id` folgen ab M3a/M4.

```sh
npm test   # Kern-Tests und Testkit am Beispiel-Plugin
```

## Dokumentation

Siehe [docs/README.md](docs/README.md). Die Doku folgt arc42 und den Schreibregeln in [docs/schreibregeln.md](docs/schreibregeln.md). Diese Regeln gelten für alle TrueGames-Repos.
