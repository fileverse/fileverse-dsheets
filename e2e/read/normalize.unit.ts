import { test, expect } from '@playwright/test';
import { a1, cellSnap, snapshotOf } from './normalize';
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
    align: 'right',
  });
});

test('empty cells are left out and plain values get text', () => {
  const snap = snapshotOf([
    sheet({ data: [[null, { v: null, m: null }, 'abc', 5]] }),
  ]);
  expect(snap.tabs[0].cells).toEqual({
    C1: { text: 'abc', formula: null, value: 'abc', align: 'left' },
    D1: { text: '5', formula: null, value: 5, align: 'right' },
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
    align: 'right',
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

test('a cell the grid draws blank reads blank, not as its value', () => {
  const blank = snapshotOf([sheet({ data: [[{ v: 5, m: '' }]] })]);
  const shown = snapshotOf([sheet({ data: [[{ v: 5, m: '5' }]] })]);
  expect(blank.tabs[0].cells.A1).toEqual({
    text: '',
    formula: null,
    value: 5,
    align: 'right',
  });
  expect(shown.tabs[0].cells.A1.text).toBe('5');
});

test('an inline-string cell reads its rich text even with a stale shown text', () => {
  const snap = snapshotOf([
    sheet({
      data: [
        [{ m: 'old', ct: { t: 'inlineStr', s: [{ v: 'a' }, { v: 'b' }] } }],
      ],
    }),
  ]);
  expect(snap.tabs[0].cells.A1.text).toBe('ab');
});

test('an inline-string cell with no v has its rich text as its value', () => {
  const snap = snapshotOf([
    sheet({
      data: [
        [{ ct: { t: 'inlineStr', s: [{ v: 'www.' }, { v: 'example.com' }] } }],
        [{ v: 'plain', ct: { t: 'inlineStr', s: [{ v: 'rich' }] } }],
        [{ f: '=1+1', ct: { t: 'inlineStr', s: [{ v: 'rich' }] } }],
      ],
    }),
  ]);
  expect(snap.tabs[0].cells.A1.value).toBe('www.example.com');
  expect(snap.tabs[0].cells.A2.value).toBe('plain');
  expect(snap.tabs[0].cells.A3.value).toBeNull();
});

test('an error is centred, typed or from a formula; in a Plain text cell it is not', () => {
  const snap = snapshotOf([
    sheet({
      data: [
        [
          {
            f: '=1/0',
            v: '#DIV/0!',
            m: '#DIV/0!',
            ct: { fa: 'General', t: 'e' },
          },
        ],
        [{ f: '=A0', v: '#ERROR!', m: '#ERROR!' }],
        [{ v: '#DIV/0!', m: '#DIV/0!', ct: { fa: 'General', t: 'e' } }],
        [{ v: '#DIV/0!', m: '#DIV/0!', ct: { fa: '@', t: 'e' } }],
      ],
    }),
  ]);
  expect(snap.tabs[0].cells.A1.align).toBe('center');
  expect(snap.tabs[0].cells.A2.align).toBe('center');
  expect(snap.tabs[0].cells.A3.align).toBe('center');
  expect(snap.tabs[0].cells.A4.align).toBe('left');
});

test('a cell with no value and an empty shown text is empty', () => {
  expect(
    snapshotOf([sheet({ data: [[{ v: '', m: '' }]] })]).tabs[0].cells,
  ).toEqual({});
});

test('horizontal alignment is read from ht', () => {
  expect(cellSnap({ v: 5, m: '5', ht: 2 })?.align).toBe('right');
  expect(cellSnap({ v: 5, m: '5', ht: 1 })?.align).toBe('left');
  expect(cellSnap({ v: 5, m: '5', ht: 0 })?.align).toBe('center');
});

test('number format is read from ct.fa, General is none', () => {
  const pct = cellSnap({
    v: 0.05,
    m: '5.00%',
    ct: { fa: '0.00%', t: 'n' },
  });
  expect(pct?.numberFormat).toBe('0.00%');
  const gen = cellSnap({ v: 5, m: '5', ct: { fa: 'General', t: 'n' } });
  expect(gen?.numberFormat).toBeUndefined();
});

// The same rule the grid draws with: normalizedCellAttr in
// src/sheet-engine/core/modules/cell.ts.
test('a cell with no ht reports the alignment the grid draws', () => {
  const align = (raw: Parameters<typeof cellSnap>[0]) => cellSnap(raw)?.align;
  expect(align({ v: 5, m: '5' })).toBe('right');
  expect(align({ v: '12', m: '12' })).toBe('right'); // a number held as text
  expect(align({ v: 46043, m: '21/01/2026', ct: { t: 'd' } })).toBe('right');
  expect(align({ v: 'abc', m: 'abc' })).toBe('left');
  // Google centres TRUE and FALSE.
  expect(align({ v: true, m: 'TRUE' })).toBe('center');
  expect(align({ v: false, m: 'FALSE', ct: { t: 'b' } })).toBe('center');
  // ...but a boolean in a Plain text cell stays on the left.
  expect(align({ v: true, m: 'TRUE', ct: { fa: '@', t: 's' } })).toBe('left');
  expect(align({ v: '5', m: '5', ct: { fa: '@', t: 's' } })).toBe('left');
  expect(align({ f: '=1+1', v: 2, m: '2', ct: { t: 'n' } })).toBe('right');
  expect(align(5)).toBe('right');
});

test('a 16+ digit integer held as text is drawn on the left', () => {
  const long = '12345678901234567890';
  const align = (raw: Parameters<typeof cellSnap>[0]) => cellSnap(raw)?.align;
  expect(align({ v: long, m: long })).toBe('left');
  expect(align({ v: long, m: long, ct: { fa: '#,##0.00', t: 's' } })).toBe(
    'left',
  );
  expect(align({ v: 123456789012345, m: '123456789012345' })).toBe('right');
});

test('a cell that shows nothing has no alignment', () => {
  expect(cellSnap({ bl: 1 })?.align).toBeUndefined();
});
