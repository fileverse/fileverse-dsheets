import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import { sortSelection } from '../sheet-engine/core/modules/sort';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  makeRelayedPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

const sortRows = (lo: number, hi: number, cols: number) => (d: Context) => {
  d.luckysheet_select_save = [
    {
      row: [lo, hi],
      column: [0, cols - 1],
      row_focus: lo,
      column_focus: 0,
    } as never,
  ];
  sortSelection(d, false, 0);
};

const deleteRow = (r: number) => (d: Context) =>
  deleteRowCol(d, { type: 'row', start: r, end: r, id: TAB } as never);

const sheetOf = (engine: BoundEngine) =>
  engine.ctx.luckysheetfile.find((s) => s.id === TAB)!;

/** Column `c` by row ID: each cell's formula text, or its value. */
function byId(engine: BoundEngine, c: number): Record<string, string> {
  const sheet = sheetOf(engine);
  const out: Record<string, string> = {};
  sheet.rowIds!.forEach((id, i) => {
    const cell = sheet.data![i][c] as { f?: string; v?: unknown } | null;
    if (cell?.f || cell?.v != null) out[id] = String(cell.f ?? cell.v);
  });
  return out;
}

/** The value shown in column `c` of the row with ID `row`. */
function valueAt(engine: BoundEngine, row: string, c: number): unknown {
  const sheet = sheetOf(engine);
  const at = sheet.rowIds!.indexOf(row);
  return (sheet.data![at][c] as { v?: unknown } | null)?.v;
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

/** A1:A6 = 1..6, C1 = A6*10, D1 = C1+1, both engines up to date. */
async function sixRows() {
  const pair = await makeRelayedPair(10, 5);
  const { a, b, toA, toB, sync } = pair;
  [1, 2, 3, 4, 5, 6].forEach((v, r) => a.edit(set(r, 0, String(v))));
  a.edit(set(0, 2, '=A6*10'));
  a.edit(set(0, 3, '=C1+1'));
  sync();
  toA.all();
  toB.all();
  await a.binding.idle();
  await b.binding.idle();
  return pair;
}

describe("a collaborator's rows that reach this client in one update", () => {
  it('a whole-row sort and a row delete keep each formula on its own row', async () => {
    const { a, b, toA, toB } = await sixRows();
    b.edit(sortRows(0, 3, 5));
    b.edit(deleteRow(4));
    await b.binding.idle();
    toA.together(toA.pending());
    await a.binding.idle();
    toB.all();
    await b.binding.idle();
    const store = await reopened(a);
    expect(byId(a, 3)).toEqual(byId(store, 3));
    expect(byId(a, 2)).toEqual(byId(store, 2));
    expect(byId(b, 3)).toEqual(byId(store, 3));
    expect(await a.binding.selfCheck()).toBe(0);
    expect(
      [...a.events, ...b.events].filter((e) => e.type !== 'self-check'),
    ).toEqual([]);
  });

  it('a whole-row sort and a row delete do not write a wrong total to the store', async () => {
    const { a, b, toA, toB } = await sixRows();
    a.edit(set(9, 4, '=SUM(D1:D9)'));
    toB.all();
    await b.binding.idle();
    expect(valueAt(a, 'r9', 4)).toBe(61);
    b.edit(sortRows(0, 3, 5));
    b.edit(deleteRow(4));
    await b.binding.idle();
    toA.together(toA.pending());
    await a.binding.idle();
    expect(valueAt(a, 'r9', 4)).toBe(61);
    a.binding.flushRepairs();
    await a.binding.idle();
    toB.all();
    await b.binding.idle();
    expect(valueAt(await reopened(a), 'r9', 4)).toBe(61);
    expect(valueAt(b, 'r9', 4)).toBe(61);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('a row delete and a row inserted above it keep each formula on its own row', async () => {
    const { a, b, toA, toB, sync } = await makeRelayedPair(10, 5);
    [1, 2, 3, 4, 5, 6, 7, 8].forEach((v, r) => a.edit(set(r, 0, String(v))));
    a.edit(set(2, 2, '=A8*10'));
    a.edit(set(2, 3, '=C3+1'));
    sync();
    toA.all();
    toB.all();
    await a.binding.idle();
    await b.binding.idle();
    b.edit(deleteRow(5));
    b.edit((d) =>
      insertRowCol(d, {
        type: 'row',
        index: 0,
        count: 1,
        direction: 'lefttop',
        id: TAB,
      } as never),
    );
    await b.binding.idle();
    toA.together(toA.pending());
    await a.binding.idle();
    const store = await reopened(b);
    expect(byId(a, 3)).toEqual(byId(store, 3));
    expect(byId(a, 2)).toEqual(byId(store, 2));
    expect(await a.binding.selfCheck()).toBe(0);
    expect(
      [...a.events, ...b.events].filter((e) => e.type !== 'self-check'),
    ).toEqual([]);
  });

  it('two row deletes that are not next to each other keep each formula on its own row', async () => {
    const { a, b, toA, toB, sync } = await makeRelayedPair(10, 5);
    [1, 2, 3, 4, 5, 6, 7, 8].forEach((v, r) => a.edit(set(r, 0, String(v))));
    a.edit(set(2, 2, '=A8*10'));
    a.edit(set(2, 3, '=C3+1'));
    a.edit(set(6, 2, '=A8*100'));
    a.edit(set(6, 3, '=C7+1'));
    sync();
    toA.all();
    toB.all();
    await a.binding.idle();
    await b.binding.idle();
    b.edit(deleteRow(4));
    b.edit(deleteRow(0));
    await b.binding.idle();
    toA.together(toA.pending());
    await a.binding.idle();
    const store = await reopened(b);
    expect(byId(a, 3)).toEqual(byId(store, 3));
    expect(byId(a, 2)).toEqual(byId(store, 2));
    expect(await a.binding.selfCheck()).toBe(0);
    expect(
      [...a.events, ...b.events].filter((e) => e.type !== 'self-check'),
    ).toEqual([]);
  });
});
