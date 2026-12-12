# 015 — Gesetzestexte als eine statische Datei je Gesetz, Fenster neben dem Licht

**Status:** accepted
**Date:** 2026-12-10

## Context

Tobi: „Ich will, dass wenn man ein Gesetz auswählt, in einem Fenster neben dem
Licht der Gesetzestext angezeigt wird." Der Text war bisher nur in
`build/laws_parsed` vorhanden, als rohes GII-Markup (`<P>`, `<DL>`,
CALS-Tabellen, `<Split/>` …), und wurde nicht ausgeliefert.

Gemessen am vollen Bestand: 254 MB Text in 6.153 Gesetzen, im Median 7 KB,
1 % über 550 KB, das größte 3,3 MB. gesetze-im-internet.de sendet
`X-Frame-Options: sameorigin` und keine CORS-Header — der Text lässt sich im
Browser weder einbetten noch von dort nachladen.

## Decision

**Daten.** Stufe 14 (`render_texts`, `src/text_renderer.py`) schreibt je Gesetz
`data/<jurisdiction>/laws/<slug>.json`: die Vorschriften in Reihenfolge, jede
mit `label`, `title` und fertigem `html`; Gliederungs-Überschriften („Buch 1 –
Allgemeiner Teil") als Einträge mit `level`. Die Dateien liegen im Repo wie die
übrigen Daten (Tobi: „Ins Repo unter /data") und werden einzeln geladen, wenn
ein Gesetz geöffnet wird. Der Knoten trägt dafür seinen `slug`.

Das HTML baut der Renderer Tag für Tag aus einer festen Liste; jeder Text wird
escaped, nichts aus der Quelle wird durchgereicht. Deshalb darf das Frontend es
mit `innerHTML` einsetzen. Abbildungen und PDF-Anlagen stecken im Zip des
Gesetzes und werden nicht ausgeliefert — an ihrer Stelle steht ein Hinweis, das
Fenster verlinkt die amtliche Seite.

Der Parser (Stufe 04) nimmt die `gliederungseinheit` jetzt mit; vorher gingen
die Überschriften der Bücher, Abschnitte und Titel verloren.

**Fenster.** Die Kurzinfo-Karte bleibt, wie sie abgenommen ist; ein Knopf „Text
lesen" öffnet das Fenster (Tobi: „Karte bleibt, Text auf Knopfdruck"). Auf
breiten Bildschirmen rückt das Bild nach links, das Fenster steht rechts neben
dem Licht und folgt ihm, eine feine Linie verbindet beide. Auf schmalen
(< 700 px) ist „daneben" kein Platz: der Text ist ein Blatt über dem unteren
Teil, die Karte weicht solange.

## Alternatives considered

- **Live von gesetze-im-internet.de** (iframe oder fetch) — technisch
  ausgeschlossen, siehe oben.
- **Texte außerhalb von Git ausliefern** (Release, eigener Branch) — hält das
  Repo klein, braucht aber eine eigene Auslieferung. Von Tobi abgewählt.
- **Vorerst nur lokal, nicht committen** — verschiebt die Frage nur.
- **`base.html` + Patches je Gesetz** (alter Plan, ARCHITECTURE §5) — war für
  Versionsvergleiche gedacht, die laut VISION Zugabe sind. Eine JSON-Datei mit
  Vorschriften als Liste gibt dem Fenster Sprungliste und Überschriften, ohne
  HTML zu zerlegen; Versionen können später daneben liegen.
- **Fenster ersetzt die Karte** bzw. **Karte plus immer offenes Textfenster** —
  von Tobi abgewählt.
- **Bilder von GII verlinken** — die Dateien liegen nicht unter
  `/<slug>/<datei>` (404 geprüft); mit ausliefern hieße, die Zips anders zu
  entpacken. Offen gelassen.

## Consequences

- `/data` wächst von 15 MB auf rund 213 MB (198 MB Texte in 6.153 Dateien; Git
  packt sie deutlich kleiner). Aus der Git-Historie ist das nicht mehr sauber
  zu entfernen. Der wöchentliche Lauf schreibt alle Dateien neu; Git sieht nur
  die geänderten Gesetze.
- Der Hoster muss `/data/<jurisdiction>/laws/` mit ausliefern, also gut 6.000
  Dateien mehr als bisher.
- Das BGB (1,8 MB, 2.550 Vorschriften) öffnet in rund einer halben Sekunde; die
  ganze Vorschriftenliste steht dann im DOM. Für den Bestand reicht das, ein
  Nachladen in Stücken war nicht nötig.
- Verweise im Text sind noch nicht klickbar (ADR 011 kennt nur Gesetz → Gesetz).
- Eine Änderung am Parser läuft durch alle Stufen ab 04, weil sich
  `laws_parsed` ändert; die übrigen Daten kamen dabei Byte für Byte gleich
  heraus.
