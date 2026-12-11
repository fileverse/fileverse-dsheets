import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import { handleBold } from '../sheet-engine/core/modules/toolbar';
import type { Context } from '../sheet-engine/core/context';
import type { TabChunk } from '../sheet-store';
import { IdPool } from './id-pool';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  gridOf,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const stubInput = { innerText: '' } as never;

const insert =
  (
    type: 'row' | 'column',
    index: number,
    direction: 'lefttop' | 'rightbottom' = 'rightbottom',
    count = 1,
  ) =>
  (d: Context) =>
    insertRowCol(d, { type, index, count, direction, id: TAB } as never);

const remove =
  (type: 'row' | 'column', start: number, end = start) =>
  (d: Context) =>
    deleteRowCol(d, { type, start, end, id: TAB } as never);

async function chunksOf(engine: BoundEngine): Promise<TabChunk[]> {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(TAB, (chunk) => chunks.push(chunk));
  return chunks;
}

async function storeOrder(engine: BoundEngine) {
  const first = (await chunksOf(engine)).find((c) => c.first)!;
  return { rows: first.rows, cols: first.cols };
}

async function storeCell(engine: BoundEngine, row: string, col: string) {
  const cells = (await chunksOf(engine)).flatMap((c) => c.cells);
  return cells.find((c) => c.row === row && c.col === col) ?? null;
}

const sheetOf = (engine: BoundEngine) => engine.ctx.luckysheetfile[0];

const lastLocal = (engine: BoundEngine) =>
  engine.batches.filter((b) => b.origin === 'local').at(-1)!;

/** A second engine opened on a copy of the first one's document: the store rendered from scratch. */
async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

