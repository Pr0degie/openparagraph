# CLAUDE.md

Instructions for Claude Code working in this repository. Read this first, every
session.

## Session ritual

This project lives over many sessions across different models and effort
levels. To survive context clears and model switches, state lives on disk:

**At the start of every session, read in this order:**
1. This file (`CLAUDE.md`) — conventions
2. `docs/PROGRESS.md` — where we are, what's next
3. The highest-numbered file in `docs/decisions/` — most recent decision

Then state in two or three sentences: where we are, what we're about to do.
Don't start touching files until that handshake is done.

**Other documents — read on demand, NOT every session:**

| File | When to read |
|---|---|
| `docs/VISION.md` | When a task touches what the product should be or feel like, or before proposing a new feature. Holds Tobi's original idea and the product decisions. |
| `ARCHITECTURE.md` | Only when the task touches design. Skim the relevant section; don't re-read top to bottom. |
| `ROADMAP.md` | When transitioning into a new stage, or when the user asks "what's the goal of Stufe X?" |
| Older ADRs in `docs/decisions/` | When working in the area they cover (e.g. reading `003-reference-resolver.md` before touching reference resolution) |
| `README.md` | Almost never — it's for external readers, not internal work. Read only if you're about to change it. |

Eagerly loading everything fills the context window before useful work starts.
Be selective.

**At the end of every working session (before the user clears context or
switches model), without being asked:**
1. Update `docs/PROGRESS.md`. It is read at the start of every session, so it
   stays under ~80 lines:
   - `## Current stage` if it changed — what holds now, not how we got there
   - `## Last session` — what we actually did. **Replace** the previous entry,
     never add a second one; the history is `git log`
   - `## Next concrete step` — the specific next action, not a vague goal
   - `## Open questions / parked thoughts` — anything that came up but isn't
     worth acting on yet; delete entries that are done or no longer true

   Measurements, reasons and findings that should outlast the session go into
   the matching ADR, not into PROGRESS.
2. If a non-trivial decision was made (real trade-off, alternatives weighed),
   create the next-numbered ADR in `docs/decisions/` using the format in that
   folder's README.

If the user types `wrap up` or `update progress`, treat that as an explicit
trigger for the end-of-session step. If a session is ending and you weren't
explicitly told, do it anyway — silence here is the failure mode that breaks
continuity across sessions.

## What this project is

openparagraph: a static, two-part system. A **Python/Snakemake pipeline**
(`/pipeline`) turns official German law data into static JSON; a **TypeScript +
Three.js frontend** (`/web`) renders it. No server, no DB, no Docker in
production. Full design in `ARCHITECTURE.md`; plan in `ROADMAP.md`. **If a design
decision is unclear, ARCHITECTURE.md wins — and if you change a decision, update
ARCHITECTURE.md in the same change.**

## Golden rules

1. **Read before write.** `grep`/read the relevant module before editing. This
   repo favors a grep-first workflow to keep context lean.
2. **Respect the stage boundaries.** The pipeline is a Snakemake DAG. A change to
   one stage should not silently couple to another. Stages communicate only
   through files in `/data` (or stage-local temp dirs).
3. **Jurisdiction-aware always.** Every node carries a `jurisdiction` field
   (lowercase: `de-bund`) even though only `de-bund` is emitted so far. Edges have
   no such field: the prefix of their node ids (`de-bund/BGB`) says it. Never
   hardcode `de-bund` assumptions into shared code — go through the meta-taxonomy
   layer.
4. **Don't promise pre-2021 diffs.** Fine-grained version history starts ~April
   2021. The macro time slider (node birth) uses `ausfertigung-datum` and
   does cover full history; keep these two layers distinct.
5. **No new heavy dependencies without a note.** If you add one, justify it in the
   PR description and in ARCHITECTURE.md §4.

## Repo layout

```
/pipeline   Python + Snakemake. Stages 01–17 (see ARCHITECTURE.md §9).
/web        Vite + TS + Three.js frontend (spore cloud, ADR 012).
/data       Generated artifacts. NOT hand-edited. Output of the pipeline.
/docs       ADRs, progress, vision.
```

## Pipeline conventions (`/pipeline`)

- Python 3.12 or newer, managed with **uv**. Don't use `pip` directly; use `uv add`.
- Each Snakemake rule = one stage, in a file named `rules/NN_verb.smk` (e.g.
  `rules/12_layout.smk`); the rule itself is named `verb` (`layout`), because a
  Snakemake rule name cannot start with a digit.
- Stages must be **idempotent** and **deterministic** (fixed random seeds; the
  layout seed lives in config so re-runs reproduce coordinates).
- Use **lxml** for XML. The GII source XML is dirty (style markup, not pure
  semantics) — handle malformed input gracefully, log, continue.
- References: go through `src/ref_matcher.py` (ADR 011) — it looks up the known
  law names and abbreviations in the text. Do not add a second extraction path
  and do not bring back `legal-reference-extraction`.
- Law texts for the reader: go through `src/text_renderer.py` (ADR 015). It
  builds HTML from a fixed list of tags and escapes all text — never pass source
  markup through, the frontend inserts the result as markup.
