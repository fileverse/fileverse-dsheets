import { test, expect } from '@playwright/test';
import { isSettled } from './settle';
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
const marker = { tab: 'Sheet1', cell: 'H1', text: 'sync-1' };

test('two empty windows are not settled before the marker arrives', () => {
  expect(isSettled(snap({}), snap({}), marker)).toBe(false);
});

test('equal windows that both show the marker are settled', () => {
  const s = snap({ H1: { text: 'sync-1', formula: null, value: 'sync-1' } });
  expect(isSettled(s, structuredClone(s), marker)).toBe(true);
});

test('the marker on one side only is not settled', () => {
  const s = snap({ H1: { text: 'sync-1', formula: null, value: 'sync-1' } });
  expect(isSettled(s, snap({}), marker)).toBe(false);
});
