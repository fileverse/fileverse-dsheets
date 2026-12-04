import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hideRowOrColumn, setRowHeight } from '../sheet-engine/core/api/rowcol';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { insertImage } from '../sheet-engine/core/modules/image';
import { mergeCells } from '../sheet-engine/core/modules/merge';
import { addDefinedName } from '../sheet-engine/core/modules/namedRanges';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
import { addSheet, changeSheet } from '../sheet-engine/core/modules/sheet';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  cellOf,
  gridOf,
  makeBoundPair,
  makeRelayedPair,
  type BoundEngine,
} from './testing/bound-engines';

const g = globalThis as { window?: unknown };
const hadWindow = 'window' in g;

beforeAll(() => {
  loadEngineLocale();
  if (!hadWindow) g.window = { navigator: { userAgent: 'test agent' } };
});

afterAll(() => {
  if (!hadWindow) delete g.window;
});

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

const insertRow = (index: number) => (d: Context) =>
  insertRowCol(d, {
    type: 'row',
    index,
    count: 1,
    direction: 'lefttop',
    id: TAB,
  } as never);

const failures = (engine: BoundEngine) =>
  engine.events.filter((e) => e.type === 'apply-failed');

type Apply = (recipe: (d: Context) => void, record?: boolean) => void;

/** The engine throws on the next recipe the binding applies, as an engine bug would. */
function failApply(engine: BoundEngine) {
  const binding = engine.binding as unknown as { apply: Apply };
  const apply = binding.apply;
  let failed = false;
  binding.apply = (recipe, record) => {
    if (!failed) {
      failed = true;
      throw new Error('engine failure');
    }
    apply(recipe, record);
  };
}

const addName =
  (name: string, row: [number, number], column: [number, number]) =>
  (d: Context) => {
    const result = addDefinedName(d, {
      name,
      sheetId: TAB,
      range: { row, column },
    });
    if (!result.ok) throw new Error(result.error);
  };

describe('a data blocks listener that throws', () => {
  it("does not stop a collaborator's change from being applied and recalculated", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(set(0, 0, '2'));
    a.edit(set(4, 0, '=A1*10'));
    sync();
    await b.binding.idle();
    let heard = 0;
    b.binding.onDataBlocks(() => {
      heard += 1;
      throw new Error('listener failed');
    });
    a.edit(insertRow(0));
    a.edit(set(1, 0, '3'));
    expect(() => sync()).not.toThrow();
    await b.binding.idle();
    expect(heard).toBeGreaterThan(0);
    expect(failures(b)).toEqual([]);
    expect(cellOf(b, 5, 0)).toMatchObject({ f: '=A2*10', v: 30 });
    expect(gridOf(b)).toEqual(gridOf(a));
  });
});

describe('a failed batch that changes no live tab', () => {
  it("a collaborator's new defined name the engine fails to take is drawn from the store", async () => {
    const { a, b, toB } = await makeRelayedPair();
    a.edit(set(0, 0, '1'));
    a.edit(set(1, 0, '2'));
    toB.all();
    await b.binding.idle();
    a.edit(addName('Rate', [0, 1], [0, 0]));
    failApply(b);
    b.expectFailures(1);
    toB.all();
    await b.binding.idle();
    expect(failures(b)).toEqual([
      { type: 'apply-failed', tabs: [TAB], error: 'Error' },
    ]);
    expect(b.ctx.definedNames.map((n) => n.name)).toEqual(['Rate']);
    b.edit(set(0, 2, '=SUM(Rate)'));
    await b.binding.idle();
    expect(cellOf(b, 0, 2)).toMatchObject({ v: 3 });
    expect(await b.binding.selfCheck()).toBe(0);
  });
});

const applyOf = (engine: BoundEngine) =>
  (engine.binding as unknown as { apply: Apply }).apply;

/** As the Workbook's init effect does on mount: the shown sheet's config becomes the context's. */
const initConfig = (engine: BoundEngine) =>
  applyOf(engine)((d) => {
    d.config = (d.luckysheetfile[0].config ?? {}) as never;
  });

