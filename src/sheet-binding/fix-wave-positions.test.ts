import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  addDefinedName,
  updateDefinedName,
} from '../sheet-engine/core/modules/namedRanges';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
import type { Context } from '../sheet-engine/core/context';
import type { TabChunk } from '../sheet-store';
import type { DataBlock } from './queries';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  makeBoundPair,
  makeRelayedPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

type Apply = (recipe: (d: Context) => void, record?: boolean) => void;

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

const blockAt = (row: number): DataBlock => ({
  formulaName: 'COINGECKO',
  formula: '=COINGECKO(A1)',
  row,
  column: 1,
  rowRefrenced: [0],
  columnRefrenced: [0],
});

/** The data block entries in the store, by the row ID they name. */
async function storedBlockRows(engine: BoundEngine): Promise<string[]> {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(TAB, (chunk) => chunks.push(chunk));
  return Object.values(chunks.find((chunk) => chunk.first)!.entries ?? {})
    .map((value) => value as Record<string, unknown>)
    .filter((value) => value.kind === 'dataBlock')
    .map((value) => String(value.row))
    .sort();
}

/** The block written at row 5 of a sheet before a row is inserted at the top, as the editor then reads it. */
const movedDown = { [TAB]: { '6_1': { ...blockAt(6), rowRefrenced: [1] } } };

const rowIdAt = (engine: BoundEngine, r: number) =>
  engine.ctx.luckysheetfile[0].rowIds![r];

/** The binding's recipes wait until `run()`, as the Workbook runs them on React's next update. */
function deferRecipes(engine: BoundEngine) {
  const binding = engine.binding as unknown as { apply: Apply };
  const apply = binding.apply;
  const waiting: Array<() => void> = [];
  binding.apply = (recipe, record) => {
    waiting.push(() => apply(recipe, record));
  };
  return {
    waiting: () => waiting.length,
    run: async () => {
      do {
        for (const recipe of waiting.splice(0)) recipe();
        await engine.binding.idle();
        await new Promise((resolve) => setTimeout(resolve, 0));
      } while (waiting.length > 0);
    },
    restore: () => {
      binding.apply = apply;
    },
  };
}

/**
 * Engine `b` with a collaborator's row insert at the top read and drawn, and
 * a second one received but not yet in the engine: the binding is reading
 * the rows the first made shown.
 */
async function secondInsertWaiting() {
  const pair = await makeRelayedPair();
  const { a, b, toB } = pair;
  a.edit(insertRow(0));
  a.edit(insertRow(0));
  expect(toB.pending()).toBe(2);
  toB.next();
  toB.next();
  const shownRows = b.ctx.luckysheetfile[0].rowIds!.length;
  return { ...pair, shownRows };
}

describe('positions the editor gives while a collaborator change waits for the engine', () => {
  it('a data block written at an engine position is stored on the row the engine shows there', async () => {
    const { a, b, toA, shownRows } = await secondInsertWaiting();
    expect(shownRows).toBe(11);
    const row = rowIdAt(b, 5);
    b.binding.writeDataBlocks(TAB, { '5_1': blockAt(5) });
    await b.binding.idle();
    expect(await storedBlockRows(b)).toEqual([row]);
    expect(rowIdAt(b, 6)).toBe(row);
    expect(b.binding.dataBlocks()).toEqual(movedDown);
    toA.all();
    await a.binding.idle();
    expect(a.binding.dataBlocks()).toEqual(movedDown);
  });

  it("syncing the editor's blocks writes only the new one, not the ones already stored", async () => {
    const { a, b, toB } = await makeRelayedPair();
    b.binding.writeDataBlocks(TAB, { '7_1': blockAt(7) });
    await b.binding.idle();
    a.edit(insertRow(0));
    a.edit(insertRow(0));
    toB.next();
    toB.next();
    // What the editor reads once the first insert is in the engine.
    const listed = b.binding.dataBlocks();
    const kept = rowIdAt(b, 8);
    const added = rowIdAt(b, 3);
    b.binding.syncDataBlocks({
      [TAB]: { ...listed[TAB], '3_1': blockAt(3) },
    });
    await b.binding.idle();
    expect(await storedBlockRows(b)).toEqual([kept, added].sort());
  });

  it('a data block written while the Workbook has not yet run the change lands where the engine shows it', async () => {
    const { a, b, toB } = await makeRelayedPair();
    const later = deferRecipes(b);
    a.edit(insertRow(0));
    toB.all();
    await b.binding.idle();
    expect(later.waiting()).toBeGreaterThan(0);
    const row = rowIdAt(b, 5);
    b.binding.writeDataBlocks(TAB, { '5_1': blockAt(5) });
    await later.run();
    later.restore();
    expect(await storedBlockRows(b)).toEqual([row]);
    expect(b.binding.dataBlocks()).toEqual(movedDown);
  });

  it('a comment anchored by an engine position is anchored to the cell the engine shows there', async () => {
    const { b } = await secondInsertWaiting();
    const row = rowIdAt(b, 5);
    b.binding.anchorComments([{ aliases: ['c1'], key: `${TAB}_5_0` }]);
    await b.binding.idle();
    expect(rowIdAt(b, 6)).toBe(row);
    expect(b.binding.commentKeys()).toEqual({ c1: `${TAB}_6_0` });
  });

  it('listeners read positions the engine shows, once the Workbook has run the change', async () => {
    const { a, b, toB } = await makeRelayedPair();
    b.binding.writeDataBlocks(TAB, { '5_1': blockAt(5) });
    await b.binding.idle();
    const reads: Array<Record<string, Record<string, DataBlock>>> = [];
    b.binding.onDataBlocks(() => reads.push(b.binding.dataBlocks()));
    const later = deferRecipes(b);
    a.edit(insertRow(0));
    toB.all();
    await b.binding.idle();
    await later.run();
    later.restore();
    expect(reads.at(-1)).toEqual(movedDown);
    const before = await storedBlockRows(b);
    b.binding.syncDataBlocks(reads.at(-1)!);
    expect(await storedBlockRows(b)).toEqual(before);
  });
});

describe("an undo of a name's repoint", () => {
  for (const deferred of [false, true])
    it(`recalculates the formulas naming it (${deferred ? 'deferred' : 'eager'} apply)`, async () => {
      const { a, b, sync } = await makeBoundPair();
      [1, 2, 3].forEach((v, r) => a.edit(set(r, 0, `${v}`)));
      a.edit((d) => {
        addDefinedName(d, {
          name: 'Rate',
          sheetId: TAB,
          range: { row: [0, 1], column: [0, 0] },
        } as never);
      });
      a.edit(set(0, 2, '=SUM(Rate)'));
      await a.binding.idle();
      const id = a.ctx.definedNames[0].id;
      a.edit((d) => {
        updateDefinedName(d, id, { range: { row: [0, 2], column: [0, 0] } });
      });
      a.edit(set(2, 0, '4'));
      await a.binding.idle();
      a.binding.undo();
      await a.binding.idle();
      expect(a.ctx.luckysheetfile[0].data![0][2]?.v).toBe(6);
      const later = deferred ? deferRecipes(a) : null;
      a.binding.undo();
      await later?.run();
      later?.restore();
      await a.binding.idle();
      for (let i = 0; i < 3; i += 1) {
        sync();
        await a.binding.idle();
        await b.binding.idle();
      }
      expect(a.ctx.luckysheetfile[0].data![0][2]?.v).toBe(3);
      expect(b.ctx.luckysheetfile[0].data![0][2]?.v).toBe(3);
    });
});
