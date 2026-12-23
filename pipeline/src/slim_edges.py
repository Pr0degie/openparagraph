"""The edge list as the frontend needs it (ADR 018)."""

import json


def slim_edges(edges: list[dict]) -> list[dict]:
    """The explicit edges, in the same order, without their null fields.

    The frontend draws references only; the soft edges are a layout aid.
    """
    return [
        {key: value for key, value in edge.items() if value is not None}
        for edge in edges
        if edge.get("type") == "explicit"
    ]


def slim_edges_json(edges: list[dict]) -> str:
    return json.dumps(slim_edges(edges), ensure_ascii=False, separators=(",", ":"))
