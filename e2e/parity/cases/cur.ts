import { parityCase, type ParityCase, type ParityStep } from '../model';

// TEC-2131 Currency (spec 8.2). The Google run decides what is expected.

const type = (at: string, text: string, drive?: 'ui'): ParityStep => ({
  do: 'type',
  at,
  text,
  ...(drive && { drive }),
});
// A control that leaves the cell as it was is a difference to compare.
const currency = (at: string): ParityStep => ({
  do: 'format',
  at,
  kind: 'currency',
  noChangeOk: true,
});
const column = (col: string, texts: string[]) =>
  texts.map((text, i) => type(`${col}${i + 1}`, text));

const cur = (
  n: number,
  title: string,
  steps: ParityStep[],
  read: string,
): ParityCase =>
  parityCase({
    id: `CUR-0${n}`,
    title,
    ticket: 'TEC-2131',
    steps,
    read: [read],
  });

export const CUR_CASES: ParityCase[] = [
  cur(
    1,
    'typed currency values',
    column('A', ['$5', '£5', '€5', '5$', '$1,234.5']),
    'A1:A5',
  ),
  cur(
    2,
    'apply to empty then type, to filled, delete then retype, text then number',
    [
      currency('A1'),
      type('A1', '5', 'ui'),
      type('A2', '5'),
      currency('A2'),
      type('A3', '5'),
      currency('A3'),
      { do: 'clear', at: 'A3' },
      type('A3', '7', 'ui'),
      type('A4', 'abc'),
      currency('A4'),
      type('A4', '5', 'ui'),
    ],
    'A1:A4',
  ),
  cur(
    3,
    'formulas over currency cells and mixed currencies',
    [
      ...column('A', ['£5', '$10', '£2.50']),
      ...column('C', [
        '=A1+1',
        '=A1*2',
        '=A1+A3',
        '=A1+A2',
        '=SUM(A1:A3)',
        '=A2+1',
        '=A1/A3',
      ]),
      // Euro cells both sides read as currency, so formulas are tested even
      // where a pound or dollar is read differently.
      ...column('E', ['€5', '€2.50']),
      ...column('F', ['=E1+1', '=E1*2', '=SUM(E1:E2)', '=E1/E2']),
    ],
    'A1:F7',
  ),
  cur(
    4,
    'fill and move carrying currency',
    [
      type('A1', '£5'),
      { do: 'fill', from: 'A1', to: 'A3' },
      type('B1', '1.5'),
      currency('B1'),
      { do: 'fill', from: 'B1', to: 'B3' },
      ...column('C', ['£1', '£2']),
      { do: 'fill', from: 'C1:C2', to: 'C4' },
      type('D1', '£7'),
      type('E1', '=D1*2'),
      { do: 'move', from: 'D1', to: 'D6' },
    ],
    'A1:E6',
  ),
];
