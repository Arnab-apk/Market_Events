# Connect real Indian market data and technical indicators

This guide covers the read-only real-data extension of Market Events. Technical indicators run locally on imported or synced daily OHLCV history. Article extraction uses the separately configured language models. Credentials belong in your local `.env`; do not paste them into the dashboard, chat, screenshots or research exports.

**Status on 21 November 2026:** the live universe now includes MCX crude oil, with reviewed, cutoff-dated exposure rules and a commodity readiness check (sections 6 and 11). All provider tests still use mocked HTTP: **no real Upstox account connection has been verified**, and the MCX master field names follow the Upstox documentation but have not been checked against a real response. The current suite passes **561 tests**.

**Integration status (24 October 2026 checkpoint):** local indicators, typed snapshots, universe-aware pipeline, readiness checks, CLI entry points and the Upstox adapter are implemented and verified offline. The final combined suite passed **270 tests in 18.53 seconds**; full Ruff checks passed and all **40 Python files** passed the format check. Actual-adapter integration exercises HTTP parsing, mappings, storage, technical calculations, explicit news analysis, refresh identity and CLI missing-token handling with mocked transport. No real account connectivity has been verified.

## 1. Free provider choice

For this NSE-focused prototype, the selected provider is **Upstox**. Its current [Analytics Token documentation](https://upstox.com/developer/api-documentation/analytics-token/) describes a free, read-only token with one-year validity, generated directly in Developer Apps. Historical-data and news GET APIs are covered without a static IP requirement. This token cannot place or modify orders. The provider documentation was checked on 24 October 2026.

This keeps the initial setup to one provider credential for both prices and news. The app does not require a separate paid technical-indicator API: RSI and the other indicators are calculated from the downloaded bars. Hosted Sarvam models supply the filter/extraction roles through `SARVAM_API_KEY`; no local model installation is required.

Provider account access, permissions, actual response coverage and token validity are checked by an explicit fetch. A configured token is not proof of connectivity. No real provider account success is implied by offline tests.

Other free news tiers have constraints: [GNews](https://gnews.io/faq) currently describes a free non-commercial tier with 100 requests/day, 10 articles/request and a 12-hour delay; [NewsAPI](https://newsapi.org/pricing) describes a development tier with 100 requests/day and a 24-hour delay. These are comparison information, not additional adapters implemented here.

## 2. Configure your local environment

1. Open [Upstox Developer Apps](https://account.upstox.com/developer/apps).
2. Follow the official [Analytics Token generation steps](https://upstox.com/developer/api-documentation/analytics-token/#generate-an-analytics-token).
3. Add the token to the project's existing `.env`. If no `.env` exists, copy `.env.example` first. Preserve any existing model configuration.

```dotenv
# Live defaults for the separate CLI/Streamlit workbench. The website always uses live.
MARKET_EVENTS_UNIVERSE=live
MARKET_EVENTS_MODE=live
MARKET_EVENTS_DATABASE=data/market_events.sqlite

# Paste your own read-only token locally, never into source control.
UPSTOX_ANALYTICS_TOKEN=replace_with_your_token

# Hosted article filtering and extraction; no local model server.
SARVAM_API_KEY=replace_with_your_sarvam_key
```

The token loader prefers `UPSTOX_ANALYTICS_TOKEN`; `UPSTOX_ACCESS_TOKEN` is a lower-priority alias. Keep only the credential you intend to use. The existing model adapters also support an OpenAI-compatible endpoint through their own provider/base-URL/model/API-key settings.

For hosted Sarvam analysis, set `SARVAM_API_KEY` in Vercel. The key configures `sarvam-105b-conversations` for filtering and `sarvam-105b` for extraction and portfolio review. The app sends live analysis requests to the Sarvam Chat Completions API. [Sarvam Chat Completion API](https://docs.sarvam.ai/api/token-factory/chat-completions)

**Restart Streamlit after editing `.env`.** The settings loader uses `load_dotenv(override=False)`, so already loaded process-environment values deliberately take precedence. Saving a replacement token to the file alone may not refresh the running process. Shell-provided environment values also take precedence over `.env`.

## 3. Start the app

Use the environment setup in the [README](../README.md), then run:

```powershell
.\.venv\Scripts\python.exe -m streamlit run app.py --server.address 127.0.0.1 --server.port 8501
```

Open `http://127.0.0.1:8501` and open a workspace. Keep the server local while using a personal token.

The workflow separates three actions:

| Action | Network/model behaviour |
| --- | --- |
| Inspect connection readiness | Reads configuration and imported coverage; performs no connection test |
| Sync live prices/news | Makes explicit read-only provider requests and saves accepted inputs |
| Analyse selected synced news | Explicitly invokes configured live models and saves event analyses |

Opening a page, reading the universe metadata or changing filters does not trigger a provider fetch or model inference.

### Run the live workspace on Vercel

Use the production Vercel project connected to Neon. Mark credentials as Sensitive, and
leave them on the server. The FastAPI service requires a Postgres URL at startup.

| Production variable | Purpose |
| --- | --- |
| `UPSTOX_ANALYTICS_TOKEN` | Read-only daily prices and news. `UPSTOX_ACCESS_TOKEN` is the fallback alias. |
| `SARVAM_API_KEY` | Live filter and extraction. |
| `DATABASE_URL` | Neon Postgres URL. `MARKET_EVENTS_DATABASE_URL` is an optional override. |
| `CRON_SECRET` | A separately generated random secret of at least 32 bytes for scheduled and server-side refreshes. |

The Vercel configuration schedules `GET /api/cron/live-refresh` daily at 11:00 UTC (16:30 IST).
Vercel sends `Authorization: Bearer <CRON_SECRET>` and the API validates it before opening the
ledger. Preview deployments do not run the schedule. On Hobby, invocation can occur within the
scheduled hour. Use the [Vercel Cron Jobs dashboard](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs)
to confirm registration and use the function logs or the status endpoint to verify the result.

A refresh requests 14 days of equity, Nifty 50 and applicable MCX bars plus the first news page
per configured equity. It analyses at most three recent articles, using the recorded sync
completion time as the decision cutoff. Recent failed, partial or interrupted analyses can retry
on later refreshes. Existing successful or abstained decisions remain immutable. Missing data
and model failures remain visible in the refresh summary. Vercel receives only the protected
refresh route directly. The hosted website exposes reads and the read-only screen and price outlook.
Manual provider sync, imports and analysis remain available on a local loopback stack.

After setting the production variables, deploy from the project's production branch. Verify an
unauthenticated cron request returns `401`, then trigger the job with the configured bearer from a
trusted server-side session. Open `/api/research/status` for the last finished refresh, latest
per-instrument session timestamps and most recently collected article. A partial refresh retains
successful inputs and surfaces failures. For a local check, compare the read-only workspace before
and after a deliberate sync. Never copy secrets into URLs, screenshots or shared commands.

**29 November 2026 verification.** A local FastAPI request using a configured Upstox token,
one equity (Asian Paints), its benchmark and linked crude contract requested a 14-day window and
news. The response was HTTP 200 with 28 observations and two articles added across eight provider
requests and zero reported errors. A subsequent workspace request to the same isolated SQLite
ledger returned HTTP 200 with all 28 observations and both articles. Asian Paints had nine bars,
with the newest session dated 27 November 2026 and a close of INR 2,532.60. This check used real
provider data, with temporary local storage. The production cron still requires a post-deploy check.

## 4. First real-data run

1. Select the **live** data universe. Model mode is separate; technical analysis does not require live model mode.
2. Open the connection/data-sync view. Check that the provider credential is configured. This is a presence check, not a successful login claim.
3. Choose a live company. Start with one company to keep the first fetch easy to inspect.
4. Explicitly sync daily history. The default request is 550 calendar days, normally enough for the current 50-bar maximum minimum warm-up if the provider supplies sufficient sessions. The adapter also requests the configured benchmark (Nifty 50). If the company has a reviewed crude rule, it also fetches the near-month MCX crude future (on by default; CLI `--no-commodities` or API `include_commodities: false` turns it off). News is optional.
5. Inspect added-record counts, requested instruments, provider-resolved keys, warnings and errors. Empty/partial/failed responses remain visible.
6. Open technical analysis, select the same live company and submit a current offset-aware cutoff. Review history coverage, missing/stale status, values and interpretations.
7. To analyse articles, configure both model roles, select live model mode, and use the separate synced-news analysis action. The backend batch defaults to ten unique requested articles, with explicit skipped results beyond its configured limit.
8. Inspect saved runs and export the source evidence, technical snapshot and model traces. Later outcome evaluation remains separate.

In the local workbench, sync and analysis are explicit actions. The hosted schedule performs both automatically.

## 5. Indicators and required daily history

| Indicator | Snapshot keys | Minimum eligible bars | Convention |
| --- | --- | --- | --- |
| RSI 14 | `rsi14` | 15 | Wilder smoothing of 14 close changes; flat=50, gains-only=100, losses-only=0 |
| SMA 20 / 50 | `sma20`, `sma50` | 20 / 50 | Arithmetic mean of recent closes |
| EMA 20 | `ema20` | 20 | SMA seed, alpha 2/21 |
| MACD 12/26 | `macd_line` | 26 | Independently SMA-seeded EMA12 minus EMA26 |
| MACD signal / histogram | `macd_signal`, `macd_histogram` | 34 | Nine-value SMA-seeded signal EMA; histogram=line-signal |
| Bollinger 20 | `bollinger20_middle`, `bollinger20_upper`, `bollinger20_lower` | 20 | SMA20 plus/minus two population standard deviations |
| ATR 14 | `atr14` | 15 | True range using previous close, Wilder smoothing |
| ADX 14 | `adx14` | 28 | Wilder directional movement; seed mean of first 14 valid DX values |

Price-valued indicators use the price series' units. RSI/ADX are 0–100 measures. Minimum warm-ups establish that a value can be computed under the documented seeds; they do not guarantee convergence to another chart service's values with a different hidden history.

All calculations are pure local Python. They use only bars with both observation timestamp and availability at/before the cutoff. Missing values stay null. Exact duplicates collapse; conflicting sessions or inconsistent currency/unit/contract invalidate the eligible series. Values more than four calendar days old remain auditable but are marked stale and their interpretations are withheld.

Indicators are saved on `AnalysisRun.technicals`. Unresolved company extractions retain an inspectable abstention and no technical snapshot. Indicators add technical context; they do not alter the existing event-fusion weights or become trade instructions.

## 6. Keep real and synthetic evidence separate

Synthetic replay companies use the existing demonstration IDs, such as `NSE:ASIANPAINT`. Real-data series use a separate namespace, such as `LIVE:NSE:ASIANPAINT`; the live benchmark is `LIVE:NSE:NIFTY50`. Live news article IDs also start with `LIVE:`.

The selected universe controls company mappings and eligible input collections. The analysis pipeline rejects an article from the opposite universe. When manually importing live articles, use a unique `LIVE:` article ID; live market imports likewise require the live instrument IDs. The same database can hold both namespaces without substituting one for the other.

The adapter uses the local [live universe configuration](../configs/live_universe.json) to select the pilot instruments. Provider keys are discovered against the current instrument master during an explicit sync rather than guessed from names or copied from synthetic IDs. The company selector excludes benchmark records.

### Live universe (`configs/live_universe.json`, version `live-nse-mcx-v2`)

| Instrument | Role |
| --- | --- |
| `LIVE:NSE:ASIANPAINT`, `LIVE:NSE:BERGEPAINT`, `LIVE:NSE:PIDILITIND`, `LIVE:NSE:INDIGO`, `LIVE:NSE:RELIANCE` | Five equities (company pickers list only these) |
| `LIVE:NSE:NIFTY50` | Benchmark for every live equity (broad market, not a sector index) |
| `LIVE:MCX:CRUDEOIL` | Commodity: MCX crude, near-month future |

**Contract handling.** During an explicit sync, `live_data` reads the MCX instrument master (`MCX.json.gz`)
alongside the NSE master and picks the earliest unexpired crude future; ties fail. That contract's provider
key is recorded as each bar's `contract_id`, with `contract_expiry`. There is no silent roll. A later sync
that resolves a new contract stores it as a second contract, and the report warns about the roll. Returns
across two contracts are unavailable (fail closed). The extraction prompt names crude as `MCX:CRUDEOIL`; in
the live universe the pipeline maps this to `LIVE:MCX:CRUDEOIL`, while demo IDs are unchanged.

### Live exposure rules (`configs/live_exposure_rules.json`, version `live-reviewed-v1`)

| Company | Crude rule | Status |
| --- | --- | --- |
| Asian Paints, Berger Paints | direction −1 (crude-linked raw materials are an input cost) | **Pending review by the project team** |
| InterGlobe Aviation (IndiGo) | direction −1 (aviation fuel is a major operating cost) | **Pending review by the project team** |
| Reliance Industries | no rule: sign ambiguous (refining and upstream) | reviewed without rule, so it abstains |
| Pidilite Industries | no rule: not yet sourced | reviewed without rule, so it abstains |

Each rule gives a direction only, with no magnitude. Sources are **[S] secondary press commentary**
(Upstox News for paints, Business Standard for IndiGo), used for motivation and not empirically
validated. The direction was proposed by an AI assistant and must be confirmed against annual-report
cost-of-materials notes. `effective_at` and `known_at` are both **2026-11-21**, the review date. Because
evidence needs `known_at ≤ cutoff`, **any real article analysed at a cutoff before 21 November 2026
abstains on a commodity-disruption event** ("Missing or ambiguous mandatory reviewed exposure"). This is
intended: the rule did not exist then. Synthetic demo rules (`configs/exposure_rules.json`) never apply to
`LIVE:` instruments.

## 7. Availability, refreshes and reproducibility

Upstox daily candle timestamps identify the start of the candle. The adapter labels NSE sessions at their 15:30 `Asia/Kolkata` close. Web and scheduled refreshes also request the provider's current daily NSE equity and benchmark candles after 16:00 IST. MCX uses preceding dates and its configured settlement label. A later conflicting candle is counted and retained for inspection as a conflict, with the first saved bar preserved.

Historical bars downloaded now become available to this collected dataset at their actual first fetch. News `first_seen_at` likewise reflects collection, not an invented historical observation time. Consequently, a cutoff before the first download cannot consume that newly downloaded history even if its session dates are older. Use a cutoff at/after the completed sync to inspect current history; do not backdate availability to make a historical experiment pass.

Identical refreshes preserve stored availability and source identity. Changed rows under an immutable observation identity are reported as revisions/conflicts rather than overwriting saved evidence. Provider news is analysed only from the supplied headline/summary; the adapter does not invent a full article or scrape linked pages.

The sync report contains counts, coverage/metadata, warnings, structured errors, request count, imported article IDs and a cutoff for the separate batch action. API credentials are omitted from saved settings, readiness responses and exports. Run snapshots retain the selected company/rule configuration, prompt versions and eligible input hashes.

## 8. CLI workflow

These commands perform the same explicit actions as the dashboard:

```powershell
# Offline setup status: token presence/coverage only, no remote health check.
.\.venv\Scripts\python.exe -m market_events --universe live readiness

# Explicit provider request; omit --no-news to request company news too.
.\.venv\Scripts\python.exe -m market_events --database data/live.sqlite sync-live --companies LIVE:NSE:ASIANPAINT --lookback-days 550 --no-news

# Local computation on that same database, with current UTC cutoff by default.
.\.venv\Scripts\python.exe -m market_events --database data/live.sqlite --universe live technicals LIVE:NSE:ASIANPAINT

# Explicit provider request including news. Review article_ids/decision_time in its output.
.\.venv\Scripts\python.exe -m market_events --database data/live.sqlite sync-live --companies LIVE:NSE:ASIANPAINT
```

To analyse synced news, substitute an actual returned article ID and the returned offset-aware decision time:

```powershell
.\.venv\Scripts\python.exe -m market_events --database data/live.sqlite analyse-news --article-ids LIVE:NEWS:ACTUAL_RETURNED_ID --decision-time "ACTUAL_RETURNED_ISO_CUTOFF" --policy slm_delegate --limit 10
```

`analyse-news` explicitly selects live universe and live model execution. It never falls back to replay. An individual manual/imported live article can also use the existing `analyse` command with global `--universe live` and subcommand `--mode live`.

Global `--root`, `--database` and `--universe` options precede the subcommand. `sync-live` explicitly selects the live universe but does not invoke a model. Demo loading forces the demo universe even when your local environment defaults to live.

## 9. Common setup problems

| Symptom | What to check |
| --- | --- |
| Token absent | Add it to the project's `.env`, check shell overrides, then restart Streamlit |
| HTTP 401 | Check token validity/expiry and refresh the credential locally |
| HTTP 403 | Check account/API permissions and access to the requested data |
| HTTP 429 | Respect provider rate limits; reduce the selected universe/news pages and retry later |
| No new observations | It may be an identical refresh, no completed sessions, or an empty provider result; inspect the report |
| Instrument unresolved | Inspect current provider master metadata; the adapter does not guess an ISIN/key |
| Indicators missing | Check selected universe, cutoff, eligible bar count and required warm-up |
| All history unavailable at old cutoff | Newly fetched history was not yet available then; choose an honest later cutoff |
| Stale technicals | Sync newer completed sessions or investigate provider coverage; no forward fill is applied |
| Revision conflict | Review the changed source data; saved immutable bars are not overwritten |
| News analysis fails | Inspect model IDs, model server, budgets and call traces; sync alone does not configure a model |
| Commodity case abstains | Check the cutoff is on or after 2026-11-21 (rule `known_at`), the company has a rule (Reliance and Pidilite don't), crude bars were synced with an available time before the cutoff, and no contract roll falls inside the return window |

## 10. Implementation and verification boundaries

- [Technical calculations](../src/market_events/technicals.py) define seeds, periods, warm-ups, stale handling and source references.
- [The live provider adapter](../src/market_events/live_data.py) exposes `get_live_universe(settings_or_root)` plus `sync_live(dependencies, company_ids, lookback_days=550, include_news=True, now=None, include_commodities=True)` and `sync_historical(dependencies, company_ids, start_date, end_date, now=None)` (studies end 2020-12-31).
- [Configuration](../src/market_events/config.py) excludes credentials and selects the universe.
- [Pipeline](../src/market_events/pipeline.py) saves technical context, enforces namespaces, maps `MCX:CRUDEOIL` to `LIVE:MCX:CRUDEOIL` in the live universe, and exposes offline readiness (including commodity coverage) and separate batch analysis.
- [Full workflow and feature guide](archive/planning/PROTOTYPE_WORKFLOW_AND_FEATURES.md) explains the existing event pipeline and outcome interpretation.

Automated indicator tests use independently checkable numerical examples and boundary cases. Provider tests use mocked response payloads, including failures; passing them does not establish actual account connectivity. The final offline checkpoint on 24 October 2026 was **270 passed in 18.53 seconds**, with full Ruff and 40-file format checks passing. Replay demo, outcomes, exports, technicals and readiness CLI smoke checks passed. The actual-adapter metadata UI smoke exposed five equity choices with zero network requests or evidence writes; the local Streamlit service at `127.0.0.1:8501` returned healthy status. Rendered-browser, mobile and screen-reader behaviour remain unverified. Run the full suite with `.\.venv\Scripts\python.exe -m pytest -q`.

This is a local end-of-day research application. It is not an intraday streaming service, automatically calibrated prediction model, corporate-action adjustment service or brokerage execution system. Exchange-calendar completeness and held-out real-data research quality still require separate evaluation.

## 11. Readiness and web API fields for live data

All of these are offline reads or explicit actions. None of them tests connectivity.

- **Readiness row `commodity_prices`** (in `/api/workspace` `readiness[]` and `market_events readiness`).
  It is `configured` when reviewed live rules exist and `ready` when commodity bars for those rules are
  stored. The `reason` names the bar count, last date, contract(s), rule count and the companies reviewed
  without a rule (Reliance, Pidilite). With several stored contracts, it warns that returns across a roll
  are unavailable.
- **`POST /api/sync/live`** accepts `include_commodities` (default `true`). The report's `universe[]`
  can include `{instrument_id: "LIVE:MCX:CRUDEOIL", market_family: "commodity", contract_id,
  contract_expiry, provider_trading_symbol, mapping_source, …}`, and `warnings[]` may report a contract roll.
- **`POST /api/sync/historical`** downloads candles only, with dates capped at 2020-12-31, for the strategy lab.
- `read_companies` and the company pickers still list equities only. Commodities appear only through
  exposure rules, sync reports and readiness.

