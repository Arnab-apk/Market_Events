# NSE benchmark test for Market Events

**Neither desk ranking beat the Nifty 50 after costs, with or without the 30-day event-age limit.** The replay covers 2021-01-04 through 2026-10-26, using five configured equities and 100 timestamped NSE earnings disclosures in the test period.

## Effect of the 30-day event-age limit

Both replays used the same local inputs, 283 eligible windows and 50 basis points of round-trip stock costs. Net excess is mean stock return after costs minus the Nifty 50 price return on matched dates. The cap measures elapsed time from the NSE broadcast timestamp to the screen cutoff, with the broadcast timestamp also treated as first availability in this retrospective replay.

| Rule | Trades before → after | Selections over 30 days before → after | Net excess before → after |
|---|---:|---:|---:|
| Top event rank | 250 → 97 | 181 → 0 | −0.57 pp → −1.02 pp |
| Top rank + price cross-check | 70 → 25 | 46 → 0 | −0.88 pp → −1.01 pp |

The cap removed every selection older than 30 days, and mean excess fell for both rules. With the cap, the 95% block-bootstrap interval was −1.74 pp to −0.35 pp for top rank and −2.48 pp to +0.57 pp for the cross-check. The age limit was added after reviewing the uncapped results, so this is a same-sample sensitivity check. Live extraction and future performance remain unvalidated.

## Five-session trades without the age limit

Round-trip stock trading costs are 50 basis points. The Nifty 50 price index uses the same entry and exit dates.

| Rule | Trades | Stock return after costs | Nifty 50, matched dates | Net excess | Beat Nifty | 95% block-bootstrap interval for mean excess |
|---|---:|---:|---:|---:|---:|---:|
| Top event rank | 250 | -0.38% | +0.19% | -0.57 pp | 42.8% | -0.98 pp to -0.17 pp |
| Top rank + price cross-check | 70 | -0.54% | +0.34% | -0.88 pp | 34.3% | -1.60 pp to -0.16 pp |

| Round-trip cost | Top event rank, average excess | Top rank + price cross-check, average excess |
|---|---:|---:|
| 0 bps | -0.07 pp | -0.38 pp |
| 30 bps | -0.37 pp | -0.68 pp |
| 50 bps | -0.57 pp | -0.88 pp |
| 75 bps | -0.82 pp | -1.13 pp |
| 100 bps | -1.07 pp | -1.38 pp |

With one position at a time, uninvested cash earning zero and full reinvestment, the top-rank strategy ended at **-67.68%**, the cross-check at **-33.65%**, and a continuous Nifty 50 price-index holding at **+61.32%**. This comparison includes differences in time invested.

## Uncapped baseline robustness

The age diagnostics in this section use whole days from the saved analysis decision time, as in the original benchmark. The table above uses elapsed time from publication for both arms.

- **Top event rank**. Median event age at selection was 59 calendar days. 179 of 250 selections used a filing older than 30 days. Shifting the fixed schedule forward two trading sessions gave -0.37 pp mean excess over 249 trades. Removing all dividend windows gave -0.59 pp over 226 trades. Against an equal-weight basket of the same five stocks at the same cost and matched dates, the mean excess was +0.02 pp.
- **Top rank + price cross-check**. Median event age at selection was 55 calendar days. 45 of 70 selections used a filing older than 30 days. Shifting the fixed schedule forward two trading sessions gave -0.36 pp mean excess over 54 trades. Removing all dividend windows gave -0.84 pp over 59 trades. Against an equal-weight basket of the same five stocks at the same cost and matched dates, the mean excess was -0.18 pp.

| Year | Top event rank, net excess | Top rank + price cross-check, net excess |
|---|---:|---:|
| 2021 | -0.87 pp (50 trades) | -0.88 pp (21 trades) |
| 2022 | -1.07 pp (49 trades) | -0.42 pp (21 trades) |
| 2023 | -0.91 pp (25 trades) | -1.44 pp (7 trades) |
| 2024 | -0.31 pp (40 trades) | -0.73 pp (11 trades) |
| 2025 | +0.03 pp (46 trades) | -2.02 pp (7 trades) |
| 2026 | -0.35 pp (40 trades) | -0.68 pp (3 trades) |

## Method and limits

- Fixed universe from the app configuration. 283 of 287 non-overlapping windows had full eligible inputs. Four windows that crossed a structural action were set aside for all arms. The base portfolio remained in cash on these dates. The test ends at the last complete scheduled five-session holding period in the October archive.
- NSE announcement subjects and broadcast timestamps identify the earliest eligible filing per company and explicit fiscal period. The current production feature, fusion, technical, screen and price-outlook functions performed the scoring. Structured exchange labels supplied the earnings event directly. This exercise leaves live LLM extraction, other event types and a broader point-in-time universe unvalidated.
- Replayed each decision at 23:59 IST using only closes and disclosures then available. Daily bars were treated as available at 20:00 IST on their trading date. Entry was the next observed NSE open and exit was the fifth session's close. The same five-symbol list is used in every year. It is not a historical constituent list.
- The study applies a flat 50 bps round-trip estimate for delivery fees and execution friction, with 0–100 bps sensitivity. The matched benchmark is a gross price index. Both series measure price return. The dividend sensitivity removes windows containing an ex-dividend date in any of the five names.
- Before resampling, each eligible entry and its comparison were paired on identical dates. The indicative 95% intervals resample four adjacent scheduled windows at a time, preserving cash gaps, with 3,000 resamples. The intervals apply to this limited historical sample.
- Compared all six instruments on five dated NSE archive samples. Maximum open-to-close difference was 0.0009 bps. Historical prices use Yahoo Finance's split-adjusted OHLC for the NSE. The stock feed contained a row on 15 January 2026, which was removed using NSE's capital-market holiday circular.

## Reproduce or inspect

- [Archived uncapped metrics](metrics.json) and [30-day cap metrics](metrics-age-30d.json)
- The local working copy under `reports/nse-desk-validation/` contains `replay.py`, the original chart and CSVs, and `sources/manifest.json` with the public input URLs and SHA-256 hashes. All 56 cached source files matched that manifest for this rerun. The source cache and replay outputs are gitignored.
- [NSE corporate announcements](https://www.nseindia.com/companies-listing/corporate-filings-announcements), [NSE historical price and index reports](https://www.nseindia.com/all-reports), [NSE trading holiday circular](https://nsearchives.nseindia.com/content/circulars/CMTR72260.pdf), [Yahoo Finance historical OHLC](https://finance.yahoo.com/quote/ASIANPAINT.NS/history/), and [example equity-delivery fees](https://zerodha.com/charges/).

From the repository root in PowerShell, with the local source cache present, run both replays without a provider connection:

```powershell
$env:PYTHONPATH = "src"
.venv/Scripts/python.exe reports/nse-desk-validation/replay.py --without-event-age
.venv/Scripts/python.exe reports/nse-desk-validation/replay.py
```

The commands write to `uncapped-rerun/` and `age-30d/` under the report directory. The uncapped rerun reproduced every archived metric.
