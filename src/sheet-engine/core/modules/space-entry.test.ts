/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { setCellValue, updateCell } from './cell';
import { execfunction } from './formula';

// Parity with Google Sheets for a lone space: docs/parity run 045,
// entry.empty.* (TEC-3505). Google keeps " " as text: LEN is 1, ISBLANK FALSE.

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
  ctx.config = {};
  ctx.hooks = {};
  ctx.luckysheet_select_save = [
    { row: [2, 2], column: [0, 0], row_focus: 2, column_focus: 0 },
  ];
  return ctx;
};

beforeAll(() => loadLocale('en'));

describe('a typed lone space is kept as text', () => {
  it.each([' ', '  ', '\u00a0'])('%j is a one-or-more-space string', (text) => {
    const ctx = makeCtx();
    updateCell(ctx, 2, 0, null, text);
    const cell = ctx.luckysheetfile[0].data[2][0];
    expect(cell?.v).toBe(text.replace(/\u00a0/g, ' '));
    expect(cell?.ct?.t).not.toBe('n');
  });

  it('is not blank to a formula: LEN is 1', () => {
    const ctx = makeCtx();
    updateCell(ctx, 2, 0, null, ' ');
    expect(
      (
        execfunction(ctx, '=LEN(A3)', 4, 3, 's1', undefined, false, true) as any
      )[1],
    ).toBe(1);
    expect(
      (
        execfunction(
          ctx,
          '=ISBLANK(A3)',
          4,
          3,
          's1',
          undefined,
          false,
          true,
        ) as any
      )[1],
    ).toBe(false);
  });

  it('leaves an empty commit on an empty cell empty', () => {
    const ctx = makeCtx();
    updateCell(ctx, 2, 0, null, '');
    expect(ctx.luckysheetfile[0].data[2][0]).toBeNull();
  });

  it('clears a cell when "" is committed over it', () => {
    const d: any[][] = [[{ v: 'x', m: 'x', ct: { fa: 'General', t: 'g' } }]];
    setCellValue(makeCtx(), 0, 0, d as any, '');
    expect(d[0][0]?.v).toBeUndefined();
  });
});
