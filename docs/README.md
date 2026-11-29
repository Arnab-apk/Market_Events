# Documentation index

Documentation for *A Heterogeneous Multi-Agent Framework for Financial Event Detection and Cross-Market
Signal Fusion in Indian Financial Markets*, implemented as **Market Events**. It is a live, read-only
research desk for NSE companies at https://final-yr-proj.vercel.app. Data comes from Upstox prices and
news, MCX crude and Sarvam analyses, saved in Neon Postgres on Vercel, and refreshed by a daily cron at
16:30 IST. There is no demo or replay mode on the site. Synthetic fixtures live only in `tests/`.

New here? Read the [project README](../README.md), then the first two rows below.

## Start here

| Document | What it is for |
| --- | --- |
| [USER_GUIDE.md](USER_GUIDE.md) | How to use the live site screen by screen, read a result, run it locally and troubleshoot |
| [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md) | The live pipeline end to end: requirements and limits, stages, orchestration, data model, security, gap analysis and the post-1 Dec plan |
| [CODEBASE_GUIDE.md](CODEBASE_GUIDE.md) | Code map: which module to read first and where each calculation lives |
| [LIVE_SETUP.md](LIVE_SETUP.md) | Credentials, Vercel production variables, the daily cron and `CRON_SECRET`, and local real-data runs |
| [RESEARCH_DESK_DESIGN.md](RESEARCH_DESK_DESIGN.md) | Website design notes and the source file for each agent |
| [Diagnostics](../diagnostics/README.md) | Troubleshooting runbook, read-only checks, release evidence and historical reports |

## Design

| Document | What it is for |
| --- | --- |
| [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md) | Current hosted design (see above) |
| [presentation/ARCHITECTURE_DIAGRAM.md](presentation/ARCHITECTURE_DIAGRAM.md) | Live architecture diagram: Vercel services, cron, read-only proxy, Neon Postgres |
| [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) | Engine internals: analysis flow, model routing, fusion, time rules and persistence (a 26 Oct 2026 snapshot from before the hosted site) |
| [DECISIONS.md](DECISIONS.md) | Why key design choices were made |
| [BUILD_CONTRACT.md](BUILD_CONTRACT.md) | Shared interfaces, signatures and CLI spellings that the code must keep |
| [REVAMP_PLAN.md](REVAMP_PLAN.md) | The 29 Nov 2026 revamp: goals, file ownership, verification status |
| [PRODUCT_ROADMAP.md](PRODUCT_ROADMAP.md) | Longer-term product ideas and what they would need |
| [EXTENSION_INTEGRATION_IDEAS.md](EXTENSION_INTEGRATION_IDEAS.md) | Reviewed future extension options, kept separate from shipped functionality |

## Data, models and research

| Document | What it is for |
| --- | --- |
| [research/nse-benchmark/README.md](research/nse-benchmark/README.md) | NSE benchmark replay, 2021–2026: no edge over the Nifty 50 after costs, with and without the 30-day age rule |
| [DATA_DICTIONARY.md](DATA_DICTIONARY.md) | Meaning, units and time conventions of every stored record |
| [MODEL_AND_PROMPT_NOTES.md](MODEL_AND_PROMPT_NOTES.md) | The three execution policies, prompt versions and recorded model pilots |
| [EXPERIMENTS.md](EXPERIMENTS.md) | What the comparison tools measure, and what they do **not** show |
| [research/RESEARCH_BRIEF.md](research/RESEARCH_BRIEF.md) | Related work (with verification marks), novelty statement, gap analysis and future work |

## Presentation (1 December 2026)

| Document | What it is for |
| --- | --- |
| [presentation/SLIDES.md](presentation/SLIDES.md) | 13 slides with speaker notes |
| [presentation/DEMO_SCRIPT.md](presentation/DEMO_SCRIPT.md) | Timed 7-minute live demo with exact labels, a before-you-present checklist and fallbacks |
| [presentation/VIVA_QA.md](presentation/VIVA_QA.md) | 25 likely examiner questions with answers grounded in the code |
| [DEMO_AND_VIVA.md](DEMO_AND_VIVA.md) | Presentation pack index, outcome definition and the look-ahead answer |

## Process and history

These describe earlier stages and may not match the current site.

| Document | What it is for |
| --- | --- |
| [PRESENTATION_PLAN.md](PRESENTATION_PLAN.md) | Earlier presentation-readiness plan and agent ownership |
| [AGENT_WORKFLOW.md](AGENT_WORKFLOW.md) | How the development agents (Herdr tabs) divided the work |
| [MENTOR_SHOWCASE.md](MENTOR_SHOWCASE.md) | Historical paper-portfolio and Sarvam evidence showcase |
| [TRADING_EXTENSION_CONTRACT.md](TRADING_EXTENSION_CONTRACT.md) | Contract for the former strategy lab (no longer on the site) |
| [IMPLEMENTATION_LOG.md](../diagnostics/history/IMPLEMENTATION_LOG.md) | Dated record of what was built and how it was verified |
| [WEBSITE_VERIFICATION.md](../diagnostics/history/WEBSITE_VERIFICATION.md) | Browser and build checks for the Next.js dashboard |
| [archive/](archive/) | Earlier user guide and planning documents |
