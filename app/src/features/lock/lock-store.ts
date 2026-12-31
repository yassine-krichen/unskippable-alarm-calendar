import { z } from 'zod';
import { create } from 'zustand';

import { readDevicePreference, writeDevicePreference } from '@/lib/device-preference';

import { hashPin, matchesPin, waitAfterMs, type PinRecord } from './pin';

const LOCK_KEY = 'alarm-calendar.lock';
const HIDE_KEY = 'alarm-calendar.hide-alarm-details';

/** Minutes without use after which it locks; 0 is "as soon as I leave". */
export const LOCK_AFTER_MINUTES = [0, 1, 5, 15, 60] as const;
const DEFAULT_LOCK_AFTER = 5;

const recordSchema = z.object({
  salt: z.string().min(1),
  hash: z.string().min(1),
  iterations: z.number().int().positive(),
  biometric: z.boolean(),
  lockAfterMin: z.number().min(0),
  failures: z.number().int().min(0),
  /** Epoch ms before which no PIN is tried. */
  waitUntil: z.number(),
});
export type LockRecord = z.infer<typeof recordSchema>;

interface LockState {
  /** Null when the app has no lock. */
  record: LockRecord | null;
  locked: boolean;
}

function read(): LockRecord | null {
  try {
    const parsed = recordSchema.safeParse(JSON.parse(readDevicePreference(LOCK_KEY) ?? 'null'));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// Read before anything is drawn, so a locked app never shows a frame of itself at launch.
const initial = read();
export const useLockStore = create<LockState>(() => ({ record: initial, locked: initial !== null }));

function save(record: LockRecord): boolean {
  useLockStore.setState({ record });
  return writeDevicePreference(LOCK_KEY, JSON.stringify(record));
}

/** Sets or changes the PIN. False when the device refused to keep it, in which case there is no lock. */
export async function setPin(pin: string): Promise<boolean> {
  const hashed: PinRecord = await hashPin(pin);
  const before = useLockStore.getState().record;
  const kept = save({ biometric: false, lockAfterMin: DEFAULT_LOCK_AFTER, ...before, ...hashed, failures: 0, waitUntil: 0 });
  if (!kept) useLockStore.setState({ record: before });
  return kept;
}

export function updateLock(patch: Partial<Pick<LockRecord, 'biometric' | 'lockAfterMin'>>): void {
  const { record } = useLockStore.getState();
  if (record !== null) save({ ...record, ...patch });
}

export function lock(): void {
  if (useLockStore.getState().record !== null) useLockStore.setState({ locked: true });
}

/** After the right PIN, a fingerprint or face, or a fresh sign-in. */
export function unlock(): void {
  const { record } = useLockStore.getState();
  if (record !== null && (record.failures > 0 || record.waitUntil > 0)) save({ ...record, failures: 0, waitUntil: 0 });
  useLockStore.setState({ locked: false });
}

/** Takes the lock off this device: turned off, forgotten PIN after signing in again, or signed out. */
export function removeLock(): void {
  try {
    window.localStorage.removeItem(LOCK_KEY);
  } catch {
    // It could not have been stored either.
  }
  useLockStore.setState({ record: null, locked: false });
}

export type PinResult = 'ok' | 'wrong' | 'wait';

/** How long until a PIN may be tried again. Never longer than the longest wait, so a clock put back cannot lock for days. */
export function waitLeftMs(record: LockRecord | null, nowMs: number): number {
  if (record === null) return 0;
  return Math.min(waitAfterMs(record.failures), Math.max(0, record.waitUntil - nowMs));
}

/** Tries a PIN. The failure is written before the answer is known, so closing the app does not give a free try. */
export async function tryPin(pin: string, nowMs: number = Date.now()): Promise<PinResult> {
  const { record } = useLockStore.getState();
  if (record === null) return 'ok';
  if (waitLeftMs(record, nowMs) > 0) return 'wait';
  const failures = record.failures + 1;
  const counted: LockRecord = { ...record, failures, waitUntil: nowMs + waitAfterMs(failures) };
  writeDevicePreference(LOCK_KEY, JSON.stringify(counted));
  if (await matchesPin(pin, record)) {
    save({ ...record, failures: 0, waitUntil: 0 });
    return 'ok';
  }
  save(counted);
  return 'wrong';
}

// ---------------------------------------------------------------------------
// Titles and notes on the alarm screen. Its own switch, useful without a PIN too.
// ---------------------------------------------------------------------------
let hideDetails: boolean | null = null;
const listeners = new Set<() => void>();

export function getHideDetails(): boolean {
  return hideDetails ?? readDevicePreference(HIDE_KEY) === 'true';
}

/** Returns false when storage refused the value; the choice still applies until restart. */
export function setHideDetails(hide: boolean): boolean {
  hideDetails = hide;
  const stored = writeDevicePreference(HIDE_KEY, String(hide));
  listeners.forEach((listener) => listener());
  return stored;
}

/** Lets the schedule sync hand the choice to the alarm engine. */
export function subscribeHideDetails(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
