# Stage 14 — the text of every law, rendered for the reader in the frontend.
# Input:  build/laws_parsed/         ({slug}.json per law, from Stage 04)
# Output: data/<jur>/laws/{slug}.json  {jurisdiction, slug, source, norms: [...]}
#
# One file per law: the frontend fetches it when a law is opened, never all of
# them. The norm text in laws_parsed is GII's own markup; src/text_renderer.py
# turns it into plain HTML (ADR 015). About 200 MB in total, 6 KB at the median.
#
# This is the current text only. Versions and diffs (ARCHITECTURE.md §5) are
# planned to sit next to these files (ROADMAP, "Later").

rule render_texts:
    input:
        laws="build/laws_parsed",
        code=code("text_renderer"),
    output: directory(f"{DATA}/{JUR}/laws")
    threads: 8
    run:
        import logging
        import sys
        from pathlib import Path

        sys.path.insert(0, str(Path(workflow.snakefile).parent))
        from src.text_renderer import render_law_files

        _log = logging.getLogger("stage14")

        json_files = sorted(Path(input.laws).glob("*.json"), key=lambda p: p.name)
        failed = render_law_files(
            json_files,
            Path(output[0]),
            config["jurisdiction"],
            url_pattern=config["sources"].get("law_page"),
            workers=threads,
        )
        for name, error in failed:
            _log.warning("no text for %s: %s", name, error)
        _log.info("render_texts complete: %d laws, %d failed", len(json_files), len(failed))
