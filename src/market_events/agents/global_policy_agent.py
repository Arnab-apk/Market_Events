"""Collect verified Fed and ECB policy evidence when the screen requests it."""

from dataclasses import dataclass

from ..policy_news import PolicyEvent, active_events, recent_events
from .step_report import StepReport


@dataclass(frozen=True)
class PolicyEvidence:
    events: list[PolicyEvent]
    archive_checked_at: str | None
    feed_checked_at: str | None


def collect_policy_news(root, cutoff, requested):
    if not requested:
        return None, StepReport("Global policy news was excluded from this screen.", status="skipped")
    try:
        events, archive_time, feed_time = recent_events(cutoff, root)
    except (OSError, ValueError, KeyError, TypeError):
        return None, StepReport(
            "Policy evidence was unavailable. The screen continued with company evidence.",
            status="unavailable",
        )
    if archive_time is None and feed_time is None:
        return None, StepReport(
            "No policy archive or recent feed was available for this cutoff.",
            status="unavailable",
        )
    return PolicyEvidence(events, archive_time, feed_time), StepReport(
        "Checks official Fed and ECB decisions for rate changes eligible at the cutoff.",
        {"source decisions read": len(events), "eligible rate changes": len(active_events(events, cutoff))},
    )
