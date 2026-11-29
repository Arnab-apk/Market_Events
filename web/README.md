# Market Events website

The Next.js dashboard has four views.

| View | What you can do |
| --- | --- |
| Invest | Rank saved company evidence at an IST cutoff, compare companies, inspect each ranking step and review the five-session price outlook |
| News | Choose stock interests, filter global headlines and inspect the original source and possible NSE impact |
| Analyse | Analyse an article using the selected model policy or try a recorded demo |
| Evidence | Reopen a saved case, download a snapshot and compare methods |

**Settings** contains imports, provider connections and appearance. The demo uses labelled synthetic
prices and recorded model outputs. Select **Real-company data** to use locally imported or synced
evidence. The browser stores appearance and news interests independently of the workspace.

## Find the code

| Path | Responsibility |
| --- | --- |
| `app/_components/research-app.tsx` | Navigation, workspace and the shared API client |
| `app/_components/routes.ts` | URL state and older links |
| `app/_components/investment/` | Ranking, comparison, price outlook, pipeline inspector and model statistics |
| `app/_components/news/` and `app/_lib/news-interests.ts` | News view, interest choices and matching |
| `app/_components/workspace/` | Article analysis, saved evidence, method comparison, imports and connections |
| `app/_components/motion/` | Locally adapted React Bits components |
| `app/api/research/[...path]/route.ts` | Allowlisted proxy to the Python API |
| `app/layout.tsx` and `app/tokens.css` | Global stylesheet order and theme tokens |

`?view=` selects the screen and `?tab=` selects a subsection of Evidence or Settings. The optional
`workspace` and `universe` parameters scope the API. Older saved evidence links with `?view=saved`
still resolve. Old Home, Portfolio and Lab links open Invest.

The browser POSTs the cutoff and optional policy-news choice to `/api/research/investment/screen`.
The proxy forwards it to FastAPI, whose address defaults to `http://127.0.0.1:8000`. Configure another
address with `MARKET_EVENTS_API_URL`. See the [design and workflow guide](../docs/RESEARCH_DESK_DESIGN.md)
for the Python call sequence and demo walkthrough.

## Run and test

Use these commands from the repository root on Windows.

```powershell
npm.cmd --prefix web install
npm.cmd run dev
npm.cmd run check
node --test web/tests/*.test.mjs
npm.cmd run test:web
```

The Playwright tests use the running site on port 3000 and installed Chrome by default. Set
`PLAYWRIGHT_CHANNEL=msedge` or `PLAYWRIGHT_BASE_URL` to override those defaults.
