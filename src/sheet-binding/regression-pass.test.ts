import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import type { Context } from '../sheet-engine/core/context';
import {
  handleBold,
  handlePercentageFormat,
} from '../sheet-engine/core/modules/toolbar';
import { addSheet, editSheetName } from '../sheet-engine/core/modules/sheet';
import { warmFormulaDependencyGraph } from '../sheet-engine/core/modules/formula-warmup';
import { createSheetStore } from '../sheet-store';
import { loadEngineLocale, runRecipe } from './testing/engine-harness';
import {
  ROOT,
  TAB,
  bindEngine,
  cellOf,
  makeBoundPair,
  makeRelayedPair,
  newSheetDocs,
  relay,
  sync,
  type BoundEngine,
} from './testing/bound-engines';
import { toStoreContent } from './engine-cell';
import { PositionIndex } from './position-index';

beforeAll(loadEngineLocale);

type Recipe = (draft: Context) => void;
type Apply = (recipe: Recipe, record?: boolean) => void;
type Pair = Awaited<ReturnType<typeof makeRelayedPair>>;

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

const sheetOf = (engine: BoundEngine) =>
  engine.ctx.luckysheetfile.find((s) => s.id === TAB)!;

const shown = (engine: BoundEngine, r: number, c: number) =>
  (sheetOf(engine).data?.[r]?.[c] as { v?: unknown } | null)?.v ?? null;

