# 012 — Sporenwolke: eigener Punkt-Renderer, echtes 3D-Layout, Größe nach Zitaten

**Status:** accepted
**Date:** 2026-12-09

## Context

Die ursprüngliche Idee des Projekts: Gesetze als Pilzsporen, die umhertreiben,
mit der Zahl ihrer Verweise wachsen, sich gegenseitig anziehen und sich dadurch
von selbst thematisch sortieren. Der Stand nach ADR 009/010 war davon weit weg:
drei Ansichten (2D / 2.5D / 3D) auf `3d-force-graph`, pro Gesetz eine
Mesh-Gruppe aus Kugel + Outline + Label, Physik aus, nichts bewegt sich.

Festgelegt mit Tobi: **ein** echter 3D-Raum, alle ~6.100 Gesetze, dauerhaft in
Bewegung wo das Gerät es hergibt, überall lauffähig (auch Handy), Antippen zeigt
Verbindungen + Kurzinfo, Zeitachse zunächst nur als „Wachsen".

Zwei Messungen haben die Lösung bestimmt:

- Volle Live-Physik (d3-force-3d, 6k Knoten, 30k Kanten) kostet ~85 ms pro Tick
  auf der CPU — ~12 fps, auf dem Handy weniger. Dauerhafte echte Physik für alle
  Sporen ginge nur als GPU-Simulation.
- Das FA2-Layout mit PCA-z ist in 3D eine Scheibe mit so dichtem Kern, dass er
  als weißer Fleck rendert.

## Decision

1. **Renderer:** reines Three.js. Alle Gesetze sind *ein* `THREE.Points`, alle
   expliziten Verweise *ein* `THREE.LineSegments`, gezeichnet von eigenen
   Shadern (`web/src/shaders.ts`) — zwei Draw Calls für den ganzen Bestand.
   `3d-force-graph` entfällt, die Ansichten 2D/2.5D entfallen.
2. **Bewegung ist ein Treiben, keine Physik:** jede Spore schwingt im
   Vertex-Shader um ihren festen Platz; Linien nutzen dieselbe Funktion und
   bleiben an ihren Sporen. Beim Laden fliegen die Sporen von außen an ihren
   Platz. „Auto" misst nach dem Einflug die Bildrate und schaltet das Treiben
   unter 28 fps (und bei `prefers-reduced-motion`) ab; in Ruhe wird kein Frame
   gerendert.
3. **Zustand über Attribute/Uniforms:** Auswahl (`aDim`, `aLit`), Jahr
   (`uYear`). Geometrie wird dafür nie neu gebaut.
4. **3D-Layout in der Pipeline:** Stufe 12 entspannt FA2-x/y + PCA-z mit einer
   kurzen, deterministischen Federsimulation in drei Achsen (`relax_3d`,
   `layout.relax_3d` in der Config). Positionen bleiben Sache der Pipeline.
5. **Größe = f(in_degree):** eine Spore wächst mit der Zahl der Gesetze, die
   sie zitieren. Grade zählen nur noch explizite Verweise; Soft-Kanten sind
   reine Layout-Hilfe.

## Alternatives considered

- **Bei 3d-force-graph bleiben und die Physik einschalten** — verworfen: ~12 fps
  auf dem Desktop, und 6.000 Mesh-Gruppen sind auf dem Handy zu schwer.
- **cosmos.gl (GPU-Simulation)** — verworfen: nur 2D.
- **Eigene GPU-Physik (Transform Feedback / WebGPU)** — vertagt: der richtige
  Weg zu „Sporen reagieren aufeinander", aber ein eigenes Projekt. Das Treiben
  liefert den lebendigen Eindruck heute und auf jedem Gerät.
- **3D-Layout im Browser rechnen** — verworfen: 300 Ticks × 85 ms beim Laden,
  und Layout gehört in die Pipeline (Determinismus).
- **Barnes-Hut statt exakter Abstoßung in `relax_3d`** — vertagt: bei ~6k
  Gesetzen dauert die exakte Variante Minuten in einem Lauf, der ohnehin
  Stunden braucht, und ist ohne Näherung reproduzierbar.
- **Größe nach Gesamtgrad (ein + aus)** — verworfen: Sammelgesetze, die viel
  zitieren, würden so groß wie die Gesetze, auf die alle verweisen.

## Consequences

- Löst ADR 009 und 010 ab. Der alte Code liegt unter
  `web/archive/force-graph-3d/`.
- Kein Ansichts-Umschalter mehr; die „vertraute flache Karte" gibt es nicht
  mehr. Falls sie fehlt: als Kamera-Voreinstellung nachrüstbar, nicht als
  zweiter Renderer.
