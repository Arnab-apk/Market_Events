# A Heterogeneous Multi-Agent Framework for Financial Event Detection and Cross-Market Signal Fusion in Indian Financial Markets

**Market Events** is the software that implements this framework: a live research desk for NSE
companies at **https://final-yr-proj.vercel.app**.

It answers one question: *what could be known at a chosen moment?* Language models only *read* the
news. They decide whether an item matters and extract what happened, quoting the source word for word.
Ordinary Python then checks that evidence against prices that were actually available at the cutoff,
including a reviewed commodity link such as crude oil → paint makers and airlines. It produces a
signed, explainable evidence score, or abstains when evidence is missing. Four staged agents then
screen and rank the companies, and every step is saved so it can be inspected.

> **Research tool, not advice.** All data on the site is real: Upstox NSE prices and news, MCX crude,
> Sarvam model analyses, and a Neon Postgres ledger. Nothing places orders. Our NSE benchmark found
> no edge over the Nifty 50 after costs (see [Research result](#research-result)).

## The live site

- **Invest** asks *What could be known at HH:MM IST?* Pick an **Evidence cutoff (IST)** and click
  **Run screen**. Four stages run in order (**Evidence**, **Market data**, **Global policy** and
  **Ranking**). They produce a **Shortlist** and an **Outside the shortlist** group, with every
  company's **Screening rules** shown, including the 30-day news-age check. **Inspect this pipeline**
  opens the quoted source, model call records and market inputs. The **Five-session price outlook**
  compares a simple estimate with a flat 0% baseline.
- **News** shows world headlines that could reach NSE stocks, filtered by the sectors you follow.
- **Analyse** and **Evidence** show every saved live analysis, its verdict and its audit trail.
- The **Data freshness** banner shows **Data as of …**. A scheduled job refreshes prices, news and
  analyses once a day after NSE close (scheduled for 16:30 IST). The public site is read-only: it has
  no import, analysis or sync buttons.

See the [user guide](docs/USER_GUIDE.md) for every screen.

## How it works

1. **Schedule:** a Vercel cron job calls the protected refresh route each evening. A Postgres lock
   stops overlapping runs.
2. **Ingest:** recent NSE daily bars for the companies and the Nifty 50, the near-month MCX crude
   future, and Upstox news. Each record keeps *when it happened* and *when we first had it*.
3. **Filter and extract:** a Sarvam model in the filter role decides relevance. A Sarvam model in the
   extraction role returns a structured event with verbatim quotes. Python rejects anything not found
   word for word in the source.
4. **Confirm:** Python resolves the company, applies a reviewed commodity-exposure rule, and computes
   the stock's move against the Nifty 50 (plus the crude move), using only data available at the
   cutoff.
5. **Fuse:** a fixed, versioned rule combines the evidence into a score from −1 to +1 with a coverage
   figure, or abstains. The score is evidence strength, not a probability.
6. **Screen and rank:** four staged agents share one cutoff and report what they did. Rules require a
   positive score, enough coverage, RSI ≤ 70 and news no older than 30 days.
7. **Record and read:** runs, model calls and assessments are saved immutably in Postgres. The site
   reads them through read-only transactions.

The [system design](docs/SYSTEM_DESIGN.md) covers each stage's idempotency, failure handling and the
post-1 Dec plan.

## Research result

[`docs/research/nse-benchmark/README.md`](docs/research/nse-benchmark/README.md) replays the desk on
NSE data from 4 Jan 2021 to 26 Oct 2026. It uses five configured equities and 100 timestamped NSE
earnings filings, charges 50 bps per round trip, and matches Nifty 50 dates.

| Rule | Trades | Net excess per trade vs Nifty 50 |
| --- | ---: | ---: |
| Top event rank | 250 | −0.57 pp |
| Top rank + price cross-check | 70 | −0.88 pp |
| Top event rank, 30-day age cap | 97 | −1.02 pp |
| Cross-check, 30-day age cap | 25 | −1.01 pp |

Neither rule beat the index after costs, and the age cap made both worse. The cap was added after the
first results, so it is a same-sample sensitivity check. This is a sound test that found no edge:
point-in-time inputs, costs charged, matched benchmark dates, and reported uncertainty. Live LLM
extraction is not part of that test, because exchange labels supplied the event type.

## Run it locally

Tested on Windows with Python 3.10 and Node.js. Run from the repository root.

```powershell
# one-time setup
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.lock
.\.venv\Scripts\python.exe -m pip install --no-deps -e ".[web,dev]"
npm.cmd --prefix web install

# website (Next.js on :3000) plus the Python API (:8000)
npm.cmd run dev
```

Put `UPSTOX_ANALYTICS_TOKEN` and `SARVAM_API_KEY` in `.env` yourself. Add `DATABASE_URL` to read the
same Neon ledger as the live site. Without it, a local SQLite file is used. The local site is not
read-only: **Settings › Connections › Refresh selected recent evidence** fetches data, and **Analyse**
can run new analyses. See [the real-data setup guide](docs/LIVE_SETUP.md).

```powershell
.\.venv\Scripts\python.exe -m market_events readiness   # offline configuration check
.\.venv\Scripts\python.exe -m pytest -q                 # test suite (synthetic fixtures live only in tests/)
```

## Project structure

```text
.
├── src/market_events/        Python research engine (all calculations live here)
│   ├── pipeline.py           analyses one article at a cutoff and saves every result
│   ├── agents/               one file per agent: filter, extraction, evidence, market data, policy, ranking
│   ├── workflows/            runs the four ranking agents with one cutoff
│   ├── live_data.py          Upstox adapter: instrument masters, daily bars, MCX crude, news
│   ├── model_client.py       model calls: schema checks, budgets, retries, call records
│   ├── exposure.py           company resolution and reviewed commodity-exposure rules
│   ├── market_features.py    cutoff-safe returns, benchmark excess return, volume ratio
│   ├── technicals.py         RSI and other indicators (context and screening)
│   ├── fusion.py             deterministic evidence score, coverage and abstention
│   ├── screener.py           screening rules, including the 30-day event-age check
│   ├── price_outlook.py      five-session median-return estimate against a flat baseline
│   ├── outcomes.py           later next-open → fifth-close outcomes, stored separately
│   ├── storage.py, postgres.py   append-only ledger (SQLite locally, Postgres on Vercel)
│   ├── api.py                FastAPI service, including the scheduled refresh route
│   └── __main__.py           command-line interface (python -m market_events)
├── web/                      Next.js site (UI only; proxies to the Python API)
├── vercel.json, vercel_app.py   Vercel services, cron schedule and API entry point
├── configs/                  live universe, exposure rules, fusion rules, screener rules
├── prompts/                  versioned model instructions (filter, extract, explain)
├── tests/                    pytest suite and its synthetic fixtures (tests/fixtures/)
└── docs/                     documentation (start at docs/README.md)
```

Older modules for the paper portfolio and strategy lab (`paper_portfolio.py`, `strategy_lab.py` and
related files) remain for the command line and tests. The website does not expose them.

## Honest limits

- Only 5 to 6 companies. Five are configured in `configs/live_universe.json` (Asian Paints, Berger
  Paints, Pidilite, IndiGo, Reliance). TCS appears from a holdings record saved earlier in the live
  database.
- Only three event families are scored (earnings, order announcements, commodity supply disruptions),
  so many live analyses abstain.
- The live crude exposure rules come from secondary press sources and are pending human review. The
  fusion weights are not calibrated.
- There is no labelled real-data evaluation of extraction. Parametric look-ahead from model training
  data is untested.
- No exchange calendar or corporate-action adjustment. Later outcomes are not yet computed on the live
  site.
- The NSE benchmark found no edge after costs.

## Further reading

- [Documentation index](docs/README.md)
- [User guide](docs/USER_GUIDE.md) and [system design](docs/SYSTEM_DESIGN.md)
- [System architecture](docs/SYSTEM_ARCHITECTURE.md) and [code map](docs/CODEBASE_GUIDE.md)
- [Presentation pack](docs/presentation/SLIDES.md), [demo script](docs/presentation/DEMO_SCRIPT.md),
  [viva answers](docs/presentation/VIVA_QA.md) and [demo and viva notes](docs/DEMO_AND_VIVA.md)
- Third-party code and licences: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
