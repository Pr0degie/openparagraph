"""ForceAtlas2 layout for the law reference graph.

Builds an undirected networkx graph from the node list and edge list, then runs
fa2_modified with the settings from ARCHITECTURE.md §7. FA2 treats every edge
alike; only the relaxations below tell references from soft edges.
"""

import os
from concurrent.futures import ThreadPoolExecutor

import networkx as nx
import numpy as np
from scipy.spatial import cKDTree


def pca_z(embeddings: np.ndarray, component: int = 0) -> np.ndarray:
    """Deterministic semantic z-axis for the 3D layout.

    Returns the score of one principal component (default the first) per row,
    z-scored to mean 0 / std 1. Pure NumPy SVD — no sklearn dependency, fully
    reproducible. Row order is the caller's responsibility (must match the
    embeddings matrix, i.e. sorted slug order from stage 09).
    """
    X = np.asarray(embeddings, dtype=np.float64)
    X = X - X.mean(axis=0, keepdims=True)
    # X = U S Vt; principal-component scores = U[:, k] * S[k]  (== X @ V[:, k]).
    U, S, _Vt = np.linalg.svd(X, full_matrices=False)
    scores = U[:, component] * S[component]
    std = float(scores.std())
    return scores / std if std > 0.0 else scores


def build_nx_graph(nodes: list[dict], edges: list[dict]) -> nx.Graph:
    """The union graph, built in sorted order.

    FA2 sums forces in the graph's own node and edge order, and over hundreds
    of iterations a different rounding becomes a different map. Sorting here
    makes the layout depend on what the graph is, not on how its lists
    happened to be ordered.
    """
    G: nx.Graph = nx.Graph()
    for nid in sorted(n["id"] for n in nodes):
        G.add_node(nid)
    known = set(G.nodes)
    for e in sorted(edges, key=lambda e: (e["source"], e["target"], e.get("type") or "")):
        src, tgt = e["source"], e["target"]
        if src not in known or tgt not in known:
            continue                    # skip cross-jurisdiction edges
        w = float(e.get("weight") or 1.0)
        if G.has_edge(src, tgt):
            G[src][tgt]["weight"] += w  # accumulate parallel soft+hard weights
        else:
            G.add_edge(src, tgt, weight=w)
    return G


def run_layout(
    nodes: list[dict],
    edges: list[dict],
    seed: int,
    iterations: int,
    scaling_ratio: float,
    gravity: float,
    strong_gravity: bool,
    barnes_hut_theta: float,
    outbound_attraction_distribution: bool,
    adjust_sizes: bool = False,
) -> dict[str, dict]:
    """
    Returns {node_id: {"x": float, "y": float}} for every node.
    """
    from fa2_modified import ForceAtlas2  # noqa: PLC0415

    G = build_nx_graph(nodes, edges)

    # Build deterministic initial positions from the fixed seed.
    # Passing pos= explicitly avoids networkx's internal RNG that fa2 calls
    # when pos=None, which doesn't respect np.random.seed().
    rng = np.random.default_rng(seed)
    node_ids = sorted(G.nodes())
    coords = rng.uniform(-10.0, 10.0, size=(len(node_ids), 2))
    pos = {nid: coords[i] for i, nid in enumerate(node_ids)}

    fa2 = ForceAtlas2(
        outboundAttractionDistribution=outbound_attraction_distribution,
        barnesHutOptimize=True,
        barnesHutTheta=barnes_hut_theta,
        scalingRatio=scaling_ratio,
        gravity=gravity,
        strongGravityMode=strong_gravity,
        adjustSizes=adjust_sizes,
        verbose=False,
    )

    # No weight_attr on purpose: FA2 ignores the edge weights, and every setting
    # was tuned on that map (ARCHITECTURE.md §7).
    positions = fa2.forceatlas2_networkx_layout(G, pos=pos, iterations=iterations)

    return {
        nid: {"x": float(xy[0]), "y": float(xy[1])}
        for nid, xy in positions.items()
    }


# ── relaxation: FA2 map → 3D cloud and flat map (ADR 012) ────────────────────

# Rows per repulsion block and threads working on them. Measured at ~6k laws:
# a (64 × n) block stays in the CPU cache (0.055 s per tick with 8 threads);
# 512 rows do not, and more threads then only fight over memory (0.5 s).
_BLOCK = 64
_MAX_WORKERS = 8


def spore_diameter(size: float) -> float:
    """How wide the frontend draws a law of this `size`, in its world units.

    Mirrors `1 + size * 0.65` in web/src/cloud/spores.ts — change one, change
    the other. The flat map needs it to keep the lights from covering each other.
    """
    return 1.0 + 0.65 * size


def _edge_arrays(index: dict[str, int], edges: list[dict]):
    src, tgt, hard = [], [], []
    for e in edges:
        s, t = index.get(e["source"]), index.get(e["target"])
        if s is None or t is None or s == t:
            continue
        src.append(s)
        tgt.append(t)
        hard.append(e.get("type") == "explicit")
    src_a, tgt_a, hard_a = np.array(src, dtype=np.int64), np.array(tgt, dtype=np.int64), np.array(hard, dtype=bool)
    # fixed order of summation, whatever order the edge list came in
    order = np.lexsort((hard_a, tgt_a, src_a))
    return src_a[order], tgt_a[order], hard_a[order]