- Knoten bekommen `in_degree`; `degree` zählt nur noch explizite Verweise. Daten
  aus älteren Läufen haben das Feld nicht und zu große `size`-Werte — erst ein
  neuer Pipeline-Lauf liefert das Zielbild.
- `relax_3d` ist O(n²) pro Tick: Minuten bei 6k Gesetzen, zu langsam ab
  Landesrecht (~30k+) — dann Barnes-Hut oder GPU.
- Labels und Picking laufen pro Frame bzw. pro Tap über alle Sporen auf der CPU;
  bei 6k unkritisch, bei 100k nicht.
- Die Namen der Rechtsgebiete in der Legende hängen an der FNA-Gruppennummer,
  nicht am `cluster`-Schlüssel: die Schlüssel in `color_builder.py` sind ab
  Gruppe 5 falsch benannt (5 = Verteidigung, 6 = Finanzwesen, 7 =
  Wirtschaftsrecht, 8 = Arbeit/Soziales, 9 = Verkehr/Post). Am selben Tag
  korrigiert: `defense`, `finance`, `commercial-law`, `labor-social`,
  `transport`; die Farben bleiben an ihren Gruppennummern.
- Schriften kommen vom System — keine Requests an Dritte (Google Fonts).
- **Nachtrag vom selben Tag:** Tobi wollte das Aussehen selbst einstellen können.
  `web/src/tuning.ts` beschreibt rund 20 Regler (Lichter, Verbindungen, Raum,
  Bewegung, Namen, Auswahl); jeder setzt nur ein Uniform oder ein Feld in
  `cloud.ts`, die Werte liegen als Nutzer-Einstellung in `localStorage`. Zwei
  Folgen für den Renderer:
  - Verweise sind jetzt *ein* `THREE.Mesh` aus Vierecken statt `LineSegments`,
    weil GL-Linien praktisch überall genau ein Pixel breit sind. Der Vertex-Shader
    verbreitert jedes Viereck im Bildraum; es bleibt bei einem Draw Call.
  - „Anziehung" ist ein Ansichts-Effekt: jede Spore rückt zum Mittelpunkt der
    Gesetze, mit denen sie verbunden ist (`aHome`, beim Laden berechnet). Das ist
    keine neue Simulation — die echten Kräfte bleiben `layout.relax_3d` in der
    Pipeline.
- **Ansichten 2D / 2,5D / 3D sind zurück** (Tobi, selber Tag) — wie oben
  vorgesehen als Kamera-Voreinstellung, nicht als zweiter Renderer: `uDepth`
  drückt die z-Achse im Shader zusammen (0 / 0,3 / 1), `Cloud.setView` stellt
  die Kamera davor bzw. schräg dazu; in 2D verschiebt Ziehen die Karte, statt sie
  zu drehen.
- **Die flache Karte ist ein eigenes Layout** (`relax_flat`, `fx`/`fy` je
  Knoten). Erster Versuch war die plattgedrückte 3D-Wolke; darin verdeckten sich
  die Lichter, weil sie nur die Tiefe auseinanderhielt. Stufe 12 entspannt
  deshalb die FA2-Karte zusätzlich in der Ebene, mit einer Kollisionskraft in
  der Größe, in der das Frontend ein Gesetz zeichnet (`spore_diameter` ↔
  `1 + size * 0.65` in `cloud.ts` — die eine Stelle, an der Pipeline und
  Frontend dieselbe Zahl kennen müssen). `uFlat` blendet zwischen beiden Lagen.
- **Darstellung „Licht" oder „Kugel"** (Dropdown): dieselben Punkte, anderer
  Fragment-Zweig und Material-Zustand — Kugeln sind deckend, schattiert und
  mit Tiefentest, Lichter additiv.
- **Stufe 12 von 14:19 auf rund 1:40 min:** FA2 500 statt 2.000 Iterationen
  (gemessen: kein Qualitätsgewinn darüber — bei 250, 500, 1.000 und 2.000
  Iterationen sind je 10–11 % der 10 nächsten Nachbarn verbunden, und ein
  zweiter Startwert bei 2.000 weicht mit 35 % gemeinsamen Nachbarn stärker ab
  als 500 von 2.000 mit 43 %; die Karte ist seitdem eine andere, nicht
  schlechter), und der Simulationskern rechnet die
  Abstoßung in Blöcken von 64 Zeilen auf bis zu 8 Threads (0,055 statt 1,4 s je
  Tick). Blöcke lesen nur und schreiben je eigene Zeilen, das Ergebnis hängt
  nicht von der Thread-Zahl ab.
