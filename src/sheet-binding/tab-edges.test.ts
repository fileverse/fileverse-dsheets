import * as Y from 'yjs';
import sortBy from 'lodash/sortBy';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  addSheet,
  changeSheet,
  deleteSheet,
} from '../sheet-engine/core/modules/sheet';
import { copySheet } from '../sheet-engine/core/api/sheet';
import { setSheetOrder } from '../sheet-engine/core/api/workbook';
import { mergeCells } from '../sheet-engine/core/modules/merge';
import {
  handleBold,
  handleClearFormat,
} from '../sheet-engine/core/modules/toolbar';
import { clearFilter, createFilter } from '../sheet-engine/core/modules/filter';
import type { Context } from '../sheet-engine/core/context';
import type { TabChunk } from '../sheet-store';
import { loadEngineLocale, runRecipe } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const addTab = (id: string) => (d: Context) =>
  addSheet(d, { generateSheetId: () => id } as never);

const show = (tab: string) => (d: Context) => changeSheet(d, tab);

const onTab = (tab: string, recipe: (d: Context) => void) => (d: Context) => {
  const shown = d.currentSheetId;
  d.currentSheetId = tab;
  recipe(d);
  d.currentSheetId = shown;
};

const moveTab = (tab: string, delta: number) => (d: Context) => {
  let at = -1;
  sortBy(d.luckysheetfile, ['order']).forEach((sheet, i) => {
    sheet.order = i;
    if (sheet.id === tab) at = i;
  });
  setSheetOrder(d, { [tab]: at + delta });
};

const select =
  (row: [number, number], column: [number, number]) => (d: Context) => {
    d.luckysheet_select_save = [
      { row, column, row_focus: row[0], column_focus: column[0] } as never,
    ];
  };

const merge = (type: string) => (d: Context) =>
  mergeCells(
    d,
    d.currentSheetId,
    [{ row: [0, 1], column: [0, 1] }] as never,
    type,
  );

const bold = (d: Context) => {
  select([2, 3], [0, 1])(d);
  handleBold(d, { innerText: '' } as never);
};

const clearFormat = (d: Context) => {
  select([2, 3], [0, 1])(d);
  handleClearFormat(d);
};

const filter = (d: Context) => {
  select([4, 6], [0, 1])(d);
  createFilter(d);
};

const tabsOf = (engine: BoundEngine) =>
  engine.ctx.luckysheetfile.map((s) => [s.id, s.name, s.order]);

const sheetOf = (engine: BoundEngine, tab: string) =>
  engine.ctx.luckysheetfile.find((s) => s.id === tab);

const a1 = (engine: BoundEngine) => sheetOf(engine, TAB)!.data?.[0]?.[0];

const storedIds = async (engine: BoundEngine) =>
  (await engine.store.open()).tabs.map((t) => t.id);

/** The merges, range entries and tab values the store keeps for a tab. */
async function storedBooks(engine: BoundEngine, tab: string) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(tab, (chunk) => chunks.push(chunk));
  const first = chunks.find((chunk) => chunk.first)!;
  return {
    merges: Object.keys(first.merges ?? {}).length,
    ranges: Object.keys(first.ranges ?? {}).length,
    filter: first.props?.filterRange ?? null,
  };
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

/** Runs the last recorded update again as React does when it rebases, after `under`, with `after` on top. */
function rebase(
  engine: BoundEngine,
  base: Context,
  under: Array<(draft: Context) => void>,
  after: Array<(draft: Context) => void>,
) {
  const { updater } = engine.lastRecorded!;
  let ctx = base;
  for (const recipe of under) ctx = runRecipe(ctx, recipe).ctx;
  ctx = updater(ctx);
  for (const recipe of after) ctx = runRecipe(ctx, recipe).ctx;
  engine.ctx = ctx;
}

