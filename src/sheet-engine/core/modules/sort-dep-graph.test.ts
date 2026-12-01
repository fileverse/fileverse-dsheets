/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { sortSelection } from './sort';
import { updateCell } from './cell';
import { groupValuesRefresh, runFormulaEvalChunk } from './formula';

beforeAll(() => loadLocale('en'));

// TEC-3426: sorting moves formula rows without evaluating them, like cell
// shift (K62). Their edges in the dependency index stayed keyed by the cells
// they left, and the cycle check followed them: a formula could show #CIRC!
// with no cycle.

const makeCtx = () => {
  const ctx: any = defaultContext({
    globalCache: { undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  ctx.luckysheetfile = [
    {
      id: 's1',
      name: 'Sheet1',
      order: 0,
      status: 1,
      data: Array.from({ length: 8 }, () => Array(10).fill(null)),
      config: {},
      calcChain: [],
      row: 8,
      column: 10,
    },
  ];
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

const shown = (ctx: any, r: number, c: number) =>
  ctx.luckysheetfile[0].data[r]?.[c]?.v;
const formula = (ctx: any, r: number, c: number) =>
  ctx.luckysheetfile[0].data[r]?.[c]?.f;

describe('sort keeps no stale dependency edges', () => {
  it('a formula that sorted away from B1 does not make a later formula on B1 look like a cycle', () => {
    // A1 2, B1 =D1; A2 1, B2 7. Sorting A1:B2 ascending by A puts 7 on B1 and
    // =D1 on B2. D1 =SUM(B1:B1) then reads only the plain 7.
    const ctx = makeCtx();
    commit(ctx, 0, 0, 2);
    commit(ctx, 0, 1, '=D1');
    commit(ctx, 1, 0, 1);
    commit(ctx, 1, 1, 7);
    ctx.luckysheet_select_save = [
      { row: [0, 1], column: [0, 1], row_focus: 0, column_focus: 0 },
    ];

    sortSelection(ctx, true, 0);
    expect(shown(ctx, 0, 1)).toBe(7);
    expect(formula(ctx, 1, 1)).toBe('=D2');
    commit(ctx, 0, 3, '=SUM(B1:B1)');

    expect(shown(ctx, 0, 3)).toBe(7);
  });

  it('drops the index and clears the flag, so the next pass rebuilds it', () => {
    const ctx = makeCtx();
    commit(ctx, 0, 0, 2);
    commit(ctx, 0, 1, '=D1');
    commit(ctx, 1, 0, 1);
    commit(ctx, 1, 1, 7);
    expect(ctx.formulaCache.depsByCell.size).toBeGreaterThan(0);
    ctx.luckysheet_select_save = [
      { row: [0, 1], column: [0, 1], row_focus: 0, column_focus: 0 },
    ];

    sortSelection(ctx, true, 0);

    expect(ctx.formulaCache.depsByCell.size).toBe(0);
    expect(ctx.formulaCache.revDepsByCell.size).toBe(0);
    expect(ctx.formulaCache.depGraphComplete).toBe(false);
  });
});
