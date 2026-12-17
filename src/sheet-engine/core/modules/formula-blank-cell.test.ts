/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { execfunction } from './formula';

beforeAll(() => loadLocale('en'));

const makeCtx = (a1: any) => {
  const ctx: any = defaultContext({
    globalCache: { undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  const grid = Array.from({ length: 10 }, () =>
    Array.from({ length: 10 }, () => null as any),
  );
  grid[0][0] = a1;
  grid[0][1] = { v: 5, m: '5', ct: { fa: 'General', t: 'n' } };
  ctx.luckysheetfile = [
    { id: 's1', name: 'Sheet1', order: 0, status: 1, data: grid, config: {}, calcChain: [] },
  ];
  ctx.currentSheetId = 's1';
  ctx.config = {};
  ctx.hooks = {};
  ctx.definedNames = [];
  return ctx;
};

const run = (a1: any, f: string) =>
  (execfunction(makeCtx(a1), f, 5, 5, 's1', undefined, false, true) as any)[1];

// every shape of "nothing in A1"
const BLANKS: Record<string, any> = {
  'no cell': null,
  'empty object': {},
  'v null': { v: null, m: null },
  'v empty string': { v: '', m: '' },
};

// Google Sheets behaviour for a truly empty cell.
const MATRIX: [string, unknown][] = [
  ['=ISBLANK(A1)', true],
  ['=LEN(A1)', 0],
  ['=ISNUMBER(A1)', false],
  ['=ISTEXT(A1)', false],
  ['=ISDATE(A1)', false],
  ['=A1+1', 1],
  ['=A1*2', 0],
  ['=A1-1', -1],
  ['=A1&"x"', 'x'],
  ['=A1=""', true],
  ['=A1=0', true],
  ['=A1<>""', false],
  ['=A1>0', false],
  ['=A1<1', true],
  ['=IF(A1,"y","n")', 'n'],
  ['=SUM(A1,B1)', 5],
  ['=SUM(A1:B1)', 5],
  ['=COUNT(A1:B1)', 1],
  ['=COUNTA(A1:B1)', 1],
  ['=COUNTBLANK(A1:B1)', 1],
  ['=AVERAGE(A1:B1)', 5],
];

describe('empty cell reference', () => {
  for (const [label, cell] of Object.entries(BLANKS)) {
    describe(label, () => {
      for (const [f, want] of MATRIX) {
        it(`${f} -> ${JSON.stringify(want)}`, () => {
          expect(run(cell, f)).toEqual(want);
        });
      }
    });
  }

  it('a real zero is not blank', () => {
    const zero = { v: 0, m: '0', ct: { fa: 'General', t: 'n' } };
    expect(run(zero, '=ISBLANK(A1)')).toBe(false);
    expect(run(zero, '=ISNUMBER(A1)')).toBe(true);
    expect(run(zero, '=LEN(A1)')).toBe(1);
  });

  it('a text cell is not blank', () => {
    const t = { v: 'ab', m: 'ab', ct: { fa: 'General', t: 's' } };
    expect(run(t, '=ISBLANK(A1)')).toBe(false);
    expect(run(t, '=LEN(A1)')).toBe(2);
    expect(run(t, '=A1=0')).toBe(false);
  });
});
