# Roadmap

What's left between today and a public openparagraph, and what comes after.
Rewritten 2026-12-11 to follow `docs/VISION.md`: the core is the living spore
cloud; the "git for law" (versions, diffs) is an add-on that must not hurt it.
If this file and the vision disagree, the vision wins — fix this file.

Order (Tobi, 2026-12-11): **finish the cloud first, then go live.**

Legend: 🐍 pipeline · 🎨 frontend · 🚀 ops

---

## Done — Stufe 0–4

- **Stufe 0 — Foundation & spikes:** scaffold, CI; data shape (ADR 001), FNA from
  the BMJ PDF (ADR 002), reference extraction (later replaced, ADR 011).
- **Stufe 1 — Pipeline backbone:** every law a node, every reference an edge
  (stages 01–02, 04–08, 11; 03 is not built, 17 is still a stub).
- **Stufe 2 — Layout & color:** embeddings, orphan neighbours, FA2 + depth
  layout, 9 FNA colours with neighbour blending (stages 09–13).
- **Stufe 3/4 — Frontend & interaction:** the spore cloud (ADR 012) with fly-in,
  drift (resting on slow devices), tap → connections + info card, search,
  legend, the "Wachsen" year slider, look sliders, 2D / 2.5D / 3D as camera presets, law text in a window
  next to the light (ADR 015).

Details and dates: the ADRs and `git log`.

---

## Stufe 5 — Core complete

**Goal: everything the vision lists under "Antippen" works, on desktop and phone.**

- 🎨 Phone check on a real device: smooth with the quad edges? Layout of info
  card and text sheet? Fix what's off.
- 🎨 Text window: Tobi's verdict, then adjust (size, offset of the light).
- 🐍🎨 Clickable references in the law text: the pipeline marks references in
  the rendered `html`, the frontend flies to the target and opens it.
  Unresolved references stay plain text (no dead link).

**Done when:** on a phone, you can tap a law, read it, tap a cited law in the
text and land on it.

---

## Stufe 6 — Living cloud

**Goal: the cloud feels alive, not just drifting — the "spores attract each
other" part of the original idea.**

- 🎨 Local physics: drag a spore, its neighbours respond and settle back. Only
  the touched neighbourhood simulates; the rest keeps the cheap shader drift
  (ADR 012 — full live physics for 6k spores is out of reach on a CPU).
- 🎨 Performance tiers for the physics: drift already has them (motion "auto"
  measures the frame rate after the fly-in and rests on slow devices); local
  physics must respect the same verdict.
- 🎨 Organic spore look as an alternative to the light, built as variants and
  judged side by side.

**Done when:** Tobi has picked a look, dragging a spore feels right, and a
mid-range phone keeps a steady frame rate.

---

## Stufe 7 — Go live

**Goal: a stranger lands on the URL, gets it in 10 seconds, explores without
instructions.**

- 🚀 Merge `feat/spore-cloud` → `main` (only on Tobi's word); set up the host
  (Vercel). `pnpm build` puts `/data` into `dist`, so the host must build from a
  checkout that holds it and take ~6,000 files, ~200 MB.
- 🚀 Weekly data refresh (`.github/workflows/data-refresh.yml`): verify it still
  runs end to end on Linux after the Windows-era changes (GPU optional, law
  texts, runtime under the 6 h cap).
- 🐍 Build stage 17 `validate` (a stub today: counts in range, no dangling
  resolver entries, schema) and make the refresh depend on it, so it cannot
  commit broken data unattended.
- 🚀 Checks on pull requests: lint, type-check, tests on a small sample corpus.
- 🎨 Loading / error states, about page, first-visit hint; sensible default
  slider values in `web/src/tuning.ts`.
- 🚀 README with screenshots / a short clip, quick start.
- 🚀 Announce (portfolio, Show HN, r/de, Mastodon) — when and where, Tobi decides.

**Done when:** the public URL works on desktop and phone and the data refreshes
on its own.

---

## Later — no order, decide when Stufe 7 is out

- **Time axis with versions:** per-law version history and paragraph diffs
  from `kmein/gesetze` (fine-grained only from ~2021; the year slider already
  covers birth over the full history). Vision: "später vielleicht".
- **Breadth:** Landesrecht (16 states), EU law via EUR-Lex. The data model is
  already jurisdiction-aware.
- **DIP** (`api.dip.bundestag.de`): bills in progress.
- **DE/EN** interface.
- **Scale** past ~100k nodes: incremental pipeline, chunked data, GPU layout.

Open product questions live in `docs/VISION.md`.
