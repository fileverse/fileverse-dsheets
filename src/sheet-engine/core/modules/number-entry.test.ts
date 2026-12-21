/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { getCellValue, normalizedCellAttr, setCellValue } from './cell';
import { genarate, valueShowEs } from './format';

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

// Type `text` into one cell that starts with number format `ct` (null: General).
const typeInto = (text: string, ct: { fa: string; t: string } | null) => {
  const d: any[][] = [[ct ? { ct: { ...ct }, v: null } : null]];
  setCellValue(makeCtx(), 0, 0, d as any, text);
  return d[0][0];
};

const GENERAL = null;
const DATE = { fa: 'dd/MM/yyyy', t: 'd' };
const TEXT = { fa: '@', t: 's' };

describe('a typed number is stored as a number (parity run-024 cause 1)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ['10', 10],
    ['-1', -1],
    ['1.5', 1.5],
    ['100', 100],
    ['.5', 0.5],
  ])('General cell: %s is stored as the number %s', (typed, num) => {
    const c = typeInto(typed, GENERAL);
    expect(c.v).toBe(num);
    expect(c.ct.fa).toBe('General');
  });

  it('keeps the shown text of a plain number', () => {
    expect(typeInto('.5', GENERAL).m).toBe('0.5');
    expect(typeInto('10', GENERAL).m).toBe('10');
  });

  it('rounds to 15 significant digits, as Google does', () => {
    const c = typeInto('0.30000000000000004', GENERAL);
    expect(c.v).toBe(0.3);
    expect(c.m).toBe('0.3');
  });

  it('rounds a number typed into a date-formatted cell too', () => {
    expect(typeInto('0.30000000000000004', DATE).v).toBe(0.3);
  });

  it('leaves 16+ digit integers as literal text-like values', () => {
    const c = typeInto('12345678901234567890', GENERAL);
    expect(c.v).toBe('12345678901234567890');
  });

  it('leaves a text-formatted cell as a string', () => {
    expect(typeInto('10', TEXT).v).toBe('10');
    expect(typeInto('1e15', TEXT).v).toBe('1e15');
  });
});

describe('exponent input gets the scientific format (parity run-024 cause 2)', () => {
  beforeAll(() => loadLocale('en'));

  it('1e15 in a General cell: number, 0.00E+00, shown as 1.00E+15', () => {
    const c = typeInto('1e15', GENERAL);
    expect(c.v).toBe(1e15);
    expect(c.ct.fa).toBe('0.00E+00');
    expect(c.m).toBe('1.00E+15');
  });

  it('1E-7 in a General cell: number, 0.00E+00, shown as 1.00E-07', () => {
    const c = typeInto('1E-7', GENERAL);
    expect(c.v).toBe(1e-7);
    expect(c.ct.fa).toBe('0.00E+00');
    expect(c.m).toBe('1.00E-07');
  });

  it('same result in a date-formatted cell', () => {
    const a = typeInto('1e15', DATE);
    expect(a.v).toBe(1e15);
    expect(a.ct.fa).toBe('0.00E+00');
    expect(a.m).toBe('1.00E+15');
    const b = typeInto('1E-7', DATE);
    expect(b.v).toBe(1e-7);
    expect(b.m).toBe('1.00E-07');
  });

  it('exponent input in the ordinary range stays General', () => {
    const c = typeInto('1e3', GENERAL);
    expect(c.v).toBe(1000);
    expect(c.ct.fa).toBe('General');
    expect(c.m).toBe('1000');
  });

  it('a long plain integer is not scientific: only typed exponents are', () => {
    expect(genarate('1000000000000000')?.[1].fa).toBe('General');
  });
});

