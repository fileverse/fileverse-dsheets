import {
  parityCase,
  type FormatKind,
  type ParityCase,
  type ParityStep,
} from '../model';
import { DATA_TYPES, POOLS, type DataType } from './pools';

// Base grid (docs/parity/test-cases.md section 1): one operation across the
// twelve data types, each type using its whole 12-value pool. Cases are
// generated, so every type gets the same depth. Only operations the harness
// can drive and compare today are here: enter, format, formula, copy/paste and
// autofill. Sort, filter, validation, conditional format, find/replace,
// insert/delete and import/export need new steps and readers first.

export const TICKET = 'TEC-3480';

// Number formats dSheet has, per type: the type's own format first, then two
// more (the spec's "format of another type"). Formats dSheet lacks (custom
// patterns, duration, financial) are out of scope, so duration has none of its
// own: see NO_OWN_FORMAT.
export const FORMATS: Record<DataType, [FormatKind, FormatKind, FormatKind]> = {
  number: ['number', 'scientific', 'decimal+'],
  date: ['date', 'plain', 'number'],
  time: ['time', 'plain', 'number'],
  'date-time': ['date-time', 'plain', 'number'],
  duration: ['plain', 'number', 'scientific'],
  currency: ['accounting', 'currency', 'number'],
  percentage: ['percent', 'decimal+', 'number'],
  string: ['plain', 'number', 'scientific'],
  boolean: ['number', 'plain', 'clear-format'],
  error: ['number', 'plain', 'clear-format'],
  empty: ['currency', 'plain', 'date'],
  hyperlink: ['plain', 'number', 'clear-format'],
};

// Types with no number format of their own in dSheet: their format.* cases
// would only test other types' formats, so they are not generated.
export const NO_OWN_FORMAT: DataType[] = ['duration'];

export const col = (i: number) => String.fromCharCode(65 + i);
const ui = (s: ParityStep): ParityStep =>
  s.do === 'type' ? { ...s, drive: 'ui' } : s;

// The pool typed into cells named by `at(i)`. A slot with nothing to type is
// left blank. `ui: true` types through the keyboard on Google as well.
export function typePool(
  type: DataType,
  at: (i: number) => string,
  keyboard: boolean,
): ParityStep[] {
  const steps: ParityStep[] = [];
  POOLS[type].forEach((p, i) => {
    if (p.typed === null) return;
    const s: ParityStep = { do: 'type', at: at(i), text: p.typed };
    steps.push(keyboard ? ui(s) : s);
    if (p.thenClear) steps.push({ do: 'clear', at: at(i) });
  });
  return steps;
}

export const down = (c: string) => (i: number) => `${c}${i + 1}`;
const across = (r: number) => (i: number) => `${col(i)}${r}`;
export const fmt = (at: string, kind: FormatKind): ParityStep => ({
  do: 'format',
  at,
  kind,
  noChangeOk: true,
});

const other = (t: DataType): DataType =>
  DATA_TYPES[(DATA_TYPES.indexOf(t) + 1) % DATA_TYPES.length];
const before = (t: DataType): DataType =>
  DATA_TYPES[
    (DATA_TYPES.indexOf(t) + DATA_TYPES.length - 1) % DATA_TYPES.length
  ];

export const pasteTextOf = (t: DataType) =>
  POOLS[t].map((p) => p.typed ?? '').join('\n');

// ---- Enter and edit -------------------------------------------------------

