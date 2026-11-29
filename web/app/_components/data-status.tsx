"use client";

import { useEffect, useState } from "react";
import { Clock3 } from "lucide-react";
import type { Api } from "./types";
import { formatIst } from "./ui";

const staleAfter = 26 * 60 * 60 * 1000;

type Status = { latest_bars: Record<string, string> };
type BannerState = { timestamp: string | null; stale: boolean };

export function RefreshSchedule() {
  return <>Data refreshes automatically each evening after NSE close.</>;
}

export function DataStatus({ api, readOnly }: { api: Api; readOnly: boolean }) {
  const [status, setStatus] = useState<BannerState | null>(null);

  useEffect(() => {
    let active = true;
    api<Status>("status").then(data => {
      const latest = Math.max(-Infinity, ...Object.values(data.latest_bars ?? {}).map(Date.parse).filter(Number.isFinite));
      if (active) setStatus(Number.isFinite(latest)
        ? { timestamp: new Date(latest).toISOString(), stale: Date.now() - latest > staleAfter }
        : { timestamp: null, stale: true });
    }).catch(() => { if (active) setStatus({ timestamp: null, stale: true }); });
    return () => { active = false; };
  }, [api]);

  return <aside className="data-status" data-state={!status ? "pending" : status.stale ? "stale" : "current"} aria-label="Data freshness">
    <div className="data-status-inner" role="status">
      <Clock3 size={16} aria-hidden="true" />
      <div>{status?.timestamp
        ? <><strong>Data as of <time dateTime={status.timestamp}>{formatIst(status.timestamp)}</time></strong>{status.stale && <span className="data-stale"> · More than 26 hours old</span>}</>
        : <strong>{status ? "Data freshness unavailable" : "Checking data freshness…"}</strong>}
        {readOnly && <span className="data-schedule"><RefreshSchedule /></span>}
      </div>
    </div>
  </aside>;
}
