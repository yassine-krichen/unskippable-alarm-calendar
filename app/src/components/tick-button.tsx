import { cn } from '@/lib/utils';

interface TickButtonProps {
  checked: boolean;
  label: string;
  onChange: () => void;
  disabled?: boolean;
}

/** A round tick with a 44px touch target; the check draws itself when it is ticked. */
export function TickButton({ checked, label, onChange, disabled = false }: TickButtonProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className="group flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
    >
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
