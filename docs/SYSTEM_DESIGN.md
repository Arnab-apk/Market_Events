# Market Events: live pipeline system design

Status: proposed, 29 Nov 2026. Owner: system-design agent (herdr tab 3). Scope: the hosted website at
`final-yr-proj.vercel.app` and everything that feeds it. File and line references were taken on 29 Nov
while other agents were editing code. Search for the named function if a line has moved.

## 1. Requirements

### 1.1 Functional

1. Every trading day, fetch completed NSE daily bars for the tracked equities and the Nifty 50, the
   near-month MCX crude future, and recent Upstox news for each equity.
2. Store every input once, with the real time it became available. Never overwrite a stored record.
3. Send each new news item through relevance filtering (the SLM role) and grounded event extraction
   (the LLM role) on Sarvam. Save every result, including failures and abstentions.
4. Turn extractions into a deterministic evidence score using only inputs available at the decision
   cutoff: company resolution, reviewed exposure rules, market features, technicals and fusion.
5. Screen and rank companies with `configs/screener_rules.json` (`screener-v2`). The rules include the
   new event-age rule: an event older than 30 days at the screen cutoff fails a visible check.
6. Serve a public, read-only website showing the ranking, the evidence behind each case, the price
   outlook and how fresh the data is.
7. Compute five-session outcomes for saved decisions once the later bars exist.

### 1.2 Non-functional

| Concern | Target |
| --- | --- |
| Correctness | No look-ahead: an input is used only if `available_at`/`first_seen_at` ≤ cutoff |
| Auditability | Every model call, prompt hash, config snapshot and failure is kept |
| Idempotency | A repeated or overlapping trigger adds no duplicate rows and no duplicate model spend |
| Freshness | See section 4.2. Daily bars are in by 18:30 IST on trading days |
| Read latency | Website pages load in under 2 s with a warm database (measured 2.0 s today for 194 KB) |
| Cost | Runs on free tiers: Vercel Hobby, Neon Free, Sarvam pay-as-you-go credits |
| Operability | A student can see whether last night's refresh worked without reading logs |

### 1.3 Constraints and real numbers

Measured on 29 Nov from the live `GET /api/research/workspace`:

| Item | Value |
| --- | --- |
| Companies shown | 6: Asian Paints, Berger Paints, Pidilite, IndiGo, Reliance (from `configs/live_universe.json`) and TCS (added through the saved paper portfolio) |
| Market observations | 2,361 (374 bars for three equities, 60 for three others, 72 crude bars, Nifty) |
| Latest bar | 25 Nov 2026 session. Last sync 26 Nov 07:46 UTC. Nothing has refreshed since |
| Articles | 8, published 19–26 Nov, average 329 characters (headline and summary only) |
| Analysis runs | 10 (9 abstained, 1 explanation child). 0 outcomes |
| Model calls | 19, all successful. Latency p50 1.3 s, max 2.0 s. About 1,200–2,000 input and 150–310 output tokens per call |
| Workspace response | 194 KB, of which runs are 189 KB. About 20 KB per run, 9.4 KB of it the config snapshot |

External limits, checked against official pages on 29 Nov:

