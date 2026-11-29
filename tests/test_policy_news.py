from datetime import datetime, timedelta, timezone

from market_events.policy_news import (
    WINDOW,
    PolicyEvent,
    active_events,
    parse_statement,
    rank_with_news,
)
from market_events.schemas import ScreenResult, ScreenRow

CUTOFF = datetime(2024, 9, 13, 16, tzinfo=timezone.utc)
FED_URL = "https://www.federalreserve.gov/newsevents/pressreleases/monetary20221102a.htm"
ECB_URL = "https://www.ecb.europa.eu/press/pr/date/2024/html/ecb.mp240912~67cb23badb.en.html"


def test_parses_official_actions_and_uses_publisher_time_zone():
    fed = parse_statement(
        FED_URL,
        "<p>For release at 2:00 p.m. EDT</p><p>The Committee decided to raise the target range for the federal funds rate.</p>",
    )
    ecb = parse_statement(
        ECB_URL,
        "<p>The Governing Council today decided to lower the deposit facility rate by 25 basis points.</p>",
    )
    assert fed == PolicyEvent(
        "fed", "hike", datetime(2022, 11, 2, 18, 5, tzinfo=timezone.utc), FED_URL
    )
    assert ecb == PolicyEvent(
        "ecb", "cut", datetime(2024, 9, 12, 12, 20, tzinfo=timezone.utc), ECB_URL
    )
    assert (
        parse_statement(FED_URL.replace("www.federalreserve.gov", "elsewhere.test"), "text") is None
    )


def test_cutoff_ignores_future_expired_and_superseded_events():
    valid = PolicyEvent("ecb", "cut", CUTOFF - timedelta(days=1), ECB_URL)
    old = PolicyEvent("fed", "cut", CUTOFF - WINDOW - timedelta(seconds=1), FED_URL)
    future = PolicyEvent("fed", "cut", CUTOFF + timedelta(seconds=1), FED_URL)
    earlier = PolicyEvent("ecb", "hike", CUTOFF - timedelta(days=2), ECB_URL)
    hold = PolicyEvent("ecb", "hold", CUTOFF, ECB_URL)
    assert active_events([valid, old, future, earlier], CUTOFF) == (valid,)
    assert active_events([hold, valid, old, future, earlier], CUTOFF) == ()


def test_news_adjustment_changes_order_without_promoting_failed_candidates():
    def row(symbol, rank, score):
        identifier = f"LIVE:NSE:{symbol}"
        return ScreenRow(
            company_id=identifier,
            instrument_id=identifier,
            score=score,
            rank=rank,
            passed=rank is not None,
        )

    starter, sensitive, failed = (
        row("ITC", 1, 0.46),
        row("LT", 2, 0.43),
        row("BAJFINANCE", None, 0.95),
    )
    screen = ScreenResult(
        as_of=CUTOFF,
        rules_version="test",
        rows=[starter, sensitive, failed],
        shortlist=[starter.instrument_id],
    )
    event = PolicyEvent("ecb", "cut", CUTOFF, ECB_URL)
    ranking, details, _ = rank_with_news(screen, [event])
    assert ranking == [sensitive.instrument_id]
    assert details[sensitive.instrument_id]["base_rank"] == 2
    assert details[sensitive.instrument_id]["adjustment"] == 0.125
    assert failed.instrument_id not in details
    assert screen.shortlist == [starter.instrument_id]
