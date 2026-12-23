# 011 — Verweise per Namens-Wörterbuch finden statt mit refex

**Status:** accepted
**Date:** 2026-12-09

## Context

Stufe 07/08 fanden Verweise in zwei Schritten: `refex` zog Zitate aus dem Text,
der Resolver ordnete das Freitext-Feld `book` einem Gesetz zu (ADR 003, 006, 007).
Im Ergebnis fehlte der größte Teil der Struktur: 5.994 Kanten, nur die Hälfte der
Gesetze hatte überhaupt eine, das BGB wurde von 21 Gesetzen zitiert, das
Grundgesetz von keinem. Ursachen im Resolver:

- Schlüssel unter drei Zeichen wurden verworfen — „GG" konnte nie auflösen.
- Gebeugte Namen passten nicht zum Titel: „des Bürgerlichen Gesetzbuchs" ≠
  „Bürgerliches Gesetzbuch".
- „Fünftes Buch Sozialgesetzbuch" / „SGB V" wurden nicht auf `SGB 5` abgebildet.

Dazu kam refex selbst: ~49 % Fehltreffer, die ein Wortfilter abfangen musste, und
Endlosschleifen bei einzelnen Gesetzen, für die ADR 008 einen Prozess-Pool mit
Timeout brauchte.

## Decision

**Der Korpus ist geschlossen — also suchen wir die Namen, die wir kennen.**
`pipeline/src/ref_matcher.py` baut aus `jurabk`, `langue` und TOC-Titel ein
Wörterbuch und sucht es im Text jedes Gesetzes:

- Abkürzungen (mind. zwei Großbuchstaben) matchen exakt und case-sensitiv;
  Jahres-Suffixe werden abgetrennt („BBG 2009" ist auch „BBG", bei mehreren
  Fassungen gewinnt die jüngste).
- Titel und Kurzbezeichnungen matchen auf grob gestemmten Tokens, damit jede
  Beugung denselben Schlüssel trifft.
