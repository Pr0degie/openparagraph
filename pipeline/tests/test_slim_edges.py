"""The edge file for the frontend: references only, nothing empty, one line."""
import json

from src.slim_edges import slim_edges, slim_edges_json

EXPLICIT = {
    "source": "de-bund/ZPO", "target": "de-bund/BGB", "type": "explicit",
    "weight": 1.0, "count": 4, "valid_from": None, "valid_to": None,
}
SOFT = {
    "source": "de-bund/X", "target": "de-bund/BGB", "type": "soft",
    "weight": 0.1, "valid_from": None, "valid_to": None,
}


def test_keeps_references_and_drops_soft_edges_and_nulls():
    assert slim_edges([EXPLICIT, SOFT]) == [
        {"source": "de-bund/ZPO", "target": "de-bund/BGB", "type": "explicit", "weight": 1.0, "count": 4},
    ]


def test_a_filled_field_survives():
    dated = {**EXPLICIT, "valid_from": "2021-04-01"}
    assert slim_edges([dated])[0]["valid_from"] == "2021-04-01"


def test_order_is_kept_and_the_input_left_alone():
    second = {**EXPLICIT, "source": "de-bund/AO"}
    edges = [EXPLICIT, SOFT, second]
    before = json.dumps(edges)
    assert [e["source"] for e in slim_edges(edges)] == ["de-bund/ZPO", "de-bund/AO"]
    assert json.dumps(edges) == before


def test_written_without_indentation_and_with_real_umlauts():
    text = slim_edges_json([{**EXPLICIT, "target": "de-bund/1-DM-GoldmünzG"}])
    assert "\n" not in text and ": " not in text
    assert "GoldmünzG" in text
    assert json.loads(text)[0]["target"] == "de-bund/1-DM-GoldmünzG"
