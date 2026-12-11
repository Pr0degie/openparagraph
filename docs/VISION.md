# Vision

Was openparagraph sein soll und was dafür entschieden wurde. Stand: 2026-12-09.

Diese Datei hält das **Warum** und die Produktentscheidungen fest. Das technische
Wie steht in den ADRs (`docs/decisions/`), der aktuelle Arbeitsstand in
`docs/PROGRESS.md`. Wenn eine technische Frage offen ist, entscheidet diese Datei
die Richtung.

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

Aus zwei Fragerunden am 2026-12-09. Wörtliche Antworten in Anführungszeichen.

| Frage | Entscheidung |
|---|---|
| Raum | Echter 3D-Raum, eine Sporenwolke, durch die man hindurchfliegt. |
| Umfang | Alle rund 6.100 Gesetze, auch Verordnungen und Bekanntmachungen. |
| Bewegung | „Beides wäre in Ordnung, aber dauerhaft bewegen klingt besser." |
| Schwache Geräte | Abgestuft: Wo die Leistung fehlt, sortiert sich die Wolke nur am Anfang und ruht dann. Wo sie reicht, bewegt sie sich dauerhaft. |
| Geräte | Überall gleich, auch am Handy. Es soll „einfach so im Browser" laufen, ohne besondere Hardware. |
| Antippen | Verbindungen leuchten, Kurzinfo, Gesetzestext lesen. |
| Farben | Tendenz zu den festen Rechtsgebieten; offen war, wie viele Farben das ergibt. |
| Zweck | Portfolio-Stück und öffentliches Werkzeug, beides. |
| Zeit | Am Anfang nur das Wachsen nach Entstehungsjahr, später vielleicht Zeitregler mit Textvergleichen. |
| Aussehen einer Spore | Leuchtender Punkt oder organischer Körper, „je nachdem, was besser aussieht". |

## Was daraus abgeleitet wurde

Diese Punkte hat Claude vorgeschlagen oder festgelegt. Tobi hat ihnen nicht
widersprochen, aber auch nicht jeden einzeln bestätigt. Wenn einer nicht passt,
ist er änderbar.

- **Farben:** 9 Grundfarben für die 9 Hauptgebiete des Fundstellennachweises A.
  Gesetze ohne amtliche Einteilung übernehmen die Farbe ihrer Nachbarn.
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

## Was gebaut ist

- Sporenwolke im Browser: Einflug, Treiben, Antippen mit Verbindungen und
  Kurzinfo, Suche, Farblegende, Jahresregler „Wachsen".
- Verweis-Erkennung über die Namen aller bekannten Gesetze.
- 3D-Layout in der Pipeline.
- Abgestufte Leistung: Bewegung „auto" misst nach dem Einflug die Bildrate und
  lässt die Wolke auf schwachen Geräten ruhen.
- Gesetzestext lesen (2026-12-10, ADR 015): Knopf „Text lesen" in der Kurzinfo,
  der Text erscheint in einem Fenster neben dem Licht. Tobi dazu: Texte „ins
  Repo unter /data", „Karte bleibt, Text auf Knopfdruck".

## Was noch fehlt

Reihenfolge (Tobi, 2026-12-11): „zuerst Wolke fertig, dann live". Die Schritte
dazu stehen in `ROADMAP.md` (Stufe 5–7).

- **Am Handy geprüft:** Auf einem echten Handy ist noch nichts getestet.
- **Klickbare Verweise im Gesetzestext.**
- **Echte Anziehung.** Die Sporen ziehen sich im Browser noch nicht gegenseitig
  an; die Sortierung wird vorab gerechnet. Der nächste Schritt wäre lokale
  Physik: eine Spore ziehen, die Nachbarn reagieren.
- **Organischer Look** als Alternative zum leuchtenden Punkt.
- **Live gehen:** `main`, Deployment, wöchentlicher Datenlauf, Politur.
- **Zeitregler mit Textvergleichen**, bewusst auf später verschoben.

## Offene Fragen

- **Wirklich alle Gesetze?** Rund 230 Münz-Bekanntmachungen bilden eine der
  größten Trauben, weil alle das Münzgesetz zitieren. Tobi hat „alle" gesagt;
  nach dem ersten vollständigen Datenlauf noch einmal ansehen.
- **Größe nach Zitaten oder nach allen Verweisen?** Siehe oben.

## Arbeitsweise

- Tobi entscheidet lieber in kurzen Fragerunden mit Auswahlmöglichkeiten, bevor
  gebaut wird, als fertige Lösungen vorgesetzt zu bekommen.
- Ein Prototyp, den er am Handy öffnen kann, hat mehr geklärt als jede
  Beschreibung. Bei Fragen zum Aussehen zuerst etwas Sichtbares bauen.
- Kein langes Hin und Her über die Konsole: Wenn mehrere Läufe nötig sind, die
  Arbeit an Claude Code im Repo übergeben.
