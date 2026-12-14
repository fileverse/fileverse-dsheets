import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import { addSheet, deleteSheet } from '../sheet-engine/core/modules/sheet';
import { setRowHeight } from '../sheet-engine/core/api/rowcol';
import { copySheet } from '../sheet-engine/core/api/sheet';
import type { Context } from '../sheet-engine/core/context';
import type { Command, TabChunk } from '../sheet-store';
import { loadEngineLocale, runRecipe } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  cellOf,
  gridOf,
  makeBoundPair,
  sync,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

type Recipe = (draft: Context) => void;

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

const insertRow =
  (index: number, id = TAB) =>
  (d: Context) =>
    insertRowCol(d, {
      type: 'row',
      index,
      count: 1,
      direction: 'rightbottom',
      id,
    } as never);

const addTab = (id: string) => (d: Context) =>
  addSheet(d, { generateSheetId: () => id } as never);

const tabIds = (engine: BoundEngine) =>
  engine.ctx.luckysheetfile.map((s) => s.id);

const storedIds = async (engine: BoundEngine) =>
  (await engine.store.open()).tabs.map((t) => t.id);

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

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

/**
 * A local edit `a` makes while a collaborator's change from `b` is on its
 * way; `b`'s change is then applied under it, as React rebases the edit.
 * Returns the state the edit first ran on and the binding's recipes on each
 * side of the arrival.
 */
