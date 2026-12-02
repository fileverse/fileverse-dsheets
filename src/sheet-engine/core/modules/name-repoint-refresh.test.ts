/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { updateCell } from './cell';
import {
  groupValuesRefresh,
  refreshFormulasUsingDefinedNames,
  runFormulaEvalChunk,
} from './formula';
import { addDefinedName, updateDefinedName } from './namedRanges';

beforeAll(() => loadLocale('en'));

// TEC-3426: formulas using a named range kept the old result after the name
// was repointed; the refresh ran only formulas whose ranges held an updated
// cell, and nothing in the new range had been updated.

const numberCell = (v: number) => ({
  v,
  m: String(v),
  ct: { fa: 'General', t: 'n' },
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
  const data = Array.from({ length: 8 }, () => Array(6).fill(null));
  // A1:A2 = 1, 2; B1:B2 = 10, 20
  data[0][0] = numberCell(1);
  data[1][0] = numberCell(2);
  data[0][1] = numberCell(10);
  data[1][1] = numberCell(20);
  ctx.luckysheetfile = [
    {
      id: 's1',
      name: 'Sheet1',
      order: 0,
      status: 1,
      data,
      config: {},
      calcChain: [],
      row: 8,
      column: 6,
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

const shown = (ctx: any, r: number, c: number) =>
  ctx.luckysheetfile[0].data[r][c]?.v;

const withNamedSum = () => {
  const ctx = makeCtx();
  const added = addDefinedName(ctx, {
    name: 'Rate',
    sheetId: 's1',
    range: { row: [0, 1], column: [0, 0] },
  });
  if (!added.ok) throw new Error(added.error);
  updateCell(ctx, 0, 3, null, '=SUM(Rate)');
  settle(ctx);
  expect(shown(ctx, 0, 3)).toBe(3);
  return { ctx, id: added.namedRange.id };
};

describe('repointing a name refreshes the formulas that use it', () => {
  it('=SUM(Rate) follows the name to B1:B2', () => {
    const { ctx, id } = withNamedSum();
    const result = updateDefinedName(ctx, id, {
      range: { row: [0, 1], column: [1, 1] },
    });
    expect(result.ok).toBe(true);
    refreshFormulasUsingDefinedNames(ctx, ['Rate']);
    settle(ctx);
    expect(shown(ctx, 0, 3)).toBe(30);
  });

  it('a formula that does not use the name is left alone', () => {
    const { ctx, id } = withNamedSum();
    updateCell(ctx, 1, 3, null, '=SUM(A1:A2)');
    settle(ctx);
    updateDefinedName(ctx, id, { range: { row: [0, 1], column: [1, 1] } });
    refreshFormulasUsingDefinedNames(ctx, ['Rate']);
    settle(ctx);
    expect(shown(ctx, 0, 3)).toBe(30);
    expect(shown(ctx, 1, 3)).toBe(3);
  });

  it('a formula that uses the name and reads other cells refreshes too', () => {
    const { ctx, id } = withNamedSum();
    updateCell(ctx, 2, 3, null, '=SUM(Rate)+A1');
    settle(ctx);
    expect(shown(ctx, 2, 3)).toBe(4);
    updateDefinedName(ctx, id, { range: { row: [0, 1], column: [1, 1] } });
    refreshFormulasUsingDefinedNames(ctx, ['Rate']);
    settle(ctx);
    expect(shown(ctx, 2, 3)).toBe(31);
  });
});
