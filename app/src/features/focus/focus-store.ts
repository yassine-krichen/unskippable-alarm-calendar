import type { FocusStatus, WaitingAnswer, WaitingItem } from '@alarm-calendar/core';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { create } from 'zustand';

import { getAlarmAdapter } from '@/features/alarm-adapter/create-alarm-adapter';
import { loadRecentCompletions } from '@/features/completions/completions-store';
import { subscribeAppResume } from '@/lib/app-resume';

const REFRESH_MS = 5_000;

/** Null until the engine answered, and always null in the browser, which has no engine to hold anything. */
export const useFocusStore = create<{ status: FocusStatus | null }>(() => ({ status: null }));

export async function refreshFocus(): Promise<void> {
  try {
    useFocusStore.setState({ status: await getAlarmAdapter().getFocusStatus() });
  } catch {
    // An older engine without focus mode: the controls stay hidden.
    useFocusStore.setState({ status: null });
  }
}

/** Keeps the status fresh while a screen shows it: the engine can start, end or fill a focus by itself (tray, clock). */
export function useFocusStatus(): FocusStatus | null {
  useEffect(() => {
    const refresh = (): void => {
      if (document.visibilityState === 'visible') void refreshFocus();
    };
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    const stopResume = subscribeAppResume(refresh);
    return () => {
      clearInterval(timer);
      stopResume();
    };
  }, []);
  return useFocusStore((state) => state.status);
}

export async function startFocus(minutes: number | null): Promise<void> {
  try {
    await getAlarmAdapter().startFocus(minutes);
  } catch {
    toast.error("Couldn't start focus. Your alarms ring as usual.");
  }
  await refreshFocus();
}

export async function stopFocus(): Promise<void> {
  try {
    await getAlarmAdapter().stopFocus();
  } catch {
    toast.error("Couldn't stop focus. Try again.");
  }
  await refreshFocus();
}

export function waitingId(item: Pick<WaitingItem, 'eventId' | 'occurrenceAt'>): string {
  return `${item.eventId}@${item.occurrenceAt}`;
}

export async function answerWaiting(item: WaitingItem, answer: WaitingAnswer): Promise<void> {
  try {
    const answered = await getAlarmAdapter().answerWaiting(waitingId(item), answer);
    if (!answered) toast.info(`${item.title} was already answered.`);
    else void loadRecentCompletions();
  } catch {
    toast.error("Couldn't save that. Try again.");
  }
  await refreshFocus();
}
