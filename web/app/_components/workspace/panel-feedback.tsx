"use client";

import { LoaderCircle } from "lucide-react";
import { type ReactNode, useState } from "react";

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function execute(work: () => Promise<void>) {
    setBusy(true); setError("");
    try { await work(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "The request could not be completed"); }
    finally { setBusy(false); }
  }
  return { busy, error, execute };
}

export function ErrorMessage({ message }: { message: string }) {
  return message ? <div className="alert error" role="alert">{message}</div> : null;
}

export function Submit({ busy, children, disabled, label }: { busy: boolean; children: ReactNode; disabled?: boolean; label?: string }) {
  return <button type="submit" className="button primary" aria-label={label} disabled={busy || disabled}>{busy && <LoaderCircle className="spin" size={16} aria-hidden="true" />}{busy ? "Working…" : children}</button>;
}

export function Loading({ text }: { text: string }) {
  return <p className="loading-line" role="status"><LoaderCircle className="spin" size={18} aria-hidden="true" />{text}</p>;
}