/** Each non-empty cell of a column by row ID, as `formula|value`. */
function column(engine: BoundEngine, c: number): Record<string, string> {
  const sheet = sheetOf(engine);
  const out: Record<string, string> = {};
  sheet.rowIds!.forEach((id, r) => {
    const cell = sheet.data![r]?.[c] as { f?: string; v?: unknown } | null;
    if (cell?.f || cell?.v != null) out[id] = `${cell.f ?? ''}|${cell.v}`;
  });
  return out;
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * The binding's recipes wait until `run()`, as the Workbook runs them on
 * React's next update; `restore()` makes them run at once again.
 */
function deferRecipes(engine: BoundEngine) {
  const binding = engine.binding as unknown as { apply: Apply };
  const apply = binding.apply;
  const waiting: Array<() => void> = [];
  binding.apply = (recipe, record) => {
    waiting.push(() => apply(recipe, record));
  };
  return {
    waiting: () => waiting.length,
    run: async () => {
      do {
        for (const recipe of waiting.splice(0)) recipe();
        await engine.binding.idle();
        await Promise.resolve();
      } while (waiting.length > 0);
    },
    restore: () => {
      binding.apply = apply;
    },
  };
}

/** Both engines run formula jobs only when the test drains them. */
async function manualPair(rows: number, cols: number): Promise<Pair> {
  const pair = await makeRelayedPair(rows, cols);
  pair.a.drainJobs = false;
  pair.b.drainJobs = false;
  return pair;
}

/** Column B: 20 formulas `=$A$<rate>*n` in rows `first`..`first + 19`, with the rate in A<rate>; both engines have them. */
async function rated(pair: Pair, rateRow: number, first: number) {
  const { a, b, toA, toB } = pair;
  a.edit(set(rateRow, 0, '1'));
  for (let n = 1; n <= 20; n += 1)
    a.edit(set(first + n - 1, 1, `=$A$${rateRow + 1}*${n}`));
  a.drain();
  toB.all();
  await b.binding.idle();
  b.drain();
  toA.all();
  await a.binding.idle();
}

describe('formula jobs in the harness', () => {
  it('a job of 15 or more formulas drains in later tasks and its results reach the store', async () => {
    const { a, b, toA, toB } = await makeRelayedPair(30, 3);
    a.edit(set(0, 0, '1'));
    for (let r = 0; r < 20; r += 1) a.edit(set(r, 1, `=$A$1*${r + 1}`));
    toB.all();
    await b.binding.idle();
    a.edit(set(0, 0, '2'));
    expect(a.ctx.formulaAsyncEval?.total).toBe(20);
    await a.binding.idle();
    expect(shown(a, 19, 1)).toBe(20);
    await nextTask();
    expect(a.ctx.formulaAsyncEval).toBeNull();
    expect(shown(a, 19, 1)).toBe(40);
    toB.all();
    await b.binding.idle();
    await nextTask();
    expect(shown(b, 19, 1)).toBe(40);
    toA.all();
    await a.binding.idle();
    expect(shown(await reopened(a), 19, 1)).toBe(40);
  });

  it('with drainJobs off, a test runs the job a chunk of 50 at a time', async () => {
    const { a } = await manualPair(70, 3);
    a.edit(set(0, 0, '1'));
    for (let r = 0; r < 60; r += 1) a.edit(set(r, 1, `=$A$1*${r + 1}`));
    a.edit(set(0, 0, '2'));
    await nextTask();
    expect(a.ctx.formulaAsyncEval?.nextIndex).toBe(0);
    expect(a.runChunk()).toBe(true);
    expect(a.ctx.formulaAsyncEval?.nextIndex).toBe(50);
    expect(a.runChunk()).toBe(true);
    expect(a.ctx.formulaAsyncEval).toBeNull();
    expect(a.runChunk()).toBe(false);
    expect(shown(a, 59, 1)).toBe(120);
  });
});

describe("this client's formula job when a collaborator's batch arrives first", () => {
  it("a results-only batch leaves the job's formulas computed and stored", async () => {
    const pair = await manualPair(30, 5);
    const { a, b, toA, toB } = pair;
    a.edit(set(0, 0, '1'));
    a.edit(set(0, 2, '=A2+0'));
    for (let r = 0; r < 20; r += 1) a.edit(set(r, 1, `=$A$1*${r + 1}`));
    for (let r = 0; r < 20; r += 1) a.edit(set(r, 3, `=$C$1*${r + 1}`));
    a.drain();
    toB.all();
    await b.binding.idle();
    b.drain();
    toA.all();
    await a.binding.idle();
    b.edit(set(1, 0, '7'));
    b.drain();
    await b.binding.idle();
    toA.next();
    await a.binding.idle();
    a.drain();
    await a.binding.idle();
    a.binding.flushRepairs();
    toB.all();
    await b.binding.idle();
    a.edit(set(0, 0, '2'));
    expect(a.ctx.formulaAsyncEval?.total).toBe(20);
    expect(toA.pending()).toBeGreaterThan(0);
    toA.all();
    await a.binding.idle();
    a.drain();
    await a.binding.idle();
    a.binding.flushRepairs();
    expect(shown(a, 19, 1)).toBe(40);
    expect(shown(await reopened(a), 19, 1)).toBe(40);
  });

  it("a content batch whose own pass has 15 or more formulas leaves the job's formulas computed and stored", async () => {
    const pair = await manualPair(30, 5);
    const { a, b, toA, toB } = pair;
    a.edit(set(0, 0, '1'));
    a.edit(set(0, 2, '=A2+0'));
    for (let r = 0; r < 20; r += 1) a.edit(set(r, 1, `=$A$1*${r + 1}`));
    for (let r = 0; r < 20; r += 1) a.edit(set(r, 3, `=$C$1*${r + 1}`));
    a.drain();
    toB.all();
    await b.binding.idle();
    b.drain();
    toA.all();
    await a.binding.idle();
    b.edit(set(1, 0, '7'));
    b.drain();
    await b.binding.idle();
    a.edit(set(0, 0, '2'));
    expect(a.ctx.formulaAsyncEval?.total).toBe(20);
    toA.all();
    await a.binding.idle();
    a.drain();
    await a.binding.idle();
    a.binding.flushRepairs();
    const store = await reopened(a);
    for (const engine of [a, store]) {
      expect(shown(engine, 19, 1)).toBe(40);
      expect(shown(engine, 19, 3)).toBe(140);
    }
  });

  for (const deferred of [false, true]) {
    const mode = deferred ? 'deferred' : 'eager';

    it(`a row inserted above: each formula and value stays on its own row (${mode})`, async () => {
      const pair = await manualPair(30, 3);
      const { a, b, toA, toB } = pair;
      await rated(pair, 0, 0);
      a.edit(set(0, 0, '2'));
      expect(a.ctx.formulaAsyncEval?.total).toBe(20);
      b.edit((d) =>
        insertRowCol(
          d,
          {
            type: 'row',
            index: 0,
            count: 1,
            direction: 'lefttop',
            id: TAB,
          } as never,
          false,
        ),
      );
      await b.binding.idle();
      const later = deferred ? deferRecipes(a) : null;
      toA.all();
      await a.binding.idle();
      await later?.run();
      later?.restore();
      a.drain();
      await a.binding.idle();
      a.binding.flushRepairs();
      toB.all();
      await b.binding.idle();
      b.drain();
      await b.binding.idle();
      const added = sheetOf(a).rowIds![0];
      const want = Object.fromEntries(
        Array.from({ length: 20 }, (_, i) => [
          `r${i}`,
          `=$A$2*${i + 1}|${2 * (i + 1)}`,
        ]),
      );
      for (const engine of [a, b, await reopened(a)]) {
        expect(column(engine, 1)[added]).toBeUndefined();
        expect(column(engine, 1)).toEqual(want);
      }
    });

    it(`an empty row deleted above, a batch with nothing to recalculate (${mode})`, async () => {
      const pair = await manualPair(30, 3);
      const { a, b, toA, toB } = pair;
      await rated(pair, 0, 2);
      a.edit(set(0, 0, '2'));
      expect(a.ctx.formulaAsyncEval?.total).toBe(20);
      b.edit((d) =>
        deleteRowCol(d, { type: 'row', start: 1, end: 1, id: TAB } as never),
      );
      b.drain();
      await b.binding.idle();
      const later = deferred ? deferRecipes(a) : null;
      toA.all();
      await a.binding.idle();
      await later?.run();
      later?.restore();
      a.drain();
      await a.binding.idle();
      a.binding.flushRepairs();
      toB.all();
      await b.binding.idle();
      b.drain();
      await b.binding.idle();
      const want = Object.fromEntries(
        Array.from({ length: 20 }, (_, i) => [
          `r${i + 2}`,
          `=$A$1*${i + 1}|${2 * (i + 1)}`,
        ]),
      );
      for (const engine of [a, b, await reopened(a)])
        expect(column(engine, 1)).toEqual(want);
    });

    it(`rows sorted by a collaborator: each formula keeps its own row (${mode})`, async () => {
      const pair = await manualPair(30, 3);
      const { a, b, toA, toB } = pair;
      await rated(pair, 25, 0);
      a.edit(set(25, 0, '2'));
      expect(a.ctx.formulaAsyncEval?.total).toBe(20);
      const rows = sheetOf(b).rowIds!;
      b.store.apply([
        {
          op: 'sort',
          tab: TAB,
          axis: 'rows',
          orderedIds: [...rows.slice(0, 20).reverse(), ...rows.slice(20)],
        },
      ]);
      await b.binding.idle();
      const later = deferred ? deferRecipes(a) : null;
      toA.all();
      await a.binding.idle();
      await later?.run();
      later?.restore();
      a.drain();
      await a.binding.idle();
      a.binding.flushRepairs();
      toB.all();
      await b.binding.idle();
      b.drain();
      await b.binding.idle();
      const want = Object.fromEntries(
        Array.from({ length: 20 }, (_, i) => [
          `r${i}`,
          `=$A$26*${i + 1}|${2 * (i + 1)}`,
        ]),
      );
      for (const engine of [a, b, await reopened(a)]) {
        expect(column(engine, 1)).toEqual(want);
        expect(sheetOf(engine).rowIds!.slice(0, 2)).toEqual(['r19', 'r18']);
      }
    });
  }

  it('a chunk read before a row inserted above is not applied, and the rest of the job lands on its rows', async () => {
    const pair = await manualPair(70, 3);
    const { a, b, toA, toB } = pair;
    a.edit(set(0, 0, '1'));
    for (let r = 0; r < 60; r += 1) a.edit(set(r, 1, `=$A$1*${r + 1}`));
    toB.all();
    await b.binding.idle();
    a.edit(set(0, 0, '2'));
    expect(a.ctx.formulaAsyncEval?.total).toBe(60);
    expect(a.runChunk()).toBe(true);
    expect(a.ctx.formulaAsyncEval?.nextIndex).toBe(50);
    const stale = a.readChunk()!;
    b.edit((d) =>
      insertRowCol(
        d,
        {
          type: 'row',
          index: 0,
          count: 1,
          direction: 'lefttop',
          id: TAB,
        } as never,
        false,
      ),
    );
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    stale();
    a.drain();
    await a.binding.idle();
    a.binding.flushRepairs();
    toB.all();
    await b.binding.idle();
    b.drain();
    await b.binding.idle();
    const want = Object.fromEntries(
      Array.from({ length: 60 }, (_, i) => [
        `r${i}`,
        `=$A$2*${i + 1}|${2 * (i + 1)}`,
      ]),
    );
    for (const engine of [a, b, await reopened(a)])
      expect(column(engine, 1)).toEqual(want);
  });

  it("a row this client's own store gains, with no recalculation after it", async () => {
    const pair = await manualPair(30, 3);
    const { a } = pair;
    await rated(pair, 0, 0);
    a.edit(set(0, 0, '2'));
    expect(a.ctx.formulaAsyncEval?.total).toBe(20);
    a.store.apply([
      { op: 'insert', tab: TAB, axis: 'rows', after: null, ids: ['n0'] },
    ]);
    await a.binding.idle();
    a.drain();
    await a.binding.idle();
    const want = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [
        `r${i}`,
        `=$A$2*${i + 1}|${2 * (i + 1)}`,
      ]),
    );
    expect(sheetOf(a).rowIds![0]).toBe('n0');
    for (const engine of [a, await reopened(a)])
      expect(column(engine, 1)).toEqual(want);
  });

  it("a collaborator's row delete and insert in one update, when the delete starts a job", async () => {
    const pair = await manualPair(30, 3);
    const { a, b, toA, toB } = pair;
    for (let r = 0; r < 20; r += 1) a.edit(set(r, 1, `=1+${r}`));
    for (let r = 0; r < 20; r += 1) a.edit(set(r, 2, `=B${r + 1}*2`));
    a.drain();
    toB.all();
    await b.binding.idle();
    b.drain();
    toA.all();
    await a.binding.idle();
    b.edit((d) =>
      deleteRowCol(d, { type: 'row', start: 25, end: 25, id: TAB } as never),
    );
    b.drain();
    b.edit((d) =>
      insertRowCol(d, {
        type: 'row',
        index: 2,
        count: 1,
        direction: 'lefttop',
        id: TAB,
      } as never),
    );
    b.drain();
    await b.binding.idle();
    toA.together(toA.pending());
    await a.binding.idle();
    a.drain();
    await a.binding.idle();
    a.binding.flushRepairs();
    toB.all();
    await b.binding.idle();
    const want = column(b, 2);
    expect(Object.keys(want)).toHaveLength(20);
    expect(column(a, 2)).toEqual(want);
    expect(column(await reopened(a), 2)).toEqual(want);
  });

  it("React running the batch's recipes again on the state they first ran on leaves every formula on its row", async () => {
    const pair = await manualPair(30, 3);
    const { a, b, toA } = pair;
    await rated(pair, 0, 0);
    a.edit(set(0, 0, '2'));
    b.edit((d) =>
      insertRowCol(
        d,
        {
          type: 'row',
          index: 0,
          count: 1,
          direction: 'lefttop',
          id: TAB,
        } as never,
        false,
      ),
    );
    await b.binding.idle();
    const base = a.ctx;
    const from = a.applied.length;
    toA.all();
    await a.binding.idle();
    const first = column(a, 1);
    let ctx = base;
    for (const recipe of a.applied.slice(from))
      ctx = runRecipe(ctx, recipe).ctx;
    a.ctx = ctx;
    await a.binding.idle();
    a.drain();
    await a.binding.idle();
    a.binding.flushRepairs();
    const want = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [
        `r${i}`,
        `=$A$2*${i + 1}|${2 * (i + 1)}`,
      ]),
    );
    // Right after the batch each formula is on its own row; its value waits
    // for the rebuilt background job.
    const formulas = (col: Record<string, string>) =>
      Object.fromEntries(
        Object.entries(col).map(([id, text]) => [id, text.split('|')[0]]),
      );
    expect(formulas(first)).toEqual(formulas(want));
    expect(a.ctx.formulaAsyncEval).toBeNull();
    expect(column(a, 1)).toEqual(want);
    expect(column(await reopened(a), 1)).toEqual(want);
  });
});