def _centre_and_scale(P: np.ndarray, radius: float) -> None:
    """In place: centre on the mean, scale to an RMS radius of `radius`."""
    P -= P.mean(axis=0, keepdims=True)
    rms = float(np.sqrt((P ** 2).sum(axis=1).mean()))
    if rms > 0.0:
        P *= radius / rms
    # Laws that start on the same spot would never separate (zero distance, zero
    # force); a tiny offset that depends only on the row keeps this deterministic.
    spread = np.array([1.0, -1.0, 0.5])[: P.shape[1]]
    P += (np.arange(len(P), dtype=np.float64)[:, None] % 7.0 - 3.0) * 1e-3 * spread


def _simulate(
    P: np.ndarray,
    edges: tuple[np.ndarray, np.ndarray, np.ndarray],
    *,
    ticks: int,
    hard_distance: float,
    soft_distance: float,
    hard_strength: float,
    soft_strength: float,
    repulsion: float,
    repulsion_range: float,
    centering: float,
    min_gap: np.ndarray | None = None,
    collide: float = 0.0,
) -> None:
    """Spring simulation on the rows of `P` (n × 2 or n × 3), in place.

    The forces follow d3-force (link / many-body / positioning / collide) so
    the numbers mean what they mean there. Repulsion is exact over all pairs —
    O(n²) per tick, spread over the cores — with no approximation that could
    make two runs differ.

    `min_gap[i]` is half the distance law i wants to keep to its neighbours;
    two laws closer than the sum of theirs are pushed apart by `collide` of
    the overlap per tick, the smaller one giving way more.
    """
    src_a, tgt_a, hard_a = edges
    n = len(P)

    # A reference binds as strongly as its less-connected end allows, so a leaf
    # hugs its hub while two hubs barely pull on each other (d3's default idea).
    # Dividing by the degree also bounds the total pull on any one law per tick,
    # which is what keeps hubs with hundreds of references from overshooting.
    link_deg = np.bincount(np.concatenate([src_a, tgt_a]), minlength=n)
    min_deg = np.maximum(np.minimum(link_deg[src_a], link_deg[tgt_a]), 1)
    strength = np.where(hard_a, hard_strength / min_deg, soft_strength)
    rest = np.where(hard_a, hard_distance, soft_distance)
    bias = link_deg[src_a] / np.maximum(link_deg[src_a] + link_deg[tgt_a], 1)

    V = np.zeros_like(P)
    alpha = 1.0
    alpha_decay = 1.0 - 0.001 ** (1.0 / max(ticks, 1))
    velocity_keep = 0.6
    range2 = repulsion_range ** 2
    blocks = [(start, min(start + _BLOCK, n)) for start in range(0, n, _BLOCK)]
    gap2 = None if min_gap is None else min_gap ** 2

    def repel(bounds: tuple[int, int], sq: np.ndarray, k: float) -> np.ndarray:
        # The push on law i is Σ_j w_ij · (p_j − p_i). Written as
        # W·P − rowsum(W)·p_i it needs only matrix products instead of an
        # (n × n × d) array of differences. Everything else works in place on
        # the one (block × n) array: memory traffic is what this costs.
        start, stop = bounds
        block = P[start:stop]
        w = block @ P.T
        w *= -2.0
        w += sq[start:stop, None]
        w += sq[None, :]                    # squared distances
        near = w < range2
        np.maximum(w, 1.0, out=w)
        np.divide(k, w, out=w)
        w *= near
        own = np.arange(start, stop)
        w[own - start, own] = 0.0           # a law does not repel itself
        return w @ P - w.sum(axis=1)[:, None] * block

    # Blocks only read P and each returns its own rows, so running them side
    # by side cannot change the result. numpy releases the GIL in these calls.
    with ThreadPoolExecutor(max_workers=min(len(blocks), _MAX_WORKERS, os.cpu_count() or 1)) as pool:
        for _ in range(ticks):
            alpha -= alpha * alpha_decay

            if len(src_a):
                delta = (P[tgt_a] + V[tgt_a]) - (P[src_a] + V[src_a])
                length = np.maximum(np.linalg.norm(delta, axis=1), 1e-9)
                delta *= ((length - rest) / length * alpha * strength)[:, None]
                np.add.at(V, tgt_a, -delta * bias[:, None])
                np.add.at(V, src_a, delta * (1.0 - bias)[:, None])

            sq = (P ** 2).sum(axis=1)
            k = repulsion * alpha
            for (start, stop), push in zip(blocks, pool.map(lambda b: repel(b, sq, k), blocks)):
                V[start:stop] -= push

            if min_gap is not None:
                # Only laws within reach of each other can collide — a spatial
                # index finds those few pairs. Collisions do not fade with
                # alpha: they must still be resolved when all else is at rest.
                pairs = cKDTree(P).query_pairs(2.0 * float(min_gap.max()), output_type="ndarray")
                pairs = pairs[np.lexsort((pairs[:, 1], pairs[:, 0]))]  # fixed order of summation
                i, j = pairs[:, 0], pairs[:, 1]
                delta = P[i] - P[j]
                dist = np.maximum(np.linalg.norm(delta, axis=1), 1e-6)
                overlap = np.maximum(min_gap[i] + min_gap[j] - dist, 0.0)
                delta *= (collide * overlap / dist)[:, None]
                give = gap2[j] / (gap2[i] + gap2[j])  # the smaller law gives way more
                np.add.at(V, i, delta * give[:, None])
                np.add.at(V, j, -delta * (1.0 - give)[:, None])

            V -= P * centering * alpha
            V *= velocity_keep
            P += V


