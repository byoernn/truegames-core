# Dokumentation: Aufbau und Schreibregeln

Stand: 28.12.2026 · Status: abgenommen · Gilt für alle TrueGames-Repos

Die Schreibregeln stehen im Skill `schreibregeln-de`, die Gliederung nach arc42 im Skill `arc42-doku`. Beide gehören zum Plugin `doku` im Repo [byoernn-marketplace](https://github.com/byoernn/byoernn-marketplace/blob/main/plugins/doku/skills/schreibregeln-de/SKILL.md). Diese Datei enthält nur, was zusätzlich für TrueGames gilt.

Das Repo `byoernn-marketplace` ist privat. Wer keinen Zugriff hat, richtet sich nach diesen Grundsätzen:

- Die Doku ist auf Deutsch. `docs/architektur.md` hat die 12 Kapitel von [arc42](https://arc42.org).
- Das Wichtigste steht zuerst. Der Text enthält, was die Leser brauchen (Vorbild ISO 24495-1, Plain Language).
- Sätze sind kurz und aktiv, jede Sache hat genau einen Begriff (Vorbild ASD-STE100).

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

## 2. Zusätze zu den Schreibregeln

- Schreibe Uhrzeiten in UTC mit dem Zusatz „UTC“.
- Nenne oben in jeder Datei neben dem Stand auch den Status: Entwurf, abgenommen oder veraltet.
- Verwende „Partie“ für ein Spiel von Anfang bis Ende, nicht abwechselnd „Spiel“ und „Runde“.
- Texte, die Spielende sehen, stehen in den Sprachkatalogen (`de.json`, `en.json`), nicht im Code.
