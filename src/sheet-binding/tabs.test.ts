import * as Y from 'yjs';
import sortBy from 'lodash/sortBy';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  addSheet,
  changeSheet,
  deleteSheet,
} from '../sheet-engine/core/modules/sheet';
import {
  copySheet,
  hideSheet,
  showSheet,
} from '../sheet-engine/core/api/sheet';
import { setSheetOrder } from '../sheet-engine/core/api/workbook';
import { handleBold, handleFreeze } from '../sheet-engine/core/modules/toolbar';
import type { Context } from '../sheet-engine/core/context';
import type { TabChunk } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

/** The tab bar's add button, with the new tab's ID fixed. */
const addTab = (id: string) => (d: Context) =>
  addSheet(d, { generateSheetId: () => id } as never);

const show = (tab: string) => (d: Context) => changeSheet(d, tab);

/** The tab menu's move left (-1.5) or right (+1.5), as the context menu does it. */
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

const storedTabs = async (engine: BoundEngine) =>
  (await engine.store.open()).tabs.map((t) => [t.id, t.props.name]);

const sheetOf = (engine: BoundEngine, tab: string) =>
  engine.ctx.luckysheetfile.find((s) => s.id === tab)!;

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

async function cellsOf(engine: BoundEngine, tab: string) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(tab, (chunk) => chunks.push(chunk));
  return chunks.flatMap((chunk) => chunk.cells);
}

describe("this engine's tab actions", () => {
  it("adding a tab is one store tab after the last, with the engine grid's row and column IDs, and typing in it is stored", async () => {
    const { a } = await makeBoundPair();
    a.edit(addTab('t2'));
    expect(a.events).toEqual([]);
    expect(await storedTabs(a)).toEqual([
      [TAB, 'Sheet1'],
      ['t2', 'Sheet2'],
    ]);
    const added = sheetOf(a, 't2');
    expect(added.data).toHaveLength(a.ctx.defaultrowNum);
    expect(added.rowIds).toHaveLength(a.ctx.defaultrowNum);
    expect(added.colIds).toHaveLength(a.ctx.defaultcolumnNum);
    a.edit(show('t2'));
    a.edit((d) => updateCell(d, 2, 1, null, 'new tab'));
    expect(a.events).toEqual([]);
    const again = await reopened(a);
    expect(sheetOf(again, 't2').rowIds).toEqual(added.rowIds);
    expect(sheetOf(again, 't2').data?.[2]?.[1]).toMatchObject({
      v: 'new tab',
    });
  });

  it('deleting a tab removes it from the store', async () => {
    const { a } = await makeBoundPair();
    a.edit(addTab('t2'));
    a.edit(addTab('t3'));
    a.edit((d) => deleteSheet(d, 't2'));
    expect(a.events).toEqual([]);
    expect(await storedTabs(a)).toEqual([
      [TAB, 'Sheet1'],
      ['t3', 'Sheet3'],
    ]);
  });

  it('moving a tab left or right is a store tab move', async () => {
    const { a } = await makeBoundPair();
    a.edit(addTab('t2'));
    a.edit(addTab('t3'));
    a.edit(moveTab('t3', -1.5));
    expect(a.events).toEqual([]);
    expect((await storedTabs(a)).map(([id]) => id)).toEqual([TAB, 't3', 't2']);
    a.edit(moveTab(TAB, 1.5));
    expect((await storedTabs(a)).map(([id]) => id)).toEqual(['t3', TAB, 't2']);
    expect(a.events).toEqual([]);
  });

  it("a copied tab is a new store tab after its source, with the source's cells, formats and settings, its formulas on its own rows", async () => {
    const { a } = await makeBoundPair();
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
    a.edit(addTab('t2'));
    a.edit((d) => copySheet(d, TAB));
    expect(a.events).toEqual([]);
    const tabs = (await a.store.open()).tabs;
    expect(tabs.map((t) => t.props.name)).toEqual([
      'Sheet1',
      'Sheet1(Copy)',
      'Sheet2',
    ]);
    const copy = tabs[1].id;
    expect(a.ctx.currentSheetId).toBe(copy);
    const source = sheetOf(a, TAB);
    const copied = sheetOf(a, copy);
    expect(copied.rowIds).toHaveLength(source.rowIds!.length);
    expect(copied.rowIds!.filter((id) => source.rowIds!.includes(id))).toEqual(
      [],
    );
    const stored = await cellsOf(a, copy);
    const formula = stored.find((cell) => cell.content?.fx);
    expect(formula).toMatchObject({
      row: copied.rowIds![1],
      col: copied.colIds![0],
      result: { v: 2 },
      format: { bl: 1 },
    });
    expect(formula!.content!.fx!.refs[0]).toMatchObject({
      r: copied.rowIds![0],
    });
    const again = await reopened(a);
    const reread = sheetOf(again, copy);
    expect(reread.data?.[1]?.[0]).toMatchObject({ f: '=A1+1', v: 2, bl: 1 });
    expect(reread.frozen).toEqual(source.frozen);
  });

  it('hiding and showing the shown tab is a tab setting, and switching tabs sends nothing', async () => {
    const { a } = await makeBoundPair();
    a.edit(addTab('t2'));
    a.edit(select(3, 1));
    const steps = a.ctx.storeHistory?.undo ?? 0;
    a.edit(show('t2'));
    a.edit(select(0, 0));
    a.edit(show(TAB));
    expect(a.events).toEqual([]);
    expect(a.ctx.storeHistory?.undo ?? 0).toBe(steps);
    a.edit((d) => hideSheet(d, TAB));
    expect(a.ctx.currentSheetId).toBe('t2');
    expect((await a.store.open()).tabs[0].props.hidden).toBe(1);
    a.edit((d) => showSheet(d, TAB));
    expect((await a.store.open()).tabs[0].props.hidden).toBeUndefined();
    expect(a.events).toEqual([]);
  });
});
