# 017 — Austauschbare Looks: Myzel, Mikroskop, Gewebe neben Licht und Kugel

**Status:** accepted
**Date:** 2026-12-12

## Context

Tobi zur Sporenwolke aus ADR 012: „aktuell siehts viel zu sehr aus wie Planeten
und Sterne und Lichter", er will „was richtig krasses organisches lebendiges",
premium. Das trifft den Kern von ADR 012: additive Leuchtpunkte und Haarlinien
auf Schwarz *sind* ein Sternenhimmel, daran ändern Regler nichts.

Drei Entwürfe entstanden außerhalb des Repos mit den echten Daten und wurden
ihm als Vergleichsblatt gezeigt (ROADMAP Stufe 6: „built as variants and judged
side by side"):

- **Myzel** — Pilzgeflecht in dunklem Humus: Verweise als helle Hyphen, Gesetze
  als matte Fruchtkörper, Makro-Schärfentiefe.
- **Mikroskop** — Einzeller im Durchlicht auf hellem Grund: Zellen schlucken
  Licht, statt zu leuchten.
- **Gewebe** — Gesetze verschmelzen zu einem Organismus (Metaballs im
  Bildraum), jedes Gesetz bleibt als Zellkern sichtbar.

Seine Antwort: „sieht sehr interessant aus bau mal alles drei". Keiner der drei
lässt sich als Uniform des alten Renderers ausdrücken: sie brauchen eigene
Geometrie (Vierecke und gebogene Bänder statt Punkten und Linien), anderes
Blending, eigene Zwischenbilder und Bildschirm-Durchgänge.

## Decision

Der Renderer bleibt einer; **was** er zeichnet, wird ein austauschbarer *Look*
(`web/src/looks/`, Vertrag in `look.ts`).

- `cloud.ts` behält alles, was für jeden Look gleich ist: Daten, Kamera,
  Ansichten, Auswahl, Jahresfilter, Regler, Namen, Antippen, Bildschleife. Es
  hält die gemeinsamen Uniforms und zwei Felder — `dim` je Gesetz, `lit` je
  Verweis — und ruft je Bild `look.render()` auf.
- Ein Look besitzt seine Geometrie, Materialien, Zwischenbilder und Durchgänge.
  Er setzt Gesetze ausschließlich über `place()` / `placeAt()` aus `COMMON`
  (`shaders.ts`); damit gelten Einflug, Treiben, Anziehung, Ausdehnung und
  2D / 2,5D für alle, und Namen, Antippen und Textfenster (CPU-Spiegel in
  `cloud/placement.ts`) stimmen weiter.
- Schärfentiefe hängt an `uFocus`: dem Abstand der Kamera zu dem Punkt, um den
  sie kreist. Nach einer Auswahl ist das das gewählte Gesetz. Kein Autofokus.
- Licht und Kugel sind der klassische Look (`classic.ts`, unverändert im Bild)
  und Teil der Seite. Die drei neuen werden beim ersten Auswählen nachgeladen
  (`import()`); bis der neue bereit ist, zeichnet der alte weiter, und wenn er
  scheitert, bleibt der alte.
- Ein Look nennt sein `theme`. Bei hellem Grund schaltet die Seite Rahmen und
  Namen auf dunkle Schrift (`data-theme` am Wurzelelement, Farben als
  CSS-Variablen).
- `looks/instances.ts` baut die instanzierte Geometrie (ein Viereck je Gesetz,
  ein Band je Verweis) mit den Attributnamen, die `COMMON` erwartet.

## Alternatives considered

- **Nur einen der drei bauen** — Tobi wollte alle drei im echten Betrieb sehen;
  ein Standbild zeigt nicht, wie ein Look sich bewegt und bei Auswahl verhält.
- **Den alten Look ersetzen** — nicht verlangt, und Licht ist der günstigste
  Look fürs Handy. Welcher der Standard wird, entscheidet Tobi am Gerät.
- **Alles in den bestehenden Shadern über Schalter** (wie `uBall`) — die neuen
  Looks unterscheiden sich in Geometrie und Durchgängen, nicht in ein paar
  Zeilen Fragment-Shader; ein Shader mit fünf Zweigen wäre unlesbar und jeder
  Besucher lüde alle fünf.
- **Je Look ein eigener Renderer oder eine eigene Seite** — verdoppelt Kamera,
  Auswahl, Namen, Antippen; genau das, was ADR 012 mit „eine Szene" verhindert.
- **Autofokus über einen Tiefen-Durchgang** (so im Myzel-Entwurf) — ein
  zusätzlicher Durchgang je Bild und ein Fokus, der springt; der Kreispunkt der
  Kamera ist umsonst und folgt dem, was der Nutzer gewählt hat.

## Consequences

- Die Regeln aus ADR 012 gelten je Look weiter: flüchtiger Zustand über
  Uniforms und Attribute, kein Bild in Ruhe ohne Bewegung, alle Bewegung aus
  `uTime`. Ein Look-Wechsel baut die Geometrie des neuen Looks einmal auf — das
  ist kein flüchtiger Zustand.
- „Jedes Gesetz ein Punkt in einem `THREE.Points`" gilt nur noch für den
  klassischen Look. `CLAUDE.md` und `ARCHITECTURE.md` sind angepasst.
- Die Regler heißen weiter nach dem klassischen Look („Lichter", „Schein").
  Jeder Look deutet sie in seiner Sprache; eigene Regler je Look gibt es nicht.
- Der Smoke-Test schaltet jeden Look einmal ein — Shader-Fehler zeigen sich nur
  im Browser. Er prüft nicht, wie ein Look aussieht.
- Wer etwas für alle Looks braucht (neuer Zustand, neuer Regler), baut es in
  `cloud.ts` und den Vertrag, nicht in einen Look.
- Auf einem echten Handy ist keiner der drei neuen Looks gemessen.

## Was gebaut wurde (2026-12-12)

| Look | Grund | Gesetz | Verweis | Durchgänge je Bild | Eckpunkte Verweise |
|---|---|---|---|---|---|
| Licht / Kugel | dunkel | Punkt | Viereck, gerade | 1 | 99 Tsd. |
| Myzel | dunkel | Pilz mit Hut und Stiel | Hyphe, 8 Abschnitte | Filz in ein Viertelbild, dann 1 | 444 Tsd. |
| Mikroskop | hell | gefärbte Zelle, Form je Rechtsgebiet | Strang, 7 Abschnitte | Absorption in ein Zwischenbild, dann 1 | 395 Tsd. |
| Gewebe | hell | Zelle im Gewebe + Zellkern | Ader, 8 Abschnitte, nur kurze und wenige lange | Feld in ein Zwischenbild, dann 1 | 444 Tsd., die meisten verworfen |

- Die Entwürfe hatten 0,7–1,5 Mio. Eckpunkte für die Verweise und bis zu drei
  Vollbild-Durchgänge; im Renderer ist es je Look ein Vollbild-Durchgang.
- Die Bündel: Seite 558 kB (145 kB gzip, wie zuvor), je neuem Look 22–29 kB
  (8–11 kB gzip), erst beim Auswählen geladen.
- **Grenze von 16 Vertex-Attributen:** `ShaderMaterial` deklariert auch
  `normal` und `uv`, der Browser zählt deklarierte Attribute. Alle drei Looks
  sind daran gestoßen und zeichnen ihre Verweise mit `RawShaderMaterial` oder
  gepackten Attributen (Hinweis in `looks/instances.ts`).
- Gewebe braucht Half-Float-Zwischenbilder und bricht ohne sie ab (der alte
  Look bleibt); Myzel und Mikroskop haben einen 8-Bit-Ausweg, der ungeprüft ist.
- Geprüft ist jeder Look ohne Fenster in Chrome: ganze Wolke, Auswahl, 2D,
  Jahresfilter, Handygröße — keine Konsolenfehler, Bildrate über der
  Auto-Schwelle. Nicht geprüft: echtes Handy, Firefox, Safari.
