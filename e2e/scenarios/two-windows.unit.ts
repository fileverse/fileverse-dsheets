import { test, expect } from '@playwright/test';
import { judgeSplits, offSplitBlocked } from './two-windows';
import { scenario } from './model';
import type { Snapshot } from '../read/types';

test('a two-window leg whose store-off split did not run or settle is blocked, not passed', () => {
  expect(
    offSplitBlocked({ settled: false, blocked: 'collaboration status error' }),
  ).toBe('store-off split not compared: collaboration status error');
  expect(offSplitBlocked({ settled: false })).toBe(
    'store-off split not compared: v1 did not settle',
  );
  expect(offSplitBlocked({ settled: true })).toBeUndefined();
});

const tabWith = (text: string): Snapshot => ({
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

const split = (end: string, mid: string) => ({
  a: tabWith(end),
  checkpoints: [{ label: 'col-undone', snap: tabWith(mid) }],
});

test('two windows compare the checkpoints window A took, not only the end', () => {
  const s = scenario('X-02', 'x', async () => undefined);
  const judged = judgeSplits(s, split('1', 'old'), split('1', 'lost'));
  expect(judged.verdict).toBe('FAIL');
  expect(judged.diffs).toEqual([
    'Sheet1!A1 col-undone:text: "old" vs "lost"',
    'Sheet1!A1 col-undone:value: "old" vs "lost"',
  ]);
});

test('a two-window intended entry can name a checkpoint', () => {
  const s = scenario('X-03', 'x', async () => undefined, {
    intended: [
      {
        leg: 'two-windows',
        tab: 'Sheet1',
        cell: 'A1',
        field: 'text',
        left: 'old',
        right: 'new',
        checkpoint: 'col-undone',
      },
      {
        leg: 'two-windows',
        tab: 'Sheet1',
        cell: 'A1',
        field: 'value',
        left: 'old',
        right: 'new',
        checkpoint: 'col-undone',
      },
    ],
  });
  const judged = judgeSplits(s, split('1', 'old'), split('1', 'new'));
  expect(judged.verdict).toBe('EXPECTED');
  expect(judged.unmet).toEqual([]);
});
