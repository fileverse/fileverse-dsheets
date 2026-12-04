import { test, expect } from '@playwright/test';
import { checkpointDiffs } from './checkpoint';
import type { Snapshot } from '../read/types';

const snap = (text: string): Snapshot => ({
  tabs: [
    {
      name: 'Sheet1',
      hidden: false,
      cells: { A1: { text, formula: null, value: text } },
      merges: [],
      hiddenRows: [],
      hiddenCols: [],
      rowHeights: {},
      colWidths: {},
      frozen: null,
    },
  ],
});

test('checkpoints are compared by label, and one missing on a side is a difference', () => {
  expect(
    checkpointDiffs(
      [{ label: 'undone', snap: snap('one') }],
      [{ label: 'undone', snap: snap('two') }],
    ),
  ).toEqual([
    {
      tab: 'Sheet1',
      cell: 'A1',
      field: 'undone:text',
      left: 'one',
      right: 'two',
    },
    {
      tab: 'Sheet1',
      cell: 'A1',
      field: 'undone:value',
      left: 'one',
      right: 'two',
    },
  ]);
  expect(checkpointDiffs([{ label: 'undone', snap: snap('one') }], [])).toEqual(
    [
      {
        tab: '*',
        cell: null,
        field: 'undone:checkpoint',
        left: true,
        right: false,
      },
    ],
  );
});
