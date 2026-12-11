# PROGRESS

> The single source of truth for "where are we?" Claude updates this at the end
> of every working session. Read it at the start of every new session.
>
> If you find yourself with stale or contradictory information, trust `git log`
> and the actual state of `/data` and `/pipeline` over what this file claims.

---

## Current stage
**Sporen-Vision steht mit echten Daten** (ADR 011–014). Die Pipeline lief
unter Windows komplett durch; `/data` ist der neue Stand, auf `feat/spore-cloud`
gepusht, `main` unberührt: 6.153 Gesetze, 24.694 Verweise, jedes Gesetz mit
`in_degree`, `z` und Platz auf der flachen Karte (`fx`/`fy`). Das Frontend hat
Regler für das Aussehen, drei Ansichten (2D / 2,5D / 3D) und die Darstellung
Licht oder Kugel. Ein voller Lauf dauert rund 5:35 statt 21 min (7:23 gemessen,
danach Embeddings auf der GPU: −1:49, noch nicht am Stück gemessen) und ist
reproduzierbar. Die Wolke ist am Desktop von Tobi abgenommen; Handy steht aus.
**Neu (ADR 015): Gesetzestext lesen** — Knopf „Text lesen" in der Karte öffnet
ein Fenster neben dem Licht; die Texte liegen als eine Datei je Gesetz unter
`data/de-bund/laws/` (198 MB). Tobi hat sich den Dev-Server am 10.12. starten
lassen; ein Urteil zum Fenster gibt es noch nicht.
Alles grün: pytest 275, `ruff check .`, `pnpm build`, `pnpm lint`, `pnpm test`.
Wann der Branch nach `main` geht, sagt Tobi. `ROADMAP.md` ist seit 11.12. nach
der Vision neu geordnet: wir sind in Stufe 5 (Kern fertig), Zeitachse mit Diffs
ist auf „Later" verschoben.

