import { expect, test } from '@playwright/test';
import type { Snapshot, TabSnap } from '../read/types';
import { checkboxCheck } from './rules';

const tab = (texts: Record<string, string>, refs: string[]): TabSnap => ({
  name: 'Sheet1',
  hidden: false,
  cells: Object.fromEntries(
    Object.entries(texts).map(([ref, text]) => [
      ref,
      { text, formula: null, value: text },
    ]),
  ),
  merges: [],
  hiddenRows: [],
  hiddenCols: [],
  rowHeights: {},
  colWidths: {},
  frozen: null,
  validations: Object.fromEntries(refs.map((r) => [r, '{}'])),
});

test('checkbox check passes when B1 is ticked and every rule is kept', () => {
  const snap: Snapshot = {
    tabs: [tab({ B1: 'yes', B2: 'no', B3: 'no' }, ['B1', 'B2', 'B3', 'C1'])],
  };
  expect(checkboxCheck(snap)).toEqual([]);
});

test('checkbox check names a lost value and a lost rule', () => {
  const snap: Snapshot = {
    tabs: [tab({ B1: 'yes', B2: 'no' }, ['B1', 'B2', 'B3'])],
  };
  expect(checkboxCheck(snap)).toEqual([
    'B3 reads undefined, want "no"',
    'C1 has no validation',
  ]);
});
