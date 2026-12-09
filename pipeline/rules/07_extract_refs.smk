# Stage 07 — find cross-law references in every parsed law (ADR 011).
# Input:  build/laws_parsed/     ({slug}.json per law, from Stage 04)
#         build/slug_table.json  (jurabk + langue per slug, Stage 02)
#         build/toc.json         (common law titles, Stage 01)
# Output: build/refs_raw.json    (one record per source → target pair)
#
# The matcher looks up known law names in the text (src/ref_matcher.py). It is
# plain dictionary matching — the whole corpus takes well under a minute on one
# core, so there is no worker pool and nothing that can hang.

rule extract_refs:
    input:
        laws="build/laws_parsed",
        slug_table="build/slug_table.json",
        toc="build/toc.json",
        code=code("ref_matcher"),
    output: "build/refs_raw.json"
    run:
        import json
        import logging
        import sys
        from pathlib import Path

        sys.path.insert(0, str(Path(workflow.snakefile).parent))
        from src.ref_matcher import (
            build_index,
            extract_law_refs,
            laws_for_index,
            strip_tags,
        )

        _log = logging.getLogger("stage07")

        slug_table = json.loads(Path(input.slug_table).read_text(encoding="utf-8"))
        toc = json.loads(Path(input.toc).read_text(encoding="utf-8"))
        index = build_index(laws_for_index(slug_table, toc))
        _log.info(
            "matcher index: %d keys (%d ambiguous names dropped)",
            index.key_count, index.ambiguous,
        )

        json_files = sorted(Path(input.laws).glob("*.json"))
        all_refs: list[dict] = []
        for done, path in enumerate(json_files, start=1):
            try:
                law = json.loads(path.read_text(encoding="utf-8"))
            except Exception as exc:
                _log.warning("unreadable %s: %s — skipped", path.name, exc)
                continue
            texts = [strip_tags(n.get("text_xml") or "") for n in law.get("norms", [])]
            all_refs.extend(extract_law_refs(path.stem, texts, index))
            if done % 1000 == 0:
                _log.info("processed %d / %d (%d pairs so far)", done, len(json_files), len(all_refs))

        _log.info("extract_refs complete: %d pairs from %d laws", len(all_refs), len(json_files))
        Path(output[0]).write_text(json.dumps(all_refs, ensure_ascii=False), encoding="utf-8")
