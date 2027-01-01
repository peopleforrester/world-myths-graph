# ABOUTME: Unit tests for the pantheon task runner's statements: what it pulls and what it pushes.
# ABOUTME: Runs the pull and push statements on Relate over the test fixture; no Neo4j.
import json
from pathlib import Path

import pytest
import relate

from pipeline import agents, seed, work

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = json.loads((ROOT / "tests" / "fixtures" / "graph.json").read_text())
RUN = "2027-01-01T00:00:00"


def returned(conn, statements: str, **params) -> set[str]:
    """Keys of every node the statements return, as relate pull would copy them."""
    keys = set()
    for statement in statements.split(";"):
        for row in conn.execute(statement, params).fetchall():
            keys |= {v.properties["key"] for v in row.values() if hasattr(v, "labels")}
    return keys


def test_the_pull_takes_the_pantheon_its_neighbors_and_the_stories(tmp_path):
    conn = relate.connect(str(tmp_path / "shared"))
    seed.write_store(conn, FIXTURE)
    keys = returned(conn, agents.PULL, pantheon="greek")
    greek = {n["key"] for n in FIXTURE["nodes"]
             if n["label"] == "Figure" and n["props"].get("home") == "greek"}
    assert greek <= keys
    assert {"greek", "Q47652", "Q131658", "flood", "Q955641"} <= keys  # Jupiter, Thor, a story
    assert "Q40939" not in keys  # Ra, whom no Greek figure touches


def test_the_push_returns_only_this_tasks_work_of_this_run(tmp_path):
    conn = relate.connect(str(tmp_path / "store"))
    seed.write_store(conn, FIXTURE)
    work.local_work(conn, "greek", RUN)
    work.local_work(conn, "mesopotamian", RUN)
    rels = [r for statement in agents.push_query("greek", RUN).split(";")
            for r in conn.execute(statement).fetchall()]
    assert [(r["a"].properties["name"], r["b"].properties["name"]) for r in rels] == [
        ("Thor", "Jupiter")]
    assert not conn.execute(agents.push_query("greek", "2027-01-02T00:00:00").split(";")[0]
                            ).fetchall()


def test_an_unsafe_key_never_reaches_the_push_statement():
    with pytest.raises(ValueError, match="unsafe"):
        agents.push_query("greek' OR true //", RUN)
    with pytest.raises(ValueError, match="unsafe"):
        agents.push_query("greek", "now'")


def test_relate_output_keeps_the_plan_table_and_drops_statement_shapes():
    plan = ("entity  total  created\n"
            "Figure: UNWIND $rows AS row MERGE (n:`Figure` {`key`: row.key.`key`}) SET n = row\n"
            "dry run: 2 entities, 3 rows planned; nothing was sent\n")
    assert agents.indent(plan) == ("    entity  total  created\n"
                                   "    dry run: 2 entities, 3 rows planned; nothing was sent\n")


def test_an_unknown_pantheon_is_refused_before_any_task_runs():
    with pytest.raises(SystemExit, match="no such pantheon: atlantis"):
        agents.main(["--pantheon", "atlantis"])
