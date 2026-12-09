# ABOUTME: Roots every test's tmp_path in this repo's git-ignored tmp/, never the system tempdir.
# ABOUTME: Each run gets its own directory there, removed when the run ends; git stops at it.

"""The PRD 526 (llm-coding-workflow#526) root conftest.py; other repos copy this file.

Three things a copy must keep, each of which broke a repo that left it out
(mrf-knowledge-mcp#76, scripts-knowledge#71):

- tmp/ is made first. pytest makes a given basetemp with mkdir() and no parents,
  so a missing tmp/ fails the run before any test starts.
- The basetemp is added to GIT_CEILING_DIRECTORIES. Under tmp/ it sits inside this
  repo's git work tree, so git run in tmp_path (a synthetic corpus, a `git ls-files`)
  would find this repo instead of none, and fail on the ignored tmp/ with
  "directory entry not superset of prefix". The ceiling stops the search there; a
  repo a test makes with `git init` inside tmp_path is still found.
- With a root conftest.py, ruff's isort counts `from conftest import ...` in tests
  as first-party, so those imports move into the first-party block; run
  `ruff check --fix` once after copying this file.
"""

from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent


@pytest.hookimpl(tryfirst=True)
def pytest_configure(config: pytest.Config) -> None:
    """Give the run its own basetemp under tmp/ unless --basetemp names one, and fence git there.

    Left alone, pytest roots tmp_path at /tmp/pytest-of-<user>. Pass --basetemp
    to keep a failing test's files; it gets the git ceiling too.
    """
    if config.option.basetemp is None:
        (ROOT / "tmp").mkdir(exist_ok=True)
        run = tempfile.mkdtemp(prefix="pytest-", dir=ROOT / "tmp")
        config.option.basetemp = str(Path(run) / "basetemp")
        config.add_cleanup(lambda: shutil.rmtree(run, ignore_errors=True))

    before = os.environ.get("GIT_CEILING_DIRECTORIES")
    basetemp = str(Path(config.option.basetemp).resolve())
    os.environ["GIT_CEILING_DIRECTORIES"] = os.pathsep.join(filter(None, [basetemp, before]))
    config.add_cleanup(lambda: _restore("GIT_CEILING_DIRECTORIES", before))


def _restore(name: str, value: str | None) -> None:
    if value is None:
        os.environ.pop(name, None)
    else:
        os.environ[name] = value
