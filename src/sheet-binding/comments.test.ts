import { beforeAll, describe, expect, it } from 'vitest';
import {
  deleteCellsShift,
  insertCellsShift,
} from '../sheet-engine/core/modules/cell-shift';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import { addSheet, deleteSheet } from '../sheet-engine/core/modules/sheet';
import type { Context } from '../sheet-engine/core/context';
import { createSheetStore } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import { moveBlock } from './testing/move-block';
import {
  ROOT,
  TAB,
  bindEngine,
  makeBoundPair,
  newSheetDocs,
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

describe('comment anchors', () => {
  it("a thread's first anchor is not an undo step, reads as its cell's key on both engines, and follows a collaborator's insert above it", async () => {
    const { a, b, sync } = await makeBoundPair();
    const history = a.ctx.storeHistory;
    a.binding.anchorComments([{ aliases: ['c1', 'h1'], key: `${TAB}_2_0` }]);
    await a.binding.idle();
    expect(a.binding.commentKeys()).toEqual({
      c1: `${TAB}_2_0`,
      h1: `${TAB}_2_0`,
    });
    expect(a.batches.at(-1)!.history).toEqual(history ?? { undo: 0, redo: 0 });
    sync();
    await b.binding.idle();
    expect(b.binding.commentKeys()).toEqual(a.binding.commentKeys());
    b.edit(insertRow(1, 'lefttop'));
    await b.binding.idle();
    sync();
    await a.binding.idle();
    for (const engine of [a, b])
      expect(engine.binding.commentKeys().c1).toBe(`${TAB}_3_0`);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('names the cell of an older order-based or two-part key by tab ID, as anchoring does', async () => {
    const { a } = await makeBoundPair();
    expect(a.binding.cellKey('0_3_2')).toBe(`${TAB}_3_2`);
    expect(a.binding.cellKey('3_2')).toBe(`${TAB}_3_2`);
    expect(a.binding.cellKey(`${TAB}_3_2`)).toBe(`${TAB}_3_2`);
    expect(a.binding.cellKey('9_0_0')).toBeNull();
    expect(a.binding.cellKey('WITHOUT_CELL_c1')).toBeNull();
  });

  it("an anchor already written, or a key that names no cell, is not written; a thread's other alias gets the anchor it already has", async () => {
    const { a } = await makeBoundPair();
    a.binding.anchorComments([{ aliases: ['c1'], key: `${TAB}_2_0` }]);
    const count = a.batches.length;
    a.binding.anchorComments([
      { aliases: ['c1'], key: `${TAB}_5_0` },
      { aliases: ['c2'], key: 'WITHOUT_CELL_c2' },
      { aliases: ['c3'], key: `${TAB}_99_0` },
      { aliases: ['c4'], key: 'other_1_1' },
    ]);
    expect(a.batches.length).toBe(count);
    expect(a.binding.commentKeys()).toEqual({ c1: `${TAB}_2_0` });
    a.binding.anchorComments([{ aliases: ['c1', 'h1'], key: `${TAB}_5_0` }]);
    expect(a.binding.commentKeys()).toEqual({
      c1: `${TAB}_2_0`,
      h1: `${TAB}_2_0`,
    });
  });

  it('a thread whose row is deleted reads as detached, and undo brings it back to its cell, on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.binding.anchorComments([{ aliases: ['c1'], key: `${TAB}_2_0` }]);
    a.edit(deleteRow(2));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b])
      expect(engine.binding.commentKeys()).toEqual({ c1: 'WITHOUT_CELL_c1' });
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b])
      expect(engine.binding.commentKeys()).toEqual({ c1: `${TAB}_2_0` });
  });

  it("a deleted tab's threads read as detached, and undo brings them back", async () => {
    const { a } = await makeBoundPair();
    a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    a.binding.anchorComments([{ aliases: ['c1'], key: 't2_1_1' }]);
    a.edit((d) => deleteSheet(d, 't2'));
    await a.binding.idle();
    expect(a.binding.commentKeys()).toEqual({ c1: 'WITHOUT_CELL_c1' });
    a.binding.undo();
    await a.binding.idle();
    expect(a.binding.commentKeys()).toEqual({ c1: 't2_1_1' });
  });

  it("a moved cell takes its thread's anchor in the same undo step, and a thread on the cell it lands on is detached", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.binding.anchorComments([
      { aliases: ['c1'], key: `${TAB}_1_0` },
      { aliases: ['c2'], key: `${TAB}_6_3` },
    ]);
    a.edit(moveBlock({ row: [1, 2], column: [0, 0] }, [5, 3]));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b])
      expect(engine.binding.commentKeys()).toEqual({
        c1: `${TAB}_5_3`,
        c2: 'WITHOUT_CELL_c2',
      });
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b])
      expect(engine.binding.commentKeys()).toEqual({
        c1: `${TAB}_1_0`,
        c2: `${TAB}_6_3`,
      });
  });

  // A sheet of 10 rows and 5 columns. The last two cases leave fewer cells
  // after the selection than it holds.
  it.each([
    {
      name: 'insert, shift right',
      run: (d: Context) =>
        insertCellsShift(d, 'right', { row: [1, 1], column: [1, 1] }),
      from: ['1_1', '1_4'],
      to: [`${TAB}_1_2`, 'WITHOUT_CELL_c1'],
    },
    {
      name: 'insert, shift down',
      run: (d: Context) =>
        insertCellsShift(d, 'down', { row: [1, 2], column: [0, 0] }),
      from: ['1_0', '5_0'],
      to: [`${TAB}_3_0`, `${TAB}_7_0`],
    },
    {
      name: 'delete, shift up',
      run: (d: Context) =>
        deleteCellsShift(d, 'up', { row: [1, 2], column: [0, 0] }),
      from: ['2_0', '5_0'],
      to: ['WITHOUT_CELL_c0', `${TAB}_3_0`],
    },
    {
      name: 'delete, shift left, near the last column',
      run: (d: Context) =>
        deleteCellsShift(d, 'left', { row: [0, 0], column: [1, 3] }),
      from: ['0_2', '0_4'],
      to: ['WITHOUT_CELL_c0', `${TAB}_0_1`],
    },
  ])(
    '$name: threads follow their cells in the same undo step, on both engines',
    async ({ run, from, to }) => {
      const { a, b, sync } = await makeBoundPair();
      a.binding.anchorComments(
        from.map((cell, i) => ({ aliases: [`c${i}`], key: `${TAB}_${cell}` })),
      );
      const settle = async () => {
        await a.binding.idle();
        sync();
        await b.binding.idle();
      };
      a.edit(run);
      await settle();
      for (const engine of [a, b])
        expect(engine.binding.commentKeys()).toEqual({ c0: to[0], c1: to[1] });
      a.binding.undo();
      await settle();
      for (const engine of [a, b])
        expect(engine.binding.commentKeys()).toEqual({
          c0: `${TAB}_${from[0]}`,
          c1: `${TAB}_${from[1]}`,
        });
    },
  );

  it('the anchors listener hears anchor writes and order changes, its own echoes included', async () => {
    const { a, b, sync } = await makeBoundPair();
    let heard = 0;
    const stop = a.binding.onAnchors(() => {
      heard += 1;
    });
    a.binding.anchorComments([{ aliases: ['c1'], key: `${TAB}_2_0` }]);
    await a.binding.idle();
    expect(heard).toBe(1);
    a.edit(insertRow(0));
    await a.binding.idle();
    expect(heard).toBe(2);
    b.edit(deleteRow(5));
    sync();
    await a.binding.idle();
    expect(heard).toBe(3);
    stop();
    a.edit(insertRow(0));
    await a.binding.idle();
    expect(heard).toBe(3);
  });

  it("anchors in the migration's shape load: a detached one reads as detached", async () => {
    const [doc] = newSheetDocs(10, 5, 1);
    const seed = createSheetStore(doc, ROOT, { getFingerprint: () => '' });
    seed.apply([
      {
        op: 'setWorkbookEntry',
        type: 'commentAnchors',
        id: 'c1',
        value: { tab: TAB, row: 'r4', col: 'c2' },
      },
      {
        op: 'setWorkbookEntry',
        type: 'commentAnchors',
        id: 'c2',
        value: { detached: true },
      },
    ]);
    const a = await bindEngine(doc);
    expect(a.binding.commentKeys()).toEqual({
      c1: `${TAB}_4_2`,
      c2: 'WITHOUT_CELL_c2',
    });
  });

  it('a view recipe decorates the engine without reaching the store, and runs again when the Workbook reconnects', async () => {
    const { a } = await makeBoundPair();
    const batches = a.batches.length;
    const mark = (d: Context) => {
      d.luckysheetfile[0].data![0][0] = { ps: { value: '' } } as never;
    };
    a.binding.decorate(mark);
    await a.binding.idle();
    expect(a.ctx.luckysheetfile[0].data![0][0]).toEqual({ ps: { value: '' } });
    expect(a.batches.length).toBe(batches);
    expect(a.events).toEqual([]);
    const seen: Array<(d: Context) => void> = [];
    a.binding.connect((recipe) => seen.push(recipe));
    expect(seen.at(-1)).toBe(mark);
  });
});
