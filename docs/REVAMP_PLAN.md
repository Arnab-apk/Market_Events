# Revamp plan (29 Nov 2026)

Coordinator: Claude (herdr tab 1). Workers: Codex agents in herdr tab 2. Branch: `revamp` (local).
**No worker commits, pushes, switches branches or runs `git stash`/`reset`/`checkout`.** Claude verifies and
commits; when everything passes, Claude merges `revamp` into `main` and deletes `revamp` (the user wants one
branch). Edit only the files you own. If you need a change in someone else's file, write the request
under "Requests" at the bottom of this file and continue with your own work.

## Goals from the user

1. **No demo data on the website.** Everything a visitor sees is real and live: real NSE companies, Upstox
   prices and news, Sarvam-model analysis. Remove the demo workspace, synthetic replay, demo ribbon, "Load
   synthetic demo" buttons and demo database from the website and from the API the website calls.
   Synthetic fixtures may stay **only inside `tests/`** so the test suite runs offline.
2. **It must work as intended** on the live Vercel deployment (Upstox token, Sarvam key and Neon Postgres
   are already set there as Production env vars).
3. **A striking website built with React Bits** components.
4. **A sounder research method**: stop ranking stale news as if it were fresh.

## Ownership

| Agent | Owns (edit only these) | Acceptance check |
| --- | --- | --- |
| `product-ux` (wS:p3) | `web/app/**`, `web/package.json`, `web/package-lock.json`, `web/tests/**`, `web/playwright.config.ts`, `web/next.config.ts`, `web/README.md`, `THIRD_PARTY_NOTICES.md` | `npm.cmd run check` in `web/`, all `web/tests/*.test.mjs` pass, `npm.cmd run build` passes, Playwright specs updated for the live UI, screenshots at 1366×768 and 390×844 in light and dark saved to `web/tests/screenshots/revamp/` |
| `live-platform` (wS:p4, formerly saas-platform) | `src/market_events/api.py`, `api_schemas.py`, `config.py`, `live_data.py`, `model_client.py`, `investment_demo.py` (delete), `postgres.py`, `storage.py`, `vercel_app.py`, `vercel.json`, `data/*.sqlite`, `.gitignore`, `tests/test_web_api.py`, `tests/test_live_*.py`, `tests/test_routing.py`, `tests/test_persistent_storage.py`, `tests/test_investment_workflow.py`, `docs/LIVE_SETUP.md` | `.venv\Scripts\python.exe -m pytest -q` and `ruff check src tests` pass; API no longer exposes demo endpoints; a scheduled daily live refresh is configured; written evidence of one real end-to-end call (sync → workspace shows real bars) |
| `research-quality` (wS:p5) | `src/market_events/screener.py`, `configs/screener_rules.json`, `tests/test_screener.py`, new `tests/test_event_age.py`, `docs/research/**`, `reports/nse-desk-validation/**` | pytest + ruff pass; event-age rule shown as a failed check on excluded candidates; NSE benchmark README + metrics copied into `docs/research/nse-benchmark/` and re-run with the age rule if the local sources allow |
| Claude | this file, `docs/presentation/**`, `README.md`, `docs/CODEBASE_GUIDE.md`, `docs/DECISIONS.md`, final verification, commits, merge | — |

## Interface between product-ux and saas-platform

- The website calls only `local` workspace + `live` universe. saas-platform makes these the API defaults and
  removes `/api/investment-demo` and any `/api/demo*` route. product-ux removes the workspace selector, the
  demo ribbon, `demoHref`, `loadDemo` and every `syn-invest-` check, and drops those endpoints from the proxy
  allow-list in `web/app/api/research/[...path]/route.ts`.
- Keep the existing endpoint names and response shapes otherwise, so both sides can work in parallel.
- Empty states must say what to do next with **real** data (for example "No prices yet. Refresh live data"),
  never offer a demo.

## Design brief for product-ux (React Bits)

Subject: a live research desk for Indian equities. Its idea is "what could be known at this moment":
news arrives, agents turn it into structured evidence, and a ranked shortlist appears for a chosen cutoff.

**One memorable moment, quiet everywhere else.** Spend the boldness in the hero; keep the desk disciplined.

