import { test, expect } from '@playwright/test';
import { compareExports, exportCheckpoints } from './exports';
import type { Snapshot } from '../read/types';

const snap = (text: string): Snapshot => ({
  tabs: [
    {
      name: 'csv',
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

test('exports are compared per kind: both failed is reported apart, one failed is a difference, both read are diffed', () => {
  const both = compareExports(
    ['xlsx', 'csv'],
    [
      { kind: 'xlsx', snap: null, issue: 'no exported file' },
      { kind: 'csv', snap: snap('a') },
    ],
    [
      { kind: 'xlsx', snap: null, issue: 'no exported file' },
      { kind: 'csv', snap: snap('b') },
    ],
  );
  expect(both.failedBoth).toBe(
    'xlsx export failed on both sides: no exported file / no exported file',
  );
  expect(both.diffs.map((d) => d.field)).toEqual(['csv:text', 'csv:value']);
  const one = compareExports(
    ['json'],
    [{ kind: 'json', snap: snap('a') }],
    [{ kind: 'json', snap: null, issue: 'no exported file' }],
  );
  expect(one.failedBoth).toBeUndefined();
  expect(one.diffs).toEqual([
    {
      tab: '*',
      cell: null,
      field: 'json',
      left: 'ok',
      right: 'no exported file',
    },
  ]);
});

test('an exported file can be judged like a checkpoint named after its kind', () => {
  expect(
    exportCheckpoints([
      { kind: 'xlsx', snap: snap('a') },
      { kind: 'csv', snap: null, issue: 'no exported file' },
      { kind: 'json', snap: snap('b') },
    ]).map((c) => c.label),
  ).toEqual(['export', 'json']);
});
