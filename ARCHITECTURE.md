# Architecture

> Technical reference for **openparagraph** — German federal law as a living spore cloud.
> This document is the single source of truth for design decisions. If you change
> a decision, change it here first.

---

## 1. What this is

openparagraph renders the entire corpus of German federal law (~6,100 acts) as
a living 3D "spore cloud" you fly through. Each law is a spore, a point of
light; each law citing another (the BGB naming the HGB) is an edge — law to
law, without the § number.
Spores are colored by legal domain, sized by how often they are cited, and
placed by a ForceAtlas2 layout so that densely cross-referencing laws cluster by
topic on their own; each drifts around its place. Tapping a spore lights up its
connections, shows a short card and, on request, the law's text.

That cloud is the core (`docs/VISION.md`). The earlier "git for law" framing —
per-law versions with paragraph diffs, draft stages (Referentenentwurf →
Regierungsentwurf → … → Verkündung) as branches — is a possible later add-on
that must not hurt the cloud. None of it is built.

---

## 2. Hard constraints discovered during research

These are facts about the data world that shape everything downstream. Read them
before proposing changes.

### 2.1 Version history only reaches back to ~April 2021
The git-tracked law repositories (`kmein/gesetze`, daily auto-updates;
`bundestag/gesetze`, partly manual) only started recording per-change history
around **April 2021**. There is **no** machine-readable archive of consolidated
intermediate versions before that.

Consequence — the time dimension splits into two layers:

| Layer | Source | Coverage |
|---|---|---|
| **Macro** — laws appearing over decades (GII holds only laws in force, so no repeals) | `ausfertigung-datum` in GII XML metadata (BGB = 1896-08-18) | Full history |
| **Micro** — fine-grained version diffs per law | git history of `kmein/gesetze` | ~April 2021 → today |

So: the global time slider that "grows the legal system over the decades" works
(node birth). A per-law diff timeline — a later add-on, not built
(`docs/VISION.md`) — can be rich only for the last ~5 years. Say so in the UI
when it exists; do not promise pre-2021 diffs.

### 2.2 The corpus is ~6,000+ laws, not 5,000
`gii-toc.xml` lists **>6,000** acts (laws + regulations). Plan node counts and
storage accordingly.

### 2.3 FNA classification is not in the per-law XML
The Fundstellennachweis A (FNA) — the official legal-domain taxonomy — is
published by the BMJ as **annual PDF only** (since 2005). The per-law GII XML
contains `fundstelle` but not a reliable FNA Sachgebiet code. The FNA has
**nine** main divisions (Hauptgliederungspunkte), not eight.

Acquisition **resolved by Spike B** (see ADR 002):
- **BMJ annual PDF (`recht.bund.de/.../FNA_<year>.pdf`) — PRIMARY.** A single
  authoritative download, no rate-limit risk; ideal for a reproducible pipeline.
  Parsing is painful (two-column layout, hyphenation, glyph artifacts, 1–4 digit
  code prefixes) — the spike's parser reached ~54 % exact coverage of the 6 123
  laws, today's reaches 56 % of 6 153 with FNA 2025; fuzzy joining + better
  segmentation can push toward ~75–80 %.
