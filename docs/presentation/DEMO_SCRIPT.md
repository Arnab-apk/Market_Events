# Live demo script (target 7:00, hard limit 8:00)

Project: *A Heterogeneous Multi-Agent Framework for Financial Event Detection and Cross-Market Signal
Fusion in Indian Financial Markets*, implemented as **Market Events**.

The demo uses the public site at **https://final-yr-proj.vercel.app**. It shows only live NSE data:
Upstox daily prices and news, analyses from Sarvam models, and a Neon Postgres ledger. The data
refreshes once a day after NSE close (scheduled for 16:30 IST). Visitors can only read the site.
Importing, analysing and syncing are hidden there.

Every label below comes from `web/app/_components/**` or the Playwright specs in `web/tests/`. Live
numbers change every day. The script says where to read each number, never what it will be.

---

## Before you present (checklist)

Do this 30 minutes before, in order.

1. **The site loads.** Open https://final-yr-proj.vercel.app. The top bar shows **Market Events** and
   the links **Invest**, **News**, **Analyse** and **Evidence**. The hero heading reads
   **What could be known at HH:MM IST?**, using the current time.
2. **The data is fresh.** Open https://final-yr-proj.vercel.app/api/research/status. It returns JSON
   with `latest_bars` (the newest bar per instrument), `latest_article_first_seen_at`,
   `latest_refresh` and `last_finished_at`.
   - The **Data freshness** banner under the top bar turns amber, with **More than 26 hours old**, when
     the newest bar is over 26 hours old. Before the evening refresh on a Monday, the newest bar is
     Friday's, so amber is expected. Say so rather than hiding it.
   - If the URL returns `{"detail":"Unknown research endpoint"}`, production is running a build from
     before the revamp. Promote the current `main` deployment before presenting.
3. **The screen runs.** Click **Run screen** once. The four stages in the hero fill in, and the
   **Investment desk** section below shows **Screen coverage**.
4. **Projector settings.** Use 1920×1080 or 1366×768 at 100% zoom. Open the gear (**Settings**) and
   choose **Light** or **Dark** under **Appearance**. Close other tabs and mute notifications.
5. **Fallback screenshots.** Open `web/tests/screenshots/revamp/` in an image viewer. It holds four
   images of the Invest view: `invest-1366x768-light.png`, `invest-1366x768-dark.png`,
   `invest-390x844-light.png` and `invest-390x844-dark.png`. They were made from the test fixture
   (`web/tests/fixtures/live-desk`), not from live data, so don't quote numbers from them.
6. **If the live API is down,** run the site locally. From the repository root, with a local `.env`
   holding `UPSTOX_ANALYTICS_TOKEN` and `SARVAM_API_KEY` (and `DATABASE_URL` if you want the same Neon
   ledger as the live site), run `npm.cmd run dev -- --stage` and open http://127.0.0.1:3000. The
   local copy is not read-only: **Settings › Connections** shows **Refresh selected recent
   evidence**. Without `DATABASE_URL` it uses the local SQLite ledger, which may need one refresh
   before the desk has data. Do the refresh before the talk, not on stage.
7. Open `docs/research/nse-benchmark/README.md` in a second tab for step 7.

**Say once, at the start:** "Everything on this site is real NSE data, refreshed each evening. It is a
research tool. It scores evidence; it does not give advice or place orders."

---

## Step 1: The question and the cutoff (0:00–0:45)

**Point at** the hero heading **What could be known at HH:MM IST?** and the sentence under it:
"Screen Indian equities using news and market evidence available at the time you choose."

**Point at** the **Data freshness** banner: **Data as of …** and **Data refreshes automatically each
evening after NSE close.** Point at the **NSE closes** ticker too. It shows the latest saved close for
each company.

**Say:** "The whole system answers one question: what could be known at this moment? Every article
and every price carries two times: when it happened, and when our system first had it. Evidence only
counts if both are at or before the cutoff."

