import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  clearFilter,
  createFilter,
  saveFilter,
} from '../sheet-engine/core/modules/filter';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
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

const sheetOf = (engine: BoundEngine) => engine.ctx.luckysheetfile[0];

async function storeValues(engine: BoundEngine) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(TAB, (chunk) => chunks.push(chunk));
  return chunks.find((c) => c.first)!.props ?? {};
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

const unknownPatches = (engine: BoundEngine) =>
  engine.events.filter((e) => e.type === 'unknown-patch');

/** A header in row 1 and values 1 to 4 in A2:A5, filtered on A1:B5. */
function filtered(a: BoundEngine) {
  a.edit((d) => updateCell(d, 0, 0, null, 'n'));
  a.edit((d) => updateCell(d, 0, 1, null, 'x'));
  [1, 2, 3, 4].forEach((v, i) =>
    a.edit((d) => updateCell(d, i + 1, 0, null, `${v}`)),
  );
  a.edit((d) => {
    d.luckysheet_select_save = [
      { row: [0, 4], column: [0, 1], row_focus: 0, column_focus: 0 } as never,
    ];
    createFilter(d);
  });
}

/** Hides rows 3 and 5 (values 2 and 4) by the filter on column A. */
const hideEven = (d: Context) =>
  saveFilter(d, true, { 2: 0, 4: 0 }, { value: 'cellValue' }, 0, 4, 0, 0, 1);

const RANGE = { kind: 'cells', r1: 'r0', r2: 'r4', c1: 'c0', c2: 'c1' };

describe('filters', () => {
  it('a filter made on this engine is the filter range in the store, shown on the other engine', async () => {
    const { a, b, sync } = await makeBoundPair();
    filtered(a);
    expect((await storeValues(a)).filterRange).toEqual(RANGE);
    expect(unknownPatches(a)).toEqual([]);
    sync();
    await b.binding.idle();
    expect(sheetOf(b).filter_select).toMatchObject({
      row: [0, 4],
      column: [0, 1],
    });
  });

  it('rows a filter hides are stored by row ID and hidden on the other engine', async () => {
    const { a, b, sync } = await makeBoundPair();
    filtered(a);
    a.edit(hideEven);
    expect((await storeValues(a)).filter).toMatchObject({
      c0: { hiddenRows: ['r2', 'r4'], optionstate: true },
    });
    expect(unknownPatches(a)).toEqual([]);
    sync();
    await b.binding.idle();
    expect(sheetOf(b).filter?.[0]).toMatchObject({
      rowhidden: { 2: 0, 4: 0 },
      cindex: 0,
      stc: 0,
      edc: 1,
    });
    expect(sheetOf(b).config?.rowhidden).toEqual({ 2: 0, 4: 0 });
  });

  it('clearing the filter removes it on the other engine', async () => {
    const { a, b, sync } = await makeBoundPair();
    filtered(a);
    a.edit(hideEven);
    sync();
    await b.binding.idle();
    expect(sheetOf(b).filter_select).toBeTruthy();
    a.edit(clearFilter);
    expect(await storeValues(a)).not.toHaveProperty('filterRange');
    sync();
    await b.binding.idle();
    expect(sheetOf(b).filter_select).toBeUndefined();
    expect(sheetOf(b).filter).toBeUndefined();
    expect(sheetOf(b).config?.rowhidden ?? {}).toEqual({});
  });

  it('moves down with its rows when a collaborator inserts a row above it', async () => {
    const { a, b, sync } = await makeBoundPair();
    filtered(a);
    a.edit(hideEven);
    sync();
    await b.binding.idle();
    const stored = await storeValues(b);
    b.edit((d) =>
      insertRowCol(d, {
        type: 'row',
        index: 0,
        count: 1,
        direction: 'lefttop',
        id: TAB,
      } as never),
    );
    sync();
    await a.binding.idle();
    expect(await storeValues(a)).toEqual(stored);
    for (const engine of [a, b]) {
      expect(sheetOf(engine).filter_select).toMatchObject({
        row: [1, 5],
        column: [0, 1],
      });
      expect(sheetOf(engine).filter?.[0]?.rowhidden).toEqual({ 3: 0, 5: 0 });
    }
  });

  it('agrees on hidden rows when one user clears the filter while another filters a second column', async () => {
    const { a, b, sync } = await makeBoundPair();
    filtered(a);
    a.edit(hideEven);
    sync();
    await b.binding.idle();
    a.edit(clearFilter);
    b.edit((d) =>
      saveFilter(d, true, { 1: 0 }, { value: 'cellValue' }, 0, 4, 1, 0, 1),
    );
    sync();
    await a.binding.idle();
    await b.binding.idle();
    const again = await reopened(a);
    const hidden = (engine: BoundEngine) =>
      sheetOf(engine).config?.rowhidden ?? {};
    expect(hidden(b)).toEqual(hidden(a));
    expect(hidden(again)).toEqual(hidden(a));
    expect(sheetOf(a).filter_select).toBeUndefined();
    expect(hidden(a)).toEqual({});
  });

  it('a reopened sheet keeps the filter and its hidden rows', async () => {
    const { a } = await makeBoundPair();
    filtered(a);
    a.edit(hideEven);
    const again = await reopened(a);
    expect(sheetOf(again).filter_select).toMatchObject({
      row: [0, 4],
      column: [0, 1],
    });
    expect(sheetOf(again).filter?.[0]?.rowhidden).toEqual({ 2: 0, 4: 0 });
    expect(sheetOf(again).config?.rowhidden).toEqual({ 2: 0, 4: 0 });
  });

  it('one undo shows the rows the filter hid again on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    filtered(a);
    a.edit(hideEven);
    sync();
    await b.binding.idle();
    a.binding.undo();
    await a.binding.idle();
    expect(sheetOf(a).filter?.[0]).toBeUndefined();
    expect(sheetOf(a).config?.rowhidden ?? {}).toEqual({});
    sync();
    await b.binding.idle();
    expect(sheetOf(b).filter?.[0]).toBeUndefined();
    expect(sheetOf(b).config?.rowhidden ?? {}).toEqual({});
    expect(sheetOf(b).filter_select).toMatchObject({ row: [0, 4] });
  });
});
