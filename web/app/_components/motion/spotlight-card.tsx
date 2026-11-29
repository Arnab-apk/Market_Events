"use client";

// Adapted from React Bits SpotlightCard by David Haz. See THIRD_PARTY_NOTICES.md.
import type { PointerEvent, ReactNode } from "react";
import styles from "./motion.module.css";

export function SpotlightCard({ children, className }: { children: ReactNode; className?: string }) {
  function pointAt(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || !matchMedia("(prefers-reduced-motion: no-preference)").matches) return;
    const card = event.currentTarget;
    const bounds = card.getBoundingClientRect();
    card.style.setProperty("--spotlight-x", `${event.clientX - bounds.left}px`);
    card.style.setProperty("--spotlight-y", `${event.clientY - bounds.top}px`);
  }

  return <div onPointerMove={pointAt} className={`${styles.spotlight} ${className ?? ""}`}>
    <div className={styles.content}>{children}</div>
  </div>;
}
