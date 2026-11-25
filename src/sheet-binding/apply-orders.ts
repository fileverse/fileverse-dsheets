import type { Axis, ChangeBatch, OrderChange, TabId } from '../sheet-store';
import type { Context } from '../sheet-engine/core/context';
import type { Sheet } from '../sheet-engine/core/types';
import { groupValuesRefresh } from '../sheet-engine/core/modules/formula';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import { setActiveAxisIds } from '../sheet-engine/core/utils/axis-ids';
import { permuteAxis } from '../sheet-engine/core/utils/permute-axis';
import { takePendingJob } from './recalculate';

/** Row and column IDs a batch made shown: their cells are read from the store. */
export type ShownIds = { tab: TabId; axis: Axis; ids: string[] };

type AxisOrder = OrderChange & { tab: TabId; type: Axis };

const axisOrders = (batch: ChangeBatch): AxisOrder[] =>
  batch.orders.filter(
    (order): order is AxisOrder =>
      order.tab !== null && order.type !== 'tabOrder',
  );

/** IDs each order change adds to the store's shown order. */
export function shownIds(batch: ChangeBatch): ShownIds[] {
  return axisOrders(batch)
    .map((order) => {
      const previous = new Set(order.previous);
      return {
        tab: order.tab,
        axis: order.type,
        ids: order.order.filter((id) => !previous.has(id)),
      };
    })
    .filter((shown) => shown.ids.length > 0);
}

const engineType = (axis: Axis) => (axis === 'rows' ? 'row' : 'column');
const idsOf = (sheet: Sheet, axis: Axis) =>
  (axis === 'rows' ? sheet.rowIds : sheet.colIds) ?? [];

/** Read-only flags go with the rows or columns a collaborator removed; the engine refuses to delete flagged ones. */
function dropReadOnly(sheet: Sheet, axis: Axis, start: number, end: number) {
  const key = axis === 'rows' ? 'rowReadOnly' : 'colReadOnly';
  const flags = sheet.config?.[key];
  if (!flags) return;
  const kept = { ...flags };
  for (let p = start; p <= end; p += 1) delete kept[p];
  sheet.config = { ...sheet.config, [key]: kept };
}

/** Writes the formula values the engine queued by position before the next change moves rows or columns. */
function refreshMoved(ctx: Context): void {
  if (ctx.groupValuesRefreshData.length > 0) groupValuesRefresh(ctx);
}

function deleteRuns(
  ctx: Context,
  sheet: Sheet,
  axis: Axis,
  positions: number[],
): void {
  const sorted = [...positions].sort((x, y) => y - x);
  let i = 0;
  while (i < sorted.length) {
    let start = sorted[i];
    const end = start;
    i += 1;
    while (i < sorted.length && sorted[i] === start - 1) {
      start = sorted[i];
      i += 1;
    }
    dropReadOnly(sheet, axis, start, end);
    takePendingJob(ctx);
    deleteRowCol(ctx, {
      type: engineType(axis),
      start,
      end,
      id: sheet.id,
      skipFilterVisibleOnly: true,
    });
    refreshMoved(ctx);
  }
}

function insertRun(
  ctx: Context,
  sheet: Sheet,
  axis: Axis,
  after: string | null,
  ids: string[],
): void {
  const at = after === null ? 0 : idsOf(sheet, axis).indexOf(after);
  takePendingJob(ctx);
  setActiveAxisIds({ take: () => ids });
  try {
    insertRowCol(
      ctx,
      {
        type: engineType(axis),
        index: at,
        count: ids.length,
        direction: after === null ? 'lefttop' : 'rightbottom',
        id: sheet.id,
      } as never,
      false,
    );
  } finally {
    setActiveAxisIds(null);
  }
  const start = after === null ? 0 : at + 1;
  const landed = idsOf(sheet, axis).slice(start, start + ids.length);
  if (landed.some((id, i) => id !== ids[i])) return;
  const data = sheet.data ?? [];
  if (axis === 'rows')
    for (let r = start; r < start + ids.length; r += 1)
      data[r] = data[r].map(() => null);
  else
    for (const row of data)
      for (let c = start; c < start + ids.length; c += 1) row[c] = null;
}

/**
 * Applies a batch's row and column order changes to the engine as the step
 * from the store's previous order to its new one: what the collaborator (or
 * undo) removed, reordered and added. Rows and columns this engine added or
 * removed but has not sent yet are left as they are. Added rows and columns
 * start empty; their cells are read from the store afterwards. Formula text
 * is written again from the store's formulas by the caller. A pending formula
 * job is taken before each step (`takePendingJob`), as the engine's own
 * delete can start one.
 */
export function applyOrderChanges(ctx: Context, batch: ChangeBatch): void {
  for (const order of axisOrders(batch)) {
    const sheet = ctx.luckysheetfile.find((s) => s.id === order.tab);
    if (!sheet?.rowIds || !sheet.colIds) continue;
    const previous = new Set(order.previous);
    const next = new Set(order.order);
    const removed = idsOf(sheet, order.type)
      .map((id, i) => (previous.has(id) && !next.has(id) ? i : -1))
      .filter((i) => i >= 0);
    if (removed.length > 0) deleteRuns(ctx, sheet, order.type, removed);

    const kept = idsOf(sheet, order.type);
    const common = new Set(kept.filter((id) => next.has(id)));
    const target = order.order.filter((id) => common.has(id));
    let t = 0;
    const reordered = kept.map((id) => (common.has(id) ? target[t++] : id));
    if (reordered.some((id, i) => id !== kept[i])) {
      takePendingJob(ctx);
      permuteAxis(ctx, sheet, order.type, reordered);
    }

    let shown = new Set(idsOf(sheet, order.type));
    let run: string[] = [];
    let anchor: string | null = null;
    const flush = () => {
      if (run.length === 0) return;
      insertRun(ctx, sheet, order.type, anchor, run);
      refreshMoved(ctx);
      shown = new Set(idsOf(sheet, order.type));
      run = [];
    };
    let last: string | null = null;
    for (const id of order.order) {
      if (shown.has(id)) {
        flush();
        last = id;
      } else if (!previous.has(id)) {
        if (run.length === 0) anchor = last;
        run.push(id);
      } else {
        flush();
      }
    }
    flush();
  }
}