- **buzer.de FNA HTML — possible enrichment, not built** (the prototype was
  removed on 2026-12-11). Cleaner structure
  (exact code per law) BUT an aggressive behavioural anti-bot ("use gateway to
  start" 403 / connection refusal) makes it unreliable for unattended CI. Use
  only a slow, jittered, disk-cached crawler; never depend on it.
- Remainder (no FNA code from either) → "unclassified → embedding gravitation".

---

## 3. System overview

```
                      ┌─────────────────────────────────────────┐
                      │  GitHub Actions (scheduled, weekly)       │
                      │  SWITCHED OFF at present (§10)            │
                      └──────────────────┬────────────────────────┘
                                         │ runs (today: started by hand, locally)
                      ┌──────────────────▼────────────────────────┐
                      │  Snakemake pipeline (Python)                │
                      │                                             │
   gii-toc.xml  ─────▶│  download → parse → classify(FNA)           │
   BMJ FNA PDF  ─────▶│  → extract-refs → embed → neighbors         │
                      │  → build-graph → layout(FA2) → color        │
                      │  → texts → search-index → validate → bundle │
                      └──────────────────┬────────────────────────┘
                                         │ writes /data/**.json + commits
                      ┌──────────────────▼────────────────────────┐
                      │  Static frontend (Vite + TS + Three.js)     │
                      │  static host, not set up yet (§10)          │
                      └─────────────────────────────────────────────┘
```

No server. No database. No Docker in production. The pipeline produces static
artifacts; the frontend is a static bundle that fetches them. `kmein/gesetze` is
not read yet — it is the source for the later version history (§2.1).

---

## 4. Tech stack & rationale

| Layer | Choice | Why this over alternatives |
|---|---|---|
| Pipeline language | **Python 3.12 or newer** | Best ecosystem for XML, graphs, embeddings, ML |
| Orchestration | **Snakemake** | Incremental re-runs (skip unchanged stages); standard in data/research OSS |
| Reference parsing | **Own dictionary matcher** (`src/ref_matcher.py`) | The corpus is closed, so every target law is known by name. Matching those names (declension-tolerant) finds ~4× the references `legal-reference-extraction` + resolver did, in seconds, with no dependency. See ADR 011 |
| FNA classification | **`pdfplumber`** on the BMJ's annual FNA PDF | The only official source of the taxonomy; one download, no rate limits. See ADR 002 |
| Embeddings | **`sentence-transformers` / `distiluse-base-multilingual-cased-v2`** | CPU-runnable on ~6k docs in minutes; multilingual = no model swap when EU law arrives. Uses a local NVIDIA GPU when there is one (15 s instead of 2 min); for that, Windows installs PyTorch's CUDA build (~1.9 GB) instead of PyPI's CPU-only wheel — see ADR 014 |
| Layout | **`fa2_modified`** (pure-Python ForceAtlas2, Barnes-Hut + Cython) | Eliminates the Java/Gephi-Toolkit dependency entirely. Reproducible, Snakemake-native. |
| Renderer | **Three.js, custom point shaders** ("spore cloud") | One scene (2D / 2.5D / 3D are camera presets of it): laws as glowing points, references as faint quads widened in screen space (GL lines are one pixel wide), two draw calls for the whole corpus so it runs on phones. Precomputed coords from the pipeline; motion is a shader drift, not physics. Replaced 3d-force-graph — see ADR 012. What a law and a reference are drawn as is an exchangeable **look** (ADR 017): the classic lights and balls, plus Myzel, Mikroskop and Gewebe, which bring their own geometry and passes and are fetched on first use. Placement, camera, selection, labels and picking are shared by all looks |
| Diff engine | *(planned)* **diff-match-patch** | Not a dependency yet; for the later time axis with versions. Tiny client-side lib; reconstructs versions from base + forward patches |
| Search | *(planned)* **FlexSearch** | Not a dependency yet; for full-text search later. Fastest client-side full-text index. Today: substring match over abbreviation + title, no library (§8) |
| Build tool | **Vite** + TypeScript | Fast HMR, static output |
| Frontend smoke test | **vitest** + **playwright-core** (dev only) | Drives an installed Chrome/Edge; `playwright-core` downloads no browser. A real browser is the only thing that compiles the shaders |
| Hosting | *(planned)* **Vercel** (or Netlify / GH Pages) | Not set up yet (§10). Free static hosting, auto-rebuild on data commit |
| CI / cron | **GitHub Actions** | Free for public repos. Built: the weekly data refresh, switched off at present (§10). Not built: checks on pull requests (§10) |

### Deferred / scale-out choices (do NOT adopt yet)
- **GPU layout** (`cuGraph` ForceAtlas2 or Datashader `forceatlas2_layout`) — only when node count crosses ~100k (EU law). Note: a local RTX 4070 can run cuGraph for one-off layout precompute if CPU FA2 ever feels slow.
- **`cosmos.gl`** renderer — 2D only, so not a fit for the 3D cloud (ADR 012). Live physics for all spores would need a GPU simulation of our own.
- **Incremental pipeline** (process only changed laws) — required once a full rebuild can't finish inside the GitHub Actions 6h job limit (Landesrecht).

---

## 5. Data model

Jurisdiction-aware from day one, even though only `de-bund` is emitted so far. This avoids
a painful schema migration when Landesrecht and EU law arrive. Nodes carry the
jurisdiction as a field, always lowercase; edges do not — the prefix of the node
ids at both ends (`de-bund/BGB`) is enough.

### Node (`/data/<jurisdiction>/nodes.json`, one entry per law)
```jsonc
{
  "id": "de-bund/BGB",
  "slug": "bgb",                       // the source's key for the law; names its text file
  "jurisdiction": "de-bund",
  "jurabk": "BGB",
  "title": "Bürgerliches Gesetzbuch",
  "classification": { "scheme": "FNA", "code": "400-2", "main_group": 4 },
  "meta_cluster": "civil-law",        // mapped from classification.scheme→meta taxonomy
  "created_at": "1896-08-18",         // ausfertigung-datum
  "repealed_at": null,                 // null = currently in force
  "x": 142.7, "y": -88.3,              // place in the cloud: the FA2 map, opened up by the 3D relaxation (§7)
  "z": 88.1,                           // depth in the cloud (starts as a PCA of the embeddings); only when layout.dimensions=3
  "fx": 12.4, "fy": -3.0,              // optional flat map for the 2D view, in frontend world units (layout.relax_flat)
  "color": "#4F8DFB",                  // resolved per §6 color logic
  "size": 24,                          // f(in_degree) — a law grows with the laws citing it
  "degree": 311,                       // explicit references touching this node (in + out)
  "in_degree": 290                     // laws citing this one; soft edges never count
}
```

### Edge (`/data/_global/edges.json`)
```jsonc
{
  "source": "de-bund/BGB",
  "target": "de-bund/HGB",
  "type": "explicit",                  // explicit | soft (embedding)
  "weight": 1.0,                       // explicit refs = 1.0, soft/orphan edges ≈ 0.1
  "count": 12,                         // explicit only: how often the source names the target
  "valid_from": null,                  // always null so far; reserved for the later version history
  "valid_to": null
}
```
This full list is what the layout and the colour read. The frontend loads
`/data/_global/edges-slim.json` (ADR 018): the `explicit` edges only, without
null fields and indentation, otherwise the same objects. Where that file is
missing it falls back to `edges.json`.

Edges may be cross-jurisdiction from day one (a DE law can reference
`eu/CELEX:32016R0679`); the target simply won't resolve to a node until EU data exists.

### Law text (`/data/<jurisdiction>/laws/<slug>.json`, one file per law)
```jsonc
{
  "jurisdiction": "de-bund",
  "slug": "bgb",
  "source": "https://www.gesetze-im-internet.de/bgb/",   // the official page
  "norms": [                                             // in the order of the law
    { "level": 1, "label": "Buch 1", "title": "Allgemeiner Teil" },   // division heading
    { "label": "§ 1", "title": "Beginn der Rechtsfähigkeit", "html": "<p>Die Rechtsfähigkeit …</p>" }
  ]
}
```
Fetched when a law is opened, never all at once (about 200 MB in total; half
the laws are under 7 KB, the largest is 2.7 MB). `html` is built by the pipeline from a fixed set of tags with all
text escaped, so the frontend may insert it as markup (ADR 015). This is the
current text only.

**Planned, not built:** versions per law (the oldest captured text plus forward
diff-match-patch patches and a version index), next to these files.

### Global indexes (`/data/_global/`)
```
layout.json            # node id → {x, y[, z][, fx, fy]}
search-index.json      # search documents {id, jurabk, title, desc}; the frontend does not load it yet
meta-taxonomy.json     # classification scheme code → meta_cluster + color
reference-resolver.json# matched name or abbreviation, lower-cased ("bgb", "grundgesetz") → node id;
                       # for clickable refs, the frontend does not load it yet
```

---

## 6. Color logic (three rules)

The nine FNA main groups define nine base hues. Everything else derives from them.

1. **FNA-unambiguous** → pure main-group hue.
2. **FNA-bridging** (a law whose references span multiple main groups) →
   weighted HSL blend, proportional to reference counts per group.
3. **No FNA code** (2,703 laws with FNA 2025; the committed `/data` still dates
   from FNA 2023 and has 2,852; mostly regulations and notices) → blend of the
   main-group hues its evidence points to, by share (ADR 016). Half of the
   evidence is its **citations** (the coded laws it names; much-cited laws like
   the GG count less), half its **text** (its K=5 most similar *coded* laws).
   The strongest group gets at least 60 % of the weight, so two domains never
   blend into the hue of a third. Only laws with an official code are evidence;
   a derived colour is never passed on. `meta_cluster` stays `unclassified`.

In the layout, a law without a code is also pulled toward its 5 most similar
laws of any kind (**soft edges**, §7), so it settles in its semantic
neighbourhood. Those edges no longer colour anything.

This marries two signals: the **structural** graph (explicit references, hard
edges) and the **semantic** graph (text similarity, laws without a code only).

---

## 7. Layout

- Build the graph on the **union of all laws ever** (including repealed ones), so
  rewinding the time slider doesn't leave historical nodes position-less. (GII
  holds only laws in force, so today that is simply every law in the corpus.)
