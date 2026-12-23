# 018 — Schlanke Kanten-Datei fürs Frontend neben der vollen

**Status:** accepted
**Date:** 2026-12-23

## Context

Bevor die Seite etwas zeigt, lädt sie `nodes.json` (4,2 MB) und `edges.json`
(6,9 MB). 14.260 der 38.954 Kanten sind weiche Kanten, die das Frontend
überspringt; jede Kante trägt zwei leere Felder (`valid_from`, `valid_to`), und
die Datei ist eingerückt (Audit vom 23.12.2026, T-19). Die Stufen 12 und 13
lesen dieselbe Datei und brauchen die weichen Kanten. Tobi hat am 23.12.2026
entschieden: eine schlanke Datei zusätzlich.

## Decision

- Regel `slim_edges` (Stufe 11) schreibt `data/_global/edges-slim.json` aus
  `edges.json`: nur `explicit`-Kanten, gleiche Reihenfolge, ohne leere Felder,
  ohne Einrückung. Die Felder heißen wie in der vollen Datei.
- `edges.json` bleibt unverändert; sie ist die Quelle für die Pipeline.
- Das Frontend lädt die schlanke Datei. Fehlt sie (404, oder der Host liefert
  stattdessen die Seite selbst), lädt es `edges.json`.
- Eigene Regel und eigenes Modul (`src/slim_edges.py`): eine Änderung am Format
  darf das Layout nicht neu rechnen lassen.

Gemessen an den eingecheckten Kanten: 2,4 MB statt 6,9 MB, 24.694 Kanten.

## Alternatives considered

- **`edges.json` selbst verkleinern** — verworfen: Layout und Farbe lesen die
  weichen Kanten daraus.
- **Knappere Form** (Indizes statt IDs, Felder ohne festen Wert weglassen) —
  nicht gewählt: spart mehr, ist aber ein zweites Format, das beide Seiten
  kennen müssten. So passt derselbe Lesecode auf beide Dateien.

## Consequences

- Zwei Dateien mit demselben Inhalt können auseinanderlaufen. Snakemake baut
  die schlanke neu, sobald sich `edges.json` ändert; Stufe 17 vergleicht sie.
- In `/data` fehlt die Datei bis zum nächsten Pipeline-Lauf; bis dahin gilt der
  Rückfall, mit einer vergeblichen Anfrage mehr.
- Braucht das Frontend einmal weiche Kanten, müssen sie hier aufgenommen werden.
