import { parityCase, type ParityCase, type ParityStep } from '../model';

// TEC-2073 Copy and paste (spec 8.2). The Google run decides what is expected.

const type = (at: string, text: string): ParityStep => ({
  do: 'type',
  at,
  text,
});
const column = (col: string, texts: string[]) =>
  texts.map((text, i) => type(`${col}${i + 1}`, text));
const copy = (at: string): ParityStep => ({ do: 'copy', at });
const paste = (at: string, mode?: 'values' | 'edit'): ParityStep => ({
  do: 'paste',
  at,
  ...(mode && { mode }),
});
const outside = (
  at: string,
  text: string,
  more: { html?: string; edit?: boolean } = {},
): ParityStep => ({ do: 'paste-text', at, text, ...more });

const pst = (
  n: number,
  title: string,
  steps: ParityStep[],
  read: string,
): ParityCase =>
  parityCase({
    id: `PST-0${n}`,
    title,
    ticket: 'TEC-2073',
    steps,
    read: [read],
  });

// Numbers, a relative and an absolute formula, text, and two formats.
const SOURCE: ParityStep[] = [
  ...column('A', ['10', '20', '=A1+A2', 'abc', '0.5', '21/01/2026']),
  ...column('B', ['=A1*2', '=A2*2', '=$A$1+A3']),
  { do: 'format', at: 'A5', kind: 'percent', noChangeOk: true },
];

// The same range in each direction between the two products.
const CROSS = column('A', ['1234.5', '5%', '€5', '21/01/2026', 'abc', '=A1*2']);

const TABLE_HTML =
  '<table><tr><td colspan="2"><b>Head</b></td></tr>' +
  '<tr><td rowspan="2">a</td><td>1</td></tr>' +
  '<tr><td>5%</td></tr></table>';

export const PASTE_CASES: ParityCase[] = [
  pst(
    1,
    'copy and paste values, formulas and formats',
    [...SOURCE, copy('A1:B6'), paste('D1')],
    'A1:E6',
  ),
  pst(
    2,
    'paste values only',
    [...SOURCE, copy('A1:B6'), paste('D1', 'values')],
    'A1:E6',
  ),
  pst(
    3,
    'copy and paste of a multi-line cell',
    [
      outside('A1', 'line one\nline two', { edit: true }),
      copy('A1'),
      paste('C1'),
    ],
    'A1:C2',
  ),
  pst(
    4,
    'tab and newline separated text into a range',
    [outside('A1', '1\t2\t3\nabc\t\t5%\n=A1+B1\tTRUE\t21/01/2026')],
    'A1:C3',
  ),
  pst(
    5,
    'HTML table from outside',
    [outside('A1', 'Head\t\na\t1\n\t5%', { html: TABLE_HTML })],
    'A1:C4',
  ),
  pst(
    6,
    'Google to dSheet',
    [
      ...CROSS,
      { do: 'cross-paste', from: 'gsheets', range: 'A1:A6', to: 'C1' },
    ],
    'A1:C6',
  ),
  pst(
    7,
    'dSheet to Google',
    [...CROSS, { do: 'cross-paste', from: 'dsheet', range: 'A1:A6', to: 'C1' }],
    'A1:C6',
  ),
  pst(
    8,
    'paste in normal mode and in edit mode',
    [
      outside('A1', 'a\tb\nc\td'),
      outside('A4', 'a\tb\nc\td', { edit: true }),
      type('F1', '=1+1'),
      copy('F1'),
      paste('G1', 'edit'),
    ],
    'A1:G5',
  ),
  pst(
    9,
    'what a copy puts on the clipboard',
    [
      ...column('A', ['1', '=A1+1']),
      ...column('B', ['abc', '5%']),
      { do: 'clipboard', at: 'A1:B2' },
    ],
    'A1:B2',
  ),
];
