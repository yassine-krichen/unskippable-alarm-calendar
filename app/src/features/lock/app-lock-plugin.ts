import { registerPlugin } from '@capacitor/core';

import { detectPlatform } from '@/lib/platform';

/** The JSON contract of AppLockPlugin.kt. Android only. */
interface AppLockPlugin {
  /** Whether a fingerprint or face is set up on the phone and usable. */
  isBiometricReady(): Promise<{ ready: boolean }>;
  /** Shows the system prompt. `ok: false` for anything else: cancelled, not recognised, too many tries. */
  authenticate(): Promise<{ ok: boolean }>;
  /** Keeps the app's content out of the recent apps screen. */
  setPrivate(options: { on: boolean }): Promise<void>;
}

const AppLock = registerPlugin<AppLockPlugin>('AppLock');

export async function isBiometricReady(): Promise<boolean> {
  if (detectPlatform() !== 'android') return false;
  return AppLock.isBiometricReady().then(
    ({ ready }) => ready,
    () => false
  );
}

export async function askBiometric(): Promise<boolean> {
  return AppLock.authenticate().then(
    ({ ok }) => ok,
    () => false
  );
}

export function setPrivate(on: boolean): void {
  if (detectPlatform() === 'android') AppLock.setPrivate({ on }).catch(() => undefined);
}
