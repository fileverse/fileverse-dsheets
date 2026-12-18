import { test, expect } from '@playwright/test';
import type { ParityStep } from './model';
import { cellsInRanges, dsheetActions } from './dsheet-steps';
import type { Snapshot } from '../read/types';

test('a type step types in the UI whatever drive says', () => {
  expect(
    dsheetActions({ do: 'type', at: 'A1', text: '5%', drive: 'api' }),
  ).toEqual([{ kind: 'type', at: 'A1', text: '5%' }]);
});

test('every format kind with a dSheet control maps to one action', () => {
  const ops: Record<string, string> = {
    percent: 'percent',
    currency: 'currency',
    'decimal+': 'decimal+',
    'decimal-': 'decimal-',
    number: 'number',
    plain: 'plain',
    date: 'date',
    'clear-format': 'clear-format',
  };
  for (const [kind, op] of Object.entries(ops))
    expect(
      dsheetActions({ do: 'format', at: 'B2', kind } as ParityStep),
    ).toEqual([{ kind: 'format', at: 'B2', op }]);
});

test('paste values and paste in edit mode keep their mode', () => {
  for (const mode of ['values', 'edit'] as const)
    expect(dsheetActions({ do: 'paste', at: 'A1', mode })).toEqual([
      { kind: 'paste', at: 'A1', mode },
    ]);
});

test('fill, copy, paste and edit map one to one', () => {
  expect(dsheetActions({ do: 'fill', from: 'A1', to: 'A5' })).toEqual([
    { kind: 'fill', from: 'A1', to: 'A5' },
  ]);
  expect(dsheetActions({ do: 'copy', at: 'A1:B2' })).toEqual([
    { kind: 'copy', at: 'A1:B2' },
  ]);
  expect(dsheetActions({ do: 'paste', at: 'D1' })).toEqual([
    { kind: 'paste', at: 'D1', mode: 'normal' },
  ]);
  expect(dsheetActions({ do: 'paste', at: 'D1', mode: 'normal' })).toEqual([
    { kind: 'paste', at: 'D1', mode: 'normal' },
  ]);
  expect(dsheetActions({ do: 'edit', at: 'C3' })).toEqual([
    { kind: 'edit', at: 'C3' },
  ]);
});

test('a cross-paste copies and pastes natively at the source, pastes across', () => {
  expect(
    dsheetActions({
      do: 'cross-paste',
      from: 'dsheet',
      range: 'A1:B2',
      to: 'D1',
    }),
  ).toEqual([
    { kind: 'copy', at: 'A1:B2' },
    { kind: 'paste', at: 'D1', mode: 'normal' },
  ]);
  expect(
    dsheetActions({
      do: 'cross-paste',
      from: 'gsheets',
      range: 'A1:B2',
      to: 'D1',
    }),
  ).toEqual([{ kind: 'paste', at: 'D1', mode: 'normal' }]);
});

const snap = (refs: string[]): Snapshot => ({
  tabs: [
    {
      name: 'Sheet1',
      hidden: false,
      cells: Object.fromEntries(
        refs.map((r) => [r, { text: r, formula: null, value: r }]),
      ),
      merges: [],
      hiddenRows: [],
      hiddenCols: [],
      rowHeights: {},
      colWidths: {},
      frozen: null,
    },
  ],
});

test('only cells inside the read ranges are kept', () => {
  const out = cellsInRanges(snap(['A1', 'B2', 'C3', 'A10', 'AA1']), [
    'A1:B2',
    'AA1',
  ]);
  expect(Object.keys(out.tabs[0].cells).sort()).toEqual(['A1', 'AA1', 'B2']);
});

test('a range given backwards and a single cell both work', () => {
  const out = cellsInRanges(snap(['A1', 'B2', 'C3']), ['C3:B2', 'A1']);
  expect(Object.keys(out.tabs[0].cells).sort()).toEqual(['A1', 'B2', 'C3']);
});

test('a bad range is an error, not an empty read', () => {
  expect(() => cellsInRanges(snap(['A1']), ['A1:'])).toThrow('A1:');
});
