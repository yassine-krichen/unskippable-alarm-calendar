import type { HabitTier } from '@alarm-calendar/core';

import { SegmentRing } from '@/components/art/ring';
import { cn } from '@/lib/utils';

import { TIER_META } from './tier-meta';

/** How many of the ring's seven segments a rank has filled. */
const FILLED: Record<HabitTier, number> = { unranked: 0, bronze: 2, silver: 3, gold: 5, platinum: 6, diamond: 7 };

/** A rank as a drawing: the logo's ring, filling up with the rank, around its icon. The name is said next to it. */
export function TierMedal({ tier, className, iconClassName }: { tier: HabitTier; className?: string; iconClassName?: string }) {
  const { icon: Icon, iconClass } = TIER_META[tier];
  return (
    <SegmentRing
      className={cn('size-10', className)}
      segments={Array.from({ length: 7 }, (_, index) => (index < FILLED[tier] ? cn('stroke-current', iconClass) : 'stroke-foreground/12'))}
    >
      <Icon className={cn('size-[42%]', iconClass, iconClassName)} aria-hidden="true" />
    </SegmentRing>
  );
}