function entryCases(t: DataType): ParityCase[] {
  const [f1, f2, f3] = FORMATS[t];
  const otherFormat = FORMATS[other(t)][0];
  const prev = before(t);
  return [
    parityCase({
      id: `entry.${t}.type-samples`,
      title: `type the 12 ${t} samples: clean, as plain text, in a cell formatted for another type`,
      ticket: TICKET,
      steps: [
        ...typePool(t, down('A'), true),
        fmt('B1:B12', 'plain'),
        ...typePool(t, down('B'), true),
        fmt('C1:C12', otherFormat),
        ...typePool(t, down('C'), true),
        // retype each value over itself
        ...typePool(t, down('D'), true),
        ...typePool(t, down('D'), true),
        ...POOLS[t].map(
          (_, i): ParityStep => ({ do: 'edit', at: `A${i + 1}` }),
        ),
      ],
      read: ['A1:D12'],
    }),
    parityCase({
      id: `entry.${t}.retype-over-other-type`,
      title: `type ${t} samples over ${prev} samples: retype, clear then type, paste as text`,
      ticket: TICKET,
      steps: [
        ...typePool(prev, down('A'), false),
        ...typePool(t, down('A'), true),
        ...typePool(prev, down('B'), false),
        { do: 'clear', at: 'B1:B12' },
        ...typePool(t, down('B'), true),
        ...typePool(prev, down('C'), false),
        { do: 'paste-text', at: 'C1', text: pasteTextOf(t) },
      ],
      read: ['A1:C12'],
    }),
    parityCase({
      id: `entry.${t}.preformatted-cell`,
      title: `type the 12 ${t} samples into cells formatted ${f1}, ${f2} and ${f3}`,
      ticket: TICKET,
      steps: [
        fmt('A1:A12', f1),
        fmt('B1:B12', f2),
        fmt('C1:C12', f3),
        ...typePool(t, down('A'), true),
        ...typePool(t, down('B'), true),
        ...typePool(t, down('C'), true),
      ],
      read: ['A1:C12'],
    }),
  ];
}

// ---- Format ---------------------------------------------------------------

type Scope = 'cell' | 'row' | 'column' | 'range';

function formatCase(t: DataType, scope: Scope): ParityCase {
  const [f1, f2, f3] = FORMATS[t];
  // For empty cells the spec applies a format, then types 5 to see it.
  const five = (at: string): ParityStep[] =>
    t === 'empty' ? [{ do: 'type', at, text: '5', drive: 'ui' }] : [];
  const layout: Record<
    Scope,
    { steps: ParityStep[]; read: string[]; how: string }
  > = {
    cell: {
      how: `${f1} on A1, A6 and A12, then ${f2} and ${f3} on A1`,
      steps: [
        ...typePool(t, down('A'), false),
        ...['A1', 'A6', 'A12'].flatMap((a) => [fmt(a, f1), ...five(a)]),
        fmt('A1', f2),
        ...five('A1'),
        fmt('A1', f3),
        ...five('A1'),
      ],
      read: ['A1:A12'],
    },
    row: {
      how: `${f1} on row 1, then ${f2}, then ${f3}, then a new value in M1`,
      steps: [
        ...typePool(t, across(1), false),
        fmt('1:1', f1),
        ...five('A1'),
        fmt('1:1', f2),
        ...five('A1'),
        fmt('1:1', f3),
        ...five('A1'),
        { do: 'type', at: 'M1', text: '5', drive: 'ui' },
      ],
      read: ['A1:M1'],
    },
    column: {
      how: `${f1} on column A, then ${f2}, then ${f3}, then a new value in A20`,
      steps: [
        ...typePool(t, down('A'), false),
        fmt('A:A', f1),
        ...five('A1'),
        fmt('A:A', f2),
        ...five('A1'),
        fmt('A:A', f3),
        ...five('A1'),
        { do: 'type', at: 'A20', text: '5', drive: 'ui' },
      ],
      read: ['A1:A20'],
    },
    range: {
      how: `${f1} on A1:A12, ${f2} on A3:A8, ${f3} on A1:B12`,
      steps: [
        ...typePool(t, down('A'), false),
        fmt('A1:A12', f1),
        ...five('A1'),
        fmt('A3:A8', f2),
        ...five('A3'),
        fmt('A1:B12', f3),
        ...five('A1'),
      ],
      read: ['A1:B12'],
    },
  };
  const l = layout[scope];
  return parityCase({
    id: `format.${t}.${scope}`,
    title: `${t} samples, ${scope}: ${l.how}`,
    ticket: TICKET,
    steps: l.steps,
    read: l.read,
  });
}

// ---- Formula on each type -------------------------------------------------

const CELL_FORMULAS: Record<DataType, string[]> = {
  number: ['=A1+A2', '=A1/A4', '=A8*A9'],
  date: ['=A1+1', '=A2-A1', '=TEXT(A1,"yyyy-mm-dd")'],
  time: ['=A1+A2', '=A3-A2', '=A4*24'],
  'date-time': ['=A2-A1', '=A1+0.5', '=INT(A1)'],
  duration: ['=A1*2', '=A1+A2', '=A5+A1'],
  currency: ['=A1*3', '=A1+A2', '=A1+A5'],
  percentage: ['=A1*200', '=A1+1', '=A1+A2'],
  string: ['=A1&A2', '=LEN(A3)', '=A4+1'],
  boolean: ['=A1+A2', '=AND(A1,A2)', '=NOT(A1)'],
  error: ['=A1+1', '=IFERROR(A1,"x")', '=ISERROR(A2)'],
  empty: ['=A1+1', '=A2&"x"', '=ISBLANK(A3)'],
  hyperlink: ['=A1', '=A1&""', '=LEN(A3)'],
};

