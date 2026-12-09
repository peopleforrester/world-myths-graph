# ABOUTME: A small Wikidata client for SPARQL, entity fetches and search, cached and throttled.
# ABOUTME: Each response is cached under data/raw/ by request, so a rerun reads disk, not Wikidata.
"""Wikidata access for the loader.

Wikidata rate-limits fast clients, so uncached requests are spaced out and a 429 or 5xx is
retried with the server's ``Retry-After`` or an exponential wait. After the last retry the
request fails loudly: the loader never continues with a partial read.
"""

from __future__ import annotations

import hashlib
import json
import logging
import time
from pathlib import Path
from typing import Any

import httpx

log = logging.getLogger(__name__)

API = "https://www.wikidata.org/w/api.php"
SPARQL = "https://query.wikidata.org/sparql"
USER_AGENT = "graph-loader/0.1 (python-httpx)"
RETRIES = 8
RETRYABLE = {
    "ratelimited", "maxlag", "cirrussearch-too-busy-error", "internal_api_error_DBQueryTimeoutError",
}


class WikidataError(RuntimeError):
    """Wikidata refused or failed a request after every retry."""


class Wikidata:
    """Cached, throttled access to the Wikidata API and query service."""

    def __init__(
        self,
        cache_dir: Path,
        min_interval: float = 1.5,
        transport: httpx.BaseTransport | None = None,
        sleep=time.sleep,
    ) -> None:
        self.cache_dir = cache_dir
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.min_interval = min_interval
        self._last = 0.0
        self._http = httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=90,
                                  transport=transport)
        self._sleep = sleep
        self.fetched = 0
        self.cached = 0

    def _get(self, url: str, params: dict[str, Any], accept: str = "application/json") -> Any:
        key = hashlib.sha256(json.dumps([url, params], sort_keys=True).encode()).hexdigest()[:24]
        path = self.cache_dir / f"{key}.json"
        if path.exists():
            self.cached += 1
            return json.loads(path.read_text())
        for attempt in range(RETRIES):
            wait = self.min_interval - (time.monotonic() - self._last)
            if wait > 0:
                self._sleep(wait)
            self._last = time.monotonic()
            try:
                r = self._http.get(url, params=params, headers={"Accept": accept})
            except httpx.TransportError as e:
                log.warning("Wikidata transport error (%s), attempt %d", e, attempt + 1)
                self._sleep(2**attempt)
                continue
            if r.status_code == 200:
                data = r.json()
                error = data.get("error") if isinstance(data, dict) else None
                if error:
                    if error.get("code") in RETRYABLE:
                        delay = 2 ** (attempt + 2)
                        log.warning("Wikidata %s, waiting %ds (attempt %d)", error.get("code"),
                                    delay, attempt + 1)
                        self._sleep(delay)
                        continue
                    raise WikidataError(f"{url} returned error {error}")
                path.write_text(json.dumps(data))
                self.fetched += 1
                return data
            if r.status_code in (429, 500, 502, 503, 504):
                delay = float(r.headers.get("Retry-After", 2 ** (attempt + 1)))
                log.warning("Wikidata %d, waiting %.0fs (attempt %d)", r.status_code, delay,
                            attempt + 1)
                self._sleep(min(delay, 120))
                continue
            raise WikidataError(f"{url} returned {r.status_code}: {r.text[:200]}")
        raise WikidataError(f"{url} failed after {RETRIES} attempts")

    def sparql(self, query: str) -> list[dict[str, str]]:
        """Run a SPARQL query; return each binding as {variable: value}."""
        data = self._get(SPARQL, {"query": query, "format": "json"},
                         accept="application/sparql-results+json")
        return [{k: v["value"] for k, v in b.items()} for b in data["results"]["bindings"]]

    def entities(self, ids: list[str], props: str) -> dict[str, Any]:
        """Fetch entities in batches of 50 (the API's limit) with English and mul labels."""
        out: dict[str, Any] = {}
        for i in range(0, len(ids), 50):
            batch = sorted(ids[i:i + 50])
            data = self._get(API, {"action": "wbgetentities", "ids": "|".join(batch),
                                   "props": props, "languages": "en|mul", "format": "json"})
            if "error" in data:
                raise WikidataError(f"wbgetentities: {data['error']}")
            out.update(data["entities"])
        return out

    def search(self, text: str, limit: int = 500, pages: int = 2) -> list[str]:
        """Full-text search of items; return the matching item ids."""
        ids: list[str] = []
        for page in range(pages):
            data = self._get(API, {"action": "query", "list": "search", "srsearch": text,
                                   "srnamespace": 0, "srlimit": limit,
                                   "sroffset": page * limit, "format": "json"})
            hits = data["query"]["search"]
            ids += [h["title"] for h in hits]
            if len(hits) < limit:
                break
        return ids


def label(entity: dict[str, Any]) -> str | None:
    """English label, else the multilingual one."""
    labels = entity.get("labels", {})
    for lang in ("en", "mul"):
        if lang in labels:
            return labels[lang]["value"]
    return None


def description(entity: dict[str, Any]) -> str:
    return entity.get("descriptions", {}).get("en", {}).get("value", "")


def claim_ids(entity: dict[str, Any], prop: str) -> list[str]:
    """Item ids a property's statements point to, skipping unknown and no-value."""
    out = []
    for s in entity.get("claims", {}).get(prop, []):
        v = s.get("mainsnak", {}).get("datavalue", {}).get("value")
        if isinstance(v, dict) and "id" in v:
            out.append(v["id"])
    return out


def claim_point(entity: dict[str, Any]) -> tuple[float, float] | None:
    """The first P625 coordinate as (lon, lat), if any."""
    for s in entity.get("claims", {}).get("P625", []):
        v = s.get("mainsnak", {}).get("datavalue", {}).get("value")
        if v:
            return float(v["longitude"]), float(v["latitude"])
    return None
