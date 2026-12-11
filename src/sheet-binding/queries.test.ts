import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import type { Context } from '../sheet-engine/core/context';
import type { LiveQueryData } from '../sheet-engine/core/types';
import { createSheetStore, type TabChunk } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import {
  ROOT,
  TAB,
  bindEngine,
  makeBoundPair,
  newSheetDocs,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const insertRow =
  (index: number, direction: 'lefttop' | 'rightbottom' = 'rightbottom') =>
  (d: Context) =>
    insertRowCol(d, {
      type: 'row',
      index,
      count: 1,
      direction,
      id: d.currentSheetId,
      templateSourceRows: [index],
    });

const deleteRow =
  (start: number, end = start) =>
  (d: Context) =>
    deleteRowCol(d, { type: 'row', start, end, id: d.currentSheetId } as never);

const coingecko = (r: number, c: number, price = 100): LiveQueryData => ({
  data: {
    row: r,
    column: c,
    name: 'COINGECKO',
    value: [{ usd: price }],
    id: `${r}_${c}`,
    function: '=COINGECKO("bitcoin")',
    subSheetId: TAB,
  },
  cellData: { f: '=COINGECKO("bitcoin")', v: price } as never,
});

const block = {
  formulaName: 'COINGECKO',
  formula: '=COINGECKO(A1)',
  row: 2,
  column: 1,
  rowRefrenced: [0],
  columnRefrenced: [0],
};

/** The Workbook API's updateSheetLiveQueryList. */
const register = (query: LiveQueryData) => (d: Context) => {
  const sheet = d.luckysheetfile[0];
  d.luckysheetfile[0] = {
    ...sheet,
    liveQueryList: { ...sheet.liveQueryList, [query.data.id]: query },
  };
};

/** The Workbook API's removeFromLiveQueryList. */
const unregister = (id: string) => (d: Context) => {
  const list = { ...d.luckysheetfile[0].liveQueryList };
  delete list[id];
  d.luckysheetfile[0] = { ...d.luckysheetfile[0], liveQueryList: list };
};

/** Each live query as `key: row,column price`. */
const queriesOf = (engine: BoundEngine) =>
  Object.entries(engine.ctx.luckysheetfile[0].liveQueryList ?? {})
    .map(
      ([key, { data }]) =>
        `${key}: ${data.row},${data.column} ${JSON.stringify(data.value)}`,
    )
    .sort();

async function storedOfKind(engine: BoundEngine, kind: string) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(TAB, (chunk) => chunks.push(chunk));
  return Object.values(chunks.find((chunk) => chunk.first)!.entries ?? {})
    .map((value) => value as Record<string, unknown>)
    .filter((value) => value.kind === kind);
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

describe('live queries', () => {
  it('a registered live query is stored by its cell IDs outside undo history, shows on the other engine and after a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    const history = a.ctx.storeHistory ?? { undo: 0, redo: 0 };
    a.edit(register(coingecko(2, 1)));
    await a.binding.idle();
    expect(a.batches.at(-1)!.history).toEqual(history);
    sync();
    await b.binding.idle();
    const expected = ['2_1: 2,1 [{"usd":100}]'];
    expect(queriesOf(a)).toEqual(expected);
    expect(queriesOf(b)).toEqual(expected);
    expect(b.ctx.luckysheetfile[0].liveQueryList!['2_1']).toEqual(
      coingecko(2, 1),
    );
    const stored = await storedOfKind(a, 'liveQuery');
    expect(stored).toEqual([expect.objectContaining({ row: 'r2', col: 'c1' })]);
    expect(stored[0].data).not.toHaveProperty('row');
    expect(queriesOf(await reopened(a))).toEqual(expected);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it("a refreshed price updates the query's entry, and a removed query goes from both engines and the store", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(register(coingecko(2, 1)));
    a.edit(register(coingecko(2, 1, 120)));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(queriesOf(b)).toEqual(['2_1: 2,1 [{"usd":120}]']);
    expect(await storedOfKind(a, 'liveQuery')).toHaveLength(1);
    b.edit(unregister('2_1'));
    await b.binding.idle();
    sync();
    await a.binding.idle();
    expect(queriesOf(a)).toEqual([]);
    expect(queriesOf(b)).toEqual([]);
    expect(await storedOfKind(a, 'liveQuery')).toEqual([]);
  });

  it('a refresh that brings the same price on a second editor writes nothing to the document', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(register(coingecko(2, 1, 120)));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    let updates = 0;
    const count = () => {
      updates += 1;
    };
    b.doc.on('update', count);
    b.edit(register(coingecko(2, 1, 120)));
    await b.binding.idle();
    b.doc.off('update', count);
    expect(updates).toBe(0);
    b.edit(register(coingecko(2, 1, 130)));
    await b.binding.idle();
    sync();
    await a.binding.idle();
    expect(queriesOf(a)).toEqual(['2_1: 2,1 [{"usd":130}]']);
  });

  it('a live query follows its row when a collaborator inserts a row above it, under its new key', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(register(coingecko(2, 1)));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    b.edit(insertRow(0, 'lefttop'));
    await b.binding.idle();
    sync();
    await a.binding.idle();
    for (const engine of [a, b]) {
      expect(queriesOf(engine)).toEqual(['3_1: 3,1 [{"usd":100}]']);
      expect(engine.ctx.luckysheetfile[0].liveQueryList!['3_1'].data.id).toBe(
        '3_1',
      );
    }
    expect(await storedOfKind(a, 'liveQuery')).toHaveLength(1);
  });

  it("a deleted row's live query goes from both engines, and undo brings it back", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(register(coingecko(2, 1)));
    a.edit(deleteRow(2));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(queriesOf(a)).toEqual([]);
    expect(queriesOf(b)).toEqual([]);
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(queriesOf(a)).toEqual(['2_1: 2,1 [{"usd":100}]']);
    expect(queriesOf(b)).toEqual(['2_1: 2,1 [{"usd":100}]']);
  });
});

