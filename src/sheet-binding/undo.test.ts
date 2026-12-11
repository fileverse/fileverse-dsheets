import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import { cellOf, makeBoundPair } from './testing/bound-engines';

beforeAll(loadEngineLocale);

const at = (r: number, c: number) => (d: Context) => {
  d.luckysheet_select_save = [
    { row: [r, r], column: [c, c], row_focus: r, column_focus: c } as never,
  ];
};

describe('undo through the binding', () => {
  it('undoes and redoes one recorded edit at a time, and the engine knows the history', async () => {
    const { a } = await makeBoundPair();
    a.edit((d) => updateCell(d, 0, 0, null, 'one'));
    a.edit((d) => updateCell(d, 1, 0, null, 'two'));
    expect(a.ctx.storeHistory).toEqual({ undo: 2, redo: 0 });
    a.binding.undo();
    expect(cellOf(a, 1, 0)).toBeNull();
    expect(cellOf(a, 0, 0)).toMatchObject({ v: 'one' });
    expect(a.ctx.storeHistory).toEqual({ undo: 1, redo: 1 });
    a.binding.redo();
    expect(cellOf(a, 1, 0)).toMatchObject({ v: 'two' });
    expect(a.ctx.storeHistory).toEqual({ undo: 2, redo: 0 });
  });

  it('puts back the selection the edit was made from', async () => {
    const { a } = await makeBoundPair();
    a.edit(at(3, 2));
    a.edit((d) => updateCell(d, 3, 2, null, 'x'));
    a.edit(at(0, 0));
    a.binding.undo();
    expect(a.ctx.luckysheet_select_save?.[0]).toMatchObject({
      row: [3, 3],
      column: [2, 2],
    });
  });

  it("does not undo a collaborator's edit", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 0, 0, null, 'mine'));
    b.edit((d) => updateCell(d, 1, 0, null, 'theirs'));
    sync();
    a.binding.undo();
    expect(cellOf(a, 0, 0)).toBeNull();
    expect(cellOf(a, 1, 0)).toMatchObject({ v: 'theirs' });
  });
});
