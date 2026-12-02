import _ from 'lodash';
import type { Context } from '../context';
import { getcellFormula } from './cell';
import {
  beginRangeValuePassCache,
  clearRangeValuePassCache,
} from './formula-range-cache';
import {
  execFunctionGroup,
  finishFullFormulaPass,
  parseCellKey,
} from './formula';
import type { FormulaAsyncEvalJob } from './formula-async-eval';

/**
 * Where a formula cell sits after a row or column edit, or null when the edit
 * removed it.
 */
export type CellMove = (cell: {
  id: string;
  r: number;
  c: number;
}) => { r: number; c: number } | null;

/**
 * A background formula job lists its cells by position. A local insert or
 * delete while it is pending moves those cells, so the rest of the job
 * would compute at the old positions and write one row off (TEC-3426).
 */

/** Cells of `sheetId` at or after `at` move down (or right) by `count`. */
export const insertMove =
  (
    sheetId: string,
    axis: 'row' | 'column',
    at: number,
    count: number,
  ): CellMove =>
  ({ id, r, c }) => {
    if (id !== sheetId) return { r, c };
    if (axis === 'row') return { r: r >= at ? r + count : r, c };
    return { r, c: c >= at ? c + count : c };
  };

/** Cells of `sheetId` from `start` to `end` are removed; the ones after move up (or left). */
export const deleteMove =
  (
    sheetId: string,
    axis: 'row' | 'column',
    start: number,
    end: number,
  ): CellMove =>
  ({ id, r, c }) => {
    if (id !== sheetId) return { r, c };
    const at = axis === 'row' ? r : c;
    if (at >= start && at <= end) return null;
    const moved = at > end ? at - (end - start + 1) : at;
    return axis === 'row' ? { r: moved, c } : { r, c: moved };
  };

type Rect = { row: number[]; column: number[] };

const inRect = ({ row, column }: Rect, r: number, c: number) =>
  r >= row[0] && r <= row[1] && c >= column[0] && c <= column[1];

/**
 * Insert cells and shift the rest right or down: in the rows (or columns) of
 * `range`, cells from its start on move by its width (or height). A cell
 * pushed past `size`, the grid's edge, is gone.
 */
export const insertShiftMove =
  (sheetId: string, axis: 'row' | 'column', range: Rect, size: number) =>
  ({ id, r, c }: { id: string; r: number; c: number }) => {
    const across = axis === 'row' ? c : r;
    const [from, to] = axis === 'row' ? range.column : range.row;
    const [start, end] = axis === 'row' ? range.row : range.column;
    const at = axis === 'row' ? r : c;
    if (id !== sheetId || across < from || across > to || at < start)
      return { r, c };
    const moved = at + (end - start + 1);
    if (moved >= size) return null;
    return axis === 'row' ? { r: moved, c } : { r, c: moved };
  };

/**
 * Delete cells and shift the rest left or up: the cells of `range` are
 * removed, and those after it in the same rows (or columns) move back.
 */
export const deleteShiftMove =
  (sheetId: string, axis: 'row' | 'column', range: Rect): CellMove =>
  ({ id, r, c }) => {
    const across = axis === 'row' ? c : r;
    const [from, to] = axis === 'row' ? range.column : range.row;
    if (id !== sheetId || across < from || across > to) return { r, c };
    const [start, end] = axis === 'row' ? range.row : range.column;
    return deleteMove(sheetId, axis, start, end)({ id, r, c });
  };

/**
 * A block dragged from `source` to `target`: its cells move with it, and the
 * ones it lands on are replaced.
 */
export const dragMove =
  (sheetId: string, source: Rect, target: Rect): CellMove =>
  ({ id, r, c }) => {
    if (id !== sheetId) return { r, c };
    if (inRect(source, r, c)) {
      return {
        r: r - source.row[0] + target.row[0],
        c: c - source.column[0] + target.column[0],
      };
    }
    return inRect(target, r, c) ? null : { r, c };
  };

let rebuiltJobs = 0;

/** `${sheetId}:${r}:${c}`, the key of impactedByCircular and cycleNodes. */
const parseCycleKey = (key: string) => {
  const parsed = parseCellKey(key);
  return parsed ? { id: parsed.sheetId, r: parsed.r, c: parsed.c } : null;
};

const parseChainKey = (key: string) => {
  const [r, c, ...rest] = key.split('_');
  return { id: rest.join('_'), r: Number(r), c: Number(c) };
};

/**
 * The formula text of a cell. A tab demoted to sparse `celldata` has no
 * `data`, so it is read from there; `getcellFormula` alone would report no
 * formula and the item would be dropped.
 */