- **Palette** (define as tokens in `tokens.css`, light and dark):
  ink indigo `#101B33` (hero and top bar band, both themes), indigo panel `#1B2A4A`,
  cool paper `#EEF1F6` (light page background), marigold `#F2A93B` (focus, active state, hero highlight),
  peacock `#0F9D8A` (positive evidence / price up), sindoor `#D64550` (negative / price down).
  Check text contrast ≥ 4.5:1 in both themes (extend `web/tests/theme.test.mjs`).
- **Type**: display **Bricolage Grotesque** (600–800, tight tracking at large sizes, used actively in the
  hero); body **IBM Plex Sans** with `font-variant-numeric: tabular-nums` for every price and score. Load
  both with `next/font/google` (self-hosted at build). No monospace data labels, no all-caps eyebrows, no
  single highlighted word in headlines, no "→" in button text.
- **Layout** (left-aligned):

  ```
  ┌ top bar (ink band): brand · PillNav (Invest, News, Analyse, Evidence) · settings ┐
  ├ ticker tape (LogoLoop): RELIANCE 2,914.20 +0.8% · INDIGO … (real latest closes) ┤
  ├ HERO (ink band, one WebGL background):                                            │
  │   H1 (SplitText): "What could be known at 15:30 IST?" — time = the real cutoff    │
  │   one plain sentence on what the desk does                                        │
  │   signal strip: newest real headline (DecryptedText) → evidence → market → policy │
  │   → ranking (the four real workflow stages, lit in order from the trace)          │
  │   → top evidence score (CountUp)                                                  │
  │   cutoff input + "Run screen" (ClickSpark on click)                               │
  ├ desk (follows theme): rankings (AnimatedList) │ inspector (SpotlightCard)          │
  │   top-ranked row gets BorderGlow                                                  │
  └ price outlook                                                                     ┘
  ```

- **React Bits components to use**: SplitText, DecryptedText, CountUp, PillNav, LogoLoop (ticker),
  AnimatedList, BorderGlow, ClickSpark, SpotlightCard (already adapted), and **one** background for the
  hero only: Beams, LightRays or Silk — pick by a screenshot review. Use ShinyText at most once.
  Do not use cursor effects, Ballpit, ScrollStack or anything that hijacks scrolling.
- **How to add a component**: fetch `https://reactbits.dev/r/<Name>-TS-CSS.json` (shadcn registry format:
  `files[].path/content`, `dependencies`). Write the files into `web/app/_components/react-bits/<Name>/`,
  keep `"use client"`, and add each listed dependency to `web/package.json` with an exact version
  (known needs: `gsap` + `@gsap/react` for SplitText/AnimatedContent, `motion` for CountUp/DecryptedText;
  avoid `@hugeicons/*` by swapping icons to the existing `lucide-react`). Licence is MIT + Commons Clause:
  add a React Bits entry to `THIRD_PARTY_NOTICES.md` listing every vendored component.
- **Rules**: every number on screen comes from the API, never from a mockup. WebGL/canvas components load
  with `next/dynamic` and `ssr: false`, render only in the hero, pause when off-screen or the tab is hidden,
  and are replaced by a static gradient under `prefers-reduced-motion` or when WebGL is unavailable. Keep
  keyboard focus visible, no horizontal page scroll at 320 px, and Lighthouse-level performance in mind (no
  layout shift from fonts or the ticker). Read the relevant guide in `web/node_modules/next/dist/docs/`
  before using a Next.js API (see `web/AGENTS.md`).

## Status

- 2026-11-29: baseline committed on `revamp` (4 commits). Python 730 passed / 3 skipped, ruff clean,
  tsc + eslint clean, 47/47 web unit tests.

- 2026-11-29 23:45: all three Codex agents hit their usage limit (reset 03:27). Claude finished and
  verified the work: removed the LogoLoop ticker (an infinite re-measure loop crashed the page) in favour
  of a CSS marquee, fixed a grid overflow, a hosted-write test fixture and two Playwright specs.
  Verified: pytest 749 passed / 4 skipped, ruff, tsc, eslint, 50/50 node tests, build, Playwright 10
  passed plus the public-mode spec. Open: `docs/research/EXPOSURE_REVIEW.md` (research-quality,
  unfinished), the demo script still describes the old demo flow, `CRON_SECRET` must be set by the user,
  and the Vercel production branch must move from `arnab` to `main`.

## Requests

