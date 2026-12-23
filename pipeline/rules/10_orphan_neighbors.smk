# Stage 10 — Soft edges from embedding neighbours for orphan laws.
# Input:  build/embeddings.npy          (Stage 09, rows = sorted slugs)
#         build/laws_classified.json    (Stage 06, for slug list + jurabk)
# Output: build/edges_soft.json         (orphan→neighbour soft edges, weight ≈ 0.1)

rule orphan_neighbors:
    input:
        embeddings="build/embeddings.npy",
        classified="build/laws_classified.json",
        code=code("embedder", "orphan_neighbors", "graph_builder"),
    output:
        soft="build/edges_soft.json",
    params:
        k=config["orphan_neighbors"]["k"],
        weight=config["orphan_neighbors"]["soft_edge_weight"],
        jurisdiction=config["jurisdiction"],
    run:
        import json
        import logging
        import sys
        import numpy as np
        from pathlib import Path

        sys.path.insert(0, str(Path(workflow.snakefile).parent))
        from src.embedder import texts_for_embedding
        from src.orphan_neighbors import orphan_indices, compute_soft_edges

        _log = logging.getLogger("stage10")

        classified = json.loads(Path(input.classified).read_text(encoding="utf-8"))
        emb = np.load(input.embeddings)

        slugs, _ = texts_for_embedding(classified)
        o_idxs = orphan_indices(classified, slugs)

        _log.info(
            "%d orphan laws (no FNA) out of %d total",
            len(o_idxs), len(slugs),
        )

        soft_edges = compute_soft_edges(
            slugs, emb, classified, o_idxs,
            k=params.k, weight=params.weight, jurisdiction=params.jurisdiction,
        )

        _log.info("Emitted %d soft edges (%d orphans × up to %d each)", len(soft_edges), len(o_idxs), params.k)

        Path(output.soft).write_text(
            json.dumps(soft_edges, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )


# Stage 10 — Text votes for the colour of laws without an FNA code (ADR 016).
# Input:  build/embeddings.npy, build/laws_classified.json
# Output: build/text_votes.json  ({node id: {main group: share of its K most
#         similar coded laws}}), read by stage 13.
# A rule of its own: the soft edges above feed the layout, and a change to the
# colour evidence must not re-run it.

rule text_votes:
    input:
        embeddings="build/embeddings.npy",
        classified="build/laws_classified.json",
        code=code("embedder", "text_votes", "orphan_neighbors", "graph_builder"),
    output:
        votes="build/text_votes.json",
    params:
        k=config["color"]["text_neighbors"],
        jurisdiction=config["jurisdiction"],
    run:
        import json
        import logging
        import sys
        import numpy as np
        from pathlib import Path

        sys.path.insert(0, str(Path(workflow.snakefile).parent))
        from src.embedder import texts_for_embedding
        from src.text_votes import text_votes

        _log = logging.getLogger("stage10")

        classified = json.loads(Path(input.classified).read_text(encoding="utf-8"))
        emb = np.load(input.embeddings)
        slugs, _ = texts_for_embedding(classified)

        votes = text_votes(slugs, emb, classified, k=params.k, jurisdiction=params.jurisdiction)
        _log.info("Text votes for %d laws without an FNA code (k=%d)", len(votes), params.k)

        Path(output.votes).write_text(
            json.dumps(votes, indent=1, ensure_ascii=False, sort_keys=True),
            encoding="utf-8",
        )
