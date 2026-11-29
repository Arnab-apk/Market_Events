from datetime import datetime, timezone

import pytest

from market_events import global_news

NOW = datetime(2026, 11, 29, 14, tzinfo=timezone.utc)


def _story(title, url, date):
    return f"<item><title>{title}</title><link>{url}</link><pubDate>{date}</pubDate></item>"


def test_feed_filters_invalid_dates_links_old_items_and_unrelated_headlines():
    items = [
        _story(
            "Brent jumps after tanker disruption",
            "https://source.test/oil?utm_medium=rss",
            "29 Nov 2026 12:00:00 GMT",
        ),
        _story("New tariffs", "javascript:alert(1)", "29 Nov 2026 12:00:00 GMT"),
        _story("Old stock market story", "https://source.test/old", "10 Nov 2026 12:00:00 GMT"),
        _story("Future rates report", "https://source.test/future", "30 Nov 2026 12:00:00 GMT"),
        _story("Arts exhibition", "https://source.test/arts", "29 Nov 2026 13:00:00 GMT"),
    ]
    rows, latest = global_news.parse_feed(
        f"<rss><channel>{''.join(items)}</channel></rss>".encode(), "Publisher", "Global", None, NOW
    )
    assert latest == "2026-11-29T13:00:00+00:00"
    assert rows == [
        {
            "title": "Brent jumps after tanker disruption",
            "url": "https://source.test/oil",
            "source": "Publisher",
            "region": "Global",
            "published_at": "2026-11-29T12:00:00+00:00",
            "topic": "energy",
            "mentioned": [],
        }
    ]


def test_feed_applies_the_known_rbi_timezone_only():
    assert (
        global_news._published("27 Nov 2026 19:45:00", "Reserve Bank of India").isoformat()
        == "2026-11-27T14:15:00+00:00"
    )
    assert global_news._published("27 Nov 2026 19:45:00", "Another source") is None
    with pytest.raises(ValueError, match="Unsupported feed"):
        global_news.parse_feed(b"<!DOCTYPE rss><rss />", "Publisher", "Global", None, NOW)
