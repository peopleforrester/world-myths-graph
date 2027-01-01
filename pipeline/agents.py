# ABOUTME: One task per pantheon: relate pull into a fresh store, local work, dry-run push, relate push.
# ABOUTME: Run `uv run python -m pipeline.agents` after `pipeline.seed`; it ends with the three questions.
"""Run every pantheon's task against the shared graph, one after another.

Each task pulls its pantheon's figures and every node one hop from them, plus the story motifs,
into a new store under ``stores/<pantheon>/``, does its work there with no network
(``pipeline.work``), prints ``relate push --dry-run`` for the links and tags it made, then pushes
them. Tasks run in turn, so each pulls what the earlier tasks pushed and proposes nothing twice.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import shutil
import sys
import time
from pathlib import Path

import relate
import yaml

from pipeline import questions
from pipeline.remote import Neo4j
from pipeline.remote import relate as run_relate
from pipeline.work import local_work

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "pipeline" / "wikidata.yaml"
STORES = ROOT / "stores"
KEY = re.compile(r"^[a-z_]+$")

PULL = """MATCH (p:Pantheon {key: $pantheon}) RETURN p;
MATCH (f:Figure {home: $pantheon}) RETURN f;
MATCH (f:Figure {home: $pantheon})-[r]-(n) RETURN f, r, n;
MATCH (f:Figure {home: $pantheon})-[:SAME_FIGURE_AS]-(x:Figure)-[r:SAME_FIGURE_AS]-(y:Figure)
  -[:SAME_FIGURE_AS]-(f) RETURN x, r, y;
MATCH (s:Story)-[r]-(n) RETURN s, r, n"""


def push_query(pantheon: str, run: str) -> str:
    """The statements that return exactly what this task made in this run."""
    if not KEY.match(pantheon) or not re.match(r"^[0-9T:-]+$", run):
        raise ValueError(f"unsafe pantheon key or run stamp: {pantheon!r}, {run!r}")
    where = f"WHERE r.source = 'agent' AND r.by = '{pantheon}' AND r.run = '{run}'"
    return (f"MATCH (a:Figure)-[r:SAME_FIGURE_AS]->(b:Figure) {where} RETURN a, r, b;\n"
            f"MATCH (f:Figure)-[r:MOTIF_TAG]->(m:Motif) {where} RETURN f, r, m")


def indent(text: str) -> str:
    """Indent relate's report under its task, leaving out the statement shapes a plan lists."""
    return "".join(f"    {line}\n" for line in text.splitlines()
                   if line.strip() and ": UNWIND " not in line)


def run_task(pantheon: dict, neo4j: Neo4j, stores: Path, run: str) -> tuple[int, int]:
    key = pantheon["key"]
    store = stores / key
    if store.exists():
        shutil.rmtree(store)
    print(f"  relate pull {key} and its one-hop neighbors into {store.relative_to(stores.parent)}",
          flush=True)
    print(indent(run_relate(["pull", "--query", PULL, "--param", f"pantheon={key}",
                             "--database", str(store)], neo4j)), end="", flush=True)

    conn = relate.connect(str(store))
    work = local_work(conn, key, run)
    conn.close()
    names = ", ".join(work.names[t["key"]] for t in work.tags) or "none"
    print(f"  local work on {work.members} figures, no network: {len(work.links)} cross-culture "
          f"links, {len(work.tags)} flood tags ({names})", flush=True)

    query = push_query(key, run)
    base = ["push", "--to", neo4j.uri, "--database", str(store), "--query", query,
            "--nodes-update", "skip"]
    print("  relate push --dry-run", flush=True)
    print(indent(run_relate([*base, "--dry-run"], neo4j)), end="", flush=True)
    report = json.loads(run_relate([*base, "--json"], neo4j))
    sent = {e["entity"]: e["created"] + e["updated"] for e in report["entities"]
            if e["kind"] == "relationship"}
    print(f"  relate push: {report['rowsSent']} rows in {report['statementsSent']} statements, "
          f"{sum(sent.values())} relationships written", flush=True)
    landed = neo4j.query(
        "MATCH ()-[r:SAME_FIGURE_AS|MOTIF_TAG]->() WHERE r.by = $p AND r.run = $run "
        "RETURN count(r) AS n", {"p": key, "run": run})[0]["n"]
    if landed != len(work.links) + len(work.tags):
        raise SystemExit(f"{key}: Neo4j holds {landed} of the {len(work.links) + len(work.tags)} "
                         "links and tags this task pushed")
    return len(work.links), len(work.tags)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pantheon", action="append", help="run only this pantheon (repeatable)")
    parser.add_argument("--stores", type=Path, default=STORES)
    args = parser.parse_args(argv)

    pantheons = yaml.safe_load(CONFIG.read_text())["pantheons"]
    if args.pantheon:
        unknown = set(args.pantheon) - {p["key"] for p in pantheons}
        if unknown:
            raise SystemExit(f"no such pantheon: {', '.join(sorted(unknown))}")
        pantheons = [p for p in pantheons if p["key"] in args.pantheon]
    neo4j = Neo4j.from_env()
    neo4j.wait()
    run = dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%S")
    args.stores.mkdir(parents=True, exist_ok=True)
    print(f"run {run}: {len(pantheons)} pantheon tasks against {neo4j.uri}", flush=True)

    start = time.monotonic()
    links = tags = 0
    for i, p in enumerate(pantheons, 1):
        elapsed = time.monotonic() - start
        left = elapsed / (i - 1) * (len(pantheons) - i + 1) if i > 1 else None
        eta = f", about {left:.0f} s left" if left is not None else ""
        print(f"\n[{i}/{len(pantheons)}] {p['name']} ({elapsed:.0f} s{eta})", flush=True)
        n_links, n_tags = run_task(p, neo4j, args.stores, run)
        links += n_links
        tags += n_tags
    print(f"\n{len(pantheons)} tasks pushed {links} cross-culture links and {tags} flood tags "
          f"in {time.monotonic() - start:.0f} s", flush=True)
    questions.ask(neo4j)
    return 0


if __name__ == "__main__":
    sys.exit(main())
