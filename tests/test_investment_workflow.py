"""Offline acceptance tests for the investment screen, from HTTP request to ranked evidence."""

from datetime import timedelta
from pathlib import Path
from shutil import copyfile

import httpx
import pytest
import requests
from fastapi.testclient import TestClient

from market_events.agents import global_policy_agent
from market_events.api import create_app
from market_events.config import Settings
from market_events.investment_demo import CUTOFF, demo_prices
from market_events.paper_portfolio import build_screen
from market_events.policy_news import PolicyEvent
from market_events.research_ledger import scoped
from market_events.schemas import MarketObservation, ScreenResult
from market_events.storage import Storage
from market_events.web_workspace import view_workspace
from test_paper_portfolio import fixture_runs

ROOT = Path(__file__).resolve().parents[1]
BUNDLED = ROOT / "data/web_demo.sqlite"
DEMO = {"workspace": "demo", "universe": "demo"}
LIVE = {"workspace": "local", "universe": "live"}


@pytest.fixture
def demo_database(tmp_path):
    path = tmp_path / "web-demo.sqlite"
    copyfile(BUNDLED, path)
    return path


@pytest.fixture
def client(tmp_path, monkeypatch, demo_database):
    def forbid_network(*args, **kwargs):
        pytest.fail("The investment workflow test attempted an external HTTP request")

    # TestClient calls FastAPI in-process. Only real HTTP transports are blocked.
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", forbid_network)
    monkeypatch.setattr(requests.adapters.HTTPAdapter, "send", forbid_network)
    monkeypatch.setenv("MARKET_EVENTS_DEMO_DATABASE", str(demo_database))
    settings = Settings(root=ROOT, database_path=tmp_path / "local.sqlite", mode="replay")
    with TestClient(create_app(ROOT, settings)) as web:
        yield web


def request_screen(client, scope, cutoff=CUTOFF, *, news=False, path="/api/investment/screen"):
    response = client.post(
        path, params=scope, json={"as_of": cutoff.isoformat(), "include_global_news": news}
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_bundled_replay_matches_the_original_screen_and_records_four_real_steps(client, demo_database):
    response = client.post("/api/investment-demo", params=DEMO, json={})
    assert response.status_code == 200, response.text
    result = request_screen(client, DEMO, news=True)
    stages = result.pop("workflow")["stages"]
    with view_workspace(demo_database) as storage:
        baseline = build_screen(scoped(storage, "demo"), ROOT, CUTOFF)
    assert ScreenResult.model_validate(result) == baseline
    assert result["shortlist"] == ["NSE:ASIANPAINT", "NSE:PIDILITIND"]
    assert [(step["key"], step["status"]) for step in stages] == [
        ("evidence", "completed"),
        ("market", "completed"),
        ("policy", "skipped"),  # The demo always stays offline, even on opt-in.
        ("ranking", "completed"),
    ]
    assert all(step["name"] and step["summary"] and step["elapsed_ms"] >= 0 for step in stages)
    assert stages[1]["counts"]["company snapshots"] == len(result["rows"])
    assert stages[3]["counts"]["shortlisted companies"] == len(result["shortlist"])
    legacy = request_screen(client, DEMO, path="/api/paper/screen")
    assert ScreenResult.model_validate(legacy) == baseline


def test_later_replay_decisions_cannot_enter_an_earlier_screen(client):
    response = client.post("/api/investment-demo", params=DEMO, json={})
    assert response.status_code == 200, response.text
    later = request_screen(client, DEMO)
    earlier = request_screen(client, DEMO, CUTOFF - timedelta(seconds=1))
    later_ids = {row["run_id"] for row in later["rows"]}
    earlier_ids = {row["run_id"] for row in earlier["rows"]}
    assert later_ids.isdisjoint(earlier_ids)
    earlier_count = earlier["workflow"]["stages"][0]["counts"]["eligible assessments"]
    later_count = later["workflow"]["stages"][0]["counts"]["eligible assessments"]
    assert earlier_count < later_count
    assert request_screen(client, LIVE)["rows"] == []


@pytest.fixture
def live_candidate(tmp_path):
    """Put one invented decision and synthetic price series in the temporary local ledger."""
    identifier = "LIVE:NSE:ASIANPAINT"
    article, run = next(pair for pair in fixture_runs() if pair[1].run_id == "SYNTHETIC:RUN:AAA-1")
    article.article_id = "LIVE:TEST:earnings"
    run.article_id = article.article_id
    run.extraction.company_id = identifier
    run.decision_time = CUTOFF
    prices = []
    for row in demo_prices():
        if row.instrument_id == "NSE:ASIANPAINT":
            data = row.model_dump(exclude={"observation_id"})
            prices.append(MarketObservation(**{**data, "instrument_id": identifier}))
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
