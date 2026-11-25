import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Context } from '../sheet-engine/core/context';
import type { LiveQueryData } from '../sheet-engine/core/types';
import type { TabChunk } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const coingecko = (price: number): LiveQueryData => ({
  data: {
    row: 2,
    column: 1,
    name: 'COINGECKO',
    value: [{ usd: price }],
    id: '2_1',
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

const register = (query: LiveQueryData) => (d: Context) => {
  const sheet = d.luckysheetfile[0];
  d.luckysheetfile[0] = {
    ...sheet,
    liveQueryList: { ...sheet.liveQueryList, [query.data.id]: query },
  };
};

const unregister = (d: Context) => {
  const list = { ...d.luckysheetfile[0].liveQueryList };
  delete list['2_1'];
  d.luckysheetfile[0] = { ...d.luckysheetfile[0], liveQueryList: list };
};

const pricesOf = (engine: BoundEngine) =>
  Object.values(engine.ctx.luckysheetfile[0].liveQueryList ?? {}).map((query) =>
    JSON.stringify(query.data.value),
  );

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

async function duplicatedQuery() {
  const pair = await makeBoundPair();
  pair.a.edit(register(coingecko(100)));
  pair.b.edit(register(coingecko(200)));
  await pair.a.binding.idle();
  await pair.b.binding.idle();
  pair.sync();
  await pair.a.binding.idle();
  await pair.b.binding.idle();
  return pair;
}

describe('one entry per cell when two clients register it before syncing', () => {
  it('both engines show the same live query', async () => {
    const { a, b } = await duplicatedQuery();
    expect(pricesOf(a)).toHaveLength(1);
    expect(pricesOf(a)).toEqual(pricesOf(b));
  });

  it('a refresh by either client is shown on both and leaves one entry', async () => {
    const { a, b, sync } = await duplicatedQuery();
    a.edit(register(coingecko(300)));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(pricesOf(a)).toEqual(['[{"usd":300}]']);
    expect(pricesOf(b)).toEqual(['[{"usd":300}]']);
    expect(await storedOfKind(a, 'liveQuery')).toHaveLength(1);
    b.edit(register(coingecko(400)));
    await b.binding.idle();
    sync();
    await a.binding.idle();
    expect(pricesOf(a)).toEqual(['[{"usd":400}]']);
    expect(pricesOf(b)).toEqual(['[{"usd":400}]']);
    expect(await storedOfKind(b, 'liveQuery')).toHaveLength(1);
  });

  it('an unregister by either client removes it on both, and it does not come back', async () => {
    const { a, b, sync } = await duplicatedQuery();
    b.edit(unregister);
    await b.binding.idle();
    sync();
    await a.binding.idle();
    expect(pricesOf(a)).toEqual([]);
    expect(pricesOf(b)).toEqual([]);
    expect(await storedOfKind(a, 'liveQuery')).toEqual([]);
    expect(pricesOf(await reopened(a))).toEqual([]);
  });

  it('a data block registered twice then rewritten by one client shows the rewrite on both engines and after a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.binding.writeDataBlocks(TAB, { '2_1': block });
    b.binding.writeDataBlocks(TAB, {
      '2_1': { ...block, formula: '=COINGECKO(B1)' },
    });
    await a.binding.idle();
    await b.binding.idle();
    sync();
    await a.binding.idle();
    await b.binding.idle();
    expect(a.binding.dataBlocks()).toEqual(b.binding.dataBlocks());
    const rewrite = { ...block, formula: '=COINGECKO(C1)' };
    a.binding.writeDataBlocks(TAB, { '2_1': rewrite });
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(a.binding.dataBlocks()).toEqual({ [TAB]: { '2_1': rewrite } });
    expect(b.binding.dataBlocks()).toEqual({ [TAB]: { '2_1': rewrite } });
    expect(await storedOfKind(a, 'dataBlock')).toHaveLength(1);
    expect((await reopened(a)).binding.dataBlocks()).toEqual({
      [TAB]: { '2_1': rewrite },
    });
    a.binding.writeDataBlocks(TAB, { '2_1': null });
    await a.binding.idle();
    expect(a.binding.dataBlocks()).toEqual({});
    expect(await storedOfKind(a, 'dataBlock')).toEqual([]);
  });
});
