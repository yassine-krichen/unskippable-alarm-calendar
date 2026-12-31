import { useState } from 'react';

import { cn } from '@/lib/utils';

import { arc } from './art/ring';

interface TickButtonProps {
  checked: boolean;
  label: string;
  onChange: () => void;
  disabled?: boolean;
}

/** A round tick with a 44px touch target; the check draws itself when it is ticked, with a small burst around it. */
export function TickButton({ checked, label, onChange, disabled = false }: TickButtonProps) {
  // Only a tick made here bursts, not one that was already there when the list appeared.
  const [bursts, setBursts] = useState(0);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        if (!checked) setBursts((count) => count + 1);
        onChange();
      }}
      className="group relative flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
    >
      {bursts === 0 ? null : (
        <svg key={bursts} viewBox="0 0 100 100" fill="none" strokeWidth="9" strokeLinecap="round" aria-hidden="true" className="tick-burst pointer-events-none absolute inset-0 stroke-brand">
          {[0, 1, 2, 3, 4, 5, 6].map((ray) => (
            <path key={ray} d={arc(44, ray / 7 - 0.012, ray / 7 + 0.012)} />
          ))}
        </svg>
      )}
      <span
        className={cn(
          'flex size-5 items-center justify-center rounded-full border-[1.5px] transition-[background-color,border-color,transform] duration-200 group-active:scale-90 motion-reduce:transition-none',
          checked ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/60 group-hover:border-foreground'
        )}
      >
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path
            d="M3.5 8.5 6.7 11.5 12.5 4.8"
            pathLength={1}
            className="transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none"
            style={{ strokeDasharray: 1, strokeDashoffset: checked ? 0 : 1 }}
          />
        </svg>
      </span>
    </button>
  );
}
