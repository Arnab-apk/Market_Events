"""Stock evidence screener. Turns saved evidence assessments plus cutoff-safe technicals into a
ranked shortlist using the reviewed rules in configs/screener_rules.json. Only runs decided at or
before the cutoff are used; a missing or stale value fails its rule. Research only, not advice.
"""

import json
import math
from collections.abc import Mapping
from copy import deepcopy
from datetime import datetime
from pathlib import Path

from .schemas import AnalysisRun, Article, ScreenResult, ScreenRow, TechnicalSnapshot, utc
from .technicals import REQUIRED_HISTORY, compute_technicals

ASSESSMENT_NUMERIC = {"evidence_score", "coverage"}
TEXT_FIELDS = {"direction"}
NUMERIC_FIELDS = ASSESSMENT_NUMERIC | set(REQUIRED_HISTORY)
ORDER_OPS = {">=", "<=", ">", "<"}
OPS = ORDER_OPS | {"==", "!=", "in"}
DEFAULT_MAX_EVENT_AGE_DAYS = 30
CONFIG_KEYS = {
    "version",
    "use_latest_run_per_company",
    "rules",
    "rank_by",
    "max_shortlist",
    "max_event_age_days",
}


def _finite(value) -> bool:
    return type(value) in (int, float) and math.isfinite(value)


def validate_screener_rules(rules: dict) -> dict:
    """Return a private copy of valid screener rules; raise ValueError otherwise."""
    if not isinstance(rules, dict):
        raise ValueError("Screener rules must be a JSON object")
    rules = deepcopy(rules)
    unknown = set(rules) - CONFIG_KEYS
    if unknown:
        raise ValueError(f"Unknown screener rule keys: {sorted(unknown)}")
    version = rules.get("version")
    if not isinstance(version, str) or not version.strip():
        raise ValueError("Screener rules require a nonempty version")
    if not isinstance(rules.get("use_latest_run_per_company", True), bool):
        raise ValueError("use_latest_run_per_company must be true or false")
    items = rules.get("rules")
    if not isinstance(items, list) or not items:
        raise ValueError("Screener rules require a nonempty 'rules' list")
    for item in items:
        if not isinstance(item, dict) or set(item) != {"field", "op", "value"}:
            raise ValueError(f"Each rule needs exactly field, op and value: {item!r}")
        field, op, value = item["field"], item["op"], item["value"]
        if field not in NUMERIC_FIELDS | TEXT_FIELDS:
            raise ValueError(f"Unknown screener field: {field!r}")
        if op not in OPS:
            raise ValueError(f"Unknown screener op: {op!r}")
        numeric = field in NUMERIC_FIELDS
        if op == "in":
            ok = (
                isinstance(value, list)
                and value
                and all(_finite(v) if numeric else isinstance(v, str) for v in value)
            )
        elif op in ORDER_OPS:
            ok = numeric and _finite(value)
        else:
            ok = _finite(value) if numeric else isinstance(value, str)
        if not ok:
            raise ValueError(f"Invalid value for rule {field} {op}: {value!r}")
    if rules.get("rank_by") not in NUMERIC_FIELDS:
        raise ValueError("rank_by must be a known numeric field")
    shortlist = rules.get("max_shortlist")
    if type(shortlist) is not int or shortlist < 1:
        raise ValueError("max_shortlist must be a positive integer")
    if "max_event_age_days" in rules:
        max_age = rules["max_event_age_days"]
        if type(max_age) is not int or max_age < 1:
            raise ValueError("max_event_age_days must be a positive integer")
    rules.setdefault("use_latest_run_per_company", True)
    return rules


def load_screener_rules(root: Path = Path(".")) -> dict:
    """Read and validate configs/screener_rules.json."""
    path = Path(root) / "configs" / "screener_rules.json"
    rules = validate_screener_rules(json.loads(path.read_text(encoding="utf-8")))
    rules.setdefault("max_event_age_days", DEFAULT_MAX_EVENT_AGE_DAYS)
    return rules


def _technical_values(snapshot) -> dict:
    """Usable technical values; stale, missing and non-finite values are left out."""
    if snapshot is None:
        return {}
    if isinstance(snapshot, TechnicalSnapshot):
        skip = set(snapshot.stale) | set(snapshot.missing)
        values = {k: v for k, v in snapshot.values.items() if k not in skip}
    elif isinstance(snapshot, Mapping):
        values = dict(snapshot)
    else:
        raise ValueError("Technicals must be a TechnicalSnapshot or a mapping of values")
    return {k: v for k, v in values.items() if _finite(v)}


def _check(item: dict, value) -> dict:
    field, op, limit = item["field"], item["op"], item["value"]
    label = f"{field} {op} {json.dumps(limit) if isinstance(limit, list) else limit}"
    if value is None:
        return {
            "rule": label,
            "value": None,
            "limit": limit,
            "passed": False,
            "margin": None,
            "reason": "missing or stale value",
        }
    passed = {
        ">=": lambda: value >= limit,
        "<=": lambda: value <= limit,
        ">": lambda: value > limit,
        "<": lambda: value < limit,
        "==": lambda: value == limit,
        "!=": lambda: value != limit,
        "in": lambda: value in limit,
    }[op]()
    margin = None
    if _finite(value) and _finite(limit):
        margin = {
            ">=": value - limit,
            ">": value - limit,
            "<=": limit - value,
            "<": limit - value,
            "==": -abs(value - limit),
            "!=": abs(value - limit),
        }[op]
    return {"rule": label, "value": value, "limit": limit, "passed": passed, "margin": margin}


