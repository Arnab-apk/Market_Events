"""Read-only isolation between the real and synthetic research universes."""

from .schemas import AnalysisRun, Article, MarketObservation


class ScopedLedger:
    """Read-only slice of a ledger holding one universe's research records."""

    def __init__(self, storage, universe: str):
        if universe not in {"demo", "live"}:
            raise ValueError("Universe must be demo or live")
        self.storage = storage
        self.live = universe == "live"

    def list_runs(self) -> list[AnalysisRun]:
        """Runs whose article belongs to this universe."""
        return [
            r for r in self.storage.list_runs() if r.article_id.startswith("LIVE:") == self.live
        ]

    def list_articles(self) -> list[Article]:
        """Source versions in this universe."""
        return [
            a for a in self.storage.list_articles() if a.article_id.startswith("LIVE:") == self.live
        ]

    def list_observations(self) -> list[MarketObservation]:
        """Observations whose instrument belongs to this universe."""
        return [
            o
            for o in self.storage.list_observations()
            if o.instrument_id.startswith("LIVE:") == self.live
        ]


def scoped(storage, universe: str) -> ScopedLedger:
    """Wrap a Storage (or read-only view) so only one universe is visible."""
    return ScopedLedger(storage, universe)
