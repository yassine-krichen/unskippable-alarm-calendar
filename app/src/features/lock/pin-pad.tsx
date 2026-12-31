import { DeleteIcon, FingerprintIcon } from 'lucide-react';
import { useEffect } from 'react';

import { Button } from '@/components/ui/button';
import { hapticSelection } from '@/lib/haptics';
import { cn } from '@/lib/utils';

import { PIN_LENGTH } from './pin';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

interface PinPadProps {
  value: string;
  onChange: (value: string) => void;
  /** Called with the whole PIN as soon as the last digit is in. */
  onComplete: (pin: string) => void;
  disabled?: boolean;
  /** Changes with every wrong try, which shakes the dots. */
  wrong?: number;
  onBiometric?: () => void;
}

/** Four dots and a number pad; the keyboard works too. The digits are never shown or put in a field. */
export function PinPad({ value, onChange, onComplete, disabled = false, wrong = 0, onBiometric }: PinPadProps) {
  function add(digit: string): void {
    if (disabled || value.length >= PIN_LENGTH) return;
    hapticSelection();
    const next = value + digit;
    onChange(next);
    if (next.length === PIN_LENGTH) onComplete(next);
  }
  const remove = (): void => onChange(value.slice(0, -1));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (/^\d$/.test(event.key)) add(event.key);
      else if (event.key === 'Backspace') remove();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const key = 'h-16 w-full rounded-2xl text-2xl font-medium tabular-nums md:h-14';
  return (
    <div className="flex w-full max-w-72 flex-col items-center gap-8">
      <p key={wrong} className={cn('flex gap-4', wrong > 0 && 'pin-shake')} role="status" aria-label={`${value.length} of ${PIN_LENGTH} digits`}>
        {Array.from({ length: PIN_LENGTH }, (_, index) => (
          <span
            key={index}
            aria-hidden="true"
            className={cn('size-4 rounded-[5px] border-2 transition-[background-color,border-color,transform] duration-150', index < value.length ? 'scale-110 border-brand bg-brand' : 'border-muted-foreground/50')}
          />
        ))}
      </p>
      <div className="grid w-full grid-cols-3 gap-2.5">
        {KEYS.map((digit) => (
          <Button key={digit} type="button" variant="secondary" className={key} disabled={disabled} onClick={() => add(digit)}>
            {digit}
          </Button>
        ))}
        {onBiometric === undefined ? (
          <span />
        ) : (
          <Button type="button" variant="ghost" className={key} aria-label="Use your fingerprint or face" onClick={onBiometric}>
            <FingerprintIcon className="size-7" />
          </Button>
        )}
        <Button type="button" variant="secondary" className={key} disabled={disabled} onClick={() => add('0')}>
          0
        </Button>
        <Button type="button" variant="ghost" className={key} aria-label="Delete the last digit" disabled={value === ''} onClick={remove}>
          <DeleteIcon className="size-6" />
        </Button>
      </div>
    </div>
  );
}