def _event_age_check(
    run: AnalysisRun, article: Article | None, cutoff: datetime, max_age: int
) -> dict:
    item = {"field": "event_age_days", "op": "<=", "value": max_age}
    if article is None:
        return {**_check(item, None), "reason": "source article is missing"}
    if article.first_seen_at > run.decision_time:
        return {**_check(item, None), "reason": "source unavailable at the analysis cutoff"}
    age = (cutoff - article.published_at).total_seconds() / 86_400
    return _check(item, age)


def eligible_assessments(assessment_rows: list[AnalysisRun], as_of: datetime) -> list[AnalysisRun]:
    """Read decision-time eligible saved assessments, excluding explanation-only children."""
    cutoff = utc(as_of)
    return [
        run
        for run in assessment_rows
        if not run.status.startswith("explanation_")
        and run.assessment is not None
        and run.extraction is not None
        and run.extraction.company_id
        and run.decision_time <= cutoff
    ]


def source_articles(storage, runs: list[AnalysisRun]) -> dict[str, Article]:
    """Collect the source versions referenced by the runs in this screen."""
    article_ids = {run.article_id for run in runs}
    if not article_ids:
        return {}
    return {
        article.article_id: article
        for article in storage.list_articles()
        if article.article_id in article_ids
    }


def market_snapshots(storage, runs: list[AnalysisRun], as_of: datetime):
    """Prepare technicals for companies with eligible assessments, once per company."""
    companies = {run.extraction.company_id for run in runs if run.extraction and run.extraction.company_id}
    by_company = {company: [] for company in sorted(companies)}
    if by_company:
        for row in storage.list_observations():
            if row.instrument_id in by_company and row.market_family == "equity":
                by_company[row.instrument_id].append(row)
    return {
        company: compute_technicals(rows, as_of, company) for company, rows in by_company.items()
    }


def screen(
    assessment_rows: list[AnalysisRun],
    technicals: Mapping[str, TechnicalSnapshot | Mapping[str, float | None]],
    rules: dict,
    as_of: datetime,
    *,
    sources: Mapping[str, Article] | None = None,
) -> ScreenResult:
    """Rank passing runs. A configured event-age check requires the matching source article."""
    rules = validate_screener_rules(rules)
    cutoff = utc(as_of)
    max_event_age = rules.get("max_event_age_days")
    sources = sources or {}
    eligible = eligible_assessments(assessment_rows, cutoff)
    eligible.sort(key=lambda run: (run.decision_time, run.created_at, run.run_id))
    if rules["use_latest_run_per_company"]:
        eligible = list({run.extraction.company_id: run for run in eligible}.values())
    rows = []
    for run in eligible:
        company = run.extraction.company_id
        assessment = run.assessment
        values = {
            "evidence_score": assessment.evidence_score
            if _finite(assessment.evidence_score)
            else None,
            "coverage": assessment.coverage,
            "direction": assessment.direction,
            **{
                k: v
                for k, v in _technical_values(technicals.get(company)).items()
                if k in REQUIRED_HISTORY
            },
        }
        checks = []
        if assessment.direction == "abstain":
            reasons = "; ".join(assessment.abstention_reasons) or "no reason given"
            checks.append(
                {
                    "rule": f"abstained: {reasons}",
                    "value": None,
                    "limit": None,
                    "passed": False,
                    "margin": None,
                }
            )
        checks += [_check(item, values.get(item["field"])) for item in rules["rules"]]
        if max_event_age is not None:
            checks.append(_event_age_check(run, sources.get(run.article_id), cutoff, max_event_age))
        rows.append(
            ScreenRow(
                company_id=company,
                instrument_id=company,
                passed=all(check["passed"] for check in checks),
                checks=checks,
                score=values.get(rules["rank_by"]),
                run_id=run.run_id,
            )
        )
    passed = sorted(
        (row for row in rows if row.passed and row.score is not None),
        key=lambda row: (-row.score, row.company_id, row.run_id or ""),
    )
    for rank, row in enumerate(passed, start=1):
        row.rank = rank
    for row in rows:
        if row.passed and row.score is None:
            row.passed = False  # Cannot rank on missing data.
    failed = sorted(
        (row for row in rows if row.rank is None), key=lambda r: (r.company_id, r.run_id or "")
    )
    shortlist = []
    for row in passed:
        if row.instrument_id not in shortlist and len(shortlist) < rules["max_shortlist"]:
            shortlist.append(row.instrument_id)
    return ScreenResult(
        as_of=cutoff, rules_version=rules["version"], rows=passed + failed, shortlist=shortlist
    )