| Limit | Value | Source |
| --- | --- | --- |
| Vercel Hobby Cron Jobs (legacy) | at most once per day; fires anywhere in the scheduled hour (±59 min); 100 per project | vercel.com/docs/cron-jobs/usage-and-pricing |
| Vercel Schedules (beta) on Hobby | cron every 15 min at most; jitter fixed at 15 min; 5,000 runs per billing period; 100 static schedules per deployment. Whether HTTP path targets work on Hobby is **not stated (unverified)** | vercel.com/docs/schedules/limits |
| Vercel Functions on Hobby | 300 s maximum and default duration; 2 GB memory, 1 vCPU; 4.5 MB request and response bodies | vercel.com/docs/functions/limitations |
| Vercel Queues | beta on all plans; a Python SDK page exists. Pricing and message limits **unverified** | vercel.com/docs/queues |
| Vercel Workflows | JS/TS SDK; Python in beta (`vercel-workflow`). Hobby availability **unverified** | vercel.com/docs/workflows |
| Vercel runtime log retention on Hobby | **unverified**. Do not rely on logs alone | — |
| Upstox standard APIs (includes historical candles) | 50/s, 500/min, 2,000 per 30 min; HTTP 429 `UDAPI10005`, repeated breaches can suspend access | upstox.com/developer/api-documentation/rate-limiting |
| Upstox News | past 7 days only; `page_size` 1–100; up to 30 instrument keys per request; works with the Analytics Token | …/get-news, …/analytics-token |
| Upstox daily candles | from Jan 2000; at most one decade per request | …/v3/get-historical-candle-data |
| Upstox Analytics Token | read-only, valid 1 year from generation, one per account | …/analytics-token |
| Sarvam `sarvam-105b` and `-conversations` | 60 requests/min on pay-as-you-go (200 on Pro); ₹100 free credits; HTTP 402 when credits run out | docs.sarvam.ai/api-reference-docs/ratelimits |
| Sarvam price (introductory to end 2026) | ₹10 per 1M input tokens, ₹25 per 1M output tokens | sarvam.ai/api-pricing |
| Neon Free | 1 GB storage per project; 100 CU-hours per month; scales to zero after 5 min idle (cannot disable). Pooler connection limit **unverified** | neon.com/docs/introduction/plans |

Derived budgets:

- **Upstox per refresh**: 2 instrument masters (NSE, MCX) + 7 historical candle calls + 6 intraday
  candle calls after 16:00 IST + 6 news pages = about 21–23 requests. That is under the adapter's own cap
  of 30 (`config.py:50`) and far under the provider limits.
- **Sarvam per article**: 2 calls (filter, extraction), at most 4 with retries (`config.py:67`). At about
  3.2k input and 0.5k output tokens, one article costs about ₹0.045, so ₹100 covers roughly 2,000
  articles. Sequential calls at about 1.3 s each reach about 46 requests/min, near the 60/min cap.
  Pace model calls at least 1.1 s apart.
- **Vercel per invocation**: 300 s ceiling. The current refresh budgets 85 s for sync and 155 s in total
  (`api.py:72-73`), inside the configured 180 s (`vercel.json:17`).
- **Neon storage**: about 20 KB per run and about 1 KB per bar. Even 50 runs a day for a year is under
  400 MB.

## 2. Pipeline stages

```mermaid
flowchart TD
    S[0 Schedule: Vercel cron 11:00 UTC, Bearer CRON_SECRET] --> L{Advisory lock free?}
    L -- no --> X[Return already_running]
    L -- yes --> R[(pipeline_runs: started)]
    R --> IB[1a Ingest bars: NSE equities + Nifty]
    R --> IC[1b Ingest MCX crude near-month]
    R --> IN[1c Ingest Upstox news, 7-day window]
    IB --> D[2 Dedupe and idempotency: immutable inserts]
    IC --> D
    IN --> D
    D --> Q[(3 article_jobs work queue)]
    Q --> F[4 SLM relevance filter, Sarvam]
    F -- irrelevant --> SAVE
    F -- relevant or uncertain --> E[5 LLM grounded extraction, Sarvam]
    E --> XR[6 Exposure resolution, reviewed rules]
    XR --> MF[7 Cutoff-safe features + technicals]
    MF --> FU[8 Deterministic fusion]
    FU --> SAVE[(analysis_runs, model_calls, assessments)]
    SAVE --> SC[9 Screener incl. event-age rule]
    SC --> RK[10 Ranking + optional policy news]
    RK --> P[(11 screen_results + pipeline_runs: finished)]
    P --> W[12 Web read path: Next.js proxy to read-only API]
    W --> V[Anonymous visitor]
```

