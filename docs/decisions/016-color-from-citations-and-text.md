# 016 — Farbe ohne FNA-Code: Mischung aus Zitaten und Text

**Status:** accepted
**Date:** 2026-12-12

## Context

2.852 der 6.153 Gesetze haben keinen FNA-Code (ADR 002) und damit kein
amtliches Rechtsgebiet. Bisher bekamen sie die Mischfarbe ihrer fünf
textähnlichsten Gesetze (die weichen Kanten aus Stufe 10). Gemessen am Bestand:

- 1.481 davon (24 % aller Gesetze) waren neutralgrau. Die Nachbarn wurden unter
  *allen* Gesetzen gesucht; Gesetze ohne Code ähneln vor allem einander, bei
  1.642 hatte keiner der fünf Nachbarn einen Code.
- Ein Nachbar ohne Code gab seine eigene, schon gemischte oder graue Farbe
  weiter — aber nur, wenn er in der Knotenliste vorher stand. Das Ergebnis hing
  von der Reihenfolge ab.

Tobi: „Das mit der Textähnlichkeit gefällt mir gar nicht, wir müssen uns was
viel Besseres einfallen lassen."

Gemessen, wie gut ein Signal das Hauptgebiet trifft — an den 3.301 Gesetzen mit
Code, deren Code dafür verdeckt wurde:

| Signal | alle | Verordnungen | Bekanntmachungen | Gesetze |
|---|---:|---:|---:|---:|
| Text: 5 ähnlichste Gesetze mit Code | 71 % | 77 % | 90 % | 62 % |
| Zitate: die Gesetze, die es nennt (Vielzitierte gedämpft) | 74 % | 85 % | 88 % | 60 % |
| Zitate + Text, je zur Hälfte | 78 % | 87 % | 94 % | 66 % |
| nur wo beide übereinstimmen (51 % der Fälle) | 93 % | 97 % | 98 % | 86 % |

Die Gesetze ohne Code sind zu 56 % Verordnungen und zu 26 % Bekanntmachungen —
dort, wo Zitate am stärksten sind: eine Verordnung nennt das Gesetz, das sie
ermächtigt, und das FNA selbst ordnet sie unter dessen Nummer ein.

## Decision

Ein Gesetz ohne Code bekommt die **Mischung der Grundfarben der Gebiete, auf
die seine Belege zeigen**, nach Anteil:

- **Zitate (halbes Gewicht):** die Gesetze mit Code, die es nennt, so oft, wie
  es sie nennt, geteilt durch `log(2 + in_degree)²` — GG oder BGB werden aus
  jedem Gebiet zitiert und sagen wenig über das zitierende Gesetz.
- **Text (halbes Gewicht):** seine fünf textähnlichsten Gesetze *mit Code*
  (`build/text_votes.json`, eigene Regel in Stufe 10, `src/text_votes.py`).
- Fehlt eine Hälfte, entscheidet die andere. Fehlen beide, bleibt es grau.
- **Mindestgewicht 60 % für das stärkste Gebiet** (`color.derived_floor`). Zwei
  Gebiete zu gleichen Teilen können sonst den Farbton eines dritten ergeben
  (Blau + Magenta = das Violett des Wirtschaftsrechts).

Belege sind nur Gesetze mit amtlichem Code. Eine abgeleitete Farbe wird nie
weitergegeben; damit ist das Ergebnis von der Reihenfolge unabhängig.

Stimmen Zitate und Text überein, ist die Farbe (fast) rein; widersprechen sie
sich, sieht man die Mischung. Tobi hat das am Bild gewählt (drei Varianten
nebeneinander, 2D und 3D): „Das dritte find ich am besten", zuvor: „Farben
mischen find ich besser, dadurch gibt's mehr Farbe."

## Alternatives considered

- **Nur ein Gebiet zuweisen (reine Farbe), Unsicheres blasser oder grau** —
  ehrlicher bei der Unsicherheit, aber weniger Farbe; Tobi wollte das Mischen
  behalten.
- **Frei mischen, ohne Mindestgewicht** — im Gesamtbild kaum zu unterscheiden
  (es greift nur bei 942 Gesetzen), aber einzelne Gesetze bekämen die Farbe
  eines dritten Gebiets.
- **Mehr echte Codes aus dem PDF holen** — ein besserer Abgleich (`kurzue`,
  `amtabk`, Titel-Teilstücke) brächte nur rund 94. 2.758 der Gesetze ohne Code
  kommen in den 3.789 Einträgen, die der Parser liest, nicht vor; ob der Parser
  Einträge verliert oder das PDF sie nicht enthält, ist nicht geprüft.
- **Nur Zitate** — 654 Gesetze ohne Code zitieren kein Gesetz mit Code, und bei
  Bekanntmachungen antworten Zitate nur in 46 % der Fälle.
- **Farbe über die Zitate weiterreichen** (ein Gesetz ohne Code erbt von einem
  anderen ohne Code) — erreicht 115 weitere, bringt aber die Abhängigkeit von
  der Reihenfolge zurück; der Text deckt diese Fälle ohnehin ab.

## Consequences

- Kein Gesetz ist mehr grau (vorher 1.481). Geändert hat sich nur `color`, bei
  2.785 Knoten ohne Code; Karte, Kanten und die Farben der Gesetze mit Code
  sind Byte für Byte gleich. Die Münz-Bekanntmachungen sind jetzt gelbgrün wie
  das Finanzwesen, zu dem sie über das MünzG gehören.
- Die weichen Kanten (Stufe 10) ziehen weiter im Layout, färben aber nicht
  mehr. Die Text-Stimmen sind eine eigene Regel, damit eine Änderung an der
  Farbe das Layout nicht neu rechnet (Lauf: wenige Sekunden).
- Die Farbe eines Gesetzes ohne Code ist eine Schätzung: in etwa vier von fünf
  Fällen liegt das stärkste Gebiet richtig, und man sieht ihr nicht an, dass
  sie abgeleitet ist. `meta_cluster` bleibt `unclassified` — die Karte nennt
  kein Gebiet, das nicht amtlich ist.
- Stellschrauben in `pipeline/config.yaml` unter `color`: `derived_floor`,
  `hub_damping`, `text_neighbors`.
- Nicht angefasst: Gesetze *mit* Code, die in mehrere Gebiete verweisen, werden
  weiter nur aus den Gebieten ihrer Ziele gemischt — ihr eigenes Gebiet zählt
  dabei nicht mit (1.679 der 3.301). Offene Frage an Tobi.