async function editAcross(
  a: BoundEngine,
  b: BoundEngine,
  recipe: Recipe,
): Promise<{ base: Context; under: Recipe[]; echoes: Recipe[] }> {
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

const rowlenById = (engine: BoundEngine, rowlen: unknown) => {
  const sheet = engine.ctx.luckysheetfile[0];
  return Object.fromEntries(
    Object.entries((rowlen ?? {}) as Record<string, number>).map(([r, h]) => [
      sheet.rowIds![Number(r)],
      h,
    ]),
  );
};

describe('a recorded edit React runs again over a collaborator change', () => {
  it("a row insert keeps the collaborator's value in a cell it did not touch", async () => {
    const { a, b } = await makeBoundPair(12, 3);
    a.edit(set(8, 0, 'old'));
    sync(a.doc, b.doc);
    await b.binding.idle();
    b.edit(set(8, 0, 'theirs'));
    const { base, under, echoes } = await editAcross(a, b, insertRow(2));
    rebase(a, base, under, echoes);
    await a.binding.idle();
    expect(cellOf(a, 9, 0)).toMatchObject({ v: 'theirs' });
    expect(gridOf(a)).toEqual(gridOf(b));
    expect(a.ctx.luckysheetfile[0].rowIds).toEqual(
      b.ctx.luckysheetfile[0].rowIds,
    );
  });

  it('a row height lands on its own row, and the shown config agrees with the sheet', async () => {
    const { a, b } = await makeBoundPair(12, 3);
    a.edit((d) => setRowHeight(d, { 7: 50 }));
    sync(a.doc, b.doc);
    await b.binding.idle();
    b.edit(insertRow(4));
    const { base, under, echoes } = await editAcross(a, b, (d) =>
      setRowHeight(d, { 1: 40 }),
    );
    rebase(a, base, under, []);
    expect(rowlenById(a, a.ctx.config.rowlen)).toEqual(
      rowlenById(a, a.ctx.luckysheetfile[0].config?.rowlen),
    );
    for (const recipe of echoes) a.ctx = runRecipe(a.ctx, recipe).ctx;
    await a.binding.idle();
    const heights = rowlenById(a, a.ctx.luckysheetfile[0].config?.rowlen);
    expect(heights).toMatchObject({ r1: 40, r7: 50 });
    expect(rowlenById(a, a.ctx.config.rowlen)).toEqual(heights);
    expect(rowlenById(b, b.ctx.luckysheetfile[0].config?.rowlen)).toEqual(
      heights,
    );
  });

  it('a formula typed here stays on its row and keeps recalculating', async () => {
    const { a, b } = await makeBoundPair(12, 3);
    a.edit(set(0, 0, '1'));
    sync(a.doc, b.doc);
    await b.binding.idle();
    b.edit(insertRow(2));
    const { base, under, echoes } = await editAcross(a, b, (d) => {
      updateCell(d, 6, 0, null, '=A1*2');
      d.luckysheet_select_save = [
        { row: [7, 7], column: [0, 0], row_focus: 7, column_focus: 0 } as never,
      ];
    });
    rebase(a, base, under, echoes);
    await a.binding.idle();
    expect(cellOf(a, 7, 0)).toMatchObject({ f: '=A1*2', v: 2 });
    expect(cellOf(a, 6, 0)).toBeNull();
    expect(a.ctx.luckysheet_select_save?.[0]).toMatchObject({
      row: [8, 8],
      column: [0, 0],
    });
    a.edit(set(0, 0, '5'));
    await a.binding.idle();
    expect(cellOf(a, 7, 0)).toMatchObject({ f: '=A1*2', v: 10 });
    sync(a.doc, b.doc);
    await b.binding.idle();
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it('an editor opened here stays on its cell', async () => {
    const { a, b } = await makeBoundPair(12, 3);
    b.edit(insertRow(2));
    const { base, under, echoes } = await editAcross(a, b, (d) => {
      d.luckysheetCellUpdate = [6, 0];
      d.luckysheet_select_save = [
        { row: [6, 6], column: [0, 0], row_focus: 6, column_focus: 0 } as never,
      ];
    });
    rebase(a, base, under, echoes);
    expect(a.ctx.luckysheetCellUpdate).toEqual([7, 0]);
    expect(a.ctx.luckysheet_select_save?.[0]).toMatchObject({
      row: [7, 7],
      column: [0, 0],
    });
  });

  it('a tab added here is in the engine as soon as the run is, with its IDs', async () => {
    const { a, b } = await makeBoundPair();
    b.edit(insertRow(2));
    const { base, under, echoes } = await editAcross(a, b, addTab('ta'));
    const added = a.ctx.luckysheetfile.find((s) => s.id === 'ta')!;
    rebase(a, base, under, []);
    expect(tabIds(a)).toEqual([TAB, 'ta']);
    expect(tabIds(a)).toContain(a.ctx.currentSheetId);
    const rerun = a.ctx.luckysheetfile.find((s) => s.id === 'ta')!;
    expect(rerun.rowIds).toEqual(added.rowIds);
    expect(rerun.colIds).toEqual(added.colIds);
    for (const recipe of echoes) a.ctx = runRecipe(a.ctx, recipe).ctx;
    await a.binding.idle();
    expect(tabIds(a)).toEqual(await storedIds(a));
    expect(a.ctx.luckysheetfile[0].rowIds).toEqual(
      b.ctx.luckysheetfile[0].rowIds,
    );
    expect(tabIds(await reopened(a))).toEqual(tabIds(a));
  });

  it('a tab deleted here is gone from the engine as soon as the run is', async () => {
    const { a, b } = await makeBoundPair();
    a.edit(addTab('t2'));
    a.edit((d) => {
      d.currentSheetId = TAB;
    });
    sync(a.doc, b.doc);
    await b.binding.idle();
    b.edit(set(1, 1, 'theirs'));
    const { base, under, echoes } = await editAcross(a, b, (d) =>
      deleteSheet(d, 't2'),
    );
    rebase(a, base, under, []);
    expect(tabIds(a)).toEqual([TAB]);
    expect(a.ctx.currentSheetId).toBe(TAB);
    for (const recipe of echoes) a.ctx = runRecipe(a.ctx, recipe).ctx;
    await a.binding.idle();
    expect(tabIds(a)).toEqual(await storedIds(a));
    expect(cellOf(a, 1, 1)).toMatchObject({ v: 'theirs' });
  });
});

describe("the binding's own recipe React runs again", () => {
  /** b on two tabs, editing A6 of the first as a formula while picking a range on the second. */
  async function picking() {
    const { a, b } = await makeBoundPair(12, 4);
    a.edit(addTab('s2'));
    sync(a.doc, b.doc);
    await b.binding.idle();
    b.edit((d) => {
      d.luckysheetCellUpdate = [5, 0];
      d.formulaCache.rangetosheet = TAB;
      d.currentSheetId = 's2';
    });
    return { a, b };
  }

  /** Applies a's change to b, then runs b's recipes for it once more on the state they first ran on. */
  async function runTwice(a: BoundEngine, b: BoundEngine) {
    const base = b.ctx;
    const from = b.applied.length;
    sync(a.doc, b.doc);
    await b.binding.idle();
    const first = b.ctx;
    let ctx = base;
    for (const recipe of b.applied.slice(from))
      ctx = runRecipe(ctx, recipe).ctx;
    return { first, second: ctx };
  }

  it("closes the editor again when the edited cell's row was deleted during a pick", async () => {
    const { a, b } = await picking();
    a.edit((d) =>
      deleteRowCol(d, { type: 'row', start: 5, end: 5, id: TAB } as never),
    );
    const { first, second } = await runTwice(a, b);
    expect(first.luckysheetCellUpdate).toEqual([]);
    expect(second.luckysheetCellUpdate).toEqual([]);
    expect(second.currentSheetId).toBe(first.currentSheetId);
  });

  it("closes the editor again when the edited cell's tab was deleted during a pick", async () => {
    const { a, b } = await picking();
    a.edit((d) => deleteSheet(d, TAB));
    const { first, second } = await runTwice(a, b);
    expect(first.luckysheetCellUpdate).toEqual([]);
    expect(second.luckysheetCellUpdate).toEqual([]);
    expect(second.currentSheetId).toBe('s2');
  });
});

/** Every command the engine's binding sends to its store from now. */
function sentCommands(engine: BoundEngine): Command[] {
  const sent: Command[] = [];
  const apply = engine.store.apply.bind(engine.store);
  engine.store.apply = (commands, meta) => {
    sent.push(...commands);
    return apply(commands, meta);
  };
  return sent;
}

const addTabs = (sent: Command[]) => sent.filter((c) => c.op === 'addTab');

/** A tab's row and column order as the store reads it out. */
async function storedAxes(engine: BoundEngine, tab: string) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(tab, (chunk) => chunks.push(chunk));
  return {
    rows: chunks.flatMap((chunk) => chunk.rows ?? []),
    cols: chunks.flatMap((chunk) => chunk.cols ?? []),
  };
}

const axesOf = (engine: BoundEngine, tab: string) => {
  const sheet = engine.ctx.luckysheetfile.find((s) => s.id === tab)!;
  return { rows: sheet.rowIds, cols: sheet.colIds };
};

describe('a tab recipe React runs again', () => {
  it('an add-tab whose ID is generated each run gives the same tab and axis IDs, and the store one tab', async () => {
    const { a, b } = await makeBoundPair();
    const sent = sentCommands(a);
    let made = 0;
    const base = a.ctx;
    a.edit((d) =>
      addSheet(d, { generateSheetId: () => `t${(made += 1)}` } as never),
    );
    const first = a.ctx;
    const second = a.lastRecorded!.updater(base);
    expect(second.luckysheetfile.map((s) => s.id)).toEqual([TAB, 't1']);
    const added = (ctx: Context) =>
      ctx.luckysheetfile.find((s) => s.id === 't1')!;
    expect(added(second).rowIds).toEqual(added(first).rowIds);
    expect(added(second).colIds).toEqual(added(first).colIds);
    a.ctx = second;
    await a.binding.idle();
    expect(addTabs(sent)).toHaveLength(1);
    expect(await storedIds(a)).toEqual([TAB, 't1']);
    expect(await storedAxes(a, 't1')).toEqual(axesOf(a, 't1'));
    sync(a.doc, b.doc);
    await b.binding.idle();
    expect(tabIds(b)).toEqual(tabIds(a));
    expect(axesOf(b, 't1')).toEqual(axesOf(a, 't1'));
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it("a copy gives the same tab and axis IDs, one copy in the store with the store's axes, peers agreeing", async () => {
    const { a, b } = await makeBoundPair();
    a.edit(set(0, 0, 'copied'));
    sync(a.doc, b.doc);
    await b.binding.idle();
    const sent = sentCommands(a);
    const base = a.ctx;
    a.edit((d) => copySheet(d, TAB));
    const copy = a.ctx.currentSheetId;
    const first = axesOf(a, copy);
    a.ctx = a.lastRecorded!.updater(base);
    expect(a.ctx.currentSheetId).toBe(copy);
    expect(axesOf(a, copy)).toEqual(first);
    await a.binding.idle();
    expect(addTabs(sent).map((c) => c.tab)).toEqual([copy]);
    expect(await storedIds(a)).toEqual([TAB, copy]);
    expect(await storedAxes(a, copy)).toEqual(axesOf(a, copy));
    sync(a.doc, b.doc);
    await b.binding.idle();
    expect(tabIds(b)).toEqual(tabIds(a));
    expect(axesOf(b, copy)).toEqual(axesOf(a, copy));
    expect(
      b.ctx.luckysheetfile.find((s) => s.id === copy)?.data?.[0]?.[0],
    ).toMatchObject({ v: 'copied' });
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it("an add-tab with a generated ID run again over a collaborator's new tab sends its tab once", async () => {
    const { a, b } = await makeBoundPair();
    b.edit(addTab('tb'));
    const sent = sentCommands(a);
    let made = 0;
    const { base, under, echoes } = await editAcross(a, b, (d) =>
      addSheet(d, { generateSheetId: () => `ta${(made += 1)}` } as never),
    );
    rebase(a, base, under, echoes);
    await a.binding.idle();
    expect(addTabs(sent).map((c) => c.tab)).toEqual(['ta1']);
    expect(tabIds(a)).toEqual(await storedIds(a));
    expect([...tabIds(a)].sort()).toEqual([TAB, 'ta1', 'tb']);
    sync(a.doc, b.doc);
    await b.binding.idle();
    expect(tabIds(b)).toEqual(tabIds(a));
    expect(axesOf(b, 'ta1')).toEqual(axesOf(a, 'ta1'));
    expect([...a.events, ...b.events]).toEqual([]);
  });
});