**Optional:** change **Evidence cutoff (IST)** to an earlier time, such as yesterday at 15:00, and
click **Run screen**. The heading changes to that time and the desk uses only what was known then. A future time is refused with "Choose an evidence cutoff at or before the current time."

**Fallback:** `invest-1366x768-light.png`.

## Step 2: The four agent stages (0:45–1:45)

**Point at** the **Screening stages** strip in the hero: **Evidence**, **Market data**, **Global
policy** and **Ranking**, each with its status. Then scroll to **Pipeline inspector › Multi-agent
ranking**. Each stage lists its summary, its counts and its time in ms:

| Stage | Summary shown | Counts shown |
| --- | --- | --- |
| Evidence agent | "Finds saved company assessments with a decision time at or before the cutoff." | saved runs, eligible assessments |
| Market data agent | "Calculates indicators from observations available at the cutoff." | company snapshots, usable RSI values |
| Global policy agent | "Global policy news was excluded from this screen." (status **skipped**) unless **Include global policy news** is ticked | source decisions read, eligible rate changes |
| Ranking agent | "Applies the screening rules and orders the companies that passed." | assessments screened, shortlisted companies |

**Say:** "These are four staged agents. They share one cutoff and each reports what it did. They are
not autonomous services that talk to each other. The order is fixed so every screen can be replayed."

**Optional (+20 s):** tick **Include global policy news** and click **Run screen**. The Global policy
stage now runs, and a **Global policy news** panel explains that Fed and ECB rate changes count for
four days, as an experimental adjustment.

## Step 3: The shortlist and why companies were excluded (1:45–3:00)

**Point at** **Screen coverage**: the counts **Shortlisted**, **Outside shortlist** and
**Unassessed**, and the **Evidence cutoff** time. Then point at **Company rankings**, which has two
groups: **Shortlist** and **Outside the shortlist**.

**Click** a company under **Outside the shortlist**. Its card shows **Filtered out** or
**Passed · outside shortlist**, its **Evidence score**, any **Evidence limitations**, the **Source
event**, and **Screening rules** with a pass or fail mark for each rule:

- Evidence score ≥ 0.15, Evidence coverage ≥ 60%, Direction = positive, 14-session RSI ≤ 70
  (`configs/screener_rules.json`, version `screener-v2`).
- **event age days ≤ 30**: the 30-day news-age check. The observed value is the number of days from
  publication to the screen cutoff. It fails when the source is missing or was not available at the
  analysis cutoff.
- An abstained assessment shows a failed rule that starts **abstained:** and gives the reason, for
  example "Unsupported event family".

If the shortlist is empty, the card reads **No company met every rule at this cutoff.** **Say:** "That
is a real result. Most live analyses so far abstain: either the news is not one of the three event
types we score, or a quote failed the word-for-word check. The system abstains rather than guessing."

**Optional:** open **Compare two companies** to show two companies' rule checks side by side. Open
**Companies without an eligible assessment** to show which companies have no usable analysis yet.

## Step 4: The pipeline inspector (3:00–4:15)

**Click** **Inspect this pipeline** on the selected company. The focus moves to **Pipeline inspector**.

1. **Source article:** a quote of the stored headline and summary, the **First seen** time, **Open
   source article**, and **Quoted passages** (the sentences the model quoted word for word).
