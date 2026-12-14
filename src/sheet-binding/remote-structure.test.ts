import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import { handleBold } from '../sheet-engine/core/modules/toolbar';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  cellOf,
  gridOf,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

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

const rowIds = (engine: BoundEngine) => engine.ctx.luckysheetfile[0].rowIds;
const colIds = (engine: BoundEngine) => engine.ctx.luckysheetfile[0].colIds;
const formulaAt = (engine: BoundEngine, r: number, c: number) =>
  (cellOf(engine, r, c) as { f?: string } | null)?.f;

async function settled(...engines: BoundEngine[]) {
  for (const engine of engines) await engine.binding.idle();
}

describe("a collaborator's rows and columns", () => {
  it('a row inserted on one engine shows on the other at the same place, with what was typed into it', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 3, 0, null, 'below'));
    a.edit(insert('row', 1));
    a.edit((d) => updateCell(d, 2, 1, null, 'inside'));
    sync();
    await settled(a, b);
    expect(rowIds(b)).toEqual(rowIds(a));
    expect(cellOf(b, 2, 1)).toMatchObject({ v: 'inside' });
    expect(cellOf(b, 4, 0)).toMatchObject({ v: 'below' });
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it('a column inserted at the start shows on the other engine', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 0, 0, null, 'was A1'));
    a.edit(insert('column', 0, 'lefttop', 2));
    sync();
    await settled(a, b);
    expect(colIds(b)).toEqual(colIds(a));
    expect(cellOf(b, 0, 2)).toMatchObject({ v: 'was A1' });
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it('rows deleted on one engine disappear on the other, and its formulas follow', async () => {
    const { a, b, sync } = await makeBoundPair();
    for (let r = 0; r < 4; r += 1)
      a.edit((d) => updateCell(d, r, 0, null, `${r + 1}`));
    a.edit((d) => updateCell(d, 6, 0, null, '=SUM(A1:A4)'));
    sync();
    a.edit(remove('row', 1, 2));
    sync();
    await settled(a, b);
    expect(rowIds(b)).toEqual(rowIds(a));
    expect(formulaAt(b, 4, 0)).toBe('=SUM(A1:A2)');
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it('a collaborator deletes a row and a column that are read-only on this engine', async () => {
    const { a, b, sync } = await makeBoundPair();
    b.edit((d) => {
      const sheet = d.luckysheetfile[0];
      sheet.config = {
        ...sheet.config,
        rowReadOnly: { 3: 1 },
        colReadOnly: { 1: 1 },
      };
    });
    a.edit(remove('row', 3));
    a.edit(remove('column', 1));
    sync();
    await settled(a, b);
    expect(rowIds(b)).toEqual(rowIds(a));
    expect(colIds(b)).toEqual(colIds(a));
    expect(rowIds(b)).not.toContain('r3');
  });

  it('undoing an insert removes the row on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(insert('row', 1));
    sync();
    a.binding.undo();
    sync();
    await settled(a, b);
    expect(rowIds(a)).toHaveLength(10);
    expect(rowIds(b)).toEqual(rowIds(a));
  });

  it('undoing a delete brings the row and its values back on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 2, 0, null, 'gone'));
    a.edit((d) => {
      d.luckysheet_select_save = [
        { row: [2, 2], column: [1, 1], row_focus: 2, column_focus: 1 } as never,
      ];
      handleBold(d, { innerText: '' } as never);
    });
    sync();
    a.edit(remove('row', 2));
    sync();
    a.binding.undo();
    sync();
    await settled(a, b);
    for (const engine of [a, b]) {
      expect(rowIds(engine)![2]).toBe('r2');
      expect(cellOf(engine, 2, 0)).toMatchObject({ v: 'gone' });
      expect(cellOf(engine, 2, 1)).toMatchObject({ bl: 1 });
    }
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it('a block of rows moved in the store moves on both engines and formulas keep their rows', async () => {
    const { a, b, sync } = await makeBoundPair();
    for (let r = 0; r < 4; r += 1)
      a.edit((d) => updateCell(d, r, 0, null, `${r + 1}`));
    a.edit((d) => updateCell(d, 8, 0, null, '=A1*10'));
    a.edit((d) => updateCell(d, 9, 0, null, '=SUM(A1:A2)'));
    sync();
    b.store.apply([
      { op: 'move', tab: TAB, axis: 'rows', ids: ['r0'], after: 'r3' },
    ]);
    sync();
    await settled(a, b);
    for (const engine of [a, b]) {
      expect(rowIds(engine)!.slice(0, 4)).toEqual(['r1', 'r2', 'r3', 'r0']);
      expect(cellOf(engine, 3, 0)).toMatchObject({ v: '1' });
      expect(formulaAt(engine, 8, 0)).toBe('=A4*10');
    }
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it('a sort in the store reorders both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    for (let r = 0; r < 4; r += 1)
      a.edit((d) => updateCell(d, r, 0, null, `${r + 1}`));
    a.edit((d) => updateCell(d, 6, 0, null, '=A1'));
    sync();
    b.store.apply([
      {
        op: 'sort',
        tab: TAB,
        axis: 'rows',
        orderedIds: ['r3', 'r2', 'r1', 'r0'],
      },
    ]);
    sync();
    await settled(a, b);
    for (const engine of [a, b]) {
      expect(cellOf(engine, 0, 0)).toMatchObject({ v: '4' });
      expect(formulaAt(engine, 6, 0)).toBe('=A1');
    }
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it('a row this engine inserted but has not sent yet survives a collaborator deleting rows', async () => {
    const { a, b, sync } = await makeBoundPair();
    const send = a.hold(insert('row', 0));
    b.edit(remove('row', 5));
    sync();
    send();
    sync();
    await settled(a, b);
    expect(rowIds(a)).toHaveLength(10);
    expect(rowIds(a)).not.toContain('r5');
    expect(rowIds(b)).toEqual(rowIds(a));
  });

  it('a value typed into a row that a collaborator just pushed down lands on that row', async () => {
    const { a, b, sync } = await makeBoundPair();
    const send = a.hold((d) => updateCell(d, 4, 0, null, 'mine'));
    b.edit(insert('row', 0, 'lefttop', 2));
    sync();
    send();
    sync();
    await settled(a, b);
    for (const engine of [a, b]) {
      expect(rowIds(engine)![6]).toBe('r4');
      expect(cellOf(engine, 6, 0)).toMatchObject({ v: 'mine' });
    }
  });
});
