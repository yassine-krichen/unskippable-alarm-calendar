import { groupTasks } from '@alarm-calendar/core';

import { TaskRowItem } from './task-row';
import { useTasksStore } from './tasks-store';

/** Tasks that slipped, from both lists, where they cannot be overlooked. Nothing when nothing is late. */
export function LateTasks({ now, tz, className }: { now: Date; tz: string; className?: string }) {
  const rows = useTasksStore((state) => state.rows);
  const late = [...groupTasks(rows, 'todo', now, tz).overdue, ...groupTasks(rows, 'buy', now, tz).overdue];
  if (late.length === 0) return null;
  return (
    <section aria-label="Late" className={className}>
      <div className="rounded-xl border border-destructive/40 p-2">
        <h2 className="px-2 pt-1 text-sm font-medium text-destructive">{late.length === 1 ? '1 thing is late' : `${late.length} things are late`}</h2>
        <ul>
          {late.map((task) => (
            <TaskRowItem key={task.id} task={task} now={now} tz={tz} />
          ))}
        </ul>
      </div>
    </section>
  );
}
