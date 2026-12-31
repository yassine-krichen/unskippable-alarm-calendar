import type { LaunchItems, LoginItemSettings, Settings } from 'electron';

import type { Logger } from './logger';

/** The part of Electron's app used here, so tests need no Electron. */
export interface LoginItems {
  getLoginItemSettings(): Pick<LoginItemSettings, 'launchItems'>;
  setLoginItemSettings(settings: Settings): void;
}

/** What Electron calls an app's login entry on Windows while the app has not set an id of its own. */
const UNNAMED_PREFIX = 'electron.app.';

/**
 * Up to 0.3.0 the app had no id, so Windows holds its login entry under another name than the one Electron looks at now,
 * and with `--hidden`. Left alone, the Settings switch would read "off" while the app still starts, and could not stop it.
 * The old entry is removed and, if it was on, written again the new way. One switched off in Windows stays off.
 */
export function adoptOldLoginItem(loginItems: LoginItems, appId: string, log: Logger): void {
  try {
    // Only Windows lists entries, and only those that start this very program.
    const own = (loginItems.getLoginItemSettings().launchItems ?? []).filter((item: LaunchItems) => item.scope === 'user');
    const old = own.filter((item) => item.name.startsWith(UNNAMED_PREFIX));
    if (old.length === 0) return;
    // The new entry first: stopping in between leaves two entries (one instance runs anyway), never none.
    if (old.some((item) => item.enabled) && !own.some((item) => item.name === appId)) {
      loginItems.setLoginItemSettings({ openAtLogin: true });
    }
    for (const item of old) loginItems.setLoginItemSettings({ openAtLogin: false, name: item.name });
    log('autostart.old_entry_adopted', { entries: old.length });
  } catch (error) {
    // Autostart is a convenience; failing to tidy it must not keep the alarms from starting.
    log('autostart.adopt_failed', { error: String(error) });
  }
}
