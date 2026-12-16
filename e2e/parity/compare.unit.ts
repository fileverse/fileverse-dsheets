import { test, expect } from '@playwright/test';
import type { CellSnap, Snapshot } from '../read/types';
import { compareCase } from './compare';
import type { RegistryRow } from './registry';

const snap = (
  cells: Record<string, CellSnap>,
  name = 'Sheet1',
  layout: Partial<Snapshot['tabs'][number]> = {},
): Snapshot => ({
  tabs: [
    {
      name,
      hidden: false,
      cells,
      merges: [],
      hiddenRows: [],
      hiddenCols: [],
      rowHeights: {},
      colWidths: {},
      frozen: null,
      ...layout,
    },
  ],
});
const n = (v: number): CellSnap => ({
  text: String(v),
  formula: null,
  value: v,
});
const row = (over: Partial<RegistryRow>): RegistryRow => ({
  case: 'T-1',
  tab: 'Sheet1',
  cell: 'A1',
  field: 'text',
  dsheet: '1',
  google: '2',
  class: 'bug',
  ref: 'TEC-1',
  ...over,
});

const one = snap({ A1: n(1) });
const two = snap({ A1: n(2) });

test('no differences is SAME', () => {
  const r = compareCase('T-1', one, structuredClone(one), []);
  expect(r).toEqual({ verdict: 'SAME', diffs: [], stale: [], ambiguous: [] });
});

test('a difference with no registry row is NEW', () => {
  const r = compareCase('T-1', one, two, []);
  expect(r.verdict).toBe('NEW');
  expect(r.diffs.map((d) => [d.cell, d.field, d.class])).toEqual([
    ['A1', 'text', 'new'],
    ['A1', 'value', 'new'],
  ]);
});

const both = [row({}), row({ field: 'value', dsheet: 1, google: 2 })];

test('rows that match exactly give their class and ref', () => {
  const r = compareCase('T-1', one, two, both);
  expect(r.verdict).toBe('BUG');
  expect(r.diffs.every((d) => d.class === 'bug' && d.ref === 'TEC-1')).toBe(
    true,
  );
  expect(r.stale).toEqual([]);
});

test('intended and google-only rows give their own verdicts', () => {
  const as = (cls: RegistryRow['class']) =>
    compareCase(
      'T-1',
      one,
      two,
      both.map((b) => ({ ...b, class: cls })),
    ).verdict;
  expect(as('intended')).toBe('INTENDED');
  expect(as('google-only')).toBe('GOOGLE-ONLY');
});

test('a mixed case shows the worst class', () => {
  const v = (a: RegistryRow['class'], b: RegistryRow['class']) =>
    compareCase('T-1', one, two, [
      row({ class: a }),
      row({ field: 'value', dsheet: 1, google: 2, class: b }),
    ]).verdict;
  expect(v('bug', 'intended')).toBe('BUG');
  expect(v('intended', 'google-only')).toBe('INTENDED');
  expect(v('google-only', 'google-only')).toBe('GOOGLE-ONLY');
});

test('one unclassified difference makes the case NEW', () => {
  const r = compareCase('T-1', one, two, [row({})]);
  expect(r.verdict).toBe('NEW');
});

test('rows for another case, or with other values, do not match', () => {
  const other = compareCase(
    'T-1',
    one,
    two,
    both.map((b) => ({ ...b, case: 'T-2' })),
  );
  expect(other.verdict).toBe('NEW');
  expect(other.stale).toEqual([]);
  const changed = compareCase('T-1', one, two, [row({ dsheet: '9' })]);
  expect(changed.verdict).toBe('NEW');
  expect(changed.stale).toHaveLength(1);
});

test('a row of this case that matches nothing is stale', () => {
  const stale = row({ cell: 'Z9' });
  const r = compareCase('T-1', one, structuredClone(one), [stale]);
  expect(r.verdict).toBe('SAME');
  expect(r.stale).toEqual([stale]);
});

test('two rows matching one difference make it ambiguous', () => {
  const r = compareCase('T-1', one, two, [
    ...both,
    row({ class: 'intended', ref: 'dup' }),
  ]);
  expect(r.ambiguous).toHaveLength(1);
  expect(r.ambiguous[0]).toMatchObject({ cell: 'A1', field: 'text' });
  expect(r.verdict).toBe('NEW');
});

test('layout the Google side never reports is not compared', () => {
  const d = snap({ A1: n(1) }, 'Sheet1', {
    formatRanges: ['x'],
    borders: ['b'],
    rules: [],
    filter: 'f',
  });
  expect(compareCase('T-1', d, one, []).verdict).toBe('SAME');
});

test('a tab name that differs is a difference, never silent', () => {
  const r = compareCase(
    'T-1',
    snap({ A1: n(1) }, 'Sheet1'),
    snap({ A1: n(1) }, 'Tab'),
    [],
  );
  expect(r.verdict).toBe('NEW');
  expect(r.diffs[0].field).toBe('tabs');
});

test('alignment and number format differences are found', () => {
  const d = snap({ A1: { ...n(5), align: 'right', numberFormat: '0%' } });
  const g = snap({ A1: { ...n(5), align: 'left', numberFormat: '0.00%' } });
  const r = compareCase('T-1', d, g, []);
  expect(r.diffs.map((x) => x.field)).toEqual(['align', 'numberFormat']);
});

test('the normaliser runs first: error forms and empty cells do not differ', () => {
  const d = snap({
    A1: { text: '#N/A!', formula: null, value: '#N/A!' },
    B1: { text: '', formula: null, value: '' },
    C1: { text: '31/02/2026', formula: null, value: '31/02/2026' },
  });
  const g = snap({
    A1: { text: '#N/A', formula: null, value: '#N/A' },
    C1: { text: '31/02/2026', formula: null, value: '31/02/2026' },
  });
  expect(compareCase('T-1', d, g, []).verdict).toBe('SAME');
});

test('a tolerance drops only a value difference within it, between numbers', () => {
  const cell = (value: number | string): Snapshot =>
    snap({ A1: { text: 'x', formula: null, value } });
  const fields = (l: number | string, r: number | string, t?: number) =>
    compareCase('T-1', cell(l), cell(r), [], [], t).diffs.map((d) => d.field);
  expect(fields(0.30000000000000004, 0.3)).toEqual(['value']);
  expect(fields(0.30000000000000004, 0.3, 1e-15)).toEqual([]);
  // relative, so it holds for a large result too
  expect(fields(1524155677489.0002, 1524155677489, 1e-15)).toEqual([]);
  expect(fields(0.3001, 0.3, 1e-15)).toEqual(['value']);
  expect(fields('0.3', 0.3, 1e-15)).toEqual(['value']);
});
