# ABOUTME: The README's demo Cypher is the code's, and it answers on a graph after every task's work.
# ABOUTME: Runs the three questions on Relate over the test fixture; the e2e test asks Neo4j.
import json
import re
from pathlib import Path

import relate
import yaml

from pipeline import agents, questions, seed, work

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = json.loads((ROOT / "tests" / "fixtures" / "graph.json").read_text())


def test_the_readme_quotes_every_question_word_for_word():
    readme = (ROOT / "README.md").read_text()
    blocks = re.findall(r"```cypher\n(.*?)\n```", readme, re.DOTALL)
    for title, statement in questions.QUESTIONS:
        assert title in readme
        assert statement in blocks, f"the README's Cypher for {title!r} differs from the code's"


def test_the_questions_answer_after_every_pantheon_task(tmp_path):
    conn = relate.connect(str(tmp_path / "store"))
    seed.write_store(conn, FIXTURE)
    keys = {n["props"].get("home") for n in FIXTURE["nodes"] if n["label"] == "Figure"}
    for p in yaml.safe_load(agents.CONFIG.read_text())["pantheons"]:
        if p["key"] in keys:
            work.local_work(conn, p["key"], "2027-01-01T00:00:00")
    zeus, flood, path = (conn.execute(q).fetchall() for _, q in questions.QUESTIONS)
    assert {(r["figure"], r["source"]) for r in zeus} == {("Jupiter", "wikidata"),
                                                         ("Thor", "wikidata")}
    pantheons = {r["pantheon"]: r["tagged"] for r in flood}
    assert set(pantheons) == {"Greek", "Inca", "Mesopotamian"}
    assert sorted(pantheons["Mesopotamian"]) == ["Utnapishtim", "Ziusudra"]
    assert path[0]["figures"] == ["Zeus (greek)", "Thor (norse)", "Odin (norse)"]
    assert path[0]["links"] == ["SAME_FIGURE_AS", "PARENT_OF"]
