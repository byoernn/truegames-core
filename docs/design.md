# Käsekästchen und TrueGames CoreService – Design

Stand: 22.12.2026 · Status: Entwurf, offene Fragen am Ende · Sprache des Spiels: Deutsch und Englisch

## 1. Überblick

Käsekästchen ist das erste Spiel auf dem neuen TrueGames CoreService. Es ist ein offline spielbares Web-Spiel in Karopapier-Optik. Seine Online-Partien laufen über eine eigene Instanz des Kerns auf dem Cloudflare-Konto des Inhabers. Beide entstehen gemeinsam, aber in getrennten Repos (`truegames-core`, `kaesekaestchen`). So prüft das erste Spiel den Kern, ohne dass Spielregeln in den Kern geraten.

**Ziele**

- Vollständiges Käsekästchen für beliebig viele Personen auf frei geformten Feldern aus Blöcken.
- Ein einziger Weg, Partien zu erstellen: Jeder Sitz ist Mensch an diesem Gerät, KI oder Einladung. Mit Einladung läuft die Partie online, sonst lokal.
- KI immer verfügbar, lokal wie online.
- Deutsch und Englisch von Anfang an; die Architektur trennt Texte strikt vom Code.
- Ein wiederverwendbarer Online-Kern: Partien, Identität ohne Konto, WebSocket, Zugbetrieb, Aufräumen, Schutz. Spiele liefern nur ein Plugin.
- Läuft im normalen Browser und in der TrueGames-WebView, ohne Abhängigkeit von der TrueGames-App.
- Kostenlos betreibbar im Free-Plan von Cloudflare Workers.

**Nicht-Ziele (Version 1)**

- Rätsel „Gewinne von hier aus“: erstes Feature nach Version 1 (Abschnitt 14).
- Zufallsgegner, Warteschlange, Ranglisten (später).
- Echtzeit-Modus: nur in Schnittstelle und Protokoll vorgesehen, nicht gebaut.
- Zeitlimits, Freundeslisten, Push-Benachrichtigungen.
- Konten mit Fremd-Login (Google, Microsoft, GitHub): als spätere Stufe beschrieben (Abschnitt 6).

**Grundsätze**

| Grundsatz | Folge im Design |
| --- | --- |
| Ab 13, sicher | Kein freier Chat, feste Kurzreaktionen; Namen frei, aber kurz und gefiltert |
| Kein Tracking | Keine Analytics, keine Fremd-Hosts, Schriften lokal, nur Zähler ohne Personenbezug |
| Offline zuerst | Service Worker; Netz nur bei Partien mit Einladung |
| Server entscheidet | Online prüft der Server jeden Zug mit denselben Regeln wie das Gerät |
| Eine Regel-Quelle | Spielregeln als reines Modul, genutzt von Spielfeld, KI und Plugin |
| Datensparsam | Nur Spielstand, Farben, Namen, gehashte Schlüssel; Löschen nach Fristen |
| Zweisprachig | Deutsch und Englisch ab Version 1; der Server sendet nur Codes, nie Texte |

Quellen: Ideen-Dokument „TrueGames Spielideen“ (A. Käsekästchen, Online spielen, F. Gemeinsamer Online-Dienst), Repo `truegames-catalog` (README, CONTRIBUTING, Schema), Repo `wichtel-app` als Hosting-Vorbild.

## 2. Regeln, Feldformen und Optionen

Gespielt wird auf einem Feld aus Blöcken (Kästchen) auf Karopapier, das jede beliebige Form haben kann. Wer dran ist, zieht einen Strich zwischen zwei benachbarten Punkten. Wer ein oder zwei Kästchen schließt, bekommt sie und zieht noch einmal. Standardmäßig gilt Zugzwang: Man muss einen Strich setzen, und die Partie endet, wenn alle Kästchen vergeben sind. Ohne Zugzwang darf man auch aussetzen; dann endet die Partie zusätzlich, wenn alle noch spielenden Personen nacheinander einmal ausgesetzt haben.

### Regeln im Detail

1. **Reihenfolge:** reihum in Sitzreihenfolge. Wer beginnt, wird gelost (Option: Sitz 1).
2. **Striche:** Jede Rasterkante, die an mindestens ein Kästchen des Feldes grenzt, ist ein möglicher Strich. Ein Strich zählt immer für alle Kästchen, an die er grenzt: Liegt er zwischen zwei Feldkästchen, gilt er für beide und kann beide auf einmal schließen. Nur auf dem Umriss der Form oder am Rand eines Lochs grenzt er an ein einziges Feldkästchen, weil auf der anderen Seite kein Kästchen zum Feld gehört.
3. **Extrazug:** Schließt ein Strich mindestens ein Kästchen, ist dieselbe Person sofort wieder dran.
4. **Aussetzen** (nur ohne Zugzwang): Statt eines Strichs darf man aussetzen, auch im Extrazug. Setzen alle noch spielenden Personen nacheinander einmal aus, ohne dass dazwischen ein Strich fällt, endet die Partie. Noch offene Kästchen bleiben leer.
5. **Zugzwang** (Option, Standard an): Wer dran ist, muss einen Strich setzen; Aussetzen ist nicht erlaubt. Ob man ein offenes Kästchen schließt oder liegen lässt, entscheidet man weiterhin selbst. Die Partie endet dann erst, wenn alle Kästchen vergeben sind. Das ist das klassische Käsekästchen.
6. **Kein Zeitlimit:** Die Partie wartet, bis die Person am Zug zieht oder aussetzt.
7. **Ende und Rang:** Rang nach Kästchenzahl, Gleichstand teilt den Rang.
8. **Aufgeben:** Wer aufgibt, wird übersprungen und zählt beim Aussetzen-Ende nicht mehr mit. Seine Kästchen bleiben in der Wertung („aufgegeben“). Online kann der Gastgeber einen abwesenden Sitz jederzeit als aufgegeben markieren.
9. **Rückgängig** (Option, Standard aus): Zum Üben. Lokal nimmt „Rückgängig“ Züge zurück bis zum letzten eigenen Zug, auch KI-Züge dazwischen. Online nimmt man nur den eigenen letzten Zug zurück, solange danach niemand anderes gezogen hat. Partien mit Rückgängig zählen nicht für den KI-Fortschritt.

**Wirkung des Aussetzens:** Im klassischen Spiel muss irgendwann jemand eine lange Kette öffnen. Mit Aussetzen kann das jede Person verweigern. Bleiben nur Züge übrig, die Kästchen verschenken, endet die Partie oft durch eine Runde Aussetzen: Wer vorne liegt, setzt aus, wer hinten liegt, muss etwas riskieren. Das klassische Doppelkreuz-Endspiel tritt damit seltener auf; das ist so gewollt. Darum ist Aussetzen eine Variante: Standard bleibt das klassische Spiel mit Zugzwang.

### Feldformen

Ein Feld ist eine Menge von Blöcken auf einem Raster bis 24×24. Die Blöcke müssen über Kanten zusammenhängen, Löcher sind erlaubt. Mindestens 4, höchstens 400 Kästchen.

| Weg zur Form | So funktioniert es |
| --- | --- |
| Vorlage | Quadrat, Rechteck, Kreuz, Herz, Ring mit Loch, Treppe, Hantel, Stern, Pfeil, Rahmen; auf Zielgröße skaliert |
| Zufall | Die Form wächst Block für Block vom Mittelpunkt aus, auf Wunsch spiegelsymmetrisch und mit Löchern. Würfeln, bis sie gefällt |
| Zeichnen | Blöcke auf Karopapier antippen oder überwischen, Radierer nimmt sie weg. Eigene Formen werden auf dem Gerät gespeichert |

Zielgröße: etwa 12 Kästchen pro Person (24 zu zweit, 48 zu viert, 96 zu acht, 144 zu zwölft). Ein Regler wählt klein (8 pro Person), normal (12) oder groß (18). Gezeichnete Formen behalten ihre Größe. Die Form wird auf dem Gerät und auf dem Server geprüft: zusammenhängend, Grenzen eingehalten, mindestens ein Kästchen pro Person.

### Optionen

