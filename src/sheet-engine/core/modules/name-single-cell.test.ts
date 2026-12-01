/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { updateCell } from './cell';
import { groupValuesRefresh, runFormulaEvalChunk } from './formula';
import { evalFormulasInSnapshot } from './formula-snapshot-eval';

beforeAll(() => loadLocale('en'));

// TEC-3426: =SUM(Rate) over a name covering one empty cell gave #ERROR; over
// two empty cells it gave 0.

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
      data: Array.from({ length: 6 }, () => Array(4).fill(null)),
      config: {},
      calcChain: [],
      row: 6,
      column: 4,
    },
  ];
  ctx.currentSheetId = 's1';
  ctx.config = ctx.luckysheetfile[0].config;
  ctx.hooks = {};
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

const named = (rows: [number, number]) => [
  {
    id: 'n1',
    name: 'Rate',
    sheetId: 's1',
    range: { row: rows, column: [0, 0] as [number, number] },
    scope: 'workbook',
  },
];

const evaluate = (ctx: any, f: string) => {
  updateCell(ctx, 0, 2, null, f);
  settle(ctx);
  return ctx.luckysheetfile[0].data[0][2]?.v;
};

describe('a formula over a name that covers empty cells', () => {
  it('SUM over a name of two empty cells is 0', () => {
    const ctx = makeCtx();
    ctx.definedNames = named([1, 2]);
    expect(evaluate(ctx, '=SUM(Rate)')).toBe(0);
  });

  it('SUM over a name of one empty cell is 0, as SUM of that cell is', () => {
    const plain = makeCtx();
    expect(evaluate(plain, '=SUM(A2)')).toBe(0);
    const ctx = makeCtx();
    ctx.definedNames = named([1, 1]);
    expect(evaluate(ctx, '=SUM(Rate)')).toBe(0);
  });

  it('SUM over a name of one filled cell is its value', () => {
    const ctx = makeCtx();
    ctx.luckysheetfile[0].data[1][0] = {
      v: 7,
      m: '7',
      ct: { fa: 'General', t: 'n' },
    };
    ctx.definedNames = named([1, 1]);
    expect(evaluate(ctx, '=SUM(Rate)')).toBe(7);
  });

  it('other functions over a one-cell name of an empty cell do not error', () => {
    const ctx = makeCtx();
    ctx.definedNames = named([1, 1]);
    expect(evaluate(ctx, '=Rate+1')).toBe(1);
    const plain = makeCtx();
    // Same answer as the cell reference the name stands for.
    expect(evaluate(ctx, '=COUNT(Rate)')).toBe(evaluate(plain, '=COUNT(A2)'));
    expect(evaluate(ctx, '=MAX(Rate)')).toBe(evaluate(plain, '=MAX(A2)'));
  });

  it('worker evaluator: SUM over a name of one empty cell is 0', () => {
    const ctx = makeCtx();
    const output = evalFormulasInSnapshot({
      sheets: [{ id: 's1', name: 'Sheet1', data: ctx.luckysheetfile[0].data }],
      execFunctionGlobalData: {},
      definedNames: [
        { name: 'Rate', sheetId: 's1', range: { row: [1, 1], column: [0, 0] } },
      ],
      formulas: [{ r: 0, c: 2, id: 's1', calc_funcStr: '=SUM(Rate)' }],
    } as any);
    expect(output.results[0].v).toBe(0);
  });
});
