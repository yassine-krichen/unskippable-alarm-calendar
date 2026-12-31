import type { CommandOutput } from '@alarm-calendar/cli/src/commands/command';
import { CliError } from '@alarm-calendar/cli/src/errors';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

function isInstantView(value: object): value is { local: string; weekday: string } {
  return 'local' in value && 'weekday' in value && 'iso' in value;
}

/** Said only when true: a week of rings is hundreds of these. */
const FLAGS = new Set(['paused', 'shifted', 'shortened', 'silenced_by_cheat_day', 'partial', 'late', 'in_effect_now']);
const INTERNAL = new Set(['journal', 'created_at', 'updated_at']);
/** "Mon 2027-01-11 07:30 Europe/London (2027-01-11T07:30:00.000Z)": the zone is at the top, the instant is for machines. */
const ZONE_AND_INSTANT = / \S+ \(\d{4}-\d{2}-\d{2}T[\d:.]+Z\)/g;

/**
 * The commands' data in as few words as possible: empty fields left out, and an instant written once, as the person's own
 * clock reads it ("Mon 2027-01-11 07:30"). The time zone stands at the top of every answer.
 */
export function compact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(compact);
  if (value === null || typeof value !== 'object') return value;
  if (isInstantView(value)) return `${value.weekday} ${value.local}`;
  const fields = Object.entries(value)
    // A change to nothing ("to": null) says something; any other empty field does not.
    .filter(([key, field]) => key === 'from' || key === 'to' || (!INTERNAL.has(key) && field !== null && field !== undefined && !(field === false && FLAGS.has(key)) && !(Array.isArray(field) && field.length === 0)))
    .map(([key, field]) => [key, key === 'changes' || key === 'summary' ? shortLines(field) : compact(field)] as const);
  return Object.fromEntries(fields);
}

function shortLines(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(ZONE_AND_INSTANT, '');
  return Array.isArray(value) ? value.map(shortLines) : compact(value);
}

function text(value: unknown, isError = false): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], ...(isError ? { isError: true } : {}) };
}

export function answer(output: CommandOutput): CallToolResult {
  const journal = output.data['journal'] as { id: number } | null | undefined;
  return text({ ...(compact(output.data) as object), ...(journal == null ? {} : { change_id: journal.id, undo: 'undo_change puts this back' }) });
}

/** `exact` is added as it is: arguments to send again, where a null means "clear this". */
export function plainAnswer(value: object, exact: object = {}): CallToolResult {
  return text({ ...(compact(value) as object), ...exact });
}

/** Hints written for a terminal make no sense in a chat. */
const forTerminal = /alarm-cal|supabase db push|--[a-z]/;

export function failure(error: unknown): CallToolResult {
  if (error instanceof CliError) {
    const message = error.message.replace(/--([a-z][a-z-]*)/g, (_, name: string) => name.replaceAll('-', ' '));
    const hint =
      error.code === 'migration_missing'
        ? 'The owner has to push the database migrations first.'
        : error.code === 'conflict' && error.details !== undefined && 'conflicts' in Object(error.details)
          ? 'Something was changed after that. Ask the person before calling again with force: true, which overwrites the later changes.'
          : error.hint !== undefined && !forTerminal.test(error.hint)
            ? error.hint
            : undefined;
    return text({ error: error.code, message, ...(hint === undefined ? {} : { hint }), ...(error.details === undefined ? {} : { details: error.details }) }, true);
  }
  // Never the text of an unexpected error: it could hold anything. It goes to the function's log instead.
  console.error('tool failed', error instanceof Error ? error.stack : error);
  return text({ error: 'internal', message: 'Something went wrong in the calendar server.' }, true);
}
