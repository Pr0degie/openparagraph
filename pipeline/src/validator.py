"""Stage 17: is the generated data fit to be published? (ADR 019)

Pure checks on the loaded files. `validate` returns one line per kind of
problem, each with an example; an empty list means the data is sound.
"""
from __future__ import annotations

import math
import re
from collections import Counter
from collections.abc import Callable

from .slim_edges import slim_edges

_COLOR = re.compile(r"#[0-9a-f]{6}", re.I)


def _is_str(v) -> bool:
    return isinstance(v, str) and v != ""


def _is_text(v) -> bool:
    return isinstance(v, str)  # may be empty: that is the source's business


def _is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _is_number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _or_none(check: Callable) -> Callable:
    return lambda v: v is None or check(v)


def _is_classification(v) -> bool:
    return (
        isinstance(v, dict) and set(v) == {"scheme", "code", "main_group"} and _is_str(v["scheme"])
        and (v["code"] is None and v["main_group"] is None or _is_str(v["code"]) and _is_int(v["main_group"]))
    )


# The shapes of ARCHITECTURE.md §5: field → check. A field that is in neither
# table is an error too, so the two cannot drift apart unnoticed.
NODE = {
    "id": _is_str, "slug": _is_str, "jurisdiction": _is_str,
    "jurabk": _or_none(_is_text), "title": _or_none(_is_text),
    "classification": _is_classification, "meta_cluster": _is_str,
    "created_at": _or_none(_is_str), "repealed_at": _or_none(_is_str),
    "x": _is_number, "y": _is_number,
    "color": lambda v: isinstance(v, str) and _COLOR.fullmatch(v) is not None,
    "size": _is_number, "degree": _is_int, "in_degree": _is_int,
}
NODE_OPTIONAL = {"z": _is_number, "fx": _is_number, "fy": _is_number}
EDGE = {
    "source": _is_str, "target": _is_str, "type": lambda v: v in ("explicit", "soft"),
    "weight": _is_number, "valid_from": _or_none(_is_str), "valid_to": _or_none(_is_str),
}
EDGE_OPTIONAL = {"count": _is_int}


def _schema_errors(item: dict, required: dict, optional: dict) -> list[str]:
    errors = [f"{key} missing" for key in required if key not in item]
    for key, value in item.items():
        check = required.get(key) or optional.get(key)
        if check is None:
            errors.append(f"{key} unknown")
        elif not check(value):
            errors.append(f"{key} = {value!r}")
    return errors


def _check_schema(nodes: list[dict], edges: list[dict], jurisdiction: str) -> list[str]:
    problems = []
    in_place = {**NODE, "jurisdiction": lambda v: v == jurisdiction}
    broken = [(n.get("id"), errs) for n in nodes if (errs := _schema_errors(n, in_place, NODE_OPTIONAL))]
    if broken:
        problems.append(f"nodes: {len(broken)} break the schema, e.g. {broken[0][0]}: {', '.join(broken[0][1])}")
    broken = [
        (f"{e.get('source')} -> {e.get('target')}", errs)
        for e in edges if (errs := _schema_errors(e, EDGE, EDGE_OPTIONAL))
    ]
    if broken:
        problems.append(f"edges: {len(broken)} break the schema, e.g. {broken[0][0]}: {', '.join(broken[0][1])}")
    return problems


def _check_counts(nodes: list[dict], edges: list[dict], limits: dict) -> list[str]:
    problems = []
    if not limits["min_nodes"] <= len(nodes) <= limits["max_nodes"]:
        problems.append(f"{len(nodes)} laws, expected {limits['min_nodes']} to {limits['max_nodes']}")
    references = sum(e["type"] == "explicit" for e in edges)
    if not limits["min_references"] <= references <= limits["max_references"]:
        problems.append(
            f"{references} references, expected {limits['min_references']} to {limits['max_references']}"
        )
    no_code = sum(n["classification"]["code"] is None for n in nodes) / max(len(nodes), 1)
    if no_code > limits["max_no_code_ratio"]:
        problems.append(
            f"{no_code:.1%} of the laws have no FNA code, at most {limits['max_no_code_ratio']:.1%}"
            .replace("%", " %")
        )
    return problems


def _check_links(
    nodes: list[dict], edges: list[dict], slim: list[dict], resolver: dict[str, str], texts: set[str],
    jurisdiction: str,
) -> list[str]:
    problems = []
    ids = Counter(n["id"] for n in nodes)
    twice = [nid for nid, count in ids.items() if count > 1]
    if twice:
        problems.append(f"nodes: {len(twice)} ids used twice, e.g. {twice[0]}")

    # A reference may leave the jurisdiction (an EU act, say); inside it, both ends must exist.
    home = f"{jurisdiction}/"
    dangling = [
        e for e in edges
        if e["source"] not in ids or (e["target"] not in ids and e["target"].startswith(home))
    ]
    if dangling:
        problems.append(
            f"edges: {len(dangling)} with an unknown end, e.g. {dangling[0]['source']} -> {dangling[0]['target']}"
        )

    softened = {e["source"] for e in edges if e["type"] == "soft"}
    adrift = [n["id"] for n in nodes if n["classification"]["code"] is None and n["id"] not in softened]
    if adrift:
        problems.append(f"edges: {len(adrift)} laws without an FNA code have no soft edge, e.g. {adrift[0]}")

    if slim != slim_edges(edges):
        problems.append("edges-slim.json does not match edges.json")

    if not resolver:
        problems.append("resolver: empty")
    lost = [(name, nid) for name, nid in resolver.items() if nid not in ids]
    if lost:
        problems.append(f"resolver: {len(lost)} entries point to no law, e.g. {lost[0][0]!r} -> {lost[0][1]}")

    silent = [n["slug"] for n in nodes if n["slug"] not in texts]
    if silent:
        problems.append(f"texts: {len(silent)} laws without a file, e.g. {silent[0]}")
    return problems


def validate(
    nodes: list[dict],
    edges: list[dict],
    slim: list[dict],
    resolver: dict[str, str],
    texts: set[str],
    jurisdiction: str,
    limits: dict,
) -> list[str]:
    """`texts` holds the slugs that have a text file, `limits` is the config's `validation` section."""
    problems = _check_schema(nodes, edges, jurisdiction)
    if problems:
        return problems  # the other checks read the fields this one found missing or wrong
    return _check_counts(nodes, edges, limits) + _check_links(
        nodes, edges, slim, resolver, texts, jurisdiction
    )
