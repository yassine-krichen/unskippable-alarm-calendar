import { generateKeyPairSync } from 'node:crypto';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { beforeEach, describe, expect, it } from 'vitest';

import { createRequestHandler } from '../src/server';

import { ALICE, BOB, FakeSupabase, PROJECT } from './fake-supabase';

const ENDPOINT = `${PROJECT}/functions/v1/mcp`;
const KEY = 'sb_publishable_test';

let clock: Date;
let supabase: FakeSupabase;
let handle: (request: Request) => Promise<Response>;

beforeEach(() => {
  // A Wednesday, 10:20 in London.
  clock = new Date('2027-01-20T10:20:00.000Z');
  supabase = new FakeSupabase(() => clock);
  handle = createRequestHandler({ supabaseUrl: PROJECT, publishableKey: KEY, fetchImpl: supabase.fetch, now: () => clock });
});

/** The official client over the real protocol, so what a chat app does is what is tested. */
async function connect(token: string): Promise<Client> {
  const client = new Client({ name: 'test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(ENDPOINT), {
    fetch: (input, init) => handle(new Request(input, init)),
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  return client;
}

type Answer = Record<string, any>;

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Answer> {
  const result = await client.callTool({ name, arguments: args });
  const [content] = result.content as Array<{ type: string; text: string }>;
  try {
    return { ...(JSON.parse(content?.text ?? '') as Answer), ...(result.isError === true ? { failed: true } : {}) };
  } catch {
    return { failed: true, message: content?.text };
  }
}

const rowsOf = (table: string, user: string): Answer[] => (supabase.tables[table] ?? []).filter((row) => row['user_id'] === user);
const post = (headers: Record<string, string> = {}, body = '{}'): Request =>
  new Request(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body });

describe('signing in', () => {
  it('answers a caller without a token with a pointer to where to sign in', async () => {
    const response = await handle(post());
    expect(response.status).toBe(401);
    const pointer = /resource_metadata="([^"]+)"/.exec(response.headers.get('www-authenticate') ?? '')?.[1];
    expect(pointer).toBe(`${ENDPOINT}/.well-known/oauth-protected-resource`);
    const metadata = await handle(new Request(pointer as string));
    expect(await metadata.json()).toMatchObject({ resource: ENDPOINT, authorization_servers: [`${PROJECT}/auth/v1`] });
    expect(supabase.requests).toHaveLength(0);
  });

  it('refuses tokens that are forged, expired, from elsewhere, anonymous or not a person', async () => {
    const stranger = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
    const good = supabase.token(ALICE);
    const [head, , signature] = good.split('.');
    const swapped = `${head}.${supabase.token(BOB).split('.')[1]}.${signature}`;
    const unsigned = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${good.split('.')[1]}.`;
    for (const token of [
      supabase.token(ALICE, {}, stranger),
      swapped,
      unsigned,
      supabase.token(ALICE, { exp: 1_000 }),
      supabase.token(ALICE, { iss: 'https://other.supabase.co/auth/v1' }),
      supabase.token(ALICE, { role: 'service_role' }),
      supabase.token(ALICE, { role: 'anon' }),
      supabase.token(ALICE, { is_anonymous: true }),
      supabase.token('not-a-user'),
      KEY,
      'x'.repeat(9000),
    ]) {
      const response = await handle(post({ authorization: `Bearer ${token}` }));
      expect(response.status).toBe(401);
    }
    expect(supabase.requests.filter((request) => request.path.startsWith('/rest/'))).toHaveLength(0);
  });

  it('takes no token from the address, and only POST does anything', async () => {
    const token = supabase.token(ALICE);
    expect((await handle(new Request(`${ENDPOINT}?access_token=${token}`, { method: 'POST', body: '{}' }))).status).toBe(401);
    expect((await handle(new Request(ENDPOINT, { headers: { authorization: `Bearer ${token}` } }))).status).toBe(405);
    expect((await handle(post({ authorization: `Bearer ${token}` }, 'x'.repeat(1_100_000)))).status).toBe(413);
  });

  it("sends the person's own token with every query, and only the publishable key", async () => {
    const token = supabase.token(ALICE);
    await call(await connect(token), 'get_overview');
    const queries = supabase.requests.filter((request) => request.path.startsWith('/rest/'));
    expect(queries.length).toBeGreaterThan(5);
    expect(new Set(queries.map((request) => request.authorization))).toEqual(new Set([`Bearer ${token}`]));
    expect(new Set(queries.map((request) => request.apikey))).toEqual(new Set([KEY]));
  });
});

describe('whose rows', () => {
  it("never shows, changes or undoes another person's rows", async () => {
    const alice = await connect(supabase.token(ALICE));
    const bob = await connect(supabase.token(BOB));
    const { event } = await call(alice, 'create_alarm', { title: 'Alice stretches', time: '07:00', repeat: 'daily', key: 'alice/stretch' });
    const { tasks } = await call(alice, 'add_tasks', { tasks: [{ title: 'Alice posts a letter' }] });

    for (const name of ['get_overview', 'list_alarms', 'list_occurrences', 'get_habit_stats', 'list_tasks', 'list_exams', 'list_modes', 'list_changes']) {
      expect(JSON.stringify(await call(bob, name))).not.toMatch(/alice/i);
    }
    expect(await call(bob, 'get_alarm', { alarm: event.id })).toMatchObject({ failed: true, error: 'not_found' });
    expect(await call(bob, 'update_alarm', { alarm: event.id, title: 'Mine now' })).toMatchObject({ failed: true });
    expect(await call(bob, 'switch_alarms', { on: false, alarms: ['alice/stretch'] })).toMatchObject({ failed: true });
    expect(await call(bob, 'finish_tasks', { tasks: [tasks[0].id], action: 'remove' })).toMatchObject({ failed: true });
    expect(await call(bob, 'undo_change')).not.toHaveProperty('change_id');
    expect(rowsOf('events', ALICE)[0]).toMatchObject({ title: 'Alice stretches', active: true });
    expect(rowsOf('tasks', ALICE)[0]).toMatchObject({ active: true });
    expect(rowsOf('events', BOB)).toHaveLength(0);
  });
});

describe('one change', () => {
  it('is made at once, filed, and undone', async () => {
    const client = await connect(supabase.token(ALICE));
    const created = await call(client, 'create_alarm', { title: 'Push day', time: '07:30', days: ['mon', 'fri'], duration: '1h', level: 'normal', key: 'workout/push' });
    expect(created).toMatchObject({ timezone: 'Europe/London', change_id: 1, event: { agent_key: 'workout/push', next_ring: 'Fri 2027-01-22 07:30', spec: { days: ['mon', 'fri'], duration: 60 } } });

    clock = new Date('2027-01-20T10:21:00.000Z');
    await call(client, 'update_alarm', { alarm: 'workout/push', time: '08:00', color: 'blue' });
    expect(rowsOf('events', ALICE)[0]).toMatchObject({ start_at: '2027-01-22T08:00:00.000Z', duration_min: 60 });
    expect((await call(client, 'list_changes'))['changes_made']).toMatchObject([{ id: 2, at: 'Wed 2027-01-20 10:21' }, { id: 1, summary: expect.stringContaining('created "Push day"') }]);

    clock = new Date('2027-01-20T10:22:00.000Z');
    await call(client, 'undo_change');
    expect(rowsOf('events', ALICE)[0]).toMatchObject({ start_at: '2027-01-22T07:30:00.000Z', color: null });
    // The first undo moved updated_at as well; that is no reason to refuse the second.
    clock = new Date('2027-01-20T10:23:00.000Z');
    await call(client, 'undo_change');
    expect(rowsOf('events', ALICE)[0]).toMatchObject({ active: false });
    expect(await call(client, 'undo_change')).not.toHaveProperty('failed');
  });

  it('refuses to undo over something changed since, unless told to', async () => {
    const client = await connect(supabase.token(ALICE));
    await call(client, 'add_tasks', { tasks: [{ title: 'Water the plants', day: '2027-01-21' }] });
    const [task] = rowsOf('tasks', ALICE);
    Object.assign(task as object, { title: 'Water the ferns', updated_at: '2027-01-20T10:30:00.000Z' });
    expect(await call(client, 'undo_change')).toMatchObject({ failed: true, error: 'conflict' });
    expect(task).toMatchObject({ active: true });
    await call(client, 'undo_change', { force: true });
    expect(task).toMatchObject({ active: false });
  });

  it('clears a field with null', async () => {
    const client = await connect(supabase.token(ALICE));
    const { tasks } = await call(client, 'add_tasks', { tasks: [{ title: 'Call the garage', day: '2027-01-21', time: '09:00', notes: 'about the brakes' }] });
    await call(client, 'update_tasks', { tasks: [{ id: tasks[0].id, day: null, notes: null }] });
    expect(rowsOf('tasks', ALICE)[0]).toMatchObject({ scheduled_on: null, scheduled_at: null, notes: null, title: 'Call the garage' });
  });

  it('writes nothing when the change could not be filed for undo', async () => {
    delete supabase.tables['agent_changes'];
    const client = await connect(supabase.token(ALICE));
    expect(await call(client, 'create_alarm', { title: 'Run', time: '07:00', repeat: 'daily' })).toMatchObject({ failed: true, error: 'migration_missing' });
    expect(rowsOf('events', ALICE)).toHaveLength(0);
    // Reading does not need it.
    expect(await call(client, 'list_alarms')).toMatchObject({ count: 0 });
  });

  it('explains a mistake without speaking of a terminal', async () => {
    const client = await connect(supabase.token(ALICE));
    const wrong = await call(client, 'create_alarm', { title: 'Dentist', time: '09:00', start: '2027-01-19' });
    expect(wrong).toMatchObject({ failed: true, error: 'invalid_input' });
    expect(JSON.stringify(await call(client, 'get_alarm', { alarm: 'nope' }))).not.toContain('alarm-cal');
    expect(await call(client, 'create_alarm', { title: 'X', time: '25:00' })).toMatchObject({ failed: true });
  });
});

describe('several changes', () => {
  it('are shown first and written only with the code of that very preview', async () => {
    const client = await connect(supabase.token(ALICE));
    const tasks = [{ title: 'Oat milk', list: 'buy' }, { title: 'Bread', list: 'buy', notes: null }];
    const preview = await call(client, 'add_tasks', { tasks });
    expect(preview).toMatchObject({ preview: true, changes: ['added "Oat milk" to buy (no day)', 'added "Bread" to buy (no day)'] });
    expect(rowsOf('tasks', ALICE)).toHaveLength(0);
    expect(rowsOf('agent_changes', ALICE)).toHaveLength(0);

    // Another request with that code, a made-up code, and no code: all previews again.
    expect(await call(client, 'add_tasks', { tasks: [...tasks, { title: 'Caviar', list: 'buy' }], confirm: preview['apply_with'].confirm })).toMatchObject({ preview: true });
    expect(await call(client, 'add_tasks', { tasks, confirm: 'yes' })).toMatchObject({ preview: true });
    expect(rowsOf('tasks', ALICE)).toHaveLength(0);

    const applied = await call(client, 'add_tasks', preview['apply_with']);
    expect(applied).toMatchObject({ change_id: 1 });
    expect(rowsOf('tasks', ALICE).map((task) => task['title'])).toEqual(['Oat milk', 'Bread']);
  });

  it('are previewed again when the calendar moved in between', async () => {
    const client = await connect(supabase.token(ALICE));
    await call(client, 'create_alarm', { title: 'Push', time: '07:00', days: 'weekdays', key: 'workout/push' });
    await call(client, 'create_alarm', { title: 'Pull', time: '07:00', days: 'weekends', key: 'workout/pull' });
    const preview = await call(client, 'switch_alarms', { on: false, key_prefix: 'workout/' });
    expect(preview['changes']).toHaveLength(2);
    await call(client, 'create_alarm', { title: 'Legs', time: '07:00', repeat: 'daily', key: 'workout/legs' });
    const again = await call(client, 'switch_alarms', preview['apply_with']);
    expect(again).toMatchObject({ preview: true });
    expect(again['changes']).toHaveLength(3);
    expect(rowsOf('events', ALICE).every((event) => event['active'] === true)).toBe(true);
    await call(client, 'switch_alarms', again['apply_with']);
    expect(rowsOf('events', ALICE).some((event) => event['active'] === true)).toBe(false);
  });

  it('applies an alarm plan with its rules, and the same plan again changes nothing', async () => {
    const client = await connect(supabase.token(ALICE));
    const plan = {
      namespace: 'meds',
      items: {
        'meds/morning': { title: 'Morning tablet', time: '08:00', repeat: 'daily', passable: false },
        'meds/stretch': { title: 'Stretch', time: '21:00', repeat: 'daily' },
      },
    };
    const preview = await call(client, 'apply_alarm_plan', { plan });
    expect(preview).toMatchObject({ preview: true, diff: { summary: { create: 2 } } });
    await call(client, 'apply_alarm_plan', preview['apply_with']);
    expect(rowsOf('events', ALICE)).toHaveLength(2);
    expect(await call(client, 'apply_alarm_plan', { plan })).toMatchObject({ nothing_to_do: true, diff: { summary: { create: 0, update: 0, unchanged: 2 } } });
    expect(rowsOf('agent_changes', ALICE)).toHaveLength(1);
  });

  it('plans a day that is still the same plan a few minutes later', async () => {
    const client = await connect(supabase.token(ALICE));
    await call(client, 'create_alarm', { title: 'Team call', time: '11:00', start: '2027-01-20', duration: 60 });
    await call(client, 'add_tasks', { tasks: [{ title: 'Write the report', day: '2027-01-20', duration: 45 }] });
    const preview = await call(client, 'plan_day');
    // 10:20 plus time to agree, on a quarter hour: 10:30 leaves no room before the call.
    expect(preview).toMatchObject({ preview: true, changes: ['12:00 to 12:45  Write the report'], apply_with: { day: '2027-01-20', from: '10:30' } });
    clock = new Date('2027-01-20T10:24:00.000Z');
    expect(await call(client, 'plan_day', preview['apply_with'])).toMatchObject({ applied: true });
    expect(rowsOf('tasks', ALICE)[0]).toMatchObject({ scheduled_at: '2027-01-20T12:00:00.000Z', duration_min: 45 });
  });

  it('adds a whole exam calendar with Exam mode around it, and one undo takes it all back', async () => {
    const client = await connect(supabase.token(ALICE));
    const preview = await call(client, 'add_exams', { exams: [{ title: 'Algebra', date: '2027-03-01' }, { title: 'History', date: '2027-03-05', time: '14:00', difficulty: 'hard' }], leadInDays: 5 });
    expect(preview['changes']).toContain('Exam mode from 2027-02-24 through 2027-03-05');
    expect(rowsOf('exams', ALICE)).toHaveLength(0);
    await call(client, 'add_exams', preview['apply_with']);
    expect(rowsOf('exams', ALICE)).toHaveLength(2);
    expect(rowsOf('mode_activations', ALICE)).toMatchObject([{ source: 'range', starts_at: '2027-02-24T00:00:00.000Z', ends_at: '2027-03-06T00:00:00.000Z' }]);
    await call(client, 'undo_change');
    expect(rowsOf('exams', ALICE).some((exam) => exam['active'] === true)).toBe(false);
    expect(rowsOf('events', ALICE).some((event) => event['active'] === true)).toBe(false);
    expect(rowsOf('mode_activations', ALICE)).toHaveLength(0);
    expect(rowsOf('settings', ALICE)[0]).toMatchObject({ exam_mode_days_before: 10 });
  });
});

describe('goals and the weekly review', () => {
  it('sets a goal, links to it after a yes, and reads the week', async () => {
    const client = await connect(supabase.token(ALICE));
    const { goal } = await call(client, 'add_goal', { title: 'Read more', deadline: '2027-06-01', target: 5, unit: 'books' });
    const { event } = await call(client, 'create_alarm', { title: 'Read', time: '20:00', repeat: 'daily', minVersion: '5 pages', key: 'read' });
    expect((event as { spec: { minVersion: string } }).spec.minVersion).toBe('5 pages');
    const { tasks } = await call(client, 'add_tasks', { tasks: [{ title: 'Pick a book' }] });
    const id = (goal as { id: string }).id;
    const preview = await call(client, 'link_to_goal', { goal: id, alarms: ['read'], tasks: [(tasks as Array<{ id: string }>)[0]?.id] });
    expect(rowsOf('events', ALICE)[0]?.['goal_id'] ?? null).toBeNull();
    await call(client, 'link_to_goal', preview['apply_with'] as Record<string, unknown>);
    expect(rowsOf('events', ALICE)[0]?.['goal_id']).toBe(id);
    expect(await call(client, 'update_goal', { goal: id, current: 2 })).toMatchObject({ goal: { amount: '2 of 5 books', percent: 40 } });
    expect(await call(client, 'get_weekly_review')).toMatchObject({ in_progress: true });
    const bob = await connect(supabase.token(BOB));
    expect(await call(bob, 'list_goals')).toMatchObject({ count: 0 });
    expect(await call(bob, 'update_goal', { goal: id, current: 5 })).toMatchObject({ failed: true });
  });
});

describe('the tools', () => {
  it('say what they do: which read, which only add, which overwrite', async () => {
    const { tools } = await (await connect(supabase.token(ALICE))).listTools();
    const names = tools.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    expect(tools.filter((tool) => tool.annotations?.readOnlyHint === true).map((tool) => tool.name)).toEqual(names.filter((name) => /^(get|list)_/.test(name)));
    for (const tool of tools) {
      expect(tool.description?.length).toBeGreaterThan(20);
      // A change to several things must be able to carry the code of its preview.
      if (/previewed first/.test(tool.description ?? '')) expect(tool.inputSchema.properties).toHaveProperty('confirm');
    }
  });
});
