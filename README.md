# TrueGames CoreService

Gemeinsamer Online-Kern für die TrueGames-Spiele. Jedes Spiel betreibt eine eigene Instanz
auf Cloudflare Workers: Kern plus spielspezifisches Plugin, eigener Worker, eigene Subdomain.
Spiele und Kern hängen nicht von der TrueGames-App ab und laufen im normalen Browser.

- Durable Object pro Partie, WebSocket mit Hibernation, Zugmodus (Echtzeit-Modus vorgesehen)
- Kein Konto: Spielerschlüssel mit Zugangslink
- Kein Tracking, keine Fremd-Hosts, Deutsch und Englisch

Status: Design. Noch kein Code.

## Dokumentation

- [docs/design.md](docs/design.md): Design für Käsekästchen und den CoreService
