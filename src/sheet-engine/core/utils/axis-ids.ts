import type { Sheet } from '../types';

/** Where a recipe gets the IDs of rows and columns it inserts, when its sheets keep IDs. */
export type AxisIdSource = {
  take(axis: 'rows' | 'cols', count: number): string[];
};

/** A source made once per state update and rewound before each run of its recipe. */
export type AxisIdPool = AxisIdSource & { rewind(): void };

let active: AxisIdSource | null = null;

export function setActiveAxisIds(source: AxisIdSource | null): void {
  active = source;
}

/**
 * New row or column IDs for a sheet that keeps them. The source is made
 * before the recipe runs, so a second run of the same recipe gets the same
 * IDs; there is no fallback that invents one inside the recipe.
 */
export function takeAxisIds(axis: 'rows' | 'cols', count: number): string[] {
  if (!active) throw new Error('sheet-engine: no row or column ID source');
  return active.take(axis, count);
}

/** A new ID list with `remove` IDs at `at` replaced by `add`; the list is replaced whole, never spliced. */
export const spliceIds = (
  ids: string[],
  at: number,
  remove: number,
  add: string[],
): string[] => [...ids.slice(0, at), ...add, ...ids.slice(at + remove)];

/** A new list with the block of `count` IDs at `start` moved to `target`, an index after the block is taken out. */
export const moveIds = (
  ids: string[],
  start: number,
  count: number,
  target: number,
): string[] =>
  spliceIds(
    spliceIds(ids, start, count, []),
    target,
    0,
    ids.slice(start, start + count),
  );

const fitted = (ids: string[], length: number, axis: 'rows' | 'cols') =>
  ids.length < length
    ? spliceIds(ids, ids.length, 0, takeAxisIds(axis, length - ids.length))
    : ids.slice(0, length);

/**
 * Keeps each sheet's ID lists as long as its grid. A recipe that grows or
 * shrinks the grid without inserting or deleting through the row and column
 * functions (pasting past the last row, adding rows at the bottom) changes
 * the end of the grid, so IDs are added or dropped there.
 */
export function fitAxisIds(sheets: Sheet[]): void {
  for (const sheet of sheets) {
    const { data, rowIds, colIds } = sheet;
    if (!data || !rowIds || !colIds) continue;
    if (rowIds.length !== data.length)
      sheet.rowIds = fitted(rowIds, data.length, 'rows');
    const width = data[0]?.length ?? colIds.length;
    if (colIds.length !== width) sheet.colIds = fitted(colIds, width, 'cols');
  }
}
