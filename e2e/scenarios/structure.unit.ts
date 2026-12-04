import { test, expect } from '@playwright/test';
import type { CellSnap, Snapshot } from '../read/types';
import { diffSnapshots } from '../read/diff';
import { judge, type LegName } from '../report/verdict';
import { STR_11, sortCheck } from './structure';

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

const judgeShifted = (leg: LegName, left: Snapshot, right: Snapshot) =>
  judge({
    leg,
    diffs: diffSnapshots(left, right),
    left,
    right,
    intended: STR_11.intended,
    known: STR_11.known,
    failingEvents: [],
  });

const shifted = (text: string, value: string | number) =>
  snap({ D1: { text, formula: '=B3', value } });

test('a shifted formula a collaborator recalculates is expected in two windows', () => {
  const judged = judgeShifted(
    'two-windows',
    shifted('b3', 'b3'),
    shifted('0', 0),
  );
  expect(judged.unexplained).toEqual([]);
  expect(judged.unmet).toEqual([]);
  expect(judged.verdict).toBe('EXPECTED');
});

test('one window keeps the old result in both modes', () => {
  const same = shifted('b3', 'b3');
  expect(judgeShifted('store-on', same, same).verdict).toBe('PASS');
  expect(judgeShifted('store-on', same, shifted('0', 0)).verdict).toBe('FAIL');
});
