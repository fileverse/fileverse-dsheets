/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { updateCell } from './cell';
import { leadingPlusNumber } from './format';

const typeInto = (text: string, ct: { fa: string; t: string } | null) => {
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
      data: Array.from({ length: 5 }, (_, r) =>
        Array.from({ length: 5 }, () =>
          r === 0 && ct ? { ct: { ...ct }, v: null } : null,
        ),
      ),
      config: {},
      calcChain: [],
    },
  ] as any;
  ctx.currentSheetId = 's';
  updateCell(ctx, 0, 0, null, text);
  return (ctx.luckysheetfile[0] as any).data[0][0];
};

// Google reads a leading + as the start of a formula: +5 is =5 (parity run-024 cause 6).
describe('a leading + before a number starts a formula', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ['General', null],
    ['plain text', { fa: '@', t: 's' }],
    ['date', { fa: 'dd/MM/yyyy', t: 'd' }],
  ])('+5 in a %s cell is the formula =5', (_n, ct) => {
    const c = typeInto('+5', ct as any);
    expect(c.f).toBe('=5');
    expect(c.v).toBe(5);
  });

  it('+1.5 and +.5 too', () => {
    expect(typeInto('+1.5', null).f).toBe('=1.5');
    expect(typeInto('+.5', null).f).toBe('=.5');
  });

  it('a date cell shows the result as a date', () => {
    const c = typeInto('+5', { fa: 'dd/MM/yyyy', t: 'd' });
    // Not Google's 04/01/1900: serials below 60 differ by a day (1900 leap-year epoch).
    expect(c.m).toMatch(/\/01\/1900$/);
  });

  it('a minus sign stays a plain number, and a lone + stays text', () => {
    const neg = typeInto('-1', null);
    expect(neg.f).toBeUndefined();
    expect(neg.v).toBe(-1);
    expect(typeInto('+', null).f).toBeUndefined();
  });

  it('+ before words is not turned into a formula', () => {
    expect(typeInto('+abc', null).f).toBeUndefined();
  });
});

describe('leadingPlusNumber (shared by typing and paste)', () => {
  it('gives the number after a leading +', () => {
    expect(leadingPlusNumber('+5')).toBe('5');
    expect(leadingPlusNumber(' + 1.5 ')).toBe('1.5');
    expect(leadingPlusNumber('+.5')).toBe('.5');
  });

  it('gives null for anything else', () => {
    for (const t of ['5', '-5', '+', '+abc', '+5 6', '++5', '+5\n+6', '=5'])
      expect(leadingPlusNumber(t)).toBeNull();
  });
});
