/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { evalFormulasInSnapshot } from './formula-snapshot-eval';
import { updateCell } from './cell';
import { groupValuesRefresh, runFormulaEvalChunk } from './formula';

beforeAll(() => loadLocale('en'));

// TEC-3426: a range on another sheet skipped the formula's own row and column
// position, as if it were the formula cell itself. From Sheet1!A2,
// =SUM(Sheet2!A1:A3) over 1, 10, 100 gave 101, not 111.

const makeCtx = () => {
  const grid = () => Array.from({ length: 6 }, () => Array(4).fill(null));
  const ctx: any = defaultContext({
    globalCache: { undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  const sheet = (id: string, name: string, order: number) => ({
    id,
    name,
    order,
    status: order === 0 ? 1 : 0,
    data: grid(),
    config: {},
    calcChain: [],
    row: 6,
    column: 4,
  });
  ctx.luckysheetfile = [sheet('s1', 'Sheet1', 0), sheet('s2', 'Sheet2', 1)];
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

const withValues = () => {
  const ctx = makeCtx();
  [1, 10, 100].forEach((v, r) => {
    ctx.luckysheetfile[1].data[r][0] = {
      v,
      m: String(v),
      ct: { fa: 'General', t: 'n' },
    };
  });
  return ctx;
};

const shown = (ctx: any, r: number, c: number) =>
  ctx.luckysheetfile[0].data[r]?.[c]?.v;

describe('a range on another sheet includes the cell at the formula position', () => {
  it('main thread: =SUM(Sheet2!A1:A3) from Sheet1!A2 gives 111', () => {
    const ctx = withValues();
    updateCell(ctx, 1, 0, null, '=SUM(Sheet2!A1:A3)');
    settle(ctx);
    expect(shown(ctx, 1, 0)).toBe(111);
  });

  it('main thread: a formula that reads its own range on the same sheet still skips itself', () => {
    const ctx = makeCtx();
    [1, 10].forEach((v, r) => {
      ctx.luckysheetfile[0].data[r][0] = {
        v,
        m: String(v),
        ct: { fa: 'General', t: 'n' },
      };
    });
    updateCell(ctx, 2, 0, null, '=SUM(A1:A3)');
    settle(ctx);
    expect(shown(ctx, 2, 0)).toBe('#CIRC!');
  });

  it('main thread: a named range on another sheet includes the cell at the formula position', () => {
    const ctx = withValues();
    ctx.luckysheetfile[0].data[1][1] = null;
    ctx.definedNames = [
      {
        id: 'n1',
        name: 'Rates',
        sheetId: 's2',
        range: { row: [0, 2], column: [0, 0] },
        scope: 'workbook',
      },
    ];
    updateCell(ctx, 1, 0, null, '=SUM(Rates)');
    settle(ctx);
    expect(shown(ctx, 1, 0)).toBe(111);
  });

  it('worker evaluator: =SUM(Sheet2!A1:A3) from Sheet1!A2 gives 111', () => {
    const ctx = withValues();
    const output = evalFormulasInSnapshot({
      sheets: ctx.luckysheetfile.map((s: any) => ({
        id: s.id,
        name: s.name,
        data: s.data,
      })),
      execFunctionGlobalData: {},
      formulas: [{ r: 1, c: 0, id: 's1', calc_funcStr: '=SUM(Sheet2!A1:A3)' }],
    } as any);
    expect(output.results[0].v).toBe(111);
  });

  it('worker evaluator: a named range on another sheet gives 111', () => {
    const ctx = withValues();
    const output = evalFormulasInSnapshot({
      sheets: ctx.luckysheetfile.map((s: any) => ({
        id: s.id,
        name: s.name,
        data: s.data,
      })),
      execFunctionGlobalData: {},
      definedNames: [
        {
          name: 'Rates',
          sheetId: 's2',
          range: { row: [0, 2], column: [0, 0] },
        },
      ],
      formulas: [{ r: 1, c: 0, id: 's1', calc_funcStr: '=SUM(Rates)' }],
    } as any);
    expect(output.results[0].v).toBe(111);
  });
});
