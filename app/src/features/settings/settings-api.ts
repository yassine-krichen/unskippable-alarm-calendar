import {
  SETTINGS_COLUMNS,
  SETTINGS_OPTIONAL_COLUMNS,
  WRITABLE_SETTINGS_COLUMNS,
  type HolidaySettings,
  type PrayerSettings,
  type Settings,
} from '@alarm-calendar/core';

import { optionalColumnsOf } from '@/lib/optional-columns';
import { supabase } from '@/lib/supabase';
import { fail, ok, type Result } from '@/lib/result';

const settingsColumns = optionalColumnsOf('settings', SETTINGS_COLUMNS, SETTINGS_OPTIONAL_COLUMNS);

/**
 * The prayer settings a client edits directly. prayers_enabled and prayers_enabled_since are
 * written only by the set_prayers_enabled RPC, together with the 10 prayer alarms they switch on.
 */
export type PrayerSettingsPatch = Partial<Omit<PrayerSettings, 'prayers_enabled' | 'prayers_enabled_since'>>;

/** The columns a client may write. pass_cap is the product's rule, not a preference. */
export type SettingsPatch = Partial<
  Pick<Settings, 'timezone' | 'week_starts_on' | 'refire_seconds' | 'grace_minutes' | 'exam_mode_days_before' | 'stats_start'>
> &
  PrayerSettingsPatch &
  Partial<HolidaySettings>;

/** Drops anything a caller smuggled in (pass_cap, user_id, the prayer switch): the database would reject or ignore it anyway. */
function writableColumns(patch: SettingsPatch): SettingsPatch {
  const picked: SettingsPatch = {};
  for (const column of WRITABLE_SETTINGS_COLUMNS) {
    const value = patch[column];
    if (value !== undefined) Object.assign(picked, { [column]: value });
  }
  return picked;
}

/** Null data means the row does not exist yet; sync_wallet recreates it. */
export async function fetchSettings(): Promise<Result<Settings | null>> {
  const { data, error } = await settingsColumns.run((columns) => supabase.from('settings').select(columns).maybeSingle<Settings>());
  if (error) return fail(error.message);
  return ok(data);
}

/**
 * Plain UPDATE, never upsert: an upsert's ON CONFLICT DO UPDATE touches user_id and
 * pass_cap, which clients have no column privilege on, so it fails by design.
 */
export async function updateSettings(userId: string, patch: SettingsPatch): Promise<Result<Settings>> {
  const { data, error } = await settingsColumns.run((columns, strip) =>
    supabase.from('settings').update(strip(writableColumns(patch))).eq('user_id', userId).select(columns).maybeSingle<Settings>()
  );
  if (error) return fail(error.message);
  if (data === null) return fail('Your settings could not be found. Reload the app and try again.');
  return ok(data);
}

/**
 * Switches the prayer alarms on or off in one database call: the flag on settings and the 10 anchor
 * rows (five prayers, five reminders), created or re-activated, or deactivated. Safe to repeat.
 */
export async function setPrayersEnabled(enabled: boolean): Promise<Result<null>> {
  const { error } = await supabase.rpc('set_prayers_enabled', { p_enabled: enabled });
  if (error) return fail(error.message);
  return ok(null);
}

/**
 * Creates the settings row when it is missing (the signup trigger normally makes it). A plain
 * INSERT of the granted columns only, so the device zone is in place before the first
 * sync_wallet anchors the wallet.
 */
export async function createSettings(userId: string, timezone: string): Promise<Result<Settings>> {
  const { data, error } = await settingsColumns.run((columns) =>
    supabase.from('settings').insert({ user_id: userId, timezone }).select(columns).single<Settings>()
  );
  if (error || data === null) return fail(error?.message ?? 'No data');
  return ok(data);
}
