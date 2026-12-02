import _ from 'lodash';
import type { Context } from '../context';
import { getcellFormula } from './cell';
import { clearRangeValuePassCache } from './formula-range-cache';
import { finishFullFormulaPass, parseCellKey } from './formula';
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
 * new positions) must not be shifted a second time. Also does nothing when
 * the edit moved none of the job's cells and changed none of its formulas, so
 * the worker keeps its in-flight chunk. Call it after the edit has moved the
 * cells and rewritten their formulas.
 */
export function remapFormulaJob(
  ctx: Context,
  move: CellMove,
  pendingBefore: FormulaAsyncEvalJob | null | undefined,
): void {
  const job = ctx.formulaAsyncEval;
  if (!job || !pendingBefore || job !== pendingBefore) return;

  const readFormula = makeFormulaReader(ctx);
  const pending = job.formulaRunList.slice(job.nextIndex);
  const formulaRunList: FormulaAsyncEvalJob['formulaRunList'] = [];
  for (const item of pending) {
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

  const impactedByCircular = cycleKeys(job.impactedByCircular);
  const cycleNodes = cycleKeys(job.cycleNodes);
  if (
    _.isEqual(formulaRunList, pending) &&
    _.isEqual(chainKeys, job.calcChainKeys) &&
    _.isEqual(impactedByCircular, job.impactedByCircular) &&
    _.isEqual(cycleNodes, job.cycleNodes)
  )
    return;

  // Results this job already computed sit in the cells (queued values are
  // written after each step); the cache keys them by position, so drop it.
  ctx.formulaCache.execFunctionGlobalData = null;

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
    impactedByCircular,
    cycleNodes,
    workerSnapshotKey: `${job.workerSnapshotKey}-moved-${rebuiltJobs}`,
    fullPassEpoch: job.fullPassEpoch,
    nextIndex: 0,
    total: formulaRunList.length,
    debug: job.debug,
  };
}
