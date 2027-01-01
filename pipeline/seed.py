# ABOUTME: Loads the Wikidata graph into the shared Neo4j: a local Relate seed store, then relate push.
# ABOUTME: Run `uv run python -m pipeline.seed`; it makes the key constraints on Neo4j first.
"""Seed the shared graph.

``pipeline.load`` reads Wikidata into ``data/graph.json``. This step writes that graph into a
fresh local Relate store with a uniqueness constraint on ``key`` for every label (the Wikidata
id for figures and stories), creates the same constraints on Neo4j, since ``relate push``
creates none, and pushes the store: a dry-run plan first, then the push.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

import relate

from pipeline.remote import Neo4j
from pipeline.remote import relate as run_relate

ROOT = Path(__file__).resolve().parent.parent
GRAPH = ROOT / "data" / "graph.json"
STORES = ROOT / "stores"
# AuraDB Free's limits, which the shared graph stays under.
MAX_NODES = 200_000
MAX_RELS = 400_000
BATCH = 1000

LABELS = ("Continent", "Culture", "Pantheon", "Motif", "Story", "Figure")
# Each relationship type with the labels at its two ends, as web/src/schema.ts has them, plus
# the motif tags the agents push.
ENDS = {
    "MEMBER_OF": ("Figure", "Pantheon"),
    "PARENT_OF": ("Figure", "Figure"),
    "SPOUSE_OF": ("Figure", "Figure"),
    "SAME_FIGURE_AS": ("Figure", "Figure"),
    "EMBODIES": ("Figure", "Motif"),
    "APPEARS_IN": ("Figure", "Story"),
    "HAS_MOTIF": ("Story", "Motif"),
    "TOLD_IN": ("Story", "Culture"),
    "OF_CULTURE": ("Pantheon", "Culture"),
    "IN": ("Culture", "Continent"),
    "MOTIF_TAG": ("Figure", "Motif"),
}


def constraints() -> list[str]:
    """One uniqueness constraint on ``key`` per label, named as the explorer names them."""
    return [f"CREATE CONSTRAINT {label.lower()}_key IF NOT EXISTS "
            f"FOR (n:{label}) REQUIRE n.key IS UNIQUE" for label in LABELS]


def check_budget(graph: dict[str, Any]) -> None:
    n, r = len(graph["nodes"]), len(graph["rels"])
    if n > MAX_NODES or r > MAX_RELS:
        raise SystemExit(f"the graph has {n:,} nodes and {r:,} relationships, over the "
                         f"{MAX_NODES:,} and {MAX_RELS:,} budget")


def _batches(rows: list[dict[str, Any]]):
    for i in range(0, len(rows), BATCH):
        yield rows[i:i + BATCH]


def write_store(conn: relate.Connection, graph: dict[str, Any]) -> None:
    """Write every node and relationship of ``graph`` into an empty store, constraints first."""
    for statement in constraints():
        conn.execute(statement)
    by_label: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for node in graph["nodes"]:
        if node["label"] not in LABELS:
            raise ValueError(f"no constraint for label {node['label']}")
        props = {k: v for k, v in node["props"].items() if v is not None}
        by_label[node["label"]].append({**props, "key": node["key"]})
    for label, rows in by_label.items():
        for batch in _batches(rows):
            conn.execute(f"UNWIND $rows AS row CREATE (n:{label}) SET n = row", {"rows": batch})
    by_type: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for rel in graph["rels"]:
        if rel["type"] not in ENDS:
            raise ValueError(f"no ends known for relationship type {rel['type']}")
        by_type[rel["type"]].append({"s": rel["start"], "e": rel["end"], "props": rel["props"]})
    for type_, rows in by_type.items():
        a, b = ENDS[type_]
        for batch in _batches(rows):
            made = conn.execute(
                f"UNWIND $rows AS row MATCH (a:{a} {{key: row.s}}), (b:{b} {{key: row.e}}) "
                f"CREATE (a)-[r:{type_}]->(b) SET r = row.props RETURN count(r) AS n",
                {"rows": batch},
            ).fetchone()["n"]
            if made != len(batch):
                raise ValueError(f"{type_}: {len(batch) - made} relationships name a missing node")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--graph", type=Path, default=GRAPH)
    parser.add_argument("--stores", type=Path, default=STORES)
    args = parser.parse_args(argv)

    graph = json.loads(args.graph.read_text())
    check_budget(graph)
    store = args.stores / "seed"
    if store.exists():
        shutil.rmtree(store)
    store.parent.mkdir(parents=True, exist_ok=True)
    print(f"seed store {store}: {len(graph['nodes']):,} nodes, {len(graph['rels']):,} "
          f"relationships from {args.graph.name}", flush=True)
    conn = relate.connect(str(store))
    write_store(conn, graph)
    conn.close()

    neo4j = Neo4j.from_env()
    neo4j.wait()
    for statement in constraints():
        neo4j.query(statement)
    print(f"{len(LABELS)} key constraints on Neo4j at {neo4j.uri}", flush=True)
    for dry in (True, False):
        flags = ["--dry-run"] if dry else []
        print(run_relate(["push", "--to", neo4j.uri, "--database", str(store), *flags], neo4j),
              end="", flush=True)
    counts = neo4j.query("MATCH (n) WITH count(n) AS nodes "
                         "OPTIONAL MATCH ()-[r]->() RETURN nodes, count(r) AS rels")[0]
    print(f"Neo4j holds {counts['nodes']:,} nodes and {counts['rels']:,} relationships", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
