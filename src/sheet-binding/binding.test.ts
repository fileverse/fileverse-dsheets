import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { handleBold } from '../sheet-engine/core/modules/toolbar';
import { deleteSelectedCellText } from '../sheet-engine/core/modules/selection';
import { deleteRowCol } from '../sheet-engine/core/modules/rowcol';
import type { Context } from '../sheet-engine/core/context';
import { createSheetStore } from '../sheet-store';
import { SheetBinding } from './binding';
import {
  loadEngineLocale,
  makeEngineContext,
  runRecipe,
} from './testing/engine-harness';
import {
  bindEngine,
  cellOf,
  gridOf,
  makeBoundPair,
  newSheetDocs,
  sync,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const select = (
  d: Context,
  row: [number, number],
  column: [number, number],
) => {
  d.luckysheet_select_save = [
    { row, column, row_focus: row[0], column_focus: column[0] } as never,
  ];
};

const localUndo = (batches: { origin: string; history: { undo: number } }[]) =>
  batches.filter((b) => b.origin === 'local').at(-1)?.history.undo;

describe('SheetBinding', () => {
  it('loads the store into engine sheets', async () => {
    const { a } = await makeBoundPair(3, 2);
    expect(a.ctx.luckysheetfile[0]).toMatchObject({
      id: 's1',
      name: 'Sheet1',
      row: 3,
      column: 2,
    });
  });

  it('a typed value is one undo step and shows on the other engine', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 1, 2, null, 'typed'));
    expect(localUndo(a.batches)).toBe(1);
    sync();
    expect(cellOf(b, 1, 2)).toMatchObject({ v: 'typed' });
    expect(gridOf(b)).toEqual(gridOf(a));
    expect(a.events).toEqual([]);
  });

  it('a typed formula is stored as tokens and its result outside history', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => {
      updateCell(d, 0, 0, null, '1');
      updateCell(d, 0, 1, null, '2');
    });
    a.edit((d) => updateCell(d, 2, 0, null, '=A1+B1'));
    expect(localUndo(a.batches)).toBe(2);
    const content = a.doc.getMap('sheet1/t/s1/cells').get('r2:c0') as {
      fx?: { refs: unknown[] };
      f?: string;
    };
    expect(content.f).toBeUndefined();
    expect(content.fx?.refs).toHaveLength(2);
    expect(a.doc.getMap('sheet1/t/s1/results').get('r2:c0')).toEqual({
      v: 3,
      m: '3',
    });
    sync();
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it('a value feeding a formula sends the new result without a second undo step', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 0, 0, null, '1'));
    a.edit((d) => updateCell(d, 3, 0, null, '=A1*2'));
    a.edit((d) => updateCell(d, 0, 0, null, '5'));
    expect(localUndo(a.batches)).toBe(3);
    sync();
    expect(cellOf(b, 3, 0)).toMatchObject({ v: 10 });
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it('a formula left with #REF! by a delete adds no undo step of its own and keeps its error type', async () => {
    const { a, b, sync } = await makeBoundPair(12, 5);
    a.edit((d) => updateCell(d, 0, 0, null, '5'));
    a.edit((d) => updateCell(d, 10, 4, null, '=COUNT(A1:D1)'));
    a.edit((d) =>
      deleteRowCol(d, { type: 'row', start: 0, end: 0, id: 's1' } as never),
    );
    expect(localUndo(a.batches)).toBe(3);
    expect(cellOf(a, 9, 4)).toMatchObject({
      f: '=COUNT(#REF!)',
      v: '#REF!',
      ct: { t: 'e' },
    });
    sync();
    expect(cellOf(b, 9, 4)).toMatchObject({ f: '=COUNT(#REF!)', v: '#REF!' });
  });

  it('bold and clear reach the other engine', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 0, 0, null, 'x'));
    a.edit((d) => {
      select(d, [0, 1], [0, 1]);
      handleBold(d, { innerText: '' } as never);
    });
    a.edit((d) => {
      select(d, [0, 0], [0, 0]);
      deleteSelectedCellText(d);
    });
    sync();
    await b.binding.idle();
    expect(gridOf(b)).toEqual(gridOf(a));
    expect(cellOf(b, 1, 1)).toMatchObject({ bl: 1 });
  });

  it('a formula received from the other engine recalculates when this engine edits its input', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 0, 0, null, '1'));
    a.edit((d) => updateCell(d, 2, 0, null, '=A1*2'));
    sync();
    b.edit((d) => updateCell(d, 0, 0, null, '5'));
    expect(cellOf(b, 2, 0)).toMatchObject({ v: 10 });
    sync();
    expect(cellOf(a, 2, 0)).toMatchObject({ v: 10 });
    expect(gridOf(a)).toEqual(gridOf(b));
  });

  it('a remote value change keeps the merge and comment markers of the cell', async () => {
    const { a, b, sync } = await makeBoundPair();
    b.ctx = runRecipe(b.ctx, (d) => {
      d.luckysheetfile[0].data![0][0] = {
        mc: { r: 0, c: 0, rs: 2, cs: 1 },
        ps: { value: 'note' },
      } as never;
    }).ctx;
    a.edit((d) => updateCell(d, 0, 0, null, 'v'));
    sync();
    expect(cellOf(b, 0, 0)).toMatchObject({
      v: 'v',
      mc: { r: 0, c: 0, rs: 2, cs: 1 },
      ps: { value: 'note' },
    });
  });

  it('a remote value drops the error marker of the formula it replaces, and a format change keeps it', async () => {
    const { a, b, sync } = await makeBoundPair();
    const marked = { r: 0, c: 0, rs: 1, cs: 1 };
    a.edit((d) => updateCell(d, 0, 1, null, '1'));
    sync();
    b.ctx = runRecipe(b.ctx, (d) => {
      const data = d.luckysheetfile[0].data!;
      data[0][0] = {
        v: '#CIRC!',
        error: { message: '#CIRC!' },
        mc: marked,
      } as never;
      Object.assign(data[0][1]!, { error: { message: 'kept' } });
    }).ctx;
    a.edit((d) => updateCell(d, 0, 0, null, '10'));
    a.edit((d) => {
      select(d, [0, 0], [1, 1]);
      handleBold(d, { innerText: '' } as never);
    });
    sync();
    await b.binding.idle();
    expect(cellOf(b, 0, 0)).toMatchObject({ v: '10', mc: marked });
    expect(cellOf(b, 0, 0)).not.toHaveProperty('error');
    expect(cellOf(b, 0, 1)).toMatchObject({
      bl: 1,
      error: { message: 'kept' },
    });
  });

  it('undo restores a value and recalculates its dependents on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 0, 0, null, '1'));
    a.edit((d) => updateCell(d, 1, 0, null, '=A1*2'));
    a.edit((d) => updateCell(d, 0, 0, null, '5'));
    expect(cellOf(a, 1, 0)).toMatchObject({ v: 10 });
    a.store.undo();
    expect(cellOf(a, 0, 0)).toMatchObject({ v: '1' });
    expect(cellOf(a, 1, 0)).toMatchObject({ v: 2 });
    expect(a.doc.getMap('sheet1/t/s1/results').get('r1:c0')).toMatchObject({
      v: 2,
    });
    sync();
    expect(cellOf(b, 1, 0)).toMatchObject({ v: 2 });
    a.store.redo();
    expect(cellOf(a, 1, 0)).toMatchObject({ v: 10 });
  });

  it('undo of a typed formula brings back the old formula and its result', async () => {
    const { a } = await makeBoundPair();
    a.edit((d) => updateCell(d, 0, 0, null, '3'));
    a.edit((d) => updateCell(d, 1, 0, null, '=A1+1'));
    a.edit((d) => updateCell(d, 1, 0, null, '=A1*10'));
    expect(cellOf(a, 1, 0)).toMatchObject({ v: 30 });
    a.store.undo();
    expect(cellOf(a, 1, 0)).toMatchObject({ f: '=A1+1', v: 4 });
  });

  it('ends with the store value when a remote edit lands between a local edit and its flush', async () => {
    const [docA, docB] = newSheetDocs();
    const a = await bindEngine(docA);
    const b = await bindEngine(docB);
    b.edit((d) => updateCell(d, 0, 0, null, 'remote'));
    const fill = a.binding.reserve();
    const before = a.ctx.luckysheetfile;
    const { ctx: next, patches } = runRecipe(a.ctx, (d) =>
      updateCell(d, 0, 0, null, 'local'),
    );
    a.ctx = next;
    sync(docA, docB);
    fill({ before, after: next.luckysheetfile, patches, options: {} });
    a.binding.flush();
    sync(docA, docB);
    expect(cellOf(a, 0, 0)).toMatchObject({ v: 'local' });
    expect(cellOf(b, 0, 0)).toMatchObject({ v: 'local' });
  });

  it('applies batches that arrive before the engine connects', async () => {
    const [docA, docB] = newSheetDocs();
    const b = await bindEngine(docB);
    const binding = new SheetBinding(
      createSheetStore(docA, 'sheet1', { getFingerprint: () => '' }),
    );
    let ctx = makeEngineContext();
    ctx.luckysheetfile = await binding.load();
    b.edit((d) => updateCell(d, 2, 0, null, 'early'));
    sync(docA, docB);
    binding.connect((recipe) => {
      ctx = runRecipe(ctx, recipe).ctx;
    });
    expect(ctx.luckysheetfile[0].data?.[2][0]).toMatchObject({ v: 'early' });
  });
});
