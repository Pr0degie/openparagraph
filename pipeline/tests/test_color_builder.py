
import pytest

from src.color_builder import (
    MAIN_GROUP_CLUSTER,
    MAIN_GROUP_HSL,
    ORPHAN_CLUSTER,
    ORPHAN_HSL,
    assign_colors,
    blend_hsl,
    build_meta_taxonomy,
    citation_shares,
    combine_evidence,
    hsl_to_hex,
    merge_layout,
    with_floor,
)

# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

# Minimal 4-node graph covering all three rules:
#  bgb:   group 4, references stgb (group 4) and hgb (group 5) → bridging
#  stgb:  group 4, references only bgb (group 4) → unambiguous
#  hgb:   group 5, no out-edges → unambiguous
#  orphan: no FNA, soft edge → bgb → Rule 3 (a soft edge alone gives no colour)

def _node(nid, group):
    return {
        "id": nid,
        "classification": {"scheme": "FNA", "code": None, "main_group": group},
        "x": None, "y": None, "color": None, "meta_cluster": None,
    }

NODES = [
    _node("de-bund/BGB", 4),
    _node("de-bund/StGB", 4),
    _node("de-bund/HGB", 5),
    _node("de-bund/ORPHAN", None),
]

EDGES = [
    {"source": "de-bund/BGB",    "target": "de-bund/StGB",   "type": "explicit", "weight": 1.0},
    {"source": "de-bund/BGB",    "target": "de-bund/HGB",    "type": "explicit", "weight": 1.0},
    {"source": "de-bund/StGB",   "target": "de-bund/BGB",    "type": "explicit", "weight": 1.0},
    {"source": "de-bund/ORPHAN", "target": "de-bund/BGB",    "type": "soft",     "weight": 0.1},
]

LAYOUT = {
    "de-bund/BGB":    {"x": 10.0, "y": -5.0},
    "de-bund/StGB":   {"x": 20.0, "y":  3.0},
    "de-bund/HGB":    {"x": -8.0, "y":  1.0},
    "de-bund/ORPHAN": {"x":  0.0, "y":  0.0},
}


# ---------------------------------------------------------------------------
# hsl_to_hex
# ---------------------------------------------------------------------------


def test_hsl_to_hex_red():
    assert hsl_to_hex(0, 100, 50) == "#ff0000"


def test_hsl_to_hex_white():
    assert hsl_to_hex(0, 0, 100) == "#ffffff"


def test_hsl_to_hex_black():
    assert hsl_to_hex(0, 0, 0) == "#000000"


def test_hsl_to_hex_format():
    result = hsl_to_hex(200, 50, 50)
    assert result.startswith("#")
    assert len(result) == 7


# ---------------------------------------------------------------------------
# blend_hsl
# ---------------------------------------------------------------------------


def test_blend_hsl_single_color_unchanged():
    hsl = (100.0, 80.0, 50.0)
    result = blend_hsl([(hsl, 1.0)])
    assert abs(result[0] - 100.0) < 0.01
    assert abs(result[1] - 80.0) < 0.01
    assert abs(result[2] - 50.0) < 0.01


def test_blend_hsl_two_equal_weights():
    # H=0 and H=180, S=80, L=50 → expect H≈90 or 270 (both midpoints)
    # Actually 0° and 180° vectors cancel to (0,0), atan2(0,0)=0°
    # Let's use 0° and 90°
    h, s, light = blend_hsl([((0, 80, 50), 1.0), ((90, 80, 50), 1.0)])
    assert abs(h - 45.0) < 1.0
    assert abs(s - 80.0) < 0.01
    assert abs(light - 50.0) < 0.01


def test_blend_hsl_circular_hue_wraparound():
    # 350° and 10° → midpoint should be 0° (not 180°)
    h, _s, _light = blend_hsl([((350, 80, 50), 1.0), ((10, 80, 50), 1.0)])
    assert h < 20.0 or h > 340.0  # near 0°


def test_blend_hsl_empty_returns_orphan_hsl():
    result = blend_hsl([])
    assert result == ORPHAN_HSL


def test_blend_hsl_weighted():
    # 2× weight on hue=0, 1× weight on hue=90 → closer to 0
    h, _, _ = blend_hsl([((0, 80, 50), 2.0), ((90, 80, 50), 1.0)])
    # Weighted mean angle should be < 45°
    assert h < 45.0


