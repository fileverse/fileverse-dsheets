import * as Y from 'yjs';
import { afterEach } from 'vitest';
import {
  createSheetStore,
  initSheet,
  type ChangeBatch,
  type SheetStore,
} from '../../sheet-store';
import type { Context } from '../../sheet-engine/core/context';
import { filterPatch } from '../../sheet-engine/core/utils/patch';
import {
  recordedUpdater,
  type RecipeEdit,
} from '../../sheet-engine/react/components/Workbook/store-binding';
import {
  fitAxisIds,
  setActiveAxisIds,
} from '../../sheet-engine/core/utils/axis-ids';
import { gridNewSheets } from '../../sheet-engine/core/api/sheet-flowdata-lifecycle';
import {
  finishFullFormulaPass,
  runFormulaEvalChunk,
} from '../../sheet-engine/core/modules/formula';
import {
  FORMULA_ASYNC_CHUNK_SIZE,
  chunkAppliesToJob,
} from '../../sheet-engine/core/modules/formula-async-eval';
import { clearRangeValuePassCache } from '../../sheet-engine/core/modules/formula-range-cache';
import { setAnchorMoveLog } from '../../sheet-engine/core/utils/comment-anchor-move';
import type { CommentAnchorMove } from '../../sheet-engine/core/settings';
import { SheetBinding, type SheetStoreEvent } from '../binding';
import { engineParts, joinParts } from '../engine-cell';
import { makeEngineContext, produceRecipe } from './engine-harness';

export const ROOT = 'sheet1';
export const TAB = 's1';

/** An engine context driven the way the Workbook drives it, bound to a store through a SheetBinding. */
export type BoundEngine = {
  doc: Y.Doc;
  store: SheetStore;
  binding: SheetBinding;
  ctx: Context;
  batches: ChangeBatch[];
  events: SheetStoreEvent[];
  /** A user edit: runs the recipe, records it, flushes as after a commit. */
  edit(recipe: (draft: Context) => void): void;
  /**
   * A user edit whose commit is held back: the recipe runs now, the returned
   * function sends it. Batches applied in between run after the recipe and
   * before its flush, as when they arrive before React commits.
   */
  hold(recipe: (draft: Context) => void): () => void;
  /**
   * The Workbook mounting again, as a change of its key does: the engine
   * starts over from the sheets the editor loaded first (or from `from`),
   * and connects again.
   */
  remount(from?: Context): void;
  /** The Workbook unmounting: the binding stops applying until the next connect. */
  unmount(): void;
  /** The same mounted Workbook connecting again, as its connect effect running twice does: its state and updaters stay. */
  reconnect(): void;
  /** The last recorded update and the state it first ran on, so a test can run it again as React may. */
  lastRecorded?: { base: Context; updater: (base: Context) => Context };
  /** The recipes the binding applied without recording them, in order. */
  applied: Array<(draft: Context) => void>;
  /** The test makes the engine fail `count` times; the harness fails the test on any `apply-failed` beyond them. */
  expectFailures(count: number): void;
  /**
   * A formula job (a pass of 15 or more formulas) drains by itself, a chunk
   * per later task, as the Workbook drains it over later frames: batches and
   * edits that come first find it pending. Set false to run its chunks only
   * with `runChunk` and `drain`.
   */
  drainJobs: boolean;
  /**
   * Reads the next chunk of the pending formula job now and returns the
   * recorded edit that applies it, as the Workbook's main-thread drain does;
   * null when no job is pending. A chunk applies only to the job it was read
   * from, at the index it was read at.
   */
  readChunk(): (() => void) | null;
  /** Runs the next chunk of the pending formula job; false when none is pending. */
  runChunk(): boolean;
  /** Runs the pending formula job to its end. */
  drain(): void;
};

/** Engines bound during the current test, with the `apply-failed` events each may report. */
const bound: Array<{
  engine: BoundEngine;
  allowed: () => number;
  stop: () => void;
}> = [];

afterEach(() => {
  const engines = bound.splice(0);
  for (const { stop } of engines) stop();
  for (const { engine, allowed } of engines) {
    const failed = engine.events.filter((e) => e.type === 'apply-failed');
    if (failed.length > allowed())
      throw new Error(
        `unexpected apply-failed: ${failed.length} reported, ${allowed()} expected: ${JSON.stringify(failed)}`,
      );
  }
});

/** Freezes a batch and every value in it, so a listener that mutates the store's own values throws. */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

