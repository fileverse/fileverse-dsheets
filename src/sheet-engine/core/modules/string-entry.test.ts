/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { normalizedCellAttr, setCellValue } from './cell';
import { quotePrefixedEditorText } from './format';

// Parity with Google Sheets for typed strings: docs/parity run 037,
// entry.string.* (TEC-3503).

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

describe('text typed into a number-formatted cell (run 037, rows 1 and 2)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ['#,##0.00', 'apple'],
    ['#,##0.00', ' a '],
    ['#,##0.00', 'a,b;c'],
    ['#,##0.00', 'éclair'],
    ['0.00E+00', 'apple'],
    ['0.00E+00', '"quoted"'],
  ])(
    '%s keeps its format when %j is typed and shows the text on the left',
    (fa, text) => {
      const c = typeInto(text, formatted(fa));
      expect(c.v).toBe(text);
      expect(c.m).toBe(text);
      expect(c.ct.fa).toBe(fa);
      expect(c.ct.t).toBe('s');
      expect(normalizedCellAttr(c, 'ht')).toBe('1');
    },
  );

  it('a number typed afterwards takes the kept format', () => {
    const c = typeInto('apple', formatted('#,##0.00'));
    const d: any[][] = [[c]];
    setCellValue(makeCtx(), 0, 0, d as any, '5');
    expect(d[0][0].v).toBe(5);
    expect(d[0][0].m).toBe('5.00');
  });

  it('an explicit left or center alignment is kept', () => {
    const c = typeInto('apple', { ...formatted('#,##0.00'), ht: 0 });
    expect(c.ht).toBe(0);
  });

  it('a date typed into a number-formatted cell is still a date', () => {
    expect(typeInto('2024-02-29', formatted('#,##0.00')).ct.t).toBe('d');
  });

  it('a percent-formatted cell still drops its format for direct text', () => {
    // existing, deliberate behaviour (shouldDropPercentFormatForDirectText)
    const c = typeInto('apple', { ct: { fa: '0%', t: 'n' }, v: 0.5, m: '50%' });
    expect(c.v).toBe('apple');
  });
});

describe('the editor shows the apostrophe of a quote-prefixed cell (run 037, row 8)', () => {
  it.each([
    ['007', "'007"],
    ['=x', "'=x"],
    ['1.5', "'1.5"],
    ['TRUE', "'TRUE"],
    ['50%', "'50%"],
    ['apple', 'apple'],
    ['', ''],
  ])('%j is edited as %j', (text, shown) => {
    expect(quotePrefixedEditorText(text)).toBe(shown);
  });
});

describe('a percent typed with leading zeros (run 037, row 6)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ['007%', '7%', 0.07],
    ['0%', '0%', 0],
    ['050%', '50%', 0.5],
    ['-007%', '-7%', -0.07],
    ['5%', '5%', 0.05],
  ])('%s is shown as %s', (typed, shown, value) => {
    const c = typeInto(typed, null);
    expect(c.m).toBe(shown);
    expect(c.v).toBeCloseTo(value);
  });
});

describe('apostrophe text has no number format and sits on the left (run 039, row 11)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ["'007", '007'],
    ["'=x", '=x'],
    ["'1.5", '1.5'],
  ])('%s in a General cell: text %s, no format, left', (typed, text) => {
    const c = typeInto(typed, null);
    expect(c.v).toBe(text);
    expect(c.m).toBe(text);
    expect(c.qp).toBe(1);
    expect(c.ct.fa).toBe('General');
    expect(c.ct.t).toBe('s');
    expect(normalizedCellAttr(c, 'ht')).toBe('1');
  });

  it.each(['#,##0.00', '0.00E+00'])(
    "'007 in a %s cell drops the format and the forced right alignment",
    (fa) => {
      const c = typeInto("'007", formatted(fa));
      expect(c.ct.fa).toBe('General');
      expect(normalizedCellAttr(c, 'ht')).toBe('1');
    },
  );

  it('a text-formatted cell stays Plain text', () => {
    const c = typeInto("'007", { ct: { fa: '@', t: 's' }, v: null });
    expect(c.ct.fa).toBe('@');
  });

  it('a quote-prefixed cell of digits is not drawn as a number', () => {
    expect(
      normalizedCellAttr(
        { v: '007', m: '007', qp: 1, ct: { fa: 'General', t: 's' } },
        'ht',
      ),
    ).toBe('1');
  });

  it('retyping an apostrophe value over a quote-prefixed cell keeps it text', () => {
    const first = typeInto("'007", null);
    const d: any[][] = [[first]];
    setCellValue(makeCtx(), 0, 0, d as any, "'008");
    expect(d[0][0].v).toBe('008');
    expect(d[0][0].ct.fa).toBe('General');
    expect(d[0][0].qp).toBe(1);
  });
});
