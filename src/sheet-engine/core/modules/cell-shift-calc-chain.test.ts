/* eslint-disable @typescript-eslint/no-explicit-any */
import { applyPatches, enablePatches, produceWithPatches } from 'immer';
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { deleteCellsShift, insertCellsShift } from './cell-shift';
import { updateCell } from './cell';
import {
  execFunctionGroup,
  groupValuesRefresh,
  runFormulaEvalChunk,
} from './formula';
import {
  planHistoryPatches,
  reregisterRestoredFormulas,
} from './history-calc-chain';

enablePatches();
beforeAll(() => loadLocale('en'));

const produceP = produceWithPatches as unknown as (
  base: any,
  recipe: (d: any) => void,
) => [any, any[], any[]];

// TEC-3426: inserting or deleting cells and shifting moved the cells but not
// their calc chain entries. The chain decides what is recalculated, so a moved
// formula stopped updating and its entry pointed at a cell with no formula.

const sheet = (id: string, order: number) => ({
  id,
  name: id === 's1' ? 'Sheet1' : 'Sheet2',
  order,
  status: order === 0 ? 1 : 0,
  data: Array.from({ length: 8 }, () => Array(10).fill(null)),
  config: {},
  calcChain: [],
  row: 8,
  column: 10,
});

const makeCtx = () => {
  const ctx: any = defaultContext({
    globalCache: { undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  ctx.luckysheetfile = [sheet('s1', 0), sheet('s2', 1)];
  ctx.currentSheetId = 's1';
  ctx.config = ctx.luckysheetfile[0].config;
  ctx.hooks = {};
  ctx.luckysheet_select_save = [
    { row: [0, 0], column: [0, 0], row_focus: 0, column_focus: 0 },
  ];
  return ctx;
};

const settle = (ctx: any) => {
  while (ctx.formulaAsyncEval) {
    if (runFormulaEvalChunk(ctx, ctx.formulaAsyncEval, 50)) {
      ctx.formulaAsyncEval = null;
      ctx.isFormulaCalculating = false;
    }
  }
  groupValuesRefresh(ctx);
};

const commit = (ctx: any, r: number, c: number, value: unknown) => {
  updateCell(ctx, r, c, null, value);
  settle(ctx);
};

const recalcAll = (ctx: any) => {
  execFunctionGroup(
    ctx,
    null as any,
    null as any,
    null,
    undefined,
    undefined,
    true,
  );
  settle(ctx);
};

const cellAt = (ctx: any, r: number, c: number) =>
  ctx.luckysheetfile[0].data[r]?.[c];

const chain = (ctx: any, index = 0) =>
  (ctx.luckysheetfile[index].calcChain ?? [])
    .map((e: any) => `${e.r}_${e.c}_${e.id}`)
    .sort();

// A1 holds 5 and is never moved: shifted formulas keep their text, so they
// still read it.
const cases = [
  {
    name: 'insert, shift down',
    shift: insertCellsShift,
    direction: 'down',
    selected: { row: [1, 1], column: [1, 1] },
    from: [1, 1],
    to: [2, 1],
  },
  {
    name: 'insert, shift right',
    shift: insertCellsShift,
    direction: 'right',
    selected: { row: [1, 1], column: [1, 1] },
    from: [1, 1],
    to: [1, 2],
  },
  {
    name: 'delete, shift up',
    shift: deleteCellsShift,
    direction: 'up',
    selected: { row: [1, 1], column: [1, 1] },
    from: [2, 1],
    to: [1, 1],
  },
  {
    name: 'delete, shift left',
    shift: deleteCellsShift,
    direction: 'left',
    selected: { row: [1, 1], column: [1, 1] },
    from: [1, 2],
    to: [1, 1],
  },
] as const;

const shiftOneFormula = (test: (typeof cases)[number]) => {
  const ctx = makeCtx();
  commit(ctx, 0, 0, 5);
  commit(ctx, test.from[0], test.from[1], '=A1*2');
  (test.shift as any)(ctx, test.direction, test.selected);
  expect(cellAt(ctx, test.to[0], test.to[1])?.f).toBe('=A1*2');
  return ctx;
};

describe.each(cases)('$name moves the calc chain with the cells', (test) => {
  it('has one entry, at the formula’s new position', () => {
    const ctx = shiftOneFormula(test);
    expect(chain(ctx)).toEqual([`${test.to[0]}_${test.to[1]}_s1`]);
  });

  it('recalculates the moved formula when its input is edited', () => {
    const ctx = shiftOneFormula(test);
    commit(ctx, 0, 0, 7);
    expect(cellAt(ctx, test.to[0], test.to[1]).v).toBe(14);
  });

  it('recalculates the moved formula on a forced full pass', () => {
    const ctx = shiftOneFormula(test);
    cellAt(ctx, 0, 0).v = 9;
    recalcAll(ctx);
    expect(cellAt(ctx, test.to[0], test.to[1]).v).toBe(18);
  });

  it('puts the entry back on undo', () => {
    const base = makeCtx();
    commit(base, 0, 0, 5);
    commit(base, test.from[0], test.from[1], '=A1*2');
    const [shifted, , inverse] = produceP(base, (d: any) => {
      (test.shift as any)(d, test.direction, test.selected);
    });

    const plan = planHistoryPatches(inverse);
    const undone: any = produceP(
      applyPatches(shifted, plan.patches),
      (d: any) => reregisterRestoredFormulas(d, plan.restored!),
    )[0];

    expect(chain(undone)).toEqual([`${test.from[0]}_${test.from[1]}_s1`]);
  });
});

describe('cell shift calc chain', () => {
  it('drops the entry of a deleted formula', () => {
    const ctx = makeCtx();
    commit(ctx, 1, 1, '=1+1');

    deleteCellsShift(ctx, 'up', { row: [1, 1], column: [1, 1] });

    expect(chain(ctx)).toEqual([]);
  });

  it('drops the entry of a formula pushed off the grid', () => {
    const ctx = makeCtx();
    commit(ctx, 7, 1, '=1+1');

    insertCellsShift(ctx, 'down', { row: [1, 1], column: [1, 1] });

    expect(chain(ctx)).toEqual([]);
  });

  it('keeps entries outside the shifted block and on other sheets', () => {
    const ctx = makeCtx();
    commit(ctx, 0, 1, '=1+1'); // above the block
    commit(ctx, 3, 2, '=2+2'); // beside it
    commit(ctx, 1, 1, '=3+3'); // inside it
    ctx.currentSheetId = 's2';
    commit(ctx, 1, 1, '=4+4');
    ctx.currentSheetId = 's1';

    insertCellsShift(ctx, 'down', { row: [1, 2], column: [1, 1] });

    expect(chain(ctx)).toEqual(['0_1_s1', '3_1_s1', '3_2_s1']);
    expect(chain(ctx, 1)).toEqual(['1_1_s2']);
  });

  // The workbook syncs the chain to Yjs from an effect keyed on the array.
  it('replaces the array when an entry moves, and only then', () => {
    const ctx = makeCtx();
    commit(ctx, 0, 1, '=1+1');
    commit(ctx, 4, 4, 'text');
    const before = ctx.luckysheetfile[0].calcChain;

    insertCellsShift(ctx, 'down', { row: [3, 3], column: [4, 4] });
    expect(ctx.luckysheetfile[0].calcChain).toBe(before);

    insertCellsShift(ctx, 'down', { row: [0, 0], column: [1, 1] });
    expect(ctx.luckysheetfile[0].calcChain).not.toBe(before);
    expect(chain(ctx)).toEqual(['1_1_s1']);
  });
});
