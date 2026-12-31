import { groupTasks, type Settings, type TaskList, type TaskRow } from '@alarm-calendar/core';
import { ChevronDownIcon, PlusIcon } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { EmptyState } from '@/components/art/illustration';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageHeader } from '@/features/app-shell/page-header';
import { draftToTask, readDraft } from '@/features/quick-add/quick-add';
import { useSettingsStore } from '@/features/settings/settings-store';
import { useIsPhoneLayout } from '@/hooks/use-media-query';
import { useNow } from '@/hooks/use-now';
import { zonedDate } from '@/lib/zoned-time';

import { LIST_LABELS, dayLabel } from './task-labels';
import { TaskRowItem } from './task-row';
import { loadTasks, saveTask, useTasksStore } from './tasks-store';

const EMPTY_TITLE: Record<TaskList, string> = { todo: 'Nothing to do', buy: 'Nothing to buy' };

/** To-dos and things to buy: two lists, each split into late, scheduled and without a date. */
export function TasksPage() {
  const settings = useSettingsStore((state) => state.settings);
  return settings === null ? null : <TasksScreen settings={settings} />;
}

function TasksScreen({ settings }: { settings: Settings }) {
  const phone = useIsPhoneLayout();
  const { rows, status } = useTasksStore();
  const now = useNow();
  const open = (list: TaskList): number => rows.filter((task) => task.list === list && task.done_at === null).length;

  const column = (list: TaskList) => (
    <TaskListColumn list={list} rows={rows} loading={status === 'idle' || status === 'loading'} now={now} tz={settings.timezone} />
  );

  return (
    <div className="flex min-h-[calc(100dvh-var(--tab-bar-h,0px))] w-full flex-col">
      <PageHeader title="Tasks" tabRoot />
      {status === 'unavailable' ? (
        <div className="p-4">
          <Alert>
            <AlertTitle>One step left</AlertTitle>
            <AlertDescription>Tasks need a database update that has not been applied yet. Your alarms work as before.</AlertDescription>
          </Alert>
        </div>
      ) : status === 'error' ? (
        <div className="p-4">
          <Alert variant="destructive">
            <AlertTitle>Couldn't load your lists</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-2">
              Check your connection and try again.
              <Button variant="outline" size="sm" onClick={() => void loadTasks()}>
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        </div>
      ) : phone ? (
        <Tabs defaultValue="todo" className="flex-1 gap-0">
          <div className="px-4 pt-3">
            <TabsList className="w-full">
              {(['todo', 'buy'] as const).map((list) => (
                <TabsTrigger key={list} value={list} className="flex-1">
                  {LIST_LABELS[list]}
                  {open(list) > 0 ? <Badge variant="secondary">{open(list)}</Badge> : null}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <TabsContent value="todo" className="px-4 pt-3 pb-24">
            {column('todo')}
          </TabsContent>
          <TabsContent value="buy" className="px-4 pt-3 pb-24">
            {column('buy')}
          </TabsContent>
        </Tabs>
      ) : (
        <div className="mx-auto grid w-full max-w-5xl flex-1 grid-cols-2 gap-10 px-6 py-6">
          {(['todo', 'buy'] as const).map((list) => (
            <section key={list} aria-label={LIST_LABELS[list]} className="flex min-w-0 flex-col gap-3">
              <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
                {LIST_LABELS[list]}
                {open(list) > 0 ? <Badge variant="secondary">{open(list)}</Badge> : null}
              </h2>
              {column(list)}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

interface TaskListColumnProps {
  list: TaskList;
  rows: readonly TaskRow[];
  loading: boolean;
  now: Date;
  tz: string;
}

function TaskListColumn({ list, rows, loading, now, tz }: TaskListColumnProps) {
  const groups = useMemo(() => groupTasks(rows, list, now, tz), [rows, list, now, tz]);
  const [showDone, setShowDone] = useState(false);
  const section = (title: string, tasks: readonly TaskRow[]) =>
    tasks.length === 0 ? null : (
      <section aria-label={title} className="flex flex-col">
        <h3 className="px-2 py-1 text-xs font-medium text-muted-foreground">{title}</h3>
        <ul className="flex flex-col">
          {tasks.map((task) => (
            <TaskRowItem key={task.id} task={task} now={now} tz={tz} />
          ))}
        </ul>
      </section>
    );

  return (
    <div className="flex flex-col gap-4">
      <InlineAdd list={list} tz={tz} />
      {loading ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : (
        <>
          {groups.overdue.length + groups.scheduled.length + groups.unscheduled.length === 0 ? (
            <EmptyState compact art={list === 'todo' ? 'tasks' : 'shopping'} title={EMPTY_TITLE[list]}>
              Add the first thing above.
            </EmptyState>
          ) : null}
          {section('Late', groups.overdue)}
          {section('Scheduled', groups.scheduled)}
          {section('No date', groups.unscheduled)}
          {groups.done.length > 0 ? (
            <section aria-label="Done">
              <button
                type="button"
                aria-expanded={showDone}
                onClick={() => setShowDone((shown) => !shown)}
                className="flex min-h-11 w-full items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                Done ({groups.done.length})
                <ChevronDownIcon aria-hidden="true" className={`size-3.5 transition-transform ${showDone ? 'rotate-180' : ''}`} />
              </button>
              {showDone ? (
                <ul className="flex flex-col">
                  {groups.done.map((task) => (
                    <TaskRowItem key={task.id} task={task} now={now} tz={tz} />
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

/** One line, Enter, next. What it understood of a day or time is shown before it is added. */
function InlineAdd({ list, tz }: { list: TaskList; tz: string }) {
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const now = new Date();
  const draft = readDraft(text, { day: null, time: null }, now, tz);
  const understood = draft.day === '' ? '' : `${dayLabel(draft.day, zonedDate(now, tz))}${draft.time === '' ? '' : `, ${draft.time}`}`;

  async function add(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (draft.title === '' || saving) return;
    setSaving(true);
    const result = await saveTask(null, draftToTask({ ...draft, title: draft.title.slice(0, 120) }, list, tz));
    setSaving(false);
    if (result.error !== null) toast.error("Couldn't add it. Check your connection and try again.");
    else setText('');
  }

  return (
    <form onSubmit={(event) => void add(event)} className="flex flex-col gap-1">
      <div className="flex gap-2">
        <Input
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label={list === 'todo' ? 'Add a to-do' : 'Add something to buy'}
          placeholder={list === 'todo' ? 'Add a to-do, like "Post parcel fri 10:00"' : 'Add something to buy'}
          autoComplete="off"
          enterKeyHint="done"
          className="min-w-0 flex-1"
        />
        <Button type="submit" size="icon" aria-label="Add" disabled={draft.title === '' || saving}>
          <PlusIcon />
        </Button>
      </div>
      <p className="h-4 px-2 text-xs text-muted-foreground tabular-nums" aria-live="polite">
        {understood}
      </p>
    </form>
  );
}
