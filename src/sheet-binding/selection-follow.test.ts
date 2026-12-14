import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import { sortSelection } from '../sheet-engine/core/modules/sort';
import type { Context } from '../sheet-engine/core/context';
import { initSheet } from '../sheet-store';
import { editedCellKey, followCell } from './follow-ids';
import { loadEngineLocale, produceRecipe } from './testing/engine-harness';
import {
  ROOT,
  TAB,
  bindEngine,
  cellOf,
  makeBoundPair,
  sync,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

/** Selects one cell and opens the cell editor on it, as a double click does. */
const editAt = (r: number, c: number) => (d: Context) => {
  d.luckysheet_select_save = [
    { row: [r, r], column: [c, c], row_focus: r, column_focus: c } as never,
  ];
  d.luckysheetCellUpdate = [r, c];
};

/** Commits the open editor the way Enter does: at the cell the draft says is being edited. */
const commit = (text: string) => (d: Context) => {
  const [r, c] = d.luckysheetCellUpdate;
  updateCell(d, r, c, null, text);
};

const rows =
  (type: 'row' | 'column', index: number, direction = 'lefttop', tab = TAB) =>
  (d: Context) =>
    insertRowCol(d, {
      type,
      index,
      count: 1,
      direction,
      id: tab,
    } as never);

/** Two engines over two tabs: `s1` (rows r0-r9, columns c0-c2) and `s2` (rows q0-q9, columns d0-d2). */
async function twoTabs() {
  const seed = new Y.Doc();
  const ids = (p: string, n: number) =>
    Array.from({ length: n }, (_, i) => `${p}${i}`);
  initSheet(seed, ROOT, [
    { id: TAB, name: 'Sheet1', rows: ids('r', 10), cols: ids('c', 3) },
    { id: 's2', name: 'Other', rows: ids('q', 10), cols: ids('d', 3) },
  ]);
  const docs = [1, 2].map((clientID) => {
    const doc = new Y.Doc();
    doc.clientID = clientID;
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(seed), 'remote');
    return doc;
  });
  return { a: await bindEngine(docs[0]), b: await bindEngine(docs[1]) };
}

/** Edits A6 of the first tab as a formula, then shows the second tab to pick a range there. */
const pickOnOther = (d: Context) => {
  d.luckysheetCellUpdate = [5, 0];
  d.formulaCache.rangetosheet = TAB;
  d.currentSheetId = 's2';
  d.luckysheet_select_save = [
    { row: [8, 8], column: [2, 2], row_focus: 8, column_focus: 2 } as never,
  ];
};

const selectionOf = (engine: BoundEngine) =>
  engine.ctx.luckysheet_select_save?.map((s) => ({
    row: s.row,
    column: s.column,
    row_focus: s.row_focus,
    column_focus: s.column_focus,
  }));

