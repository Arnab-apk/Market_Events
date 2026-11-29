"""Public market headlines with transparent NSE research channels."""

import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from threading import Lock
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from xml.etree import ElementTree
from zoneinfo import ZoneInfo

import httpx

SOURCES = (
    ("BBC Business", "Global", "https://feeds.bbci.co.uk/news/business/rss.xml", None),
    (
        "CNA Business",
        "Asia",
        "https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml&category=6936",
        None,
    ),
    ("Al Jazeera", "Global", "https://www.aljazeera.com/xml/rss/all.xml", None),
    ("The Hindu Business", "India", "https://www.thehindu.com/business/feeder/default.rss", None),
    ("Federal Reserve", "US", "https://www.federalreserve.gov/feeds/press_monetary.xml", "rates"),
    ("European Central Bank", "Europe", "https://www.ecb.europa.eu/rss/press.html", None),
    (
        "US Energy Information Administration",
        "US",
        "https://www.eia.gov/rss/todayinenergy.xml",
        None,
    ),
    ("Reserve Bank of India", "India", "https://www.rbi.org.in/pressreleases_rss.xml", None),
)
CHANNELS = {
    "energy": {
        "name": "Energy and shipping",
        "pattern": r"\b(?:crude|oil prices?|oil supply|oil demand|oil exports?|energy prices?|jet fuel|OPEC|Brent|Hormuz|tankers?|refiner(?:y|ies)|LNG|natural gas|shipping rates?|global electricity)\b",
        "why": "Oil and freight costs can change input costs for importers. Refining margins depend on product prices as well as crude prices.",
        "check": "Compare Brent and USD/INR. For airlines, check jet fuel. For refiners, check product spreads.",
        "watch": ["INDIGO", "ASIANPAINT", "BERGEPAINT", "PIDILITIND", "RELIANCE"],
    },
    "rates": {
        "name": "Rates and inflation",
        "pattern": r"\b(?:inflation|interest rates?|rate (?:cut|hike|decision)|monetary policy|policy rates?|Federal Reserve|RBI MPC|repo rate|(?:bond|Treasury) yields?|payrolls)\b",
        "why": "Changes in expected interest rates can affect financing costs, valuations and foreign flows into Indian equities.",
        "check": "Check the US 10-year yield, Indian government bond yields and the reaction in Nifty Bank.",
        "watch": ["NIFTY50", "NIFTYBANK"],
    },
    "currency": {
        "name": "Currencies",
        "pattern": r"\b(?:rupee|USD/INR|dollar index|yen|currency (?:moves?|markets?|intervention)|forex|stronger dollar|weaker dollar)\b",
        "why": "A weaker rupee can raise dollar-denominated import costs. Exporters can benefit from conversion, depending on their hedges.",
        "check": "Check USD/INR and the company’s latest disclosures on currency exposure and hedging.",
        "watch": ["INDIGO", "ASIANPAINT", "PIDILITIND", "NIFTYIT"],
    },
    "trade": {
        "name": "Trade and supply chains",
        "pattern": r"\b(?:tariffs?|trade (?:deal|war|talks|restrictions)|export controls?|economic sanctions?|supply chain|freight rates?|import duties)\b",
        "why": "Trade restrictions can change demand, sourcing costs or logistics for Indian firms with direct exposure.",
        "check": "Confirm the affected country and products. Check the company’s revenue and suppliers in those markets.",
        "watch": ["NIFTY50"],
    },
    "equities": {
        "name": "Global equities and growth",
        "pattern": r"\b(?:stocks? (?:rise|rally|fall|slide|jump|drop|surge|sink)|global markets?|Wall Street|Nifty|Sensex|stock markets?|equity markets?|S&P 500|Nasdaq|GDP|recession|(?:manufacturing|services) PMI|PMI (?:data|survey|readings?)|foreign (?:investors?|outflows?))\b",
        "why": "A move in global equities can change risk appetite at the NSE open. Sector and company news can dominate the broader move.",
        "check": "Compare the latest Asian market session, GIFT Nifty and the relevant NSE sector index.",
        "watch": ["NIFTY50"],
    },
}
COMPANY_NAMES = {
    "INDIGO": r"\b(?:IndiGo|InterGlobe Aviation)\b",
    "ASIANPAINT": r"\bAsian Paints\b",
    "BERGEPAINT": r"\bBerger Paints\b",
    "PIDILITIND": r"\bPidilite\b",
    "RELIANCE": r"\bReliance Industries\b",
    "BPCL": r"\b(?:BPCL|Bharat Petroleum)\b",
    "ONGC": r"\bONGC\b",
    "HDFCBANK": r"\bHDFC Bank\b",
    "ICICIBANK": r"\bICICI Bank\b",
    "INFY": r"\bInfosys\b",
    "TCS": r"\b(?:TCS|Tata Consultancy Services)\b",
}
_LOCK = Lock()
_CACHE = None
_RETAIN = timedelta(days=10)
_MAX_BYTES = 768 * 1024


