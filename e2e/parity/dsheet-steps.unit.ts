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

test('a custom format carries its pattern and refuses to go without one', () => {
  expect(
    dsheetActions({
      do: 'format',
      at: 'A1',
      kind: 'custom',
      pattern: '0.0,"K"',
    }),
  ).toEqual([{ kind: 'format', at: 'A1', op: 'custom', pattern: '0.0,"K"' }]);
  expect(() =>
    dsheetActions({ do: 'format', at: 'A1', kind: 'custom' }),
  ).toThrow('a custom format needs a pattern');
});

test('undo and redo repeat as many times as asked, once by default', () => {
  expect(dsheetActions({ do: 'undo' })).toEqual([{ kind: 'undo', times: 1 }]);
  expect(dsheetActions({ do: 'redo', times: 3 })).toEqual([
    { kind: 'redo', times: 3 },
  ]);
  for (const times of [0, -1, 1.5, 51])
    expect(() => dsheetActions({ do: 'undo', times }), String(times)).toThrow(
      'times must be a whole number from 1 to 50',
    );
});

test('a dirty start maps to one action', () => {
  const start = { kind: 'merge', at: 'A1:B2' } as const;
  expect(dsheetActions({ do: 'dirty', start })).toEqual([
    { kind: 'dirty', start },
  ]);
});

test('every paste mode keeps its name', () => {
  for (const mode of [
    'format',
    'formula',
    'transpose',
    'column-widths',
  ] as const)
    expect(dsheetActions({ do: 'paste', at: 'A1', mode })).toEqual([
      { kind: 'paste', at: 'A1', mode },
    ]);
});

test('a snapshot is cut to whole columns and whole rows as well', () => {
  const cell = {
    text: 'x',
    formula: null,
    value: 'x',
    align: 'left',
    numberFormat: null,
  } as never;
  const snap = {
    tabs: [
      { name: 'Sheet1', cells: { A1: cell, B2: cell, C3: cell, A9: cell } },
    ],
  } as unknown as Snapshot;
  const keys = (ranges: string[]) =>
    Object.keys(cellsInRanges(snap, ranges).tabs[0].cells).sort();
  expect(keys(['A:A'])).toEqual(['A1', 'A9']);
  expect(keys(['2:3'])).toEqual(['B2', 'C3']);
  expect(keys(['A1:B2', '9:9'])).toEqual(['A1', 'A9', 'B2']);
});

test('a type-column step types each non-blank text in its own cell, down the column', () => {
  expect(
    dsheetActions({ do: 'type-column', at: 'B2', texts: ['x', null, 'y'] }),
  ).toEqual([
    { kind: 'type', at: 'B2', text: 'x' },
    { kind: 'type', at: 'B4', text: 'y' },
  ]);
});
