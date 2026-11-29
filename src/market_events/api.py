"""Local HTTP API for the Next.js UI in web/, reusing the same research engine. GET routes read the
ledger through a read-only view; anything that writes, calls a provider or calls a model is an
explicit POST. Workspace paths come only from server configuration, never from the request.

Run via ``python -m uvicorn market_events.api:app --host 127.0.0.1 --port 8000``.
"""

import hashlib
import hmac
import json
import os
import re
import sqlite3
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
from typing import Literal
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from .agents.portfolio_agent import prioritize_cases
from .api_schemas import (
    AnalysisRequest,
    BacktestRequest,
    BatchRequest,
    HistoryRequest,
    ImportRequest,
    InvestmentScreenRequest,
    MonteCarloRequest,
    PaperRebalanceRequest,
    PaperScreenRequest,
    PaperSelection,
    PaperSizeRequest,
    PortfolioReviewRequest,
    PortfolioSaveRequest,
    StockSearch,
    StockSelection,
    SyncRequest,
    TechnicalRequest,
)
from .config import load_settings, read_companies
from .experiments import run_experiments
from .exporting import case_payload
from .ingestion import import_articles, import_market_prices
from .live_data import sync_historical, sync_live
from .model_client import ModelClient, ModelError
from .plain_language import describe_run
from .pipeline import (
    Dependencies,
    analyse_article,
    analyse_synced_news,
    compute_outcomes,
    explain_run,
    readiness,
)
from .storage import PortfolioConflict, Storage, read_pipeline_status
from .paper_quotes import intraday_candles, latest_paper_quotes
from .stock_catalog import preview_paper_account, resolve_stocks, search_stocks
from .technicals import compute_technicals
from .web_workspace import view_workspace

Workspace = Literal["local"]
Universe = Literal["live"]
IST = ZoneInfo("Asia/Kolkata")
REFRESH_LOOKBACK_DAYS = 14
REFRESH_ANALYSIS_LIMIT = 3
REFRESH_SYNC_SECONDS = 85
REFRESH_TOTAL_SECONDS = 155
PUBLIC_COMPUTE_ROUTES = {"/api/investment/screen", "/api/price-outlook"}
RETRYABLE_ANALYSIS = {"failed", "partial", "interrupted"}


def _has_refresh_secret(request: Request) -> bool:
    secret = os.getenv("CRON_SECRET", "").strip()
    authorization = request.headers.get("authorization", "")
    return bool(secret) and hmac.compare_digest(authorization.encode(), f"Bearer {secret}".encode())