- An jeder Stelle gewinnt der längste Treffer („Einführungsgesetz zum
  Bürgerlichen Gesetzbuche" → BGBEG, nicht BGB).
- SGB-Bücher werden vorab auf „SGB n" normalisiert.
- Ein Name, den mehrere Gesetze beanspruchen, wird verworfen; Ein-Wort-Namen
  zählen nur, wenn sie wie ein Gesetzesname enden und nicht generisch sind.

Stufe 07 schreibt einen Datensatz je Paar (Quelle → Ziel, Anzahl, Fundstellen),
Stufe 08 macht daraus nur noch Kanten und `reference-resolver.json`.
`legal-reference-extraction` und `pebble` entfallen als Dependencies.

Gemessen auf dem vollen Bestand (Texte aus `kmein/gesetze`, 6.146 Gesetze, durch
die echten Regeln 07 + 08): **24.213 Kanten**, 5.289 Gesetze mit mindestens
einer, BGB 476, GG 590, SGB 5 197 eingehend — in ~30 s auf einem Kern. Von den
alten Kanten werden 95 % wiedergefunden (der Rest sind fast nur Selbstverweise).
Zwei Stichproben (30 und 14 zufällig gezogene Kanten) waren alle korrekt — das
ist ein Indiz, kein Beweis.

## Alternatives considered

- **Resolver flicken** (kurze Schlüssel zulassen, Beugung normalisieren) —
  verworfen: behebt die Zuordnung, aber nicht, was refex gar nicht erst findet,
  und behält Fehltreffer-Filter, Prozess-Pool und Timeouts.
- **NER / ML-Modell** — verworfen: schwere Dependency für ein Problem, das bei
  bekanntem Zielkatalog ein Nachschlagen ist.
- **Nur nach „§ … <Name>"-Mustern suchen** — verworfen: „nach dem
  Bundesbeamtengesetz" ist auch ein Verweis; der Namenstreffer genügt.

## Consequences

- Löst ADR 003, 006, 007, 008 ab. `ref_extractor.py`, `ref_resolver.py` und ihre
  Tests sind gelöscht; die CLAUDE.md-Regel „immer über legal-reference-extraction"
  ist ersetzt.
- Kanten sind **Gesetz → Gesetz**. Die zitierte §-Nummer wird nicht mehr
  mitgeführt; `reference-resolver.json` bildet jetzt den gefundenen Namen
  („bürgerlichen gesetzbuchs") auf das Ziel ab statt der ganzen Zitatstelle. Wer
  später auf einzelne Paragraphen verlinken will, muss das am Treffer ergänzen.
- Kanten tragen zusätzlich `count`; `weight` bleibt 1.0, damit Wiederholungen
  das Layout nicht verzerren.
- Bekannte Lücken: Namen, die sich mehrere Gesetze teilen, fehlen (z. B.
  „Einigungsvertrag", „Bundesbeamtengesetz" ausgeschrieben); Verweise auf nicht
  mehr geltende Gesetze haben kein Ziel.
- Die Messung lief auf Markdown-Texten, nicht auf dem GII-XML. `langue` und
  `jurabk` aus GII können im Detail abweichen — die Zahlen nach dem ersten
  echten Pipeline-Lauf gegenprüfen.
- **Nachtrag vom selben Tag:** der erste echte Lauf ergab 14.527 Kanten statt
  ~24.000. Grund: im GII-XML steht der Kurztitel („Aufenthaltsgesetz") nicht in
  `langue`, sondern im eigenen Feld `kurzue`, das der Parser nicht las; die
  Markdown-Titel hatten ihn in Klammern dabei. Ohne Kurztitel liefert auch der
  Ersatzbestand 14.431. Stufe 02 schreibt jetzt `kurzue` und `amtabk` in
  `slug_table.json`, der Matcher nutzt beide.
- **Zweiter Nachtrag vom selben Tag**, nach dem ersten vollen Lauf auf GII
  (GG 547, BGB 471 eingehend):
  - `name_variants` nahm von einem Titel mit Bindestrich nur den Teil davor.
    Beim Kurztitel „Bundesministerium der Verteidigung -
    Arbeitsschutzgesetzanwendungsverordnung" war das die Behörde: 254 falsche
    Kanten. Der Kopf zählt nur noch, wenn er selbst wie ein Gesetzesname endet.
    Gefunden nicht in der Stichprobe (30 von 30 richtig), sondern in der Liste
    der meistzitierten Gesetze mit ihren Fundstellen-Texten.
  - Mehrdeutige Namen kosten weniger als befürchtet: 93 Namen, 17 davon
    zitiert, 399 Verweise. Eine Regel ist dazugekommen — trägt genau ein
    Gesetz den Namen als eigenen (Kurz-)Titel und nennen ihn die anderen nur
    in der Klammer am Titelende, gehört er dem einen („Einigungsvertrag",
    „Vereinsgesetz"): +218 Kanten. „Bundesbeamtengesetz" ausgeschrieben löst
    über die Fassungsregel der Abkürzungen ohnehin auf.
  - Auf Tobis Wunsch auch: teilen sich Fassungen *eines* Gesetzes einen Namen
    (gleiche Abkürzung ohne Jahr, z. B. AEG 1951 / AEG 1994), meint er die
    jüngste — wie die nackte Abkürzung schon: +55 Kanten. Ausgenommen sind
    Bekanntmachungen und Erlasse, die jedes Jahr als neues Dokument unter
    gleichem Titel erscheinen. Verschiedene Gesetze gleichen Namens
    (Parteiengesetz 1967 / DDR 1990) bleiben ohne Verweis. Preis: wer die alte
    Fassung zitiert, landet bei der neuen. Damit sind 24.694 Kanten im Graphen.
  - Zur Einordnung des Ergebnisses: 2.546 von 6.153 Gesetzen haben einen
    Kurztitel, 2.903 ein `amtabk`. Meistzitiert sind GG 547, BBiG 526,
    ÜblG 3 502, BGB 471, ZPO 415, EinigVtr 200, AufenthG 146. Das ÜblG 3 steht
    so weit oben wegen der Berlin-Klausel, die viele Gesetze tragen — kein
    Fehltreffer.
