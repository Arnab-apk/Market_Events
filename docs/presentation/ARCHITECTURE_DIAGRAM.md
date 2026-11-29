# Architecture diagram (presentation version)

*A Heterogeneous Multi-Agent Framework for Financial Event Detection and Cross-Market Signal Fusion in
Indian Financial Markets*, implemented as **Market Events**: the live, read-only site at
https://final-yr-proj.vercel.app.

Taken from `vercel.json`, `vercel_app.py`, `web/app/api/research/[...path]/route.ts`,
`src/market_events/api.py`, `pipeline.py`, `workflows/investment.py`, `storage.py`, `postgres.py` and
`docs/SYSTEM_DESIGN.md`. There is no demo, replay or strategy-lab path on the site. Synthetic fixtures
exist only in `tests/`.

## Slide diagram

```mermaid
flowchart LR
    Cron["Vercel cron<br/>0 11 * * * UTC = 16:30 IST<br/>(Hobby: fires within the hour)"]
    Visitor["Visitor's browser"]

    subgraph Vercel["One Vercel project · two services (vercel.json)"]
        subgraph Web["web service · Next.js"]
            UI["Research desk<br/>Invest · News · Analyse · Evidence"]
            Proxy["/api/research proxy<br/>reads + screen + price outlook only<br/>other writes → 403 read-only"]
        end
        subgraph Api["api service · FastAPI (vercel_app.py, maxDuration 180 s)"]
            Refresh["GET /api/cron/live-refresh<br/>Bearer CRON_SECRET · Postgres advisory lock"]
            Sync["live_data.sync_live<br/>14-day bars · Nifty 50 · MCX crude · 1 news page"]
            Pipe["pipeline.analyse_article<br/>≤ 3 new articles per refresh"]
            subgraph Interpret["Models interpret"]
                Filter["filter_agent · SLM role"]
                Extract["event_agent · LLM role<br/>verbatim quote check"]
            end
            subgraph Decide["Python decides"]
                Expo["exposure · reviewed rule known at cutoff"]
                Feat["market_features · technicals<br/>timestamp and available_at ≤ cutoff"]
                Fuse["fusion · 0.6·E + 0.4·C · coverage · abstain"]
            end
            Screen["workflows/investment<br/>Evidence → Market data → Global policy → Ranking<br/>screener-v2 incl. event age ≤ 30 days"]
            Outlook["price_outlook · median-return-v1<br/>vs flat 0% baseline"]
            Status["GET /api/status<br/>latest bars · latest refresh"]
        end
    end

    Upstox["Upstox read-only API<br/>NSE bars · MCX crude · news"]
    Sarvam["Sarvam chat completions<br/>sarvam-105b-conversations · sarvam-105b"]
    DB[("Neon Postgres ledger<br/>append-only triggers<br/>pipeline_runs · outcomes separate")]

    Cron --> Refresh --> Sync --> Upstox
    Sync --> DB
    Refresh --> Pipe --> Filter --> Sarvam
    Pipe --> Extract --> Sarvam
    Extract --> Expo --> Fuse
    Pipe --> Feat --> Fuse
    Fuse --> DB
    Refresh --> DB
    Visitor --> UI --> Proxy
    Proxy --> Screen
    Proxy --> Outlook
    Proxy --> Status
    Screen -. "read-only transaction" .-> DB
    Outlook -. "read-only transaction" .-> DB
    Status -. "read-only" .-> DB
```

## Reading the diagram aloud

1. **Two entry points, one writer.** The only route Vercel sends straight to the Python service is
   `/api/cron/live-refresh` (`vercel.json` rewrites). It rejects any request without
   `Authorization: Bearer <CRON_SECRET>`, and a Postgres advisory lock stops two refreshes overlapping.
   Everything else goes to the Next.js service.
2. **The daily refresh** runs at 11:00 UTC (16:30 IST). Vercel Hobby may fire it anywhere within that
   hour. It fetches 14 days of NSE bars for the companies and the Nifty 50, the near-month MCX crude
   future, and the first news page per company. It then analyses up to three new articles at the sync's
   completion time, within an 85-second sync budget and a 155-second total budget. It records the run
   in `pipeline_runs`.
3. **Models interpret, Python decides.** Sarvam models filter and extract. Every quote must appear word
   for word in the article. Company resolution, the exposure rule, cutoff-safe features and the score
   are ordinary deterministic Python.
4. **The public site is read-only.** The proxy forwards reads (`health`, `status`, `workspace`,
   `comparisons`, `global-news`, `case/<id>`) and two compute-only calls (`investment/screen`,
   `price-outlook`). On Vercel, every other write gets HTTP 403, "The public Research Desk is
   read-only." The API reads Postgres in read-only transactions for those calls.
5. **Imports, analyses, explanations, outcomes and manual sync** exist only on a local loopback stack
   (`npm.cmd run dev`). There they are explicit buttons and still pass the same-origin check.

## Plain-text fallback (if mermaid does not render on the projector)

```text
Vercel cron 11:00 UTC (16:30 IST) ── Bearer CRON_SECRET ──▶ api: /api/cron/live-refresh
                                                               │ Postgres advisory lock
                                                               ├─ sync_live ─▶ Upstox (NSE bars, Nifty 50, MCX crude, news)
                                                               ├─ analyse ≤ 3 new articles
                                                               │    ├─ [MODELS INTERPRET] filter (SLM role) → extraction (LLM role) via Sarvam
                                                               │    └─ [PYTHON DECIDES]   quote check → exposure rule → cutoff-safe features → fusion / abstain
                                                               └─ record pipeline_runs
                                                                         ▼
                                                     Neon Postgres ledger (append-only)
                                                                         ▲ read-only transactions
Visitor ─▶ web: Next.js desk ─▶ /api/research proxy ─▶ api: workspace, case, status, comparisons,
                                 (reads + screen +        investment/screen (four staged agents,
                                  price outlook only;     one cutoff, screener-v2), price-outlook
                                  other writes → 403)
```

## After 1 December

`docs/SYSTEM_DESIGN.md` §6 adds a Postgres work queue (`article_jobs`) with leases and retries, more
frequent Vercel Schedules ticks, a slimmer read path (`run_index`, saved `screen_results`), a
read-only database role for public reads, and daily outcome computation.
