import { test, expect } from '@playwright/test';
import type { CellData, GridSheet } from './api';
import { cellFromGoogle, snapshotFromGrid } from './read';

const grid = (
  values: CellData[][],
  at: { startRow?: number; startColumn?: number } = {},
  title = 'Sheet1',
): GridSheet => ({
  properties: { title },
  data: [{ ...at, rowData: values.map((v) => ({ values: v })) }],
});

const cells = (sheets: GridSheet[]) => snapshotFromGrid(sheets).tabs[0].cells;

test('a typed percent gives text, value, no formula, format and alignment', () => {
  const c = cells([
    grid([
      [
        {
          formattedValue: '5%',
          userEnteredValue: { numberValue: 0.05 },
          effectiveValue: { numberValue: 0.05 },
          effectiveFormat: {
            numberFormat: { type: 'PERCENT', pattern: '0.00%' },
            horizontalAlignment: 'RIGHT',
          },
        },
      ],
    ]),
  ]);
  expect(c).toEqual({
    A1: {
      text: '5%',
      formula: null,
      value: 0.05,
      numberFormat: '0.00%',
      align: 'right',
    },
  });
});

test('a formula cell keeps its formula and the computed value', () => {
  const c = cells([
    grid([
      [
        {
          formattedValue: '6',
          userEnteredValue: { formulaValue: '=A1+1' },
          effectiveValue: { numberValue: 6 },
        },
      ],
    ]),
  ]);
  expect(c.A1).toEqual({ text: '6', formula: '=A1+1', value: 6 });
});

test('an error value gives the error text and its code', () => {
  const c = cells([
    grid([
      [
        {
          formattedValue: '#DIV/0!',
          userEnteredValue: { formulaValue: '=1/0' },
          effectiveValue: { errorValue: { type: 'DIVIDE_BY_ZERO' } },
        },
      ],
    ]),
  ]);
  expect(c.A1.text).toBe('#DIV/0!');
  expect(c.A1.value).toBe('#DIV/0!');
  expect(c.A1.formula).toBe('=1/0');
});

test('every Google error type maps to its display code', () => {
  const types: Record<string, string> = {
    ERROR: '#ERROR!',
    NULL_VALUE: '#NULL!',
    DIVIDE_BY_ZERO: '#DIV/0!',
    VALUE: '#VALUE!',
    REF: '#REF!',
    NAME: '#NAME?',
    NUM: '#NUM!',
    N_A: '#N/A',
    LOADING: 'Loading...',
  };
  for (const [type, code] of Object.entries(types)) {
    // no formattedValue: the code must come from the type
    const c = cells([grid([[{ effectiveValue: { errorValue: { type } } }]])]);
    expect(c.A1.text, type).toBe(code);
    expect(c.A1.value, type).toBe(code);
  }
});

test('empty cells give no entry, whether empty string, bare, or only formatted', () => {
  const c = cells([
    grid([
      [
        { formattedValue: '' },
        {},
        { effectiveFormat: { horizontalAlignment: 'RIGHT' } },
        { formattedValue: '', effectiveValue: { stringValue: '' } },
        { formattedValue: 'x', effectiveValue: { stringValue: 'x' } },
      ],
    ]),
  ]);
  expect(Object.keys(c)).toEqual(['E1']);
});

test('start row and column place the cells', () => {
  const c = cells([
    grid([[{ formattedValue: 'a', effectiveValue: { stringValue: 'a' } }]], {
      startRow: 2,
      startColumn: 1,
    }),
  ]);
  expect(Object.keys(c)).toEqual(['B3']);
});

test('several ranges and several tabs are kept apart', () => {
  const a: GridSheet = {
    properties: { title: 'One' },
    data: [
      {
        rowData: [
          {
            values: [
              { formattedValue: '1', effectiveValue: { numberValue: 1 } },
            ],
          },
        ],
      },
      {
        startRow: 4,
        rowData: [
          {
            values: [
              { formattedValue: '2', effectiveValue: { numberValue: 2 } },
            ],
          },
        ],
      },
    ],
  };
  const b = grid(
    [[{ formattedValue: 'z', effectiveValue: { stringValue: 'z' } }]],
    {},
    'Two',
  );
  const snap = snapshotFromGrid([a, b]);
  expect(snap.tabs.map((t) => t.name)).toEqual(['One', 'Two']);
  expect(Object.keys(snap.tabs[0].cells)).toEqual(['A1', 'A5']);
  expect(Object.keys(snap.tabs[1].cells)).toEqual(['A1']);
});

test('text, boolean and an invalid date typed as text read as typed', () => {
  const c = cells([
    grid([
      [
        {
          formattedValue: 'abc',
          effectiveValue: { stringValue: 'abc' },
          effectiveFormat: { horizontalAlignment: 'LEFT' },
        },
        { formattedValue: 'TRUE', effectiveValue: { boolValue: true } },
        {
          formattedValue: '31/02/2026',
          userEnteredValue: { stringValue: '31/02/2026' },
          effectiveValue: { stringValue: '31/02/2026' },
        },
      ],
    ]),
  ]);
  expect(c.A1).toEqual({
    text: 'abc',
    formula: null,
    value: 'abc',
    align: 'left',
  });
  expect(c.B1.value).toBe(true);
  expect(c.C1).toEqual({
    text: '31/02/2026',
    formula: null,
    value: '31/02/2026',
  });
});

test('unspecified alignment and a format without a pattern are left out', () => {
  const c = cells([
    grid([
      [
        {
          formattedValue: '5',
          effectiveValue: { numberValue: 5 },
          effectiveFormat: {
            horizontalAlignment: 'HORIZONTAL_ALIGNMENT_UNSPECIFIED',
            numberFormat: { type: 'NUMBER' },
          },
        },
      ],
    ]),
  ]);
  expect(c.A1).toEqual({ text: '5', formula: null, value: 5 });
});

test('a sheet with no data still gives its tab', () => {
  const snap = snapshotFromGrid([{ properties: { title: 'Empty' }, data: [] }]);
  expect(snap.tabs).toHaveLength(1);
  expect(snap.tabs[0]).toMatchObject({
    name: 'Empty',
    cells: {},
    hidden: false,
  });
});

// Google gives a plain-text cell a type with no pattern; dSheet calls it "@".
test('a plain text format reads as @', () => {
  const snap = snapshotFromGrid([
    {
      properties: { title: 'Sheet1' },
      data: [
        {
          rowData: [
            {
              values: [
                {
                  formattedValue: '5',
                  effectiveValue: { stringValue: '5' },
                  effectiveFormat: { numberFormat: { type: 'TEXT' } },
                },
              ],
            },
          ],
        },
      ],
    },
  ]);
  expect(snap.tabs[0].cells.A1.numberFormat).toBe('@');
});

test('a date with no pattern takes the en_GB default', () => {
  const cell = cellFromGoogle({
    formattedValue: '21/01/2026',
    effectiveValue: { numberValue: 46043 },
    effectiveFormat: { numberFormat: { type: 'DATE' } },
  });
  expect(cell?.numberFormat).toBe('dd/mm/yyyy');
});
