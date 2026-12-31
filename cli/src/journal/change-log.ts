import { z } from 'zod';

export type JournalTable = 'tasks' | 'goals' | 'events' | 'exams' | 'mode_rules' | 'mode_activations' | 'settings' | 'prayers' | 'completions';

/** One row-level change. `before` / `after` are the rows (or, for settings, the touched columns) around it. */
export interface JournalOp {
  table: JournalTable;
  kind: 'insert' | 'update' | 'delete';
  id: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

export interface JournalEntry {
  id: number;
  at: string;
  userId: string;
  command: string;
  summary: string;
  ops: JournalOp[];
  /** The command failed half-way: these are the changes that did land. */
  partial?: boolean;
  undoneAt?: string;
  /** Indexes into `ops` already reverted by an undo that did not finish; a retry skips them. */
  revertedSteps?: number[];
}

/** Where undo entries are kept: a file for the command line, a table for the MCP server. */
export interface ChangeLog {
  /** Throws when entries cannot be kept. Asked before the first write, so no change is ever made that undo cannot see. */
  ready?(): Promise<void>;
  /** Oldest first. */
  entries(): JournalEntry[] | Promise<JournalEntry[]>;
  append(entry: Omit<JournalEntry, 'id'>): Promise<JournalEntry>;
  markStepReverted(id: number, step: number): Promise<void>;
  markUndone(id: number, at: string): Promise<void>;
}

export const opSchema = z.object({
  table: z.enum(['tasks', 'goals', 'events', 'exams', 'mode_rules', 'mode_activations', 'settings', 'prayers', 'completions']),
  kind: z.enum(['insert', 'update', 'delete']),
  id: z.string(),
  before: z.record(z.string(), z.unknown()).nullable(),
  after: z.record(z.string(), z.unknown()).nullable(),
});
