import { useSettingsStore } from '@/features/settings/settings-store';
import { useNow } from '@/hooks/use-now';

import { isLate } from './task-labels';
import { useTasksStore } from './tasks-store';

/** Open tasks whose time, day or deadline has passed, both lists. */
export function useLateTaskCount(): number {
  const tz = useSettingsStore((state) => state.settings?.timezone);
  const rows = useTasksStore((state) => state.rows);
  const now = useNow();
  return tz === undefined ? 0 : rows.filter((task) => isLate(task, now, tz)).length;
}
