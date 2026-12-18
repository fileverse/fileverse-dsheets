/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { execfunction } from './formula';
import { evalFormulasInSnapshot } from './formula-snapshot-eval';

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

// Review follow-ups: shapes that must not read as blank, shapes that must read
// the same, and built-ins that read a blank by their parameter type.
const rich = {
  ct: { t: 'inlineStr', s: [{ v: 'line one' }, { v: '\nline two' }] },
};

describe('rich text with no `v` is not blank', () => {
  it.each([
    ['=LEN(A1)', 17],
    ['=ISBLANK(A1)', false],
    ['=ISTEXT(A1)', true],
    ['=A1&"!"', 'line one\nline two!'],
    ['=A1', 'line one\nline two'],
  ])('%s', (f, want) => {
    expect(run(rich, f)).toEqual(want);
  });
});

describe('a blank formula result reads the same live and after a reopen', () => {
  // A live engine holds no `v`; a reopened one holds `v: null`.
  const shapes: Record<string, any> = {
    'no v': { f: '=C1', ct: { fa: '$#,##0.00', t: 'n' } },
    'v null': { f: '=C1', v: null, m: null, ct: { fa: '$#,##0.00', t: 'n' } },
    'plain no v': { f: '=C1' },
    'plain v null': { f: '=C1', v: null },
  };
  for (const [label, cell] of Object.entries(shapes)) {
    it(label, () => {
      expect(run(cell, '=ISBLANK(A1)')).toBe(true);
      expect(run(cell, '=LEN(A1)')).toBe(0);
      expect(run(cell, '=ISNUMBER(A1)')).toBe(false);
      expect(run(cell, '=A1&"x"')).toBe('x');
      expect(run(cell, '=COUNT(A1:B1)')).toBe(1);
    });
  }

  it('a formula that returned "" is not blank', () => {
    const c = { f: '=""', v: '', m: '' };
    expect(run(c, '=ISBLANK(A1)')).toBe(false);
    expect(run(c, '=LEN(A1)')).toBe(0);
  });
});

describe('a one-cell range reads a blank as a blank', () => {
  it.each([
    ['=COUNTBLANK(A1:A1)', 1],
    ['=SUM(A1:A1)', 0],
  ])('%s', (f, want) => {
    expect(run(null, f)).toEqual(want);
  });
});

describe('a blank argument to built-ins, by parameter type', () => {
  it.each([
    ['=TYPE(A1)', 1],
    ['=YEAR(A1)', 1899],
    ['=MONTH(A1)', 12],
    ['=DAYS(A1,A1)', 0],
    ['=ABS(A1)', 0],
    ['=ROUND(A1,2)', 0],
    ['=UPPER(A1)', ''],
    ['=LEFT(A1,2)', ''],
    ['=CONCAT(A1,"b")', 'b'],
    ['=MAX(A1,-1)', -1],
    ['=MIN(A1,3)', 3],
    ['=PRODUCT(A1,5)', 5],
    ['=COUNT(A1)', 0],
    ['=AVERAGE(A1,B1)', 5],
    ['=AND(A1,TRUE)', true],
    ['=ISERROR(A1)', false],
  ])('%s -> %j', (f, want) => {
    expect(run(null, f)).toEqual(want);
  });
});

// The formula worker must read a blank the way the main thread does, or result
// repair would make clients overwrite each other's values.
const runInWorker = (a1: any, f: string) => {
  const grid = Array.from({ length: 10 }, () =>
    Array.from({ length: 10 }, () => null as any),
  );
  grid[0][0] = a1;
  grid[0][1] = { v: 5, m: '5', ct: { fa: 'General', t: 'n' } };
  const out = evalFormulasInSnapshot({
    sheets: [{ id: 's1', name: 'Sheet1', data: grid } as any],
    execFunctionGlobalData: {},
    formulas: [{ r: 5, c: 5, id: 's1', calc_funcStr: f } as any],
  });
  return out.results[0].v;
};

// The two evaluators word an error differently (#VALUE! vs #ERROR); that is
// not what this compares.
const sameResult = (v: unknown) =>
  typeof v === 'string' && v.startsWith('#') ? '#error' : v;

describe('the formula worker reads a blank like the main thread', () => {
  const cells: Record<string, any> = {
    ...BLANKS,
    'blank formula result, no v': { f: '=C1' },
    'blank formula result, v null': { f: '=C1', v: null },
    'rich text, no v': rich,
    'a real zero': { v: 0, m: '0', ct: { fa: 'General', t: 'n' } },
  };
  for (const [label, cell] of Object.entries(cells)) {
    it(label, () => {
      for (const [f] of MATRIX) {
        expect(sameResult(runInWorker(cell, f)), `${label} ${f}`).toEqual(
          sameResult(run(cell, f)),
        );
      }
    });
  }
});
