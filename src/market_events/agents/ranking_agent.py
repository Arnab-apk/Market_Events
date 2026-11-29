"""Apply the screening rules and explain the effect of any policy adjustment."""

from ..policy_news import VERSION, describe_event, rank_with_news
from ..screener import load_screener_rules, screen
from .global_policy_agent import PolicyEvidence
from .step_report import StepReport


def rank_companies(root, cutoff, runs, technicals, policy: PolicyEvidence | None, sources):
    ranked = screen(runs, technicals, load_screener_rules(root), cutoff, sources=sources)
    result = ranked.model_dump(mode="json")
    if policy is not None:
        shortlist, ranks, active = rank_with_news(ranked, policy.events)
        result["shortlist"] = shortlist
        for row in result["rows"]:
            if row["instrument_id"] in ranks:
                row["rank"] = ranks[row["instrument_id"]]["rank"]
        result["rows"].sort(key=lambda row: row["rank"] or float("inf"))
        result["global_news"] = {
            "version": VERSION,
            "archive_checked_at": policy.archive_checked_at,
            "feed_checked_at": policy.feed_checked_at,
            "events": [describe_event(event) for event in active],
            "ranks": ranks,
        }
    return result, StepReport(
        "Applies the screening rules and orders the companies that passed.",
        {"assessments screened": len(ranked.rows), "shortlisted companies": len(result["shortlist"])},
    )
