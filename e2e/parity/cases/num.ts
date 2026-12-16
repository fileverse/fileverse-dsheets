import { parityCase, type ParityCase, type ParityStep } from '../model';

// TEC-2132 Text and Number (spec 8.2). Ticket notes are hypotheses only: the
// Google run decides what is expected.

type Drive = 'api' | 'ui';
const type = (at: string, text: string, drive?: Drive): ParityStep => ({
  do: 'type',
  at,
  text,
  ...(drive && { drive }),
});
// A formatted or already filled cell is typed through the UI: the API may not
// apply the cell's format the way typing does.
const retype = (at: string, text: string) => type(at, text, 'ui');
const format = (at: string, kind: 'number' | 'plain'): ParityStep => ({
  do: 'format',
  at,
  kind,
});
const wrap = (at: string, mode: 'wrap' | 'clip'): ParityStep => ({
  do: 'wrap',
  at,
  mode,
});
const column = (texts: string[]) =>
  texts.map((text, i) => type(`A${i + 1}`, text));

const num = (
  n: number,
  title: string,
  steps: ParityStep[],
  read: string,
): ParityCase =>
  parityCase({
    id: `NUM-0${n}`,
    title,
    ticket: 'TEC-2132',
    steps,
    read: [read],
  });

const LONG_TEXT = 'a long piece of text that runs well past one column';
const LONG_NUMBER = '123456789012345';

export const NUM_CASES: ParityCase[] = [
  num(
    1,
    'typed values of each kind',
    column([
      '12',
      '12.50',
      '-3',
      '0012',
      '1,234',
      ' 7 ',
      'abc',
      '12abc',
      'TRUE',
      "'123",
      '=1+1',
    ]),
    'A1:A11',
  ),
  num(
    2,
    'text and number conversion',
    [
      type('A1', '1234'),
      format('B1', 'plain'),
      retype('B1', '5'),
      type('C1', '6'),
      format('C1', 'number'),
      format('C1', 'plain'),
      type('A2', '="10"+5'),
      type('A3', '="Total: "&A1'),
      type('A4', '=VALUE("100")'),
      type('A5', '=TEXT(A1,"$#,###")'),
      // Is the typed 1234 in A1 a number to a formula, and does SUM skip the
      // plain-text B1, on both sides?
      type('A6', '=ISNUMBER(A1)'),
      type('A7', '=SUM(A1:B1)'),
      type('A8', '=COUNT(A1)'),
    ],
    'A1:C8',
  ),
  num(
    3,
    'large numbers',
    column([
      '123456789012345',
      '1234567890123456',
      '12345678901234567890',
      '123456789',
      '987654321',
      '=A4*A5',
    ]),
    'A1:A6',
  ),
  num(
    4,
    'alignment after the type of a value changes',
    [
      ...column(['5', 'abc', '5%', 'abc', '=1+1']),
      retype('A1', 'abc'),
      retype('A2', '5'),
      retype('A3', 'abc'),
      retype('A4', 'TRUE'),
      retype('A5', 'x'),
    ],
    'A1:A5',
  ),
  num(
    5,
    'Number and Plain text on filled and empty cells, then retype',
    [
      type('A1', '1234.5'),
      format('A1', 'number'),
      format('B1', 'number'),
      retype('B1', '1234.5'),
      type('C1', '1234.5'),
      format('C1', 'plain'),
      format('D1', 'plain'),
      retype('D1', '1234.5'),
      type('A2', '7'),
      format('A2', 'number'),
      retype('A2', '8'),
      type('C2', '7'),
      format('C2', 'plain'),
      retype('C2', '8'),
    ],
    'A1:D2',
  ),
  num(
    6,
    'wrap, overflow and clip on long text and long numbers',
    [
      ...column([
        LONG_TEXT,
        LONG_NUMBER,
        LONG_TEXT,
        LONG_NUMBER,
        LONG_TEXT,
        LONG_NUMBER,
      ]),
      // A1 and A2 keep the default, overflow.
      wrap('A3', 'wrap'),
      wrap('A4', 'wrap'),
      wrap('A5', 'clip'),
      wrap('A6', 'clip'),
    ],
    'A1:A6',
  ),
];
