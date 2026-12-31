import type { CompletionRow, MissRow } from '@alarm-calendar/core';

import { MemoryStore } from './memory-store';
import type { Store } from './store';

/**
 * The person's rows, copied into memory: a command run on it does everything it would do for real, except write. That is
 * how a preview can never say something other than what applying does.
 */
export class PreviewStore extends MemoryStore {
  private constructor(
    private readonly real: Store,
    clock: () => Date
  ) {
    super(clock, undefined, real.userId);
  }

  static async copyOf(real: Store, clock: () => Date): Promise<PreviewStore> {
    const copy = new PreviewStore(real, clock);
    const [settings, events, tasks, goals, exams, modes, rules, activations, cheatDays] = await Promise.all([
      real.getSettings(),
      real.listEvents(),
      real.listTasks(),
      real.listGoals(),
      real.listExams(),
      real.listModes(),
      real.listRules(),
      real.listActivations(),
      real.listCheatDays(),
    ]);
    Object.assign(copy, { settings, events, tasks, goals, exams, modes, rules, activations, cheatDays });
    return copy;
  }

  // History is long and no previewed command changes it, so it is read when asked for.
  override listCompletions(sinceIso: string): Promise<{ rows: CompletionRow[]; complete: boolean }> {
    return this.real.listCompletions(sinceIso);
  }

  override listMisses(sinceIso: string): Promise<MissRow[]> {
    return this.real.listMisses(sinceIso);
  }
}
