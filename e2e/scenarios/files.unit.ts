import { test, expect } from '@playwright/test';
import type { CellSnap, Checkpoint, Snapshot } from '../read/types';
import { judge, type LegName } from '../report/verdict';
import { FILE_04 } from './files';

const exported = (c2: CellSnap): Checkpoint[] => [
  {
    label: 'export',
    snap: {
      tabs: [
        {
          name: 'Sheet1',
          hidden: false,
          cells: { C2: c2 },
          merges: [],
          hiddenRows: [],
          hiddenCols: [],
          rowHeights: {},
          colWidths: {},
          frozen: null,
        },
      ],
    },
  },
];

const plain: CellSnap = { text: '0.25', formula: null, value: 0.25 };
const percent: CellSnap = { ...plain, style: '{"fa":"#0.00%"}' };

const judgeExport = (leg: LegName, left: CellSnap, right: CellSnap) => {
  const empty: Snapshot = { tabs: [] };
  const style = (c: CellSnap) => c.style ?? null;
  return judge({
    leg,
    diffs:
      style(left) === style(right)
        ? []
        : [
            {
              tab: 'Sheet1',
              cell: 'C2',
              field: 'export:style',
              left: style(left),
              right: style(right),
            },
          ],
    left: empty,
    right: empty,
    intended: FILE_04.intended,
    known: FILE_04.known,
    failingEvents: [],
    checkpoints: { left: exported(left), right: exported(right) },
  });
};

test('a typed number format the branch exports and main drops is expected', () => {
  const judged = judgeExport('prop-off', plain, percent);
  expect(judged.unexplained).toEqual([]);
  expect(judged.unmet).toEqual([]);
  expect(judged.verdict).toBe('EXPECTED');
});

test('a branch export without the typed number format fails', () => {
  expect(judgeExport('prop-off', plain, plain).verdict).toBe('REGRESSION');
});

test('both modes of the branch export the format', () => {
  expect(judgeExport('store-on', percent, percent).verdict).toBe('PASS');
  expect(judgeExport('store-on', percent, plain).verdict).toBe('FAIL');
});
