import type { CellResult } from './types';

const RELATIVE_TOLERANCE = 1e-12;

/**
 * Whether a computed result matches the stored one: numbers within a relative
 * 1e-12, everything else exactly. The display text `m` is not compared.
 */
export function resultsEqual(
  a: CellResult | null | undefined,
  b: CellResult | null | undefined,
): boolean {
  if (!a || !b) return !a && !b;
  const x = a.v;
  const y = b.v;
  if (typeof x === 'number' && typeof y === 'number') {
    if (x === y) return true;
    if (Number.isNaN(x) && Number.isNaN(y)) return true;
    return (
      Math.abs(x - y) <= RELATIVE_TOLERANCE * Math.max(Math.abs(x), Math.abs(y))
    );
  }
  return x === y;
}