describe('a typed decimal does not invent a number format (parity run-024 cause 3)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ['1.5', 1.5, '1.5'],
    ['0.30000000000000004', 0.3, '0.3'],
    ['10', 10, '10'],
  ])('date-formatted cell: %s stays General', (typed, num, shown) => {
    const c = typeInto(typed, DATE);
    expect(c.v).toBe(num);
    expect(c.m).toBe(shown);
    expect(c.ct.fa).toBe('General');
  });

  it('a thousand-grouped decimal has at least two decimals, as in Google', () => {
    for (const ct of [GENERAL, DATE]) {
      const c = typeInto('1,234.5', ct);
      expect(c.v).toBe(1234.5);
      expect(c.ct.fa).toBe('#,##0.00');
      expect(c.m).toBe('1,234.50');
    }
  });

  it('keeps more than two typed decimals when grouped', () => {
    const c = typeInto('1,234.567', GENERAL);
    expect(c.ct.fa).toBe('#,##0.000');
    expect(c.m).toBe('1,234.567');
  });

  it('a grouped integer keeps its own format', () => {
    const c = typeInto('1,234', GENERAL);
    expect(c.v).toBe(1234);
    expect(c.ct.fa).toBe('#,##0');
  });
});

describe('a decimal with no leading digit is a number (parity run-024 cause 4)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ['.5', 0.5, '0.5'],
    ['-.5', -0.5, '-0.5'],
  ])('date-formatted cell: %s', (typed, num, shown) => {
    const c = typeInto(typed, DATE);
    expect(c.v).toBe(num);
    expect(c.m).toBe(shown);
    expect(c.ct.fa).toBe('General');
    expect(c.ct.t).toBe('n');
  });

  it('a lone dot is still text', () => {
    expect(typeInto('.', DATE).ct.t).not.toBe('n');
  });
});

describe('a grouped number in a number-formatted cell is a number (parity run-024 cause 5)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ['#,##0.00', '1,234.50'],
    ['0.00E+00', '1.23E+03'],
    ['0.0', '1234.5'],
  ])('format %s shows 1,234.5 as %s and keeps the format', (fa, shown) => {
    const c = typeInto('1,234.5', { fa, t: 'n' });
    expect(c.v).toBe(1234.5);
    expect(c.m).toBe(shown);
    expect(c.ct.fa).toBe(fa);
  });

  it('a badly grouped value is not turned into a number', () => {
    const c = typeInto('1,23.5', { fa: '0.00', t: 'n' });
    expect(typeof c.v).toBe('string');
    expect(c.m).not.toMatch(/NaN/);
  });
});

describe('a 16+ digit integer is kept as typed (parity run-024 cause 7)', () => {
  beforeAll(() => loadLocale('en'));
  const LONG = '12345678901234567890';

  it('is aligned left like text, while a number is aligned right', () => {
    expect(normalizedCellAttr(typeInto(LONG, GENERAL), 'ht')).toBe('1');
    expect(normalizedCellAttr(typeInto(LONG, DATE), 'ht')).toBe('1');
    expect(normalizedCellAttr(typeInto('5', GENERAL), 'ht')).toBe('2');
  });

  it('keeps the number format of a number-formatted cell', () => {
    const c = typeInto(LONG, { fa: '#,##0.00', t: 'n' });
    expect(c.v).toBe(LONG);
    expect(c.m).toBe(LONG);
    expect(c.ct.fa).toBe('#,##0.00');
    expect(normalizedCellAttr(c, 'ht')).toBe('1');
  });

  it('a number typed over it is a number again, in that format', () => {
    const d: any[][] = [[{ ct: { fa: '#,##0.00', t: 's' }, v: LONG, m: LONG }]];
    setCellValue(makeCtx(), 0, 0, d as any, '1234.5');
    expect(d[0][0].v).toBe(1234.5);
    expect(d[0][0].m).toBe('1,234.50');
  });

  it('a date-formatted cell goes General, as before', () => {
    expect(typeInto(LONG, DATE).ct.fa).toBe('General');
  });
});

describe('rounding applies in cells with a number format (parity run-028 bug 3)', () => {
  beforeAll(() => loadLocale('en'));

  it.each([
    ['#,##0.00', '0.30'],
    ['0.00E+00', '3.00E-01'],
    ['0.0', '0.3'],
  ])(
    'format %s: 0.30000000000000004 is stored as 0.3 and shown %s',
    (fa, shown) => {
      const c = typeInto('0.30000000000000004', { fa, t: 'n' });
      expect(c.v).toBe(0.3);
      expect(c.m).toBe(shown);
      expect(c.ct.fa).toBe(fa);
    },
  );
});