def create_app(root=None, settings=None, *, hosted=False):
    """App factory supports isolated offline tests without loading local secrets."""
    api = FastAPI(title="Market Events Research API", version="0.1.0")
    api.state.root = Path(root or os.getenv("MARKET_EVENTS_ROOT", ".")).resolve()
    api.state.settings = settings
    local_refresh = Lock()

    # ---------------------------------------------------------------------------
    # Request boundary, error mapping and health
    # ---------------------------------------------------------------------------

    @api.middleware("http")
    async def local_boundary(request: Request, call_next):
        public_read = request.method in {"GET", "HEAD", "OPTIONS"} or (
            request.method == "POST" and request.url.path in PUBLIC_COMPUTE_ROUTES
        )
        if (hosted or os.getenv("VERCEL")) and not public_read and not _has_refresh_secret(request):
            return JSONResponse({"detail": "Hosted research is read-only"}, status_code=403)
        # Browser mutations go through Next's same-origin route. This loopback
        # service also refuses cross-origin browser POSTs sent directly to it.
        origin = request.headers.get("origin")
        if request.method != "GET" and origin:
            allowed = os.getenv("MARKET_EVENTS_WEB_ORIGIN", "http://127.0.0.1:3000")
            if origin not in {allowed, "http://localhost:3000"}:
                return JSONResponse({"detail": "Cross-origin mutation refused"}, status_code=403)
        length = request.headers.get("content-length", "0")
        if not length.isdigit() or int(length) > 10_000_000:
            return JSONResponse({"detail": "Request exceeds 10 MB limit"}, status_code=413)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    @api.exception_handler(ValidationError)
    async def invalid_record(request, exc):
        # Pydantic diagnostics can contain user input; do not echo arbitrary records.
        return JSONResponse(
            {"detail": "Invalid record or configuration; check required fields and timestamps"},
            status_code=422,
        )

    @api.exception_handler(ValueError)
    async def invalid_operation(request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=422)

    @api.exception_handler(PortfolioConflict)
    async def portfolio_conflict(request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=409)

    @api.exception_handler(ModelError)
    async def model_unavailable(request, exc):
        # Replay has no recorded output for this task, or a live model failed. The
        # saved parent run is unchanged; report it rather than a server error.
        return JSONResponse({"detail": str(exc)}, status_code=422)

    @api.exception_handler(sqlite3.Error)
    async def database_error(request, exc):
        return JSONResponse(
            {"detail": "Workspace database could not be read or updated"}, status_code=409
        )

    @api.get("/api/health")
    def health():
        return {"status": "ok", "history_end": "2020-12-31"}

    @api.get("/api/status")
    def status():
        config = configuration()
        with view_workspace(config.database_path, config.database_url.get_secret_value()) as store:
            return read_pipeline_status(store.connection)

    @api.get("/api/global-news")
    def global_news():
        from .global_news import global_market_news

        return global_market_news()

    # ---------------------------------------------------------------------------
    # Shared helpers: workspace selection, scoping and chart rows
    # ---------------------------------------------------------------------------

    def configuration():
        base = api.state.settings or load_settings(api.state.root)
        result = base.model_copy(deep=True)
        result.root = api.state.root
        result.universe = "live"
        result.mode = "live"
        if not result.database_path.is_absolute():
            result.database_path = api.state.root / result.database_path
        return result

    @contextmanager
    def dependencies(*, write=False, config=None):
        config = config if config is not None else configuration()

        def context(store):
            snapshot = store.portfolio("local:live")["snapshot"] or {}
            config.portfolio_instruments = snapshot.get("instruments", [])
            return Dependencies(store, config)

        if write:
            with Storage(config.database_path, config.database_url.get_secret_value()) as store:
                yield context(store)
        else:
            with view_workspace(
                config.database_path, config.database_url.get_secret_value()
            ) as store:
                yield context(store)

    @contextmanager
    def refresh_lock(database_url):
        if database_url:
            from .postgres import live_refresh_lock

            with live_refresh_lock(database_url) as acquired:
                yield acquired
            return
        acquired = local_refresh.acquire(blocking=False)
        try:
            yield acquired
        finally:
            if acquired:
                local_refresh.release()

    def live_identifier(identifier):
        return identifier.startswith("LIVE:")

    def run_json(run):
        """Saved run plus API-only plain-language fields (never persisted)."""
        return {**run.model_dump(mode="json"), **describe_run(run)}

    def article_json(article):
        return {
            **article.model_dump(mode="json"),
            "featured": False,
            "story_role": None,
            "story_order": None,
            "story_title": None,
        }

    def require_company(identifier, config):
        if identifier not in {row["instrument_id"] for row in read_companies(config)}:
            raise HTTPException(422, "Select a company from the active universe")

    def selected_bars(payload, deps):
        from .strategy_lab import prepare_history

        require_company(payload.company_id, deps.settings)
        return prepare_history(
            deps.storage.list_observations(),
            payload.company_id,
            payload.start_date,
            payload.end_date,
            as_of=payload.as_of,
        )

    def chart_rows(rows):
        return [
            {
                "time": row.timestamp.astimezone(IST).date().isoformat(),
                "open": row.open,
                "high": row.high,
                "low": row.low,
                "close": row.close,
                "volume": row.volume,
                "available_at": row.available_at.isoformat(),
            }
            for row in rows
        ]

    def research_manifest(payload, bars):
        records = [row.model_dump(mode="json") for row in bars]
        return {
            "schema_version": "strategy-lab-v1",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "params": payload.model_dump(mode="json"),
            "instrument_id": bars[0].instrument_id,
            "currency": bars[0].currency,
            "unit": bars[0].unit,
            "supporting_observation_ids": [row.observation_id for row in bars],
            "history_fingerprint": hashlib.sha256(
                json.dumps(records, sort_keys=True, allow_nan=False).encode()
            ).hexdigest(),
            "evidence": "Retrospective OHLC research; recorded availability is never backdated.",
            "actual_start": bars[0].timestamp.astimezone(IST).date().isoformat(),
            "actual_end": bars[-1].timestamp.astimezone(IST).date().isoformat(),
        }

    # ---------------------------------------------------------------------------
    # Workspace and imports
    # ---------------------------------------------------------------------------

    @api.get("/api/workspace")
    def workspace_data(workspace: Workspace = "local", universe: Universe = "live"):
        with dependencies() as deps:
            config = deps.settings
            articles = [
                row for row in deps.storage.list_articles() if live_identifier(row.article_id)
            ]
            runs = [row for row in deps.storage.list_runs() if live_identifier(row.article_id)]
            observations = [
                row
                for row in deps.storage.list_observations()
                if live_identifier(row.instrument_id)
            ]
            ids = {run.run_id for run in runs}
            coverage = []
            for company in read_companies(config):
                rows = [
                    row for row in observations if row.instrument_id == company["instrument_id"]
                ]
                sessions = {}
                for row in rows:
                    session = row.timestamp.astimezone(IST).date()
                    sessions.setdefault(session, []).append(row)
                latest = max(rows, key=lambda row: row.timestamp, default=None)
                latest_change = None
                if len(sessions) >= 2:
                    previous_day, current_day = sorted(sessions)[-2:]
                    if len(sessions[previous_day]) == len(sessions[current_day]) == 1:
                        previous, current = sessions[previous_day][0], sessions[current_day][0]
                        if (current.currency, current.unit, current.contract_id) == (
                            previous.currency,
                            previous.unit,
                            previous.contract_id,
                        ) and previous.close > 0:
                            latest_change = current.close / previous.close - 1
                coverage.append(
                    {
                        **company,
                        "bars": len(rows),
                        "start": min((r.timestamp for r in rows), default=None),
                        "end": max((r.timestamp for r in rows), default=None),
                        "latest_close": latest.close if latest else None,
                        "latest_change": latest_change,
                        "research_bars": sum(
                            r.timestamp.astimezone(IST).date().year <= 2020 for r in rows
                        ),
                    }
                )
            return {
                "workspace": workspace,
                "universe": config.universe,
                "provenance": "imported evidence",
                "exists": bool(config.database_url.get_secret_value())
                or config.database_path.exists(),
                "storage": "postgres" if config.database_url.get_secret_value() else "sqlite",
                "mode": config.mode,
                "companies": coverage,
                "articles": [article_json(a) for a in articles],
                "demo_story": [],
                "runs": [run_json(r) for r in runs],
                "outcomes": [
                    r.model_dump(mode="json")
                    for r in deps.storage.list_outcomes()
                    if r.run_id in ids
                ],
                "observations_count": len(observations),
                "readiness": readiness(deps),
                "history_end": "2020-12-31",
            }

    @api.get("/api/portfolio")
    def portfolio(universe: Universe = "live"):
        with dependencies() as deps:
            return deps.storage.portfolio(f"local:{universe}")

    @api.post("/api/paper-quotes")
    def paper_quotes():
        with dependencies() as deps:
            snapshot = deps.storage.portfolio("local:live")["snapshot"] or {}
            return latest_paper_quotes(deps.settings, snapshot.get("holdings"))

    @api.post("/api/stock-search")
    def stock_search(
        body: StockSearch, workspace: Workspace = "local", universe: Universe = "live"
    ):
        return search_stocks(body.query, body.exchange)

    @api.post("/api/paper-preview")
    def paper_preview(
        body: PaperSelection, workspace: Workspace = "local", universe: Universe = "live"
    ):
        with dependencies(write=True) as deps:
            return preview_paper_account(
                deps, [stock.model_dump() for stock in body.stocks], 100_000
            )

    @api.post("/api/portfolio-chart")
    def portfolio_chart(
        body: StockSelection, workspace: Workspace = "local", universe: Universe = "live"
    ):
        with dependencies() as deps:
            return intraday_candles(deps.settings, body.model_dump())

    @api.post("/api/portfolio")
    def save_portfolio(body: PortfolioSaveRequest, universe: Universe = "live"):
        with dependencies(write=True) as deps:
            snapshot = (
                body.snapshot.model_dump(mode="json", exclude_none=True) if body.snapshot else None
            )
            if (
                snapshot
                and universe == "live"
                and deps.settings.live_data.access_token.get_secret_value()
            ):
                try:
                    instruments, _ = resolve_stocks(deps.settings, snapshot["holdings"])
                    snapshot["instruments"] = instruments
                except ValueError:
                    # A provider outage must not prevent saving confirmed broker/CSV holdings.
                    snapshot["instruments"] = []
            return deps.storage.save_portfolio(f"local:{universe}", snapshot, body.revision)

    @api.post("/api/import")
    def import_data(
        payload: ImportRequest, workspace: Workspace = "local", universe: Universe = "live"
    ):
        with TemporaryDirectory() as directory:
            filename = Path(directory) / (
                "articles.jsonl" if payload.kind == "articles" else "prices.csv"
            )
            filename.write_text(payload.content, encoding="utf-8")
            result = (import_articles if payload.kind == "articles" else import_market_prices)(
                filename
            )
        added, errors = 0, list(result.errors)
        with dependencies(write=True) as deps:
            for position, row in enumerate(result.records, 1):
                identifier = row.article_id if payload.kind == "articles" else row.instrument_id
                if not live_identifier(identifier):
                    errors.append(
                        {
                            "record": position,
                            "error": "Record namespace differs from selected universe",
                        }
                    )
                    continue
                try:
                    add = (
                        deps.storage.add_articles
                        if payload.kind == "articles"
                        else deps.storage.add_observations
                    )
                    added += add([row])
                except (ValueError, sqlite3.IntegrityError):
                    errors.append(
                        {
                            "record": position,
                            "error": "Immutable record conflict; saved version retained",
                        }
                    )
        return {"added": added, "errors": errors, "warnings": result.warnings}

    # ---------------------------------------------------------------------------
    # Analysis, saved cases and explanations
    # ---------------------------------------------------------------------------

    @api.post("/api/analyse")
    def analyse(
        payload: AnalysisRequest, workspace: Workspace = "local", universe: Universe = "live"
    ):
        if not live_identifier(payload.article_id):
            raise HTTPException(422, "Article and selected universe differ")
        with dependencies(write=True) as deps:
            run = analyse_article(
                payload.article_id,
                payload.decision_time,
                payload.policy,
                deps,
                repeat_run=payload.repeat_run,
            )
            return run_json(run)

    @api.get("/api/case/{run_id}")
    def case(run_id: str, workspace: Workspace = "local", universe: Universe = "live"):
        with dependencies() as deps:
            run = deps.storage.get_run(run_id)
            if not run or not live_identifier(run.article_id):
                raise HTTPException(404, "Saved run not found in this universe")
            payload = case_payload(deps.storage, run)
            payload["run"].update(describe_run(run))
            return payload

    @api.post("/api/explain/{run_id}")
    def explanation(run_id: str, workspace: Workspace = "local", universe: Universe = "live"):
        with dependencies(write=True) as deps:
            run = deps.storage.get_run(run_id)
            if not run or not live_identifier(run.article_id):
                raise HTTPException(404, "Saved run not found in this universe")
            return {"text": explain_run(run_id, deps)}

    @api.post("/api/portfolio-review")
    def portfolio_review(
        payload: PortfolioReviewRequest, workspace: Workspace = "local", universe: Universe = "live"
    ):
        with dependencies() as deps:
            settings = deps.settings
            settings.llm.model = os.getenv("PORTFOLIO_MODEL", "").strip() or settings.llm.model
            if not settings.llm.model:
                raise HTTPException(
                    503, "Configure PORTFOLIO_MODEL or LLM_MODEL for AI suggestions"
                )
            cases = []
            for run_id in dict.fromkeys(payload.run_ids):
                run = deps.storage.get_run(run_id)
                if (
                    not run
                    or not run.assessment
                    or not run.extraction
                    or not run.extraction.company_id
                    or run.parent_run_id
                    or not live_identifier(run.article_id)
                    or not live_identifier(run.extraction.company_id)
                ):
                    raise HTTPException(404, "A saved case is unavailable in this workspace")
                cases.append(run)
        settings.mode = "live"
        settings.max_requests = 1
        settings.llm.max_output_tokens = min(settings.llm.max_output_tokens, 256)
        client = ModelClient(settings, str(uuid4()))
        try:
            return prioritize_cases(client, payload.topic, cases)
        finally:
            client.session.close()

    # ---------------------------------------------------------------------------
    # Technicals and strategy lab (read-only research)
    # ---------------------------------------------------------------------------

    @api.post("/api/technicals")
    def technicals(
        payload: TechnicalRequest, workspace: Workspace = "local", universe: Universe = "live"
    ):
        with dependencies() as deps:
            require_company(payload.company_id, deps.settings)
            observations = deps.storage.list_observations()
            snapshot = compute_technicals(observations, payload.decision_time, payload.company_id)
            ids = set(snapshot.observation_ids)
            rows = sorted(
                (r for r in observations if r.observation_id in ids), key=lambda r: r.timestamp
            )
            return {"snapshot": snapshot.model_dump(mode="json"), "bars": chart_rows(rows)}

    @api.post("/api/history")
    def history(
        payload: HistoryRequest, workspace: Workspace = "local", universe: Universe = "live"
    ):
        from .strategy_lab import indicator_series

        with dependencies() as deps:
            bars = selected_bars(payload, deps)
            return {
                "bars": chart_rows(bars),
                "indicators": indicator_series(bars),
                "requested_start": payload.start_date,
                "requested_end": payload.end_date,
                "actual_start": bars[0].timestamp.astimezone(IST).date(),
                "actual_end": bars[-1].timestamp.astimezone(IST).date(),
                "manifest": research_manifest(payload, bars),
            }

    @api.post("/api/backtest")
    def backtest(
        payload: BacktestRequest, workspace: Workspace = "local", universe: Universe = "live"
    ):
        from .strategy_lab import run_backtest, walk_forward

        with dependencies() as deps:
            bars = selected_bars(payload, deps)
            arguments = payload.model_dump(
                exclude={"company_id", "start_date", "end_date", "as_of", "walk_forward_split"}
            )
            result = {
                **run_backtest(bars, **arguments),
                "manifest": research_manifest(payload, bars),
            }
            if payload.walk_forward_split is not None:
                result["walk_forward"] = walk_forward(bars, payload.walk_forward_split, **arguments)
            return result

    @api.post("/api/monte-carlo")
    def simulation(payload: MonteCarloRequest):
        from .strategy_lab import monte_carlo

        arguments = payload.model_dump()
        result = monte_carlo(**arguments)
        result["manifest"] = {
            "schema_version": "strategy-lab-v1",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "params": payload.model_dump(exclude={"daily_returns"}),
            "input_returns_count": len(payload.daily_returns),
            "input_returns_fingerprint": hashlib.sha256(
                json.dumps(payload.daily_returns, allow_nan=False).encode()
            ).hexdigest(),
            "evidence": "Client-supplied historical returns; no claim of future-market probabilities.",
        }
        return result

    # ---------------------------------------------------------------------------
    # Paper portfolio (read-only research proposals; nothing is saved or ordered)
    # ---------------------------------------------------------------------------

    @api.post("/api/price-outlook")
    def price_forecasts(
        payload: PaperScreenRequest, workspace: Workspace = "local", universe: Universe = "live"
    ):
        from .price_outlook import HORIZON, price_outlook

        with dependencies() as deps:
            companies = read_companies(deps.settings)
            by_company = {c["instrument_id"]: [] for c in companies}
            for row in deps.storage.list_observations():
                if row.instrument_id in by_company:
                    by_company[row.instrument_id].append(row)
            forecasts = []
            for company in companies:
                identifier = company["instrument_id"]
                forecast = price_outlook(by_company[identifier], payload.as_of, identifier)
                forecasts.append({**forecast, "name": company["name"]})
            return {
                "as_of": payload.as_of,
                "horizon": HORIZON,
                "model": "median-return-v1",
                "rows": forecasts,
            }

    @api.post("/api/investment/screen")
    def investment_screen(
        payload: InvestmentScreenRequest,
        workspace: Workspace = "local",
        universe: Universe = "live",
    ):
        from .workflows.investment import run_investment_screen
        from .research_ledger import scoped

        with dependencies() as deps:
            ledger = scoped(deps.storage, deps.settings.universe)
            return run_investment_screen(
                ledger,
                api.state.root,
                payload.as_of,
                include_global_news=payload.include_global_news,
            )

    @api.post("/api/paper/screen", include_in_schema=False)
    def legacy_paper_screen(
        payload: InvestmentScreenRequest,
        workspace: Workspace = "local",
        universe: Universe = "live",
    ):
        result = investment_screen(payload, workspace, universe)
        result.pop("workflow")
        return result

    @api.post("/api/paper/size")
    def paper_size(
        payload: PaperSizeRequest, workspace: Workspace = "local", universe: Universe = "live"
    ):
        from .paper_portfolio import build_plan, scoped

        with dependencies() as deps:
            ledger = scoped(deps.storage, deps.settings.universe)
            plan = build_plan(ledger, api.state.root, payload.as_of, payload.budget_inr)
            return plan.model_dump(mode="json")

    @api.post("/api/paper/rebalance")
    def paper_rebalance(
        payload: PaperRebalanceRequest, workspace: Workspace = "local", universe: Universe = "live"
    ):
        from .paper_portfolio import build_rebalance, scoped

        with dependencies() as deps:
            ledger = scoped(deps.storage, deps.settings.universe)
            holdings = [row.model_dump() for row in payload.positions]
            plan = build_rebalance(
                ledger, api.state.root, holdings, payload.cash_inr, payload.as_of
            )
            return plan.model_dump(mode="json")

    # ---------------------------------------------------------------------------
    # Explicit provider sync and live news batches
    # ---------------------------------------------------------------------------

    @api.post("/api/sync/{kind}")
    def sync(
        kind: Literal["historical", "live"],
        payload: SyncRequest,
        workspace: Workspace = "local",
        universe: Universe = "live",
    ):
        # Validate the frozen dates before even opening a writable database.
        if kind == "historical":
            HistoryRequest(
                company_id=payload.company_ids[0],
                start_date=payload.start_date,
                end_date=payload.end_date,
            )
        with dependencies(write=True) as deps:
            for identifier in payload.company_ids:
                require_company(identifier, deps.settings)
            if kind == "historical":
                return sync_historical(
                    deps, payload.company_ids, payload.start_date, payload.end_date
                )
            return sync_live(
                deps,
                payload.company_ids,
                payload.lookback_days,
                payload.include_news,
                include_commodities=payload.include_commodities,
                include_current_session=True,
            )

    @api.get("/api/cron/live-refresh", include_in_schema=False)
    def scheduled_refresh(request: Request):
        if not _has_refresh_secret(request):
            raise HTTPException(401, "Unauthorized")

        started = time.monotonic()
        config = configuration()
        config.live_data.timeout_seconds = min(config.live_data.timeout_seconds, 8)
        config.live_data.news_max_pages = 1
        config.timeout_seconds = min(config.timeout_seconds, 15)
        trigger = "cron" if request.headers.get("x-vercel-cron-schedule") else "manual"
        with refresh_lock(config.database_url.get_secret_value()) as acquired:
            if not acquired:
                return {"status": "already_running"}
            with dependencies(write=True, config=config) as deps:
                return run_scheduled_refresh(deps, started, trigger)

    def run_scheduled_refresh(deps, started, trigger):
        store, config = deps.storage, deps.settings
        refresh_id = str(uuid4())
        code_version = os.getenv("VERCEL_GIT_COMMIT_SHA", "")
        store.start_pipeline_run(
            refresh_id,
            trigger,
            code_version if re.fullmatch(r"[0-9a-fA-F]{7,40}", code_version) else None,
        )
        counts, errors = {}, []
        cutoff = None
        try:
            if not config.live_data.access_token.get_secret_value().strip():
                raise HTTPException(503, "Live refresh requires an Upstox token")
            store.update_pipeline_run(refresh_id, "syncing")
            report = sync_live(
                deps,
                [row["instrument_id"] for row in read_companies(config)],
                lookback_days=REFRESH_LOOKBACK_DAYS,
                include_news=True,
                include_current_session=True,
                deadline=started + REFRESH_SYNC_SECONDS,
            )
            cutoff = report["decision_time"]
            errors = report["errors"]
            counts.update(
                requests=report.get("network_requests", 0),
                bars_added=report.get("observations_added", 0),
                articles_added=report.get("articles_added", 0),
                conflicting_bars=sum(
                    "Conflicting immutable daily bar" in e["message"] for e in errors
                ),
            )
            store.update_pipeline_run(
                refresh_id, "analysing", decision_time=cutoff, counts=counts, errors=errors
            )
            candidates, results, model_ready = analyse_refresh_news(
                deps, report["article_ids"], datetime.fromisoformat(cutoff), started
            )
            analysis_deferred = candidates - len(results)
            failed = sum(row["status"] in RETRYABLE_ANALYSIS for row in results)
            counts.update(
                jobs_done=len(results) - failed, jobs_failed=failed, jobs_deferred=analysis_deferred
            )
            partial = bool(errors or analysis_deferred or failed)
        except Exception as exc:
            message = exc.detail if isinstance(exc, HTTPException) else "Scheduled refresh failed"
            store.update_pipeline_run(
                refresh_id,
                "failed",
                decision_time=cutoff,
                counts=counts,
                errors=[*errors, {"stage": "refresh", "message": message}],
                finished=True,
            )
            if isinstance(exc, HTTPException):
                raise
            raise HTTPException(500, message) from None
        store.update_pipeline_run(
            refresh_id,
            "finished_partial" if partial else "finished_ok",
            decision_time=cutoff,
            counts=counts,
            errors=errors,
            finished=True,
        )
        reason = None
        if analysis_deferred:
            if not model_ready:
                reason = "Live models are not configured"
            elif len(results) == REFRESH_ANALYSIS_LIMIT:
                reason = "Per-refresh analysis limit reached"
            else:
                reason = "Refresh time budget exhausted"
        return {
            "status": "partial" if partial else "ok",
            "refresh_id": refresh_id,
            "sync": report,
            "analysis": results,
            "analysis_deferred": analysis_deferred,
            "analysis_skip_reason": reason,
        }

    def analyse_refresh_news(deps, article_ids, decision_time, started):
        store, config = deps.storage, deps.settings
        runs = [run for run in store.list_runs() if not run.parent_run_id]
        attempted = {run.article_id for run in runs if run.status not in RETRYABLE_ANALYSIS}
        retries = {run.article_id for run in runs if run.status in RETRYABLE_ANALYSIS}
        eligible = (set(article_ids) | retries) - attempted
        recent = decision_time - timedelta(days=7)
        candidates = [
            article
            for article in store.list_articles()
            if article.article_id in eligible
            and live_identifier(article.article_id)
            and recent <= article.published_at <= decision_time
            and article.first_seen_at <= decision_time
        ]
        candidates.sort(
            key=lambda article: (article.published_at, article.article_id), reverse=True
        )
        results = []
        model_ready = bool(config.slm.model and config.llm.model)
        model_timeout = config.timeout_seconds
        for article in candidates[:REFRESH_ANALYSIS_LIMIT] if model_ready else []:
            remaining = started + REFRESH_TOTAL_SECONDS - time.monotonic()
            timeout = min(model_timeout, remaining / config.max_requests)
            if timeout < min(model_timeout, 3):
                break
            config.timeout_seconds = timeout
            results.extend(analyse_synced_news(deps, [article.article_id], decision_time, limit=1))
        return len(candidates), results, model_ready

    @api.post("/api/analyse-news")
    def batch(payload: BatchRequest, workspace: Workspace = "local", universe: Universe = "live"):
        with dependencies(write=True) as deps:
            return analyse_synced_news(
                deps, payload.article_ids, payload.decision_time, payload.policy, payload.limit
            )

    # ---------------------------------------------------------------------------
    # Policy comparisons and outcomes
    # ---------------------------------------------------------------------------

    @api.get("/api/comparisons")
    def comparisons(workspace: Workspace = "local", universe: Universe = "live"):
        with dependencies() as deps:
            # Existing descriptive comparison functions consume the read-only view.
            # Scope the view's runs so synthetic and live results never mix.
            original = deps.storage.list_runs
            deps.storage.list_runs = lambda: [
                r for r in original() if live_identifier(r.article_id)
            ]
            run_ids = {run.run_id for run in deps.storage.list_runs()}
            original_outcomes = deps.storage.list_outcomes
            deps.storage.list_outcomes = lambda: [
                outcome for outcome in original_outcomes() if outcome.run_id in run_ids
            ]
            return run_experiments(deps)

    @api.post("/api/outcomes")
    def outcomes(workspace: Workspace = "local", universe: Universe = "live"):
        with dependencies(write=True) as deps:
            runs = [r for r in deps.storage.list_runs() if live_identifier(r.article_id)]
            result = []
            for run in runs:
                result.extend(compute_outcomes(deps, run.run_id))
            return [row.model_dump(mode="json") for row in result]

    return api


app = create_app()
