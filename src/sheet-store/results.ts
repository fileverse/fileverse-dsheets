import type { CellResult } from './types';

const RELATIVE_TOLERANCE = 1e-12;

/** Display text ending in a crypto unit; the unit is part of the result. */
const cryptoText = (m: unknown): string =>
  typeof m === 'string' && /\d (ETH|SOL|BTC)$/.test(m) ? m : '';

/**
 * Whether a computed result matches the stored one: numbers within a relative
 * 1e-12, everything else exactly. The display text `m` is compared only when
 * it carries a crypto unit, or when `exactText` is set.
 */
export function resultsEqual(
  a: CellResult | null | undefined,
  b: CellResult | null | undefined,
  exactText = false,
): boolean {
  if (!a || !b) return !a && !b;
  if (exactText ? a.m !== b.m : cryptoText(a.m) !== cryptoText(b.m))
    return false;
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