# ---------------------------------------------------------------------------
# merge_layout
# ---------------------------------------------------------------------------


def test_merge_layout_sets_xy():
    updated = merge_layout(NODES, LAYOUT)
    bgb = next(n for n in updated if n["id"] == "de-bund/BGB")
    assert bgb["x"] == 10.0
    assert bgb["y"] == -5.0


def test_merge_layout_missing_node_defaults_to_zero():
    updated = merge_layout(NODES, {})
    for n in updated:
        assert n["x"] == 0.0
        assert n["y"] == 0.0


def test_merge_layout_does_not_mutate_input():
    original_x = NODES[0].get("x")
    merge_layout(NODES, LAYOUT)
    assert NODES[0].get("x") == original_x


def test_merge_layout_copies_z_when_present():
    layout_3d = {"de-bund/BGB": {"x": 10.0, "y": -5.0, "z": 42.0}}
    updated = merge_layout(NODES, layout_3d)
    bgb = next(n for n in updated if n["id"] == "de-bund/BGB")
    assert bgb["z"] == 42.0


def test_merge_layout_omits_z_when_absent():
    # 2D layout (no z) must not introduce a z key — keeps output byte-identical.
    updated = merge_layout(NODES, LAYOUT)
    assert all("z" not in n for n in updated)


# ---------------------------------------------------------------------------
# assign_colors — Rule 1 (unambiguous)
# ---------------------------------------------------------------------------


def test_assign_colors_unambiguous_uses_own_group_hue():
    nodes = assign_colors(NODES, EDGES)
    # HGB: group 5, no out-edges → pure group-5 color
    hgb = next(n for n in nodes if n["id"] == "de-bund/HGB")
    assert hgb["color"] == hsl_to_hex(*MAIN_GROUP_HSL[5])


def test_assign_colors_unambiguous_meta_cluster():
    nodes = assign_colors(NODES, EDGES)
    hgb = next(n for n in nodes if n["id"] == "de-bund/HGB")
    assert hgb["meta_cluster"] == MAIN_GROUP_CLUSTER[5]


def test_assign_colors_single_group_refs_is_unambiguous():
    # StGB only references BGB (also group 4) → unambiguous
    nodes = assign_colors(NODES, EDGES)
    stgb = next(n for n in nodes if n["id"] == "de-bund/StGB")
    assert stgb["color"] == hsl_to_hex(*MAIN_GROUP_HSL[4])


# ---------------------------------------------------------------------------
# assign_colors — Rule 2 (bridging)
# ---------------------------------------------------------------------------


def test_assign_colors_bridging_differs_from_pure_hue():
    # BGB references both group 4 (StGB) and group 5 (HGB) → bridging blend
    nodes = assign_colors(NODES, EDGES)
    bgb = next(n for n in nodes if n["id"] == "de-bund/BGB")
    pure_group4 = hsl_to_hex(*MAIN_GROUP_HSL[4])
    assert bgb["color"] != pure_group4  # blended, not pure


def test_assign_colors_bridging_meta_cluster_uses_own_group():
    nodes = assign_colors(NODES, EDGES)
    bgb = next(n for n in nodes if n["id"] == "de-bund/BGB")
    assert bgb["meta_cluster"] == MAIN_GROUP_CLUSTER[4]


# ---------------------------------------------------------------------------
# assign_colors — Rule 3 (orphan)
# ---------------------------------------------------------------------------


def test_assign_colors_orphan_meta_cluster():
    nodes = assign_colors(NODES, EDGES)
    orphan = next(n for n in nodes if n["id"] == "de-bund/ORPHAN")
    assert orphan["meta_cluster"] == ORPHAN_CLUSTER


def test_assign_colors_orphan_color_not_none():
    nodes = assign_colors(NODES, EDGES)
    orphan = next(n for n in nodes if n["id"] == "de-bund/ORPHAN")
    assert orphan["color"] is not None
    assert orphan["color"].startswith("#")


def test_assign_colors_isolated_orphan_gets_default_color():
    # no citation of a coded law, no text vote
    isolated = [_node("de-bund/ISO", None)]
    nodes = assign_colors(isolated, [])
    assert nodes[0]["color"] == hsl_to_hex(*ORPHAN_HSL)
    assert nodes[0]["meta_cluster"] == ORPHAN_CLUSTER