Stages 4–8 already run inside `pipeline.analyse_article`. The design does not split them into separate
services. They stay one function call per article, and the job wraps that call.

| # | Stage | Inputs → outputs | Owner module | Idempotency key | Retry and failure | State stored in |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | Schedule | clock → one refresh | `vercel.json` cron, `api.scheduled_refresh` | `pipeline_runs.refresh_id`; Postgres advisory lock `481773025` stops overlapping runs | Vercel does not retry crons. A missed day is caught up by the next run because sync is a 14-day lookback | `pipeline_runs` (new) |
| 1a | Ingest bars | instrument master + candles → `MarketObservation` | `live_data.sync_live` | `observation_id` = instrument + session timestamp + contract | No automatic retry. 401/403/429 stops all further provider calls (`live_data.py:175-177`). Other errors are per instrument and the run continues | `market_observations` |
| 1b | Ingest crude | MCX master → near-month contract → candles | `live_data._discover_contract`, `sync_live` | same, with `contract_id` | Contract roll gives a new `contract_id`. Returns across the roll stay unavailable | `market_observations` |
| 1c | Ingest news | `/v2/news` per equity, 1 page in cron → `Article` | `live_data._news_article` | `article_id` = hash(link + text fingerprint + published time). A changed text gets a new version with `predecessor_id` | Per-equity error recorded. Articles older than 7 days are no longer returned, so anything not queued by then is lost | `articles` |
| 2 | Dedupe | new rows → inserted or skipped | `storage.add_*`, DB triggers | primary keys above. An identical insert is a no-op. A conflicting insert is rejected and reported | Conflicting bars are kept as first saved and reported (`live_data.py:625`) | triggers in `postgres.py` |
| 3 | Work queue | new `LIVE:NEWS:` article → job | new `jobs.py` | unique (`article_id`, `pipeline_version`) | See the state machine in 3.3. Up to 3 attempts with backoff, then `dead` | `article_jobs` (new) |
| 4 | Relevance filter | article + company list → `FilterDecision` | `agents/filter_agent.py`, `model_client.py` | `analysis_requests.request_key` (see note) | Model client retries 408/429/5xx/timeouts once (`model_client.py:88-143`). An unsupported quote becomes `uncertain`, never a silent reject | `model_calls` inside the run |
| 5 | Extraction | article + hints → `EventExtraction` | `agents/event_agent.py` | same run | Ungrounded spans or amounts → `unsupported`; ambiguous company → `unresolved`. Both are saved and abstain later | run JSON |
| 6 | Exposure | extraction + `live_exposure_rules.json` → rule or none | `exposure.find_exposure` | pure function of the frozen snapshot | Missing rule → abstain for commodity events | run JSON |
| 7 | Features | observations with `available_at` ≤ cutoff → returns, volume, technicals | `market_features.py`, `technicals.py` | pure | Values older than 4 calendar days are stale and excluded | run JSON |
| 8 | Fusion | features + exposure → `Assessment` | `fusion.assess_evidence` | pure | Missing mandatory input or low coverage → `abstain` with reasons | `assessments` |
| 9 | Screener | latest run per company + technicals + source articles → checks | `screener.screen` | pure, given `as_of` and `rules_version` | A missing source or an event older than `max_event_age_days` fails closed as a visible check | computed, then stage 11 |
| 10 | Ranking | screen + optional Fed/ECB events → shortlist | `workflows/investment.py`, `agents/ranking_agent.py` | pure | Policy news unavailable → stage marked `unavailable`, ranking continues | computed |
| 11 | Persist results | ranking for the refresh cutoff → stored payload | new `storage.save_screen` | unique (`as_of`, `rules_version`) | Recomputable from the ledger, so a failed write is retried next refresh | `screen_results` (new), `pipeline_runs` |
| 12 | Web read path | browser → Next proxy → FastAPI GET → read-only Postgres transaction | `web/app/api/research/[...path]/route.ts`, `api.py`, `web_workspace.py` | GET only | DB errors → 409 with a fixed message. The page shows the last good refresh time | none (reads) |

