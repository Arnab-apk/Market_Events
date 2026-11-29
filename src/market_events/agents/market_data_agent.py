"""Calculate technical checks from the selected companies' price history."""

from ..screener import market_snapshots
from .step_report import StepReport


def prepare_market_data(storage, runs, cutoff):
    snapshots = market_snapshots(storage, runs, cutoff)
    usable_rsi = sum(
        row.values.get("rsi14") is not None and "rsi14" not in row.stale
        for row in snapshots.values()
    )
    return snapshots, StepReport(
        "Calculates indicators from observations available at the cutoff.",
        {"company snapshots": len(snapshots), "usable RSI values": usable_rsi},
    )
