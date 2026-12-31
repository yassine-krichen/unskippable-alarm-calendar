import { cn } from '@/lib/utils';

import { MARK_DAYS, MARK_TODAY, SMALL_MARK_TODAY, SMALL_MARK_WEEK } from './brand-paths';

interface BrandMarkProps {
  className?: string;
  /** The full cut, with every day on its own. For 32 px and up: below that the gaps close. */
  full?: boolean;
  /** Today's segment slides back into the ring, e.g. once the app is unlocked. */
  settled?: boolean;
}

/** The app's mark (docs/brand): a week as a clock face in the text color, with today, in orange, out of line. */
export function BrandMark({ className, full = false, settled = false }: BrandMarkProps) {
  return (
    <svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" className={cn('overflow-visible', className)}>
      {full ? MARK_DAYS.map((day) => <path key={day} d={day} />) : <path d={SMALL_MARK_WEEK} />}
      <path
        d={full ? MARK_TODAY : SMALL_MARK_TODAY}
        className={cn('fill-brand transition-transform duration-500 ease-out', settled && '-translate-x-[20px] translate-y-[20px]')}
      />
    </svg>
  );
}
