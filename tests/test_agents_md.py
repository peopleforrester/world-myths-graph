# ABOUTME: Unit test of the Test command AGENTS.md declares: the web packages install before pytest runs.
# ABOUTME: tests/test_page_cypher.py runs the page's TypeScript, which imports d3-geo from web/node_modules.
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def declared_test_command() -> str:
    text = (ROOT / "AGENTS.md").read_text()
    match = re.search(r"^Test command: `(.+)`$", text, re.MULTILINE)
    assert match, "AGENTS.md declares no Test command"
    return match.group(1)


def test_web_packages_install_before_pytest():
    command = declared_test_command()
    assert "npm ci" in command and "pytest" in command
    assert command.index("npm ci") < command.index("pytest"), (
        "the Test command runs pytest before `npm ci`, so tests/test_page_cypher.py "
        "cannot import d3-geo on a fresh clone"
    )
