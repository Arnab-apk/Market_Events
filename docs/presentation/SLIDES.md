# Slides: A Heterogeneous Multi-Agent Framework for Financial Event Detection and Cross-Market Signal Fusion in Indian Financial Markets

Final-year project presentation, 1 December 2026. The software is called **Market Events** and runs
at **https://final-yr-proj.vercel.app**.

13 slides, about 12 minutes before the live demo (`DEMO_SCRIPT.md`) and the viva (`VIVA_QA.md`). The
site shows only live NSE data, so no slide quotes a live count. Read live figures on the site during
the demo. The only fixed result numbers come from the archived benchmark in
`docs/research/nse-benchmark/README.md`. Literature comes from `docs/research/RESEARCH_BRIEF.md`,
entries marked [V]. Industry cost shares are [S] secondary press sources and are labelled as such.

---

## Slide 1: Title

**A Heterogeneous Multi-Agent Framework for Financial Event Detection and Cross-Market Signal Fusion in Indian Financial Markets**

*Implemented as **Market Events**, a live, auditable research desk for NSE equities*

- Staged agents: language-model filter and extraction agents, then deterministic market, policy and ranking stages
- Turns live Upstox news plus NSE equity and MCX crude prices into source-grounded evidence scores. Models interpret; Python decides.
- Look-ahead-safe by construction. Every decision is saved and can be inspected.
- Hosted on Vercel: Next.js site, Python API, Neon Postgres, refreshed daily after NSE close

**Speaker notes:** Say the title once, then "implemented as Market Events". One-line framing: "Given a
moment in time, what did the evidence that was actually available then say, and can we prove it
later?" Say early that it is a research tool, not a trading bot. It places no orders.

---

## Slide 2: Problem and research questions

- News is unstructured, repeated and revised. "Ask an LLM if it's bullish" is neither reproducible nor auditable, and it can leak hindsight.
- RQ1: Can the model's role be limited to *interpretation*, with every numeric decision deterministic?
- RQ2: Can the system make it structurally impossible to use information unavailable at the cutoff?
- RQ3: Does an evidence ranking built this way beat a simple benchmark after costs?
- RQ4: Can the whole pipeline run live and unattended, while staying auditable?

**Speaker notes:** RQ1 and RQ2 are answered by construction and by tests. RQ4 is answered by the live
site and its daily refresh. RQ3 is answered by the NSE benchmark, and the answer is no (slide 11). Say
that now, so the examiners know we are not overclaiming.

---

## Slide 3: Synopsis to implementation

| Delivered | Changed (and why) | Future work |
| --- | --- | --- |
| Catalyst-to-confirmation pipeline: news event → market confirmation → fused evidence | "Confidence" → **evidence coverage + abstention**: we have no labels to calibrate a probability | Durable job queue and more frequent refreshes (`docs/SYSTEM_DESIGN.md`) |
| SLM-role filter + LLM-role extraction, three routing policies | Recommendations → **screened research shortlist** with every rule check shown | A genuinely small filter model |
| Reviewed commodity exposure (MCX crude) | Sentiment → **structured, quote-checked extraction** | Real-data extraction labels (precision, recall) |
| Four staged ranking agents with per-stage reports | Kite → **Upstox** (free read-only token); Ollama → **Sarvam** hosted models | Event study with CAR and BMP tests |
| Point-in-time cutoffs on every input | LangGraph → **fixed orchestrator** that replays exactly | Parametric look-ahead test |
| Live hosted pipeline: Vercel, Neon Postgres, daily refresh | Synthetic demo and strategy lab → **removed from the site**, kept only as test fixtures | More companies and event families |

**Speaker notes:** Every change trades breadth for auditability. If asked why the scope changed, use
VIVA_QA question 4.

---

## Slide 4: Why cross-market evidence? Commodity exposure

- An oil supply shock reaches firms the article never names: input costs for paint makers, fuel costs for airlines
- Paints: crude-linked inputs (solvents, resins, emulsions) are roughly **30–50% of raw-material costs** *(secondary press sources)*
- Airlines: aviation turbine fuel is roughly **35–40% of Indian airline operating costs** *(secondary press sources)*
- The sign is not universal. **Reliance** (refining and upstream) can gain or lose from a crude move.
- So exposure is a **reviewed, versioned, cutoff-dated rule**, not a learned black box

**Speaker notes:** Sources are in `RESEARCH_BRIEF.md` §1.5, all marked [S]. Present the figures as
"roughly, per press commentary". The live rules are in `configs/live_exposure_rules.json`: Asian
Paints, Berger Paints and IndiGo at −1 on `LIVE:MCX:CRUDEOIL`, labelled pending review by the team,
with `known_at` 21 Nov 2026. Reliance and Pidilite were reviewed without a rule, so their crude cases
abstain. That is correct behaviour.

---