describe("this client's selection and open editor when a collaborator changes rows or columns", () => {
  it('follow the edited row when a row is inserted above it, and the text lands in that row', async () => {
    const { a, b, sync } = await makeBoundPair(12, 4);
    b.edit((d) => updateCell(d, 5, 0, null, 'old'));
    sync();
    await a.binding.idle();
    b.edit(editAt(5, 0));
    a.edit(rows('row', 2));
    sync();
    await b.binding.idle();
    expect(b.ctx.luckysheetCellUpdate).toEqual([6, 0]);
    expect(selectionOf(b)).toEqual([
      { row: [6, 6], column: [0, 0], row_focus: 6, column_focus: 0 },
    ]);
    b.edit(commit('typed'));
    sync();
    await a.binding.idle();
    for (const engine of [a, b]) {
      expect(cellOf(engine, 6, 0)).toMatchObject({ v: 'typed' });
      expect(cellOf(engine, 5, 0)).toBeNull();
    }
  });

  it('follow the edited column when a column is inserted left of it', async () => {
    const { a, b, sync } = await makeBoundPair(12, 4);
    b.edit(editAt(5, 1));
    a.edit(rows('column', 0));
    sync();
    await b.binding.idle();
    expect(b.ctx.luckysheetCellUpdate).toEqual([5, 2]);
    expect(selectionOf(b)?.[0]).toMatchObject({ row: [5, 5], column: [2, 2] });
  });

  it('close the editor when the edited row is deleted, and keep a selection in its place', async () => {
    const { a, b, sync } = await makeBoundPair(12, 4);
    b.edit(editAt(5, 0));
    a.edit((d) =>
      deleteRowCol(d, { type: 'row', start: 5, end: 5, id: TAB } as never),
    );
    sync();
    await b.binding.idle();
    expect(b.ctx.luckysheetCellUpdate).toEqual([]);
    expect(selectionOf(b)).toEqual([
      { row: [5, 5], column: [0, 0], row_focus: 5, column_focus: 0 },
    ]);
  });

  it('keep the selection when a collaborator deletes rows on another tab', async () => {
    const { a, b } = await twoTabs();
    b.edit(editAt(3, 1));
    a.edit((d) =>
      deleteRowCol(d, { type: 'row', start: 0, end: 1, id: 's2' } as never),
    );
    sync(a.doc, b.doc);
    await b.binding.idle();
    expect(selectionOf(b)).toEqual([
      { row: [3, 3], column: [1, 1], row_focus: 3, column_focus: 1 },
    ]);
    expect(b.ctx.luckysheetCellUpdate).toEqual([3, 1]);
  });

  it('cover the same rows after a collaborator sorts them into the opposite order', async () => {
    const { a, b, sync } = await makeBoundPair(12, 2);
    [1, 2, 3, 4].forEach((v, r) =>
      a.edit((d) => updateCell(d, r, 0, null, `${v}`)),
    );
    sync();
    await b.binding.idle();
    b.edit((d) => {
      d.luckysheet_select_save = [
        { row: [0, 1], column: [0, 0], row_focus: 0, column_focus: 0 } as never,
      ];
    });
    a.edit((d) => {
      d.luckysheet_select_save = [
        { row: [0, 3], column: [0, 1], row_focus: 0, column_focus: 0 } as never,
      ];
      sortSelection(d, false, 0);
    });
    sync();
    await b.binding.idle();
    expect(selectionOf(b)).toEqual([
      { row: [2, 3], column: [0, 0], row_focus: 3, column_focus: 0 },
    ]);
  });

  it('keep each selection object as it was, drawn fields included, when a collaborator deletes rows on another tab', async () => {
    const { a, b } = await twoTabs();
    const drawn = { top: 60, left: 80, width: 80, height: 20 };
    b.edit((d) => {
      d.luckysheet_select_save = [
        {
          row: [3, 3],
          column: [1, 1],
          row_focus: 3,
          column_focus: 1,
          ...drawn,
          top_move: 60,
          left_move: 80,
          width_move: 80,
          height_move: 20,
        },
        {
          row: [5, 6],
          column: [0, 2],
          row_focus: 5,
          column_focus: 0,
          row_select: true,
          ...drawn,
        },
      ] as never;
    });
    const before = b.ctx.luckysheet_select_save!;
    a.edit((d) =>
      deleteRowCol(d, { type: 'row', start: 0, end: 1, id: 's2' } as never),
    );
    sync(a.doc, b.doc);
    await b.binding.idle();
    expect(b.ctx.luckysheet_select_save).toEqual(before);
    b.ctx.luckysheet_select_save!.forEach((range, i) =>
      expect(range).toBe(before[i]),
    );
  });

  it("keep a whole-row selection whole when it follows its row, without the old row's drawn fields", async () => {
    const { a, b, sync } = await makeBoundPair(12, 4);
    b.edit((d) => {
      d.luckysheet_select_save = [
        {
          row: [5, 5],
          column: [0, 3],
          row_focus: 5,
          column_focus: 0,
          row_select: true,
          top: 100,
          left: 0,
          width: 400,
          height: 20,
          top_move: 100,
          left_move: 0,
          width_move: 400,
          height_move: 20,
        } as never,
      ];
    });
    a.edit(rows('row', 2));
    sync();
    await b.binding.idle();
    expect(b.ctx.luckysheet_select_save).toStrictEqual([
      {
        row: [6, 6],
        column: [0, 3],
        row_focus: 6,
        column_focus: 0,
        row_select: true,
      },
    ]);
  });

  it("move the arrow-key session's cell with the edited cell, once when the update runs twice", async () => {
    const { a, b, sync } = await makeBoundPair(12, 4);
    b.edit((d) => {
      editAt(5, 0)(d);
      d.formulaCache.arrowSessionCell = [5, 0];
    });
    const base = b.ctx;
    const applied = b.applied.length;
    a.edit(rows('row', 2));
    sync();
    await b.binding.idle();
    expect(b.ctx.luckysheetCellUpdate).toEqual([6, 0]);
    expect(b.ctx.formulaCache.arrowSessionCell).toEqual([6, 0]);
    const [again] = produceRecipe(base, b.applied[applied]);
    expect(again.luckysheetCellUpdate).toEqual([6, 0]);
    expect(again.formulaCache.arrowSessionCell).toEqual([6, 0]);
  });

  it('name the edited cell by its tab, row and column IDs, the same after it follows, and by its indices without IDs', async () => {
    const { a, b, sync } = await makeBoundPair(12, 4);
    b.edit(editAt(5, 1));
    const key = editedCellKey(b.ctx);
    expect(key).toBe(`${TAB}:r5:c1`);
    a.edit(rows('row', 2));
    sync();
    await b.binding.idle();
    expect(b.ctx.luckysheetCellUpdate).toEqual([6, 1]);
    expect(editedCellKey(b.ctx)).toBe(key);
    const storeOff = {
      ...b.ctx,
      luckysheetfile: b.ctx.luckysheetfile.map((sheet) => ({
        ...sheet,
        rowIds: undefined,
        colIds: undefined,
      })),
    } as Context;
    expect(editedCellKey(storeOff)).toBe('6:1');
    expect(
      editedCellKey({ ...storeOff, luckysheetCellUpdate: [] } as Context),
    ).toBeNull();
  });

  it("move a formula's cached cell with the edited cell only when it is that cell", () => {
    const anchor: [number, number] = [5, 0];
    expect(followCell(anchor, [5, 0], [6, 0])).toEqual([6, 0]);
    expect(followCell(anchor, [5, 0], [5, 2])).toEqual([5, 2]);
    expect(followCell(anchor, [5, 0], [5, 0])).toBe(anchor);
    expect(followCell(anchor, [4, 0], [6, 0])).toBe(anchor);
    expect(followCell(anchor, [], [6, 0])).toBe(anchor);
    expect(followCell(anchor, null, [6, 0])).toBe(anchor);
    expect(followCell(null, [5, 0], [6, 0])).toBeNull();
  });
});

