# ABOUTME: Pure functions that turn rows read from Wikidata into the myth graph.
# ABOUTME: No network and no files: the loader fetches, these decide, the tests drive them.
"""The myth graph's model.

Nodes are dicts ``{"label", "key", "props"}`` and relationships ``{"type", "start", "end",
"props"}``, keyed by a Wikidata id for figures and stories and by a short key for pantheons,
cultures, continents and motifs.
"""

from __future__ import annotations

import re
from collections import deque
from typing import Any

MYTHIC = re.compile(
    r"\b(god|goddess|deity|deities|spirit|mytholog\w*|legend\w*|hero\w*|trickster|creature|"
    r"monster|demigod|divinity)\b",
    re.IGNORECASE,
)
MEDIA = re.compile(
    r"\b(film|novel|album|song|book|journal|video game|band|episode|painting|magazine|"
    r"television|comic|manga|anime|character in|ship|asteroid)\b",
    re.IGNORECASE,
)
POINT = re.compile(r"^Point\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)$")
FAMILY = {"P22": "father", "P25": "mother", "P40": "child", "P26": "spouse"}


def classify_kind(class_labels: list[str], description: str, kinds: dict[str, str]) -> str:
    """Return god, hero or creature from a figure's class labels, then its description."""
    for text in ([" ".join(class_labels)] if class_labels else []) + [description]:
        for kind in ("god", "hero", "creature"):
            if re.search(kinds[kind], text, re.IGNORECASE):
                return kind
    return "figure"


def matches_terms(description: str, terms: str) -> bool:
    """True when a description names the culture and a mythic role, and is not a work of media."""
    return bool(
        re.search(terms, description, re.IGNORECASE)
        and MYTHIC.search(description)
        and not MEDIA.search(description)
    )


def parse_point(wkt: str) -> tuple[float, float]:
    """Read Wikidata's ``Point(lon lat)`` into ``(lon, lat)``."""
    m = POINT.match(wkt.strip())
    if not m:
        raise ValueError(f"not a Wikidata point: {wkt!r}")
    return float(m.group(1)), float(m.group(2))


def family_edges(rows: list[tuple[str, str, str]]) -> list[tuple[str, str, str]]:
    """Turn (subject, property, object) family statements into PARENT_OF and SPOUSE_OF edges."""
    edges: set[tuple[str, str, str]] = set()
    for subject, prop, obj in rows:
        if prop not in FAMILY:
            raise ValueError(f"{prop} is not a family property")
        if subject == obj:
            continue
        if prop in ("P22", "P25"):
            edges.add(("PARENT_OF", obj, subject))
        elif prop == "P40":
            edges.add(("PARENT_OF", subject, obj))
        else:
            a, b = sorted((subject, obj))
            edges.add(("SPOUSE_OF", a, b))
    return sorted(edges)


def same_figure_pairs(rows: list[tuple[str, str]]) -> list[tuple[str, str]]:
    """Undirected, deduplicated "said to be the same as" pairs, without self links."""
    return sorted({tuple(sorted(r)) for r in rows if r[0] != r[1]})  # type: ignore[misc]


def assign_homes(
    qids: list[str],
    members: dict[str, list[str]],
    edges: list[tuple[str, str, str]],
    order: list[str],
) -> dict[str, str]:
    """Give each figure a home pantheon: its own membership first, else the nearest member's.

    Membership in several pantheons resolves to the first in ``order``. A figure with no
    member reachable through family edges has no home and is left out of the result.
    """
    rank = {key: i for i, key in enumerate(order)}
    homes = {q: min(ps, key=lambda p: rank.get(p, len(rank))) for q, ps in members.items() if ps}
    neighbors: dict[str, list[str]] = {}
    for _, a, b in edges:
        neighbors.setdefault(a, []).append(b)
        neighbors.setdefault(b, []).append(a)
    queue = deque(q for q in qids if q in homes)
    while queue:
        q = queue.popleft()
        for n in sorted(neighbors.get(q, [])):
            if n not in homes:
                homes[n] = homes[q]
                queue.append(n)
    return {q: homes[q] for q in qids if q in homes}


def _node(label: str, key: str, **props: Any) -> dict[str, Any]:
    return {"label": label, "key": key, "props": props}


def _rel(type_: str, start: str, end: str, **props: Any) -> dict[str, Any]:
    return {"type": type_, "start": start, "end": end, "props": props}


def build_graph(
    *,
    config: dict[str, Any],
    figures: dict[str, dict[str, Any]],
    members: dict[str, list[str]],
    family: list[tuple[str, str, str]],
    same_as: list[tuple[str, str]],
    regions: dict[str, dict[str, Any]],
    stories: dict[str, dict[str, Any]],
    kinds: dict[str, str],
) -> dict[str, list[dict[str, Any]]]:
    """Assemble every node and relationship of the myth graph from the collected rows."""
    nodes: list[dict[str, Any]] = []
    rels: list[dict[str, Any]] = []
    order = [p["key"] for p in config["pantheons"]]
    homes = assign_homes(sorted(figures), members, family, order)

    for key, name in config["continents"].items():
        nodes.append(_node("Continent", key, name=name))
    for culture in config["pantheons"] + config["extra_cultures"]:
        region = regions.get(culture["region"])
        if region is None:
            raise ValueError(
                f"no coordinates read for {culture['key']}'s region {culture['region']}"
            )
        nodes.append(_node("Culture", culture["key"], name=culture["name"], place=culture["place"],
                           region=culture["region"], lon=region["lon"], lat=region["lat"],
                           continent=culture["continent"]))
        rels.append(_rel("IN", culture["key"], culture["continent"]))
    for p in config["pantheons"]:
        nodes.append(_node("Pantheon", p["key"], name=p["name"], continent=p["continent"]))
        rels.append(_rel("OF_CULTURE", p["key"], p["key"]))

    for qid, f in sorted(figures.items()):
        nodes.append(_node(
            "Figure", qid, name=f["name"], description=f["description"],
            sitelinks=f["sitelinks"],
            kind=classify_kind(f["class_labels"], f["description"], kinds),
            home=homes.get(qid),
        ))
        for p in members.get(qid, []):
            rels.append(_rel("MEMBER_OF", qid, p))
    for type_, a, b in family:
        if a in figures and b in figures:
            rels.append(_rel(type_, a, b))
    for a, b in same_as:
        if a in figures and b in figures:
            rels.append(_rel("SAME_FIGURE_AS", a, b, source="wikidata",
                             cross=homes.get(a) != homes.get(b)))

    for m in config["role_motifs"]:
        nodes.append(_node("Motif", m["key"], name=m["name"], type="role"))
        for qid, f in sorted(figures.items()):
            if m["class"] in f["class_ids"]:
                rels.append(_rel("EMBODIES", qid, m["key"]))
    for m in config["story_motifs"]:
        nodes.append(_node("Motif", m["key"], name=m["name"], type="story"))
        for s in m["stories"]:
            story = stories[s["qid"]]
            nodes.append(
                _node("Story", s["qid"], name=story["name"], description=story["description"])
            )
            rels.append(_rel("HAS_MOTIF", s["qid"], m["key"]))
            rels.append(_rel("TOLD_IN", s["qid"], s["culture"]))
            for fq in s["figures"]:
                if fq not in figures:
                    raise ValueError(
                        f"story {s['qid']} names figure {fq}, which the graph does not hold"
                    )
                rels.append(_rel("APPEARS_IN", fq, s["qid"]))
    return {"nodes": nodes, "rels": rels}