- Hard edges: explicit references, `weight` 1.0 in `edges.json`.
- Soft edges: orphan→neighbor embedding links, `weight` 0.1.
- **FA2 does not read those weights.** Every edge counts 1 there, so a soft edge
  pulls as hard as a reference and adds as much to a law's mass. What tells the
  two apart is the relaxations that follow (`relax_3d`, `relax_flat`), and they
  go by the edge's `type`, not its weight: a reference has the higher strength
  (`hard_strength` 0.9, divided by the smaller degree of its two laws) and the
  shorter rest length, a soft edge a fixed `soft_strength` of 0.05 and a longer
  one. Kept on purpose (Tobi, 2026-12-23): all settings were tuned on this map,
  and passing the weights would change it.
- `fa2_modified` settings for the organic look:
  - `outboundAttractionDistribution=True` (dissuade hubs — keeps mega-laws like BGB from collapsing everything inward)
  - `barnesHutOptimize=True`, `barnesHutTheta≈1.2`
  - `scalingRatio≈8.0`, `gravity≈0.3`, `adjustSizes=True`, `strongGravityMode=False` (retuned up from 2.0/1.0 to stop the core clumping; lets outliers fan out as "spores")
  - fixed `seed` for reproducible layouts across pipeline runs
- Node size = f(in_degree). Laws that many others cite become visually large centers.
- **3D relaxation** (`layout.relax_3d`): FA2 x/y + PCA z is a disc with a core too
  dense to read in 3D. A short deterministic spring simulation in all three axes
  (`relax_3d`, d3-force semantics, exact repulsion) opens it into a cloud while
  keeping the FA2 neighbourhoods. See ADR 012.