def relax_3d(
    positions: dict[str, dict],
    edges: list[dict],
    *,
    ticks: int = 300,
    radius: float = 100.0,
    hard_distance: float = 7.0,
    soft_distance: float = 12.0,
    hard_strength: float = 0.9,
    soft_strength: float = 0.05,
    repulsion: float = 9.0,
    repulsion_range: float = 120.0,
    centering: float = 0.01,
) -> dict[str, dict]:
    """Turn the flat FA2 map (+ PCA z) into a real 3D cloud.

    FA2 gives a good 2D arrangement, but seen in 3D it is a disc with a core so
    dense that it renders as one white blob. Starting from those coordinates,
    this runs a short spring simulation in all three axes: references pull laws
    together, every law pushes its neighbourhood apart, a weak pull keeps
    strays from drifting off. The FA2 neighbourhoods survive; the core opens up.

    About 20 seconds for ~6k laws. No randomness: same input, same output.

    Input coordinates are first centred and scaled to an RMS radius of `radius`;
    all distances are in that unit. Returns {node_id: {"x", "y", "z"}}.
    """
    ids = sorted(positions)
    if not ids:
        return {}
    index = {nid: i for i, nid in enumerate(ids)}
    P = np.array(
        [[positions[i]["x"], positions[i]["y"], positions[i].get("z", 0.0)] for i in ids],
        dtype=np.float64,
    )
    _centre_and_scale(P, radius)
    _simulate(
        P, _edge_arrays(index, edges), ticks=ticks,
        hard_distance=hard_distance, soft_distance=soft_distance,
        hard_strength=hard_strength, soft_strength=soft_strength,
        repulsion=repulsion, repulsion_range=repulsion_range, centering=centering,
    )
    return {
        nid: {"x": float(P[i, 0]), "y": float(P[i, 1]), "z": float(P[i, 2])}
        for i, nid in enumerate(ids)
    }


def relax_flat(
    positions: dict[str, dict],
    edges: list[dict],
    sizes: dict[str, float],
    *,
    ticks: int = 200,
    radius: float = 130.0,
    hard_distance: float = 6.0,
    soft_distance: float = 10.0,
    hard_strength: float = 0.9,
    soft_strength: float = 0.05,
    repulsion: float = 6.0,
    repulsion_range: float = 60.0,
    centering: float = 0.01,
    collide: float = 0.7,
    spacing: float = 1.0,
) -> dict[str, dict]:
    """The FA2 map as a flat map on which the lights do not cover each other.

    Pressing the 3D cloud flat piles up laws that only depth kept apart. This
    relaxes the FA2 x/y in the plane instead, with one more force: two laws
    whose drawn discs would overlap are pushed apart. `spacing` is the share
    of the drawn diameter (`spore_diameter`) that must stay free. Springs pull
    against it, so it is a target, not a guarantee: at 1.0 on the full graph
    4 % of the laws end up closer than 0.8 diameters to a neighbour and none
    closer than 0.5 — the bright body of a light is about half its diameter.

    Coordinates come back in the frontend's world units, i.e. in the unit of
    `spore_diameter`; the frontend only centres them. `radius` is the RMS
    radius the FA2 map is scaled to before relaxing. Returns {node_id: {"x", "y"}}.
    """
    ids = sorted(positions)
    if not ids:
        return {}
    index = {nid: i for i, nid in enumerate(ids)}
    P = np.array([[positions[i]["x"], positions[i]["y"]] for i in ids], dtype=np.float64)
    _centre_and_scale(P, radius)
    min_gap = np.array([spore_diameter(sizes.get(i, 0.0)) for i in ids]) * (0.5 * spacing)
    _simulate(
        P, _edge_arrays(index, edges), ticks=ticks,
        hard_distance=hard_distance, soft_distance=soft_distance,
        hard_strength=hard_strength, soft_strength=soft_strength,
        repulsion=repulsion, repulsion_range=repulsion_range, centering=centering,
        min_gap=min_gap, collide=collide,
    )
    return {nid: {"x": float(P[i, 0]), "y": float(P[i, 1])} for i, nid in enumerate(ids)}
