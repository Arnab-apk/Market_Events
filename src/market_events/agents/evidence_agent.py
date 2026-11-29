"""Read saved company evidence for one screen."""

from ..screener import eligible_assessments
from .step_report import StepReport


def collect_evidence(storage, cutoff):
    runs = storage.list_runs()
    eligible = eligible_assessments(runs, cutoff)
    return eligible, StepReport(
        "Finds saved company assessments with a decision time at or before the cutoff.",
        {"saved runs": len(runs), "eligible assessments": len(eligible)},
    )
