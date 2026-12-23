"""Three-rule FNA color logic for graph nodes (ARCHITECTURE.md §6).

Rule 1 — FNA-unambiguous: law has FNA code, hard out-edges target a single group
          (or none) → pure main-group hue.
Rule 2 — FNA-bridging: hard out-edges span multiple groups → weighted HSL blend,
          proportional to out-edge counts per group.
Rule 3 — no FNA code (ADR 016): blend of the main-group hues the law's evidence
          points to. Evidence is half citations (the coded laws it cites,
          much-cited ones damped), half text (its most similar coded laws,
          from stage 10's text votes). The strongest group gets at least
          `floor` of the weight, so the base tone stays recognisable.

Only laws with an official code count as evidence. A derived colour is never
passed on — that is what once spread grey from neighbour to neighbour and made
the result depend on the order of the nodes.
"""

import colorsys
import math

# Base HSL palette for the nine main groups of the Fundstellennachweis A, by
# group number (the first digit of the FNA code).
# H ∈ [0, 360), S and L ∈ [0, 100].  Chosen for visibility on a dark background.
# Will be superseded once the FNA taxonomy PDF is fully parsed (Stage 05 enrichment).
MAIN_GROUP_HSL: dict[int, tuple[float, float, float]] = {
    1: (224, 90, 62),   # Staats- und Verfassungsrecht → blue
    2: (185, 72, 50),   # Verwaltung                   → teal
    3: (350, 80, 55),   # Rechtspflege                 → crimson
    4: (35,  88, 58),   # Zivilrecht und Strafrecht    → amber
    5: (140, 68, 48),   # Verteidigung                 → green
    6: (70,  75, 52),   # Finanzwesen                  → yellow-green
    7: (275, 68, 60),   # Wirtschaftsrecht             → violet
    8: (310, 72, 58),   # Arbeit und Soziales          → magenta
    9: (200, 30, 55),   # Verkehr und Post             → slate-blue
}

# Cluster keys follow the same numbering. Until ADR 012 noticed, groups 5–9
# carried the names of a different list (5 was "commercial-law", 9 "other"),
# so e.g. the tax code sat in "labor-social". The hues stay with their numbers.
MAIN_GROUP_CLUSTER: dict[int, str] = {
    1: "state-law",
    2: "admin-law",
    3: "justice",
    4: "civil-law",
    5: "defense",
    6: "finance",
    7: "commercial-law",
    8: "labor-social",
    9: "transport",
}

ORPHAN_HSL: tuple[float, float, float] = (200, 20, 50)  # neutral slate for isolated orphans
ORPHAN_CLUSTER = "unclassified"


# ---------------------------------------------------------------------------
# Color helpers
# ---------------------------------------------------------------------------


def hsl_to_hex(h: float, s: float, light: float) -> str:
    """Convert HSL (h°, s%, l%) to '#rrggbb'."""
    r, g, b = colorsys.hls_to_rgb(h / 360.0, light / 100.0, s / 100.0)
    return "#{:02x}{:02x}{:02x}".format(round(r * 255), round(g * 255), round(b * 255))


def blend_hsl(
    colors_weights: list[tuple[tuple[float, float, float], float]],
) -> tuple[float, float, float]:
    """
    Weighted blend of HSL colors.

    Hue: circular mean (avoids 0°/360° discontinuity).
    S and L: linear weighted mean.

    colors_weights: list of ((h, s, l), weight).  Returns (h, s, l).
    """
    total = sum(w for _, w in colors_weights)
    if not colors_weights or total == 0.0:
        return ORPHAN_HSL

    sin_h = sum(math.sin(math.radians(h)) * w for (h, _s, _l), w in colors_weights)
    cos_h = sum(math.cos(math.radians(h)) * w for (h, _s, _l), w in colors_weights)
    hue = math.degrees(math.atan2(sin_h, cos_h)) % 360.0

    sat = sum(s * w for (_h, s, _l), w in colors_weights) / total
    lig = sum(light * w for (_h, _s, light), w in colors_weights) / total

    return (hue, sat, lig)


# ---------------------------------------------------------------------------
# Evidence for laws without a code (Rule 3)
# ---------------------------------------------------------------------------


def citation_shares(
    out_edges: list[dict],
    node_map: dict[str, dict],
    hub_damping: float,
) -> dict[int, float]:
    """Shares per main group among the coded laws a law cites.

    Each cited law counts as often as it is named, divided by
    log(2 + in_degree) ** hub_damping: GG or BGB are cited from every domain
    and say little about the citing law's own. Empty without a coded target.
    """
    tally: dict[int, float] = {}
    for e in out_edges:
        target = node_map.get(e["target"])
        if e["type"] != "explicit" or target is None or e["target"] == e["source"]:
            continue
        g = target["classification"].get("main_group")
        if g is None:
            continue
        weight = (e.get("count") or 1) / math.log(2 + (target.get("in_degree") or 0)) ** hub_damping
        tally[g] = tally.get(g, 0.0) + weight
    total = sum(tally.values())
    return {g: w / total for g, w in tally.items()} if total else {}


def combine_evidence(citations: dict[int, float], text: dict[int, float]) -> dict[int, float]:
    """Citations and text count half each; if one is missing the other decides."""
    if not citations or not text:
        return dict(citations or text)
    return {g: (citations.get(g, 0.0) + text.get(g, 0.0)) / 2 for g in sorted(set(citations) | set(text))}