**Note on the analysis idempotency key.** `analyse_article` hashes the article, cutoff, policy and a
frozen snapshot that includes hashes of all eligible observations and articles (`pipeline.py:83-109`).
Because the ledger is append-only, and every new row has `available_at` after the time it was written,
that key is stable for a fixed cutoff. So the job must **pin `decision_time` when it is enqueued**
(the sync's completion time) and reuse it on every retry. A retry then hits the same request key and
returns the saved run instead of paying Sarvam again. One exception: when a Vercel timeout kills a
run between `claim_request` and `save_run`, the claim stays `started` and `analyse_article` refuses
it (`pipeline.py:111-120`). The job worker must then call it with `repeat_run=True`, which creates a
linked retry. The other source of key drift is the company list, which includes portfolio holdings
(`api.py:160`, `live_data.py:65`). Pin the cron's company list to the configured universe.

## 3. Job orchestration

### 3.1 Options

| | A. Postgres job table + scheduled tick | B. Vercel Queues (+ Workflow) | C. One daily cron does everything (built today) |
| --- | --- | --- | --- |
| Complexity | Medium: one table, `FOR UPDATE SKIP LOCKED`, a lease column | High: new SDK, topics, consumers, local emulator, beta Python packages | Low |
| Hobby fit | Works with the daily cron now and with 15-min Schedules later | Beta. Python Workflow is beta. Hobby pricing unverified | Fits, but only one run per day |
| Durability | Jobs survive timeouts; leases expire and work is retried | At-least-once delivery, managed retries | Deferred work is not recorded anywhere |
| Visibility | Plain SQL: queue depth, oldest job, dead jobs | Dashboard, harder to show in the app | Only the JSON returned to the cron caller |
| Testing offline | Same SQLite/Postgres `Storage` used by 700+ tests | Needs the embedded queue server | Easy |
| Time to build | About a day | Several days, with unknowns | Done |

### 3.2 Decision

Before 1 Dec, **keep C** (the daily `GET /api/cron/live-refresh` that landed today) and make three
small fixes: retry failed articles, persist the refresh report, and lock down public writes (Phase 0).
After 1 Dec, move to **A**: the refresh enqueues every new article into `article_jobs`, and a drain
step takes leased jobs in batches that fit inside one function call. The trigger stays the daily cron
until Vercel Schedules path targets are confirmed on Hobby. Then add a drain tick every 30 minutes on
weekdays (about 440 runs a month, well under 5,000). Revisit B only if volume grows past what a few
ticks can drain, or if fan-out across many companies is needed.

Reasons: Postgres is already the system of record. A job row sits next to the run it produces, so
"was this article analysed, and why not?" is one query. Leases handle the real failure mode on Vercel,
which is being killed at the duration limit. Nothing here depends on beta Vercel products.

### 3.3 State machines

`article_jobs.status`:

```mermaid
stateDiagram-v2
    [*] --> queued: article first seen
    queued --> skipped: published_at older than max_event_age_days at lease time
    queued --> leased: worker takes the job (lease_until = now + 120 s, attempts += 1)
    leased --> done: run saved (completed, abstained, irrelevant, duplicate, ineligible)
    leased --> retry_wait: run failed or partial, or HTTP 429/5xx
    leased --> queued: lease expired (worker was killed)
    retry_wait --> queued: next_attempt_at reached (backoff 15 min, 1 h, 6 h)
    retry_wait --> dead: attempts = 3, or permanent error (HTTP 402 credits, 401 key)
    done --> [*]
    skipped --> [*]
    dead --> [*]
```

`pipeline_runs.status`: `started → syncing → analysing → finished_ok | finished_partial | failed`.
A row still `started`, `syncing` or `analysing` 10 minutes after `started_at` is marked `abandoned` by
the next run. `finished_partial` means some provider errors or deferred jobs. The site shows it as a
warning, not an outage.

Lease query (one statement, safe under concurrent ticks):

```sql
UPDATE article_jobs SET status='leased', lease_until=now()+interval '120 seconds',
       attempts=attempts+1, updated_at=now()
WHERE job_id IN (SELECT job_id FROM article_jobs
                 WHERE (status='queued' AND next_attempt_at<=now())
                    OR (status='leased' AND lease_until<now())
                 ORDER BY published_at DESC LIMIT 5 FOR UPDATE SKIP LOCKED)
RETURNING job_id, article_id, decision_time, policy;
```

Newest first, because the event-age rule makes old articles worth less.

## 4. Data model, freshness, observability and security

### 4.1 Data model changes

All new tables are mutable operational state. They stay outside the immutability triggers, like
`portfolios` (`postgres.py:110`), and are created with `CREATE TABLE IF NOT EXISTS`, so the ledger
schema version stays 1. A real version bump is not possible today because `initialize_postgres`
rejects any version other than 1 (`postgres.py:90-91`).

| Table | Columns | Notes |
| --- | --- | --- |
| `pipeline_runs` (new, Phase 0) | `refresh_id` PK, `trigger` (`cron`/`manual`), `started_at`, `finished_at`, `status`, `decision_time`, `counts` JSONB (requests, bars added, articles added, jobs done/failed/deferred), `errors` JSONB (fixed provider messages only), `code_version` (git SHA from `VERCEL_GIT_COMMIT_SHA`) | One row per refresh. The latest finished row drives the freshness banner |
| `article_jobs` (new, Phase 1) | `job_id` PK, `article_id` FK, `pipeline_version` (hash of prompts + fusion + screener versions + policy), `status`, `attempts`, `next_attempt_at`, `lease_until`, `decision_time`, `policy`, `published_at`, `run_id` (nullable), `last_error`, `refresh_id`, `created_at`, `updated_at`; UNIQUE(`article_id`,`pipeline_version`); INDEX(`status`,`next_attempt_at`) | `published_at` is copied for ordering and the stale skip |
| `run_index` (new, Phase 3) | `run_id` PK FK, `article_id`, `company_id`, `status`, `direction`, `evidence_score`, `coverage`, `decision_time`, `created_at`, `is_explanation`; INDEX(`company_id`,`decision_time`) | Written in the same transaction as `save_run`, so list views stop decoding 20 KB of JSON per run |
| `screen_results` (new, Phase 3) | `screen_id` PK, `as_of`, `rules_version`, `refresh_id`, `payload` JSONB, `created_at`; UNIQUE(`as_of`,`rules_version`) | The home page reads the latest row. A custom cutoff still computes on demand |
| `analysis_requests` | no change | It already gives per-run idempotency |

### 4.2 Freshness SLOs

| Data | Objective before 1 Dec (daily cron) | Objective after Phase 2 |
| --- | --- | --- |
| Daily bars | Latest completed NSE session stored by 18:30 IST on trading days (cron fires 16:30–17:29 IST) | same |
| News | First seen within 24 h of publication | within 45 min, 09:00–18:00 IST on weekdays |
| Analysis | Every queued article analysed or explicitly skipped within 24 h of first seen, for 95% of articles | within 1 h |
| Ranking | `screen_results` for the refresh cutoff exists within 5 min of the refresh finishing | same |
| Website | Shows "data as of …". It turns amber when the last `finished_*` refresh is more than 26 h old, or more than 74 h old across a weekend | same |

### 4.3 Observability

Persist what matters in `pipeline_runs`. Custom Metrics need Pro with Observability Plus, and Hobby
log retention is unverified. Also emit one JSON log line per stage with `refresh_id`, `stage`,
`elapsed_ms`, `status` and counts. Never log tokens, request headers or article text.

Measure and show on a read-only `GET /api/status`:

- Refresh: duration, Upstox requests used out of 30, count of 401/403/429 responses, bars added,
  articles added, conflicting bars (from the existing report errors).
- Queue: depth by status, age of the oldest `queued` job, count of `dead` jobs and their last errors.
- Models: calls, failures by HTTP code, p50/p95 latency, input/output tokens, estimated ₹ spend today
  and in total against the ₹100 credit, any HTTP 402.
- Research quality: share of runs by status and abstention reason, shortlist size, candidates failing
  the event-age check.
- Freshness: latest bar session per instrument, newest article `first_seen_at`, last refresh status.

Alert by eye for now. The status endpoint and the site banner are the alarm. After 1 Dec, a GitHub
Action can call `/api/status` daily and open an issue when it is amber.

### 4.4 Security

- **Secrets**: `UPSTOX_ANALYTICS_TOKEN` (read-only, valid 1 year: note the renewal date),
  `SARVAM_API_KEY`, `DATABASE_URL`, `CRON_SECRET`. Store them as Vercel Production environment
  variables marked Sensitive. They are already `SecretStr` and excluded from run snapshots
  (`config.py:25,47,60`). Never put them in the repo, in memory files or in error messages.
- **Cron endpoint**: `GET /api/cron/live-refresh` compares `Authorization: Bearer <CRON_SECRET>` with
  `hmac.compare_digest` and fails closed when the secret is unset (`api.py:658-664`). Keep it that way.
  Use at least 32 random bytes. It is the only route rewritten straight to the API service
  (`vercel.json:26`).
- **Public read-only site**: anonymous visitors may only read. Today the proxy also forwards
  anonymous POSTs to `import`, `analyse`, `outcomes`, `analyse-news`, `explain/*` and `sync/live`
  (`route.ts:11-13,22-26`). The only guard is an Origin check (`route.ts:28`), and any non-browser
  client can forge that header. `/api/import` lets anyone add permanent rows to an append-only ledger
  that cannot be cleaned up. On Vercel, the proxy must allow only GET routes plus the pure-compute
  POSTs `investment/screen` and `price-outlook`. The FastAPI app should also refuse ledger-writing
  routes when `VERCEL` is set, unless the request carries the cron or an admin secret (defence in
  depth).
- **Database**: GET routes already use a read-only transaction (`postgres.py`, `readonly=True`). After
  1 Dec, give the read path its own Neon role with SELECT-only grants.
- **Abuse and cost**: compute-heavy POSTs (`investment/screen`) can get a Vercel Firewall rate limit.
  Model spend happens only in the cron path once public writes are closed.
- **Unverified**: check that the `api` service has no public URL other than the rewritten cron path.

## 5. Gap analysis against current code

| # | Gap | Where | Effect | Severity |
| --- | --- | --- | --- | --- |
| G1 | Anonymous writes reachable on the public site | `web/app/api/research/[...path]/route.ts:11-13,22-28`; `api.py:362` (import), `:406`, `:432`, `:628`, `:737`, `:764` | Strangers can spend Upstox quota and Sarvam credits, and can write fake `LIVE:` articles that triggers forbid deleting | High |
| G2 | Failed analyses are never retried | `api.py:695-697`: `attempted` counts every run, including `failed`/`partial` | One Sarvam timeout permanently drops an article | High |
| G3 | No durable queue; 3 analyses per day | `api.py:71,698-712`: candidates must be in this sync's result, capped at 3; deferred work is only a number in the response | If more than about 21 relevant articles arrive in 7 days, the rest fall out of Upstox's window unanalysed, and nobody can see that | High after 1 Dec |
| G4 | Refresh result is not persisted | `api.py:724-735` returns the report only to the cron caller; `/api/health` is static (`api.py:130-132`) | No way to show freshness or diagnose a bad night | Medium |
| G5 | Workspace response grows about 20 KB per run | `api.py:240-308`, `run_json` at `:175` includes the full config snapshot and calls | Hits the 4.5 MB response limit at about 230 runs: about 75 days at 3/day, about 11 days at 20/day | Medium |
| G6 | Every read decodes whole tables in Python | `storage.py:422-439,553`; `web_workspace.py:27-60` (`get_run` scans all runs); `pipeline.py:83-102,160`; `live_data.py:521-522` | Latency and Neon compute grow linearly. Fine at 10 runs, slow at thousands | Medium |
| G7 | Schema cannot migrate | `postgres.py:90-91` rejects version ≠ 1; `initialize_postgres` runs on every cold start (`vercel_app.py:18`) | New tables must use the `IF NOT EXISTS` side path | Low |
| G8 | Universe depends on the mutable portfolio | `api.py:160`, `live_data.py:65` | TCS appears through the portfolio. Portfolio edits change request keys and what the cron syncs | Low |
| G9 | Production data is stale | Latest bar 25 Nov; the cron is not deployed to production yet | The site shows 4-day-old evidence on 1 Dec unless the cron runs or someone syncs by hand | High for the demo |
| G10 | Most live runs abstain | 4 of 9 have event family `other` ("Unsupported event family"); 5 have unsupported or unresolved extractions | The ranking will usually be empty. That is honest, but the presentation must explain it | Medium (research) |
| G11 | The SLM role is not small | `config.py:15`: both roles use Sarvam 105B-class models | The SLM filter saves neither cost nor latency, which weakens the SLM/LLM claim | Medium (research) |
| G12 | Current-session bars may be revised | `live_data.py:565-570` fetches today's intraday daily candle after 16:00 IST; a later official close that differs is rejected as a conflict (`:625`) | Possible permanent mismatch for one session. Count conflicts in `pipeline_runs` | Low, unverified |
| G13 | Outcomes are never computed in production | `/api/outcomes` is manual (`api.py:764`); 0 outcomes stored | No later-return evidence for the viva | Low |

Already sound: cutoff filtering everywhere, append-only ledger with triggers, grounded extraction,
fixed provider error messages, read-only GET transactions, the cron secret check, the overlap lock
(`postgres.py:69-73`), and the screener's event-age wiring (`ranking_agent.py:10`,
`paper_portfolio.py:51`).

