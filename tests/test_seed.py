# ABOUTME: Unit tests for the seed store the loader pushes to Neo4j: constraints, counts and budget.
# ABOUTME: Builds Relate stores from the committed graphs; no Neo4j and no network.
import json
from pathlib import Path

import pytest
import relate

from pipeline import seed

ROOT = Path(__file__).resolve().parent.parent
FULL = json.loads((ROOT / "data" / "graph.json").read_text())


def test_the_seed_store_holds_every_node_and_relationship_with_key_constraints(tmp_path):
    conn = relate.connect(str(tmp_path / "seed"))
    seed.write_store(conn, FULL)
    nodes = conn.execute("MATCH (n) RETURN count(n) AS n").fetchone()["n"]
    rels = conn.execute("MATCH ()-[r]->() RETURN count(r) AS n").fetchone()["n"]
    assert (nodes, rels) == (len(FULL["nodes"]), len(FULL["rels"]))
    shown = conn.execute("SHOW CONSTRAINTS YIELD name, type, labelsOrTypes, properties "
                         "RETURN name, type, labelsOrTypes, properties").fetchall()
    assert {(c["labelsOrTypes"][0], tuple(c["properties"])) for c in shown} == {
        (label, ("key",)) for label in seed.LABELS}
    assert {c["type"] for c in shown} == {"NODE_PROPERTY_UNIQUENESS"}


def test_figures_keep_the_wikidata_id_as_key_and_drop_missing_homes(tmp_path):
    conn = relate.connect(str(tmp_path / "seed"))
    seed.write_store(conn, FULL)
    zeus = conn.execute("MATCH (f:Figure {key: 'Q34201'}) RETURN f.name AS name, f.home AS home"
                        ).fetchone()
    assert dict(zeus) == {"name": "Zeus", "home": "greek"}
    no_home = conn.execute("MATCH (f:Figure {key: 'Q206754'}) RETURN keys(f) AS keys").fetchone()
    assert "home" not in no_home["keys"]


def test_the_graph_stays_under_the_aura_free_budget():
    seed.check_budget(FULL)
    over = {"nodes": [{}] * (seed.MAX_NODES + 1), "rels": []}
    with pytest.raises(SystemExit, match="over the 200,000 and 400,000 budget"):
        seed.check_budget(over)


def test_a_relationship_type_without_known_ends_is_refused(tmp_path):
    graph = {"nodes": [], "rels": [{"type": "RULES", "start": "a", "end": "b", "props": {}}]}
    with pytest.raises(ValueError, match="no ends known for relationship type RULES"):
        seed.write_store(relate.connect(str(tmp_path / "seed")), graph)


def test_a_relationship_to_a_missing_node_is_refused(tmp_path):
    graph = {"nodes": [{"label": "Figure", "key": "Q1", "props": {"name": "One"}}],
             "rels": [{"type": "PARENT_OF", "start": "Q1", "end": "Q2", "props": {}}]}
    with pytest.raises(ValueError, match="PARENT_OF: 1 relationships name a missing node"):
        seed.write_store(relate.connect(str(tmp_path / "seed")), graph)
