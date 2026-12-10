# Dota 2 Hub

Die Dota-2-Profiszene an einem Ort: Spielplan (mit Live-Spielen und Stream-Links),
Ergebnisse, Turniere, Transfers und offizielle News. Gebaut wie LEC Fantasy, nur
zum Anschauen — kein Login, keine Punkte.

**Seite:** <https://fne-stack.github.io/dota-hub/>

## Seiten

| | |
|---|---|
| **Spielplan** | Läuft gerade + kommende Spiele nach Tagen, deutsche Zeit, Stream-Link, „Zum nächsten Spiel", Export als Kalender (.ics) |
| **Ergebnisse** | Fertige Spiele, Verlierer ausgegraut; werden 45 Tage gesammelt |
| **Turniere** | Laufende und kommende Turniere mit Tier, Daten, Preisgeld; antippen = nur dessen Spiele |
| **Transfers** | Die letzten 50 Kaderwechsel mit Quelle |
| **News** | Valves offizielle Ankündigungen, Patches markiert |

Filter: Tier 1 / Tier 1–2 / Alle, ein Team, und **★ Meine Teams** (Teams folgen,
pro Gerät gespeichert). Läuft als App auf dem Handy („Zum Home-Bildschirm").

## Daten

`scripts/fetch_dota.py` → `data/dota.json`, per GitHub Action alle 2 Stunden.

- **Liquipedia** (CC BY-SA 3.0): Spielplan, Ergebnisse, Tiers, Transfers. Ihre
  API-Regeln: eigener User-Agent, gzip, höchstens ein `parse` pro 30 s.
- **Steam** (ISteamNews, App 570): News.
- **OpenDota**: Team-Logos. Liquipedia lässt seine Bilder nicht auf fremden Seiten
  anzeigen (403); Teams ohne OpenDota-Logo zeigen ihre Initialen.

Die Daten sind ein Stand alle 2 Stunden. „Läuft" und „Ergebnis folgt" rechnet die
Seite aus der Startzeit, damit ein Spiel nie ewig als live dasteht.

Lokal: `python scripts/fetch_dota.py`, dann `python -m http.server` und
<http://localhost:8000> öffnen.
