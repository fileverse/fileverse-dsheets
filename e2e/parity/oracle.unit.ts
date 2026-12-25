import { test, expect } from '@playwright/test';
import type { CellSnap, Snapshot } from '../read/types';
import { ORC_01, ORC_02, oracleProblems } from './cases/oracle';
import { compareCase } from './compare';
import { renderSummary, type CaseResult } from './report';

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
const num = (n: number): CellSnap => ({
  text: String(n),
  formula: null,
  value: n,
});

const result = (
  id: string,
  dsheet: Snapshot,
  google: Snapshot,
): CaseResult => ({
  id,
  sheet: '007 - 001 - 2026-12-15',
  ...compareCase(id, dsheet, google, []),
});

const one = snap({ A1: num(1) });
const two = snap({ A1: num(2) });

test('ORC-02 types a different value on each side, ORC-01 the same', () => {
  expect(ORC_01.googleSteps).toBeUndefined();
  expect(ORC_01.steps).toEqual([{ do: 'type', at: 'A1', text: 'abc' }]);
  expect(ORC_02.steps).toEqual([{ do: 'type', at: 'A1', text: '1' }]);
  expect(ORC_02.googleSteps).toEqual([{ do: 'type', at: 'A1', text: '2' }]);
});

test('a sound comparator gives ORC-01 SAME and ORC-02 NEW in A1 only', () => {
  const a = result('ORC-01', one, one);
  const b = result('ORC-02', one, two);
  expect(a.verdict).toBe('SAME');
  expect(b.verdict).toBe('NEW');
  expect([...new Set(b.diffs.map((d) => d.cell))]).toEqual(['A1']);
  expect(oracleProblems([a, b])).toEqual([]);
  expect(renderSummary([a, b])).not.toContain('ORACLE BROKEN');
});

test('a wrong oracle verdict breaks the run', () => {
  for (const rows of [
    [result('ORC-01', one, two)],
    [result('ORC-02', one, one)],
    [result('ORC-02', snap({ A1: num(1), B1: num(1) }), two)],
  ]) {
    expect(oracleProblems(rows)).toHaveLength(1);
    const out = renderSummary(rows);
    expect(out).toContain('ORACLE BROKEN');
    expect(out).not.toMatch(/^Done:/m);
  }
});

test('a run without the oracle cases says so', () => {
  expect(renderSummary([result('A-1', one, one)])).toContain(
    'Oracle cases not run',
  );
});
