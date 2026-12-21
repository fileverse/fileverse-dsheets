/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { normalizedCellAttr, setCellValue } from './cell';
import { valueShowEs } from './format';

// Parity with Google Sheets for typed percentages: docs/parity run 042,
// entry.percentage.* (TEC-3504, groups P1 to P6).

const makeCtx = () => {
  const ctx = defaultContext({
    globalCache: { undoList: [], redoList: [] } as any,
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  ctx.luckysheetfile = [
    {
      id: 's',
      name: 's',
      order: 0,
      status: 1,
      data: [[null]],
      config: {},
      calcChain: [],
    },
  ] as any;
  ctx.currentSheetId = 's';
  return ctx;
};

const typeInto = (text: string, start: any = null) => {
  const d: any[][] = [[start ? JSON.parse(JSON.stringify(start)) : null]];
  setCellValue(makeCtx(), 0, 0, d as any, text);
  return { cell: d[0][0], d };
};

describe('typed percentages follow Google (run 042)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ['50%', '0%', '50%', 0.5],
    ['150%', '0%', '150%', 1.5],
    ['100000%', '0%', '100000%', 1000],
    ['-10%', '0%', '-10%', -0.1],
  ])('%s keeps the whole-number format (unchanged)', (text, fa, m, v) => {
    const { cell } = typeInto(text);
    expect(cell.ct.fa).toBe(fa);
    expect(cell.m).toBe(m);
    expect(cell.v).toBeCloseTo(v as number);
  });

  // P2
  it.each([
    ['0.5%', '0.50%', 0.005],
    ['.5%', '0.50%', 0.005],
  ])('%s has decimals, so it shows %s', (text, m, v) => {
    const { cell } = typeInto(text);
    expect(cell.ct.fa).toBe('0.00%');
    expect(cell.m).toBe(m);
    expect(cell.v).toBeCloseTo(v);
  });

  // P3
  it('-0% is 0%', () => {
    const { cell } = typeInto('-0%');
    expect(cell.m).toBe('0%');
    expect(Object.is(cell.v, -0)).toBe(false);
  });

  // P4
  it('(10%) is minus ten percent', () => {
    const { cell } = typeInto('(10%)');
    expect(cell.v).toBeCloseTo(-0.1);
    expect(cell.m).toBe('-10%');
    expect(cell.ct.fa).toBe('0%');
    expect(normalizedCellAttr(cell, 'ht')).toBe('2');
  });

  // P5
  it('1e2% is the number 1 in scientific format', () => {
    const { cell } = typeInto('1e2%');
    expect(cell.v).toBe(1);
    expect(cell.ct.fa).toBe('0.00E+00');
    expect(cell.m).toBe('1.00E+00');
  });

  // P1
  it('50 % with a space is text', () => {
    const { cell } = typeInto('50 %');
    expect(cell.v).toBe('50 %');
    expect(cell.m).toBe('50 %');
    expect(cell.ct.fa).not.toContain('%');
    expect(normalizedCellAttr(cell, 'ht')).toBe('1');
  });

  // the editor shows the shortest number
  it.each([
    ['0.5%', '0.5%'],
    ['.5%', '0.5%'],
    ['(10%)', '-10%'],
    ['1e2%', '1'],
    ['-0%', '0%'],
    ['50%', '50%'],
  ])('the editor opens %s as %s', (text, shown) => {
    const { d } = typeInto(text);
    expect(String(valueShowEs(0, 0, d as any))).toBe(shown);
  });
});

describe('a percentage over a formatted cell (run 043, R7 and R8)', () => {
  beforeAll(() => loadLocale('en'));

  const cellWith = (fa: string) => ({ ct: { fa, t: 'n' }, ht: 2, v: null });

  // R7
  it('1e2% over a Number cell keeps the Number format', () => {
    const { cell } = typeInto('1e2%', cellWith('#,##0.00'));
    expect(cell.ct.fa).toBe('#,##0.00');
    expect(cell.v).toBe(1);
    expect(cell.m).toBe('1.00');
  });

  it('1e2% over a General or percent cell is still scientific', () => {
    expect(typeInto('1e2%').cell.ct.fa).toBe('0.00E+00');
    expect(typeInto('1e2%', cellWith('0.00%')).cell.ct.fa).toBe('0.00E+00');
  });

  // R8
  it("(10%) over a percent cell keeps that cell's percent format", () => {
    const { cell } = typeInto('(10%)', cellWith('0.00%'));
    expect(cell.ct.fa).toBe('0.00%');
    expect(cell.m).toBe('-10.00%');
    expect(cell.v).toBeCloseTo(-0.1);
  });

  it('(10%) over a Number or General cell is 0%', () => {
    expect(typeInto('(10%)', cellWith('#,##0.00')).cell.ct.fa).toBe('0%');
    const g = typeInto('(10%)').cell;
    expect(g.ct.fa).toBe('0%');
    expect(g.m).toBe('-10%');
  });

  it('50% over a percent cell still takes 0%', () => {
    const { cell } = typeInto('50%', cellWith('0.00%'));
    expect(cell.ct.fa).toBe('0%');
    expect(cell.m).toBe('50%');
  });
});

describe('text typed into a percent cell (run 043, R1)', () => {
  beforeAll(() => loadLocale('en'));

  // A blank cell the toolbar has formatted: the format puts ht 2 (right) on it.
  const percentCell = () => ({ ct: { fa: '0%', t: 'n' }, ht: 2, v: null });

  it.each(['50%%', 'apple', '5%%'])(
    '%s is text on the left, not right-aligned by the format',
    (text) => {
      const { cell } = typeInto(text, percentCell());
      expect(cell.v).toBe(text);
      expect(cell.ht).toBeUndefined();
      expect(normalizedCellAttr(cell, 'ht')).toBe('1');
    },
  );
});