| Option | Werte | Standard |
| --- | --- | --- |
| Form | Vorlage, Zufall, eigene Form | Zufall |
| Größe | klein, normal, groß (nicht bei eigener Form) | normal |
| Zugzwang (kein Aussetzen) | an, aus | an |
| Rückgängig (zum Üben) | an, aus | aus |
| Erste Person | Los, Sitz 1 | Los |
| Kästchen markieren | Schraffur, Anfangsbuchstabe (pro Gerät) | Schraffur |
| Höchstzahl Personen | lokal 16, online 12 | – |

## 3. Bildschirme und Abläufe

Es gibt nur einen Weg, eine Partie anzulegen: „Neue Partie“. Jeder Sitz bekommt dort einen Typ. Gibt es mindestens einen Sitz „Einladen“, wird die Partie online angelegt, sonst läuft sie lokal ohne Netz. Spielfeld, Ergebnis und Revanche sind in beiden Fällen dieselben. Das Spiel ist eine Seite mit Hash-Routen, damit Codes nicht in Server-Logs landen.

| Bildschirm | Route | Inhalt |
| --- | --- | --- |
| Start | `#/` | Neue Partie · Meine Partien („Du bist dran“) · Mit Code beitreten · Rätsel (ab M7) · Regeln · Info |
| Neue Partie | `#/neu` | Form (Vorlagen, Zufall, Zeichnen) mit Vorschau, Größe, Zugzwang; darunter Sitzliste mit Farbe und Typ |
| Form zeichnen | `#/form` | Karopapier, Blöcke setzen und radieren, spiegeln, unter eigenem Namen speichern |
| Lobby (nur online) | `#/p/CODE` | Code groß, Link teilen, QR-Code (lokal erzeugt), Sitze füllen sich, Start durch Gastgeber |
| Spielfeld | `#/spiel/ID` bzw. `#/p/CODE` | Feld; oben Sitze mit Kästchenzahl und wer dran ist; Knopf „Aussetzen“ (nur ohne Zugzwang); Knopf „Rückgängig“ (nur mit Option); online Verbindungsanzeige und Kurzreaktionen |
| Ergebnis | über dem Feld | Rangliste, Revanche (gleiche Sitze, neue oder gleiche Form), Feld ansehen |
| Meine Partien | `#/partien` | laufende lokale und Online-Partien, online mit „Du bist dran“, „Warten auf …“, „Beendet“ |
| Regeln, Info | `#/regeln`, `#/info` | Regeln mit Animationen; Sprache (Deutsch, English), Zugangslink, Altersangabe, Datenschutzhinweis, Lizenzen, Daten löschen |
| Zugang | `#/zugang/SCHLÜSSEL` | öffnet man den Zugangslink auf einem anderen Gerät, übernimmt es den Spielerschlüssel und zeigt alle eigenen Partien |

### Sitztypen

| Typ | Name | Wer zieht |
| --- | --- | --- |
| Hier | frei eintippbar (bis 16 Zeichen) | Mensch an diesem Gerät, auch mehrere Sitze an einem Gerät |
| KI | Stufe als Name, z. B. „KI Kettenkenner“ | lokal im Web Worker, online im Durable Object auf dem Server |
| Einladen | frei eintippbar beim Beitreten (bis 16 Zeichen) | Mensch auf einem anderen Gerät |

Vorbelegt: „Hier“ und „KI Stufe 2“. Mit + und − ändert man die Zahl der Sitze, ein Tipp auf den Typ wechselt ihn.

### Ablauf

1. Neue Partie: Form und Sitze wählen, „Los geht's“.
2. Ohne Einladen-Sitz direkt zum Spielfeld. Mit Einladen-Sitz legt der Server die Partie an, die Lobby zeigt Code und Link. Start, sobald alle Einladen-Sitze belegt sind; der Gastgeber kann früher starten, leere Plätze werden dann KI.
3. Spielfeld: Wer dran ist, wird hervorgehoben, der Stift nimmt seine Farbe an. KI-Züge erscheinen mit 0,4–0,8 s Verzögerung.
4. Jede Partie wird nach jedem Zug gesichert (lokal im `localStorage`, online auf dem Server) und steht unter „Meine Partien“.

### Optik: Karopapier und Kuli

- Karopapier, 5-mm-Raster in Blaugrau, leichter Papierton, roter Heftrand. Punkte auf jedem zweiten Rasterkreuz, nur am Feld.
- Feldumriss leicht mit Bleistift vorgezeichnet, damit die Form sofort erkennbar ist.
- Striche als SVG-Pfade mit leichter Handzeichnung (deterministisches Zittern aus dem Strich-Index), kurze Zeichenanimation.
- Gewonnene Kästchen: Schraffur in der Farbe der Person, Winkel je Person verschieden; alternativ Anfangsbuchstabe in Handschrift.
- 12 Kuli-Farben (Blau, Rot, Grün, Schwarz, Lila, Orange, Türkis, Pink, Braun, Oliv, Grau, Gold), auf Kontrast geprüft. Ab 9 Personen oder per Einstellung zusätzlich eigenes Muster (Richtung, Kreuz, Punkte, Wellen). Mehr als 12 Personen lokal: Farben wiederholen sich mit anderem Muster.
- Freie Handschrift-Schrift (OFL), lokal als WOFF2.
- Dunkler Modus „Tafel“ nach Systemeinstellung. Optional Kratzgeräusch, Standard aus.
- Rendering: SVG (bei 400 Kästchen rund 840 Striche, unkritisch).

## 4. Touch-Bedienung und Barrierefreiheit

Ein Strich wird beim Loslassen gesetzt, nicht beim Berühren: Der Finger wählt, die Vorschau leuchtet, Loslassen bestätigt.

**Gesten**

- Tippen: wählt den nächstgelegenen freien Strich, Vorschau in eigener Farbe, Loslassen setzt.
- Wischen von Punkt zu Punkt: Liegen Start und Ende auf Nachbarpunkten, gilt dieser Strich.
- Abbrechen: Finger aus dem Feld oder weiter als 1,5 Strichlängen wegziehen, dann loslassen.
- Zwei Finger: zoomen und verschieben, setzt nie einen Strich. Doppeltipp auf freie Fläche: Zoom zurücksetzen.
- Aussetzen (nur ohne Zugzwang) über den Knopf, mit kurzer Rückfrage, damit es nicht versehentlich passiert.

**Zielgrößen**

- Trefferzone eines Strichs ist die Raute zwischen seinen Punkten und den Mitten der angrenzenden Kästchen.
- Punktabstand unter 36 CSS-Pixel: Feld startet gezoomt mit Mini-Karte. Unter 28 px schaltet sich „Zug bestätigen“ ein (Tippen wählt, Haken setzt). Die Einstellung gilt pro Gerät.

**Technik:** Pointer Events mit `touch-action: none`, läuft so auch in der Android-WebView. 10 ms Vibration beim Setzen, abschaltbar.

**Barrierefreiheit**

- Farbe nie einziges Merkmal: Muster, Anfangsbuchstabe, Name und Kästchenzahl in Textform.
- Tastatur: Pfeiltasten bewegen einen Strich-Cursor, Enter setzt, P setzt aus.
- Screenreader: Live-Region sagt jeden Zug an.
- `prefers-reduced-motion` schaltet Animationen ab.

## 5. KI-Stufen

Die KI ist in jeder Partie verfügbar, lokal und online, als beliebig viele Sitze. Vier Stufen; jede höhere kann alles der niedrigeren. Sie läuft lokal im Web Worker und online im Durable Object der Partie, nutzt dasselbe Regelmodul und hat 300 ms pro Zug. Sie arbeitet auf dem allgemeinen Graphen aus Strichen und Kästchen und kommt so mit jeder Feldform zurecht.

| Stufe | Name | Verhalten | Aussetzen |
| --- | --- | --- | --- |
| 1 | Kritzler | Setzt keine dritte Seite, solange es sichere Striche gibt; schließt Kästchen nur zu 50 % | ohne sichere Striche zu 50 % |
| 2 | Sammler | Wie 1, nimmt aber jedes schließbare Kästchen; muss sie öffnen, gibt sie die kürzeste Kette ab | immer, wenn kein sicherer Strich übrig ist |
| 3 | Kettenkenner | Erkennt Ketten und Ringe, spielt das Doppelkreuz, wenn es sich lohnt, kämpft per Paritätsregel um die Kontrolle | liegt sie vorn, setzt sie aus; liegt sie hinten, öffnet sie die günstigste Kette |
| 4 | Rechenmeister | Wie 3; bei höchstens 14 freien Strichen oder nur noch Ketten und Ringen exakte Suche (Alpha-Beta, Transpositionstabelle) | normaler Zug in der Suche |

