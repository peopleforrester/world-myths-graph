# ABOUTME: The shared graph and the relate CLI: Cypher over Neo4j's HTTP Query API, and relate runs.
# ABOUTME: NEO4J_* variables pick the server; unset, they name the container compose.yaml starts.
"""Reach the shared graph.

The loader and the agents talk to Neo4j two ways: Cypher over the HTTP Query API v2 (to make
constraints and ask questions), and the ``relate pull`` and ``relate push`` commands, which use
the same API. The CLI reads the credentials from the ``NEO4J_*`` process variables.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import time
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

import httpx

# The container in compose.yaml. Point NEO4J_URI and the rest at another server to use it.
CONTAINER = {
    "NEO4J_URI": "http://127.0.0.1:7474",
    "NEO4J_USERNAME": "neo4j",
    "NEO4J_PASSWORD": "world-myths-local",
    "NEO4J_DATABASE": "neo4j",
}
INSTALL = "curl -sSfL https://relatedb.ai/install.sh | bash"


class Neo4jError(RuntimeError):
    """Neo4j refused a statement or could not be reached."""


class RelateError(RuntimeError):
    """A relate command exited with an error."""


@dataclass(frozen=True)
class Neo4j:
    uri: str
    username: str
    password: str
    database: str

    @classmethod
    def from_env(cls, env: Mapping[str, str] = os.environ) -> Neo4j:
        get = {k: env.get(k) or v for k, v in CONTAINER.items()}
        return cls(get["NEO4J_URI"].rstrip("/"), get["NEO4J_USERNAME"], get["NEO4J_PASSWORD"],
                   get["NEO4J_DATABASE"])

    def env(self) -> dict[str, str]:
        return {"NEO4J_URI": self.uri, "NEO4J_USERNAME": self.username,
                "NEO4J_PASSWORD": self.password, "NEO4J_DATABASE": self.database}

    def query(self, statement: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        """Run one statement and return its rows as dicts."""
        url = f"{self.uri}/db/{self.database}/query/v2"
        try:
            resp = httpx.post(url, json={"statement": statement, "parameters": params or {}},
                              auth=(self.username, self.password), timeout=120)
        except httpx.HTTPError as e:
            raise Neo4jError(f"cannot reach Neo4j at {self.uri}: {e}") from e
        body = resp.json() if resp.content else {}
        if resp.status_code >= 400 or body.get("errors"):
            errors = body.get("errors") or [{"message": resp.text}]
            raise Neo4jError(f"Neo4j answered {resp.status_code} to {statement.splitlines()[0]!r}: "
                             + "; ".join(e.get("message", "") for e in errors))
        fields = body["data"]["fields"]
        return [dict(zip(fields, row, strict=True)) for row in body["data"]["values"]]

    def wait(self, timeout: float = 180) -> None:
        """Block until Neo4j answers a query, printing one line while it starts."""
        deadline = time.monotonic() + timeout
        said = False
        while True:
            try:
                self.query("RETURN 1 AS ok")
                return
            except Neo4jError as e:
                if time.monotonic() > deadline:
                    raise Neo4jError(f"Neo4j at {self.uri} did not answer in {timeout:.0f} s: {e}") from e
                if not said:
                    print(f"waiting for Neo4j at {self.uri} ...", flush=True)
                    said = True
                time.sleep(2)


def relate_binary() -> str:
    path = shutil.which("relate")
    if path is None:
        raise SystemExit(f"the relate CLI is not on PATH; install it with: {INSTALL}")
    return path


def relate(args: list[str], neo4j: Neo4j) -> str:
    """Run ``relate <args>`` with the shared graph's credentials and return its standard output."""
    proc = subprocess.run([relate_binary(), *args], env={**os.environ, **neo4j.env()},
                          capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RelateError(f"relate {args[0]} exited {proc.returncode}:\n{proc.stderr.strip()}")
    return proc.stdout
