# 019 — Stufe 17 prüft die Daten, `bundle` hängt davon ab

**Status:** accepted
**Date:** 2026-12-23

## Context

Nichts prüfte die erzeugten Daten, bevor sie committet wurden (Audit vom
23.12.2026, B-06). Ein fehlgeschlagener Download eines Gesetzes wird nur
protokolliert; antwortet die Quelle für die Hälfte der Gesetze mit Fehlern,
entsteht ein halber Graph. Stufe 17 war ein leerer Platzhalter, die Schwellen in
der Config las niemand, und eine davon hätten die heutigen Daten gerissen (46 %
Gesetze ohne FNA-Code, erlaubt waren 35 %). Tobi hat am 23.12.2026 entschieden:
bauen, `bundle` davon abhängig machen, Schwellen an die heutigen Daten anpassen.

## Decision

`rules/17_validate.smk` ruft `src/validator.py` auf; `bundle` verlangt den Marker
`build/.validated`. Der Lauf bricht mit einer Liste aller Funde ab, wenn

- ein Knoten oder eine Kante nicht dem Schema aus ARCHITECTURE.md §5 entspricht
  (auch unbekannte Felder, `NaN`, falsche Schreibweise des Gebiets),
- Zahl der Gesetze oder Verweise oder der Anteil ohne FNA-Code außerhalb der
  Schwellen liegt,
- eine Knoten-ID doppelt ist, eine Kante im eigenen Gebiet oder ein Eintrag im
  Resolver auf kein Gesetz zeigt, ein Gesetz ohne Code keine weiche Kante hat,
  ein Gesetz keine Textdatei hat,
- `edges-slim.json` nicht zu `edges.json` passt (ADR 018).

Die Schwellen stehen unter `validation` in `config.yaml`, mit der Herleitung:
Gesetze 5.500–6.800 (heute 6.153, ±10 %), Verweise 21.000–28.500 (heute 24.694,
±15 %), ohne Code höchstens 50 % (heute 46,4 %).

## Alternatives considered

- **`jsonschema`** — verworfen: eine Tabelle Feld → Prüfung genügt für zwei
  flache Objekte und braucht keine Abhängigkeit.
- **Vergleich mit den zuletzt committeten Daten** statt fester Schwellen —
  verworfen: Die Regel überschreibt genau diese Dateien, und eine Stufe darf nur
  aus ihren deklarierten Eingaben lesen.
- **Nur warnen** — verworfen: eine unbeaufsichtigte Aktualisierung liest keine
  Warnung.

## Consequences

- Die Dateien unter `/data` sind schon geschrieben, wenn die Prüfung scheitert.
  Nach einem roten Lauf also nicht committen; `git restore data` holt den alten
  Stand zurück.
- Wächst der Bestand über eine Schwelle, scheitert ein richtiger Lauf. Dann die
  Schwelle samt Kommentar anheben.
- Ein neues Feld an Knoten oder Kante muss auch in `validator.py` stehen.
- Kleine Lücken fallen nicht auf: Erst ab rund 650 fehlenden Gesetzen schlägt
  die Zählung an.
