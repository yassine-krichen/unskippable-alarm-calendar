export const PIN_LENGTH = 4;
/** Slow enough to be felt by a script, not by a person. A 4-digit PIN is still a curtain and not a safe (docs/lock.md). */
const ITERATIONS = 310_000;

export interface PinRecord {
  /** Base64. */
  salt: string;
  hash: string;
  iterations: number;
}

export const isPin = (value: string): boolean => new RegExp(`^\\d{${PIN_LENGTH}}$`).test(value);

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

async function derive(pin: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function hashPin(pin: string): Promise<PinRecord> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: toBase64(salt), hash: toBase64(await derive(pin, salt, ITERATIONS)), iterations: ITERATIONS };
}

export async function matchesPin(pin: string, record: PinRecord): Promise<boolean> {
  const expected = fromBase64(record.hash);
  const actual = await derive(pin, fromBase64(record.salt), record.iterations);
  // Every byte is looked at, whatever the first ones say.
  let difference = expected.length ^ actual.length;
  actual.forEach((byte, index) => (difference |= byte ^ (expected[index] ?? 0)));
  return difference === 0;
}

const FREE_TRIES = 3;
const DELAYS_S = [30, 60, 5 * 60, 15 * 60, 60 * 60] as const;

/** How long to wait after this many wrong tries in a row: nothing for the first three, then longer each time. */
export function waitAfterMs(failures: number): number {
  if (failures < FREE_TRIES) return 0;
  return (DELAYS_S[Math.min(failures - FREE_TRIES, DELAYS_S.length - 1)] ?? 0) * 1000;
}