- **Mit Zugzwang** gibt es kein Aussetzen. Dann gilt das klassische Ketten-Endspiel: Irgendwer muss eine Kette öffnen, und Stufe 3 und 4 kämpfen per Doppelkreuz und Paritätsregel um die Kontrolle.
- **Mehr als zwei Personen:** Stufe 3 und 4 bewerten eigenen Gewinn minus besten Gewinn der nächsten Person; Stufe 4 rechnet dann bei höchstens 10 freien Strichen exakt.
- **Online:** Die KI rechnet im Durable Object der Partie. Laut Cloudflare darf ein Durable Object nach jeder eingehenden Nachricht bis zu 30 s CPU-Zeit nutzen, auch im Free-Plan; ein KI-Zug braucht höchstens 300 ms. Die KI zieht also auch, wenn niemand verbunden ist, und niemand kann KI-Züge fälschen.
- **Menschlich wirken:** 0,4–0,8 s Bedenkzeit, Kettenkästchen einzeln gezeichnet; Stufe 1 und 2 machen gelegentlich absichtlich schwächere sichere Züge.
- **Fortschritt:** höchste besiegte Stufe; zählt nur, wenn ein Mensch allein gegen mindestens eine KI spielt und Rückgängig aus ist.
- **Stärketest:** Jede Stufe spielt 200 Partien gegen die nächstniedrigere (Zufallsformen mit 24 Kästchen, abwechselnder Beginn); erwartet mindestens 70 % Siege.

## 6. Online-Ablauf

Eine Partie ist online, sobald sie mindestens einen Einladen-Sitz hat. Kein Konto, keine Suche nach Fremden, kein Zeitlimit. Jede Person hat einen geheimen Spielerschlüssel. Alle ihre Sitze sind an diesen Schlüssel gebunden, und über den Zugangslink kommt sie von jedem Gerät wieder in alle eigenen Partien.

**Erstellen und einladen**

1. In „Neue Partie“ mindestens einen Sitz auf „Einladen“ stellen, „Los geht's“.
2. Der Server legt die Partie an und antwortet mit einem 6-stelligen Code (Zeichen `ABCDEFGHJKMNPQRSTUVWXYZ23456789`) und bindet die Hier-Sitze an den Spielerschlüssel des Geräts. Dieses Gerät ist Gastgeber.
3. Einladung: Link `https://<spiel-host>/#/p/K7M2QX`, System-Teilen, QR-Code oder Code zum Vorlesen.

**Beitreten**

1. Link öffnen oder „Mit Code beitreten“. Die Lobby zeigt Form, Optionen und Sitze.
2. Freien Einladen-Sitz nehmen, Namen eintippen, freie Farbe wählen. Das Gerät merkt sich den Namen für das nächste Mal.
3. Das Gerät speichert Code und Sitz; die Partie erscheint unter „Meine Partien“.
4. Nach dem Start: „Diese Partie läuft schon“.

**Während der Partie**

- Der Server prüft jeden Strich und jedes Aussetzen, vergibt Kästchen und Extrazug und meldet das Ende. Der eigene Strich erscheint sofort und wird bestätigt, sobald der Server antwortet.
- Kein Zeitlimit; wer offline ist, wird nicht übersprungen. „Meine Partien“ zeigt beim Öffnen, wo man dran ist.
- Abwesende: Der Gastgeber kann einen Sitz jederzeit als aufgegeben markieren. Der Sitz wird übersprungen, seine Kästchen bleiben, und die anderen spielen sofort weiter.
- Kurzreaktionen: 8 feste Sätze („Gut gespielt!“, „Oh nein!“, „Glück gehabt!“, „Hmm …“, „Schneller Zug!“, „Danke!“, „Revanche?“, „Viel Glück!“), höchstens eine alle 3 s pro Sitz, stummschaltbar.
- Aufgeben: Sitz scheidet aus; bleibt nur eine Person, endet die Partie.
- Rückgängig (nur mit Option): den eigenen letzten Zug zurücknehmen, solange danach niemand anderes gezogen hat.

**Verbindung**

- Automatisches Neuverbinden (0,5 s, verdoppelt bis 15 s, mit Zufallsanteil), fehlende Züge werden nachgeliefert.
- Der Gastgeber startet die Partie, markiert abwesende Sitze als aufgegeben und löscht die Partie. Sein Gerät hält eine vollständige, signierte Kopie der Partie.

**Lebenslauf einer Partie**

1. Lobby: Beitritte möglich; ohne Start Verfall nach 24 h.
2. Läuft: Züge ohne Zeitdruck.
3. Ruht: Niemand zieht. Die Partie bleibt ohne Frist erhalten.
4. Beendet: alle Kästchen vergeben, eine Runde Aussetzen (ohne Zugzwang) oder nur noch eine Person übrig. Der Server löscht beendete Partien nach 7 Tagen.
5. Gelöscht oder ausgelagert: Der Gastgeber löscht die Partie selbst, oder der Server lagert eine lange ruhende Partie auf das Gerät des Gastgebers aus.

„Revanche“ legt eine neue Partie mit denselben Sitzen an; verbundene Geräte treten mit einem Tipp bei.

### Auslagern auf das Gerät des Gastgebers

Laufende Partien haben keine Frist. Damit der Speicher nie voll läuft, kann der Server ruhende Partien auslagern:

1. Nach jedem Zug schickt der Server dem Gastgeber eine Prüfsumme (`checkpoint`): HMAC-SHA-256 über Code, Zugnummer und Stand, mit einem geheimen Schlüssel des Workers. Das Gerät des Gastgebers speichert Stand, Zugliste und Prüfsumme.
2. Jede Partie meldet sich höchstens einmal am Tag beim Gate (letzte Aktivität, ungefähre Größe).
3. Erst wenn der gemeldete Speicher 80 % der 5 GB erreicht, lagert das Gate Partien aus, die am längsten ruhen und mindestens 90 Tage ohne Zug sind. Der Server löscht dann seine Kopie und merkt sich nur den Code als „ausgelagert“.
4. Wiederherstellen: Öffnet jemand die Partie, zeigt das Spiel „Partie liegt beim Gastgeber“. Der Gastgeber tippt „Wiederherstellen“, sein Gerät lädt den Stand hoch, der Server prüft die Prüfsumme und legt die Partie unter demselben Code wieder an. Alle anderen spielen mit ihrem Spielerschlüssel weiter.

Bei einer Partie wiegt der Stand wenige KB. Bei 5 GB ist das Auslagern ein Notfallweg, der voraussichtlich nie läuft.

### Zugang von mehreren Geräten

Stufe 1 ist Teil von Version 1 und kommt ohne Fremddienst und ohne Konto aus:

- Beim ersten Online-Spiel erzeugt das Gerät einen Spielerschlüssel (128 Bit Zufall). Alle Sitze dieser Person sind daran gebunden, der Server kennt nur den SHA-256-Hash.
- Unter „Info“ gibt es den Zugangslink `https://<spiel-host>/#/zugang/SCHLÜSSEL`, wie bei der Wichtel-App. Öffnet man ihn auf einem anderen Gerät, holt es die Liste der eigenen Partien vom Server und zeigt sie unter „Meine Partien“.
- Der Schlüssel steht hinter dem `#` und erreicht so den Server nicht in der URL.
- „Neuen Zugangslink erzeugen“ meldet den neuen Schlüssel an alle eigenen Partien; der alte wird ungültig.
- Der Zugang gilt pro Spiel, denn jedes Spiel hat eine eigene Subdomain und damit einen eigenen Speicher im Browser.

Stufe 2 ist später möglich und bindet ein TrueGames-Konto an Fremd-Logins:

