# ABOUTME: The three demo questions the shared graph answers after the pantheon tasks push.
# ABOUTME: The README quotes each statement word for word; tests/test_questions.py holds them to it.
"""Zeus across cultures, the flood myth's pantheons, and a family path between two gods."""

from __future__ import annotations

from pipeline.remote import Neo4j

ZEUS = """MATCH (zeus:Figure {key: 'Q34201'})-[r:SAME_FIGURE_AS]-(other:Figure)
RETURN other.name AS figure, other.home AS pantheon, r.source AS source, r.via AS via
ORDER BY source DESC, pantheon, figure"""

FLOOD = """MATCH (flood:Motif {key: 'flood'}), (p:Pantheon)
OPTIONAL MATCH (p)-[:OF_CULTURE]->(:Culture)<-[:TOLD_IN]-(s:Story)-[:HAS_MOTIF]->(flood)
OPTIONAL MATCH (f:Figure {home: p.key})-[:MOTIF_TAG]->(flood)
WITH p, collect(DISTINCT s.name) AS stories, collect(DISTINCT f.name) AS tagged
WHERE size(stories) > 0 OR size(tagged) > 0
RETURN p.name AS pantheon, stories, tagged
ORDER BY pantheon"""

FAMILY_PATH = """MATCH p = SHORTEST 1
  (a:Figure {key: 'Q34201'})-[:PARENT_OF|SPOUSE_OF|SAME_FIGURE_AS]-+(b:Figure {key: 'Q43610'})
RETURN [n IN nodes(p) | n.name + ' (' + coalesce(n.home, '?') + ')'] AS figures,
       [r IN relationships(p) | type(r) + coalesce(' by ' + r.by, '')] AS links"""

QUESTIONS = [
    ("Who is Zeus across cultures?", ZEUS),
    ("Which pantheons tell a flood story?", FLOOD),
    ("What is the shortest family path from Zeus to Odin?", FAMILY_PATH),
]


def ask(neo4j: Neo4j) -> dict[str, list[dict]]:
    """Run each question on the shared graph, print its rows and return them by question."""
    answers = {}
    for title, statement in QUESTIONS:
        rows = neo4j.query(statement)
        answers[title] = rows
        print(f"\n{title} ({len(rows)} rows)")
        for row in rows:
            print("  " + " | ".join(_show(v) for v in row.values()))
    return answers


def _show(value: object) -> str:
    if isinstance(value, list):
        return ", ".join(str(v) for v in value) if value else "-"
    return "-" if value is None else str(value)
