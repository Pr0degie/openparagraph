# 002 — FNA acquisition: BMJ PDF primary, buzer secondary

**Status:** accepted — the PDF path is built, buzer enrichment is not (addendum)
**Date:** 2026-05-30
**Spike:** Spike B (notes and prototype scripts removed 2026-12-11; in git history)

## Context

The FNA Sachgebiet code (→ one of 9 main groups → base hue) is not in the
per-law GII XML (confirmed: the "fna" strings in BGB.xml are false positives
like "Au**fna**hme"; FNA codes only appear as in-text citations). It must come
from an external source. ARCHITECTURE.md had *assumed* buzer.de scrape primary
with the BMJ PDF as fallback. Spike B tested both against the live 6 123-law
corpus to resolve this — the single most strategic decision in the project.

## Decision

**Reverse the assumption: the BMJ annual FNA PDF is the PRIMARY source; buzer.de
is best-effort enrichment only.**

- Stage 05 parses `recht.bund.de/.../FNA_<year>.pdf` (column-aware extraction).
- buzer is used opportunistically for laws the PDF misses and for laws newer than
  the latest annual edition — but never as a hard dependency.
- Laws with no FNA code from either source fall through to the existing
  embedding-gravitation rule (ARCHITECTURE §6).

## Alternatives considered

- **buzer.de scrape as primary** — rejected. The data is *cleaner* (each leaf
  page gives the exact code per law in `<td class="fnal">`), and robots.txt
  permits `/fna/`. But it runs an aggressive behavioural anti-bot: a normal
  crawl trips a firewall block (connection refused → persistent HTTP 403
  "use gateway to start") that does not clear within ~45 min and is *renewed* by
  further probing. Unacceptable for an unattended weekly CI build.
- **PDF only, no buzer** — viable but leaves coverage on the table for recent
  laws (the PDF is annual/stale) and for the parser's misses. Keep buzer as a
  gentle top-up.
- **Skip FNA, use embeddings as the primary colour signal** (the ROADMAP
  fallback) — not needed. The PDF gives a usable ~54 % baseline today and is
  authoritative, so FNA stays the primary signal as designed.

## Consequences

- New dependency **`pdfplumber`** (pulls `pdfminer.six`) — justified here and
  added to `pyproject.toml`. `pypdf` was rejected: it drops one of the two
  columns. `beautifulsoup4` stays, now for the secondary buzer path
  (removed 2026-12-11 with the unused buzer prototype; re-add when buzer
  enrichment is actually built).
- Coverage is **join-key limited, not content-limited.** A spike-level parser
  with exact title + abbr join reaches **53.5 % (3 279 / 6 124)**. The PDF holds
  3 789 coded entries (ceiling 61.9 % for 1:1 join), but ~60 % of the unmatched
  laws' titles *do* appear in the PDF text — recoverable in Stage 05/06 with
  fuzzy/token matching and better entry segmentation (target ~75–80 %).
- The real join key in the pipeline is **FNA abbreviation ↔ GII `jurabk`** plus
  **fuzzy title** — not the GII slug and not exact title alone (GII and FNA word
  titles differently, e.g. GII "Erste Verordnung zur Durchführung des BImSchG"
  vs FNA's proper name "1. BImSchV").
- The PDF front matter also yields the **code → Sachgebiet-name taxonomy tree**
  for free — useful for labelling the 9 groups and sub-clusters later.
- ARCHITECTURE.md §2.3, stage 05, and the risk table updated to match.
- PDF parsing lessons, now in `pipeline/src/fna_parser.py`: crop each page into
  its two halves and read left-then-right (`pdfplumber` alone interleaves the
  columns); the code regex must allow 1–4 digit prefixes (`\d{3,4}` silently
  dropped all of main group 5, e.g. `51-1`); anchor a title's end on a
  *numeric* `vom DD.MM.YYYY` (a spelled-out month belongs to a treaty title);
  one aggressive normalization (drop `(abbr)`, accents, non-alphanumerics)
  absorbs hyphenation, lost spaces and the "V ertrag" glyph artifact.
- This ADR is the committed record; the spike notes and scripts were removed
  on 2026-12-11 (git history has them).

## Addendum 2026-12-11 — what is built

- Built: the PDF path. Reading the PDF is its own rule (`parse_fna_pdf`,
  ADR 013); `scrape_fna` joins the entries to the laws.
- Coverage on the current corpus is **53.6 % (3 301 / 6 153)** — still the
  spike level. The join is exact: normalized `langue`, TOC title, `jurabk`,
  slug. The fuzzy/token matching that was to lift it to ~75–80 % was never
  built, and the join does not use `kurzue` or `amtabk` yet.
- Not built: buzer enrichment (no code left) and the Sachgebiet-name tree from
  the PDF front matter.
- The 2 852 laws without a code take the embedding rule (ARCHITECTURE §6), as
  decided.

## Addendum 2026-12-23 — FNA 2025

- `fna_pdf_year` goes from 2023 to 2025 (audit T-08). Coverage rises from
  3 301 to **3 450 of 6 153 (56.1 %)**: 149 laws get a code, none loses one, 21
  get a different code (mostly recast laws that had matched their predecessor's
  entry), none changes its main group.
- The newer edition broke two assumptions of the parser. It opens with an
  overview of the subject areas under codes that laws also have ("611-1
  Einkommensteuer"), and the first entry per code won — EStG and other tax laws
  would have lost theirs. Now the first entry with a citation wins. And the running header
  and the page number were read into titles that run over a page or column
  break; the crop now leaves both out. With the 2023 edition the two changes
  alone give 13 more laws a code.
- 2 703 laws remain without a code. The fuzzy matching is still not built.
- Check this comparison at every new edition: laws that lose a code point to a
  changed layout, not to repealed laws.