- Ein eigener kleiner Dienst `truegames-id` auf einem Cloudflare Worker führt die Anmeldung über OAuth bei Google, Microsoft und GitHub durch. Keycloak ist nicht nötig: Es braucht einen dauerhaft laufenden Java-Server, und den gibt es nicht kostenlos und zuverlässig.
- Gespeichert wird nur `HMAC(Anbieter + Nutzer-ID)` → Spielerschlüssel. Name, E-Mail und Bild werden nicht abgefragt.
- Spiele prüfen ein signiertes Token (Ed25519) von `truegames-id` mit dem öffentlichen Schlüssel. Ohne Anmeldung funktioniert weiter Stufe 1.
- Facebook verlangt eine Unternehmensprüfung und ein App-Review, Apple ein kostenpflichtiges Entwicklerkonto. Beide kommen frühestens später.
- Datenschutz: Auch ein gehashter Bezeichner gilt nach DSGVO als personenbezogenes Datum (Pseudonym). Die DSGVO gilt also, schon wegen der IP-Adressen, die Cloudflare verarbeitet. Die Pflichten bleiben aber klein: Datenschutzhinweis, nur nötige Daten, Löschen auf Wunsch.

## 7. Architektur: Kern und Plugin

Jedes Spiel ist ein eigener Cloudflare Worker, der die Seite als Assets ausliefert und unter `/api/v1/` den Kern mit dem Plugin betreibt. Der Kern kennt keine Spielregeln; das Plugin kennt kein HTTP, keine WebSockets und keine Speicherung.

| Baustein | Herkunft | Aufgabe |
| --- | --- | --- |
| Worker `fetch` | Kern (`createGameWorker`) | Routen `/api/v1/*`, alles andere an Assets; Sicherheits-Header; Weiterleitung an Durable Objects |
| `GameRoom` (Durable Object, SQLite) | Kern, mit Plugin parametriert | eine Instanz pro Partie: Lobby, Sitze, Zugbetrieb, KI-Züge, Rückgängig, Speichern, Prüfsummen, Alarme, WebSockets mit Hibernation |
| `Gate` (Durable Object, SQLite) | Kern | Begrenzung neuer Partien und Fehlversuche pro Adresse, anonyme Tageszähler, Verzeichnis der Partien für das Auslagern |
| Plugin | Spiel-Repo | Optionen inkl. Form, Startzustand, Zug prüfen und ausführen, Ende, Sicht pro Person |
| Regelmodul | Spiel-Repo | reine Funktionen für Plugin, Spielfeld und KI |
| Client-Bibliothek | Kern (`truegames-core/client`) | dieselbe Schnittstelle für lokale und Online-Partien: erstellen, beitreten, verbinden, KI-Züge, Schlüssel |
| Seite | Spiel-Repo | UI, Formeditor, Service Worker, KI im Web Worker |

Der Code einer Partie ist zugleich der Name ihres Durable Objects (`ROOM.idFromName(code)`). Der Kern braucht deshalb keine Datenbank für die Zuordnung und keine D1. Beim Erstellen würfelt der Worker einen Code; ist er belegt, würfelt er neu (höchstens 5 Versuche).

### Ein Ablauf für lokal und online

Die Client-Bibliothek hat zwei Transporte mit derselben Schnittstelle:

- `LocalRoom` führt den Kern-Ablauf samt Plugin im Browser aus und speichert im `localStorage`.
- `RemoteRoom` spricht per WebSocket mit dem Durable Object.

Das Spiel ruft nur `createRoom({ options, seats })` auf. Der Kern wählt den Transport: online, sobald ein Einladen-Sitz dabei ist. Spielfeld, KI-Anbindung und Revanche gibt es dadurch nur einmal.

```js
const room = await core.createRoom({
  options: { shape, zugzwang: true },
  seats: [
    { kind: 'here', name: 'Anna', color: 0 },
    { kind: 'ai', level: 3, color: 1 },
    { kind: 'invite' },
  ],
});
room.on('state', render);
// KI-Sitze ziehen von selbst: lokal im Web Worker, online im Durable Object
room.move(0, { e: 17 });
room.move(0, { pass: true });
```

### Sprachen

Deutsch und Englisch gibt es ab Version 1. Die Architektur behandelt Texte von Anfang an getrennt vom Code:

- Alle Texte liegen in Katalogen pro Sprache (`src/i18n/de.json`, `src/i18n/en.json`) mit festen Schlüsseln, z. B. `game.pass`, `error.not_your_turn`. Im Code steht kein sichtbarer Text.
- Mehrzahl und Platzhalter laufen über `Intl.PluralRules` und benannte Platzhalter (`{count} Kästchen`). Zahlen und Datumsangaben formatiert `Intl`.
- Sprache: zuerst die Einstellung unter „Info“, sonst `navigator.languages`, sonst Deutsch. Ein Wechsel wirkt sofort, ohne Neuladen.
- Der Server sendet nie Text, nur Codes: Fehlercodes, Reaktions-IDs, Ende-Gründe. Jedes Gerät zeigt sie in seiner Sprache. So spielen Personen mit verschiedenen Sprachen in einer Partie.
- Der Kern liefert für seine Fehlercodes eigene Kataloge (de, en), die ein Spiel überschreiben kann.
- Regeln, Rätseltexte, Formnamen, Sperrliste, Datenschutzhinweis und der Katalog-Eintrag gibt es in beiden Sprachen.
- Ein Test prüft, dass beide Kataloge dieselben Schlüssel haben und kein Text fest im Code steht.

### Plugin-Schnittstelle (API 1)

Ein Plugin ist ein ES-Modul ohne Cloudflare-Abhängigkeiten. Alle Funktionen sind rein und synchron, Zustände JSON-serialisierbar, Zufall nur über den übergebenen Generator.

```js
export default {
  id: 'kaesekaestchen',
  version: '1.0.0',            // Regelversion, muss zum Client passen
  api: 1,                      // Plugin-API des Kerns
  mode: 'turn',                // 'turn' | 'realtime' (reserviert)
  players: { min: 2, max: 12 },

  options(raw, { playerCount }) { return normalized },          // prüft auch die Form; wirft PluginError
  setup({ options, seats, rng }) { return state },
  activeSeats(state) { return [seat] },                         // Liste: später gleichzeitige Züge möglich
  move(state, seat, move, { rng }) { return { state, events } | { error: 'edge_taken' } },
  removeSeat(state, seat) { return state },                     // Aufgeben
  result(state) { return null | { ranking: [[seat]], scores: {}, reason } },
  view(state, seat) { return publicState },                     // Standard: alles

  ai: { levels: 4, choose(state, seat, level, { budgetMs, rng }) { return move } }, // lokal im Web Worker, online im Durable Object

  timeoutMove: undefined,      // für Spiele mit Zeitlimit, in v1 ungenutzt
  score: undefined,            // für Ranglisten
  realtime: undefined,         // { tickHz, authority: 'host', onInput, reconcile }
};
```

**Was der Kern erledigt:** Sitze mit Typen Hier, KI und Einladen, Farben, Gastgeber, Start, fortlaufende Zugnummer `seq`, KI-Züge im Durable Object, Markieren als aufgegeben, Rückgängig, Auslagern und Wiederherstellen, Spielerschlüssel und Zugangslink, Speichern nach jedem Zug, `view` pro Person, Ende, Verfall, Löschen. Wirft das Plugin eine Ausnahme, gilt der Zug als abgelehnt.

**Echtzeit-Modus, nur vorgesehen:** `mode: 'realtime'` sowie die Nachrichten `input` und `sync` sind reserviert. Der Kern lehnt solche Plugins in API 1 ab. Seelenriss bekommt später eine neue API-Version, kein Umbau.

## 8. Protokoll

HTTP zum Erstellen und Abfragen, danach eine WebSocket-Verbindung pro Gerät und Partie. JSON, höchstens 2 KB pro Nachricht, Feld `t` als Typ. Version im Pfad (`/api/v1/`); jede Antwort nennt `pluginVersion`, damit veraltete Clients zum Neuladen auffordern.

### HTTP

