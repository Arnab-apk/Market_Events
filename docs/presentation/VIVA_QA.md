# Viva: likely examiner questions with grounded answers

Project: *A Heterogeneous Multi-Agent Framework for Financial Event Detection and Cross-Market Signal
Fusion in Indian Financial Markets*. Implementation: **Market Events**.

These answers describe the live site after the revamp merge (29 Nov 2026). They cite files and
function names, because line numbers move. Live counts change daily. When a question needs one, read
it on the site (the place is named in the answer) rather than quoting a remembered figure.

## A. Framing

**1. In one sentence, what does the system do?**
At a cutoff you choose, it ranks a small set of NSE companies by evidence that was actually available
then. That evidence is news read by language models plus market prices, combined by a fixed rule. It
shows every step behind each rank.

**2. Why do you call it multi-agent?**
The ranking runs four staged agents in a fixed order with one shared cutoff: the Evidence agent, the
Market data agent, the Global policy agent and the Ranking agent (`workflows/investment.py`,
`agents/`). Each returns a per-stage report with a summary, counts and elapsed time, and the site
shows these under **Pipeline inspector › Multi-agent ranking**. Behind the Evidence agent, each saved
assessment came from its own heterogeneous agents: an SLM-role filter agent, an LLM-role event agent
(`agents/filter_agent.py`, `agents/event_agent.py`), and deterministic exposure, market-feature and
fusion steps. They are **not** autonomous services. They do not set goals, negotiate or loop. That is
deliberate: a fixed order with one cutoff is what makes each screen replayable and auditable.
"Heterogeneous" means mixing model roles with deterministic code.

**3. Is this a trading system? Is the score advice?**
No. Nothing places orders, and the Upstox token is a read-only Analytics Token. The score is a signed
evidence strength from −1 to +1 under frozen rules, not a forecast, probability or recommendation. The
desk says "Scores measure historical evidence from −1 to +1. Future returns and the probability of a
gain require separate validation." The verdict card says "The score measures evidence strength. It is
not a probability or a forecast." Our own benchmark found no edge after costs (question 20), so
treating the score as advice would be wrong on our own evidence.

**4. Why did the scope change from the synopsis?**
Each change chose auditability over breadth. Confidence became evidence coverage plus abstention,
because we have no labels to calibrate a probability. Ranked recommendations became a screened research
shortlist with every rule check visible. Sentiment became structured event extraction, because grounded
quotes can be checked and a polarity score can't. Kite became Upstox, for a free read-only token.
LangGraph became a fixed orchestrator that replays exactly. Added beyond the synopsis: point-in-time
cutoffs on every input, a 30-day news-age rule, and a hosted daily pipeline on Vercel with Neon
Postgres. Removed from the website: the synthetic demo and the strategy lab, so a visitor sees only live
data. Synthetic fixtures now live only in `tests/`.

## B. Look-ahead safety

**5. How do you stop the system using information from the future?**
Every input has two times. An article has `published_at` and `first_seen_at`, an observation has
`timestamp` and `available_at`, and an exposure rule has `effective_at` and `known_at`. Evidence counts
only if both are at or before the cutoff (`pipeline.analyse_article`, `market_features.py`,
`exposure.find_exposure`). Provider downloads record the real fetch time as availability
(`live_data.sync_live`), so a bar fetched today can never support yesterday's decision. On the desk,
the cutoff applies to every agent in the screen.

**6. Why both `published_at` and `first_seen_at`?**
Publication time says when the source existed. First-seen time says when our system had it. A provider
can return an article days after it was published. Using only the publication time would let a screen
"know" news before we had it.

**7. What kinds of look-ahead are there, and which have you handled?**
(1) *Data availability:* handled by the two-time rule everywhere. (2) *Revisions:* handled. The ledger
is append-only (Postgres and SQLite triggers raise "Saved records are immutable"), a changed price bar
is reported as a conflict instead of overwriting the first saved version, and analysis requests are
hashed over a frozen configuration snapshot. (3) *Parametric knowledge:* **not tested**. The Sarvam
models may have seen later news in training. This is limited because the model only extracts and never
outputs a direction or score, but on real news it could still bias relevance or event-type decisions.
The planned test is an entity-anonymisation ablation (Glasserman & Lin 2023).

