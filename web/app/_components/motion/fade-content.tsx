"use client";

// Adapted from React Bits FadeContent by David Haz. See THIRD_PARTY_NOTICES.md.
import { useEffect, useRef, type ReactNode } from "react";
import styles from "./motion.module.css";

export function FadeContent({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || !("IntersectionObserver" in window) ||
      !matchMedia("(prefers-reduced-motion: no-preference)").matches) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      element.dataset.revealed = "true";
      observer.disconnect();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return <div ref={ref} className={`${styles.fade} ${className ?? ""}`}>{children}</div>;
}