def with_floor(shares: dict[int, float], floor: float) -> dict[int, float]:
    """Give the strongest group at least `floor` of the weight, scaling the rest down.

    Two domains in equal parts can blend into the hue of a third (blue + magenta
    = the violet of another group). With a floor the base tone stays. Ties go
    to the lower group number.
    """
    if not shares:
        return {}
    top = min(shares, key=lambda g: (-shares[g], g))
    rest = sum(w for g, w in shares.items() if g != top)
    if shares[top] >= floor or rest == 0.0:
        return dict(shares)
    return {g: (floor if g == top else w / rest * (1.0 - floor)) for g, w in shares.items()}


# ---------------------------------------------------------------------------
# Main assignment logic
# ---------------------------------------------------------------------------


def assign_colors(
    nodes: list[dict],
    edges: list[dict],
    group_hsl: dict[int, tuple[float, float, float]] | None = None,
    group_cluster: dict[int, str] | None = None,
    text_votes: dict[str, dict] | None = None,
    floor: float = 0.6,
    hub_damping: float = 2.0,
) -> list[dict]:
    """
    Apply three-rule color logic and return an updated copy of nodes.

    `text_votes` is stage 10's {node id: {main group: share}} for the laws
    without a code; `floor` and `hub_damping` tune Rule 3 (see module docstring).
    """
    if group_hsl is None:
        group_hsl = MAIN_GROUP_HSL
    if group_cluster is None:
        group_cluster = MAIN_GROUP_CLUSTER

    node_map = {n["id"]: n for n in nodes}

    edges_by_source: dict[str, list[dict]] = {}
    for e in edges:
        edges_by_source.setdefault(e["source"], []).append(e)

    color_map: dict[str, str] = {}
    cluster_map: dict[str, str] = {}

    # Pass 1: classified nodes (Rules 1 + 2)
    for node in nodes:
        nid = node["id"]
        own_group: int | None = node["classification"].get("main_group")
        if own_group is None:
            continue

        hard_out = [e for e in edges_by_source.get(nid, []) if e["type"] == "explicit"]

        group_counts: dict[int, int] = {}
        for e in hard_out:
            tgt = node_map.get(e["target"])
            if tgt is None:
                continue
            tgt_group: int | None = tgt["classification"].get("main_group")
            if tgt_group is not None:
                group_counts[tgt_group] = group_counts.get(tgt_group, 0) + 1

        if len(group_counts) <= 1:
            # Rule 1: unambiguous
            hsl = group_hsl.get(own_group, ORPHAN_HSL)
        else:
            # Rule 2: bridging — blend target groups by out-edge count
            pairs = [(group_hsl.get(g, ORPHAN_HSL), float(c)) for g, c in group_counts.items()]
            hsl = blend_hsl(pairs)

        color_map[nid] = hsl_to_hex(*hsl)
        cluster_map[nid] = group_cluster.get(own_group, "other")

    # Pass 2: laws without a code (Rule 3)
    text_votes = text_votes or {}
    for node in nodes:
        nid = node["id"]
        if nid in color_map:
            continue

        text = {int(g): float(share) for g, share in text_votes.get(nid, {}).items()}
        citations = citation_shares(edges_by_source.get(nid, []), node_map, hub_damping)
        shares = with_floor(combine_evidence(citations, text), floor)

        pairs = [(group_hsl.get(g, ORPHAN_HSL), w) for g, w in sorted(shares.items())]
        hsl = blend_hsl(pairs) if pairs else ORPHAN_HSL
        color_map[nid] = hsl_to_hex(*hsl)
        cluster_map[nid] = ORPHAN_CLUSTER

    return [
        {
            **node,
            "color": color_map.get(node["id"], hsl_to_hex(*ORPHAN_HSL)),
            "meta_cluster": cluster_map.get(node["id"], ORPHAN_CLUSTER),
        }
        for node in nodes
    ]


def merge_layout(
    nodes: list[dict],
    layout: dict[str, dict],
) -> list[dict]:
    """Copy x/y (and z and the flat map's fx/fy, if present) from layout.json into each node.

    Missing entries get x=y=0. z, fx and fy are only added when the layout
    carries them, so layouts without them produce the same node output as before.
    """
    out = []
    for node in nodes:
        entry = layout.get(node["id"], {})
        merged = {**node, "x": entry.get("x", 0.0), "y": entry.get("y", 0.0)}
        for key in ("z", "fx", "fy"):
            if key in entry:
                merged[key] = entry[key]
        out.append(merged)
    return out


def build_meta_taxonomy(
    group_hsl: dict[int, tuple[float, float, float]] | None = None,
    group_cluster: dict[int, str] | None = None,
) -> dict:
    """
    Build data/_global/meta-taxonomy.json content.
    Maps FNA main_group int → {cluster, color} for the frontend.
    """
    if group_hsl is None:
        group_hsl = MAIN_GROUP_HSL
    if group_cluster is None:
        group_cluster = MAIN_GROUP_CLUSTER

    return {
        "FNA": {
            str(g): {
                "cluster": group_cluster.get(g, "other"),
                "color": hsl_to_hex(*hsl),
            }
            for g, hsl in group_hsl.items()
        }
    }
