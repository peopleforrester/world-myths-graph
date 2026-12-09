# ABOUTME: The loader: reads pantheons, figures, families, motifs and stories from Wikidata.
# ABOUTME: Run `uv run python -m pipeline.load`; it fails loudly on any id or label it cannot confirm.
"""Load the myth graph from Wikidata.

Steps, each with a progress bar: pantheon members (by class and by description), their
entities, one hop of family, the class labels that decide each figure's kind, the regions
that place each culture on the map, and the stories of each story motif.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import logging
import sys
from pathlib import Path
from typing import Any

import yaml
from tqdm import tqdm

from pipeline import model
from pipeline.wikidata import Wikidata, claim_ids, claim_point, description, label

log = logging.getLogger("pipeline.load")

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "pipeline" / "wikidata.yaml"
MAX_NODES = 20_000
MAX_RELS = 60_000
SEARCH_ROLES = "god OR goddess OR deity OR spirit OR mythology OR legendary OR hero OR trickster"


def class_members(wd: Wikidata, classes: list[str]) -> list[str]:
    """Instances of each class and of its direct subclasses, read through search statements.

    The search index's ``haswbstatement`` reads the same P31 and P279 statements as SPARQL, and
    stays usable when the query service is throttled.
    """
    found: set[str] = set()
    for c in classes:
        subclasses = [s for s in wd.search(f"haswbstatement:P279={c}") if s.startswith("Q")]
        group = [c, *subclasses]
        for i in range(0, len(group), 20):
            either = "|".join(f"P31={cls}" for cls in group[i:i + 20])
            found |= {q for q in wd.search(f"haswbstatement:{either}", pages=20)
                      if q.startswith("Q")}
    return sorted(found)


def mythology_members(wd: Wikidata, mythology: str) -> list[str]:
    """Items "from narrative universe" (P1080) the mythology."""
    return sorted(q for q in wd.search(f"haswbstatement:P1080={mythology}") if q.startswith("Q"))


def term_members(wd: Wikidata, terms: str) -> list[str]:
    """Items whose English description names the culture and a mythic role."""
    words = " OR ".join(f'"{t.strip()}"' for t in terms.split("|") if t.strip())
    ids = [i for i in wd.search(f"({words}) ({SEARCH_ROLES})") if i.startswith("Q")]
    found = wd.entities(ids, "descriptions")
    return sorted(q for q, e in found.items() if model.matches_terms(description(e), terms))


def collect(wd: Wikidata, config: dict[str, Any]) -> dict[str, Any]:
    pantheons = config["pantheons"]
    members: dict[str, list[str]] = {}
    for p in tqdm(pantheons, desc="pantheon members", unit="pantheon"):
        found: set[str] = set()
        if p.get("classes"):
            found |= set(class_members(wd, p["classes"]))
        if p.get("mythology"):
            found |= set(mythology_members(wd, p["mythology"]))
        if p.get("terms"):
            found |= set(term_members(wd, p["terms"]))
        if not found:
            raise SystemExit(f"pantheon {p['key']} has no members: check its classes and terms")
        for q in found:
            members.setdefault(q, []).append(p["key"])
        log.info("%s: %d members", p["key"], len(found))

    story_figures = {f for m in config["story_motifs"] for s in m["stories"] for f in s["figures"]}
    core = sorted(set(members) | story_figures)
    props = "labels|descriptions|claims|sitelinks"
    entities = dict(tqdm_entities(wd, core, props, "member entities"))

    family_rows: list[tuple[str, str, str]] = []
    for q, e in entities.items():
        for prop in model.FAMILY:
            family_rows += [(q, prop, o) for o in claim_ids(e, prop)]
    neighbors = sorted({o for _, _, o in family_rows} - set(entities))
    entities.update(tqdm_entities(wd, neighbors, props, "family entities"))
    for q in neighbors:
        e = entities.get(q, {})
        for prop in model.FAMILY:
            family_rows += [(q, prop, o) for o in claim_ids(e, prop) if o in entities]

    class_ids = sorted({c for e in entities.values() for c in claim_ids(e, "P31")})
    classes = dict(tqdm_entities(wd, class_ids, "labels", "class labels"))

    figures: dict[str, dict[str, Any]] = {}
    unnamed = 0
    for q, e in entities.items():
        name = label(e)
        if name is None or "missing" in e:
            unnamed += 1
            continue
        cids = claim_ids(e, "P31")
        figures[q] = {
            "name": name,
            "description": description(e),
            "sitelinks": len(e.get("sitelinks", {})),
            "class_ids": cids,
            "class_labels": [label(classes[c]) or "" for c in cids if c in classes],
        }
    if unnamed:
        log.info("left out %d items with no English or multilingual label", unnamed)
    for q in story_figures:
        if q not in figures:
            raise SystemExit(f"story figure {q} has no label on Wikidata")

    same_rows = [(q, o) for q, e in entities.items() for o in claim_ids(e, "P460")]
    regions = read_regions(wd, config)
    stories = read_stories(wd, config)
    return {"figures": figures, "members": {q: ps for q, ps in members.items() if q in figures},
            "family": model.family_edges(family_rows),
            "same_as": model.same_figure_pairs(same_rows), "regions": regions,
            "stories": stories}


def tqdm_entities(wd: Wikidata, ids: list[str], props: str, desc: str):
    for i in tqdm(range(0, len(ids), 50), desc=desc, unit="batch"):
        yield from wd.entities(ids[i:i + 50], props).items()


def read_regions(wd: Wikidata, config: dict[str, Any]) -> dict[str, dict[str, Any]]:
    cultures = config["pantheons"] + config["extra_cultures"]
    found = wd.entities(sorted({c["region"] for c in cultures}), "labels|claims")
    regions = {}
    for c in cultures:
        e = found[c["region"]]
        name = label(e) or ""
        if c["place"].lower() not in name.lower():
            raise SystemExit(f"{c['key']}: region {c['region']} is {name!r}, not {c['place']!r}")
        point = claim_point(e)
        if point is None:
            raise SystemExit(f"{c['key']}: region {c['region']} ({name}) has no coordinates")
        regions[c["region"]] = {"name": name, "lon": point[0], "lat": point[1]}
    return regions


def read_stories(wd: Wikidata, config: dict[str, Any]) -> dict[str, dict[str, Any]]:
    stories = {}
    for m in config["story_motifs"]:
        found = wd.entities([s["qid"] for s in m["stories"]], "labels|descriptions|claims")
        for s in m["stories"]:
            e = found[s["qid"]]
            classes = claim_ids(e, "P31") + claim_ids(e, "P279")
            if m["class"] not in classes:
                raise SystemExit(f"story {s['qid']} is not an instance of {m['class']} on Wikidata")
            stories[s["qid"]] = {"name": label(e) or s["qid"], "description": description(e)}
    return stories


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "data" / "graph.json")
    parser.add_argument("--cache", type=Path, default=ROOT / "data" / "raw")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")

    config = yaml.safe_load(CONFIG.read_text())
    wd = Wikidata(args.cache, min_interval=2.5)
    rows = collect(wd, config)
    graph = model.build_graph(config=config, kinds=config["kinds"], **rows)
    n, r = len(graph["nodes"]), len(graph["rels"])
    if n > MAX_NODES or r > MAX_RELS:
        log.error("graph has %d nodes and %d relationships, over the %d and %d budget",
                  n, r, MAX_NODES, MAX_RELS)
        return 2
    graph["meta"] = {
        "source": "Wikidata (https://www.wikidata.org), CC0 1.0",
        "loaded": dt.date.today().isoformat(),
        "nodes": n, "relationships": r,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(graph, ensure_ascii=False, separators=(",", ":")))
    log.info("wrote %s: %d nodes, %d relationships (%d requests, %d from cache)",
             args.out, n, r, wd.fetched, wd.cached)
    return 0


if __name__ == "__main__":
    sys.exit(main())
