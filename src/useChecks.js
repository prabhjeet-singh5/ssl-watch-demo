import { useCallback, useState } from "react";

// Small batches, so one slow site doesn't hold up the others.
const REQUESTS = 20;
const MAX_BATCH = 25;

/** Runs live certificate checks and keeps the latest result for each domain. */
export function useChecks() {
  const [results, setResults] = useState({});
  const [checkedAt, setCheckedAt] = useState(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");

  const runCheck = useCallback(async domains => {
    if (!domains.length) return;
    setChecking(true);
    setError("");
    const size = Math.min(MAX_BATCH, Math.ceil(domains.length / REQUESTS));
    const batches = Array.from({ length: Math.ceil(domains.length / size) }, (_, i) => domains.slice(i * size, (i + 1) * size));
    const done = await Promise.allSettled(batches.map(async batch => {
      const response = await fetch(`/api/check?domains=${encodeURIComponent(batch.join(","))}`);
      if (!response.ok) throw new Error(`error ${response.status}`);
      const data = await response.json();
      setResults(previous => ({ ...previous, ...Object.fromEntries(data.results.map(item => [item.domain, item])) }));
    }));
    if (done.some(item => item.status === "fulfilled")) setCheckedAt(new Date());
    const failed = done.find(item => item.status === "rejected");
    if (failed) setError(`The live check didn't finish (${failed.reason.message}). Press Check again to retry.`);
    setChecking(false);
  }, []);

  return { results, checkedAt, checking, error, runCheck };
}
