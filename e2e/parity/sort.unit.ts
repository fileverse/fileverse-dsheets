import { test, expect } from '@playwright/test';
import { CASES } from './cases';
import { DATA_TYPES, POOLS } from './cases/pools';
import { SORT_CASES } from './cases/sort';
import { dsheetActions } from './dsheet-steps';
import { googleActions } from './google-steps';
import { stepLabel, type ParityStep } from './model';
import { dsheetSortLabel } from '../ui/sort';
import { googleSortLabel, sortColumn } from '../gsheets/sort-labels';

test('24 sort cases: column-asc and range-desc for each of the 12 types', () => {
  expect(SORT_CASES).toHaveLength(24);
  for (const t of DATA_TYPES)
    for (const kind of ['column-asc', 'range-desc'])
      expect(
        SORT_CASES.map((c) => c.id),
        `${t} ${kind}`,
      ).toContain(`sort.${t}.${kind}`);
});

test('sort cases are registered, with a ticket, a read range and no volatile formula', () => {
  const ids = CASES.map((c) => c.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const c of SORT_CASES) {
    expect(ids, c.id).toContain(c.id);
    expect(c.ticket, c.id).toBe('TEC-3480');
    expect(c.read.length, c.id).toBeGreaterThan(0);
    expect(JSON.stringify(c.steps), c.id).not.toMatch(
      /\b(TODAY|NOW|RAND|RANDBETWEEN|RANDARRAY)\(/,
    );
  }
});

test('every case sorts at least three times, in both directions', () => {
  for (const c of SORT_CASES) {
    const sorts = c.steps.filter((s) => s.do === 'sort');
    expect(sorts.length, c.id).toBeGreaterThanOrEqual(3);
    const dirs = new Set(sorts.map((s) => (s.do === 'sort' ? s.dir : '')));
    expect(dirs, c.id).toEqual(new Set(['asc', 'desc']));
  }
});

test('every case types the whole pool of its type', () => {
  for (const c of SORT_CASES) {
    const t = DATA_TYPES.find((d) => c.id.startsWith(`sort.${d}.`))!;
    const typed = POOLS[t].filter((p) => p.typed !== null).length;
    const inA = c.steps.filter(
      (s) => s.do === 'type' && /^A\d+$/.test(s.at),
    ).length;
    // `thenClear` slots are typed and then cleared, so they still count
    expect(inA, c.id).toBe(typed);
  }
});

test('values go in by keyboard on Google, labels by API', () => {
  for (const c of SORT_CASES)
    for (const s of c.steps)
      if (s.do === 'type' && /^[A-Z]+\d+$/.test(s.at)) {
        const isLabel = /^r\d+$/.test(s.text);
        expect(s.drive, `${c.id} ${s.at}`).toBe(isLabel ? undefined : 'ui');
      }
});

test('range-desc keeps a row label beside every value, and sorts a column alone once', () => {
  for (const c of SORT_CASES.filter((x) => x.id.endsWith('range-desc'))) {
    const labels = c.steps.filter(
      (s) => s.do === 'type' && /^r\d+$/.test(s.text),
    );
    expect(labels.length, c.id).toBeGreaterThanOrEqual(12);
    const sorts = c.steps.flatMap((s) => (s.do === 'sort' ? [s.at] : []));
    expect(
      sorts.some(
        (a) => /^[A-Z]\d+:[A-Z]\d+$/.test(a) && a[0] !== a.split(':')[1][0],
      ),
      c.id,
    ).toBe(true);
  }
});

test('column-asc has a 1,000-row block made from the pool', () => {
  for (const c of SORT_CASES.filter((x) => x.id.endsWith('column-asc'))) {
    const big = c.steps.find((s) => s.do === 'paste-text');
    expect(big, c.id).toBeTruthy();
    if (big?.do === 'paste-text')
      expect(big.text.split('\n')).toHaveLength(1000);
  }
});

test('a sort step maps to one action on each side', () => {
  const step: ParityStep = { do: 'sort', at: 'B2:C9', dir: 'desc' };
  expect(dsheetActions(step)).toEqual([
    { kind: 'sort', at: 'B2:C9', dir: 'desc' },
  ]);
  expect(googleActions(step)).toEqual([
    { kind: 'sort', at: 'B2:C9', dir: 'desc' },
  ]);
  expect(stepLabel(step)).toBe('sort B2:C9');
});

test('the sorted column is the first column of the range', () => {
  expect(sortColumn('A1:A12')).toBe('A');
  expect(sortColumn('E2:E12')).toBe('E');
  expect(sortColumn('D1:E15')).toBe('D');
  expect(sortColumn('AB3:AC9')).toBe('AB');
  expect(() => sortColumn('3:3')).toThrow();
});

test('menu labels name the column and the direction', () => {
  expect(dsheetSortLabel('B3:C9', 'asc')).toBe(
    'Sort Range by Column B (A to Z)',
  );
  expect(dsheetSortLabel('B3:C9', 'desc')).toBe(
    'Sort Range by Column B (Z to A)',
  );
  expect(
    googleSortLabel('D1:E15', 'asc').test('Sort range by column D (A to Z)'),
  ).toBe(true);
  expect(
    googleSortLabel('D1:E15', 'desc').test('Sort range by column D (Z to A)'),
  ).toBe(true);
  expect(
    googleSortLabel('D1:E15', 'asc').test('Sort range by column E (A to Z)'),
  ).toBe(false);
});