export async function bindEngine(
  doc: Y.Doc,
  options: {
    repairDelay?: () => number | null;
    selfCheckDelay?: () => number | null;
    selfCheckMaxWait?: number;
  } = {},
): Promise<BoundEngine> {
  const store = createSheetStore(doc, ROOT, { getFingerprint: () => '' });
  // Batches hand out the store's own values; the binding must not change them.
  const listen = store.onChange.bind(store);
  store.onChange = (listener) => listen((batch) => listener(deepFreeze(batch)));
  const events: SheetStoreEvent[] = [];
  let allowed = 0;
  const binding = new SheetBinding(store, (event) => events.push(event), {
    repairDelay: options.repairDelay ?? (() => null),
    selfCheckDelay: options.selfCheckDelay ?? (() => null),
    selfCheckMaxWait: options.selfCheckMaxWait,
  });
  const engine: BoundEngine = {
    doc,
    store,
    binding,
    ctx: makeEngineContext(),
    batches: [],
    events,
    applied: [],
    expectFailures: (count) => {
      allowed = count;
    },
    drainJobs: true,
    readChunk: () => readChunk(),
    runChunk: () => {
      const chunk = readChunk();
      chunk?.();
      return !!chunk;
    },
    drain: () => {
      for (let n = 0; n < 10_000 && engine.runChunk(); n += 1);
    },
    edit: (recipe) => commit(recipe, true)(),
    hold: (recipe) => {
      holds += 1;
      const send = commit(recipe, true);
      return () => {
        holds -= 1;
        send();
      };
    },
    unmount: () => {},
    reconnect: () => {},
    remount: (from) => {
      mounted = true;
      engine.ctx = from ?? loaded;
      // A new Workbook gives the binding a new apply.
      connection = (recipe, record) => commit(recipe, !!record)();
      disconnect = binding.connect(connection);
    },
  };
  bound.push({
    engine,
    allowed: () => allowed,
    stop: () => {
      if (drainTimer) clearTimeout(drainTimer);
      drainTimer = null;
    },
  });
  let loaded = engine.ctx;
  let disconnect = () => {};
  let connection = (recipe: (draft: Context) => void, record?: boolean) =>
    commit(recipe, !!record)();
  let mounted = true;
  engine.unmount = () => {
    mounted = false;
    disconnect();
  };
  engine.reconnect = () => {
    disconnect();
    disconnect = binding.connect(connection);
  };
  let holds = 0;
  let drainTimer: ReturnType<typeof setTimeout> | null = null;
  /** The Workbook's main-thread drain step: a chunk read from the committed state, applied to the job it was read from. */
  function readChunk(): (() => void) | null {
    const job = engine.ctx.formulaAsyncEval;
    if (!engine.ctx.isFormulaCalculating || !job) return null;
    const chunkFrom = {
      jobKey: job.workerSnapshotKey,
      startIndex: job.nextIndex,
    };
    const chunkEnd = Math.min(
      job.nextIndex + FORMULA_ASYNC_CHUNK_SIZE,
      job.formulaRunList.length,
    );
    return () =>
      commit(
        (draft) => {
          const liveJob = draft.formulaAsyncEval;
          if (!liveJob || !chunkAppliesToJob(liveJob, chunkFrom)) return;
          if (liveJob.nextIndex < liveJob.total)
            runFormulaEvalChunk(draft, liveJob, chunkEnd - liveJob.nextIndex);
          if (liveJob.nextIndex < liveJob.total) return;
          finishFullFormulaPass(draft, liveJob.fullPassEpoch);
          draft.formulaCache.execFunctionExist = undefined;
          clearRangeValuePassCache(draft.formulaCache);
          draft.formulaCache.execFunctionGlobalData = null;
          draft.formulaAsyncEval = null;
          draft.isFormulaCalculating = false;
        },
        true,
        false,
      )();
  }
  /** Runs the pending job's next chunk in a later task, unless a commit is held back. */
  function drainLater() {
    if (drainTimer || !engine.drainJobs || !engine.ctx.formulaAsyncEval) return;
    drainTimer = setTimeout(() => {
      drainTimer = null;
      if (engine.drainJobs && mounted && holds === 0) engine.runChunk();
    }, 0);
  }
  function commit(
    recipe: (draft: Context) => void,
    record: boolean,
    last = record,
  ) {
    const fill = record ? binding.reserve() : null;
    const ids = record ? binding.idPool() : null;
    const anchorMoves: CommentAnchorMove[] = [];
    const run = (base: Context) =>
      produceRecipe(base, (draft) => {
        ids?.rewind();
        setActiveAxisIds(ids);
        anchorMoves.length = 0;
        if (record) setAnchorMoveLog(anchorMoves);
        try {
          recipe(draft);
          if (ids) {
            gridNewSheets(draft);
            fitAxisIds(draft.luckysheetfile);
          }
        } finally {
          setActiveAxisIds(null);
          setAnchorMoveLog(null);
        }
      });
    let recorded: RecipeEdit | undefined;
    const updater = recordedUpdater(run, (base, next, patches) => {
      recorded = {
        before: base.luckysheetfile,
        after: next.luckysheetfile,
        patches: filterPatch(patches),
        options: {},
        selection: {
          sheetId: base.currentSheetId,
          ranges: base.luckysheet_select_save ?? [],
        },
        anchorMoves: [...anchorMoves],
        ...(base.definedNames === next.definedNames
          ? {}
          : {
              names: {
                before: base.definedNames ?? [],
                after: next.definedNames ?? [],
              },
            }),
      };
    });
    const base = engine.ctx;
    try {
      engine.ctx = updater(base);
    } catch (error) {
      // The slot gets the edit that changes nothing the updater recorded,
      // as the Workbook's slot does.
      if (fill && recorded) fill(recorded);
      throw error;
    }
    if (last) engine.lastRecorded = { base, updater };
    else if (!record) engine.applied.push(recipe);
    return () => {
      if (fill && recorded) fill(recorded);
      binding.flush();
      drainLater();
    };
  }
  store.onChange((batch) => engine.batches.push(batch));
  engine.ctx.luckysheetfile = await binding.load();
  engine.ctx.currentSheetId = engine.ctx.luckysheetfile[0].id!;
  loaded = engine.ctx;
  disconnect = binding.connect(connection);
  return engine;
}

