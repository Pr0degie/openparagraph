import numpy as np
import pytest

from src.layout_builder import build_nx_graph, pca_z, relax_3d, relax_flat, spore_diameter

# We test build_nx_graph (pure Python, no FA2) extensively.
# run_layout is tested with a smoke test using a tiny graph + few iterations.

NODES = [
    {"id": "de-bund/BGB"},
    {"id": "de-bund/StGB"},
    {"id": "de-bund/HGB"},
    {"id": "de-bund/AO"},
]

EDGES = [
    {"source": "de-bund/BGB", "target": "de-bund/HGB", "weight": 1.0},
    {"source": "de-bund/BGB", "target": "de-bund/StGB", "weight": 1.0},
    {"source": "de-bund/StGB", "target": "de-bund/AO", "weight": 0.1},
    # cross-jurisdiction edge — should be skipped
    {"source": "de-bund/BGB", "target": "eu/CELEX:32016R0679", "weight": 1.0},
]


# ---------------------------------------------------------------------------
# build_nx_graph
# ---------------------------------------------------------------------------


def test_build_nx_graph_node_count():
    G = build_nx_graph(NODES, EDGES)
    assert G.number_of_nodes() == len(NODES)


def test_build_nx_graph_skips_cross_jurisdiction_edges():
    G = build_nx_graph(NODES, EDGES)
    assert not G.has_node("eu/CELEX:32016R0679")


def test_build_nx_graph_edge_count():
    G = build_nx_graph(NODES, EDGES)
    # 3 within-jurisdiction edges
    assert G.number_of_edges() == 3


def test_build_nx_graph_isolated_node_included():
    nodes = NODES + [{"id": "de-bund/isolated"}]
    G = build_nx_graph(nodes, EDGES)
    assert "de-bund/isolated" in G.nodes


def test_build_nx_graph_parallel_edges_accumulate_weight():
    nodes = [{"id": "A"}, {"id": "B"}]
    edges = [
        {"source": "A", "target": "B", "weight": 1.0},
        {"source": "A", "target": "B", "weight": 0.1},
    ]
    G = build_nx_graph(nodes, edges)
    assert G.number_of_edges() == 1
    assert abs(G["A"]["B"]["weight"] - 1.1) < 1e-6


def test_build_nx_graph_empty():
    G = build_nx_graph([], [])
    assert G.number_of_nodes() == 0
    assert G.number_of_edges() == 0


# ---------------------------------------------------------------------------
# run_layout — smoke test with few iterations
# ---------------------------------------------------------------------------


def test_run_layout_returns_all_nodes():
    from src.layout_builder import run_layout

    positions = run_layout(
        nodes=NODES,
        edges=EDGES,
        seed=42,
        iterations=10,
        scaling_ratio=2.0,
        gravity=1.0,
        strong_gravity=False,
        barnes_hut_theta=1.2,
        outbound_attraction_distribution=True,
    )
    assert set(positions.keys()) == {n["id"] for n in NODES}


def test_run_layout_output_schema():
    from src.layout_builder import run_layout

    positions = run_layout(
        nodes=NODES,
        edges=EDGES,
        seed=42,
        iterations=10,
        scaling_ratio=2.0,
        gravity=1.0,
        strong_gravity=False,
        barnes_hut_theta=1.2,
        outbound_attraction_distribution=True,
    )
    for nid, coords in positions.items():
        assert "x" in coords and "y" in coords
        assert isinstance(coords["x"], float)
        assert isinstance(coords["y"], float)


def test_run_layout_reproducible_with_same_seed():
    from src.layout_builder import run_layout

    kwargs = dict(
        nodes=NODES,
        edges=EDGES,
        seed=42,
        iterations=20,
        scaling_ratio=2.0,
        gravity=1.0,
        strong_gravity=False,
        barnes_hut_theta=1.2,
        outbound_attraction_distribution=True,
    )
    p1 = run_layout(**kwargs)
    p2 = run_layout(**kwargs)
    for nid in p1:
        assert abs(p1[nid]["x"] - p2[nid]["x"]) < 1e-4
        assert abs(p1[nid]["y"] - p2[nid]["y"]) < 1e-4


# ---------------------------------------------------------------------------
# pca_z — semantic z-axis for the 3D layout
# ---------------------------------------------------------------------------

