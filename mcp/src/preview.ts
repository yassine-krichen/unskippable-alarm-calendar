import type { CommandOutput } from '@alarm-calendar/cli/src/commands/command';
import type { Runtime } from '@alarm-calendar/cli/src/runtime';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

import { answer, plainAnswer } from './answer';
import type { Host } from './host';

/** Keys in a fixed order, so the same request always gives the same code. */
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, field]) => field !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, field]) => [key, stable(field)])
  );
}

async function codeFor(tool: string, args: object, effect: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(stable([tool, args, effect])));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest.slice(0, 6)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** What a command changes, without the ids and times that differ from one run to the next. */
function effectOf(output: CommandOutput): unknown {
  const { changes, diff, reverted, warnings } = output.data;
  return { changes, diff, reverted, warnings };
}

export interface MultiChange<Args extends object> {
  tool: string;
  /** Everything but `confirm`, with defaults that depend on the clock already filled in. */
  args: Args;
  confirm: string | undefined;
  /** Must be true whenever the call changes more than one thing. */
  previewFirst: boolean;
  run(rt: Runtime): Promise<CommandOutput>;
}

/**
 * Preview first, apply second. The first call runs the change on a copy and answers with what it did and a code; only a
 * second call with that code writes. The code covers the request and its effect, so if the calendar moved in between, the
 * person gets a new preview instead of something they never saw.
 */
export async function previewThenApply<Args extends object>(host: Host, change: MultiChange<Args>): Promise<CallToolResult> {
  const { tool, args, confirm, run } = change;
  if (!change.previewFirst) return answer(await run(host.runtime(tool)));
  const preview = await run(await host.previewRuntime(tool));
  // The commands say which change they filed; none means there is nothing to agree to.
  if (preview.data['journal'] === null) return answer({ ...preview, data: { ...preview.data, applied: undefined, nothing_to_do: true } });
  const effect = effectOf(preview);
  const code = await codeFor(tool, args, effect);
  if (confirm === code) return answer(await run(host.runtime(tool)));
  return plainAnswer(
    {
    preview: true,
    ...(confirm === undefined ? {} : { note: 'The calendar or the request is not what that code was for, so nothing was written. This is the new preview.' }),
    timezone: preview.data['timezone'],
    ...(effect as object),
    next: 'Nothing is written yet. Show this to the person; when they agree, call the same tool with exactly the arguments in apply_with.',
    },
    { apply_with: { ...args, confirm: code } }
  );
}
