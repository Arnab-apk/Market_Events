"""Invented market sessions and authored model responses for the Investment desk replay."""

from datetime import datetime, timedelta, timezone

from .schemas import Article, MarketObservation

START = datetime(2026, 2, 2, 10, tzinfo=timezone.utc)
CUTOFF = datetime(2026, 5, 1, 12, tzinfo=timezone.utc)
SCENARIO = (
    (
        "syn-invest-paints",
        "NSE:ASIANPAINT",
        "Asian Paints",
        "earnings",
        "Asian Paints reports synthetic quarterly operating earnings growth.",
        0.0025,
        0.017,
    ),
    (
        "syn-invest-materials",
        "NSE:PIDILITIND",
        "Pidilite Industries",
        "order_announcement",
        "Pidilite Industries announces a synthetic supply contract.",
        0.0018,
        0.011,
    ),
    (
        "syn-invest-berger",
        "NSE:BERGEPAINT",
        "Berger Paints",
        "earnings",
        "Berger Paints reports a synthetic quarterly earnings decline.",
        -0.0015,
        -0.013,
    ),
)
CYCLE = (0.016, -0.013, 0.014, -0.012, 0.005)


def article_for(identifier: str) -> tuple[Article, dict] | None:
    """Return the exact synthetic source and its replay responses."""
    for key, instrument, name, event, quote, _, _ in SCENARIO:
        if key != identifier:
            continue
        article = Article(
            article_id=key,
            source_url=f"https://example.invalid/synthetic/{key}",
            text=f"EXPLICITLY SYNTHETIC INVESTMENT REPLAY. {quote}",
            published_at=CUTOFF - timedelta(hours=4),
            first_seen_at=CUTOFF - timedelta(hours=3, minutes=55),
        )
        common = {
            "event_type": event,
            "candidate_entities": [name],
            "source_spans": [quote],
            "reason": "Authored synthetic replay fixture",
        }
        return article, {
            "filter": {**common, "relevance": "relevant"},
            "extraction": {
                **common,
                "event_id": f"event-{key}",
                "company_id": instrument,
                "commodity_id": None,
                "direction": "uncertain",
                "amounts": [],
                "validation_status": "validated",
            },
        }
    return None


def demo_prices() -> list[MarketObservation]:
    """Create a later synthetic window without editing any January replay inputs."""
    days = [
        START + timedelta(days=offset)
        for offset in range((CUTOFF.date() - START.date()).days + 1)
        if (START + timedelta(days=offset)).weekday() < 5
    ]
    result = []
    for instrument, family, unit, trend, last_change in [
        *((item[1], "equity", "share", item[5], item[6]) for item in SCENARIO),
        ("NSE:NIFTY_MATERIALS", "benchmark", "index_point", 0.0, 0.0),
    ]:
        close = 100.0
        for index, day in enumerate(days):
            change = trend + CYCLE[index % len(CYCLE)] if family == "equity" else 0
            close = round(close * (1 + (last_change if index == len(days) - 1 else change)), 6)
            result.append(
                MarketObservation(
                    instrument_id=instrument,
                    market_family=family,
                    timestamp=day,
                    available_at=day + timedelta(minutes=5),
                    open=close,
                    high=close * 1.004,
                    low=close * 0.996,
                    close=close,
                    volume=10_000,
                    currency="INR",
                    unit=unit,
                )
            )
    return result


def load_investment_demo(settings) -> list[str]:
    """Save the ordinary recorded pipeline runs in the isolated demo ledger."""
    from .config import Settings
    from .pipeline import Dependencies, analyse_article
    from .schemas import ExecutionPolicy
    from .storage import Storage

    config = Settings(
        root=settings.root, database_path=settings.database_path, universe="demo", mode="replay"
    )
    with Storage(config.database_path) as storage:
        articles = [fixture[0] for item in SCENARIO if (fixture := article_for(item[0]))]
        storage.add_articles(articles)
        storage.add_observations(demo_prices())
        deps = Dependencies(storage, config)
        return [
            analyse_article(article.article_id, CUTOFF, ExecutionPolicy.slm_delegate, deps).run_id
            for article in articles
        ]