def _toy_embeddings():
    # Two clear clusters along one axis → PC1 separates them.
    rng = np.random.default_rng(0)
    a = rng.normal(loc=[5.0, 0.0, 0.0], scale=0.1, size=(8, 3))
    b = rng.normal(loc=[-5.0, 0.0, 0.0], scale=0.1, size=(8, 3))
    return np.vstack([a, b]).astype(np.float32)


def test_pca_z_one_value_per_row():
    emb = _toy_embeddings()
    z = pca_z(emb)
    assert z.shape == (emb.shape[0],)


def test_pca_z_is_z_scored():
    z = pca_z(_toy_embeddings())
    assert abs(float(z.mean())) < 1e-6
    assert abs(float(z.std()) - 1.0) < 1e-6


def test_pca_z_is_deterministic():
    emb = _toy_embeddings()
    assert np.allclose(pca_z(emb), pca_z(emb))


def test_pca_z_separates_clusters():
    # The two clusters should land on opposite signs of the principal component.
    z = pca_z(_toy_embeddings())
    assert np.sign(z[:8]).sum() == -np.sign(z[8:]).sum()


def test_pca_z_constant_input_does_not_blow_up():
    # std == 0 → return scores as-is (all ~0) instead of dividing by zero.
    emb = np.ones((5, 4), dtype=np.float32)
    z = pca_z(emb)
    assert np.all(np.isfinite(z))


# ---------------------------------------------------------------------------
# relax_3d — 3D relaxation of the FA2 map (ADR 012)
# ---------------------------------------------------------------------------

def _dist(layout, a, b):
    return sum((layout[a][k] - layout[b][k]) ** 2 for k in "xyz") ** 0.5


def _toy_layout():
    rng = np.random.default_rng(7)
    pts = rng.uniform(-50.0, 50.0, size=(12, 3))
    return {f"n{i:02d}": {"x": float(p[0]), "y": float(p[1]), "z": float(p[2])}
            for i, p in enumerate(pts)}


TOY_EDGES = [
    {"source": "n00", "target": "n01", "type": "explicit", "weight": 1.0},
    {"source": "n02", "target": "n03", "type": "soft", "weight": 0.1},
    {"source": "n00", "target": "eu/unknown", "type": "explicit", "weight": 1.0},
]


def test_relax_3d_returns_xyz_for_every_node():
    out = relax_3d(_toy_layout(), TOY_EDGES, ticks=20)
    assert set(out) == set(_toy_layout())
    assert all(set(p) == {"x", "y", "z"} for p in out.values())
    assert all(np.isfinite(list(p.values())).all() for p in out.values())


def test_relax_3d_is_deterministic():
    assert relax_3d(_toy_layout(), TOY_EDGES, ticks=30) == relax_3d(_toy_layout(), TOY_EDGES, ticks=30)


def test_relax_3d_reference_pulls_laws_together():
    start = _toy_layout()
    start["n00"] = {"x": -80.0, "y": 0.0, "z": 0.0}
    start["n01"] = {"x": 80.0, "y": 0.0, "z": 0.0}
    with_edge = relax_3d(start, TOY_EDGES, ticks=120)
    without = relax_3d(start, [], ticks=120)
    assert _dist(with_edge, "n00", "n01") < _dist(without, "n00", "n01")


def test_relax_3d_accepts_flat_input_without_z():
    flat = {k: {"x": v["x"], "y": v["y"]} for k, v in _toy_layout().items()}
    out = relax_3d(flat, TOY_EDGES, ticks=20)
    assert len({round(p["z"], 6) for p in out.values()}) > 1   # no longer a flat disc


def test_relax_3d_separates_coincident_nodes():
    same = {f"n{i}": {"x": 0.0, "y": 0.0, "z": 0.0} for i in range(5)}
    out = relax_3d(same, [], ticks=60)
    assert _dist(out, "n0", "n1") > 0.1