| Methode und Pfad | Zweck | Antwort |
| --- | --- | --- |
| `POST /api/v1/games` | Partie anlegen. Body: `options` (inkl. Form), `seats: [{ kind: 'here', name, color }, { kind: 'ai', level, color }, { kind: 'invite' }]` | `201 { code, seats: [seat, ...] }` für die Hier-Sitze; Body enthält zusätzlich `playerKey` |
| `GET /api/v1/games/:code` | Lobby-Vorschau | `{ status, options, seats, pluginVersion }` |
| `POST /api/v1/games/:code/status` | Kurzabfrage für „Meine Partien“, Body: `playerKey` | `{ status, yourTurn, seq, result? }`; `status` auch `archived` |
| `POST /api/v1/games/:code/restore` | Gastgeber lädt eine ausgelagerte Partie hoch; Body: `playerKey`, Stand, Zugliste, Prüfsumme | `200` oder `409 bad_checkpoint` |
| `POST /api/v1/player/games` | Liste der eigenen Partien für den Zugangslink; Body: `playerKey` | `{ games: [{ code, seats, status }] }` |
| `POST /api/v1/player/rekey` | neuen Spielerschlüssel für eine Partie setzen; Body: `old`, `new` | `200` |
| `GET /api/v1/games/:code/ws` | WebSocket-Upgrade | 101 |
| `GET /api/v1/health` | Versionen | `{ ok, core, plugin }` |

Der Spielerschlüssel steht nie in einer API-URL, nur im Body oder in der ersten WebSocket-Nachricht. Die Form geht als `{ w, h, cells }` über die Leitung; `cells` ist eine Base64-Bitmaske (bei 24×24 sind das 96 Zeichen).

### WebSocket: Gerät → Server

| `t` | Felder | Bedeutung |
| --- | --- | --- |
| `hello` | `playerKey`, `lastSeq?`, `client` | erste Nachricht; ein Gerät kann mehrere Sitze halten; ohne Schlüssel nur Lobby ansehen |
| `join` | `seat`, `name`, `color` | Einladen-Sitz nehmen |
| `rename` | `seat`, `name` | Namen ändern (nur Lobby) |
| `start` | – | Gastgeber startet; leere Plätze werden KI |
| `move` | `seq`, `seat`, `move` (`{ e: 17 }` oder `{ pass: true }`) | Zug für eigenen Sitz oder zugeteilten KI-Sitz |
| `react` | `seat`, `id` (0–7) | Kurzreaktion |
| `resign`, `leave` | `seat` | Aufgeben bzw. Lobby verlassen |
| `kick` | `seat` | Gastgeber entfernt Sitz (Lobby) |
| `resetName` | `seat` | Gastgeber setzt einen Namen auf „Spieler N“ zurück |
| `markResigned` | `seat` | Gastgeber markiert einen Sitz als aufgegeben |
| `undo` | `seat` | eigenen letzten Zug zurücknehmen (nur mit Option) |
| `deleteGame` | – | Gastgeber löscht die Partie |
| `rematch` | – | Revanche |
| `ping` | – | alle 25 s |

### WebSocket: Server → Gerät

| `t` | Felder | Bedeutung |
| --- | --- | --- |
| `welcome` | `you[]`, `snapshot`, `seq` | vollständiger Stand |
| `lobby` | `seats`, `host`, `options` | Lobby geändert |
| `started` | `snapshot`, `seq`, `active` | Partie läuft |
| `moved` | `seq`, `seat`, `move`, `events`, `active` | Zug ausgeführt, `events` z. B. `[{ box: 12, seat: 2 }]` |
| `undone` | `seq`, `snapshot` | Zug zurückgenommen |
| `checkpoint` | `seq`, `sig` | nur an den Gastgeber: Prüfsumme für das Auslagern |
| `deleted` | – | Gastgeber hat die Partie gelöscht |
| `missed` | `from`, `moves[]` | Nachlieferung |
| `seat` | `seat`, `state` (`online`, `offline`, `resigned`) | Anwesenheit |
| `reaction` | `seat`, `id` | Kurzreaktion |
| `ended` | `result`, `reason` (`filled`, `allPassed`, `lastStanding`), `deleteAt` | Ergebnis |
| `rematch` | `code` | neue Partie |
| `error` | `code`, `ref?` | `not_your_turn`, `stale_seq`, `invalid_move`, `pass_not_allowed`, `undo_not_allowed`, `archived`, `bad_name`, `name_taken`, `color_taken`, `game_full`, `already_started`, `rate_limited`, `update_required`, `unsupported` |

### Regeln der Verbindung

- Eine Verbindung pro Gerät und Partie; ein zweites `hello` mit demselben Schlüssel auf einem anderen Gerät ist erlaubt (Zugangslink), beide bekommen alle Nachrichten.
- Höchstens 10 Nachrichten pro Sekunde; sonst `rate_limited`, beim dritten Mal Schließen (Code 4008). Nach 5 ungültigen Nachrichten ebenfalls.
- WebSocket-Hibernation mit automatischer `ping`/`pong`-Antwort, damit wartende Partien keine Rechenzeit kosten.
- Echtzeit (reserviert): `input { tick, data }`, `sync { tick, state | delta }`; in v1 `error unsupported`.

## 9. Datenmodell

Die Wahrheit einer Online-Partie liegt im SQLite-Speicher ihres Durable Objects; es gibt keine zentrale Datenbank. Auf dem Gerät liegen Einstellungen, lokale Partien, eigene Formen und die Schlüssel der eigenen Online-Sitze.

### GameRoom (eine pro Partie)

| Tabelle | Spalten | Hinweis |
| --- | --- | --- |
| `game` (1 Zeile) | `code`, `status` (`lobby`, `running`, `ended`), `plugin_version`, `options` (JSON mit Form), `host_seat`, `seq`, `active`, `state`, `result`, `options.undo`, `created_at`, `started_at`, `last_move_at`, `ended_at`, `delete_at` | nach jedem Zug überschrieben |
| `seats` | `seat` (PK), `kind` (`here`, `ai`, `invite`), `ai_level`, `owner_hash` (SHA-256 des Spielerschlüssels), `color`, `name`, `status` (`open`, `active`, `resigned`), `joined_at`, `last_seen` | Name bis 16 Zeichen |
| `moves` | `seq` (PK), `seat`, `move` (JSON), `at` | Verlauf für Nachlieferung; keine Zusatzindizes |

Pro Zug genau 2 geschriebene Zeilen (`moves` einfügen, `game` aktualisieren); Rückgängig löscht eine Zeile in `moves`. Ein Alarm steht nur auf Lobby-Verfall oder auf dem Löschen 7 Tage nach dem Ende (`deleteAll()`). Laufende Partien haben keine Frist.

### Gate (eines pro Instanz)

| Tabelle | Spalten | Hinweis |
| --- | --- | --- |
| `buckets` | `key` (Hash aus IP und Tages-Salz), `kind`, `count`, `window_start` | Fenster 1 h, Alarm räumt stündlich auf |
| `daily` | `day`, `created`, `started`, `ended` | anonyme Zähler, 90 Tage |
| `games` | `code`, `host_hash`, `last_active_day`, `approx_bytes`, `status` | Verzeichnis für das Auslagern; jede Partie meldet sich höchstens einmal am Tag |
| `players` | `owner_hash`, `code` | welche Partien zu einem Spielerschlüssel gehören (für den Zugangslink) |

### Zustand Käsekästchen

```js
{
  w: 9, h: 7,                  // umgebendes Raster
  cells: 'Base64-Bitmaske',    // welche Blöcke zum Feld gehören
  edges: [-1, 0, 2, ...],      // Besitzer je möglichem Strich (-1 = frei), nur Kanten am Feld
  boxes: [-1, 1, ...],         // Besitzer je Feld-Kästchen
  order: [0, 1, 2],            // Sitzreihenfolge
  turn: 1,                     // Sitz am Zug
  out: [],                     // ausgeschiedene Sitze
  passStreak: 0,               // Aussetzer in Folge seit dem letzten Strich
  zugzwang: true,              // Standard; false = Aussetzen erlaubt
  undo: false                  // Option Rückgängig
}
// Züge: { e: 17 } oder { pass: true }
```

### Gerät (`localStorage`)

| Schlüssel | Inhalt |
| --- | --- |
| `kk.v1.settings` | Anzeige, Ton, Vibration, Zug bestätigen, Muster, zuletzt benutzte Namen |
| `kk.v1.local` | laufende lokale Partien (Zustand, Zugliste) |
| `kk.v1.player` | Spielerschlüssel |
| `kk.v1.online` | `[{ code, seats: [seat], host, addedAt }]`; beim Gastgeber dazu Stand, Zugliste und Prüfsumme |
| `kk.v1.lang` | gewählte Sprache |
| `kk.v1.shapes` | eigene Formen |
| `kk.v1.stats` | höchste besiegte KI-Stufe, Zahl der Partien |
| `truegames.progress` | Fortschritt im Format v1 für die TrueGames-App, siehe unten |

