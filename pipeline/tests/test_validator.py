"""Stage 17 on a small, sound data set — and on the ways it can be broken."""
import copy
import math

import pytest

from src.slim_edges import slim_edges
from src.validator import validate

LIMITS = {
    "min_nodes": 2, "max_nodes": 4,
    "min_references": 1, "max_references": 3,
    "max_no_code_ratio": 0.5,
}


def _node(slug: str, jurabk: str, code: str | None) -> dict:
    return {
        "id": f"de-bund/{jurabk}", "slug": slug, "jurisdiction": "de-bund",
        "jurabk": jurabk, "title": f"Gesetz {jurabk}",
        "classification": {"scheme": "FNA", "code": code, "main_group": int(code[0]) if code else None},
        "meta_cluster": "civil-law" if code else "unclassified",
        "created_at": "1900-01-01", "repealed_at": None,
        "x": 1.0, "y": -2.0, "z": 0.5, "fx": 3.0, "fy": 4.0,
        "color": "#f2a436", "size": 2.0, "degree": 1, "in_degree": 0,
    }


def _edge(source: str, target: str, type_: str = "explicit") -> dict:
    edge = {
        "source": f"de-bund/{source}", "target": f"de-bund/{target}", "type": type_,
        "weight": 1.0 if type_ == "explicit" else 0.1, "valid_from": None, "valid_to": None,
    }
    return {**edge, "count": 2} if type_ == "explicit" else edge


@pytest.fixture
def data() -> dict:
    edges = [_edge("ZPO", "BGB"), _edge("BGB", "ZPO"), _edge("NoCode", "BGB", "soft")]
    return copy.deepcopy({
        "nodes": [_node("bgb", "BGB", "400-2"), _node("zpo", "ZPO", "310-4"), _node("nocode", "NoCode", None)],
        "edges": edges,
        "slim": slim_edges(edges),
        "resolver": {"bgb": "de-bund/BGB", "zivilprozessordnung": "de-bund/ZPO"},
        "texts": {"bgb", "zpo", "nocode"},
        "jurisdiction": "de-bund",
        "limits": dict(LIMITS),
    })


def test_sound_data_has_no_problems(data):
    assert validate(**data) == []


def _problem(data: dict) -> str:
    problems = validate(**data)
    assert problems, "expected a problem"
    return "\n".join(problems)


def test_too_few_and_too_many_laws(data):
    data["limits"]["min_nodes"] = 4
    assert "3 laws, expected 4 to 4" in _problem(data)
    data["limits"].update(min_nodes=1, max_nodes=2)
    assert "3 laws, expected 1 to 2" in _problem(data)


def test_too_few_references_soft_edges_do_not_count(data):
    data["limits"]["min_references"] = 3
    assert "2 references, expected 3 to 3" in _problem(data)


def test_too_many_laws_without_a_code(data):
    data["limits"]["max_no_code_ratio"] = 0.3
    assert "33.3 % of the laws have no FNA code, at most 30.0 %" in _problem(data)


def test_dangling_resolver_entry(data):
    data["resolver"]["hgb"] = "de-bund/HGB"
    assert "resolver: 1 entries point to no law, e.g. 'hgb' -> de-bund/HGB" in _problem(data)


def test_empty_resolver(data):
    data["resolver"] = {}
    assert "resolver: empty" in _problem(data)


def test_dangling_edge(data):
    data["edges"].append(_edge("BGB", "HGB", "soft"))
    assert "edges: 1 with an unknown end, e.g. de-bund/BGB -> de-bund/HGB" in _problem(data)


def test_a_target_in_another_jurisdiction_is_allowed(data):
    edge = {**_edge("BGB", "x"), "target": "eu/CELEX:32016R0679"}
    data["edges"].append(edge)
    data["slim"] = slim_edges(data["edges"])
    assert validate(**data) == []


def test_two_laws_with_one_id(data):
    data["nodes"][1]["id"] = "de-bund/BGB"
    assert "nodes: 1 ids used twice, e.g. de-bund/BGB" in _problem(data)


def test_law_without_its_text_file(data):
    data["texts"].discard("zpo")
    assert "texts: 1 laws without a file, e.g. zpo" in _problem(data)


def test_law_without_code_and_without_soft_edges(data):
    data["edges"] = [e for e in data["edges"] if e["type"] == "explicit"]
    assert "edges: 1 laws without an FNA code have no soft edge, e.g. de-bund/NoCode" in _problem(data)


def test_slim_file_out_of_step(data):
    data["slim"].pop()
    assert "edges-slim.json does not match edges.json" in _problem(data)


@pytest.mark.parametrize("field, value", [
    ("x", None), ("x", math.nan), ("size", "2"), ("title", 7), ("color", "red"), ("in_degree", True),
    ("jurisdiction", "DE-BUND"), ("classification", {"scheme": "FNA", "code": "400-2"}),
])
def test_node_field_of_the_wrong_kind(data, field, value):
    data["nodes"][0][field] = value
    assert "nodes: 1 break the schema, e.g. de-bund/BGB:" in _problem(data)


def test_missing_and_unknown_fields(data):
    del data["nodes"][0]["slug"]
    data["edges"][0]["jurisdiction"] = "de-bund"
    text = _problem(data)
    assert "de-bund/BGB: slug missing" in text
    assert "jurisdiction unknown" in text


def test_optional_fields_may_be_absent(data):
    for key in ("z", "fx", "fy"):
        del data["nodes"][0][key]
    assert validate(**data) == []


def test_unknown_edge_type(data):
    data["edges"][0]["type"] = "implicit"
    assert "edges: 1 break the schema" in _problem(data)


def test_broken_schema_does_not_hide_as_a_crash(data):
    data["nodes"][0] = {"id": None}
    data["edges"][0] = {}
    assert "break the schema" in _problem(data)
