"""Which legal domain does a law's text point to? (ADR 016)

For every law without an FNA code: its K most similar laws *that have one*, as
shares per FNA main group. Stage 13 mixes these shares with the law's citations
into its colour.

Only coded laws are candidates. Laws without a code resemble each other most
(notices among notices), and a neighbour without a domain says nothing about
the domain — searching among all laws left half of them grey.

Embeddings must be L2-normalised and in the row order of
embedder.texts_for_embedding (sorted slugs).
"""

from collections import Counter

import numpy as np

from .graph_builder import node_id
from .orphan_neighbors import orphan_indices


def text_votes(
    slugs: list[str],
    embeddings: np.ndarray,
    laws_classified: dict[str, dict],
    k: int,
    jurisdiction: str,
) -> dict[str, dict[str, float]]:
    """{node id of an uncoded law: {main group (as string): share of its K nearest coded laws}}.

    The shares of one law sum to 1. Without any coded law every entry is empty.
    """
    uncoded = orphan_indices(laws_classified, slugs)
    uncoded_set = set(uncoded)
    coded = [i for i in range(len(slugs)) if i not in uncoded_set]
    groups = np.array([laws_classified[slugs[i]]["main_group"] for i in coded], dtype=int)

    votes: dict[str, dict[str, float]] = {}
    if not uncoded:
        return votes
    top_k = min(k, len(coded))
    if top_k:
        scores = embeddings[uncoded] @ embeddings[coded].T
        # stable: equal scores keep slug order, so two runs agree
        nearest = np.argsort(-scores, axis=1, kind="stable")[:, :top_k]

    for local_i, global_i in enumerate(uncoded):
        slug = slugs[global_i]
        nid = node_id(laws_classified[slug].get("jurabk"), slug, jurisdiction)
        if not top_k:
            votes[nid] = {}
            continue
        tally = Counter(int(g) for g in groups[nearest[local_i]])
        votes[nid] = {str(g): n / top_k for g, n in sorted(tally.items())}
    return votes