export function sync(a: Y.Doc, b: Y.Doc) {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), 'remote');
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)), 'remote');
}

export function newSheetDocs(rows = 10, cols = 5, count = 2): Y.Doc[] {
  const seed = new Y.Doc();
  initSheet(seed, ROOT, [
    {
      id: TAB,
      name: 'Sheet1',
      rows: Array.from({ length: rows }, (_, i) => `r${i}`),
      cols: Array.from({ length: cols }, (_, i) => `c${i}`),
    },
  ]);
  const update = Y.encodeStateAsUpdate(seed);
  return Array.from({ length: count }, (_, i) => {
    const doc = new Y.Doc();
    doc.clientID = i + 1;
    Y.applyUpdate(doc, update, 'remote');
    return doc;
  });
}

/** Two engines bound to two stores over one new sheet of `rows` x `cols`. */
export async function makeBoundPair(rows = 10, cols = 5) {
  const [docA, docB] = newSheetDocs(rows, cols);
  const a = await bindEngine(docA);
  const b = await bindEngine(docB);
  return { a, b, sync: () => sync(a.doc, b.doc) };
}

/** The grid of the active sheet as the store sees it (no empty keys, no derived keys), for comparing two engines. */
export const gridOf = (engine: BoundEngine) =>
  (engine.ctx.luckysheetfile[0].data ?? []).map((row) =>
    row.map((cell) => joinParts(engineParts(cell))),
  );

export const cellOf = (engine: BoundEngine, r: number, c: number) =>
  engine.ctx.luckysheetfile[0].data?.[r]?.[c];

/**
 * Delivers one doc's updates to another one Yjs update at a time, in the
 * order they were made, as a network does: an edit's content and its results
 * are two transactions and can arrive apart. Updates the doc received are not
 * sent back.
 */
export function relay(from: Y.Doc, to: Y.Doc) {
  const queue: Uint8Array[] = [];
  from.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== 'remote') queue.push(update);
  });
  return {
    pending: () => queue.length,
    /** Delivers the next update; false when none is left. */
    next(): boolean {
      const update = queue.shift();
      if (update) Y.applyUpdate(to, update, 'remote');
      return update !== undefined;
    },
    all(): void {
      while (this.next());
    },
    /** Delivers the next `count` updates as one, as when they arrive together. */
    together(count: number): void {
      const updates = queue.splice(0, count);
      if (updates.length > 0)
        Y.applyUpdate(to, Y.mergeUpdates(updates), 'remote');
    },
  };
}

/** Two bound engines on one sheet whose updates travel one at a time. */
export async function makeRelayedPair(rows = 10, cols = 5) {
  const { a, b, sync } = await makeBoundPair(rows, cols);
  return { a, b, sync, toB: relay(a.doc, b.doc), toA: relay(b.doc, a.doc) };
}
