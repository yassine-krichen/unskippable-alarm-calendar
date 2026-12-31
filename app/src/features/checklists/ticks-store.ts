import { create } from 'zustand';

/**
 * Which checklist items are ticked, per alarm and day, on this device only: a tick is a note to yourself
 * during a workout, not a record. Days older than a week are dropped.
 */
const STORAGE_KEY = 'alarm-calendar.checklist-ticks';
const KEEP_DAYS = 7;

type Ticks = Record<string, string[]>;

export const tickKey = (day: string, eventId: string): string => `${day}|${eventId}`;

function read(): Ticks {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? '{}');
    return typeof value === 'object' && value !== null ? (value as Ticks) : {};
  } catch {
    return {};
  }
}

export function pruneTicks(ticks: Ticks, day: string): Ticks {
  const oldest = new Date(Date.parse(`${day}T00:00:00Z`) - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  return Object.fromEntries(Object.entries(ticks).filter(([key]) => key.slice(0, 10) >= oldest));
}

interface TicksState {
  ticks: Ticks;
  /** Items are identified by their text, so editing or reordering the list keeps the right ones ticked. */
  toggle: (day: string, eventId: string, item: string) => void;
}

export const useTicksStore = create<TicksState>((set) => ({
  ticks: read(),
  toggle: (day, eventId, item) =>
    set((state) => {
      const key = tickKey(day, eventId);
      const current = state.ticks[key] ?? [];
      const next = current.includes(item) ? current.filter((value) => value !== item) : [...current, item];
      const ticks = pruneTicks({ ...state.ticks, [key]: next }, day);
      try {
        globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(ticks));
      } catch {
        // Ticks still work for this session.
      }
      return { ticks };
    }),
}));