## Last session
2026-12-11: Spike-Notizen (`docs/spike_{a,b,c}.md`) und `pipeline/spikes/`
entfernt — überholt durch ADR 001/002/011 und den Code; die PDF-Parsing-Lektionen
aus Spike B stehen jetzt in ADR 002. `beautifulsoup4` entfernt. `ROADMAP.md`
nach VISION.md neu geschrieben (Stufe 5 Kern fertig → 6 lebendige Wolke → 7 live;
Tobi: „zuerst Wolke fertig dann live"), veraltete Stellen in VISION.md korrigiert
(Ansichten sind zurück, Leistungsstufen gibt es schon). VISION.md danach gekürzt
auf Idee, Entscheidungen und offene Fragen — Stand und Plan nur noch hier und in
der ROADMAP. Davor:

2026-12-10 (Windows). **Gesetzestext im Fenster neben dem Licht (ADR 015).**

Tobi: „Ich will, dass wenn man ein Gesetz auswählt, in einem Fenster neben dem
Licht der Gesetzestext angezeigt wird." Zwei Fragen vorab, seine Antworten:
Texte „ins Repo unter /data"; „Karte bleibt, Text auf Knopfdruck".

- **Vorab geprüft:** gesetze-im-internet.de lässt sich weder einbetten noch aus
  dem Browser abrufen (`X-Frame-Options: sameorigin`, kein CORS). Der Text muss
  aus der eigenen Pipeline kommen.
- **Stufe 14 `render_texts`** (`pipeline/src/text_renderer.py`,
  `rules/14_render_texts.smk`): übersetzt das GII-Markup aus `laws_parsed` in
  HTML aus einer festen Tag-Liste (Absätze, Listen, CALS-Tabellen mit
  Spalten-/Zeilenverbund, Fußnoten, Vorformatiertes) und schreibt
  `data/de-bund/laws/<slug>.json`. 6.153 Dateien, 198 MB, Median 6 KB, größte
  2,7 MB (SGB 5), kein Gesetz fehlgeschlagen; ~10 s auf 8 Prozessen. Der alte
  Platzhalter `diff_cache` im Snakefile ist weg, `bundle` verlangt die Texte.
- **Parser (Stufe 04)** liest jetzt `gliederungseinheit` → Überschriften wie
  „Buch 1 – Allgemeiner Teil" (16.864 im Bestand, bis 6 Ebenen tief). In 99
  Artikelgesetzen (BGBEG, EGInsO …) trägt jeder § seinen Artikel mit; der
  Renderer zeigt ihn einmal, wo er beginnt. `-` ist dort GIIs Füllwert.
- **Knoten haben ein `slug`-Feld** (Stufe 11) — so findet das Frontend die
  Textdatei. Lauf ab Stufe 04: 5:11 min. Geprüft per `git diff`: `edges.json`,
  `layout.json`, Resolver und Suchindex sind Byte für Byte gleich geblieben, in
  `nodes.json` kamen genau die 6.153 `slug`-Zeilen dazu.
- **Frontend:** `web/src/reader.ts` (Fenster, Sprungliste, Link „Original"),
  `Cloud.onAnchor` meldet nach jedem gezeichneten Bild, wo das gewählte Gesetz
  steht (ohne das Treiben, damit das Fenster nicht wackelt), `Cloud.setReading`
  rückt das Bild zur Seite. Breit: Licht bei 35 % der Breite, Fenster rechts
  daneben, folgt beim Drehen, feine Linie zum Licht. Schmal (< 700 px): Blatt
  über den unteren 62 %, die Karte weicht. Das Verschieben des Bildes gleitet
  jetzt (vorher sprang es am Handy beim Auswählen). Esc oder × schließt; wählt
  man bei offenem Fenster ein anderes Gesetz, wechselt der Text mit.
- **Geprüft:** pytest 275 (15 neu: Renderer, Gliederung, slug), `ruff`, `pnpm
  build/lint/test` (Smoke-Test öffnet das Fenster am Desktop- und Handy-Format).
  Headless in Chrome angesehen: BGB (2.550 Vorschriften) öffnet in ~0,5 s,
  Sprung zu § 433, Listen (AufenthG), Tabelle (SGB9Bek). **Nicht geprüft:**
  echtes Handy; sehr breite Tabellen (scrollen waagerecht im Fenster).
- **Bekannte Lücken:** Abbildungen/PDF-Anlagen fehlen (Hinweis „siehe
  Original" — die Dateien liegen nicht unter `/<slug>/<datei>`, 404 geprüft);
  Verweise im Text sind nicht klickbar; GII-Fußnoten mit Änderungsnachweisen
  (`<fussnoten>`) liest der Parser weiterhin nicht.

## Last session (erster voller Lauf, Regler, Ansichten)
2026-12-09 (abends, Windows). **Erster voller Lauf mit dem neuen Stand, Ergebnis
geprüft, Pipeline schnell und reproduzierbar gemacht (ADR 013), Embeddings auf
die Grafikkarte gelegt (ADR 014), Frontend um Regler, Ansichten und
Kugel-Darstellung erweitert.**

So startet man: `cd pipeline; uv sync; uv run snakemake --cores all bundle`
(nach Code-Änderungen ohne `--forcerun`), `uv run pytest`; `cd web;
pnpm install; pnpm dev` (http://localhost:5173, im WLAN über die Netzwerk-
Adresse, die Vite ausgibt), `pnpm test` nach Änderungen an den Shadern.

**Pipeline-Lauf (Stufen 02–15, 21 min; danach noch dreimal ab 12 bzw. 07):**
- `kurzue` heißt im GII-XML wirklich so (geprüft an `aufenthg_2004.xml`); 2.546
  von 6.153 Gesetzen haben einen Kurztitel, 2.903 ein `amtabk`.
- Keine „unreadable"-Zeile in Stufe 07. `nodes.json`: 6.153 Knoten, alle mit
  `in_degree`, `z`, `fx` und `fy`.
- Kanten: 24.677 im ersten Lauf, 24.423 nach dem Matcher-Fix, 24.639 mit der
  Kurztitel-Regel, **24.694** mit der Fassungs-Regel (alles siehe unten).
  Eingehend: GG 547, BBiG 526, ÜblG 3 502 (Berlin-Klausel), BGB 471, ZPO 415,
  EinigVtr 200, AufenthG 146.
- Stichprobe: 30 zufällige Kanten mit Fundstelle von Hand geprüft, 30 Ziele
  richtig. Ein Grenzfall: EnSiG zitiert die Rohrfernleitungsverordnung von 2002,
  der Knoten ist die gleichnamige Nachfolgerin `RohrFLtgV 2026`.
- **Systematischer Fehltreffer, außerhalb der Stichprobe gefunden:** 254 Gesetze
  „zitierten" die `BMVg-ArbSchGAnwV`, weil `name_variants` vom Kurztitel
  „Bundesministerium der Verteidigung - …" nur den Teil vor dem Bindestrich
  nahm. Behoben (`50305cc`), 3 Tests. Gefunden über die Liste der meistzitierten
  Gesetze samt ihrer Fundstellen-Texte — das lohnt sich nach jedem Matcher-Umbau.

**Was dabei auffiel und behoben ist:**
- `uv sync` entfernte pytest (stand als Extra), `uv run pytest` nahm dann ein
  globales pytest ohne networkx. Dev-Tools sind jetzt eine dependency-group
  (`86c79a8`). pytest: 223 grün.
- **Stufe 12 von 14:19 auf 1:43 min** (Tobi: „die Pipeline muss schneller
  werden"), in drei Schritten:
  - Abstoßung über Matrixprodukte statt Paar für Paar (`7d19dce`): 1,4 → 0,35 s
    je Tick. Gegen den alten Code wich das volle Layout um höchstens 0,015
    Einheiten ab (Wolkenradius ~250).
  - Blöcke von 64 statt 512 Zeilen auf bis zu 8 Threads: 0,055 s je Tick. Die
    Blockgröße ist der Hebel — 512 Zeilen passen nicht in den CPU-Cache, mehr
    Threads machen es dann langsamer (gemessen; siehe `_BLOCK` und
    `_MAX_WORKERS` in `layout_builder.py`).
  - FA2 500 statt 2.000 Iterationen (7 min → 63 s). Gemessen: zitierte Gesetze
    liegen danach gleich nah beieinander (10–11 % der 10 nächsten Nachbarn sind
    verbunden, bei 250/500/1.000/2.000), und ein zweiter Startwert bei 2.000
    weicht stärker ab (35 % gemeinsame Nachbarn) als 500 von 2.000 (43 %).
    **Die Karte ist dadurch eine andere als vorher**, nicht schlechter.
- **Flache Karte** (`relax_flat`, `layout.relax_flat`): die FA2-Karte in der
  Ebene entspannt, mit Kollisionskraft in Zeichengröße; 17 s. Auf dem vollen
  Graphen liegen 4 % der Gesetze näher als 0,8 Durchmesser an einem Nachbarn,
  keines näher als 0,5.
- `web/node_modules` stammte noch aus WSL; unter Windows neu installiert
  (`CI=true pnpm install`, weil pnpm ohne Terminal nicht löschen darf).

**Snakemake (aufgefallen und am selben Abend behoben):**
- Snakemake merkt Code-Änderungen nur am Bytecode des `run:`-Blocks selbst.
  Änderungen in `src/*.py` und in verschachtelten Funktionen einer Regel lösten
  **keinen** Neulauf aus — `snakemake bundle` sagte nach dem `kurzue`-Commit
  „Nothing to be done". Jetzt nennt jede Regel ihre Module als Input
  (`code=code(...)`, Helfer im Snakefile); `tests/test_rule_code_inputs.py`
  prüft, dass die Liste zu den Importen passt (auch indirekte).
- Stufe 02 ist geteilt: `download_laws` lädt, `build_slug_table` liest die
  Header. Snakemake löscht `build/laws_xml` vor jedem Neulauf des Downloads
  (alle 6.153 XMLs neu, ~2:50 min) — eine Parser-Änderung kostet das nicht mehr.
- Voller Lauf mit dem neuen Aufbau: 15 Schritte in **9:54 min**, danach
  „Nothing to be done". Die neue `slug_table.json` ist inhaltsgleich zur alten.
- Cluster-Schlüssel korrigiert (`defense`, `finance`, `commercial-law`,
  `labor-social`, `transport`); Farben unverändert.
- Probe aufs Exempel: nach der Änderung an `ref_matcher.py` lief ein bloßes
  `snakemake bundle` von selbst ab Stufe 07 („Updated input files:
  src/ref_matcher.py"), 2:31 min.

**Das Layout war nicht reproduzierbar — behoben (`pipeline: make the layout
reproducible across runs`):** Zwei Läufe mit identischen Kanten legten jedes
Gesetz woandershin. Stufe 06 schrieb `laws_classified.json` in der Reihenfolge,
in der ihre Threads fertig wurden; die Knotenreihenfolge folgt dieser Datei,
und FA2 summiert in Knotenreihenfolge. Jetzt schreibt 06 sortiert, und
`build_nx_graph` sowie die Entspannungen sortieren ihre Eingaben selbst.
Belegt: zwei Läufe ab Stufe 06 liefern `laws_classified.json`, `layout.json`
und `nodes.json` Byte für Byte gleich. (Gilt je Plattform; Linux-CI und
Windows können sich in den letzten Stellen und damit in der Karte unterscheiden
— nicht geprüft.)

**Mehrdeutige Namen ausgewertet, beide Regeln eingebaut:** 93 Namen teilen sich
mehrere Gesetze, 17 davon werden zitiert, 399 Verweise fehlen dadurch.
Einigungsvertrag 200, „Sozialgesetzbuch" ohne Buch 69, Allgemeines
Eisenbahngesetz 39, Parteiengesetz 24, Organisationserlass 16, Vereinsgesetz 12,
Umwandlungssteuergesetz 10, BEG-Schlussgesetz 9. Zwei mögliche Regeln:
(1) amtlicher Kurztitel (`kurzue`) schlägt einen Klammerzusatz im Titel eines
anderen Gesetzes → ~224 Verweise (Einigungsvertrag, Vereinsgesetz,
BEG-Schlussgesetz, Heilpraktikergesetz); (2) bei Jahres-Fassungen desselben
Gesetzes gewinnt die jüngste → 56. Nicht pauschal „die jüngste": beim
Parteiengesetz wäre das das DDR-Gesetz von 1990. Das ausgeschriebene
„Bundesbeamtengesetz" aus ADR 011 löst inzwischen auf.
Tobi: Regel 1 ja. **Eingebaut:** +218 Kanten (EinigVtr 194, VereinsG 12,
BEGSchlG 9, HeilprG 3), −2 (zwei Verordnungen zum BEG-Schlussgesetz zeigten
fälschlich auf das BEG). Danach Tobi: „Regel 2 auch einbauen". **Eingebaut:**
teilen sich nur Gesetze mit derselben Abkürzung (ohne Jahr) einen Namen und ist
eines strikt das jüngste, gewinnt es — außer der Name beginnt mit
„Bekanntmachung" oder ist ein Erlass (jährliche Reihen wie BKOrgErl,
BBiMindVergFBek sind keine Fassungen). +55 Kanten (AEG 1994 37, UmwStG 2006
11, RheinSchPersEV 2023 3, vier einzelne), keine entfernt. Die Regel löst 15
Namen auf; zwei davon sind streng genommen keine Fassungen, sondern zwei
verschiedene Rechtsakte gleichen Titels (AusbBerAufhV 1972/2001,
ZJDVtrÄndVtr 2018/2023) — beide werden derzeit von niemandem zitiert.
Bekannter Preis: ein Verweis auf die alte Fassung landet bei der neuen.

**Zweite Beschleunigungsrunde (Tobi: „noch schneller, ohne Qualität
einzubüßen?") — voller Lauf 7:23 statt 9:54 min, Daten Byte für Byte gleich:**
- Stufe 07 verteilt die Gesetze auf Prozesse (`match_law_files`, `threads: 8`):
  9 s statt 40 s allein bzw. 136 s im vollen Lauf.
- Das FNA-PDF hat eine eigene Regel (`parse_fna_pdf`, 81 s). Vorher wurde es
  bei jedem Lauf von Stufe 05 neu ausgewertet — die „Cache"-Datei war ein
  Output derselben Regel, und Outputs löscht Snakemake vor dem Lauf. Jetzt
  läuft es neben dem Download und nur, wenn sich PDF oder Parser ändern.
- **Nicht bestätigt:** Mit `--cores all` lädt Stufe 02 mit 8 statt 4
  Verbindungen, war aber nicht schneller (184 s gegen 174 s) — der Download
  hängt am Server, nicht an der Zahl der Verbindungen. Und die beiden
  Entspannungen gleichzeitig sparen nur ~5 s (31,8 statt 36,7 s), weil sie
  sich die Kerne teilen.
- Wo die 7:23 bleiben: Download 3:04, Embeddings 2:04, Layout 1:51 (davon FA2
  73 s), Parsen/Tabelle/Klassifizieren 0:26. Einziger großer Hebel, der bleibt:
  Embeddings auf der GPU (RTX 4070 ist da, installiert ist CPU-PyTorch) —
  geschätzt 10–15 s statt 2:04, aber dann weichen Tobis Rechner und die CI in
  den letzten Stellen ab.
- **Tobi danach: „mach Embeddings auf die Grafikkarte" (ADR 014).** Stufe 09
  15 s statt 124 s; Windows installiert dafür PyTorch mit CUDA (~1,9 GB,
  `[tool.uv.sources]`). GPU gegen CPU: Embeddings ±2,8·10⁻⁷, Nachbarschafts-
  Kanten identisch, Karte im Mittel 0,03 Einheiten verschoben (höchstens 2,3
  bei Radius ~240). Zwei GPU-Läufe sind bitgleich. `/data` ist jetzt der
  GPU-Stand.

**Frontend-Werkzeug:** `pnpm lint` (ESLint-Flat-Config) und `pnpm test`
(Smoke-Test in installiertem Chrome/Edge, ~4 s) funktionieren jetzt; beide
waren vorher kaputt. Der Smoke-Test fand sofort einen Fehler: am Handy-Format
überdeckten die Panels die Ansichts-Knöpfe — behoben (`--top-h`).
`flexsearch`/`diff-match-patch` sind aus `package.json` entfernt (unbenutzt,
bleiben der Plan). `ruff check .` ist sauber.

**Frontend (`746735f`, `2bc5190`):**
- `web/src/tuning.ts`: 21 Regler (Lichter, Verbindungen, Raum, Bewegung, Namen,
  Auswahl), Werte in `localStorage`, „Werte kopieren" für neue Standardwerte.
- Verweise sind Vierecke in einem `THREE.Mesh` statt `LineSegments`, damit die
  Dicke einstellbar ist. „Anziehung" ist ein Ansichts-Effekt (Spore rückt zum
  Mittelpunkt ihrer Nachbarn), keine Simulation.
- Ansichten 2D / 2,5D / 3D als Kamera-Voreinstellung + Uniforms: `uFlat`
  blendet auf die flache Karte der Pipeline, `uDepth` drückt die Tiefe. (Der
  erste Versuch, die 3D-Wolke plattzudrücken, verdeckte zu viel.)
- Dropdown „Licht / Kugel": Kugeln sind deckend und schattiert.
- Rechtsklick hebt die Auswahl auf.
- Geprüft: `pnpm build` sauber, headless in Chrome (Desktop + Handy-Viewport)
  ohne Shader-/JS-Fehler. **Nicht geprüft:** echtes Handy, Bildrate mit dicken
  Linien auf schwachen Geräten.

## Last session (Sporenwolke gebaut)
2026-12-09. **Vision geklärt, Verweise repariert, Sporenwolke gebaut.**

Ausgangspunkt: Review des Repos gegen Tobis ursprüngliche Idee (Sporen, die
treiben, mit Verweisen wachsen, sich anziehen und thematisch sortieren). Befund:
die Karte stand, aber statisch, und nur 5.994 echte Kanten (BGB 21×, GG 0×
zitiert).

- **Verweise (ADR 011):** neues `pipeline/src/ref_matcher.py` sucht die Namen und
  Abkürzungen aller bekannten Gesetze im Text. Stufen 07/08 neu verdrahtet;
  `ref_extractor.py`, `ref_resolver.py`, refex und pebble sind raus. 45 Tests.
- **Layout (ADR 012):** `relax_3d` in `layout_builder.py` + `layout.relax_3d` in
  der Config; Stufe 12 ruft es nach FA2 + PCA-z auf.
- **Graph (ADR 012):** `in_degree` neu, `size = f(in_degree)`, Grade zählen nur
  explizite Verweise.
- **Frontend (ADR 012):** `web/src/cloud.ts`, `shaders.ts`, `main.ts`, `style.css`
  neu. Alter Code nach `web/archive/force-graph-3d/`, `3d-force-graph` entfernt.

**Was geprüft ist — und was nicht:**
- pytest: 213 grün. `pnpm build` (tsc strict) sauber.
- Regeln 07 + 08 liefen echt durch Snakemake auf dem vollen Bestand, aber mit
  Texten aus `kmein/gesetze` als Ersatz für `build/laws_parsed` (GII war aus der
  Arbeitsumgebung nicht erreichbar): 24.213 Kanten, BGB 476×, GG 590×.
- Regeln 11–13 liefen durch Snakemake auf einem 400-Gesetze-Ausschnitt mit
  Ersatz-Eingaben (Zufalls-Embeddings).
- `relax_3d` auf dem vollen Graphen: 300 Ticks ≈ 6 min, Ergebnis im Frontend
  angeschaut (headless, Handy-Viewport).
- **Nicht gelaufen:** die Pipeline Ende-zu-Ende gegen GII (Stufen 01–06, 09, 10,
  15) und das Frontend auf einem echten Gerät.
- **Erster Lauf unter Windows (Tobi, gleicher Tag):** Stufen 07–15 liefen durch,
  aber Stufe 07 übersprang ~115 Gesetze (`'charmap' codec can't decode`), weil
  `read_text()` ohne Encoding unter Windows cp1252 nimmt. Behoben: alle
  Text-Zugriffe der Pipeline nennen jetzt UTF-8, `tests/test_utf8_io.py` hält das
  fest. Der Lauf muss ab Stufe 07 wiederholt werden.
- **Zweiter Windows-Lauf:** sauber, aber nur 14.527 Kanten (BGB 471). Ursache:
  der Kurztitel steht im GII-XML im Feld `kurzue`, das nie geparst wurde (ADR 011,
  Nachtrag). Parser, Stufe 02 und Matcher nehmen `kurzue` + `amtabk` jetzt mit.
  Stufe 02 läuft dadurch neu und zieht 04, 06, 09–15 nach.
- `pipeline/uv.lock` ist nicht aktualisiert (enthält noch refex + pebble) — der
  nächste `uv sync` zieht es nach.

## Last session (Stufe 4)
2026-05-31. **Stufe 4 — Interaction & detail view (commit `67ea97e`).**

New files: `web/src/ui.ts` (tooltip, detail panel, search box, banner).
Refactored `web/src/main.ts` + `style.css`. Key changes:

- **Hover tooltip**: custom HTML div tracking mouse via `onNodeHover`;
  suppresses 3d-force-graph's native title-attr tooltip.
- **Detail panel**: slide-in right sidebar (300 px, CSS transform transition).
  Shows jurabk (coloured left-border), full title, FNA code, cluster,
  dates, degree, outgoing + incoming ref chips (≤25, +N overflow).
  Ref chips are clickable → fly camera to that node.
- **Search / highlight**: pill input (center-top), `/` keyboard shortcut
  focuses it, `Esc` clears. Simple substring match over jurabk+title
  (~3 ms for 6124 nodes). Hit nodes keep colour; rest dims to #1a1a22 @
  22% opacity by imperatively updating `nodeFillMats` Map (MeshBasicMaterial).
- **Fly-to**: 2D mode rotates camera 90° left (side-on from −x) with
  `noRotate` unlocked and an "↑ Übersicht" button to reset top-down.
  2.5D/3D flies to dist-120 offset sphere around the node.
- **Smooth controls**: `enableDamping=true`, `dampingFactor=0.07`,
  `zoomSpeed=0.35`, `rotateSpeed=0.45` — three-forcegraph calls
  `controls.update()` each frame so damping works without a second loop.
- **Node labels**: OffscreenCanvas sprites floating above spheres; rely on
  Three.js `sizeAttenuation` for zoom-threshold effect (tiny when zoomed
  out, readable when zoomed in — no per-frame JS).
- Added `@types/three 0.184.1`; removed `declare module 'three'` override
  that was blocking proper type resolution.

App now at `/` (not `/spike.html`); dev server bound to 0.0.0.0 + Vite polling
(WSL `/mnt/c` HMR fix). Verified renders headless via the bundled Chromium at
`~/.cache/ms-playwright/chromium-1223/`.

## Last session (Stufe 3 scaffold)
2026-05-31. **Erste End-to-End-Ausführung der Pipeline + Stage-07-Bugfix.**

**Frontend scaffold (Stufe 3):**
- `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`
- `web/src/types.ts`, `data.ts`, `graph.ts`, `main.ts`, `style.css`
- `web/pnpm-workspace.yaml` — pnpm 11 esbuild approval
- `web/public/data/` — 20-Node/20-Edge Fixtures für Dev ohne Pipeline
- Vite dev middleware: `../data/*` → `/data/*` (echte Daten haben Vorrang vor Fixtures)
- `pnpm build` sauber: 28 Module, 162 KB JS, TypeScript strict

**Pipeline-Ausführung Stages 01–13:**
- Stage 01–06, 08–13 liefen problemlos durch
- Stage 07 (extract_refs) hing zwei Mal mit hängenden Worker-Prozessen
- Fix: `pebble.ProcessPool` mit `timeout=60` (tötet Worker-Prozess tatsächlich; `concurrent.futures`-Timeout tut das nicht) — siehe ADR 008

**Endergebnis:**
- `data/de-bund/nodes.json` — 6 124 Gesetze mit x/y/color/size
- `data/_global/edges.json` — 20 091 Kanten
- `data/_global/layout.json`, `meta-taxonomy.json`, `reference-resolver.json`

## Last session (prior)
2026-05-30. Implemented **Stages 09, 10, 11 (updated), 12** in one block.
New files:
- `pipeline/src/embedder.py` — `texts_for_embedding()` + `embed()` (sentence-transformers)
- `pipeline/src/orphan_neighbors.py` — `orphan_indices()` + `compute_soft_edges()` (cosine KNN)
- `pipeline/src/layout_builder.py` — `build_nx_graph()` + `run_layout()` (fa2_modified)
- `pipeline/rules/09_embed.smk` — laws_classified → build/embeddings.npy
- `pipeline/rules/10_orphan_neighbors.smk` — embeddings + classified → build/edges_soft.json
- `pipeline/rules/12_layout.smk` — graph_nodes + edges → data/_global/layout.json
- Stage 11 updated: now takes edges_structural + edges_soft as union input
- 160 tests green; DAG dry-run: full 11-rule chain 01→02→04→05→06→07→08→09→10→11→12 verified

Key decisions:
- Row order in embeddings.npy = sorted(laws_classified.keys()) — no companion slug file needed
- FA2 initial positions generated via np.random.default_rng(seed) on sorted node IDs for
  full reproducibility (fa2_modified uses networkx's internal RNG when pos=None, ignoring
  np.random.seed — fixed by passing explicit pos=)

## Last session (Stage 13)
2026-05-30. Implemented **Stage 13 (color)**.
New files:
- `pipeline/src/color_builder.py` — `hsl_to_hex`, `blend_hsl` (circular hue mean), `assign_colors`
  (two-pass: classified first, orphans second), `merge_layout`, `build_meta_taxonomy`
- `pipeline/rules/13_color.smk` — graph_nodes + layout + edges → data/de-bund/nodes.json
  + data/_global/meta-taxonomy.json
- `pipeline/tests/test_color_builder.py` — 27 tests, all green (187 total)
- Snakefile stub replaced with `include: "rules/13_color.smk"`
- DAG dry-run: full 12-rule chain through Stage 13 verified

Key decisions:
- Palette (9 HSL base hues) hard-coded in color_builder.py as module constants — will be
  superseded when FNA taxonomy PDF is fully parsed (Stage 05 enrichment, parked).
- meta-taxonomy.json is also output of Stage 13 (frontend needs group→color mapping).
- Bridging blend: only hard out-edge target groups count; own group has no self-weight.
- Orphan color: equal-weight blend of soft-edge neighbours' HSL (weight from edge dict).
  Orphans with no resolvable neighbours get neutral slate (#ORPHAN_HSL).

## Next concrete step
Tobi am 09.12.2026: am Desktop sieht die Wolke gut aus. Nichts davon drängt:

1. Handy: Tobi schaut noch (`pnpm dev`, Netzwerk-Adresse von Vite). Auf einem
   echten Handy ist nichts getestet — läuft es mit den Vierecks-Linien flüssig?
2. Lieblingswerte der Regler: kommen „irgendwann" über „Werte kopieren"; dann
   als Standard in `web/src/tuning.ts` eintragen. Nicht nachfragen.
3. `feat/spore-cloud` nach `main` (löst das Deployment aus) und PR #1 schließen:
   **nur wenn Tobi es sagt.** Nicht von mir aus ansprechen oder vorschlagen.
4. **Textfenster: Tobis Urteil abwarten** (`pnpm dev`, Gesetz wählen, „Text
   lesen"). Zu Beginn der nächsten Sitzung fragen, wie es am Bild wirkt — alles
   ist committet und gepusht, es liegt nichts Halbfertiges herum. Stellschrauben, falls etwas nicht passt: Breite/Höhe des Fensters
   (`#reader` in `web/src/style.css`), wie weit das Licht zur Seite rückt
   (`shiftGoal` in `cloud.ts`, 0,15 = Licht bei 35 %), Abstand zum Licht
   (`GAP` in `reader.ts`), Höhe des Blatts am Handy (62dvh).
5. Danach nach `ROADMAP.md` (neu am 11.12., Tobi: „zuerst Wolke fertig, dann
   live"): Stufe 5 zu Ende (klickbare Verweise im Text), dann Stufe 6 (lokale
   Physik, organischer Look), dann Stufe 7 (live gehen). Zeitachse mit Diffs
   ist nach „Later" gerutscht.

## Open questions / parked thoughts
- **Auslieferung der Texte:** `vite build` kopiert nur `web/public` (die
  20-Knoten-Fixtures) nach `dist`; wie die echten `/data` beim Hoster landen,
  steht nirgends im Repo. Mit den Texten sind es gut 6.000 Dateien / 198 MB
  mehr — beim Einrichten des Hosters ansehen (ADR 015).
- Abbildungen in Gesetzen (3.791 `IMG`, 394 PDF-Anlagen) stecken im `xml.zip`;
  Stufe 02 entpackt nur das XML. Wer sie zeigen will, muss dort ansetzen.
- Die Fixtures unter `web/public/data` haben weder `slug` noch Texte; ohne
  Pipeline-Daten erscheint der Knopf „Text lesen" deshalb nicht.
- Stufe 09 fragt bei jedem Lauf den Hugging-Face-Hub nach dem Modell (Warnung
  „unauthenticated requests"), obwohl es lokal im Cache liegt. Mit
  `HF_HUB_OFFLINE=1` liefe sie ohne Netz; nicht eingestellt.
- Der volle Lauf mit GPU-Embeddings ist nur gerechnet (7:23 − 1:49), nicht am
  Stück gemessen — beim nächsten echten vollen Lauf die Zeit notieren.
- **Entschieden (Tobi, 09.12.2026): die Münz-Bekanntmachungen bleiben drin**,
  unverändert und mitgezählt — es bleibt bei „alle Gesetze". Zur Einordnung:
  340 von 6.153 Knoten, 238 zitieren das MünzG (dadurch Platz 12 nach
  Zitaten), 99 haben gar keine Verbindung; insgesamt sind 862 Knoten
  Bekanntmachungen (14 %). Verworfen: herausfiltern, oder sichtbar lassen,
  aber für die Größe des MünzG nicht mitzählen.
- `web/pnpm.yaml` (gleicher Inhalt wie `pnpm-workspace.yaml`) liegt seit dem
  ersten Scaffold im Repo; ob pnpm 11 es liest, ist ungeklärt.
- In der Kugel-Darstellung liegen in 2D alle Kugeln auf derselben Tiefe; wo
  sich zwei doch berühren, gewinnt die Zeichenreihenfolge.
- Verweise auf eine alte Fassung landen bei der gleichnamigen Nachfolgerin
  (EnSiG → RohrFLtgV 2026). Für den Graphen plausibel, für Diffs später nicht.
- `ruff check src tests` meldet 16 Altlasten (vor allem ungenutzte Importe in Tests).
- `pnpm.onlyBuiltDependencies` in `web/package.json` wird von pnpm 11 nicht
  mehr gelesen (Warnung bei jedem Aufruf); `pnpm-workspace.yaml` regelt es.
- Mehrdeutige Namen: nach beiden Regeln fehlen noch rund 125 Verweise
  („Sozialgesetzbuch" ohne Buch 69, Parteiengesetz 24, Organisationserlass 16,
  …) — dort gibt es kein eindeutiges Ziel. Details oben und in ADR 011.
- Verweise sind jetzt Gesetz → Gesetz ohne §-Nummer. Für klickbare Paragraphen im
  Volltext später am Treffer ergänzen.
- `flexsearch` und `diff-match-patch` stehen noch in `web/package.json`, werden
  aber nicht benutzt.
- Zeit-Idee laut Tobi: erst nur das Wachsen nach Entstehungsjahr (gebaut),
  Zeitregler mit Textvergleichen später.
- DONE: Stage 15 `search_index` already emits `search-index.json`; frontend
  search now works via simple substring match (fast enough, ~3 ms). FlexSearch
  import is in deps but not used — could swap in later for fuzzy/prefix search.
- z visual tuning: `z_scale=6000` ≈ x/y std; frontend `POS_SCALE=20` divides both.
  Might want the 2D→3D "lift" animation (single-renderer benefit) in Stufe 4/6.
- Real production view-switcher UI (the current banner is a minimal spike toggle);
  pick the default landing view (currently 2.5d).
- Stage 05 work for later: lift FNA PDF coverage past 53.5% via fuzzy/token title
  matching + FNA-abbr↔jurabk join; pull code→Sachgebiet-name taxonomy tree from
  PDF front matter; add buzer enrichment behind a slow cached crawler.
- buzer.de blocks crawlers (403 "use gateway to start", ADR 002) — any buzer
  enrichment needs a slow, cached crawler.

## Stage checklist
- [x] Stufe 0 — Foundation & de-risking spikes
  - [x] Monorepo scaffold (dirs, pyproject, package.json, Snakefile skeleton, CI)
  - [x] Spike A — data shape
  - [x] Spike B — FNA acquisition
  - [x] Spike C — reference extraction
- [ ] Stufe 1 — Pipeline backbone
  - [x] Stage 01 download_toc (build/toc.json)
  - [x] Stage 02 download_laws (build/laws_xml/ + build/slug_table.json)
  - [x] Stage 04 parse_laws (build/laws_parsed/ — JSON + HTML per law)
  - [x] Stage 05 scrape_fna (build/fna_map.json — PDF primary, resumable)
  - [x] Stage 06 classify (build/laws_classified.json — fna_code + main_group + opening_text)
  - [x] Stage 07 extract_refs (build/refs_raw.json — ProcessPool refex + FP filter)
  - [x] Stage 08 resolve_refs (build/edges_structural.json + data/_global/reference-resolver.json)
  - [x] Stage 11 build_graph (build/graph_nodes.json + data/_global/edges.json)
- [ ] Stufe 2 — Layout & color
  - [x] Stage 09 embed (build/embeddings.npy)
  - [x] Stage 10 orphan_neighbors (build/edges_soft.json)
  - [x] Stage 11 updated (hard + soft edge union)
  - [x] Stage 12 layout (data/_global/layout.json)
  - [x] Stage 13 color (data/de-bund/nodes.json + data/_global/meta-taxonomy.json)
- [x] Stufe 3 — Frontend graph shell (scaffold + real pipeline data: 6124 nodes, 20091 edges)
- [x] Stufe 4 — Interaction & detail view (tooltip, panel, search, fly-to, smooth controls, labels)
- [ ] Stufe 5 — Core complete (phone check, text window verdict, clickable references)
  - [x] Law text window (ADR 015)
- [ ] Stufe 6 — Living cloud (local physics, organic look)
- [ ] Stufe 7 — Go live (main, deploy, weekly refresh, polish)
- [ ] Later — time axis with diffs, Landesrecht/EU, DIP, DE/EN