/** Runs the last recorded update again as React does when it rebases: from `base`, after `under`, with `after` on top. */
function rebase(
  engine: BoundEngine,
  base: Context,
  under: Recipe[],
  after: Recipe[],
) {
  const { updater } = engine.lastRecorded!;
  let ctx = base;
  for (const recipe of under) ctx = runRecipe(ctx, recipe).ctx;
  ctx = updater(ctx);
  for (const recipe of after) ctx = runRecipe(ctx, recipe).ctx;
  engine.ctx = ctx;
}

/** A local edit made while a collaborator's change is on its way, with the binding's recipes on each side of its arrival. */
async function editAcross(a: BoundEngine, b: BoundEngine, recipe: Recipe) {
  const base = a.ctx;
  let from = a.applied.length;
  a.edit(recipe);
  await a.binding.idle();
  const echoes = a.applied.slice(from);
  from = a.applied.length;
  sync(a.doc, b.doc);
  await a.binding.idle();
  await b.binding.idle();
  return { base, under: a.applied.slice(from), echoes };
}

const boldA1toA5 = (d: Context) => {
  d.luckysheet_select_save = [
    { row: [0, 4], column: [0, 0], row_focus: 0, column_focus: 0 } as never,
  ];
  handleBold(d, { innerText: '' } as never);
};

