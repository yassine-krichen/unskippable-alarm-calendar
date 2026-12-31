import { create } from 'zustand';

interface OpenChecklistState {
  /** The alarm whose checklist is open: undefined lets the screen pick, null is "all closed". */
  chosen: string | null | undefined;
  choose: (eventId: string | null) => void;
}

export const useOpenChecklistStore = create<OpenChecklistState>((set) => ({
  chosen: undefined,
  choose: (chosen) => set({ chosen }),
}));