### Fortschritt für die TrueGames-App (`truegames.progress` v1)

Das Spiel schreibt `localStorage['truegames.progress']` im Format v1. Maßgeblich sind `docs/progress.md`, `schema/progress.v1.schema.json` und `tools/check-progress.mjs` im Repo `truegames-catalog`. Die wichtigsten Regeln von dort:

- Pflicht ist nur `v: 1`. Optional sind `updatedAt`, `xp`, `level`, `levelTitle`, `achievements` (alle Erfolge, auch gesperrte, höchstens 200) und `stats` (höchstens 10).
- Texte sind `{ de, en }`, je höchstens 60 Zeichen. `unlockedAt` ist der Zeitpunkt des ersten Erreichens und liegt nie in der Zukunft.
- Höchstens 64 KB. Ist die Datei an einer Stelle falsch, ignoriert die App sie ganz.
- Die App liest nur beim Pausieren und am Ende einer Sitzung und schreibt nie selbst.

Käsekästchen nutzt kein `xp` und kein `level`, nur Erfolge und Zahlen. Es schreibt die Datei bei jedem Speichern des eigenen Spielstands neu. Den Zeitpunkt des ersten Erreichens merkt es sich in `kk.v1.stats`.

| Erfolg (`id`) | Deutsch | Englisch |
| --- | --- | --- |
| `ki_1` | Besiege den Kritzler | Beat the Scribbler |
| `ki_2` | Besiege den Sammler | Beat the Collector |
| `ki_3` | Besiege den Kettenkenner | Beat the Chain Expert |
| `ki_4` | Besiege den Rechenmeister | Beat the Calculator |
| `form_zufall` | Gewinne auf einer Zufallsform | Win on a random shape |
| `form_eigen` | Gewinne auf einer selbst gezeichneten Form | Win on a shape you drew |
| `doppelkreuz` | Gewinne mit einem Doppelkreuz | Win with a double-cross |
| `kette_10` | Schließe 10 Kästchen in einem Zug | Close 10 boxes in one turn |
| `runde_8` | Spiele eine Partie mit 8 oder mehr Personen | Play a game with 8 or more players |
| `online_1` | Spiele deine erste Online-Partie zu Ende | Finish your first online game |
| `heft_1` … `heft_4` (ab M7) | Löse alle Rätsel im Heft 1 … 4 | Solve all puzzles in book 1 … 4 |
| `tag_7` (ab M7) | Löse 7 Tagesrätsel | Solve 7 daily puzzles |

| Zahl (`stats`) | Bezeichnung de / en |
| --- | --- |
| `partien` | Partien / Games |
| `siege` | Siege / Wins |
| `kaestchen` | Kästchen gesamt / Boxes total |
| `hoechste_ki` | Höchste besiegte KI-Stufe / Highest AI beaten |
| `laengste_kette` | Längste Kette in einem Zug / Longest chain in one turn |
| `raetsel` (ab M7) | Gelöste Rätsel / Puzzles solved |
| `sterne` (ab M7) | Sterne / Stars |

Partien mit Rückgängig zählen für keinen Erfolg und keine Zahl außer `partien`. Die Erfolge für Rätsel stehen erst ab M7 in der Datei, damit Version 1 keine unerreichbaren Erfolge zeigt. Vor jedem Release prüft `tools/check-progress.mjs` eine Beispieldatei aus dem Spiel.

## 10. Cloudflare-Free-Plan: Limits und Folgen

Der kostenlose Plan reicht für private Freundespartien deutlich aus. Knapp wird zuerst die Zahl geschriebener Zeilen, nicht Anfragen oder Rechenzeit. Alle Werte sind am 22.12.2026 in der Cloudflare-Dokumentation geprüft (Quellen unten).

| Limit (Workers Free) | Wert |
| --- | --- |
| Durable Objects | verfügbar, nur mit SQLite-Speicher |
| DO-Anfragen | 100.000 pro Tag; dazu zählen HTTP-Anfragen, Alarme und eingehende WebSocket-Nachrichten im Verhältnis 20:1. Ausgehende Nachrichten und Protokoll-Pings sind frei |
| DO-Laufzeit | 13.000 GB-s pro Tag; Objekte, die hibernieren dürfen, zählen nicht. Automatische `ping`/`pong`-Antworten kosten keine Laufzeit |
| SQLite-Zeilen | 5 Mio. gelesen, 100.000 geschrieben pro Tag; jedes `setAlarm()` und jedes Löschen zählt als geschriebene Zeile |
| DO-Speicher | 5 GB pro Konto |
| DO-CPU | 30 s pro eingehender Anfrage oder WebSocket-Nachricht |
| DO-Klassen | 100 pro Konto |
| Überschreitung | weitere Operationen schlagen fehl, Reset um 00:00 UTC |
| Worker-Anfragen | 100.000 pro Tag; Anfragen an statische Assets sind frei und unbegrenzt |
| Worker-CPU | 10 ms pro HTTP-Anfrage |
| Worker | 100 pro Konto, je 64 MiB, 128 MB Speicher, 50 Subrequests pro Anfrage |
| Assets | 20.000 Dateien pro Version, 25 MiB pro Datei |

**Rechnung für Käsekästchen:** Eine Zweierpartie mit 24 Kästchen hat etwa 60 Züge. Das sind rund 120 Zeilen für die Züge, 10 für Lobby und Ende und 65 für das spätere Löschen, zusammen etwa 200. 100.000 Zeilen pro Tag reichen damit für rund 500 solcher Partien täglich. Die 60 Zug-Nachrichten zählen nur als 3 Anfragen. Ein KI-Zug mit 300 ms kostet etwa 0,04 GB-s; die 13.000 GB-s reichen für mehr als 300.000 KI-Züge am Tag.

**Folgen für das Design**

- Höchstens 2 Zeilen pro Zug, keine Zusatzindizes, denn jeder Index zählt als weitere geschriebene Zeile.
- Keine D1: Der Code ist zugleich der Name des Durable Objects.
- Hibernation für alle WebSockets, keine Timer im Objekt; Alarme nur für Lobby-Verfall und Löschen.
- Die KI läuft online im Durable Object (30 s CPU pro Nachricht), nicht im Worker (10 ms).
- Die Partien melden sich nur einmal am Tag beim Gate, nicht nach jedem Zug.
- Bei erreichtem Tageslimit zeigt das Spiel „Online heute ausgelastet, lokal geht immer“.

