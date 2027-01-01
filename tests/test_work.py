# ABOUTME: Unit tests for a pantheon task's local work: the link rule, TF-IDF vectors and flood tags.
# ABOUTME: Each store is built from a committed graph with pipeline.seed; no Neo4j and no network.
import json
import socket
from pathlib import Path

import pytest
import relate

from pipeline import seed, work

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = json.loads((ROOT / "tests" / "fixtures" / "graph.json").read_text())
FULL = json.loads((ROOT / "data" / "graph.json").read_text())
RUN = "2027-01-01T00:00:00"


def store(tmp_path, graph, name="store"):
    conn = relate.connect(str(tmp_path / name))
    seed.write_store(conn, graph)
    return conn


@pytest.fixture
def offline(monkeypatch):
    """Fail any attempt to open a network socket while the test runs."""
    def refuse(*args, **kwargs):
        raise AssertionError("the local work opened a network socket")
    monkeypatch.setattr(socket, "socket", refuse)
    monkeypatch.setattr(socket, "create_connection", refuse)


def test_tokens_drop_grammar_and_role_words():
    assert work.tokens("Greek god of the sky and thunder") == ["greek", "sky", "thunder"]
    assert work.tokens(None) == []


def test_rare_words_weigh_more_than_common_ones():
    vocab = work.Vocabulary(["sea god", "sea nymph", "sea king", "flood hero"])
    vec = vocab.vector("sea flood")
    assert vec[vocab.index["flood"]] > vec[vocab.index["sea"]] > 0
    assert sum(v * v for v in vec) == pytest.approx(1.0)
    assert vocab.vector("goddess of the dawn") is None


def test_cosine_of_a_vector_with_itself_is_one():
    vocab = work.Vocabulary(["sky father", "earth mother"])
    v = vocab.vector("sky father")
    assert work.cosine(v, v) == pytest.approx(1.0)
    assert work.cosine(v, vocab.vector("earth mother")) == pytest.approx(0.0)
    assert work.cosine(v, None) is None


def test_two_partners_of_a_member_from_different_pantheons_are_linked_through_it():
    homes = {"Z": "greek", "J": "roman", "T": "norse"}
    links = work.shared_identity_links({"Z"}, [("J", "Z"), ("T", "Z")], set(), homes)
    assert links == [work.Link("J", "T", "Z")]


def test_no_link_within_one_pantheon_without_a_home_or_already_made():
    wikidata = [("A", "Z"), ("B", "Z"), ("C", "Z"), ("D", "Z")]
    homes = {"Z": "greek", "A": "roman", "B": "roman", "C": None, "D": "norse"}
    existing = {frozenset(("A", "D"))}
    links = work.shared_identity_links({"Z"}, wikidata, existing, homes)
    assert links == [work.Link("B", "D", "Z")]


def test_each_pair_is_proposed_once_through_the_first_bridge():
    wikidata = [("J", "Z"), ("T", "Z"), ("J", "Y"), ("T", "Y")]
    homes = {"Z": "greek", "Y": "greek", "J": "roman", "T": "norse"}
    links = work.shared_identity_links({"Z", "Y"}, wikidata, set(), homes)
    assert links == [work.Link("J", "T", "Y")]


def test_greek_task_links_thor_and_jupiter_through_zeus(tmp_path, offline):
    conn = store(tmp_path, FIXTURE)
    result = work.local_work(conn, "greek", RUN)
    rows = conn.execute(
        "MATCH (a:Figure)-[r:SAME_FIGURE_AS {source: 'agent'}]->(b:Figure) "
        "RETURN a.name AS a, b.name AS b, properties(r) AS props").fetchall()
    assert [(r["a"], r["b"]) for r in rows] == [("Thor", "Jupiter")]  # key order: Q131658 before Q47652
    props = rows[0]["props"]
    assert props["by"] == "greek" and props["run"] == RUN and props["via"] == "Q34201"
    assert props["rule"] == "shared-identity" and props["cross"] is True
    assert len(result.links) == 1 and result.members == 6


def test_flood_story_figures_are_tagged_by_their_own_pantheon(tmp_path, offline):
    conn = store(tmp_path, FIXTURE)
    result = work.local_work(conn, "mesopotamian", RUN)
    assert sorted(result.names[t["key"]] for t in result.tags) == ["Utnapishtim", "Ziusudra"]
    assert {t["props"]["rule"] for t in result.tags} == {"story"}
    assert work.local_work(conn, "roman", RUN).tags == []


def test_vector_search_tags_a_description_of_the_flood(tmp_path, offline):
    conn = store(tmp_path, FULL)
    result = work.local_work(conn, "inca", RUN)
    tags = {result.names[t["key"]]: t["props"] for t in result.tags}
    assert tags["Viracocha"]["rule"] == "story"
    assert tags["Unu Pachakuti"]["rule"] == "description"
    assert tags["Unu Pachakuti"]["score"] >= work.FLOOD_MIN_COSINE
    embedded = conn.execute("MATCH (f:Figure) WHERE f.embedding IS NOT NULL "
                            "RETURN collect(DISTINCT f.home) AS homes").fetchone()["homes"]
    assert embedded == ["inca"]


def test_a_second_pass_proposes_nothing_new(tmp_path, offline):
    conn = store(tmp_path, FIXTURE)
    first = work.local_work(conn, "greek", RUN)
    again = work.local_work(conn, "greek", "2027-01-02T00:00:00")
    assert first.links and not again.links and not again.tags


def test_a_store_without_the_pantheon_or_the_flood_motif_is_refused(tmp_path):
    with pytest.raises(ValueError, match="no figure of atlantis"):
        work.local_work(store(tmp_path, FIXTURE), "atlantis", RUN)
    bare = {"nodes": [n for n in FIXTURE["nodes"] if n["label"] == "Figure"], "rels": []}
    with pytest.raises(ValueError, match="no flood motif"):
        work.local_work(store(tmp_path, bare, "bare"), "greek", RUN)
