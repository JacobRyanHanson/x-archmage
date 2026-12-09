import { useEffect, useState } from 'react';

/** a tick lands this late on purpose: a timer that fires a hair early would still show the second before */
const SLACK_MS = 5;

/**
 * The time now, updated every `intervalMs` while `enabled`. The ticks fall on `origin` plus whole intervals (a
 * countdown's start, so its whole seconds change exactly when shown), not every few milliseconds just in case.
 */
export function useNow(intervalMs: number, enabled = true, origin = 0): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    let timer = 0;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      const into = (((t - origin) % intervalMs) + intervalMs) % intervalMs;
      timer = window.setTimeout(tick, intervalMs - into + SLACK_MS);
    };
    // at once: a new origin (a restarted countdown) shows without waiting for the next tick
    timer = window.setTimeout(tick, 0);
    return () => window.clearTimeout(timer);
  }, [intervalMs, enabled, origin]);
  return now;
}
