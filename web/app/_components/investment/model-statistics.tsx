import { format, human, type Run } from "../types";
import styles from "./investment-inspector.module.css";

type Call = Run["calls"][number];

function groupCalls(calls: Call[]): Call[][] {
  const groups = new Map<string, Call[]>();
  for (const call of calls) {
    const key = JSON.stringify([call.provider, call.model, call.mode]);
    const group = groups.get(key) ?? [];
    group.push(call);
    groups.set(key, group);
  }
  return [...groups.values()];
}

function tokens(calls: Call[], field: "input_tokens" | "output_tokens") {
  const known = calls.flatMap(call => call[field] == null ? [] : [call[field]]);
  if (known.length === 0) return "Unavailable";
  const total = format(known.reduce((sum, count) => sum + count, 0));
  return known.length === calls.length ? total : `${total} from ${known.length} of ${calls.length} calls`;
}

export function ModelStatistics({ calls }: { calls: Call[] }) {
  return <section className={styles.modelStatistics} aria-labelledby="model-statistics-title">
    <h4 id="model-statistics-title">Model statistics</h4>
    {calls.length === 0 ? <p>No model calls were recorded for this analysis.</p> : <>
      <p>{calls.length} recorded {calls.length === 1 ? "call" : "calls"} · {format(calls.reduce((sum, call) => sum + call.latency_ms, 0), 1)} ms summed call time</p>
      <ul>{groupCalls(calls).map(group => {
        const { provider, model, mode } = group[0];
        return <li key={JSON.stringify([provider, model, mode])}>
          <strong>{model}</strong><span>{provider} · {human(mode)} · {group.length} {group.length === 1 ? "call" : "calls"}</span>
          <span>Input tokens {tokens(group, "input_tokens")} · Output tokens {tokens(group, "output_tokens")}</span>
        </li>;
      })}</ul>
    </>}
  </section>;
}