describe("a recorded edit React runs again keeps a collaborator's concurrent content", () => {
  it('a bold over A1:A5 keeps the text typed in A3 meanwhile', async () => {
    const { a, b } = await makeBoundPair(12, 3);
    for (let r = 0; r < 5; r += 1) a.edit(set(r, 0, `old${r}`));
    sync(a.doc, b.doc);
    await a.binding.idle();
    await b.binding.idle();
    b.edit(set(2, 0, 'theirs'));
    const { base, under, echoes } = await editAcross(a, b, boldA1toA5);
    rebase(a, base, under, echoes);
    await a.binding.idle();
    const store = await reopened(a);
    for (const engine of [a, b, store])
      expect(cellOf(engine, 2, 0)).toMatchObject({ v: 'theirs', bl: 1 });
    expect(cellOf(a, 1, 0)).toMatchObject({ v: 'old1', bl: 1 });
  });

  for (const shape of ['same rows', 'a row inserted above'] as const)
    it(`(${shape}) a dependent the edit recomputed keeps the content that replaced its formula`, async () => {
      const { a, b } = await makeBoundPair(12, 3);
      a.edit(set(5, 0, '1'));
      a.edit(set(5, 1, '=A6*2'));
      sync(a.doc, b.doc);
      await a.binding.idle();
      await b.binding.idle();
      b.edit(set(5, 1, 'theirs'));
      if (shape === 'a row inserted above')
        b.edit((d) =>
          insertRowCol(d, {
            type: 'row',
            index: 1,
            count: 1,
            direction: 'rightbottom',
            id: TAB,
          } as never),
        );
      const r = shape === 'same rows' ? 5 : 6;
      const { base, under, echoes } = await editAcross(a, b, set(5, 0, '5'));
      rebase(a, base, under, []);
      expect(cellOf(a, r, 1)).toMatchObject({ v: 'theirs' });
      expect(cellOf(a, r, 1)).not.toHaveProperty('f');
      expect(cellOf(a, r, 0)).toMatchObject({ v: '5' });
      for (const recipe of echoes) a.ctx = runRecipe(a.ctx, recipe).ctx;
      await a.binding.idle();
      const store = await reopened(a);
      for (const engine of [a, b, store]) {
        expect(cellOf(engine, r, 1)).toMatchObject({ v: 'theirs' });
        expect(cellOf(engine, r, 1)).not.toHaveProperty('f');
      }
    });

  it('a number format over A1:A5 keeps the text typed in A3 meanwhile', async () => {
    const { a, b } = await makeBoundPair(12, 3);
    for (let r = 0; r < 5; r += 1) a.edit(set(r, 0, `${r + 1}`));
    sync(a.doc, b.doc);
    await a.binding.idle();
    await b.binding.idle();
    b.edit(set(2, 0, 'theirs'));
    const { base, under } = await editAcross(a, b, (d) => {
      d.luckysheet_select_save = [
        { row: [0, 4], column: [0, 0], row_focus: 0, column_focus: 0 } as never,
      ];
      handlePercentageFormat(d, { innerText: '' } as never);
    });
    for (const engine of [b, await reopened(a)])
      expect(cellOf(engine, 2, 0)).toMatchObject({ v: 'theirs' });
    rebase(a, base, under, []);
    expect(cellOf(a, 2, 0)).toMatchObject({ v: 'theirs' });
    expect(cellOf(a, 1, 0)).toMatchObject({ ct: { fa: '0.00%' } });
  });

  it('text typed here keeps the bold the collaborator gave the same cell', async () => {
    const { a, b } = await makeBoundPair(12, 3);
    for (let r = 0; r < 5; r += 1) a.edit(set(r, 0, `old${r}`));
    sync(a.doc, b.doc);
    await a.binding.idle();
    await b.binding.idle();
    b.edit(boldA1toA5);
    const { base, under, echoes } = await editAcross(a, b, set(2, 0, 'mine'));
    rebase(a, base, under, echoes);
    await a.binding.idle();
    const store = await reopened(a);
    for (const engine of [a, b, store])
      expect(cellOf(engine, 2, 0)).toMatchObject({ v: 'mine', bl: 1 });
  });
});