/** The row-resize drag: changes the context's config and writes it whole into the sheet. */
const dragRowHeight = (r: number, h: number) => (d: Context) => {
  const config = d.config;
  if (config.rowlen == null) config.rowlen = {};
  if (config.customHeight == null) config.customHeight = {};
  config.customHeight[r] = 1;
  config.rowlen[r] = h;
  d.config = config;
  d.luckysheetfile[0].config = d.config;
};

type Config = Record<string, Record<string, unknown> | undefined>;

const configOf = (engine: BoundEngine, tab = TAB) =>
  (engine.ctx.luckysheetfile.find((s) => s.id === tab)?.config ?? {}) as Config;

const merge =
  (row: [number, number], column: [number, number]) => (d: Context) =>
    mergeCells(d, TAB, [{ row, column }] as never, 'merge-all');

const mergesOf = (engine: BoundEngine, tab = TAB) =>
  Object.keys(configOf(engine, tab).merge ?? {});

/** The engine reports its next recipe failed where the Workbook ran it, as an engine bug would. */
function failRecipe(engine: BoundEngine) {
  const binding = engine.binding as unknown as { apply: Apply };
  const apply = binding.apply;
  let failed = false;
  binding.apply = (recipe, record) => {
    if (!failed) {
      failed = true;
      engine.binding.recipeFailed(new Error('engine failure'));
      return;
    }
    apply(recipe, record);
  };
}

const macrotask = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the tab on screen after a redraw', () => {
  it('after a remount, the next row-resize drag keeps a height set before it', async () => {
    const { a, b, sync } = await makeBoundPair();
    initConfig(a);
    initConfig(b);
    const loaded = a.ctx;
    a.edit(dragRowHeight(3, 40));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    a.unmount();
    a.remount(loaded);
    await a.binding.idle();
    expect(a.ctx.config.rowlen?.[3]).toBe(40);
    a.edit(dragRowHeight(7, 50));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    expect(configOf(b).rowlen).toEqual({ 3: 40, 7: 50 });
    expect(configOf(a).rowlen).toEqual({ 3: 40, 7: 50 });
  });

  it('after a remount, a tab switch keeps the heights and merges made since the first load', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    a.edit((d) => {
      d.currentSheetId = TAB;
    });
    a.edit((d) => setRowHeight(d, { 0: 30 }, {}, true));
    a.edit(merge([6, 7], [3, 4]));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    initConfig(a);
    initConfig(b);
    const loaded = a.ctx;
    a.edit((d) => setRowHeight(d, { 3: 40 }, {}, true));
    b.edit(merge([1, 2], [1, 2]));
    b.edit((d) => setRowHeight(d, { 5: 60 }, {}, true));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    a.unmount();
    a.remount(loaded);
    await a.binding.idle();
    a.edit((d) => changeSheet(d, 't2'));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    expect(configOf(b).rowlen).toMatchObject({ 0: 30, 3: 40, 5: 60 });
    expect(mergesOf(b)).toHaveLength(2);
    expect(configOf(a).rowlen).toMatchObject({ 0: 30, 3: 40, 5: 60 });
    expect(mergesOf(a)).toHaveLength(2);
  });

  it("after a redraw for a failed recipe, a row-resize drag keeps a collaborator's merge and height", async () => {
    const { a, b, sync } = await makeBoundPair();
    initConfig(a);
    initConfig(b);
    b.edit(merge([1, 2], [1, 2]));
    b.edit((d) => setRowHeight(d, { 5: 60 }, {}, true));
    failRecipe(a);
    a.expectFailures(1);
    sync();
    await macrotask();
    await a.binding.idle();
    expect(Object.keys(a.ctx.config.merge ?? {})).toHaveLength(1);
    a.edit(dragRowHeight(7, 50));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    expect(mergesOf(b)).toHaveLength(1);
    expect(configOf(b).rowlen).toMatchObject({ 5: 60, 7: 50 });
  });

  it("after a redraw for a failed recipe, hiding a row keeps a collaborator's merge and height", async () => {
    const { a, b, sync } = await makeBoundPair();
    initConfig(a);
    initConfig(b);
    b.edit(merge([1, 2], [1, 2]));
    b.edit((d) => setRowHeight(d, { 5: 60 }, {}, true));
    failRecipe(a);
    a.expectFailures(1);
    sync();
    await macrotask();
    await a.binding.idle();
    a.edit((d) => hideRowOrColumn(d, ['8'], 'row'));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    expect(configOf(b).rowlen).toMatchObject({ 5: 60 });
    expect(mergesOf(b)).toHaveLength(1);
    expect(Object.keys(configOf(b).rowhidden ?? {})).toEqual(['8']);
  });

  it('after a remount, the undo button, the row metrics and the images follow the store', async () => {
    const { a } = await makeBoundPair();
    initConfig(a);
    const loaded = a.ctx;
    a.edit((d) => setRowHeight(d, { 3: 40 }, {}, true));
    a.edit((d) => {
      d.luckysheet_select_save = [
        { row: [0, 0], column: [0, 0], row_focus: 0, column_focus: 0 } as never,
      ];
      insertImage(d, {
        src: 'https://example.com/a.png',
        width: 200,
        height: 100,
      } as HTMLImageElement);
    });
    await a.binding.idle();
    const history = a.ctx.storeHistory;
    expect(history?.undo).toBeGreaterThan(0);
    a.unmount();
    a.remount(loaded);
    await a.binding.idle();
    expect(a.ctx.storeHistory).toEqual(history);
    const rows = a.ctx.visibledatarow;
    expect(rows[3] - rows[2]).toBe(41);
    expect(rows[4] - rows[3]).toBe(a.ctx.defaultrowlen + 1);
    expect((a.ctx.insertedImgs ?? []).map((img) => img.src)).toEqual([
      'https://example.com/a.png',
    ]);
    expect(a.ctx.insertedImgs).toBe(a.ctx.luckysheetfile[0].images);
  });
});