## Slide 5: Related work and novelty

- **LLMs in finance:** FinBERT (Araci 2019), BloombergGPT (Wu et al. 2023), FinGPT (Yang et al. 2023), the FinBen benchmark (Xie et al. 2024). Most work asks the model for sentiment or direction (e.g. Lopez-Lira & Tang).
- **Event-driven lineage:** Ding et al. (IJCAI 2015), and Trade the Event / EDT (Zhou et al., Findings of ACL 2021). JSON span extraction: Choi & Park (2025).
- **Cascades and routing:** FrugalGPT (Chen et al. 2023), RouteLLM (Ong et al., ICLR 2025), unified routing and cascading (Dekoninck et al., ICML 2025). *Our gate is a deterministic quote check, not a learned scorer.*
- **Look-ahead and methodology:** Glasserman & Lin (2023), chronologically consistent LLMs (He et al. 2025), event studies (MacKinlay 1997; Brown & Warner 1985), backtest overfitting (Bailey & López de Prado 2014)
- **Novelty, to our knowledge and based on a limited search:** models confined to grounded extraction; deterministic fusion of the benchmark-relative reaction with a reviewed, cutoff-dated commodity channel; abstention on missing evidence; an append-only ledger behind a live, read-only research site

**Speaker notes:** All entries are [V] in `RESEARCH_BRIEF.md` §1. Summaries come from abstracts.
Never say "first" or "novel" without "to our knowledge".

---

## Slide 6: System architecture (live)

```text
Vercel cron 16:30 IST ──Bearer CRON_SECRET──▶ /api/cron/live-refresh
                                                 │  Postgres lock (no overlap)
   Upstox: NSE bars, Nifty 50, MCX crude, news ◀─┤
   Sarvam: filter + extraction                 ◀─┤
                                                 ▼
                                Neon Postgres ledger (append-only)
                                                 ▲ read-only transactions
Visitor ─▶ Next.js site ─▶ /api/research proxy ─▶ FastAPI (Python engine)
           (reads and screens only; writes refused on the public site)
```

- One Vercel project with two services: `web` (Next.js) and `api` (FastAPI), from `vercel.json`
- The scheduled refresh is the only writer. The public proxy refuses imports, analyses and syncs.
- Saved records are immutable: database triggers reject updates and deletes
- `GET /api/research/status` reports the newest bar per instrument and the latest refresh; the site shows it as **Data as of …**

**Speaker notes:** The proxy is `web/app/api/research/[...path]/route.ts`. On Vercel it allows reads
plus the two compute-only calls, `investment/screen` and `price-outlook`, and answers every other write
with "The public Research Desk is read-only." The cron route rejects any request without the secret.
Vercel Hobby runs a daily cron anywhere within its scheduled hour, so the refresh lands between 16:30
and 17:29 IST.

---

## Slide 7: Models interpret, Python decides

- Models do two bounded tasks: **filter** (relevance) and **extract** (event type, company, amounts, verbatim quotes)
- Every answer is schema-validated. Quotes must appear word for word in the source, and amounts must match value, unit and scale.
- Python resolves the company from reviewed aliases. A disagreeing model guess is discarded.
- The score, coverage, label and abstention are computed in `fusion.py`. **No model ever outputs a score.**
- Live models: Sarvam `sarvam-105b-conversations` (filter role) and `sarvam-105b` (extraction role), temperature 0

**Speaker notes:** `agents/event_agent.extract_event` marks any quote not in the article, or any amount
whose number, unit or scale isn't in its quote, as `unsupported`. Fusion then abstains. In
`filter_agent.filter_article`, an "irrelevant" verdict without a supporting quote becomes "uncertain"
and goes on to extraction. Both live roles are 105B-class models, so the system cannot show an SLM cost
saving live.

---

## Slide 8: Look-ahead-safe cutoffs

- Four timestamps: article `published_at` and `first_seen_at`, observation `timestamp` and `available_at`
- Evidence is eligible only if **both** of its times are at or before the cutoff
- Exposure rules also need `effective_at` and `known_at` at or before the cutoff
- Provider downloads record their real fetch time, so history downloaded today cannot backfill a past cutoff
- Stale inputs (more than 4 calendar days old) are flagged and gated out. News older than 30 days fails the screen.

| Kind of look-ahead | Status |
| --- | --- |
| Data availability | **Handled:** two times on every record |
| Revisions | **Handled:** append-only ledger, conflicts reported, frozen config hashed into each request |
| Parametric model knowledge | **Not tested.** Limited because the model only extracts. Planned: entity-anonymisation ablation |

**Speaker notes:** On the desk, the cutoff is the **Evidence cutoff (IST)** field, and the hero heading
repeats it. A future cutoff is refused. With real news, parametric knowledge is a real risk, because
the models may have seen later coverage in training. Say "mitigated, not measured".

