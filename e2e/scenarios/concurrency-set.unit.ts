import { test, expect } from '@playwright/test';
import type { CellSnap, Snapshot } from '../read/types';
import { con03Check, con04Back, con04Hidden } from './concurrency-set';

const snap = (
  column: (string | null)[],
  style: Record<string, string> = {},
): Snapshot => {
  const cells: Record<string, CellSnap> = {};
  column.forEach((text, i) => {
    if (text !== null)
      cells[`A${i + 1}`] = {
        text,
        formula: null,
        value: text,
        ...(style[`A${i + 1}`] ? { style: style[`A${i + 1}`] } : {}),
      };
  });
  return {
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
  };
};

const withNote = (s: Snapshot, ref = 'C3'): Snapshot => {
  s.tabs[0].cells[ref] = { text: 'note', formula: null, value: 'note' };
  return s;
};

test('an edit beside the sorted range follows the row it was typed on', () => {
  expect(con03Check(withNote(snap(['1', '2', '99', '4', '5'])))).toEqual([]);
  expect(con03Check(withNote(snap(['1', '2', '99', '4', '5']), 'C2'))).toEqual([
    'C3 is null, want "note" (on the row B typed it beside)',
    'C2 is "note", want null',
  ]);
});

test('a sort lost under a concurrent edit fails, even with the same values', () => {
  expect(con03Check(withNote(snap(['5', '99', '1', '4', '2'])))).toEqual([
    'A1 is "5", want "1"',
    'A2 is "99", want "2"',
    'A3 is "1", want "99"',
    'A5 is "2", want "5"',
  ]);
  expect(con03Check(withNote(snap(['1', '2', '3', '4', '5'])))).toEqual([
    'A3 is "3", want "99"',
  ]);
});

test('rows deleted under a concurrent format stay hidden until the undo', () => {
  expect(con04Hidden(snap([null, null, null]))).toEqual([]);
  expect(con04Hidden(snap(['x', null, null]))).toEqual([
    'A1 is "x", want null',
  ]);
});

test('the undo brings the rows back with the format, and nothing more', () => {
  const bold = '{"bl":"1"}';
  expect(
    con04Back(snap(['x', 'y', 'z'], { A1: bold, A2: bold, A3: bold })),
  ).toEqual([]);
  expect(
    con04Back(snap(['x', 'y', 'z', 'x'], { A1: bold, A2: bold, A3: bold })),
  ).toEqual(['A4 is "x", want null']);
  expect(con04Back(snap(['x', 'y', 'z']))).toEqual([
    'A1 lost its bold after the undo',
    'A2 lost its bold after the undo',
    'A3 lost its bold after the undo',
  ]);
});
