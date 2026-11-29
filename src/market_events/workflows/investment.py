"""Call the four ranking agents in the order their inputs are needed."""

from dataclasses import asdict
from datetime import datetime
from pathlib import Path
from time import perf_counter

from ..agents.evidence_agent import collect_evidence
from ..agents.global_policy_agent import collect_policy_news
from ..agents.market_data_agent import prepare_market_data
from ..agents.ranking_agent import rank_companies
from ..schemas import utc
from ..screener import source_articles


def _run_step(key, name, agent, *arguments):
    started = perf_counter()
    output, report = agent(*arguments)
    return output, {
        "key": key,
        "name": name,
        "elapsed_ms": round((perf_counter() - started) * 1000, 2),
        **asdict(report),
    }


def run_investment_screen(storage, root: Path, as_of: datetime, include_global_news=False):
    """Use the same cutoff for each agent and return a measured execution trace."""
    cutoff = utc(as_of)
    runs, evidence = _run_step("evidence", "Evidence agent", collect_evidence, storage, cutoff)
    technicals, market = _run_step(
        "market", "Market data agent", prepare_market_data, storage, runs, cutoff
    )
    policy, news = _run_step(
        "policy", "Global policy agent", collect_policy_news, root, cutoff, include_global_news
    )
    result, ranking = _run_step(
        "ranking",
        "Ranking agent",
        rank_companies,
        root,
        cutoff,
        runs,
        technicals,
        policy,
        source_articles(storage, runs),
    )
    result["workflow"] = {"stages": [evidence, market, news, ranking]}
    return result
