import { AlarmClockIcon } from 'lucide-react';

/** The app's mark, drawn in the current text color. */
export function BrandMark({ className }: { className?: string }) {
  return <AlarmClockIcon className={className} aria-hidden="true" />;
}
