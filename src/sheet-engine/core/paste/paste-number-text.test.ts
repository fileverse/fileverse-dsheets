/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { pasteHandler } from './paste-internals';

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

// Plain text pasted into A1, whose cell is `cell`.
const pasteInto = (cell: any, text: string) => {
  const ctx = pasteCtx(cell);
  pasteHandler(ctx, text);
  return (ctx.luckysheetfile[0] as any).data[0][0];
};

const link = () => ({
  v: 'www.example.com',
  m: 'www.example.com',
  ct: { fa: 'General', t: 'inlineStr', s: [{ v: 'www.example.com' }] },
  hl: { r: 0, c: 0, id: 's' },
});

describe('plain text pasted over a link or rich-text cell (parity run-029 bug 19, 20)', () => {
  beforeAll(() => loadLocale('en'));

  it('replaces the rich text, not just v and m', () => {
    const c = pasteInto(link(), '-1');
    expect(c.v).toBe(-1);
    expect(c.ct.t).not.toBe('inlineStr');
    expect(c.ct.s).toBeUndefined();
    expect(c.hl).toBeUndefined();
  });

  it('leaves a cell that was not rich text as it was', () => {
    const c = pasteInto({ ct: { fa: '0.00', t: 'n' }, v: 1, m: '1.00' }, '5');
    expect(c.v).toBe(5);
    expect(c.ct.fa).toBe('0.00');
  });
});

describe('a pasted number is rounded to 15 digits (parity run-029 bug 21)', () => {
  beforeAll(() => loadLocale('en'));

  it('0.30000000000000004 pastes as 0.3', () => {
    expect(pasteInto(null, '0.30000000000000004').v).toBe(0.3);
    expect(pasteInto({ ct: { fa: 'General', t: 'g' } }, '0.30000000000000004').v).toBe(0.3);
  });
});

describe('pasted text takes the same number rules as typing (parity run-030 bugs 15-18)', () => {
  beforeAll(() => loadLocale('en'));

  it('+5 in a multi-row paste becomes the formula =+5', () => {
    const ctx = pasteCtx(null);
    pasteHandler(ctx, '10\n+5');
    const d = (ctx.luckysheetfile[0] as any).data;
    expect(d[0][0].v).toBe(10);
    expect(d[1][0].f).toBe('=+5');
    expect(d[1][0].v).toBe(5);
  });

  it('1,234.5 pastes as the number 1234.5 with #,##0.00', () => {
    const c = pasteInto({ ct: { fa: 'General', t: 'g' } }, '1,234.5');
    expect(c.v).toBe(1234.5);
    expect(c.ct.fa).toBe('#,##0.00');
    expect(c.m).toBe('1,234.50');
  });

  it.each([
    ['1e15', 1e15, '1.00E+15'],
    ['1E-7', 1e-7, '1.00E-07'],
  ])('%s pastes as a number with the scientific format', (t, v, m) => {
    const c = pasteInto({ ct: { fa: 'General', t: 'g' } }, t);
    expect(c.v).toBe(v);
    expect(c.ct.fa).toBe('0.00E+00');
    expect(c.m).toBe(m);
  });

  it('a 20-digit integer stays literal text', () => {
    const c = pasteInto({ ct: { fa: 'General', t: 'g' } }, '12345678901234567890');
    expect(c.v).toBe('12345678901234567890');
    expect(c.m).toBe('12345678901234567890');
    expect(typeof c.v).toBe('string');
  });

  it('a destination Number format is kept for a grouped number', () => {
    const c = pasteInto({ ct: { fa: '0.0', t: 'n' } }, '1,234.5');
    expect(c.v).toBe(1234.5);
    expect(c.ct.fa).toBe('0.0');
  });
});