const RANGE_FORMULAS: Record<DataType, string[]> = {
  number: [
    '=SUM(A1:A12)',
    '=AVERAGE(A1:A12)',
    '=MAX(A1:A12)',
    '=COUNT(A1:A12)',
  ],
  date: ['=MAX(A1:A12)', '=MIN(A1:A12)', '=COUNT(A1:A12)'],
  time: ['=MIN(A1:A12)', '=SUM(A1:A12)', '=AVERAGE(A1:A12)'],
  'date-time': ['=MAX(A1:A12)', '=MIN(A1:A12)', '=COUNT(A1:A12)'],
  duration: ['=SUM(A1:A12)', '=MAX(A1:A12)', '=AVERAGE(A1:A12)'],
  currency: ['=SUM(A1:A12)', '=AVERAGE(A1:A12)', '=ROUND(SUM(A1:A12),1)'],
  percentage: ['=AVERAGE(A1:A12)', '=SUM(A1:A12)', '=MAX(A1:A12)'],
  string: ['=COUNTA(A1:A12)', '=JOIN(",",A1:A12)', '=COUNTIF(A1:A12,"a*")'],
  boolean: ['=COUNTIF(A1:A12,TRUE)', '=SUM(A1:A12)', '=COUNTA(A1:A12)'],
  error: ['=SUM(A1:A12)', '=COUNT(A1:A12)', '=IFERROR(SUM(A1:A12),0)'],
  empty: ['=COUNTA(A1:A12)', '=COUNTBLANK(A1:A12)', '=COUNT(A1:A12)'],
  hyperlink: [
    '=COUNTA(A1:A12)',
    '=COUNTIF(A1:A12,"*example*")',
    '=JOIN(" ",A1:A12)',
  ],
};

const onColumn = (formula: string, c: string) =>
  formula.replace(/\bA(\d+)/g, `${c}$1`);

function formulaCase(t: DataType, kind: 'cell' | 'range'): ParityCase {
  const formulas = (kind === 'cell' ? CELL_FORMULAS : RANGE_FORMULAS)[t];
  // Column A holds the pool; column D holds it again with two inputs changed
  // to another type (D1 text, D2 an error), and E repeats the formulas on D.
  return parityCase({
    id: `formula.value.${t}.${kind}-reference`,
    title: `${t} samples: ${formulas.join('  ')}, then with two inputs changed`,
    ticket: TICKET,
    steps: [
      ...typePool(t, down('A'), false),
      ...typePool(t, down('D'), false),
      { do: 'type', at: 'D1', text: 'x' },
      { do: 'type', at: 'D2', text: '=1/0' },
      ...formulas.flatMap((f, i): ParityStep[] => [
        { do: 'type', at: `B${i + 1}`, text: f },
        { do: 'type', at: `E${i + 1}`, text: onColumn(f, 'D') },
      ]),
    ],
    read: ['A1:E12'],
  });
}

// ---- Copy and paste -------------------------------------------------------