def test_relax_3d_stays_bounded_with_a_big_hub():
    # one law cited by 400 others: the per-tick pull on the hub must not blow up
    layout = {"hub": {"x": 0.0, "y": 0.0, "z": 0.0}}
    rng = np.random.default_rng(3)
    edges = []
    for i in range(400):
        p = rng.uniform(-100.0, 100.0, size=3)
        layout[f"leaf{i:03d}"] = {"x": float(p[0]), "y": float(p[1]), "z": float(p[2])}
        edges.append({"source": f"leaf{i:03d}", "target": "hub", "type": "explicit"})
        edges.append({"source": f"leaf{i:03d}", "target": f"leaf{(i + 1) % 400:03d}", "type": "soft"})
    out = relax_3d(layout, edges, ticks=80)
    assert max(abs(v) for p in out.values() for v in p.values()) < 1000.0


def test_relax_3d_empty():
    assert relax_3d({}, []) == {}


# ---------------------------------------------------------------------------
# relax_flat — the flat map for the 2D view (ADR 012)
# ---------------------------------------------------------------------------

def _crowd(n=60):
    """n laws on almost the same spot — the worst case for a flat map."""
    rng = np.random.default_rng(3)
    pts = rng.uniform(-1.0, 1.0, size=(n, 2))
    return {f"n{i:02d}": {"x": float(p[0]), "y": float(p[1])} for i, p in enumerate(pts)}


def test_relax_flat_returns_xy_for_every_node():
    out = relax_flat(_crowd(), TOY_EDGES, {}, ticks=20)
    assert set(out) == set(_crowd())
    assert all(set(p) == {"x", "y"} for p in out.values())


def test_relax_flat_is_deterministic():
    sizes = {"n00": 30.0}
    assert relax_flat(_crowd(), TOY_EDGES, sizes, ticks=30) == relax_flat(_crowd(), TOY_EDGES, sizes, ticks=30)


def test_relax_flat_keeps_lights_from_covering_each_other():
    # one big hub among small laws, all linked to it so the springs pull inwards
    ids = sorted(_crowd())
    sizes = {i: 2.0 for i in ids} | {"n00": 30.0}
    edges = [{"source": i, "target": "n00", "type": "explicit"} for i in ids[1:]]
    out = relax_flat(_crowd(), edges, sizes, ticks=200, radius=5.0)
    P = np.array([[out[i]["x"], out[i]["y"]] for i in ids])
    d = np.array([spore_diameter(sizes[i]) for i in ids])
    dist = np.linalg.norm(P[:, None, :] - P[None, :, :], axis=2)
    need = (d[:, None] + d[None, :]) / 2
    np.fill_diagonal(dist, np.inf)
    # no law sits inside the bright half of another one
    assert (dist > 0.5 * need).all()


def test_relax_flat_empty():
    assert relax_flat({}, [], {}) == {}


# ---------------------------------------------------------------------------
# The layout must not depend on the order of its input lists
# ---------------------------------------------------------------------------

def _ring(n=40):
    nodes = [{"id": f"de-bund/L{i:02d}", "size": 2.0 + i % 5} for i in range(n)]
    edges = [{"source": f"de-bund/L{i:02d}", "target": f"de-bund/L{(i * 7 + 3) % n:02d}",
              "type": "explicit" if i % 3 else "soft", "weight": 1.0 if i % 3 else 0.1} for i in range(n)]
    return nodes, edges


def _shuffled(items, seed):
    items = list(items)
    np.random.default_rng(seed).shuffle(items)
    return items


def test_run_layout_ignores_input_order():
    from src.layout_builder import run_layout

    nodes, edges = _ring()
    kwargs = dict(seed=42, iterations=60, scaling_ratio=8.0, gravity=0.3, strong_gravity=False,
                  barnes_hut_theta=1.2, outbound_attraction_distribution=True)
    assert run_layout(nodes, edges, **kwargs) == run_layout(_shuffled(nodes, 1), _shuffled(edges, 2), **kwargs)


def test_relaxations_ignore_edge_order():
    nodes, edges = _ring()
    rng = np.random.default_rng(5)
    start = {n["id"]: {"x": float(rng.normal()), "y": float(rng.normal()), "z": float(rng.normal())} for n in nodes}
    sizes = {n["id"]: n["size"] for n in nodes}
    assert relax_3d(start, edges, ticks=40) == relax_3d(start, _shuffled(edges, 3), ticks=40)
    assert relax_flat(start, edges, sizes, ticks=40) == relax_flat(start, _shuffled(edges, 4), sizes, ticks=40)