/** Completes the engine's formula dependency graph, as the Workbook's warm-up does after a sheet opens. */
async function warm(engine: BoundEngine) {
  const result = await warmFormulaDependencyGraph(() => engine.ctx, {
    budgetMs: 50,
    schedule: (cb) => setTimeout(cb, 0),
  });
  expect(result).toBe('complete');
  expect(engine.ctx.formulaCache.depGraphComplete).toBe(true);
}

const onTab = (tab: string, recipe: Recipe) => (d: Context) => {
  const was = d.currentSheetId;
  d.currentSheetId = tab;
  try {
    recipe(d);
  } finally {
    d.currentSheetId = was;
  }
};

const shownOn = (engine: BoundEngine, tab: string, r: number, c: number) =>
  (
    engine.ctx.luckysheetfile.find((s) => s.id === tab)?.data?.[r]?.[c] as {
      v?: unknown;
    } | null
  )?.v ?? null;

/** A sheet of `rows` rows: four number columns and `=A<n>*2` in the fifth. */
function seedFormulas(doc: Y.Doc, rows: number) {
  const store = createSheetStore(doc, ROOT, { getFingerprint: () => '' });
  const index = new PositionIndex();
  index.setOrder(
    TAB,
    'rows',
    Array.from({ length: rows }, (_, i) => `r${i}`),
  );
  index.setOrder(TAB, 'cols', ['c0', 'c1', 'c2', 'c3', 'c4']);
  const resolver = index.resolver([{ id: TAB, name: 'Sheet1' }]);
  for (let start = 0; start < rows; start += 1000) {
    const cells = [];
    for (let r = start; r < Math.min(start + 1000, rows); r += 1)
      for (let c = 0; c < 5; c += 1)
        cells.push({
          row: `r${r}`,
          col: `c${c}`,
          content:
            c === 4
              ? toStoreContent({ f: `=A${r + 1}*2` }, TAB, resolver)
              : { v: r * 5 + c, ct: { fa: 'General', t: 'n' } },
        });
    store.apply([{ op: 'setCells', tab: TAB, cells }] as never);
  }
  store.destroy();
}

