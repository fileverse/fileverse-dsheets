/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { pasteHandler } from './paste-internals';

// Plain text pasted into Google Sheets is read as if it were typed: TRUE is a
// boolean, 50% a percentage. Parity run 042, entry.boolean.* and
// entry.percentage.retype-over-other-type (TEC-3504, groups P8 and B4).

const pasteCtx = (cell: any) => {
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
        Array.from({ length: 5 }, () => (r === 0 ? cell : null)),
      ),
      config: {},
      calcChain: [],
    },
  ] as any;
  ctx.currentSheetId = 's';
  ctx.luckysheet_select_save = [{ row: [0, 0], column: [0, 0] }] as any;
  return ctx;
};

const pasteInto = (cell: any, text: string) => {
  const ctx = pasteCtx(cell ? JSON.parse(JSON.stringify(cell)) : cell);
  pasteHandler(ctx, text);
  return (ctx.luckysheetfile[0] as any).data[0][0];
};

const currency = {
  ct: { fa: '"$"#,##0', t: 'n' },
  v: 5,
  m: '$5',
  ht: 2,
};

describe('pasted booleans (run 042, B4)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ['TRUE', true, 'TRUE'],
    ['true', true, 'TRUE'],
    ['True', true, 'TRUE'],
    ['tRuE', true, 'TRUE'],
    ['FALSE', false, 'FALSE'],
    ['false', false, 'FALSE'],
  ])('%s becomes the boolean %s shown as %s', (text, v, m) => {
    for (const start of [
      null,
      { v: 'x', m: 'x', ct: { fa: 'General', t: 's' } },
    ]) {
      const c = pasteInto(start, text);
      expect(c.v).toBe(v);
      expect(c.m).toBe(m);
      expect(c.ct.t).toBe('b');
    }
  });

  it('is drawn centred, not on the right of a number format', () => {
    const c = pasteInto(currency, 'TRUE');
    expect(c.ht).toBeUndefined();
    expect(c.ct.t).toBe('b');
  });

  it('stays text in a Plain text cell', () => {
    const c = pasteInto({ v: 'x', m: 'x', ct: { fa: '@', t: 's' } }, 'TRUE');
    expect(c.ct.fa).toBe('@');
    expect(typeof c.v).toBe('string');
  });

  it("stays text with an apostrophe: 'TRUE", () => {
    const c = pasteInto(null, "'TRUE");
    expect(c.v).toBe('TRUE');
    expect(c.qp).toBe(1);
    expect(c.ct.t).toBe('s');
  });
});

describe('pasted percentages (run 042, P8)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ['50%', 0.5, '50%', '0%'],
    ['0.5%', 0.005, '0.50%', '0.00%'],
    ['(10%)', -0.1, '-10%', '0%'],
    ['1e2%', 1, '1.00E+00', '0.00E+00'],
    ['-0%', 0, '0%', '0%'],
  ])('%s over a currency cell is a percentage, not $NaN', (text, v, m, fa) => {
    const c = pasteInto(currency, text);
    expect(c.v).toBeCloseTo(v);
    expect(c.m).toBe(m);
    expect(c.ct.fa).toBe(fa);
    expect(c.ct.t).toBe('n');
    expect(c.ht).toBeUndefined();
  });

  it('into an empty cell too', () => {
    const c = pasteInto(null, '50%');
    expect(c.v).toBeCloseTo(0.5);
    expect(c.m).toBe('50%');
    expect(c.ct.fa).toBe('0%');
  });

  it('50 % with a space is text', () => {
    const c = pasteInto(currency, '50 %');
    expect(c.v).toBe('50 %');
    expect(c.m).toBe('50 %');
    expect(c.ct.t).toBe('s');
    expect(c.ht).toBeUndefined();
  });
});

describe('a pasted value over an apostrophe cell (run 042, B4)', () => {
  beforeAll(() => loadLocale('en'));

  const quoted = { v: '=x', m: '=x', qp: 1, ct: { fa: 'General', t: 's' } };

  it('1 is the number 1 and the quote prefix goes', () => {
    const c = pasteInto(quoted, '1');
    expect(c.v).toBe(1);
    expect(c.qp).toBeUndefined();
  });

  it('a pasted apostrophe value keeps it', () => {
    const c = pasteInto(quoted, "'007");
    expect(c.v).toBe('007');
    expect(c.qp).toBe(1);
  });
});

const pasteGrid = (cell: any, text: string) => {
  const ctx = pasteCtx(cell);
  pasteHandler(ctx, text);
  return (ctx.luckysheetfile[0] as any).data;
};

describe('a trailing newline in pasted text (run 043, R5)', () => {
  beforeAll(() => loadLocale('en'));

  it('does not add an empty row that clears the cell below', () => {
    const ctx = pasteCtx(null);
    (ctx.luckysheetfile[0] as any).data[2][0] = {
      v: 'keep',
      m: 'keep',
      ct: { fa: 'General', t: 'g' },
    };
    pasteHandler(ctx, 'a\nb\n');
    const d = (ctx.luckysheetfile[0] as any).data;
    expect(d[0][0].v).toBe('a');
    expect(d[1][0].v).toBe('b');
    expect(d[2][0].v).toBe('keep');
  });

  it('keeps an empty line in the middle', () => {
    const d = pasteGrid(null, 'a\n\nb');
    expect(d[0][0].v).toBe('a');
    expect(d[2][0].v).toBe('b');
  });

  it('a lone newline still pastes', () => {
    expect(() => pasteGrid(null, '\n')).not.toThrow();
  });
});

describe('a pasted boolean formula (run 043, R4)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ['=1=1', true, 'TRUE'],
    ['=1>2', false, 'FALSE'],
  ])('%s shows %s as %s, not in lower case', (text, v, m) => {
    const c = pasteInto(null, text);
    expect(c.v).toBe(v);
    expect(c.m).toBe(m);
    expect(c.ct.t).toBe('b');
  });
});

// TEC-3505, N6: link text pasted over an existing cell stays as pasted. The
// link address gets "https://", the cell text does not.
describe('pasted link text over an existing cell (run 047, N6)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ['www.example.com'],
    ['HTTPS://EXAMPLE.COM'],
    ['https://example.com'],
    ['http://x.io'],
  ])('%s keeps its text', (text) => {
    const cell = pasteInto(
      { v: true, m: 'TRUE', ct: { fa: 'General', t: 'b' } },
      text,
    );
    expect(cell.v).toBe(text);
    expect(cell.m).toBe(text);
  });

  it('a multi-line block fills one cell per line', () => {
    const ctx = pasteCtx(null);
    pasteHandler(ctx, '=1+1\nx');
    const data = (ctx.luckysheetfile[0] as any).data;
    expect(data[0][0].f).toBe('=1+1');
    expect(data[1][0].v).toBe('x');
  });
});