- **Flat map** (`layout.relax_flat`): the same simulation in the plane, starting
  from the FA2 x/y, plus a collision force sized by how wide the frontend draws
  each law (`spore_diameter`). It is what the 2D and 2.5D views show; pressing
  the 3D cloud flat would pile laws on top of each other. Emitted as `fx`/`fy`.
- FA2 runs **500 iterations**. Measured on the full graph, more buys nothing once
  the relaxations follow: cited laws end up equally close together, and two
  seeds at 2000 iterations differ more than 500 differs from 2000.
- **Optional z-axis** (`layout.dimensions=3`): x/y stay the tuned FA2 map; z is a
  deterministic PCA component of the stage-09 embeddings (`pca_z`, z-scored ×
  `z_scale`), so every node — classified or orphan — gets a semantic depth. Feeds
  the frontend's 2.5D/3D views. See ADR 009.

Rendering aesthetic (frontend): dark background, low edge opacity (~0.1) so
references read as fine mist rather than spaghetti, subtle node glow.

---

## 8. Frontend interaction model

- **One cloud, three views:** the spore cloud (ADR 012) as 2D, 2.5D or 3D — camera
  presets of the same scene, never a second renderer. 2D shows the pipeline's flat
  map (`fx`/`fy`) head-on and drag pans; 2.5D is that map with a little depth, seen
  at an angle; 3D is the full cloud. The shader blends between the two layouts
  (`uFlat`) and squeezes the depth (`uDepth`). Orbit, pinch-zoom, tap.