describe('the edit text of a number has no exponent (parity run-028 bug 6)', () => {
  beforeAll(() => loadLocale('en'));
  const editText = (v: number) =>
    getCellValue(0, 0, [[{ v, ct: { fa: '0.00E+00', t: 'n' } }]] as any, 'f');

  it.each([
    [1e-7, '0.0000001'],
    [1.5e-7, '0.00000015'],
    [1e15, '1000000000000000'],
    [-1e-7, '-0.0000001'],
    [1e21, '1000000000000000000000'],
  ])('%s is edited as %s', (n, text) => {
    expect(String(editText(n))).toBe(text);
  });

  it('keeps ordinary numbers and a number that is too small as they were', () => {
    expect(editText(12.5)).toBe(12.5);
    expect(editText(1e-25)).toBe(1e-25);
  });
});

describe('a 16+ digit integer drops the right alignment a number format put on a blank cell (parity run-028 bug 9)', () => {
  beforeAll(() => loadLocale('en'));
  const LONG = '12345678901234567890';
  // The Number and Scientific formats store ht: 2 on a blank cell.
  const typeIntoFormatted = (
    fa: string,
    text: string,
    ht: number | undefined,
  ) => {
    const d: any[][] = [
      [{ ct: { fa, t: 'n' }, ...(ht != null ? { ht } : {}) }],
    ];
    setCellValue(makeCtx(), 0, 0, d as any, text);
    return d[0][0];
  };

  it.each(['#,##0.00', '0.00E+00'])('format %s: aligned left', (fa) => {
    const c = typeIntoFormatted(fa, LONG, 2);
    expect(c.ht).toBeUndefined();
    expect(normalizedCellAttr(c, 'ht')).toBe('1');
    expect(c.ct.fa).toBe(fa);
  });

  it('an ordinary number in that cell stays right-aligned', () => {
    const c = typeIntoFormatted('#,##0.00', '1234.5', 2);
    expect(normalizedCellAttr(c, 'ht')).toBe('2');
  });

  it('a left or center alignment chosen by the user is kept', () => {
    expect(typeIntoFormatted('#,##0.00', LONG, 0).ht).toBe(0);
    expect(typeIntoFormatted('#,##0.00', LONG, 1).ht).toBe(1);
  });
});

describe('the in-cell editor holds a number in plain digits (parity run-029 bug 18)', () => {
  beforeAll(() => loadLocale('en'));
  const edit = (v: number, fa = '0.00E+00') =>
    valueShowEs(0, 0, [[{ v, m: String(v), ct: { fa, t: 'n' } }]] as any);

  it.each([
    [1e-7, '0.0000001'],
    [-1e-7, '-0.0000001'],
    [1e15, '1000000000000000'],
  ])('%s is edited as %s', (n, text) => {
    expect(String(edit(n))).toBe(text);
  });

  it('leaves ordinary numbers alone', () => {
    expect(edit(12.5, '0.0')).toBe(12.5);
  });
});

describe('text with a dot or percent keeps the Automatic format (parity run-029 bugs 1-14)', () => {
  beforeAll(() => loadLocale('en'));
  const TEXTS = [
    'https://example.com',
    'a@example.com',
    'http://x.io',
    'mailto:a@b.com',
    'ftp://x.io',
    '1.2.3',
    'a.b',
    '5% off',
  ];

  it.each(TEXTS)('%s is text with no number format', (t) => {
    const c = typeInto(t, GENERAL);
    expect(c.v).toBe(t);
    expect(c.ct.fa).toBe('General');
    expect(c.ct.fa).not.toBe('@');
  });

  it.each(TEXTS)('a number typed over %s is a number', (t) => {
    const d: any[][] = [[null]];
    setCellValue(makeCtx(), 0, 0, d as any, t);
    setCellValue(makeCtx(), 0, 0, d as any, '10');
    expect(d[0][0].v).toBe(10);
    expect(d[0][0].ct.fa).toBe('General');
  });

  it('a leading apostrophe still makes text (no Plain text format, as in Google; run 039 row 11)', () => {
    const c = typeInto("'1.5", GENERAL);
    expect(c.ct.fa).toBe('General');
    expect(c.ct.t).toBe('s');
    expect(c.qp).toBe(1);
    expect(c.v).toBe('1.5');
  });
});
