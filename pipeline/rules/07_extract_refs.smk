# Stage 07 — find cross-law references in every parsed law (ADR 011).
# Input:  build/laws_parsed/     ({slug}.json per law, from Stage 04)
#         build/slug_table.json  (jurabk + langue per slug, Stage 02)
#         build/toc.json         (common law titles, Stage 01)
# Output: build/refs_raw.json    (one record per source → target pair)
#
# The matcher looks up known law names in the text (src/ref_matcher.py). It is
# plain dictionary matching, about 40 s for the whole corpus on one core. The
# laws are independent of each other, so they are spread over worker
# processes; the records come back in file order either way.

rule extract_refs:
    input:
        laws="build/laws_parsed",
        slug_table="build/slug_table.json",
        toc="build/toc.json",
        code=code("ref_matcher", "graph_builder"),
    output: "build/refs_raw.json"
    threads: 8
    run:
        import json
        import logging
        import sys
        from pathlib import Path

        sys.path.insert(0, str(Path(workflow.snakefile).parent))
        from src.ref_matcher import build_index, laws_for_index, match_law_files

        _log = logging.getLogger("stage07")

        slug_table = json.loads(Path(input.slug_table).read_text(encoding="utf-8"))
        toc = json.loads(Path(input.toc).read_text(encoding="utf-8"))
        index = build_index(laws_for_index(slug_table, toc))
        _log.info(
            "matcher index: %d keys (%d ambiguous names dropped)",
            index.key_count, index.ambiguous,
        )

        json_files = sorted(Path(input.laws).glob("*.json"), key=lambda p: p.name)
        all_refs, unreadable = match_law_files(json_files, index, workers=threads)
        for name, error in unreadable:
            _log.warning("unreadable %s: %s — skipped", name, error)

        _log.info("extract_refs complete: %d pairs from %d laws", len(all_refs), len(json_files))
        Path(output[0]).write_text(json.dumps(all_refs, ensure_ascii=False), encoding="utf-8")
