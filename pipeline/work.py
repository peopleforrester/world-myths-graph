# ABOUTME: A pantheon task's local work on its pulled store: cross-culture links and flood motif tags.
# ABOUTME: No network: pure rules plus Cypher on the embedded Relate store, a vector search included.
"""The local work of one pantheon's task.

Run on a store ``relate pull`` has filled with the pantheon's figures (``home``), every node one
hop from them and the story motifs' stories. Two results, each marked ``source: 'agent'`` with the
rule that made it, so nobody mistakes a proposal for a fact Wikidata states:

- **Cross-culture links.** Two figures of different pantheons that Wikidata says are each the
  same figure as one of this pantheon's figures are proposed as the same figure as each other:
  ``SAME_FIGURE_AS {rule: 'shared-identity', via}``. Wikidata links are the only evidence used,
  so one proposal never builds on another.
- **Flood tags.** ``MOTIF_TAG`` from a figure of this pantheon to the flood motif, when the figure
  appears in a flood story (rule ``story``), or when a vector search finds its description near
  the motif's definition (rule ``description``).

The vectors are TF-IDF weights of the words in Wikidata's CC0 short descriptions, fitted on the
store's own figures, so the search needs no model, no download and no network.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from itertools import combinations

import relate

# The motif's own words: a search on broader words ("water", "ship") finds sea gods and boats.
FLOOD_QUERY = "flood deluge"
FLOOD_MIN_COSINE = 0.25
SEARCH_LIMIT = 25
# Grammar, and the role words nearly every description carries. TF-IDF weighs common words down
# anyway; these are dropped so a description of only such words gets no vector at all.
STOPWORDS = frozenset({
    "a", "an", "and", "as", "at", "by", "for", "from", "in", "into", "is", "of", "on", "or",
    "the", "to", "with", "who", "which", "that", "its", "their", "his", "her", "also", "known",
    "one", "within", "name", "god", "goddess", "gods", "deity", "deities", "divine", "divinity",
    "mythology", "mythological", "mythical", "myth", "myths", "legend", "legendary", "religion",
    "religious", "figure", "character", "ancient",
})
WORD = re.compile(r"[^\W\d_]+")


def tokens(text: str | None) -> list[str]:
    """Lower-case words of a description, without stopwords or single letters."""
    return [w for w in WORD.findall((text or "").lower()) if len(w) > 1 and w not in STOPWORDS]


class Vocabulary:
    """TF-IDF over a set of descriptions: one dimension per word, rare words weighing most."""

    def __init__(self, texts: list[str | None]):
        docs = [set(tokens(t)) for t in texts]
        words = sorted(set().union(*docs))
        self.index = {w: i for i, w in enumerate(words)}
        df = dict.fromkeys(words, 0)
        for doc in docs:
            for w in doc:
                df[w] += 1
        n = len(docs)
        self.idf = [math.log((1 + n) / (1 + df[w])) + 1 for w in words]

    def __len__(self) -> int:
        return len(self.index)

    def vector(self, text: str | None) -> list[float] | None:
        """The unit TF-IDF vector of a text, or None when none of its words is known."""
        vec = [0.0] * len(self.index)
        for w in tokens(text):
            if w in self.index:
                vec[self.index[w]] += self.idf[self.index[w]]
        norm = math.sqrt(sum(v * v for v in vec))
        if norm == 0:
            return None
        return [v / norm for v in vec]


def cosine(a: list[float] | None, b: list[float] | None) -> float | None:
    if a is None or b is None:
        return None
    return sum(x * y for x, y in zip(a, b, strict=True))


@dataclass(frozen=True)
class Link:
    start: str
    end: str
    via: str


def shared_identity_links(
    members: set[str],
    wikidata: list[tuple[str, str]],
    existing: set[frozenset[str]],
    homes: dict[str, str | None],
) -> list[Link]:
    """Pairs of other-culture figures that a member is the same figure as, not yet linked.

    ``wikidata`` holds Wikidata's SAME_FIGURE_AS pairs, ``existing`` every linked pair whatever
    its source. Both ends need a home and the homes must differ. Each pair is proposed once,
    start and end in key order as the loader writes Wikidata's pairs, through the first member
    in key order that bridges it.
    """
    partners: dict[str, set[str]] = {}
    for a, b in wikidata:
        partners.setdefault(a, set()).add(b)
        partners.setdefault(b, set()).add(a)
    seen = set(existing)
    links = []
    for member in sorted(members):
        for x, y in combinations(sorted(partners.get(member, ())), 2):
            pair = frozenset((x, y))
            hx, hy = homes.get(x), homes.get(y)
            if pair in seen or hx is None or hy is None or hx == hy:
                continue
            seen.add(pair)
            links.append(Link(x, y, member))
    return links


@dataclass
class Work:
    pantheon: str
    members: int
    links: list[dict] = field(default_factory=list)
    tags: list[dict] = field(default_factory=list)
    names: dict[str, str] = field(default_factory=dict)


def _rows(conn: relate.Connection, statement: str, **params) -> list[dict]:
    return [dict(r) for r in conn.execute(statement, params).fetchall()]


def local_work(conn: relate.Connection, pantheon: str, run: str) -> Work:
    """Propose the pantheon's cross-culture links and flood tags in its pulled store."""
    figures = _rows(conn, "MATCH (f:Figure) RETURN f.key AS key, f.home AS home, "
                          "f.name AS name, f.description AS description")
    homes = {f["key"]: f["home"] for f in figures}
    text = {f["key"]: f["description"] for f in figures}
    members = {f["key"] for f in figures if f["home"] == pantheon}
    if not members:
        raise ValueError(f"the store holds no figure of {pantheon}")
    if not _rows(conn, "MATCH (m:Motif {key: 'flood'}) RETURN m.key AS key"):
        raise ValueError("the store holds no flood motif: the pull left out the stories")
    work = Work(pantheon, len(members), names={f["key"]: f["name"] for f in figures})
    stamp = {"source": "agent", "by": pantheon, "run": run}

    wikidata = [(r["a"], r["b"]) for r in _rows(
        conn, "MATCH (a:Figure)-[:SAME_FIGURE_AS {source: 'wikidata'}]->(b:Figure) "
              "RETURN a.key AS a, b.key AS b")]
    existing = {frozenset((r["a"], r["b"])) for r in _rows(
        conn, "MATCH (a:Figure)-[:SAME_FIGURE_AS]->(b:Figure) RETURN a.key AS a, b.key AS b")}
    vocab = Vocabulary([text[k] for k in sorted(text)])
    for link in shared_identity_links(members, wikidata, existing, homes):
        score = cosine(vocab.vector(text[link.start]), vocab.vector(text[link.end]))
        work.links.append({"s": link.start, "e": link.end, "props": {
            **stamp, "cross": True, "rule": "shared-identity", "via": link.via,
            **({"score": round(score, 3)} if score is not None else {})}})
    conn.execute("UNWIND $rows AS row MATCH (a:Figure {key: row.s}), (b:Figure {key: row.e}) "
                 "CREATE (a)-[r:SAME_FIGURE_AS]->(b) SET r = row.props", {"rows": work.links})

    dims = len(vocab)
    vectors = [{"key": k, "v": v} for k in sorted(members) if (v := vocab.vector(text[k]))]
    conn.execute(f"UNWIND $rows AS row MATCH (f:Figure {{key: row.key}}) "
                 f"SET f.embedding = vector(row.v, {dims}, FLOAT32)", {"rows": vectors})
    conn.execute(f"CREATE VECTOR INDEX figure_embedding IF NOT EXISTS FOR (f:Figure) "
                 f"ON (f.embedding) OPTIONS {{indexConfig: {{`vector.dimensions`: {dims}, "
                 f"`vector.similarity_function`: 'cosine'}}}}")

    tagged = {r["key"] for r in _rows(
        conn, "MATCH (f:Figure)-[:MOTIF_TAG]->(:Motif {key: 'flood'}) RETURN f.key AS key")}
    for r in _rows(conn, "MATCH (f:Figure {home: $p})-[:APPEARS_IN]->(:Story)"
                         "-[:HAS_MOTIF]->(:Motif {key: 'flood'}) RETURN DISTINCT f.key AS key "
                         "ORDER BY key", p=pantheon):
        if r["key"] not in tagged:
            tagged.add(r["key"])
            work.tags.append({"key": r["key"], "props": {**stamp, "rule": "story"}})
    query = vocab.vector(FLOOD_QUERY)
    found = [] if query is None else _rows(
        conn, f"MATCH (f:Figure) SEARCH f IN (VECTOR INDEX figure_embedding FOR $q "
              f"LIMIT {SEARCH_LIMIT}) SCORE AS score RETURN f.key AS key, score "
              f"ORDER BY score DESC, key", q=query)
    for r in found:
        # Relate scores cosine similarity as (1 + cosine) / 2.
        similarity = 2 * r["score"] - 1
        if similarity >= FLOOD_MIN_COSINE and r["key"] in members and r["key"] not in tagged:
            tagged.add(r["key"])
            work.tags.append({"key": r["key"], "props": {
                **stamp, "rule": "description", "score": round(similarity, 3)}})
    conn.execute("UNWIND $rows AS row MATCH (f:Figure {key: row.key}), (m:Motif {key: 'flood'}) "
                 "CREATE (f)-[r:MOTIF_TAG]->(m) SET r = row.props", {"rows": work.tags})
    return work
