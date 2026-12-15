import { describe, expect, it } from 'vitest';

import { composeNotes, parseChecklist } from './checklist';

describe('checklist in notes', () => {
  it('reads dash and bracket lines as items and keeps the other lines as text', () => {
    const notes = 'full body A.\n- pull-ups 6-10\n[ ] pushups 8-12\nrest 2 min';
    expect(parseChecklist(notes)).toEqual({ items: ['pull-ups 6-10', 'pushups 8-12'], text: 'full body A.\nrest 2 min' });
  });

  it('has no items for plain notes, a hyphenated word or an empty value', () => {
    expect(parseChecklist('wake-up - then go').items).toEqual([]);
    expect(parseChecklist(null)).toEqual({ items: [], text: '' });
  });

  it('round-trips through composeNotes and drops blank items', () => {
    const notes = composeNotes('tips', ['a', '  ', 'b']);
    expect(notes).toBe('- a\n- b\n\ntips');
    expect(parseChecklist(notes)).toEqual({ items: ['a', 'b'], text: 'tips' });
    expect(composeNotes('', [])).toBeNull();
  });
});
