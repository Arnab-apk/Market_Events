from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from market_events.api import create_app
from market_events.config import Settings
from market_events.price_outlook import price_outlook
from market_events.schemas import MarketObservation
from market_events.storage import Storage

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


def test_live_outlook_reads_saved_prices_and_compares_with_flat_baseline(tmp_path):
    root = Path(__file__).resolve().parents[1]
    path = tmp_path / "fixture.sqlite"
    identifier = "LIVE:NSE:ASIANPAINT"
    rows = [
        MarketObservation(
            **{**row.model_dump(exclude={"observation_id"}), "instrument_id": identifier}
        )
        for row in series(41)
    ]
    with Storage(path) as store:
        store.add_observations(rows)
    before = path.read_bytes()
    with TestClient(create_app(root, Settings(root=root, database_path=path))) as client:
        outlook = client.post("/api/price-outlook", json={"as_of": rows[-1].timestamp.isoformat()})
    assert outlook.status_code == 200, outlook.text
    asian = next(row for row in outlook.json()["rows"] if row["company_id"] == identifier)
    assert asian["model_mae"] < asian["flat_mae"]
    assert asian["forecast_return"] > 0
    assert path.read_bytes() == before
