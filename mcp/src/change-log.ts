import { CliError } from '@alarm-calendar/cli/src/errors';
import { opSchema, type ChangeLog, type JournalEntry } from '@alarm-calendar/cli/src/journal/change-log';
import { toCliError } from '@alarm-calendar/cli/src/store/supabase-store';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

const COLUMNS = 'id, user_id, created_at, command, summary, ops, partial, undone_at, reverted_steps';
/** Newest entries read at once: undo and the list of changes never look further back. */
const MAX_ENTRIES = 100;
const KEEP_DAYS = 90;
const MAX_SUMMARY = 20_000;

const rowSchema = z.object({
  id: z.number().int(),
  user_id: z.string(),
  created_at: z.string(),
  command: z.string(),
  summary: z.string(),
  ops: z.array(opSchema),
  partial: z.boolean(),
  undone_at: z.string().nullable(),
  reverted_steps: z.array(z.number().int()),
});

function entryOf(row: unknown): JournalEntry {
  const parsed = rowSchema.parse(row);
  return {
    id: parsed.id,
    at: new Date(parsed.created_at).toISOString(),
    userId: parsed.user_id,
    command: parsed.command,
    summary: parsed.summary,
    ops: parsed.ops,
    ...(parsed.partial ? { partial: true } : {}),
    ...(parsed.undone_at === null ? {} : { undoneAt: parsed.undone_at }),
    ...(parsed.reverted_steps.length === 0 ? {} : { revertedSteps: parsed.reverted_steps }),
  };
}

/** The undo journal of everything done through this server: the table agent_changes, one row for each change. */
export class DatabaseChangeLog implements ChangeLog {
  constructor(
    private readonly client: SupabaseClient,
    private readonly now: () => Date
  ) {}

  async ready(): Promise<void> {
    const { error } = await this.client.from('agent_changes').select('id').limit(1);
    if (error !== null) throw toCliError(error);
  }

  async entries(): Promise<JournalEntry[]> {
    const { data, error } = await this.client.from('agent_changes').select(COLUMNS).order('id', { ascending: false }).limit(MAX_ENTRIES);
    if (error !== null) throw toCliError(error);
    return data.map(entryOf).reverse();
  }

  async append(entry: Omit<JournalEntry, 'id'>): Promise<JournalEntry> {
    const { data, error } = await this.client
      .from('agent_changes')
      .insert({ command: entry.command, summary: entry.summary.slice(0, MAX_SUMMARY), ops: entry.ops, partial: entry.partial === true })
      .select('id')
      .single<{ id: number }>();
    if (error !== null) {
      throw new CliError('server', 'The change was made, but it could not be noted for undo.', 'Say exactly what was changed, so it can be put back by hand.', { changes: entry.summary });
    }
    // Housekeeping; the change itself is already safe.
    await this.client.from('agent_changes').delete().lt('created_at', new Date(this.now().getTime() - KEEP_DAYS * 86_400_000).toISOString());
    return { id: data.id, ...entry };
  }

  async markStepReverted(id: number, step: number): Promise<void> {
    const { data, error } = await this.client.from('agent_changes').select('reverted_steps').eq('id', id).single<{ reverted_steps: number[] }>();
    if (error !== null) throw toCliError(error);
    if (!data.reverted_steps.includes(step)) await this.update(id, { reverted_steps: [...data.reverted_steps, step] });
  }

  markUndone(id: number, at: string): Promise<void> {
    return this.update(id, { undone_at: at });
  }

  private async update(id: number, patch: { undone_at?: string; reverted_steps?: number[] }): Promise<void> {
    const { error } = await this.client.from('agent_changes').update(patch).eq('id', id);
    if (error !== null) throw toCliError(error);
  }
}

/** For previews: reads the real entries and keeps nothing. */
export class PreviewChangeLog implements ChangeLog {
  constructor(private readonly real: ChangeLog) {}

  entries(): JournalEntry[] | Promise<JournalEntry[]> {
    return this.real.entries();
  }

  async append(entry: Omit<JournalEntry, 'id'>): Promise<JournalEntry> {
    return { id: 0, ...entry };
  }

  async markStepReverted(): Promise<void> {}

  async markUndone(): Promise<void> {}
}