- Heavy stages (download, embed, layout) must cache so editing a downstream stage
  doesn't re-run them. Trust Snakemake's input/output declarations to do this.
- Every rule lists the `src` modules it imports as inputs: `code=code("ref_matcher")`
  (helper in the Snakefile; include what those modules import from `src`).
  Snakemake does not see changes to imported modules otherwise, and a fix in
  `src/` would leave all outputs "up to date". Keep the list in step with the
  imports when you touch a rule. The same goes for config values: read them
  under `params:`, not in `run:`, or a changed value re-runs nothing.
  `tests/test_rule_code_inputs.py` checks both.

## Frontend conventions (`/web`)

- TypeScript, **pnpm**, Vite. Strict mode on.
- **One renderer: the spore cloud** (ADR 012; `web/src/cloud.ts` conducts, its
  parts — data arrays, CPU placement, labels, picking — live in
  `web/src/cloud/`) — plain Three.js, one WebGL renderer, one camera. The
  2D / 2.5D / 3D views are camera presets plus a depth uniform, never a second
  renderer. Transient visual state (selection, year filter, the sliders in
  `web/src/tuning.ts`) goes through attributes and uniforms — never rebuild
  geometry for it. Motion is a cheap drift in the vertex shader, not a physics
  simulation; when motion is off the page must not render frames at rest.
  Older renderers are archived under `web/archive/`.
- **Looks** (ADR 017; `web/src/looks/`, contract in `look.ts`): what a law and
  a reference are drawn as. One look is active and draws the frame; it owns
  its geometry, materials and passes. The classic look (`classic.ts`, shaders
  in `web/src/shaders.ts`) is every law a point in one `THREE.Points` and
  every reference a quad in one `THREE.Mesh`; Myzel, Mikroskop and Gewebe are
  loaded on first use. A look places laws only through `place()` / `placeAt()`
  from `COMMON` in `shaders.ts` — labels, picking and the text window mirror
  it on the CPU (`cloud/placement.ts`) — and takes selection, year and sliders
  from the shared uniforms and the `dim` / `lit` arrays. Anything every look
  needs goes into `cloud.ts`, not into one look.
- **Law text** (`web/src/reader.ts`, ADR 015): one static file per law, fetched
  when the user opens it — never preload texts. The window is plain DOM placed
  from `Cloud.onAnchor`; `innerHTML` is allowed there only for the pipeline's
  rendered `html`.
- **No `localStorage`/`sessionStorage`** assumptions for core data; the data is
  fetched static JSON. (Browser storage is fine for user prefs like theme.)
- Keep all colors and sizing driven by the data (`color`, `size` on nodes) — the
  frontend does not recompute the color logic; that's the pipeline's job.
- Clickable references resolve through `reference-resolver.json`. If a ref doesn't
  resolve (e.g. a future EU target), degrade gracefully — no crash, no dead link.

## Testing

- Pipeline: pytest. Every parser/normalizer stage gets unit tests with real (small)
  fixture XML snippets committed under `pipeline/tests/fixtures/`.
- The `17_validate` stage is the integration gate (ADR 019): node/edge counts in
  range, no dangling resolver entries, schema valid. `bundle` depends on it. Its
  limits live in `config.yaml` under `validation`; a new field on a node or an
  edge must be added to `src/validator.py`. After a failed run the files under
  `/data` are already written — do not commit them.
- Frontend: keep it light — `pnpm build` (type-check; copies `/data` into
  `dist`), `pnpm lint`, and `pnpm test`: a few unit tests (data loading, the
  copy of `/data`) and one smoke test (`web/tests/smoke.test.ts`) that opens the page
  in a real, already installed browser (Chrome or Edge), uses every control
  once and fails on any console error. Shader mistakes only show up there —
  type-check and build cannot see GLSL. Run it after touching `shaders.ts` or
  a look.

## CI / data

- **No checks run on PRs yet** — run pytest, `ruff check .` and the `pnpm`
  checks locally. When PR CI comes (ROADMAP, Stufe 7): lint + type-check + tests
  on a **sample** corpus (not all 6000 laws), never the full build.
- The full data build is meant to run on a **scheduled** action (weekly,
  `.github/workflows/data-refresh.yml`) and commit `/data`. It does not run at
  present: GitHub disabled the workflow on 2026-09-14 after failed runs
  (`docs/audit-2026-12-23-branch.md`, B-01), so `/data` comes from local runs.
  The frontend redeploy it is meant to trigger needs a host; none is set up yet.

## When stuck on data reality

The source data lies about its own cleanliness. Before assuming a field exists,
check a real example:
- `gii-toc.xml` lists every law's `xml.zip`.
- A law's metadata block has `jurabk`, `amtabk`, `ausfertigung-datum`, `langue`.
- FNA codes are **not** reliably in that XML — they come from the FNA source
  (see ADR 002).

## Style

- Commit messages: imperative, scoped (`pipeline(layout): tune FA2 gravity`).
- Keep functions small; prefer pure functions in the pipeline so stages stay testable.
- Comments explain *why*, not *what*.
