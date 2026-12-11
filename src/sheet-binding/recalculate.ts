import { isDraft, original } from 'immer';
import type { Context } from '../sheet-engine/core/context';
import {
  execFunctionGroup,
  execfunction,
  groupValuesRefresh,
} from '../sheet-engine/core/modules/formula';
import {
  FORMULA_ASYNC_EVAL_THRESHOLD,
  isFormulaEvalPending,
  keepQueuedFormats,
  type FormulaAsyncEvalJob,
} from '../sheet-engine/core/modules/formula-async-eval';
import { clearRangeValuePassCache } from '../sheet-engine/core/modules/formula-range-cache';
import { collectTransitiveFormulaDependents } from '../sheet-engine/core/modules/formula-transitive-deps';
import type { CellResult, TabId } from '../sheet-store';
import type { CellId } from './apply-batch';
import { engineParts } from './engine-cell';
import { PositionIndex } from './position-index';

/** Functions whose result changes without any input changing. */
const VOLATILE =
  /(^|[^A-Za-z0-9_.])(RAND|RANDBETWEEN|RANDARRAY|NOW|TODAY)\s*\(/i;

const isThenable = (value: unknown) =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { then?: unknown }).then === 'function';

/** A recomputed formula cell and the result the engine now shows for it. */
export type Recomputed = CellId & { result: CellResult | null };

/** Cells of formula jobs taken from an engine, by ID, until a recorded recalculation evaluates them. */
const taken = new WeakMap<object, Map<string, CellId>>();

const idKey = ({ tab, row, col }: CellId) => `${tab}:${row}:${col}`;

/**
 * Takes the engine's pending formula job while its positions still hold: the
 * cells it has not evaluated are kept by row and column ID, and the job is
 * dropped, so no row or column change and no later pass leaves it writing at
 * stale positions or replaces it unevaluated.
 */
export function takePendingJob(ctx: Context): void {
  const job = ctx.formulaAsyncEval;
  if (!job) return;
  const cells = taken.get(ctx.formulaCache) ?? new Map<string, CellId>();
  for (const { r, c, id } of job.formulaRunList.slice(job.nextIndex)) {
    const sheet = ctx.luckysheetfile.find((s) => s.id === id);
    const row = sheet?.rowIds?.[r];
    const col = sheet?.colIds?.[c];
    if (row && col) cells.set(`${id}:${row}:${col}`, { tab: id, row, col });
  }
  taken.set(ctx.formulaCache, cells);
  ctx.formulaAsyncEval = null;
  ctx.isFormulaCalculating = false;
  ctx.formulaCache.execFunctionExist = undefined;
  clearRangeValuePassCache(ctx.formulaCache);
  ctx.formulaCache.execFunctionGlobalData = null as never;
}

/** Whether cells taken from a pending job wait for a recorded recalculation. */
export const hasTakenCells = (ctx: Context): boolean =>
  (taken.get(ctx.formulaCache)?.size ?? 0) > 0;

let rebuiltJobs = 0;

/** A cell a rebuilt job will compute, at the position its row and column ID hold now. */
type JobCell = { tab: TabId; r: number; c: number; formula: string };

/**
 * Puts the cells a taken job had still to compute back as a background job,
 * at the positions their row and column IDs hold now. A job the group pass
 * has already started keeps its own cells, after these.
 */
function startRebuiltJob(
  ctx: Context,
  cells: JobCell[],
  calcChainKeys: string[],
): void {
  const started = ctx.formulaAsyncEval;
  const mine = new Set(cells.map(({ tab, r, c }) => `${tab}:${r}:${c}`));
  const list: FormulaAsyncEvalJob['formulaRunList'] = cells.map(
    ({ tab, r, c, formula }) => ({ r, c, id: tab, calc_funcStr: formula }),
  );
  if (started)
    for (const item of started.formulaRunList.slice(started.nextIndex))
      if (!mine.has(`${item.id}:${item.r}:${item.c}`)) list.push(item);
  rebuiltJobs += 1;
  ctx.formulaAsyncEval = {
    formulaRunList: list,
    calcChainKeys: started?.calcChainKeys ?? calcChainKeys,
    impactedByCircular: started?.impactedByCircular ?? [],
    cycleNodes: started?.cycleNodes ?? [],
    workerSnapshotKey: `formula-job-rebuilt-${rebuiltJobs}`,
    fullPassEpoch: null,
    nextIndex: 0,
    total: list.length,
    debug: started?.debug ?? {
      mode: 'main-thread',
      lastChunkMs: 0,
      lastChunkSize: 0,
      completedChunks: 0,
      fallbackChunks: 0,
      workerAvailable: false,
      unsafeFormulaCount: 0,
      workerFormulaCount: 0,
      totalWorkerFormulas: 0,
      totalMainThreadFormulas: 0,
      lastError: null,
    },
  };
  ctx.isFormulaCalculating = true;
}

