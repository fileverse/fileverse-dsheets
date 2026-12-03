import { test, expect } from '@playwright/test';
import type { CellSnap, Snapshot } from '../read/types';
import { sortCheck } from './structure';

const cell = (text: string, formula: string | null = null): CellSnap => ({
  text,
  formula,
  value: text,
});

const sorted = (): Record<string, CellSnap> => {
  const cells: Record<string, CellSnap> = {};
  for (let r = 1; r <= 5; r += 1) {
    cells[`A${r}`] = cell(String(r));
    cells[`B${r}`] = cell(String(r * 10), `=A${r}*10`);
  }
  cells.A6 = cell('15', '=SUM(A1:A5)');
  cells.C1 = cell('3', '=A3');
  return cells;
};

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

test('sort check passes when outside references keep their positions', () => {
  expect(sortCheck(snap(sorted()))).toEqual([]);
});

test('sort check names outside references rewritten by the sort', () => {
  const cells = sorted();
  cells.C1 = cell('1', '=A1');
  cells.A6 = cell('15', '=SUM(A5:A2)');
  expect(sortCheck(snap(cells))).toEqual([
    'A6 is =SUM(A5:A2) "15", want =SUM(A1:A5) "15"',
    'C1 is =A1 "1", want =A3 "3"',
  ]);
});

test('sort check names a row left unsorted', () => {
  const cells = sorted();
  cells.A1 = cell('5');
  expect(sortCheck(snap(cells))).toContain('A1 is "5", want "1"');
});
