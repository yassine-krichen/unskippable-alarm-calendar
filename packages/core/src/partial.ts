/** How much of something was done when it was not all of it. 100 is simply done. */
export const PARTIAL_PERCENTS = [25, 50, 75] as const;
export type PartialPercent = (typeof PARTIAL_PERCENTS)[number];

export const PARTIAL_REASON_MAX = 500;
export const MIN_VERSION_MAX = 200;

export function isPartialPercent(value: unknown): value is PartialPercent {
  return (PARTIAL_PERCENTS as readonly unknown[]).includes(value);
}
