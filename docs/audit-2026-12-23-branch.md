# Audit 2026-12-23 — branch `feat/spore-cloud`

This file covers the branch **`feat/spore-cloud` at `a9c83c0`** (the open pull
request #1), which is where the work happens. The file
`docs/audit-2026-12-23.md` on `main` covers the old state of `main`
(`f3728c7`) and is not part of this branch; its findings were used here as
leads and each one was checked again against this branch's code.

Scope: every file under `/pipeline` (Snakefile, config, all rules, all of
`src`, all tests) and `/web` (`src`, `tests`, config, fixtures; `archive/` only
for imports), all docs and ADRs, the workflow file, and the committed `/data`
as evidence. Three focuses, in this order: docs against code, bugs and
security, dead code and tech debt. Test gaps were not a focus.

| | |
|---|---|
| Date | 2026-12-23 |
| Commit audited | `a9c83c0` (`feat/spore-cloud`, "web(looks): Gewebe, laws fuse into tissue; wrap up the session", 2026-12-12). All locations below are line numbers at that commit |
| Relation to `main` | 62 commits ahead; `main` has moved by 7 commits since (this morning's audit of `main`) |
| Toolchains | uv 0.11.32 with Python 3.13.18 (nothing pins the documented 3.12, see T-10), Snakemake 9.21.1, Node 22.24.0, pnpm 10.28.0, Google Chrome (headless, for the smoke test) |

## Baseline, before any change

| Check | Result |
|---|---|
| `uv run pytest` (pipeline) | pass — 295 passed |
| `uv run ruff check .` (pipeline) | pass |
| `uv run snakemake -n bundle` | DAG resolves, 18 jobs; `validate` and `clone_history` are not among them |
| `pnpm typecheck` (web) | pass |
| `pnpm build` (web) | pass — `index` 557.73 kB (145.42 kB gzip), three look chunks 22–29 kB; `dist/data` holds only the 20-node fixture (B-05) |
| `pnpm lint` (web) | pass |
| `pnpm test` (web) | pass — 2 tests in `tests/smoke.test.ts`, headless Chrome, against the committed `/data` |

No command was broken at the start. Not run on purpose: every download stage
and the full data build (the sources are not reachable from here), and no
workflow was triggered.

## Summary

55 findings: 20 docs, 15 bugs and security, 20 dead code and tech debt (52 from
the audit, three added in round 2: B-14, B-15, T-20). State after round 4:

| Status | Docs | Bugs / security | Tech debt | Total |
|---|---|---|---|---|
| fixed | 19 | 11 | 14 | 44 |
| open | 0 | 1 | 2 | 3 |
| decided, not implemented | 0 | 2 | 2 | 4 |
| flag only | 1 | 1 | 2 | 4 |

How to read the status column:

- `fixed <hash>` — fixed on this branch in this audit.
- `open` — safe to fix, not done here; the reason is in the text.
- `decided 2026-12-23` — Tobi has decided, nothing implemented: either the
  decision is to leave it, or it waits (the row or the Decisions table says so).
- `flag only` — CI / deploy / data / history area, not edited.

The three most serious:

1. **B-01** — the weekly data refresh has not run since 2026-09-14 (disabled
   by GitHub after 14 failed runs out of 16). All data on this branch comes
   from local runs.
2. **B-02** — the ForceAtlas2 layout ignores edge weights
   (`pipeline/src/layout_builder.py:94`), so soft edges pull as hard as real
   references in the FA2 step.
3. **B-04** — changing a value in `pipeline/config.yaml` that a rule read only
   inside its `run:` block (the whole `layout` section among them) did not
   re-run that rule; `snakemake bundle` answered "Nothing to be done". Fixed in
   round 2.

All questions to Tobi were answered on 2026-12-23 (see Decisions, at the end).

## Changes made on `feat/spore-cloud`

Every commit below went to `feat/spore-cloud`; nothing was committed to or
merged from `main`.

| Commit | Change | Findings |
|---|---|---|
| `b4bc876` docs(audit): add audit of feat/spore-cloud from 2026-12-23 | this file | — |
| `1ed835d` web(dev): keep the /data dev middleware inside ../data | containment check in `web/vite.config.ts` — the file is now identical to the fixed one on `main` | B-03 |
| `94011b5` pipeline(parse): return an empty Law for input that is not XML | `parse_law`, plus one test that fails without the fix — the same hunks as on `main` | B-08 |
| `5fee3d6` web(search): find a title across its line break | the search compares with whitespace collapsed; one assertion in the smoke test that fails without the fix | B-09 |
| `3266d03` web(data): report an answer that is not JSON as a data error | `loadNodes` / `loadEdges` name the file when the answer cannot be parsed | B-10 |
| `fd37b7d` web: drop pnpm.yaml, which pnpm does not read | file removed, its mention in PROGRESS with it | T-06 |
| `07dd586` docs(conventions): name an ADR that exists, say where the stage number lives, say that the refresh is off | `CLAUDE.md`, three statements | D-01, D-02, D-06 |
| `991b748` docs(architecture): correct three stale statements, and one in the roadmap | `ARCHITECTURE.md` §9, §10, §11; `ROADMAP.md` | D-06, D-08, D-09, D-10 |
| `03c41a1` pipeline: correct stale comments and docstrings | Snakefile, two rule headers, `config.yaml`, `search_index.py`, `law_serializer.py` — comments and docstrings only | D-11, D-12, D-13, D-14, D-16, D-17 |
| `4aae565` web(shaders): name the function that sets uBall | one GLSL comment | D-15 |
| `eeead82` docs(progress): wrap up the audit session | `docs/PROGRESS.md` | D-20 |
| docs(audit): record the fixes and the final check results | this file's final state | — |

Checks after the changes, all run on the final code: `uv run pytest` — 296
passed (295 + the new test); `uv run ruff check .` — pass; `uv run snakemake -n
bundle` — 18 jobs as before; `pnpm typecheck`, `pnpm build` (index 557.82 kB),
`pnpm lint` — pass; `pnpm test` — 2 passed. Every process started for the
checks (dev servers on 127.0.0.1 only) was stopped.

Side effect to expect on the next local pipeline run: `gii_parser.py` and
`law_serializer.py` are inputs of `build_slug_table` and `parse_laws`
(ADR 013), so `snakemake bundle` will run everything from stage 04 on once
(not the download); `search_index.py` re-runs stage 15. The output should be
identical — no change touches what a well-formed law produces. The comment
changes in the Snakefile, the rule headers and `config.yaml` trigger nothing.

## Round 2: the open findings (2026-12-23)

Same branch, `feat/spore-cloud`. Every finding that was `open` was checked
again; each row ends with the result. Nothing was withdrawn.

| Commit | Findings |
|---|---|
| `2cd5741` pipeline(rules): declare config values as params so a change re-runs the rule | B-04 |
| `f5822ff` pipeline(parse): drop the skip branch that can never be reached | T-01 |
| `ba4287c` pipeline(config): one source for the jurisdiction, drop the unread embeddings.fields | T-04 |
| `df1082f` pipeline(refs): build the node id in one place | T-11 |
| `72215cc` pipeline(deps): drop tqdm, which nothing imports | T-03 |
| `e208caa` web(cloud): remove two unused getters and the frame rate nobody reads | T-13 |
| `7c269ad` web(types): type-check the smoke test and the vite config too | T-14 |
| `98ebe46` docs(gitignore): say where the committed /data comes from | D-18 |

How the rules were run without the sources: in a copy outside the repo, on 120
laws turned back into simple XML from the committed texts plus one broken file,
with the downloads and the FNA entries supplied and the embedding model
replaced by a word-count stub. That proves that the rules behave as before, not
what the real corpus or model produces.

Checks after round 2: `uv run pytest` — 313 passed (296 + 17 cases of the new
test); `uv run ruff check .`, `pnpm typecheck`, `pnpm build`, `pnpm lint` —
pass; `pnpm test` — 2 passed; `snakemake -n bundle` — 18 jobs as before.

The next local `snakemake bundle` recomputes everything from stage 04 on,
embeddings and layout included. That was already due after the first round;
round 2 adds no stage to it and no download.

## Round 3: Tobi's decisions (2026-12-23)

Same branch, `feat/spore-cloud`. Each row ends with the result.

| Commit | Findings |
|---|---|
| `c058df9` docs(license): add the MIT licence the README links to | D-04 |
| `c8a25c4` docs(data-model): jurisdiction is lowercase, and edges carry it only in their ids | D-03 |
| `2ba5e7d` docs(layout): say that FA2 ignores edge weights and what tells soft from hard edges | B-02, D-05 |
| `c30b2da` docs: say that the scheduled data refresh is switched off | D-07 |
| `426e84a` docs: Python 3.12 or newer, as pyproject.toml requires | T-10 |
| `9c8522e` pipeline(download): name the real repository in the User-Agent | T-09 |
| `d0c02d3` pipeline: delete clone_history, a rule no target asks for | T-12 |
| `1c3816d` web(dev): drop the file-system polling, a leftover from WSL | T-15 |
| `10a7cc9` web(deps): bump vite to 8 and vitest to 5 | B-07 (web) |
| `d4cd160` web(build): copy /data into the production build | B-05 |
| `ba34a55` web(looks): say when a look fails to start, and keep the choice | B-11 |
| `60d7d23` pipeline(graph): write a slim edge file for the frontend, which loads it first | T-19 |
| `04b65b8` pipeline(validate): build stage 17 and make bundle depend on it | B-06 |

Checks after round 3: `uv run pytest` — 345 passed; `uv run ruff check .`,
`pnpm typecheck`, `pnpm build`, `pnpm lint` — pass; `pnpm test` — 9 passed;
`snakemake -n bundle` — 20 jobs (new: `slim_edges`, `validate`).

The next local `snakemake bundle` runs everything, now **including the download
of all laws** (T-09, with the way around it in that row) and the reading of the
FNA PDF. Stages 04 and later were due anyway since the first two rounds.

## Round 4: on Tobi's machine, with the real sources (2026-12-23)

Same branch. Windows 11, Python 3.12, an NVIDIA card, the 6,153 laws downloaded
on 2026-12-09. No law was downloaded again (`--touch` first, then `-n`).

| Commit | Findings |
|---|---|
| `933c3bc` pipeline(deps): drop matplotlib, which nobody uses any more | T-20 |
| `8f3c846` pipeline(deps): refresh uv.lock | B-07 (pipeline) |
| `3c2c340` pipeline(parse): keep the whole title, on one line | B-13 |
| `d285f1b` pipeline(fna): read the 2025 edition of the FNA | T-08 |

Two full `snakemake bundle` runs from stage 04 on, both passed `validate`:

1. **After T-20 and B-07 only** (4:01 min): everything up to stage 11 is
   byte-identical to the build before the audit, embeddings and law texts
   included. That also proves that the code changes of rounds 1 to 3 change no
   output. Only the coordinates differ, by at most 0.02 at a cloud radius of 241
   (new library versions). `edges-slim.json` was written for the first time.
2. **After B-13 and T-08** (5:03 min): 1,510 titles, 149 more laws with a code,
   545 laws with a different colour, 745 fewer soft edges (13,515); references
   and law texts unchanged. **The map is arranged anew**: of a law's ten nearest
   neighbours, on average 3 are the same in 3D and 1 in the flat map, also after
   the best rotation. The layout reacts that strongly to a few changed edges;
   which of the two findings weighs more was not separated.

`/data` holds the result of run 2, uncommitted: Tobi decides after looking at
the map. `git restore data` brings the old map back; `edges-slim.json` fits both,
because the references are the same.

B-04 holds on the real rules too: changing `layout.iterations`,
`relax_3d.soft_distance`, `orphan_neighbors.k` or `embeddings.device` plans
exactly the stages that read the value and what follows; with the value put back
`snakemake -n bundle` says "Nothing to be done".

Checks: `uv run pytest` — 351 passed; `uv run ruff check .` — pass. **The web
checks did not run**, before or after: pnpm 11 refuses the lockfile because
`magic-string` 1.5.3 was published on 2026-12-23 at 04:28 CET, less than its
minimum age of 24 hours. `pnpm install` works from 2026-12-24, 04:28 CET. The
installed `node_modules` still hold vite 5 and vitest 2 and say nothing about
the lockfile. So the frontend has not been run with the new `/data`, and the open
web findings (B-15, T-07, T-18) stay open.

## Docs against code

| ID | Severity | Location | Finding | Status |
|---|---|---|---|---|
| D-01 | low | `CLAUDE.md:26` | The example points to `003-layout-stability.md`. No such file exists or ever existed; ADR 003 is `003-reference-resolver.md`. Replaced with the text `main` now has, so the line merges cleanly. | fixed 07dd586 |
| D-02 | low | `CLAUDE.md:91`, `:147` | "Each Snakemake rule = one stage, named `NN_verb` (e.g. `12_layout`)". No rule has such a name and none can — a Snakemake rule name cannot start with a digit. The number is in the file name (`rules/12_layout.smk`), the rule is `layout`; stages 02, 05 and 10 hold two rules each. Line 91 replaced with the text `main` now has; "`17_validate`" in line 147 left as it is (it reads as the stage). | fixed 07dd586 |
| D-03 | medium | `CLAUDE.md:70-72`; `ARCHITECTURE.md:130` | "Every node/edge carries a `jurisdiction` field even though only `DE-BUND` is emitted". Nodes carry `"jurisdiction": "de-bund"` — lowercase, from `pipeline/config.yaml:4` through `graph_builder.py:58`; all 6,153 committed nodes. Edges carry no such field (`ref_matcher.py:445-453`, `orphan_neighbors.py:60-67`; keys in `data/_global/edges.json`: `source, target, type, weight, valid_from, valid_to`, plus `count` on explicit ones). The examples in `ARCHITECTURE.md` §5 already show the lowercase form and no field on edges; the fixtures in `web/public/data` use `DE-BUND`. Question: which spelling is canonical, and should edges get the field or is the id prefix enough? Then either the two sentences or the pipeline output change. **Round 3:** both sentences corrected; the pipeline output is unchanged. | fixed c8a25c4 |
| D-04 | medium | `README.md:91`; `pipeline/pyproject.toml:7`; `web/package.json:5` | Three places say MIT and the README links `./LICENSE` — there is no LICENSE file, and the GitHub API reports `license: null`. For a public repo that means no licence is granted. Question: add an MIT `LICENSE` — with which copyright holder and year? | fixed c058df9 |
| D-05 | low | `ARCHITECTURE.md:216-218`, `:230-232`, `:237`; `pipeline/config.yaml:19` | "Soft edges … weight ≈ 0.1 (enough to pull, not enough to dominate)", `edgeWeightInfluence=1.0`. The FA2 step does not read edge weights at all — see B-02. (The two relaxations after it do treat soft edges differently, by type: `soft_strength` 0.05 against `hard_strength` 0.9.) Correct the text once B-02 is decided. **Round 3:** the text says that FA2 reads no weights and names what does tell soft from hard edges. | fixed 2ba5e7d |
| D-06 | medium | `CLAUDE.md:162-164`; `ARCHITECTURE.md:349-353` | "The full data build runs on a scheduled action (weekly …) and commits `/data`" / "It runs the pipeline and commits the regenerated `/data`". It does not run: GitHub disabled the workflow on 2026-09-14 (B-01). Both places now say so and point here. | fixed 07dd586, 991b748 |
| D-07 | low | `README.md:38`, `:49`; `ARCHITECTURE.md:79`, `:119` | The same statement in the outward-facing text: "static files refreshed by a scheduled GitHub Action", "GitHub Actions (scheduled, weekly)" in the diagram, "Built: the weekly data refresh". Left as it is — it describes the design, and how the README words a switched-off refresh is Tobi's call; closes when B-01 does. **Round 2:** nothing to correct without choosing the wording. Question: should the README and the diagram say that the refresh is switched off, or stay as the description of the design until B-01 is settled? **Round 3:** both files and the diagram say that the refresh is switched off. | fixed c30b2da |
| D-08 | low | `ARCHITECTURE.md:315` | "06 classify — attach FNA code + meta_cluster to each law". Stage 06 attaches `fna_code` and `main_group` (`classifier.py:60-70`); `meta_cluster` is set in stage 13 (`color_builder.py:205-206`), as ADR 005's addendum already says. | fixed 991b748 |
| D-09 | low | `ARCHITECTURE.md:369` | "Three.js bundle ~1 MB (ADR 009)". That was the 3d-force-graph bundle. Today's build: 558 kB (145 kB gzip) plus 22–29 kB per organic look (ADR 017, and the build output of this session). | fixed 991b748 |
| D-10 | low | `ROADMAP.md:19` | Under "Done": "Stufe 1 — Pipeline backbone … (stages 01–08, 11, 17)". Stage 17 is a stub (`pipeline/Snakefile:78-86`; the same file lists building it under Stufe 7), and so is stage 03 (`Snakefile:64-66`). | fixed 991b748 |
| D-11 | low | `pipeline/Snakefile:8-10` | "This is a SKELETON. Each rule's shell/run body is a stub to be implemented". 18 rules are implemented; three are stubs (`bundle`'s body, `clone_history`, `validate`). | fixed 03c41a1 |
| D-12 | low | `pipeline/rules/04_parse_laws.smk:5` | "Resumable: slugs that already have both output files are skipped." Snakemake empties a `directory()` output before the rule runs — the header of `rules/02_download_laws.smk` says so itself — so nothing is ever skipped (the dead branch is T-01). | fixed 03c41a1 |
| D-13 | low | `pipeline/src/search_index.py:3-5` | "the frontend builds its FlexSearch index from these at load time". The frontend never loads `search-index.json` (T-05) and FlexSearch is not a dependency; the search is a substring match over `nodes.json` (`web/src/main.ts:249-284`). Docstring replaced with the text `main` now has. | fixed 03c41a1 |
| D-14 | low | `pipeline/src/law_serializer.py:3-9`, `:63-67` | The docstrings name readers that are gone: "used by … Stage 08 (resolve_refs)" (stage 08 reads `refs_raw.json` only since ADR 011), "stable base for Stage 14 (diff_cache)" (stage 14 is `render_texts` and reads the JSON; nothing reads the HTML, T-02), "Citation `<span data-ref-id>` elements are added by the frontend" (not built). | fixed 03c41a1 |
| D-15 | low | `web/src/shaders.ts:88` | "`uBall` … (setStyle in cloud.ts)". There is no `setStyle`; since the look split it is `setBall` in `web/src/looks/classic.ts:18-25`. | fixed 4aae565 |
| D-16 | low | `pipeline/rules/14_render_texts.smk:7`, `:9-10` | "About 250 MB in total" — the committed output is 198 MB (197,742,830 bytes in 6,153 files; 254 MB was the raw markup, ADR 015). "Versions and diffs … will sit next to these files once Stufe 5 gets there" — the roadmap moved versions to "Later". | fixed 03c41a1 |
| D-17 | low | `pipeline/config.yaml:39` | "`adjust_sizes: true` — FA2 accounts for node sizes in repulsion — larger hubs push harder". The option makes FA2 measure repulsion between node rims (`fa2util.py:62-65`), and fa2_modified gives every node the same size (`nodeSize=1.0`, `forceatlas2.py:65`, `:119`). Hubs do push harder, but through their mass (`1 + degree`), with or without this option. Comment corrected; the value is untouched. | fixed 03c41a1 |
| D-18 | low | `.gitignore:11` | "the /data dir is committed only from CI". On this branch all of `/data` was committed from local runs (`7075ebb` "data: law texts and node slugs from a local run"), and CI has not committed since 2026-07-13. Left alone: the file has CRLF line endings and the sentence is harmless. **Round 2:** the comment now names both ways the data gets committed; line endings kept. | fixed 98ebe46 |
| D-19 | low | `docs/decisions/002-fna-acquisition.md:5`, `:47-50`, `:55-63`; `001-data-shape.md:5`; `003-reference-resolver.md:5`; `012-spore-cloud-renderer.md:105-107` | ADRs are history, so only noted. The lead from the audit of `main` ("the branch edits accepted ADRs 001–010 in one commit") is mostly not what happened: 003 and 006–010 only got the status "superseded by NNN", which is the format the README prescribes, and 001, 002, 004, 005 got dated addenda (`e2a5355`, which also added the addendum rule to the README). What does contradict "The original text stays as it was": in ADR 002 two passages of the original body were rewritten in place (the `beautifulsoup4` note; the bullet on spike artifacts became a list of PDF parsing lessons), and the `**Spike:**` lines of 001–003 were replaced (`69aefeb`, `0c22b85`). Also stale inside history: ADR 012 names `1 + size * 0.65` "in `cloud.ts`" — it lives in `web/src/cloud/spores.ts:173` since the split. | flag only |
| D-20 | low | `docs/PROGRESS.md` | 92 lines against its own cap of ~80; "pytest 295 und `ruff check .` zuletzt am 12.12."; line 47 holds a local Windows path including the account name (public repo). Rewritten in the end-of-session update: the last-session entry is replaced, the path is gone, the check results are today's, and four parked notes that this file now holds in full (B-05, T-02, T-07, T-18) became one line. 88 lines remain — the rest is Tobi's own list of open points, which was not cut. | fixed eeead82 |

Checked and found correct (no finding): the counts in `docs/PROGRESS.md` and
the ADRs against the committed data (6,153 laws, 24,694 references, 14,260 soft
edges, 2,852 laws without an FNA code = 53.6 % coverage, GG 547 / BGB 471 /
SGB 5 202 citing laws, 198 MB of law texts, median 6.2 KB, largest 2.7 MB, no
law in the neutral grey); the stage list in `ARCHITECTURE.md` §9 against the
rules (apart from D-08); the frontend conventions in `CLAUDE.md` against
`web/src` (file names, `place()` / `placeAt()`, `dim` / `lit`, `innerHTML` only
in `reader.ts`, no frames at rest); the quick start commands in the README;
the `code(...)` lists of all rules (`tests/test_rule_code_inputs.py` passes).

## Bugs and security

| ID | Severity | Location | Finding | Status |
|---|---|---|---|---|
| B-01 | high | `.github/workflows/data-refresh.yml` | The weekly refresh does not run. GitHub reports the workflow as `disabled_inactivity` since 2026-09-14. Of its 16 runs (all scheduled, all on `main`) 14 failed; only 2026-06-01 and 2026-07-13 succeeded. The logs have expired, so the cause is unverified; the audit of `main` found the failing step to be "Build dataset", 35–39 s after its start, which fits the 30 s timeout of stage 01 against gesetze-im-internet.de (`rules/01_download_toc.smk:24`). The file is the same on this branch. What reviving it needs, in order: (1) merge this branch — a scheduled workflow only runs from `main`, and `main`'s pipeline is the old one; (2) find out why stage 01 fails on a GitHub runner (run it once by hand with `workflow_dispatch` and read the log while it exists — a block of the runner's address by the source would need a different way to fetch); (3) one full run on Linux: `uv sync` there installs the PyPI torch wheel, stage 09 falls back to the CPU and asks the Hugging Face hub, stage 05 downloads the FNA PDF — none of this has run on Linux since the December changes (ADR 013 and 014 say so); (4) B-06 first, so a half-downloaded corpus cannot be committed; (5) details in the file itself: `git push` after a build of several minutes without a pull fails if `main` moved meanwhile; `git add data` also commits Snakemake's marker file (T-16); `actions/checkout@v4` and `setup-python@v5` are old majors (deprecation warning reported by the audit of `main`, not re-checked); (6) re-enable it: Actions tab, or `gh workflow enable data-refresh`. | flag only |
| B-02 | high | `pipeline/src/layout_builder.py:94`; `pipeline/config.yaml:19` | The FA2 layout ignores edge weights. `fa2.forceatlas2_networkx_layout(G, pos=pos, iterations=iterations)` is called without `weight_attr="weight"`; fa2_modified then builds the adjacency matrix with `weight=None` (`forceatlas2.py:266-282`), so every edge counts 1. Verified in this session through `run_layout` itself: on a 60-node test graph the positions are identical for soft weights 1.0, 0.1 and 0.0001, and differ as soon as `weight_attr="weight"` is passed. So in the FA2 step the 14,260 soft edges pull exactly as hard as the 24,694 references — `build_nx_graph` carefully sums weights that nothing reads. They also count in full towards a law's mass (`1 + number of neighbours`, `forceatlas2.py:116`), which drives repulsion and gravity; `weight_attr` would not change that part. On this branch the effect is smaller than on `main`: `relax_3d` and `relax_flat` run afterwards and tell soft from hard by type. But FA2 still decides the neighbourhoods they start from. The fix is one argument; it changes the map every FA2 parameter and both relaxations were tuned on. Question: pass the weights and re-tune, or keep the map and correct the docs (D-05)? Not changed. **Round 3:** the map stays; docs and a comment at the call say that the weights are ignored on purpose. No layout behaviour changed. | fixed 2ba5e7d |
| B-03 | medium | `web/vite.config.ts:22-38`, `:13` | Path traversal in the dev server's `/data` middleware: the URL tail is joined onto `../data` with no containment check. Verified on localhost before the fix: `curl --path-as-is http://127.0.0.1:5179/data/../../../../etc/hostname` returned the file, `/data/../package.json` and `/data/%2e%2e/%2e%2e/web/package.json` returned `web/package.json`. With `host: '0.0.0.0'` anyone on the same network can read any file the developer can read while `pnpm dev` runs. Fixed with the same containment check as on `main`. Verified after the fix: `/etc/hostname`, `/etc/passwd`, `../../README.md`, `../../pipeline/config.yaml` and `../../.gitignore` are no longer served through `/data/..`, while `/data/de-bund/nodes.json`, the taxonomy and a law text still are. `/data/../package.json` still answers with `web/package.json` — that is Vite itself, which serves the files of its project root on every dev server (`/package.json` gives the same); nothing outside `web/` is reachable. `host: '0.0.0.0'` is unchanged — PROGRESS documents it as deliberate (phone on the same network); see also B-07 for the vite advisories that concern an exposed dev server. | fixed 1ed835d |
| B-04 | medium | `pipeline/rules/12_layout.smk:34-46`, `:54-60`, `:96-102`; `rules/10_orphan_neighbors.smk:37-39`; `rules/09_embed.smk:29-33`; `rules/01_download_toc.smk:21`; `rules/08_resolve_refs.smk:33`; `rules/11_build_graph.smk:38`; `rules/14_render_texts.smk:32-33`; `rules/15_search_index.smk:27`; `pipeline/config.yaml:2` | A config change does not re-run the rule that uses it. Snakemake re-runs a rule for changed `params:`, not for `config[...]` read inside `run:`. Only three rules declare their settings as params (`parse_fna_pdf`: year, `text_votes`: k, `color`: floor and hub damping). Everything else — the whole `layout` section (seed, iterations, gravity, both relaxations), `orphan_neighbors.k` and `soft_edge_weight`, `embeddings.model` and `device`, `jurisdiction`, both URLs — is read in the block. Verified with a two-rule workflow on Snakemake 9.21.1: after changing `layout.iterations`, `snakemake -n` says "Nothing to be done"; after changing a value declared under `params:` it re-runs. This is the silent failure ADR 013 removed for code ("alte Ausgabe, kein Hinweis"), still open for the config, and `config.yaml` opens with "Edit here … so reruns stay reproducible". Fix: one `params:` entry per rule (`params: layout=config["layout"]` and so on). Not done here: the rules cannot run without the source data, so the change would be unproven, and it re-runs embed and layout once on the next local run. **Round 2:** fixed for eight rules (`resolve_refs`, `embed`, `orphan_neighbors`, `text_votes`, `build_graph`, `layout`, `render_texts`, `search_index`); `download_toc` was left out on purpose, see B-14. Proven by running the real rules from `build_slug_table` to `search_index` on an offline corpus of 121 laws (see "Round 2"): all 501 output files are byte-identical before and after, and changing a layout value, a nested relaxation value, `orphan_neighbors`, `embeddings`, `law_page` or `jurisdiction` re-runs exactly the stages that read it and what follows, where the old rules said "Nothing to be done". A new test keeps `config[...]` out of `run:` blocks. | fixed 2cd5741 |
| B-05 | medium | `web/vite.config.ts:16-40`; `web/public/data/` | A production build contains the fixture, not the data. `/data/*` is served from `../data` only by the dev middleware; `pnpm build` copies `web/public` — after this session's build `dist/data/de-bund/nodes.json` is the 20-node fixture (5,986 bytes), with no `slug`, so no "Text lesen" either. No deploy configuration exists in the repo. ROADMAP Stufe 7 and ARCHITECTURE §10 name it as open; the note PROGRESS had on it now points here. Question: how should `/data` (6,160 files, 213 MB) reach the deployed site — a copy step in the build, `publicDir`, or a host rewrite? **Round 3:** `pnpm build` replaces the fixture in `dist/data` with `../data` (without dotfiles) and fails when there is no pipeline data. After a build `dist/data/de-bund/nodes.json` is byte-identical to the committed file (4,162,946 bytes), and the built page, served by `vite preview`, shows 6,153 laws. Not tried on a host: none exists. | fixed d4cd160 |
| B-06 | medium | `pipeline/Snakefile:78-86`; `src/downloader.py:25-27`; `rules/02_download_laws.smk:60-68`; `pipeline/config.yaml:78-81` | Nothing checks the data before it is committed. `validate` is a `pass` stub that `bundle` does not depend on; a failed law download is only logged (`fetched += fut.result()`), and the law is then simply missing from every later stage. If the source answers with errors for half the laws, a run commits half a graph. The thresholds in the config are read by nothing — and the committed data would fail one of them: 2,852 of 6,153 laws (46 %) have no FNA code, `max_orphan_ratio` is 0.35. Worth checking in that stage as well: node ids are unique (two laws with one `jurabk` would share an id — none do today), every law has its text file. Documented as a stub in CLAUDE.md, ARCHITECTURE §9/§11 and ROADMAP Stufe 7. Question: build stage 17 and make `bundle` depend on it — with which thresholds? **Round 3:** built (ADR 019). Limits from the committed data: 5,500–6,800 laws, 21,000–28,500 references, at most 50 % without an FNA code. The real rule, run in a copy outside the repo, passes on the committed data and fails on a copy cut to 3,000 laws with an invented resolver entry and a missing text. Not run as part of a full build. | fixed 04b65b8 |
| B-07 | medium | `web/pnpm-lock.yaml`; `pipeline/uv.lock` | Known advisories in the pinned versions, audited on this branch's lockfiles. Web: `pnpm audit` reports 43 (5 critical, 20 high) in vite 5.4.21 (9), vitest 2.1.9, tinypool, cross-spawn, brace-expansion and others — all development tooling; `pnpm audit --prod` reports none (the only runtime dependency is three). The vite ones matter because the dev server listens on the network (B-03). Pipeline: `pip-audit` on the exported lock reports 166 advisories in 12 of 125 packages (pillow 12.2.0: 68, gitpython 3.1.50: 39, filelock 3.29.0: 36, cryptography 48.0.0: 7, setuptools, urllib3, anyio, certifi, docutils, transformers, fsspec, sentence-transformers). The pipeline parses files from two official sources and runs locally or in CI, so the exposure is small. Upgrades were out of scope. Question: bump vite and vitest (major versions) and refresh `uv.lock`? **Round 3:** web part done: vite 8.4.5 and vitest 5.1.2, all four web checks pass, and the 21 advisories that came in through vite and vitest are gone. `pnpm audit` still reports 22 (1 critical, 15 high, 6 moderate), all through `eslint` and `@typescript-eslint`, which the decision does not cover. Still to do: refresh `uv.lock` — the PyTorch package index is not reachable from here, so it has to run on Tobi's machine (`uv lock --upgrade` in `/pipeline`). vitest 5 needs Node 22.12 or newer; the dev container installs 20 (T-17). **Round 4:** `uv lock --upgrade` run: 64 packages newer, 8 added, 2 removed (`httpx` and `httpcore` became `httpx2` and `httpcore2`, through huggingface-hub). pip-audit on the new lock, without torch: 3 advisories left in 2 packages, `docutils` (held back by snakemake) and `pillow` (no fixed version yet). ruff 0.17 checks many more rules by default and reported 46 places; `pyproject.toml` now names the set checked until now. | fixed 10a7cc9, 8f3c846 |
| B-08 | low | `pipeline/src/gii_parser.py:119-134` | `parse_law` promises "Never raises on dirty XML" but raises `AttributeError: 'NoneType' object has no attribute 'findall'` for input with no element at all (`b"not xml at all"`, a bare XML declaration, whitespace): lxml's recovering parser returns `None` there instead of raising. Verified before the fix. `build_slug_table` and `parse_laws` catch it per law, so the effect was a misleading log line ("unreadable …" / "parse error …") instead of a parse warning — an HTML error page saved as a law would look like that. Fixed, with a test that fails without the fix. The fix is the one from `main`, hunk for hunk, so the two merge; like there, the warnings of such a law then hold a "recovered" line followed by the "Unrecoverable" one. | fixed 94011b5 |
| B-09 | low | `web/src/main.ts:254-265` | 1,449 of 6,153 titles (24 %) contain a line break from the source XML (B-13). The search compared the query with the raw title, so a query spanning the break ("Goldmünze und die Errichtung") found nothing. Fixed in the frontend: query and title are compared with whitespace collapsed. The smoke test now searches across the break of the first such title it finds in the data. | fixed 5fee3d6 |
| B-10 | low | `web/src/data.ts:3-13`; `web/src/main.ts:41-48` | A data file answered with something that is not JSON was reported as "Die Wolke lässt sich in diesem Browser nicht anzeigen (WebGL fehlt)": `res.json()` throws a `SyntaxError` whose message matches none of `nodes.json`, `edges.json`, `fetch`. A static host that answers unknown paths with the page itself (status 200) does exactly that — the situation B-05 leads to. `loadNodes` / `loadEdges` now name the file in that error, so the page says the data could not be loaded. Verified in a browser with the answer for `nodes.json` replaced by HTML: before "WebGL fehlt", after "Die Daten konnten nicht geladen werden". | fixed 3266d03 |
| B-11 | low | `web/src/cloud.ts:266-273`; `web/src/main.ts:120-140` | When a look fails to start (Gewebe throws without half-float render targets, `gewebe.ts:488-490`; a failed chunk download), the old look keeps drawing — as intended — but `onLook` is not called, so the selector keeps showing the look that is not there, and `localStorage` has already stored it, so every reload tries it again. Read from the code, not reproduced: no such device here. A fix needs a small decision (put the selector back, and forget or keep the stored choice), so it was not made. **Round 2:** putting the selector back is clear, the stored choice is not. Question: after a failed start, should the page forget the stored look (a device that cannot draw Gewebe stops trying) or keep it (a failed download on a bad connection does not cost the choice)? And should the user see a message? **Round 3:** the selector goes back to the look that is drawn, a message says so for 8 seconds, the stored choice stays and is tried again on the next visit. Tested in headless Chrome with a blocked download; a device without half-float render targets was not available, and how the message looks on a real phone is unverified. | fixed ba34a55 |
| B-12 | low | git history of this branch | Personal data in a public repo: 56 of the 80 commits visible in this clone carry a private (non-noreply) e-mail address as author and committer. They are already public on GitHub. Removing the address means rewriting history and force-pushing every branch — and it stays in forks and caches. Question: leave it, or rewrite? (The commits of this audit use the noreply identity.) | decided 2026-12-23 (see Decisions) |
| B-13 | low | `pipeline/src/gii_parser.py:74-78`, `:147-150` | Titles keep the source's raw whitespace: `_text` returns `found.text` as it is, so `langue` arrives with line breaks in 1,449 laws and goes unchanged into `nodes.json` (`title`) and `search-index.json`. The matcher, the FNA join and the browser's rendering all collapse whitespace themselves, so the only visible effect was the search (B-09). `_text` also takes only the text before a first child element; if a `<langue>` ever carries a `<BR/>` or a footnote mark, the rest of the title is lost — `_gliederung` was written to avoid exactly that for headings. Unverified: no source XML here. Not fixed in the pipeline: normalising `langue` changes the embedding input of a quarter of the corpus, and with it possibly the layout — it needs a run and a look. **Round 2:** still blocked: whether a `<langue>` ever has child elements needs the source XML, and normalising it needs a run with the real embedding model and a look at the map. **Round 4:** confirmed on the real XML: 365 titles have child elements, mostly footnote marks, and 11 lost text (Münz100EuroBek 2007 was just "Bekanntmachung"). Titles are now complete and on one line. The embeddings change for exactly 11 laws, not for a quarter of the corpus; the map moves all the same (see "Round 4"). Once the new `/data` is committed, the comment on line breaks at the search in `web/src/main.ts` is out of date. | fixed 3c2c340 |
| B-14 | low | `pipeline/rules/01_download_toc.smk:21` | The rest of B-04: `download_toc` still reads `sources.gii_toc` inside its block, so a changed address does not re-run it. Declaring it as a param would, once, make the next local `snakemake bundle` fetch the table of contents and with it all ~6,000 laws again, with nothing checking a half-failed download (B-06). Question: include it at the next deliberate full download? The exception is listed in `tests/test_rule_code_inputs.py`. | decided 2026-12-23 (see Decisions) |
| B-15 | low | `web/src/main.ts:311`; `web/src/cloud.ts:537-540` (at `e208caa`) | Found in round 2. `main.ts` sets the first motion label with a fixed `true`. With "reduce motion" set in the system the drift is off, but the button says "Bewegung: Auto (an)" until frames have been drawn for a second; at rest none are, so it stays wrong until the user moves the cloud. Reproduced in headless Chrome: still "(an)" after 4 s, "(aus)" after zooming. Small fix: let the first label use the cloud's real state. **Round 4:** not touched, the web checks cannot run before 2026-12-24, 04:28 CET (see "Round 4"). | open |

## Dead code and tech debt

| ID | Severity | Location | Finding | Status |
|---|---|---|---|---|
| T-01 | low | `pipeline/rules/04_parse_laws.smk:36-37` | `if json_out.exists() and html_out.exists(): return` can never fire: Snakemake removes the `directory()` output before the rule runs, and each slug is processed once. Left in place — removing it changes a `run:` block that cannot be run here. **Round 2:** confirmed on the offline corpus that the old branch never fires: with two tampered outputs in place, a forced re-run rewrote both. | fixed f5822ff |
| T-02 | low | `pipeline/src/law_serializer.py:19-36`, `:62-97`; `pipeline/rules/04_parse_laws.smk:35`, `:46` | Stage 04 writes `<slug>.html` for every law (266 MB in `build/` by ADR 004's addendum) and a `norm_id` per norm; nothing reads either. Known — ADR 004's addendum lists it, and the note PROGRESS had on it now points here. Removing it is a decision about the later time axis. **Round 2:** question: will the later time axis build on these `.html` files and `norm_id`, or can stage 04 stop writing the HTML (266 MB per run)? | decided 2026-12-23 (see Decisions) |
| T-03 | low | `pipeline/pyproject.toml:13`, `:33` | Unused dependencies: `tqdm` and (dev) `matplotlib` are imported nowhere (grep over `src`, `rules`, `Snakefile`, `tests`). `tqdm` stays installed as a dependency of the Hugging Face packages either way. Not removed: it rewrites `uv.lock`. **Round 2:** `tqdm` removed. The PyTorch index is not reachable from here, so uv could not rewrite the lockfile; its two `tqdm` lines were taken out by hand and `uv lock --check` accepts the result. No installed package changes. `matplotlib` has a stated purpose and became T-20. | fixed 72215cc |
| T-04 | low | `pipeline/config.yaml:9`, `:14`, `:78-81`; `pipeline/Snakefile:15` | Config keys nothing reads: `sources.history_repo`, `embeddings.fields` (`embedder.py:16-18` hardcodes title + opening text), all of `validation` (B-06). And the jurisdiction has two sources: `JUR = "de-bund"` in the Snakefile decides the output paths, `config["jurisdiction"]` the ids and the `jurisdiction` fields — changing one leaves the other. **Round 2:** `JUR` now comes from `config["jurisdiction"]`, `embeddings.fields` is gone. `validation` stays for B-06, `history_repo` for T-12. | fixed ba4287c |
| T-05 | low | `web/src/data.ts`; `data/_global/` | Generated on every run, loaded by nothing in the frontend: `search-index.json` (2.3 MB), `reference-resolver.json` (0.25 MB, 3,784 entries), `layout.json` (1.1 MB — the same coordinates as in `nodes.json`; stage 13 reads it, the frontend does not need it). ARCHITECTURE §5 says so for the first two. They are also what a deploy would ship (B-05). **Round 2:** `reference-resolver.json` is meant for the clickable references, `layout.json` is read by stage 13. Question: keep building `search-index.json` (stage 15) although the search works on `nodes.json`, or drop the stage? | decided 2026-12-23 (see Decisions) |
| T-06 | low | `web/pnpm.yaml` | A copy of `pnpm-workspace.yaml` under a name pnpm does not read. Proven with pnpm 10.28.0 on a copy of `package.json` and the lockfile: with only `pnpm.yaml` present, `pnpm install` prints "Ignored build scripts: esbuild"; with only `pnpm-workspace.yaml`, it does not. Referenced nowhere but PROGRESS. Removed; all four web checks pass. | fixed fd37b7d |
| T-07 | low | `web/public/data/de-bund/nodes.json`; `web/public/data/_global/edges.json` | The dev fixtures no longer match the pipeline's output: ids and `jurisdiction` are `DE-BUND` (real: `de-bund`), `meta_cluster` is `civil` (real: `civil-law`), there is no `slug`, `z`, `fx`/`fy`, `in_degree`, and edge weights are 3.0 / 2.0. The frontend copes (every one of those fields is optional in `types.ts`), but with the fixture alone the smoke test fails at "Text lesen", and the fixture is what a production build ships (B-05). (PROGRESS had a note that they have no texts; it now points here.) **Round 2:** blocked by B-05: whether the fixture stays at all depends on how the real data reaches the build. **Round 4:** not touched, the web checks cannot run before 2026-12-24, 04:28 CET (see "Round 4"). | open |
| T-08 | low | `pipeline/config.yaml:10` | `fna_pdf_year: 2023` with the note "update annually" — three years behind, if later editions exist. Unverified: recht.bund.de is not reachable from here. Laws newer than the PDF cannot get a code; 46 % have none. **Round 2:** still blocked: recht.bund.de is not reachable from here. **Round 4:** recht.bund.de offers 2024 and 2025. Set to 2025. The year alone would have cost EStG, BewG and other tax laws their code, because the new edition starts with an overview under the same codes; the parser now prefers entries with a citation and leaves out page header and page number. 3,450 laws have a code (56.1 %, before 53.6 %), none lost one, none changed its main group (ADR 002, addendum). | fixed d285f1b |
| T-09 | low | `pipeline/src/downloader.py:12`; `pipeline/src/fna_parser.py:31` | The User-Agent names `github.com/openparagraph` as contact. That is not this repository (`github.com/Pr0degie/openparagraph`). Question: put the real URL there? (It would name the account to the two source sites, hence a question.) **Round 3:** both places changed. Side effect: `downloader.py` is an input of `download_toc` and `download_laws`, so the next `snakemake bundle` fetches the table of contents and all laws again — what B-14 wanted to put off. To avoid it, run `uv run snakemake --touch --cores 1 build/toc.json build/laws_xml` first (tried on a dummy build folder: the download is then no longer planned). | fixed 9c8522e |
| T-10 | low | `.gitignore:6`; `pipeline/pyproject.toml:6` | CLAUDE.md, README and ARCHITECTURE say Python 3.12, but `.python-version` is git-ignored and `requires-python` is `>=3.12`; uv chose 3.13.18 here and all 295 tests pass. The workflow pins 3.12 through `setup-python`, the dev container through its image. **Round 2:** question: pin 3.12 (commit `.python-version`; a local environment on another version is then rebuilt) or let the docs say "3.12 or newer"? | fixed 426e84a |
| T-11 | low | `pipeline/src/ref_matcher.py:429-431`; `pipeline/src/graph_builder.py:7-9` | The node id is built in two places — `graph_builder.node_id` (used by stages 10, 11, 12, 15) and a private copy in `build_edges_and_resolver`. They agree today (both strip `jurabk`, both fall back to the slug). A change to one would leave dangling edges, and nothing checks for those (B-06). **Round 2:** `ref_matcher` uses `graph_builder.node_id`; both rules that import it list the module. Output identical on the offline corpus. | fixed df1082f |
| T-12 | low | `pipeline/Snakefile:64-66`, `:57-59` | `clone_history` is a rule no target asks for; it would create an empty directory. `bundle` and `validate` have `pass` bodies with comments describing work they do not do. All three are documented as stubs in ARCHITECTURE §9. **Round 2:** question: keep the empty rules as placeholders for the roadmap, or delete `clone_history` until the version history is built? **Round 3:** deleted, together with `sources.history_repo`, which nothing read (T-04). `validate` is no longer a placeholder (B-06). | fixed d0c02d3 |
| T-13 | low | `web/src/cloud.ts:253-255`, `:284-286`, `:546-551`; `web/src/main.ts:302-307` | Unused in the frontend: the getters `Cloud.lookNow` and `Cloud.view` have no caller, and the frame rate `onStatus` reports every second is ignored by its only listener. **Round 2:** both getters and the frame rate are gone. The call once a second stays: it is what corrects the motion label (B-15). | fixed e208caa |
| T-14 | low | `web/tsconfig.json:12`; `web/package.json:9-11` | `tsc` covers `src` only: `tests/smoke.test.ts` and `vite.config.ts` are linted but never type-checked (vitest and vite strip types without checking). Checked by hand with the same compiler options: both pass, before and after this audit's changes. **Round 2:** `include` now covers `tests` and `vite.config.ts`; a deliberate type error in the smoke test is reported. | fixed 7c269ad |
| T-15 | low | `web/vite.config.ts:10-14` | `watch: { usePolling: true, interval: 300 }` with the comment "Project lives on /mnt/c (Windows drive) … WSL boundary". ADR 013 and PROGRESS describe runs under Windows itself. If the repo is no longer worked on from WSL, the polling (a file scan every 300 ms) is a leftover. Unverified — depends on Tobi's machine. **Round 2:** question: is the repo still opened from WSL or in the dev container on Windows? If neither, the polling can go. | fixed 1c3816d |
| T-16 | low | `data/de-bund/laws/.snakemake_timestamp` | Snakemake's marker for a `directory()` output is committed with the data (`.gitignore` covers `data/.bundle.done` but not this), and a deploy of `/data` would ship it. Not removed: `/data` is generated and not edited by hand. An ignore line plus `git rm --cached` would do it. | flag only |
| T-17 | low | `.devcontainer/devcontainer.json` | The dev container the README offers cannot run `pnpm test`: the smoke test needs an installed Chrome or Edge, and the image has neither. It also installs Node 20, while this audit ran on 22. | flag only |
| T-18 | low | `web/src/looks/gewebe.ts:89`; `web/src/looks/mikroskop.ts:70`; `web/src/cloud.ts:40`; `web/src/cloud/spores.ts:173` ↔ `pipeline/src/layout_builder.py:117`; `web/src/main.ts:10-20` ↔ `pipeline/src/color_builder.py:25-35` | Numbers that live in two places: the camera's home distance 340 (`HOME_DISTANCE`, which `cloud.ts` does not hand to the looks) is repeated as a literal in two look shaders; the drawn diameter `1 + 0.65·size` in frontend and pipeline (documented on both sides); the names of the nine FNA groups in the frontend and as comments in the pipeline, while `meta-taxonomy.json` carries only cluster keys and colours. **Round 2:** not done: two of the three places are shader source, and rendering cannot be judged here. **Round 4:** not touched, the web checks cannot run before 2026-12-24, 04:28 CET (see "Round 4"). | open |
| T-19 | low | `data/_global/edges.json`; `data/de-bund/nodes.json`; `pipeline/rules/11_build_graph.smk:55-58`; `rules/13_color.smk:54` | What the page loads before it shows anything: `nodes.json` 4.2 MB and `edges.json` 6.9 MB, both written with `indent=2`. 14,260 of the 38,954 edges are soft edges the frontend skips (`spores.ts:61`), and every edge carries two `null` fields. A host compresses this well, but it is 11 MB to parse on a phone. Slimming it is a design step (the pipeline's own stages read the same `edges.json`), not a fix. **Round 2:** question: should the pipeline write a slim edge file for the frontend (explicit edges only, no nulls, no indentation) next to the full one? **Round 3:** rule `slim_edges` writes `edges-slim.json` (ADR 018): 2.4 MB instead of 6.9 MB on the committed edges. The frontend loads it and falls back to `edges.json`; both ways checked in a browser. The file is not in `/data` yet, the next pipeline run writes it; until then the fallback applies. | fixed 60d7d23 |
| T-20 | low | `pipeline/pyproject.toml` (dev group) | Split off from T-03: `matplotlib` is imported nowhere in the repo, but its comment gives it a purpose ("debug render of the colored layout (Stufe 2)"). Question: still used by hand, or remove it? **Round 3:** not done here: removing it needs `uv lock`, and the PyTorch package index is not reachable. On Tobi's machine: `uv remove --group dev matplotlib` in `/pipeline`. **Round 4:** removed, with 7 packages only it needed. | fixed 933c3bc |

`web/archive/` (`sigma-2d/`, `force-graph-3d/`) is deliberately archived and
was not counted as dead code. No live code imports from it: grep over
`web/src`, `web/tests`, `vite.config.ts`, `tsconfig.json`, `package.json` and
`index.html` finds nothing; `eslint.config.js` only ignores it, and
`tsconfig.json` includes `src` alone.

## Golden rules, checked in code

| Rule | Result |
|---|---|
| Stages communicate only through files | holds — every rule reads and writes declared files; the one thing a rule still reads undeclared is the address in `download_toc` (B-14) |
| Every node and edge carries `jurisdiction`; no hardcoded `DE-BUND` in shared code | nodes yes (lowercase), edges no (D-03). `src/` takes the jurisdiction as a parameter everywhere; hardcoded are `JUR` in the Snakefile (T-04), the scheme `"FNA"` in `graph_builder.py:62` and `color_builder.py:268`, and in the frontend the default `'de-bund'` in `data.ts:3` and the FNA group names in `main.ts:10-20` |
| References go through `src/ref_matcher.py`, no second extraction path | holds — the only other regexes strip tags (`classifier.py`, `text_renderer.py`) or parse FNA codes |
| Law texts go through `src/text_renderer.py`; no source markup passed through | holds — read in full; every text node is escaped, tags and attributes come from fixed tables, `colspan` / `rowspan` are built from integers. A sample of 400 committed text files contains only `p, div, dl, dt, dd, table, thead, tbody, tr, th, td, b, i, u, sup, sub, small, span, br, pre` with `class`, `colspan`, `rowspan` |
| Stages are deterministic, seeds from config | holds by reading: sorted outputs in 02 and 06, sorted graph construction, fixed summation order in the relaxations, stable sort in `text_votes`. Not re-measured (no run here) |
| Every rule lists the `src` modules it imports | holds — `tests/test_rule_code_inputs.py`, 16 rules |
| One renderer; transient state through attributes and uniforms; no frames at rest | holds by reading: one `WebGLRenderer`, looks never rebuild geometry for selection, year or sliders; the frame loop returns before drawing unless `dirty` |
| A look places laws only through `place()` / `placeAt()` | holds for all four look files (grep for `modelViewMatrix`: every use takes `place()` or `placeAt(…)`); `cloud/placement.ts` mirrors `placeAt` and `drift` term by term |
| The frontend does not recompute colour logic | holds for the classic look. Myzel (`pigment`, `myzel.ts:607-631`) and Mikroskop (`stainOf`, `mikroskop.ts:38-53`) derive their own tones from the node's `color`, and Mikroskop picks a cell shape from `classification.main_group` — a restyling per look, not a second colour rule |
| `innerHTML` only for the pipeline's `html` | holds — one use, `reader.ts:178` |
| Unresolved references degrade gracefully | holds — edges with an unknown end are skipped (`spores.ts:64`); a law without a text file shows "Für dieses Gesetz liegt kein Text vor." |

## Public repo: secrets, personal data, third-party hosts

- No secrets, tokens or keys in the tree (pattern search over all tracked
  files except the lockfiles and `/data`), and none in the diffs of the 80
  commits this clone holds (it is shallow; it reaches back to 2026-05-30).
- Personal data: the commit metadata (B-12); a local Windows path with the
  account name in `docs/PROGRESS.md:47` (gone with this session's update,
  D-20); the GitHub handle in the README; the first name in docs and ADRs.
- `/web` fetches nothing from third-party hosts at runtime: the only requests
  are `/data/<jurisdiction>/nodes.json`, `/data/_global/edges.json`,
  `/data/_global/meta-taxonomy.json` and, on "Text lesen",
  `/data/<jurisdiction>/laws/<slug>.json` (`web/src/data.ts`), plus the page's
  own look chunks. Fonts are system fonts. The one outside address is the link
  "Original ↗" to the law's page on gesetze-im-internet.de, opened by the user
  with `rel="noopener"`.

## Observations outside this branch (recorded, nothing touched)

- **`stufe5-time-slider`** (6 commits ahead of `main`, last commit 2026-06-04)
  overlaps with this branch and would not merge after it: it changes
  `gii_parser.py`, `classifier.py`, `graph_builder.py`, `law_serializer.py`,
  `web/src/main.ts`, `ui.ts`, `style.css`, `CLAUDE.md`, `ARCHITECTURE.md`,
  `ROADMAP.md` and `PROGRESS.md`, and it adds ADRs numbered **011–015**
  (`011-repealed-at-extraction.md` … `015-saturn-ring-unclassified.md`) — the
  same numbers this branch uses for different decisions. Its frontend files
  are the ones this branch archived.
- **`main`** received seven commits this morning (its own audit). Four of them
  change files this branch also has; the same changes were made here with the
  same text (B-03, B-08, D-01, D-02, D-13), so they do not conflict.
  `git merge-tree --write-tree` of this branch (at `eeead82`) against `main`
  (at `854e387`) exits 0 with no conflict, as it did for `a9c83c0`; in the
  resulting tree those files are this branch's versions, each hunk once.
  Nothing was merged.

## Not checked / limits

- Anything that needs the network sources (gesetze-im-internet.de,
  recht.bund.de, Hugging Face): the download stages, the embedding, the full
  layout run, whether newer FNA PDFs exist (T-08), and the real link format in
  `gii-toc.xml`. The audit of `main` suspected plain `http://` links there
  (its B-16); the evidence was a spike script that this branch deleted, so the
  lead could be neither confirmed nor dropped. `toc_parser.py` takes the link's
  scheme as it comes.
- No pipeline rule was executed. Findings about rules rest on reading them, on
  the dry run, and on small stand-alone workflows (B-04).
- Why the workflow runs failed (B-01): the logs have expired.
- Rendering. The smoke test proves that every look compiles and draws without
  a console error in headless Chrome; it says nothing about how a look looks.
  The GLSL of Myzel, Mikroskop and Gewebe (about 1,500 lines) was read for
  placement and structure, not judged. Nothing ran on a phone, in Firefox or
  in Safari.
- B-11 and B-13's second half are read from the code, not reproduced.
- Git history older than 2026-05-30 (shallow clone).
- Deployment: no deploy configuration in the repo and no homepage set on
  GitHub.

## Decisions (2026-12-23)

Tobi decided these findings on 2026-12-23. A finding listed here is ready to be implemented; its row above keeps the question it answered.

| ID | Decision |
|---|---|
| D-03 | Align the docs: lowercase `de-bund` stays, edges carry no field, the id prefix is enough. |
| D-04 | Add an MIT `LICENSE`, copyright holder "Pr0degie", year 2026. |
| D-05 | Correct the text; follows B-02. |
| D-07 | Say in the README and the diagram that the refresh is switched off. |
| B-02 | Keep the map as it is and correct the docs. |
| B-05 | A copy step in the build. |
| B-06 | Build stage 17 and make `bundle` depend on it, with thresholds adapted to today's data. |
| B-07 | Bump vite and vitest (major versions) and refresh `uv.lock`. |
| B-11 | Keep the stored look and show a message. |
| B-12 | Leave the history as it is. |
| B-14 | Include it at the next deliberate full download. |
| T-02 | Keep writing the `.html` files and `norm_id`; the time axis will build on them. |
| T-05 | Keep building `search-index.json`. |
| T-09 | Put the real URL there: `github.com/Pr0degie/openparagraph`. |
| T-10 | The docs say "3.12 or newer". |
| T-12 | Delete `clone_history`; `bundle` and `validate` stay as placeholders. |
| T-15 | The repo is opened neither from WSL nor in the dev container; remove the polling. |
| T-19 | Yes: the pipeline writes a slim edge file for the frontend next to the full one. |
| T-20 | Not used by hand any more; remove `matplotlib`. |

## Decisions after the home round (2026-12-23, evening)

The round on Tobi's machine closed most of this file and raised new questions. Tobi answered them the same evening. "To do" means decided and not yet implemented.

| Topic | Decision | State |
|---|---|---|
| The recomputed `/data` (after B-13 and T-08) | Look at the new map in the browser first, then commit or discard. Nothing is committed unseen. | Open, with Tobi. Needs `pnpm install`, which works from 2026-12-24 04:28. |