def _color_of(nodes, nid):
    return next(n["color"] for n in nodes if n["id"] == nid)


def _cites(source, target, count=1):
    return {"source": source, "target": target, "type": "explicit", "weight": 1.0, "count": count}


def test_orphan_soft_edge_alone_gives_no_color():
    # the soft edges are for the layout; they pulled grey from law to law
    assert _color_of(assign_colors(NODES, EDGES), "de-bund/ORPHAN") == hsl_to_hex(*ORPHAN_HSL)


def test_orphan_takes_the_domain_of_the_law_it_cites():
    edges = [_cites("de-bund/ORPHAN", "de-bund/HGB")]
    assert _color_of(assign_colors(NODES, edges), "de-bund/ORPHAN") == hsl_to_hex(*MAIN_GROUP_HSL[5])


def test_orphan_without_citations_follows_the_text():
    votes = {"de-bund/ORPHAN": {"4": 1.0}}
    assert _color_of(assign_colors(NODES, [], text_votes=votes), "de-bund/ORPHAN") == hsl_to_hex(*MAIN_GROUP_HSL[4])


def test_orphan_is_pure_where_citations_and_text_agree():
    edges = [_cites("de-bund/ORPHAN", "de-bund/HGB")]
    votes = {"de-bund/ORPHAN": {"5": 1.0}}
    assert _color_of(assign_colors(NODES, edges, text_votes=votes), "de-bund/ORPHAN") == hsl_to_hex(*MAIN_GROUP_HSL[5])


def test_orphan_blends_where_citations_and_text_disagree():
    # citations say 5, text says 4: half each, the tie goes to the lower group,
    # which the floor lifts to 60 %
    edges = [_cites("de-bund/ORPHAN", "de-bund/HGB")]
    votes = {"de-bund/ORPHAN": {"4": 1.0}}
    expected = hsl_to_hex(*blend_hsl([(MAIN_GROUP_HSL[4], 0.6), (MAIN_GROUP_HSL[5], 0.4)]))
    assert _color_of(assign_colors(NODES, edges, text_votes=votes), "de-bund/ORPHAN") == expected


def test_orphan_color_ignores_other_orphans():
    # a law without a code is no evidence, whatever colour it was given itself
    nodes = NODES + [_node("de-bund/ORPHAN2", None)]
    edges = [_cites("de-bund/ORPHAN", "de-bund/HGB"), _cites("de-bund/ORPHAN2", "de-bund/ORPHAN")]
    assert _color_of(assign_colors(nodes, edges), "de-bund/ORPHAN2") == hsl_to_hex(*ORPHAN_HSL)


def test_orphan_color_does_not_depend_on_node_order():
    edges = [_cites("de-bund/ORPHAN", "de-bund/HGB"), _cites("de-bund/ORPHAN", "de-bund/BGB", 3)]
    votes = {"de-bund/ORPHAN": {"4": 0.4, "5": 0.6}}
    forward = assign_colors(NODES, edges, text_votes=votes)
    backward = assign_colors(NODES[::-1], edges[::-1], text_votes=votes)
    assert _color_of(forward, "de-bund/ORPHAN") == _color_of(backward, "de-bund/ORPHAN")


# ---------------------------------------------------------------------------
# Evidence helpers (Rule 3)
# ---------------------------------------------------------------------------

NODE_MAP = {n["id"]: n for n in NODES}


def test_citation_shares_count_how_often_a_law_is_named():
    edges = [_cites("x", "de-bund/BGB", 3), _cites("x", "de-bund/HGB", 1)]
    assert citation_shares(edges, NODE_MAP, hub_damping=0.0) == pytest.approx({4: 0.75, 5: 0.25})


def test_citation_shares_damp_much_cited_laws():
    node_map = {
        "hub": {**_node("hub", 1), "in_degree": 500},
        "special": {**_node("special", 7), "in_degree": 3},
    }
    shares = citation_shares([_cites("x", "hub"), _cites("x", "special")], node_map, hub_damping=2.0)
    assert shares[7] > 0.8 > 0.2 > shares[1]


