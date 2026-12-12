# Stage 05 — FNA codes for the laws.
#
#   parse_fna_pdf  BMJ's FNA PDF → build/fna_pdf_entries.json      (~100 s)
#   scrape_fna     entries + toc + slug table → build/fna_map.json  {slug: fna_code}
#
# The PDF changes once a year, so reading it is a rule of its own: it depends
# on the PDF and the parser only, runs next to the law download on a full
# build, and is not repeated when the slug table changes. As a second output
# of scrape_fna the entries file was meant to be a cache, but Snakemake removes
# a rule's outputs before it runs — the PDF was parsed every single time.
#
# The PDF itself is downloaded once to build/FNA_{year}.pdf and kept.

rule parse_fna_pdf:
    input: code=code("fna_parser")
    output: "build/fna_pdf_entries.json"
    params:
        year=config["sources"]["fna_pdf_year"],   # a new year re-runs the rule
    run:
        import json
        import logging
        import sys
        from pathlib import Path

        sys.path.insert(0, str(Path(workflow.snakefile).parent))
        from src.fna_parser import download_fna_pdf, extract_entries_from_pdf

        _log = logging.getLogger("stage05")
        pdf_url = (
            "https://www.recht.bund.de/shareddocs/downloads/de/fundstellennachweise/"
            f"fna/FNA_{params.year}.pdf?__blob=publicationFile&v=3"
        )
        pdf_path = Path("build") / f"FNA_{params.year}.pdf"
        download_fna_pdf(pdf_url, pdf_path)

        entries = extract_entries_from_pdf(pdf_path)
        _log.info("%d FNA-coded entries read from %s", len(entries), pdf_path)
        Path(output[0]).write_text(json.dumps(entries, ensure_ascii=False), encoding="utf-8")


rule scrape_fna:
    input:
        toc="build/toc.json",
        slug_table="build/slug_table.json",
        entries="build/fna_pdf_entries.json",
        code=code("fna_parser"),
    output:
        fna_map="build/fna_map.json",
    run:
        import json
        import logging
        import sys
        from pathlib import Path

        sys.path.insert(0, str(Path(workflow.snakefile).parent))
        from src.fna_parser import build_join_maps, join_fna

        _log = logging.getLogger("stage05")

        entries = json.loads(Path(input.entries).read_text(encoding="utf-8"))
        by_title, by_abbr = build_join_maps(entries)
        _log.info("Join maps: by_title=%d  by_abbr=%d", len(by_title), len(by_abbr))

        toc = json.loads(Path(input.toc).read_text(encoding="utf-8"))
        slug_table = json.loads(Path(input.slug_table).read_text(encoding="utf-8"))

        fna_map = join_fna(slug_table, toc, by_title, by_abbr)

        Path(output.fna_map).write_text(
            json.dumps(fna_map, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
        _log.info("fna_map written: %d entries", len(fna_map))
