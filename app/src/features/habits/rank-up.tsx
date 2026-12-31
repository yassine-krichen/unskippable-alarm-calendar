import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { hapticSuccess } from '@/lib/haptics';

import { useHabitCompletionsStore } from './habits-store';
import { rankUps, readSeenRanks, writeSeenRanks, type RankUp } from './rank-ups';
import { TIER_META } from './tier-meta';
import { TierMedal } from './tier-medal';
import { useHabitsReport } from './use-habits-report';

const PIECES = Array.from({ length: 21 }, (_, index) => ({ angle: (index * 360) / 21 + (index % 3) * 6, far: 88 + (index % 4) * 16, brand: index % 3 === 0 }));

/** Says so, once per device, when a habit reaches a higher rank. Lives in the app's frame, over whatever screen is open. */
export function RankUpCelebration() {
  const view = useHabitsReport();
  const ready = useHabitCompletionsStore((state) => state.status === 'ready' && !state.reloading);
  const [ups, setUps] = useState<readonly RankUp[]>([]);
  const habits = view?.report.habits;

  useEffect(() => {
    // Without the whole history a rank is not one: nothing is compared or remembered until it is loaded.
    if (!ready || habits === undefined || habits.length === 0) return;
    const seen = readSeenRanks();
    const risen = rankUps(seen, habits);
    writeSeenRanks(seen, habits);
    if (risen.length === 0) return;
    setUps(risen);
    hapticSuccess();
  }, [ready, habits]);

  const top = ups[0];
  return (
    <Dialog open={top !== undefined} onOpenChange={(open) => (open ? undefined : setUps([]))}>
      <DialogContent className="flex flex-col items-center gap-4 overflow-hidden py-8 text-center sm:max-w-sm">
        {top === undefined ? null : (
          <>
            <div className="relative flex size-44 items-center justify-center">
              {PIECES.map(({ angle, far, brand }) => (
                <span
                  key={angle}
                  aria-hidden="true"
                  className="rank-piece absolute size-2.5 rounded-[3px]"
                  style={{ '--turn': `${angle}deg`, '--far': `${far}px`, backgroundColor: brand ? 'var(--brand)' : 'color-mix(in oklab, var(--foreground) 45%, transparent)' } as React.CSSProperties}
                />
              ))}
              <TierMedal tier={top.to} className="rank-medal size-32" />
            </div>
            <div className="flex flex-col gap-1">
              <DialogTitle className="text-2xl font-semibold tracking-tight">{TIER_META[top.to].label}</DialogTitle>
              <DialogDescription>
                {top.title} went up from {TIER_META[top.from].label}.
                {ups.slice(1).map((up) => ` ${up.title} is ${TIER_META[up.to].label} now.`)}
              </DialogDescription>
            </div>
            <Button className="w-full max-w-48" onClick={() => setUps([])}>
              Nice
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
