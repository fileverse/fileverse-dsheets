import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import { sortSelection } from '../sheet-engine/core/modules/sort';
import type { Context } from '../sheet-engine/core/context';
import {
  fitAxisIds,
  moveIds,
  setActiveAxisIds,
} from '../sheet-engine/core/utils/axis-ids';
import { permuteAxis } from '../sheet-engine/core/utils/permute-axis';
import {
  loadEngineLocale,
  makeEngineContext,
  runRecipe,
} from './testing/engine-harness';

beforeAll(loadEngineLocale);
afterEach(() => setActiveAxisIds(null));

/** An engine context whose sheet keeps row IDs r0.. and column IDs c0... */
function withIds(rows = 5, cols = 3): Context {
  const ctx = makeEngineContext([{ id: 's1', rows, cols }]);
  return runRecipe(ctx, (d) => {
    d.luckysheetfile[0].rowIds = Array.from(
      { length: rows },
      (_, i) => `r${i}`,
    );
    d.luckysheetfile[0].colIds = Array.from(
      { length: cols },
      (_, i) => `c${i}`,
    );
  }).ctx;
}

const source = (rows: string[], cols: string[] = []) => ({
  take: (axis: 'rows' | 'cols', count: number) =>
    (axis === 'rows' ? rows : cols).splice(0, count),
});

const sheet = (ctx: Context) => ctx.luckysheetfile[0];

