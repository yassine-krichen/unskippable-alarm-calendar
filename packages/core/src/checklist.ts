import { PARTIAL_PERCENTS, type PartialPercent } from './partial';

/**
 * Checklists live in an alarm's notes, so they need no column, reach every device and engine as before, and can
 * be edited as plain text: a line starting with "- " (or "[ ] ") is one item, every other line is free text.
 */
const ITEM_LINE = /^\s*(?:- |\[[ xX]?\]\s*)(.*\S)\s*$/;

export interface Checklist {
  items: string[];
  /** The notes without the item lines. */
  text: string;
}

export function parseChecklist(notes: string | null | undefined): Checklist {
  const items: string[] = [];
  const rest: string[] = [];
  for (const line of (notes ?? '').split(/\r?\n/)) {
    const match = ITEM_LINE.exec(line);
    if (match) items.push(match[1]!);
    else rest.push(line);
  }
  return { items, text: rest.join('\n').trim() };
}

/** What a list with some of its items ticked counts as: the nearest quarter, but never all of it while one is open. */
export function suggestedPercent(ticked: number, total: number): PartialPercent | 100 | null {
  if (total <= 0 || ticked <= 0) return null;
  if (ticked >= total) return 100;
  const quarter = Math.min(3, Math.max(1, Math.round((ticked / total) * 4)));
  return PARTIAL_PERCENTS[quarter - 1] ?? 25;
}

/** Notes made of the items followed by the free text; blank items are dropped. Null when both are empty. */
export function composeNotes(text: string, items: readonly string[]): string | null {
  const lines = items
    .map((item) => item.replace(/\s+/g, ' ').trim())
    .filter((item) => item !== '')
    .map((item) => `- ${item}`);
  const notes = [lines.join('\n'), text.trim()].filter((part) => part !== '').join('\n\n');
  return notes === '' ? null : notes;
}
