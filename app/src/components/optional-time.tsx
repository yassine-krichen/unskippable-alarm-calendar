import { XIcon } from 'lucide-react';

import { TimeInput } from '@/components/time-input';
import { Button } from '@/components/ui/button';

interface OptionalTimeProps {
  id: string;
  /** 'HH:mm', or '' for no time. */
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
}

/** A time that can be left out, with a way to clear it. */
export function OptionalTime({ id, value, onChange, invalid }: OptionalTimeProps) {
  return (
    <div className="flex items-center gap-1">
      <div className="min-w-0 flex-1">
        <TimeInput id={id} value={value} onChange={onChange} invalid={invalid} />
      </div>
      {value === '' ? null : (
        <Button type="button" variant="ghost" size="icon" aria-label="Clear time" onClick={() => onChange('')}>
          <XIcon />
        </Button>
      )}
    </div>
  );
}
