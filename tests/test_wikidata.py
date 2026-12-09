# ABOUTME: Tests for the Wikidata client: caching, retries on rate limits and error bodies.
# ABOUTME: Drives the real request path with an httpx mock transport, so no network is touched.
import httpx
import pytest

from pipeline.wikidata import Wikidata, WikidataError, claim_ids, claim_point


def client(tmp_path, responses):
    calls = []

    def handler(request):
        calls.append(request)
        return responses.pop(0)

    wd = Wikidata(tmp_path, min_interval=0, transport=httpx.MockTransport(handler),
                  sleep=lambda s: None)
    return wd, calls


def hits(*ids):
    return httpx.Response(200, json={"query": {"search": [{"title": i} for i in ids]}})


def test_search_retries_a_busy_error_body_and_caches_only_the_answer(tmp_path):
    busy = httpx.Response(200, json={"error": {"code": "cirrussearch-too-busy-error"}})
    wd, calls = client(tmp_path, [busy, hits("Q1", "Q2")])
    assert wd.search("haswbstatement:P31=Q5") == ["Q1", "Q2"]
    assert len(calls) == 2
    assert wd.search("haswbstatement:P31=Q5") == ["Q1", "Q2"]
    assert len(calls) == 2 and wd.cached == 1


def test_rate_limit_status_is_retried(tmp_path):
    wd, calls = client(tmp_path, [httpx.Response(429, headers={"Retry-After": "1"}), hits("Q3")])
    assert wd.search("x") == ["Q3"]
    assert len(calls) == 2


def test_other_error_body_fails_loudly_and_is_not_cached(tmp_path):
    bad = httpx.Response(200, json={"error": {"code": "badvalue"}})
    wd, _ = client(tmp_path, [bad])
    with pytest.raises(WikidataError, match="badvalue"):
        wd.search("x")
    assert not list(tmp_path.glob("*.json"))


def test_claim_helpers_read_items_and_points():
    entity = {"claims": {
        "P31": [{"mainsnak": {"datavalue": {"value": {"id": "Q178885"}}}},
                {"mainsnak": {"snaktype": "somevalue"}}],
        "P625": [{"mainsnak": {"datavalue": {"value": {"longitude": 23.0, "latitude": 38.5}}}}],
    }}
    assert claim_ids(entity, "P31") == ["Q178885"]
    assert claim_point(entity) == (23.0, 38.5)
