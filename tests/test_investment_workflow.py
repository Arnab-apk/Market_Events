"""Offline acceptance tests for the investment screen, from HTTP request to ranked evidence."""

from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest
import requests
from fastapi.testclient import TestClient

from market_events.agents import global_policy_agent
from market_events.api import create_app
from market_events.config import Settings
from market_events.paper_portfolio import build_screen
from market_events.policy_news import PolicyEvent
from market_events.research_ledger import scoped
from market_events.schemas import MarketObservation, ScreenResult
from market_events.storage import Storage
from market_events.web_workspace import view_workspace
from test_paper_portfolio import fixture_runs

ROOT = Path(__file__).resolve().parents[1]
CUTOFF = datetime(2026, 5, 1, 12, tzinfo=timezone.utc)
LIVE = {"workspace": "local", "universe": "live"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    def forbid_network(*args, **kwargs):
        pytest.fail("The investment workflow test attempted an external HTTP request")

    # TestClient calls FastAPI in-process. Only real HTTP transports are blocked.
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", forbid_network)
    monkeypatch.setattr(requests.adapters.HTTPAdapter, "send", forbid_network)
    settings = Settings(root=ROOT, database_path=tmp_path / "local.sqlite", mode="replay")
    with TestClient(create_app(ROOT, settings)) as web:
        yield web


def request_screen(client, scope, cutoff=CUTOFF, *, news=False, path="/api/investment/screen"):
    response = client.post(
        path, params=scope, json={"as_of": cutoff.isoformat(), "include_global_news": news}
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_live_ledger_matches_original_screen_and_records_four_real_steps(
    client,
    live_candidate,
    tmp_path,
):
    result = request_screen(client, LIVE)
    stages = result.pop("workflow")["stages"]
    with view_workspace(tmp_path / "local.sqlite") as storage:
        baseline = build_screen(scoped(storage, "live"), ROOT, CUTOFF)
    assert ScreenResult.model_validate(result) == baseline
    assert result["shortlist"] == [live_candidate]
    assert [(step["key"], step["status"]) for step in stages] == [
        ("evidence", "completed"),
        ("market", "completed"),
        ("policy", "skipped"),
        ("ranking", "completed"),
    ]
    assert all(step["name"] and step["summary"] and step["elapsed_ms"] >= 0 for step in stages)
    assert stages[1]["counts"]["company snapshots"] == len(result["rows"])
    assert stages[3]["counts"]["shortlisted companies"] == len(result["shortlist"])
    legacy = request_screen(client, LIVE, path="/api/paper/screen")
    assert ScreenResult.model_validate(legacy) == baseline


def test_later_saved_decisions_cannot_enter_an_earlier_screen(client, live_candidate):
    later = request_screen(client, LIVE)
    earlier = request_screen(client, LIVE, CUTOFF - timedelta(seconds=1))
    assert later["shortlist"] == [live_candidate] and earlier["rows"] == []
    earlier_count = earlier["workflow"]["stages"][0]["counts"]["eligible assessments"]
    later_count = later["workflow"]["stages"][0]["counts"]["eligible assessments"]
    assert earlier_count < later_count


@pytest.fixture
def live_candidate(tmp_path):
    """Put one invented decision and synthetic price series in the temporary local ledger."""
    identifier = "LIVE:NSE:ASIANPAINT"
    article, run = next(pair for pair in fixture_runs() if pair[1].run_id == "SYNTHETIC:RUN:AAA-1")
    article.article_id = "LIVE:TEST:earnings"
    article.first_seen_at = CUTOFF - timedelta(minutes=55)
    article.published_at = CUTOFF - timedelta(hours=1)
    run.article_id = article.article_id
    run.extraction.company_id = identifier
    run.decision_time = run.created_at = CUTOFF
    prices = []
    price = 100.0
    for stamp in (CUTOFF - timedelta(days=i, hours=2) for i in range(90, -1, -1)):
        if stamp.weekday() >= 5:
            continue
        price *= 1.017 if len(prices) % 2 == 0 else 0.988
        prices.append(
            MarketObservation(
                instrument_id=identifier,
                market_family="equity",
                timestamp=stamp,
                available_at=stamp + timedelta(minutes=5),
                open=price,
                high=price * 1.004,
                low=price * 0.996,
                close=price,
                volume=10_000,
                currency="INR",
                unit="share",
            )
        )
    with Storage(tmp_path / "local.sqlite") as storage:
        storage.add_articles([article])
        storage.add_observations(prices)
        storage.save_run(run)
    return identifier


def test_unavailable_optional_news_keeps_the_base_ranking(client, live_candidate, monkeypatch):
    def broken_archive(cutoff, root):
        raise OSError("fixture archive unavailable")

    monkeypatch.setattr(global_policy_agent, "recent_events", broken_archive)
    base = request_screen(client, LIVE)
    result = request_screen(client, LIVE, news=True)
    assert base["shortlist"] == [live_candidate]
    assert result["shortlist"] == base["shortlist"]
    assert result["rows"] == base["rows"]
    assert "global_news" not in result
    assert result["workflow"]["stages"][2]["status"] == "unavailable"


def test_future_policy_release_cannot_change_the_current_rank(client, live_candidate, monkeypatch):
    past = PolicyEvent("fed", "cut", CUTOFF - timedelta(hours=1), "https://example.invalid/past")
    future = PolicyEvent(
        "ecb", "hike", CUTOFF + timedelta(seconds=1), "https://example.invalid/future"
    )
    monkeypatch.setattr(
        global_policy_agent, "recent_events", lambda cutoff, root: ([past, future], "fixture", None)
    )
    result = request_screen(client, LIVE, news=True)
    news = result["global_news"]
    assert [event["url"] for event in news["events"]] == [past.url]
    assert news["ranks"][live_candidate]["adjustment"] > 0
    assert result["workflow"]["stages"][2]["counts"]["eligible rate changes"] == 1
