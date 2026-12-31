import { describe, expect, it } from 'vitest';

import { MORE_CHILD_PATHS, SIDEBAR_GROUPS, TAB_ITEMS, showsTabBar, tabOfPath } from './nav-items';

describe('tabOfPath', () => {
  it('maps each tab root, and treats / as Today', () => {
    expect(tabOfPath('/')).toBe('today');
    expect(tabOfPath('/today')).toBe('today');
    expect(tabOfPath('/calendar')).toBe('calendar');
    expect(tabOfPath('/tasks')).toBe('tasks');
    expect(tabOfPath('/stats')).toBe('habits');
    expect(tabOfPath('/more')).toBe('more');
  });

  it('has no tab for a screen pushed from More', () => {
    for (const path of MORE_CHILD_PATHS) expect(tabOfPath(path)).toBeNull();
  });
});

describe('the desktop sidebar', () => {
  it('reaches every screen the phone reaches', () => {
    const paths = SIDEBAR_GROUPS.flat().map((item) => item.path);
    // The phone's Calendar is `/` there, More is only a list of screens, and About opens from Settings.
    const wanted = [...TAB_ITEMS.map((tab) => tab.path), ...MORE_CHILD_PATHS].filter((path) => !['/more', '/calendar', '/about'].includes(path));
    expect(paths).toEqual(expect.arrayContaining(wanted));
    expect(new Set(paths).size).toBe(paths.length);
  });
});

describe('showsTabBar', () => {
  it('shows on the tab roots only', () => {
    for (const tab of TAB_ITEMS) expect(showsTabBar(tab.path)).toBe(true);
    expect(showsTabBar('/settings')).toBe(false);
    expect(showsTabBar('/exams')).toBe(false);
  });
});
