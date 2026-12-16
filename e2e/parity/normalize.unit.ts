import { test, expect } from '@playwright/test';
import { diffSnapshots } from '../read/diff';
import type { CellSnap, Snapshot } from '../read/types';
import { normalizeCell, normalizeForParity } from './normalize';

const snap = (cells: Record<string, CellSnap>): Snapshot => ({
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

const cellsOf = (s: Snapshot) => normalizeForParity(s).tabs[0].cells;
const FIELDS = ['text', 'formula', 'value', 'align', 'numberFormat'] as const;
const same = (a: Snapshot, b: Snapshot) =>
  diffSnapshots(normalizeForParity(a), normalizeForParity(b), {
    cellFields: FIELDS,
  });

test('function names are upper-cased and ; separators become commas', () => {
  const c = cellsOf(
    snap({
      A1: { text: '3', formula: '=sum(A1;B1)+if(A2>1;2;3)', value: 3 },
    }),
  );
  expect(c.A1.formula).toBe('=SUM(A1,B1)+IF(A2>1,2,3)');
});

test('strings inside a formula are left alone', () => {
  const c = cellsOf(
    snap({
      A1: { text: 'x', formula: '=concat("a;b";text(1;"dd;mm"))', value: 'x' },
      A2: { text: 'x', formula: "=sum('my;sheet'!A1;1)", value: 1 },
    }),
  );
  expect(c.A1.formula).toBe('=CONCAT("a;b",TEXT(1,"dd;mm"))');
  expect(c.A2.formula).toBe("=SUM('my;sheet'!A1,1)");
});

test('formulas that differ only in case and separator compare equal', () => {
  const a = snap({ A1: { text: '6', formula: '=sum(A1;A2)', value: 6 } });
  const b = snap({ A1: { text: '6', formula: '=SUM(A1,A2)', value: 6 } });
  expect(same(a, b)).toEqual([]);
});

test('#N/A and #N/A! are the same error, in text and in value', () => {
  const a = snap({ A1: { text: '#N/A', formula: '=NA()', value: '#N/A' } });
  const b = snap({ A1: { text: '#N/A!', formula: '=NA()', value: '#N/A!' } });
  expect(same(a, b)).toEqual([]);
  expect(cellsOf(b).A1).toMatchObject({ text: '#N/A', value: '#N/A' });
});

test('other errors and plain text are not changed', () => {
  const c = cellsOf(
    snap({
      A1: { text: '#DIV/0!', formula: null, value: '#DIV/0!' },
      A2: { text: '#N/A is text', formula: null, value: '#N/A is text' },
    }),
  );
  expect(c.A1.text).toBe('#DIV/0!');
  expect(c.A2.text).toBe('#N/A is text');
});

test('a number format equals itself and General equals unset', () => {
  const pct = snap({
    A1: { text: '5.00%', formula: null, value: 0.05, numberFormat: '0.00%' },
  });
  expect(same(pct, structuredClone(pct))).toEqual([]);
  expect(cellsOf(pct).A1.numberFormat).toBe('0.00%');
  const general = snap({
    A1: { text: '5', formula: null, value: 5, numberFormat: 'General' },
  });
  const unset = snap({ A1: { text: '5', formula: null, value: 5 } });
  expect(same(general, unset)).toEqual([]);
  expect(cellsOf(general).A1.numberFormat).toBeUndefined();
});

test('different formats stay different', () => {
  const a = snap({
    A1: { text: '5%', formula: null, value: 0.05, numberFormat: '0%' },
  });
  const b = snap({
    A1: { text: '5%', formula: null, value: 0.05, numberFormat: '0.00%' },
  });
  expect(same(a, b)).toHaveLength(1);
});

test('a cell with empty text equals no cell', () => {
  const withEmpty = snap({
    A1: { text: '', formula: null, value: '' },
    A2: { text: null, formula: null, value: null, align: 'right' },
    A3: { text: 'x', formula: null, value: 'x' },
  });
  const without = snap({ A3: { text: 'x', formula: null, value: 'x' } });
  expect(same(withEmpty, without)).toEqual([]);
  expect(Object.keys(cellsOf(withEmpty))).toEqual(['A3']);
});

test('numbers are compared exactly, never rounded', () => {
  const sum = 0.1 + 0.2;
  const a = snap({ A1: { text: '0.3', formula: '=0.1+0.2', value: sum } });
  expect(cellsOf(a).A1.value).toBe(sum);
  const b = snap({ A1: { text: '0.3', formula: '=0.1+0.2', value: 0.3 } });
  expect(same(a, b)).toEqual([
    {
      tab: 'Sheet1',
      cell: 'A1',
      field: 'value',
      left: sum,
      right: 0.3,
    },
  ]);
});

test('an invalid date typed as text reads the same on both sides', () => {
  const typed = (ref: string, text: string): Record<string, CellSnap> => ({
    [ref]: { text, formula: null, value: text },
  });
  const dsheet = snap({
    ...typed('A1', '31/02/2026'),
    ...typed('B1', '15/13/2026'),
    // dSheet holds an empty string where Google holds nothing
    C1: { text: '', formula: null, value: '' },
  });
  const google = snap({
    ...typed('A1', '31/02/2026'),
    ...typed('B1', '15/13/2026'),
  });
  expect(same(dsheet, google)).toEqual([]);
});

test('normalising does not change its input and is idempotent', () => {
  const input = snap({
    A1: {
      text: '#N/A!',
      formula: '=sum(A1;A2)',
      value: '#N/A!',
      numberFormat: 'General',
    },
    A2: { text: '', formula: null, value: '' },
  });
  const copy = structuredClone(input);
  const once = normalizeForParity(input);
  expect(input).toEqual(copy);
  expect(normalizeForParity(once)).toEqual(once);
});

test('tab names and layout fields pass through', () => {
  const s = snap({});
  s.tabs[0].merges = ['A1:B2'];
  s.names = ['n'];
  const out = normalizeForParity(s);
  expect(out.tabs[0].merges).toEqual(['A1:B2']);
  expect(out.names).toEqual(['n']);
});

test('the case of the month letters in a date format does not differ', () => {
  const fa = (numberFormat: string) =>
    normalizeCell({ text: 'x', formula: null, value: 1, numberFormat })
      ?.numberFormat;
  expect(fa('dd/MM/yyyy')).toBe(fa('dd/mm/yyyy'));
  expect(fa('d/M/yyyy')).not.toBe(fa('dd/MM/yyyy'));
  // Not a date: left alone, quoted and bracketed text included.
  expect(fa('#,##0.0,,"M"')).toBe('#,##0.0,,"M"');
  expect(fa('[$Md-809]#,##0 M')).toBe('[$Md-809]#,##0 M');
});

test('a rich text cell reads the same as a plain multi-line one', () => {
  const rich = normalizeCell({ text: 'a\r\nb', formula: null, value: null });
  const flat = normalizeCell({ text: 'a\nb', formula: null, value: 'a\nb' });
  expect(rich).toEqual(flat);
  // Extra line breaks are content, not spelling.
  expect(
    normalizeCell({ text: '2\r\n\r\n', formula: null, value: null })?.text,
  ).toBe('2\n\n');
});
