# Stage 02 — download every law's xml.zip, then index the headers.
#
# Two rules, because they change for different reasons:
#
#   download_laws     build/toc.json → build/laws_xml/   ({slug}.xml per law)
#   build_slug_table  build/laws_xml/ → build/slug_table.json
#                     {slug: {jurabk, amtabk, langue, kurzue, ausfertigung_datum}}
#
# Snakemake clears a directory() output before it re-runs the rule, so a re-run
# of the download always fetches all ~6000 laws again (that is also what keeps
# them fresh). While the table was written by the same rule, a change to the
# header parser cost a full download. Now it costs a few seconds.

rule download_laws:
    input:
        "build/toc.json",
        code=code("downloader"),
    output: directory("build/laws_xml")
    threads: 8
    run:
        import json
        import logging
        import sys
        import threading
        from concurrent.futures import ThreadPoolExecutor, as_completed
        from pathlib import Path

        import requests

        sys.path.insert(0, str(Path(workflow.snakefile).parent))
        from src.downloader import HEADERS, fetch_law_xml

        _log = logging.getLogger("stage02")
        toc: dict = json.loads(Path(input[0]).read_text(encoding="utf-8"))
        xml_dir = Path(output[0])
        xml_dir.mkdir(parents=True, exist_ok=True)

        # Per-thread HTTP session (requests.Session is not thread-safe for writes).
        _tls = threading.local()

        def _session() -> requests.Session:
            if not hasattr(_tls, "s"):
                _tls.s = requests.Session()
                _tls.s.headers.update(HEADERS)
            return _tls.s

        def fetch_one(item: tuple) -> bool:
            slug, info = item
            xml_bytes = fetch_law_xml(info["zip_url"], slug, _session())
            if xml_bytes is None:
                return False
            (xml_dir / f"{slug}.xml").write_bytes(xml_bytes)
            return True

        total = len(toc)
        done = fetched = 0
        with ThreadPoolExecutor(max_workers=threads) as pool:
            futs = {pool.submit(fetch_one, item): item[0] for item in toc.items()}
            for fut in as_completed(futs):
                try:
                    fetched += fut.result()
                except Exception as exc:
                    _log.warning("unhandled error for %s: %s", futs[fut], exc)
                done += 1
                if done % 500 == 0:
                    _log.info("processed %d / %d", done, total)

        _log.info("downloaded %d / %d laws", fetched, total)


rule build_slug_table:
    input:
        "build/laws_xml",
        code=code("gii_parser"),
    output: "build/slug_table.json"
    threads: 8
    run:
        import json
        import logging
        import sys
        from concurrent.futures import ThreadPoolExecutor
        from pathlib import Path

        sys.path.insert(0, str(Path(workflow.snakefile).parent))
        from src.gii_parser import parse_law

        _log = logging.getLogger("stage02")
        # by name, not by path: paths compare case-insensitively on Windows
        xml_files = sorted(Path(input[0]).glob("*.xml"), key=lambda p: p.name)

        def header(xml_path: Path):
            try:
                return parse_law(xml_path.read_bytes(), source=xml_path.stem)
            except Exception as exc:
                _log.warning("unreadable %s: %s — skipped", xml_path.name, exc)
                return None

        # Sorted in, sorted out: the table's key order does not depend on which
        # thread finishes first.
        with ThreadPoolExecutor(max_workers=threads) as pool:
            laws = list(pool.map(header, xml_files))

        slug_table: dict = {}
        for xml_path, law in zip(xml_files, laws):
            # Only laws with at least one identifying field.
            if law is not None and (law.jurabk or law.langue):
                slug_table[xml_path.stem] = {
                    "jurabk": law.jurabk,
                    "amtabk": law.amtabk,
                    "langue": law.langue,
                    "kurzue": law.kurzue,
                    "ausfertigung_datum": law.ausfertigung_datum,
                }

        _log.info("slug_table: %d / %d laws have jurabk or langue", len(slug_table), len(xml_files))
        Path(output[0]).write_text(
            json.dumps(slug_table, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