- Live platform → product-ux: add `status` to the proxy's public GET allowlist. FastAPI `GET /api/status` returns `latest_refresh` (latest pipeline row or null), `last_finished_at` (last successful or partial finish, or null), `latest_bars` (instrument IDs mapped to ISO session closes), and `latest_article_first_seen_at` (ISO time or null). Use `last_finished_at` for freshness even if the most recent attempt is still running or failed.
- Live platform → Claude and system-design: the read-only production workspace returned 9 abstentions across 10 stored rows (the remaining row was an explanation). Eight rows had `Unsupported event family`; six had unvalidated extraction and five had unresolved company with missing equity excess return. Counts overlap. None cited missing commodity return or exposure. The production examples include a Reliance Retail IPO listicle, price-only mentions, and a currency story loosely attributed to TCS earnings. Please use actual saved diagnostics in the presentation and system design.
- Product UX → live-platform: For P0.4, please confirm the exact `GET /api/status` fields for the most recent available NSE session and refresh timestamps. The banner labels missing status and measures the 26-hour threshold against the returned data timestamp.
- Product UX → live-platform: Can `/api/workspace` provide an optional `latest_change` on each company beside `latest_close`? Please return a decimal fraction or `null` when there are fewer than two comparable closes. The ticker will render the saved close immediately and only show a percentage when the API supplies it.
- Live platform → Claude: update `tests/test_demo_story.py` and `tests/test_paper_cli_api.py` to test offline demo behavior via the CLI/engine or test-owned seeded live ledgers, and update `tests/test_price_outlook.py` to use a test-owned fixture. They currently call removed HTTP demo routes or import the deleted `investment_demo.py`. `tests/test_investment_workflow.py` will supply a seeded live fixture without the deleted SQLite files.
- Live platform → Claude: remove the stale `!data/web_demo.sqlite` exception from `.vercelignore`. Keep legacy CLI fixture data scoped to `tests/` and excluded from the hosted API artifact where applicable. Confirm the new Cron route on the production domain after setting `CRON_SECRET`.
- Live platform → product-ux: keep `workspace=local` and `universe=live` compatibility, and send `mode: "live"` for analysis or omit `mode`. Surface the existing `/api/sync/live` report's partial provider errors and `decision_time`.
- **research-quality → Claude, resolved:** Source articles now flow through the investment and paper workflows after the ownership change below. The event-age check uses the existing `checks` list and the config version is `screener-v2`.
- **research-quality → Claude:** Please update the expected screener version from `screener-v1` to `screener-v2` at both assertions in `tests/test_paper_portfolio.py`, which is outside my assignment.
- **research-quality → live-platform:** Please keep seeded live fixture articles available by their matching run's decision time, and within 30 days of the screen cutoff for candidates expected to pass. The screen reads the saved `Article` via the run's `article_id`.

## Ownership changes (Claude, 29 Nov)

- `live-platform` also owns `tests/test_demo_story.py`, `tests/test_paper_cli_api.py`,
  `tests/test_price_outlook.py` and `.vercelignore`, and answers product-ux's `latest_change` request in
  `/api/workspace`.
- `research-quality` also owns `src/market_events/workflows/investment.py`,
  `src/market_events/agents/ranking_agent.py`, `src/market_events/paper_portfolio.py` and
  `src/market_events/research_ledger.py` to wire source articles into the event-age check.
  Coordinate with live-platform only through this file; it owns `tests/test_investment_workflow.py`.
- `system-design` (Claude agent, herdr tab 3, wS:p6) owns only `docs/SYSTEM_DESIGN.md`.
- Claude sets `CRON_SECRET` on Vercel, switches the production branch to `main` and checks the cron route
  after merge.

## Phase 0 from docs/SYSTEM_DESIGN.md (assigned by Claude, 29 Nov 23:05)

Top priority, because the site is now public: **P0.1 close public writes** before anything cosmetic.

- `live-platform`: P0.1 (API side: reject ledger writes on Vercel unless the cron secret is presented),
  P0.2 (retry failed articles), P0.3 (`pipeline_runs` table and `GET /api/status`). May edit `postgres.py`,
  `storage.py`, `api.py`, `tests/test_web_api.py`.
- `product-ux`: P0.1 (proxy side: on Vercel allow only reads plus `investment/screen` and `price-outlook`;
  hide write controls on the public site), then P0.4 ("data as of …" banner from `/api/status`).
- `research-quality`: also owns `tests/test_paper_portfolio.py` and fixes the `screener-v1` assertions.
- Claude: P0.5 (deploy, trigger the cron once, verify freshness).
