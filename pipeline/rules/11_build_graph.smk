# Stage 11 — Assemble graph nodes + union of hard + soft edges.
# Input:  build/laws_classified.json   (Stage 06)
#         build/edges_structural.json  (Stage 08 — explicit §-reference edges)
#         build/edges_soft.json        (Stage 10 — embedding neighbour edges)
# Output: build/graph_nodes.json       (for Stage 12 layout + Stage 13 color)
#         data/_global/edges.json      (union edge list for layout + color; the frontend
#                                       reads the slim one, below)

rule build_graph:
    input:
        classified="build/laws_classified.json",
        edges_struct="build/edges_structural.json",
        edges_soft="build/edges_soft.json",
        code=code("graph_builder"),
    output:
        nodes="build/graph_nodes.json",
        edges=f"{DATA}/_global/edges.json",
    params:
        jurisdiction=config["jurisdiction"],
    run:
        import json
        import logging
        import sys
        from pathlib import Path

        sys.path.insert(0, str(Path(workflow.snakefile).parent))
        from src.graph_builder import build_graph

        _log = logging.getLogger("stage11")

        classified  = json.loads(Path(input.classified).read_text(encoding="utf-8"))
        edges_hard  = json.loads(Path(input.edges_struct).read_text(encoding="utf-8"))
        edges_soft  = json.loads(Path(input.edges_soft).read_text(encoding="utf-8"))
        edges_raw   = edges_hard + edges_soft

        _log.info(
            "Loaded %d laws, %d hard edges, %d soft edges",
            len(classified), len(edges_hard), len(edges_soft),
        )

        nodes, edges = build_graph(classified, edges_raw, params.jurisdiction)

        _log.info(
            "Built %d nodes; degree range %d–%d",
            len(nodes),
            min(n["degree"] for n in nodes) if nodes else 0,
            max(n["degree"] for n in nodes) if nodes else 0,
        )

        Path(output.nodes).write_text(
            json.dumps(nodes, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )

        edges_path = Path(output.edges)
        edges_path.parent.mkdir(parents=True, exist_ok=True)
        edges_path.write_text(
            json.dumps(edges, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )


# Stage 11 — the same edges, slimmed down for the frontend (ADR 018).
# Input:  data/_global/edges.json
# Output: data/_global/edges-slim.json  (explicit edges only, no null fields, one line)
# A rule and a module of its own: a change here must not re-run the layout.

rule slim_edges:
    input:
        edges=f"{DATA}/_global/edges.json",
        code=code("slim_edges"),
    output:
        slim=f"{DATA}/_global/edges-slim.json",
    run:
        import json
        import logging
        import sys
        from pathlib import Path

        sys.path.insert(0, str(Path(workflow.snakefile).parent))
        from src.slim_edges import slim_edges_json

        _log = logging.getLogger("stage11")

        edges = json.loads(Path(input.edges).read_text(encoding="utf-8"))
        slim = Path(output.slim)
        slim.write_text(slim_edges_json(edges), encoding="utf-8")
        _log.info("Slim edge file: %d bytes", slim.stat().st_size)
