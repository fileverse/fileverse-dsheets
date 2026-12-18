import type { Cell } from '../types';

/**
 * What a formula reads from a single-cell reference: null for a blank cell,
 * as in Google Sheets, so ISBLANK is TRUE and each operator coerces it by
 * context. Blank means no value and no rich text: a cell with no formula and
 * no `v`, or a formula whose result is blank (a live engine holds that as no
 * `v`, a reopened one as `v: null`; both read the same). A formula that
 * returned "" is not blank. The main thread and the formula worker both read
 * single cells through this, each passing its own value reader.
 */
export function cellReadByFormula(
  cell: Cell | null | undefined,
  valueOf: (cell: Cell) => unknown,
): unknown {
  if (!cell) return null;
  // Rich text typed in the editor has no `v`; its text is in `ct.s`.
  if (cell.ct?.t === 'inlineStr' && Array.isArray(cell.ct.s)) {
    return valueOf(cell);
  }
  if (cell.v == null) return null;
  if (cell.v === '' && !cell.f) return null;
  return valueOf(cell);
}