---

## Slide 9: Fusion scoring (deterministic, versioned)

- E = clip(excess_return / 0.02, −1, 1). C = clip(commodity_return × exposure_direction / 0.03, −1, 1).
- Commodity disruption: score = 0.6·E + 0.4·C. Earnings and orders use equity only.
- Label: ≥ +0.15 positive, ≤ −0.15 negative, otherwise neutral or mixed. Coverage = available weight / configured weight, minimum 60%.
- Missing mandatory evidence → **abstain**, even when a partial score exists. Opposite signs → explicit conflict.
- Score = evidence strength, **not a probability**

**Speaker notes:** The rules are frozen in `configs/fusion_rules.json` (`fusion-v1`), whose provenance
reads "Frozen conceptual demonstration policy, not calibrated probabilities". Only three event families
are scored: earnings, order announcements and commodity supply disruptions. Other live news abstains
with "Unsupported event family". Show one real case in the demo instead of a worked example here.

---

## Slide 10: The screen, the ranking agents and the price outlook

- Four staged agents, one cutoff: **Evidence → Market data → Global policy → Ranking**, each with a summary, counts and timing
- Screening rules (`screener-v2`): evidence score ≥ 0.15, coverage ≥ 60%, direction positive, 14-session RSI ≤ 70, **event age ≤ 30 days**
- Every excluded company shows which rule failed and why, including abstention reasons
- Optional global policy step: Fed and ECB rate changes, eligible for four days, as an experimental adjustment
- Price outlook: median of past five-session returns, judged against a flat 0% estimate on past windows

**Speaker notes:** The workflow is `workflows/investment.py`, with one agent per file in `agents/`.
These are staged functions with reports, not autonomous services. The event-age check fails closed
when the source article is missing or was not available at the analysis cutoff. The price outlook
withholds an estimate without at least four training and four test windows. The cross-check needs a
shortlist place, a positive estimate and lower historical error than the flat baseline.

---

## Slide 11: Does it beat the market? The NSE benchmark

Replay from 4 Jan 2021 to 26 Oct 2026: five configured equities, 100 timestamped NSE earnings filings,
50 bps round-trip costs, Nifty 50 on matched dates (`docs/research/nse-benchmark/README.md`).

| Rule | Trades | Net excess per trade | 95% interval |
| --- | ---: | ---: | ---: |
| Top event rank | 250 | −0.57 pp | −0.98 to −0.17 pp |
| Top rank + price cross-check | 70 | −0.88 pp | −1.60 to −0.16 pp |
| Top event rank, 30-day age cap | 97 | −1.02 pp | −1.74 to −0.35 pp |
| Cross-check, 30-day age cap | 25 | −1.01 pp | −2.48 to +0.57 pp |

- **No edge over the Nifty 50 after costs.** The age rule made it worse.
- Against an equal-weight basket of the same five stocks, top rank was about flat (+0.02 pp)

**Speaker notes:** Frame this as a sound test that found no edge. The test used point-in-time inputs,
charged costs, matched benchmark dates, used block-bootstrap intervals, and was kept although it was
negative. The age cap was added after seeing the uncapped results, so it is a same-sample sensitivity
check. Exchange labels supplied the event type, so live LLM extraction is not part of this test. Most
of the gap against the Nifty comes from these five stocks lagging the index.

---

## Slide 12: Limits, stated honestly

- Only 5 to 6 companies: five configured plus TCS from a holdings record saved earlier in the live database
- Many abstentions: only three event families are scored, and headline-plus-summary text often fails the quote check
- Commodity exposure rules are pending human review. Fusion weights are uncalibrated.
- No labelled real-data evaluation of extraction. Parametric look-ahead is untested.
- No exchange calendar or corporate-action adjustment. Later outcomes are not yet computed on the live site.

**Speaker notes:** Software checks at merge (`docs/REVAMP_PLAN.md`, Status): Python 749 passed and 4
skipped, Ruff clean, TypeScript and ESLint clean, 50 web unit tests, a production build, and the
Playwright specs, including the public read-only spec.

---

## Slide 13: What changes after 1 December

- A Postgres work queue: every new article is queued and retried with leases and backoff
- More frequent refresh ticks with Vercel Schedules, once path targets are confirmed on Hobby
- A slimmer read path (`run_index`, saved `screen_results`) to stay under Vercel's 4.5 MB response limit
- A read-only database role for public reads, and daily later-outcome computation
- Research: a genuinely small filter model, more event families, labelled real extraction data

**Closing line:** "The project's claim is not that it predicts markets. Its claim is that every
conclusion it produces can be traced, re-run, and shown to have used only what was known at the time.
Our own test found no trading edge, and we report that."

**Speaker notes:** The full plan, with acceptance checks, is in `docs/SYSTEM_DESIGN.md` §6. Then hand
over to the live demo.
