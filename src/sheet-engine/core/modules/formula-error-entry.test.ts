/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { normalizedCellAttr, setCellValue, updateCell } from './cell';
import {
  execfunction,
  groupValuesRefresh,
  runFormulaEvalChunk,
} from './formula';

// Parity with Google Sheets for typed formula errors: docs/parity run 045,
// entry.error.* and entry.hyperlink.* (TEC-3505, groups E1 to E4, E6, X1, H2).

const makeCtx = () => {
  const ctx: any = defaultContext({
    globalCache: { undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  const grid = Array.from({ length: 20 }, () =>
    Array.from({ length: 10 }, () => null as any),
  );
  ctx.luckysheetfile = [
    {
      id: 's1',
      name: 'Sheet1',
      order: 0,
      status: 1,
      data: grid,
      config: {},
      calcChain: [],
    },
  ];
  ctx.currentSheetId = 's1';
  ctx.config = {};
  ctx.hooks = {};
  ctx.definedNames = [];
  return ctx;
};

const run = (f: string) =>
  (execfunction(makeCtx(), f, 8, 0, 's1', undefined, false, true) as any)[1];

beforeAll(() => loadLocale('en'));

describe('formula errors show the code Google Sheets shows (E1, E2, E4)', () => {
  it.each([
    ['=1/0', '#DIV/0!'],
    ['=-1/0', '#DIV/0!'],
    ['=NA()', '#N/A'],
    ['=NOSUCH()', '#NAME?'],
    ['=A0', '#ERROR!'],
    ['="a"+1', '#VALUE!'],
    ['=SQRT(-1)', '#NUM!'],
    ['=VALUE("x")', '#VALUE!'],
    ['=VALUE("abc!")', '#VALUE!'],
    ['=INDEX(B1:B2,5)', '#NUM!'],
    ['=INDEX(B1:B2,5,1)', '#NUM!'],
    ['=1/0+NA()', '#DIV/0!'],
    ['=NA()+1/0', '#N/A'],
    ['=NA()&"x"', '#N/A'],
    ['=1/0=1', '#DIV/0!'],
  ])('%s is %s', (formula, shown) => {
    expect(run(formula)).toBe(shown);
  });

  it.each([
    ['=VALUE("12")', 12],
    ['=VALUE("")', 0],
    ['=1/2', 0.5],
  ])('%s is still %s', (formula, shown) => {
    expect(run(formula)).toBe(shown);
  });
});

describe('an error is caught by the functions that read errors (E3)', () => {
  it.each([
    ['=IFERROR(1/0,"ok")', 'ok'],
    ['=IFERROR(NA(),"ok")', 'ok'],
    ['=IFERROR(VALUE("x"),"ok")', 'ok'],
    ['=IFERROR(5,"ok")', 5],
    ['=ISERROR(1/0)', true],
    ['=ISERR(1/0)', true],
    ['=ISNA(NA())', true],
    ['=ISERROR(5)', false],
  ])('%s is %s', (formula, shown) => {
    expect(run(formula)).toBe(shown);
  });
});

describe('HYPERLINK shows its label (H2)', () => {
  it.each([
    ['=HYPERLINK("https://example.com","x")', 'x'],
    ['=HYPERLINK("https://example.com")', 'https://example.com'],
    ['=hyperlink("https://example.com","x")', 'x'],
    ['=HYPERLINK("https://example.com",NA())', '#N/A'],
  ])('%s is %s', (formula, shown) => {
    expect(run(formula)).toBe(shown);
  });
});

describe('an error a formula returns is centred (E6)', () => {
  const resultCell = (value: string, start: any) => {
    const d: any[][] = [[start ? JSON.parse(JSON.stringify(start)) : null]];
    setCellValue(makeCtx(), 0, 0, d as any, { v: value, f: '=1/0' } as any);
    return d[0][0];
  };

  // A blank cell the toolbar has formatted: the format puts ht 2 (right) on it.
  const formatted = (fa: string) => ({ ct: { fa, t: 'n' }, ht: 2, v: null });

  it.each([
    '#DIV/0!',
    '#N/A',
    '#NAME?',
    '#NUM!',
    '#REF!',
    '#VALUE!',
    '#ERROR!',
  ])('%s is an error cell, drawn centred', (code) => {
    const c = resultCell(code, null);
    expect(c.ct.t).toBe('e');
    expect(normalizedCellAttr(c, 'ht')).toBe('0');
  });

  it('is centred in a currency or Number cell too', () => {
    const currency = resultCell('#DIV/0!', formatted('"$"#,##0.00'));
    const number = resultCell('#DIV/0!', formatted('#,##0.00'));
    expect(normalizedCellAttr(currency, 'ht')).toBe('0');
    expect(normalizedCellAttr(number, 'ht')).toBe('0');
  });

  it('keeps an explicit alignment', () => {
    const c = resultCell('#DIV/0!', null);
    c.ht = 1;
    expect(normalizedCellAttr(c, 'ht')).toBe('1');
  });

  it('centres a typed #DIV/0!, also in a currency cell', () => {
    const d: any[][] = [
      [{ ct: { fa: '"$"#,##0.00', t: 'n' }, ht: 2, v: null }],
    ];
    setCellValue(makeCtx(), 0, 0, d as any, '#DIV/0!');
    expect(normalizedCellAttr(d[0][0], 'ht')).toBe('0');
  });

  it('keeps an error in a Plain text cell on the left', () => {
    const c = resultCell('#DIV/0!', { ct: { fa: '@', t: 's' }, v: null });
    expect(normalizedCellAttr(c, 'ht')).toBe('1');
  });

  it('leaves error text that was typed as text on the left', () => {
    const d: any[][] = [[null]];
    setCellValue(makeCtx(), 0, 0, d as any, "'#DIV/0!");
    expect(normalizedCellAttr(d[0][0], 'ht')).toBe('1');
  });
});

describe('text from a formula in a currency cell is on the left (X1)', () => {
  it('drops the right alignment the currency format put on the blank cell', () => {
    const d: any[][] = [
      [{ ct: { fa: '"$"#,##0.00', t: 'n' }, ht: 2, v: null }],
    ];
    setCellValue(
      makeCtx(),
      0,
      0,
      d as any,
      { v: 'ok', f: '=IFERROR(1/0,"ok")' } as any,
    );
    expect(d[0][0].v).toBe('ok');
    expect(normalizedCellAttr(d[0][0], 'ht')).toBe('1');
  });
});

describe('a formula that reads its own cell, typed over a formula (blocked case)', () => {
  const settle = (ctx: any) => {
    while (ctx.formulaAsyncEval) {
      if (runFormulaEvalChunk(ctx, ctx.formulaAsyncEval, 50)) {
        ctx.formulaAsyncEval = null;
        ctx.isFormulaCalculating = false;
      }
    }
    groupValuesRefresh(ctx);
  };

  it.each(['=1>2', '=1=1', '=SUM(1,2)', 'x', '5'])(
    '=A9 typed in A9 over %s is kept, as #CIRC!',
    (first) => {
      const ctx = makeCtx();
      ctx.luckysheet_select_save = [
        { row: [8, 8], column: [0, 0], row_focus: 8, column_focus: 0 },
      ];
      updateCell(ctx, 8, 0, null, first);
      settle(ctx);
      updateCell(ctx, 8, 0, null, '=A9');
      settle(ctx);
      const cell = ctx.luckysheetfile[0].data[8][0];
      expect(cell.f).toBe('=A9');
      expect(cell.v).toBe('#CIRC!');
    },
  );
});

describe('a value written over an error is no longer centred (N4, N2)', () => {
  const over = (value: any, start: any) => {
    const d: any[][] = [[JSON.parse(JSON.stringify(start))]];
    setCellValue(makeCtx(), 0, 0, d as any, value);
    return d[0][0];
  };
  const errorCell = {
    f: '=1/0',
    v: '#DIV/0!',
    m: '#DIV/0!',
    ct: { fa: 'General', t: 'e' },
  };

  it.each([0, 5, 'abc', 'x'])('%j over an error is not centred', (value) => {
    const c = over(value, { ...errorCell, f: undefined });
    expect(c.ct.t).not.toBe('e');
    expect(normalizedCellAttr(c, 'ht')).not.toBe('0');
  });

  it('clearing an error leaves a non-error cell', () => {
    const c = over('', { ...errorCell, f: undefined });
    expect(c?.ct?.t).not.toBe('e');
    expect(normalizedCellAttr(c, 'ht')).not.toBe('0');
  });

  it('a formula returning nothing, in a number format, is not right-aligned', () => {
    const c = over('', { ct: { fa: '0.00', t: 'n' }, ht: 2, f: '=""' });
    expect(c.ht).toBeUndefined();
  });
});
