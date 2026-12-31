import { MISS_NOTE_MAX, missReasonsFor } from '@alarm-calendar/core';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

interface ReasonPickerProps {
  prayer: boolean;
  disabled?: boolean;
  onPick: (reason: string, note: string | null) => void;
  /** The person moved to a further choice ("Other"): the alarm screen restarts its silence. */
  onOpenOther?: () => void;
}

/** Why it didn't happen: one tap for a listed reason, or "Other" with a few words. */
export function ReasonPicker({ prayer, disabled = false, onPick, onOpenOther }: ReasonPickerProps) {
  const [other, setOther] = useState(false);
  const [note, setNote] = useState('');

  if (other) {
    return (
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (note.trim() !== '') onPick('other', note.trim());
        }}
      >
        <Textarea
          autoFocus
          aria-label="What got in the way"
          placeholder="What got in the way?"
          maxLength={MISS_NOTE_MAX}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={() => setOther(false)}>
            Back
          </Button>
          <Button type="submit" className="flex-1" disabled={disabled || note.trim() === ''}>
            Save reason
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="@container">
      <div className="grid grid-cols-2 gap-2 @md:grid-cols-3" role="group" aria-label="Reason">
        {missReasonsFor(prayer).map((reason) => (
          <Button
            key={reason.id}
            type="button"
            variant="outline"
            disabled={disabled}
            className="h-auto min-h-11 whitespace-normal py-2"
            onClick={() => {
              if (reason.id !== 'other') {
                onPick(reason.id, null);
                return;
              }
              setOther(true);
              onOpenOther?.();
            }}
          >
            {reason.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
