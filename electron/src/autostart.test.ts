import type { Settings } from 'electron';
import { describe, expect, it, vi } from 'vitest';

import { adoptOldLoginItem } from './autostart';

const APP_ID = 'com.yassine.alarmcalendar';
const OLD = 'electron.app.Alarm Calendar';

interface Entry {
  args: string[];
  enabled: boolean;
}

/** The Run key as Electron reads and writes it on Windows: an entry is found by name, the app's id when none is given. */
class FakeRunKey {
  constructor(readonly entries: Record<string, Entry>) {}

  getLoginItemSettings = () => ({
    launchItems: Object.entries(this.entries).map(([name, { args, enabled }]) => ({
      name,
      path: 'C:\\Users\\sam\\AppData\\Local\\Programs\\Alarm Calendar\\Alarm Calendar.exe',
      args,
      scope: 'user' as const,
      enabled,
    })),
  });

  setLoginItemSettings = ({ openAtLogin, args = [], name = APP_ID }: Settings): void => {
    if (openAtLogin === true) this.entries[name] = { args, enabled: true };
    else delete this.entries[name];
  };
}

const log = () => undefined;

describe('adoptOldLoginItem', () => {
  it('replaces the hidden entry of 0.3.0 by one the switch can see', () => {
    const run = new FakeRunKey({ [OLD]: { args: ['--hidden'], enabled: true } });
    adoptOldLoginItem(run, APP_ID, log);
    expect(run.entries).toEqual({ [APP_ID]: { args: [], enabled: true } });
  });

  it('keeps autostart off when it was switched off in Windows', () => {
    const run = new FakeRunKey({ [OLD]: { args: ['--hidden'], enabled: false } });
    adoptOldLoginItem(run, APP_ID, log);
    expect(run.entries).toEqual({});
  });

  it('does not touch a new entry that is already there', () => {
    const run = new FakeRunKey({ [OLD]: { args: ['--hidden'], enabled: true }, [APP_ID]: { args: [], enabled: false } });
    adoptOldLoginItem(run, APP_ID, log);
    expect(run.entries).toEqual({ [APP_ID]: { args: [], enabled: false } });
  });

  it('does nothing without an old entry', () => {
    const run = new FakeRunKey({ [APP_ID]: { args: [], enabled: true }, 'My own shortcut': { args: [], enabled: true } });
    const write = vi.spyOn(run, 'setLoginItemSettings');
    adoptOldLoginItem(run, APP_ID, log);
    expect(write).not.toHaveBeenCalled();
  });

  it('never stops the app from starting', () => {
    const broken = {
      getLoginItemSettings: () => {
        throw new Error('registry');
      },
      setLoginItemSettings: () => undefined,
    };
    expect(() => adoptOldLoginItem(broken, APP_ID, log)).not.toThrow();
  });
});
