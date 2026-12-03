import { test, expect } from '@playwright/test';
import { a1, snapshotOf } from './normalize';
import type { RawSheet } from './types';

const sheet = (over: Partial<RawSheet>): RawSheet => ({
  name: 'Sheet1',
  order: 0,
  hide: 0,
  data: null,
  celldata: null,
  config: {},
  frozen: null,
  ...over,
});

test('a1 names cells past Z', () => {
  expect(a1(0, 0)).toBe('A1');
  expect(a1(9, 25)).toBe('Z10');
  expect(a1(0, 26)).toBe('AA1');
  expect(a1(0, 701)).toBe('ZZ1');
});

test('cells from data and from celldata give the same snapshot', () => {
  const cell = { v: 18, m: '18.00 ETH', f: '=C1*2' };
  const fromData = snapshotOf([
    sheet({ data: [[null, null, null, null, cell]] }),
  ]);
  const fromCelldata = snapshotOf([
    sheet({ celldata: [{ r: 0, c: 4, v: cell }] }),
  ]);
  expect(fromData).toEqual(fromCelldata);
  expect(fromData.tabs[0].cells.E1).toEqual({
    text: '18.00 ETH',
    formula: '=C1*2',
    value: 18,
  });
});

test('empty cells are left out and plain values get text', () => {
  const snap = snapshotOf([
    sheet({ data: [[null, { v: null, m: null }, 'abc', 5]] }),
  ]);
  expect(snap.tabs[0].cells).toEqual({
    C1: { text: 'abc', formula: null, value: 'abc' },
    D1: { text: '5', formula: null, value: 5 },
  });
});

test('volatile formulas keep their formula only', () => {
  const snap = snapshotOf([
    sheet({ data: [[{ v: 0.42, m: '0.42', f: '=RAND()' }]] }),
  ]);
  expect(snap.tabs[0].cells.A1).toEqual({
    text: null,
    formula: '=RAND()',
    value: null,
  });
});

test('rich text cells read as their joined text', () => {
  const snap = snapshotOf([
    sheet({ data: [[{ ct: { s: [{ v: 'a' }, { v: 'b' }] } }]] }),
  ]);
  expect(snap.tabs[0].cells.A1.text).toBe('ab');
});

test('tabs follow order and layout reads as cell names', () => {
  const snap = snapshotOf([
    sheet({ name: 'Two', order: 1 }),
    sheet({
      name: 'One',
      order: 0,
      hide: 1,
      config: {
        merge: { '0_0': { r: 0, c: 0, rs: 2, cs: 3 } },
        rowhidden: { 4: 0 },
        colhidden: { 2: 0 },
        rowlen: { 0: 30 },
        columnlen: { 1: 120 },
      },
    }),
  ]);
  expect(snap.tabs.map((t) => t.name)).toEqual(['One', 'Two']);
  expect(snap.tabs[0]).toMatchObject({
    hidden: true,
    merges: ['A1:C2'],
    hiddenRows: [5],
    hiddenCols: ['C'],
    rowHeights: { '1': 30 },
    colWidths: { B: 120 },
  });
});
