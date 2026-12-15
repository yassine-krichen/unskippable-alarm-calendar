import { composeNotes, parseChecklist } from '@alarm-calendar/core';
import { ArrowUpIcon, PlusIcon, XIcon } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

interface ChecklistEditorProps {
  /** The alarm's notes; the items are its "- " lines. */
  value: string;
  onChange: (notes: string) => void;
  notesId: string;
}

/** Edits the notes as two things: a checklist of rows, and the free text. */
export function ChecklistEditor({ value, onChange, notesId }: ChecklistEditorProps) {
  // Local so a row being typed (still blank, or with a trailing space) is not rewritten under the cursor.
  const [items, setItems] = useState(() => parseChecklist(value).items);
  const [text, setText] = useState(() => parseChecklist(value).text);

  function update(nextItems: string[], nextText: string = text): void {
    setItems(nextItems);
    setText(nextText);
    onChange(composeNotes(nextText, nextItems) ?? '');
  }

  function moveUp(index: number): void {
    const next = [...items];
    [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
    update(next);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2" role="group" aria-label="Checklist">
        <span className="text-sm font-medium">Checklist</span>
        {items.map((item, index) => (
          <div key={index} className="flex items-center gap-1">
            <Input
              aria-label={`Item ${index + 1}`}
              value={item}
              autoFocus={item === ''}
              onChange={(event) => update(items.map((current, i) => (i === index ? event.target.value : current)))}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                update([...items.slice(0, index + 1), '', ...items.slice(index + 1)]);
              }}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={index === 0}
              aria-label={`Move item ${index + 1} up`}
              onClick={() => moveUp(index)}
            >
              <ArrowUpIcon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove item ${index + 1}`}
              onClick={() => update(items.filter((_, i) => i !== index))}
            >
              <XIcon />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" className="self-start" onClick={() => update([...items, ''])}>
          <PlusIcon data-icon="inline-start" />
          Add item
        </Button>
      </div>
      <label htmlFor={notesId} className="text-sm font-medium">
        Notes
      </label>
      <Textarea id={notesId} value={text} onChange={(event) => update(items, event.target.value)} />
    </div>
  );
}
