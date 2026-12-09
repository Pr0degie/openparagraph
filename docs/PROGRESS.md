# PROGRESS

> The single source of truth for "where are we?" Claude updates this at the end
> of every working session. Read it at the start of every new session.
>
> If you find yourself with stale or contradictory information, trust `git log`
> and the actual state of `/data` and `/pipeline` over what this file claims.

---

## Current stage
**Neuausrichtung auf die Sporen-Vision** (ADR 011 + 012) — Verweis-Erkennung neu,
Frontend ist die 3D-Sporenwolke, Layout wird in 3D entspannt. Code steht und ist
getestet; **`/data` ist noch der alte Stand** — das Zielbild gibt es erst nach
einem vollen Pipeline-Lauf. Stufe 5 (Zeitachse) ist als „Wachsen"-Regler
angefangen, Versionen/Diffs sind offen.

## Last session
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
1. Pipeline einmal voll laufen lassen (`cd pipeline && uv sync && snakemake
   --cores 4 bundle`, oder den `data-refresh`-Workflow manuell starten). Danach
   prüfen: Kantenzahl in der Größenordnung 20–25k, BGB/GG mit mehreren hundert
   eingehenden Verweisen, `in_degree` in `nodes.json`.
2. `pnpm dev` in `web/`, Wolke mit den neuen Daten auf Desktop **und** Handy
   ansehen. Steht „Bewegung: Auto (an)"? Fühlt sich das Treiben richtig an?
3. Cluster-Schlüssel in `color_builder.py` korrigieren (siehe ADR 012).
4. Danach zur Wahl: echte lokale Physik (Sporen ziehen, Nachbarn reagieren) oder
   Gesetzestext in der Karte.

## Open questions / parked thoughts
- Sollen wirklich alle ~6.100 Gesetze rein? Rund 230 Münz-Bekanntmachungen bilden
  die zweitgrößte Traube (alle zitieren das MünzG). Tobi hat „alle" gesagt —
  nach dem ersten echten Lauf noch einmal anschauen.
- Mehrdeutige Namen („Einigungsvertrag", „Bundesbeamtengesetz" ausgeschrieben)
  fehlen als Verweise (ADR 011). Idee: bei Jahres-Fassungen desselben Gesetzes
  die jüngste nehmen, wie schon bei den Abkürzungen.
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
- ZIP files can contain non-XML entries (images). Spike scripts filter `.xml` only.
- buzer may keep blocking this IP; the buzer prototype is expected to hit the 403
  gateway block from a cold IP (documented, not a bug).
- "einführungsgesetz" (66 citations from BGB): need a context-aware disambiguation
  table (BGB→BGBEG, StGB→EGStGB, etc.) for Stage 08.
- `data/spike_c/resolver_proto.json` (14 427 entries) is a useful starting point
  for the Stage 02 slug_table; slug-to-slug identity layer is already correct.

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
- [ ] Stufe 5 — Time axis & versions
- [ ] Stufe 6 — Polish & v1 launch