describe("a collaborator's results-only batch", () => {
  it('costs little when no formula reads the cells it gives results for (8,000 formulas, complete graph)', async () => {
    const rows = 8000;
    const [docA, docB] = newSheetDocs(rows, 5, 2);
    seedFormulas(docA, rows);
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    const a = await bindEngine(docA);
    const b = await bindEngine(docB);
    const toA = relay(b.doc, a.doc);
    await warm(a);
    const times: number[] = [];
    for (let k = 0; k < 5; k += 1) {
      b.edit(set(k, 0, String(1000 + k)));
      await b.binding.idle();
      expect(toA.pending()).toBe(2);
      toA.next();
      await a.binding.idle();
      a.binding.flushRepairs();
      expect(a.ctx.formulaCache.depGraphComplete).toBe(true);
      const started = performance.now();
      toA.next();
      await a.binding.idle();
      times.push(performance.now() - started);
      expect(shownOn(a, TAB, k, 4)).toBe(2 * (1000 + k));
    }
    times.sort((x, y) => x - y);
    expect(times[2]).toBeLessThan(40);
  }, 60_000);

  for (const deferred of [false, true])
    it(`still computes the dependents of a result it gives, on another tab, with a complete graph (${deferred ? 'deferred' : 'eager'})`, async () => {
      const pair = await makeRelayedPair();
      const { a, b, toA, toB } = pair;
      const settle = async () => {
        for (let i = 0; i < 4; i += 1) {
          toB.all();
          await b.binding.idle();
          toA.all();
          await a.binding.idle();
          a.binding.flushRepairs();
          b.binding.flushRepairs();
        }
        toB.all();
        toA.all();
        await a.binding.idle();
        await b.binding.idle();
      };
      a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
      a.edit((d) => {
        d.currentSheetId = TAB;
      });
      a.edit(set(0, 0, '1'));
      a.edit(set(0, 1, '1'));
      a.edit(set(0, 2, '=A1+B1'));
      await settle();
      a.edit(set(0, 0, '10'));
      b.edit(set(0, 1, '20'));
      b.edit(
        onTab('t2', (d) =>
          editSheetName(d, {
            dataset: { oldText: 'Sheet2' },
            innerText: 'Data',
          } as never),
        ),
      );
      await a.binding.idle();
      await b.binding.idle();
      toA.next();
      await a.binding.idle();
      a.binding.flushRepairs();
      a.edit(onTab('t2', set(0, 1, '=Sheet1!C1+0')));
      await a.binding.idle();
      expect(shownOn(a, 't2', 0, 1)).toBe(30);
      await warm(a);
      const later = deferred ? deferRecipes(a) : null;
      while (toA.pending()) {
        expect(a.ctx.formulaCache.depGraphComplete).toBe(true);
        toA.next();
        await a.binding.idle();
        await later?.run();
      }
      later?.restore();
      a.binding.flushRepairs();
      while (toB.pending() > 1) {
        toB.next();
        await b.binding.idle();
      }
      b.binding.flushRepairs();
      await settle();
      for (const engine of [a, b, await reopened(a)]) {
        expect(shownOn(engine, TAB, 0, 2)).toBe(30);
        expect(shownOn(engine, 't2', 0, 1)).toBe(30);
      }
    });

  for (const deferred of [false, true])
    it(`a result for a cell waiting for repair is computed again with a complete graph (${deferred ? 'deferred' : 'eager'})`, async () => {
      const pair = await makeRelayedPair();
      const { a, b, toA, toB } = pair;
      a.edit(set(0, 0, '1'));
      a.edit(set(1, 0, '2'));
      a.edit(set(0, 2, '=A1+A2'));
      a.edit(set(0, 3, '=C1*10'));
      toB.all();
      await b.binding.idle();
      toA.all();
      await a.binding.idle();
      await warm(b);
      a.edit(set(0, 0, '10'));
      b.edit(set(1, 0, '20'));
      await a.binding.idle();
      await b.binding.idle();
      expect(toB.pending()).toBe(2);
      expect(b.ctx.formulaCache.depGraphComplete).toBe(true);
      const later = deferred ? deferRecipes(b) : null;
      toB.next();
      toB.next();
      await b.binding.idle();
      await later?.run();
      later?.restore();
      await b.binding.idle();
      expect(shownOn(b, TAB, 0, 2)).toBe(30);
      expect(shownOn(b, TAB, 0, 3)).toBe(300);
      b.binding.flushRepairs();
      toA.all();
      await a.binding.idle();
      a.binding.flushRepairs();
      toB.all();
      await b.binding.idle();
      b.binding.flushRepairs();
      toA.all();
      await a.binding.idle();
      for (const engine of [a, b, await reopened(b)]) {
        expect(shownOn(engine, TAB, 0, 2)).toBe(30);
        expect(shownOn(engine, TAB, 0, 3)).toBe(300);
      }
    });
});

