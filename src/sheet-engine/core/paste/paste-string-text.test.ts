/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { pasteHandler } from './paste-internals';
import { cleanPastedText } from './paste-text-clean';

// Plain text pasted into Google Sheets is read as tab-separated fields: the
// fields are trimmed, quoted fields are unquoted, and a leading apostrophe
// marks text. Parity run 037, entry.string.retype-over-other-type (TEC-3503).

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
  const ctx = pasteCtx(cell);
  pasteHandler(ctx, text);
  return (ctx.luckysheetfile[0] as any).data[0][0];
};

describe('cleanPastedText', () => {
  it.each([
    [' a ', 'a', false],
    ['\ta\t', 'a', false],
    ['"quoted"', 'quoted', false],
    ['"a ""b"""', 'a "b"', false],
    ['"', '"', false],
    ['""', '', false],
    ['say "hi"', 'say "hi"', false],
    ["'007", '007', true],
    ["'=x", '=x', true],
    // Run 047, entry.empty.retype-over-other-type: Google leaves a pasted lone
    // apostrophe empty (this row used to expect "'").
    ["'", '', false],
    ["it's", "it's", false],
    ['apple', 'apple', false],
    ['line\nbreak', 'line\nbreak', false],
  ])('%j becomes %j (quote-prefixed: %s)', (raw, value, quoted) => {
    expect(cleanPastedText(raw)).toEqual({ value, quotePrefixed: quoted });
  });
});

describe('plain text pasted into a cell', () => {
  beforeAll(() => loadLocale('en'));

  it('trims surrounding spaces', () => {
    expect(pasteInto(null, ' a ').v).toBe('a');
  });

  it('unquotes a quoted field', () => {
    expect(pasteInto(null, '"quoted"').v).toBe('quoted');
  });

  it('makes a pasted apostrophe value text, without the apostrophe', () => {
    const c = pasteInto(null, "'007");
    expect(c.v).toBe('007');
    expect(c.m).toBe('007');
    expect(c.qp).toBe(1);
  });

  it('gives pasted apostrophe text no number format, as Google does', () => {
    for (const text of ["'007", "'=x", "'1.5"]) {
      const c = pasteInto(null, text);
      expect(c.ct.fa).toBe('General');
      expect(c.ct.t).toBe('s');
    }
    expect(
      pasteInto({ ct: { fa: '@', t: 's' }, v: 'x', m: 'x' }, "'007").ct.fa,
    ).toBe('@');
  });

  it('keeps a pasted apostrophe formula as text', () => {
    const c = pasteInto(null, "'=x");
    expect(c.v).toBe('=x');
    expect(c.f).toBeUndefined();
    expect(c.qp).toBe(1);
  });

  it('does the same over a formatted destination cell', () => {
    const dest = { ct: { fa: '0%', t: 'n' }, v: 0.5, m: '50%', ht: 2 };
    const c = pasteInto(dest, "'007");
    expect(c.v).toBe('007');
    expect(c.qp).toBe(1);
    expect(c.ht).toBeUndefined();
  });
});

describe('numbers with leading zeros pasted as text (run 037, row 6)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ['007', 7],
    ['05', 5],
    ['00', 0],
  ])('%s becomes the number %s, as in Google', (text, num) => {
    expect(pasteInto(null, text).v).toBe(num);
    expect(
      pasteInto({ v: 'x', m: 'x', ct: { fa: 'General', t: 'g' } }, text).v,
    ).toBe(num);
  });

  it('a 0x hex string stays text', () => {
    expect(pasteInto(null, '0x1F').v).toBe('0x1F');
  });
});

describe('plain text pasted over a percent-formatted cell (run 037, row 5)', () => {
  beforeAll(() => loadLocale('en'));

  const percent = () => ({
    ct: { fa: '0%', t: 'n' },
    v: 0.5,
    m: '50%',
    ht: 2,
  });

  it.each(['apple', ' a ', 'a,b;c', '007'])(
    '%j drops the percent format, as in Google',
    (text) => {
      const c = pasteInto(percent(), text);
      expect(c.ct.fa).toBe('General');
      expect(String(c.ht)).not.toBe('2');
    },
  );

  it('a pasted number is not shown as a percentage', () => {
    const c = pasteInto(percent(), '5');
    expect(c.v).toBe(5);
    expect(c.m).toBe('5');
  });

  it('other formats are kept', () => {
    const c = pasteInto({ ct: { fa: '0.00', t: 'n' }, v: 1, m: '1.00' }, '5');
    expect(c.ct.fa).toBe('0.00');
    expect(c.m).toBe('5.00');
  });
});