def test_citation_shares_skip_soft_edges_uncoded_and_unknown_targets():
    edges = [
        {"source": "x", "target": "de-bund/BGB", "type": "soft", "weight": 0.1},
        _cites("x", "de-bund/ORPHAN"),
        _cites("x", "eu/CELEX:32016R0679"),
    ]
    assert citation_shares(edges, NODE_MAP, hub_damping=2.0) == {}


def test_combine_evidence_counts_both_halves_equally():
    assert combine_evidence({6: 1.0}, {6: 0.4, 3: 0.6}) == pytest.approx({3: 0.3, 6: 0.7})


def test_combine_evidence_one_side_missing():
    assert combine_evidence({}, {4: 1.0}) == {4: 1.0}
    assert combine_evidence({4: 1.0}, {}) == {4: 1.0}
    assert combine_evidence({}, {}) == {}


def test_with_floor_lifts_the_strongest_group():
    shares = with_floor({1: 0.4, 8: 0.3, 7: 0.3}, 0.6)
    assert shares == pytest.approx({1: 0.6, 8: 0.2, 7: 0.2})


def test_with_floor_leaves_a_clear_majority_alone():
    assert with_floor({6: 0.8, 3: 0.2}, 0.6) == {6: 0.8, 3: 0.2}
    assert with_floor({6: 1.0}, 0.6) == {6: 1.0}
    assert with_floor({}, 0.6) == {}


def test_with_floor_zero_is_free_mixing():
    assert with_floor({1: 0.5, 8: 0.5}, 0.0) == {1: 0.5, 8: 0.5}


# ---------------------------------------------------------------------------
# assign_colors — general
# ---------------------------------------------------------------------------


def test_assign_colors_all_nodes_get_color():
    nodes = assign_colors(NODES, EDGES)
    for n in nodes:
        assert n["color"] is not None


def test_assign_colors_does_not_mutate_input():
    import copy
    original = copy.deepcopy(NODES)
    assign_colors(NODES, EDGES)
    for orig, current in zip(original, NODES):
        assert orig["color"] == current["color"]


def test_assign_colors_custom_palette():
    custom_hsl = {g: (0, 0, 50) for g in range(1, 10)}  # all gray
    custom_cluster = {g: "gray-group" for g in range(1, 10)}
    nodes = assign_colors(NODES, EDGES, group_hsl=custom_hsl, group_cluster=custom_cluster)
    hgb = next(n for n in nodes if n["id"] == "de-bund/HGB")
    assert hgb["color"] == hsl_to_hex(0, 0, 50)


# ---------------------------------------------------------------------------
# build_meta_taxonomy
# ---------------------------------------------------------------------------


def test_build_meta_taxonomy_has_fna_key():
    tax = build_meta_taxonomy()
    assert "FNA" in tax


def test_build_meta_taxonomy_has_nine_groups():
    tax = build_meta_taxonomy()
    assert len(tax["FNA"]) == 9


def test_build_meta_taxonomy_group_schema():
    tax = build_meta_taxonomy()
    for key, entry in tax["FNA"].items():
        assert "cluster" in entry
        assert "color" in entry
        assert entry["color"].startswith("#")


def test_build_meta_taxonomy_string_keys():
    tax = build_meta_taxonomy()
    for key in tax["FNA"]:
        assert isinstance(key, str)


def test_merge_layout_copies_flat_map_when_present():
    layout = {NODES[0]["id"]: {"x": 1.0, "y": 2.0, "z": 3.0, "fx": 4.0, "fy": 5.0}}
    merged = merge_layout(NODES, layout)[0]
    assert (merged["fx"], merged["fy"]) == (4.0, 5.0)
    assert "fx" not in merge_layout(NODES, LAYOUT)[0]


@pytest.mark.parametrize("fna_code, law, cluster", [
    ("51-1", "Soldatengesetz", "defense"),
    ("610-1-3", "Abgabenordnung", "finance"),
    ("7100-1", "Gewerbeordnung", "commercial-law"),
    ("801-7", "Betriebsverfassungsgesetz", "labor-social"),
    ("9231-1", "Straßenverkehrsgesetz", "transport"),
])
def test_cluster_key_matches_the_fna_main_group(fna_code, law, cluster):
    # the first digit of the FNA code is the main group; these are real codes
    assert MAIN_GROUP_CLUSTER[int(fna_code[0])] == cluster, law
