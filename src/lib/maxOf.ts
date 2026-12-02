/**
 * Returns the largest value, or 0 for an empty list.
 *
 * `Math.max(...values)` passes every element as a call argument, and V8 throws a
 * RangeError once a list passes roughly 125,000 entries.
 */
export function maxOf(values: readonly number[]): number {
  let max = 0;
  for (const value of values) {
    if (value > max) max = value;
  }
  return max;
}
