import { useEffect, useState } from 'react';

const NOW_TICK_MS = 60_000;

/**
 * The current time, refreshed every minute, so something crossing a deadline (a grace window, an exam) shows up. A
 * countdown in seconds asks for a shorter tick.
 */
export function useNow(tickMs: number = NOW_TICK_MS): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), tickMs);
    return () => clearInterval(timer);
  }, [tickMs]);
  return now;
}
