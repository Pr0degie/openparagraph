# Stage 08 — turn matched references into graph edges + frontend resolver.
# Input:  build/refs_raw.json     (source → target pairs, Stage 07)
#         build/slug_table.json   (jurabk per slug, Stage 02)
# Output: build/edges_structural.json          (deduplicated explicit edges)
#         data/_global/reference-resolver.json  (matched text → node_id map)
#
# Stage 07 already knows the target law of every match (ADR 011), so nothing is
# "resolved" here any more: this stage only maps slugs to node ids.

rule resolve_refs:
    input:
        refs="build/refs_raw.json",
        slug_table="build/slug_table.json",
        code=code("ref_matcher", "graph_builder"),
    output:
        edges_struct="build/edges_structural.json",
        resolver=f"{DATA}/_global/reference-resolver.json",
    params:
        jurisdiction=config["jurisdiction"],
    run:
        import json
        import logging
        import sys
        from pathlib import Path

        sys.path.insert(0, str(Path(workflow.snakefile).parent))
        from src.ref_matcher import build_edges_and_resolver

        _log = logging.getLogger("stage08")

        refs = json.loads(Path(input.refs).read_text(encoding="utf-8"))
        slug_table = json.loads(Path(input.slug_table).read_text(encoding="utf-8"))

        edges, resolver, stats = build_edges_and_resolver(
            refs, slug_table, params.jurisdiction
        )
        _log.info(
            "%d edges from %d mentions; %d citing laws, %d cited laws; %d resolver entries",
            stats["unique_edges"], stats["mentions"],
            stats["sources"], stats["targets"], stats["resolver_entries"],
        )

        Path(output.edges_struct).write_text(
            json.dumps(edges, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
        resolver_path = Path(output.resolver)
        resolver_path.parent.mkdir(parents=True, exist_ok=True)
        resolver_path.write_text(
            json.dumps(resolver, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
