import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { mergeCells } from '../sheet-engine/core/modules/merge';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import type { Context } from '../sheet-engine/core/context';
import type { TabChunk } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  gridOf,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const merge =
  (row: [number, number], column: [number, number], type = 'merge-all') =>
  (d: Context) =>
    mergeCells(d, TAB, [{ row, column }] as never, type);

const mergesOf = (engine: BoundEngine) =>
  engine.ctx.luckysheetfile[0].config?.merge ?? {};

const mcOf = (engine: BoundEngine, r: number, c: number) =>
  (engine.ctx.luckysheetfile[0].data?.[r]?.[c] as { mc?: unknown } | null)?.mc;

async function storeMerges(engine: BoundEngine) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(TAB, (chunk) => chunks.push(chunk));
  return Object.values(chunks.find((c) => c.first)!.merges ?? {}).map(
    (entry) => entry.range,
  );
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

const unknownPatches = (engine: BoundEngine) =>
  engine.events.filter((e) => e.type === 'unknown-patch');

/** B2:C3 merged on `a` with "top" in B2 and "gone" in C3. */
async function mergedPair() {
  const pair = await makeBoundPair();
  pair.a.edit((d) => updateCell(d, 1, 1, null, 'top'));
  pair.a.edit((d) => updateCell(d, 2, 2, null, 'gone'));
  pair.a.edit(merge([1, 2], [1, 2]));
  return pair;
}

describe('merged cells', () => {
  it('a merge on this engine is one store merge by row and column IDs, shown on the other engine', async () => {
    const { a, b, sync } = await mergedPair();
    expect(await storeMerges(a)).toEqual([
      { kind: 'cells', r1: 'r1', r2: 'r2', c1: 'c1', c2: 'c2' },
    ]);
    expect(unknownPatches(a)).toEqual([]);
    sync();
    await b.binding.idle();
    expect(mergesOf(b)).toEqual({ '1_1': { r: 1, c: 1, rs: 2, cs: 2 } });
    expect(mcOf(b, 1, 1)).toEqual({ r: 1, c: 1, rs: 2, cs: 2 });
    expect(mcOf(b, 2, 2)).toEqual({ r: 1, c: 1 });
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it('unmerging removes the store merge and the marks on the other engine', async () => {
    const { a, b, sync } = await mergedPair();
    sync();
    await b.binding.idle();
    expect(mcOf(b, 2, 2)).toEqual({ r: 1, c: 1 });
    a.edit(merge([1, 2], [1, 2], 'merge-cancel'));
    expect(await storeMerges(a)).toEqual([]);
    sync();
    await b.binding.idle();
    expect(mergesOf(b)).toEqual({});
    expect(mcOf(b, 1, 1)).toBeUndefined();
    expect(mcOf(b, 2, 2)).toBeUndefined();
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it('grows on both engines when a collaborator inserts a row inside it, and stays one store merge', async () => {
    const { a, b, sync } = await mergedPair();
    sync();
    await b.binding.idle();
    b.edit((d) =>
      insertRowCol(d, {
        type: 'row',
        index: 1,
        count: 1,
        direction: 'rightbottom',
        id: TAB,
      } as never),
    );
    sync();
    await a.binding.idle();
    for (const engine of [a, b]) {
      expect(mergesOf(engine)).toEqual({ '1_1': { r: 1, c: 1, rs: 3, cs: 2 } });
      expect(mcOf(engine, 3, 2)).toEqual({ r: 1, c: 1 });
    }
    expect(await storeMerges(b)).toHaveLength(1);
    expect(unknownPatches(b)).toEqual([]);
  });

  it('shows the merge the store keeps when a collaborator deletes its first row', async () => {
    const { a, b, sync } = await mergedPair();
    sync();
    await b.binding.idle();
    b.edit((d) =>
      deleteRowCol(d, { type: 'row', start: 1, end: 1, id: TAB } as never),
    );
    sync();
    await a.binding.idle();
    await b.binding.idle();
    const [kept] = await storeMerges(a);
    expect(kept).toEqual({
      kind: 'cells',
      r1: 'r2',
      r2: 'r2',
      c1: 'c1',
      c2: 'c2',
    });
    for (const engine of [a, b])
      expect(mergesOf(engine)).toEqual({ '1_1': { r: 1, c: 1, rs: 1, cs: 2 } });
  });

  it('a reopened sheet shows the merge', async () => {
    const { a } = await mergedPair();
    const again = await reopened(a);
    expect(mergesOf(again)).toEqual({ '1_1': { r: 1, c: 1, rs: 2, cs: 2 } });
    expect(mcOf(again, 1, 1)).toEqual({ r: 1, c: 1, rs: 2, cs: 2 });
    expect(mcOf(again, 2, 1)).toEqual({ r: 1, c: 1 });
  });

  it('one undo removes the merge and puts the cleared value back on both engines', async () => {
    const { a, b, sync } = await mergedPair();
    a.binding.undo();
    await a.binding.idle();
    expect(mergesOf(a)).toEqual({});
    expect(mcOf(a, 1, 1)).toBeUndefined();
    expect(a.ctx.luckysheetfile[0].data![2][2]).toMatchObject({ v: 'gone' });
    sync();
    await b.binding.idle();
    expect(mergesOf(b)).toEqual({});
    expect(gridOf(b)).toEqual(gridOf(a));
  });
});
