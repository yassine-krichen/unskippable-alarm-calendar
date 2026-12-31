/**
 * Columns a client reads and writes only while the database has them. Installed apps, the CLI and the MCP server share
 * one database and must keep working before a migration is pushed, so a select or write that fails because of one of
 * these columns is retried without it, and it stays off for the rest of the session.
 */

interface ColumnError {
  message: string;
  code?: string;
}

export interface ColumnResponse {
  error: ColumnError | null;
}

/** The columns to select, and what drops the missing ones from a row about to be written. */
export type ColumnAttempt<Response extends ColumnResponse> = (
  columns: string,
  strip: <Row extends object>(row: Row) => Row
) => PromiseLike<Response>;

export class OptionalColumns {
  private readonly missing = new Set<string>();

  constructor(
    private readonly base: string,
    private readonly optional: readonly string[],
    /** Told about a column found missing, so a screen can hide what needs it. */
    private readonly onMissing: (column: string) => void = () => undefined
  ) {}

  columns(): string {
    return [this.base, ...this.optional.filter((column) => !this.missing.has(column))].join(', ');
  }

  has(column: string): boolean {
    return !this.missing.has(column);
  }

  /** The row without the columns this database does not have. */
  strip = <Row extends object>(row: Row): Row => {
    if (this.missing.size === 0) return row;
    return Object.fromEntries(Object.entries(row).filter(([column]) => !this.missing.has(column))) as Row;
  };

  async run<Response extends ColumnResponse>(attempt: ColumnAttempt<Response>): Promise<Response> {
    for (;;) {
      const response = await attempt(this.columns(), this.strip);
      const column = response.error === null ? null : this.missingColumnIn(response.error);
      if (column === null) return response;
      this.missing.add(column);
      this.onMissing(column);
    }
  }

  /** Forget what was found missing (tests, and a sign-in to another project). */
  reset(): void {
    this.missing.clear();
  }

  /**
   * Postgres reports an unknown column in a select as 42703 and PostgREST reports one in a write as PGRST204. The
   * message must name the column as well, so an unrelated failure is surfaced instead of being retried and hidden.
   */
  private missingColumnIn(error: ColumnError): string | null {
    if (error.code !== '42703' && error.code !== 'PGRST204') return null;
    return this.optional.find((column) => !this.missing.has(column) && new RegExp(`\\b${column}\\b`).test(error.message)) ?? null;
  }
}

/** Optional columns of each table, newest last. The base columns are the ones every installed version can rely on. */
export const EVENT_OPTIONAL_COLUMNS = ['group_id', 'alarm_level', 'skippable', 'task_id', 'min_version', 'goal_id', 'suggestion_snoozed_until'] as const;
export const COMPLETION_OPTIONAL_COLUMNS = ['percent', 'partial_reason'] as const;
export const SETTINGS_OPTIONAL_COLUMNS = ['stats_start'] as const;
