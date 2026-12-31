import type { TaskRow } from '@alarm-calendar/core';
import { toast } from 'sonner';

import { TickButton } from '@/components/tick-button';
import { hapticSuccess } from '@/lib/haptics';
import { cn } from '@/lib/utils';

import { openTask } from './open-task-store';
import { describeTask, isLate } from './task-labels';
import { setTaskDone } from './tasks-store';

export async function toggleTask(task: TaskRow): Promise<void> {
  const done = task.done_at === null;
  const result = await setTaskDone(task, done);
  if (result.error !== null) {
    toast.error("Couldn't save that. Check your connection and try again.");
    return;
  }
  if (!done) return;
  hapticSuccess();
  toast.success(`Done: ${task.title}`, { action: { label: 'Undo', onClick: () => void setTaskDone(task, false) } });
}

interface TaskRowItemProps {
  task: TaskRow;
  now: Date;
  tz: string;
}

/** One line of a list: tick it, or tap the text to edit it. */
export function TaskRowItem({ task, now, tz }: TaskRowItemProps) {
  const done = task.done_at !== null;
  const meta = describeTask(task, now, tz);
  const late = isLate(task, now, tz);
  return (
    <li className="flex items-center gap-1">
      <TickButton
        checked={done}
        label={done ? `Mark ${task.title} as not done` : `Mark ${task.title} as done`}
        onChange={() => void toggleTask(task)}
      />
      <button
        type="button"
        onClick={() => openTask(task.id)}
        className="flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-lg px-2 py-1.5 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className={cn('max-w-full truncate text-sm transition-colors duration-300', done && 'text-muted-foreground line-through')}>
          {task.title}
        </span>
        {meta === '' ? null : (
          <span className={cn('max-w-full truncate text-xs tabular-nums', late ? 'text-destructive' : 'text-muted-foreground')}>
            {late ? `Late · ${meta}` : meta}
          </span>
        )}
      </button>
    </li>
  );
}
