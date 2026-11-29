# Research Desk design and workflow

The desk answers three questions in order. Which companies passed the screen? What evidence
placed them there? What could change the conclusion? The four pages support that sequence.
**Invest** compares the rankings and price outlook. **News** explains potential NSE effects.
**Analyse** produces evidence from an article. **Evidence** reopens a saved case.

## The ranking design

One FastAPI endpoint gives four focused Python agents the same evidence cutoff. Each returns an
output and a small report. The next step receives the data it needs directly. This makes the order
visible in one function and lets tests exercise each stage using saved data. The design follows
the pipes-and-filters pattern and the distinction between fixed workflows and autonomous agents.
[Microsoft architecture pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/pipes-and-filters) · [Anthropic on effective agents](https://www.anthropic.com/research/building-effective-agents)

| Order | Source file | What it does |
| --- | --- | --- |
| 1 | [`evidence_agent.py`](../src/market_events/agents/evidence_agent.py) | Reads the latest saved eligible assessment per company, using the run’s decision timestamp |
| 2 | [`market_data_agent.py`](../src/market_events/agents/market_data_agent.py) | Calculates technical snapshots from prices available by the cutoff |
| 3 | [`global_policy_agent.py`](../src/market_events/agents/global_policy_agent.py) | Loads eligible Fed and ECB policy events when enabled and reports skipped or unavailable data |
| 4 | [`ranking_agent.py`](../src/market_events/agents/ranking_agent.py) | Applies the existing screening rules, records reasons for exclusion and reports optional policy rank changes |

Follow [the coordinator](../src/market_events/workflows/investment.py) to see the complete sequence.
[The FastAPI entry point](../src/market_events/api.py) selects the workspace and company universe
before running it. [Screening rules](../configs/screener_rules.json) live in configuration and the
existing [screener](../src/market_events/screener.py) evaluates them. The separate
[price outlook](../src/market_events/price_outlook.py) compares five-session forecasts with a flat
baseline over historical test windows.

**Analyse** runs a separate [article workflow](../src/market_events/pipeline.py). Its
[filter agent](../src/market_events/agents/filter_agent.py) checks relevance, the
[event agent](../src/market_events/agents/event_agent.py) extracts evidence, and the optional
[explanation agent](../src/market_events/agents/explanation_agent.py) generates a readable summary.
The ranker reuses their saved evidence without making a new model request. Model statistics
therefore show calls from the selected article analysis. Per-stage timing in Multi-agent ranking
comes from the current screen. Missing token usage appears as unavailable or a partial total.

## Frontend folders

| Folder | Start here |
| --- | --- |
| [`investment/`](../web/app/_components/investment/) | `investment-workspace.tsx` wires the cutoff and data requests. `investment-desk.tsx` renders rankings and comparisons. `investment-inspector.tsx` renders the agent report and the saved analysis. |
| [`news/`](../web/app/_components/news/) | `global-news.tsx` owns the headlines, stock-interest picker and the selected story. [News interest rules](../web/app/_lib/news-interests.ts) match topics, mentioned stocks and related watchlists. |
| [`workspace/`](../web/app/_components/workspace/) | One component file per panel for analysing articles, viewing verdicts, opening runs, comparing methods and configuring data. |
| [`motion/`](../web/app/_components/motion/) | The reusable spotlight and content reveal. |

The shell owns navigation and scoping. Each view owns its selections. Python owns financial rules,
and the browser renders the returned ranking, explanation and timings. This keeps the state near
the component that uses it. [React’s guide to structuring components](https://react.dev/learn/thinking-in-react)

## Visual language

| Element | Behaviour |
| --- | --- |
| Investment hero | Dark green with a fine grid and a pointer-following spotlight on fine-pointer devices |
| Rank and evidence cards | A clear selected state, with exclusion reasons beside the company details |
| Inspector | Measured steps reveal in reading order. Status is always written out. The selected source, analysis, market inputs and rules open on demand. |
| News | Interest choices come before the filters. Selecting a headline reveals the possible NSE channel, related stocks and source link. |
| Narrow layout | Cards stack in reading order. Tables keep their own scroll area when needed. |

The interface uses short fades for inspection and a stronger effect at the desk entrance. React
Bits supplied the [SpotlightCard](https://github.com/DavidHDev/react-bits/blob/c83b5e7e026f003af33ff9ebc3d93afb5c86ad22/src/ts-default/Components/SpotlightCard/SpotlightCard.tsx)
and [FadeContent](https://github.com/DavidHDev/react-bits/blob/c83b5e7e026f003af33ff9ebc3d93afb5c86ad22/src/ts-default/Animations/FadeContent/FadeContent.tsx)
starting points. The adaptations use CSS and browser APIs, and honour the system’s reduced-motion
preference. [Carbon motion guidelines](https://v10.carbondesignsystem.com/guidelines/motion/overview/) · [W3C guidance on animation from interactions](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions)

## Walk through a run

1. From **Invest**, choose **Load synthetic demo** if offered, then select a ranked company.
2. Click **Inspect this pipeline**. Read the four reports and open **Analysis trace → Model statistics**.
3. Open **Source article**, **Market inputs** and **Screening rules** to see why the company qualified.
4. Change the cutoff and rerun the screen. Compare the shortlist and the step counts.
5. Open **News**, choose Energy or another sector, then reload to check that the browser kept the choice.

The demo proves the flow with synthetic evidence. Evaluating whether the signal beats Nifty after
costs requires a separate out-of-sample trading study.