def _canonical_link(raw):
    try:
        url = urlsplit(raw)
        if url.scheme != "https" or not url.hostname or url.username or url.password:
            return ""
        query = [
            (k, v) for k, v in parse_qsl(url.query) if not k.lower().startswith(("utm_", "at_"))
        ]
        return urlunsplit((url.scheme, url.netloc, url.path, urlencode(query), ""))
    except ValueError:
        return ""


def _published(raw, source):
    try:
        try:
            value = parsedate_to_datetime(raw)
        except ValueError:
            value = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        # RBI's official feed omits its local timezone in pubDate.
        if value.tzinfo is None and source == "Reserve Bank of India":
            value = value.replace(tzinfo=ZoneInfo("Asia/Kolkata"))
        return value.astimezone(timezone.utc) if value.tzinfo else None
    except (ValueError, OverflowError):
        return None


def parse_feed(content, source, region, default_topic, now):
    """Return dated, attributed RSS headlines within the current research window."""
    if len(content) > _MAX_BYTES or re.search(rb"<!\s*(?:DOCTYPE|ENTITY)", content, re.I):
        raise ValueError("Unsupported feed document")
    root = ElementTree.fromstring(content)
    channel = root.find("channel")
    if channel is None:
        raise ValueError("RSS feed channel missing")
    stories = []
    newest = None
    for item in channel.findall("item")[:100]:
        title = " ".join(item.findtext("title", "").split())
        link = _canonical_link(item.findtext("link", "").strip())
        when = _published(item.findtext("pubDate", "").strip(), source)
        if not when or when > now or not title or not link:
            continue
        newest = max(newest, when) if newest else when
        if now - when > _RETAIN:
            continue
        topic = next(
            (
                key
                for key, channel in CHANNELS.items()
                if re.search(channel["pattern"], title, re.I)
            ),
            default_topic,
        )
        if topic:
            stories.append(
                {
                    "title": title[:420],
                    "url": link,
                    "source": source,
                    "region": region,
                    "published_at": when.isoformat(),
                    "topic": topic,
                    "mentioned": [
                        ticker
                        for ticker, pattern in COMPANY_NAMES.items()
                        if re.search(pattern, title, re.I)
                    ],
                }
            )
    return stories, newest.isoformat() if newest else None


def _load(source, now):
    name, region, url, default = source
    try:
        with httpx.stream(
            "GET",
            url,
            timeout=7,
            follow_redirects=True,
            headers={"Accept": "application/rss+xml, application/xml, text/xml, */*"},
        ) as response:
            response.raise_for_status()
            content = bytearray()
            for chunk in response.iter_bytes():
                content.extend(chunk)
                if len(content) > _MAX_BYTES:
                    raise ValueError("Feed too large")
        stories, newest = parse_feed(bytes(content), name, region, default, now)
        status = (
            "current" if newest and now - datetime.fromisoformat(newest) <= _RETAIN else "stale"
        )
        return stories, {"name": name, "region": region, "status": status, "latest": newest}
    except (httpx.HTTPError, ValueError, ElementTree.ParseError):
        return [], {"name": name, "region": region, "status": "unavailable", "latest": None}


def global_market_news():
    """Fetch the allowlisted public sources once per short cache interval."""
    global _CACHE
    with _LOCK:
        now = datetime.now(timezone.utc)
        if _CACHE and now < _CACHE[0]:
            return _CACHE[1]
        with ThreadPoolExecutor(max_workers=len(SOURCES)) as pool:
            records = list(pool.map(lambda source: _load(source, now), SOURCES))
        statuses = [status for _, status in records]
        stories = sorted(
            (row for rows, _ in records for row in rows),
            key=lambda row: row["published_at"],
            reverse=True,
        )
        seen_links, seen_titles = set(), set()
        unique = []
        for story in stories:
            key = re.sub(r"[^\w]+", " ", story["title"].casefold()).strip()
            if key in seen_titles or story["url"] in seen_links:
                continue
            seen_titles.add(key)
            seen_links.add(story["url"])
            unique.append(story)
        result = {
            "checked_at": now.isoformat(),
            "sources": statuses,
            "stories": unique[:100],
            "channels": {
                key: {k: v for k, v in val.items() if k != "pattern"}
                for key, val in CHANNELS.items()
            },
        }
        interval = 300 if any(s["status"] == "current" for s in statuses) else 45
        _CACHE = (now + timedelta(seconds=interval), result)
        return result
