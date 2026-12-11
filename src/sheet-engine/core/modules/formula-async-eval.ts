/** Minimum formula count before deferring eval to chunked async (Step 1). */
export const FORMULA_ASYNC_EVAL_THRESHOLD = 15;

/** Formulas evaluated per animation frame during async recalc. */
export const FORMULA_ASYNC_CHUNK_SIZE = 50;

/** Use a Web Worker when the async job has at least this many formulas. */
export const FORMULA_WORKER_THRESHOLD = 100;

/** Formulas evaluated per worker message (larger — runs off main thread). */
export const FORMULA_WORKER_CHUNK_SIZE = 300;

/** Maximum time to wait for a worker chunk before falling back to the real engine. */
export const FORMULA_WORKER_CHUNK_TIMEOUT_MS = 30_000;

/** localStorage key for the optional formula execution debug panel. */
export const FORMULA_EXEC_DEBUG_STORAGE_KEY = 'fortune-formula-execution-debug';

export function isFormulaExecutionDebugEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(FORMULA_EXEC_DEBUG_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export type FormulaEvalDebugMode = 'worker' | 'main-thread' | 'fallback';

export type FormulaEvalDebug = {
  mode: FormulaEvalDebugMode;
  lastChunkMs: number;
  lastChunkSize: number;
  completedChunks: number;
  fallbackChunks: number;
  workerAvailable: boolean;
  unsafeFormulaCount: number;
  workerFormulaCount: number;
  totalWorkerFormulas: number;
  totalMainThreadFormulas: number;
  lastError: string | null;
};

export type FormulaAsyncEvalJob = {
  formulaRunList: Array<{
    r: number;
    c: number;
    id: string;
    calc_funcStr: string;
    level?: number;
  }>;
  calcChainKeys: string[];
  impactedByCircular: string[];
  cycleNodes: string[];
  workerSnapshotKey: string;
  /** Its results leave each cell's number format as it is. */
  keepFormats?: boolean;
  /**
   * Set on a forced full pass: the dependency-graph epoch it started at. The
   * last chunk marks the graph complete if the epoch is unchanged (C8).
   */
  fullPassEpoch?: number | null;
  nextIndex: number;
  total: number;
  debug?: FormulaEvalDebug;
};

/** The job a chunk was read from, and the index it started at. */
export type FormulaEvalChunkFrom = { jobKey: string; startIndex: number };

/**
 * Whether a chunk read from `chunkFrom` may be applied to the live job. One
 * read from a job since replaced, even by a job of the same size, is dropped.
 */
export function chunkAppliesToJob(
  liveJob: Pick<FormulaAsyncEvalJob, 'workerSnapshotKey' | 'nextIndex'>,
  chunkFrom: FormulaEvalChunkFrom,
): boolean {
  return (
    liveJob.workerSnapshotKey === chunkFrom.jobKey &&
    liveJob.nextIndex === chunkFrom.startIndex
  );
}

/**
 * Marks the queued values from `from` on, so applying them leaves each cell's
 * number format as it is.
 */
export function keepQueuedFormats(
  queued: Array<{ keepFormat?: boolean }>,
  from = 0,
) {
  for (let i = from; i < queued.length; i += 1) queued[i].keepFormat = true;
}

export function isFormulaEvalPending(ctx: {
  isFormulaCalculating?: boolean;
  formulaAsyncEval?: FormulaAsyncEvalJob | null;
}): boolean {
  return !!(ctx.isFormulaCalculating && ctx.formulaAsyncEval);
}

const WORKER_UNSAFE_FORMULA_RE =
  /\b(SEQUENCE|FILTER|SORT|SORTBY|UNIQUE|TRANSPOSE|ARRAYFORMULA|INDIRECT|OFFSET|INDEX|SPARKLINE|EOA|ETHERSCAN|FLVURL)\s*\(/i;

/**
 * The worker snapshot evaluator intentionally handles only scalar formulas that
 * mirror the main engine well. Dynamic/spill/range-indirection formulas stay on
 * the main thread so `spillSortResult` and special range logic remain authoritative.
 */
export function isFormulaWorkerUnsafe(calcFuncStr: string): boolean {
  return WORKER_UNSAFE_FORMULA_RE.test(calcFuncStr);
}
