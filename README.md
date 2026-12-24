# openparagraph

**German federal law as a living spore cloud.** Every federal law is a point of
light, every statutory cross-reference a connection; related laws cluster on
their own, colored by legal domain. Fly through it, tap a law, read its text.

> Status: **in development** — pipeline, the 3D spore cloud and reading a law's text work; clickable references are next. See [ROADMAP.md](./ROADMAP.md).

---

## Why

German federal law is freely available at gesetze-im-internet.de — but only as
~6,000 separate documents in their current form. You cannot *see* the structure:
which laws lean on which, where the dense clusters of civil or tax law are, how
the body of law has grown over the decades. openparagraph turns that invisible
structure into a map you can explore.

## What it does

- **Spore cloud.** A 3D WebGL cloud of all ~6,100 federal laws that drifts on
  its own. Laws that reference each other pull together; nine legal domains give
  nine colors; the more a law is cited, the larger it grows. Also as a flat map.
- **Tap a law.** Its connections light up, a card names the laws it cites and
  those citing it, and the law's full text opens beside it.
  (Clickable `§`-references in the text are next.)
- **Watch it grow.** A slider replays the corpus from 1870 to today, law by law
  as each was enacted.
- **Search.** Find a law by abbreviation or title and fly to it.

## How it works

A Python [Snakemake](https://snakemake.github.io/) pipeline pulls the official
XML from gesetze-im-internet.de, finds cross-references by matching the names of all known laws in the text,
classifies laws by their Fundstellennachweis A (FNA) domain, computes a
ForceAtlas2 layout, and emits static JSON. A Vite + TypeScript + Three.js
frontend renders it as a 3D spore cloud. No server, no database — just static
files. A scheduled GitHub Action to refresh them weekly exists but is switched
off at present; the data comes from local pipeline runs.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full design.

## Tech stack

| | |
|---|---|
| Pipeline | Python 3.12 or newer, Snakemake, lxml, sentence-transformers, fa2_modified |
| References | own dictionary matcher (`pipeline/src/ref_matcher.py`) |
| Frontend | TypeScript, Vite, Three.js (custom point shaders) |
| Hosting | Static (Vercel / Netlify / GH Pages) + GitHub Actions cron (switched off at present) |

## Data sources

All inputs are official works free of copyright (`Gesetze sind amtliche Werke`):

- [gesetze-im-internet.de](https://www.gesetze-im-internet.de/gii-toc.xml) — current law XML
- [Fundstellennachweis A](https://www.recht.bund.de/) — legal-domain taxonomy

## Quick start

```bash
# Pipeline (Python, via uv)
cd pipeline
uv sync
uv run snakemake --cores all bundle   # builds /data from scratch

# Frontend (Node 22.12 or newer, via pnpm)
cd ../web
pnpm install
pnpm dev                         # http://localhost:5173
```

Or open the repo in the provided **dev container** for a one-click environment.

## Roadmap (short version)

- **Now** — finish the core (phone, clickable references), then a living cloud
  (drag a spore, its neighbours respond), then go live.
- **Later** — law versions with paragraph diffs (from ~2021), Landesrecht,
  EU law, bills in progress (DIP), DE/EN interface.

Full detail in [ROADMAP.md](./ROADMAP.md).

## Contributing

Contributions welcome. The data is public and the build is reproducible — clone,
run the pipeline, and you have the whole corpus locally. See ARCHITECTURE.md for
how the pieces fit, then open an issue before large changes.

## License

[MIT](./LICENSE). The underlying legal texts are official works not subject to
copyright.

---

*Built by [@Pr0degie](https://github.com/Pr0degie).*
