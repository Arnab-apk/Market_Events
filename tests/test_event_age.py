"""Freshness checks use the source's publication time and cutoff availability."""

import json
from datetime import timedelta
from pathlib import Path

import pytest
from test_screener import A, AS_OF, B, rule, rules, run

from market_events.paper_portfolio import build_plan, build_screen
from market_events.research_ledger import scoped
from market_events.schemas import Article, MarketObservation
from market_events.screener import load_screener_rules, screen, validate_screener_rules
from market_events.storage import Storage
from market_events.workflows.investment import run_investment_screen

ROOT = Path(__file__).resolve().parents[1]


def screen_rules(max_age=30):
    return {**rules(rule("coverage", ">=", 0.6)), "max_event_age_days": max_age}


def source(analysis, age, first_seen=None):
    published_at = AS_OF - age
    return Article(
        article_id=analysis.article_id,
        source_url=f"https://fixtures.invalid/earnings/{analysis.article_id}",
        text="Synthetic earnings disclosure.",
        published_at=published_at,
        first_seen_at=first_seen or published_at,
    )


def test_loaded_rules_default_to_thirty_days_when_setting_is_absent(tmp_path):
    configs = tmp_path / "configs"
    configs.mkdir()
    (configs / "screener_rules.json").write_text(json.dumps(rules(rule("coverage", ">=", 0.6))))
    assert load_screener_rules(tmp_path)["max_event_age_days"] == 30


@pytest.mark.parametrize("value", [False, None, "30", 1.5, 0, -1])
def test_event_age_limit_must_be_a_positive_integer(value):
    with pytest.raises(ValueError, match="max_event_age_days must be a positive integer"):
        validate_screener_rules(screen_rules(value))


@pytest.mark.parametrize("limit", [7, 30])
def test_exact_limit_passes_and_an_extra_second_fails(limit):
    analysis = run(A)
    on_limit = source(analysis, timedelta(days=limit))
    past_limit = source(analysis, timedelta(days=limit, seconds=1))

    passing = screen(
        [analysis], {}, screen_rules(limit), AS_OF, sources={analysis.article_id: on_limit}
    )
    failing = screen(
        [analysis], {}, screen_rules(limit), AS_OF, sources={analysis.article_id: past_limit}
    )

    assert passing.shortlist == [A]
    assert passing.rows[0].checks[-1] == {
        "rule": f"event_age_days <= {limit}",
        "value": float(limit),
        "limit": limit,
        "passed": True,
        "margin": 0.0,
    }
    assert failing.shortlist == []
    row = failing.rows[0]
    assert not row.passed and row.rank is None
    assert row.checks[-1]["value"] == pytest.approx(limit + 1 / 86_400)
    assert row.checks[-1]["margin"] < 0


def test_fresh_lower_score_ranks_ahead_of_recently_reanalysed_old_news():
    stale = run(A, score=0.9, when=AS_OF)
    fresh = run(B, score=0.5).model_copy(update={"article_id": "SYNTHETIC:fresh"})
    sources = {
        stale.article_id: source(stale, timedelta(days=45), first_seen=AS_OF),
        fresh.article_id: source(fresh, timedelta(days=2)),
    }

    result = screen([stale, fresh], {}, screen_rules(), AS_OF, sources=sources)

    assert result.shortlist == [B]
    assert [row.company_id for row in result.rows] == [B, A]
    assert result.rows[1].checks[-1]["value"] == 45
    assert not result.rows[1].checks[-1]["passed"]


@pytest.mark.parametrize("missing", [True, False])
def test_missing_or_unavailable_source_fails_with_a_visible_reason(missing):
    analysis = run(A)
    too_late = source(analysis, timedelta(days=2), first_seen=AS_OF)
    sources = {} if missing else {analysis.article_id: too_late}

    result = screen([analysis], {}, screen_rules(), AS_OF, sources=sources)

    assert result.shortlist == []
    expected_reason = (
        "source article is missing" if missing else "source unavailable at the analysis cutoff"
    )
    assert result.rows[0].checks[-1] == {
        "rule": "event_age_days <= 30",
        "value": None,
        "limit": 30,
        "passed": False,
        "margin": None,
        "reason": expected_reason,
    }


def test_investment_and_paper_screens_use_the_scoped_articles(tmp_path):
    stale_id, fresh_id = "LIVE:NSE:AAA", "LIVE:NSE:BBB"
    stale = run(stale_id, score=0.9).model_copy(update={"article_id": "LIVE:fixture:old"})
    fresh = run(fresh_id).model_copy(update={"article_id": "LIVE:fixture:recent"})
    outside_scope = run(A)
    bars = []
    for company in (stale_id, fresh_id):
        for day in range(15, -1, -1):
            timestamp = AS_OF - timedelta(days=day)
            close = 100 + day % 2
            bars.append(
                MarketObservation(
                    instrument_id=company,
                    market_family="equity",
                    timestamp=timestamp,
                    available_at=timestamp,
                    open=close,
                    high=close,
                    low=close,
                    close=close,
                    volume=1_000,
                    currency="INR",
                    unit="share",
                )
            )
    with Storage(tmp_path / "ledger.sqlite") as storage:
        storage.add_articles(
            [
                source(stale, timedelta(days=31)),
                source(fresh, timedelta(days=2)),
                source(outside_scope, timedelta(days=2)),
            ]
        )
        for analysis in (stale, fresh, outside_scope):
            storage.save_run(analysis)
        storage.add_observations(bars)
        ledger = scoped(storage, "live")
        assert {article.article_id for article in ledger.list_articles()} == {
            stale.article_id,
            fresh.article_id,
        }
        investment = run_investment_screen(ledger, ROOT, AS_OF)
        paper = build_screen(ledger, ROOT, AS_OF)
        plan = build_plan(ledger, ROOT, AS_OF)

    assert investment["rows"] == paper.model_dump(mode="json")["rows"]
    assert investment["shortlist"] == paper.shortlist == [fresh_id]
    assert [proposal.instrument_id for proposal in plan.proposals] == [fresh_id]
    assert investment["rows"][1]["run_id"] == stale.run_id
    assert [check["rule"] for check in investment["rows"][1]["checks"] if not check["passed"]] == [
        "event_age_days <= 30"
    ]