describe("a collaborator's change arriving mid-job keeps the job in the background", () => {
  /** The row IDs the pending job will compute, by the positions it holds now. */
  const jobRows = (engine: BoundEngine) =>
    (engine.ctx.formulaAsyncEval?.formulaRunList ?? [])
      .map((f) => sheetOf(engine).rowIds![f.r])
      .sort();

  const rowsR = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => `r${from + i}`).sort();

  const insertAbove = (engine: BoundEngine) =>
    engine.edit((d) =>
      insertRowCol(
        d,
        {
          type: 'row',
          index: 0,
          count: 1,
          direction: 'lefttop',
          id: TAB,
        } as never,
        false,
      ),
    );

  const wantRows = (rate: number, first: number, count: number) =>
    Object.fromEntries(
      Array.from({ length: count }, (_, i) => [
        `r${first + i}`,
        `=$A$${rate}*${i + 1}|${2 * (i + 1)}`,
      ]),
    );

  it("a row inserted above: the job is rebuilt for the formulas' rows, not finished at once", async () => {
    const pair = await manualPair(30, 3);
    const { a, b, toA, toB } = pair;
    await rated(pair, 0, 0);
    a.edit(set(0, 0, '2'));
    expect(a.ctx.formulaAsyncEval?.total).toBe(20);
    insertAbove(b);
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    await Promise.resolve();
    expect(a.ctx.formulaAsyncEval).not.toBeNull();
    expect(a.ctx.isFormulaCalculating).toBe(true);
    expect(a.ctx.formulaAsyncEval?.nextIndex).toBe(0);
    expect(a.ctx.formulaAsyncEval?.total).toBe(20);
    expect(jobRows(a)).toEqual(rowsR(0, 20));
    a.drain();
    await a.binding.idle();
    a.binding.flushRepairs();
    toB.all();
    await b.binding.idle();
    b.drain();
    await b.binding.idle();
    for (const engine of [a, b, await reopened(a)])
      expect(column(engine, 1)).toEqual(wantRows(2, 0, 20));
  });

  it("a row deleted above one of the job's formulas: the job drops it and keeps the rest", async () => {
    const pair = await manualPair(30, 3);
    const { a, b, toA, toB } = pair;
    await rated(pair, 0, 2);
    a.edit(set(0, 0, '2'));
    expect(a.ctx.formulaAsyncEval?.total).toBe(20);
    // Row 5 holds the formula `=$A$1*4` (rows 2..21 hold 1..20).
    b.edit((d) =>
      deleteRowCol(d, { type: 'row', start: 5, end: 5, id: TAB } as never),
    );
    b.drain();
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    await Promise.resolve();
    expect(a.ctx.formulaAsyncEval).not.toBeNull();
    expect(a.ctx.formulaAsyncEval?.total).toBe(19);
    expect(jobRows(a)).not.toContain('r5');
    a.drain();
    await a.binding.idle();
    a.binding.flushRepairs();
    toB.all();
    await b.binding.idle();
    b.drain();
    await b.binding.idle();
    // Formula n sits on row r(n + 1); the one on r5 (n = 4) is gone.
    const wantAfter = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => i + 1)
        .filter((n) => n !== 4)
        .map((n) => [`r${n + 1}`, `=$A$1*${n}|${2 * n}`]),
    );
    for (const engine of [a, b, await reopened(a)])
      expect(column(engine, 1)).toEqual(wantAfter);
  });

  it('rows sorted by a collaborator: the job is rebuilt on the same rows', async () => {
    const pair = await manualPair(30, 3);
    const { a, b, toA, toB } = pair;
    await rated(pair, 25, 0);
    a.edit(set(25, 0, '2'));
    expect(a.ctx.formulaAsyncEval?.total).toBe(20);
    const rows = sheetOf(b).rowIds!;
    b.store.apply([
      {
        op: 'sort',
        tab: TAB,
        axis: 'rows',
        orderedIds: [...rows.slice(0, 20).reverse(), ...rows.slice(20)],
      },
    ]);
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    await Promise.resolve();
    expect(a.ctx.formulaAsyncEval).not.toBeNull();
    expect(a.ctx.formulaAsyncEval?.total).toBe(20);
    expect(jobRows(a)).toEqual(rowsR(0, 20));
    a.drain();
    await a.binding.idle();
    a.binding.flushRepairs();
    toB.all();
    await b.binding.idle();
    b.drain();
    await b.binding.idle();
    for (const engine of [a, b, await reopened(a)])
      expect(column(engine, 1)).toEqual(wantRows(26, 0, 20));
  });

  it("a collaborator's new formula reading a cell the job has not computed yet is computed after it", async () => {
    const pair = await manualPair(30, 4);
    const { a, b, toA, toB } = pair;
    await rated(pair, 0, 0);
    a.edit(set(0, 0, '2'));
    expect(a.ctx.formulaAsyncEval?.total).toBe(20);
    // B20 is still 20 here; the job will make it 40.
    b.edit(set(25, 2, '=B20+1'));
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    await Promise.resolve();
    expect(a.ctx.formulaAsyncEval).not.toBeNull();
    a.drain();
    await a.binding.idle();
    // This client's own value, before the collaborator's recomputed one arrives.
    expect(shown(a, 19, 1)).toBe(40);
    expect(shown(a, 25, 2)).toBe(41);
    a.binding.flushRepairs();
    toB.all();
    await b.binding.idle();
    b.drain();
    await b.binding.idle();
    b.binding.flushRepairs();
    toA.all();
    await a.binding.idle();
    for (const engine of [a, b, await reopened(a)]) {
      expect(shown(engine, 19, 1)).toBe(40);
      expect(shown(engine, 25, 2)).toBe(41);
    }
  });

  it('two collaborator batches in a row mid-job rebuild the job twice and still land every value', async () => {
    const pair = await manualPair(30, 3);
    const { a, b, toA, toB } = pair;
    await rated(pair, 0, 0);
    a.edit(set(0, 0, '2'));
    expect(a.ctx.formulaAsyncEval?.total).toBe(20);
    insertAbove(b);
    insertAbove(b);
    await b.binding.idle();
    toA.next();
    await a.binding.idle();
    await Promise.resolve();
    expect(a.ctx.formulaAsyncEval?.total).toBe(20);
    toA.all();
    await a.binding.idle();
    await Promise.resolve();
    expect(a.ctx.formulaAsyncEval).not.toBeNull();
    expect(a.ctx.formulaAsyncEval?.total).toBe(20);
    expect(jobRows(a)).toEqual(rowsR(0, 20));
    a.drain();
    await a.binding.idle();
    a.binding.flushRepairs();
    toB.all();
    await b.binding.idle();
    b.drain();
    await b.binding.idle();
    for (const engine of [a, b, await reopened(a)])
      expect(column(engine, 1)).toEqual(wantRows(3, 0, 20));
  });

  it('only the cells the job had still to compute are rebuilt', async () => {
    const pair = await manualPair(80, 3);
    const { a, b, toA, toB } = pair;
    a.edit(set(0, 0, '1'));
    for (let r = 0; r < 70; r += 1) a.edit(set(r + 1, 1, `=$A$1*${r + 1}`));
    a.drain();
    toB.all();
    await b.binding.idle();
    b.drain();
    toA.all();
    await a.binding.idle();
    a.edit(set(0, 0, '2'));
    expect(a.ctx.formulaAsyncEval?.total).toBe(70);
    expect(a.runChunk()).toBe(true);
    expect(a.ctx.formulaAsyncEval?.nextIndex).toBe(50);
    insertAbove(b);
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    await Promise.resolve();
    expect(a.ctx.formulaAsyncEval?.total).toBe(20);
    expect(a.ctx.formulaAsyncEval?.nextIndex).toBe(0);
    a.drain();
    await a.binding.idle();
    a.binding.flushRepairs();
    toB.all();
    await b.binding.idle();
    b.drain();
    await b.binding.idle();
    const want = Object.fromEntries(
      Array.from({ length: 70 }, (_, i) => [
        `r${i + 1}`,
        `=$A$2*${i + 1}|${2 * (i + 1)}`,
      ]),
    );
    for (const engine of [a, b, await reopened(a)])
      expect(column(engine, 1)).toEqual(want);
  });
});