describe('tab edges', () => {
  it('deleting a tab that has formulas of its own, named by a formula on another tab, leaves both engines agreeing', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    a.edit(onTab('t2', (d) => updateCell(d, 0, 0, null, '1')));
    a.edit(onTab('t2', (d) => updateCell(d, 1, 0, null, '=A1+1')));
    a.edit((d) => updateCell(d, 0, 0, null, '=Sheet2!A2'));
    sync();
    await b.binding.idle();
    expect(a1(b)).toMatchObject({ v: 2 });
    a.edit((d) => deleteSheet(d, 't2'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect([...a.events, ...b.events]).toEqual([]);
    expect(a1(a)).toMatchObject({ f: '=#REF!' });
    expect(a1(b)).toMatchObject({ f: '=#REF!', v: a1(a)!.v });
  });

  it('on a tab added here, a merge, a bold range and a filter each removed again leave none in the store or in a reopened sheet', async () => {
    const { a } = await makeBoundPair();
    a.edit(addTab('t2'));
    a.edit(show('t2'));
    a.edit(merge('merge-all'));
    a.edit(bold);
    a.edit(filter);
    expect(await storedBooks(a, 't2')).toMatchObject({ merges: 1 });
    expect((await storedBooks(a, 't2')).ranges).toBeGreaterThan(0);
    expect((await storedBooks(a, 't2')).filter).not.toBeNull();
    a.edit(merge('merge-cancel'));
    a.edit(clearFormat);
    a.edit(clearFilter);
    expect(a.events).toEqual([]);
    expect(await storedBooks(a, 't2')).toEqual({
      merges: 0,
      ranges: 0,
      filter: null,
    });
    const again = sheetOf(await reopened(a), 't2')!;
    expect(again.config?.merge ?? {}).toEqual({});
    expect(again.config?.cellFormatRanges ?? []).toEqual([]);
    expect(again.filter_select).toBeUndefined();
  });

  it("on a copy of a tab with a merge, a bold range and a filter, removing each leaves none in the store and the source's untouched", async () => {
    const { a } = await makeBoundPair();
    a.edit(merge('merge-all'));
    a.edit(bold);
    a.edit(filter);
    const source = await storedBooks(a, TAB);
    a.edit((d) => copySheet(d, TAB));
    const copy = a.ctx.currentSheetId;
    const copied = await storedBooks(a, copy);
    expect(copied).toMatchObject({
      merges: source.merges,
      ranges: source.ranges,
    });
    expect(copied.filter).not.toBeNull();
    a.edit(merge('merge-cancel'));
    a.edit(clearFormat);
    a.edit(clearFilter);
    expect(a.events).toEqual([]);
    expect(await storedBooks(a, copy)).toEqual({
      merges: 0,
      ranges: 0,
      filter: null,
    });
    expect(await storedBooks(a, TAB)).toEqual(source);
  });

  it('an add-tab recipe React runs again keeps the one tab it sent, the engine and the store agreeing', async () => {
    const { a, b, sync } = await makeBoundPair();
    let made = 0;
    const base = a.ctx;
    const from = a.applied.length;
    a.edit((d) =>
      addSheet(d, { generateSheetId: () => `t${(made += 1)}` } as never),
    );
    const echoes = a.applied.slice(from);
    rebase(a, base, [], echoes);
    await a.binding.idle();
    expect(tabsOf(a).map(([id]) => id)).toEqual(await storedIds(a));
    sync();
    await b.binding.idle();
    expect(tabsOf(b)).toEqual(tabsOf(a));
  });

  it("an add-tab recipe React runs again over a collaborator's new tab keeps both tabs, the engine and the store agreeing", async () => {
    const { a, b, sync } = await makeBoundPair();
    b.edit(addTab('tb'));
    const base = a.ctx;
    let from = a.applied.length;
    a.edit(addTab('ta'));
    await a.binding.idle();
    const echoes = a.applied.slice(from);
    from = a.applied.length;
    sync();
    await a.binding.idle();
    const under = a.applied.slice(from);
    rebase(a, base, under, echoes);
    await a.binding.idle();
    expect(
      tabsOf(a)
        .map(([id]) => id)
        .sort(),
    ).toEqual([...(await storedIds(a))].sort());
    expect(tabsOf(a).map(([id]) => id)).toEqual(await storedIds(a));
    await b.binding.idle();
    sync();
    await b.binding.idle();
    expect(tabsOf(b)).toEqual(tabsOf(a));
  });

  it("a copy recipe React runs again over a collaborator's new tab keeps the copy with its cells, the engine and the store agreeing", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 0, 0, null, 'copied'));
    b.edit(addTab('tb'));
    const base = a.ctx;
    let from = a.applied.length;
    a.edit((d) => copySheet(d, TAB));
    const copy = a.ctx.currentSheetId;
    await a.binding.idle();
    const echoes = a.applied.slice(from);
    from = a.applied.length;
    sync();
    await a.binding.idle();
    const under = a.applied.slice(from);
    rebase(a, base, under, echoes);
    await a.binding.idle();
    expect(tabsOf(a).map(([id]) => id)).toEqual(await storedIds(a));
    expect(sheetOf(a, copy)?.data?.[0]?.[0]).toMatchObject({ v: 'copied' });
  });

  it("a tab added here and not sent yet stays after the tab it follows when a collaborator's tab move lands first", async () => {
    const { a, b, sync } = await makeBoundPair();
    b.edit(addTab('t2'));
    sync();
    await a.binding.idle();
    const send = b.hold(addTab('tb'));
    a.edit(moveTab('t2', -1.5));
    sync();
    await b.binding.idle();
    expect(tabsOf(b).map(([id]) => id)).toEqual(['t2', 'tb', TAB]);
    send();
    await b.binding.idle();
    sync();
    await a.binding.idle();
    expect(await storedIds(a)).toEqual(['t2', 'tb', TAB]);
    expect(tabsOf(a)).toEqual(tabsOf(b));
    expect([...a.events, ...b.events]).toEqual([]);
  });
});