describe('the same mounted Workbook connecting again', () => {
  const shown = (engine: BoundEngine, r: number, c: number) =>
    engine.ctx.luckysheetfile[0].data?.[r]?.[c]?.v ?? null;
  const sent = (engine: BoundEngine) =>
    engine.batches.filter((batch) => batch.origin === 'local').length;

  it('sends an edit held across it, and draws nothing again', async () => {
    const { a, b, toA } = await makeRelayedPair();
    const before = sent(b);
    const reads = vi.spyOn(b.store, 'readTab');
    const send = b.hold(set(4, 4, 'held across'));
    b.reconnect();
    send();
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    expect(sent(b) - before).toBe(1);
    expect(shown(a, 4, 4)).toBe('held across');
    expect(shown(b, 4, 4)).toBe('held across');
    expect(reads).not.toHaveBeenCalled();
    expect(await b.binding.selfCheck()).toBe(0);
  });

  it("applies a collaborator's change that arrived while it was disconnected", async () => {
    const { a, b, toB } = await makeRelayedPair();
    a.edit(set(1, 1, 'while away'));
    const reads = vi.spyOn(b.store, 'readTab');
    b.unmount();
    toB.all();
    await macrotask();
    expect(shown(b, 1, 1)).toBeNull();
    b.reconnect();
    await b.binding.idle();
    expect(shown(b, 1, 1)).toBe('while away');
    expect(reads).not.toHaveBeenCalled();
    expect(await b.binding.selfCheck()).toBe(0);
  });

  it("shows what a collaborator's change read from the store while it was disconnected", async () => {
    const { a, b, toB } = await makeRelayedPair();
    a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    a.edit((d) => {
      d.currentSheetId = TAB;
    });
    toB.next();
    b.unmount();
    await macrotask();
    toB.all();
    b.reconnect();
    await b.binding.idle();
    expect(b.ctx.luckysheetfile.map((s) => s.id)).toEqual([TAB, 't2']);
    expect(await b.binding.selfCheck()).toBe(0);
  });

  it('a new Workbook still draws every tab again and drops the old slots', async () => {
    const { a, b, toA } = await makeRelayedPair();
    const before = sent(b);
    b.hold(set(4, 4, 'never sent'));
    const reads = vi.spyOn(b.store, 'readTab');
    b.unmount();
    b.remount(b.ctx);
    await b.binding.idle();
    expect(reads).toHaveBeenCalled();
    b.edit(set(2, 2, 'after'));
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    expect(sent(b) - before).toBe(1);
    expect(shown(a, 2, 2)).toBe('after');
    expect(shown(a, 4, 4)).toBeNull();
  });
});
