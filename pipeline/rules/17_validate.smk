# Stage 17 — the gate: is the generated data fit to be published? (ADR 019)
# Input:  the files the frontend loads, plus the reference resolver
# Output: build/.validated   (marker; `bundle` requires it)
#
# Fails with a list of everything it found. The files under /data are already
# written by then, so a failed run must not be committed.

rule validate:
    input:
        nodes=f"{DATA}/{JUR}/nodes.json",
        edges=f"{DATA}/_global/edges.json",
        slim=f"{DATA}/_global/edges-slim.json",
        resolver=f"{DATA}/_global/reference-resolver.json",
        laws=f"{DATA}/{JUR}/laws",
        code=code("validator", "slim_edges"),
    output: touch("build/.validated")
    params:
        limits=config["validation"],
        jurisdiction=config["jurisdiction"],
    run:
        import json
        import logging
        import sys
        from pathlib import Path

        sys.path.insert(0, str(Path(workflow.snakefile).parent))
        from src.validator import validate

        _log = logging.getLogger("stage17")

        def load(path):
            return json.loads(Path(path).read_text(encoding="utf-8"))

        nodes, edges = load(input.nodes), load(input.edges)
        problems = validate(
            nodes=nodes,
            edges=edges,
            slim=load(input.slim),
            resolver=load(input.resolver),
            texts={path.stem for path in Path(input.laws).glob("*.json")},
            jurisdiction=params.jurisdiction,
            limits=params.limits,
        )
        if problems:
            raise ValueError("the generated data is not sound:\n  " + "\n  ".join(problems))
        _log.info("Data is sound: %d laws, %d edges", len(nodes), len(edges))