**8. What happens with stale or missing data?**
If a price feature's latest bar is more than four calendar days before the cutoff, it is marked stale
and treated as missing (`market_features.py`, `fusion.py`). A missing mandatory input forces
abstention, with the reasons listed. The inspector shows **Missing features** and **Stale features**
under **Market inputs**.

**9. What is the 30-day news-age rule, and why add it?**
The screen fails any candidate whose source article was published more than 30 days before the screen
cutoff (`max_event_age_days` in `configs/screener_rules.json`, `screener._event_age_check`). It also
fails closed when the source article is missing, or was not available at the analysis cutoff. The desk
shows it as **event age days ≤ 30**. It stops the desk ranking stale news as if it were fresh. In the
benchmark, the uncapped rule's median event age was 59 days. The cap removed every old selection but
made net excess worse (question 20), and we report that.

## C. Models and scoring

**10. Where does the language model stop and Python start?**
The model does two bounded tasks through `ModelClient.ask`: relevance filtering and structured
extraction. Each answer is validated against a Pydantic schema, and Sarvam receives a strict JSON
schema. Python then checks that every quoted passage appears word for word in the article, and that each
amount's value, unit and scale appear in its quote (`agents/event_agent.extract_event`). Python also
resolves the company from reviewed aliases, applies the exposure rule, computes market features and
computes the score (`fusion.assess_evidence`). No model output becomes a number in the score.

**11. Which models run on the live site?**
Sarvam's hosted models through its OpenAI-compatible API: `sarvam-105b-conversations` in the SLM
(filter) role and `sarvam-105b` in the LLM (extraction) role (`config.SARVAM_MODELS`). Requests use
temperature 0. The inspector's **Model call records** show provider, model, latency and tokens for each
call. Both roles use 105B-class models, so the live system does not show the cost saving a genuinely
small filter model would give. Testing a smaller filter model is future work.

**12. Walk me through the score.**
E = clip(excess_return / 0.02, −1, 1), where excess return is the stock's move minus the Nifty 50's
over the same sessions. For commodity disruptions, C = clip(commodity_return × exposure_direction /
0.03, −1, 1), and the score = 0.6·E + 0.4·C over the available components. Earnings and order
announcements use E alone. Coverage = available weight / configured weight, with a 60% minimum. A score
of +0.15 or more is positive, −0.15 or less is negative, and anything between is neutral or mixed.
Opposite signs are flagged as a conflict (`configs/fusion_rules.json`, version `fusion-v1`).

**13. Are those weights calibrated?**
No. The config's provenance says "Frozen conceptual demonstration policy, not calibrated
probabilities". Fitting them needs labelled real outcomes and a time-ordered split.

**14. Why abstain instead of returning a partial score?**
A partial score can look confident while a mandatory input is missing. If the event type is
unsupported, the quote check failed, the company is unresolved, a required price is missing or stale,
or coverage is under 60%, the direction is `abstain` and the reasons are listed. On the desk, the
reasons appear as a failed **abstained:** rule and under **Evidence limitations**.

**15. Why do so many live runs abstain?**
Fusion scores only three event families: earnings, order announcements and commodity supply
disruptions. Most Upstox headlines are other kinds of news, and short headline-plus-summary text often
fails the word-for-word quote check. Read the current share on **Evidence › Compare methods**: each
method's tile shows runs and abstentions. Abstaining is the intended behaviour when evidence doesn't fit.

**16. Where does the crude-oil exposure come from?**
From `configs/live_exposure_rules.json`: Asian Paints, Berger Paints and IndiGo have direction −1 on
`LIVE:MCX:CRUDEOIL`, because crude-linked inputs and jet fuel are costs. The sources are secondary press
articles, marked [S], and each rule is labelled pending review by the project team. Their `known_at` is
21 Nov 2026, so they cannot support an earlier cutoff. Reliance (refining can gain or lose) and
Pidilite (no source yet) were reviewed without a rule, so their crude-event analyses abstain. The rules
still need human review before they can be called validated.

**17. What stops runaway model cost?**
Per-analysis budgets in `config.Settings`: at most 4 requests, a conservative 24,000-unit admission
estimate, at most 2 attempts per task, and a timeout. Exceeding a budget saves the run as `partial`.
On the public site, visitors cannot start analyses: the proxy refuses writes with "The public Research
Desk is read-only." (`web/app/api/research/[...path]/route.ts`). Only the scheduled refresh calls the
models, and it analyses a small number of new articles each day.