## 6. Implementation plan

Each item lists the files, the owner per `docs/REVAMP_PLAN.md`, and an acceptance check. Run
`.venv\Scripts\python.exe -m pytest -q` and `ruff check src tests` after every Python item, and
`npm.cmd run check` in `web/` after every web item.

### Phase 0: before the 1 Dec presentation

| ID | Change | Files (owner) | Acceptance |
| --- | --- | --- | --- |
| P0.1 | Close public writes: on Vercel the proxy allows reads plus `investment/screen` and `price-outlook`; the API rejects ledger writes when `VERCEL` is set without a secret | `route.ts` (product-ux); `api.py` (live-platform) | On a preview deploy, `curl -X POST -H "Origin: <site>" …/api/research/import` returns 403/404; the desk still loads and screens; web and API tests pass |
| P0.2 | Retry failed articles: `attempted` counts only runs whose status is not `failed`, `partial` or `interrupted` | `api.py` (live-platform), `tests/test_web_api.py` | New test: a saved `failed` run for article X → the next refresh analyses X again |
| P0.3 | Persist each refresh: `pipeline_runs` (IF NOT EXISTS) written at start and finish; `GET /api/status` returns the latest row and the newest bar per instrument | `postgres.py`, `storage.py`, `api.py` (live-platform) | Test with SQLite: a refresh writes one row with counts; a second overlapping call returns `already_running` and writes none |
| P0.4 | Show "data as of …" and the amber state from `/api/status` | `web/app/**` (product-ux) | Playwright: banner text matches the fixture; amber after 26 h |
| P0.5 | Deploy and verify: set `CRON_SECRET`, trigger the cron once by hand, confirm bars for 27 Nov and new articles; re-check on the morning of 1 Dec | Vercel settings (Claude) | `/api/status` shows `finished_ok` or `finished_partial` dated after 27 Nov; latest bar ≥ 27 Nov session |

