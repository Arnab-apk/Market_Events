"""Five-observed-session research forecast from saved closes, independent of event scoring."""

from datetime import datetime, timedelta
from itertools import islice
from math import isfinite
from statistics import fmean, median
from zoneinfo import ZoneInfo

from .schemas import MarketObservation, utc
from .technicals import eligible_equity_series

HORIZON = 5
MIN_TRAIN = 4
MAX_TRAIN = 12
MIN_TEST = 4
IST = ZoneInfo("Asia/Kolkata")


def price_outlook(observations: list[MarketObservation], as_of: datetime, company_id: str) -> dict:
    """Estimate a gross close-to-close return and replay earlier forecasts at their own cutoffs."""
    cutoff = utc(as_of)
    rows, problem = eligible_equity_series(observations, cutoff, company_id)
    result = {
        "company_id": company_id,
        "last_session": rows[-1].timestamp if rows else None,
        "sessions": len(rows),
        "training_windows": 0,
        "forecast_return": None,
        "model_mae": None,
        "flat_mae": None,
        "trials": [],
        "reason": problem,
    }
    if problem:
        return result
    if not rows or cutoff - rows[-1].timestamp > timedelta(days=4):
        result["reason"] = (
            "No saved closes at this cutoff." if not rows else "Latest close is over four days old."
        )
        return result

    # Align non-overlapping windows to the most recent close. Long gaps cannot stand in for
    # a run of daily sessions. All training endpoints must have been knowable at each origin.
    history = []
    trials = []
    for start in range((len(rows) - 1) % HORIZON, len(rows) - HORIZON, HORIZON):
        block = rows[start : start + HORIZON + 1]
        if any(b.timestamp - a.timestamp > timedelta(days=4) for a, b in zip(block, block[1:])):
            continue
        first, last = block[0], block[-1]
        realized = last.close / first.close - 1
        if not isfinite(realized):
            continue
        # Evaluate decisions after that session's data was available and before the next close.
        # Late backfills can inform today's fit but cannot manufacture historical forecasts.
        origin = first.available_at
        timely = origin.astimezone(IST).date() == first.timestamp.astimezone(IST).date()
        if timely:
            eligible = (value for available, value in reversed(history) if available <= origin)
            known = list(islice(eligible, MAX_TRAIN))
            if len(known) >= MIN_TRAIN:
                trials.append(
                    {
                        "origin": origin,
                        "end": last.timestamp,
                        "estimate": median(known),
                        "realized": realized,
                    }
                )
        history.append((max(row.available_at for row in block), realized))

    training = [value for _, value in history[-MAX_TRAIN:]]
    trials = trials[-MAX_TRAIN:]
    result.update(training_windows=len(training), trials=trials)
    if trials:
        result["model_mae"] = fmean(abs(t["realized"] - t["estimate"]) for t in trials)
        result["flat_mae"] = fmean(abs(t["realized"]) for t in trials)
    if len(training) < MIN_TRAIN or len(trials) < MIN_TEST:
        result["reason"] = "Needs four training windows and four time-ordered test windows."
    else:
        result["forecast_return"] = median(training)
    return result
