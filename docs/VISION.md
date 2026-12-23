# Vision

Was openparagraph sein soll und was dafür entschieden wurde. Stand: 2026-12-11.

Diese Datei hält nur das **Warum** und die Produktentscheidungen fest, keinen
Fortschritt. Das technische Wie steht in den ADRs (`docs/decisions/`), was
gebaut ist und was als Nächstes kommt in `docs/PROGRESS.md` und `ROADMAP.md`.
Wenn eine technische Frage offen ist, entscheidet diese Datei die Richtung.

## Die Idee

Tobis ursprüngliche Vorstellung, in seinen Worten:

> Alles sind Pilzsporen, die umherfliegen. Je nachdem, wie viele Verweise ein
> Gesetz hat, wird es größer. Die Sporen ziehen sich um sich herum ein bisschen
> an und sortieren sich dadurch automatisch thematisch.

Der Kern ist also eine **lebendige Wolke**, die sich selbst ordnet. Kein
Nachschlagewerk, kein Versionsvergleich.

## Wie das Projekt davon abgekommen war

Der Stand vor dem 2026-12-09 wollte drei Produkte gleichzeitig sein:

- **Karte:** das Recht als Landschaft zum Erkunden.
- **Git:** was hat sich wann geändert, mit Diffs pro Paragraph.
- **Lesewerkzeug:** ein Gesetz lesen und Verweisen folgen.

Gebaut war die Karte, versprochen wurde im Untertitel das Git („a visual git for
German law"). Die Regel „Layout muss stabil und reproduzierbar sein" kam aus dem
Git-Anspruch und hatte zur Folge, dass sich nichts mehr bewegte. Dazu fehlten die
meisten Verweise (ADR 011).

**Entscheidung:** Der Kern ist die Karte, und zwar als lebendige Sporenwolke. Git
und Lesewerkzeug sind Zugaben, die der Wolke nicht schaden dürfen.

## Was Tobi entschieden hat

Aus Fragerunden ab 2026-12-09. Wörtliche Antworten in Anführungszeichen.

| Frage | Entscheidung |
|---|---|
| Raum | Echter 3D-Raum, eine Sporenwolke, durch die man hindurchfliegt. |
| Umfang | Alle rund 6.100 Gesetze, auch Verordnungen und Bekanntmachungen. Nach dem ersten vollen Lauf bestätigt (09.12.): die 340 Münz-Bekanntmachungen bleiben drin und zählen mit, obwohl sie das Münzgesetz auf Platz 12 der meistzitierten heben. |
| Bewegung | „Beides wäre in Ordnung, aber dauerhaft bewegen klingt besser." |
| Schwache Geräte | Abgestuft: Wo die Leistung fehlt, sortiert sich die Wolke nur am Anfang und ruht dann. Wo sie reicht, bewegt sie sich dauerhaft. |
| Geräte | Überall gleich, auch am Handy. Es soll „einfach so im Browser" laufen, ohne besondere Hardware. |
| Antippen | Verbindungen leuchten, Kurzinfo, Gesetzestext lesen. |
| Farben | Tendenz zu den festen Rechtsgebieten; offen war, wie viele Farben das ergibt. |
| Zweck | Portfolio-Stück und öffentliches Werkzeug, beides. |
| Zeit | Am Anfang nur das Wachsen nach Entstehungsjahr, später vielleicht Zeitregler mit Textvergleichen. |
| Aussehen einer Spore | Leuchtender Punkt oder organischer Körper, „je nachdem, was besser aussieht". |
| Gesetzestext (10.12.) | „Karte bleibt, Text auf Knopfdruck"; die Texte liegen „ins Repo unter /data". |
| Reihenfolge (11.12.) | „zuerst Wolke fertig dann live". |

## Was daraus abgeleitet wurde

Diese Punkte hat Claude vorgeschlagen oder festgelegt. Tobi hat ihnen nicht
widersprochen, aber auch nicht jeden einzeln bestätigt. Wenn einer nicht passt,
ist er änderbar.

- **Farben:** 9 Grundfarben für die 9 Hauptgebiete des Fundstellennachweises A.
  Gesetze ohne amtliche Einteilung bekommen die Mischung der Gebiete, auf die
  ihre Zitate und ihr Text zeigen (ADR 016; Tobi am Bild gewählt, 12.12.).
- **Aussehen:** Start mit leuchtenden Punkten, weil sie auf dem Handy günstig
  sind. Organische Körper können danach getestet werden.
- **Bewegung ist ein Treiben, keine Physik:** Jede Spore schwingt um ihren festen
  Platz. Volle Live-Physik für alle Sporen schafft die CPU nicht flüssig (ADR 012).
- **Größe:** Eine Spore wächst mit der Zahl der Gesetze, die sie zitieren, nicht
  mit der Zahl ihrer eigenen Verweise. *Von Tobi noch nicht bestätigt.*
- **Ansichten:** Erst waren 2D und 2,5D entfernt; seit dem 2026-12-10 sind sie
  als Kamera-Voreinstellungen derselben Wolke zurück (2D / 2,5D / 3D, kein
  zweiter Renderer).
- **Reihenfolge:** Erst die Wolke sichtbar machen, dann die Daten reparieren.
  Tobi hat beide Schritte so freigegeben („Mach 1", danach „1").
- **refex ablösen:** Die Verweis-Erkennung wurde neu geschrieben statt geflickt.
  Tobi hat den Pull Request dafür freigegeben („Ja mach").

## Offene Fragen

- **Größe nach Zitaten oder nach allen Verweisen?** Siehe oben.
