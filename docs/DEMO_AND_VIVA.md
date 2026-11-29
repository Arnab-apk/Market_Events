# Demo and viva

Project: *A Heterogeneous Multi-Agent Framework for Financial Event Detection and Cross-Market Signal
Fusion in Indian Financial Markets*, implemented as **Market Events**.

## Presentation pack (1 December 2026)

The presentation uses the public site at **https://final-yr-proj.vercel.app**. It shows only live NSE
data: Upstox prices and news, Sarvam analyses, and a Neon Postgres ledger. The data refreshes once a day
after NSE close (scheduled for 16:30 IST). Visitors can only read the site.

- [Slides](presentation/SLIDES.md): 13 slides, about 12 minutes
- [Timed demo script](presentation/DEMO_SCRIPT.md): about 7 minutes, with its **Before you present**
  checklist and fallbacks
- [Viva answers](presentation/VIVA_QA.md): 25 questions
- [System design and post-1 Dec plan](SYSTEM_DESIGN.md)
- [NSE benchmark result](research/nse-benchmark/README.md)

## Before you present (short version)

1. https://final-yr-proj.vercel.app loads, and the hero reads **What could be known at HH:MM IST?**
2. https://final-yr-proj.vercel.app/api/research/status returns JSON with recent `latest_bars`. The
   **Data freshness** banner shows **Data as of …**. It turns amber, with **More than 26 hours old**,
   before the evening refresh on a Monday. That is expected.
3. **Run screen** fills in the four stages: **Evidence**, **Market data**, **Global policy** and
   **Ranking**.
4. The fallback screenshots are in `web/tests/screenshots/revamp/`. They show the Invest view from the
   test fixture, so don't quote their numbers.
5. If the API is down, run locally with `npm.cmd run dev -- --stage` and the local `.env`. See the full
   checklist in the demo script.

## The demo in one paragraph

Ask the hero question at a chosen **Evidence cutoff (IST)**. Show the four agent stages and their
reports under **Pipeline inspector › Multi-agent ranking**. Read the **Shortlist** and **Outside the
shortlist** groups, and open a company's **Screening rules** to show why it was excluded, including the
**event age days ≤ 30** check and any **abstained:** reason. Use **Inspect this pipeline** to show the
quoted source, the model call records and the market inputs. Compare the **Five-session price outlook**
with the flat baseline. Show **News** and the **Data as of …** banner. Close with the NSE benchmark:
no edge over the Nifty 50 after costs, and the 30-day age rule made it worse. It is a sound test that
found no edge.

## Outcome definition (if asked)

The later outcome measures post-cutoff drift. It runs from the first session whose 09:15 IST open is
after the cutoff to the fifth observed session's close, net of 10 bps round-trip costs, compared with
the benchmark over the same dates (`outcomes.evaluate_outcome`). The evidence score instead uses the
reaction already visible at the cutoff (`market_features.py`), so the two are not circular. Outcomes
are not yet computed on the live site. Daily outcome computation is in the post-1 Dec plan
(`SYSTEM_DESIGN.md` §6).

## Three kinds of look-ahead (if asked)

1. **Data availability:** handled. Articles need `published_at` and `first_seen_at` at or before the
   cutoff, observations need `timestamp` and `available_at`, and exposure rules need `effective_at` and
   `known_at`. Provider downloads record their real fetch time.
2. **Revisions:** handled. The ledger is append-only (database triggers), changed price bars are
   reported as conflicts, and requests are hashed over a frozen configuration snapshot.
3. **Parametric model knowledge:** not tested. It is limited because the model only extracts and never
   outputs a direction or score. On real news, pretrained knowledge could still bias relevance or
   event-type decisions. The planned test is an entity-anonymisation ablation (Glasserman & Lin 2023).
