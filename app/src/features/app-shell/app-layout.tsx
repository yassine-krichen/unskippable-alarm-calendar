import { useState, type CSSProperties } from 'react';
import { Outlet, useLocation } from 'react-router';

import { useChecklistRequest } from '@/features/checklists/use-checklist-request';
import { RankUpCelebration } from '@/features/habits/rank-up';
import { QuickAddDialog } from '@/features/quick-add/quick-add-dialog';
import { useQuickAddShortcuts } from '@/features/quick-add/use-quick-add-shortcuts';
import { useSettingsStore } from '@/features/settings/settings-store';
import { TaskSheet } from '@/features/tasks/task-sheet';
import { useIsPhoneLayout } from '@/hooks/use-media-query';

import { BottomTabBar } from './bottom-tab-bar';
import { showsTabBar } from './nav-items';
import { Sidebar } from './sidebar';

/**
 * The frame around every signed-in screen. The desktop layout has the sidebar on the left (`--sidebar-w` is its width,
 * for the few bars that are fixed to the window). On the phone layout a tab root gets the bottom tab bar, and
 * `--tab-bar-h` (the bar plus the gesture-bar inset) tells the screens how much room it takes, so a full-height page
 * such as the calendar ends above it.
 */
export function AppLayout() {
  const phone = useIsPhoneLayout();
  const settings = useSettingsStore((state) => state.settings);
  useChecklistRequest();
  useQuickAddShortcuts(!phone);
  const { pathname } = useLocation();
  const tabs = phone && showsTabBar(pathname);
  // The measured height of the bar once it is on screen; until then the default below.
  const [barHeight, setBarHeight] = useState<number | null>(null);

  return (
    <div
      className={
        tabs
          ? '[--tab-bar-h:calc(3.5rem+env(safe-area-inset-bottom))] pb-(--tab-bar-h)'
          : phone
            ? undefined
            : '[--sidebar-w:3.75rem] pl-(--sidebar-w) lg:[--sidebar-w:14rem]'
      }
      style={tabs && barHeight !== null ? ({ '--tab-bar-h': `${barHeight}px` } as CSSProperties) : undefined}
    >
      {phone ? null : <Sidebar />}
      <div key={pathname} className="page-in">
        <Outlet />
      </div>
      {tabs ? <BottomTabBar onHeightChange={setBarHeight} /> : null}
      {settings === null ? null : (
        <>
          <QuickAddDialog settings={settings} />
          <TaskSheet settings={settings} />
          <RankUpCelebration />
        </>
      )}
    </div>
  );
}
