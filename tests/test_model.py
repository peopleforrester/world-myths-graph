# ABOUTME: Unit tests for the pure functions that turn Wikidata rows into the myth graph.
# ABOUTME: Covers kind rules, description membership, points, family edges, homes and the graph shape.
import pytest

from pipeline import model

KINDS = {
    "god": r"\b(god|goddess|deity|kami|orisha)\b",
    "creature": r"\b(creature|monster|serpent|spirit)\b",
    "hero": r"\b(hero|demigod|king)\b",
}


def test_kind_prefers_god_then_hero_then_creature():
    assert model.classify_kind(["Greek deity"], "", KINDS) == "god"
    assert model.classify_kind(["demigod of Greek mythology"], "", KINDS) == "hero"
    assert model.classify_kind(["Norse mythical animal", "mythological serpent"], "", KINDS) == "creature"


def test_kind_falls_back_to_description_then_figure():
    assert model.classify_kind([], "Hawaiian goddess of fire", KINDS) == "god"
    assert model.classify_kind(["human"], "son of Lamech", KINDS) == "figure"


def test_description_membership_needs_culture_and_mythic_role():
    assert model.matches_terms("Hawaiian goddess of fire and volcanoes", "Hawaiian")
    assert not model.matches_terms("Hawaiian surfer", "Hawaiian")
    assert not model.matches_terms("2004 film about a Hawaiian god", "Hawaiian")


def test_parse_point_reads_wikidata_wkt():
    assert model.parse_point("Point(23.0 38.5)") == (23.0, 38.5)
    with pytest.raises(ValueError):
        model.parse_point("Polygon(1 2)")


def test_family_edges_point_parent_to_child_and_dedupe_spouses():
    rows = [
        ("Q2", "P22", "Q1"),  # Q1 is Q2's father
        ("Q2", "P25", "Q3"),  # Q3 is Q2's mother
        ("Q1", "P40", "Q2"),  # Q2 is Q1's child, same edge as the first
        ("Q1", "P26", "Q3"),
        ("Q3", "P26", "Q1"),
    ]
    edges = model.family_edges(rows)
    assert ("PARENT_OF", "Q1", "Q2") in edges
    assert ("PARENT_OF", "Q3", "Q2") in edges
    assert sum(1 for e in edges if e[0] == "SPOUSE_OF") == 1
    assert len(edges) == 3


def test_family_edges_reject_unknown_property():
    with pytest.raises(ValueError):
        model.family_edges([("Q1", "P999", "Q2")])


def test_same_figure_pairs_are_undirected_and_drop_self_links():
    pairs = model.same_figure_pairs([("Q1", "Q2"), ("Q2", "Q1"), ("Q3", "Q3")])
    assert pairs == [("Q1", "Q2")]


def test_homes_come_from_membership_then_family_neighbors():
    members = {"Q1": ["greek"], "Q9": ["norse", "greek"]}
    edges = [("PARENT_OF", "Q1", "Q2"), ("PARENT_OF", "Q2", "Q3")]
    order = ["greek", "norse"]
    homes = model.assign_homes(["Q1", "Q2", "Q3", "Q9", "Q7"], members, edges, order)
    assert homes == {"Q1": "greek", "Q2": "greek", "Q3": "greek", "Q9": "greek"}


def test_build_graph_shapes_nodes_and_relationships():
    config = {
        "continents": {"europe": "Europe"},
        "pantheons": [{"key": "greek", "name": "Greek", "continent": "europe", "region": "Q11772",
                       "place": "Ancient Greece"}],
        "extra_cultures": [],
        "role_motifs": [{"key": "sovereign", "name": "King of the gods", "class": "Q1589492"}],
        "story_motifs": [{"key": "flood", "name": "The great flood", "class": "Q134052",
                          "stories": [{"qid": "Q4752847", "culture": "greek", "figures": ["Q1"]}]}],
    }
    figures = {
        "Q1": {"name": "Zeus", "description": "Greek god of the sky", "sitelinks": 150,
               "class_ids": ["Q22989102", "Q1589492"], "class_labels": ["Greek deity"]},
        "Q2": {"name": "Heracles", "description": "divine hero", "sitelinks": 120,
               "class_ids": [], "class_labels": ["demigod of Greek mythology"]},
    }
    g = model.build_graph(
        config=config,
        figures=figures,
        members={"Q1": ["greek"]},
        family=[("PARENT_OF", "Q1", "Q2")],
        same_as=[],
        regions={"Q11772": {"name": "Ancient Greece", "lon": 23.0, "lat": 38.5}},
        stories={"Q4752847": {"name": "Ancient Greek flood myths", "description": "flood"}},
        kinds=KINDS,
    )
    labels = {(n["label"], n["key"]) for n in g["nodes"]}
    assert ("Figure", "Q1") in labels and ("Pantheon", "greek") in labels
    assert ("Culture", "greek") in labels and ("Continent", "europe") in labels
    assert ("Motif", "sovereign") in labels and ("Story", "Q4752847") in labels
    rels = {(r["type"], r["start"], r["end"]) for r in g["rels"]}
    assert ("MEMBER_OF", "Q1", "greek") in rels
    assert ("PARENT_OF", "Q1", "Q2") in rels
    assert ("EMBODIES", "Q1", "sovereign") in rels
    assert ("APPEARS_IN", "Q1", "Q4752847") in rels
    assert ("TOLD_IN", "Q4752847", "greek") in rels
    assert ("HAS_MOTIF", "Q4752847", "flood") in rels
    hera = next(n for n in g["nodes"] if n["key"] == "Q2")
    assert hera["props"]["kind"] == "hero" and hera["props"]["home"] == "greek"
    culture = next(n for n in g["nodes"] if n["label"] == "Culture")
    assert culture["props"]["lon"] == 23.0


def test_build_graph_refuses_a_story_figure_it_does_not_hold():
    config = {"continents": {}, "pantheons": [], "extra_cultures": [], "role_motifs": [],
              "story_motifs": [{"key": "flood", "name": "F", "class": "Q1",
                                "stories": [{"qid": "Q5", "culture": "x", "figures": ["Q404"]}]}]}
    with pytest.raises(ValueError, match="Q404"):
        model.build_graph(config=config, figures={}, members={}, family=[], same_as=[],
                          regions={}, stories={"Q5": {"name": "s", "description": ""}}, kinds=KINDS)
