"""Cutoff-safe ranking experiment based on published Fed and ECB rate decisions."""

import json
import re
from dataclasses import asdict, dataclass
from datetime import date, datetime, time, timedelta
from html import unescape
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

import httpx

from .schemas import ScreenResult, utc

ISSUERS = {
    "fed": (
        "Federal Reserve",
        "www.federalreserve.gov",
        re.compile(r"/newsevents/pressreleases/monetary(20\d{6})a\.htm"),
    ),
    "ecb": (
        "European Central Bank",
        "www.ecb.europa.eu",
        re.compile(r"/press/pr/date/20\d{2}/html/ecb\.mp(\d{6})~[a-f0-9]+\.en\.html"),
    ),
}
RATE_EXPOSURES = {
    "INDIGO": "Aircraft financing and demand for travel",
    "ASIANPAINT": "Housing and renovation demand",
    "BERGEPAINT": "Housing and renovation demand",
    "PIDILITIND": "Construction and renovation demand",
    "LT": "Financing costs for infrastructure and capital spending",
    "BAJFINANCE": "Borrower demand and financing costs",
}
VERSION = "global-policy-v1"
WINDOW = timedelta(days=4)
WEIGHT = 0.125


@dataclass(frozen=True)
class PolicyEvent:
    issuer: str
    action: str
    available_at: datetime
    url: str


def statement_source(url):
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.username or parts.password:
        return None
    for issuer, (_, host, pattern) in ISSUERS.items():
        if parts.netloc == host and (match := pattern.fullmatch(parts.path)):
            return issuer, datetime.strptime(
                match[1], "%Y%m%d" if issuer == "fed" else "%y%m%d"
            ).date()
    return None


def parse_statement(url, html):
    """Recognize official policy actions. An unrecognized or ambiguous statement has no score."""
    source = statement_source(url)
    if not source:
        return None
    issuer, day = source
    text = " ".join(unescape(re.sub(r"<[^>]+>", " ", html)).lower().split())
    if issuer == "fed":
        match = re.search(
            r"decided to (raise|lower|reduce|maintain|keep) the target range for the federal funds rate",
            text,
        )
        release = re.search(r"for release at (\d{1,2}):(\d{2})\s*([ap])\.?m\.?", text)
        if not match or not release:
            return None
        hour = int(release[1]) % 12 + (12 if release[3] == "p" else 0)
        when = datetime.combine(day, time(hour, int(release[2])), ZoneInfo("America/New_York"))
    else:
        match = re.search(
            r"decided to (raise|increase|lower|reduce|cut|keep|maintain) the (?:(?:three )?key ecb interest rates|deposit facility rate)",
            text,
        )
        if not match and re.search(
            r"the (?:three )?key ecb interest rates (?:will )?remain unchanged|the deposit facility will remain unchanged|decided to leave the interest rate on the main refinancing operations.{0,190}?unchanged",
            text,
        ):
            action = "hold"
        elif not match:
            return None
        clock = time(14, 15) if day >= date(2022, 7, 21) else time(13, 45)
        when = datetime.combine(day, clock, ZoneInfo("Europe/Berlin"))
    if match:
        verb = match[1]
        action = (
            "hike"
            if verb in {"raise", "increase"}
            else "cut"
            if verb in {"lower", "reduce", "cut"}
            else "hold"
        )
    return PolicyEvent(issuer, action, utc(when) + timedelta(minutes=5), url)


def archive_events(root):
    """Read the bundled snapshot of original policy releases."""
    path = root / "configs/global_policy_archive.json"
    if not path.exists():
        return [], None
    sources = json.loads(path.read_text(encoding="utf-8"))
    events = [
        PolicyEvent(
            row["issuer"], row["action"], datetime.fromisoformat(row["available_at"]), row["url"]
        )
        for row in sources["events"]
    ]
    return events, sources["checked_at"]


def recent_events(cutoff, root):
    """Use archived decisions and attempt recent official publisher links on current screens."""
    from .global_news import global_market_news

    events, archived_at = archive_events(root)
    feed_checked_at = None
    if utc(datetime.now().astimezone()) - utc(cutoff) <= WINDOW:
        feed = global_market_news()
        feed_checked_at = feed["checked_at"]
        known = {row.url for row in events}
        for story in feed["stories"]:
            url = story["url"]
            if url in known or not statement_source(url):
                continue
            stamp = utc(datetime.fromisoformat(story["published_at"]))
            if not utc(cutoff) - WINDOW <= stamp <= utc(cutoff):
                continue
            known.add(url)
            try:
                response = httpx.get(url, timeout=5)
                response.raise_for_status()
                if row := parse_statement(url, response.text):
                    events.append(row)
            except httpx.HTTPError:
                continue
    return events, archived_at, feed_checked_at


def active_events(events, cutoff):
    latest = {}
    for event in sorted(events, key=lambda row: row.available_at):
        if cutoff - WINDOW <= event.available_at <= cutoff:
            latest[event.issuer] = event
    return tuple(event for event in latest.values() if event.action in {"hike", "cut"})


def rank_with_news(screen: ScreenResult, events):
    """Rerank existing passes without changing screening checks or evidence scores."""
    active = active_events(events, screen.as_of)
    entries = {}
    for row in screen.rows:
        symbol = row.instrument_id.rsplit(":", 1)[-1]
        if row.rank is None or row.score is None:
            continue
        exposure = RATE_EXPOSURES.get(symbol)
        impact = (
            sum(WEIGHT if item.action == "cut" else -WEIGHT for item in active) if exposure else 0
        )
        entries[row.instrument_id] = {
            "base_rank": row.rank,
            "adjustment": impact,
            "ranking_score": row.score + impact,
            "exposure": exposure,
        }
    ranked = sorted(
        entries, key=lambda key: (-entries[key]["ranking_score"], entries[key]["base_rank"])
    )
    for rank, key in enumerate(ranked, 1):
        entries[key]["rank"] = rank
    return ranked[: len(screen.shortlist)], entries, active


def describe_event(event):
    return {
        **asdict(event),
        "available_at": event.available_at.isoformat(),
        "source": ISSUERS[event.issuer][0],
    }
