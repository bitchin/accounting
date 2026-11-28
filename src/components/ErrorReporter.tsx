"use client";
import { useEffect } from "react";

export function reportError(e: unknown, digest?: string) {
  const err = e instanceof Error ? e : new Error(String(e));
  try {
    navigator.sendBeacon?.("/api/log", new Blob([JSON.stringify({ message: err.message, stack: err.stack, digest, url: location.pathname + location.search })], { type: "application/json" }));
  } catch {}
}

/** Хваща грешките в браузъра и ги записва в дневника на сървъра. */
export default function ErrorReporter() {
  useEffect(() => {
    const onErr = (ev: ErrorEvent) => reportError(ev.error ?? ev.message);
    const onRej = (ev: PromiseRejectionEvent) => reportError(ev.reason);
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);
    return () => { window.removeEventListener("error", onErr); window.removeEventListener("unhandledrejection", onRej); };
  }, []);
  return null;
}
