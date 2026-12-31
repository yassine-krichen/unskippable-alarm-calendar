import { create } from 'zustand';

/** What quick add makes: a to-do, something to buy, or a one-off alarm (a delivery, an errand). */
export type QuickAddKind = 'todo' | 'buy' | 'event';

interface QuickAddState {
  open: boolean;
  kind: QuickAddKind;
}

export const useQuickAddStore = create<QuickAddState>(() => ({ open: false, kind: 'todo' }));

export function openQuickAdd(kind: QuickAddKind = 'todo'): void {
  useQuickAddStore.setState({ open: true, kind });
}

export function closeQuickAdd(): void {
  useQuickAddStore.setState({ open: false });
}