/**
 * Computes the cells whose content the store changed, on any tab, and
 * everything that depends on them: a changed formula is evaluated (and its
 * value set first, so its dependents read it), then the engine's pass runs
 * the dependents of every changed cell. Results reach the engine through
 * `groupValuesRefresh`, so a recorded recipe sends them to the store as
 * results.
 *
 * `keep(tab, r, c)` names cells whose stored result stays (network cells):
 * they are not evaluated and their recomputed values are dropped. With
 * `keepVolatile`, so are volatile formulas (`RAND`, `NOW`, ...) and every
 * formula computed from one, which keeps the cells this client writes
 * deterministic. `inputs` are cells whose shown result came from the store:
 * the pass computes their dependents from it and does not compute them first.
 * A pending formula job is taken first (`takePendingJob`); with `pending`,
 * for a recorded recipe, the cells taken from jobs are computed too, where
 * they are now: 15 or more of them are rebuilt as a background job (the
 * engine's own threshold), fewer are computed at once. Returns the formula
 * cells recomputed and the results they show.
 */
export function recalculate(
  ctx: Context,
  given: CellId[],
  options: {
    keep?: (tab: TabId, r: number, c: number) => boolean;
    keepVolatile?: boolean;
    inputs?: CellId[];
    pending?: boolean;
  } = {},
): Recomputed[] {
  takePendingJob(ctx);
  let cells = given;
  const own = options.pending ? taken.get(ctx.formulaCache) : undefined;
  if (own) taken.delete(ctx.formulaCache);
  const index = PositionIndex.fromSheets(ctx.luckysheetfile);
  const dataOf = (tab: TabId) =>
    ctx.luckysheetfile.find((s) => s.id === tab)?.data;
  const formulaOf = (tab: TabId, r: number, c: number) => {
    const f = (dataOf(tab)?.[r]?.[c] as { f?: unknown } | null)?.f;
    return typeof f === 'string' && f.length > 0 ? f : null;
  };
  const kept = (tab: TabId, r: number, c: number) =>
    !!options.keep?.(tab, r, c) ||
    (!!options.keepVolatile && VOLATILE.test(formulaOf(tab, r, c) ?? ''));
  // The cells a taken job had still to compute, where they are now. A job's
  // worth of them stays a background job instead of freezing the main thread.
  let jobCells: JobCell[] = [];
  if (own) {
    const asked = new Set(given.map(idKey));
    const fresh = [...own.values()].filter((c) => !asked.has(idKey(c)));
    const shown: JobCell[] = [];
    for (const { tab, row, col } of fresh) {
      const r = index.indexOf(tab, 'rows', row);
      const c = index.indexOf(tab, 'cols', col);
      const formula = r >= 0 && c >= 0 ? formulaOf(tab, r, c) : null;
      if (formula && !kept(tab, r, c)) shown.push({ tab, r, c, formula });
    }
    if (shown.length >= FORMULA_ASYNC_EVAL_THRESHOLD) jobCells = shown;
    else cells = [...given, ...fresh];
  }
  const changed: Array<{ r: number; c: number; i: TabId }> = [];
  // The calc chain's entries once, read from the committed state: without
  // the set, each evaluation scans the chain through the draft.
  const base = isDraft(ctx) ? (original(ctx) as Context) : ctx;
  const chained = new Set<string>();
  for (const sheet of base.luckysheetfile)
    for (const entry of sheet.calcChain ?? [])
      chained.add(`${entry.r}_${entry.c}_${entry.id ?? sheet.id}`);
  for (const { tab, row, col } of cells) {
    const data = dataOf(tab);
    const r = index.indexOf(tab, 'rows', row);
    const c = index.indexOf(tab, 'cols', col);
    if (!data || r < 0 || c < 0) continue;
    changed.push({ r, c, i: tab });
    const formula = formulaOf(tab, r, c);
    if (!formula || kept(tab, r, c)) continue;
    const [, v, f, spe] = execfunction(ctx, formula, r, c, tab, chained);
    chained.add(`${r}_${c}_${tab}`);
    if (data[r][c] && !Array.isArray(v) && !isThenable(v))
      data[r][c] = { ...data[r][c], v } as never;
    ctx.groupValuesRefreshData.push({ r, c, v, f, spe, id: tab } as never);
  }
  for (const { tab, row, col } of options.inputs ?? []) {
    const r = index.indexOf(tab, 'rows', row);
    const c = index.indexOf(tab, 'cols', col);
    if (dataOf(tab) && r >= 0 && c >= 0) changed.push({ r, c, i: tab });
  }
  // The job's cells are not computed here, but the pass still finds what
  // depends on them.
  for (const { tab, r, c } of jobCells) changed.push({ r, c, i: tab });
  const passFrom = ctx.groupValuesRefreshData.length;
  if (changed.length > 0) {
    ctx.formulaCache.execFunctionExist = changed.reverse();
    // @ts-expect-error: a pass over every changed cell passes null for the origin
    execFunctionGroup(ctx, null, null, null, null, null);
    ctx.formulaCache.execFunctionExist = undefined;
    if (!isFormulaEvalPending(ctx))
      ctx.formulaCache.execFunctionGlobalData = null as never;
  }
  if (jobCells.length > 0) {
    // What the pass computed read the job's cells as they were, so it is
    // computed again after them, in the order the pass ran it, and the values
    // it gave are not shown or stored meanwhile.
    const mine = new Set(jobCells.map(({ tab, r, c }) => `${tab}:${r}:${c}`));
    const later: JobCell[] = [];
    const queued = new Set<string>();
    for (const item of (
      ctx.groupValuesRefreshData as Array<{ r: number; c: number; id: TabId }>
    ).slice(passFrom)) {
      const key = `${item.id}:${item.r}:${item.c}`;
      const formula = formulaOf(item.id, item.r, item.c);
      if (mine.has(key) || queued.has(key) || !formula) continue;
      if (kept(item.id, item.r, item.c)) continue;
      queued.add(key);
      later.push({ tab: item.id, r: item.r, c: item.c, formula });
    }
    ctx.groupValuesRefreshData = (
      ctx.groupValuesRefreshData as Array<{ r: number; c: number; id: TabId }>
    ).filter((item) => {
      const key = `${item.id}:${item.r}:${item.c}`;
      return !mine.has(key) && !queued.has(key);
    }) as never;
    startRebuiltJob(ctx, [...jobCells, ...later], [...chained]);
  }
  const refreshed = ctx.groupValuesRefreshData as Array<{
    r: number;
    c: number;
    v: unknown;
    id: TabId;
  }>;
  const dropped = new Set<string>();
  for (const item of refreshed) {
    if (!kept(item.id, item.r, item.c) && !isThenable(item.v)) continue;
    const key = `${item.id}:${item.r}:${item.c}`;
    dropped.add(key);
    if (options.keepVolatile && !options.keep?.(item.id, item.r, item.c))
      for (const dependent of collectTransitiveFormulaDependents(
        key,
        ctx.formulaCache.revDepsByCell,
      ))
        dropped.add(dependent);
  }
  ctx.groupValuesRefreshData = refreshed.filter(
    (item) => !dropped.has(`${item.id}:${item.r}:${item.c}`),
  ) as never;
  const done = (ctx.groupValuesRefreshData as typeof refreshed).map((item) => ({
    tab: item.id,
    r: item.r,
    c: item.c,
  }));
  // Only the store's own recalculation: the author's engine has already given
  // the formula whatever format its inputs call for. The pass may have left
  // the work to a background job.
  keepQueuedFormats(ctx.groupValuesRefreshData);
  const left = ctx.formulaAsyncEval as FormulaAsyncEvalJob | null | undefined;
  if (left) left.keepFormats = true;
  if (done.length > 0) groupValuesRefresh(ctx);
  const out: Recomputed[] = [];
  const seen = new Set<string>();
  for (const { tab, r, c } of done) {
    const row = index.idAt(tab, 'rows', r);
    const col = index.idAt(tab, 'cols', c);
    const key = `${tab}:${r}:${c}`;
    if (!row || !col || seen.has(key)) continue;
    seen.add(key);
    out.push({
      tab,
      row,
      col,
      result: engineParts(dataOf(tab)?.[r]?.[c] ?? null).result ?? null,
    });
  }
  return out;
}
