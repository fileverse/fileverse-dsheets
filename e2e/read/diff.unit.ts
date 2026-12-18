import { test, expect } from '@playwright/test';
import { diffSnapshots, formatDiff } from './diff';
import type { Snapshot } from './types';

const snap = (
  cells: Snapshot['tabs'][number]['cells'],
  name = 'Sheet1',
): Snapshot => ({
  tabs: [
    {
      name,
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

test('equal snapshots have no diff', () => {
  const a = snap({ A1: { text: 'x', formula: null, value: 'x' } });
  expect(diffSnapshots(a, structuredClone(a))).toEqual([]);
});

test('a difference only in shown text is reported', () => {
  const a = snap({
    E3: { text: 'big', formula: '=IF(C1>5,"big","small")', value: 'big' },
  });
  const b = snap({
    E3: { text: 'NaN ETH', formula: '=IF(C1>5,"big","small")', value: 'big' },
  });
  expect(diffSnapshots(a, b)).toEqual([
    { tab: 'Sheet1', cell: 'E3', field: 'text', left: 'big', right: 'NaN ETH' },
  ]);
  expect(formatDiff(diffSnapshots(a, b)[0])).toBe(
    'Sheet1!E3 text: "big" vs "NaN ETH"',
  );
});

test('a cell on one side only is reported field by field', () => {
  const a = snap({ B2: { text: '1', formula: null, value: 1 } });
  const diffs = diffSnapshots(a, snap({}));
  expect(diffs.map((d) => d.field)).toEqual(['text', 'value']);
});

test('tab lists that differ are reported once', () => {
  const diffs = diffSnapshots(snap({}, 'One'), snap({}, 'Two'));
  expect(diffs).toEqual([
    { tab: '*', cell: null, field: 'tabs', left: ['One'], right: ['Two'] },
  ]);
});

test('cells are listed by row, then column', () => {
  const a = snap({
    B10: { text: 'a', formula: null, value: 'a' },
    C2: { text: 'b', formula: null, value: 'b' },
    A2: { text: 'c', formula: null, value: 'c' },
  });
  expect(
    diffSnapshots(a, snap({}))
      .filter((d) => d.field === 'text')
      .map((d) => d.cell),
  ).toEqual(['A2', 'C2', 'B10']);
});

test('a cell that differs only in style is reported', () => {
  const a = snap({
    A1: { text: 'x', formula: null, value: 'x', style: '{"bl":"1"}' },
  });
  const b = snap({ A1: { text: 'x', formula: null, value: 'x' } });
  expect(diffSnapshots(a, b)).toEqual([
    {
      tab: 'Sheet1',
      cell: 'A1',
      field: 'style',
      left: '{"bl":"1"}',
      right: null,
    },
  ]);
});

test('a rule whose format differs is reported as a tab difference', () => {
  const a = snap({});
  const b = snap({});
  a.tabs[0].rules = ['{"format":{"textColor":"#f00"}}'];
  b.tabs[0].rules = ['{"format":{"textColor":"#00f"}}'];
  expect(diffSnapshots(a, b).map((d) => d.field)).toEqual(['rules']);
});

test('named ranges that differ are reported once, for the workbook', () => {
  const a = { ...snap({}), names: ['Pair=Sheet1!A1:A2'] };
  const b = { ...snap({}), names: ['Pair=Sheet1!A1:A3'] };
  expect(diffSnapshots(a, b)).toEqual([
    {
      tab: '*',
      cell: null,
      field: 'names',
      left: ['Pair=Sheet1!A1:A2'],
      right: ['Pair=Sheet1!A1:A3'],
    },
  ]);
});

test('align differences are ignored by default and found when asked', () => {
  const a = snap({
    A1: { text: '5', formula: null, value: 5, align: 'right' },
  });
  const b = snap({
    A1: { text: '5', formula: null, value: 5, align: 'left' },
  });
  expect(diffSnapshots(a, b)).toEqual([]);
  expect(diffSnapshots(a, b, { cellFields: ['align'] })).toEqual([
    { tab: 'Sheet1', cell: 'A1', field: 'align', left: 'right', right: 'left' },
  ]);
});

test('numberFormat differences are found when asked', () => {
  const a = snap({
    A1: { text: '5%', formula: null, value: 0.05, numberFormat: '0.00%' },
  });
  const b = snap({ A1: { text: '5%', formula: null, value: 0.05 } });
  expect(diffSnapshots(a, b)).toEqual([]);
  expect(diffSnapshots(a, b, { cellFields: ['numberFormat'] })).toHaveLength(1);
});
