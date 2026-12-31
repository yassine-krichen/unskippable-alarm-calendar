import { PlusIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';

/**
 * The phone layout's add button: 56px, bottom right, just above the tab bar. Quick add on Today, a new alarm on the
 * Calendar; the desktop layout has both in its sidebar and header instead.
 */
export function AddFab({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      className="fixed right-4 bottom-[calc(var(--tab-bar-h,0px)+1rem)] z-40 size-14 rounded-full shadow-lg [&_svg:not([class*='size-'])]:size-6"
      aria-label={label}
      onClick={onClick}
    >
      <PlusIcon />
    </Button>
  );
}
