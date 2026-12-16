import { parityCase, type ParityCase, type ParityStep } from '../model';

// TEC-2124 Dates, UK locale (spec 8.2). The Google run decides what is expected.
// Where a case needs a date to work from, it is typed both as ISO and as
// dd/mm/yyyy, so one unread format does not hide the rest.

const type = (at: string, text: string): ParityStep => ({
  do: 'type',
  at,
  text,
});
// A control that leaves the cell as it was is a difference to compare.
const format = (
  at: string,
  kind: 'date' | 'plain' | 'clear-format',
): ParityStep => ({ do: 'format', at, kind, noChangeOk: true });
const column = (col: string, texts: string[]) =>
  texts.map((text, i) => type(`${col}${i + 1}`, text));
const fill = (from: string, to: string): ParityStep => ({
  do: 'fill',
  from,
  to,
});

const date = (
  n: number,
  title: string,
  steps: ParityStep[],
  read: string,
): ParityCase =>
  parityCase({
    id: `DATE-0${n}`,
    title,
    ticket: 'TEC-2124',
    steps,
    read: [read],
  });

export const DATE_CASES: ParityCase[] = [
  date(
    1,
    'typed dates, valid and invalid',
    column('A', [
      '21/01/2026',
      '1/2/26',
      '21-Jan-2026',
      'Jan 21 2026',
      '21 January 2026',
      'Mon 21 Jan 2026',
      '2026-01-21',
      '21/01/2026 14:30',
      '31/02/2026',
      '15/13/2026',
      '29/02/2024',
      '29/02/2025',
      'Wed 21 Jan 2026', // the right weekday, unlike A6
    ]),
    'A1:A13',
  ),
  date(
    2,
    'date arithmetic',
    [
      ...column('A', ['21/01/2026', '15/02/2026']),
      ...column('B', ['=A1+1', '=A1+30', '=A2-A1']),
      ...column('C', ['2026-01-21', '2026-02-15']),
      ...column('D', ['=C1+1', '=C1+30', '=C2-C1']),
    ],
    'A1:D3',
  ),
  date(
    3,
    'date formula results',
    column('A', [
      '=DATE(2026,1,21)',
      '=EDATE(DATE(2026,1,31),1)',
      '=EOMONTH(DATE(2026,1,15),0)',
      '=WORKDAY(DATE(2026,1,21),5)',
      '=DATEVALUE("21/01/2026")',
      '=DATEVALUE("2026-01-21")',
      '=TEXT(DATE(2026,1,21),"dd/mm/yyyy")',
    ]),
    'A1:A7',
  ),
  date(
    4,
    'drag-fill across a month end and 29 February',
    [
      type('A1', '30/01/2026'),
      fill('A1', 'A4'),
      type('B1', '28/02/2024'),
      fill('B1', 'B4'),
      type('C1', '2026-01-30'),
      fill('C1', 'C4'),
      type('D1', '2024-02-28'),
      fill('D1', 'D4'),
    ],
    'A1:D4',
  ),
  date(
    5,
    'date to plain text, number to date, clear formatting',
    [
      type('A1', '2026-01-21'),
      format('A1', 'plain'),
      type('A2', '21/01/2026'),
      format('A2', 'plain'),
      type('A3', '46043'),
      format('A3', 'date'),
      type('A4', '46043.5'),
      format('A4', 'date'),
      type('A5', '2026-01-21'),
      format('A5', 'clear-format'),
      type('A6', '21/01/2026'),
      format('A6', 'clear-format'),
      // Whether each is still a date or a number underneath.
      ...column(
        'B',
        [1, 2, 3, 4, 5, 6].map((r) => `=A${r}+1`),
      ),
    ],
    'A1:B6',
  ),
  date(
    6,
    'pasted date strings, US and UK order',
    [
      {
        do: 'paste-text',
        at: 'A1',
        text: '03/21/2026\n21/03/2026\n3/4/2026\n2026-03-21\n21-Mar-2026',
      },
    ],
    'A1:A5',
  ),
];
