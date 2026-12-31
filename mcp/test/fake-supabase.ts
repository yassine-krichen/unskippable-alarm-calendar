import { generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';

type Row = Record<string, unknown>;

export const PROJECT = 'https://example.supabase.co';
export const ALICE = 'aaaaaaaa-0000-4000-8000-000000000001';
export const BOB = 'bbbbbbbb-0000-4000-8000-000000000002';

const base64url = (value: string | Buffer): string => Buffer.from(value).toString('base64url');

const DEFAULTS: Record<string, () => Row> = {
  events: () => ({
    notes: null, duration_min: 15, repeat_unit: 'none', repeat_interval: 1, repeat_weekdays: null, ends_at: null, max_snoozes: 3, snooze_minutes: 5, passable: true, color: null,
    active: true, kind: 'normal', prayer: null, exam_id: null, exam_role: null, catch_up_of: null, show_in_calendar: true, agent_key: null, group_id: null, alarm_level: null, skippable: false, task_id: null,
  }),
  tasks: () => ({ list: 'todo', notes: null, scheduled_on: null, scheduled_at: null, alarm_level: null, duration_min: null, deadline_at: null, done_at: null, goal_id: null, active: true }),
  goals: () => ({ notes: null, target_value: 1, current_value: 0, unit: '', done_at: null, active: true }),
  exams: () => ({ notes: null, active: true, agent_key: null }),
  agent_changes: () => ({ partial: false, undone_at: null, reverted_steps: [] }),
};

/**
 * Stands in for one Supabase project: its token keys and a small PostgREST over tables in memory. Like row level security
 * it shows and changes only rows of the token's own user, so a query that forgot whose rows it wants is still caught by
 * the isolation test, and one with no token is refused.
 */
export class FakeSupabase {
  readonly tables: Record<string, Row[]> = { settings: [], events: [], tasks: [], goals: [], exams: [], modes: [], mode_rules: [], mode_activations: [], cheat_days: [], completions: [], misses: [], agent_changes: [] };
  readonly requests: Array<{ method: string; path: string; authorization: string | null; apikey: string | null }> = [];
  private readonly keys: { publicKey: KeyObject; privateKey: KeyObject } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  // The client library remembers keys by id between instances.
  private readonly keyId = randomUUID();
  private nextId = 1;

  constructor(readonly now: () => Date) {
    for (const user_id of [ALICE, BOB]) {
      this.tables['settings']?.push({
        user_id, timezone: 'Europe/London', week_starts_on: 0, refire_seconds: 120, pass_cap: 2, grace_minutes: 30, exam_mode_days_before: 10, prayers_enabled: false, prayers_enabled_since: null,
        latitude: null, longitude: null, location_label: null, holiday_country: null, islamic_holidays: false, hijri_offset_days: 0,
      });
      for (const [builtin_key, name, default_behavior] of [['exam', 'Exam', 'keep'], ['ramadan', 'Ramadan', 'keep'], ['vacation', 'Vacation', 'skip'], ['sick', 'Sick', 'skip']]) {
        this.tables['modes']?.push({ id: randomUUID(), user_id, name, kind: 'builtin', builtin_key, default_behavior, active: true, created_at: this.stamp(), updated_at: this.stamp() });
      }
    }
  }

  token(userId: string, claims: Row = {}, key: KeyObject = this.keys.privateKey): string {
    const seconds = Math.floor(Date.now() / 1000);
    const head = base64url(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: this.keyId }));
    const body = base64url(JSON.stringify({ sub: userId, role: 'authenticated', aud: 'authenticated', iss: `${PROJECT}/auth/v1`, iat: seconds, exp: seconds + 3600, client_id: randomUUID(), ...claims }));
    const signature = sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' });
    return `${head}.${body}.${base64url(signature)}`;
  }

  private stamp(): string {
    return this.now().toISOString();
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    this.requests.push({ method: request.method, path: url.pathname, authorization: request.headers.get('authorization'), apikey: request.headers.get('apikey') });
    if (url.pathname === '/auth/v1/.well-known/jwks.json') {
      return Response.json({ keys: [{ ...this.keys.publicKey.export({ format: 'jwk' }), kid: this.keyId, alg: 'ES256', use: 'sig', key_ops: ['verify'] }] });
    }
    const table = /^\/rest\/v1\/(\w+)$/.exec(url.pathname)?.[1];
    const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
    const user = token === undefined || !token.includes('.') ? null : (JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as { sub: string }).sub;
    if (table === undefined || user === null) return Response.json({ message: 'permission denied', code: '42501' }, { status: 401 });
    const rows = this.tables[table];
    if (rows === undefined) return Response.json({ message: `Could not find the table 'public.${table}' in the schema cache`, code: 'PGRST205' }, { status: 404 });

    const matches = (row: Row): boolean =>
      row['user_id'] === user &&
      [...url.searchParams].every(([column, condition]) => {
        if (['select', 'order', 'limit', 'offset', 'columns'].includes(column)) return true;
        const [, operator, value = ''] = /^(\w+)\.(.*)$/.exec(condition) ?? [];
        const actual = String(row[column]);
        if (operator === 'eq') return actual === value;
        if (operator === 'in') return value.slice(1, -1).split(',').includes(actual);
        if (operator === 'gte') return actual >= value;
        if (operator === 'lt') return actual < value;
        throw new Error(`the fake does not know ${column}=${condition}`);
      });
    let result = rows.filter(matches);
    if (request.method === 'POST') {
      const body = (await request.json()) as Row | Row[];
      result = [body].flat().map((row) => ({
        ...DEFAULTS[table]?.(),
        id: table === 'agent_changes' ? this.nextId++ : randomUUID(),
        ...row,
        user_id: user,
        created_at: this.stamp(),
        updated_at: this.stamp(),
      }));
      rows.push(...result);
    } else if (request.method === 'PATCH') {
      const patch = (await request.json()) as Row;
      for (const row of result) Object.assign(row, patch, { updated_at: this.stamp() });
    } else if (request.method === 'DELETE') {
      this.tables[table] = rows.filter((row) => !matches(row));
    }
    const [column, direction] = (url.searchParams.get('order') ?? 'id.asc').split(',')[0]?.split('.') ?? [];
    const sorted = [...result].sort((a, b) => (typeof a[column ?? 'id'] === 'number' ? Number(a[column ?? 'id']) - Number(b[column ?? 'id']) : String(a[column ?? 'id']).localeCompare(String(b[column ?? 'id']))));
    if (direction === 'desc') sorted.reverse();
    if (request.headers.get('accept')?.includes('vnd.pgrst.object') === true) {
      return sorted.length === 1 ? Response.json(sorted[0]) : Response.json({ message: 'not one row', code: 'PGRST116', details: `The result contains ${sorted.length} rows` }, { status: 406 });
    }
    const limit = Number(url.searchParams.get('limit') ?? sorted.length);
    const offset = Number(url.searchParams.get('offset') ?? 0);
    return Response.json(sorted.slice(offset, offset + limit));
  };
}