describe('a formula whose range is being picked on another tab, when a collaborator changes rows', () => {
  it('stay on its cell when a row is inserted on the tab being picked on', async () => {
    const { a, b } = await twoTabs();
    b.edit(pickOnOther);
    a.edit(rows('row', 2, 'lefttop', 's2'));
    sync(a.doc, b.doc);
    await b.binding.idle();
    expect(b.ctx.luckysheetCellUpdate).toEqual([5, 0]);
    expect(b.ctx.formulaCache.rangetosheet).toBe(TAB);
    expect(editedCellKey(b.ctx)).toBe(`${TAB}:r5:c0`);
    expect(selectionOf(b)).toEqual([
      { row: [9, 9], column: [2, 2], row_focus: 9, column_focus: 2 },
    ]);
  });

  it("stay open when the tab being picked on loses the row at the edited cell's index", async () => {
    const { a, b } = await twoTabs();
    b.edit(pickOnOther);
    a.edit((d) =>
      deleteRowCol(d, { type: 'row', start: 5, end: 5, id: 's2' } as never),
    );
    sync(a.doc, b.doc);
    await b.binding.idle();
    expect(b.ctx.luckysheetCellUpdate).toEqual([5, 0]);
    expect(b.ctx.formulaCache.rangetosheet).toBe(TAB);
    expect(selectionOf(b)).toEqual([
      { row: [7, 7], column: [2, 2], row_focus: 7, column_focus: 2 },
    ]);
  });

  it('follow its cell when a row is inserted above it on its own tab', async () => {
    const { a, b } = await twoTabs();
    b.edit(pickOnOther);
    a.edit(rows('row', 2));
    sync(a.doc, b.doc);
    await b.binding.idle();
    expect(b.ctx.luckysheetCellUpdate).toEqual([6, 0]);
    expect(b.ctx.formulaCache.rangetosheet).toBe(TAB);
    expect(selectionOf(b)).toEqual([
      { row: [8, 8], column: [2, 2], row_focus: 8, column_focus: 2 },
    ]);
  });
});
