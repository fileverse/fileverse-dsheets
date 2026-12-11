import { beforeAll, describe, expect, it } from 'vitest';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
import type { Context } from '../sheet-engine/core/context';
import {
  captureAnchors,
  editedCellKey,
  followEditedCell,
  restoreAnchors,
} from './follow-ids';
import {
  loadEngineLocale,
  makeEngineContext,
  produceRecipe,
} from './testing/engine-harness';
import { TAB, makeBoundPair } from './testing/bound-engines';

beforeAll(loadEngineLocale);

const editAt = (r: number, c: number) => (d: Context) => {
  d.luckysheet_select_save = [
    { row: [r, r], column: [c, c], row_focus: r, column_focus: c } as never,
  ];
  d.luckysheetCellUpdate = [r, c];
};

const insertRow = (index: number) => (d: Context) =>
  insertRowCol(d, {
    type: 'row',
    index,
    count: 1,
    direction: 'lefttop',
    id: TAB,
  } as never);

describe("restoring the editor after a collaborator's change", () => {
  it('leaves the editor as it was when its tab is gone', async () => {
    const { a } = await makeBoundPair();
    a.edit(editAt(4, 1));
    const anchors = captureAnchors(a.ctx);
    expect(anchors?.editor).not.toBeNull();
    const [next] = produceRecipe(a.ctx, (d) => {
      d.luckysheetfile = d.luckysheetfile.map((s) => ({ ...s, id: 'other' }));
      d.currentSheetId = 'other';
      expect(() => restoreAnchors(d, anchors)).not.toThrow();
    });
    expect(next.luckysheetCellUpdate).toEqual([4, 1]);
  });

  it('leaves the editor as it was when its tab has no row and column IDs', async () => {
    const { a } = await makeBoundPair();
    a.edit(editAt(4, 1));
    const anchors = captureAnchors(a.ctx);
    const [next] = produceRecipe(a.ctx, (d) => {
      const sheet = d.luckysheetfile[0];
      delete sheet.rowIds;
      delete sheet.colIds;
      expect(() => restoreAnchors(d, anchors)).not.toThrow();
    });
    expect(next.luckysheetCellUpdate).toEqual([4, 1]);
  });
});

describe("an editor's anchor written back a macrotask later", () => {
  it('lands on the edited cell after a collaborator inserted a row above it in between', async () => {
    const { a, b, sync } = await makeBoundPair();
    b.edit(editAt(5, 0));
    const key = editedCellKey(b.ctx);
    const at = b.ctx.luckysheetCellUpdate;
    const anchor: [number, number] = [5, 0];
    a.edit(insertRow(0));
    sync();
    await b.binding.idle();
    expect(b.ctx.luckysheetCellUpdate).toEqual([6, 0]);
    const [next] = produceRecipe(b.ctx, (d) => {
      d.luckysheetCellUpdate = followEditedCell(d, anchor, key, at);
    });
    expect(next.luckysheetCellUpdate).toEqual([6, 0]);
  });

  it('keeps the indices it took on a sheet without row and column IDs', () => {
    const ctx = makeEngineContext();
    const [open] = produceRecipe(ctx, editAt(5, 0));
    const key = editedCellKey(open);
    const [next] = produceRecipe(open, (d) => {
      d.luckysheetCellUpdate = followEditedCell(d, [5, 0], key, [5, 0]);
    });
    expect(next.luckysheetCellUpdate).toEqual([5, 0]);
  });

  it('keeps the indices it took when the editor moved to another cell', async () => {
    const { b } = await makeBoundPair();
    b.edit(editAt(5, 0));
    const key = editedCellKey(b.ctx);
    b.edit(editAt(2, 2));
    const [next] = produceRecipe(b.ctx, (d) => {
      d.luckysheetCellUpdate = followEditedCell(d, [5, 0], key, [5, 0]);
    });
    expect(next.luckysheetCellUpdate).toEqual([5, 0]);
  });
});
