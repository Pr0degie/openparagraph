"""ForceAtlas2 layout for the law reference graph.

Builds an undirected weighted networkx graph from the node list and edge list,
then runs fa2_modified with the settings from ARCHITECTURE.md §7.
"""

import numpy as np
import networkx as nx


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
    G: nx.Graph = nx.Graph()
    for n in nodes:
        G.add_node(n["id"])
    known = set(G.nodes)
    for e in edges:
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

    positions = fa2.forceatlas2_networkx_layout(G, pos=pos, iterations=iterations)

    return {
        nid: {"x": float(xy[0]), "y": float(xy[1])}
        for nid, xy in positions.items()
    }


# ── 3D relaxation (ADR 012) ───────────────────────────────────────────────────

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

    The forces follow d3-force (link / many-body / positioning) so the numbers
    mean what they mean there. Repulsion is exact over all pairs — O(n²) per
    tick, about two minutes for ~6k laws — with no approximation that could
    make two runs differ. No randomness: same input, same output.

    Input coordinates are first centred and scaled to an RMS radius of `radius`;
    all distances are in that unit. Returns {node_id: {"x", "y", "z"}}.
    """
    ids = sorted(positions)
    n = len(ids)
    if n == 0:
        return {}
    index = {nid: i for i, nid in enumerate(ids)}
    P = np.array(
        [[positions[i]["x"], positions[i]["y"], positions[i].get("z", 0.0)] for i in ids],
        dtype=np.float64,
    )
    P -= P.mean(axis=0, keepdims=True)
    rms = float(np.sqrt((P ** 2).sum(axis=1).mean()))
    if rms > 0.0:
        P *= radius / rms
    # Laws that start on the same spot would never separate (zero distance, zero
    # force); a tiny offset that depends only on the row keeps this deterministic.
    P += (np.arange(n, dtype=np.float64)[:, None] % 7.0 - 3.0) * 1e-3 * np.array([1.0, -1.0, 0.5])

    src, tgt, hard = [], [], []
    for e in edges:
        s, t = index.get(e["source"]), index.get(e["target"])
        if s is None or t is None or s == t:
            continue
        src.append(s)
        tgt.append(t)
        hard.append(e.get("type") == "explicit")
    src_a = np.array(src, dtype=np.int64)
    tgt_a = np.array(tgt, dtype=np.int64)
    hard_a = np.array(hard, dtype=bool)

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
    chunk = 1024
    rows = np.arange(n)

    for _ in range(ticks):
        alpha -= alpha * alpha_decay

        if len(src_a):
            delta = (P[tgt_a] + V[tgt_a]) - (P[src_a] + V[src_a])
            length = np.maximum(np.linalg.norm(delta, axis=1), 1e-9)
            delta *= ((length - rest) / length * alpha * strength)[:, None]
            np.add.at(V, tgt_a, -delta * bias[:, None])
            np.add.at(V, src_a, delta * (1.0 - bias)[:, None])

        # The push on law i is Σ_j w_ij · (p_j − p_i). Written as
        # W·P − rowsum(W)·p_i it needs only matrix products instead of an
        # (n × n × 3) array of differences — a quarter of the time per tick.
        sq = (P ** 2).sum(axis=1)
        for start in range(0, n, chunk):
            block = P[start:start + chunk]
            dist2 = sq[start:start + chunk, None] + sq[None, :] - 2.0 * (block @ P.T)
            weight = np.where(dist2 < range2, 1.0 / np.maximum(dist2, 1.0), 0.0)
            own = rows[start:start + chunk]
            weight[own - start, own] = 0.0  # a law does not repel itself
            push = weight @ P - weight.sum(axis=1)[:, None] * block
            V[start:start + chunk] -= push * repulsion * alpha

        V -= P * centering * alpha
        V *= velocity_keep
        P += V

    return {
        nid: {"x": float(P[i, 0]), "y": float(P[i, 1]), "z": float(P[i, 2])}
        for i, nid in enumerate(ids)
    }
