import { test, expect } from '@playwright/test';
import { colCenterX, covers, hiddenOnPath } from './grid';

test('a column centre is found from the widths of the columns before it', () => {
  expect(colCenterX([104], 0)).toBe(52);
  expect(colCenterX([104, 104, 104], 2)).toBe(262);
  expect(colCenterX([150, 104], 1)).toBe(203);
});

test('a selection covers a cell inside its rows and columns', () => {
  const sel = {
    row: [1, 3] as [number, number],
    column: [0, 1] as [number, number],
  };
  expect(covers(sel, 2, 1)).toBe(true);
  expect(covers(sel, 4, 1)).toBe(false);
  expect(covers(sel, 2, null)).toBe(true);
  expect(covers(sel, null, 2)).toBe(false);
  expect(covers(null, 0, 0)).toBe(false);
});

test('a mouse target behind a hidden row or column is refused', () => {
  expect(hiddenOnPath(4, 2, { rows: [], cols: [] })).toBeUndefined();
  expect(hiddenOnPath(4, 2, { rows: [6], cols: [3] })).toBeUndefined();
  expect(hiddenOnPath(4, 2, { rows: [1], cols: [] })).toBe('row 2 is hidden');
  expect(hiddenOnPath(4, 2, { rows: [], cols: [2] })).toBe(
    'column C is hidden',
  );
});
