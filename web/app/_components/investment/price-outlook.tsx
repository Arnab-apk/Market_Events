import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { InvestmentDesk } from "../../_lib/investment-desk";
import { signedPercent } from "../types";
import { formatIst } from "../ui";
import styles from "./investment-workspace.module.css";

type Trial = { origin: string; end: string; estimate: number; realized: number };
type Forecast = {
  company_id: string;
  name: string;
  last_session: string | null;
  sessions: number;
  training_windows: number;
  forecast_return: number | null;
  model_mae: number | null;
  flat_mae: number | null;
  trials: Trial[];
  reason: string | null;
};
export type Outlook = { horizon: number; model: string; rows: Forecast[] };

function errorLabel(value: number | null) {
  return value == null ? "—" : `${(100 * value).toFixed(2)} pp`;
}

function beatsBaseline(row: Forecast) {
  return row.forecast_return !== null && row.model_mae !== null && row.flat_mae !== null && row.model_mae < row.flat_mae;
}

function ForecastRow({ row, selected }: { row: Forecast; selected: boolean }) {
  const change = row.forecast_return;
  const Icon = !change ? Minus : change > 0 ? ArrowUpRight : ArrowDownRight;
  const verdict = row.reason ?? (beatsBaseline(row) ? "Lower historical error" : "No improvement over flat");
  return <tr data-selected={selected}>
    <th scope="row">{row.name}<small>{row.sessions} saved sessions</small></th>
    <td className={styles.number}>{change != null && <Icon size={15} aria-hidden="true" />}{signedPercent(change)}</td>
    <td className={styles.number}>{errorLabel(row.model_mae)}</td>
    <td className={styles.number}>{errorLabel(row.flat_mae)}</td>
    <td>{verdict}</td>
  </tr>;
}

function TrialDetails({ row }: { row: Forecast }) {
  const scale = Math.max(0.001, ...row.trials.flatMap(trial => [Math.abs(trial.realized), Math.abs(trial.estimate)]));
  return <details className={styles.trials}>
    <summary>{row.name} · {row.trials.length} historical test windows</summary>
    <p>{row.training_windows} windows in the current fit{row.last_session && ` · Last close ${formatIst(row.last_session)}`}.</p>
    <div className={styles.history} role="table" aria-label={`Historical five-session predictions for ${row.name}`}>
      <div role="row" className={styles.trialHead}>
        <span role="columnheader">Test ended</span><span role="columnheader">Estimated</span><span role="columnheader">Observed</span>
      </div>
      {row.trials.map(trial => <div role="row" key={trial.origin}>
        <time role="cell" dateTime={trial.end}>{new Intl.DateTimeFormat("en-IN", {
          day: "numeric", month: "short", timeZone: "Asia/Kolkata",
        }).format(new Date(trial.end))}</time>
        <span role="cell" className={styles.trialEstimate}>
          <i aria-hidden="true" style={{ width: `${Math.abs(trial.estimate) / scale * 100}%` }} />{signedPercent(trial.estimate)}
        </span>
        <span role="cell" className={styles.trialRealized}>
          <i aria-hidden="true" style={{ width: `${Math.abs(trial.realized) / scale * 100}%` }} />{signedPercent(trial.realized)}
        </span>
      </div>)}
    </div>
  </details>;
}

export function PriceOutlook({ outlook, desk, error, loading, activeCompanyId, onRetry }: {
  outlook: Outlook | null; desk: InvestmentDesk | null; error?: string; loading: boolean; activeCompanyId: string | null; onRetry: () => void;
}) {
  const rows = outlook?.rows ?? [];
  const forecasts = new Map(rows.map(row => [row.company_id, row]));
  const overlap = desk?.candidates.find(candidate => {
    const row = forecasts.get(candidate.instrumentId);
    return candidate.shortlisted && row && (row.forecast_return ?? 0) > 0 && beatsBaseline(row);
  });
  const selected = rows.find(row => row.company_id === activeCompanyId && row.trials.length) ??
    rows.find(row => row.trials.length);
  return <section className={styles.outlook} aria-labelledby="price-outlook-title">
    <header className={styles.outlookHeading}>
      <div><h2 id="price-outlook-title">Five-session price outlook</h2>
        <p>Estimated close-to-close move from past five-session returns. Compare historical errors with a 0% estimate.</p></div>
      {outlook && <span className={styles.version}>{outlook.model}</span>}
    </header>
    {loading && <p role="status" className={styles.outlookNotice}>Calculating price outlook…</p>}
    {error && <div className={styles.outlookNotice}><p role="alert">Price outlook unavailable. {error}</p>
      <button type="button" className="button secondary" onClick={onRetry}>Retry outlook</button></div>}
    {outlook && rows.length === 0 && <p className={styles.outlookNotice}>The active universe has no companies to forecast.</p>}
    {desk && rows.length > 0 && <aside className={styles.overlap} aria-label="Event and price cross-check">
      <strong>{overlap ? `Highest-ranked overlap · ${overlap.name}` : "No candidate passed both checks"}</strong>
      <p>The cross-check requires a place on the event shortlist, a positive estimate and lower historical error than the 0% baseline.</p>
    </aside>}
    {rows.length > 0 && <div className={styles.outlookTable} tabIndex={0} role="region" aria-label="Price outlook comparison">
      <table>
        <thead><tr><th scope="col">Company</th><th scope="col">Estimate</th><th scope="col">Model error</th>
          <th scope="col">Flat error</th><th scope="col">Historical result</th></tr></thead>
        <tbody>{rows.map(row => <ForecastRow key={row.company_id} row={row} selected={row.company_id === activeCompanyId} />)}</tbody>
      </table>
    </div>}
    {selected && <TrialDetails key={selected.company_id} row={selected} />}
    {rows.some(row => row.forecast_return != null) && <p className={styles.note}>
      Estimates exclude trading costs. The error comparison describes historical test windows. Live-market performance needs independent validation.
    </p>}
  </section>;
}
