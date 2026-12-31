# ABOUTME: Integration test: every Cypher statement the page runs, run by Relate on a snapshot the page would load.
# ABOUTME: Builds the snapshot with the real build script and reads the statements from the page's own modules.
import json
import shutil
import subprocess
from pathlib import Path

import pytest
import relate

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
FIXTURE = ROOT / "tests" / "fixtures" / "graph.json"
EXPORT = """
import * as Q from './src/queries.ts';
import * as S from './src/schema.ts';
console.log(JSON.stringify({
  queries: Q, constraints: S.constraints(), labels: S.LABELS, fulltext: S.FULLTEXT,
  loadRels: Object.fromEntries(Object.keys(S.ENDS).map((t) => [t, S.loadRels(t)])),
  loadNode: S.loadNodes('LABEL'),
}));
"""
PARAMS = {
    "FIGURE_CARD": {"key": "Q34201"},
    "SEARCH": {"q": "zeu*", "prefix": "zeu"},
    "FAMILY_PATH": {"from": "Q122248", "to": "Q41484"},
    "ROLE_MOTIF": {"key": "sun"},
    "STORY_MOTIF": {"key": "flood"},
    "PANTHEON_FAMILY": {"key": "greek"},
}


def node(*args, env=None):
    """Run node in web/ and return its stdout; a failure shows node's stderr, such as a missing package."""
    r = subprocess.run(["node", *args], check=False, cwd=WEB, capture_output=True, text=True,
                       env={**__import__("os").environ, **(env or {})})
    if r.returncode:
        pytest.fail(f"node {' '.join(args[:1])} exited {r.returncode}:\n{r.stderr}")
    return r.stdout


@pytest.fixture(scope="module")
def page_db(tmp_path_factory):
    if shutil.which("node") is None:
        pytest.fail("node is not installed; this test runs the page's TypeScript with Node 26")
    out = tmp_path_factory.mktemp("snap") / "snapshot.json"
    node("scripts/build-snapshot.ts", env={"GRAPH": str(FIXTURE), "OUT": str(out)})
    st = json.loads(node("--input-type=module", "-e", EXPORT))
    snap = json.loads(out.read_text())
    db = relate.Database(":memory:")
    for c in st["constraints"]:
        db.execute(c)
    for label in st["labels"]:
        if snap["nodes"].get(label):
            db.execute(st["loadNode"].replace("LABEL", label), {"rows": snap["nodes"][label]})
    for type_, rows in snap["rels"].items():
        db.execute(st["loadRels"][type_], {"rows": rows})
    db.execute(st["fulltext"])
    return db, st["queries"], snap


def rows(db, statement, params=None):
    r = db.execute(statement, params) if params else db.execute(statement)
    return r.data() if callable(r.data) else r.data


def test_every_page_statement_runs(page_db):
    db, queries, _ = page_db
    for name, statement in queries.items():
        rows(db, statement, PARAMS.get(name))


def test_views_return_what_the_page_expects(page_db):
    db, q, snap = page_db
    assert len(rows(db, q["ATLAS_FIGURES"])) == len(snap["nodes"]["Figure"])
    assert rows(db, q["BRIDGES"])[0]["aName"] in ("Zeus", "Jupiter")
    card = rows(db, q["FIGURE_CARD"], PARAMS["FIGURE_CARD"])[0]
    assert card["name"] == "Zeus" and "Jupiter" in {e["name"] for e in card["elsewhere"]}
    path = rows(db, q["FAMILY_PATH"], PARAMS["FAMILY_PATH"])[0]
    assert [f["name"] for f in path["figures"]] == ["Heracles", "Zeus", "Hermes"]
    flood = {r["culture"] for r in rows(db, q["STORY_MOTIF"], PARAMS["STORY_MOTIF"])}
    assert {"greek", "mesopotamian", "hebrew"} <= flood
    assert rows(db, q["SEARCH"], PARAMS["SEARCH"])[0]["name"] == "Zeus"


def test_atlas_pairs_are_one_row_per_pantheon_pair(page_db):
    db, q, _ = page_db
    fixture = json.loads(FIXTURE.read_text())
    home = {n["key"]: n["props"].get("home") for n in fixture["nodes"] if n["label"] == "Figure"}
    greek_roman = sum(
        1
        for r in fixture["rels"]
        if r["type"] == "SAME_FIGURE_AS" and r["props"].get("cross")
        and {home[r["start"]], home[r["end"]]} == {"greek", "roman"}
    )
    pairs = rows(db, q["ATLAS_PAIRS"])
    keys = [(p["s"], p["e"]) for p in pairs]
    assert len(keys) == len(set(keys))
    assert all(s < e for s, e in keys)
    assert [p for p in pairs if {p["s"], p["e"]} == {"greek", "roman"}] == [
        {"s": "greek", "e": "roman", "shared": greek_roman}
    ]
    assert greek_roman > 1


def test_every_card_lists_each_relative_once(page_db):
    db, q, snap = page_db
    for figure in snap["nodes"]["Figure"]:
        card = rows(db, q["FIGURE_CARD"], {"key": figure["key"]})[0]
        for field in ("parents", "children", "consorts"):
            keys = [r["key"] for r in card[field]]
            assert len(keys) == len(set(keys)), (figure["key"], field, keys)


def test_zeus_card_tells_the_two_sarpedons_apart(page_db):
    db, q, _ = page_db
    card = rows(db, q["FIGURE_CARD"], PARAMS["FIGURE_CARD"])[0]
    sarpedons = [c for c in card["children"] if c["name"] == "Sarpedon"]
    assert {c["key"] for c in sarpedons} == {"Q762520", "Q917719"}
    assert len({c["description"] for c in sarpedons}) == 2


def test_greek_family_holds_zeus_and_only_greek_members(page_db):
    db, q, _ = page_db
    fixture = json.loads(FIXTURE.read_text())
    name = {n["key"]: n["props"]["name"] for n in fixture["nodes"] if n["label"] == "Figure"}
    greek = {r["start"] for r in fixture["rels"] if r["type"] == "MEMBER_OF" and r["end"] == "greek"}
    family = rows(db, q["PANTHEON_FAMILY"], PARAMS["PANTHEON_FAMILY"])
    keys = {f["key"] for f in family}
    assert "Zeus" in {f["name"] for f in family}
    assert keys == greek
    # Heracles is Zeus's son and homed Greek in the fixture, but no member of the pantheon, so the view leaves him out.
    assert "Heracles" in {name[r["end"]] for r in fixture["rels"] if r["type"] == "PARENT_OF"}
    zeus = next(f for f in family if f["name"] == "Zeus")
    assert sorted(name[k] for k in zeus["children"]) == ["Hermes"]
    assert [name[k] for k in zeus["consorts"]] == ["Hera"]
    for f in family:
        assert set(f["children"]) | set(f["consorts"]) <= keys, f