describe('data blocks', () => {
  it('a registered data block is stored by IDs outside undo history and read on the other engine, at its new place after a collaborator inserts a row above both cells', async () => {
    const { a, b, sync } = await makeBoundPair();
    let heard = 0;
    const stop = b.binding.onDataBlocks(() => {
      heard += 1;
    });
    const history = a.ctx.storeHistory ?? { undo: 0, redo: 0 };
    a.binding.writeDataBlocks(TAB, { '2_1': block });
    await a.binding.idle();
    expect(a.batches.at(-1)!.history).toEqual(history);
    expect(a.binding.dataBlocks()).toEqual({ [TAB]: { '2_1': block } });
    sync();
    await b.binding.idle();
    expect(heard).toBe(1);
    expect(b.binding.dataBlocks()).toEqual({ [TAB]: { '2_1': block } });
    a.edit(insertRow(0, 'lefttop'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(heard).toBe(2);
    const moved = { ...block, row: 3, rowRefrenced: [1] };
    expect(a.binding.dataBlocks()).toEqual({ [TAB]: { '3_1': moved } });
    expect(b.binding.dataBlocks()).toEqual({ [TAB]: { '3_1': moved } });
    a.binding.writeDataBlocks(TAB, {
      '3_1': { ...moved, formula: '=COINGECKO(A2)' },
    });
    expect(await storedOfKind(a, 'dataBlock')).toHaveLength(1);
    stop();
  });

  it('a data block whose cell is deleted is not read; one whose referenced cell is deleted keeps its other references', async () => {
    const { a } = await makeBoundPair();
    a.binding.writeDataBlocks(TAB, {
      '2_1': { ...block, rowRefrenced: [0, 4], columnRefrenced: [0, 0] },
      '6_1': { ...block, row: 6 },
    });
    a.edit(deleteRow(0));
    a.edit(deleteRow(5));
    await a.binding.idle();
    expect(a.binding.dataBlocks()).toEqual({
      [TAB]: {
        '1_1': { ...block, row: 1, rowRefrenced: [3], columnRefrenced: [0] },
      },
    });
  });
});

describe("the editor's data blocks", () => {
  it('a sync stores blocks the store lacks or holds differently, writes nothing for blocks it holds, and never removes one', async () => {
    const { a } = await makeBoundPair();
    a.binding.syncDataBlocks({
      [TAB]: { '2_1': block },
      gone: { '0_0': block },
    });
    expect(await storedOfKind(a, 'dataBlock')).toHaveLength(1);
    const count = a.batches.length;
    a.binding.syncDataBlocks({ [TAB]: { '2_1': block } });
    a.binding.syncDataBlocks({});
    expect(a.batches.length).toBe(count);
    a.binding.syncDataBlocks({
      [TAB]: { '2_1': { ...block, formula: '=COINGECKO(A2)' } },
    });
    const stored = await storedOfKind(a, 'dataBlock');
    expect(stored).toHaveLength(1);
    expect(stored[0].formula).toBe('=COINGECKO(A2)');
  });
});

describe('migrated entries', () => {
  it("live queries and data blocks in the migration's shape load", async () => {
    const [doc] = newSheetDocs(10, 5, 1);
    const seed = createSheetStore(doc, ROOT, { getFingerprint: () => '' });
    seed.apply([
      {
        op: 'setEntry',
        tab: TAB,
        type: 'entries',
        id: 'v1lq2x1',
        value: {
          kind: 'liveQuery',
          row: 'r2',
          col: 'c1',
          data: {
            name: 'COINGECKO',
            value: [{ usd: 100 }],
            function: '=COINGECKO("bitcoin")',
          },
          cellData: { f: '=COINGECKO("bitcoin")', v: 100 },
        },
      },
      {
        op: 'setEntry',
        tab: TAB,
        type: 'entries',
        id: 'v1db2x1',
        value: {
          kind: 'dataBlock',
          row: 'r2',
          col: 'c1',
          referenced: [{ row: 'r0', col: 'c0' }],
          formulaName: 'COINGECKO',
          formula: '=COINGECKO(A1)',
        },
      },
    ]);
    const a = await bindEngine(doc);
    expect(a.ctx.luckysheetfile[0].liveQueryList).toEqual({
      '2_1': coingecko(2, 1),
    });
    expect(a.binding.dataBlocks()).toEqual({ [TAB]: { '2_1': block } });
  });
});