Quellen (geöffnet am 22.12.2026): [Durable Objects Pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [Durable Objects Limits](https://developers.cloudflare.com/durable-objects/platform/limits/), [Workers Limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers Pricing](https://developers.cloudflare.com/workers/platform/pricing/)

## 11. Datenschutz und Missbrauchsschutz

Es gibt keine frei geschriebenen Inhalte, die andere sehen; deshalb braucht es weder Moderation noch Meldefunktion.

**Datenschutz**

- Kein Konto, keine Cookies, keine Analytics, keine Fremd-Hosts; Content-Security-Policy `default-src 'self'`.
- Lokale Partien: Namen bleiben auf dem Gerät. Online-Partien: Namen liegen nur in der Partie und werden mit ihr gelöscht.
- IP-Adressen werden nicht gespeichert; das Gate nutzt einen Hash aus IP und täglich wechselndem Salz, der nach 1 h verfällt.
- Spielerschlüssel: 128 Bit Zufall, serverseitig nur als SHA-256-Hash, Vergleich in konstanter Zeit. Im Zugangslink steht er hinter dem `#`.
- Fristen: Lobby ohne Start 24 h, beendete Partie 7 Tage. Laufende Partien bleiben, bis der Gastgeber sie löscht oder der Server sie auslagert; dann liegen sie nur noch auf dem Gerät des Gastgebers.
- Worker-Logs aus oder nur Fehler ohne Nachrichteninhalt.
- Hinweis unter „Info“: was gespeichert wird, wie lange, dass Cloudflare die Verbindung verarbeitet, wer Betreiber ist.

**Ab 13**

- Namen sind frei, auch online. Schutz: 1 bis 16 Zeichen, nur Buchstaben, Ziffern, Leerzeichen und einfache Satzzeichen, keine Links oder Steuerzeichen. Eine kleine Sperrliste grober Schimpfwörter (Deutsch und Englisch) prüft auf Gerät und Server. Doppelte Namen in einer Partie sind gesperrt (Groß- und Kleinschreibung zählt nicht, wie bei der Wichtel-App).
- Der Gastgeber kann in der Lobby Sitze entfernen; während der Partie kann er einen anstößigen Namen auf „Spieler 3“ o. Ä. zurücksetzen.
- Nur 8 feste Kurzreaktionen, gedrosselt und stummschaltbar.
- Altersangabe unter „Info“ (Vorschlag USK 0).

**Missbrauchsschutz**

| Gefahr | Gegenmaßnahme |
| --- | --- |
| Massenhaft Partien anlegen | 10 neue Partien pro Adress-Hash und Stunde, 50 pro Tag |
| Codes erraten | 31^6 ≈ 887 Mio. Codes; 30 Abfragen unbekannter Codes pro Hash und Stunde |
| Fremden Sitz übernehmen | nur mit Spielerschlüssel; Code erlaubt nur Beitritt in der Lobby |
| Nachrichten fluten | 2 KB pro Nachricht, 10 pro Sekunde, Schließen bei Wiederholung |
| Störer in der Lobby | Gastgeber entfernt Sitze; Start nur auf Knopfdruck |
| Anstößige Namen | Zeichen- und Längenregel, Sperrliste, Gastgeber setzt Namen zurück |
| Schummeln | Server prüft jeden Zug, `seq` verhindert Doppelzüge; KI-Züge rechnet der Server; ausgelagerte Partien tragen eine HMAC-Prüfsumme |
| Zugangslink weitergegeben | „Neuen Zugangslink erzeugen“ macht den alten ungültig |
| Partie blockieren | Aufgeben; Gastgeber markiert abwesende Sitze als aufgegeben |
| Tageslimit ausreizen | Begrenzungen oben, optional `CREATE_KEY` wie bei der Wichtel-App |

## 12. Repos, Build und Deploy

Zwei Repos: `truegames-core` (Kern, versioniert) und `kaesekaestchen` (Spiel, Plugin, Worker-Einstieg). Das Spiel bindet eine feste Kernversion per Git-Tag ein und wird wie die Wichtel-App über Cloudflare Workers Builds aus GitHub ausgerollt.

Stand: `byoernn/truegames-core` ist angelegt (privat) und enthält dieses Dokument als `docs/design.md`. Der Inhaber schaltet es öffentlich. `kaesekaestchen` ist noch nicht angelegt.

**truegames-core**

```
src/server/   createGameWorker, createGameRoom, Gate, Routen, Protokoll
src/client/   createRoom, LocalRoom, RemoteRoom, Schlüsselablage
src/i18n/     Texte des Kerns (de.json, en.json)
src/shared/   Nachrichtenschemas, Namensprüfung mit Sperrliste, Reaktionen
testkit/      Konformitätstests für Plugins, gemeinsame Tests für beide Transporte, Fake-Uhr
examples/     Mini-Plugin (Zahlenraten) als Referenz
test/         Tests des Kerns
```

Veröffentlichung über Git-Tags nach SemVer (`v0.1.0`). Einbindung: `"truegames-core": "github:byoernn/truegames-core#v0.1.0"`. Kein npm-Paket, keine Laufzeit-Abhängigkeiten.

**kaesekaestchen**

```
src/rules/    Regelmodul (rein): Kanten am Feld, Zug, Aussetzen, Ende
src/shapes/   Vorlagen, Zufallsgenerator, Prüfung
src/ai/       KI-Stufen, Web Worker
src/ui/       Spielfeld, Bildschirme, Formeditor, Optik
src/i18n/     de.json, en.json (alle Texte)
src/plugin/   Plugin für den Kern
src/worker.js Einstieg: Kern + Plugin
public/       Assets, Schriften (WOFF2), Icons, Service Worker
test/         Regeln, Formen, KI, Plugin, E2E
```

```js
// src/worker.js
import { createGameWorker, createGameRoom, Gate } from 'truegames-core/server';
import plugin from './plugin/index.js';
export class GameRoom extends createGameRoom(plugin) {}
export { Gate };
export default createGameWorker({ plugin });
```

```toml
# wrangler.toml
name = "kaesekaestchen"
main = "src/worker.js"
compatibility_date = "2026-12-01"

[assets]
directory = "./dist"
binding = "ASSETS"
run_worker_first = ["/api/*"]

[[durable_objects.bindings]]
name = "ROOM"
class_name = "GameRoom"

[[durable_objects.bindings]]
name = "GATE"
class_name = "Gate"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["GameRoom", "Gate"]
```

- **Build:** Vite oder esbuild bündelt nach `dist/`; das Regelmodul geht in Seite, Web Worker und Worker. Der Service Worker cacht alle Assets, `/api/*` nie.
- **Deploy:** Workers Builds mit `npx wrangler deploy`. Zuerst `kaesekaestchen.<konto>.workers.dev`, später Subdomain `kaesekaestchen.<eigene-domain>` (Release-Blocker laut Katalog-README). Jeder Worker bekommt unter `workers.dev` kostenlos seine eigene Subdomain; damit hat jedes Spiel schon jetzt einen eigenen Host. Eine eigene Domain kostet Geld (bei Cloudflare zum Selbstkostenpreis, für .com rund 10 USD im Jahr). Kostenlose Domains bieten nur wenige Stellen, etwa eu.org mit Prüfung von Hand und längerer Wartezeit. Rollout nur auf ausdrückliche Anweisung.

**Katalog-Eintrag (Entwurf)**

- `title`, `description`, `tags` und `saveInfo` auf Deutsch und Englisch.
- `id: kaesekaestchen`, `type: pwa`, Kategorie `denken` oder `strategie`, `orientation: any`, `durationMin: 10`, `offline: true`, `ageRating.usk: 0`, `isOwnTitle: true`, `hasDemoOrLite: false`.
- `web.allowedHosts`: nur der Spiel-Host (Seite und Server unter derselben Adresse).
- `saveInfo`: „Spielstand nur auf diesem Gerät; Online-Partien liegen bis 7 Tage nach Ende auf dem Spielserver.“
- `truegamesProgress: true`; das Spiel schreibt `truegames.progress` v1 ab Version 1 (Abschnitt 9).

## 13. Tests und Meilensteine

| Ebene | Was | Werkzeug |
| --- | --- | --- |
| Regeln | Zufallspartien auf Zufallsformen: jede endet, Kästchensumme stimmt, Extrazug, Ende nach Runde Aussetzen, Zugzwang verbietet Aussetzen, Schließen bleibt freiwillig | `node --test` |
| Formen | Generator und Vorlagen liefern zusammenhängende Formen in den Grenzen; Server weist ungültige Masken ab | `node --test` |
| KI | jede Stufe ≥ 70 % gegen die vorige; 300 ms auf 400 Kästchen; `solve` liefert exakte Ergebnisse | Node, Benchmarks |
| Rätsel (M7) | jedes Rätsel lösbar, höchstens 18 freie Striche, Lösung in unter 300 ms | `node --test` |
| Plugin | Konformitäts-Testkit des Kerns | `truegames-core/testkit` |
| Kern | gemischte Sitze, Beitreten, Wiedereinstieg, mehrere Sitze pro Gerät, KI-Züge im Durable Object, Markieren als aufgegeben, Rückgängig, Zugangslink, Auslagern und Wiederherstellen, `stale_seq`, Fristen per Alarm, Begrenzungen | Vitest mit Workers-Pool (Miniflare) |
| Sprachen | gleiche Schlüssel in `de.json` und `en.json`, kein fest eingebauter Text, Screenshots in beiden Sprachen | `node --test`, Playwright |
| Transporte | dieselbe Testfolge gegen `LocalRoom` und `RemoteRoom` | Vitest |
| End-to-End | lokal und online spielen, Form zeichnen, Touch-Emulation, Verbindungsabbruch | Playwright |
| Fortschritt | geschriebene `truegames.progress` besteht `tools/check-progress.mjs` | Node |
| Datenschutz | nur eigener Host, keine Cookies, Namen lokaler Partien verlassen das Gerät nicht; Namensregeln und Sperrliste | Playwright-Netzwerkprüfung, `node --test` |
| Offline | Start ohne Netz nach erstem Besuch | Playwright, Service Worker |

**Meilensteine**

1. **M0** Design abgenommen, offene Fragen beantwortet.
2. **M1** Regeln und Feld: Regelmodul mit Formen, Zugzwang, Aussetzen und Rückgängig, Formgenerator, Vorlagen, Spielfeld, Optik, Touch, Texte auf Deutsch und Englisch.
3. **M2** truegames-core v0.1 mit `LocalRoom`: Kern-Ablauf im Browser, Client-Schnittstelle, Testkit; Käsekästchen läuft lokal mit Hier- und KI-Sitzen.
4. **M3** KI: vier Stufen im Web Worker, Stärketests bestanden.
5. **M4** Online: Worker, GameRoom, Gate, `RemoteRoom`, Lobby, KI im Durable Object, Spielerschlüssel. Test-Deploy auf workers.dev nur nach Freigabe.
6. **M5** Feinschliff: Formeditor, Meine Partien, Revanche, Zugangslink, Auslagern und Wiederherstellen, Aufräumen, Datenschutzhinweis, Härtung.
7. **M6** Katalogreif: PWA offline, Screenshots, Kuratierungs-Checkliste, Katalog-Eintrag.

8. **M7** Rätsel „Gewinne von hier aus“: Generator und Löser, 4 Hefte, Rätsel des Tages, eigene Rätsel (Abschnitt 14).

Danach möglich: Rätsel und Formen per Code teilen, Zufallsgegner, Rangliste.

## 14. Erstes Feature danach: Rätsel „Gewinne von hier aus“

Das Rätsel ist das erste Feature nach Version 1 (Meilenstein M7). Es zeigt eine angefangene Partie, und man soll sie gegen eine perfekt spielende KI gewinnen. Es läuft ganz offline und braucht keinen Server.

### Spielidee

- Ein Rätsel ist eine Stellung: Feldform, schon gesetzte Striche, schon vergebene Kästchen und wer am Zug ist. Man selbst ist am Zug.
- Aufgabe: „Gewinne von hier aus“ oder „Hole mindestens 7 Kästchen“. Gegner ist immer der Rechenmeister mit exakter Suche, er macht keine Fehler.
- Es gelten die normalen Regeln. Jedes Rätsel nennt, ob Zugzwang gilt; die meisten Hefte nutzen den Standard mit Zugzwang, das Meister-Heft auch Rätsel mit Aussetzen.
- Immer zu zweit: ich gegen die KI. Die Ketten-Theorie ist zu zweit eindeutig, deshalb lassen sich die Rätsel sauber prüfen.
- Scheitern ist billig: „Nochmal von vorn“ setzt die Stellung zurück. Nach dem Lösen zeigt eine Wiedergabe den Lösungsweg.

### Inhalte

| Teil | Inhalt |
| --- | --- |
| Rätselhefte | 4 Hefte mit je 15 Rätseln: Einstieg (sichere Striche, gierig nehmen), Ketten (wer öffnet was), Doppelkreuz (zwei Kästchen liegen lassen), Meister (Ringe, Aussetzen, freie Formen) |
| Rätsel des Tages | aus dem Datum erzeugt, auf allen Geräten gleich, ohne Server |
| Eigene Rätsel | aus einer laufenden Partie „Als Rätsel speichern“; das Spiel prüft, ob sie lösbar ist |
| Später | eigene Rätsel per kurzem Code mit Freunden teilen |

Die Hefte führen die Strategie Schritt für Schritt ein. Jedes Heft beginnt mit einem kurzen Erklärbild auf Karopapier.

### Erzeugen und prüfen

- Ein Node-Skript im Repo erzeugt Kandidaten: Zufallsformen oder Vorlagen, gespielt von KI-Stufen bis kurz vor Schluss.
- Der exakte Löser prüft jede Stellung. Aufgenommen wird sie nur, wenn sie gewinnbar ist und die meisten ersten Züge verlieren. Das macht das Rätsel interessant.
- Schwierigkeit aus drei Werten: Zahl der verlierenden ersten Züge, Länge des Lösungswegs, nötige Kniffe (Doppelkreuz, Aussetzen, Ring).
- Höchstens 18 freie Striche pro Rätsel. So rechnet der Rechenmeister auch auf dem Handy in unter 300 ms exakt.
- Die Hefte liegen als JSON im Spiel (unter 50 KB). Der Löser läuft beim Bau noch einmal über alle Rätsel; ein Test schlägt fehl, wenn eines nicht mehr lösbar ist.

### Bedienung

- Neuer Eintrag „Rätsel“ auf dem Startbildschirm: Hefte als Karopapier-Seiten mit Häkchen.
- Spielfeld wie gewohnt, oben steht die Aufgabe. Knöpfe: „Tipp“ markiert einen Strich, der nicht verliert. „Nochmal“ setzt zurück.
- Wertung: 3 Sterne ohne Tipp im ersten Versuch, 2 ohne Tipp, 1 mit Tipp.

### Daten und Fortschritt

- `kk.v1.puzzles`: gelöste Rätsel mit Sternen, Datum des letzten Tagesrätsels, eigene Rätsel.
- `truegames.progress`: Erfolge `heft_1` … `heft_4`, `tag_7` und die Zahlen `raetsel` und `sterne` kommen mit M7 dazu.
- Datenformat eines Rätsels: `{ id, shape: { w, h, cells }, edges, boxes, toMove, zugzwang, goal: { type: 'win' | 'atLeast', n } }`. So passt es später auch zum Teilen per Code.

### Was Version 1 dafür vorbereitet

- Das Regelmodul lädt beliebige Zwischenstände, nicht nur leere Felder.
- Stufe 4 hat eine eigene Schnittstelle `solve(state)`, die den besten Zug und das sichere Ergebnis liefert.
- Der Formgenerator und die Formprüfung sind eigenständige Module.

## 15. Entscheidungen und offene Fragen

**Entschieden am 22.12.2026**

- Freie Feldformen aus Blöcken.
- `truegames-core` als privates Repo angelegt; der Inhaber schaltet es öffentlich.
- Namen überall frei eintippbar, auch online; Schutzregeln: Länge, Zeichen, Sperrliste, keine Doppelten, Gastgeber setzt zurück.
- KI immer verfügbar; ein einziger Weg für lokale und Online-Partien. Online rechnet die KI im Durable Object.
- Kein Zeitlimit. Zugzwang ist Standard: Strich setzen ist Pflicht, Schließen bleibt freiwillig. Ohne Zugzwang darf man aussetzen; eine Runde Aussetzen beendet die Partie.
- Rückgängig als Option zum Üben, Standard aus.
- Abwesende: Der Gastgeber markiert sie als aufgegeben, die anderen spielen weiter.
- Ruhende Partien bleiben ohne Frist. Der Gastgeber löscht sie; braucht der Server Platz, lagert er sie auf das Gerät des Gastgebers aus.
- Obergrenze: lokal 16, online 12 Personen.
- Kein Mitnahme-Link pro Sitz. Stattdessen Spielerschlüssel mit Zugangslink (Stufe 1); Fremd-Logins als mögliche Stufe 2.
- Erst einmal keine eigene Domain; jedes Spiel läuft unter seiner eigenen `workers.dev`-Subdomain.
- Deutsch und Englisch von Anfang an.
- Rätsel „Gewinne von hier aus“ ist das erste Feature nach Version 1.
- Dieses Dokument liegt in `truegames-core` unter `docs/design.md`.
- `truegames.progress` v1: Erfolge und Zahlen wie in Abschnitt 9; das Format beschreibt `docs/progress.md` in `truegames-catalog`.

**Offen**

- [ ] Stufe 2 der Anmeldung (TrueGames-Konto mit Google, Microsoft und GitHub): gewünscht, und wenn ja, ab wann? Bis dahin gilt Stufe 1 mit Zugangslink.
- [ ] Dokumentationsformat für alle Repos: arc42 als Gliederung. ASD-STE100 ist eine Norm nur für Englisch. Sollen die Dokumente auf Englisch nach STE100 entstehen, oder auf Deutsch mit Schreibregeln nach dem Vorbild von STE100?
