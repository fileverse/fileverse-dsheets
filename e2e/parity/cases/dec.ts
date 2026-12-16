import { parityCase, type ParityCase, type ParityStep } from '../model';

// TEC-2130 Decimal (spec 8.2). The Google run decides what is expected.

const type = (at: string, text: string, drive?: 'ui'): ParityStep => ({
  do: 'type',
  at,
  text,
  ...(drive && { drive }),
});
// A button that leaves the cell as it was is a difference to compare.
const press = (
  at: string,
  kind: 'decimal+' | 'decimal-' | 'clear-format',
  times = 1,
): ParityStep[] =>
  Array.from({ length: times }, () => ({
    do: 'format',
    at,
    kind,
    noChangeOk: true,
  }));
const edit = (at: string): ParityStep => ({ do: 'edit', at });
const column = (col: string, texts: string[]) =>
  texts.map((text, i) => type(`${col}${i + 1}`, text));

const dec = (
  n: number,
  title: string,
  steps: ParityStep[],
  read: string,
  tolerance?: number,
): ParityCase =>
  parityCase({
    id: `DEC-0${n}`,
    title,
    ticket: 'TEC-2130',
    steps,
    read: [read],
    ...(tolerance && { tolerance }),
  });

export const DEC_CASES: ParityCase[] = [
  dec(
    1,
    'increase one, two, three times, and decrease past zero',
    [
      ...column('A', ['5', '5', '5', '1.5', '1234']),
      ...press('A1', 'decimal+'),
      ...press('A2', 'decimal+', 2),
      ...press('A3', 'decimal+', 3),
      ...press('A4', 'decimal-', 3),
      ...press('A5', 'decimal-'),
    ],
    'A1:A5',
  ),
  dec(
    2,
    'a range with different decimal counts, then increase and decrease',
    [
      ...column('A', ['1', '1.25', '1.125']),
      ...column('B', ['1', '1.25', '1.125']),
      ...press('A1:A3', 'decimal+'),
      ...press('B1:B3', 'decimal-'),
    ],
    'A1:B3',
  ),
  dec(
    3,
    'rounding at display',
    [
      ...column('A', ['123.365', '123.365', '0.5', '1.5', '2.5', '-1.5']),
      ...press('A1', 'decimal-'),
      ...press('A2', 'decimal-', 2),
      ...['A3', 'A4', 'A5', 'A6'].flatMap((at) => press(at, 'decimal-')),
    ],
    'A1:A6',
  ),
  dec(
    4,
    'edit mode after a format, and removing the format',
    [
      ...column('A', ['123.456', '1.5', '123.456', '1.5']),
      ...press('A1', 'decimal-'),
      ...press('A2', 'decimal+'),
      ...press('A3', 'decimal-'),
      ...press('A4', 'decimal+', 2),
      edit('A1'),
      edit('A2'),
      ...press('A3', 'clear-format'),
      ...press('A4', 'clear-format'),
    ],
    'A1:A4',
  ),
  dec(
    5,
    'formula results',
    [
      ...column('A', ['1.25', '2.5']),
      ...press('A1', 'decimal+'),
      ...press('A2', 'decimal+'),
      type('A3', '=A1+A2'),
      type('A4', '=0.1+0.2'),
      type('A5', '=1/3'),
      type('A6', '=10000000000000000+1'),
      type('A7', '=1234567.891*1234567.891'),
      type('A8', '=0.1+0.2'),
      ...press('A8', 'decimal+'),
      type('A9', '=2/3'),
      ...press('A9', 'decimal-'),
    ],
    'A1:A9',
    1e-15,
  ),
  dec(
    6,
    'text then number in a decimal cell, and fill carrying the format',
    [
      ...column('A', ['5', '5']),
      ...press('A1', 'decimal+'),
      ...press('A2', 'decimal+'),
      type('A1', 'abc', 'ui'),
      type('A2', 'abc', 'ui'),
      type('A2', '7', 'ui'),
      type('B1', '1.5'),
      ...press('B1', 'decimal+'),
      { do: 'fill', from: 'B1', to: 'B3' },
      ...column('C', ['1', '2']),
      ...press('C1:C2', 'decimal+'),
      { do: 'fill', from: 'C1:C2', to: 'C4' },
    ],
    'A1:C4',
  ),
];