const makeFormulaReader = (ctx: Context) => {
  const sparse = new Map<string, Map<string, string>>();
  return (id: string, r: number, c: number): string | null | undefined => {
    const sheet = ctx.luckysheetfile.find((s) => s.id === id);
    if (!sheet) return null;
    if (sheet.data) return getcellFormula(ctx, r, c, id);
    let cells = sparse.get(id);
    if (!cells) {
      cells = new Map();
      (sheet.celldata ?? []).forEach((cd) => {
        if (cd.v?.f != null) cells!.set(`${cd.r}:${cd.c}`, cd.v.f);
      });
      sparse.set(id, cells);
    }
    return cells.get(`${r}:${c}`);
  };
};

/**
 * Rebuilds the pending background formula job after an edit moved cells: the
 * cells it still had to compute, at their new positions and with their
 * current formula text. A cell the edit removed, or that no longer holds a
 * formula, is dropped. A new snapshot key makes the worker read the sheet as
 * it is now, and results of a chunk already sent for the old job are ignored
 * (the Workbook compares the key). With nothing left, the job ends.
 *
 * `pendingBefore` is the job that was pending before the edit. Does nothing
 * unless it is still the live job: an edit that finished it or replaced it
 * with a job of its own (the edit's recalculation starts one, already at the
 * new positions) must not be shifted a second time. Rebuilds even when none
 * of the job's cells moved: the edit still moved cells they read, which the
 * pass caches and the worker's snapshot hold by position. Call it after the
 * edit has moved the cells and rewritten their formulas.
 */
export function remapFormulaJob(
  ctx: Context,
  move: CellMove,
  pendingBefore: FormulaAsyncEvalJob | null | undefined,
): void {
  const job = ctx.formulaAsyncEval;
  if (!job || !pendingBefore || job !== pendingBefore) return;

  const readFormula = makeFormulaReader(ctx);
  const formulaRunList: FormulaAsyncEvalJob['formulaRunList'] = [];
  for (const item of job.formulaRunList.slice(job.nextIndex)) {
    const to = move(item);
    if (!to) continue;
    const text = readFormula(item.id, to.r, to.c);
    if (_.isNil(text)) continue;
    formulaRunList.push({ ...item, r: to.r, c: to.c, calc_funcStr: text });
  }

  const keep = <T extends { id: string; r: number; c: number }>(
    parsed: T,
  ): { id: string; r: number; c: number } | null => {
    const to = move(parsed);
    return to ? { id: parsed.id, ...to } : null;
  };
  const cycleKeys = (keys: string[]) =>
    keys
      .map((key) => {
        const parsed = parseCycleKey(key);
        return parsed ? keep(parsed) : null;
      })
      .filter((p): p is { id: string; r: number; c: number } => p != null)
      .map(({ id, r, c }) => `${id}:${r}:${c}`);
  const chainKeys = job.calcChainKeys
    .map((key) => keep(parseChainKey(key)))
    .filter((p): p is { id: string; r: number; c: number } => p != null)
    .map(({ id, r, c }) => `${r}_${c}_${id}`);

  // Results this job already computed sit in the cells (queued values are
  // written after each step). Both pass caches key values by position, so
  // drop the cell values and start the range cache empty.
  ctx.formulaCache.execFunctionGlobalData = null;
  beginRangeValuePassCache(ctx.formulaCache);

  if (formulaRunList.length === 0) {
    finishFullFormulaPass(ctx, job.fullPassEpoch);
    ctx.formulaCache.execFunctionExist = undefined;
    clearRangeValuePassCache(ctx.formulaCache);
    ctx.formulaAsyncEval = null;
    ctx.isFormulaCalculating = false;
    return;
  }

  rebuiltJobs += 1;
  ctx.formulaAsyncEval = {
    formulaRunList,
    calcChainKeys: chainKeys,
    impactedByCircular: cycleKeys(job.impactedByCircular),
    cycleNodes: cycleKeys(job.cycleNodes),
    workerSnapshotKey: `${job.workerSnapshotKey}-moved-${rebuiltJobs}`,
    fullPassEpoch: job.fullPassEpoch,
    nextIndex: 0,
    total: formulaRunList.length,
    debug: job.debug,
  };
}

/**
 * Drops the pending background formula job and starts a full pass over the
 * sheets as they are now. For undo and redo: their patches can move cells in
 * ways no single move describes (a drag, a shift, a delete under a filter),
 * so the job cannot be remapped. Does nothing without a pending job.
 */
export function restartFormulaJob(ctx: Context): void {
  if (!ctx.formulaAsyncEval) return;
  ctx.formulaAsyncEval = null;
  ctx.isFormulaCalculating = false;
  ctx.formulaCache.execFunctionExist = undefined;
  // @ts-expect-error: a full pass passes null for the edited cell
  execFunctionGroup(ctx, null, null, null, undefined, undefined, true);
}
