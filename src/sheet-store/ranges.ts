import type { VisibleOrder } from './order';
import type { Axis, AxisPoint, RangeRef } from './types';

export type Span = { r: [number, number] | null; c: [number, number] | null };

const pointPosition = (point: AxisPoint, order: VisibleOrder): number =>
  typeof point === 'number' ? point : (order.index.get(point) ?? -1);

const pair = (
  a: AxisPoint,
  b: AxisPoint,
  order: VisibleOrder,
): [number, number] | undefined => {
  const pa = pointPosition(a, order);
  const pb = pointPosition(b, order);
  if (pa < 0 || pb < 0) return undefined;
  return [Math.min(pa, pb), Math.max(pa, pb)];
};

/** Display positions a range covers; null on an axis means all of it. */
export function rangeSpan(
  range: RangeRef,
  rows: VisibleOrder,
  cols: VisibleOrder,
): Span | null {
  switch (range.kind) {
    case 'all':
      return { r: null, c: null };
    case 'rows': {
      const r = pair(range.r1, range.r2, rows);
      return r ? { r, c: null } : null;
    }
    case 'cols': {
      const c = pair(range.c1, range.c2, cols);
      return c ? { r: null, c } : null;
    }
    case 'cells': {
      const r = pair(range.r1, range.r2, rows);
      const c = pair(range.c1, range.c2, cols);
      return r && c ? { r, c } : null;
    }
  }
}

export const spanContains = (span: Span, row: number, col: number) =>
  (!span.r || (row >= span.r[0] && row <= span.r[1])) &&
  (!span.c || (col >= span.c[0] && col <= span.c[1]));

export const spansOverlap = (a: Span, b: Span) => {
  const axis = (x: [number, number] | null, y: [number, number] | null) =>
    !x || !y || (x[0] <= y[1] && y[0] <= x[1]);
  return axis(a.r, b.r) && axis(a.c, b.c);
};

/**
 * Ends of a range after the IDs in `removing` are deleted: a removed end moves
 * inward to the nearest surviving row or column. Undefined when nothing
 * changes, null when no row or column of the range survives.
 */
export function shrinkEnds(
  a: AxisPoint,
  b: AxisPoint,
  before: VisibleOrder,
  removing: ReadonlySet<string>,
): { a: AxisPoint; b: AxisPoint } | null | undefined {
  const aGone = typeof a === 'string' && removing.has(a);
  const bGone = typeof b === 'string' && removing.has(b);
  if (!aGone && !bGone) return undefined;
  const pa = pointPosition(a, before);
  const pb = pointPosition(b, before);
  if (pa < 0 || pb < 0) return undefined;
  const lo = Math.min(pa, pb);
  const hi = Math.max(pa, pb);
  const shown = before.ids.length;
  const survives = (p: number) => p >= shown || !removing.has(before.ids[p]);
  let newLo = lo;
  while (newLo <= hi && !survives(newLo)) newLo += 1;
  if (newLo > hi) return null;
  let newHi = hi;
  while (newHi > newLo && !survives(newHi)) newHi -= 1;
  const at = (p: number): AxisPoint => (p >= shown ? p : before.ids[p]);
  const aIsLo = pa <= pb;
  return {
    a: aGone ? at(aIsLo ? newLo : newHi) : a,
    b: bGone ? at(aIsLo ? newHi : newLo) : b,
  };
}

/**
 * Ends of a range written without seeing a delete: an end on a deleted ID
 * moves inward to the nearest shown row or column, as `shrinkEnds` moves it
 * for a range the delete saw. `gap` places a deleted ID by how many shown IDs
 * come before it: undefined when the ID is not deleted, -1 when it cannot be
 * placed. Undefined when nothing changes, null when no shown row or column
 * lies between the ends.
 */
export function deletedEnds(
  a: AxisPoint,
  b: AxisPoint,
  order: VisibleOrder,
  gap: (id: string) => number | undefined,
): { a: AxisPoint; b: AxisPoint } | null | undefined {
  const ga = typeof a === 'string' ? gap(a) : undefined;
  const gb = typeof b === 'string' ? gap(b) : undefined;
  if ((ga === undefined && gb === undefined) || ga === -1 || gb === -1)
    return undefined;
  const pa = ga === undefined ? pointPosition(a, order) : ga - 0.5;
  const pb = gb === undefined ? pointPosition(b, order) : gb - 0.5;
  if (pa === -1 || pb === -1) return undefined;
  const lo = Math.ceil(Math.min(pa, pb));
  const hi = Math.floor(Math.max(pa, pb));
  if (lo > hi) return null;
  const shown = order.ids.length;
  const at = (p: number): AxisPoint => (p >= shown ? p : order.ids[p]);
  const aIsLo = pa <= pb;
  return {
    a: ga === undefined ? a : at(aIsLo ? lo : hi),
    b: gb === undefined ? b : at(aIsLo ? hi : lo),
  };
}

/**
 * Ends of a range after the IDs in `sorted` are reordered: an end in the run
 * moves to the ID now at its old position, so the range keeps the rows or
 * columns it showed. Undefined when nothing changes.
 */
export function keepPositions(
  a: AxisPoint,
  b: AxisPoint,
  before: VisibleOrder,
  after: VisibleOrder,
  sorted: ReadonlySet<string>,
): { a: AxisPoint; b: AxisPoint } | undefined {
  const moved = (p: AxisPoint): AxisPoint =>
    typeof p === 'string' && sorted.has(p)
      ? after.ids[before.index.get(p)!]
      : p;
  const next = { a: moved(a), b: moved(b) };
  return next.a === a && next.b === b ? undefined : next;
}

/** As `keepPositions`, but a range of one row or column follows it, as its own row's data does. */
export function sortEnds(
  a: AxisPoint,
  b: AxisPoint,
  before: VisibleOrder,
  after: VisibleOrder,
  sorted: ReadonlySet<string>,
): { a: AxisPoint; b: AxisPoint } | undefined {
  return a === b ? undefined : keepPositions(a, b, before, after, sorted);
}

/** New ends for a range on one axis: undefined keeps them, null removes the range. */
export type EndsUpdate = (
  a: AxisPoint,
  b: AxisPoint,
) => { a: AxisPoint; b: AxisPoint } | null | undefined;

export function updateRange(
  range: RangeRef,
  axis: Axis,
  update: EndsUpdate,
): RangeRef | null | undefined {
  if (axis === 'rows' && (range.kind === 'cells' || range.kind === 'rows')) {
    const ends = update(range.r1, range.r2);
    if (!ends) return ends;
    return { ...range, r1: ends.a as string, r2: ends.b as string };
  }
  if (axis === 'cols' && (range.kind === 'cells' || range.kind === 'cols')) {
    const ends = update(range.c1, range.c2);
    if (!ends) return ends;
    return { ...range, c1: ends.a as string, c2: ends.b as string };
  }
  return undefined;
}
