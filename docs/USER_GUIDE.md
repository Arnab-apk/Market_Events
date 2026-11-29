# Market Events: user guide

How to use **Market Events**, the implementation of *A Heterogeneous Multi-Agent Framework for
Financial Event Detection and Cross-Market Signal Fusion in Indian Financial Markets*.

This guide is for anyone opening the site for the first time: a teammate, an examiner, or you on
presentation day. No finance or AI background is assumed. Underlined terms on the site show a
definition when you hover over or focus them.

The previous guide, which described the synthetic demo, is kept at
[archive/USER_GUIDE_2026-11-21.md](archive/USER_GUIDE_2026-11-21.md).

---

## Contents

1. [What the website does](#1-what-the-website-does)
2. [Open the site](#2-open-the-site)
3. [Find your way around](#3-find-your-way-around)
4. [Invest: the research desk](#4-invest-the-research-desk)
5. [News](#5-news)
6. [Analyse and Evidence](#6-analyse-and-evidence)
7. [How to read a result](#7-how-to-read-a-result)
8. [Run it on your own computer](#8-run-it-on-your-own-computer)
9. [Troubleshooting](#9-troubleshooting)
10. [What the website does not do](#10-what-the-website-does-not-do)

---

## 1. What the website does

It answers one question: **what could be known at a chosen moment?** For a small set of NSE companies,
it reads real company news, checks it against market prices that were available at that moment, and
ranks the companies by the strength of that evidence. It shows every step behind each rank.

All data on the site is real and live:

| Source | What it supplies |
| --- | --- |
| Upstox (read-only Analytics Token) | NSE daily prices for the companies and the Nifty 50, the near-month MCX crude future, and company news headlines with summaries |
| Sarvam hosted models | Reading each news item: is it relevant, and what event does it describe, quoted word for word |
| Neon Postgres | The saved, append-only record of every article, price, analysis and model call |

A scheduled job refreshes the data **once a day after NSE close** (scheduled for 16:30 IST). The
public site can only read. It has no buttons to import, analyse or sync.

---

## 2. Open the site

Open **https://final-yr-proj.vercel.app** in a browser. No login is needed.

To check freshness directly, open https://final-yr-proj.vercel.app/api/research/status. It returns
the newest bar per instrument (`latest_bars`), the newest article's first-seen time, and the latest
refresh record.

---

## 3. Find your way around

| Part | What it shows |
| --- | --- |
| Top bar | **Market Events**, then **Invest**, **News**, **Analyse** and **Evidence**, and a gear for **Settings** |
| **Data freshness** banner | **Data as of …**, the time of the newest saved price bar. On the public site it adds "Data refreshes automatically each evening after NSE close." It turns amber, with **More than 26 hours old**, when the newest bar is older than that. This is normal before the evening refresh on weekends and Mondays. |
| **NSE closes** ticker | The latest saved close for each company, with the change where two closes exist. Use the pause button to stop it moving. |
| **Settings** | **Appearance**: **Light**, **Dark** or **System**. Your choice is saved in this browser. |

---

## 4. Invest: the research desk

This is the home page.

### 4.1 Choose a moment

The heading reads **What could be known at HH:MM IST?** It starts at the current time. To look at an
earlier moment, change **Evidence cutoff (IST)** and click **Run screen**. A time in the future is
refused with "Choose an evidence cutoff at or before the current time."

Tick **Include global policy news** before **Run screen** to add recent Fed and ECB rate changes as an
experimental adjustment. It is off by default.

### 4.2 The four stages

Under the heading, **Screening stages** shows four steps lighting up in order: **Evidence**,
**Market data**, **Global policy** and **Ranking**. Each one has a status, such as completed or
skipped. The **Latest eligible headline** is the newest article available at the cutoff. The **Top
evidence score** is the highest score on the shortlist. **Pipeline inspector › Multi-agent ranking**
gives each stage's summary, counts and time.

### 4.3 The ranking

**Investment desk** starts with **Screen coverage**: how many companies are **Shortlisted**,
**Outside shortlist** and **Unassessed** at this cutoff.

**Company rankings** has two groups, **Shortlist** and **Outside the shortlist**. Click a company to
see:

- its status (**Rank #N · Shortlisted**, **Passed · outside shortlist** or **Filtered out**) and its
  **Evidence score**
- **Evidence limitations**: conflicts or reasons it abstained
- **Source event**: the headline behind the assessment
- **Screening rules**: each rule with a pass or fail mark and the observed value

The rules come from `configs/screener_rules.json`:

| Rule | Meaning |
| --- | --- |
| Evidence score ≥ 0.15 | The evidence leans positive enough |
| Evidence coverage ≥ 60% | Enough of the required inputs were available |
| Direction = positive | The label is positive, not neutral, negative or abstain |
| 14-session RSI ≤ 70 | The price has not already run up strongly |
| event age days ≤ 30 | The news was published no more than 30 days before the cutoff, and was available when it was analysed |

If no company passes every rule, the shortlist says **No company met every rule at this cutoff.**
That is a valid result. **Compare two companies** puts two companies' checks side by side.
**Companies without an eligible assessment** lists the companies with no usable analysis at this
cutoff.

### 4.4 Pipeline inspector

Click **Inspect this pipeline** on a company. The inspector has four parts:

| Part | What you see |
| --- | --- |
| **Source article** | The stored headline and summary, when it was first seen, **Open source article**, and **Quoted passages** (sentences the model quoted word for word) |
| **Analysis trace** | The method used, **Decision cutoff**, **Analysis runtime**, stage timings, **Model statistics**, and **Model call records** (task, status, provider and model, latency, tokens) |
| **Market inputs** | **Missing features**, **Stale features** and **Feature values**. **Load referenced observations** fetches the exact price rows the analysis used. |
| **Screening rules** | The rules version, the screen cutoff, and each check's observed value |

**Open saved run** opens the same case under **Evidence**.

### 4.5 Five-session price outlook

A simple baseline estimate of each company's next five-session move: the median of past five-session
returns. For each company the table gives **Estimate**, **Model error**, **Flat error** (the error of
always guessing 0%) and **Historical result**, which reads **Lower historical error** or **No
improvement over flat**. The cross-check box names the highest-ranked shortlisted company with a
positive estimate that beat the flat baseline, or says **No candidate passed both checks**. Open a
company's **historical test windows** to see each estimate against what happened. Estimates exclude
trading costs.

---

## 5. News

**News** opens **Global news**: public world headlines that could affect Indian stocks. This view is
context for a reader. It does not feed the score.

1. Under **What types of stocks interest you?**, tick the sectors you follow and click **Apply
   interests**. **Show all news** clears the choice, and **Edit stock interests** changes it later. The
   choice is saved in this browser.
2. Narrow the list with **Topic** and **Source coverage**.
3. Click a headline. **Potential NSE impact** explains **How it could reach the NSE** and **What to
   check next**, and lists **Stocks and indices to watch**. **Open original at <source>** opens the
   article.
4. **Source status** shows which feeds are current. **Check for updates** reloads the feeds.

---

## 6. Analyse and Evidence

**Analyse** lists the saved live **Stories**, with a search box. Pick one to see its text,
publication and first-seen times, and the **Verdict** of its saved analysis. The public site does not
start new analyses.

**Evidence** has two tabs:

- **Saved runs**: a table of every saved analysis (company, story, cutoff, method, verdict, score,
  coverage, outcome). Pick a story to open its **Verdict**, **Numbers at the decision time** and **Full
  audit trail (sources, model calls, rules)**. **Download snapshot** saves the case as JSON.
- **Compare methods**: runs, model calls and abstentions for each of the three methods, plus **Method
  usage**. **Download comparisons** saves it as JSON. Loading this page reads saved runs and never
  calls a model.

---

## 7. How to read a result

### 7.1 Evidence label

| Label | Meaning |
| --- | --- |
| **Positive** | Score is **+0.15 or higher** |
| **Negative** | Score is **−0.15 or lower** |
| **Neutral / Mixed** | Evidence exists but is weak or conflicting (between −0.15 and +0.15) |
| **Abstain / No verdict** | Required evidence was missing, stale or unverified, or coverage was below 60%. The system refuses to guess. |

### 7.2 Score and coverage

- **Evidence score** (−1 to +1). For earnings and order announcements it is the stock's move minus the
  Nifty 50's move, scaled so that ±2% gives ±1. For commodity supply disruptions it is 0.6 × that
  equity signal + 0.4 × the commodity signal. The commodity signal is crude's move scaled so that ±3%
  gives ±1, with its sign flipped when a rise hurts the company (a reviewed *exposure rule*).
- **Evidence coverage** is the share of required inputs that were available at the cutoff. Below 60%,
  the system abstains.
- The score is **evidence strength, not a probability or a forecast**.

Only those three event types are scored. Other news abstains with "Unsupported event family", so many
live runs abstain. That is intended.

### 7.3 Run status

| Status | Meaning |
| --- | --- |
| completed | Got a label |
| abstained | Withheld a label on purpose |
| irrelevant | Filtered out as not a market event |
| duplicate | Same text as an earlier article |
| ineligible | Article not available at the cutoff |
| partial | Stopped by the per-analysis call budget |
| failed | An error occurred (for example, the model provider timed out) |

---

## 8. Run it on your own computer

You need this only as a fallback or for development.

### First-time setup

From the project folder in PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.lock
.\.venv\Scripts\python.exe -m pip install --no-deps -e ".[web,dev]"
npm.cmd --prefix web install
```

Put the credentials in the project's `.env` file **yourself**. Never paste them into chat,
screenshots or exports.

```dotenv
UPSTOX_ANALYTICS_TOKEN=...
SARVAM_API_KEY=...
# Optional: the same Neon ledger as the live site. Without it, a local SQLite file is used.
DATABASE_URL=...
```

### Start and stop

```powershell
npm.cmd run dev              # development
npm.cmd run dev -- --stage   # production build, no auto-reload (use on presentation day)
```

Open http://127.0.0.1:3000. The website runs on port 3000 and the Python API on port 8000. Press
**Ctrl+C** to stop both. Use `npm.cmd`, not `npm`: PowerShell often blocks plain `npm`.

### What is different locally

The local copy is not read-only:

- **Settings** adds **Import data** and **Connections**.
- **Connections** shows **API connected** and **Refresh recent prices and news**. Select companies and
  click **Refresh selected recent evidence**. The **Provider report** lists what was added and any
  per-company errors.
- **Analyse** adds **Decision time**, **Analyse with configured models**, and under **More options**,
  **Run all three methods and compare**.
- **Evidence › Saved runs** adds **Request model explanation** and **Evaluate later outcomes**.

With a local SQLite ledger, refresh once before the desk has data. Check configuration without any
network calls:

```powershell
.\.venv\Scripts\python.exe -m market_events readiness
```

### Checks for developers

| Command | Checks |
| --- | --- |
| `.\.venv\Scripts\python.exe -m pytest -q` | Python test suite (synthetic fixtures stay in `tests/`) |
| `npm.cmd run check` (in `web/`) | TypeScript and ESLint |
| `npm.cmd run build` (in `web/`) | Production build |

---

## 9. Troubleshooting

| Problem | Cause | Fix |
| --- | --- | --- |
| **Could not open the research workspace.** | The Python API did not answer | Click **Retry**. If it keeps failing, use the fallback screenshots in `web/tests/screenshots/revamp/` or run locally. |
| Banner is amber: **More than 26 hours old** | The newest bar is more than 26 hours old. Normal before the evening refresh on weekends and Mondays. | Check `/api/research/status`. If no refresh has finished for over a day on a trading day, check the scheduled job in Vercel. |
| **No eligible assessments** | No saved analysis was decided at or before the cutoff | Choose a later cutoff |
| **No company met every rule at this cutoff.** | Every candidate failed at least one rule | Click a company and read its **Screening rules**. This is a valid result. |
| **Ranking unavailable** or **Price outlook unavailable** | A request failed | Use **Retry screen** or **Retry outlook** |
| `/api/research/status` returns "Unknown research endpoint" | Production runs a build from before the revamp | Promote the current `main` deployment |
| `npm run dev` exits at once or says the port is in use | Another copy is already running on port 3000 or 8000 | Use that copy, or stop it first |

---

## 10. What the website does not do

- **It does not give advice or predict prices.** Labels describe evidence at a chosen moment. Our NSE
  benchmark ([report](research/nse-benchmark/README.md)) found no edge over the Nifty 50 after costs.
- **It cannot place orders.** The Upstox token is read-only.
- **It covers only 5 to 6 companies.** Five are configured in `configs/live_universe.json`. A sixth,
  TCS, appears from a holdings record saved earlier in the live database.
- **It scores only three event types**, so many analyses abstain.
- **Its commodity exposure rules are pending human review**, and the fusion weights are not
  calibrated.
- **It refreshes once a day**, not in real time.

**More documentation:** [system design](SYSTEM_DESIGN.md) · [architecture](SYSTEM_ARCHITECTURE.md) ·
[code map](CODEBASE_GUIDE.md) · [real-data setup](LIVE_SETUP.md) ·
[demo script](presentation/DEMO_SCRIPT.md) · [viva Q&A](presentation/VIVA_QA.md).
