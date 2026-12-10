# Dota 2 Hub

Die Dota-2-Profiszene an einem Ort: Spielplan (mit Live-Spielen und Stream-Links),
Ergebnisse, Turniere, Transfers und offizielle News. Gebaut wie LEC Fantasy, nur
zum Anschauen — kein Login, keine Punkte.

**Seite:** <https://fne-stack.github.io/dotahub/>

## Seiten

| | |
|---|---|
| **Live** | Laufende Turnierspiele direkt von OpenDota, alle 30 s: Kills, Spielzeit, Gold-Vorsprung, alle 10 Helden mit Spielern, Zuschauer, Serienstand, Stream-Link; beendete Spiele noch 15 min |
| **Spielplan** | Läuft gerade + kommende Spiele nach Tagen, deutsche Zeit, Stream-Link, „Zum nächsten Spiel", Export als Kalender (.ics) |
| **Ergebnisse** | Fertige Spiele, Verlierer ausgegraut; werden 45 Tage gesammelt |
| **Teams** | Alle Teams aus Spielplan und Ergebnissen, suchbar. Teamseite: Lineup mit Statline pro Spieler (Spiele, Siege, K/D/A, KDA, GPM, XPM, LH, letzte Helden), Form der letzten 20 Spiele, meistgespielte Helden, nächste Spiele, letzte Serien und Einzelspiele, Transfers. Spielerseite: Statline, Heldenpool, letzte 25 Spiele. Teamnamen in Spielplan und Live führen hierher |
| **Turniere** | Laufende und kommende Turniere mit Tier, Daten, Preisgeld; antippen = nur dessen Spiele |
| **Transfers** | Die letzten 50 Kaderwechsel mit Quelle |
| **News** | Valves offizielle Ankündigungen, Patches markiert |

Filter: Tier 1 / Tier 1–2 / Alle, ein Team, und **★ Meine Teams** (Teams folgen,
pro Gerät gespeichert). Läuft als App auf dem Handy („Zum Home-Bildschirm").

## Daten

`scripts/fetch_dota.py` → `data/dota.json`, per GitHub Action alle 30 Minuten
(GitHub startet geplante Läufe oft ein paar Minuten später). Der **Live**-Tab holt
sich seine Daten selbst im Browser von OpenDota (`/api/live`), alle 30 s, solange
er offen ist — mit der Übertragungsverzögerung des Turniers (meist 2–15 min).
Team- und Spielerseiten holen ihre Statistiken ebenfalls im Browser von OpenDota
(`/api/teams/<id>`, `/matches`, SQL-Explorer über die letzten 40 bzw. 50
Profispiele), 20 min zwischengespeichert. Die OpenDota-Team-ID (`od`) schreibt
`fetch_dota.py` zu jedem Team.

- **Liquipedia** (CC BY-SA 3.0): Spielplan, Ergebnisse, Tiers, Transfers. Ihre
  API-Regeln: eigener User-Agent, gzip, höchstens ein `parse` pro 30 s.
- **Steam** (ISteamNews, App 570): News.
- **OpenDota**: Team-Logos. Liquipedia lässt seine Bilder nicht auf fremden Seiten
  anzeigen (403); Teams ohne OpenDota-Logo zeigen ihre Initialen.

Spielplan und Ergebnisse sind ein Stand alle 30 Minuten. „Läuft" und „Ergebnis folgt" rechnet die
Seite aus der Startzeit, damit ein Spiel nie ewig als live dasteht.

Lokal: `python scripts/fetch_dota.py`, dann `python -m http.server` und
<http://localhost:8000> öffnen.