If time runs short, P0.1, P0.2 and P0.5 are the minimum.

### Phase 1: durable work queue (week of 1 Dec)

| ID | Change | Files | Acceptance |
| --- | --- | --- | --- |
| P1.1 | `article_jobs` table and a `jobs.py` module: `enqueue(article_ids, decision_time, pipeline_version)`, `lease(n)`, `complete`, `fail` with backoff, the stale `skipped` rule | `postgres.py`, `storage.py`, new `src/market_events/jobs.py`, new `tests/test_jobs.py` | Tests: duplicate enqueue is a no-op; an expired lease is re-leased; 3 failures → `dead`; 402 → `dead` at once; an article over 30 days old → `skipped` |
| P1.2 | Refresh enqueues every new article and then drains with the remaining time budget, using the pinned `decision_time` and `repeat_run=True` only for stale claims | `api.py` | Test: 10 new articles and a budget for 3 → 3 `done`, 7 `queued`; the next refresh finishes them with no duplicate model calls |
| P1.3 | Pace Sarvam calls at ≥ 1.1 s and stop the drain on 429/402 | `model_client.py` | Mocked 429 → the job goes to `retry_wait` and the drain stops |

### Phase 2: more frequent ticks

| ID | Change | Files | Acceptance |
| --- | --- | --- | --- |
| P2.1 | Confirm Schedules path targets work on Hobby. Then move `crons` to `schedules` with timezone `Asia/Kolkata`: the full sync at 16:30 on weekdays, and a news-only sync plus drain every 30 min from 09:00 to 18:00 | `vercel.json`, `api.py` (`?mode=drain`) | `vercel schedules list` shows both; runs ≤ 500/month; the news SLO is met for 3 days |

