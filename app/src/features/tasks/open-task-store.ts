import { create } from 'zustand';

/** The to-do or shopping item being edited. One sheet for the whole app (app-layout.tsx), opened from any screen. */
export const useOpenTaskStore = create<{ taskId: string | null }>(() => ({ taskId: null }));

export function openTask(taskId: string): void {
  useOpenTaskStore.setState({ taskId });
}

export function closeTask(): void {
  useOpenTaskStore.setState({ taskId: null });
}
