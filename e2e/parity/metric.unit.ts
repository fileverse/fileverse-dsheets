import { test, expect } from '@playwright/test';
import type { ClassifiedDiff } from './compare';
import {
  areaOf,
  cellCount,
  matchesArea,
  parityMetric,
  renderMetric,
} from './metric';
import type { CaseResult } from './report';

const diff = (cell: string, field = 'value'): ClassifiedDiff => ({
  tab: 'Sheet1',
  cell,
  field,
  left: '1',
  right: 1,
  class: 'new',
  ref: null,
});

const result = (over: Partial<CaseResult>): CaseResult => ({
  id: 'entry.number.a',
  sheet: '020 - 003 - 2026-12-21',
  verdict: 'SAME',
  diffs: [],
  stale: [],
  ambiguous: [],
  ...over,
});

const reads: Record<string, string[]> = {
  'entry.number.a': ['A1:B2'],
  'entry.number.b': ['A1:A4'],
  'entry.number.c': ['A1'],
  'entry.date.a': ['A1:A2'],
  'ORC-01': ['A1'],
};

test('cellCount counts the cells of a range, a single cell and several ranges', () => {
  expect(cellCount(['A1:B2'])).toBe(4);
  expect(cellCount(['A1'])).toBe(1);
  expect(cellCount(['A1:A12', 'C3:D4'])).toBe(16);
  expect(cellCount(['AA10:AB11'])).toBe(4);
});

test('cellCount rejects a range it cannot read', () => {
  expect(() => cellCount(['A:A'])).toThrow(/range/);
});

test('areaOf is the first two parts of the id, and nothing for an oracle case', () => {
  expect(areaOf('entry.number.type-samples')).toBe('entry.number');
  expect(areaOf('formula.value.number.cell-reference')).toBe('formula.value');
  expect(areaOf('ORC-01')).toBeNull();
  expect(areaOf('CUR-03')).toBeNull();
});

test('matchesArea takes a whole area or a prefix and never an oracle case', () => {
  expect(matchesArea('entry.number.a', 'entry.number')).toBe(true);
  expect(matchesArea('entry.number.a', 'entry')).toBe(true);
  expect(matchesArea('entry.numbers.a', 'entry.number')).toBe(false);
  expect(matchesArea('ORC-01', 'ORC')).toBe(false);
});

test('SAME cases count as parity, BLOCKED cases are left out of the share', () => {
  const m = parityMetric(
    [
      result({ id: 'entry.number.a' }),
      result({
        id: 'entry.number.b',
        verdict: 'NEW',
        diffs: [diff('A1'), diff('A2')],
      }),
      result({ id: 'entry.number.c', verdict: 'BLOCKED' }),
    ],
    reads,
    'entry.number',
  );
  expect(m.total).toBe(3);
  expect(m.blocked).toBe(1);
  expect(m.run).toBe(2);
  expect(m.same).toBe(1);
  expect(m.counts.NEW).toBe(1);
  expect(m.casePct).toBe(50);
});

test('a cell with several differing fields counts once', () => {
  const m = parityMetric(
    [
      result({
        id: 'entry.number.a',
        verdict: 'NEW',
        diffs: [diff('A1'), diff('A1', 'text'), diff('B2')],
      }),
    ],
    reads,
    'entry.number',
  );
  expect(m.cells).toBe(4);
  expect(m.cellsDiffering).toBe(2);
  expect(m.cellPct).toBe(50);
});

test('cells of a BLOCKED case are not counted', () => {
  const m = parityMetric(
    [result({ id: 'entry.number.b', verdict: 'BLOCKED' })],
    reads,
    'entry.number',
  );
  expect(m.cells).toBe(0);
  expect(m.casePct).toBeNull();
  expect(m.cellPct).toBeNull();
});

test('INTENDED and GOOGLE-ONLY are reported apart and are not parity', () => {
  const m = parityMetric(
    [
      result({ id: 'entry.number.a', verdict: 'INTENDED' }),
      result({ id: 'entry.number.b', verdict: 'GOOGLE-ONLY' }),
    ],
    reads,
    'entry.number',
  );
  expect(m.same).toBe(0);
  expect(m.casePct).toBe(0);
  expect(m.counts.INTENDED).toBe(1);
  expect(m.counts['GOOGLE-ONLY']).toBe(1);
});

test('other areas and the oracle cases are left out', () => {
  const m = parityMetric(
    [
      result({ id: 'entry.date.a' }),
      result({ id: 'ORC-01' }),
      result({ id: 'entry.number.a' }),
    ],
    reads,
    'entry.number',
  );
  expect(m.total).toBe(1);
});

test('a case with no known read range is an error, not a guess', () => {
  expect(() =>
    parityMetric([result({ id: 'entry.number.zzz' })], reads, 'entry.number'),
  ).toThrow(/entry.number.zzz/);
});

test('renderMetric gives a table per area and a total when no area is asked', () => {
  const out = renderMetric({
    run: 20,
    date: '2026-12-21',
    results: [
      result({ id: 'entry.number.a' }),
      result({
        id: 'entry.number.b',
        verdict: 'NEW',
        diffs: [diff('A1')],
      }),
      result({ id: 'entry.date.a' }),
      result({ id: 'ORC-01' }),
    ],
    reads,
  });
  expect(out).toContain('run 020');
  expect(out).toContain('entry.number');
  expect(out).toContain('entry.date');
  expect(out).toContain('Total');
  expect(out).not.toContain('ORC-01');
});

test('renderMetric lists the cases that are not SAME', () => {
  const out = renderMetric({
    run: 20,
    date: '2026-12-21',
    area: 'entry.number',
    results: [
      result({ id: 'entry.number.a' }),
      result({
        id: 'entry.number.b',
        verdict: 'NEW',
        diffs: [diff('A1'), diff('A2')],
      }),
    ],
    reads,
  });
  expect(out).toContain('entry.number.b');
  expect(out).toContain('2 cells');
  expect(out).not.toContain('| entry.number.a |');
});

test('renderMetric says when nothing matched the area', () => {
  const out = renderMetric({
    run: 20,
    date: '2026-12-21',
    area: 'sort',
    results: [result({ id: 'entry.number.a' })],
    reads,
  });
  expect(out).toContain('No cases');
});