## D. Live system

**18. How does data get onto the site?**
A Vercel cron job calls `GET /api/cron/live-refresh` daily at 11:00 UTC (16:30 IST). Vercel Hobby
fires crons anywhere within that hour. The route checks `Authorization: Bearer <CRON_SECRET>`. It takes
a Postgres lock so runs cannot overlap, fetches recent Upstox bars, MCX crude and news, and analyses new
articles with Sarvam. Everything is saved to Neon Postgres. The public pages then read the ledger
through read-only transactions. The **Data freshness** banner reads `GET /api/research/status`.

**19. What does the price outlook do, and is it any good?**
It estimates the next five-session move as the median of up to 12 past non-overlapping five-session
returns (`price_outlook.py`, `median-return-v1`). It tests itself on past windows using only prices
known at each test's cutoff, and compares its mean absolute error with a flat 0% estimate. The table
says **Lower historical error** or **No improvement over flat** for each company. It is a baseline, not
a claim of skill, and it excludes trading costs.

## E. Results and limits

**20. Did the method beat the market?**
No. `docs/research/nse-benchmark/README.md` replays the desk on NSE data from 4 Jan 2021 to 26 Oct
2026, using five configured equities and 100 timestamped NSE earnings filings. It charges 50 bps per
round trip and matches Nifty 50 dates. Top event rank: 250 trades, −0.57 pp mean net excess per trade,
95% block-bootstrap interval −0.98 to −0.17 pp. Top rank plus the price cross-check: 70 trades,
−0.88 pp. With the 30-day age rule, both got worse: −1.02 pp (97 trades) and −1.01 pp (25 trades). The
age rule was added after seeing the uncapped results, so it is a same-sample sensitivity check. Against
an equal-weight basket of the same five stocks, top rank was about flat (+0.02 pp). Most of the gap is
those stocks lagging the index, not the ranking adding value.

**21. So what is the contribution, if there is no edge?**
A sound test that found no edge. Decisions used only point-in-time data, costs were charged, the
benchmark was matched, uncertainty was reported, and the result was kept even though it was negative.
The engineering claim is that every conclusion can be traced, re-run and shown to have used only what
was known at the time.

**22. Isn't comparing the score with later returns circular?**
No. The score uses the reaction already visible at the cutoff. The later outcome runs from the next
session's 09:15 IST open to the fifth session's close, minus 10 bps, against the same-dates benchmark
(`outcomes.evaluate_outcome`). They cover different windows. Outcomes are not yet computed on the
public site. Computing them daily is in the post-1 Dec plan.

**23. What are the known limits?**
- Only 5 to 6 companies. Five are configured in `configs/live_universe.json` (Asian Paints, Berger
  Paints, Pidilite, IndiGo, Reliance) against the Nifty 50. A sixth, TCS, appears from a holdings
  record saved earlier in the live database.
- Many abstentions, because only three event families are scored and headlines are short.
- Commodity exposure rules are pending human review.
- Fusion weights are uncalibrated, and there is no real-data precision or recall for extraction.
- Parametric look-ahead is untested.
- No exchange calendar or corporate-action adjustment.
- The benchmark used exchange labels, not live LLM extraction.

**24. What would you change after 1 December?**
`docs/SYSTEM_DESIGN.md` sets out the plan:
- A Postgres work queue (`article_jobs`), so every new article is queued and retried with leases and
  backoff instead of being capped at a few per day.
- More frequent Vercel Schedules ticks once path targets are confirmed on Hobby.
- A slimmer read path: a `run_index` table and saved `screen_results`, so the workspace response stays
  under Vercel's 4.5 MB limit.
- A read-only database role for public reads.
- Daily outcome computation.
- A test of a genuinely small filter model.

**25. What is verified, and what isn't?**
Verified at merge (`docs/REVAMP_PLAN.md`, Status): the Python suite (749 passed, 4 skipped), Ruff,
TypeScript and ESLint, 50 web unit tests, the production build, and the Playwright specs, including the
public read-only spec. The adapters have run against real Upstox and Sarvam accounts on the live site.
Not verified: predictive value (the benchmark found none), extraction accuracy on a labelled real set,
calibration, parametric look-ahead, and screen-reader behaviour.