describe('engine row and column IDs', () => {
  it('an inserted row takes its ID from the active source, where it is inserted', () => {
    setActiveAxisIds(source(['new']));
    const { ctx } = runRecipe(withIds(), (d) =>
      insertRowCol(d, {
        type: 'row',
        index: 1,
        count: 1,
        direction: 'rightbottom',
        id: 's1',
      } as never),
    );
    expect(sheet(ctx).rowIds).toEqual(['r0', 'r1', 'new', 'r2', 'r3', 'r4']);
  });

  it('columns inserted before the first one take their IDs at the start', () => {
    setActiveAxisIds(source([], ['x', 'y']));
    const { ctx } = runRecipe(withIds(), (d) =>
      insertRowCol(d, {
        type: 'column',
        index: 0,
        count: 2,
        direction: 'lefttop',
        id: 's1',
      } as never),
    );
    expect(sheet(ctx).colIds).toEqual(['x', 'y', 'c0', 'c1', 'c2']);
  });

  it('an insert into a sheet that keeps IDs fails without a source', () => {
    expect(() =>
      runRecipe(withIds(), (d) =>
        insertRowCol(d, {
          type: 'row',
          index: 0,
          count: 1,
          direction: 'lefttop',
          id: 's1',
        } as never),
      ),
    ).toThrow('no row or column ID source');
  });

  it('a sheet without IDs inserts as before', () => {
    const { ctx } = runRecipe(makeEngineContext(), (d) =>
      insertRowCol(d, {
        type: 'row',
        index: 0,
        count: 1,
        direction: 'lefttop',
        id: 's1',
      } as never),
    );
    expect(sheet(ctx).rowIds).toBeUndefined();
    expect(sheet(ctx).data).toHaveLength(11);
  });

  it('deleted rows and columns drop their IDs', () => {
    const { ctx } = runRecipe(withIds(), (d) => {
      deleteRowCol(d, { type: 'row', start: 1, end: 2, id: 's1' } as never);
      deleteRowCol(d, { type: 'column', start: 0, end: 0, id: 's1' } as never);
    });
    expect(sheet(ctx).rowIds).toEqual(['r0', 'r3', 'r4']);
    expect(sheet(ctx).colIds).toEqual(['c1', 'c2']);
  });

  it('a grid that grew or shrank at the end gets its ID lists fitted there', () => {
    setActiveAxisIds(source(['t1', 't2'], ['u1']));
    const { ctx } = runRecipe(withIds(), (d) => {
      const data = d.luckysheetfile[0].data!;
      data.push([null, null, null], [null, null, null]);
      for (const row of data) row.push(null);
      fitAxisIds(d.luckysheetfile);
    });
    expect(sheet(ctx).rowIds).toEqual([
      'r0',
      'r1',
      'r2',
      'r3',
      'r4',
      't1',
      't2',
    ]);
    expect(sheet(ctx).colIds).toEqual(['c0', 'c1', 'c2', 'u1']);
    const shrunk = runRecipe(ctx, (d) => {
      d.luckysheetfile[0].data!.splice(5, 2);
      fitAxisIds(d.luckysheetfile);
    }).ctx;
    expect(sheet(shrunk).rowIds).toEqual(['r0', 'r1', 'r2', 'r3', 'r4']);
  });

  it('a permutation moves cells, row settings, formula positions and links with their rows, in the same grid', () => {
    let ctx = withIds();
    ctx = runRecipe(ctx, (d) => {
      updateCell(d, 0, 0, null, 'first');
      updateCell(d, 4, 1, null, '=A1');
      const s = d.luckysheetfile[0];
      s.config = { ...s.config, rowlen: { 0: 40 } };
      s.hyperlink = {
        '0_0': { linkType: 'webpage', linkAddress: 'x' },
      } as never;
    }).ctx;
    const grid = sheet(ctx).data;
    const { ctx: next } = runRecipe(ctx, (d) =>
      permuteAxis(d, d.luckysheetfile[0], 'rows', [
        'r4',
        'r1',
        'r2',
        'r3',
        'r0',
      ]),
    );
    const s = sheet(next);
    expect(s.rowIds).toEqual(['r4', 'r1', 'r2', 'r3', 'r0']);
    expect(s.data![4][0]).toMatchObject({ v: 'first' });
    expect(s.data![0][1]).toMatchObject({ f: '=A1' });
    expect(s.config?.rowlen).toEqual({ 4: 40 });
    expect(Object.keys(s.hyperlink ?? {})).toEqual(['4_0']);
    expect(s.calcChain).toEqual([{ r: 0, c: 1, id: 's1' }]);
    expect(grid).not.toBe(s.data);
  });

  it('a sort of whole rows reorders the row IDs; a sort of some columns does not', () => {
    let ctx = withIds(5, 3);
    ctx = runRecipe(ctx, (d) => {
      ['3', '1', '2'].forEach((v, r) => updateCell(d, r, 0, null, v));
      ['x3', 'x1', 'x2'].forEach((v, r) => updateCell(d, r, 1, null, v));
    }).ctx;
    const select = (d: Context, column: [number, number]) => {
      d.luckysheet_select_save = [
        { row: [0, 2], column, row_focus: 0, column_focus: 0 } as never,
      ];
    };
    const whole = runRecipe(ctx, (d) => {
      select(d, [0, 2]);
      sortSelection(d, true, 0);
    }).ctx;
    expect(sheet(whole).rowIds).toEqual(['r1', 'r2', 'r0', 'r3', 'r4']);
    expect(sheet(whole).data![0][1]).toMatchObject({ v: 'x1' });
    const part = runRecipe(ctx, (d) => {
      select(d, [0, 0]);
      sortSelection(d, true, 0);
    }).ctx;
    expect(sheet(part).rowIds).toEqual(['r0', 'r1', 'r2', 'r3', 'r4']);
    expect(sheet(part).data![0][0]).toMatchObject({ v: '1' });
    expect(sheet(part).data![0][1]).toMatchObject({ v: 'x3' });
  });

  it('moveIds moves a block down and up, replacing the list', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    expect(moveIds(ids, 0, 2, 2)).toEqual(['c', 'd', 'a', 'b', 'e']);
    expect(moveIds(ids, 3, 2, 0)).toEqual(['d', 'e', 'a', 'b', 'c']);
    expect(ids).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});
