import sortBy from 'lodash/sortBy';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  addSheet,
  changeSheet,
  deleteSheet,
} from '../sheet-engine/core/modules/sheet';
import { copySheet, hideSheet } from '../sheet-engine/core/api/sheet';
import { setSheetOrder } from '../sheet-engine/core/api/workbook';
import { handleBold, handleFreeze } from '../sheet-engine/core/modules/toolbar';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import { TAB, makeBoundPair, type BoundEngine } from './testing/bound-engines';

beforeAll(loadEngineLocale);

const addTab = (id: string) => (d: Context) =>
  addSheet(d, { generateSheetId: () => id } as never);

const show = (tab: string) => (d: Context) => changeSheet(d, tab);

const moveTab = (tab: string, delta: number) => (d: Context) => {
  let at = -1;
  sortBy(d.luckysheetfile, ['order']).forEach((sheet, i) => {
    sheet.order = i;
    if (sheet.id === tab) at = i;
  });
  setSheetOrder(d, { [tab]: at + delta });
};

const select = (r: number, c: number) => (d: Context) => {
  d.luckysheet_select_save = [
    { row: [r, r], column: [c, c], row_focus: r, column_focus: c } as never,
  ];
};

/** Runs a recipe with another tab current, as an edit made while that tab is shown. */
const onTab = (tab: string, recipe: (d: Context) => void) => (d: Context) => {
  const shown = d.currentSheetId;
  d.currentSheetId = tab;
  recipe(d);
  d.currentSheetId = shown;
};

/** Each sheet's ID, name and order, in the engine's list order. */
const tabsOf = (engine: BoundEngine) =>
  engine.ctx.luckysheetfile.map((s) => [s.id, s.name, s.order]);

const sheetOf = (engine: BoundEngine, tab: string) =>
  engine.ctx.luckysheetfile.find((s) => s.id === tab);

const storedIds = async (engine: BoundEngine) =>
  (await engine.store.open()).tabs.map((t) => t.id);

