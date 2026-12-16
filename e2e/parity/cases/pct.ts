import { parityCase, type ParityCase, type ParityStep } from '../model';

// TEC-2129 Percentage (spec 8.2). The Google run decides what is expected.

const type = (at: string, text: string, drive?: 'ui'): ParityStep => ({
  do: 'type',
  at,
  text,
  ...(drive && { drive }),
});
const percent = (at: string): ParityStep => ({
  do: 'format',
  at,
  kind: 'percent',
});
// The button may rightly or wrongly leave the cell as it was: compare it.
const press = (
  at: string,
  kind: 'percent' | 'decimal+' | 'decimal-',
): ParityStep => ({ do: 'format', at, kind, noChangeOk: true });

const pct = (
  n: number,
  title: string,
  steps: ParityStep[],
  read: string,
): ParityCase =>
  parityCase({
    id: `PCT-0${n}`,
    title,
    ticket: 'TEC-2129',
    steps,
    read: [read],
  });

const PLAIN = ['5', '5.5', '-2', '0.05'];
const cells = PLAIN.map((_, i) => `A${i + 1}`);

export const PCT_CASES: ParityCase[] = [
  pct(
    1,
    'typed percentages',
    ['5%', '5.5%', '-2%', '50 %', '5%%'].map((text, i) =>
      type(`A${i + 1}`, text),
    ),
    'A1:A5',
  ),
  pct(
    2,
    'type a number, then apply percent',
    [
      ...PLAIN.map((text, i) => type(cells[i], text)),
      ...cells.map((at) => percent(at)),
    ],
    'A1:A4',
  ),
  pct(
    3,
    'apply percent to an empty cell, then type',
    [
      ...cells.map((at) => percent(at)),
      ...PLAIN.map((text, i) => type(cells[i], text, 'ui')),
    ],
    'A1:A4',
  ),
  pct(
    4,
    'formulas over percent cells',
    [
      type('A1', '5%'),
      type('A2', '10%'),
      type('B1', '20%'),
      type('C1', '=A1+1'),
      type('C2', '=A1*2'),
      type('C3', '=A1+B1'),
      type('C4', '=SUM(A1:A2)'),
      type('C5', '=56%+1'),
    ],
    'A1:C5',
  ),
  pct(
    5,
    'decimals, Number, percent twice and edit mode on percent cells',
    [
      type('A1', '5%'),
      press('A1', 'decimal+'),
      type('A2', '5.55%'),
      press('A2', 'decimal-'),
      type('A3', '5%'),
      { do: 'format', at: 'A3', kind: 'number' },
      type('A4', '5'),
      percent('A4'),
      press('A4', 'percent'),
      type('A5', '5.5%'),
      { do: 'edit', at: 'A5' },
      { do: 'edit', at: 'A1' },
    ],
    'A1:A5',
  ),
];