- **Looks (ADR 017):** the selector next to the views changes what the cloud is
  drawn as — Licht, Kugel, Myzel (fungal network in dark humus), Mikroskop
  (stained cells on a light ground), Gewebe (laws fuse into tissue). Every look
  works with every view, the selection, the time slider and the sliders; looks
  on a light ground switch the page chrome to dark text (`data-theme`). The
  choice is remembered in the browser. If a look cannot start, the current one
  keeps drawing, the selector goes back to it and a short message says so; the
  remembered choice stays and is tried again on the next visit.
- **Entry:** the spores fly in from outside and settle into the layout; the cloud
  then drifts and slowly rotates.
- **Motion tiers:** "Auto" measures the frame rate after the fly-in and switches the
  drift off on slow devices (and for `prefers-reduced-motion`); at rest no frames are
  rendered. The user can force it on or off.
- **Tap a spore:** its references light up, everything else dims; a card shows name,
  domain, year and the laws citing it / cited by it (each a link that flies there).
- **Full text:** "Text lesen" in the card opens a window with the law's text and a
  jump list of its provisions (ADR 015). On a wide screen the picture moves left
  and the window stands to the right of the law's light, following it; on a
  narrow one it is a sheet over the lower part and the card makes way. The text
  is one static file per law, fetched on opening.
- **Clickable references (planned, not built yet):** each `<span data-ref-id="…">` resolves via
  `reference-resolver.json`; click → camera flies to the target node and selects it.
- **Search:** substring match over abbreviation + title; picking a hit flies to it
  and selects it. (FlexSearch stays the plan once full text is searchable.)
- **Time slider (global, bottom):** filters *visibility* by the year in
  `created_at` — a spore shows from the year its law was enacted, an edge once
  both its laws exist. "Wachsen" plays it from 1870 to today. Positions never
  move. Nothing disappears: `repealed_at` is always null so far.
- **Version timeline (per law) — later, not built:** select a version, see a
  paragraph-level diff (status badge per § + inline diff-match-patch render).
  Part of the time axis add-on (`ROADMAP.md`, "Later"); fine-grained only from
  ~2021 (§2.1).

---

## 9. Pipeline stages (Snakemake)

```
01 download_toc        gii-toc.xml → list of ~6000 law xml.zip URLs
02 download_laws       fetch + unzip each law's XML (parallel)
   build_slug_table    index the XML headers → slug_table.json:
                       {slug → {jurabk, amtabk, langue, kurzue, ausfertigung_datum}}
                       (its own rule: a re-run of the download always fetches
                       everything again, a parser change must not cost that)
03 (free)              kept for the later version history from kmein/gesetze (§2.1); no rule yet
04 parse_laws          XML → structured Law objects (lxml): provisions and division headings
05 parse_fna_pdf       read the BMJ FNA PDF → entries (its own rule: the PDF changes once a
                       year and is not parsed again on every run, ADR 013)
   scrape_fna          join the entries to the laws by title/abbreviation → code→law mapping
06 classify            attach FNA code + main group to each law (meta_cluster follows in stage 13)
07 extract_refs        match known law names + abbreviations in each law's text
                       (src/ref_matcher.py, ADR 011) → one record per source → target pair
08 resolve_refs        slugs → node ids → edges_structural.json + reference-resolver.json
                       (no lookup left to do: stage 07 already knows every target)
09 embed               distiluse embeddings for all laws
10 orphan_neighbors    top-K cosine neighbors for unclassified laws → soft edges (layout)
   text_votes          per unclassified law: main groups of its top-K *coded* neighbors
                       → text evidence for its colour (ADR 016)
11 build_graph         assemble nodes + (hard + soft) edges; degree/in_degree from explicit refs only
   slim_edges          edges.json → edges-slim.json for the frontend: explicit edges only (ADR 018)
12 layout              fa2_modified on union graph → x/y (+ PCA z), then 3D relaxation (ADR 012)
13 color               apply three-rule color logic
14 render_texts        per law: GII markup → clean HTML → laws/<slug>.json (src/text_renderer.py,
                       ADR 015). Versions and patches from git history: planned, a rule of its own
15 search_index        search documents (abbreviation, title, short desc) for a later full-text index
16 bundle              the target to build: requires the files under /data. Writes nothing
                       itself — each stage writes its output in its final shape
17 validate            the gate before bundle (src/validator.py, ADR 019): counts within the
                       limits in config.yaml, no dangling resolver entries or edges, schema,
                       a text per law. Fails the run; the files are written by then
```

