import { test, expect } from '@playwright/test';
import { judge, type CellExpectation, type KnownIssue } from './verdict';
import { diffSnapshots } from '../read/diff';
import type { Snapshot } from '../read/types';

const snap = (cells: Snapshot['tabs'][number]['cells']): Snapshot => ({
  tabs: [
    {
      name: 'Sheet1',
      hidden: false,
      cells,
      merges: [],
      hiddenRows: [],
      hiddenCols: [],
      rowHeights: {},
      colWidths: {},
      frozen: null,
    },
  ],
});
const cell = (
  text: string,
  value: string | number,
  formula: string | null = null,
) => ({ text, formula, value });
const run = (
  left: Snapshot,
  right: Snapshot,
  intended: CellExpectation[] = [],
  known: KnownIssue[] = [],
  leg: 'prop-off' | 'store-on' = 'prop-off',
  failingEvents: string[] = [],
) =>
  judge({
    leg,
    diffs: diffSnapshots(left, right),
    left,
    right,
    intended,
    known,
    failingEvents,
  });

const E1 = '=C1*2';
const E3 = '=IF(C1>5,"big","small")';
const intended: CellExpectation[] = [
  {
    leg: 'prop-off',
    tab: 'Sheet1',
    cell: 'E1',
    field: 'text',
    left: '18',
    right: '18.00 ETH',
  },
  {
    leg: 'prop-off',
    tab: 'Sheet1',
    cell: 'E3',
    field: 'text',
    left: 'big',
    right: 'big',
  },
];

test('equal sides pass', () => {
  const s = snap({ A1: cell('x', 'x') });
  expect(run(s, structuredClone(s)).verdict).toBe('PASS');
});

test('a difference that matches an intended entry exactly is EXPECTED', () => {
  const left = snap({ E1: cell('18', 18, E1), E3: cell('big', 'big', E3) });
  const right = snap({
    E1: cell('18.00 ETH', 18, E1),
    E3: cell('big', 'big', E3),
  });
  expect(run(left, right, intended).verdict).toBe('EXPECTED');
});

test('"NaN ETH" on a text formula is a REGRESSION even when the unit is intended elsewhere', () => {
  const left = snap({ E1: cell('18', 18, E1), E3: cell('big', 'big', E3) });
  const right = snap({
    E1: cell('18.00 ETH', 18, E1),
    E3: cell('NaN ETH', 'big', E3),
  });
  const result = run(left, right, intended);
  expect(result.verdict).toBe('REGRESSION');
  expect(result.unmet.map((e) => e.cell)).toEqual(['E3']);
});

test('an intended difference that did not happen is not EXPECTED', () => {
  const left = snap({ E1: cell('18', 18, E1), E3: cell('big', 'big', E3) });
  expect(run(left, structuredClone(left), intended).verdict).toBe('REGRESSION');
});

test('a difference matching a known issue exactly is KNOWN; a near miss is not', () => {
  const left = snap({ B2: cell('1', 1) });
  const right = snap({ B2: cell('2', 2) });
  const known: KnownIssue[] = [
    {
      id: 'K-1',
      leg: 'store-on',
      tab: 'Sheet1',
      cell: 'B2',
      field: 'text',
      left: '1',
      right: '2',
    },
    {
      id: 'K-1',
      leg: 'store-on',
      tab: 'Sheet1',
      cell: 'B2',
      field: 'value',
      left: 1,
      right: 2,
    },
  ];
  expect(run(left, right, [], known, 'store-on').verdict).toBe('KNOWN');
  const near = snap({ B2: cell('3', 3) });
  expect(run(left, near, [], known, 'store-on').verdict).toBe('FAIL');
});

test('a failing store event fails an otherwise equal leg', () => {
  const s = snap({ A1: cell('x', 'x') });
  expect(
    run(s, structuredClone(s), [], [], 'store-on', ['self-check-mismatch'])
      .verdict,
  ).toBe('FAIL');
});

test('a reload difference on an intended cell is reported unless it matches the entry exactly', () => {
  const left = snap({ E3: cell('big', 'big', E3) });
  const right = structuredClone(left);
  const reloadedRight = snap({
    E3: { text: 'oops', formula: E3, value: 'big' },
  });
  const diffs = [
    ...diffSnapshots(left, right),
    ...diffSnapshots(left, reloadedRight),
  ];
  const result = judge({
    leg: 'prop-off',
    diffs,
    left,
    right,
    intended: [intended[1]],
    known: [],
    failingEvents: [],
  });
  expect(result.verdict).toBe('REGRESSION');
  expect(result.unexplained.map((d) => `${d.cell} ${d.field}`)).toEqual([
    'E3 text',
  ]);
});

test("an intended entry can name a checkpoint, and matches only that checkpoint's difference", () => {
  const left = snap({ A1: cell('5', 5) });
  const right = snap({ A1: cell('5', 5) });
  const deleted = (text: string) =>
    snap({ A1: { text, formula: '=Sheet2!A1', value: text } });
  const entry: CellExpectation = {
    leg: 'store-on',
    tab: 'Sheet1',
    cell: 'A1',
    field: 'text',
    left: '5',
    right: '#REF!',
    checkpoint: 'deleted',
  };
  const result = judge({
    leg: 'store-on',
    diffs: [
      {
        tab: 'Sheet1',
        cell: 'A1',
        field: 'deleted:text',
        left: '5',
        right: '#REF!',
      },
    ],
    left,
    right,
    intended: [entry],
    known: [],
    failingEvents: [],
    checkpoints: {
      left: [{ label: 'deleted', snap: deleted('5') }],
      right: [{ label: 'deleted', snap: deleted('#REF!') }],
    },
  });
  expect(result.verdict).toBe('EXPECTED');
});