describe("a collaborator's tab changes", () => {
  it("a collaborator's new tab is shown here after the tab it follows, with the store's row and column IDs, and edits to it go both ways", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    a.edit(onTab('t2', (d) => updateCell(d, 1, 1, null, 'from a')));
    sync();
    await b.binding.idle();
    expect(b.events).toEqual([]);
    expect(tabsOf(b)).toEqual([
      [TAB, 'Sheet1', 0],
      ['t2', 'Sheet2', 1],
    ]);
    expect(sheetOf(b, 't2')!.rowIds).toEqual(sheetOf(a, 't2')!.rowIds);
    expect(sheetOf(b, 't2')!.data?.[1]?.[1]).toMatchObject({ v: 'from a' });
    expect(b.ctx.currentSheetId).toBe(TAB);
    b.edit(onTab('t2', (d) => updateCell(d, 2, 2, null, 'from b')));
    sync();
    await a.binding.idle();
    expect(sheetOf(a, 't2')!.data?.[2]?.[2]).toMatchObject({ v: 'from b' });
    expect(b.events).toEqual([]);
  });

  it("a collaborator's copied tab arrives with its cells, formats, settings and formulas", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 0, 0, null, '1'));
    a.edit((d) => updateCell(d, 1, 0, null, '=A1+1'));
    a.edit((d) => {
      select(1, 0)(d);
      handleBold(d, { innerText: '' } as never);
    });
    a.edit((d) => {
      select(2, 0)(d);
      handleFreeze(d, 'freeze-row');
    });
    a.edit((d) => copySheet(d, TAB));
    const copy = a.ctx.currentSheetId;
    sync();
    await b.binding.idle();
    expect(b.events).toEqual([]);
    expect(tabsOf(b)).toEqual([
      [TAB, 'Sheet1', 0],
      [copy, 'Sheet1(Copy)', 1],
    ]);
    expect(sheetOf(b, copy)!.data?.[1]?.[0]).toMatchObject({
      f: '=A1+1',
      v: 2,
      bl: 1,
    });
    expect(sheetOf(b, copy)!.frozen).toEqual(sheetOf(a, TAB)!.frozen);
  });

  it("a collaborator's deleted tab is removed here", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    a.edit(addTab('t3'));
    sync();
    await b.binding.idle();
    a.edit((d) => deleteSheet(d, 't2'));
    sync();
    await b.binding.idle();
    expect(tabsOf(b)).toEqual([
      [TAB, 'Sheet1', 0],
      ['t3', 'Sheet3', 1],
    ]);
    expect(b.events).toEqual([]);
  });

  it("a collaborator's tab move reorders the tabs here", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    a.edit(addTab('t3'));
    sync();
    await b.binding.idle();
    a.edit(moveTab('t3', -1.5));
    sync();
    await b.binding.idle();
    expect(tabsOf(b)).toEqual([
      [TAB, 'Sheet1', 0],
      ['t3', 'Sheet3', 1],
      ['t2', 'Sheet2', 2],
    ]);
  });

  it('when a collaborator deletes the tab shown here while a cell on it is being edited, the editor closes and the first visible tab is shown', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    sync();
    await b.binding.idle();
    b.edit(show('t2'));
    b.edit((d) => {
      select(2, 1)(d);
      d.luckysheetCellUpdate = [2, 1];
    });
    a.edit((d) => deleteSheet(d, 't2'));
    sync();
    await b.binding.idle();
    expect(sheetOf(b, 't2')).toBeUndefined();
    expect(b.ctx.currentSheetId).toBe(TAB);
    expect(b.ctx.luckysheetCellUpdate).toEqual([]);
  });

  it('when a collaborator hides the tab shown here, the first visible tab is shown', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    sync();
    await b.binding.idle();
    b.edit(show('t2'));
    a.edit((d) => hideSheet(d, 't2'));
    sync();
    await b.binding.idle();
    expect(sheetOf(b, 't2')!.hide).toBe(1);
    expect(b.ctx.currentSheetId).toBe(TAB);
  });

  it('undo removes an added tab on both engines, and redo adds it back with its cells', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    a.edit(show('t2'));
    a.edit((d) => updateCell(d, 0, 0, null, 'kept'));
    sync();
    await b.binding.idle();
    a.binding.undo();
    a.binding.undo();
    await a.binding.idle();
    expect(sheetOf(a, 't2')).toBeUndefined();
    expect(a.ctx.currentSheetId).toBe(TAB);
    sync();
    await b.binding.idle();
    expect(sheetOf(b, 't2')).toBeUndefined();
    a.binding.redo();
    a.binding.redo();
    await a.binding.idle();
    expect(sheetOf(a, 't2')!.data?.[0]?.[0]).toMatchObject({ v: 'kept' });
    sync();
    await b.binding.idle();
    expect(sheetOf(b, 't2')!.data?.[0]?.[0]).toMatchObject({ v: 'kept' });
    expect(tabsOf(b)).toEqual(tabsOf(a));
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('one undo brings back a deleted tab with its cells on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    a.edit(addTab('t3'));
    a.edit(onTab('t2', (d) => updateCell(d, 3, 2, null, 'back')));
    sync();
    await b.binding.idle();
    a.edit((d) => deleteSheet(d, 't2'));
    sync();
    await b.binding.idle();
    a.binding.undo();
    await a.binding.idle();
    expect(tabsOf(a).map(([id]) => id)).toEqual([TAB, 't2', 't3']);
    expect(sheetOf(a, 't2')!.data?.[3]?.[2]).toMatchObject({ v: 'back' });
    sync();
    await b.binding.idle();
    expect(tabsOf(b)).toEqual(tabsOf(a));
    expect(sheetOf(b, 't2')!.data?.[3]?.[2]).toMatchObject({ v: 'back' });
  });

  it('an edit held on a tab a collaborator deleted is not applied and does not bring the tab back', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    sync();
    await b.binding.idle();
    expect(sheetOf(b, 't2')).toBeDefined();
    const send = b.hold(onTab('t2', (d) => updateCell(d, 0, 0, null, 'late')));
    a.edit((d) => deleteSheet(d, 't2'));
    sync();
    await b.binding.idle();
    send();
    await b.binding.idle();
    sync();
    await a.binding.idle();
    expect(sheetOf(a, 't2')).toBeUndefined();
    expect(sheetOf(b, 't2')).toBeUndefined();
    expect(await storedIds(b)).toEqual([TAB]);
    expect(b.events.every((e) => e.type === 'store-warning')).toBe(true);
  });

  it('two tabs added at once with the same name get different ones, in the same order on both engines, and a formula naming the first gives the same result on both', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('ta'));
    a.edit(onTab('ta', (d) => updateCell(d, 0, 0, null, 'on a')));
    b.edit(addTab('tb'));
    b.edit(onTab('tb', (d) => updateCell(d, 0, 0, null, 'on b')));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    expect(tabsOf(a)).toEqual(tabsOf(b));
    const first = tabsOf(a)[1][0] as string;
    const second = first === 'ta' ? 'tb' : 'ta';
    expect(sheetOf(a, second)!.name).toBe(`${sheetOf(a, first)!.name} (2)`);
    a.edit((d) => updateCell(d, 0, 0, null, `=${sheetOf(a, first)!.name}!A1`));
    sync();
    await b.binding.idle();
    const expected = first === 'ta' ? 'on a' : 'on b';
    expect(sheetOf(a, TAB)!.data?.[0]?.[0]).toMatchObject({ v: expected });
    expect(sheetOf(b, TAB)!.data?.[0]?.[0]).toMatchObject({
      f: sheetOf(a, TAB)!.data?.[0]?.[0]?.f,
      v: expected,
    });
  });

  it('when collaborators at once delete the last two tabs, each engine keeps one tab and nothing throws', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    sync();
    await b.binding.idle();
    a.edit((d) => deleteSheet(d, 't2'));
    b.edit((d) => deleteSheet(d, TAB));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    expect(await storedIds(a)).toEqual([]);
    expect(a.ctx.luckysheetfile).toHaveLength(1);
    expect(b.ctx.luckysheetfile).toHaveLength(1);
  });

  /** An open editor on `origin` while another tab is shown, as in a cross-sheet formula pick. */
  const pickFrom = (origin: string) => (d: Context) => {
    d.luckysheetCellUpdate = [1, 1];
    d.formulaCache.rangetosheet = origin;
    changeSheet(d, TAB);
  };

  it('when a collaborator deletes the tab a cell editor belongs to during a pick, the editor closes and the shown tab stays', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    sync();
    await b.binding.idle();
    b.edit(show('t2'));
    b.edit(pickFrom('t2'));
    a.edit((d) => deleteSheet(d, 't2'));
    sync();
    await b.binding.idle();
    expect(sheetOf(b, 't2')).toBeUndefined();
    expect(b.ctx.luckysheetCellUpdate).toEqual([]);
    expect(b.ctx.formulaCache.rangetosheet).toBeFalsy();
    expect(b.ctx.currentSheetId).toBe(TAB);
  });

  it('when a collaborator hides the tab a cell editor belongs to during a pick, the editor closes and the shown tab stays', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    sync();
    await b.binding.idle();
    b.edit(show('t2'));
    b.edit(pickFrom('t2'));
    a.edit((d) => hideSheet(d, 't2'));
    sync();
    await b.binding.idle();
    expect(b.ctx.luckysheetCellUpdate).toEqual([]);
    expect(b.ctx.formulaCache.rangetosheet).toBeFalsy();
    expect(b.ctx.currentSheetId).toBe(TAB);
  });

  it('when a collaborator hides the shown tab while a cell on it is being edited, the editor closes', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    sync();
    await b.binding.idle();
    b.edit(show('t2'));
    b.edit((d) => {
      select(2, 1)(d);
      d.luckysheetCellUpdate = [2, 1];
    });
    a.edit((d) => hideSheet(d, 't2'));
    sync();
    await b.binding.idle();
    expect(b.ctx.luckysheetCellUpdate).toEqual([]);
    expect(b.ctx.currentSheetId).toBe(TAB);
  });
});