describe('row and column IDs', () => {
  it('engine sheets carry the store row and column IDs', async () => {
    const { a } = await makeBoundPair(3, 2);
    expect(sheetOf(a).rowIds).toEqual(['r0', 'r1', 'r2']);
    expect(sheetOf(a).colIds).toEqual(['c0', 'c1']);
  });

  it('a pool gives the same IDs each time it is rewound', () => {
    const pool = new IdPool();
    const first = pool.take('rows', 2);
    const col = pool.take('cols', 1);
    pool.rewind();
    expect(pool.take('rows', 2)).toEqual(first);
    expect(pool.take('cols', 1)).toEqual(col);
    const more = pool.take('rows', 1)[0];
    expect(first).not.toContain(more);
  });

  it('an inserted row is one store insert after the row above it', async () => {
    const { a } = await makeBoundPair();
    a.edit(insert('row', 1));
    const ids = sheetOf(a).rowIds!;
    expect(ids).toHaveLength(11);
    expect(ids.slice(0, 2)).toEqual(['r0', 'r1']);
    expect(ids.slice(3)).toEqual([
      'r2',
      'r3',
      'r4',
      'r5',
      'r6',
      'r7',
      'r8',
      'r9',
    ]);
    expect((await storeOrder(a)).rows).toEqual(ids);
    expect(lastLocal(a).history.undo).toBe(1);
    expect(a.events).toEqual([]);
  });

  it('an inserted column before the first one is a store insert at the start', async () => {
    const { a } = await makeBoundPair();
    a.edit(insert('column', 0, 'lefttop', 2));
    const ids = sheetOf(a).colIds!;
    expect(ids.slice(2)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4']);
    expect((await storeOrder(a)).cols).toEqual(ids);
    expect(a.events).toEqual([]);
  });

  it('deleted rows are one store delete', async () => {
    const { a } = await makeBoundPair();
    a.edit(remove('row', 2, 3));
    expect(sheetOf(a).rowIds).toEqual([
      'r0',
      'r1',
      'r4',
      'r5',
      'r6',
      'r7',
      'r8',
      'r9',
    ]);
    expect((await storeOrder(a)).rows).toEqual(sheetOf(a).rowIds);
    expect(lastLocal(a).history.undo).toBe(1);
    expect(a.events).toEqual([]);
  });

  it('a value typed into an inserted row is stored on its new row ID', async () => {
    const { a } = await makeBoundPair();
    a.edit(insert('row', 1));
    a.edit((d) => updateCell(d, 2, 0, null, 'new row'));
    const id = sheetOf(a).rowIds![2];
    expect(await storeCell(a, id, 'c0')).toMatchObject({
      content: { v: 'new row' },
    });
    expect(await storeCell(a, 'r2', 'c0')).toBeNull();
  });

  it('values below an inserted row stay on their row IDs', async () => {
    const { a } = await makeBoundPair();
    a.edit((d) => updateCell(d, 4, 1, null, 'kept'));
    a.edit(insert('row', 0, 'lefttop', 3));
    expect(lastLocal(a).maps.filter((m) => m.type === 'cells')).toEqual([]);
    expect(await storeCell(a, 'r4', 'c1')).toMatchObject({
      content: { v: 'kept' },
    });
  });

  it('an insert above a formula changes no stored formula', async () => {
    const { a } = await makeBoundPair();
    for (let r = 0; r < 4; r += 1)
      a.edit((d) => updateCell(d, r, 0, null, `${r + 1}`));
    a.edit((d) => updateCell(d, 5, 0, null, '=SUM(A1:A4)'));
    a.edit(insert('row', 0, 'lefttop'));
    expect(sheetOf(a).data![6][0]).toMatchObject({ f: '=SUM(A2:A5)', v: 10 });
    const cells = lastLocal(a).maps.filter((m) => m.type === 'cells');
    expect(cells.flatMap((m) => Object.keys(m.set))).not.toContain('r5:c0');
    expect(a.events).toEqual([]);
  });

  it('a deleted first row of a summed range shows the same formula as the store repairs it', async () => {
    const { a } = await makeBoundPair();
    for (let r = 0; r < 4; r += 1)
      a.edit((d) => updateCell(d, r, 0, null, `${r + 1}`));
    a.edit((d) => updateCell(d, 5, 0, null, '=SUM(A1:A4)'));
    a.edit(remove('row', 0));
    expect(sheetOf(a).data![4][0]).toMatchObject({ f: '=SUM(A1:A3)' });
    const fresh = await reopened(a);
    expect(sheetOf(fresh).data![4][0]).toMatchObject({ f: '=SUM(A1:A3)' });
  });

  it('a row inserted inside a bold range sends no range change and reopens the same', async () => {
    const { a } = await makeBoundPair();
    a.edit((d) => {
      d.luckysheet_select_save = [
        { row: [0, 3], column: [0, 1], row_focus: 0, column_focus: 0 } as never,
      ];
      handleBold(d, stubInput);
    });
    a.edit(insert('row', 1));
    expect(lastLocal(a).maps.filter((m) => m.type === 'ranges')).toEqual([]);
    expect(gridOf(await reopened(a))).toEqual(gridOf(a));
  });

  it('a grid that grows without IDs gets new rows at the end', async () => {
    const { a } = await makeBoundPair();
    a.edit((d) => {
      const sheet = d.luckysheetfile[0];
      sheet.data!.push([{ v: 'tail', m: 'tail' }, null, null, null, null]);
    });
    const ids = sheetOf(a).rowIds!;
    expect(ids).toHaveLength(11);
    expect((await storeOrder(a)).rows).toEqual(ids);
    expect(await storeCell(a, ids[10], 'c0')).toMatchObject({
      content: { v: 'tail' },
    });
  });

  it('a formula changed in the same recipe that grows the grid is still sent', async () => {
    const { a } = await makeBoundPair();
    a.edit((d) => updateCell(d, 5, 0, null, '=A1*2'));
    a.edit((d) => {
      d.luckysheetfile[0].data!.push([null, null, null, null, null]);
      updateCell(d, 5, 0, null, '=A2*3');
    });
    expect(await storeCell(a, 'r5', 'c0')).toMatchObject({
      content: { fx: { refs: [{ t: 'cell', r: 'r1', c: 'c0' }] } },
    });
  });

  it('rows reordered as one block are a store move', async () => {
    const { a } = await makeBoundPair();
    a.edit((d) => {
      const sheet = d.luckysheetfile[0];
      const ids = [...sheet.rowIds!];
      const data = [...sheet.data!];
      sheet.rowIds = [ids[2], ids[3], ids[0], ids[1], ...ids.slice(4)];
      sheet.data = [data[2], data[3], data[0], data[1], ...data.slice(4)];
    });
    const local = lastLocal(a);
    expect(local.orders).toHaveLength(1);
    expect((await storeOrder(a)).rows).toEqual(sheetOf(a).rowIds);
  });

  it('rows shuffled in no single block are a store sort of the span', async () => {
    const { a } = await makeBoundPair();
    a.edit((d) => {
      const sheet = d.luckysheetfile[0];
      const ids = [...sheet.rowIds!];
      const data = [...sheet.data!];
      const order = [3, 1, 4, 0, 2];
      sheet.rowIds = [...order.map((i) => ids[i]), ...ids.slice(5)];
      sheet.data = [...order.map((i) => data[i]), ...data.slice(5)];
    });
    expect((await storeOrder(a)).rows).toEqual(sheetOf(a).rowIds);
    expect(a.events).toEqual([]);
  });
});