### Phase 3: read path that scales

| ID | Change | Files | Acceptance |
| --- | --- | --- | --- |
| P3.1 | `run_index` written in `save_run`; list endpoints read it; `/api/workspace` drops `config_snapshot` and `calls` from list items (the case endpoint keeps them) | `storage.py`, `web_workspace.py`, `api.py`, web types | Workspace response ≤ 30 KB plus 2 KB per run; case page unchanged |
| P3.2 | `screen_results` saved after each drain; the home page reads the latest; a custom cutoff computes on demand | `storage.py`, `workflows/investment.py`, `api.py`, web | Home screen latency ≤ 500 ms warm; same rows as an on-demand screen at the same `as_of` |
| P3.3 | Replace full-table `list_*` calls on hot paths with indexed, cutoff-filtered SQL | `storage.py`, `pipeline.py`, `screener.py` | Same test results; `analyse_article` does at most a fixed number of queries |

### Phase 4: operations and research

- P4.1 Read-only Neon role for GET routes; Firewall rate limit on `investment/screen`.
- P4.2 Daily outcomes step for runs at least 5 sessions old, written by the refresh.
- P4.3 A GitHub Action that checks `/api/status` daily and opens an issue when it is amber.
- P4.4 Research: try a genuinely small hosted model for the filter role and compare relevance
  agreement and cost on the stored articles. Add event families for the commonest `other` cases.

### What to revisit as the system grows

Move to Vercel Queues if the queue regularly holds more than a few hours of work, or if more than about
50 companies make per-company fan-out useful. Move bars into a time-series layout (for example,
partitioned by instrument) if observations pass about a million rows. Split the read API from the
writer once the read path needs caching (`Cache-Control` with revalidation keyed on `refresh_id`).
