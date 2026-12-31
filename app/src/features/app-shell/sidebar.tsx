import { PlusIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';

import { BrandMark } from '@/components/brand-mark';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useOpenQadaCount } from '@/features/habits/use-prayer-log';
import { openQuickAdd } from '@/features/quick-add/quick-add-store';
import { useLateTaskCount } from '@/features/tasks/use-late-task-count';
import { useUpdateStore } from '@/features/updates/update-store';
import { cn } from '@/lib/utils';

import { SIDEBAR_GROUPS, type SidebarItem } from './nav-items';

/** The desktop layout's navigation. Icons with tooltips up to 1024px, icons with labels above. */
export function Sidebar() {
  const { pathname } = useLocation();
  const openQada = useOpenQadaCount() ?? 0;
  const lateTasks = useLateTaskCount();
  const updateAvailable = useUpdateStore((state) => state.latest !== null);

  const badge = (path: string): { text: string; spoken: string } | null => {
    if (path === '/tasks' && lateTasks > 0) return { text: String(lateTasks), spoken: `${lateTasks} late` };
    if (path === '/stats' && openQada > 0) return { text: String(openQada), spoken: `${openQada} prayers to make up` };
    if (path === '/settings' && updateAvailable) return { text: '', spoken: 'an update is available' };
    return null;
  };

  return (
    <aside className="fixed inset-y-0 left-0 z-30 flex w-(--sidebar-w) flex-col gap-4 border-r bg-sidebar px-2 py-4 text-sidebar-foreground lg:px-3">
      <div className="flex items-center gap-2 self-center lg:self-start lg:px-2">
        <BrandMark className="size-6 shrink-0" />
        <span className="hidden text-sm font-semibold tracking-tight lg:inline">Alarm Calendar</span>
      </div>
      <Hint label="Quick add (T)">
        <Button className="w-full justify-center lg:justify-start" aria-label="Quick add" aria-keyshortcuts="t" onClick={() => openQuickAdd('todo')}>
          <PlusIcon data-icon="inline-start" />
          <span className="hidden flex-1 text-left lg:inline">Quick add</span>
          <kbd className="hidden rounded border border-current/25 px-1 text-[0.65rem] leading-4 opacity-70 lg:inline">T</kbd>
        </Button>
      </Hint>
      <nav aria-label="Main" className="flex flex-1 flex-col gap-4 overflow-y-auto">
        {SIDEBAR_GROUPS.map((group, index) => (
          <ul key={index} className="flex flex-col gap-0.5">
            {group.map((item) => (
              <SidebarLink key={item.path} item={item} active={pathname === item.path || (item.path === '/settings' && pathname === '/about')} badge={badge(item.path)} />
            ))}
          </ul>
        ))}
      </nav>
    </aside>
  );
}

function SidebarLink({ item, active, badge }: { item: SidebarItem; active: boolean; badge: { text: string; spoken: string } | null }) {
  return (
    <li>
      <Hint label={item.label}>
        <Link
          to={item.path}
          aria-current={active ? 'page' : undefined}
          aria-label={badge === null ? item.label : `${item.label}, ${badge.spoken}`}
          className={cn(
            'relative flex h-9 items-center justify-center gap-3 rounded-lg text-sm outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50 lg:justify-start lg:px-2.5',
            active ? 'bg-sidebar-accent font-medium' : 'text-muted-foreground hover:text-sidebar-foreground'
          )}
        >
          <item.icon aria-hidden="true" className="size-4.5 shrink-0" />
          <span className="hidden min-w-0 flex-1 truncate lg:inline">{item.label}</span>
          {badge === null ? null : (
            <span
              aria-hidden="true"
              className={cn(
                'absolute top-1 right-1 flex items-center justify-center rounded-full bg-primary text-[10px] leading-none font-semibold text-primary-foreground lg:static',
                badge.text === '' ? 'size-2' : 'h-4 min-w-4 px-1'
              )}
            >
              {badge.text}
            </span>
          )}
        </Link>
      </Hint>
    </li>
  );
}

/** The label of an icon-only control; with labels on screen it would only repeat them, so it is hidden there. */
function Hint({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<div />}>{children}</TooltipTrigger>
      <TooltipContent side="right" className="lg:hidden">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}