2. **Analysis trace:** the method label (for example "Small model screens and hands over hints → large
   model extracts"), **Decision cutoff**, **Analysis runtime**, stage timings, and **Model
   statistics**. Open **Model call records** to show each call's task, status, provider and model,
   latency, and tokens in and out.
3. **Market inputs:** **Missing features** and **Stale features**. Click **Load referenced
   observations**, and the status reads "N observations resolved · M missing".
4. **Screening rules:** the rules version and the screen cutoff, with each check's observed value.

**Say:** "The model's job ends at this quote. It said what happened and where in the text. Everything
after that is Python: company resolution, the exposure rule, prices available at the cutoff, and a
fixed formula. No model ever outputs the score."

**Optional:** click **Open saved run** to open the same case under **Evidence**. It shows the
**Verdict**, **Full audit trail (sources, model calls, rules)** and **Download snapshot**.

## Step 5: The price outlook against a flat baseline (4:15–5:00)

**Scroll** to **Five-session price outlook** (model label `median-return-v1`). The table columns are
**Company**, **Estimate**, **Model error**, **Flat error** and **Historical result**. Each row says
**Lower historical error** or **No improvement over flat**, or explains why it gave no estimate.

**Point at** the cross-check box. It shows either **Highest-ranked overlap · <company>** or **No
candidate passed both checks**. Open one company's **historical test windows** to show the estimated
and observed moves.

**Say:** "This is a deliberately simple model: the median of past five-session returns. We only trust
it where it beat a 0% estimate on past test windows. The note says it excludes trading costs and needs
independent validation."

## Step 6: News and data freshness (5:00–5:45)

**Click** **News**. The page heading is **Global news**.

1. Under **What types of stocks interest you?**, tick **Energy** and click **Apply interests**.
2. Click a headline under **Latest headlines**. The **Potential NSE impact** panel shows **How it
   could reach the NSE**, **What to check next**, **Stocks and indices to watch**, and **Open
   original at <source>**.
3. Open **Source status** to show which feeds are current.

**Say:** "This view is context for a human reader. It does not feed the score. The note says a
company-specific trade needs its own evidence."

**Point back at** the banner: **Data as of …**. **Say:** "A scheduled job runs each evening after NSE
close. It fetches bars and news, analyses new articles, and records the run. The public site can only
read. It has no import or analysis buttons."

## Step 7: The honest research result (5:45–6:45)

Show `docs/research/nse-benchmark/README.md` or the matching slide.

**Say:** "We tested the desk's ranking rule on NSE history from January 2021 to October 2026, using
five of our companies and 100 timestamped NSE earnings filings. We charged 50 basis points per round
trip and compared against the Nifty 50 over the same dates. Neither ranking beat the Nifty after
costs. The top-ranked rule averaged −0.57 percentage points per five-session trade, with a 95%
interval of −0.98 to −0.17. Adding the 30-day age rule made it worse, at −1.02. We added that rule
after seeing the first results, so it is a same-sample check, not a fresh test."

**Say:** "This is a sound test that found no edge. Decisions used only data available at the cutoff,
costs were charged, the benchmark was matched, and the uncertainty is reported. Against an equal-weight
basket of the same five stocks the ranking was roughly flat, so most of the gap is those stocks lagging
the index. Live LLM extraction is not part of this test, because the replay used exchange labels."

## Close (6:45–7:00)

**Say:** "The model reads and quotes. Python decides, using only what was known at the cutoff. Every
step is saved and can be inspected, and our own test found no trading edge. We report that rather than
hide it."

---

## Timing summary

| Step | Window | If running late |
| --- | --- | --- |
| 1 Question and cutoff | 0:00–0:45 | skip the earlier-cutoff rerun |
| 2 Four agent stages | 0:45–1:45 | skip the policy-news tick |
| 3 Shortlist and exclusions | 1:45–3:00 | skip **Compare two companies** |
| 4 Pipeline inspector | 3:00–4:15 | show Source article and Analysis trace only |
| 5 Price outlook | 4:15–5:00 | read the cross-check box only |
| 6 News and freshness | 5:00–5:45 | show one headline |
| 7 Research result | 5:45–6:45 | read the first two sentences |
| Close | 6:45–7:00 | — |

## Fallbacks

1. **"Could not open the research workspace."** with a **Retry** button: click **Retry** once. If it
   fails again, switch to the screenshots and narrate.
2. **A step shows "Ranking unavailable" or "Price outlook unavailable":** use **Retry screen** or
   **Retry outlook**, then move on.
3. **The live site is down:** run locally (checklist item 6) or use the screenshots in
   `web/tests/screenshots/revamp/`. They cover the Invest view only, so narrate the News view.
4. **A saved case fails to open:** the page shows "Case temporarily unavailable" with **Retry saved
   run**.
