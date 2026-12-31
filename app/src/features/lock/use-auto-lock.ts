import { useEffect } from 'react';

import { setPrivate } from './app-lock-plugin';
import { lock, useLockStore } from './lock-store';

const CHECK_EVERY_MS = 5_000;
const ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;

/** Whether it is time to lock, `idleMs` after the last touch or key. */
export function shouldLock(idleMs: number, lockAfterMin: number, hidden: boolean): boolean {
  if (lockAfterMin === 0) return hidden;
  return idleMs >= lockAfterMin * 60_000;
}

/** Locks after the set time without use, or on leaving when it is set to that. Timers sleep with the phone, so coming back checks too. */
export function useAutoLock(): void {
  const lockAfterMin = useLockStore((state) => state.record?.lockAfterMin ?? null);
  const enabled = lockAfterMin !== null;

  useEffect(() => setPrivate(enabled), [enabled]);

  useEffect(() => {
    if (lockAfterMin === null) return;
    let lastUsed = Date.now();
    const used = (): void => {
      // A touch that arrives after the time is up is what locks it, not what keeps it open.
      check();
      lastUsed = Date.now();
    };
    const check = (): void => {
      if (shouldLock(Date.now() - lastUsed, lockAfterMin, document.visibilityState === 'hidden')) lock();
    };
    // Unlocking with a finger touches nothing here, so it counts as use by itself.
    const stopFollowing = useLockStore.subscribe((state, previous) => {
      if (previous.locked && !state.locked) lastUsed = Date.now();
    });
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    ACTIVITY.forEach((name) => window.addEventListener(name, used, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', check);
    return () => {
      stopFollowing();
      window.clearInterval(timer);
      ACTIVITY.forEach((name) => window.removeEventListener(name, used, { capture: true }));
      document.removeEventListener('visibilitychange', check);
    };
  }, [lockAfterMin]);
}
