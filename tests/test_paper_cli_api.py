"""Paper portfolio CLI subcommands and HTTP routes: offline smoke and error contracts."""

import json
import socket

import pytest
import requests
from fastapi.testclient import TestClient

import market_events.api as api_module
from market_events.__main__ import main
from market_events.config import LiveDataSettings, Settings
from market_events.schemas import PAPER_LABEL, MarketObservation, PaperPlan, ScreenResult
from market_events.storage import Storage
from test_paper_portfolio import (
    AS_OF,
    EXPECTED,
    fixture_observations,
    fixture_runs,
    load_paper_fixture,
    rules_root,
)

AS_OF_TEXT = "2020-12-31T15:30:00+05:30"
AAA, BBB = "SYNTHETIC:NSE:AAA", "SYNTHETIC:NSE:BBB"


@pytest.fixture(autouse=True)
def offline_only(monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError("paper CLI/API must never use the network")

    monkeypatch.setattr(requests.sessions.Session, "request", forbidden)
    monkeypatch.setattr(socket, "create_connection", forbidden)


@pytest.fixture
def workspace(tmp_path):
    root = rules_root(tmp_path)
    database = load_paper_fixture(tmp_path / "data/paper.sqlite")
    return root, database


def cli(root, database, *args):
    return main(["--root", str(root), "--database", str(database), "--universe", "demo", *args])


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


def test_paper_screen_prints_a_table_and_json(workspace, capsys):
    root, database = workspace
    assert cli(root, database, "paper-screen", "--as-of", AS_OF_TEXT) == 0
    table = capsys.readouterr().out
    assert PAPER_LABEL in table
    assert AAA in table and "PASS" in table and "FAIL" in table

    assert cli(root, database, "paper-screen", "--as-of", AS_OF_TEXT, "--json") == 0
    result = ScreenResult.model_validate_json(capsys.readouterr().out)
    assert result.shortlist == EXPECTED["shortlist"]


def test_paper_size_saves_a_plan_that_paper_risk_rechecks(workspace, capsys):
    root, database = workspace
    assert cli(root, database, "paper-size", "--as-of", AS_OF_TEXT, "--json") == 0
    captured = capsys.readouterr()
    plan = PaperPlan.model_validate_json(captured.out)
    assert {p.instrument_id: p.quantity for p in plan.proposals} == EXPECTED["quantities"]
    saved = list((root / "runs" / "paper").glob("*.json"))
    assert len(saved) == 1 and str(saved[0].name) in captured.err

    assert cli(root, database, "paper-risk", "--plan", str(saved[0])) == 0
    table = capsys.readouterr().out
    assert PAPER_LABEL in table and "PASS" in table and "BLOCK" not in table


def test_paper_size_table_and_budget_option(workspace, capsys):
    root, database = workspace
    assert cli(root, database, "paper-size", "--as-of", AS_OF_TEXT, "--budget", "50000") == 0
    table = capsys.readouterr().out
    assert PAPER_LABEL in table and "50,000" in table and "buy" in table


def test_paper_rebalance_reads_a_positions_file(workspace, capsys, tmp_path):
    root, database = workspace
    positions = tmp_path / "positions.json"
    positions.write_text(
        json.dumps(
            [{"instrument_id": AAA, "quantity": 40}, {"instrument_id": BBB, "quantity": 40}]
        ),
        encoding="utf-8",
    )
    args = (
        "paper-rebalance",
        "--positions",
        str(positions),
        "--cash",
        "9200",
        "--as-of",
        AS_OF_TEXT,
    )
    assert cli(root, database, *args, "--json") == 0
    plan = PaperPlan.model_validate_json(capsys.readouterr().out)
    assert [p.side for p in plan.proposals][:2] == ["sell", "sell"]
    assert cli(root, database, *args, "--no-save") == 0
    assert "sell" in capsys.readouterr().out


def test_paper_size_on_demo_dates_is_an_empty_plan_not_a_crash(tmp_path, capsys):
    root = rules_root(tmp_path)
    database = tmp_path / "data/empty.sqlite"
    assert cli(root, database, "paper-size", "--as-of", AS_OF_TEXT, "--no-save") == 0
    out = capsys.readouterr().out
    assert PAPER_LABEL in out and "Warning" in out


def test_paper_cli_errors_are_clean(workspace, capsys, tmp_path):
    root, database = workspace
    assert cli(root, database, "paper-size", "--as-of", "2020-12-31T15:30:00") == 1
    assert "timezone" in capsys.readouterr().err
    assert cli(root, database, "paper-risk", "--plan", str(tmp_path / "missing.json")) == 1
    assert "Error" in capsys.readouterr().err


# ---------------------------------------------------------------------------
# HTTP API
# ---------------------------------------------------------------------------


def live(identifier):
    return identifier.replace("SYNTHETIC:", "LIVE:", 1)


@pytest.fixture
def web(workspace, monkeypatch):
    root, _ = workspace
    path = root / "data/live-fixture.sqlite"
    figures = fixture_observations()
    instruments = {live(row.instrument_id) for row in figures}
    live_universe = {
        "version": "http-test-v1",
        "source": "https://fixtures.invalid/paper",
        "instruments": [
            {
                "instrument_id": identifier,
                "name": identifier,
                "trading_symbol": identifier.split(":")[-1],
                "exchange": "NSE",
                "currency": "INR",
                "unit": "share",
                "market_family": "equity",
                "source": "https://fixtures.invalid/paper",
            }
            for identifier in sorted(instruments)
        ],
    }
    (root / "configs/live_universe.json").write_text(json.dumps(live_universe), encoding="utf-8")
    with Storage(path) as store:
        store.add_observations(
            MarketObservation(
                **{
                    **row.model_dump(exclude={"observation_id"}),
                    "instrument_id": live(row.instrument_id),
                }
            )
            for row in figures
        )
        for article, run in fixture_runs():
            article.article_id = live(article.article_id)
            run.article_id = article.article_id
            run.extraction.company_id = live(run.extraction.company_id)
            store.add_articles([article])
            store.save_run(run)
    monkeypatch.setenv("MARKET_EVENTS_WEB_ORIGIN", "http://127.0.0.1:3000")
    settings = Settings(root=root, database_path=path, live_data=LiveDataSettings(access_token=""))
    with TestClient(api_module.create_app(root=root, settings=settings)) as client:
        yield client, root


def test_api_screen_size_and_rebalance(web):
    client, root = web
    screen = client.post("/api/paper/screen", json={"as_of": AS_OF_TEXT})
    assert screen.status_code == 200, screen.text
    assert screen.json()["shortlist"] == [live(identifier) for identifier in EXPECTED["shortlist"]]

    size = client.post("/api/paper/size", json={"as_of": AS_OF_TEXT})
    assert size.status_code == 200, size.text
    plan = PaperPlan.model_validate(size.json())
    assert {p.instrument_id: p.quantity for p in plan.proposals} == {
        live(identifier): qty for identifier, qty in EXPECTED["quantities"].items()
    }
    assert plan.as_of == AS_OF and plan.label == PAPER_LABEL
    assert not (root / "runs").exists(), "API routes are read-only and save nothing"

    body = {
        "as_of": AS_OF_TEXT,
        "positions": [
            {"instrument_id": live(AAA), "quantity": 40},
            {"instrument_id": live(BBB), "quantity": 40},
        ],
        "cash_inr": 9200,
    }
    rebalance = client.post("/api/paper/rebalance", json=body)
    assert rebalance.status_code == 200, rebalance.text
    assert {v["verdict"] for v in rebalance.json()["verdicts"]} == {"PASS"}


def test_api_budget_and_universe_scoping(web, workspace):
    client, root = web
    sized = client.post("/api/paper/size", json={"as_of": AS_OF_TEXT, "budget_inr": 50000})
    assert sized.status_code == 200 and sized.json()["budget_inr"] == 50000
    assert (
        client.post(
            "/api/paper/size", params={"universe": "demo"}, json={"as_of": AS_OF_TEXT}
        ).status_code
        == 422
    )
    # A legacy ledger can remain on disk without exposing its synthetic records publicly.
    settings = Settings(root=root, database_path=workspace[1])
    with TestClient(api_module.create_app(root=root, settings=settings)) as legacy:
        response = legacy.post("/api/paper/size", json={"as_of": AS_OF_TEXT})
    assert response.status_code == 200, response.text
    assert response.json()["proposals"] == [] and response.json()["warnings"]


@pytest.mark.parametrize(
    "path,body",
    [
        ("/api/paper/screen", {"as_of": "2020-12-31T15:30:00"}),
        ("/api/paper/size", {"as_of": AS_OF_TEXT, "budget_inr": -5}),
        ("/api/paper/size", {"as_of": AS_OF_TEXT, "budget_inr": "NaN"}),
        ("/api/paper/size", {"as_of": AS_OF_TEXT, "unknown": 1}),
        (
            "/api/paper/rebalance",
            {
                "as_of": AS_OF_TEXT,
                "positions": [{"instrument_id": live(AAA), "quantity": -1}],
                "cash_inr": 0,
            },
        ),
        ("/api/paper/rebalance", {"as_of": AS_OF_TEXT, "positions": [], "cash_inr": -1}),
    ],
)
def test_api_rejects_malformed_requests(web, path, body):
    client, _ = web
    assert client.post(path, json=body).status_code == 422


def test_api_unknown_holding_is_a_clean_422(web):
    client, _ = web
    body = {
        "as_of": AS_OF_TEXT,
        "positions": [{"instrument_id": "SYNTHETIC:NSE:ZZZ", "quantity": 1}],
        "cash_inr": 0,
    }
    response = client.post("/api/paper/rebalance", json=body)
    assert response.status_code == 422 and "SYNTHETIC:NSE:ZZZ" in response.json()["detail"]
