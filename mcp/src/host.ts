import type { AuthService } from '@alarm-calendar/cli/src/auth/auth-service';
import type { ParsedArgs } from '@alarm-calendar/cli/src/args';
import type { CommandDef, CommandOutput } from '@alarm-calendar/cli/src/commands/command';
import type { ConfigPaths } from '@alarm-calendar/cli/src/config/paths';
import { CliError } from '@alarm-calendar/cli/src/errors';
import type { ChangeLog } from '@alarm-calendar/cli/src/journal/change-log';
import type { Runtime } from '@alarm-calendar/cli/src/runtime';
import { PreviewStore } from '@alarm-calendar/cli/src/store/preview-store';
import type { Store } from '@alarm-calendar/cli/src/store/store';
import { SupabaseStore } from '@alarm-calendar/cli/src/store/supabase-store';

import type { Caller } from './auth';
import { DatabaseChangeLog, PreviewChangeLog } from './change-log';

function unavailable(): never {
  throw new CliError('internal', 'The server has no files, terminal or sign-in of its own.');
}

/**
 * What the command line's commands run on, for one request: the caller's rows instead of a session file, and the change
 * table instead of a journal file. Commands that need a disk or a terminal are not offered as tools.
 */
export class Host {
  private readonly store: Store;
  private readonly log: ChangeLog;

  constructor(
    caller: Caller,
    private readonly now: () => Date
  ) {
    this.store = new SupabaseStore(caller.client, caller.userId);
    this.log = new DatabaseChangeLog(caller.client, now);
  }

  /** `name` is what the change is filed under. */
  runtime(name: string): Runtime {
    return this.build(name, () => Promise.resolve(this.store), this.log);
  }

  /** Same commands, on a copy: nothing is written anywhere. */
  async previewRuntime(name: string): Promise<Runtime> {
    const copy = await PreviewStore.copyOf(this.store, this.now);
    return this.build(name, () => Promise.resolve(copy), new PreviewChangeLog(this.log));
  }

  private build(name: string, openStore: () => Promise<Store>, log: ChangeLog): Runtime {
    return {
      env: {},
      platform: 'linux',
      cwd: '/',
      scriptDir: '/',
      get paths(): ConfigPaths {
        return unavailable();
      },
      now: this.now,
      out: () => undefined,
      err: () => undefined,
      interactive: false,
      prompt: async () => unavailable(),
      readTextFile: () => unavailable(),
      readStdin: async () => unavailable(),
      commandLine: name,
      auth: (): AuthService => unavailable(),
      openStore,
      journal: () => log,
    };
  }
}

type OptionValue = string | number | boolean | string[] | undefined;

/** Runs a command with arguments already in shape; `stdin` stands in for the file a command would read. */
export function runCommand(
  rt: Runtime,
  def: CommandDef,
  input: { positionals?: string[]; options?: Record<string, OptionValue>; stdin?: string } = {}
): Promise<CommandOutput> {
  const { stdin } = input;
  const args: ParsedArgs = { positionals: input.positionals ?? [], options: input.options ?? {} };
  // Not a spread: that would read `paths`, which this host refuses to have.
  const withInput = stdin === undefined ? rt : (Object.create(rt, { readStdin: { value: async () => stdin } }) as Runtime);
  return def.run({ rt: withInput, args, json: true });
}
