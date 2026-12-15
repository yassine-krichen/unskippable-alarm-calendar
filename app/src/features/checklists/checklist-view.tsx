import { parseChecklist } from '@alarm-calendar/core';

import { Checkbox } from '@/components/ui/checkbox';
import { hapticSelection } from '@/lib/haptics';
import { cn } from '@/lib/utils';

import { tickKey, useTicksStore } from './ticks-store';

/** The checklist of an alarm's notes with big rows to tick, and the free text under it. */
export function ChecklistView({ eventId, day, notes }: { eventId: string; day: string; notes: string | null }) {
  const { items, text } = parseChecklist(notes);
  const ticked = useTicksStore((state) => state.ticks[tickKey(day, eventId)]);
  const toggle = useTicksStore((state) => state.toggle);

  return (
    <div className="flex flex-col gap-3">
      {items.length > 0 ? (
        <ul className="flex flex-col">
          {items.map((item, index) => {
            const checked = ticked?.includes(item) ?? false;
            return (
              <li key={`${index}-${item}`}>
                <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-base">
                  <Checkbox
                    className="mt-0.5 size-5"
                    checked={checked}
                    onCheckedChange={() => {
                      hapticSelection();
                      toggle(day, eventId, item);
                    }}
                  />
                  <span className={cn(checked && 'text-muted-foreground line-through')}>{item}</span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : null}
      {text !== '' ? <p className="text-sm whitespace-pre-wrap text-muted-foreground">{text}</p> : null}
    </div>
  );
}
