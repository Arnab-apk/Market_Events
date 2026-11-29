from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from market_events.api import create_app
from market_events.config import Settings
from market_events.investment_demo import CUTOFF
from market_events.price_outlook import price_outlook
from market_events.schemas import MarketObservation

COMPANY = "LIVE:TEST"
BEGIN = datetime(2026, 1, 1, 10, tzinfo=timezone.utc)


def series(count):
    rows = []
    date = BEGIN
    while len(rows) < count:
        if date.weekday() < 5:
            price = 100 * 1.01 ** len(rows)
            rows.append(
                MarketObservation(
                    instrument_id=COMPANY,
                    market_family="equity",
                    timestamp=date,
                    available_at=date,
                    open=price,
                    high=price,
                    low=price,
                    close=price,
                    volume=1000,
                    currency="INR",
                    unit="share",
                )
            )
        date += timedelta(days=1)
    return rows


def test_consistent_five_session_returns_beat_flat_baseline():
    rows = series(41)
    cutoff = rows[-1].timestamp
    result = price_outlook(rows, cutoff, COMPANY)
    assert result["forecast_return"] == pytest.approx(1.01**5 - 1)
    assert result["model_mae"] == pytest.approx(0)
    assert result["flat_mae"] == pytest.approx(result["forecast_return"])
    assert len(result["trials"]) == 4
    assert all(trial["origin"] < trial["end"] <= cutoff for trial in result["trials"])
    assert price_outlook(series(52), cutoff, COMPANY) == result


def test_a_late_training_bar_cannot_create_a_historical_prediction():
    rows = series(41)
    cutoff = rows[-1].timestamp
    rows[1] = rows[1].model_copy(update={"available_at": cutoff})
    result = price_outlook(rows, cutoff, COMPANY)
    assert result["training_windows"] == 8
    assert len(result["trials"]) == 3
    assert result["forecast_return"] is None


def test_stale_and_insufficient_series_withhold_the_estimate():
    rows = series(40)
    cutoff = rows[-1].timestamp
    result = price_outlook(rows, cutoff, COMPANY)
    assert "training windows" in result["reason"]
    assert result["forecast_return"] is None
    stale = price_outlook(rows, cutoff + timedelta(days=5), COMPANY)
    assert "four days" in stale["reason"]
    assert stale["trials"] == []


def test_web_replay_bootstraps_a_fresh_demo_without_touching_local_data(tmp_path, monkeypatch):
    root = Path(__file__).resolve().parents[1]
    demo_path = tmp_path / "demo.sqlite"
    local_path = tmp_path / "local.sqlite"
    monkeypatch.setenv("MARKET_EVENTS_DEMO_DATABASE", str(demo_path))
    settings = Settings(root=root, database_path=local_path, mode="replay")
    with TestClient(create_app(root, settings)) as client:
        params = {"workspace": "demo", "universe": "demo"}
        payload = {"as_of": CUTOFF.isoformat()}
        assert client.get("/api/workspace", params=params).json()["articles"] == []
        assert not demo_path.exists()
        bootstrap = client.post("/api/investment-demo")
        assert bootstrap.status_code == 200
        assert client.post("/api/investment-demo").json() == bootstrap.json()
        screen = client.post("/api/paper/screen", params=params, json=payload).json()
        assert screen["shortlist"] == ["NSE:ASIANPAINT", "NSE:PIDILITIND"]
        assert any(not row["passed"] for row in screen["rows"])
        outlook = client.post("/api/price-outlook", params=params, json=payload)
        assert outlook.status_code == 200
        asian = next(row for row in outlook.json()["rows"] if row["company_id"] == "NSE:ASIANPAINT")
        assert asian["model_mae"] < asian["flat_mae"]
        assert asian["forecast_return"] > 0
        assert not local_path.exists()
