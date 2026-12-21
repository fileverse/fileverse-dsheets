/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { normalizedCellAttr, setCellValue } from './cell';

// Parity with Google Sheets for typed booleans: docs/parity run 042,
// entry.boolean.* (TEC-3504, groups B1 and B2).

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

// A blank cell the toolbar has formatted: the format puts ht 2 (right) on it.
const formatted = (fa: string) => ({ ct: { fa, t: 'n' }, ht: 2, v: null });

const typeInto = (text: string, start: any) => {
  const d: any[][] = [[start ? JSON.parse(JSON.stringify(start)) : null]];
  setCellValue(makeCtx(), 0, 0, d as any, text);
  return d[0][0];
};

describe('a typed boolean (run 042, B1)', () => {
  beforeAll(() => loadLocale('en'));

  it.each(['TRUE', 'true', 'True', 'tRuE', 'FALSE', 'false'])(
    '%s is drawn centred, as Google does',
    (text) => {
      const c = typeInto(text, null);
      expect(c.ct.t).toBe('b');
      expect(normalizedCellAttr(c, 'ht')).toBe('0');
    },
  );

  it('keeps an explicit alignment', () => {
    const c = typeInto('TRUE', null);
    c.ht = 1;
    expect(normalizedCellAttr(c, 'ht')).toBe('1');
  });

  it('a number is still right and text still left', () => {
    expect(
      normalizedCellAttr({ v: 5, ct: { fa: 'General', t: 'n' } }, 'ht'),
    ).toBe('2');
    expect(
      normalizedCellAttr({ v: 'abc', ct: { fa: 'General', t: 's' } }, 'ht'),
    ).toBe('1');
  });
});

describe('a boolean typed into a Number cell (run 042, B2)', () => {
  beforeAll(() => loadLocale('en'));

  it.each(['TRUE', 'true', 'false'])(
    '%s keeps #,##0.00 and loses the forced right alignment',
    (text) => {
      const c = typeInto(text, formatted('#,##0.00'));
      expect(c.ct.fa).toBe('#,##0.00');
      expect(c.ct.t).toBe('b');
      expect(c.m).toBe(text.toUpperCase());
      expect(c.ht).toBeUndefined();
      expect(normalizedCellAttr(c, 'ht')).toBe('0');
    },
  );

  it('a boolean in a General cell stays General', () => {
    const c = typeInto('TRUE', null);
    expect(c.ct).toEqual({ fa: 'General', t: 'b' });
    expect(c.v).toBe(true);
  });

  it('a percent cell still drops its format for a boolean', () => {
    const c = typeInto('TRUE', formatted('0%'));
    expect(c.ct.fa).toBe('General');
    expect(c.ht).toBeUndefined();
  });

  it('a Plain text cell keeps TRUE as text', () => {
    const c = typeInto('TRUE', { ct: { fa: '@', t: 's' }, v: null });
    expect(c.ct.fa).toBe('@');
    expect(c.ct.t).toBe('s');
  });
});

describe('a boolean formula result (run 042, B3)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    [true, 'TRUE'],
    [false, 'FALSE'],
  ])('%s shows as %s in a Plain text cell', (result, shown) => {
    const d: any[][] = [
      [{ f: '=1=1', ct: { fa: '@', t: 's' }, v: null, m: null }],
    ];
    setCellValue(makeCtx(), 0, 0, d as any, result as any);
    expect(d[0][0].m).toBe(shown);
  });
});

describe('a boolean in a Plain text cell (run 043, R2)', () => {
  beforeAll(() => loadLocale('en'));

  it('is left-aligned, as Google does; other booleans stay centred', () => {
    const plain = { v: true, m: 'TRUE', ct: { fa: '@', t: 's' } };
    expect(normalizedCellAttr(plain, 'ht')).toBe('1');
    expect(
      normalizedCellAttr({ v: true, ct: { fa: 'General', t: 'b' } }, 'ht'),
    ).toBe('0');
  });
});

describe('a boolean or number typed over an apostrophe cell (run 043, R3)', () => {
  beforeAll(() => loadLocale('en'));

  const quoted = (v: string) => ({
    v,
    m: v,
    qp: 1,
    ct: { fa: 'General', t: 's' },
  });

  it.each([
    ['True', true],
    ['false', false],
  ])('%s becomes a centred boolean and the quote prefix goes', (text, v) => {
    const c = typeInto(text, quoted('007'));
    expect(c.v).toBe(v);
    expect(c.ct.t).toBe('b');
    expect(c.qp).toBeUndefined();
    expect(normalizedCellAttr(c, 'ht')).toBe('0');
  });

  it('1 becomes the number 1, right-aligned', () => {
    const c = typeInto('1', quoted('=x'));
    expect(c.v).toBe(1);
    expect(c.qp).toBeUndefined();
    expect(normalizedCellAttr(c, 'ht')).toBe('2');
  });

  it('text typed over it is text without the prefix', () => {
    const c = typeInto('abc', quoted('007'));
    expect(c.v).toBe('abc');
    expect(c.qp).toBeUndefined();
  });

  it("a new apostrophe keeps the prefix: '1", () => {
    const c = typeInto("'1", quoted('007'));
    expect(c.v).toBe('1');
    expect(c.qp).toBe(1);
  });
});