function copyPasteCase(t: DataType, scope: Scope): ParityCase {
  const first = FORMATS[t][0];
  const setupDown: ParityStep[] = [
    ...typePool(t, down('A'), false),
    fmt('A1:A12', first),
  ];
  const copyPaste = (
    from: string,
    to: string,
    mode?: 'values',
  ): ParityStep[] => [
    { do: 'copy', at: from },
    { do: 'paste', at: to, ...(mode && { mode }) },
  ];
  const plans: Record<
    Scope,
    { steps: ParityStep[]; read: string[]; how: string }
  > = {
    cell: {
      how: 'A1 to D1, onto F1:F12, values only to H1, then A12 to J1',
      steps: [
        ...setupDown,
        ...copyPaste('A1', 'D1'),
        ...copyPaste('A1', 'F1:F12'),
        ...copyPaste('A1', 'H1', 'values'),
        ...copyPaste('A12', 'J1'),
      ],
      read: ['A1:A12', 'D1', 'F1:F12', 'H1', 'J1'],
    },
    row: {
      how: 'row 1 to row 8, then values only to row 10',
      steps: [
        ...typePool(t, across(1), false),
        fmt('A1:L1', first),
        ...copyPaste('1:1', '8:8'),
        ...copyPaste('1:1', '10:10', 'values'),
      ],
      read: ['A1:L1', 'A8:L8', 'A10:L10'],
    },
    column: {
      how: 'column A to column D, then A1:A12 to F5 (shifted down)',
      steps: [
        ...setupDown,
        ...copyPaste('A:A', 'D:D'),
        ...copyPaste('A1:A12', 'F5'),
      ],
      read: ['A1:A12', 'D1:D12', 'F5:F16'],
    },
    range: {
      how: 'A1:A12 to C1:C24, to E1:E5, then onto the overlapping A5:A16',
      steps: [
        ...setupDown,
        ...copyPaste('A1:A12', 'C1:C24'),
        ...copyPaste('A1:A12', 'E1:E5'),
        ...copyPaste('A1:A12', 'A5:A16'),
      ],
      read: ['A1:A16', 'C1:C24', 'E1:E5'],
    },
  };
  const p = plans[scope];
  return parityCase({
    id: `copy-paste.${t}.${scope}`,
    title: `${t} samples formatted ${first}: copy ${p.how}`,
    ticket: TICKET,
    steps: p.steps,
    read: p.read,
  });
}

// ---- Autofill -------------------------------------------------------------

function autofillCase(t: DataType, direction: 'down' | 'right'): ParityCase {
  const pool = POOLS[t];
  const seed = (i: number) => pool[i].typed;
  const typeSeed = (at: string, text: string | null): ParityStep[] =>
    text === null ? [] : [{ do: 'type', at, text, drive: 'ui' }];
  if (direction === 'down')
    return parityCase({
      id: `autofill.${t}.down`,
      title: `${t} samples: two seeds down to row 24, one seed to row 12, the pool down to row 30`,
      ticket: TICKET,
      steps: [
        ...typeSeed('B1', seed(0)),
        ...typeSeed('B2', seed(1)),
        { do: 'fill', from: 'B1:B2', to: 'B24' },
        ...typeSeed('C1', seed(0)),
        { do: 'fill', from: 'C1', to: 'C12' },
        ...typePool(t, down('D'), true),
        { do: 'fill', from: 'D1:D12', to: 'D30' },
      ],
      read: ['B1:B24', 'C1:C12', 'D1:D30'],
    });
  // right: each of the 12 values alone in its own row, filled to column E,
  // then a pair filled to column H
  return parityCase({
    id: `autofill.${t}.right`,
    title: `${t} samples: each value alone in a row, filled right to column E; a pair filled to column H`,
    ticket: TICKET,
    steps: [
      ...pool.flatMap((p, i): ParityStep[] =>
        p.typed === null
          ? []
          : [
              ...typeSeed(`A${i + 1}`, p.typed),
              { do: 'fill', from: `A${i + 1}`, to: `E${i + 1}` },
            ],
      ),
      ...typeSeed('A14', seed(0)),
      ...typeSeed('B14', seed(1)),
      { do: 'fill', from: 'A14:B14', to: 'H14' },
    ],
    read: ['A1:E12', 'A14:H14'],
  });
}

// ---- All cases ------------------------------------------------------------

const SCOPES: Scope[] = ['cell', 'row', 'column', 'range'];

export const ENTRY_CASES = DATA_TYPES.flatMap(entryCases);
export const FORMAT_CASES = DATA_TYPES.filter(
  (t) => !NO_OWN_FORMAT.includes(t),
).flatMap((t) => SCOPES.map((s) => formatCase(t, s)));
export const FORMULA_CASES = DATA_TYPES.flatMap((t) => [
  formulaCase(t, 'cell'),
  formulaCase(t, 'range'),
]);
export const COPY_PASTE_CASES = DATA_TYPES.flatMap((t) =>
  SCOPES.map((s) => copyPasteCase(t, s)),
);
export const AUTOFILL_CASES = DATA_TYPES.flatMap((t) => [
  autofillCase(t, 'down'),
  autofillCase(t, 'right'),
]);

export const BASE_GRID_CASES: ParityCase[] = [
  ...ENTRY_CASES,
  ...FORMAT_CASES,
  ...FORMULA_CASES,
  ...COPY_PASTE_CASES,
  ...AUTOFILL_CASES,
];
