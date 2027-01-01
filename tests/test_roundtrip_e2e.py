# ABOUTME: End to end: seed a throwaway Neo4j container, run every pantheon task, ask the questions.
# ABOUTME: Needs Docker or Podman and the relate CLI; run with `uv run pytest -m e2e`, fails without them.
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

from pipeline import questions
from pipeline.remote import Neo4j

ROOT = Path(__file__).resolve().parent.parent
PASSWORD = "world-myths-e2e"
pytestmark = pytest.mark.e2e


def container_runtime() -> str:
    for name in ("docker", "podman"):
        path = shutil.which(name)
        if path and subprocess.run([path, "info"], capture_output=True, check=False).returncode == 0:
            return path
    pytest.fail("the round trip e2e test needs Docker or Podman running, and neither answered "
                "`info`; start one and run `uv run pytest -m e2e` again")


@pytest.fixture(scope="module")
def neo4j():
    if shutil.which("relate") is None:
        pytest.fail("the relate CLI is not on PATH; install it with "
                    "curl -sSfL https://relatedb.ai/install.sh | bash")
    runtime = container_runtime()
    image = yaml.safe_load((ROOT / "compose.yaml").read_text())["services"]["neo4j"]["image"]
    started = subprocess.run(
        [runtime, "run", "-d", "--rm", "--label", "world-myths-graph=e2e",
         "-p", "127.0.0.1::7474", "-e", f"NEO4J_AUTH=neo4j/{PASSWORD}", image],
        capture_output=True, text=True, check=False)
    assert started.returncode == 0, f"could not start {image}: {started.stderr}"
    container = started.stdout.strip()
    try:
        port = subprocess.run([runtime, "port", container, "7474/tcp"], capture_output=True,
                              text=True, check=True).stdout.split()[0].rsplit(":", 1)[1]
        target = Neo4j(f"http://127.0.0.1:{port}", "neo4j", PASSWORD, "neo4j")
        target.wait(timeout=240)
        yield target
    finally:
        subprocess.run([runtime, "rm", "-f", container], capture_output=True, check=False)


def run(module: str, neo4j: Neo4j, *args: str) -> str:
    proc = subprocess.run([sys.executable, "-m", module, *args], cwd=ROOT,
                          env={**os.environ, **neo4j.env()}, capture_output=True, text=True,
                          timeout=900, check=False)
    assert proc.returncode == 0, f"{module} failed:\n{proc.stdout}\n{proc.stderr}"
    return proc.stdout


def test_pull_work_and_push_leave_the_answers_in_neo4j(neo4j, tmp_path):
    seeded = run("pipeline.seed", neo4j, "--stores", str(tmp_path))
    assert "Neo4j holds 5,406 nodes and 9,217 relationships" in seeded
    names = {c["name"] for c in neo4j.query("SHOW CONSTRAINTS YIELD name RETURN name")}
    assert {"figure_key", "story_key", "pantheon_key", "motif_key"} <= names

    out = run("pipeline.agents", neo4j, "--stores", str(tmp_path))
    pantheons = yaml.safe_load((ROOT / "pipeline" / "wikidata.yaml").read_text())["pantheons"]
    n = len(pantheons)
    for i, p in enumerate(pantheons, 1):
        assert f"[{i}/{n}] {p['name']} " in out
    assert out.count("  relate pull ") == n and out.count("    pulled ") == n
    assert out.count("  relate push --dry-run") == n and out.count("    dry run: ") == n
    assert out.count("  relate push: ") == n
    total = re.search(rf"{n} tasks pushed (\d+) cross-culture links and (\d+) flood tags", out)
    assert total, out[-2000:]
    links, tags = int(total.group(1)), int(total.group(2))
    assert links > 0 and tags > 0

    agent = neo4j.query("MATCH ()-[r:SAME_FIGURE_AS {source: 'agent'}]->() RETURN count(r) AS n")
    tagged = neo4j.query("MATCH ()-[r:MOTIF_TAG {source: 'agent'}]->() RETURN count(r) AS n")
    assert (agent[0]["n"], tagged[0]["n"]) == (links, tags)

    zeus, flood, path = (neo4j.query(q) for _, q in questions.QUESTIONS)
    assert {"Jupiter", "Thor"} <= {r["figure"] for r in zeus if r["source"] == "wikidata"}
    assert any(r["source"] == "agent" for r in zeus)
    by_pantheon = {r["pantheon"]: r for r in flood}
    assert {"Greek", "Inca", "Mesopotamian"} <= set(by_pantheon)
    assert "Deucalion" in by_pantheon["Greek"]["tagged"]
    assert path and path[0]["figures"][0] == "Zeus (greek)"
    assert path[0]["figures"][-1] == "Odin (norse)"

    again = run("pipeline.agents", neo4j, "--stores", str(tmp_path), "--pantheon", "greek")
    assert "0 cross-culture links, 0 flood tags" in again
    assert (tmp_path / "greek").is_dir()