Snakemake caches per stage: editing stage 13 (color) re-runs only 13 onward, not
the expensive download/parse/embed/layout work.

---

## 10. Deployment & data freshness

Planned for Stufe 7 (`ROADMAP.md`); so far only the refresh workflow exists.

- **Frontend:** static bundle, to be deployed on push to `main` (Vercel
  auto-build). No host is set up yet. `pnpm build` copies `/data` into
  `dist/data` (with the law texts ~6,000 files, ~200 MB; `copyData` in
  `web/vite.config.ts`), so `dist` is the complete site; it is never committed.
  The 20-law fixture in `web/public/data` never ships: the copy replaces it, and
  without pipeline data the build fails.
- **Data refresh:** `.github/workflows/data-refresh.yml`, weekly (daily is
  overkill since gii-toc changes infrequently). It runs the pipeline and commits
  the regenerated `/data`, which is meant to trigger the frontend redeploy. Not
  verified since the pipeline changed in December 2026. Stage 17 checks the data
  first: if it fails, the build fails and nothing is committed. Switched off at present: GitHub
  disabled the workflow on 2026-09-14 after 14 of its 16 runs had failed
  (`docs/audit-2026-12-23-branch.md`, B-01); the data in the repo comes from
  local runs.
- **Pull requests:** no checks run yet. Planned: lint, type-check and tests on a
  small sample corpus, never the full build.
- **Cost:** 0 €/month for a public repo.

---

## 11. Known risks & mitigations

| Risk | Bites at | Mitigation |
|---|---|---|
| Reference recall < target | now | Dictionary matcher (ADR 011). Known gaps: a name shared by several laws is dropped unless one of two rules picks the target (~125 references still lost); references to single §§ are law-level only |
| A half-failed download goes unnoticed | now | Stage 17 stops the build (ADR 019). Its counts have a margin of about 10 %, so a loss of fewer than ~650 laws still passes |
| FNA only as PDF | Stufe 0 | **Resolved (ADR 002):** BMJ PDF parse (~56% coverage with FNA 2025, improvable); buzer enrichment possible but not built (anti-bot risk); orphans → embedding rule |
| No pre-2021 version diffs | Later (time axis) | Document honestly; macro time slider still works via `ausfertigung-datum` |
| GH Actions 6h job limit | Landesrecht | Incremental pipeline (process only changed laws) |
| Initial payload size | Landesrecht / EU | Chunked storage + lazy-load full text on click; page bundle ~560 kB, the organic looks fetched on first use (ADR 017) |
| Three.js performance ceiling | EU (>100k nodes) | Points + one quad mesh are two draw calls, so rendering scales; label and picking loops are O(n) on the CPU and would need an index |
| Node occlusion in 3D | now | Additive glow instead of solid spheres, search + fly-to, selection dims everything else (ADR 012) |
| 3D relaxation is O(n²) per tick | Landesrecht | About 20 s at ~6k laws (blocked matrix products on up to 8 threads, ADR 012); needs Barnes-Hut or a GPU pass beyond ~30k |
| CPU layout too slow | EU | GPU layout (cuGraph / Datashader); local RTX 4070 viable |
| FNA is DE-Bund only | Landesrecht | Pluggable meta-taxonomy + per-scheme mapping tables |

---

## 12. Reference implementations (study, don't fork wholesale)

- `bundestag/gesetze-tools` — XML download + markdown conversion scripts
- `maxsagt/de_laws_to_json` — gii-toc.xml → JSON, shows the XML metadata shape
- `kmein/gesetze` — daily-updated law repo with git history (history source)
- `jandinter/gesetze-im-internet` — weekly XML archive
- `openlegaldata/legal-reference-extraction` — reference parser used until ADR 011; no longer a dependency
- `fa2_modified` / `pyforceatlas2` — layout engine (dependency)
