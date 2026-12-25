// Input pools: docs/parity/test-cases.md section 0.2. Twelve values per data
// type: A1:A5 typical, A6:A8 boundary, A9:A10 awkward, A11:A12 locale/format.
// `typed` is exactly what a user types; `null` leaves the cell blank.
// Dates are en_GB (day first). A value that cannot be typed with the keyboard
// has `skip` and a reason, so the pool still has twelve slots and the gap is
// listed, not hidden.

export const DATA_TYPES = [
  'number',
  'date',
  'time',
  'date-time',
  'duration',
  'currency',
  'percentage',
  'string',
  'boolean',
  'error',
  'empty',
  'hyperlink',
] as const;
export type DataType = (typeof DATA_TYPES)[number];

export type PoolValue = {
  typed: string | null;
  // typed, then removed with Delete (a "value typed then deleted" cell)
  thenClear?: true;
  skip?: string;
};

const v = (typed: string | null): PoolValue => ({ typed });
const skip = (reason: string): PoolValue => ({ typed: null, skip: reason });

export const POOLS: Record<DataType, PoolValue[]> = {
  number: [
    '10',
    '-1',
    '1.5',
    '0',
    '100',
    '1,234.5',
    '.5',
    '1e15',
    '1E-7',
    '12345678901234567890',
    '0.30000000000000004',
    '+5',
  ].map(v),
  date: [
    '2024-02-29',
    '1/2/2026',
    '31-Dec-2025',
    '1899-12-31',
    '31/12/9999',
    '1/1/1900',
    '2026-13-01',
    '29/02/2025',
    '3/4/5',
    'Jan 5',
    '5 Jan 2026',
    '1/13/2026',
  ].map(v),
  time: [
    '00:00',
    '12:30',
    '23:59:59',
    '9 PM',
    '12 AM',
    '11:59 PM',
    '25:00',
    '12:60',
    '1:2:3',
    '12:30:15.5',
    '0:00:00.001',
    '7:5',
  ].map(v),
  'date-time': [
    '2026-01-02 13:45',
    '2024-02-29 00:00',
    '1/2/2026 23:59',
    '2025-12-31 12:00:30',
    '2026-03-08 02:30',
    '2026-11-01 01:30',
    '1900-01-01 00:00',
    '31/12/2026 11:59:59 PM',
    '2026-01-02T13:45:00',
    '1/2/2026 9 AM',
    '2026-02-30 10:00',
    '1/13/2026 13:45',
  ].map(v),
  duration: [
    '1:30:00',
    '25:00:00',
    '0:00:45',
    '100:00:00',
    '-1:00:00',
    '0:00:00',
    '1000:00:00',
    '-0:00:30',
    '1:30:00.5',
    '48:00',
    '1:2',
    '0:60:00',
  ].map(v),
  currency: [
    '$10',
    '-$1.50',
    '$1,234.567',
    '$0',
    '€5',
    '($5)',
    '$ 5',
    '5$',
    '₹100',
    '-€1.234,50',
    '£0.005',
    '¥1000',
  ].map(v),
  percentage: [
    '50%',
    '-10%',
    '0.5%',
    '0%',
    '150%',
    '50 %',
    '5%%',
    '.5%',
    '1e2%',
    '100000%',
    '-0%',
    '(10%)',
  ].map(v),
  string: [
    v('apple'),
    v('Apple'),
    v(' a '),
    v('007'),
    v('😀👍🏽'),
    v("'007"),
    v('日本語'),
    v('a,b;c'),
    v('"quoted"'),
    skip('a line break needs Alt+Enter, not a plain keystroke'),
    v("'=x"),
    v('éclair'),
  ],
  boolean: [
    v('TRUE'),
    v('false'),
    v('TRUE'),
    v('FALSE'),
    v('true'),
    v('True'),
    v('tRuE'),
    v('=1=1'),
    v('=1>2'),
    v('TRUE '),
    v('1'),
    skip('a checked checkbox is a validation rule, not typed input'),
  ],
  error: [
    '=1/0',
    '=NA()',
    '=NOSUCH()',
    '=A0',
    '="a"+1',
    '=SQRT(-1)',
    '=VALUE("x")',
    '=INDEX(B1:B2,5)',
    '=A9',
    '=1/0+NA()',
    '#DIV/0!',
    '=IFERROR(1/0,"ok")',
  ].map(v),
  empty: [
    v(null),
    v('=""'),
    v(' '),
    v('0'),
    v(null),
    v('=A1'),
    v('=IF(1,"")'),
    skip('a tab character moves the cursor when typed'),
    skip('a lone line break needs Alt+Enter'),
    v("'"),
    { typed: 'x', thenClear: true },
    v('\u200b'),
  ],
  hyperlink: [
    'https://example.com',
    'www.example.com',
    'a@example.com',
    '=HYPERLINK("https://example.com","x")',
    'example.com',
    'http://x.io',
    'https://example.com/p?q=1&r=2#h',
    'mailto:a@b.com',
    'ftp://x.io',
    'HTTPS://EXAMPLE.COM',
    'javascript:alert(1)',
    'localhost:3000',
  ].map(v),
};

// Cells that cannot be typed, with the reason: for the report.
export function skippedValues(): {
  type: DataType;
  slot: number;
  why: string;
}[] {
  const out: { type: DataType; slot: number; why: string }[] = [];
  for (const t of DATA_TYPES)
    POOLS[t].forEach((p, i) => {
      if (p.skip) out.push({ type: t, slot: i + 1, why: p.skip });
    });
  return out;
}
