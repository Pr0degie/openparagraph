# 013 — Pipeline-Läufe: Änderungen erkennen, gleiche Eingabe = gleiche Ausgabe

**Status:** accepted — Punkt 4 (Embeddings auf der CPU) abgelöst durch 014
**Date:** 2026-12-09

## Context

Der erste volle Lauf unter Windows hat drei Annahmen widerlegt, auf denen
`CLAUDE.md` („Trust Snakemake's input/output declarations", „Stages must be
idempotent and deterministic") stand:

- Nach einem Fix in `src/gii_parser.py` meldete `snakemake bundle` „Nothing to be
  done". Snakemake vergleicht nur den Bytecode des `run:`-Blocks einer Regel —
  nicht die Module, die er importiert, und nicht einmal Funktionen, die im Block
  verschachtelt sind.
- Stufe 02 und Stufe 05 nannten sich „resumable" bzw. „cached", waren es aber
  nicht: Snakemake löscht die Outputs einer Regel, bevor sie läuft. Jede
  Parser-Änderung lud alle ~6.000 Gesetze neu, und das FNA-PDF wurde bei jedem
  Lauf neu ausgewertet.
- Zwei Läufe mit identischen Kanten legten jedes Gesetz an eine andere Stelle.
  Stufe 02 und 06 schrieben ihre Ergebnisse in der Reihenfolge, in der Threads
  fertig wurden; die Knotenreihenfolge folgt diesen Dateien, FA2 summiert in
  Knotenreihenfolge, und über hunderte Iterationen wird aus anderer Rundung eine
  andere Karte. Der feste `seed` in der Config hat nie gereicht.

## Decision

1. **Jede Regel nennt die `src`-Module, die sie importiert, als Input**
   (`code=code("ref_matcher")`, Helfer im Snakefile, indirekte Importe
   eingeschlossen). `tests/test_rule_code_inputs.py` vergleicht die Listen mit
   den tatsächlichen Importen.
2. **Was sich aus verschiedenen Gründen ändert, sind verschiedene Regeln.**
   `download_laws` lädt, `build_slug_table` liest die Header;
   `parse_fna_pdf` liest das PDF, `scrape_fna` ordnet zu. Eine Datei, die als
   Cache gedacht ist, darf kein Output der Regel sein, die sie benutzt.
3. **Ausgaben haben eine feste Reihenfolge, Verfahren hängen nicht von der
   Reihenfolge ihrer Eingaben ab.** Stufe 02 und 06 schreiben sortiert;
   `build_nx_graph` und die Entspannungen sortieren Knoten und Kanten selbst.
   Parallel gerechnet wird nur, wo das Ergebnis davon unabhängig ist (Blöcke,
   die nur lesen; `pool.map` in Eingabereihenfolge).
4. **Embeddings bleiben auf der CPU**, obwohl eine GPU sie in Sekunden statt
   zwei Minuten rechnen würde.

Gemessen danach: zwei Läufe liefern `nodes.json` und `layout.json` Byte für
Byte gleich, auch ein erzwungener voller Lauf auf allen Kernen; ein voller Lauf
dauert 7:23 statt 21 Minuten (zusammen mit den Layout-Änderungen aus ADR 012).

## Alternatives considered

- **Bei Code-Änderungen von Hand `--forcerun`** — verworfen: man muss wissen,
  welche Stufe ein Modul benutzt, und der Fehlerfall ist still (alte Ausgabe,
  kein Hinweis).
- **Inhalts-Hash der Module als `params`** statt Datei-Inputs — verworfen:
  würde Neuläufe nach rein kosmetischen Änderungen auch nicht vermeiden, und
  die Begründung im Dry-Run („Updated input files: src/ref_matcher.py") ist bei
  Inputs lesbarer.
- **XML-Ordner über Läufe behalten** (Marker-Datei statt `directory()`-Output),
  damit der Download nur Fehlendes holt — verworfen: dann würde ein geändertes
  Gesetz lokal nie neu geladen. Das Löschen ist es, was die Daten frisch hält.
- **Embeddings auf der GPU** (RTX 4070 vorhanden) — vertagt: andere Rundung als
  die CPU der CI, also sicher verschiedene Karten auf Tobis Rechner und in der
  wöchentlichen Aktualisierung; dazu ein ~2,5 GB großes Paket.
- **Mehr Download-Verbindungen** — gemessen ohne Wirkung (184 s mit 8, 174 s
  mit 4): der Server begrenzt, nicht die Zahl der Verbindungen.

## Consequences

- `snakemake bundle` genügt nach jeder Änderung; `--forcerun` ist die Ausnahme.
- Preis der Datei-Zeit-Prüfung: auch eine kosmetische Änderung an einem Modul
  (Lint, Kommentar) lässt seine Stufe und alles dahinter neu laufen. Beim
  Aufräumen von `law_serializer.py` waren das 4:42 Minuten — mit identischem
  Ergebnis.
- Wer eine Regel anfasst, hält ihre `code(...)`-Liste aktuell; der Test meldet
  es sonst.
- Reproduzierbar heißt: auf derselben Plattform. Ob Linux (CI) und Windows
  dieselbe Karte liefern, ist nicht geprüft — BLAS und Compiler können in den
  letzten Stellen abweichen, und FA2 verstärkt das.
- Nach den Messungen bleibt als Laufzeit: Download 3:04, Embeddings 2:04,
  Layout 1:51 (FA2 73 s). Ohne Abstriche bei Frische oder Reproduzierbarkeit ist
  dort nichts Großes mehr zu holen.
